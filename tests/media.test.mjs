import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { convertOne } from '../electron/engine/convert.mjs';
import { detectTools } from '../electron/engine/tools.mjs';

const tools = await detectTools();
const ROOT = process.cwd();
const VIDEO = path.join(ROOT, 'public/covers/v-mov-mp4.mp4');

let tmp;
let app;

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-media-test-'));
  app = {
    getPath: (key) =>
      ({
        desktop: path.join(tmp, 'desktop'),
        documents: path.join(tmp, 'documents'),
        downloads: path.join(tmp, 'downloads'),
        userData: path.join(tmp, 'userData'),
        temp: tmp,
      })[key],
  };
});

function videoFile(targets) {
  return { path: VIDEO, name: 'v-mov-mp4.mp4', ext: 'mp4', kind: 'video', size: 0, width: 1280, height: 720, targets };
}

describe.skipIf(!tools.ffmpeg)('video extras', () => {
  it('grabs the first frame as a PNG', async () => {
    const target = { id: 'frame', kind: 'image', ext: 'png', label: '首帧图片' };
    const result = await convertOne({
      app,
      file: videoFile([target]),
      target,
      quality: 'medium',
      outputDir: path.join(tmp, 'out'),
      workDir: path.join(tmp, 'frame'),
      tools,
    });
    const buffer = await fs.readFile(result.path);
    expect(buffer.subarray(1, 4).toString()).toBe('PNG');
    expect(result.size).toBeGreaterThan(1000);
  });

  it('explains a silent video instead of dumping an ffmpeg error', async () => {
    const target = { id: 'mp3', kind: 'audio', ext: 'mp3', label: 'MP3' };
    await expect(
      convertOne({
        app,
        file: videoFile([target]),
        target,
        quality: 'medium',
        outputDir: path.join(tmp, 'out'),
        workDir: path.join(tmp, 'audio'),
        tools,
      }),
    ).rejects.toThrow('没有音轨');
  });
});
