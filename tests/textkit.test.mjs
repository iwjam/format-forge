import { describe, expect, it } from 'vitest';
import {
  csvToJson,
  cuesToSrt,
  cuesToVtt,
  decodeText,
  jsonToRows,
  mdToHtml,
  mdToText,
  normalizeText,
  parseSubtitle,
  toCsv,
} from '../electron/engine/lib/textkit.mjs';

describe('text conversions', () => {
  it('decodes UTF-8 with BOM and reports the encoding', () => {
    const buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('把文件换成格式', 'utf8')]);
    const { text, encoding } = decodeText(buffer);
    expect(text.startsWith('把文件')).toBe(true);
    expect(encoding.toLowerCase()).toContain('utf-8');
  });

  it('normalises line endings, trailing spaces and blank runs', () => {
    const text = normalizeText('  a  \r\n\r\n\r\nb\t\r\n');
    expect(text).not.toContain('\r');
    expect(text).not.toContain('a  ');
    expect(text).not.toContain('b\t');
    expect(text).not.toContain('\n\n\n');
    expect(text.trim()).toBe('a\n\nb');
  });

  it('renders markdown to a standalone html page', () => {
    const html = mdToHtml('## 周五前要交\n\n- 三页方案\n- **预算**表\n\n> 先发简版');
    expect(html).toContain('<h2>周五前要交</h2>');
    expect(html).toContain('<strong>预算</strong>');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('先发简版');
  });

  it('strips markdown down to readable text', () => {
    const text = mdToText('# 标题\n\n- **预算**：12 万\n- [表格](https://x.cn)');
    expect(text).toContain('标题');
    expect(text).toContain('预算：12 万');
    expect(text).not.toContain('**');
    expect(text).not.toContain('](');
  });

  it('flattens nested JSON into CSV rows', () => {
    const rows = jsonToRows([{ id: 7, user: { name: '罗宁' }, total: 1280 }]);
    expect(rows[0]).toEqual(['id', 'user.name', 'total']);
    expect(toCsv(rows)).toBe('id,user.name,total\n7,罗宁,1280\n');
  });

  it('infers types when parsing CSV', () => {
    const data = csvToJson('sku,qty,active\nA-12,3,true');
    expect(data).toEqual([{ sku: 'A-12', qty: 3, active: true }]);
  });

  it('keeps subtitles intact when switching formats', () => {
    const srt = '1\n00:00:03,120 --> 00:00:06,480\n先把问题说清楚\n';
    const cues = parseSubtitle(srt);
    expect(cues).toHaveLength(1);
    expect(cuesToVtt(cues)).toContain('00:00:03.120 --> 00:00:06.480');
    expect(cuesToSrt(parseSubtitle(cuesToVtt(cues)))).toContain('00:00:03,120 --> 00:00:06,480');
  });
});
