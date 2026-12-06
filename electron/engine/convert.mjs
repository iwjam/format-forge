/**
 * One file, one target format. The routing table lives here so the UI never has
 * to know which engine a conversion needs.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { convertWithFfmpeg, probeFile } from './lib/ffmpeg.mjs';
import { officeConvert, renderPages } from './lib/office.mjs';
import { buildPptxFromImages } from './lib/pptx.mjs';
import { createZip } from './lib/zip.mjs';
import { docxToText, xlsxToCsv } from './lib/office-text.mjs';
import { splitPdfPages } from './lib/pdf-merge.mjs';
import { isNcm, parseNcm } from './lib/ncm.mjs';
import {
  decodeText,
  mdToHtml,
  wrapHtml,
  mdToText,
  jsonToRows,
  toCsv,
  csvToJson,
  parseSubtitle,
  cuesToSrt,
  cuesToVtt,
  normalizeText,
} from './lib/textkit.mjs';
import { deliverFile, describeError } from './output.mjs';

export function stripExtension(name) {
  return name.replace(/\.[^.\\/]+$/, '');
}

export function sanitizeName(name) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return cleaned || 'output';
}

const FRIENDLY = [
  [/ENOENT.*ffmpeg|ffmpeg.*ENOENT/i, '未找到 FFmpeg，请先在「设置」里指定路径或安装 FFmpeg'],
  [/Invalid data found/i, '文件无法解析，可能已损坏或扩展名与实际格式不符'],
  [/Unknown encoder/i, '当前 FFmpeg 缺少所需编码器'],
  [/No such file/i, '文件路径不存在，可能已被移动或删除'],
  [/Permission denied|EACCES|EPERM/i, '没有权限读写这个文件'],
];

export function friendlyError(error) {
  const message = String(error?.message || error || '');
  for (const [pattern, text] of FRIENDLY) if (pattern.test(message)) return text;
  return message.length > 220 ? `${message.slice(0, 220)}…` : message;
}

/**
 * @param {object} options
 * @param {import('electron').App} options.app
 * @param {{path:string,name:string,ext:string,kind:string,ncm?:boolean,nativeExt?:string,meta?:object,targets:any[]}} options.file
 * @param {any} options.target
 * @param {'high'|'medium'|'low'} options.quality
 * @param {string} options.outputDir
 * @param {string} options.workDir
 * @param {any} options.tools
 * @param {AbortSignal} [options.signal]
 * @param {(progress:number, message?:string)=>void} [options.onProgress]
 */
export async function convertOne({ app, file, target, quality, outputDir, workDir, tools, signal, onProgress }) {
  await fsp.mkdir(workDir, { recursive: true });
  const report = (value, message) => onProgress?.(Math.max(0, Math.min(1, value)), message);

  const outName = `${stripExtension(file.name)}.${target.ext}`;
  const tempOut = path.join(workDir, `out-${crypto.randomUUID()}.${target.ext}`);

  try {
    if (file.ncm || file.ext === 'ncm') {
      await convertNcm({ file, target, tempOut, workDir, tools, signal, report, quality });
    } else if (target.kind === 'text') {
      await convertText({ file, target, tempOut, report });
    } else if (target.kind === 'document') {
      await convertDocument({ file, target, tempOut, workDir, tools, signal, report });
    } else {
      await convertMedia({ file, target, tempOut, workDir, tools, quality, signal, report });
    }

    if (signal?.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
    if (!fs.existsSync(tempOut)) throw new Error('转换结束但没有生成文件');

    const record = await deliverFile(app, tempOut, sanitizeName(outName), outputDir);
    report(1, `完成 · ${record.name}`);
    return record;
  } catch (error) {
    await fsp.unlink(tempOut).catch(() => {});
    const wrapped = Object.assign(new Error(friendlyError(error)), {
      code: error?.code || 'convert-failed',
      detail: error?.detail,
    });
    throw wrapped;
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function convertText({ file, target, tempOut, report }) {
  const buffer = await fsp.readFile(file.path);
  const { text, encoding } = decodeText(buffer);
  report(0.35, `识别编码：${encoding}`);

  let output;
  switch (target.id) {
    case 'html':
      output = wrapHtml(stripExtension(file.name), mdToHtml(text));
      break;
    case 'txt':
      output = /\.(md|markdown|mdown)$/i.test(file.name) ? mdToText(text) : normalizeText(text);
      break;
    case 'csv':
      output = toCsv(jsonToRows(JSON.parse(text)));
      break;
    case 'json':
      output = `${JSON.stringify(csvToJson(text), null, 2)}\n`;
      break;
    case 'srt':
      output = cuesToSrt(parseSubtitle(text));
      break;
    case 'vtt':
      output = cuesToVtt(parseSubtitle(text));
      break;
    case 'fix':
      output = normalizeText(text);
      break;
    default:
      throw new Error(`不支持的目标格式：${target.id}`);
  }

  await fsp.writeFile(tempOut, output, 'utf8');
  report(0.95, `${encoding} → UTF-8`);
}

async function convertMedia({ file, target, tempOut, workDir, tools, quality, signal, report }) {
  if (!tools?.ffmpeg) throw new Error('未找到 FFmpeg，无法转换');
  if (target.kind === 'audio' && file.kind === 'video') {
    const probe = await probeFile(tools.ffprobe, file.path, { tmpDir: workDir });
    if (!probe.streams?.some((stream) => stream.codec_type === 'audio')) {
      throw new Error('这个视频没有音轨，无法提取音频');
    }
  }
  report(0.04, '开始转码…');
  await convertWithFfmpeg({
    ffmpeg: tools.ffmpeg,
    input: file.path,
    output: tempOut,
    target,
    quality,
    width: file.width || 0,
    height: file.height || 0,
    duration: file.duration || 0,
    tmpDir: workDir,
    signal,
    onProgress: ({ progress }) => report(0.04 + progress * 0.9),
  });
}

async function convertDocument({ file, target, tempOut, workDir, tools, signal, report }) {
  if (file.ext === 'pdf' && target.id === 'split') {
    report(0.2, '拆分页面…');
    const pages = await splitPdfPages(await fsp.readFile(file.path));
    const entries = pages.map((data, index) => ({
      name: `${String(index + 1).padStart(3, '0')}.pdf`,
      data,
    }));
    await fsp.writeFile(tempOut, createZip(entries));
    report(0.95, `已拆成 ${pages.length} 页`);
    return;
  }

  if (file.ext === 'docx' && target.id === 'txt') {
    report(0.3, '读取 Word 文本…');
    await fsp.writeFile(tempOut, docxToText(await fsp.readFile(file.path)), 'utf8');
    report(0.95, '完成');
    return;
  }

  if (file.ext === 'xlsx' && target.id === 'csv') {
    report(0.3, '读取工作表…');
    await fsp.writeFile(tempOut, xlsxToCsv(await fsp.readFile(file.path)), 'utf8');
    report(0.95, '完成');
    return;
  }

  if (!tools?.office) throw new Error('未检测到 LibreOffice，无法转换 Office 文档');

  const canRender = tools.office.kind === 'harness';

  if (file.ext === 'pdf' && (target.id === 'pngzip' || target.id === 'pptx')) {
    if (!canRender) throw new Error('这个版本的 Office 引擎不能逐页渲染 PDF');
    report(0.08, '渲染 PDF 页面…');
    const pages = await renderPages({
      cli: tools.office.path,
      input: file.path,
      outDir: path.join(workDir, 'pages'),
      tmpDir: workDir,
      signal,
    });
    report(0.6, `已渲染 ${pages.length} 页`);

    if (target.id === 'pngzip') {
      const entries = pages.map((page) => ({
        name: `${String(page.page).padStart(3, '0')}.png`,
        data: fs.readFileSync(page.path),
      }));
      await fsp.writeFile(tempOut, createZip(entries));
      return;
    }

    const images = pages.map((page) => ({
      data: fs.readFileSync(page.path),
      width: page.width,
      height: page.height,
    }));
    await fsp.writeFile(tempOut, buildPptxFromImages(images, { title: stripExtension(file.name) }));
    return;
  }

  report(0.12, '调用 LibreOffice…');
  await officeConvert({
    office: tools.office,
    input: file.path,
    output: tempOut,
    tmpDir: workDir,
    signal,
  });
  report(0.94);
}

async function convertNcm({ file, target, tempOut, workDir, tools, signal, report, quality }) {
  report(0.08, '解密 NCM…');
  const buffer = await fsp.readFile(file.path);
  if (!isNcm(buffer)) throw new Error('不是有效的 NCM 文件');
  const parsed = parseNcm(buffer, { decodeAudio: true });
  if (!parsed.audio) throw new Error('NCM 中没有解出音频');

  const nativeExt = parsed.ext;
  if (target.ext === nativeExt) {
    // Already the right container: write the original bytes, no re-encode.
    await fsp.writeFile(tempOut, parsed.audio);
    report(0.9, `原样导出 ${nativeExt.toUpperCase()}`);
    return;
  }

  if (!tools?.ffmpeg) throw new Error('NCM 转成其它格式需要 FFmpeg');
  const native = path.join(workDir, `ncm-native.${nativeExt}`);
  await fsp.writeFile(native, parsed.audio);
  let coverPath = null;
  if (parsed.cover && parsed.cover.length > 64) {
    coverPath = path.join(workDir, 'ncm-cover.jpg');
    await fsp.writeFile(coverPath, parsed.cover);
  }
  report(0.35, '转码…');
  await convertWithFfmpeg({
    ffmpeg: tools.ffmpeg,
    input: native,
    output: tempOut,
    target,
    quality,
    meta: parsed.meta,
    coverPath,
    tmpDir: workDir,
    signal,
    onProgress: ({ progress }) => report(0.35 + progress * 0.6),
  });
}
