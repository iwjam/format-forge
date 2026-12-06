export type Page = 'converter' | 'library' | 'scan' | 'ppt' | 'queue' | 'settings';

export type Family = 'image' | 'audio' | 'video' | 'document' | 'text';

export interface TargetFormat {
  id: string;
  label: string;
  desc: string;
  group: string;
  kind: 'audio' | 'video' | 'image' | 'document' | 'text';
  ext: string;
  mime: string;
}

export interface FileRecord {
  path: string;
  name: string;
  ext: string;
  size: number;
  kind: string;
  summary: string;
  targets: TargetFormat[];
  defaultTarget: string | null;
  width?: number;
  height?: number;
  duration?: number;
  mtime?: number;
  ncm?: boolean;
  nativeExt?: string;
  meta?: Record<string, unknown>;
  probe?: Record<string, unknown>;
  error?: string;
}

export interface QueueItem {
  id: string;
  file: FileRecord;
  targetId: string;
  thumb?: string | null;
  jobId?: string;
  quality?: Settings['quality'];
}

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface ScanPage {
  id: string;
  path: string;
  name: string;
  corners: number[][];
  photo?: string;
  preview?: string;
}

export interface CoverStyle {
  name: string;
  source: 'pptx' | 'image';
  width: number;
  height: number;
  title: string;
  subtitle: string;
  titleSize: number;
  colors: { paper: string; ink: string; accent: string; muted: string; soft: string };
  fonts: { heading: string; body: string };
}

export interface JobOutput {
  path: string;
  name: string;
  dir: string;
  size: number;
  fellBack?: boolean;
  slides?: number;
}

export interface Job {
  id: string;
  type: 'convert' | 'merge-pdf' | 'merge-pptx' | 'deck' | 'deck-style' | 'scan-pdf';
  status: JobStatus;
  progress: number;
  message: string;
  error: string;
  output: JobOutput | null;
  input: { name: string; path: string; ext: string; kind: string; size: number };
  target: TargetFormat | null;
  startedAt: number;
  finishedAt: number;
}

export interface Tools {
  ffmpeg: string | null;
  ffprobe: string | null;
  office: { kind: 'libreoffice' | 'harness'; path: string } | null;
  officeCli: string | null;
  versions: { ffmpeg: string };
  platform: string;
  arch: string;
  checkedAt: number;
}

export interface Settings {
  outputDir: string;
  outputMode: string;
  quality: 'high' | 'medium' | 'low';
  showAdvanced: boolean;
  windowBounds?: { width: number; height: number; x: number; y: number };
}

export interface AppInfo {
  version: string;
  name: string;
  platform: string;
  arch: string;
  isDev: boolean;
  tools: Tools;
  settings: Settings;
  paths: { userData: string; downloads: string; desktop: string; documents: string };
}

export interface TemplateSample {
  before?: string;
  after?: string;
  poster?: string;
  motion?: string;
  audio?: string;
  wave?: string;
  beforeMeta?: string;
  afterMeta?: string;
  pages?: string;
  ratio?: number;
  stack?: string[];
  code?: { before: string; after: string; label?: string };
}

export interface Template {
  id: string;
  family: Family;
  title: string;
  from: string[];
  to: string;
  blurb: string;
  note: string;
  tags: string[];
  engine: 'ffmpeg' | 'office' | 'pdf' | 'core';
  action: { type: 'convert'; targetId: string; quality?: Settings['quality'] } | { type: 'merge'; mode: 'pdf' | 'pptx' } | { type: 'deck' };
  sample: TemplateSample & { kind: 'image' | 'video' | 'audio' | 'doc' | 'code' | 'merge' };
}

export interface Toast {
  id: string;
  tone: 'ok' | 'error' | 'info';
  title: string;
  detail?: string;
  action?: { label: string; run: () => void };
}
