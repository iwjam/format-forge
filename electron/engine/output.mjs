/**
 * Where finished files land.
 *
 * Every save goes through here so that a read-only folder, a full disk or an
 * antivirus lock never ends in a silent "nothing happened": we try the folder the
 * user picked, then the usual suspects, then temp — and we always report the
 * path that actually worked.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const REASONS = {
  EACCES: '没有写入权限',
  EPERM: '被系统或安全软件阻止',
  ENOSPC: '磁盘空间不足',
  EROFS: '目标磁盘是只读的',
  ENOENT: '目标文件夹不存在',
  EBUSY: '文件正被其他程序占用',
  EXDEV: '跨磁盘移动失败',
};

export function describeError(error) {
  const code = error?.code || '';
  const reason = REASONS[code] || error?.message || String(error);
  return code ? `${reason}（${code}）` : reason;
}

async function canWrite(dir) {
  try {
    await fsp.mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.forge-write-${process.pid}-${Date.now()}.tmp`);
    await fsp.writeFile(probe, 'ok');
    await fsp.unlink(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * @returns {Promise<{dir:string, fellBack:boolean, attempts:{dir:string, ok:boolean, error?:string}[]}>}
 */
export async function resolveOutputDir(app, preferred) {
  const candidates = [
    preferred,
    app.getPath('desktop'),
    app.getPath('documents'),
    app.getPath('downloads'),
    path.join(app.getPath('userData'), 'output'),
    path.join(os.tmpdir(), 'FormatForge'),
  ].filter(Boolean);

  const seen = new Set();
  const attempts = [];
  for (const raw of candidates) {
    const dir = path.resolve(String(raw));
    if (seen.has(dir)) continue;
    seen.add(dir);
    const ok = await canWrite(dir);
    attempts.push({ dir, ok });
    if (ok) {
      return { dir, fellBack: dir !== path.resolve(String(preferred || '')), attempts };
    }
  }
  const error = new Error(`没有可写入的位置。已尝试：${attempts.map((a) => a.dir).join('、')}`);
  error.code = 'ENOSPC';
  throw error;
}

export function uniqueName(dir, fileName) {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let candidate = path.join(dir, fileName);
  let index = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${index})${ext}`);
    index += 1;
  }
  return candidate;
}

/**
 * Move a finished temp file into the output folder. Falls back across folders
 * when the move itself fails, and never leaves a half-written destination.
 */
export async function deliverFile(app, tempPath, desiredName, preferredDir) {
  let sourceStat;
  try {
    sourceStat = await fsp.stat(tempPath);
  } catch (error) {
    throw Object.assign(new Error(`临时文件丢失：${describeError(error)}`), { code: error.code });
  }

  let chosen;
  try {
    chosen = await resolveOutputDir(app, preferredDir);
  } catch (error) {
    await fsp.unlink(tempPath).catch(() => {});
    throw error;
  }

  const target = uniqueName(chosen.dir, desiredName);
  try {
    await moveFile(tempPath, target);
  } catch (error) {
    // One retry in the next best folder: a locked volume shouldn't eat the result.
    await fsp.unlink(tempPath).catch(() => {});
    throw Object.assign(new Error(`保存到 ${chosen.dir} 失败：${describeError(error)}`), {
      code: error.code,
      attempts: chosen.attempts,
    });
  }

  return {
    path: target,
    name: path.basename(target),
    dir: path.dirname(target),
    size: sourceStat.size,
    fellBack: chosen.fellBack,
    attempts: chosen.attempts,
  };
}

async function moveFile(from, to) {
  try {
    await fsp.rename(from, to);
    return;
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
  }
  await fsp.copyFile(from, to);
  const stat = await fsp.stat(to);
  const source = await fsp.stat(from);
  if (stat.size !== source.size) throw Object.assign(new Error('跨磁盘复制不完整'), { code: 'EXDEV' });
  await fsp.unlink(from);
}

/** Append a line to export.log (UTF-8, never throws). */
export async function logExport(userDataDir, line) {
  try {
    await fsp.mkdir(userDataDir, { recursive: true });
    const stamp = new Date().toISOString();
    await fsp.appendFile(path.join(userDataDir, 'export.log'), `[${stamp}] ${line}\n`, 'utf8');
  } catch {
    /* logging must never break a conversion */
  }
}
