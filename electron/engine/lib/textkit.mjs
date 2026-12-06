// 纯文本类转换：Markdown / JSON / CSV / 字幕 / 文本修复
// 零依赖，只用 Node 内置模块。

/* ---------------------------------------------------------------- 文本解码 */

/**
 * 把任意编码的字节读成字符串：
 * - 有 BOM → 按 BOM 判定
 * - 无 BOM → 先按 UTF-8 严格解，失败再按 GBK
 * 这是「乱码修复」的核心：不猜后缀，看字节。
 */
export function decodeText(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(buf.slice(3)), encoding: 'UTF-8 BOM' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.slice(2)), encoding: 'UTF-16 LE' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf.slice(2)), encoding: 'UTF-16 BE' };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text, encoding: 'UTF-8' };
  } catch {
    try {
      return { text: new TextDecoder('gbk').decode(buf), encoding: 'GBK' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(buf), encoding: 'UTF-8（有损）' };
    }
  }
}

/** 统一成 UTF-8 + LF，顺便去掉行尾空格与多余空行 */
export function normalizeText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s*$/, '\n');
}

/* ---------------------------------------------------------------- Markdown */

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s) {
  let out = escapeHtml(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

/**
 * Markdown → HTML。支持：标题、段落、粗斜体、行内代码、代码块、
 * 有序/无序列表、引用、表格、分割线、链接、图片。
 * 不做内嵌 HTML（会被转义），避免 XSS。
 */
export function mdToHtml(md) {
  const lines = normalizeText(md).split('\n');
  const out = [];
  let i = 0;
  let listType = null;

  const closeList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };

  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (/^```/.test(line)) {
      closeList();
      const lang = line.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      out.push(`<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // 空行
    if (!line.trim()) { closeList(); i++; continue; }

    // 分割线
    if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(line)) { closeList(); out.push('<hr>'); i++; continue; }

    // 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      closeList();
      const n = h[1].length;
      out.push(`<h${n}>${inline(h[2].trim())}</h${n}>`);
      i++;
      continue;
    }

    // 引用（连续行合并）
    if (/^>\s?/.test(line)) {
      closeList();
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push(`<blockquote>${mdToHtml(buf.join('\n')).replace(/<\/?p>/g, (m) => m === '<p>' ? '<p>' : '</p>')}</blockquote>`);
      continue;
    }

    // 表格（表头 | 分隔 | 数据…）
    if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      closeList();
      const cells = (l) => l.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /\|/.test(lines[i])) { rows.push(cells(lines[i])); i++; }
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
      );
      continue;
    }

    // 列表
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (listType !== want) { closeList(); out.push(`<${want}>`); listType = want; }
      out.push(`<li>${inline((ul || ol)[1])}</li>`);
      i++;
      continue;
    }

    // 段落（连续非空行）
    closeList();
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|```|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[i])) {
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }

  closeList();
  return out.join('\n') + '\n';
}

/** 包一层完整的 HTML 页面（带基础排版，打开就能看） */
export function wrapHtml(title, body) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body{max-width:780px;margin:40px auto;padding:0 20px;color:#1f2937;
    font:16px/1.75 -apple-system,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  h1,h2,h3,h4{line-height:1.3;margin:1.6em 0 .6em}
  h1{font-size:2em;border-bottom:1px solid #e5e7eb;padding-bottom:.3em}
  h2{font-size:1.5em}
  code{background:#f3f4f6;padding:.15em .4em;border-radius:4px;font-size:.92em;
    font-family:ui-monospace,Consolas,monospace}
  pre{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px;overflow:auto}
  pre code{background:none;padding:0}
  blockquote{margin:1em 0;padding:.2em 1em;color:#4b5563;border-left:3px solid #d1d5db}
  table{border-collapse:collapse;width:100%;margin:1em 0}
  th,td{border:1px solid #e5e7eb;padding:8px 10px;text-align:left}
  th{background:#f9fafb}
  img{max-width:100%}
  a{color:#2563eb}
  hr{border:none;border-top:1px solid #e5e7eb;margin:2em 0}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** Markdown → 纯文本（去掉标记，保留结构） */
export function mdToText(md) {
  return normalizeText(md)
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, ''))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '· ')
    .replace(/^\s*(\*{3,}|-{3,}|_{3,})\s*$/gm, '');
}

/* ---------------------------------------------------------------- 表格 */

/** 解析 CSV（支持引号、转义双引号、字段内换行） */
export function parseCsv(text) {
  const s = normalizeText(text);
  const rows = [];
  let row = [], field = '', quoted = false;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += c;
    }
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r[0] || '').trim() !== '');
}

export function toCsv(rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

/** JSON → 二维表。嵌套对象用点号拍平，数组保留成 JSON 文本。 */
export function jsonToRows(data) {
  let arr = data;
  if (!Array.isArray(arr)) arr = [arr];
  if (!arr.length) return [['(空)']];

  if (arr.every((x) => x === null || typeof x !== 'object')) {
    return [['value'], ...arr.map((x) => [x])];
  }

  const flatten = (value, prefix, out) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        const next = prefix ? `${prefix}.${key}` : key;
        if (child && typeof child === 'object' && !Array.isArray(child)) flatten(child, next, out);
        else out[next] = child;
      }
      return out;
    }
    out[prefix] = value;
    return out;
  };

  const records = arr.map((item, index) =>
    item && typeof item === 'object' && !Array.isArray(item) ? flatten(item, '', {}) : { value: item, _index: index },
  );

  const keys = [];
  for (const record of records) {
    for (const key of Object.keys(record)) if (!keys.includes(key)) keys.push(key);
  }
  const cell = (value) => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return value;
  };
  return [keys, ...records.map((record) => keys.map((key) => cell(record[key])))];
}

/** CSV → JSON 数组（数字自动转数字） */
export function csvToJson(text) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  if (rows.length === 1) return rows[0].map((h) => ({ [h]: '' }));

  const head = rows[0].map((h) => h.trim());
  const look = (v) => {
    const t = (v || '').trim();
    if (t === '') return '';
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
    if (/^null$/i.test(t)) return null;
    return v;
  };
  return rows.slice(1).map((r) => {
    const obj = {};
    head.forEach((h, i) => { obj[h] = look(r[i]); });
    return obj;
  });
}

/* ---------------------------------------------------------------- 字幕 */

const TIME = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})$/;

function parseTime(t) {
  const m = TIME.exec(t.trim());
  if (!m) return null;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
}

function fmtTime(sec, comma) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}${comma ? ',' : '.'}${p(ms, 3)}`;
}

/** 解析 SRT / VTT，统一成 [{start,end,text}] */
export function parseSubtitle(text) {
  const body = normalizeText(text).replace(/^WEBVTT.*$/m, '').trim();
  const blocks = body.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter(Boolean);
    const idx = lines.findIndex((l) => l.includes('-->'));
    if (idx === -1) continue;
    const [a, b] = lines[idx].split('-->').map((x) => x.trim().split(/\s+/)[0]);
    const start = parseTime(a);
    const end = parseTime(b);
    if (start === null || end === null) continue;
    cues.push({ start, end, text: lines.slice(idx + 1).join('\n') });
  }
  return cues;
}

export function cuesToSrt(cues) {
  return cues.map((c, i) =>
    `${i + 1}\n${fmtTime(c.start, true)} --> ${fmtTime(c.end, true)}\n${c.text}\n`).join('\n');
}

export function cuesToVtt(cues) {
  return 'WEBVTT\n\n' + cues.map((c) =>
    `${fmtTime(c.start, false)} --> ${fmtTime(c.end, false)}\n${c.text}\n`).join('\n');
}

export function cuesToText(cues) {
  return cues.map((c) => c.text.replace(/\n/g, ' ')).join('\n');
}
