import type { AudioMetadata, LyricLine, RenderConfig } from '../types';

/**
 * Arabic-script Unicode ranges (cursive joining scripts where non-zero letter-spacing
 * or character-by-character splitting breaks contextual shaping/ligatures):
 * - Arabic (0600-06FF), Arabic Supplement (0750-077F), Arabic Extended-B/A (0870-08FF)
 * - Arabic Presentation Forms-A (FB50-FDFF), Arabic Presentation Forms-B (FE70-FEFF)
 * - Rumi Numeral Symbols, Arabic Extended-C, Arabic Mathematical Alphabetic Symbols
 */
export const ARABIC_SCRIPT_RE =
  /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u{10E60}-\u{10E7F}\u{10EC0}-\u{10EFF}\u{1EE00}-\u{1EEFF}]/u;

/** Hebrew Unicode ranges (0590-05FF, Alphabetic Presentation Forms FB1D-FB4F). */
export const HEBREW_SCRIPT_RE = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

/**
 * All Right-to-Left script characters & explicit RTL directional marks:
 * Hebrew, Arabic, Syriac, Thaana, N'Ko, Samaritan, Mandaic, Adlam, Rohingya,
 * presentation forms, and RLM / RLE / RLO / RLI controls.
 */
export const RTL_CHAR_RE =
  /[\u0590-\u08FF\u200F\u202B\u202E\u2067\uFB1D-\uFDFD\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EEFF}]/u;

const STRONG_RTL_CODEPOINT_RE =
  /[\u0590-\u08FF\u200F\u202B\u202E\u2067\uFB1D-\uFDFD\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EEFF}]/u;

const STRONG_LTR_CODEPOINT_RE =
  /[A-Za-z\u00AA\u00B5\u00BA\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02B8\u0370-\u052F\u0900-\u1FFF\u200E\u2C00-\uD7AF\uF900-\uFAFF\uFF21-\uFF3A\uFF41-\uFF5A]/u;

export function hasArabicChars(text: string | null | undefined): boolean {
  return Boolean(text && ARABIC_SCRIPT_RE.test(text));
}

export function hasHebrewChars(text: string | null | undefined): boolean {
  return Boolean(text && HEBREW_SCRIPT_RE.test(text));
}

export function hasRtlChars(text: string | null | undefined): boolean {
  return Boolean(text && RTL_CHAR_RE.test(text));
}

const graphemeSegmenter: { segment: (s: string) => Iterable<{ segment: string }> } | null = (() => {
  try {
    const Seg = (
      Intl as unknown as {
        Segmenter?: new (
          loc?: string,
          opts?: { granularity: string }
        ) => { segment: (s: string) => Iterable<{ segment: string }> };
      }
    ).Segmenter;
    return Seg ? new Seg(undefined, { granularity: 'grapheme' }) : null;
  } catch {
    return null;
  }
})();

/** Splits text into extended grapheme clusters so Arabic base letters and harakat/tashkeel stay together. */
export function splitGraphemesSafe(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), x => x.segment);
  }
  return Array.from(text);
}

/**
 * Classifies the intrinsic directional strength of a single word/token.
 */
export function getTokenDirection(text: string | null | undefined): 'rtl' | 'ltr' | 'neutral' {
  if (!text) return 'neutral';
  let rtlCount = 0;
  let ltrCount = 0;
  let firstStrong: 'rtl' | 'ltr' | null = null;

  for (const ch of text) {
    if (STRONG_RTL_CODEPOINT_RE.test(ch)) {
      rtlCount++;
      if (!firstStrong) firstStrong = 'rtl';
    } else if (STRONG_LTR_CODEPOINT_RE.test(ch)) {
      ltrCount++;
      if (!firstStrong) firstStrong = 'ltr';
    }
  }

  if (rtlCount === 0 && ltrCount === 0) return 'neutral';
  if (rtlCount > ltrCount) return 'rtl';
  if (ltrCount > rtlCount) return 'ltr';
  return firstStrong || 'neutral';
}

/**
 * Determines whether a line or paragraph has Right-to-Left base direction.
 * - Fast path O(N) regex exit when no RTL characters exist.
 * - Pure RTL lines (with numbers/punctuation/brackets) return `true`.
 * - Mixed RTL + LTR lines return `true` when RTL characters are majority/equal,
 *   or when the line starts with a strong RTL character and has substantial RTL content.
 */
export function isRtlText(text: string | null | undefined, fallbackRtl = false): boolean {
  if (!text) return fallbackRtl;
  if (!RTL_CHAR_RE.test(text)) {
    if (!fallbackRtl) return false;
    return !STRONG_LTR_CODEPOINT_RE.test(text);
  }

  let rtlCount = 0;
  let ltrCount = 0;
  let firstStrong: 'rtl' | 'ltr' | null = null;

  for (const ch of text) {
    if (STRONG_RTL_CODEPOINT_RE.test(ch)) {
      rtlCount++;
      if (!firstStrong) firstStrong = 'rtl';
    } else if (STRONG_LTR_CODEPOINT_RE.test(ch)) {
      ltrCount++;
      if (!firstStrong) firstStrong = 'ltr';
    }
  }

  if (rtlCount === 0) return fallbackRtl && ltrCount === 0;
  if (ltrCount === 0) return true;
  if (rtlCount >= ltrCount) return true;
  return firstStrong === 'rtl' && rtlCount >= ltrCount * 0.35;
}

/**
 * Checks whether a full lyric list is predominantly Right-to-Left
 * (used for multi-column reading order such as 2-col and 3-col static views).
 */
export function isLyricsPredominantlyRtl(lyrics: readonly LyricLine[] | null | undefined): boolean {
  if (!lyrics || lyrics.length === 0) return false;
  let rtlLines = 0;
  let ltrLines = 0;
  for (const line of lyrics) {
    const txt = line.text?.trim();
    if (!txt) continue;
    const dir = getTokenDirection(txt);
    if (dir === 'rtl') rtlLines++;
    else if (dir === 'ltr') ltrLines++;
  }
  return rtlLines > 0 && rtlLines >= ltrLines;
}

export function detectScriptPresence(
  lyrics?: readonly LyricLine[] | null,
  metadata?: AudioMetadata | null,
  renderConfig?: RenderConfig | null
): { hasArabic: boolean; hasHebrew: boolean; hasRtl: boolean } {
  let hasArabic = false;
  let hasHebrew = false;
  let hasRtl = false;

  const inspect = (s: string | undefined | null) => {
    if (!s) return;
    if (!hasRtl && RTL_CHAR_RE.test(s)) hasRtl = true;
    if (!hasArabic && ARABIC_SCRIPT_RE.test(s)) hasArabic = true;
    if (!hasHebrew && HEBREW_SCRIPT_RE.test(s)) hasHebrew = true;
  };

  if (metadata) {
    inspect(metadata.title);
    inspect(metadata.artist);
  }
  if (renderConfig) {
    inspect(renderConfig.introText);
    inspect(renderConfig.channelInfoText);
    inspect(renderConfig.floatingNotesText);
  }
  if (lyrics) {
    for (const l of lyrics) {
      inspect(l.text);
      inspect(l.part);
      if (l.bgLines) {
        for (const bg of l.bgLines) inspect(bg.text);
      }
      if (hasArabic && hasHebrew && hasRtl) break;
    }
  }

  return { hasArabic, hasHebrew, hasRtl };
}

const TAIL_GENERIC_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'ui-monospace',
]);

/**
 * Ensures locally bundled `'Noto Sans Arabic'` (and `'Open Sans'` for Hebrew)
 * is present as a fallback before generic CSS font families so Latin-only display fonts
 * render Arabic/Hebrew lyrics cleanly offline and online while keeping primary glyphs intact.
 */
export function ensureRtlFontFallback(
  fontFamily: string,
  hasArabic: boolean,
  hasHebrew = false
): string {
  if ((!hasArabic && !hasHebrew) || !fontFamily) return fontFamily;

  const lower = fontFamily.toLowerCase();
  const toInsert: string[] = [];
  if (hasArabic && !lower.includes('noto sans arabic')) {
    toInsert.push("'Noto Sans Arabic'");
  }
  if (hasHebrew && !lower.includes('open sans') && !lower.includes('rubik moonrocks')) {
    toInsert.push("'Open Sans'");
  }
  if (toInsert.length === 0) return fontFamily;

  const parts = fontFamily
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return [...toInsert, 'sans-serif'].join(', ');
  }

  if (parts.length === 1 && TAIL_GENERIC_FAMILIES.has(parts[0].replace(/['"]/g, '').toLowerCase())) {
    return ['ui-sans-serif', 'system-ui', ...toInsert, parts[0]].join(', ');
  }

  let insertIdx = parts.length;
  for (let i = 1; i < parts.length; i++) {
    const clean = parts[i].replace(/['"]/g, '').toLowerCase();
    if (TAIL_GENERIC_FAMILIES.has(clean)) {
      insertIdx = i;
      break;
    }
  }

  const out = [...parts.slice(0, insertIdx), ...toInsert, ...parts.slice(insertIdx)];
  return out.join(', ');
}

export interface VisualOrderedWord<T> {
  item: T;
  logicalIndex: number;
  isRtl: boolean;
}

/**
 * Reorders a single wrapped row of words from logical (singing) order into left-to-right
 * visual display order following the Unicode Bidirectional Algorithm (UAX #9 N1/N2 + L2):
 * - Pure LTR row: `[w0, w1, w2]` -> `[w0, w1, w2]`
 * - Pure RTL row: `[w0, w1, w2]` -> `[w2, w1, w0]` (so `w0` renders on the right and `w2` on the left)
 * - Mixed RTL row with embedded LTR phrase (e.g. `["يا", "حبيبي", "I", "love", "you"]`):
 *   -> `["I", "love", "you", "حبيبي", "يا"]` (Arabic reads RTL on the right, English phrase reads LTR on the left!)
 * - Mixed LTR row with embedded RTL phrase (e.g. `["Say", "السلام", "عليكم", "now"]`):
 *   -> `["Say", "عليكم", "السلام", "now"]`
 */
export function reorderWordsVisually<T>(
  words: readonly T[],
  getText: (item: T) => string,
  baseRtl: boolean
): VisualOrderedWord<T>[] {
  const n = words.length;
  if (n === 0) return [];
  if (n === 1) {
    const txt = getText(words[0]);
    const tokDir = getTokenDirection(txt);
    return [
      {
        item: words[0],
        logicalIndex: 0,
        isRtl: tokDir === 'rtl' || (tokDir === 'neutral' && baseRtl),
      },
    ];
  }

  const baseDir: 'rtl' | 'ltr' = baseRtl ? 'rtl' : 'ltr';
  const rawDirs: Array<'rtl' | 'ltr' | 'neutral'> = words.map(w => getTokenDirection(getText(w)));

  // Fast path: pure LTR row with no RTL tokens at all
  if (!baseRtl && rawDirs.every(d => d !== 'rtl')) {
    return words.map((item, logicalIndex) => ({
      item,
      logicalIndex,
      isRtl: false,
    }));
  }

  // UAX #9 N1 & N2: Resolve neutral word runs between strong directional neighbors
  const resolvedDirs: Array<'rtl' | 'ltr'> = new Array(n);
  let i = 0;
  while (i < n) {
    if (rawDirs[i] !== 'neutral') {
      resolvedDirs[i] = rawDirs[i] as 'rtl' | 'ltr';
      i++;
      continue;
    }
    let j = i;
    while (j < n && rawDirs[j] === 'neutral') j++;
    const prevDir: 'rtl' | 'ltr' = i > 0 ? resolvedDirs[i - 1] : baseDir;
    const nextDir: 'rtl' | 'ltr' = j < n ? (rawDirs[j] as 'rtl' | 'ltr') : baseDir;
    const fillDir: 'rtl' | 'ltr' = prevDir === nextDir ? prevDir : baseDir;
    for (let k = i; k < j; k++) {
      resolvedDirs[k] = fillDir;
    }
    i = j;
  }

  // Assign UAX #9 embedding levels (base LTR = 0, RTL = 1; or base RTL = 1, embedded LTR = 2)
  const levels = new Uint8Array(n);
  let maxLevel = 0;
  for (let k = 0; k < n; k++) {
    const lv = baseRtl
      ? resolvedDirs[k] === 'rtl'
        ? 1
        : 2
      : resolvedDirs[k] === 'rtl'
      ? 1
      : 0;
    levels[k] = lv;
    if (lv > maxLevel) maxLevel = lv;
  }

  const order = new Array<number>(n);
  for (let k = 0; k < n; k++) order[k] = k;

  // UAX #9 L2: From highest level down to 1, reverse any contiguous sequence with level >= lv
  for (let lv = maxLevel; lv >= 1; lv--) {
    let start = 0;
    while (start < n) {
      if (levels[order[start]] < lv) {
        start++;
        continue;
      }
      let end = start;
      while (end + 1 < n && levels[order[end + 1]] >= lv) {
        end++;
      }
      let l = start;
      let r = end;
      while (l < r) {
        const tmp = order[l];
        order[l] = order[r];
        order[r] = tmp;
        l++;
        r--;
      }
      start = end + 1;
    }
  }

  return order.map(logicalIndex => ({
    item: words[logicalIndex],
    logicalIndex,
    isRtl: resolvedDirs[logicalIndex] === 'rtl',
  }));
}

/**
 * Determines whether an inter-word space belongs between two visually adjacent words
 * given `hasSpaceAfterLogical[logicalIndex]` from the logical word sequence.
 */
export function hasSpaceBetweenVisualWords(
  leftLogicalIdx: number,
  rightLogicalIdx: number,
  hasSpaceAfterLogical: readonly boolean[]
): boolean {
  if (rightLogicalIdx === leftLogicalIdx + 1) {
    return Boolean(hasSpaceAfterLogical[leftLogicalIdx]);
  }
  if (leftLogicalIdx === rightLogicalIdx + 1) {
    return Boolean(hasSpaceAfterLogical[rightLogicalIdx]);
  }
  const minIdx = Math.min(leftLogicalIdx, rightLogicalIdx);
  const maxIdx = Math.max(leftLogicalIdx, rightLogicalIdx);
  return Boolean(
    hasSpaceAfterLogical[minIdx] || (maxIdx > 0 && hasSpaceAfterLogical[maxIdx - 1])
  );
}

/**
 * Safely sets `ctx.direction` on CanvasRenderingContext2D / OffscreenCanvasRenderingContext2D
 * so punctuation, brackets/parentheses, and mixed bidi runs shape accurately.
 */
export function setCanvasDirection(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  isRtl: boolean
): void {
  if ('direction' in ctx) {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
  }
}
