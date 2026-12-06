/**
 * PDF merge / images-to-PDF using the vendored pdf-lib (MIT).
 * Pages stay vector/text — nothing is rasterised.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PDFDocument } = require('./vendor/pdf-lib.cjs');

const MAX_PAGE_POINTS = 14400; // 200 inches

function isJpeg(buf) {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isPng(buf) {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

/** pdf-lib reads DataView at offset 0; Node Buffers may be slices of a shared pool. */
function toBytes(buf) {
  return new Uint8Array(buf);
}

/**
 * @param {({kind:'pdf', buffer:Buffer, name?:string} | {kind:'image', buffer:Buffer, mime?:string, name?:string})[]} items
 * @param {{title?:string}} [opts]
 */
export async function mergePdf(items, opts = {}) {
  if (!items.length) throw new Error('没有可合并的文件');

  const out = await PDFDocument.create();
  let pages = 0;

  for (const item of items) {
    if (item.kind === 'pdf') {
      let source;
      try {
        source = await PDFDocument.load(toBytes(item.buffer), { updateMetadata: false });
      } catch (error) {
        const message = String(error?.message || error);
        if (/encrypt/i.test(message)) throw new Error('PDF 已加密，暂不支持合并');
        throw new Error('PDF 无法解析，可能已损坏');
      }
      if (source.isEncrypted) throw new Error('PDF 已加密，暂不支持合并');
      const copied = await out.copyPages(source, source.getPageIndices());
      for (const page of copied) {
        out.addPage(page);
        pages += 1;
      }
      continue;
    }

    const buffer = item.buffer;
    let image;
    if (isJpeg(buffer)) image = await out.embedJpg(toBytes(buffer));
    else if (isPng(buffer)) image = await out.embedPng(toBytes(buffer));
    else throw new Error('图片格式暂不支持合成 PDF（请使用 JPG 或 PNG）');

    // Match the image's pixel size at 96 DPI, then clamp absurd dimensions.
    let width = (image.width * 72) / 96;
    let height = (image.height * 72) / 96;
    const factor = Math.min(1, MAX_PAGE_POINTS / Math.max(width, height));
    width = Math.round(width * factor);
    height = Math.round(height * factor);

    const page = out.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
    pages += 1;
  }

  if (!pages) throw new Error('合并结果为空');
  out.setTitle(opts.title || '合并文档');
  out.setCreator('格式工坊 FormatForge');
  out.setProducer('FormatForge');
  const bytes = await out.save();
  return { bytes: Buffer.from(bytes), pages };
}

/** Split a PDF into one single-page PDF per page. */
export async function splitPdfPages(buffer) {
  let source;
  try {
    source = await PDFDocument.load(toBytes(buffer), { updateMetadata: false });
  } catch (error) {
    const message = String(error?.message || error);
    if (/encrypt/i.test(message)) throw new Error('PDF 已加密，暂不支持拆分');
    throw new Error('PDF 无法解析，可能已损坏');
  }
  if (source.isEncrypted) throw new Error('PDF 已加密，暂不支持拆分');

  const pages = [];
  const total = source.getPageCount();
  for (let index = 0; index < total; index += 1) {
    const single = await PDFDocument.create();
    const [page] = await single.copyPages(source, [index]);
    single.addPage(page);
    single.setTitle(`第 ${index + 1} 页`);
    pages.push(Buffer.from(await single.save()));
  }
  if (!pages.length) throw new Error('这份 PDF 没有页面');
  return pages;
}
