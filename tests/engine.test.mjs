import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeFile } from '../electron/engine/analyze.mjs';
import { convertOne } from '../electron/engine/convert.mjs';
import { resolveOutputDir } from '../electron/engine/output.mjs';

let root;
let app;
let paths;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-test-'));
  paths = {
    desktop: path.join(root, 'desktop'),
    documents: path.join(root, 'documents'),
    downloads: path.join(root, 'downloads'),
    userData: path.join(root, 'userData'),
    temp: path.join(root, 'temp'),
  };
  app = { getPath: (key) => paths[key] };
});

describe('engine', () => {
  it('analyses a markdown file and offers html/txt', async () => {
    const file = path.join(root, 'note.md');
    await fs.writeFile(file, '# 标题\n\n正文', 'utf8');
    const record = await analyzeFile(file, { ffprobe: null, ffmpeg: null });
    expect(record.kind).toBe('markdown');
    expect(record.targets.map((target) => target.id)).toEqual(['html', 'txt']);
    expect(record.defaultTarget).toBe('html');
  });

  it('converts markdown to html and writes it atomically', async () => {
    const file = path.join(root, 'note.md');
    await fs.writeFile(file, '# 标题\n\n**重点**', 'utf8');
    const record = await analyzeFile(file, { ffprobe: null });
    const target = record.targets.find((entry) => entry.id === 'html');
    let last = 0;

    const result = await convertOne({
      app,
      file: record,
      target,
      quality: 'high',
      outputDir: path.join(root, 'out'),
      workDir: path.join(root, 'work'),
      tools: {},
      onProgress: (value) => {
        last = value;
      },
    });

    expect(result.name).toBe('note.html');
    expect(result.fellBack).toBe(false);
    const html = await fs.readFile(result.path, 'utf8');
    expect(html).toContain('<h1>标题</h1>');
    expect(last).toBe(1);
    // no .saving leftovers anywhere
    const leftovers = await fs.readdir(path.dirname(result.path));
    expect(leftovers.filter((name) => name.endsWith('.saving'))).toHaveLength(0);
  });

  it('falls back to the next folder when the requested one is a file', async () => {
    const blocked = path.join(root, 'blocked');
    await fs.writeFile(blocked, 'not a folder');
    const resolved = await resolveOutputDir(app, blocked);
    expect(resolved.fellBack).toBe(true);
    expect(resolved.dir).not.toBe(blocked);
    expect(resolved.attempts[0].ok).toBe(false);
  });

  it('reports a friendly error instead of a stack trace', async () => {
    const file = path.join(root, 'broken.json');
    await fs.writeFile(file, '{ not json', 'utf8');
    const record = await analyzeFile(file, { ffprobe: null });
    const target = record.targets.find((entry) => entry.id === 'csv');
    await expect(
      convertOne({
        app,
        file: record,
        target,
        quality: 'high',
        outputDir: path.join(root, 'out'),
        workDir: path.join(root, 'work'),
        tools: {},
      }),
    ).rejects.toThrow();
  });
});
