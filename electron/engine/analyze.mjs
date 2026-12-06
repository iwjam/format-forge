/**
 * Reading a file well enough to describe it and to know where it can go.
 * Nothing here converts anything — analysis is cheap and always safe to retry.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { extensionOf, kindFromExtension, targetsFor, defaultTarget } from './lib/formats.mjs';
import { probeFile } from './lib/ffmpeg.mjs';
import { isNcm, parseNcm } from './lib/ncm.mjs';

const NCM_TARGETS = [
  { id: 'mp3', label: 'MP3', desc: '兼容性最好', group: 'audio', kind: 'audio', ext: 'mp3', mime: 'audio/mpeg' },
  { id: 'flac', label: 'FLAC', desc: '无损原样导出', group: 'audio', kind: 'audio', ext: 'flac', mime: 'audio/flac' },
  { id: 'wav', label: 'WAV', desc: '未压缩 PCM', group: 'audio', kind: 'audio', ext: 'wav', mime: 'audio/wav' },
];

/** PDF page rendering needs the Harness office kit; don't offer dead targets. */
function availableTargets(kind, ext, tools) {
  const list = targetsFor(kind, ext);
  if (kind === 'document' && ext === 'pdf' && tools?.office?.kind !== 'harness') {
    return list.filter((target) => target.id !== 'pptx' && target.id !== 'pngzip');
  }
  return list;
}

export function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function sniffNcm(buffer) {
  return buffer.length > 16 && buffer.toString('latin1', 0, 8) === 'CTENFDAM';
}

/**
 * @param {string} filePath
 * @param {{ffprobe:string|null, ffmpeg:string|null}} tools
 */
export async function analyzeFile(filePath, tools) {
  const stat = await fsp.stat(filePath);
  const name = path.basename(filePath);
  const ext = extensionOf(name);
  const base = { path: filePath, name, ext, size: stat.size, mtime: stat.mtimeMs };

  // NCM containers don't announce themselves through the extension.
  if (ext === 'ncm' || (await headerLooksLikeNcm(filePath))) {
    try {
      const buffer = await fsp.readFile(filePath);
      if (sniffNcm(buffer)) {
        const parsed = parseNcm(buffer, { decodeAudio: false });
        const meta = parsed.meta || {};
        const bits = [parsed.ext.toUpperCase()];
        if (meta.artist) bits.push(String(meta.artist));
        if (meta.album) bits.push(String(meta.album));
        return {
          ...base,
          ext: 'ncm',
          kind: 'audio',
          ncm: true,
          nativeExt: parsed.ext,
          meta,
          summary: bits.join(' · '),
          targets: NCM_TARGETS.map((t) => ({ ...t })),
          defaultTarget: parsed.ext === 'flac' ? 'flac' : 'mp3',
        };
      }
    } catch (error) {
      return {
        ...base,
        kind: 'unknown',
        summary: 'NCM 无法解析',
        targets: [],
        defaultTarget: null,
        error: error?.message || String(error),
      };
    }
  }

  const kind = kindFromExtension(ext);
  if (kind === 'unknown') {
    return { ...base, kind, summary: ext ? ext.toUpperCase() : '未知格式', targets: [], defaultTarget: null };
  }

  const record = {
    ...base,
    kind,
    summary: ext.toUpperCase(),
    targets: availableTargets(kind, ext, tools),
    defaultTarget: defaultTarget(kind, ext),
  };

  if (kind === 'markdown' || kind === 'data' || kind === 'subtitle' || kind === 'document') {
    const label = {
      markdown: 'Markdown',
      data: 'JSON 数据',
      subtitle: '字幕',
      document: ext.toUpperCase(),
    }[kind];
    record.summary = label;
    return record;
  }

  if (!tools?.ffprobe) return record;

  try {
    const probe = await probeFile(tools.ffprobe, filePath);
    record.probe = {
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      sampleRate: probe.sampleRate,
      channels: probe.channels,
      bitrate: probe.bitrate,
      hasCover: probe.streams.some((s) => s.codec_type === 'video' && s.disposition?.attached_pic === 1),
    };
    record.duration = probe.duration;
    record.width = probe.width;
    record.height = probe.height;
    if (probe.hasVideo && kind !== 'image') record.kind = 'video';
    else if (probe.hasAudio && kind !== 'image') record.kind = 'audio';
    record.targets = availableTargets(record.kind, ext, tools);
    record.defaultTarget = defaultTarget(record.kind, ext);

    const bits = [];
    if (record.kind === 'video') {
      bits.push(`${probe.width}×${probe.height}`);
      if (probe.duration) bits.push(`${Math.round(probe.duration)} 秒`);
    } else if (record.kind === 'image') {
      bits.push(`${probe.width}×${probe.height}`);
    } else {
      if (probe.audioCodec) bits.push(String(probe.audioCodec).toUpperCase());
      if (probe.sampleRate) bits.push(`${(probe.sampleRate / 1000).toFixed(1)} kHz`);
      if (probe.duration) bits.push(`${Math.round(probe.duration)} 秒`);
    }
    record.summary = bits.join(' · ') || ext.toUpperCase();
  } catch {
    // A broken or exotic file still shows up; it just converts to an error later.
  }

  return record;
}

async function headerLooksLikeNcm(filePath) {
  let handle;
  try {
    handle = await fsp.open(filePath, 'r');
    const buffer = Buffer.alloc(8);
    await handle.read(buffer, 0, 8, 0);
    return buffer.toString('latin1') === 'CTENFDAM';
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}

/* ------------------------------------------------------------------ thumbs */

function thumbKey(filePath) {
  return crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);
}

/**
 * Make a small preview image for the queue: video frame, embedded cover, or the
 * image itself. Cached per path so re-adding a file costs nothing.
 * @returns {Promise<string|null>} absolute path to a PNG/JPG
 */
export async function makeThumb(cacheDir, file, tools) {
  if (!file?.path) return null;
  await fsp.mkdir(cacheDir, { recursive: true });
  const target = path.join(cacheDir, `${thumbKey(file.path)}-${Math.round(file.mtime || 0)}.jpg`);
  if (fs.existsSync(target)) return target;

  if (file.kind === 'image') return file.path;
  if (!tools?.ffmpeg) return null;

  const args = ['-hide_banner', '-nostdin', '-y'];
  if (file.kind === 'video') {
    args.push('-ss', '0.5', '-i', file.path, '-frames:v', '1', '-vf', 'scale=480:-2');
  } else if (file.kind === 'audio') {
    args.push('-i', file.path, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=320:-2');
  } else {
    return null;
  }
  args.push('-q:v', '4', target);

  const os = await import('node:os');
  const { run } = await import('./lib/ffmpeg.mjs');
  const result = await run(tools.ffmpeg, args, { tmpDir: os.tmpdir(), timeoutMs: 20000 });
  if (result.code !== 0 || !fs.existsSync(target)) return null;
  return target;
}
