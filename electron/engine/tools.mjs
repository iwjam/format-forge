/**
 * Locating the external engines a machine may or may not have.
 *
 * Everything here is best-effort: the app must start and stay useful even when
 * FFmpeg or LibreOffice are missing. The UI reads this report and only offers
 * the conversions that can actually run.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { run } from './lib/ffmpeg.mjs';

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function listDirs(value) {
  return String(value || '')
    .split(path.delimiter)
    .filter(Boolean);
}

function inPath(names) {
  for (const dir of listDirs(process.env.PATH)) {
    for (const name of names) {
      const candidate = path.join(dir, IS_WIN ? `${name}.exe` : name);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

/** FFmpeg shipped next to the app (resources/bin) — how release builds bundle it. */
function bundled(name) {
  const roots = [process.resourcesPath, path.join(process.resourcesPath || '', 'app.asar.unpacked')].filter(Boolean);
  for (const root of roots) {
    for (const sub of ['bin', 'vendor', '']) {
      const candidate = path.join(root, sub, IS_WIN ? `${name}.exe` : name);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

function wingetPackage(name) {
  if (!IS_WIN) return null;
  const root = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  let entries = [];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!/ffmpeg/i.test(entry)) continue;
    const packageDir = path.join(root, entry);
    let subdirs = [];
    try {
      subdirs = fs.readdirSync(packageDir);
    } catch {
      continue;
    }
    for (const sub of subdirs) {
      const candidate = path.join(packageDir, sub, 'bin', IS_WIN ? `${name}.exe` : name);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

function commonPaths(name) {
  const candidates = [];
  if (IS_WIN) {
    candidates.push(`C:\\ffmpeg\\bin\\${name}.exe`, `C:\\Program Files\\ffmpeg\\bin\\${name}.exe`);
  } else if (IS_MAC) {
    candidates.push(`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`);
  } else {
    candidates.push(`/usr/bin/${name}`, `/usr/local/bin/${name}`);
  }
  return candidates.find(isFile) || null;
}

function locateFfmpeg(name, envKey) {
  const override = process.env[envKey];
  if (override && isFile(override)) return override;
  return bundled(name) || inPath([name]) || wingetPackage(name) || commonPaths(name);
}

function sofficeCandidates() {
  const list = [];
  if (process.env.FORMATFORGE_SOFFICE) list.push(process.env.FORMATFORGE_SOFFICE);
  if (IS_WIN) {
    list.push(
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    );
  } else if (IS_MAC) {
    list.push('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  } else {
    list.push('/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice', '/snap/bin/libreoffice');
  }
  const fromPath = inPath(['soffice', 'libreoffice']);
  if (fromPath) list.unshift(fromPath);
  return list.filter(Boolean);
}

/** The DeepSeek Harness build ships a LibreOffice kit; use it when present. */
function harnessOfficeCli() {
  const bases = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness'),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'DeepSeek Harness'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'DeepSeek Harness'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'DeepSeek Harness'),
  ].filter(Boolean);
  for (const base of bases) {
    const candidate = path.join(
      base,
      'resources',
      'app.asar.unpacked',
      'dsh',
      'node_modules',
      '@deepseek-ai',
      'libreoffice-kit',
      'lib',
      'cli.js',
    );
    if (isFile(candidate)) return candidate;
  }
  return null;
}

let cached = null;

/**
 * @returns {{
 *   ffmpeg: string|null, ffprobe: string|null,
 *   office: {kind:'libreoffice'|'harness', path:string}|null,
 *   officeCli: string|null, platform: string, arch: string,
 *   versions: {ffmpeg:string}, checkedAt:number
 * }}
 */
export async function detectTools({ force = false } = {}) {
  if (cached && !force) return cached;

  const ffmpeg = locateFfmpeg('ffmpeg', 'FORMATFORGE_FFMPEG');
  const ffprobe = locateFfmpeg('ffprobe', 'FORMATFORGE_FFPROBE');
  const cli = harnessOfficeCli();
  const soffice = sofficeCandidates().find(isFile) || null;

  const office = soffice
    ? { kind: 'libreoffice', path: soffice }
    : cli
      ? { kind: 'harness', path: cli }
      : null;

  let ffmpegVersion = '';
  if (ffmpeg) {
    try {
      const result = await run(ffmpeg, ['-version'], { tmpDir: os.tmpdir(), timeoutMs: 8000 });
      const match = /ffmpeg version (\S+)/i.exec(result.stdout || result.stderr || '');
      ffmpegVersion = match ? match[1] : '';
    } catch {
      ffmpegVersion = '';
    }
  }

  cached = {
    ffmpeg,
    ffprobe,
    office,
    officeCli: office?.kind === 'harness' ? office.path : null,
    versions: { ffmpeg: ffmpegVersion },
    platform: process.platform,
    arch: process.arch,
    checkedAt: Date.now(),
  };
  return cached;
}

export function clearToolCache() {
  cached = null;
}
