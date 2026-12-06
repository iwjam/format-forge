/** Persisted preferences, kept in the OS user-data folder. */
import fs from 'node:fs';
import path from 'node:path';

export function defaultSettings(app) {
  return {
    outputDir: path.join(app.getPath('downloads'), 'FormatForge'),
    outputMode: 'ask', // 'ask' | 'fixed'
    quality: 'high',
    showAdvanced: false,
    lastSeenVersion: '',
  };
}

export function loadSettings(app) {
  const file = path.join(app.getPath('userData'), 'settings.json');
  const defaults = defaultSettings(app);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function saveSettings(app, patch) {
  const file = path.join(app.getPath('userData'), 'settings.json');
  const next = { ...loadSettings(app), ...patch };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* a broken settings file must not stop the app */
  }
  return next;
}
