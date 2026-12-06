import { describe, expect, it } from 'vitest';
import { buildPptxFromOutline, parseOutline } from '../electron/engine/lib/pptx-generate.mjs';
import { mergePptx } from '../electron/engine/lib/pptx-merge.mjs';
import { readZip } from '../electron/engine/lib/zip.mjs';

const OUTLINE = `# 格式工坊

一句话说明。

## 为什么做

- 不上传
- 不注册

## 怎么做

正文一段。
`;

describe('pptx generation', () => {
  it('turns a markdown outline into a real pptx package', () => {
    const outline = parseOutline(OUTLINE, '兜底标题');
    const buffer = buildPptxFromOutline(outline, { theme: 'ember', ratio: '16:9' });
    expect(buffer.subarray(0, 2).toString()).toBe('PK');

    const entries = readZip(buffer);
    expect(entries.has('ppt/presentation.xml')).toBe(true);
    expect([...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length).toBe(3);
  });

  it('merges decks by keeping every source part', () => {
    const one = buildPptxFromOutline(parseOutline('# A\n\n## A1\n- x\n', 'A'), { theme: 'ember' });
    const two = buildPptxFromOutline(parseOutline('# B\n\n## B1\n- y\n', 'B'), { theme: 'ocean' });
    const merged = mergePptx([
      { buffer: one, name: 'one.pptx' },
      { buffer: two, name: 'two.pptx' },
    ]);
    expect(merged.subarray(0, 2).toString()).toBe('PK');
    const entries = readZip(merged);
    expect(entries.has('ppt/presentation.xml')).toBe(true);
    const slides = [...entries.keys()].filter((name) => /^ppt\/slides\/m\d+_slide\d+\.xml$/.test(name));
    expect(slides.length).toBe(4);
  });
});
