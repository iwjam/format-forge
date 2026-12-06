import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { docxToText, xlsxToCsv } from '../electron/engine/lib/office-text.mjs';
import { splitPdfPages } from '../electron/engine/lib/pdf-merge.mjs';
import { convertOne } from '../electron/engine/convert.mjs';
import { readZip } from '../electron/engine/lib/zip.mjs';

const ROOT = process.cwd();
const DOCX = path.join(ROOT, 'public/covers/d-word.docx');
const XLSX = path.join(ROOT, 'public/covers/d-sheet.xlsx');
const PDF = path.join(ROOT, 'public/covers/d-word.pdf');

let tmp;
let app;

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-office-test-'));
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

function fileOf(filePath, kind, targets, ext = path.extname(filePath).slice(1)) {
  return { path: filePath, name: path.basename(filePath), ext, kind, size: 0, targets };
}

describe('office text extraction', () => {
  it('pulls paragraph text out of a docx', async () => {
    const text = docxToText(await fs.readFile(DOCX));
    expect(text.length).toBeGreaterThan(30);
    expect(text).toContain('\n');
  });

  it('turns the first worksheet into CSV', async () => {
    const csv = xlsxToCsv(await fs.readFile(XLSX));
    expect(csv).toContain(',');
    expect(csv.split('\n').length).toBeGreaterThan(1);
  });

  it('splits a PDF into single-page PDFs', async () => {
    const pages = await splitPdfPages(await fs.readFile(PDF));
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) expect(page.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('new conversion routes', () => {
  it('converts docx to txt without LibreOffice', async () => {
    const target = { id: 'txt', kind: 'document', ext: 'txt', label: 'TXT' };
    const result = await convertOne({
      app,
      file: fileOf(DOCX, 'document', [target]),
      target,
      quality: 'medium',
      outputDir: path.join(tmp, 'out'),
      workDir: path.join(tmp, 'w1'),
      tools: {},
    });
    const text = await fs.readFile(result.path, 'utf8');
    expect(text.trim().length).toBeGreaterThan(10);
  });

  it('converts xlsx to csv without LibreOffice', async () => {
    const target = { id: 'csv', kind: 'document', ext: 'csv', label: 'CSV' };
    const result = await convertOne({
      app,
      file: fileOf(XLSX, 'document', [target]),
      target,
      quality: 'medium',
      outputDir: path.join(tmp, 'out'),
      workDir: path.join(tmp, 'w2'),
      tools: {},
    });
    const csv = await fs.readFile(result.path, 'utf8');
    expect(csv).toContain(',');
  });

  it('splits a PDF into a zip of pages', async () => {
    const target = { id: 'split', kind: 'document', ext: 'zip', label: '拆分 PDF' };
    const result = await convertOne({
      app,
      file: fileOf(PDF, 'document', [target]),
      target,
      quality: 'medium',
      outputDir: path.join(tmp, 'out'),
      workDir: path.join(tmp, 'w3'),
      tools: {},
    });
    const entries = readZip(await fs.readFile(result.path));
    const pages = [...entries.keys()].filter((name) => name.endsWith('.pdf'));
    expect(pages.length).toBeGreaterThan(0);
  });
});
