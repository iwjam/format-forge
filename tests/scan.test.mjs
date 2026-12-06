import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { detectDocument, exportScanPdf, renderScanPage } from '../electron/engine/scan.mjs';
import { detectTools } from '../electron/engine/tools.mjs';

const fixture = path.resolve('tests/fixtures/scan-photo.jpg');
const tools = await detectTools();
const hasFfmpeg = Boolean(tools.ffmpeg && tools.ffprobe);
let workDir = '';

beforeAll(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-scan-test-'));
});

describe.skipIf(!hasFfmpeg)('scan engine', () => {
  it('finds the four corners of a photographed page', async () => {
    const { corners } = await detectDocument({ filePath: fixture, tools, workDir });
    const expected = [
      [0.183, 0.136],
      [0.822, 0.214],
      [0.789, 0.879],
      [0.139, 0.807],
    ];
    expect(corners).toHaveLength(4);
    corners.forEach(([x, y], index) => {
      expect(Math.abs(x - expected[index][0])).toBeLessThan(0.04);
      expect(Math.abs(y - expected[index][1])).toBeLessThan(0.04);
    });
  });

  it('straightens and cleans a page', async () => {
    const page = await renderScanPage({ filePath: fixture, corners: null, filter: 'bw', tools, workDir });
    expect(page.width).toBeGreaterThan(600);
    expect(page.height).toBeGreaterThan(600);
    expect(page.data.length).toBe(page.width * page.height * 3);
    const darkest = page.data.reduce((min, value) => Math.min(min, value), 255);
    expect(darkest).toBe(0);
  });

  it('writes a multi-page PDF', async () => {
    const outDir = path.join(workDir, 'out');
    const app = {
      getPath: (key) =>
        ({
          desktop: path.join(workDir, 'desktop'),
          documents: path.join(workDir, 'documents'),
          downloads: path.join(workDir, 'downloads'),
          userData: path.join(workDir, 'userData'),
          temp: workDir,
        })[key],
    };
    const result = await exportScanPdf({
      app,
      pages: [
        { path: fixture, corners: null, filter: 'enhance' },
        { path: fixture, corners: null, filter: 'bw' },
      ],
      name: '扫描件.pdf',
      outputDir: outDir,
      workDir: path.join(workDir, 'work'),
      tools,
    });
    const buffer = await fs.readFile(result.path);
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(10_000);
  });
});
