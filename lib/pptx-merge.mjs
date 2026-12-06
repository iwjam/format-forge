/**
 * Merge multiple PPTX packages into one, keeping slides editable.
 *
 * Every source package is copied with a per-source filename prefix (`m0_`, `m1_`…),
 * its relationships are rewritten, and all slide masters / layouts / themes / media
 * are carried over so each slide keeps its original look. Slides from decks with a
 * different aspect ratio are letterboxed and scaled into the output canvas.
 */
import path from 'node:path';
import { readZip, createZip } from './zip.mjs';

const posix = path.posix;
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const SLIDE_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';

const CT_PRESENTATION = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
const CT_MASTER = 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml';
const CT_LAYOUT = 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml';
const CT_SLIDE = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const CT_NOTES = 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml';
const CT_NOTES_MASTER = 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml';
const CT_THEME = 'application/vnd.openxmlformats-officedocument.theme+xml';
const CT_PRES_PROPS = 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml';
const CT_VIEW_PROPS = 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml';
const CT_TABLE_STYLES = 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml';
const CT_CORE = 'application/vnd.openxmlformats-package.core-properties+xml';

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dirOf(p) {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function baseOf(p) {
  return p.slice(p.lastIndexOf('/') + 1);
}

function extOf(p) {
  const b = baseOf(p);
  const i = b.lastIndexOf('.');
  return i < 0 ? '' : b.slice(i + 1).toLowerCase();
}

function resolveTarget(partPath, target) {
  let decoded = target;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    /* keep raw */
  }
  if (decoded.startsWith('/')) return decoded.replace(/^\/+/, '');
  return posix.normalize(posix.join(dirOf(partPath), decoded));
}

function relativeTarget(fromDir, toPath) {
  const rel = posix.relative(fromDir || '.', toPath);
  return rel || baseOf(toPath);
}

function relsPathFor(partPath) {
  return posix.join(dirOf(partPath), '_rels', `${baseOf(partPath)}.rels`);
}

function partFromRels(relsPath) {
  const relsDir = dirOf(relsPath);
  const partDir = dirOf(relsDir);
  const name = baseOf(relsPath).replace(/\.rels$/, '');
  return posix.join(partDir, name);
}

function parseAttrs(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

function parseRels(xml) {
  const rels = [];
  for (const match of String(xml).matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const attrs = parseAttrs(match[0]);
    if (!attrs.Id || !attrs.Target) continue;
    rels.push({
      id: attrs.Id,
      type: attrs.Type || '',
      target: attrs.Target,
      mode: attrs.TargetMode || '',
    });
  }
  return rels;
}

function relsXml(rels) {
  return (
    XML_HEAD +
    `<Relationships xmlns="${REL_NS}">` +
    rels
      .map(
        (rel) =>
          `<Relationship Id="${esc(rel.id)}" Type="${esc(rel.type)}" Target="${esc(rel.target)}"${
            rel.mode ? ` TargetMode="${esc(rel.mode)}"` : ''
          }/>`,
      )
      .join('') +
    '</Relationships>'
  );
}

function parseContentTypes(xml) {
  const defaults = new Map();
  const overrides = new Map();
  for (const match of String(xml).matchAll(/<Default\b[^>]*\/>/g)) {
    const attrs = parseAttrs(match[0]);
    if (attrs.Extension) defaults.set(attrs.Extension.toLowerCase(), attrs.ContentType);
  }
  for (const match of String(xml).matchAll(/<Override\b[^>]*\/>/g)) {
    const attrs = parseAttrs(match[0]);
    if (attrs.PartName) overrides.set(attrs.PartName.replace(/^\//, ''), attrs.ContentType);
  }
  return { defaults, overrides };
}

function readPackage(buf) {
  const parts = readZip(buf);
  const ctXml = parts.get('[Content_Types].xml')?.toString('utf8');
  const rootRelsXml = parts.get('_rels/.rels')?.toString('utf8');
  if (!ctXml || !rootRelsXml) throw new Error('不是有效的 PPTX 文件（缺少包结构）');

  const ct = parseContentTypes(ctXml);
  const rootRels = parseRels(rootRelsXml);
  const officeRel = rootRels.find((rel) => /\/officeDocument$/.test(rel.type));
  const presPath = officeRel ? resolveTarget('', officeRel.target) : 'ppt/presentation.xml';
  const presRelsPath = relsPathFor(presPath);
  const presXml = parts.get(presPath)?.toString('utf8');
  const presRelsXml = parts.get(presRelsPath)?.toString('utf8');
  if (!presXml || !presRelsXml) throw new Error('不是有效的 PPTX 文件（缺少 presentation.xml）');

  const rels = parseRels(presRelsXml);
  const relById = new Map(rels.map((rel) => [rel.id, rel]));

  const slides = [];
  for (const match of presXml.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/?>/g)) {
    const rel = relById.get(match[1]);
    if (rel && !rel.mode) slides.push(resolveTarget(presPath, rel.target));
  }

  const size = { cx: 12192000, cy: 6858000 };
  const sizeTag = /<p:sldSz\b[^>]*>/.exec(presXml);
  if (sizeTag) {
    const attrs = parseAttrs(sizeTag[0]);
    if (attrs.cx) size.cx = Number(attrs.cx);
    if (attrs.cy) size.cy = Number(attrs.cy);
  }

  return { parts, ct, presXml, presRels: rels, presPath, slides, size };
}

function contentTypeFor(source, origPath) {
  const override = source.ct.overrides.get(origPath);
  if (override) return override;
  const byExt = source.ct.defaults.get(extOf(origPath));
  if (byExt) return byExt;
  return null;
}

function slideXmlWithFit(xml, src, dst) {
  if (!src || !dst || (src.cx === dst.cx && src.cy === dst.cy)) return xml;
  const scale = Math.min(dst.cx / src.cx, dst.cy / src.cy);
  const w = Math.round(src.cx * scale);
  const h = Math.round(src.cy * scale);
  const x = Math.round((dst.cx - w) / 2);
  const y = Math.round((dst.cy - h) / 2);

  const tree = /<p:spTree>([\s\S]*?)<\/p:spTree>/.exec(xml);
  if (!tree) return xml;
  const head = /<p:nvGrpSpPr>[\s\S]*?<\/p:nvGrpSpPr>\s*<p:grpSpPr\s*\/>|<p:nvGrpSpPr>[\s\S]*?<\/p:nvGrpSpPr>\s*<p:grpSpPr>[\s\S]*?<\/p:grpSpPr>/.exec(
    tree[1],
  );
  if (!head) return xml;
  const children = tree[1].slice(head.index + head[0].length);
  if (!children.trim()) return xml;

  let maxId = 1;
  for (const match of xml.matchAll(/\sid="(\d+)"/g)) maxId = Math.max(maxId, Number(match[1]));

  const xfrm = `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/><a:chOff x="0" y="0"/><a:chExt cx="${src.cx}" cy="${src.cy}"/></a:xfrm>`;
  const group =
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${maxId + 1}" name="Scaled content"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr>${xfrm}</p:grpSpPr>${children}</p:grpSp>`;

  return xml.replace(tree[0], `<p:spTree>${head[0]}${group}</p:spTree>`);
}

function coreXml(title) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return (
    XML_HEAD +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>格式工坊</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    '</cp:coreProperties>'
  );
}

/**
 * @param {{buffer: Buffer, name?: string}[]} inputs
 * @param {{title?: string}} [opts]
 * @returns {Buffer}
 */
export function mergePptx(inputs, opts = {}) {
  if (!inputs.length) throw new Error('没有可合并的 PPT 文件');

  const sources = inputs.map((input) => readPackage(input.buffer));
  const targetSize = sources[0].size;
  const entries = new Map();
  const contentTypes = new Map();

  // Copy every part (except package-level ones) under a per-source prefix.
  const mappingBySource = [];
  sources.forEach((source, index) => {
    const prefix = `m${index}_`;
    const mapping = new Map();
    const excluded = new Set([
      '[Content_Types].xml',
      '_rels/.rels',
      source.presPath,
      relsPathFor(source.presPath),
      'docProps/app.xml',
      'docProps/core.xml',
      'docProps/thumbnail.jpeg',
      'docProps/thumbnail.jpg',
      'docProps/custom.xml',
    ]);

    for (const [partPath, data] of source.parts) {
      if (excluded.has(partPath) || partPath.endsWith('/')) continue;
      const newPath = posix.join(dirOf(partPath), `${prefix}${baseOf(partPath)}`);
      mapping.set(partPath, newPath);
      const type = contentTypeFor(source, partPath);
      if (type) contentTypes.set(newPath, type);
      entries.set(newPath, data);
    }
    mappingBySource.push(mapping);
  });

  // Rewrite relationships inside every copied part.
  sources.forEach((source, index) => {
    const mapping = mappingBySource[index];
    for (const [origPath, newPath] of mapping) {
      if (!origPath.endsWith('.rels')) continue;
      const xml = source.parts.get(origPath)?.toString('utf8');
      if (!xml) continue;
      const origPart = partFromRels(origPath);
      const newPart = mapping.get(origPart) || newPath;
      const newDir = dirOf(newPart);
      const rewritten = [];
      for (const rel of parseRels(xml)) {
        if (rel.mode === 'External' || /^[a-z][a-z0-9+.-]*:/i.test(rel.target)) {
          rewritten.push(rel);
          continue;
        }
        const targetPath = resolveTarget(origPart, rel.target);
        const mapped = mapping.get(targetPath);
        if (!mapped) {
          if (/\/thumbnail$/.test(rel.type)) continue;
          throw new Error(`PPT 合并失败：关系目标缺失 ${targetPath}`);
        }
        rewritten.push({ ...rel, target: relativeTarget(newDir, mapped) });
      }
      entries.set(newPath, Buffer.from(relsXml(rewritten)));
    }
  });

  // Scale slides that come from a deck with another aspect ratio.
  sources.forEach((source, index) => {
    if (source.size.cx === targetSize.cx && source.size.cy === targetSize.cy) return;
    const mapping = mappingBySource[index];
    for (const slidePath of source.slides) {
      const mapped = mapping.get(slidePath);
      if (!mapped) continue;
      const xml = entries.get(mapped)?.toString('utf8');
      if (xml) entries.set(mapped, Buffer.from(slideXmlWithFit(xml, source.size, targetSize)));
    }
  });

  // Rebuild presentation.xml + its relationships.
  const presRels = [];
  const masterIds = [];
  const notesMasterIds = [];
  const slideIds = [];
  let rid = 1;

  sources.forEach((source, index) => {
    const mapping = mappingBySource[index];
    for (const rel of source.presRels) {
      const type = rel.type;
      if (type === SLIDE_TYPE || /\/slideMaster$/.test(type) || /\/notesMaster$/.test(type)) continue;
      if (/\/thumbnail$/.test(type) || /\/printerSettings$/.test(type) || /\/handoutMaster$/.test(type)) continue;
      if (rel.mode === 'External') continue;
      const targetPath = resolveTarget(source.presPath, rel.target);
      const mapped = mapping.get(targetPath);
      if (!mapped) continue;
      presRels.push({ id: `rId${rid++}`, type, target: relativeTarget('ppt', mapped), mode: '' });
    }

    for (const rel of source.presRels) {
      if (!/\/slideMaster$/.test(rel.type)) continue;
      const mapped = mapping.get(resolveTarget(source.presPath, rel.target));
      if (!mapped) continue;
      const id = `rId${rid++}`;
      presRels.push({ id, type: rel.type, target: relativeTarget('ppt', mapped), mode: '' });
      masterIds.push({ id: 2147483648 + masterIds.length, rid: id });
    }

    for (const rel of source.presRels) {
      if (!/\/notesMaster$/.test(rel.type)) continue;
      const mapped = mapping.get(resolveTarget(source.presPath, rel.target));
      if (!mapped) continue;
      const id = `rId${rid++}`;
      presRels.push({ id, type: rel.type, target: relativeTarget('ppt', mapped), mode: '' });
      notesMasterIds.push({ id: 2147484648 + notesMasterIds.length, rid: id });
    }

    for (const slidePath of source.slides) {
      const mapped = mapping.get(slidePath);
      if (!mapped) continue;
      const id = `rId${rid++}`;
      presRels.push({ id, type: SLIDE_TYPE, target: relativeTarget('ppt', mapped), mode: '' });
      slideIds.push({ id: 256 + slideIds.length, rid: id });
    }
  });

  const base = sources[0];
  const rootOpen = /<p:presentation\b[^>]*>/.exec(base.presXml)?.[0];
  if (!rootOpen) throw new Error('PPT 合并失败：presentation.xml 结构异常');
  const sldSz = (/<p:sldSz\b[^>]*\/?>/.exec(base.presXml)?.[0] || '').replace(/\s+type="[^"]*"/, '');
  const notesSz = /<p:notesSz\b[^>]*\/?>/.exec(base.presXml)?.[0] || '';
  const defaultTextStyle = /<p:defaultTextStyle\b[^>]*\/>|<p:defaultTextStyle\b[^>]*>[\s\S]*?<\/p:defaultTextStyle>/.exec(
    base.presXml,
  )?.[0];

  const presentationXml =
    XML_HEAD +
    rootOpen +
    `<p:sldMasterIdLst>${masterIds.map((m) => `<p:sldMasterId id="${m.id}" r:id="${m.rid}"/>`).join('')}</p:sldMasterIdLst>` +
    (notesMasterIds.length
      ? `<p:notesMasterIdLst>${notesMasterIds
          .map((m) => `<p:notesMasterId id="${m.id}" r:id="${m.rid}"/>`)
          .join('')}</p:notesMasterIdLst>`
      : '') +
    `<p:sldIdLst>${slideIds.map((s) => `<p:sldId id="${s.id}" r:id="${s.rid}"/>`).join('')}</p:sldIdLst>` +
    sldSz +
    notesSz +
    (defaultTextStyle || '') +
    '</p:presentation>';

  const rootRels =
    XML_HEAD +
    `<Relationships xmlns="${REL_NS}">` +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '</Relationships>';

  entries.set('ppt/presentation.xml', Buffer.from(presentationXml));
  entries.set('ppt/_rels/presentation.xml.rels', Buffer.from(relsXml(presRels)));
  entries.set('_rels/.rels', Buffer.from(rootRels));
  entries.set('docProps/core.xml', Buffer.from(coreXml(opts.title || '合并演示文稿')));

  // Content types for every part.
  const MEDIA_TYPES = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    bmp: 'image/bmp',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    emf: 'image/x-emf',
    wmf: 'image/x-wmf',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
  };
  const defaults = new Map([
    ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
    ['xml', 'application/xml'],
  ]);
  for (const partPath of entries.keys()) {
    const ext = extOf(partPath);
    if (MEDIA_TYPES[ext]) defaults.set(ext, MEDIA_TYPES[ext]);
  }

  const overrides = new Map(contentTypes);
  overrides.set('ppt/presentation.xml', CT_PRESENTATION);
  overrides.set('docProps/core.xml', CT_CORE);
  for (const partPath of entries.keys()) {
    if (partPath === '[Content_Types].xml' || partPath.endsWith('.rels')) continue;
    if (!overrides.has(partPath)) overrides.set(partPath, 'application/octet-stream');
  }

  entries.set(
    '[Content_Types].xml',
    Buffer.from(
      XML_HEAD +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        [...defaults]
          .map(([ext, type]) => `<Default Extension="${esc(ext)}" ContentType="${esc(type)}"/>`)
          .join('') +
        [...overrides]
          .map(([part, type]) => `<Override PartName="/${esc(part)}" ContentType="${esc(type)}"/>`)
          .join('') +
        '</Types>',
    ),
  );

  return createZip([...entries].map(([name, data]) => ({ name, data })));
}

export function isPptxPackage(buffer) {
  try {
    const parts = readZip(buffer);
    return parts.has('ppt/presentation.xml');
  } catch {
    return false;
  }
}

export { readPackage };
