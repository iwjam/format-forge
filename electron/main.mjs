import electron from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Electron exposes a single CommonJS object; named ESM imports are not reliable.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme, protocol, net } = electron;
import { detectTools, clearToolCache } from './engine/tools.mjs';
import { analyzeFile, makeThumb } from './engine/analyze.mjs';
import { analyzeCover } from './engine/cover.mjs';
import { detectDocument, photoPreview, scanPreview } from './engine/scan.mjs';
import { JobQueue } from './engine/jobs.mjs';
import { loadSettings, saveSettings } from './engine/settings.mjs';
import { resolveOutputDir, logExport } from './engine/output.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const DEV_URL = process.env.VITE_DEV_SERVER_URL || '';
const IS_DEV = Boolean(DEV_URL);

function bootLog(line) {
  if (!process.env.FORGE_LOG) return;
  try {
    fs.appendFileSync(process.env.FORGE_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* diagnostics only */
  }
}

bootLog(`boot electron=${process.versions.electron} type=${process.type} argv=${process.argv.slice(1).join(' ')}`);

// A desktop conversion tool does not need the compositor, and disabling the GPU
// keeps startup reliable on machines with broken/absent graphics drivers.
app.disableHardwareAcceleration();

let mainWindow = null;
let queue = null;

// Only files the main process has already inspected can be streamed to the UI.
const previewAllowlist = new Set();

protocol.registerSchemesAsPrivileged([
  { scheme: 'forge-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const singleInstance = process.env.FORGE_NO_LOCK ? true : app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
}

function createWindow() {
  const settings = loadSettings(app);
  const bounds = settings.windowBounds || {};
  const win = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 840,
    x: bounds.x,
    y: bounds.y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#F5F6F7',
    trafficLightPosition: { x: 16, y: 18 },
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    bootLog('ready-to-show');
    win.show();
  });
  win.webContents.on('did-fail-load', (_event, code, description, url) => {
    bootLog(`did-fail-load ${code} ${description} ${url}`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    bootLog(`render-process-gone ${JSON.stringify(details)}`);
  });
  win.webContents.on('did-finish-load', () => bootLog('did-finish-load'));
  win.on('closed', () => {
    mainWindow = null;
  });

  const saveBounds = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const [width, height] = win.getSize();
    const [x, y] = win.getPosition();
    saveSettings(app, { windowBounds: { width, height, x, y } });
  };
  win.on('resized', saveBounds);
  win.on('moved', saveBounds);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (IS_DEV) {
    const page = process.env.FORGE_PAGE ? `?page=${encodeURIComponent(process.env.FORGE_PAGE)}` : '';
    win.loadURL(`${DEV_URL}${page}`);
    if (process.env.FORGE_DEVTOOLS !== '0') win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(ROOT, 'dist', 'index.html'), {
      query: process.env.FORGE_PAGE ? { page: process.env.FORGE_PAGE } : undefined,
    });
  }

  if (process.env.FORGE_SCREENSHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await win.webContents.capturePage();
          await fsp.writeFile(process.env.FORGE_SCREENSHOT, image.toPNG());
        } catch {
          /* screenshot is a dev convenience only */
        }
        app.quit();
      }, Number(process.env.FORGE_SCREENSHOT_DELAY || 2200));
    });
  }

  mainWindow = win;
  return win;
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function thumbCacheDir() {
  return path.join(app.getPath('userData'), 'cache', 'thumbs');
}

function uniqueBy(list, key) {
  const seen = new Set();
  return list.filter((item) => {
    const value = key(item);
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

async function analyzeMany(paths) {
  const tools = await detectTools();
  const valid = uniqueBy(
    (paths || []).filter((item) => typeof item === 'string' && item.trim()),
    (item) => item.toLowerCase(),
  );
  const results = [];
  for (const filePath of valid) {
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) continue;
      const record = await analyzeFile(filePath, tools);
      results.push({ ...record, size: stat.size });
    } catch (error) {
      results.push({
        path: filePath,
        name: path.basename(filePath),
        ext: path.extname(filePath).slice(1).toLowerCase(),
        size: 0,
        kind: 'unknown',
        summary: '无法读取',
        targets: [],
        defaultTarget: null,
        error: error?.message || String(error),
      });
    }
  }
  return results;
}

function registerIpc() {
  ipcMain.handle('app:info', async () => {
    const tools = await detectTools();
    return {
      version: app.getVersion(),
      name: app.getName(),
      platform: process.platform,
      arch: process.arch,
      isDev: IS_DEV,
      tools: {
        ...tools,
        office: tools.office || null,
      },
      settings: loadSettings(app),
      paths: {
        userData: app.getPath('userData'),
        downloads: app.getPath('downloads'),
        desktop: app.getPath('desktop'),
        documents: app.getPath('documents'),
      },
    };
  });

  ipcMain.handle('tools:refresh', async () => {
    clearToolCache();
    const tools = await detectTools({ force: true });
    broadcast('tools:update', tools);
    return tools;
  });

  ipcMain.handle('settings:get', () => loadSettings(app));

  ipcMain.handle('settings:update', (_event, patch) => {
    const next = saveSettings(app, patch || {});
    broadcast('settings:update', next);
    return next;
  });

  ipcMain.handle('settings:pick-output', async () => {
    const settings = loadSettings(app);
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择输出文件夹',
      defaultPath: settings.outputDir,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '用这个文件夹',
    });
    if (result.canceled || !result.filePaths.length) return null;
    const resolved = await resolveOutputDir(app, result.filePaths[0]).catch(() => null);
    if (!resolved) return { error: `这个文件夹写不进去：${result.filePaths[0]}` };
    const next = saveSettings(app, { outputDir: resolved.dir });
    broadcast('settings:update', next);
    return { settings: next, fellBack: resolved.fellBack };
  });

  ipcMain.handle('files:pick', async (_event, options = {}) => {
    const filters = Array.isArray(options.filters) && options.filters.length ? options.filters : undefined;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || '选择要转换的文件',
      properties: ['openFile', 'multiSelections'],
      filters,
      buttonLabel: '添加',
    });
    if (result.canceled) return [];
    return analyzeMany(result.filePaths);
  });

  ipcMain.handle('files:analyze', async (_event, paths) => analyzeMany(paths));

  ipcMain.handle('files:thumb', async (_event, file) => {
    try {
      const imagePath = await makeThumb(thumbCacheDir(), file, await detectTools());
      if (!imagePath) return null;
      previewAllowlist.add(path.resolve(imagePath));
      const normalized = imagePath.replace(/\\/g, '/');
      const encoded = normalized
        .split('/')
        .map((segment, index) => (index === 0 && /^[A-Za-z]:$/.test(segment) ? segment : encodeURIComponent(segment)))
        .join('/');
      return `forge-file:///${encoded}`;
    } catch {
      return null;
    }
  });

  ipcMain.handle('queue:add', async (_event, request) => {
    if (!queue) throw new Error('队列还没有准备好');
    const file = request?.file;
    const targetId = request?.targetId;
    if (!file?.path) throw new Error('缺少文件');
    const target = (file.targets || []).find((item) => item.id === targetId);
    if (!target) throw new Error('这个目标格式不可用');
    return queue.addConversion({ file, target, quality: request.quality });
  });

  ipcMain.handle('queue:add-merge', async (_event, request) => {
    if (!queue) throw new Error('队列还没有准备好');
    if (!Array.isArray(request?.files) || request.files.length < 2) throw new Error('至少要两个文件');
    return queue.addMerge({ mode: request.mode === 'pptx' ? 'pptx' : 'pdf', files: request.files });
  });

  ipcMain.handle('queue:add-deck', async (_event, request) => {
    if (!queue) throw new Error('队列还没有准备好');
    if (!request?.file?.path) throw new Error('缺少大纲文件');
    return queue.addDeck({ file: request.file, theme: request.theme || 'ember', ratio: request.ratio || '16:9' });
  });

  ipcMain.handle('deck:analyze-cover', async (_event, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) throw new Error('封面文件不存在');
    const workDir = path.join(app.getPath('temp'), 'formatforge', `cover-${Date.now()}`);
    try {
      return await analyzeCover(filePath, await detectTools(), workDir);
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  ipcMain.handle('queue:add-deck-style', async (_event, request) => {
    if (!queue) throw new Error('队列还没有准备好');
    if (!request?.style) throw new Error('还没有读取封面');
    if (!String(request.outlineText || '').trim()) throw new Error('大纲是空的');
    return queue.addDeckStyle(request);
  });

  const withScanWork = async (task) => {
    const workDir = path.join(app.getPath('temp'), 'formatforge', `scan-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    await fsp.mkdir(workDir, { recursive: true });
    try {
      return await task(workDir, await detectTools());
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  };

  ipcMain.handle('scan:detect', async (_event, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) throw new Error('图片不存在');
    return withScanWork((workDir, tools) => detectDocument({ filePath, tools, workDir }));
  });

  ipcMain.handle('scan:photo', async (_event, filePath) => {
    if (!filePath || !fs.existsSync(filePath)) throw new Error('图片不存在');
    return withScanWork((workDir, tools) => photoPreview({ filePath, tools, workDir }));
  });

  ipcMain.handle('scan:preview', async (_event, request) => {
    if (!request?.filePath || !fs.existsSync(request.filePath)) throw new Error('图片不存在');
    return withScanWork((workDir, tools) =>
      scanPreview({
        filePath: request.filePath,
        corners: request.corners,
        filter: request.filter,
        tools,
        workDir,
      }),
    );
  });

  ipcMain.handle('queue:add-scan', async (_event, request) => {
    if (!queue) throw new Error('队列还没有准备好');
    if (!Array.isArray(request?.pages) || !request.pages.length) throw new Error('还没有可导出的页面');
    return queue.addScan(request);
  });

  ipcMain.handle('queue:cancel', (_event, id) => queue?.cancel(id) || false);
  ipcMain.handle('queue:cancel-all', () => queue?.cancelAll() || 0);
  ipcMain.handle('queue:list', () => queue?.list() || []);

  ipcMain.handle('output:reveal', async (_event, targetPath) => {
    if (!targetPath || !fs.existsSync(targetPath)) return false;
    shell.showItemInFolder(targetPath);
    return true;
  });

  ipcMain.handle('output:open-folder', async (_event, dir) => {
    const settings = loadSettings(app);
    const target = dir || settings.outputDir;
    await fsp.mkdir(target, { recursive: true }).catch(() => {});
    const error = await shell.openPath(target);
    if (error) {
      await logExport(app.getPath('userData'), `open-folder failed ${target}: ${error}`);
      return false;
    }
    return true;
  });

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() || false);
}

// Images dropped from the file system are handed to the renderer as `forge-file://`
// URLs so a queue card can show a real thumbnail without opening up file access.
app.whenReady().then(async () => {
  bootLog('app ready');
  if (process.platform === 'win32') app.setAppUserModelId('com.iwjam.formatforge');
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  nativeTheme.themeSource = 'light';

  registerIpc();

  protocol.handle('forge-file', async (request) => {
    try {
      const url = new URL(request.url);
      const decoded = decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1');
      const resolved = path.resolve(decoded);
      if (!previewAllowlist.has(resolved)) return new Response('forbidden', { status: 403 });
      return net.fetch(pathToFileURL(resolved).href);
    } catch {
      return new Response('not found', { status: 404 });
    }
  });

  queue = new JobQueue({
    app,
    getTools: () => detectTools(),
  });
  queue.on('job', (job) => broadcast('job:update', job));

  createWindow();
  bootLog('window created');

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

process.on('uncaughtException', (error) => {
  bootLog(`uncaught ${error?.stack || error}`);
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} ${error?.stack || error}\n`);
  } catch {
    /* ignore */
  }
});

process.on('unhandledRejection', (error) => {
  bootLog(`unhandled ${error?.stack || error}`);
});
