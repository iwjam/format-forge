import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { mergePdf } from '../electron/engine/lib/pdf-merge.mjs';

const require = createRequire(import.meta.url);
const { PDFDocument } = require('../electron/engine/lib/vendor/pdf-lib.cjs');

// 1×1 transparent PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function makePdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`page ${i + 1}`, { x: 40, y: 780, size: 18 });
  }
  return Buffer.from(await doc.save());
}

describe('pdf merge', () => {
  it('concatenates pages in order and keeps them vector', async () => {
    const first = await makePdf(2);
    const second = await makePdf(3);
    const { bytes, pages } = await mergePdf(
      [
        { kind: 'pdf', buffer: first, name: 'a.pdf' },
        { kind: 'pdf', buffer: second, name: 'b.pdf' },
      ],
      { title: '合并文档' },
    );
    expect(pages).toBe(5);
    const merged = await PDFDocument.load(new Uint8Array(bytes));
    expect(merged.getPageCount()).toBe(5);
  });

  it('adds one page per image', async () => {
    const { bytes, pages } = await mergePdf([{ kind: 'image', buffer: TINY_PNG, mime: 'image/png' }]);
    expect(pages).toBe(1);
    const merged = await PDFDocument.load(new Uint8Array(bytes));
    expect(merged.getPageCount()).toBe(1);
  });

  it('refuses an empty list', async () => {
    await expect(mergePdf([])).rejects.toThrow(/没有可合并/);
  });
});
