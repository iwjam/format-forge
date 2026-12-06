import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDeckFromStyle } from '../electron/engine/deck-style.mjs';
import { readZip } from '../electron/engine/lib/zip.mjs';

const STYLE = {
  name: '客户封面',
  source: 'pptx',
  width: 12192000,
  height: 6858000,
  title: '客户提案',
  subtitle: '一页结论',
  titleSize: 44,
  colors: { paper: 'F5F6F7', ink: '1F2329', accent: '1677FF', muted: '646A73', soft: 'E8F3FF' },
  fonts: { heading: 'Microsoft YaHei', body: 'Microsoft YaHei' },
};

const OUTLINE = `# 客户提案

一页结论

## 背景
- 现状一
- 现状二

## 方案
- 做法一
- 做法二

## 结果
- 68%
- 4.2%
`;

let root;
let app;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-deck-test-'));
  app = {
    getPath: (key) =>
      ({
        desktop: path.join(root, 'desktop'),
        documents: path.join(root, 'documents'),
        downloads: path.join(root, 'downloads'),
        userData: path.join(root, 'userData'),
        temp: root,
      })[key],
  };
});

describe('deck from cover style', () => {
  it('builds cover + agenda + sections + closing in the cover palette', async () => {
    const result = await buildDeckFromStyle({
      app,
      style: STYLE,
      outlineText: OUTLINE,
      agenda: true,
      closing: true,
      outputDir: path.join(root, 'out'),
      workDir: path.join(root, 'work'),
    });

    expect(result.name).toMatch(/\.pptx$/);
    const buffer = await fs.readFile(result.path);
    expect(buffer.subarray(0, 2).toString()).toBe('PK');

    const entries = readZip(buffer);
    const slides = [...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    expect(slides).toHaveLength(6); // cover + agenda + 3 content + closing

    const first = entries.get('ppt/slides/slide1.xml').toString('utf8');
    expect(first).toContain('客户提案');
    expect(first).toContain('1677FF');
    const closing = entries.get('ppt/slides/slide6.xml').toString('utf8');
    expect(closing).toContain('谢谢观看');
    // customer decks must not carry our brand footer
    expect(first).not.toContain('格式工坊');
  });

  it('can skip the agenda and closing pages', async () => {
    const result = await buildDeckFromStyle({
      app,
      style: STYLE,
      outlineText: OUTLINE,
      agenda: false,
      closing: false,
      outputDir: path.join(root, 'out'),
      workDir: path.join(root, 'work'),
    });
    const entries = readZip(await fs.readFile(result.path));
    const slides = [...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    expect(slides).toHaveLength(4);
  });
});
