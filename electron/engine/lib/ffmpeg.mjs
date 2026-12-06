/** FFmpeg / ffprobe helpers. All child output goes to files (no pipes), so the app
 *  also works inside sandboxed environments where anonymous pipes are restricted. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { buildTargetArgs } from './formats.mjs';

const IS_WIN = process.platform === 'win32';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function findInPath(name) {
  const exts = IS_WIN ? ['.exe', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

function findWingetFfmpeg(name) {
  const roots = [path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages')].filter((p) =>
    fs.existsSync(p),
  );
  for (const root of roots) {
    for (const entry of fs.readdirSync(root)) {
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
  }
  return null;
}

export function resolveBinary(name) {
  const envKey = name === 'ffmpeg' ? 'FORMATFORGE_FFMPEG' : 'FORMATFORGE_FFPROBE';
  const override = process.env[envKey];
  if (override && isFile(override)) return override;
  return findInPath(name) || findWingetFfmpeg(name);
}

/**
 * Run a command with stdout/stderr redirected to temporary files.
 * @returns {Promise<{code:number, stdout:string, stderr:string, aborted:boolean}>}
 */
export function run(cmd, args, options = {}) {
  const { timeoutMs = 0, signal, tmpDir = os.tmpdir(), cwd, onProgress, progressFile, env } = options;
  const id = randomUUID();
  const outFile = path.join(tmpDir, `run-${id}.out`);
  const errFile = path.join(tmpDir, `run-${id}.err`);
  const outFd = fs.openSync(outFile, 'w');
  const errFd = fs.openSync(errFile, 'w');

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        stdio: ['ignore', outFd, errFd],
        windowsHide: true,
        env: env ? { ...process.env, ...env } : process.env,
      });
    } catch (error) {
      fs.closeSync(outFd);
      fs.closeSync(errFd);
      reject(error);
      return;
    }
    fs.closeSync(outFd);
    fs.closeSync(errFd);

    let timer = null;
    let poll = null;
    let aborted = false;
    let settled = false;

    const stop = () => {
      aborted = true;
      try {
        // Windows: kill the whole tree, otherwise soffice.bin/ffmpeg children keep
        // the pipe open and the job never settles.
        if (IS_WIN && child.pid) {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        }
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    };

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
      if (signal) signal.removeEventListener('abort', stop);
    };

    const finish = (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      let stdout = '';
      let stderr = '';
      try {
        stdout = fs.readFileSync(outFile, 'utf8');
      } catch {
        /* ignore */
      }
      try {
        stderr = fs.readFileSync(errFile, 'utf8');
      } catch {
        /* ignore */
      }
      for (const f of [outFile, errFile]) {
        try {
          fs.unlinkSync(f);
        } catch {
          /* ignore */
        }
      }
      resolve({ code, stdout, stderr, aborted });
    };

    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        fs.unlinkSync(outFile);
        fs.unlinkSync(errFile);
      } catch {
        /* ignore */
      }
      reject(error);
    });
    child.once('close', (code) => finish(code ?? -1));

    if (signal) {
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    }
    if (timeoutMs > 0) timer = setTimeout(stop, timeoutMs);

    if (onProgress && progressFile) {
      let lastSeconds = 0;
      poll = setInterval(() => {
        let text = '';
        try {
          const stat = fs.statSync(progressFile);
          const start = Math.max(0, stat.size - 4096);
          const fd = fs.openSync(progressFile, 'r');
          const buffer = Buffer.alloc(Math.min(4096, stat.size - start));
          fs.readSync(fd, buffer, 0, buffer.length, start);
          fs.closeSync(fd);
          text = buffer.toString('utf8');
        } catch {
          return;
        }
        const matches = [...text.matchAll(/out_time_us=(\d+)/g)];
        if (!matches.length) return;
        const seconds = Number(matches[matches.length - 1][1]) / 1e6;
        if (!Number.isFinite(seconds)) return;
        const speedMatch = /speed=\s*([\d.]+x)/.exec(text);
        if (seconds > lastSeconds - 0.05) {
          lastSeconds = seconds;
          onProgress({ seconds, speed: speedMatch ? speedMatch[1] : '' });
        }
      }, 400);
    }
  });
}

export async function probeFile(ffprobe, file, { tmpDir } = {}) {
  const result = await run(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { timeoutMs: 60_000, tmpDir },
  );
  if (result.code !== 0) {
    throw new Error((result.stderr || 'ffprobe 解析失败').trim().split('\n').slice(-1)[0]);
  }
  const data = JSON.parse(result.stdout || '{}');
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const duration = Number(data.format?.duration) || Number(video?.duration) || Number(audio?.duration) || 0;
  return {
    formatName: data.format?.format_name || '',
    duration,
    bitrate: Number(data.format?.bit_rate) || 0,
    width: Number(video?.width) || 0,
    height: Number(video?.height) || 0,
    videoCodec: video?.codec_name || '',
    audioCodec: audio?.codec_name || '',
    sampleRate: Number(audio?.sample_rate) || 0,
    channels: Number(audio?.channels) || 0,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    streams,
  };
}

/**
 * Convert one file with ffmpeg, reporting progress. Throws on failure.
 */
export async function convertWithFfmpeg({
  ffmpeg,
  input,
  output,
  target,
  quality = 'high',
  width = 0,
  height = 0,
  duration = 0,
  meta = null,
  coverPath = null,
  tmpDir,
  signal,
  onProgress,
}) {
  const progressFile = path.join(tmpDir, `progress-${randomUUID()}.txt`);
  const cover = Boolean(coverPath && fs.existsSync(coverPath) && ['mp3', 'm4a', 'flac'].includes(target.id));
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input];
  if (cover) args.push('-i', coverPath);

  const built = buildTargetArgs(target, { quality, cover, width, height });
  args.push(...built);

  if (meta && target.kind !== 'image' && target.id !== 'gif') {
    if (meta.title) args.push('-metadata', `title=${meta.title}`);
    if (meta.artist) args.push('-metadata', `artist=${meta.artist}`);
    if (meta.album) args.push('-metadata', `album=${meta.album}`);
  }

  args.push('-progress', progressFile, '-nostats', output);

  let seen = 0;
  const result = await run(ffmpeg, args, {
    tmpDir,
    signal,
    timeoutMs: 2 * 60 * 60 * 1000,
    progressFile,
    onProgress: ({ seconds, speed }) => {
      if (!onProgress) return;
      const ratio = duration > 0 ? Math.min(0.99, seconds / duration) : 0;
      seen = Math.max(seen, ratio);
      onProgress({ progress: ratio, seconds, speed });
    },
  });

  try {
    fs.unlinkSync(progressFile);
  } catch {
    /* ignore */
  }

  if (result.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
  if (result.code !== 0) {
    const lines = result.stderr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const useful =
      lines.find((l) => /error|invalid|unable|not found|unknown encoder|does not contain|could not/i.test(l)) ||
      lines.slice(-1)[0] ||
      'ffmpeg 转换失败';
    throw Object.assign(new Error(useful), { code: 'ffmpeg', detail: result.stderr.slice(-4000) });
  }
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
    throw Object.assign(new Error('ffmpeg 没有产出文件'), { code: 'ffmpeg' });
  }
  return { stderr: result.stderr };
}
