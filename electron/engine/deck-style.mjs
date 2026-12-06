/**
 * Build a deck from a cover-derived style profile.
 *
 * The cover is not copied as an image: its colours, fonts and slide size are
 * applied to a freshly built deck (cover → agenda → sections → content →
 * closing), so the result reads as a continuation of the customer's page.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildPptxFromOutline, parseOutline } from './lib/pptx-generate.mjs';
import { decodeText } from './lib/textkit.mjs';
import { deliverFile } from './output.mjs';
import { sanitizeName } from './convert.mjs';

const DEFAULT_OUTLINE = `## 背景
- 客户是谁，现在在做什么
- 这次要解决的问题

## 方案
- 我们提供什么
- 为什么这条路可行

## 结果
- 关键数字与证据

## 下一步
- 时间表
- 需要谁拍板`;

export async function buildDeckFromStyle({
  app,
  style,
  outlineText,
  agenda = true,
  closing = true,
  outputDir,
  workDir,
  onProgress,
}) {
  await fsp.mkdir(workDir, { recursive: true });
  const progress = (value, message) => onProgress?.(Math.max(0, Math.min(0.99, value)), message);
  const tempOut = path.join(workDir, `deck-${crypto.randomUUID()}.pptx`);

  try {
    progress(0.1, '读取大纲…');
    const text = String(outlineText || '').trim() || DEFAULT_OUTLINE;
    const title = style.title || style.name || '演示文稿';
    const outline = parseOutline(text.startsWith('#') ? text : `# ${title}\n\n${text}`, title);
    if (!outline.slides.length) throw new Error('大纲里没有可排版的标题');

    progress(0.45, `排版 ${outline.slides.length} 页…`);
    const themeSpec = {
      label: style.name,
      accent: style.colors.accent,
      ink: style.colors.ink,
      paper: style.colors.paper,
      muted: style.colors.muted,
      soft: style.colors.soft,
      kicker: style.source === 'pptx' ? 'PRESENTATION' : 'DECK',
      footer: style.footer || '',
    };

    const buffer = buildPptxFromOutline(outline, {
      themeSpec,
      size: style.width && style.height ? { cx: style.width, cy: style.height } : undefined,
      fontFamily: style.fonts?.heading || 'Microsoft YaHei',
      agenda,
      closing,
    });
    await fsp.writeFile(tempOut, buffer);

    progress(0.85, '写入文件…');
    const record = await deliverFile(
      app,
      tempOut,
      sanitizeName(`${style.name || title} · 演示稿.pptx`),
      outputDir,
    );
    progress(1, `完成 · ${record.name}`);
    return { ...record, slides: outline.slides.length + (agenda ? 1 : 0) + (closing ? 1 : 0) };
  } catch (error) {
    await fsp.unlink(tempOut).catch(() => {});
    throw Object.assign(new Error(error?.message || String(error)), { code: error?.code || 'deck-failed' });
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export { DEFAULT_OUTLINE };
