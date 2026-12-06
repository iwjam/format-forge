/** Format catalogue: every target knows its extension, MIME type and ffmpeg recipe. */

const BITRATES = {
  mp3: { high: 320, medium: 192, low: 128 },
  m4a: { high: 256, medium: 192, low: 128 },
  aac: { high: 256, medium: 192, low: 128 },
  opus: { high: 192, medium: 128, low: 96 },
  wma: { high: 192, medium: 160, low: 128 },
};

const audioBase = (id, label, desc, extra = {}) => ({
  id,
  label,
  desc,
  group: 'audio',
  kind: 'audio',
  ext: id === 'm4a' ? 'm4a' : id,
  mime: extra.mime || 'audio/mpeg',
  ...extra,
});

export const AUDIO_TARGETS = [
  audioBase('mp3', 'MP3', '兼容性最好', { mime: 'audio/mpeg' }),
  audioBase('flac', 'FLAC', '无损压缩', { mime: 'audio/flac' }),
  audioBase('wav', 'WAV', '未压缩 PCM', { mime: 'audio/wav' }),
  audioBase('m4a', 'M4A', 'AAC · 苹果设备', { mime: 'audio/mp4' }),
  audioBase('aac', 'AAC', '裸流格式', { mime: 'audio/aac' }),
  audioBase('ogg', 'OGG', 'Vorbis 编码', { mime: 'audio/ogg' }),
  audioBase('opus', 'Opus', '小体积高音质', { mime: 'audio/opus' }),
  audioBase('wma', 'WMA', 'Windows 生态', { mime: 'audio/x-ms-wma' }),
  audioBase('aiff', 'AIFF', '无损 · Mac', { mime: 'audio/aiff' }),
];

export const VIDEO_TARGETS = [
  { id: 'mp4', label: 'MP4', desc: 'H.264 · 最通用', group: 'video', kind: 'video', ext: 'mp4', mime: 'video/mp4' },
  { id: 'mkv', label: 'MKV', desc: '高兼容封装', group: 'video', kind: 'video', ext: 'mkv', mime: 'video/x-matroska' },
  { id: 'mov', label: 'MOV', desc: '苹果生态', group: 'video', kind: 'video', ext: 'mov', mime: 'video/quicktime' },
  { id: 'webm', label: 'WebM', desc: 'VP9 · 网页', group: 'video', kind: 'video', ext: 'webm', mime: 'video/webm' },
  { id: 'avi', label: 'AVI', desc: '老设备', group: 'video', kind: 'video', ext: 'avi', mime: 'video/x-msvideo' },
  { id: 'gif', label: 'GIF', desc: '无声动图', group: 'video', kind: 'video', ext: 'gif', mime: 'image/gif' },
  { id: 'frame', label: '首帧图片', desc: '取第一帧 · PNG', group: 'image', kind: 'image', ext: 'png', mime: 'image/png' },
];

export const IMAGE_TARGETS = [
  { id: 'png', label: 'PNG', desc: '无损 · 透明', group: 'image', kind: 'image', ext: 'png', mime: 'image/png' },
  { id: 'jpg', label: 'JPG', desc: '照片首选', group: 'image', kind: 'image', ext: 'jpg', mime: 'image/jpeg' },
  { id: 'webp', label: 'WebP', desc: '网页小体积', group: 'image', kind: 'image', ext: 'webp', mime: 'image/webp' },
  { id: 'bmp', label: 'BMP', desc: '无压缩位图', group: 'image', kind: 'image', ext: 'bmp', mime: 'image/bmp' },
  { id: 'tiff', label: 'TIFF', desc: '印刷 / 存档', group: 'image', kind: 'image', ext: 'tiff', mime: 'image/tiff' },
];

export const DOCUMENT_TARGETS = {
  pdf: { id: 'pdf', label: 'PDF', desc: '版式固定', group: 'document', kind: 'document', ext: 'pdf', mime: 'application/pdf' },
  pptx: {
    id: 'pptx',
    label: 'PPT',
    desc: '每页一张幻灯片',
    group: 'document',
    kind: 'document',
    ext: 'pptx',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  pngzip: {
    id: 'pngzip',
    label: 'PNG 图片包',
    desc: '逐页导出 · ZIP',
    group: 'document',
    kind: 'document',
    ext: 'zip',
    mime: 'application/zip',
  },
  docx: {
    id: 'docx',
    label: 'Word',
    desc: '可编辑文档',
    group: 'document',
    kind: 'document',
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  txt: {
    id: 'txt',
    label: 'TXT',
    desc: '纯文本',
    group: 'document',
    kind: 'document',
    ext: 'txt',
    mime: 'text/plain; charset=utf-8',
  },
  xlsx: {
    id: 'xlsx',
    label: 'Excel',
    desc: '可编辑表格',
    group: 'document',
    kind: 'document',
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  csv: {
    id: 'csv',
    label: 'CSV',
    desc: '纯数据表格',
    group: 'document',
    kind: 'document',
    ext: 'csv',
    mime: 'text/csv; charset=utf-8',
  },
  split: {
    id: 'split',
    label: '拆分 PDF',
    desc: '每页一个 PDF · ZIP',
    group: 'document',
    kind: 'document',
    ext: 'zip',
    mime: 'application/zip',
  },
};

export const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown']);
export const DATA_EXTENSIONS = new Set(['json']);
export const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt']);
export const OFFICE_EXTENSIONS = new Set(['doc', 'docx', 'odt', 'rtf', 'txt', 'ppt', 'pptx', 'odp', 'xls', 'xlsx', 'ods', 'csv']);
export const AUDIO_EXTENSIONS = new Set(['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'alac', 'ape', 'amr']);
export const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mkv', 'mov', 'avi', 'webm', 'ts', 'flv', 'wmv', 'mpg', 'mpeg', '3gp', 'rmvb']);
export const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'ico', 'avif', 'heic', 'heif', 'jfif']);

export function extensionOf(name) {
  const match = /\.([a-zA-Z0-9]+)$/.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

export function kindFromExtension(ext) {
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown';
  if (DATA_EXTENSIONS.has(ext)) return 'data';
  if (SUBTITLE_EXTENSIONS.has(ext)) return 'subtitle';
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (OFFICE_EXTENSIONS.has(ext) || ext === 'pdf') return 'document';
  return 'unknown';
}

function even(value) {
  return Math.max(2, Math.round(value / 2) * 2);
}

function fitWithin(width, height, maxW, maxH) {
  if (!width || !height) return null;
  const factor = Math.min(1, maxW / width, maxH / height);
  if (factor >= 0.999) return null;
  return { width: even(width * factor), height: even(height * factor) };
}

const QUALITY_LIMITS = {
  high: null,
  medium: { video: [1920, 1080], image: 2560 },
  low: { video: [1280, 720], image: 1600 },
};

function audioCodecArgs(id, quality) {
  const kbps = BITRATES[id]?.[quality] ?? 192;
  switch (id) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', `${kbps}k`];
    case 'flac':
      return ['-c:a', 'flac', '-compression_level', '8'];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', `${kbps}k`, '-movflags', '+faststart'];
    case 'aac':
      return ['-c:a', 'aac', '-b:a', `${kbps}k`, '-f', 'adts'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-q:a', quality === 'high' ? '7' : quality === 'low' ? '3' : '5'];
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', `${kbps}k`];
    case 'wma':
      return ['-c:a', 'wmav2', '-b:a', `${kbps}k`];
    case 'aiff':
      return ['-c:a', 'pcm_s16be'];
    default:
      return ['-c:a', 'libmp3lame', '-b:a', '192k'];
  }
}

/** ffmpeg output args (input #0 = source, input #1 = cover when present). */
export function buildTargetArgs(target, { quality = 'high', cover = false, width = 0, height = 0 } = {}) {
  if (target.kind === 'audio') {
    const maps = cover ? ['-map', '0:a:0', '-map', '1:v:0', '-c:v', 'copy', '-disposition:v', 'attached_pic'] : ['-map', '0:a:0', '-vn'];
    return [...maps, ...audioCodecArgs(target.id, quality), '-map_metadata', '0', ...(target.id === 'mp3' ? ['-id3v2_version', '3'] : [])];
  }

  if (target.kind === 'video') {
    if (target.id === 'gif') {
      const w = quality === 'high' ? 640 : quality === 'low' ? 360 : 480;
      const fps = quality === 'high' ? 15 : 12;
      return [
        '-map', '0:v:0', '-an',
        '-vf', `fps=${fps},scale=${w}:-2:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`,
        '-loop', '0',
      ];
    }

    const limit = QUALITY_LIMITS[quality]?.video;
    const size = limit ? fitWithin(width, height, limit[0], limit[1]) : null;
    const scale = size ? ['-vf', `scale=${size.width}:${size.height}`] : [];
    const crf = quality === 'high' ? 20 : quality === 'low' ? 28 : 24;
    const ab = quality === 'high' ? 192 : quality === 'low' ? 128 : 160;

    switch (target.id) {
      case 'webm':
        return [
          '-map', '0:v:0', '-map', '0:a:0?', ...scale,
          '-c:v', 'libvpx-vp9', '-crf', String(crf + 8), '-b:v', '0', '-row-mt', '1',
          '-c:a', 'libopus', '-b:a', `${Math.min(ab, 160)}k`, '-map_metadata', '0',
        ];
      case 'avi':
        return [
          '-map', '0:v:0', '-map', '0:a:0?', ...scale,
          '-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame', '-b:a', `${ab}k`, '-map_metadata', '0',
        ];
      default: {
        const container = target.id === 'mkv' ? [] : target.id === 'mov' ? ['-movflags', '+faststart'] : ['-movflags', '+faststart'];
        return [
          '-map', '0:v:0', '-map', '0:a:0?', ...scale,
          '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', `${ab}k`, ...container, '-map_metadata', '0',
        ];
      }
    }
  }

  if (target.kind === 'image') {
    const limit = QUALITY_LIMITS[quality]?.image;
    const size = limit ? fitWithin(width, height, limit, limit * 4) : null;
    const scale = size ? ['-vf', `scale=${size.width}:-2`] : [];
    const common = ['-map', '0:v:0', '-frames:v', '1', ...scale];
    switch (target.id) {
      case 'jpg':
        return [...common, '-q:v', quality === 'high' ? '2' : quality === 'low' ? '6' : '4'];
      case 'webp':
        return [...common, '-c:v', 'libwebp', '-quality', quality === 'high' ? '90' : quality === 'low' ? '72' : '82'];
      case 'bmp':
        return [...common, '-c:v', 'bmp'];
      case 'tiff':
        return [...common, '-c:v', 'tiff'];
      default:
        return [...common, '-c:v', 'png'];
    }
  }

  throw new Error(`未知目标格式：${target.id}`);
}


export const TEXT_TARGETS = {
  html: { id: 'html', label: 'HTML 网页', desc: '双击就能打开的网页', group: 'doc', kind: 'text', ext: 'html', mime: 'text/html' },
  txt: { id: 'txt', label: '纯文本', desc: '去掉所有格式标记', group: 'doc', kind: 'text', ext: 'txt', mime: 'text/plain' },
  csv: { id: 'csv', label: 'CSV 表格', desc: 'Excel 能直接打开', group: 'data', kind: 'text', ext: 'csv', mime: 'text/csv' },
  json: { id: 'json', label: 'JSON 数据', desc: '程序读取用', group: 'data', kind: 'text', ext: 'json', mime: 'application/json' },
  srt: { id: 'srt', label: 'SRT 字幕', desc: '剪辑软件通用', group: 'doc', kind: 'text', ext: 'srt', mime: 'text/plain' },
  vtt: { id: 'vtt', label: 'WebVTT 字幕', desc: '网页播放器用', group: 'doc', kind: 'text', ext: 'vtt', mime: 'text/vtt' },
  fix: { id: 'fix', label: '修复文本', desc: '乱码/换行统一成 UTF-8 + LF', group: 'doc', kind: 'text', ext: 'txt', mime: 'text/plain' },
};

export function targetsFor(kind, ext) {
  if (kind === 'markdown') return [TEXT_TARGETS.html, TEXT_TARGETS.txt].map((t) => ({ ...t }));
  if (kind === 'data') return [TEXT_TARGETS.csv, TEXT_TARGETS.txt].map((t) => ({ ...t }));
  if (kind === 'subtitle') return [TEXT_TARGETS.srt, TEXT_TARGETS.vtt, TEXT_TARGETS.txt].map((t) => ({ ...t }));
  if (kind === 'audio') return AUDIO_TARGETS.map((t) => ({ ...t }));
  if (kind === 'video') {
    return [...VIDEO_TARGETS.map((t) => ({ ...t })), ...AUDIO_TARGETS.map((t) => ({ ...t, group: 'audio', desc: '提取音轨' }))];
  }
  if (kind === 'image') return IMAGE_TARGETS.map((t) => ({ ...t }));
  if (kind === 'document') {
    if (ext === 'pdf') return [DOCUMENT_TARGETS.split, DOCUMENT_TARGETS.pptx, DOCUMENT_TARGETS.pngzip];
    if (['doc', 'docx', 'odt'].includes(ext)) {
      return [
        DOCUMENT_TARGETS.pdf,
        ...(ext !== 'docx' ? [DOCUMENT_TARGETS.docx] : []),
        DOCUMENT_TARGETS.txt,
      ];
    }
    if (ext === 'csv') return [DOCUMENT_TARGETS.pdf, { ...TEXT_TARGETS.json }];
    if (['txt', 'log'].includes(ext)) return [DOCUMENT_TARGETS.pdf, { ...TEXT_TARGETS.fix }];
    if (['xls', 'xlsx', 'ods'].includes(ext)) {
      return [
        DOCUMENT_TARGETS.pdf,
        ...(ext === 'xlsx' ? [DOCUMENT_TARGETS.csv] : []),
        ...(ext !== 'xlsx' ? [DOCUMENT_TARGETS.xlsx] : []),
      ];
    }
    if (['ppt', 'pptx', 'odp'].includes(ext)) return [DOCUMENT_TARGETS.pdf];
    return [DOCUMENT_TARGETS.pdf];
  }
  return [];
}

export function defaultTarget(kind, ext) {
  if (kind === 'markdown') return 'html';
  if (kind === 'data') return 'csv';
  if (kind === 'subtitle') return ext === 'srt' ? 'vtt' : 'srt';
  if (kind === 'audio') return ext === 'mp3' ? 'm4a' : 'mp3';
  if (kind === 'video') return 'mp4';
  if (kind === 'image') return ext === 'png' ? 'jpg' : 'png';
  if (kind === 'document') return ext === 'pdf' ? 'split' : 'pdf';
  return null;
}

export function findTarget(kind, ext, id) {
  return targetsFor(kind, ext).find((t) => t.id === id) || null;
}
