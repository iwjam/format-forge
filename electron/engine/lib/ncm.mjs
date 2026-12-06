/**
 * NCM (NetEase Cloud Music encrypted container) decoder.
 *
 * Layout (little-endian):
 *   "CTENFDAM" [8] | gap [2] | keyLen u32 | key[keyLen] (AES-128-ECB, xor 0x64)
 *   | metaLen u32 | meta[metaLen] (base64 after 22-byte prefix, AES-128-ECB, xor 0x63)
 *   | crc32 [4] | coverLen u32 | cover[coverLen] | RC4-like keystream encrypted audio
 *
 * The audio keystream repeats every 256 bytes, so it can be precomputed once.
 */
import crypto from 'node:crypto';

const CORE_KEY = Buffer.from('hzHRAmso5kInbaxW', 'ascii');
const META_KEY = Buffer.from("#14ljk_!\\]&0U<'(", 'ascii');
const MAGIC = 'CTENFDAM';

export class NcmError extends Error {
  constructor(message, code = 'ncm-invalid') {
    super(message);
    this.code = code;
  }
}

export function isNcm(buf) {
  return Buffer.isBuffer(buf) && buf.length > 16 && buf.toString('latin1', 0, 8) === MAGIC;
}

function aesEcbDecrypt(data, key) {
  const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function stripPkcs7(buf) {
  if (!buf.length) return buf;
  const pad = buf[buf.length - 1];
  if (pad >= 1 && pad <= 16 && pad <= buf.length) {
    for (let i = buf.length - pad; i < buf.length; i++) {
      if (buf[i] !== pad) return buf;
    }
    return buf.subarray(0, buf.length - pad);
  }
  return buf;
}

function buildKeystream(key) {
  const box = new Uint8Array(256);
  for (let i = 0; i < 256; i++) box[i] = i;
  let c = 0;
  let last = 0;
  let k = 0;
  for (let i = 0; i < 256; i++) {
    const swap = box[i];
    c = (swap + last + key[k]) & 0xff;
    k = (k + 1) % key.length;
    box[i] = box[c];
    box[c] = swap;
    last = c;
  }
  // ks[j] = S[S[j] + S[(S[j] + j) mod 256]] — the byte at audio offset i uses ks[(i + 1) mod 256].
  const stream = Buffer.allocUnsafe(256);
  for (let j = 0; j < 256; j++) {
    const sj = box[j];
    const inner = box[(sj + j) & 0xff];
    stream[j] = box[(sj + inner) & 0xff];
  }
  return stream;
}

function decryptAudio(buf, start, keystream) {
  const out = Buffer.allocUnsafe(buf.length - start);
  for (let i = 0, n = out.length; i < n; i++) {
    out[i] = buf[start + i] ^ keystream[(i + 1) & 0xff];
  }
  return out;
}

function detectCodec(head) {
  if (head.length >= 4 && head.toString('latin1', 0, 4) === 'fLaC') return { ext: 'flac', mime: 'audio/flac' };
  if (head.length >= 3 && head.toString('latin1', 0, 3) === 'ID3') return { ext: 'mp3', mime: 'audio/mpeg' };
  if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return { ext: 'mp3', mime: 'audio/mpeg' };
  // MP4/M4A container (rare inside NCM, but possible)
  if (head.length >= 8 && head.toString('latin1', 4, 8) === 'ftyp') return { ext: 'm4a', mime: 'audio/mp4' };
  if (head.length >= 12 && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (head.length >= 4 && head.toString('latin1', 0, 4) === 'OggS') return { ext: 'ogg', mime: 'audio/ogg' };
  return null;
}

function sniffCover(frame) {
  if (!frame || frame.length < 8) return null;
  const candidates = [0, 4, 8];
  for (const at of candidates) {
    const s = frame.subarray(at);
    if (s.length < 4) continue;
    if (s[0] === 0xff && s[1] === 0xd8) return { data: s, mime: 'image/jpeg' };
    if (s[0] === 0x89 && s[1] === 0x50 && s[2] === 0x4e && s[3] === 0x47) return { data: s, mime: 'image/png' };
  }
  return null;
}

function normalizeArtists(value) {
  if (!value) return '';
  if (Array.isArray(value)) {
    return value
      .map((item) => (Array.isArray(item) ? item[0] : typeof item === 'string' ? item : item?.name))
      .filter(Boolean)
      .join(' / ');
  }
  if (typeof value === 'string') return value;
  return '';
}

function cleanupMeta(raw) {
  const meta = {};
  if (!raw || typeof raw !== 'object') return meta;
  meta.title = raw.musicName || raw.title || '';
  meta.artist = normalizeArtists(raw.artist ?? raw.artists);
  meta.album = raw.album || '';
  meta.albumArtist = normalizeArtists(raw.albumArtist);
  meta.track = raw.track || raw.trackNo || '';
  meta.year = raw.year || '';
  meta.bitrate = Number(raw.bitrate) || 0;
  meta.durationMs = Number(raw.duration) || 0;
  meta.format = raw.format || '';
  meta.musicId = raw.musicId || raw.id || '';
  return meta;
}

export function parseNcm(buf, { decodeAudio = true } = {}) {
  if (!isNcm(buf)) throw new NcmError('不是有效的 NCM 文件（文件头不匹配）');

  let off = 8;
  off += 2;

  const keyLen = buf.readUInt32LE(off);
  off += 4;
  if (!keyLen || off + keyLen > buf.length) throw new NcmError('NCM 密钥段损坏');

  const keyEnc = Buffer.from(buf.subarray(off, off + keyLen));
  off += keyLen;
  for (let i = 0; i < keyEnc.length; i++) keyEnc[i] ^= 0x64;

  const keyPlain = stripPkcs7(aesEcbDecrypt(keyEnc, CORE_KEY));
  const prefix = keyPlain.toString('latin1', 0, 17);
  if (prefix !== 'neteasecloudmusic') {
    throw new NcmError('NCM 密钥解析失败（可能是不受支持的加密版本）');
  }
  const audioKey = keyPlain.subarray(17);
  if (audioKey.length === 0) throw new NcmError('NCM 密钥长度异常');

  let meta = {};
  const metaLen = buf.readUInt32LE(off);
  off += 4;
  if (metaLen > 0) {
    if (off + metaLen > buf.length) throw new NcmError('NCM 元数据段损坏');
    const metaEnc = Buffer.from(buf.subarray(off, off + metaLen));
    off += metaLen;
    for (let i = 0; i < metaEnc.length; i++) metaEnc[i] ^= 0x63;
    try {
      const b64 = metaEnc.subarray(22); // strip "163 key(Don't modify):"
      const decrypted = stripPkcs7(aesEcbDecrypt(Buffer.from(b64.toString('latin1'), 'base64'), META_KEY));
      let text = decrypted.toString('utf8');
      if (text.startsWith('music:')) text = text.slice(6);
      text = text.replace(/\u0000+$/g, '').trim();
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start >= 0 && end > start) meta = cleanupMeta(JSON.parse(text.slice(start, end + 1)));
    } catch {
      // Metadata is optional; keep decoding audio.
      meta = {};
    }
  }

  off += 4; // crc32
  if (off + 9 > buf.length) throw new NcmError('NCM 文件被截断');

  off += 1; // image version byte
  const coverFrameLen = buf.readUInt32LE(off);
  off += 4;
  const coverLen = buf.readUInt32LE(off);
  off += 4;

  const coverStart = off;
  let coverFrame = null;
  if (coverLen > 0 && coverStart + coverLen <= buf.length) {
    coverFrame = buf.subarray(coverStart, coverStart + coverLen);
  }
  const cover = sniffCover(coverFrame);

  // NetEase Cloud Music 3.x reserves a larger cover frame than the image itself;
  // audio starts after the reserved frame, not right after the image.
  const remaining = buf.length - coverStart;
  const frameLen =
    coverFrameLen >= coverLen && coverFrameLen <= remaining ? coverFrameLen : Math.min(coverLen, remaining);
  const audioStartBase = coverStart + frameLen;

  const keystream = buildKeystream(audioKey);
  const audioStartCandidates = [audioStartBase, coverStart + coverLen, audioStartBase + 4, audioStartBase - 4].filter(
    (n) => n > 0 && n < buf.length - 4,
  );
  let codec = null;
  let audioStart = audioStartBase;

  for (const start of audioStartCandidates) {
    const head = decryptAudio(buf.subarray(0, Math.min(buf.length, start + 64)), start, keystream);
    const found = detectCodec(head);
    if (found) {
      codec = found;
      audioStart = start;
      break;
    }
  }
  if (!codec) {
    throw new NcmError('无法识别 NCM 内的音频，可能是不受支持的加密变体');
  }

  const audio = decodeAudio ? decryptAudio(buf, audioStart, keystream) : null;

  return {
    audio,
    ext: codec.ext,
    mime: codec.mime,
    meta,
    cover,
    audioStart,
    audioBytes: decodeAudio ? audio.length : buf.length - audioStart,
  };
}
