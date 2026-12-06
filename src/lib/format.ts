export function humanSize(bytes: number | undefined | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export function duration(seconds: number | undefined | null): string {
  if (!seconds || !Number.isFinite(seconds)) return '';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function elapsed(startedAt: number, finishedAt?: number): string {
  if (!startedAt) return '';
  const end = finishedAt || Date.now();
  const seconds = Math.max(0, (end - startedAt) / 1000);
  if (seconds < 1) return '<1 秒';
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒`;
}

export function extLabel(ext: string): string {
  return String(ext || '').toUpperCase();
}

export function shortenPath(value: string, max = 42): string {
  if (!value || value.length <= max) return value || '';
  const separator = value.includes('\\') ? '\\' : '/';
  const parts = value.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return `…${value.slice(-max)}`;
  const head = parts[0];
  const anchor = /^[A-Za-z]:$/.test(head) ? parts[1] : head;
  const prefix = /^[A-Za-z]:$/.test(head) ? `${head}${separator}${anchor}` : anchor;
  return `${prefix}${separator}…${separator}${parts[parts.length - 1]}`;
}

export function sampleUrl(path?: string): string | undefined {
  if (!path) return undefined;
  try {
    return new URL(path, document.baseURI).href;
  } catch {
    return undefined;
  }
}

export function familyOfKind(kind: string): string {
  if (kind === 'markdown' || kind === 'data' || kind === 'subtitle' || kind === 'text') return 'text';
  if (kind === 'document') return 'document';
  return kind;
}
