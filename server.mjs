#!/usr/bin/env node
/**
 * 格式工坊 FormatForge — local file conversion server.
 * Zero npm dependencies: Node + FFmpeg + the bundled LibreOffice engine.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { targetsFor, defaultTarget, findTarget, kindFromExtension, extensionOf } from './lib/formats.mjs';
import { resolveBinary, probeFile, convertWithFfmpeg, run } from './lib/ffmpeg.mjs';
import { locateOfficeCli, officeConvert, renderPages } from './lib/office.mjs';
import { buildPptxFromImages } from './lib/pptx.mjs';
import { mergePptx } from './lib/pptx-merge.mjs';
import { mergePdf } from './lib/pdf-merge.mjs';
import { parseOutline, buildPptxFromOutline, THEMES } from './lib/pptx-generate.mjs';
import { decodeText, normalizeText, mdToHtml, mdToText, wrapHtml, jsonToRows, toCsv, csvToJson, parseSubtitle, cuesToSrt, cuesToVtt } from './lib/textkit.mjs';
import { createZip } from './lib/zip.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const OUTPUTS = path.join(DATA, 'outputs');
const TMP = path.join(DATA, 'tmp');

for (const dir of [UPLOADS, OUTPUTS, TMP]) fs.mkdirSync(dir, { recursive: true });

const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB
const MAX_CONCURRENT = 2;
const ARGS = new Set(process.argv.slice(2));

const ENV = {
  ffmpeg: resolveBinary('ffmpeg'),
  ffprobe: resolveBinary('ffprobe'),
  officeCli: locateOfficeCli(),
  ffmpegVersion: '',
  officeVersion: '',
};

const uploads = new Map();
const outputs = new Map();
const jobs = new Map();
const queue = [];
let running = 0;

/* ------------------------------------------------------------------ utils */

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function fail(res, status, message) {
  json(res, status, { error: message });
}

function sanitizeName(name) {
  const base = path.basename(String(name || 'file').replace(/\\/g, '/'));
  return (
    base
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 160) || 'file'
  );
}

function stripExtension(name) {
  return name.replace(/\.[a-zA-Z0-9]{1,8}$/, '') || 'output';
}

function humanSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function uniquePath(dir, fileName) {
  const ext = path.extname(fileName);
  const base = fileName.slice(0, fileName.length - ext.length);
  let candidate = path.join(dir, fileName);
  let i = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
    i += 1;
  }
  return candidate;
}

async function readBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req) {
  const text = await readBody(req);
  if (!text) return {};
  return JSON.parse(text);
}

async function streamToFile(req, target, limit) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(target);
    let size = 0;
    let settled = false;
    const abort = (error) => {
      if (settled) return;
      settled = true;
      try {
        out.destroy();
      } catch {
        /* ignore */
      }
      try {
        req.destroy();
      } catch {
        /* ignore */
      }
      reject(error);
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) abort(Object.assign(new Error('文件超过 1GB 上限'), { status: 413 }));
    });
    req.on('error', abort);
    out.on('error', abort);
    out.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve(size);
    });
    req.pipe(out);
  });
}

/* ---------------------------------------------------------------- analysis */

async function analyze(file) {
  const ext = file.ext;
  const kind = kindFromExtension(ext);

  if (['markdown', 'data', 'subtitle'].includes(kind)) {
    file.kind = kind;
    file.targets = targetsFor(kind, ext);
    const label = { markdown: 'Markdown', data: 'JSON 数据', subtitle: '字幕' }[kind];
    file.summary = label;
    return file;
  }

  file.kind = kind;
  file.targets = targetsFor(kind, ext);

  if (kind === 'document') {
    file.summary = ext.toUpperCase();
    return file;
  }

  if (!ENV.ffprobe) {
    file.summary = ext.toUpperCase();
    return file;
  }

  try {
    const probe = await probeFile(ENV.ffprobe, file.path, { tmpDir: TMP });
    file.probe = probe;
    file.duration = probe.duration;
    file.width = probe.width;
    file.height = probe.height;
    if (probe.hasVideo && kind !== 'image') file.kind = 'video';
    else if (probe.hasAudio && kind !== 'image') file.kind = 'audio';
    file.targets = targetsFor(file.kind, ext);
    const bits = [];
    if (file.kind === 'video') {
      bits.push(`${probe.width}×${probe.height}`);
      if (probe.duration) bits.push(`${Math.round(probe.duration)} 秒`);
    } else if (file.kind === 'image') {
      bits.push(`${probe.width}×${probe.height}`);
    } else {
      if (probe.audioCodec) bits.push(probe.audioCodec.toUpperCase());
      if (probe.sampleRate) bits.push(`${(probe.sampleRate / 1000).toFixed(1)} kHz`);
      if (probe.duration) bits.push(`${Math.round(probe.duration)} 秒`);
    }
    file.summary = bits.join(' · ') || ext.toUpperCase();
  } catch {
    file.summary = ext.toUpperCase();
  }
  return file;
}

function publicFile(file) {
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    ext: file.ext,
    kind: file.kind,
    codec: file.codec || '',
    summary: file.summary || '',
    duration: file.duration || 0,
    width: file.width || 0,
    height: file.height || 0,
    meta: file.meta || null,
    hasCover: Boolean(file.coverPath),
    coverUrl: file.coverPath ? `/api/cover/${file.id}` : null,
    targets: file.targets || [],
    defaultTarget: defaultTarget(file.kind, file.ext),
  };
}

/* -------------------------------------------------------------------- jobs */

function publicOutput(record) {
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    size: record.size,
    mime: record.mime,
    url: `/api/download/${record.id}`,
  };
}

function publicJob(job) {
  return {
    id: job.id,
    fileId: job.fileId,
    status: job.status,
    progress: job.progress,
    message: job.message || '',
    error: job.error || '',
    output: publicOutput(job.output),
    elapsed: job.startedAt ? Math.round((Date.now() - job.startedAt) / 100) / 10 : 0,
    speed: job.speed || '',
  };
}

function setProgress(job, value, message) {
  job.progress = Math.max(0, Math.min(0.99, value));
  if (message) job.message = message;
}

function enqueue(job) {
  const cutoff = Date.now() - 3600 * 1000;
  for (const [id, old] of jobs) {
    if (old.finishedAt && old.finishedAt < cutoff) jobs.delete(id);
  }
  jobs.set(job.id, job);
  queue.push(job);
  pump();
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running += 1;
    const task = job.type === 'merge' ? runMergeJob(job) : runJob(job);
    task
      .catch((error) => {
        job.status = 'error';
        job.error = error?.message || String(error);
      })
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

async function registerOutput(job, outPath, mime) {
  const stat = await fsp.stat(outPath);
  const record = {
    id: crypto.randomUUID(),
    path: outPath,
    name: path.basename(outPath),
    size: stat.size,
    mime: mime || 'application/octet-stream',
    createdAt: Date.now(),
  };
  outputs.set(record.id, record);
  job.output = record;
  job.progress = 1;
  job.status = 'done';
  job.message = `完成 · ${humanSize(stat.size)}`;
  return record;
}

async function runJob(job) {
  const file = uploads.get(job.fileId);
  if (!file) throw new Error('源文件已被清理');

  const target = file.targets.find((t) => t.id === job.target);
  if (!target) throw new Error('目标格式不可用');

  job.status = 'running';
  job.startedAt = Date.now();
  job.message = '准备中…';
  setProgress(job, 0.02);

  const workDir = path.join(TMP, job.id);
  await fsp.mkdir(workDir, { recursive: true });

  const ext = target.ext || file.ext;
  const outName = uniquePath(OUTPUTS, `${stripExtension(file.name)}.${ext}`);
  job.controller = new AbortController();

  try {
    if (target.kind === 'text') {
      await convertText(job, file, target, outName);
    } else if (target.kind === 'document') {
      await convertDocument(job, file, target, outName, workDir);
    } else {
      await convertMedia(job, file, target, outName, workDir);
    }

    if (job.status === 'cancelled') return;

    await registerOutput(job, outName, target.mime);
  } catch (error) {
    if (job.status === 'cancelled' || error?.code === 'cancelled' || job.controller.signal.aborted) {
      job.status = 'cancelled';
      job.error = '已取消';
      try {
        if (fs.existsSync(outName)) await fsp.unlink(outName);
      } catch {
        /* ignore */
      }
    } else {
      job.status = 'error';
      job.error = friendlyError(error);
      job.message = '';
      try {
        if (fs.existsSync(outName)) await fsp.unlink(outName);
      } catch {
        /* ignore */
      }
    }
  } finally {
    job.finishedAt = Date.now();
    try {
      await fsp.rm(workDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function friendlyError(error) {
  const message = String(error?.message || error);
  if (/ENOENT/.test(message) && /ffmpeg|ffprobe/i.test(message)) return '未找到 FFmpeg，请先安装 FFmpeg 并重试';
  if (/Invalid data found/i.test(message)) return '文件无法解析，可能已损坏或不是该格式';
  if (/Unknown encoder/i.test(message)) return '当前 FFmpeg 缺少所需编码器';
  if (/unavailable|LibreOffice/i.test(message)) return 'Office 引擎不可用，无法转换该文档';
  return message.length > 300 ? `${message.slice(0, 300)}…` : message;
}


async function convertText(job, file, target, outName) {
  const buf = await fsp.readFile(file.path);
  const { text, encoding } = decodeText(buf);
  setProgress(job, 0.3, `识别编码：${encoding}`);

  let out;
  switch (target.id) {
    case 'html':
      out = wrapHtml(stripExtension(file.name), mdToHtml(text));
      break;
    case 'txt':
      out = /\.(md|markdown|mdown)$/i.test(file.name) ? mdToText(text) : normalizeText(text);
      break;
    case 'csv':
      out = toCsv(jsonToRows(JSON.parse(text)));
      break;
    case 'json':
      out = JSON.stringify(csvToJson(text), null, 2) + '\n';
      break;
    case 'srt':
      out = cuesToSrt(parseSubtitle(text));
      break;
    case 'vtt':
      out = cuesToVtt(parseSubtitle(text));
      break;
    case 'fix':
      out = normalizeText(text);
      break;
    default:
      throw new Error('不支持的目标格式：' + target.id);
  }

  await fsp.writeFile(outName, out, 'utf8');
  setProgress(job, 0.99, `${encoding} → UTF-8`);
}

async function convertMedia(job, file, target, outName, workDir) {
  if (!ENV.ffmpeg) throw new Error('未找到 FFmpeg，无法转换');
  setProgress(job, 0.04, '开始转码…');
  await convertWithFfmpeg({
    ffmpeg: ENV.ffmpeg,
    input: file.path,
    output: outName,
    target,
    quality: job.quality,
    width: file.width,
    height: file.height,
    duration: file.duration,
    tmpDir: workDir,
    signal: job.controller.signal,
    onProgress: ({ progress, speed }) => {
      job.speed = speed || job.speed;
      setProgress(job, 0.04 + progress * 0.94);
    },
  });
}

async function convertDocument(job, file, target, outName, workDir) {
  if (!ENV.officeCli) throw new Error('Office 引擎不可用');

  if (target.id === 'pptx' && file.ext === 'pdf') {
    setProgress(job, 0.08, '渲染 PDF 页面…');
    const pagesDir = path.join(workDir, 'pages');
    const pages = await renderPages({
      cli: ENV.officeCli,
      input: file.path,
      outDir: pagesDir,
      tmpDir: workDir,
      signal: job.controller.signal,
    });
    setProgress(job, 0.55, `已渲染 ${pages.length} 页，生成 PPT…`);
    const images = pages.map((page) => ({
      data: fs.readFileSync(page.path),
      width: page.width,
      height: page.height,
    }));
    const pptx = buildPptxFromImages(images, { title: stripExtension(file.name) });
    await fsp.writeFile(outName, pptx);
    setProgress(job, 0.99);
    return;
  }

  if (target.id === 'pngzip' && file.ext === 'pdf') {
    setProgress(job, 0.08, '渲染 PDF 页面…');
    const pagesDir = path.join(workDir, 'pages');
    const pages = await renderPages({
      cli: ENV.officeCli,
      input: file.path,
      outDir: pagesDir,
      tmpDir: workDir,
      signal: job.controller.signal,
    });
    setProgress(job, 0.6, '打包图片…');
    const entries = pages.map((page) => ({
      name: `${String(page.page).padStart(3, '0')}.png`,
      data: fs.readFileSync(page.path),
    }));
    await fsp.writeFile(outName, createZip(entries));
    setProgress(job, 0.99);
    return;
  }

  setProgress(job, 0.1, '调用 Office 引擎…');
  await officeConvert({
    cli: ENV.officeCli,
    input: file.path,
    output: outName,
    tmpDir: workDir,
    signal: job.controller.signal,
  });
  setProgress(job, 0.99);
}

/* ------------------------------------------------------------------- merge */

const MERGE_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'ico', 'avif']);

function isImageFile(file) {
  return file.kind === 'image' || MERGE_IMAGE_EXTS.has(file.ext);
}

async function officeTo(file, targetExt, workDir, index, signal) {
  const out = path.join(workDir, `office-${index}.${targetExt}`);
  await officeConvert({
    cli: ENV.officeCli,
    input: file.path,
    output: out,
    tmpDir: workDir,
    signal,
  });
  return out;
}

async function normalizeImage(file, workDir, signal) {
  const buffer = await fsp.readFile(file.path);
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isPng || isJpg) {
    let width = 0;
    let height = 0;
    try {
      const probe = await probeFile(ENV.ffprobe, file.path, { tmpDir: workDir });
      width = probe.width;
      height = probe.height;
    } catch {
      /* dimensions are optional for PDFs */
    }
    return { buffer, mime: isPng ? 'image/png' : 'image/jpeg', width, height };
  }
  if (!ENV.ffmpeg) throw new Error('图片格式需要 FFmpeg 转换');
  const out = path.join(workDir, `image-${crypto.randomUUID()}.png`);
  await convertWithFfmpeg({
    ffmpeg: ENV.ffmpeg,
    input: file.path,
    output: out,
    target: { id: 'png', kind: 'image', ext: 'png' },
    quality: 'high',
    tmpDir: workDir,
    signal,
  });
  const probe = await probeFile(ENV.ffprobe, out, { tmpDir: workDir });
  return { buffer: await fsp.readFile(out), mime: 'image/png', width: probe.width, height: probe.height };
}

async function pdfMergeItem(file, workDir, index, signal) {
  if (file.ext === 'pdf') return { kind: 'pdf', buffer: await fsp.readFile(file.path) };
  if (isImageFile(file)) {
    const image = await normalizeImage(file, workDir, signal);
    return { kind: 'image', buffer: image.buffer, mime: image.mime, name: file.name };
  }
  if (file.kind === 'document' && ENV.officeCli) {
    const pdfPath = await officeTo(file, 'pdf', workDir, index, signal);
    return { kind: 'pdf', buffer: await fsp.readFile(pdfPath) };
  }
  throw new Error(`「${file.name}」无法合并为 PDF`);
}

async function pptxMergeItem(file, workDir, index, signal) {
  if (file.ext === 'pptx') return fsp.readFile(file.path);
  if (file.ext === 'ppt' || file.ext === 'odp') {
    if (!ENV.officeCli) throw new Error('Office 引擎不可用，无法转换旧版 PPT');
    const out = await officeTo(file, 'pptx', workDir, index, signal);
    return fsp.readFile(out);
  }
  if (file.ext === 'pdf') {
    if (!ENV.officeCli) throw new Error('Office 引擎不可用，无法渲染 PDF');
    const pagesDir = path.join(workDir, `pdf-${index}`);
    const pages = await renderPages({
      cli: ENV.officeCli,
      input: file.path,
      outDir: pagesDir,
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
  if (isImageFile(file)) {
    const image = await normalizeImage(file, workDir, signal);
    return buildPptxFromImages(
      [{ data: image.buffer, width: image.width || 1600, height: image.height || 900 }],
      { title: stripExtension(file.name) },
    );
  }
  throw new Error(`「${file.name}」无法合并为 PPT`);
}

async function runMergeJob(job) {
  const files = job.fileIds.map((id) => uploads.get(id));
  if (files.some((file) => !file)) throw new Error('部分文件已被清理，请重新添加');
  if (!files.length) throw new Error('没有可合并的文件');

  job.status = 'running';
  job.startedAt = Date.now();
  job.message = '准备中…';
  job.progress = 0.02;
  job.controller = new AbortController();
  const { signal } = job.controller;

  const workDir = path.join(TMP, job.id);
  await fsp.mkdir(workDir, { recursive: true });
  const outExt = job.outputFormat === 'pptx' ? 'pptx' : 'pdf';
  const title = job.title || '合并文档';
  const outName = uniquePath(OUTPUTS, `${stripExtension(title)}.${outExt}`);

  try {
    let bytes;
    if (job.outputFormat === 'pptx') {
      const buffers = [];
      for (let i = 0; i < files.length; i++) {
        if (signal.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
        setProgress(job, 0.04 + (i / files.length) * 0.74, `处理 ${i + 1}/${files.length}：${files[i].name}`);
        buffers.push(await pptxMergeItem(files[i], workDir, i, signal));
      }
      setProgress(job, 0.86, '合并幻灯片…');
      bytes = mergePptx(
        buffers.map((buffer) => ({ buffer })),
        { title },
      );
    } else {
      const items = [];
      for (let i = 0; i < files.length; i++) {
        if (signal.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
        setProgress(job, 0.04 + (i / files.length) * 0.74, `处理 ${i + 1}/${files.length}：${files[i].name}`);
        items.push(await pdfMergeItem(files[i], workDir, i, signal));
      }
      setProgress(job, 0.86, '合并页面…');
      bytes = (await mergePdf(items, { title })).bytes;
    }

    if (signal.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
    await fsp.writeFile(outName, bytes);
    await registerOutput(
      job,
      outName,
      job.outputFormat === 'pptx'
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : 'application/pdf',
    );
  } catch (error) {
    if (job.status === 'cancelled' || error?.code === 'cancelled' || signal.aborted) {
      job.status = 'cancelled';
      job.error = '已取消';
    } else {
      job.status = 'error';
      job.error = friendlyError(error);
      job.message = '';
    }
    try {
      if (fs.existsSync(outName)) await fsp.unlink(outName);
    } catch {
      /* ignore */
    }
  } finally {
    job.finishedAt = Date.now();
    try {
      await fsp.rm(workDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/* -------------------------------------------------------------------- zip */

async function makeZip(outputIds) {
  const records = outputIds.map((id) => outputs.get(id)).filter(Boolean);
  if (!records.length) throw new Error('没有可打包的文件');
  const entries = records.map((record) => ({
    name: record.name,
    data: fs.readFileSync(record.path),
    date: new Date(record.createdAt),
  }));
  const zipName = `格式工坊-${new Date().toISOString().slice(0, 10)}.zip`;
  const zipPath = uniquePath(OUTPUTS, zipName);
  await fsp.writeFile(zipPath, createZip(entries));
  const stat = await fsp.stat(zipPath);
  const record = {
    id: crypto.randomUUID(),
    path: zipPath,
    name: path.basename(zipPath),
    size: stat.size,
    mime: 'application/zip',
    createdAt: Date.now(),
  };
  outputs.set(record.id, record);
  return record;
}

/* ------------------------------------------------------------------ cleanup */

async function cleanupOld() {
  const now = Date.now();
  const rules = [
    [UPLOADS, 24 * 3600 * 1000],
    [TMP, 12 * 3600 * 1000],
    [OUTPUTS, 72 * 3600 * 1000],
  ];
  for (const [dir, maxAge] of rules) {
    try {
      for (const name of await fsp.readdir(dir)) {
        const full = path.join(dir, name);
        try {
          const stat = await fsp.stat(full);
          if (now - stat.mtimeMs > maxAge) await fsp.rm(full, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }
}

/* ------------------------------------------------------------------ routes */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC, rel);
  if (!filePath.startsWith(PUBLIC + path.sep) && filePath !== path.join(PUBLIC, 'index.html')) {
    return fail(res, 403, '禁止访问');
  }
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) return fail(res, 404, 'Not found');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=60',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    fail(res, 404, 'Not found');
  }
}

async function handle(req, res, url) {
  const pathname = decodeURIComponent(url.pathname);

  if (pathname.startsWith('/api/')) {
    if (req.method === 'GET' && pathname === '/api/env') {
      return json(res, 200, {
        ffmpeg: { available: Boolean(ENV.ffmpeg), version: ENV.ffmpegVersion, path: ENV.ffmpeg || '' },
        office: { available: Boolean(ENV.officeCli), version: ENV.officeVersion },
        limits: { maxUploadBytes: MAX_UPLOAD },
        outputDir: OUTPUTS,
        platform: process.platform,
        themes: Object.entries(THEMES).map(([id, theme]) => ({ id, label: theme.label, accent: theme.accent })),
        ratios: ['16:9', '4:3'],
      });
    }

    if (req.method === 'POST' && pathname === '/api/upload') {
      const name = sanitizeName(url.searchParams.get('name') || 'file');
      const id = crypto.randomUUID();
      const ext = extensionOf(name);
      const stored = path.join(UPLOADS, `${id}${ext ? `.${ext}` : ''}`);
      const size = await streamToFile(req, stored, MAX_UPLOAD);
      if (!size) {
        await fsp.unlink(stored).catch(() => {});
        return fail(res, 400, '空文件');
      }
      const file = {
        id,
        name,
        ext,
        size,
        path: stored,
        createdAt: Date.now(),
        targets: [],
      };
      try {
        await analyze(file);
      } catch (error) {
        await fsp.unlink(stored).catch(() => {});
        return fail(res, error.status || 400, error.message || '无法识别文件');
      }
      if (file.coverPath) {
        uploads.set(file.id, file);
      } else {
        uploads.set(file.id, file);
      }
      return json(res, 200, { file: publicFile(file) });
    }

    const coverMatch = /^\/api\/cover\/([\w-]+)$/.exec(pathname);
    if (req.method === 'GET' && coverMatch) {
      const file = uploads.get(coverMatch[1]);
      if (!file?.coverPath) return fail(res, 404, '没有封面');
      const ext = path.extname(file.coverPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': ext === '.png' ? 'image/png' : 'image/jpeg',
        'Cache-Control': 'public, max-age=3600',
      });
      return fs.createReadStream(file.coverPath).pipe(res);
    }

    if (req.method === 'POST' && pathname === '/api/convert') {
      const body = await readJson(req);
      const file = uploads.get(body.fileId);
      if (!file) return fail(res, 404, '文件不存在或已清理');
      const target = file.targets.find((t) => t.id === body.target);
      if (!target) return fail(res, 400, '不支持的目标格式');
      const quality = ['high', 'medium', 'low'].includes(body.quality) ? body.quality : 'high';
      const job = {
        id: crypto.randomUUID(),
        fileId: file.id,
        target: target.id,
        quality,
        status: 'queued',
        progress: 0,
        message: '排队中…',
        createdAt: Date.now(),
        output: null,
        error: '',
      };
      enqueue(job);
      return json(res, 200, { job: publicJob(job) });
    }

    const jobMatch = /^\/api\/job\/([\w-]+)$/.exec(pathname);
    if (req.method === 'GET' && jobMatch) {
      const job = jobs.get(jobMatch[1]);
      if (!job) return fail(res, 404, '任务不存在');
      return json(res, 200, { job: publicJob(job) });
    }

    const cancelMatch = /^\/api\/job\/([\w-]+)\/cancel$/.exec(pathname);
    if (req.method === 'POST' && cancelMatch) {
      const job = jobs.get(cancelMatch[1]);
      if (!job) return fail(res, 404, '任务不存在');
      if (job.status === 'queued') {
        const at = queue.indexOf(job);
        if (at >= 0) queue.splice(at, 1);
        job.status = 'cancelled';
        job.error = '已取消';
      } else if (job.status === 'running') {
        job.status = 'cancelled';
        job.error = '已取消';
        job.controller?.abort();
      }
      return json(res, 200, { job: publicJob(job) });
    }

    if (req.method === 'POST' && pathname === '/api/merge') {
      const body = await readJson(req);
      const ids = Array.isArray(body.fileIds) ? body.fileIds.slice(0, 100) : [];
      if (!ids.length) return fail(res, 400, '请先添加要合并的文件');
      const files = ids.map((id) => uploads.get(id));
      if (files.some((file) => !file)) return fail(res, 404, '部分文件不存在或已被清理');

      const outputFormat = body.output === 'pptx' ? 'pptx' : 'pdf';
      const title = sanitizeName(body.title || (outputFormat === 'pptx' ? '合并演示文稿' : '合并文档')).slice(0, 80);
      const job = {
        id: crypto.randomUUID(),
        type: 'merge',
        fileIds: ids,
        outputFormat,
        title,
        status: 'queued',
        progress: 0,
        message: '排队中…',
        createdAt: Date.now(),
        output: null,
        error: '',
      };
      enqueue(job);
      return json(res, 200, { job: publicJob(job) });
    }

    if (req.method === 'POST' && pathname === '/api/generate-ppt') {
      const body = await readJson(req);
      const markdown = String(body.markdown || '').slice(0, 200_000);
      if (markdown.trim().length < 2) return fail(res, 400, '请先写一点内容');
      const outline = parseOutline(markdown, body.title);
      if (outline.slides.length < 2) return fail(res, 400, '内容太少，至少写一个要点或一页标题');

      const bytes = buildPptxFromOutline(outline, {
        theme: body.theme,
        ratio: body.ratio === '4:3' ? '4:3' : '16:9',
      });
      const fileBase = sanitizeName(outline.title || '演示文稿').slice(0, 60) || '演示文稿';
      const outPath = uniquePath(OUTPUTS, `${stripExtension(fileBase)}.pptx`);
      await fsp.writeFile(outPath, bytes);
      const stat = await fsp.stat(outPath);
      const record = {
        id: crypto.randomUUID(),
        path: outPath,
        name: path.basename(outPath),
        size: stat.size,
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        createdAt: Date.now(),
      };
      outputs.set(record.id, record);
      return json(res, 200, { output: publicOutput(record), slideCount: outline.slides.length, title: outline.title });
    }

    const downloadMatch = /^\/api\/download\/([\w-]+)$/.exec(pathname);
    if (req.method === 'GET' && downloadMatch) {
      const record = outputs.get(downloadMatch[1]);
      if (!record) return fail(res, 404, '文件不存在或已清理');
      const stat = await fsp.stat(record.path).catch(() => null);
      if (!stat) return fail(res, 404, '文件已被删除');
      const inline = url.searchParams.get('inline') === '1';
      const encoded = encodeURIComponent(record.name);
      res.writeHead(200, {
        'Content-Type': record.mime || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`,
        'Cache-Control': 'no-store',
      });
      return fs.createReadStream(record.path).pipe(res);
    }

    if (req.method === 'POST' && pathname === '/api/zip') {
      const body = await readJson(req);
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 500) : [];
      const record = await makeZip(ids);
      return json(res, 200, { output: publicOutput(record) });
    }

    if (req.method === 'POST' && pathname === '/api/reveal') {
      const body = await readJson(req);
      const record = outputs.get(body.id);
      if (!record) return fail(res, 404, '文件不存在');
      revealInExplorer(record.path);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/open-output') {
      spawn('explorer.exe', [OUTPUTS], { stdio: 'ignore', detached: false }).on('error', () => {});
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/clear') {
      const body = await readJson(req);
      const ids = Array.isArray(body.fileIds) ? body.fileIds : [];
      for (const id of ids) {
        const file = uploads.get(id);
        if (file) {
          await fsp.rm(file.path, { force: true }).catch(() => {});
          if (file.coverPath) await fsp.rm(file.coverPath, { force: true }).catch(() => {});
          uploads.delete(id);
        }
      }
      return json(res, 200, { ok: true });
    }

    return fail(res, 404, '接口不存在');
  }

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
  return fail(res, 405, 'Method not allowed');
}

function revealInExplorer(filePath) {
  try {
    const child = spawn('explorer.exe', [`/select,${filePath}`], { stdio: 'ignore', detached: false });
    child.on('error', () => {
      spawn('explorer.exe', [path.dirname(filePath)], { stdio: 'ignore', detached: false }).on('error', () => {});
    });
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------- start */

function localHost(hostHeader) {
  if (!hostHeader) return true;
  const host = hostHeader.split(':')[0].replace(/^\[|\]$/g, '');
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

const server = http.createServer((req, res) => {
  if (!localHost(req.headers.host)) return fail(res, 403, 'Forbidden');
  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) return fail(res, 403, 'Forbidden');
    } catch {
      return fail(res, 403, 'Forbidden');
    }
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  handle(req, res, url).catch((error) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    fail(res, error.status || 500, error.message || '服务器错误');
  });
});

async function findPort(start = 8899) {
  for (let port = start; port < start + 50; port++) {
    const ok = await new Promise((resolve) => {
      const probe = http.createServer();
      probe.once('error', () => resolve(false));
      probe.listen(port, '127.0.0.1', () => {
        probe.close(() => resolve(true));
      });
    });
    if (ok) return port;
  }
  return 0;
}

async function boot() {
  if (ENV.ffmpeg) {
    const res = await run(ENV.ffmpeg, ['-hide_banner', '-version'], { tmpDir: TMP, timeoutMs: 10_000 }).catch(() => null);
    ENV.ffmpegVersion = res?.stdout?.split('\n')[0]?.replace(/^ffmpeg version\s*/i, '').split(' Copyright')[0] || 'FFmpeg';
  }
  if (ENV.officeCli) {
    const res = await run(process.execPath, [ENV.officeCli, 'capabilities'], { tmpDir: TMP, timeoutMs: 20_000 }).catch(() => null);
    try {
      ENV.officeVersion = JSON.parse(res?.stdout || '{}').runtime?.version || 'ready';
    } catch {
      ENV.officeVersion = 'ready';
    }
  }

  await cleanupOld();

  const port = Number(process.env.PORT) || (await findPort());
  server.listen(port, '127.0.0.1', () => {
    const address = `http://127.0.0.1:${port}`;
    console.log(`\n  格式工坊 FormatForge`);
    console.log(`  ${address}`);
    console.log(`  FFmpeg: ${ENV.ffmpeg || '未找到'}  |  Office: ${ENV.officeCli ? '就绪' : '未找到'}`);
    console.log(`  输出目录: ${OUTPUTS}\n`);
    if (!ARGS.has('--no-open')) {
      spawn('cmd', ['/c', 'start', '', address], { stdio: 'ignore', detached: true }).on('error', () => {});
    }
  });
}

boot();

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
