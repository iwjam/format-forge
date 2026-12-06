/**
 * Document scanning: find the page in a photo, straighten it, clean it up and
 * write a multi-page PDF. All pixel work happens locally in the main process;
 * FFmpeg is only used to decode/encode images.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { run, probeFile } from './lib/ffmpeg.mjs';
import { deliverFile } from './output.mjs';
import { sanitizeName } from './convert.mjs';

const require = createRequire(import.meta.url);
const { PDFDocument } = require('./lib/vendor/pdf-lib.cjs');

const DETECT_MAX = 420;
const PAGE_LONG_EDGE = 2200;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

async function decodeRgb(filePath, tools, workDir, maxLongEdge) {
  const probe = await probeFile(tools.ffprobe, filePath);
  const width = probe.width;
  const height = probe.height;
  if (!width || !height) throw new Error('读不出这张图片的尺寸');
  const scale = Math.min(1, maxLongEdge / Math.max(width, height));
  const outW = Math.max(2, Math.round(width * scale));
  const outH = Math.max(2, Math.round(height * scale));
  const rawPath = path.join(workDir, `raw-${crypto.randomUUID()}.rgb`);
  await run(
    tools.ffmpeg,
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', filePath, '-vf', `scale=${outW}:${outH}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', rawPath],
    { tmpDir: workDir },
  );
  const data = await fsp.readFile(rawPath);
  await fsp.unlink(rawPath).catch(() => {});
  return { width: outW, height: outH, data };
}

function borderColor({ width, height, data }) {
  const buckets = [0, 0, 0];
  let count = 0;
  const push = (x, y) => {
    const offset = (y * width + x) * 3;
    buckets[0] += data[offset];
    buckets[1] += data[offset + 1];
    buckets[2] += data[offset + 2];
    count += 1;
  };
  for (let x = 0; x < width; x += 2) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 2) {
    push(0, y);
    push(width - 1, y);
  }
  return buckets.map((value) => value / Math.max(1, count));
}

function distance(data, offset, color) {
  return Math.abs(data[offset] - color[0]) + Math.abs(data[offset + 1] - color[1]) + Math.abs(data[offset + 2] - color[2]);
}

/** Largest bright-on-dark (or dark-on-light) blob, then its four extreme corners. */
export function detectCorners(image) {
  const { width, height, data } = image;
  const background = borderColor(image);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      const brightness = (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
      const backgroundBrightness = (background[0] + background[1] + background[2]) / 3;
      const contrasts = Math.abs(brightness - backgroundBrightness) > 34;
      const differs = distance(data, offset, background) > 70;
      if (contrasts || differs) mask[y * width + x] = 1;
    }
  }

  // 3×3 majority filter removes noise from the desk texture
  const cleaned = new Uint8Array(mask.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) sum += mask[(y + dy) * width + x + dx];
      }
      cleaned[y * width + x] = sum >= 5 ? 1 : 0;
    }
  }

  const visited = new Uint8Array(cleaned.length);
  const stack = [];
  let best = null;
  let bestArea = 0;
  const minArea = width * height * 0.04;

  for (let start = 0; start < cleaned.length; start += 1) {
    if (!cleaned[start] || visited[start]) continue;
    stack.length = 0;
    stack.push(start);
    visited[start] = 1;
    let area = 0;
    let minSum = Infinity;
    let maxSum = -Infinity;
    let minDiff = Infinity;
    let maxDiff = -Infinity;
    let tl = null;
    let tr = null;
    let br = null;
    let bl = null;
    while (stack.length) {
      const index = stack.pop();
      const x = index % width;
      const y = (index - x) / width;
      area += 1;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = [x, y];
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = [x, y];
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = [x, y];
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = [x, y];
      }
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const neighbour = ny * width + nx;
        if (cleaned[neighbour] && !visited[neighbour]) {
          visited[neighbour] = 1;
          stack.push(neighbour);
        }
      }
    }
    if (area > bestArea && area > minArea && tl && tr && br && bl) {
      bestArea = area;
      best = [tl, tr, br, bl];
    }
  }

  const fallback = [
    [width * 0.06, height * 0.04],
    [width * 0.94, height * 0.04],
    [width * 0.94, height * 0.96],
    [width * 0.06, height * 0.96],
  ];
  const quad = best || fallback;
  return quad.map(([x, y]) => [clamp(x / width, 0, 1), clamp(y / height, 0, 1)]);
}

function solveLinear(matrix, vector) {
  const size = vector.length;
  const a = matrix.map((row, index) => [...row, vector[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (Math.abs(a[pivot][column]) < 1e-9) throw new Error('透视变换不可用');
    [a[column], a[pivot]] = [a[pivot], a[column]];
    const divisor = a[column][column];
    for (let col = column; col <= size; col += 1) a[column][col] /= divisor;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = a[row][column];
      if (!factor) continue;
      for (let col = column; col <= size; col += 1) a[row][col] -= factor * a[column][col];
    }
  }
  return a.map((row) => row[size]);
}

function homography(destination, source) {
  // maps destination rectangle corners -> source quad corners
  const matrix = [];
  const vector = [];
  for (let index = 0; index < 4; index += 1) {
    const [u, v] = destination[index];
    const [x, y] = source[index];
    matrix.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    vector.push(x);
    matrix.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    vector.push(y);
  }
  const h = solveLinear(matrix, vector);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function warpImage(image, corners, outputWidth, outputHeight) {
  const { width, height, data } = image;
  const source = corners.map(([nx, ny]) => [nx * width, ny * height]);
  const destination = [
    [0, 0],
    [outputWidth, 0],
    [outputWidth, outputHeight],
    [0, outputHeight],
  ];
  const [h11, h12, h13, h21, h22, h23, h31, h32] = homography(destination, source);
  const out = Buffer.allocUnsafe(outputWidth * outputHeight * 3);
  for (let y = 0; y < outputHeight; y += 1) {
    for (let x = 0; x < outputWidth; x += 1) {
      const denominator = h31 * x + h32 * y + 1;
      const sx = (h11 * x + h12 * y + h13) / denominator;
      const sy = (h21 * x + h22 * y + h23) / denominator;
      const offset = (y * outputWidth + x) * 3;
      if (sx < 0 || sy < 0 || sx >= width - 1 || sy >= height - 1) {
        out[offset] = out[offset + 1] = out[offset + 2] = 255;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * width + x0) * 3;
      const i10 = i00 + 3;
      const i01 = i00 + width * 3;
      const i11 = i01 + 3;
      for (let channel = 0; channel < 3; channel += 1) {
        const top = data[i00 + channel] * (1 - fx) + data[i10 + channel] * fx;
        const bottom = data[i01 + channel] * (1 - fx) + data[i11 + channel] * fx;
        out[offset + channel] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { width: outputWidth, height: outputHeight, data: out };
}

function integralGray(image) {
  const { width, height, data } = image;
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      const gray = 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
      rowSum += gray;
      integral[(y + 1) * (width + 1) + (x + 1)] = integral[y * (width + 1) + (x + 1)] + rowSum;
    }
  }
  return integral;
}

function boxAverage(integral, width, height, x, y, radius) {
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(width - 1, x + radius);
  const y1 = Math.min(height - 1, y + radius);
  const stride = width + 1;
  const sum =
    integral[(y1 + 1) * stride + (x1 + 1)] -
    integral[y0 * stride + (x1 + 1)] -
    integral[(y1 + 1) * stride + x0] +
    integral[y0 * stride + x0];
  return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
}

/** Illumination flattening + one of three output looks. */
export function enhanceImage(image, mode = 'enhance') {
  const { width, height, data } = image;
  const integral = integralGray(image);
  const radius = Math.max(12, Math.round(Math.min(width, height) / 22));
  const out = Buffer.allocUnsafe(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      const local = Math.max(24, boxAverage(integral, width, height, x, y, radius));
      const gain = clamp(190 / local, 0.6, 2.6);
      let r = data[offset] * gain;
      let g = data[offset + 1] * gain;
      let b = data[offset + 2] * gain;
      if (mode === 'bw') {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const localGray = Math.max(20, boxAverage(integral, width, height, x, y, 12) * gain);
        const value = gray < localGray * 0.86 ? 0 : 255;
        out[offset] = out[offset + 1] = out[offset + 2] = value;
        continue;
      }
      if (mode === 'gray') {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const value = clamp((gray - 18) * 1.12, 0, 255);
        out[offset] = out[offset + 1] = out[offset + 2] = value;
        continue;
      }
      r = clamp((r - 8) * 1.06, 0, 255);
      g = clamp((g - 8) * 1.06, 0, 255);
      b = clamp((b - 8) * 1.06, 0, 255);
      out[offset] = r;
      out[offset + 1] = g;
      out[offset + 2] = b;
    }
  }
  return { width, height, data: out };
}

export async function encodeScanJpeg(image, target, tools, workDir) {  const rawPath = path.join(workDir, `raw-${crypto.randomUUID()}.rgb`);
  await fsp.writeFile(rawPath, image.data);
  await run(
    tools.ffmpeg,
    ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${image.width}x${image.height}`, '-i', rawPath, '-q:v', '3', target],
    { tmpDir: workDir },
  );
  await fsp.unlink(rawPath).catch(() => {});
}

/**
 * Detect page corners in a photo.
 * @returns {Promise<{corners:number[][], width:number, height:number}>}
 */
export async function detectDocument({ filePath, tools, workDir }) {
  const image = await decodeRgb(filePath, tools, workDir, DETECT_MAX);
  const corners = detectCorners(image);
  return { corners, width: image.width, height: image.height };
}

/**
 * Produce a straightened, cleaned page.
 */
export async function renderScanPage({ filePath, corners, filter = 'enhance', maxLongEdge = PAGE_LONG_EDGE, tools, workDir }) {
  const image = await decodeRgb(filePath, tools, workDir, maxLongEdge);
  const quad = (corners && corners.length === 4 ? corners : detectCorners(image)).map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]);
  const widthTop = Math.hypot((quad[1][0] - quad[0][0]) * image.width, (quad[1][1] - quad[0][1]) * image.height);
  const heightLeft = Math.hypot((quad[3][0] - quad[0][0]) * image.width, (quad[3][1] - quad[0][1]) * image.height);
  const aspect = heightLeft > 0 ? widthTop / heightLeft : 1 / 1.414;
  let outputWidth;
  let outputHeight;
  if (aspect >= 1) {
    outputWidth = Math.min(PAGE_LONG_EDGE, Math.max(600, Math.round(widthTop)));
    outputHeight = Math.round(outputWidth / aspect);
  } else {
    outputHeight = Math.min(PAGE_LONG_EDGE, Math.max(600, Math.round(heightLeft)));
    outputWidth = Math.round(outputHeight * aspect);
  }
  outputWidth = Math.max(480, Math.min(PAGE_LONG_EDGE, outputWidth));
  outputHeight = Math.max(480, Math.min(PAGE_LONG_EDGE, outputHeight));

  const warped = warpImage(image, quad, outputWidth, outputHeight);
  const cleaned = enhanceImage(warped, filter);
  return cleaned;
}

export async function scanPreview({ filePath, corners, filter, tools, workDir }) {
  const page = await renderScanPage({ filePath, corners, filter, maxLongEdge: 1100, tools, workDir });
  const target = path.join(workDir, `preview-${crypto.randomUUID()}.jpg`);
  await encodeScanJpeg(page, target, tools, workDir);
  const buffer = await fsp.readFile(target);
  await fsp.unlink(target).catch(() => {});
  return `data:image/jpeg;base64,${buffer.toString('base64')}`;
}

/** Downscaled original, used as the corner-editing canvas. */
export async function photoPreview({ filePath, tools, workDir }) {
  const target = path.join(workDir, `photo-${crypto.randomUUID()}.jpg`);
  await run(
    tools.ffmpeg,
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', filePath, '-vf', 'scale=1200:-2', '-q:v', '4', target],
    { tmpDir: workDir },
  );
  const buffer = await fsp.readFile(target);
  await fsp.unlink(target).catch(() => {});
  return `data:image/jpeg;base64,${buffer.toString('base64')}`;
}

/**
 * @param {{pages:{path:string,corners:number[][],filter:string}[], name?:string}} request
 */
export async function exportScanPdf({ app, pages, name, outputDir, workDir, tools, onProgress }) {
  await fsp.mkdir(workDir, { recursive: true });
  const progress = (value, message) => onProgress?.(Math.max(0, Math.min(0.99, value)), message);
  const tempOut = path.join(workDir, `scan-${crypto.randomUUID()}.pdf`);
  const document = await PDFDocument.create();

  try {
    for (let index = 0; index < pages.length; index += 1) {
      progress(0.05 + (0.85 * index) / pages.length, `处理第 ${index + 1}/${pages.length} 页…`);
      const page = pages[index];
      const image = await renderScanPage({
        filePath: page.path,
        corners: page.corners,
        filter: page.filter || 'enhance',
        tools,
        workDir,
      });
      const jpegPath = path.join(workDir, `page-${index}-${crypto.randomUUID()}.jpg`);
      await encodeScanJpeg(image, jpegPath, tools, workDir);
      const jpeg = await document.embedJpg(await fsp.readFile(jpegPath));
      await fsp.unlink(jpegPath).catch(() => {});

      const landscape = image.width > image.height;
      const [width, height] = landscape ? [841.89, 595.28] : [595.28, 841.89];
      const pdfPage = document.addPage([width, height]);
      const scale = Math.min(width / image.width, height / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      pdfPage.drawImage(jpeg, {
        x: (width - drawWidth) / 2,
        y: (height - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight,
      });
    }

    document.setTitle(name || '扫描件');
    document.setCreator('格式工坊 FormatForge');
    const bytes = await document.save();
    await fsp.writeFile(tempOut, Buffer.from(bytes));
    progress(0.92, '写入 PDF…');
    const record = await deliverFile(app, tempOut, sanitizeName(name || '扫描件.pdf'), outputDir);
    progress(1, `完成 · ${record.name}`);
    return record;
  } catch (error) {
    await fsp.unlink(tempOut).catch(() => {});
    throw Object.assign(new Error(error?.message || String(error)), { code: error?.code || 'scan-failed' });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
