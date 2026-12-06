/** Wrapper around the bundled LibreOffice Kit CLI (Office <-> PDF, PDF page rendering). */
import fs from 'node:fs';
import path from 'node:path';
import { run } from './ffmpeg.mjs';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function candidates() {
  const list = [];
  const env = process.env.FORMATFORGE_OFFICE_CLI;
  if (env) list.push(env);

  const bases = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness'),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'DeepSeek Harness'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'DeepSeek Harness'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'DeepSeek Harness'),
  ].filter(Boolean);

  for (const base of bases) {
    list.push(
      path.join(
        base,
        'resources',
        'app.asar.unpacked',
        'dsh',
        'node_modules',
        '@deepseek-ai',
        'libreoffice-kit',
        'lib',
        'cli.js',
      ),
    );
  }
  return list;
}

export function locateOfficeCli() {
  for (const file of candidates()) {
    if (isFile(file)) return file;
  }
  return null;
}

function parseJsonLine(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.startsWith('{')) {
      try {
        return JSON.parse(line);
      } catch {
        /* keep looking */
      }
    }
  }
  return null;
}

function failure(result, fallback) {
  const payload = parseJsonLine(result.stderr) || parseJsonLine(result.stdout);
  if (payload?.error) {
    const error = new Error(payload.error);
    error.code = payload.code || 'office';
    return error;
  }
  const detail = result.stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' ');
  return new Error(detail || fallback);
}

export async function officeConvert({ cli, input, output, signal, tmpDir, timeoutMs = 5 * 60 * 1000 }) {
  const result = await run(process.execPath, [cli, 'convert', '--input', input, '--output', output], {
    tmpDir,
    signal,
    timeoutMs,
  });
  if (result.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
  if (result.code !== 0) throw failure(result, 'Office 转换失败');
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
    throw new Error('Office 引擎没有产出文件');
  }
  return parseJsonLine(result.stdout) || {};
}

export async function renderPages({ cli, input, outDir, signal, tmpDir, timeoutMs = 5 * 60 * 1000 }) {
  // The kit creates outDir itself and rejects when it already exists.
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  const result = await run(process.execPath, [cli, 'render', '--input', input, '--output-dir', outDir], {
    tmpDir,
    signal,
    timeoutMs,
  });
  if (result.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
  if (result.code !== 0) throw failure(result, 'PDF 页面渲染失败');

  const payload = parseJsonLine(result.stdout);
  let images = Array.isArray(payload?.images) ? payload.images : null;

  if (!images) {
    const manifestPath = path.join(outDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      images = manifest.images;
    }
  }
  if (!images || !images.length) throw new Error('PDF 没有可渲染的页面');

  return images.map((item) => ({
    path: item.path,
    page: item.page,
    width: item.width,
    height: item.height,
  }));
}
