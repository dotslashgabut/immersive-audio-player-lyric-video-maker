/**
 * Custom embedded metadata & lyrics extractor for audio formats not fully supported by jsmediatags.
 *
 * Adapted and expanded alongside reference-code-from-lyricseditor (metadata-editor.js & lyrics-preview.js):
 * - WAV / RF64: Walks RIFF chunks across the entire file (skipping large 'data' chunks without loading
 *   audio PCM into memory) to read both 'LIST/INFO' and 'id3 ' / 'ID3 ' tags.
 * - AIFF / AIFC: Walks FORM chunks for 'ID3 ', 'NAME', and 'AUTH'.
 * - FLAC: Walks metadata blocks for VORBIS_COMMENT (including leading-ID3 FLAC files).
 * - OGG (Vorbis / Opus / Speex / Ogg FLAC): Streams OGG pages up to 64MB so large embedded cover art
 *   in METADATA_BLOCK_PICTURE never truncates comment tags.
 * - MP4 / M4A / ALAC: Reads ilst ('©nam', '©art', '©alb', '©lyr') when jsmediatags fails.
 * - WMA / ASF: Reads Content Description & Extended Content Description ('Title', 'Author', 'WM/AlbumTitle', 'WM/Lyrics').
 * - DSF / DSDIFF & APEv2: Reads ID3v2 / APEv2 text & lyrics tags.
 */

const LYRICS_KEYS = new Set([
  'LYRICS',
  'UNSYNCEDLYRICS',
  'UNSYNCED LYRICS',
  'SYNCEDLYRICS',
  'SYNCED LYRICS',
]);

const MAX_TAG_BYTES = 64 * 1024 * 1024;
const MAX_OGG_BYTES = 64 * 1024 * 1024;
const MAX_MOOV_BYTES = 96 * 1024 * 1024;

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');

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

export interface EmbeddedLyricsResult {
  lyrics: string | null;
  title?: string;
  artist?: string;
  album?: string;
}

function mergeResults(primary: EmbeddedLyricsResult, secondary: EmbeddedLyricsResult): EmbeddedLyricsResult {
  return {
    lyrics: primary.lyrics || secondary.lyrics || null,
    title: primary.title || secondary.title,
    artist: primary.artist || secondary.artist,
    album: primary.album || secondary.album,
  };
}

/**
 * Attempt to extract embedded lyrics and basic metadata from an audio file using binary container parsing.
 * Detects container format via magic bytes first, with file extension fallback.
 */
export async function extractEmbeddedLyrics(file: File): Promise<EmbeddedLyricsResult> {
  if (!file || file.size < 12) return { lyrics: null };

  try {
    return await extractAtOffset(file, 0);
  } catch (e) {
    console.warn('[EmbeddedLyrics] Extraction failed:', e);
    return { lyrics: null };
  }
}

async function extractAtOffset(file: Blob, offset: number, depth: number = 0): Promise<EmbeddedLyricsResult> {
  if (depth > 2 || offset < 0 || offset + 12 > file.size) return { lyrics: null };

  const view = offset === 0 ? file : file.slice(offset);
  const head = await readBytes(view, 0, 16);
  if (head.length < 12) return { lyrics: null };

  const tag = ascii(head, 0, 4);

  if (tag.slice(0, 3) === 'ID3') {
    const id3Res = await extractFromId3(view);
    const tagEnd = 10 + syncsafe4(head, 6) + ((head[5] & 0x10) ? 10 : 0);
    if (tagEnd < view.size && (!id3Res.lyrics || !id3Res.title || !id3Res.artist)) {
      const nextRes = await extractAtOffset(view, tagEnd, depth + 1);
      const combined = mergeResults(id3Res, nextRes);
      if (combined.lyrics || combined.title || combined.artist) return combined;
    }
    if (id3Res.lyrics || id3Res.title || id3Res.artist || id3Res.album) return id3Res;
    return await extractFromApeTag(view);
  }

  if (tag === 'fLaC') {
    return await extractFromFLAC(view);
  }

  if (tag === 'OggS') {
    return await extractFromOGG(view);
  }

  if ((tag === 'RIFF' || tag === 'RF64' || tag === 'BW64') && ascii(head, 8, 4) === 'WAVE') {
    return await extractFromRiffLike(view, false, tag === 'RF64' || tag === 'BW64');
  }

  if (tag === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4))) {
    return await extractFromRiffLike(view, true, false);
  }

  if (ascii(head, 4, 4) === 'ftyp') {
    return await extractFromMp4(view);
  }

  if (head.length >= 16 && matchGuid(head, 0, ASF_HEADER_GUID)) {
    return await extractFromAsf(view);
  }

  if (tag === 'DSD ') {
    return await extractFromDsf(view);
  }

  if (tag === 'FRM8' && ascii(head, 12, 4) === 'DSD ') {
    return await extractFromDsdiff(view);
  }

  return await extractFromApeTag(view);
}

// ─── ID3v2 (MP3, WAV/AIFF 'id3 ' chunks, DSF/DSDIFF) ─────────────────────────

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
    if (u[i] === 0xff && i + 1 < u.length && u[i + 1] === 0x00) i++;
  }
  return out;
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  let text = '';
  try {
    if (encoding === 0) {
      text = latin1.decode(bytes);
    } else if (encoding === 1) {
      text = new TextDecoder('utf-16').decode(bytes);
    } else if (encoding === 2) {
      text = new TextDecoder('utf-16be').decode(bytes);
    } else {
      text = utf8.decode(bytes);
    }
  } catch {
    text = utf8.decode(bytes);
  }
  return text.replace(/^\uFEFF/, '').replace(/^\0+/, '').replace(/\0+$/, '').trim();
}

function skipId3TerminatedString(u: Uint8Array, start: number, encoding: number): [string, number] {
  const end = u.length;
  let p = start;
  if (encoding === 1 || encoding === 2) {
    while (p + 1 < end && !(u[p] === 0 && u[p + 1] === 0)) p += 2;
    const str = decodeId3Text(u.subarray(start, p), encoding);
    return [str, Math.min(end, p + 2)];
  }
  while (p < end && u[p] !== 0) p++;
  const str = decodeId3Text(u.subarray(start, p), encoding);
  return [str, Math.min(end, p + 1)];
}

function formatSyltTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

function readId3v4FrameSize(u8: Uint8Array, dv: DataView, sizeOff: number, afterHdr: number): number {
  const b0 = u8[sizeOff], b1 = u8[sizeOff + 1], b2 = u8[sizeOff + 2], b3 = u8[sizeOff + 3];
  const rawBe = dv.getUint32(sizeOff, false);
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

async function extractFromId3(blob: Blob): Promise<EmbeddedLyricsResult> {
  const result: EmbeddedLyricsResult = { lyrics: null };
  const probe = await readBytes(blob, 0, 16);
  if (probe.length < 10) return result;

  let id3Start = -1;
  for (let i = 0; i <= Math.min(6, probe.length - 10); i++) {
    if (ascii(probe, i, 3) === 'ID3') {
      id3Start = i;
      break;
    }
  }
  if (id3Start < 0) return result;

  const head = id3Start === 0 ? probe.subarray(0, 10) : await readBytes(blob, id3Start, 10);
  if (head.length < 10) return result;

  const ver = head[3];
  const flags = head[5];
  if (ver < 2 || ver > 4) return result;

  const tagSize = syncsafe4(head, 6);
  if (tagSize <= 0 || tagSize > MAX_TAG_BYTES) return result;

  let u8 = await readBytes(blob, id3Start + 10, tagSize);
  if (ver <= 3 && (flags & 0x80)) {
    u8 = removeId3Unsync(u8);
  }

  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let off = 0;
  if (ver >= 3 && (flags & 0x40) && u8.length > 4) {
    off += ver === 4 ? syncsafe4(u8, 0) : dv.getUint32(0, false) + 4;
  }

  const hdrLen = ver === 2 ? 6 : 10;

  while (off + hdrLen <= u8.length) {
    let frameId: string;
    let frameSize: number;
    let flag2 = 0;

    if (ver === 2) {
      frameId = ascii(u8, off, 3);
      frameSize = (u8[off + 3] << 16) | (u8[off + 4] << 8) | u8[off + 5];
    } else {
      frameId = ascii(u8, off, 4);
      flag2 = u8[off + 9];
      frameSize = ver === 4 ? readId3v4FrameSize(u8, dv, off + 4, off + 10) : dv.getUint32(off + 4, false);
    }

    if (!frameId || frameId.charCodeAt(0) === 0 || frameSize <= 0 || off + hdrLen + frameSize > u8.length) {
      break;
    }

    let payload = u8.subarray(off + hdrLen, off + hdrLen + frameSize);
    off += hdrLen + frameSize;

    if (ver === 3) {
      if (flag2 & 0xc0) continue;
      if ((flag2 & 0x20) && payload.length > 1) payload = payload.subarray(1);
    } else if (ver === 4) {
      if (flag2 & 0x0c) continue;
      let extra = 0;
      if (flag2 & 0x40) extra += 1;
      if (flag2 & 0x01) extra += 4;
      if (extra > 0 && payload.length > extra) payload = payload.subarray(extra);
      if ((flag2 & 0x02) || (flags & 0x80)) payload = removeId3Unsync(payload);
    }

    if (payload.length < 2) continue;

    const isTitle = frameId === 'TIT2' || frameId === 'TT2';
    const isArtist = frameId === 'TPE1' || frameId === 'TP1';
    const isAlbum = frameId === 'TALB' || frameId === 'TAL';

    if (isTitle || isArtist || isAlbum) {
      const enc = payload[0];
      // Multiple strings in ID3v2.4 may be NUL-separated; keep first or join cleanly
      const rawText = decodeId3Text(payload.subarray(1), enc).replace(/\0+/g, ' / ');
      if (rawText) {
        if (isTitle && !result.title) result.title = rawText;
        else if (isArtist && !result.artist) result.artist = rawText;
        else if (isAlbum && !result.album) result.album = rawText;
      }
    } else if ((frameId === 'USLT' || frameId === 'ULT') && payload.length > 4) {
      const enc = payload[0];
      // Skip 3-byte ISO-639-2 language code (bytes 1..3), then content descriptor
      const [, textPos] = skipId3TerminatedString(payload, 4, enc);
      const lyr = decodeId3Text(payload.subarray(textPos), enc);
      if (lyr && (!result.lyrics || lyr.includes('['))) {
        result.lyrics = lyr;
      }
    } else if ((frameId === 'TXXX' || frameId === 'TXX') && payload.length > 2) {
      const enc = payload[0];
      const [desc, valPos] = skipId3TerminatedString(payload, 1, enc);
      if (LYRICS_KEYS.has(desc.trim().toUpperCase())) {
        const lyr = decodeId3Text(payload.subarray(valPos), enc);
        if (lyr) result.lyrics = lyr;
      }
    } else if ((frameId === 'SYLT' || frameId === 'SLT') && payload.length > 6 && !result.lyrics) {
      const enc = payload[0];
      // payload[1..3] = lang, payload[4] = timeStampFormat (2 = ms), payload[5] = contentType
      const tsFormat = payload[4];
      if (tsFormat === 2) {
        let [, p] = skipId3TerminatedString(payload, 6, enc);
        const lines: string[] = [];
        while (p < payload.length) {
          const [syllable, afterText] = skipId3TerminatedString(payload, p, enc);
          if (afterText + 4 > payload.length) break;
          const ms = u32be(payload, afterText);
          p = afterText + 4;
          const cleaned = syllable.replace(/\r?\n/g, '').trim();
          if (cleaned) {
            lines.push(`${formatSyltTimestamp(ms)}${cleaned}`);
          }
        }
        if (lines.length > 0) {
          result.lyrics = lines.join('\n');
        }
      }
    }
  }

  return result;
}

// ─── FLAC ────────────────────────────────────────────────────────────────────

async function extractFromFLAC(file: Blob): Promise<EmbeddedLyricsResult> {
  const magic = await readBytes(file, 0, 4);
  if (magic.length < 4 || ascii(magic, 0, 4) !== 'fLaC') {
    return { lyrics: null };
  }

  let o = 4;
  for (let n = 0; n < 256 && o + 4 <= file.size; n++) {
    const h = await readBytes(file, o, 4);
    if (h.length < 4) break;
    const isLast = (h[0] & 0x80) !== 0;
    const blockType = h[0] & 0x7f;
    const blockSize = (h[1] << 16) | (h[2] << 8) | h[3];

    if (blockType === 4 && blockSize > 0 && blockSize <= MAX_TAG_BYTES) {
      const blockBytes = await readBytes(file, o + 4, blockSize);
      const view = new DataView(blockBytes.buffer, blockBytes.byteOffset, blockBytes.byteLength);
      return parseVorbisCommentsForLyrics(view, blockBytes);
    }

    o += 4 + blockSize;
    if (isLast) break;
  }

  return { lyrics: null };
}

// ─── OGG (Vorbis / Opus / Speex / Ogg FLAC) ──────────────────────────────────

async function extractFromOGG(file: Blob): Promise<EmbeddedLyricsResult> {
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
        const pkt = concatUint8Arrays(cur);
        cur = [];
        packets.push(pkt);

        if (packets.length === 1 && pkt.length >= 9 && pkt[0] === 0x7f && ascii(pkt, 1, 4) === 'FLAC') {
          isOggFlac = true;
          maxPackets = 16;
        } else if (isOggFlac && packets.length > 1) {
          if (pkt.length === 0 || pkt[0] === 0xff || (pkt[0] & 0x80) !== 0) {
            maxPackets = packets.length;
          }
        }

        if (packets.length >= maxPackets) break;
      }
    }

    o += 27 + nseg + bodyLen;
  }

  if (packets.length < 2) return { lyrics: null };

  if (isOggFlac) {
    for (let i = 1; i < packets.length; i++) {
      const pkt = packets[i];
      if (pkt.length < 4 || pkt[0] === 0xff) break;
      const blockType = pkt[0] & 0x7f;
      if (blockType === 4) {
        const blockLen = (pkt[1] << 16) | (pkt[2] << 8) | pkt[3];
        const commentData = pkt.subarray(4, Math.min(pkt.length, 4 + blockLen));
        const view = new DataView(commentData.buffer, commentData.byteOffset, commentData.byteLength);
        return parseVorbisCommentsForLyrics(view, commentData);
      }
    }
    return { lyrics: null };
  }

  return parseOGGCommentPacket(packets[1]);
}

function parseOGGCommentPacket(packet: Uint8Array): EmbeddedLyricsResult {
  if (packet.length < 8) return { lyrics: null };

  let vorbisCommentOffset = -1;

  if (packet[0] === 0x03 && packet.length > 7 && ascii(packet, 1, 6) === 'vorbis') {
    vorbisCommentOffset = 7;
  } else if (packet.length > 8 && ascii(packet, 0, 8) === 'OpusTags') {
    vorbisCommentOffset = 8;
  } else {
    const vendorLen = u32le(packet, 0);
    if (vendorLen > 0 && vendorLen < packet.length - 4) {
      vorbisCommentOffset = 0;
    }
  }

  if (vorbisCommentOffset < 0) return { lyrics: null };

  const commentData = packet.subarray(vorbisCommentOffset);
  const view = new DataView(commentData.buffer, commentData.byteOffset, commentData.byteLength);
  return parseVorbisCommentsForLyrics(view, commentData);
}

// ─── WAV (RIFF / RF64) & AIFF / AIFC (FORM) ──────────────────────────────────

async function extractFromRiffLike(
  file: Blob,
  bigEndian: boolean,
  isRf64: boolean = false
): Promise<EmbeddedLyricsResult> {
  let infoResult: EmbeddedLyricsResult = { lyrics: null };
  let id3Result: EmbeddedLyricsResult = { lyrics: null };

  let o = 12;
  let rf64DataSize = -1;

  for (let n = 0; n < 2000 && o + 8 <= file.size; n++) {
    const h = await readBytes(file, o, 8);
    if (h.length < 8) break;

    const rawId = ascii(h, 0, 4);
    const id = rawId.toLowerCase();
    let chunkSize = bigEndian ? u32be(h, 4) : u32le(h, 4);

    if (isRf64 && id === 'ds64' && chunkSize >= 16) {
      const ds = await readBytes(file, o + 8, 16);
      if (ds.length >= 16) rf64DataSize = u64le(ds, 8);
    } else if (isRf64 && id === 'data' && chunkSize === 0xffffffff && rf64DataSize >= 0) {
      chunkSize = rf64DataSize;
    }

    if (!bigEndian && rawId === 'LIST' && chunkSize >= 4 && chunkSize <= MAX_TAG_BYTES) {
      const listTypeBytes = await readBytes(file, o + 8, 4);
      if (ascii(listTypeBytes, 0, 4) === 'INFO') {
        const listData = await readBytes(file, o + 12, chunkSize - 4);
        const listView = new DataView(listData.buffer, listData.byteOffset, listData.byteLength);
        let sub = 0;
        while (sub + 8 <= listData.length) {
          const subId = ascii(listData, sub, 4);
          const subSize = listView.getUint32(sub + 4, true);
          const subEnd = Math.min(sub + 8 + subSize, listData.length);
          const val = utf8.decode(listData.subarray(sub + 8, subEnd)).replace(/\0+$/, '').trim();
          if (val) {
            if ((subId === 'ILYC' || subId === 'ILYR') && !infoResult.lyrics) infoResult.lyrics = val;
            else if (subId === 'INAM' && !infoResult.title) infoResult.title = val;
            else if (subId === 'IART' && !infoResult.artist) infoResult.artist = val;
            else if (subId === 'IPRD' && !infoResult.album) infoResult.album = val;
          }
          sub = subEnd + (subSize % 2);
        }
      }
    } else if (bigEndian && (rawId === 'NAME' || rawId === 'AUTH') && chunkSize > 0 && chunkSize <= 65536) {
      const textBytes = await readBytes(file, o + 8, chunkSize);
      const val = utf8.decode(textBytes).replace(/\0+$/, '').trim();
      if (val) {
        if (rawId === 'NAME' && !infoResult.title) infoResult.title = val;
        else if (rawId === 'AUTH' && !infoResult.artist) infoResult.artist = val;
      }
    } else if ((id === 'id3 ' || id === 'id32' || id === 'id3\0' || id === 'id3') && chunkSize > 10 && chunkSize <= MAX_TAG_BYTES) {
      const parsedId3 = await extractFromId3(file.slice(o + 8, Math.min(file.size, o + 8 + chunkSize)));
      id3Result = mergeResults(id3Result, parsedId3);
    }

    const next = o + 8 + chunkSize + (chunkSize % 2);
    if (next <= o) break;
    o = next;
  }

  // Prefer ID3v2 fields (UTF-8 / UTF-16 support, synced/unsynced USLT/SYLT) with LIST/INFO fallback
  return mergeResults(id3Result, infoResult);
}

// ─── MP4 / M4A / ALAC ────────────────────────────────────────────────────────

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

function readMp4TextAtom(u: Uint8Array, boxRange: [number, number] | null): string | undefined {
  if (!boxRange) return undefined;
  const data = mp4Find(u, boxRange[0], boxRange[1], ['data']);
  if (!data || data[0] + 8 >= data[1]) return undefined;
  const val = utf8.decode(u.subarray(data[0] + 8, data[1])).replace(/\0+$/, '').trim();
  return val || undefined;
}

async function extractFromMp4(file: Blob): Promise<EmbeddedLyricsResult> {
  const result: EmbeddedLyricsResult = { lyrics: null };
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
      if (size > MAX_MOOV_BYTES) return result;
      const u = await readBytes(file, o + hdr, size - hdr);
      const ilst =
        mp4Find(u, 0, u.length, ['udta', 'meta', 'ilst']) ||
        mp4Find(u, 0, u.length, ['meta', 'ilst']);
      if (!ilst) return result;

      result.title = readMp4TextAtom(u, mp4Find(u, ilst[0], ilst[1], ['\xa9nam']));
      result.artist = readMp4TextAtom(u, mp4Find(u, ilst[0], ilst[1], ['\xa9art']));
      result.album = readMp4TextAtom(u, mp4Find(u, ilst[0], ilst[1], ['\xa9alb']));
      const lyr = readMp4TextAtom(u, mp4Find(u, ilst[0], ilst[1], ['\xa9lyr']));
      if (lyr) result.lyrics = lyr;
      return result;
    }

    o += size;
  }

  return result;
}

// ─── WMA / ASF ───────────────────────────────────────────────────────────────

const ASF_HEADER_GUID = [
  0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11,
  0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c,
];
const ASF_CONTENT_DESC_GUID = [
  0x33, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11,
  0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c,
];
const ASF_EXT_CONTENT_GUID = [
  0x40, 0xa4, 0xd0, 0xd2, 0x07, 0xe3, 0xd2, 0x11,
  0x97, 0xf0, 0x00, 0xa0, 0xc9, 0x5e, 0xa8, 0x50,
];

function matchGuid(u: Uint8Array, o: number, guid: number[]): boolean {
  if (o + 16 > u.length) return false;
  for (let i = 0; i < 16; i++) {
    if (u[o + i] !== guid[i]) return false;
  }
  return true;
}

async function extractFromAsf(file: Blob): Promise<EmbeddedLyricsResult> {
  const result: EmbeddedLyricsResult = { lyrics: null };
  const head = await readBytes(file, 0, 30);
  if (head.length < 30 || !matchGuid(head, 0, ASF_HEADER_GUID)) return result;

  const headerSize = u64le(head, 16);
  if (headerSize < 30 || headerSize > 32 * 1024 * 1024) return result;

  const buf = await readBytes(file, 0, Math.min(file.size, headerSize));
  const utf16le = new TextDecoder('utf-16le');
  let o = 30;

  while (o + 24 <= buf.length) {
    const objSize = u64le(buf, o + 16);
    if (objSize < 24 || o + objSize > buf.length) break;

    if (matchGuid(buf, o, ASF_CONTENT_DESC_GUID) && o + 34 <= buf.length) {
      const titleLen = buf[o + 24] | (buf[o + 25] << 8);
      const authorLen = buf[o + 26] | (buf[o + 27] << 8);
      let p = o + 34;
      if (titleLen > 0 && p + titleLen <= o + objSize) {
        const t = utf16le.decode(buf.subarray(p, p + titleLen)).replace(/\0+$/, '').trim();
        if (t) result.title = t;
      }
      p += titleLen;
      if (authorLen > 0 && p + authorLen <= o + objSize) {
        const a = utf16le.decode(buf.subarray(p, p + authorLen)).replace(/\0+$/, '').trim();
        if (a) result.artist = a;
      }
    } else if (matchGuid(buf, o, ASF_EXT_CONTENT_GUID) && o + 26 <= buf.length) {
      const count = buf[o + 24] | (buf[o + 25] << 8);
      let p = o + 26;
      const objEnd = o + objSize;
      for (let i = 0; i < count && p + 2 <= objEnd; i++) {
        const nameLen = buf[p] | (buf[p + 1] << 8);
        p += 2;
        if (p + nameLen + 4 > objEnd) break;
        const name = utf16le.decode(buf.subarray(p, p + nameLen)).replace(/\0+$/, '').toUpperCase();
        p += nameLen;
        const valType = buf[p] | (buf[p + 1] << 8);
        const valLen = buf[p + 2] | (buf[p + 3] << 8);
        p += 4;
        if (p + valLen > objEnd) break;

        if (valType === 0) {
          const val = utf16le.decode(buf.subarray(p, p + valLen)).replace(/\0+$/, '').trim();
          if (val) {
            if (name === 'WM/ALBUMTITLE' && !result.album) result.album = val;
            else if (name === 'WM/LYRICS' && !result.lyrics) result.lyrics = val;
            else if (name === 'TITLE' && !result.title) result.title = val;
            else if (name === 'AUTHOR' && !result.artist) result.artist = val;
          }
        }
        p += valLen;
      }
    }

    o += objSize;
  }

  return result;
}

// ─── DSF & DSDIFF & APEv2 ────────────────────────────────────────────────────

async function extractFromDsf(file: Blob): Promise<EmbeddedLyricsResult> {
  const head = await readBytes(file, 0, 28);
  if (head.length < 28 || ascii(head, 0, 4) !== 'DSD ') return { lyrics: null };
  const metaPos = u64le(head, 20);
  if (metaPos <= 0 || metaPos >= file.size) return { lyrics: null };
  return extractFromId3(file.slice(metaPos));
}

async function extractFromDsdiff(file: Blob): Promise<EmbeddedLyricsResult> {
  let o = 16;
  for (let n = 0; n < 500 && o + 12 <= file.size; n++) {
    const h = await readBytes(file, o, 12);
    if (h.length < 12) break;
    const id = ascii(h, 0, 4).toLowerCase();
    const len = u64be(h, 4);
    if ((id === 'id3 ' || id === 'id32' || id === 'id3') && len > 10) {
      return extractFromId3(file.slice(o + 12, Math.min(file.size, o + 12 + len)));
    }
    const next = o + 12 + len + (len % 2);
    if (next <= o) break;
    o = next;
  }
  return { lyrics: null };
}

function parseApeItemsForMetadata(itemsBuf: Uint8Array, itemCount: number): EmbeddedLyricsResult {
  const result: EmbeddedLyricsResult = { lyrics: null };
  let p = 0;
  for (let i = 0; i < itemCount && p + 8 <= itemsBuf.length; i++) {
    const valLen = u32le(itemsBuf, p);
    const flags = u32le(itemsBuf, p + 4);
    p += 8;

    const k0 = p;
    while (p < itemsBuf.length && itemsBuf[p] !== 0) p++;
    if (p >= itemsBuf.length) break;
    const key = ascii(itemsBuf, k0, p - k0).trim().toUpperCase();
    p++;

    if (p + valLen > itemsBuf.length) break;
    const itemType = (flags >> 1) & 0x03; // 0 = UTF-8 text
    if (itemType === 0 && valLen > 0) {
      const val = utf8.decode(itemsBuf.subarray(p, p + valLen)).replace(/\0+/g, '\n').trim();
      if (val) {
        if (LYRICS_KEYS.has(key)) result.lyrics = val;
        else if (key === 'TITLE' && !result.title) result.title = val;
        else if (key === 'ARTIST' && !result.artist) result.artist = val;
        else if (key === 'ALBUM' && !result.album) result.album = val;
      }
    }
    p += valLen;
  }
  return result;
}

async function extractFromApeTag(file: Blob): Promise<EmbeddedLyricsResult> {
  if (file.size >= 32) {
    const bof = await readBytes(file, 0, 32);
    if (bof.length === 32 && ascii(bof, 0, 8) === 'APETAGEX') {
      const tagSize = u32le(bof, 12);
      const itemCount = u32le(bof, 16);
      const itemsLen = tagSize > 32 ? tagSize - 32 : tagSize;
      if (itemsLen > 0 && itemsLen <= MAX_TAG_BYTES && 32 + itemsLen <= file.size) {
        return parseApeItemsForMetadata(await readBytes(file, 32, itemsLen), itemCount);
      }
    }
  }

  const footerOffsets = [file.size - 32, file.size - 160];
  for (const footOff of footerOffsets) {
    if (footOff < 0) continue;
    const foot = await readBytes(file, footOff, 32);
    if (foot.length === 32 && ascii(foot, 0, 8) === 'APETAGEX') {
      const tagSize = u32le(foot, 12);
      const itemCount = u32le(foot, 16);
      if (tagSize > 32 && tagSize <= MAX_TAG_BYTES && footOff + 32 >= tagSize) {
        const itemsStart = footOff + 32 - tagSize;
        const items = await readBytes(file, itemsStart, tagSize - 32);
        return parseApeItemsForMetadata(items, itemCount);
      }
    }
  }

  return { lyrics: null };
}

// ─── Shared: Vorbis Comment parser ──────────────────────────────────────────

function parseVorbisCommentsForLyrics(view: DataView, bytes: Uint8Array): EmbeddedLyricsResult {
  const result: EmbeddedLyricsResult = { lyrics: null };

  try {
    let offset = 0;
    if (offset + 4 > bytes.length) return result;

    const vendorLength = view.getUint32(offset, true);
    offset += 4 + vendorLength;

    if (offset + 4 > bytes.length) return result;

    const numComments = view.getUint32(offset, true);
    offset += 4;

    for (let i = 0; i < numComments && offset + 4 <= bytes.length; i++) {
      const commentLength = view.getUint32(offset, true);
      offset += 4;

      if (offset + commentLength > bytes.length) break;

      // Avoid decoding huge METADATA_BLOCK_PICTURE base64 strings as UTF-8 text when only scanning keys
      const keyProbeLen = Math.min(commentLength, 48);
      const probeStr = ascii(bytes, offset, keyProbeLen);
      const eqProbe = probeStr.indexOf('=');
      if (eqProbe === -1) {
        offset += commentLength;
        continue;
      }

      const key = probeStr.substring(0, eqProbe).toUpperCase();
      if (key === 'METADATA_BLOCK_PICTURE' || key === 'COVERART') {
        offset += commentLength;
        continue;
      }

      const value = utf8.decode(bytes.subarray(offset + eqProbe + 1, offset + commentLength));
      offset += commentLength;

      if (LYRICS_KEYS.has(key)) {
        result.lyrics = value;
      } else if (key === 'TITLE' && !result.title) {
        result.title = value;
      } else if (key === 'ARTIST' && !result.artist) {
        result.artist = value;
      } else if (key === 'ALBUM' && !result.album) {
        result.album = value;
      }
    }
  } catch (e) {
    console.warn('[EmbeddedLyrics] Vorbis Comment parse error:', e);
  }

  return result;
}

function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}
