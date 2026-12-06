/**
 * The work queue. Two conversions run at once; everything else waits in line.
 * Progress is throttled to ~8 updates a second so the UI stays smooth even when
 * FFmpeg reports every 400 ms and the renderer is busy.
 */
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { convertOne } from './convert.mjs';
import { mergeFiles, outlineToDeck } from './merge.mjs';
import { buildDeckFromStyle } from './deck-style.mjs';
import { exportScanPdf } from './scan.mjs';
import { loadSettings } from './settings.mjs';

const MAX_CONCURRENT = 2;

export class JobQueue extends EventEmitter {
  constructor({ app, getTools }) {
    super();
    this.app = app;
    this.getTools = getTools;
    this.jobs = new Map();
    this.waiting = [];
    this.running = 0;
    this.lastEmit = new Map();
  }

  snapshot(job) {
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      progress: Math.round(job.progress * 1000) / 1000,
      message: job.message || '',
      error: job.error || '',
      output: job.output || null,
      input: job.input,
      target: job.target || null,
      startedAt: job.startedAt || 0,
      finishedAt: job.finishedAt || 0,
    };
  }

  emitJob(job, force = false) {
    const now = Date.now();
    const last = this.lastEmit.get(job.id) || 0;
    if (!force && now - last < 120) return;
    this.lastEmit.set(job.id, now);
    this.emit('job', this.snapshot(job));
  }

  list() {
    return [...this.jobs.values()].map((job) => this.snapshot(job));
  }

  addConversion({ file, target, quality }) {
    const job = {
      id: crypto.randomUUID(),
      type: 'convert',
      file,
      input: { name: file.name, path: file.path, ext: file.ext, kind: file.kind, size: file.size },
      target,
      quality: quality || loadSettings(this.app).quality || 'high',
      status: 'queued',
      progress: 0,
      message: '排队中',
      output: null,
      error: '',
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.emitJob(job, true);
    this.pump();
    return this.snapshot(job);
  }

  addMerge({ mode, files }) {
    const job = {
      id: crypto.randomUUID(),
      type: mode === 'pptx' ? 'merge-pptx' : 'merge-pdf',
      mode,
      files,
      input: {
        name: `${files.length} 个文件`,
        path: '',
        ext: mode,
        kind: 'merge',
        size: files.reduce((sum, file) => sum + (file.size || 0), 0),
      },
      status: 'queued',
      progress: 0,
      message: '排队中',
      output: null,
      error: '',
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.emitJob(job, true);
    this.pump();
    return this.snapshot(job);
  }

  addDeck({ file, theme, ratio }) {
    const job = {
      id: crypto.randomUUID(),
      type: 'deck',
      file,
      theme,
      ratio,
      input: { name: file.name, path: file.path, ext: file.ext, kind: 'outline', size: file.size },
      status: 'queued',
      progress: 0,
      message: '排队中',
      output: null,
      error: '',
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.emitJob(job, true);
    this.pump();
    return this.snapshot(job);
  }

  addDeckStyle({ style, outlineText, agenda, closing }) {
    const job = {
      id: crypto.randomUUID(),
      type: 'deck-style',
      style,
      outlineText,
      agenda,
      closing,
      input: { name: style?.name || '封面', path: '', ext: 'pptx', kind: 'deck', size: 0 },
      status: 'queued',
      progress: 0,
      message: '排队中',
      output: null,
      error: '',
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.emitJob(job, true);
    this.pump();
    return this.snapshot(job);
  }

  addScan({ pages, name }) {
    const job = {
      id: crypto.randomUUID(),
      type: 'scan-pdf',
      pages,
      name,
      input: { name: name || `扫描件 · ${pages.length} 页`, path: '', ext: 'pdf', kind: 'scan', size: 0 },
      status: 'queued',
      progress: 0,
      message: '排队中',
      output: null,
      error: '',
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.emitJob(job, true);
    this.pump();
    return this.snapshot(job);
  }

  cancel(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.message = '已取消';
      job.finishedAt = Date.now();
      this.waiting = this.waiting.filter((item) => item.id !== id);
      this.emitJob(job, true);
      return true;
    }
    if (job.status === 'running') {
      // Flip the state first: an abort only takes effect when the pending promise
      // settles, and a stuck child would otherwise leave the row on "合并中" forever.
      job.cancelledByUser = true;
      job.status = 'cancelled';
      job.message = '已取消';
      job.progress = Math.min(job.progress, 0.99);
      job.finishedAt = Date.now();
      job.controller.abort();
      this.emitJob(job, true);
      return true;
    }
    return false;
  }

  cancelAll() {
    let count = 0;
    for (const job of [...this.waiting, ...this.jobs.values()]) {
      if (job.status === 'queued' || job.status === 'running') {
        if (this.cancel(job.id)) count += 1;
      }
    }
    return count;
  }

  async pump() {
    while (this.running < MAX_CONCURRENT && this.waiting.length) {
      const job = this.waiting.shift();
      this.running += 1;
      this.run(job)
        .catch((error) => {
          if (job.status === 'cancelled' || job.status === 'error') return;
          job.status = 'error';
          job.error = error?.message || String(error);
          job.finishedAt = Date.now();
          this.emitJob(job, true);
        })
        .finally(() => {
          this.running -= 1;
          this.pump();
        });
    }
  }

  async run(job) {
    const settings = loadSettings(this.app);
    const workDir = path.join(this.app.getPath('temp'), 'formatforge', job.id);
    job.status = 'running';
    job.startedAt = Date.now();
    job.lastTick = Date.now();
    job.message = '准备中…';
    job.progress = 0.01;
    this.emitJob(job, true);

    const STALL_MS = 120_000;
    const watchdog = setInterval(() => {
      if (job.status !== 'running') return;
      if (Date.now() - job.lastTick < STALL_MS) return;
      job.stalled = true;
      job.status = 'error';
      job.error = '任务卡住超过 2 分钟，已自动停止。可以重试或换一个输出目录。';
      job.message = '';
      job.finishedAt = Date.now();
      job.controller.abort();
      this.emitJob(job, true);
    }, 5000);

    const onProgress = (value, message) => {
      job.lastTick = Date.now();
      job.progress = Math.max(0, Math.min(0.99, value));
      if (message) job.message = message;
      this.emitJob(job);
    };

    try {
      let record;
      if (job.type === 'convert') {
        record = await convertOne({
          app: this.app,
          file: job.file,
          target: job.target,
          quality: job.quality,
          outputDir: settings.outputDir,
          workDir,
          tools: await this.getTools(),
          signal: job.controller.signal,
          onProgress,
        });
      } else if (job.type === 'scan-pdf') {
        record = await exportScanPdf({
          app: this.app,
          pages: job.pages,
          name: job.name,
          outputDir: settings.outputDir,
          workDir,
          tools: await this.getTools(),
          onProgress,
        });
      } else if (job.type === 'deck-style') {
        record = await buildDeckFromStyle({
          app: this.app,
          style: job.style,
          outlineText: job.outlineText,
          agenda: job.agenda !== false,
          closing: job.closing !== false,
          outputDir: settings.outputDir,
          workDir,
          onProgress,
        });
      } else if (job.type === 'deck') {
        record = await outlineToDeck({
          app: this.app,
          file: job.file,
          theme: job.theme,
          ratio: job.ratio,
          outputDir: settings.outputDir,
          workDir,
          onProgress,
        });
      } else {
        record = await mergeFiles({
          app: this.app,
          mode: job.mode,
          files: job.files,
          outputDir: settings.outputDir,
          workDir,
          tools: await this.getTools(),
          signal: job.controller.signal,
          onProgress,
        });
      }

      if (job.cancelledByUser) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
      if (job.controller.signal.aborted) throw Object.assign(new Error('已取消'), { code: 'cancelled' });
      job.output = record;
      job.status = 'done';
      job.progress = 1;
      job.message = `完成 · ${record.name}`;
    } catch (error) {
      if (job.stalled) {
        // keep the watchdog message
      } else if (job.cancelledByUser || job.controller.signal.aborted || error?.code === 'cancelled') {
        job.status = 'cancelled';
        job.message = '已取消';
      } else {
        job.status = 'error';
        job.error = error?.message || String(error);
        job.message = '';
      }
    } finally {
      clearInterval(watchdog);
      job.finishedAt = job.finishedAt || Date.now();
      this.emitJob(job, true);
      // Keep the last 60 finished jobs around so "reveal" still works.
      if (this.jobs.size > 60) {
        for (const [id, item] of this.jobs) {
          if (item.finishedAt && item.finishedAt < Date.now() - 10 * 60 * 1000) this.jobs.delete(id);
        }
      }
    }
  }
}
