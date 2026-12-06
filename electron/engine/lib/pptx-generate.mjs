/**
 * Generate an editable PPTX from a Markdown outline.
 *
 * Supported outline syntax:
 *   # 演示标题          -> deck title (first one) / section divider (later ones)
 *   ## 幻灯片标题        -> new content slide
 *   - 要点 / 1. 要点     -> bullets (two-space indent = level 2)
 *   ### 小标题          -> bold sub-heading inside the current slide
 *   > 备注              -> muted note paragraph
 *   plain text          -> paragraph
 *   **bold**            -> bold run
 */
import fs from 'node:fs';
import { createZip } from './zip.mjs';

const THEME_XML = fs.readFileSync(new URL('./theme1.xml', import.meta.url));
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';

const SIZES = {
  '16:9': { cx: 12192000, cy: 6858000 },
  '4:3': { cx: 9144000, cy: 6858000 },
};

export const THEMES = {
  ember: { label: '朱砂', accent: 'E2502A', ink: '17150F', paper: 'FFFDF8', muted: '7C7568', soft: 'FBE8E1' },
  ocean: { label: '墨蓝', accent: '1F5F8B', ink: '12212C', paper: 'F6FAFC', muted: '5F7280', soft: 'E3EFF6' },
  forest: { label: '松绿', accent: '2C7A58', ink: '15241C', paper: 'F7FBF8', muted: '62756A', soft: 'E4F2EA' },
  midnight: { label: '夜航', accent: 'F0A44B', ink: 'F5F1E8', paper: '15171C', muted: 'A8A296', soft: '2A2118' },
};

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripInline(text) {
  return String(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .trim();
}

function splitInlineBold(text) {
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) => (part.startsWith('**') && part.endsWith('**') ? { text: part.slice(2, -2), bold: true } : { text: part, bold: false }));
}

export function parseOutline(markdown, fallbackTitle = '') {
  const lines = String(markdown || '')
    .replace(/\r\n?/g, '\n')
    .split('\n');

  let markdownTitle = '';
  const subtitleLines = [];
  const slides = [];
  let current = null;
  let sections = 0;

  const startSlide = (type, title) => {
    current = { type, title: stripInline(title), bullets: [], notes: [] };
    slides.push(current);
    if (type === 'section') sections += 1;
  };

  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^#\s+/.test(trimmed)) {
      const text = trimmed.replace(/^#\s+/, '');
      if (!markdownTitle) markdownTitle = stripInline(text);
      else {
        startSlide('section', text);
        current.index = sections;
      }
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      startSlide('content', trimmed.replace(/^##\s+/, ''));
      continue;
    }
    if (/^###\s+/.test(trimmed)) {
      if (!current) startSlide('content', '概述');
      current.bullets.push({ text: stripInline(trimmed.replace(/^###\s+/, '')), level: 0, subhead: true });
      continue;
    }
    if (/^>\s+/.test(trimmed)) {
      if (current) current.notes.push(stripInline(trimmed.replace(/^>\s+/, '')));
      continue;
    }
    if (/^([-*+]|\d+[.)])\s+/.test(trimmed)) {
      if (!current) startSlide('content', '概述');
      const indent = line.match(/^\s*/)[0].length;
      const text = trimmed.replace(/^([-*+]|\d+[.)])\s+/, '');
      current.bullets.push({ text: stripInline(text), level: indent >= 2 ? 1 : 0 });
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed)) continue;

    if (!current) subtitleLines.push(stripInline(trimmed));
    else current.bullets.push({ text: stripInline(trimmed), level: 0, plain: true });
  }

  const contentSlides = slides.filter((slide) => slide.type !== 'section' || slide.title);
  const deckTitle =
    markdownTitle.trim() ||
    String(fallbackTitle || '').trim() ||
    contentSlides[0]?.title ||
    '未命名演示文稿';

  const outline = {
    title: deckTitle,
    subtitle: subtitleLines.join(' · '),
    slides: [
      { type: 'title', title: deckTitle, subtitle: subtitleLines.join(' · '), bullets: [], notes: [] },
      ...slides.slice(0, 200),
    ],
  };
  return outline;
}

function color(hex, alpha) {
  return alpha ? `<a:srgbClr val="${hex}"><a:alpha val="${alpha}"/></a:srgbClr>` : `<a:srgbClr val="${hex}"/>`;
}

// Set for the duration of one synchronous build so every run uses the deck's font.
let activeFont = 'Microsoft YaHei';

function runXml(text, { size, colorHex, bold = false, italic = false, alpha, spacing = 0 }) {
  return (
    `<a:r><a:rPr lang="zh-CN" altLang="en-US" sz="${Math.round(size * 100)}" b="${bold ? 1 : 0}" i="${italic ? 1 : 0}"${
      spacing ? ` spc="${spacing}"` : ''
    } dirty="0">` +
    `<a:solidFill>${color(colorHex, alpha)}</a:solidFill>` +
    `<a:latin typeface="${activeFont}"/><a:ea typeface="${activeFont}"/><a:cs typeface="${activeFont}"/>` +
    `</a:rPr><a:t>${esc(text)}</a:t></a:r>`
  );
}

function paragraphXml(text, opts) {
  const { size, colorHex, bullet = null, level = 0, align = 'l', spaceBefore = 0, alpha, subhead = false, italic = false } = opts;
  const marL = bullet ? 320040 + level * 320040 : 0;
  const indent = bullet ? -320040 : 0;
  const pPr =
    `<a:pPr algn="${align}" marL="${marL}" indent="${indent}">` +
    '<a:lnSpc><a:spcPct val="112000"/></a:lnSpc>' +
    (spaceBefore ? `<a:spcBef><a:spcPts val="${Math.round(spaceBefore * 100)}"/></a:spcBef>` : '') +
    (bullet
      ? `<a:buClr>${color(opts.accent)}</a:buClr><a:buFont typeface="Arial"/><a:buChar char="${bullet}"/>`
      : '<a:buNone/>') +
    '</a:pPr>';
  const runs = splitInlineBold(text)
    .map((part) => runXml(part.text, { size, colorHex, bold: subhead || part.bold, italic, alpha }))
    .join('');
  return `<a:p>${pPr}${runs}<a:endParaRPr lang="zh-CN" altLang="en-US" sz="${Math.round(size * 100)}" dirty="0"/></a:p>`;
}

function textBoxXml(id, { x, y, w, h, paragraphs, anchor = 't' }) {
  return (
    '<p:sp><p:nvSpPr>' +
    `<p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/>` +
    '</p:nvSpPr><p:spPr>' +
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>' +
    '</p:spPr><p:txBody>' +
    `<a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>` +
    paragraphs.join('') +
    '</p:txBody></p:sp>'
  );
}

function rectXml(id, { x, y, w, h, fillHex, alpha }) {
  return (
    '<p:sp><p:nvSpPr>' +
    `<p:cNvPr id="${id}" name="Bar ${id}"/><p:cNvSpPr/><p:nvPr/>` +
    '</p:nvSpPr><p:spPr>' +
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    `<a:solidFill>${color(fillHex, alpha)}</a:solidFill><a:ln><a:noFill/></a:ln>` +
    '</p:spPr></p:sp>'
  );
}

function slideXml({ width, height, background, shapes }) {
  return (
    XML_HEAD +
    `<p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:cSld>` +
    `<p:bg><p:bgPr><a:solidFill>${color(background)}</a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    shapes.join('') +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}

function bulletSize(count) {
  if (count <= 2) return 26;
  if (count <= 3) return 23;
  if (count <= 5) return 19;
  if (count <= 7) return 17;
  if (count <= 9) return 15;
  return 13.5;
}

function buildTitleSlide(slide, theme, width, height) {
  const shapes = [];
  const accentW = Math.round(Math.min(width, height) * 0.028);
  shapes.push(rectXml(2, { x: 0, y: 0, w: accentW, h: height, fillHex: theme.accent }));
  shapes.push(
    textBoxXml(3, {
      x: Math.round(width * 0.072),
      y: Math.round(height * 0.11),
      w: Math.round(width * 0.7),
      h: 320000,
      paragraphs: [paragraphXml(theme.kicker || 'PRESENTATION', { size: 10.5, colorHex: theme.muted, spacing: 320 })],
    }),
  );
  shapes.push(
    rectXml(4, {
      x: Math.round(width * 0.075),
      y: Math.round(height * 0.245),
      w: Math.round(width * 0.06),
      h: 52000,
      fillHex: theme.accent,
    }),
  );
  shapes.push(
    textBoxXml(5, {
      x: Math.round(width * 0.072),
      y: Math.round(height * 0.285),
      w: Math.round(width * 0.82),
      h: Math.round(height * 0.34),
      paragraphs: [
        paragraphXml(slide.title, {
          size: slide.title.length > 24 ? 36 : 44,
          colorHex: theme.ink,
          subhead: true,
          spaceBefore: 0,
        }),
      ],
    }),
  );
  if (slide.subtitle) {
    shapes.push(
      textBoxXml(6, {
        x: Math.round(width * 0.075),
        y: Math.round(height * 0.66),
        w: Math.round(width * 0.78),
        h: Math.round(height * 0.16),
        paragraphs: [paragraphXml(slide.subtitle, { size: 17, colorHex: theme.muted })],
      }),
    );
  }
  if (theme.footer) {
    shapes.push(
      textBoxXml(7, {
        x: Math.round(width * 0.075),
        y: Math.round(height * 0.905),
        w: Math.round(width * 0.5),
        h: 260000,
        paragraphs: [paragraphXml(theme.footer, { size: 9, colorHex: theme.muted, spacing: 120 })],
      }),
    );
  }
  return slideXml({ width, height, background: theme.paper, shapes });
}

function buildSectionSlide(slide, index, theme, width, height) {
  const shapes = [];
  shapes.push(
    textBoxXml(2, {
      x: Math.round(width * 0.08),
      y: Math.round(height * 0.12),
      w: Math.round(width * 0.6),
      h: 300000,
      paragraphs: [
        paragraphXml(`SECTION ${String(index).padStart(2, '0')}`, {
          size: 10.5,
          colorHex: 'FFFFFF',
          alpha: 70000,
          spacing: 360,
        }),
      ],
    }),
  );
  shapes.push(
    rectXml(3, {
      x: Math.round(width * 0.082),
      y: Math.round(height * 0.38),
      w: Math.round(width * 0.055),
      h: 52000,
      fillHex: 'FFFFFF',
      alpha: 70000,
    }),
  );
  shapes.push(
    textBoxXml(4, {
      x: Math.round(width * 0.078),
      y: Math.round(height * 0.43),
      w: Math.round(width * 0.84),
      h: Math.round(height * 0.3),
      paragraphs: [paragraphXml(slide.title, { size: slide.title.length > 20 ? 32 : 40, colorHex: 'FFFFFF', subhead: true })],
    }),
  );
  return slideXml({ width, height, background: theme.accent, shapes });
}

function buildAgendaSlide(items, theme, width, height) {
  const shapes = [];
  const accentW = Math.round(Math.min(width, height) * 0.028);
  shapes.push(rectXml(2, { x: 0, y: 0, w: accentW, h: height, fillHex: theme.accent }));
  shapes.push(
    textBoxXml(3, {
      x: Math.round(width * 0.072),
      y: Math.round(height * 0.09),
      w: Math.round(width * 0.5),
      h: 300000,
      paragraphs: [paragraphXml('CONTENTS', { size: 10.5, colorHex: theme.muted, spacing: 320 })],
    }),
  );
  shapes.push(
    textBoxXml(4, {
      x: Math.round(width * 0.072),
      y: Math.round(height * 0.15),
      w: Math.round(width * 0.6),
      h: Math.round(height * 0.12),
      paragraphs: [paragraphXml('目录', { size: 30, colorHex: theme.ink, subhead: true })],
    }),
  );
  const columns = items.length > 6 ? 2 : 1;
  const perColumn = Math.ceil(items.length / columns);
  items.forEach((item, index) => {
    const column = Math.floor(index / perColumn);
    const row = index % perColumn;
    const x = Math.round(width * (0.075 + column * 0.46));
    const y = Math.round(height * (0.32 + row * (0.56 / Math.max(perColumn, 1))));
    shapes.push(
      textBoxXml(10 + index, {
        x,
        y,
        w: Math.round(width * 0.4),
        h: 360000,
        paragraphs: [
          paragraphXml(`${String(index + 1).padStart(2, '0')}  ${item}`, {
            size: 16,
            colorHex: theme.ink,
            accent: theme.accent,
          }),
        ],
      }),
    );
  });
  return slideXml({ width, height, background: theme.paper, shapes });
}

function buildClosingSlide(theme, width, height, text = '谢谢观看') {
  const shapes = [];
  shapes.push(
    textBoxXml(2, {
      x: Math.round(width * 0.08),
      y: Math.round(height * 0.3),
      w: Math.round(width * 0.84),
      h: Math.round(height * 0.25),
      paragraphs: [paragraphXml(text, { size: 48, colorHex: theme.paper, subhead: true, align: 'ctr' })],
    }),
  );
  if (theme.footer) {
    shapes.push(
      textBoxXml(3, {
        x: Math.round(width * 0.08),
        y: Math.round(height * 0.58),
        w: Math.round(width * 0.84),
        h: 320000,
        paragraphs: [paragraphXml(theme.footer, { size: 12, colorHex: theme.paper, alpha: 75000, align: 'ctr' })],
      }),
    );
  }
  return slideXml({ width, height, background: theme.accent, shapes });
}

function buildContentSlide(slide, pageNumber, theme, width, height) {
  const shapes = [];
  shapes.push(
    textBoxXml(2, {
      x: Math.round(width * 0.066),
      y: Math.round(height * 0.072),
      w: Math.round(width * 0.87),
      h: Math.round(height * 0.13),
      paragraphs: [paragraphXml(slide.title || ' ', { size: 27, colorHex: theme.ink, subhead: true })],
    }),
  );
  shapes.push(
    rectXml(3, {
      x: Math.round(width * 0.068),
      y: Math.round(height * 0.205),
      w: Math.round(width * 0.052),
      h: 44000,
      fillHex: theme.accent,
    }),
  );

  const body = [];
  for (const bullet of slide.bullets) {
    if (!bullet.text) continue;
    if (bullet.subhead) {
      body.push(
        paragraphXml(bullet.text, {
          size: 15,
          colorHex: theme.accent,
          subhead: true,
          spaceBefore: body.length ? 8 : 0,
        }),
      );
    } else if (bullet.plain) {
      body.push(paragraphXml(bullet.text, { size: 15, colorHex: theme.ink, spaceBefore: body.length ? 6 : 0 }));
    } else {
      body.push(
        paragraphXml(bullet.text, {
          size: bullet.level ? 15 : bulletSize(slide.bullets.length),
          colorHex: bullet.level ? theme.muted : theme.ink,
          bullet: bullet.level ? '–' : '•',
          level: bullet.level,
          accent: theme.accent,
          spaceBefore: body.length ? 6 : 0,
        }),
      );
    }
  }
  for (const note of slide.notes) {
    body.push(paragraphXml(note, { size: 12.5, colorHex: theme.muted, italic: true, spaceBefore: 10 }));
  }
  if (!body.length) body.push(paragraphXml('（这一页还没有内容）', { size: 14, colorHex: theme.muted }));

  const bodyY = Math.round(height * (slide.bullets.length <= 2 ? 0.33 : 0.28));
  shapes.push(
    textBoxXml(4, {
      x: Math.round(width * 0.068),
      y: bodyY,
      w: Math.round(width * 0.864),
      h: Math.round(height * 0.6),
      paragraphs: body,
      anchor: 't',
    }),
  );

  if (theme.footer) {
    shapes.push(
      textBoxXml(5, {
        x: Math.round(width * 0.066),
        y: Math.round(height * 0.925),
        w: Math.round(width * 0.4),
        h: 220000,
        paragraphs: [paragraphXml(theme.footer, { size: 8.5, colorHex: theme.muted, spacing: 100 })],
      }),
    );
  }
  shapes.push(
    textBoxXml(6, {
      x: Math.round(width * 0.83),
      y: Math.round(height * 0.915),
      w: Math.round(width * 0.1),
      h: 240000,
      paragraphs: [
        paragraphXml(`${String(pageNumber).padStart(2, '0')}`, {
          size: 10,
          colorHex: theme.muted,
          align: 'r',
          spacing: 100,
        }),
      ],
    }),
  );
  return slideXml({ width, height, background: theme.paper, shapes });
}

function buildPresentation({ width, height, title, slideXmlList }) {
  const contentTypes = [
    XML_HEAD,
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Default Extension="png" ContentType="image/png"/>',
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    ...slideXmlList.map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    ),
    '</Types>',
  ].join('');

  const rootRels =
    XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '</Relationships>';

  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core =
    XML_HEAD +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>格式工坊</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    '</cp:coreProperties>';

  const slideIds = slideXmlList.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('');
  const presentation =
    XML_HEAD +
    `<p:presentation xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">` +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    `<p:sldIdLst>${slideIds}</p:sldIdLst>` +
    `<p:sldSz cx="${width}" cy="${height}"/><p:notesSz cx="6858000" cy="9144000"/>` +
    '</p:presentation>';

  const presentationRels =
    XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
    slideXmlList
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
      )
      .join('') +
    '</Relationships>';

  const emptyTree =
    '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>';

  const master =
    XML_HEAD +
    `<p:sldMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${emptyTree}</p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
    '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4000"/></a:lvl1pPr></p:titleStyle>' +
    '<p:bodyStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:bodyStyle>' +
    '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles>' +
    '</p:sldMaster>';

  const masterRels =
    XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
    '</Relationships>';

  const layout =
    XML_HEAD +
    `<p:sldLayout xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" type="blank" preserve="1">` +
    `<p:cSld name="Blank">${emptyTree}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

  const layoutRels =
    XML_HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
    '</Relationships>';

  const entries = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: '_rels/.rels', data: Buffer.from(rootRels) },
    { name: 'docProps/core.xml', data: Buffer.from(core) },
    { name: 'ppt/presentation.xml', data: Buffer.from(presentation) },
    { name: 'ppt/_rels/presentation.xml.rels', data: Buffer.from(presentationRels) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: Buffer.from(master) },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: Buffer.from(masterRels) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: Buffer.from(layout) },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: Buffer.from(layoutRels) },
    { name: 'ppt/theme/theme1.xml', data: THEME_XML },
  ];

  slideXmlList.forEach((xml, i) => {
    entries.push({ name: `ppt/slides/slide${i + 1}.xml`, data: Buffer.from(xml) });
    entries.push({
      name: `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      data: Buffer.from(
        XML_HEAD +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
          '</Relationships>',
      ),
    });
  });

  return createZip(entries);
}

/**
 * @param {ReturnType<typeof parseOutline>} outline
 * @param {{theme?: keyof typeof THEMES, ratio?: '16:9'|'4:3'}} [options]
 */
export function buildPptxFromOutline(outline, options = {}) {
  const theme = options.themeSpec ? { ...THEMES.ember, ...options.themeSpec } : THEMES[options.theme] || THEMES.ember;
  const size = options.size || SIZES[options.ratio] || SIZES['16:9'];
  activeFont = options.fontFamily || 'Microsoft YaHei';
  const slideXmlList = [];
  const sections = outline.slides.filter((slide) => slide.type === 'section').map((slide) => slide.title);
  const agendaItems = sections.length ? sections : outline.slides.filter((slide) => slide.type === 'content').map((slide) => slide.title).slice(0, 8);
  let page = 0;

  for (let i = 0; i < outline.slides.length; i++) {
    const slide = outline.slides[i];
    if (slide.type === 'title') {
      if (i === 0) {
        slideXmlList.push(buildTitleSlide(slide, theme, size.cx, size.cy));
        if (options.agenda && agendaItems.length) {
          slideXmlList.push(buildAgendaSlide(agendaItems, theme, size.cx, size.cy));
        }
        continue;
      }
    }
    page += 1;
    if (slide.type === 'section') {
      slideXmlList.push(buildSectionSlide(slide, slide.index || page, theme, size.cx, size.cy));
    } else {
      slideXmlList.push(buildContentSlide(slide, page, theme, size.cx, size.cy));
    }
  }

  if (options.closing) {
    slideXmlList.push(buildClosingSlide(theme, size.cx, size.cy, options.closingText || '谢谢观看'));
  }

  if (!slideXmlList.length) {
    slideXmlList.push(
      buildContentSlide(
        { title: outline.title, bullets: [], notes: [] },
        1,
        theme,
        size.cx,
        size.cy,
      ),
    );
  }

  return buildPresentation({ width: size.cx, height: size.cy, title: outline.title, slideXmlList });
}

export { SIZES };
