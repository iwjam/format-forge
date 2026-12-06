/**
 * Read a single reference cover and turn it into a style profile.
 *
 * Supports a .pptx (theme colours, fonts, slide size, first-slide text) and a
 * plain image (palette extracted from the pixels). The profile feeds the deck
 * generator so new pages continue the customer's cover instead of inventing a
 * new look.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readZip } from './lib/zip.mjs';
import { probeFile, run } from './lib/ffmpeg.mjs';

function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  return [parseInt(value.slice(0, 2), 16) || 0, parseInt(value.slice(2, 4), 16) || 0, parseInt(value.slice(4, 6), 16) || 0];
}

function rgbToHex([r, g, b]) {
  return [r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function mixHex(a, b, t) {
  const first = hexToRgb(a);
  const second = hexToRgb(b);
  return rgbToHex(first.map((value, index) => value * (1 - t) + second[index] * t));
}

function luminance(hex) {
  const channels = hexToRgb(hex).map((value) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const first = luminance(a);
  const second = luminance(b);
  const light = Math.max(first, second);
  const dark = Math.min(first, second);
  return (light + 0.05) / (dark + 0.05);
}

function saturation(hex) {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function schemeColor(xml, tag) {
  const block = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(xml || '');
  if (!block) return null;
  const srgb = /<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(block[1]);
  if (srgb) return srgb[1].toUpperCase();
  const sys = /<a:sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/.exec(block[1]);
  return sys ? sys[1].toUpperCase() : null;
}

function fontOf(xml, tag) {
  const block = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(xml || '');
  if (!block) return '';
  const latin = /<a:latin typeface="([^"]+)"/.exec(block[1]);
  const ea = /<a:ea typeface="([^"]+)"/.exec(block[1]);
  return (ea && ea[1]) || (latin && latin[1]) || '';
}

function textOfSlide(xml) {
  const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) => match[1].trim()).filter(Boolean);
  const title = runs[0] || '';
  const subtitle = runs.find((text, index) => index > 0 && text !== title) || '';
  return { title, subtitle };
}

function analyzePptx(buffer) {
  const entries = readZip(buffer);
  const themeXml = entries.get('ppt/theme/theme1.xml')?.toString('utf8') || '';
  const presentationXml = entries.get('ppt/presentation.xml')?.toString('utf8') || '';
  const slideNames = [...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort();
  const slideXml = slideNames.length ? entries.get(slideNames[0]).toString('utf8') : '';

  const sizeMatch = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(presentationXml);
  const width = sizeMatch ? Number(sizeMatch[1]) : 12192000;
  const height = sizeMatch ? Number(sizeMatch[2]) : 6858000;

  // Prefer the colours actually used on the first slide; themes are often left at
  // Office defaults even when the slide itself is fully customised.
  const used = [...slideXml.matchAll(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g)].map((match) => match[1].toUpperCase());
  const frequency = new Map();
  for (const hex of used) frequency.set(hex, (frequency.get(hex) || 0) + 1);
  const ranked = [...frequency.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);

  const slideBg = /<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(slideXml);
  const paper = (slideBg && slideBg[1].toUpperCase()) || ranked[0] || schemeColor(themeXml, 'lt1') || 'FFFFFF';

  const ink =
    ranked
      .filter((hex) => hex !== paper && contrast(hex, paper) >= 4.5)
      .sort((a, b) => luminance(a) - luminance(b))[0] ||
    schemeColor(themeXml, 'dk1') ||
    (contrast('000000', paper) > contrast('FFFFFF', paper) ? '000000' : 'FFFFFF');

  const accent =
    ranked
      .filter((hex) => hex !== paper && hex !== ink && saturation(hex) > 0.25 && contrast(hex, paper) > 1.5)
      .sort((a, b) => saturation(b) * (frequency.get(b) || 1) - saturation(a) * (frequency.get(a) || 1))[0] ||
    schemeColor(themeXml, 'accent1') ||
    '1677FF';

  const runFonts = [...slideXml.matchAll(/<a:latin typeface="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((name) => name && !name.startsWith('+'));
  const runFont = runFonts[0] || '';

  const { title, subtitle } = textOfSlide(slideXml);
  const sizes = [...slideXml.matchAll(/<a:rPr[^>]*\bsz="(\d+)"/g)].map((match) => Number(match[1]) / 100);
  const titleSize = sizes.length ? Math.max(...sizes) : 40;

  return {
    source: 'pptx',
    width,
    height,
    colors: {
      paper,
      ink,
      accent,
      muted: mixHex(ink, paper, 0.45),
      soft: mixHex(accent, paper, 0.86),
    },
    fonts: {
      heading: runFont || fontOf(themeXml, 'majorFont') || 'Microsoft YaHei',
      body: runFont || fontOf(themeXml, 'minorFont') || 'Microsoft YaHei',
    },
    titleSize,
    title,
    subtitle,
  };
}

async function analyzeImage(filePath, tools, workDir) {
  let width = 0;
  let height = 0;
  if (tools?.ffprobe) {
    try {
      const probe = await probeFile(tools.ffprobe, filePath);
      width = probe.width;
      height = probe.height;
    } catch {
      /* dimensions are optional */
    }
  }
  if (!tools?.ffmpeg) throw new Error('读取图片配色需要 FFmpeg');
  const rawPath = path.join(workDir, `cover-${randomUUID()}.rgb`);
  await run(tools.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', filePath, '-vf', 'scale=48:-1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', rawPath], {
    tmpDir: workDir,
  });
  const buffer = await fs.readFile(rawPath);
  await fs.unlink(rawPath).catch(() => {});

  const counts = new Map();
  for (let i = 0; i + 2 < buffer.length; i += 3) {
    const key = `${buffer[i] >> 4}-${buffer[i + 1] >> 4}-${buffer[i + 2] >> 4}`;
    const entry = counts.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    entry.r += buffer[i];
    entry.g += buffer[i + 1];
    entry.b += buffer[i + 2];
    entry.n += 1;
    counts.set(key, entry);
  }
  const total = buffer.length / 3 || 1;
  const clusters = [...counts.values()]
    .map((entry) => ({
      hex: rgbToHex([entry.r / entry.n, entry.g / entry.n, entry.b / entry.n]),
      share: entry.n / total,
    }))
    .sort((a, b) => b.share - a.share);

  const bg = clusters[0].hex;
  const ink =
    clusters
      .filter((cluster) => cluster.share > 0.015 && contrast(cluster.hex, bg) >= 3.5)
      .sort((a, b) => contrast(b.hex, bg) - contrast(a.hex, bg))[0]?.hex || (luminance(bg) > 0.4 ? '1F2329' : 'F5F6F7');
  const accent =
    clusters
      .filter((cluster) => cluster.share > 0.01 && contrast(cluster.hex, bg) > 1.6 && saturation(cluster.hex) > 0.35)
      .sort((a, b) => saturation(b.hex) * b.share - saturation(a.hex) * a.share)[0]?.hex || mixHex(ink, bg, 0.2);

  return {
    source: 'image',
    width,
    height,
    colors: {
      paper: bg,
      ink,
      accent,
      muted: mixHex(ink, bg, 0.45),
      soft: mixHex(accent, bg, 0.85),
    },
    fonts: { heading: 'Microsoft YaHei', body: 'Microsoft YaHei' },
    titleSize: 40,
    title: path.basename(filePath, path.extname(filePath)),
    subtitle: '',
  };
}

export async function analyzeCover(filePath, tools, workDir) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const name = path.basename(filePath, path.extname(filePath));
  if (ext === 'pptx') {
    const buffer = await fs.readFile(filePath);
    return { name, ...analyzePptx(buffer) };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext)) {
    await fs.mkdir(workDir, { recursive: true });
    return { name, ...(await analyzeImage(filePath, tools, workDir)) };
  }
  throw new Error('封面只支持 .pptx 或图片（PNG / JPG / WebP）');
}
