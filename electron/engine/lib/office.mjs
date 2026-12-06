/**
 * Office <-> PDF. Two possible engines:
 *  - a system LibreOffice install (`soffice --headless`), which is what most
 *    people downloading the app will have (or can install for free);
 *  - the LibreOffice kit that ships inside DeepSeek Harness on this machine.
 *
 * The kit can also rasterise PDF pages; plain `soffice` cannot do that page by
 * page, so `renderPages` stays kit-only and callers check before asking.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { run } from './ffmpeg.mjs';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function parseJsonLine(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].startsWith('{')) {
      try {
        return JSON.parse(lines[i]);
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
  const detail = String(result.stderr || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' ');
  return new Error(detail || fallback);
}

/**
 * @param {{office:{kind:string,path:string}|null}} tools
 * @param {{input:string, output:string, tmpDir:string, signal?:AbortSignal}} options
 */
export async function officeConvert({ office, input, output, tmpDir, signal, timeoutMs = 5 * 60 * 1000 }) {
  if (!office) throw new Error('未检测到 LibreOffice，无法转换 Office 文档');
  if (office.kind === 'harness') {
    return harnessConvert({ cli: office.path, input, output, tmpDir, signal, timeoutMs });
  }

  const ext = path.extname(output).slice(1).toLowerCase();
  const profile = path.join(tmpDir, `lo-profile-${Date.now()}`);
  const outDir = path.join(tmpDir, 'office-out');
  await fsp.mkdir(outDir, { recursive: true });
  await fsp.mkdir(profile, { recursive: true });

  const args = [
    '--headless',
    '--norestore',
    '--invisible',
    '--nodefault',
    `-env:UserInstallation=${pathToFileURL(profile).href}`,
    '--convert-to',
    ext,
    '--outdir',
    outDir,
    input,
  ];

  const result = await run(office.path, args, { tmpDir, signal, timeoutMs });
  if (result.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
  if (result.code !== 0) throw failure(result, 'LibreOffice 转换失败');

  // LibreOffice names the result after the input; find whatever it produced.
  let produced = path.join(outDir, `${path.basename(input, path.extname(input))}.${ext}`);
  if (!isFile(produced)) {
    const entries = await fsp.readdir(outDir).catch(() => []);
    const match = entries.find((name) => name.toLowerCase().endsWith(`.${ext}`));
    if (match) produced = path.join(outDir, match);
  }
  if (!isFile(produced)) {
    throw new Error(`LibreOffice 没有产出 ${ext.toUpperCase()} 文件，可能缺少对应的导出过滤器`);
  }
  await fsp.copyFile(produced, output);
  return { engine: 'libreoffice' };
}

async function harnessConvert({ cli, input, output, tmpDir, signal, timeoutMs }) {
  const result = await run(process.execPath, [cli, 'convert', '--input', input, '--output', output], {
    tmpDir,
    signal,
    timeoutMs,
    env: { ELECTRON_RUN_AS_NODE: '1' },
  });
  if (result.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
  if (result.code !== 0) throw failure(result, 'Office 转换失败');
  if (!isFile(output) || fs.statSync(output).size === 0) throw new Error('Office 引擎没有产出文件');
  return parseJsonLine(result.stdout) || { engine: 'harness' };
}

export async function renderPages({ cli, input, outDir, signal, tmpDir, timeoutMs = 5 * 60 * 1000 }) {
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  const result = await run(process.execPath, [cli, 'render', '--input', input, '--output-dir', outDir], {
    tmpDir,
    signal,
    timeoutMs,
    env: { ELECTRON_RUN_AS_NODE: '1' },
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
