/**
 * Read plain text / tables straight out of OOXML (docx, xlsx).
 *
 * LibreOffice can do this too, but its text filter hangs on some documents and
 * needs a full office install. These two formats are just zipped XML, so the
 * common cases can be handled in-process, instantly and offline.
 */
import { readZip } from './zip.mjs';

function decodeXml(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function docxToText(buffer) {
  const entries = readZip(buffer);
  const xml = entries.get('word/document.xml')?.toString('utf8') || '';
  const text = xml
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<w:cr\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return (
    decodeXml(text)
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

function columnIndex(reference) {
  const letters = /^([A-Z]+)/.exec(reference || '');
  if (!letters) return null;
  let value = 0;
  for (const character of letters[1]) value = value * 26 + (character.charCodeAt(0) - 64);
  return value - 1;
}

function escapeCsv(value) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function xlsxToCsv(buffer, sheetIndex = 0) {
  const entries = readZip(buffer);

  const shared = [];
  const sharedXml = entries.get('xl/sharedStrings.xml')?.toString('utf8') || '';
  for (const match of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    shared.push(decodeXml([...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((item) => item[1]).join('')));
  }

  const sheetNames = [...entries.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!sheetNames.length) throw new Error('这个表格里没有工作表');
  const sheetXml = entries.get(sheetNames[Math.min(sheetIndex, sheetNames.length - 1)]).toString('utf8');

  const rows = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attributes = cellMatch[1];
      const body = cellMatch[2];
      const index = columnIndex(/r="([A-Z]+\d+)"/.exec(attributes)?.[1] || '');
      const type = /t="([^"]+)"/.exec(attributes)?.[1] || '';
      let value = '';
      if (type === 's') {
        const sharedIndex = Number(/<v>(\d+)<\/v>/.exec(body)?.[1] ?? -1);
        value = shared[sharedIndex] ?? '';
      } else if (type === 'inlineStr') {
        value = decodeXml([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((item) => item[1]).join(''));
      } else if (type === 'b') {
        value = /<v>1<\/v>/.test(body) ? 'TRUE' : 'FALSE';
      } else {
        value = decodeXml(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] || '');
      }
      if (index !== null) cells[index] = value;
    }
    rows.push(cells);
  }

  if (!rows.length) return '\n';
  const width = Math.max(...rows.map((row) => row.length));
  return (
    rows
      .map((row) => {
        const line = [];
        for (let index = 0; index < width; index += 1) line.push(escapeCsv(row[index] ?? ''));
        return line.join(',').replace(/,+$/, '');
      })
      .join('\n') + '\n'
  );
}
