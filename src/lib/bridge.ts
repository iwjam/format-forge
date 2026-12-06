import type { AppInfo, CoverStyle, FileRecord, Job, Settings, TargetFormat, Tools } from '../types';

export interface ForgeApi {
  info(): Promise<AppInfo>;
  refreshTools(): Promise<Tools>;
  pickFiles(options?: { title?: string; filters?: { name: string; extensions: string[] }[] }): Promise<FileRecord[]>;
  analyze(paths: string[]): Promise<FileRecord[]>;
  thumb(file: { path: string; kind: string; mtime?: number }): Promise<string | null>;
  pathForFile(file: File): string;

  addConversion(request: {
    file: FileRecord;
    targetId: string;
    quality?: Settings['quality'];
  }): Promise<Job>;
  addMerge(request: { mode: 'pdf' | 'pptx'; files: FileRecord[] }): Promise<Job>;
  addDeck(request: { file: FileRecord; theme?: string; ratio?: string }): Promise<Job>;
  analyzeCover(filePath: string): Promise<CoverStyle>;
  addDeckStyle(request: {
    style: CoverStyle;
    outlineText: string;
    agenda?: boolean;
    closing?: boolean;
  }): Promise<Job>;

  detectDocument(filePath: string): Promise<{ corners: number[][]; width: number; height: number }>;
  scanPhoto(filePath: string): Promise<string>;
  scanPreview(request: { filePath: string; corners: number[][]; filter: string }): Promise<string>;
  addScan(request: { pages: { path: string; corners: number[][]; filter: string }[]; name?: string }): Promise<Job>;
  cancel(id: string): Promise<boolean>;
  cancelAll(): Promise<number>;
  listJobs(): Promise<Job[]>;
  onJob(callback: (job: Job) => void): () => void;

  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  pickOutputDir(): Promise<{ settings?: Settings; fellBack?: boolean; error?: string } | null>;
  onSettings(callback: (settings: Settings) => void): () => void;
  onTools(callback: (tools: Tools) => void): () => void;

  reveal(path: string): Promise<boolean>;
  openFolder(dir?: string): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;

  window: {
    minimize(): Promise<void>;
    maximize(): Promise<boolean>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
  };
}

declare global {
  interface Window {
    forge?: ForgeApi;
  }
}

export function bridge(): ForgeApi {
  if (window.forge) return window.forge;
  if (new URLSearchParams(window.location.search).has('mock')) return mockBridge();
  throw new Error('这个界面必须运行在格式工坊桌面版里（window.forge 不可用）');
}

export type { TargetFormat };

/* -------------------------------------------------------------------------- */
/* Mock bridge: lets the UI run in a plain browser for design review/screenshots.
   It never converts anything — only the real Electron preload can do that.    */

const TARGETS: Record<string, TargetFormat[]> = {
  video: [
    { id: 'mp4', label: 'MP4', desc: 'H.264 · 最通用', group: 'video', kind: 'video', ext: 'mp4', mime: 'video/mp4' },
    { id: 'gif', label: 'GIF', desc: '无声动图', group: 'video', kind: 'video', ext: 'gif', mime: 'image/gif' },
    { id: 'webm', label: 'WebM', desc: 'VP9 · 网页', group: 'video', kind: 'video', ext: 'webm', mime: 'video/webm' },
    { id: 'mp3', label: 'MP3', desc: '提取音轨', group: 'audio', kind: 'audio', ext: 'mp3', mime: 'audio/mpeg' },
  ],
  audio: [
    { id: 'mp3', label: 'MP3', desc: '兼容性最好', group: 'audio', kind: 'audio', ext: 'mp3', mime: 'audio/mpeg' },
    { id: 'flac', label: 'FLAC', desc: '无损压缩', group: 'audio', kind: 'audio', ext: 'flac', mime: 'audio/flac' },
    { id: 'wav', label: 'WAV', desc: '未压缩 PCM', group: 'audio', kind: 'audio', ext: 'wav', mime: 'audio/wav' },
  ],
  image: [
    { id: 'png', label: 'PNG', desc: '无损 · 透明', group: 'image', kind: 'image', ext: 'png', mime: 'image/png' },
    { id: 'jpg', label: 'JPG', desc: '照片首选', group: 'image', kind: 'image', ext: 'jpg', mime: 'image/jpeg' },
    { id: 'webp', label: 'WebP', desc: '网页小体积', group: 'image', kind: 'image', ext: 'webp', mime: 'image/webp' },
  ],
  document: [
    { id: 'pdf', label: 'PDF', desc: '版式固定', group: 'document', kind: 'document', ext: 'pdf', mime: 'application/pdf' },
  ],
  text: [
    { id: 'html', label: 'HTML 网页', desc: '双击就能打开的网页', group: 'doc', kind: 'text', ext: 'html', mime: 'text/html' },
    { id: 'txt', label: '纯文本', desc: '去掉所有格式标记', group: 'doc', kind: 'text', ext: 'txt', mime: 'text/plain' },
  ],
};

const DEMO_FILES: FileRecord[] = [
  {
    path: 'C:\\demo\\产品演示-2026.mp4',
    name: '产品演示-2026.mp4',
    ext: 'mp4',
    size: 24_600_000,
    kind: 'video',
    summary: '1920×1080 · 42 秒',
    targets: TARGETS.video,
    defaultTarget: 'mp4',
    duration: 42,
    width: 1920,
    height: 1080,
  },
  {
    path: 'C:\\demo\\讲座录音.m4a',
    name: '讲座录音.m4a',
    ext: 'm4a',
    size: 8_400_000,
    kind: 'audio',
    summary: 'AAC · 44.1 kHz · 18 分',
    targets: TARGETS.audio,
    defaultTarget: 'mp3',
    duration: 1080,
  },
];

function mockBridge(): ForgeApi {
  const settings: Settings = {
    outputDir: 'C:\\Users\\63455\\Downloads\\FormatForge',
    outputMode: 'ask',
    quality: 'high',
    showAdvanced: false,
  };
  const tools: Tools = {
    ffmpeg: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
    ffprobe: 'C:\\ffmpeg\\bin\\ffprobe.exe',
    office: { kind: 'libreoffice', path: 'C:\\Program Files\\LibreOffice\\program\\soffice.exe' },
    officeCli: null,
    versions: { ffmpeg: '9.0.2' },
    platform: 'win32',
    arch: 'x64',
    checkedAt: Date.now(),
  };
  const info: AppInfo = {
    version: '2.0.0',
    name: 'FormatForge',
    platform: 'win32',
    arch: 'x64',
    isDev: true,
    tools,
    settings,
    paths: { userData: '', downloads: '', desktop: '', documents: '' },
  };

  const now = Date.now();
  const jobs: Job[] = [
    {
      id: 'demo-1',
      type: 'convert',
      status: 'done',
      progress: 1,
      message: '完成',
      error: '',
      output: {
        path: 'C:\\Users\\63455\\Downloads\\FormatForge\\产品演示-2026.gif',
        name: '产品演示-2026.gif',
        dir: 'C:\\Users\\63455\\Downloads\\FormatForge',
        size: 11_800_000,
      },
      input: { name: '产品演示-2026.mp4', path: 'C:\\demo\\产品演示-2026.mp4', ext: 'mp4', kind: 'video', size: 24_600_000 },
      target: TARGETS.video[1],
      startedAt: now - 42_000,
      finishedAt: now - 21_000,
    },
    {
      id: 'demo-2',
      type: 'convert',
      status: 'done',
      progress: 1,
      message: '完成',
      error: '',
      output: {
        path: 'C:\\Users\\63455\\Downloads\\FormatForge\\讲座录音.mp3',
        name: '讲座录音.mp3',
        dir: 'C:\\Users\\63455\\Downloads\\FormatForge',
        size: 42_100_000,
      },
      input: { name: '讲座录音.m4a', path: 'C:\\demo\\讲座录音.m4a', ext: 'm4a', kind: 'audio', size: 8_400_000 },
      target: TARGETS.audio[0],
      startedAt: now - 90_000,
      finishedAt: now - 78_000,
    },
  ];

  return {
    info: async () => info,
    refreshTools: async () => tools,
    pickFiles: async () => DEMO_FILES,
    analyze: async () => DEMO_FILES,
    thumb: async () => null,
    pathForFile: () => '',
    addConversion: async () => jobs[0],
    addMerge: async () => jobs[0],
    addDeck: async () => jobs[0],
    analyzeCover: async () => ({
      name: '示例封面',
      source: 'pptx',
      width: 12192000,
      height: 6858000,
      title: '示例演示',
      subtitle: '延续封面风格生成',
      titleSize: 40,
      colors: { paper: 'F5F6F7', ink: '1F2329', accent: '1677FF', muted: '646A73', soft: 'E8F3FF' },
      fonts: { heading: 'Microsoft YaHei', body: 'Microsoft YaHei' },
    }),
    addDeckStyle: async () => jobs[0],
    detectDocument: async () => ({
      corners: [
        [0.08, 0.06],
        [0.92, 0.06],
        [0.92, 0.94],
        [0.08, 0.94],
      ],
      width: 1200,
      height: 1600,
    }),
    scanPhoto: async () => new URL('covers/i-photo.jpg', document.baseURI).href,
    scanPreview: async () => new URL('covers/i-photo.jpg', document.baseURI).href,
    addScan: async () => jobs[0],
    cancel: async () => true,
    cancelAll: async () => 0,
    listJobs: async () => jobs,
    onJob: () => () => {},
    getSettings: async () => settings,
    updateSettings: async (patch) => Object.assign(settings, patch),
    pickOutputDir: async () => ({ settings }),
    onSettings: () => () => {},
    onTools: () => () => {},
    reveal: async () => true,
    openFolder: async () => true,
    openExternal: async () => true,
    window: {
      minimize: async () => {},
      maximize: async () => false,
      close: async () => {},
      isMaximized: async () => false,
    },
  };
}
