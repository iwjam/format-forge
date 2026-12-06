/**
 * Engine facade. The Electron main process wires these into IPC; a CLI or a test
 * can import the same functions without a window.
 */
export { detectTools, clearToolCache } from './tools.mjs';
export { analyzeFile, makeThumb, humanSize } from './analyze.mjs';
export { convertOne, friendlyError, sanitizeName, stripExtension } from './convert.mjs';
export { mergeFiles, outlineToDeck } from './merge.mjs';
export { JobQueue } from './jobs.mjs';
export { resolveOutputDir, deliverFile, logExport, describeError } from './output.mjs';
export { loadSettings, saveSettings, defaultSettings } from './settings.mjs';
