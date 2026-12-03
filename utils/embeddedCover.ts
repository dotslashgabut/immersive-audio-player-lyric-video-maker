/**
 * Binary embedded cover art extractor for audio containers.
 *
 * Adapted and expanded from reference-code-from-lyricseditor/lyrics-preview.js.
 * Container format is detected from magic bytes rather than file extension:
 * - WAV / RF64 ('RIFF' / 'RF64' + 'WAVE' carrying 'id3 ' / 'ID3 ' chunks)
 * - AIFF / AIFC ('FORM' + 'AIFF' / 'AIFC' carrying 'ID3 ' chunks)
 * - MP3 / ID3v2 ('ID3' header, ID3v2.2 PIC & ID3v2.3/v2.4 APIC, including leading-ID3 FLAC/WAV)
 * - FLAC ('fLaC' metadata block type 6 PICTURE)
 * - OGG Vorbis / Opus / Speex / Ogg FLAC ('OggS' METADATA_BLOCK_PICTURE & COVERART)
 * - MP4 / M4A / M4B / ALAC ('ftyp' -> moov -> udta/meta -> ilst -> covr -> data)
 * - WMA / ASF (ASF Header GUID -> Extended Content Description / Metadata Library WM/Picture)
 * - DSF / DSDIFF ('DSD ' metadata pointer & 'FRM8'...'DSD ' ID3 chunk)
 * - APEv2 ('APETAGEX' binary 'Cover Art (Front)' / 'Cover Art' items in APE/WV/MPC/MP3)
 */

import { AudioMetadata } from '../types';
import { extractEmbeddedLyrics } from './embeddedLyrics';

export const AUDIO_VIDEO_EXTENSIONS = [
  'mp3', 'wav', 'wave', 'flac', 'ogg', 'oga', 'opus', 'spx',
  'm4a', 'm4b', 'aac', 'alac', 'aif', 'aiff', 'aifc',
  'wma', 'asf', 'wv', 'ape', 'mpc', 'tta', 'dsf', 'dff',
  'mp4', 'mkv', 'webm', 'avi', 'mov', 'm4v', 'ogv',
] as const;

export const AUDIO_VIDEO_ACCEPT =
  'audio/*,video/*,.wav,.wave,.flac,.ogg,.oga,.opus,.spx,.m4a,.m4b,.aac,.aif,.aiff,.aifc,.wma,.wv,.ape,.mpc,.tta,.dsf,.dff';

const MAX_PIC_BYTES = 32 * 1024 * 1024;
const MAX_MOOV_BYTES = 96 * 1024 * 1024;
const MAX_OGG_BYTES = 64 * 1024 * 1024;
const MAX_ASF_HEADER_BYTES = 32 * 1024 * 1024;
const MAX_APE_TAG_BYTES = 32 * 1024 * 1024;

const latin1 = new TextDecoder('latin1');

const u32be = (u: Uint8Array, o: number): number =>
  (((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0);

const u32le = (u: Uint8Array, o: number): number =>
  (((u[o + 3] << 24) | (u[o + 2] << 16) | (u[o + 1] << 8) | u[o]) >>> 0);

const u64le = (u: Uint8Array, o: number): number =>
  u32le(u, o) + u32le(u, o + 4) * 4294967296;

const u64be = (u: Uint8Array, o: number): number =>
  u32be(u, o) * 4294967296 + u32be(u, o + 4);

const ascii = (u: Uint8Array, o: number, n: number): string =>
  latin1.decode(u.subarray(o, Math.min(u.length, o + n)));

const syncsafe4 = (u: Uint8Array, o: number): number =>
  ((u[o] & 0x7f) << 21) |
  ((u[o + 1] & 0x7f) << 14) |
  ((u[o + 2] & 0x7f) << 7) |
  (u[o + 3] & 0x7f);

async function readBytes(blob: Blob, start: number, len: number): Promise<Uint8Array> {
  if (start < 0 || len <= 0 || start >= blob.size) return new Uint8Array(0);
  const end = Math.min(blob.size, start + len);
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

interface ParsedPicture {
  picType: number;
  mime: string;
  data: Uint8Array;
}

/** Prefer "front cover" (type 3), otherwise the first valid picture */
function pickPicture(list: ParsedPicture[]): ParsedPicture | null {
  return list.find(x => x.picType === 3) || list[0] || null;
}

function detectImageMime(bytes: Uint8Array): string {
  if (bytes.length < 4) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'heic' || brand === 'mif1') return 'image/heic';
  }
  return '';
}

function imageBlob(bytes: Uint8Array | null | undefined, hintType?: string): Blob | null {
  if (!bytes || bytes.length < 8) return null;

  let slice = bytes;
  let detected = detectImageMime(slice);

  // Some taggers leave 1-16 stray zero/header bytes before the actual image magic
  if (!detected && slice.length > 16) {
    const scanLimit = Math.min(32, slice.length - 8);
    for (let s = 1; s <= scanLimit; s++) {
      const m = detectImageMime(slice.subarray(s));
      if (m) {
        slice = slice.subarray(s);
        detected = m;
        break;
      }
    }
  }

  let normalizedHint = (hintType || '').trim().toLowerCase();
  if (normalizedHint === 'image/jpg' || normalizedHint === 'jpg' || normalizedHint === 'jpeg') {
    normalizedHint = 'image/jpeg';
  } else if (normalizedHint === 'png') {
    normalizedHint = 'image/png';
  }

  const type = detected || (/^image\/[a-z0-9.+-]+$/.test(normalizedHint) ? normalizedHint : '');
  if (!type) return null;

  const copy = new Uint8Array(slice.byteLength);
  copy.set(slice);
  return new Blob([copy], { type });
}

function removeId3Unsync(u: Uint8Array): Uint8Array {
  let count = 0;
  for (let i = 0; i < u.length - 1; i++) {
    if (u[i] === 0xff && u[i + 1] === 0x00) count++;
  }
  if (count === 0) return u;
  const out = new Uint8Array(u.length - count);
  let dst = 0;
  for (let i = 0; i < u.length; i++) {
    out[dst++] = u[i];
    if (u[i] === 0xff && i + 1 < u.length && u[i + 1] === 0x00) {
      i++;
    }
  }
  return out;
}

function readId3v4FrameSize(u8: Uint8Array, dv: DataView, sizeOff: number, afterHdr: number): number {
  const b0 = u8[sizeOff];
  const b1 = u8[sizeOff + 1];
  const b2 = u8[sizeOff + 2];
  const b3 = u8[sizeOff + 3];
  const rawBe = dv.getUint32(sizeOff, false);

  // Non-compliant ID3v2.4 writer wrote a raw 32-bit big-endian integer
  if ((b0 | b1 | b2 | b3) & 0x80) return rawBe;

  const sync = syncsafe4(u8, sizeOff);
  if (sync === rawBe) return sync;

  const isPlausibleNextFrame = (pos: number): boolean => {
    if (pos === u8.length) return true;
    if (pos < 0 || pos > u8.length) return false;
    if (u8[pos] === 0) return true;
    if (pos + 4 > u8.length) return false;
    for (let k = 0; k < 4; k++) {
      const c = u8[pos + k];
      if (!((c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39))) return false;
    }
    return true;
  };

  if (isPlausibleNextFrame(afterHdr + sync)) return sync;
  if (isPlausibleNextFrame(afterHdr + rawBe)) return rawBe;
  return sync;
}

// ─── ID3v2 (MP3, WAV/AIFF 'id3 ' chunks, DSF/DFF) ────────────────────────────

export async function coverFromId3(blob: Blob): Promise<Blob | null> {
  const probe = await readBytes(blob, 0, 16);
  if (probe.length < 10) return null;

  let id3Start = -1;
  for (let i = 0; i <= Math.min(6, probe.length - 10); i++) {
    if (ascii(probe, i, 3) === 'ID3') {
      id3Start = i;
      break;
    }
  }
  if (id3Start < 0) return null;

  const head = id3Start === 0 ? probe.subarray(0, 10) : await readBytes(blob, id3Start, 10);
  if (head.length < 10) return null;

  const ver = head[3];
  const flags = head[5];
  if (ver < 2 || ver > 4) return null;

  const size = syncsafe4(head, 6);
  if (size <= 0 || size > MAX_MOOV_BYTES) return null;

  let u8 = await readBytes(blob, id3Start + 10, size);
  if (ver <= 3 && (flags & 0x80)) {
    u8 = removeId3Unsync(u8);
  }

  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let off = 0;

  // Skip extended header if present
  if (ver >= 3 && (flags & 0x40) && u8.length > 4) {
    off += ver === 4 ? syncsafe4(u8, 0) : dv.getUint32(0, false) + 4;
  }

  const pics: ParsedPicture[] = [];
  const hdrLen = ver === 2 ? 6 : 10;

  while (off + hdrLen <= u8.length) {
    let id: string;
    let fsz: number;
    let flag2 = 0;

    if (ver === 2) {
      id = ascii(u8, off, 3);
      fsz = (u8[off + 3] << 16) | (u8[off + 4] << 8) | u8[off + 5];
    } else {
      id = ascii(u8, off, 4);
      flag2 = u8[off + 9];
      fsz = ver === 4 ? readId3v4FrameSize(u8, dv, off + 4, off + 10) : dv.getUint32(off + 4, false);
    }

    if (!id || id.charCodeAt(0) === 0 || fsz <= 0 || off + hdrLen + fsz > u8.length) break;

    if (id === 'APIC' || id === 'PIC') {
      let framePayload = u8.subarray(off + hdrLen, off + hdrLen + fsz);

      if (ver === 3) {
        // Grouping identity adds 1 byte; skip compressed/encrypted frames
        if (flag2 & 0xc0) {
          off += hdrLen + fsz;
          continue;
        }
        if ((flag2 & 0x20) && framePayload.length > 1) {
          framePayload = framePayload.subarray(1);
        }
      } else if (ver === 4) {
        // Skip compressed/encrypted frames
        if (flag2 & 0x0c) {
          off += hdrLen + fsz;
          continue;
        }
        let extra = 0;
        if (flag2 & 0x40) extra += 1; // Grouping identity
        if (flag2 & 0x01) extra += 4; // Data length indicator
        if (extra > 0 && framePayload.length > extra) {
          framePayload = framePayload.subarray(extra);
        }
        if ((flag2 & 0x02) || (flags & 0x80)) {
          framePayload = removeId3Unsync(framePayload);
        }
      }

      if (framePayload.length > 4) {
        let p = 0;
        const end = framePayload.length;
        const enc = framePayload[p++];
        let mime = '';

        if (ver === 2) {
          const fmt = ascii(framePayload, p, 3).toUpperCase();
          mime = fmt === 'PNG' ? 'image/png' : fmt === 'GIF' ? 'image/gif' : 'image/jpeg';
          p += 3;
        } else {
          const m0 = p;
          while (p < end && framePayload[p] !== 0) p++;
          mime = ascii(framePayload, m0, p - m0);
          p++; // skip NUL
        }

        if (p < end) {
          const picType = framePayload[p++];
          if (enc === 1 || enc === 2) {
            while (p + 1 < end && !(framePayload[p] === 0 && framePayload[p + 1] === 0)) p += 2;
            p += 2;
          } else {
            while (p < end && framePayload[p] !== 0) p++;
            p++;
          }
          if (p < end && end - p <= MAX_PIC_BYTES) {
            pics.push({ picType, mime, data: framePayload.subarray(p, end) });
          }
        }
      }
    }

    off += hdrLen + fsz;
  }

  for (const candidate of pics.sort((a, b) => (a.picType === 3 ? -1 : b.picType === 3 ? 1 : 0))) {
    const b = imageBlob(candidate.data, candidate.mime);
    if (b) return b;
  }
  return null;
}

// ─── FLAC PICTURE block (shared by FLAC & OGG METADATA_BLOCK_PICTURE) ────────

export function parseFlacPicture(u: Uint8Array): ParsedPicture | null {
  try {
    if (u.length < 32) return null;
    let p = 0;
    const picType = u32be(u, p);
    p += 4;
    const mimeLen = u32be(u, p);
    p += 4;
    if (p + mimeLen + 4 > u.length) return null;
    const mime = ascii(u, p, mimeLen);
    p += mimeLen;
    const descLen = u32be(u, p);
    p += 4 + descLen;
    p += 16; // width, height, color depth, indexed colors
    if (p + 4 > u.length) return null;
    const dataLen = u32be(u, p);
    p += 4;
    if (dataLen <= 0 || dataLen > MAX_PIC_BYTES || p + dataLen > u.length) return null;
    return { picType, mime, data: u.subarray(p, p + dataLen) };
  } catch {
    return null;
  }
}

async function coverFromFlac(file: Blob, start: number): Promise<Blob | null> {
  let o = start + 4;
  const pics: ParsedPicture[] = [];
  for (let n = 0; n < 256 && o + 4 <= file.size; n++) {
    const h = await readBytes(file, o, 4);
    if (h.length < 4) break;
    const last = !!(h[0] & 0x80);
    const type = h[0] & 0x7f;
    const len = (h[1] << 16) | (h[2] << 8) | h[3];
    if (type === 6 && len > 32 && len <= MAX_PIC_BYTES) {
      const pic = parseFlacPicture(await readBytes(file, o + 4, len));
      if (pic) pics.push(pic);
    }
    o += 4 + len;
    if (last) break;
  }
  const best = pickPicture(pics);
  return best ? imageBlob(best.data, best.mime) : null;
}

// ─── OGG (Vorbis / Opus / Speex / Ogg FLAC) ──────────────────────────────────

function extractPicsFromVorbisCommentBytes(pk: Uint8Array, startOffset: number): ParsedPicture[] {
  const pics: ParsedPicture[] = [];
  let p = startOffset;
  if (p + 4 > pk.length) return pics;

  const vendorLen = u32le(pk, p);
  p += 4 + vendorLen;
  if (p + 4 > pk.length) return pics;

  const count = u32le(pk, p);
  p += 4;

  let coverArtMime = '';
  const rawCoverArts: Uint8Array[] = [];

  for (let i = 0; i < count && p + 4 <= pk.length; i++) {
    const len = u32le(pk, p);
    p += 4;
    if (p + len > pk.length) break;

    let eq = -1;
    const lim = Math.min(p + len, p + 48);
    for (let k = p; k < lim; k++) {
      if (pk[k] === 0x3d) {
        eq = k;
        break;
      }
    }

    if (eq > p) {
      const key = ascii(pk, p, eq - p).toUpperCase();
      if (key === 'METADATA_BLOCK_PICTURE' || key === 'COVERART') {
        try {
          const b64 = ascii(pk, eq + 1, p + len - eq - 1).replace(/\s+/g, '');
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
          if (key === 'COVERART') {
            rawCoverArts.push(bytes);
          } else {
            const pic = parseFlacPicture(bytes);
            if (pic) pics.push(pic);
          }
        } catch {
          // Ignore malformed base64 comment
        }
      } else if (key === 'COVERARTMIME') {
        coverArtMime = ascii(pk, eq + 1, p + len - eq - 1).trim();
      }
    }
    p += len;
  }

  for (const raw of rawCoverArts) {
    pics.push({ picType: 3, mime: coverArtMime, data: raw });
  }

  return pics;
}

async function coverFromOgg(file: Blob): Promise<Blob | null> {
  let o = 0;
  let pages = 0;
  let cur: Uint8Array[] = [];
  const packets: Uint8Array[] = [];
  let isOggFlac = false;
  let maxPackets = 2;

  while (packets.length < maxPackets && pages++ < 20000 && o < MAX_OGG_BYTES && o + 27 <= file.size) {
    const h = await readBytes(file, o, 27);
    if (h.length < 27 || ascii(h, 0, 4) !== 'OggS') break;
    const nseg = h[26];
    const segs = await readBytes(file, o + 27, nseg);
    if (segs.length < nseg) break;

    let bodyLen = 0;
    for (let i = 0; i < segs.length; i++) bodyLen += segs[i];
    const body = await readBytes(file, o + 27 + nseg, bodyLen);
    if (body.length < bodyLen) break;

    let p = 0;
    for (let i = 0; i < segs.length; i++) {
      const lace = segs[i];
      cur.push(body.subarray(p, p + lace));
      p += lace;
      if (lace < 255) {
        const pkt = concatBytes(cur);
        cur = [];
        packets.push(pkt);

        if (packets.length === 1 && pkt.length >= 9 && pkt[0] === 0x7f && ascii(pkt, 1, 4) === 'FLAC') {
          isOggFlac = true;
          maxPackets = 16; // Read metadata block packets for Ogg FLAC
        } else if (isOggFlac && packets.length > 1) {
          // Stop once last-metadata-block bit is set or an audio frame starts (0xFF)
          if (pkt.length === 0 || pkt[0] === 0xff || (pkt[0] & 0x80) !== 0) {
            maxPackets = packets.length;
          }
        }

        if (packets.length >= maxPackets) break;
      }
    }
    o += 27 + nseg + bodyLen;
  }

  if (packets.length < 2) return null;

  if (isOggFlac) {
    const pics: ParsedPicture[] = [];
    for (let i = 1; i < packets.length; i++) {
      const pkt = packets[i];
      if (pkt.length < 4 || pkt[0] === 0xff) break;
      const blockType = pkt[0] & 0x7f;
      const blockLen = (pkt[1] << 16) | (pkt[2] << 8) | pkt[3];
      const payload = pkt.subarray(4, Math.min(pkt.length, 4 + blockLen));
      if (blockType === 6) {
        const pic = parseFlacPicture(payload);
        if (pic) pics.push(pic);
      } else if (blockType === 4) {
        pics.push(...extractPicsFromVorbisCommentBytes(payload, 0));
      }
    }
    const best = pickPicture(pics);
    return best ? imageBlob(best.data, best.mime) : null;
  }

  const pk = packets[1];
  let commentOffset = -1;
  if (pk.length > 7 && pk[0] === 3 && ascii(pk, 1, 6) === 'vorbis') {
    commentOffset = 7;
  } else if (pk.length > 8 && ascii(pk, 0, 8) === 'OpusTags') {
    commentOffset = 8;
  } else if (pk.length >= 8) {
    // Speex: 2nd packet is a raw Vorbis Comment header
    const vendorLen = u32le(pk, 0);
    if (vendorLen > 0 && vendorLen < pk.length - 4) {
      commentOffset = 0;
    }
  }
  if (commentOffset < 0) return null;

  const pics = extractPicsFromVorbisCommentBytes(pk, commentOffset);
  const best = pickPicture(pics);
  return best ? imageBlob(best.data, best.mime) : null;
}

// ─── MP4 / M4A / ALAC (moov -> udta -> meta -> ilst -> covr -> data) ─────────

function mp4Find(u: Uint8Array, start: number, end: number, path: string[]): [number, number] | null {
  const [first, ...rest] = path;
  let o = start;
  while (o + 8 <= end) {
    let size = u32be(u, o);
    let hdr = 8;
    const type = ascii(u, o + 4, 4);
    if (size === 1) {
      if (o + 16 > end) break;
      size = u64be(u, o + 8);
      hdr = 16;
    } else if (size === 0) {
      size = end - o;
    }
    if (size < hdr || o + size > end) break;
    if (type === first) {
      let bs = o + hdr;
      const be = o + size;
      // iTunes-style 'meta' is a FullBox (4-byte version/flags before child boxes like 'hdlr')
      if (type === 'meta' && bs + 12 <= be && ascii(u, bs + 8, 4) === 'hdlr') {
        bs += 4;
      }
      if (!rest.length) return [bs, be];
      const r = mp4Find(u, bs, be, rest);
      if (r) return r;
    }
    o += size;
  }
  return null;
}

async function coverFromMp4(file: Blob): Promise<Blob | null> {
  let o = 0;
  const total = file.size;
  while (o + 8 <= total) {
    const h = await readBytes(file, o, 16);
    if (h.length < 8) break;
    let size = u32be(h, 0);
    let hdr = 8;
    const type = ascii(h, 4, 4);
    if (size === 1) {
      if (h.length < 16) break;
      size = u64be(h, 8);
      hdr = 16;
    } else if (size === 0) {
      size = total - o;
    }
    if (size < hdr) break;
    if (type === 'moov') {
      if (size > MAX_MOOV_BYTES) return null;
      const u = await readBytes(file, o + hdr, size - hdr);
      const covr =
        mp4Find(u, 0, u.length, ['udta', 'meta', 'ilst', 'covr']) ||
        mp4Find(u, 0, u.length, ['meta', 'ilst', 'covr']);
      if (!covr) return null;
      const data = mp4Find(u, covr[0], covr[1], ['data']);
      if (!data || data[0] + 8 >= data[1]) return null;
      // Skip 8-byte type/locale header of 'data' box
      return imageBlob(u.subarray(data[0] + 8, data[1]), '');
    }
    o += size;
  }
  return null;
}

// ─── WAV (RIFF / RF64) & AIFF / AIFC (FORM) ──────────────────────────────────

async function coverFromRiffLike(file: Blob, bigEndian: boolean, isRf64: boolean = false): Promise<Blob | null> {
  let o = 12;
  let rf64DataSize = -1;

  for (let n = 0; n < 2000 && o + 8 <= file.size; n++) {
    const h = await readBytes(file, o, 8);
    if (h.length < 8) break;

    const rawId = ascii(h, 0, 4);
    const id = rawId.toLowerCase();
    let len = bigEndian ? u32be(h, 4) : u32le(h, 4);

    if (isRf64 && id === 'ds64' && len >= 16) {
      const ds = await readBytes(file, o + 8, 16);
      if (ds.length >= 16) {
        rf64DataSize = u64le(ds, 8);
      }
    } else if (isRf64 && id === 'data' && len === 0xffffffff && rf64DataSize >= 0) {
      len = rf64DataSize;
    }

    if ((id === 'id3 ' || id === 'id32' || id === 'id3\0' || id === 'id3') && len > 10) {
      const chunkEnd = Math.min(file.size, o + 8 + len);
      const viaId3 = await coverFromId3(file.slice(o + 8, chunkEnd));
      if (viaId3) return viaId3;
    }

    const next = o + 8 + len + (len % 2);
    if (next <= o) break;
    o = next;
  }

  // Fallback: check if a raw ID3v2 tag or APEv2 tag was appended directly after the RIFF/FORM container
  if (!bigEndian && file.size > 20) {
    const riffHead = await readBytes(file, 4, 4);
    const riffSize = u32le(riffHead, 0);
    const afterRiff = 8 + riffSize + (riffSize % 2);
    if (afterRiff > 12 && afterRiff + 10 < file.size) {
      const tailProbe = await readBytes(file, afterRiff, 4);
      if (ascii(tailProbe, 0, 3) === 'ID3') {
        const viaAppendedId3 = await coverFromId3(file.slice(afterRiff));
        if (viaAppendedId3) return viaAppendedId3;
      }
    }
  }

  return null;
}

// ─── WMA / ASF (WM/Picture) ──────────────────────────────────────────────────

const ASF_HEADER_GUID = [
  0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11,
  0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c,
];
const ASF_EXT_CONTENT_GUID = [
  0x40, 0xa4, 0xd0, 0xd2, 0x07, 0xe3, 0xd2, 0x11,
  0x97, 0xf0, 0x00, 0xa0, 0xc9, 0x5e, 0xa8, 0x50,
];
const ASF_HEADER_EXT_GUID = [
  0xb5, 0x03, 0xbf, 0x5f, 0x2e, 0xa9, 0xcf, 0x11,
  0x8e, 0xe3, 0x00, 0xc0, 0x0c, 0x20, 0x53, 0x65,
];
const ASF_META_LIB_GUID = [
  0x94, 0x1c, 0x23, 0x44, 0x98, 0x94, 0xd1, 0x49,
  0xa1, 0x41, 0x1d, 0x13, 0x4e, 0x45, 0x70, 0x54,
];

function matchGuid(u: Uint8Array, o: number, guid: number[]): boolean {
  if (o + 16 > u.length) return false;
  for (let i = 0; i < 16; i++) {
    if (u[o + i] !== guid[i]) return false;
  }
  return true;
}

function parseWmPictureValue(val: Uint8Array): ParsedPicture | null {
  if (val.length < 9) return null;
  const picType = val[0];
  const imgLen = u32le(val, 1);
  if (imgLen <= 0 || imgLen > MAX_PIC_BYTES || imgLen > val.length - 5) return null;

  const utf16le = new TextDecoder('utf-16le');
  let p = 5;
  const m0 = p;
  while (p + 1 < val.length && !(val[p] === 0 && val[p + 1] === 0)) p += 2;
  const mime = utf16le.decode(val.subarray(m0, p));
  p += 2; // skip UTF-16 NUL

  while (p + 1 < val.length && !(val[p] === 0 && val[p + 1] === 0)) p += 2;
  p += 2; // skip description UTF-16 NUL

  if (p + imgLen > val.length) return null;
  return { picType, mime, data: val.subarray(p, p + imgLen) };
}

async function coverFromAsf(file: Blob): Promise<Blob | null> {
  const head = await readBytes(file, 0, 30);
  if (head.length < 30 || !matchGuid(head, 0, ASF_HEADER_GUID)) return null;

  const headerSize = u64le(head, 16);
  if (headerSize < 30 || headerSize > MAX_ASF_HEADER_BYTES) return null;

  const buf = await readBytes(file, 0, Math.min(file.size, headerSize));
  const utf16le = new TextDecoder('utf-16le');
  const pics: ParsedPicture[] = [];

  const scanObjects = (start: number, end: number) => {
    let o = start;
    while (o + 24 <= end) {
      const objSize = u64le(buf, o + 16);
      if (objSize < 24 || o + objSize > end) break;

      if (matchGuid(buf, o, ASF_EXT_CONTENT_GUID) && o + 26 <= end) {
        const count = buf[o + 24] | (buf[o + 25] << 8);
        let p = o + 26;
        const objEnd = o + objSize;
        for (let i = 0; i < count && p + 2 <= objEnd; i++) {
          const nameLen = buf[p] | (buf[p + 1] << 8);
          p += 2;
          if (p + nameLen + 4 > objEnd) break;
          const name = utf16le.decode(buf.subarray(p, p + nameLen)).replace(/\0+$/, '');
          p += nameLen;
          const valType = buf[p] | (buf[p + 1] << 8);
          const valLen = buf[p + 2] | (buf[p + 3] << 8);
          p += 4;
          if (p + valLen > objEnd) break;
          if (valType === 1 && name.toUpperCase() === 'WM/PICTURE') {
            const pic = parseWmPictureValue(buf.subarray(p, p + valLen));
            if (pic) pics.push(pic);
          }
          p += valLen;
        }
      } else if (matchGuid(buf, o, ASF_META_LIB_GUID) && o + 26 <= end) {
        const count = buf[o + 24] | (buf[o + 25] << 8);
        let p = o + 26;
        const objEnd = o + objSize;
        for (let i = 0; i < count && p + 12 <= objEnd; i++) {
          const nameLen = buf[p + 4] | (buf[p + 5] << 8);
          const dataType = buf[p + 6] | (buf[p + 7] << 8);
          const dataLen = u32le(buf, p + 8);
          p += 12;
          if (p + nameLen + dataLen > objEnd) break;
          const name = utf16le.decode(buf.subarray(p, p + nameLen)).replace(/\0+$/, '');
          p += nameLen;
          if (dataType === 1 && name.toUpperCase() === 'WM/PICTURE') {
            const pic = parseWmPictureValue(buf.subarray(p, p + dataLen));
            if (pic) pics.push(pic);
          }
          p += dataLen;
        }
      } else if (matchGuid(buf, o, ASF_HEADER_EXT_GUID) && o + 46 <= end) {
        const extDataSize = u32le(buf, o + 42);
        const extStart = o + 46;
        const extEnd = Math.min(o + objSize, extStart + extDataSize);
        if (extEnd > extStart) scanObjects(extStart, extEnd);
      }

      o += objSize;
    }
  };

  scanObjects(30, buf.length);
  const best = pickPicture(pics);
  return best ? imageBlob(best.data, best.mime) : null;
}

// ─── DSF & DSDIFF (DSD audio) ────────────────────────────────────────────────

async function coverFromDsf(file: Blob): Promise<Blob | null> {
  const head = await readBytes(file, 0, 28);
  if (head.length < 28 || ascii(head, 0, 4) !== 'DSD ') return null;
  const metaPos = u64le(head, 20);
  if (metaPos <= 0 || metaPos >= file.size) return null;
  return coverFromId3(file.slice(metaPos));
}

async function coverFromDsdiff(file: Blob): Promise<Blob | null> {
  let o = 16; // Skip 'FRM8' (4) + size (8) + 'DSD ' (4)
  for (let n = 0; n < 500 && o + 12 <= file.size; n++) {
    const h = await readBytes(file, o, 12);
    if (h.length < 12) break;
    const id = ascii(h, 0, 4).toLowerCase();
    const len = u64be(h, 4);
    if ((id === 'id3 ' || id === 'id32' || id === 'id3') && len > 10) {
      const viaId3 = await coverFromId3(file.slice(o + 12, Math.min(file.size, o + 12 + len)));
      if (viaId3) return viaId3;
    } else if (id === 'prop' && len > 16) {
      // 'PROP' chunk starts with 4-byte formType ('SND ') followed by local sub-chunks
      let sub = o + 16;
      const propEnd = Math.min(file.size, o + 12 + len);
      for (let k = 0; k < 200 && sub + 12 <= propEnd; k++) {
        const sh = await readBytes(file, sub, 12);
        if (sh.length < 12) break;
        const sid = ascii(sh, 0, 4).toLowerCase();
        const slen = u64be(sh, 4);
        if ((sid === 'id3 ' || sid === 'id32' || sid === 'id3') && slen > 10) {
          const viaId3 = await coverFromId3(file.slice(sub + 12, Math.min(propEnd, sub + 12 + slen)));
          if (viaId3) return viaId3;
        }
        const nextSub = sub + 12 + slen + (slen % 2);
        if (nextSub <= sub) break;
        sub = nextSub;
      }
    }
    const next = o + 12 + len + (len % 2);
    if (next <= o) break;
    o = next;
  }
  return null;
}

// ─── APEv2 (WavPack .wv, Monkey's Audio .ape, Musepack .mpc, MP3) ───────────

function parseApeTagItemsForCover(itemsBuf: Uint8Array, itemCount: number): Blob | null {
  const pics: ParsedPicture[] = [];
  let p = 0;
  for (let i = 0; i < itemCount && p + 8 <= itemsBuf.length; i++) {
    const valLen = u32le(itemsBuf, p);
    const flags = u32le(itemsBuf, p + 4);
    p += 8;

    const k0 = p;
    while (p < itemsBuf.length && itemsBuf[p] !== 0) p++;
    if (p >= itemsBuf.length) break;
    const key = ascii(itemsBuf, k0, p - k0).toLowerCase();
    p++; // skip NUL

    if (valLen > MAX_PIC_BYTES || p + valLen > itemsBuf.length) break;

    const itemType = (flags >> 1) & 0x03; // 1 = binary
    if (itemType === 1 && key.startsWith('cover art')) {
      // Binary cover item starts with a NUL-terminated filename/description, then raw image bytes
      let d = p;
      const valEnd = p + valLen;
      while (d < valEnd && itemsBuf[d] !== 0) d++;
      d++; // skip NUL
      if (d < valEnd) {
        const picType = key.includes('front') ? 3 : 0;
        pics.push({ picType, mime: '', data: itemsBuf.subarray(d, valEnd) });
      }
    }

    p += valLen;
  }
  const best = pickPicture(pics);
  return best ? imageBlob(best.data, best.mime) : null;
}

async function coverFromApeTag(file: Blob): Promise<Blob | null> {
  // 1. Check APEv2 header at beginning of file
  if (file.size >= 32) {
    const bof = await readBytes(file, 0, 32);
    if (bof.length === 32 && ascii(bof, 0, 8) === 'APETAGEX') {
      const tagSize = u32le(bof, 12); // includes 32-byte footer, excludes 32-byte header
      const itemCount = u32le(bof, 16);
      const itemsLen = tagSize > 32 ? tagSize - 32 : tagSize;
      if (itemsLen > 0 && itemsLen <= MAX_APE_TAG_BYTES && 32 + itemsLen <= file.size) {
        const items = await readBytes(file, 32, itemsLen);
        const found = parseApeTagItemsForCover(items, itemCount);
        if (found) return found;
      }
    }
  }

  // 2. Check APEv2 footer at EOF (or right before a 128-byte ID3v1 'TAG' trailer)
  const footerOffsets = [file.size - 32, file.size - 160];
  for (const footOff of footerOffsets) {
    if (footOff < 0) continue;
    const foot = await readBytes(file, footOff, 32);
    if (foot.length === 32 && ascii(foot, 0, 8) === 'APETAGEX') {
      const tagSize = u32le(foot, 12); // items + 32-byte footer (excludes optional 32-byte header)
      const itemCount = u32le(foot, 16);
      if (tagSize > 32 && tagSize <= MAX_APE_TAG_BYTES && footOff + 32 >= tagSize) {
        const itemsStart = footOff + 32 - tagSize;
        const itemsLen = tagSize - 32;
        const items = await readBytes(file, itemsStart, itemsLen);
        const found = parseApeTagItemsForCover(items, itemCount);
        if (found) return found;
      }
    }
  }

  return null;
}

// ─── Public Entry Points ─────────────────────────────────────────────────────

async function extractCoverAtOffset(file: Blob, offset: number, depth: number = 0): Promise<Blob | null> {
  if (depth > 2 || offset < 0 || offset + 12 > file.size) return null;
  const view = offset === 0 ? file : file.slice(offset);
  const head = await readBytes(view, 0, 16);
  if (head.length < 12) return null;

  const tag = ascii(head, 0, 4);

  if (tag.slice(0, 3) === 'ID3') {
    const viaId3 = await coverFromId3(view);
    if (viaId3) return viaId3;

    // Some FLAC / WAV / AIFF / OGG streams carry a leading ID3v2 tag with no picture
    const tagEnd = 10 + syncsafe4(head, 6) + ((head[5] & 0x10) ? 10 : 0);
    const viaFollowing = await extractCoverAtOffset(view, tagEnd, depth + 1);
    if (viaFollowing) return viaFollowing;
    return await coverFromApeTag(view);
  }

  if (tag === 'fLaC') return await coverFromFlac(view, 0);
  if (tag === 'OggS') return await coverFromOgg(view);
  if (ascii(head, 4, 4) === 'ftyp') return await coverFromMp4(view);

  if ((tag === 'RIFF' || tag === 'RF64' || tag === 'BW64') && ascii(head, 8, 4) === 'WAVE') {
    return await coverFromRiffLike(view, false, tag === 'RF64' || tag === 'BW64');
  }

  if (tag === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4))) {
    return await coverFromRiffLike(view, true, false);
  }

  if (head.length >= 16 && matchGuid(head, 0, ASF_HEADER_GUID)) {
    return await coverFromAsf(view);
  }

  if (tag === 'DSD ') return await coverFromDsf(view);
  if (tag === 'FRM8' && ascii(head, 12, 4) === 'DSD ') return await coverFromDsdiff(view);

  // Fallback for WavPack ('wvpk'), Monkey's Audio ('MAC '), Musepack ('MPCK'/'MP+'), TTA ('TTA1'), or APE-tagged MP3
  return await coverFromApeTag(view);
}

/**
 * Extract embedded album cover art as a Blob from any supported audio container
 * (WAV, AIFF, FLAC, OGG, Opus, MP4/M4A, MP3/ID3v2, WMA/ASF, DSF/DFF, APE/WV/MPC).
 */
export async function extractEmbeddedCover(file: Blob): Promise<Blob | null> {
  if (!file || file.size < 12) return null;
  try {
    return await extractCoverAtOffset(file, 0);
  } catch (e) {
    console.warn('[EmbeddedCover] Cover extraction failed:', e);
    return null;
  }
}

/**
 * Extract embedded album cover art and return a Blob Object URL ready for <img> / Canvas,
 * or null if no embedded cover art is present.
 */
export async function extractEmbeddedCoverUrl(file: Blob): Promise<string | null> {
  const blob = await extractEmbeddedCover(file);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

/**
 * Convert raw picture byte array (e.g. from jsmediatags) into a validated Blob Object URL.
 */
export function createCoverUrlFromBytes(
  data: Uint8Array | number[] | ArrayBuffer,
  hintFormat?: string
): string | null {
  const bytes =
    data instanceof Uint8Array
      ? data
      : data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data);
  const blob = imageBlob(bytes, hintFormat);
  return blob ? URL.createObjectURL(blob) : null;
}

async function isUnsupportedByJsMediaTags(file: Blob): Promise<boolean> {
  const head = await readBytes(file, 0, 16);
  if (head.length < 12) return false;
  const tag = ascii(head, 0, 4);
  if ((tag === 'RIFF' || tag === 'RF64' || tag === 'BW64') && ascii(head, 8, 4) === 'WAVE') return true;
  if (tag === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4))) return true;
  if (tag === 'OggS') return true;
  if (head.length >= 16 && matchGuid(head, 0, ASF_HEADER_GUID)) return true;
  if (tag === 'DSD ') return true;
  if (tag === 'FRM8' && ascii(head, 12, 4) === 'DSD ') return true;
  if (tag === 'wvpk' || tag === 'MAC ' || tag === 'MPCK' || tag === 'TTA1' || ascii(head, 0, 8) === 'APETAGEX') {
    return true;
  }
  return false;
}

function extractLyricsStringFromJsMediaTags(tags: Record<string, any>): string | undefined {
  const lyricsTag =
    tags.lyrics ||
    tags.LYRICS ||
    tags.USLT ||
    tags.SYLT ||
    tags.unsyncedlyrics ||
    tags.SYNCEDLYRICS ||
    tags['\xa9lyr'];
  if (!lyricsTag) return undefined;
  let text = '';
  if (typeof lyricsTag === 'string') {
    text = lyricsTag;
  } else if (Array.isArray(lyricsTag)) {
    text = lyricsTag.join('\n');
  } else {
    text = lyricsTag.lyrics || lyricsTag.data || lyricsTag.text || '';
  }
  return text.trim() ? text : undefined;
}

/**
 * Unified audio metadata, album cover art, and embedded lyrics extractor.
 * Combines jsmediatags (when supported) with binary container parsing for WAV, AIFF,
 * OGG/Opus, FLAC, MP4/M4A, MP3/ID3v2, WMA/ASF, DSF/DFF, and APEv2.
 */
export async function extractAudioMetadataAndCover(
  file: File,
  fallbackTitle: string,
  fallbackArtist: string = 'Unknown Artist',
  skipLyrics: boolean = false
): Promise<{ metadata: AudioMetadata; embeddedLyrics?: string }> {
  const runCustomOnly = async (): Promise<{ metadata: AudioMetadata; embeddedLyrics?: string }> => {
    const [coverUrl, custom] = await Promise.all([
      extractEmbeddedCoverUrl(file),
      extractEmbeddedLyrics(file),
    ]);
    return {
      metadata: {
        title: custom.title || fallbackTitle,
        artist: custom.artist || fallbackArtist,
        album: custom.album || undefined,
        coverUrl: coverUrl || null,
      },
      embeddedLyrics: !skipLyrics && custom.lyrics ? custom.lyrics : undefined,
    };
  };

  if (await isUnsupportedByJsMediaTags(file)) {
    return runCustomOnly();
  }

  try {
    // @ts-ignore
    const jsmediatags = await import('jsmediatags/dist/jsmediatags.min.js');
    return await new Promise((resolve) => {
      jsmediatags.read(file, {
        onSuccess: async (tag: any) => {
          const tags = tag?.tags || {};
          let title: string | undefined = tags.title || undefined;
          let artist: string | undefined = tags.artist || undefined;
          let album: string | undefined = tags.album || undefined;
          let coverUrl: string | null = null;

          if (tags.picture?.data) {
            coverUrl = createCoverUrlFromBytes(tags.picture.data, tags.picture.format);
          }

          let embeddedLyrics = !skipLyrics ? extractLyricsStringFromJsMediaTags(tags) : undefined;

          // Supplement missing cover art (e.g. leading-ID3 FLAC, ID3v2.4 DLI/unsync APIC, APEv2 cover, 64-bit M4A)
          if (!coverUrl) {
            coverUrl = await extractEmbeddedCoverUrl(file);
          }

          // Supplement missing lyrics or text fields (e.g. FLAC VORBIS_COMMENT LYRICS skipped by jsmediatags)
          if ((!skipLyrics && !embeddedLyrics) || !title || !artist) {
            const custom = await extractEmbeddedLyrics(file);
            if (!title && custom.title) title = custom.title;
            if (!artist && custom.artist) artist = custom.artist;
            if (!album && custom.album) album = custom.album;
            if (!skipLyrics && !embeddedLyrics && custom.lyrics) {
              embeddedLyrics = custom.lyrics;
            }
          }

          resolve({
            metadata: {
              title: title || fallbackTitle,
              artist: artist || fallbackArtist,
              album,
              coverUrl: coverUrl || null,
            },
            embeddedLyrics,
          });
        },
        onError: async () => {
          resolve(await runCustomOnly());
        },
      });
    });
  } catch {
    return runCustomOnly();
  }
}
