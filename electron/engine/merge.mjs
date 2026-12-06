/**
 * Multi-file jobs: merge PDFs, merge slides, turn an outline into a deck, or
 * turn a stack of images into one PDF.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { convertWithFfmpeg } from './lib/ffmpeg.mjs';
import { officeConvert, renderPages } from './lib/office.mjs';
import { mergePdf } from './lib/pdf-merge.mjs';
import { mergePptx } from './lib/pptx-merge.mjs';
import { parseOutline, buildPptxFromOutline } from './lib/pptx-generate.mjs';
import { buildPptxFromImages } from './lib/pptx.mjs';
import { decodeText } from './lib/textkit.mjs';
import { deliverFile, describeError } from './output.mjs';
import { sanitizeName, stripExtension, friendlyError } from './convert.mjs';

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'ico', 'avif']);
const isImage = (file) => file.kind === 'image' || IMAGE_EXTS.has(file.ext);

function report(onProgress) {
  return (value, message) => onProgress?.(Math.max(0, Math.min(0.99, value)), message);
}

async function normalizeImageBuffer(file, workDir, tools, signal) {
  const buffer = await fsp.readFile(file.path);
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50;
  const isJpg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
  if (isPng || isJpg) return { buffer, mime: isPng ? 'image/png' : 'image/jpeg' };
  if (!tools?.ffmpeg) throw new Error('这种图片转 PDF 需要 FFmpeg');
  const out = path.join(workDir, `img-${crypto.randomUUID()}.png`);
  await convertWithFfmpeg({
    ffmpeg: tools.ffmpeg,
    input: file.path,
    output: out,
    target: { id: 'png', kind: 'image', ext: 'png' },
    quality: 'high',
    tmpDir: workDir,
    signal,
  });
  return { buffer: await fsp.readFile(out), mime: 'image/png' };
}

async function asPdfItem(file, workDir, tools, signal, index) {
  if (file.ext === 'pdf') return { kind: 'pdf', buffer: await fsp.readFile(file.path), name: file.name };
  if (isImage(file)) {
    const image = await normalizeImageBuffer(file, workDir, tools, signal);
    return { kind: 'image', ...image, name: file.name };
  }
  if (file.kind === 'document' && tools?.office) {
    const out = path.join(workDir, `doc-${index}.pdf`);
    await officeConvert({ office: tools.office, input: file.path, output: out, tmpDir: workDir, signal });
    return { kind: 'pdf', buffer: await fsp.readFile(out), name: file.name };
  }
  throw new Error(`「${file.name}」无法合并进 PDF`);
}

async function asPptxBuffer(file, workDir, tools, signal, index) {
  if (file.ext === 'pptx') return fsp.readFile(file.path);
  if (file.ext === 'ppt' || file.ext === 'odp') {
    if (!tools?.office) throw new Error('转换旧版 PPT 需要 LibreOffice');
    const out = path.join(workDir, `slides-${index}.pptx`);
    await officeConvert({ office: tools.office, input: file.path, output: out, tmpDir: workDir, signal });
    return fsp.readFile(out);
  }
  if (file.ext === 'pdf') {
    if (tools?.office?.kind !== 'harness') throw new Error('把 PDF 合并进 PPT 需要可渲染的 Office 引擎');
    const pages = await renderPages({
      cli: tools.office.path,
      input: file.path,
      outDir: path.join(workDir, `pdf-${index}`),
      tmpDir: workDir,
      signal,
    });
    const images = pages.map((page) => ({
      data: fs.readFileSync(page.path),
      width: page.width,
      height: page.height,
    }));
    return buildPptxFromImages(images, { title: stripExtension(file.name) });
  }
  if (isImage(file)) {
    const image = await normalizeImageBuffer(file, workDir, tools, signal);
    const probe = await import('./lib/ffmpeg.mjs').then(({ probeFile }) =>
      tools?.ffprobe ? probeFile(tools.ffprobe, file.path).catch(() => null) : null,
    );
    return buildPptxFromImages(
      [{ data: image.buffer, width: probe?.width || 1600, height: probe?.height || 900 }],
      { title: stripExtension(file.name) },
    );
  }
  throw new Error(`「${file.name}」无法合并进 PPT`);
}

export async function mergeFiles({ app, mode, files, outputDir, workDir, tools, signal, onProgress }) {
  await fsp.mkdir(workDir, { recursive: true });
  const progress = report(onProgress);
  const tempOut = path.join(workDir, `merge-${crypto.randomUUID()}.${mode === 'pptx' ? 'pptx' : 'pdf'}`);

  try {
    if (mode === 'pptx') {
      progress(0.1, '读取幻灯片…');
      const buffers = [];
      for (let i = 0; i < files.length; i += 1) {
        if (signal?.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
        buffers.push({ buffer: await asPptxBuffer(files[i], workDir, tools, signal, i), name: files[i].name });
        progress(0.1 + (0.6 * (i + 1)) / files.length, `已处理 ${i + 1}/${files.length}`);
      }
      progress(0.8, '合并…');
      const zip = mergePptx(buffers, {
        title: files.length === 1 ? stripExtension(files[0].name) : `合并演示稿 · ${files.length} 份`,
      });
      await fsp.writeFile(tempOut, zip);
    } else {
      progress(0.1, '读取文件…');
      const items = [];
      for (let i = 0; i < files.length; i += 1) {
        if (signal?.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
        items.push(await asPdfItem(files[i], workDir, tools, signal, i));
        progress(0.1 + (0.55 * (i + 1)) / files.length, `已处理 ${i + 1}/${files.length}`);
      }
      progress(0.78, '拼合页面…');
      const { bytes } = await mergePdf(items, { title: `合并文档 · ${files.length} 份` });
      await fsp.writeFile(tempOut, bytes);
    }

    const baseName =
      files.length === 1
        ? `${stripExtension(files[0].name)}.合并.${mode === 'pptx' ? 'pptx' : 'pdf'}`
        : `合并结果-${files.length}份-${new Date().toISOString().slice(0, 10)}.${mode === 'pptx' ? 'pptx' : 'pdf'}`;
    const record = await deliverFile(app, tempOut, sanitizeName(baseName), outputDir);
    progress(1, `完成 · ${record.name}`);
    return record;
  } catch (error) {
    await fsp.unlink(tempOut).catch(() => {});
    throw Object.assign(new Error(friendlyError(error)), { code: error?.code || 'merge-failed' });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function outlineToDeck({ app, file, theme, ratio, outputDir, workDir, onProgress }) {
  await fsp.mkdir(workDir, { recursive: true });
  const progress = report(onProgress);
  const tempOut = path.join(workDir, `deck-${crypto.randomUUID()}.pptx`);
  try {
    progress(0.2, '读取大纲…');
    const buffer = await fsp.readFile(file.path);
    const { text } = decodeText(buffer);
    progress(0.45, '排版…');
    const outline = parseOutline(text, stripExtension(file.name));
    const pptx = buildPptxFromOutline(outline, { theme, ratio });
    await fsp.writeFile(tempOut, pptx);
    progress(0.85, `${outline.slides.length} 页`);
    const record = await deliverFile(app, tempOut, sanitizeName(`${stripExtension(file.name)}.pptx`), outputDir);
    progress(1, `完成 · ${record.name}`);
    return { ...record, slides: outline.slides.length };
  } catch (error) {
    await fsp.unlink(tempOut).catch(() => {});
    throw Object.assign(new Error(friendlyError(error)), { code: error?.code || 'outline-failed' });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
