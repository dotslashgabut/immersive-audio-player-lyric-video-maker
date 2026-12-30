import React from 'react';
import { Type } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawBlurBackdrop,
  drawEllipsisText,
  fgRgba,
  formatClipTime,
  getCommonConfig,
  hasRtlChars,
  hexToRgba,
  isRtlText,
  resolveSpecialFonts,
  resolveThemeAndAccent,
  roundRectPath,
  sanitizeSpecialSeed,
  setCanvasDirection,
  type AdaptedSpecialLine,
} from './shared';
import {
  SPECIAL_SLIDER_CLASS,
  SpecialSeedControl,
  SpecialSharedSettings,
  SpecialToggleRow,
} from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_KINETIK_CONFIG,
  type KinetikAccentPalette,
  type KinetikFontMode,
  type KinetikLayoutMode,
  type KinetikMotionPreset,
  type KinetikSpecialConfig,
  type KinetikStageTheme,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

// ── Constants & Design Tokens (Swiss Obsidian / Warm Paper) ──────────────────

const VERMILION = '#e84a27';
const CHARTREUSE = '#d4e83a';
const OBSIDIAN_BG = '#0e0e0e';
const OBSIDIAN_INK = '#f2f0eb';
const OBSIDIAN_MUTED = '#7d7a74';
const PAPER_BG = '#f4f2ec';
const PAPER_INK = '#141414';
const PAPER_MUTED = '#6e6a63';

type MotionFamily =
  | 'clipRevealUp'
  | 'clipRevealLeft'
  | 'springSlam'
  | 'trackingCollapse'
  | 'slotRoll'
  | 'skewSweep'
  | 'baselineBounce'
  | 'charCascade'
  | 'fold3D'
  | 'invertFlash';

type FontClass = 'f-display' | 'f-serif' | 'f-sans' | 'f-mono' | 'f-shared';

const MOTION_FAMILIES: readonly MotionFamily[] = [
  'clipRevealUp',
  'clipRevealLeft',
  'springSlam',
  'trackingCollapse',
  'slotRoll',
  'skewSweep',
  'baselineBounce',
  'charCascade',
  'fold3D',
  'invertFlash',
];

const PRESET_MAP: Record<KinetikMotionPreset, readonly MotionFamily[]> = {
  all: MOTION_FAMILIES,
  mask: ['clipRevealUp', 'clipRevealLeft', 'invertFlash'],
  spring: ['springSlam', 'baselineBounce', 'fold3D'],
  drift: ['trackingCollapse', 'skewSweep', 'clipRevealLeft'],
  slot: ['slotRoll', 'clipRevealUp', 'fold3D'],
  cascade: ['charCascade', 'trackingCollapse', 'clipRevealLeft'],
};

const FONT_CLASSES: readonly FontClass[] = ['f-display', 'f-serif', 'f-sans', 'f-mono'];

const ASYMMETRIC_SLOTS: ReadonlyArray<readonly [number, number, 'left' | 'right']> = [
  [28, 34, 'left'],
  [68, 42, 'right'],
  [42, 62, 'left'],
  [60, 30, 'right'],
  [34, 54, 'left'],
  [72, 64, 'right'],
];

const MOTION_BASE_DURATIONS: Record<MotionFamily, number> = {
  clipRevealUp: 0.56,
  clipRevealLeft: 0.52,
  springSlam: 0.54,
  trackingCollapse: 0.62,
  slotRoll: 0.48,
  skewSweep: 0.50,
  baselineBounce: 0.58,
  charCascade: 0.46,
  fold3D: 0.62,
  invertFlash: 0.52,
};

const CHAR_CASCADE_STAGGER = 0.026;
const GHOST_DURATION = 1.55;
const RULE_DELAY = 0.06;
const RULE_DURATION = 0.48;
const LONG_GAP_THRESHOLD = 2.2;
const HOLD_AFTER_END = 1.2;
const GAP_FADE_DURATION = 0.8;

const SYNE_STACK = `'Syne', 'Space Grotesk', 'Archivo Black', 'Inter', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const SERIF_STACK = `'Instrument Serif', 'Playfair Display', Georgia, 'Noto Sans Arabic', 'Open Sans', serif`;
const SANS_STACK = `'Space Grotesk', 'Inter', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const MONO_STACK = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

// ── Local Bundled Editorial Fonts (Offline-First, CDN Fallback If Missing) ──

let editorialFontsLoadPromise: Promise<void> | null = null;

function ensureEditorialFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (editorialFontsLoadPromise) return editorialFontsLoadPromise;

  editorialFontsLoadPromise = (async () => {
    try {
      const loadTargets = async (): Promise<boolean> => {
        if (!document.fonts?.load) return true;
        if (document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise<void>(resolve => setTimeout(resolve, 400)),
          ]);
        }
        const results = await Promise.race([
          Promise.allSettled([
            document.fonts.load('800 64px "Syne"', 'AaBbZz0123456789'),
            document.fonts.load('italic 400 64px "Instrument Serif"', 'AaBbZz0123456789'),
          ]),
          new Promise<PromiseSettledResult<FontFace[]>[]>(resolve =>
            setTimeout(() => resolve([]), 1800)
          ),
        ]);
        return (
          results.length === 2 &&
          results.every(r => r.status === 'fulfilled' && r.value.length > 0 && r.value.every(f => f.status === 'loaded'))
        );
      };

      if (await loadTargets()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (!document.getElementById('kinetik-editorial-fonts')) {
        if (!document.getElementById('google-fonts-preconnect')) {
          const p1 = document.createElement('link');
          p1.id = 'google-fonts-preconnect';
          p1.rel = 'preconnect';
          p1.href = 'https://fonts.googleapis.com';
          document.head.appendChild(p1);

          const p2 = document.createElement('link');
          p2.id = 'google-fonts-gstatic-preconnect';
          p2.rel = 'preconnect';
          p2.href = 'https://fonts.gstatic.com';
          p2.crossOrigin = 'anonymous';
          document.head.appendChild(p2);
        }

        const link = document.createElement('link');
        link.id = 'kinetik-editorial-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Syne:wght@700;800&display=swap';

        await new Promise<void>(resolve => {
          const done = () => resolve();
          link.addEventListener('load', done, { once: true });
          link.addEventListener('error', done, { once: true });
          document.head.appendChild(link);
          setTimeout(done, 2500);
        });
      }

      if (document.fonts?.load) {
        await Promise.race([
          Promise.allSettled([
            document.fonts.load('800 64px "Syne"', 'AaBbZz0123456789'),
            document.fonts.load('italic 400 64px "Instrument Serif"', 'AaBbZz0123456789'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // Silently fall back to locally bundled Space Grotesk / Archivo Black / Playfair Display
    }
  })();

  return editorialFontsLoadPromise;
}

// ── Deterministic Hash / PRNG & Cubic Bezier Easing ──────────────────────────

function hash01(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function hashRange(min: number, max: number, a: number, b: number, c: number): number {
  return min + hash01(a, b, c) * (max - min);
}

function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  let t = x;
  for (let i = 0; i < 6; i++) {
    const xt = ((ax * t + bx) * t + cx) * t - x;
    if (Math.abs(xt) < 1e-5) break;
    const dx = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(dx) < 1e-6) break;
    t = clamp(t - xt / dx, 0, 1);
  }
  return ((ay * t + by) * t + cy) * t;
}

const easeSwiss = (x: number) => cubicBezier(0.16, 1, 0.3, 1, x);
const easeSnap = (x: number) => cubicBezier(0.22, 1, 0.36, 1, x);
const easeSpring = (x: number) => cubicBezier(0.34, 1.56, 0.64, 1, x);

// ── Procedural Film Grain Tile Cache ─────────────────────────────────────────

let grainTileCanvas: HTMLCanvasElement | null = null;

function getGrainTile(): HTMLCanvasElement | null {
  if (grainTileCanvas) return grainTileCanvas;
  if (typeof document === 'undefined') return null;
  const size = 240;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const img = gCtx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = Math.floor(hash01(i, 73, 19) * 255);
    data[i] = n;
    data[i + 1] = n;
    data[i + 2] = n;
    data[i + 3] = 255;
  }
  gCtx.putImageData(img, 0, 0);
  grainTileCanvas = c;
  return c;
}

// ── Grapheme Segmentation & Word Extraction ──────────────────────────────────

interface KinetikWord {
  text: string;
  start: number;
  end: number;
  isBg: boolean;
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

function splitGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), x => x.segment);
  }
  return Array.from(text);
}

let wordsCache: {
  lines: AdaptedSpecialLine[];
  bgVocalMode: string;
  words: KinetikWord[];
} | null = null;

function extractKinetikWords(
  lines: AdaptedSpecialLine[],
  bgVocalMode: string
): KinetikWord[] {
  if (!lines.length) return [];
  if (wordsCache && wordsCache.lines === lines && wordsCache.bgVocalMode === bgVocalMode) {
    return wordsCache.words;
  }

  const out: KinetikWord[] = [];
  for (const line of lines) {
    if (line.isBg && bgVocalMode === 'always-hide') continue;
    for (const w of line.words) {
      const txt = w.text.replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      out.push({
        text: txt,
        start: w.start,
        end: Math.max(w.start + 0.08, w.end),
        isBg: line.isBg,
      });
    }
  }

  out.sort((a, b) => a.start - b.start);
  wordsCache = { lines, bgVocalMode, words: out };
  return out;
}

function findWordIndexAt(words: KinetikWord[], t: number): number {
  if (!words.length || t < words[0].start) return -1;
  let lo = 0;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (words[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// ── Config & Deterministic Choreography ──────────────────────────────────────

function getKinetikConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): KinetikSpecialConfig {
  const raw = rcConfig?.specialPresets?.kinetik;
  if (!raw) return DEFAULT_KINETIK_CONFIG;
  return {
    ...DEFAULT_KINETIK_CONFIG,
    ...raw,
  };
}

interface ResolvedKinetikPalette {
  isLight: boolean;
  bg: string;
  ink: string;
  muted: string;
  bone: string;
  lineCol: string;
  tickCol: string;
  grainOpacity: number;
  primaryAccent: string;
  sharedAccent: string;
}

function resolveKinetikPalette(
  kCfg: KinetikSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedKinetikPalette {
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);

  if (kCfg.stageTheme === 'paper') {
    return {
      isLight: true,
      bg: PAPER_BG,
      ink: PAPER_INK,
      muted: PAPER_MUTED,
      bone: PAPER_INK,
      lineCol: 'rgba(20, 20, 20, 0.10)',
      tickCol: 'rgba(20, 20, 20, 0.22)',
      grainOpacity: 0.032,
      primaryAccent: kCfg.palette === 'chartreuse' ? CHARTREUSE : kCfg.palette === 'shared' ? sharedAccent : VERMILION,
      sharedAccent,
    };
  }

  if (kCfg.stageTheme === 'shared') {
    const isLight = Boolean(theme.light);
    return {
      isLight,
      bg: theme.bgTop,
      ink: theme.titleColor,
      muted: theme.artistColor,
      bone: theme.titleColor,
      lineCol: fgRgba(theme, isLight ? 0.11 : 0.09),
      tickCol: fgRgba(theme, isLight ? 0.24 : 0.20),
      grainOpacity: isLight ? 0.032 : 0.045,
      primaryAccent:
        kCfg.palette === 'vermilion'
          ? VERMILION
          : kCfg.palette === 'chartreuse'
          ? CHARTREUSE
          : sharedAccent,
      sharedAccent,
    };
  }

  return {
    isLight: false,
    bg: OBSIDIAN_BG,
    ink: OBSIDIAN_INK,
    muted: OBSIDIAN_MUTED,
    bone: OBSIDIAN_INK,
    lineCol: 'rgba(242, 240, 235, 0.09)',
    tickCol: 'rgba(242, 240, 235, 0.20)',
    grainOpacity: 0.045,
    primaryAccent: kCfg.palette === 'chartreuse' ? CHARTREUSE : kCfg.palette === 'shared' ? sharedAccent : VERMILION,
    sharedAccent,
  };
}

interface WordStyle {
  text: string;
  x: number; // 0..100 %
  y: number; // 0..100 %
  align: 'left' | 'center' | 'right';
  rotDeg: number;
  fontClass: FontClass;
  accent: string;
  anim: MotionFamily;
  fontSize: number;
  isPill: boolean;
  isAccent: boolean;
  showIndex: boolean;
  showUnderline: boolean;
  showDot: boolean;
  isBg: boolean;
}

function computeWordPosition(
  index: number,
  layout: KinetikLayoutMode,
  chaos: number,
  seed: number
): { x: number; y: number; align: 'left' | 'center' | 'right' } {
  let x = 50;
  let y = 50;
  let align: 'left' | 'center' | 'right' = 'center';

  if (layout === 'asymmetric') {
    const slot = ASYMMETRIC_SLOTS[index % ASYMMETRIC_SLOTS.length];
    x = slot[0] + hashRange(-10, 10, index, seed, 11) * chaos;
    y = slot[1] + hashRange(-8, 8, index, seed, 12) * chaos;
    align = slot[2];
  } else if (layout === 'stack') {
    x = 50 + hashRange(-14, 14, index, seed, 13) * chaos;
    y = 26 + (index % 4) * 16 + hashRange(-4, 4, index, seed, 14) * chaos;
    align = index % 2 === 0 ? 'left' : 'right';
  } else if (layout === 'horizon') {
    x = 22 + (index % 5) * 14 + hashRange(-5, 5, index, seed, 15) * chaos;
    y = 50 + hashRange(-9, 9, index, seed, 16) * chaos;
    align = 'center';
  } else if (layout === 'diagonal') {
    const t = (index % 5) / 4;
    x = 22 + t * 56 + hashRange(-6, 6, index, seed, 17) * chaos;
    y = 26 + t * 48 + hashRange(-6, 6, index, seed, 18) * chaos;
    align = t < 0.5 ? 'left' : 'right';
  }

  return {
    x: clamp(x, 20, 80),
    y: clamp(y, 22, 78),
    align,
  };
}

function resolveWordFontSpec(
  fontClass: FontClass,
  fontSize: number,
  sharedDisplayFont: string
): { font: string; trackingEm: number; isItalic: boolean } {
  switch (fontClass) {
    case 'f-display':
      return { font: `800 ${fontSize}px ${SYNE_STACK}`, trackingEm: -0.045, isItalic: false };
    case 'f-serif':
      return { font: `italic 400 ${fontSize}px ${SERIF_STACK}`, trackingEm: -0.02, isItalic: true };
    case 'f-sans':
      return { font: `700 ${fontSize}px ${SANS_STACK}`, trackingEm: -0.04, isItalic: false };
    case 'f-mono':
      return { font: `500 ${fontSize}px ${MONO_STACK}`, trackingEm: -0.03, isItalic: false };
    case 'f-shared':
      return { font: `700 ${fontSize}px ${sharedDisplayFont}`, trackingEm: -0.03, isItalic: false };
  }
}

function computeWordStyle(
  word: KinetikWord,
  index: number,
  W: number,
  H: number,
  kCfg: KinetikSpecialConfig,
  palette: ResolvedKinetikPalette,
  fontScale: number
): WordStyle {
  const seed = kCfg.seed | 0;
  const chaos = clamp(kCfg.chaos, 0, 100) / 100;
  const pos = computeWordPosition(index, kCfg.layout, chaos, seed);

  let fontClass: FontClass;
  if (kCfg.fontMode === 'display') fontClass = 'f-display';
  else if (kCfg.fontMode === 'serif') fontClass = 'f-serif';
  else if (kCfg.fontMode === 'mono') fontClass = 'f-mono';
  else if (kCfg.fontMode === 'shared') fontClass = 'f-shared';
  else {
    const offset = hash01(index, seed, 21) < 0.5 ? 0 : 1;
    fontClass = FONT_CLASSES[(index + offset) % FONT_CLASSES.length];
  }

  let accent: string;
  if (kCfg.palette === 'vermilion') accent = VERMILION;
  else if (kCfg.palette === 'chartreuse') accent = CHARTREUSE;
  else if (kCfg.palette === 'bone') accent = palette.bone;
  else if (kCfg.palette === 'shared') accent = palette.sharedAccent;
  else {
    const mixPool = [VERMILION, CHARTREUSE, palette.bone];
    accent = mixPool[Math.floor(hash01(index, seed, 22) * mixPool.length)];
  }

  const animPool = PRESET_MAP[kCfg.motionPreset] || MOTION_FAMILIES;
  const anim = animPool[Math.floor(hash01(index, seed, 23) * animPool.length)];

  const len = Math.max(1, splitGraphemes(word.text).length);
  const wScale = W / 1280;
  const basePx = Math.min(180 * wScale, Math.max(46 * wScale, (W * 0.62) / Math.pow(len, 0.72)));
  const maxByHeight = H * 0.34;
  const sizeJitter = 1 + hashRange(-0.14, 0.16, index, seed, 24) * chaos;
  const bgScale = word.isBg ? 0.68 : 1.0;
  const fontSize = Math.max(
    18,
    Math.min(maxByHeight, 200 * wScale, basePx * sizeJitter) * fontScale * bgScale
  );

  const rotDeg = hashRange(-4, 4, index, seed, 25) * chaos;
  const roll = hash01(index, seed, 26);
  const isPill = !word.isBg && roll < 0.20 * (0.4 + chaos);
  const isAccent = !isPill && roll < 0.44;
  const showIndex = !word.isBg && roll > 0.25;
  const showUnderline = !word.isBg && roll > 0.45 && !isPill;
  const showDot = !word.isBg && !showIndex && roll < 0.28;

  return {
    text: word.text,
    x: pos.x,
    y: pos.y,
    align: pos.align,
    rotDeg,
    fontClass,
    accent,
    anim,
    fontSize,
    isPill,
    isAccent,
    showIndex,
    showUnderline,
    showDot,
    isBg: word.isBg,
  };
}

// ── Tracked Text Measurement & Drawing ───────────────────────────────────────

function measureTrackedText(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  trackingPx: number,
  allowSplit: boolean
): { totalW: number; parts: string[]; widths: number[] } {
  if (!allowSplit || hasRtlChars(text)) {
    const w = ctx.measureText(text).width;
    return { totalW: w, parts: [text], widths: [w] };
  }
  const parts = splitGraphemes(text);
  const widths = parts.map(ch => ctx.measureText(ch).width);
  const totalW =
    widths.reduce((acc, w) => acc + w, 0) + Math.max(0, parts.length - 1) * trackingPx;
  return { totalW, parts, widths };
}

function drawTrackedTextLeft(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  parts: string[],
  widths: number[],
  startX: number,
  baselineY: number,
  trackingPx: number
) {
  let x = startX;
  for (let i = 0; i < parts.length; i++) {
    ctx.fillText(parts[i], x, baselineY);
    x += widths[i] + trackingPx;
  }
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
  }
  return hex.toLowerCase().includes('141414') || hex.toLowerCase().includes('0e0e0e');
}

// ── Ghost Trail Renderer ─────────────────────────────────────────────────────

function drawGhostWord(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  style: WordStyle,
  index: number,
  seed: number,
  age: number,
  W: number,
  H: number,
  refS: number,
  palette: ResolvedKinetikPalette,
  sharedDisplayFont: string
) {
  if (age < 0 || age >= GHOST_DURATION) return;
  const p = easeSwiss(age / GHOST_DURATION);
  const alpha = 0.24 * (1 - p) * (style.isBg ? 0.65 : 1);
  if (alpha <= 0.005) return;

  const driftX = hashRange(-48, 48, index, seed, 31) * refS;
  const driftY = hashRange(-34, 34, index, seed, 32) * refS;
  const scale = 0.92 + (0.68 - 0.92) * p;
  const rotRad = ((style.rotDeg * (1 + 0.6 * p)) * Math.PI) / 180;
  const gSize = style.fontSize * 0.78;
  const spec = resolveWordFontSpec(style.fontClass, gSize, sharedDisplayFont);

  ctx.save();
  ctx.font = spec.font;
  const trackPx = -0.04 * gSize;
  const measured = measureTrackedText(ctx, style.text, trackPx, !spec.isItalic);
  const fitScale = Math.min(1, (W * 0.88) / Math.max(1, measured.totalW));

  ctx.translate((style.x / 100) * W + driftX * p, (style.y / 100) * H + driftY * p);
  ctx.rotate(rotRad);
  ctx.scale(scale * fitScale, scale * fitScale);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = style.isAccent ? style.accent : palette.ink;
  setCanvasDirection(ctx, isRtlText(style.text));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawTrackedTextLeft(ctx, measured.parts, measured.widths, -measured.totalW / 2, 0, trackPx);
  ctx.restore();
}

// ── Active Word Renderer (All 10 Motion Families) ────────────────────────────

function drawActiveWord(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  style: WordStyle,
  index: number,
  wordDur: number,
  elapsed: number,
  gapFadeAlpha: number,
  W: number,
  H: number,
  refS: number,
  kCfg: KinetikSpecialConfig,
  palette: ResolvedKinetikPalette,
  sharedDisplayFont: string
) {
  const speed = clamp(kCfg.speed, 0.5, 1.8);
  const baseDur = MOTION_BASE_DURATIONS[style.anim];
  // Scale animation duration cleanly on fast songs while matching sample timings on normal words
  const animDur = Math.max(0.14, Math.min(baseDur, Math.max(0.24, wordDur * 1.8)) / speed);
  const rawU = clamp(elapsed / animDur, 0, 1);
  const isRtl = hasRtlChars(style.text);
  const wordDirRtl = isRtlText(style.text);

  // Measure target font size and auto-fit cleanly inside stage bounds
  const initialSpec = resolveWordFontSpec(style.fontClass, style.fontSize, sharedDisplayFont);
  ctx.font = initialSpec.font;
  const baseTrackPx = initialSpec.trackingEm * style.fontSize;
  const baseMeasured = measureTrackedText(ctx, style.text, baseTrackPx, !isRtl);
  const padX = style.isPill ? style.fontSize * 0.22 : style.fontSize * 0.06;
  const padTop = style.isPill ? style.fontSize * 0.08 : style.fontSize * 0.05;
  const padBot = style.isPill ? style.fontSize * 0.12 : style.fontSize * 0.06;

  const sideFontSize = clamp(W * 0.01, 10 * refS, 13 * refS);
  const sideGap = style.showIndex || style.showDot ? style.fontSize * 0.16 : 0;
  let sideW = 0;
  if (style.showIndex) {
    ctx.font = `500 ${sideFontSize}px ${MONO_STACK}`;
    sideW = ctx.measureText(String(index + 1).padStart(2, '0')).width;
  } else if (style.showDot) {
    sideW = 8 * refS;
  }

  const rawShellW = sideW + sideGap + baseMeasured.totalW + padX * 2;
  const fitScale = Math.min(1, (W * 0.88) / Math.max(1, rawShellW));
  const fSize = style.fontSize * fitScale;
  const spec = resolveWordFontSpec(style.fontClass, fSize, sharedDisplayFont);

  ctx.font = spec.font;
  const finalTrackPx = spec.trackingEm * fSize;
  const mText = measureTrackedText(ctx, style.text, finalTrackPx, !isRtl);
  const mPadX = padX * fitScale;
  const mPadTop = padTop * fitScale;
  const mPadBot = padBot * fitScale;
  const mSideGap = sideGap * fitScale;
  const mSideW = sideW * fitScale;
  const mSideFont = sideFontSize * fitScale;

  const textH = fSize * 0.96;
  const maskW = mText.totalW + mPadX * 2;
  const maskH = textH + mPadTop + mPadBot;
  const shellW = mSideW + mSideGap + maskW;
  const shellH = maskH;

  // Keep rotated anchor inside safe margins
  let anchorX = (style.x / 100) * W;
  let anchorY = (style.y / 100) * H;
  const halfSafeW = shellW * 0.5 + 16 * refS;
  const halfSafeH = shellH * 0.5 + 18 * refS;
  anchorX = clamp(anchorX, Math.min(W / 2, halfSafeW), Math.max(W / 2, W - halfSafeW));
  anchorY = clamp(anchorY, Math.min(H / 2, halfSafeH), Math.max(H / 2, H - halfSafeH));

  const pillInk = isDarkHex(style.accent) ? '#f4f2ec' : '#0e0e0e';
  const textColor = style.isPill ? pillInk : style.isAccent ? style.accent : palette.ink;

  ctx.save();
  ctx.globalAlpha = gapFadeAlpha * (style.isBg ? 0.72 : 1);
  ctx.translate(anchorX, anchorY);

  // Subtle decorative underline rule (below shell, aligned to anchor alignment)
  if (style.showUnderline) {
    const ruleElapsed = elapsed - RULE_DELAY / speed;
    const ruleDur = RULE_DURATION / speed;
    if (ruleElapsed > 0) {
      const rp = easeSwiss(clamp(ruleElapsed / ruleDur, 0, 1));
      const ruleW = shellW * rp;
      const ruleH = Math.max(1.5, 1.5 * refS);
      const ruleY = shellH / 2 + 6 * refS;
      ctx.save();
      ctx.globalAlpha *= rp;
      ctx.fillStyle = style.accent;
      ctx.fillRect(-shellW / 2, ruleY, ruleW, ruleH);
      ctx.restore();
    }
  }

  ctx.rotate((style.rotDeg * Math.PI) / 180);

  // Shell local coordinates centered at (0, 0)
  const shellLeft = -shellW / 2;
  const maskLeft = shellLeft + mSideW + mSideGap;
  const maskTop = -maskH / 2;
  const textCenterY = maskTop + mPadTop + textH / 2;

  // Side Ornament: Numeric Index or Accent Dot
  if (style.showIndex) {
    ctx.save();
    ctx.font = `500 ${mSideFont}px ${MONO_STACK}`;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(String(index + 1).padStart(2, '0'), shellLeft, maskTop + mSideFont * 0.35);
    ctx.restore();
  } else if (style.showDot) {
    const dotR = (8 * refS * fitScale) / 2;
    ctx.save();
    ctx.fillStyle = style.accent;
    ctx.beginPath();
    ctx.arc(shellLeft + dotR, maskTop + dotR * 2.2, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Mask clipping box (extra generous vertical room for slams/bounces, tight clip for reveals/rolls/invertFlash)
  const needsStrictMask =
    style.anim === 'clipRevealUp' ||
    style.anim === 'clipRevealLeft' ||
    style.anim === 'slotRoll' ||
    style.anim === 'charCascade' ||
    style.anim === 'invertFlash';
  const italicPad = spec.isItalic ? fSize * 0.14 : 2 * refS;

  ctx.save();
  if (needsStrictMask) {
    ctx.beginPath();
    // Add slight italic overhang padding so serif italics don't clip on the right
    ctx.rect(maskLeft - 2 * refS, maskTop - 2 * refS, maskW + italicPad + 4 * refS, maskH + 4 * refS);
    ctx.clip();
  }

  const drawTextElement = (
    overrideAlpha: number,
    customTrackPx: number,
    drawXCenterOffset = 0,
    drawYCenterOffset = 0
  ) => {
    const m =
      customTrackPx === finalTrackPx
        ? mText
        : measureTrackedText(ctx, style.text, customTrackPx, !isRtl);
    const pillPadX = mPadX;
    const drawMaskW = m.totalW + pillPadX * 2;
    const boxLeft = maskLeft + (maskW - drawMaskW) / 2 + drawXCenterOffset;
    const boxTop = maskTop + drawYCenterOffset;

    ctx.save();
    ctx.globalAlpha *= overrideAlpha;

    if (style.isPill) {
      ctx.fillStyle = style.accent;
      roundRectPath(ctx, boxLeft, boxTop, drawMaskW, maskH, Math.max(1.5, 2 * refS));
      ctx.fill();
    }

    ctx.font = spec.font;
    ctx.fillStyle = textColor;
    setCanvasDirection(ctx, wordDirRtl);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    drawTrackedTextLeft(
      ctx,
      m.parts,
      m.widths,
      boxLeft + pillPadX,
      textCenterY + drawYCenterOffset,
      customTrackPx
    );
    ctx.restore();
  };

  // Compute & apply the 10 distinct motion families
  switch (style.anim) {
    case 'clipRevealUp': {
      const p = easeSwiss(rawU);
      const clipTop = maskTop + maskH * (1 - p);
      ctx.beginPath();
      ctx.rect(maskLeft - fSize * 0.2, clipTop, maskW + fSize * 0.5, maskH - maskH * (1 - p) + 4 * refS);
      ctx.clip();
      drawTextElement(0.2 + 0.8 * p, finalTrackPx, 0, (1 - p) * maskH * 0.28);
      break;
    }

    case 'clipRevealLeft': {
      const p = easeSwiss(rawU);
      const fullW = maskW + fSize * 0.5;
      const clipW = fullW * p;
      ctx.beginPath();
      if (wordDirRtl) {
        ctx.rect(maskLeft - fSize * 0.15 + (fullW - clipW), maskTop - 4 * refS, clipW, maskH + 8 * refS);
      } else {
        ctx.rect(maskLeft - fSize * 0.15, maskTop - 4 * refS, clipW, maskH + 8 * refS);
      }
      ctx.clip();
      drawTextElement(0.4 + 0.6 * p, finalTrackPx, (wordDirRtl ? 1 : -1) * (1 - p) * 24 * refS, 0);
      break;
    }

    case 'springSlam': {
      // Exact 3-stop keyframes: 0% scale 1.65 rot -3deg alpha 0 -> 65% scale 0.96 rot 0.6deg alpha 1 -> 100% scale 1 rot 0
      let sc = 1;
      let rot = 0;
      let a = 1;
      if (rawU < 0.65) {
        const q = easeSpring(rawU / 0.65);
        sc = 1.65 + (0.96 - 1.65) * q;
        rot = -3 + (0.6 - -3) * q;
        a = clamp(rawU / 0.35, 0, 1);
      } else {
        const q = easeSpring((rawU - 0.65) / 0.35);
        sc = 0.96 + (1.0 - 0.96) * q;
        rot = 0.6 * (1 - q);
        a = 1;
      }
      ctx.translate(maskLeft + maskW / 2, 0);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(sc, sc);
      ctx.translate(-(maskLeft + maskW / 2), 0);
      drawTextElement(a, finalTrackPx);
      break;
    }

    case 'trackingCollapse': {
      const p = easeSwiss(rawU);
      const dynTrack = (0.38 + (-0.04 - 0.38) * p) * fSize;
      const sc = 0.94 + 0.06 * p;
      const cx = maskLeft + maskW / 2;
      ctx.translate(cx, maskTop + maskH);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -(maskTop + maskH));
      drawTextElement(p, dynTrack);
      break;
    }

    case 'slotRoll': {
      const p = easeSnap(rawU);
      drawTextElement(1, finalTrackPx, 0, (1 - p) * maskH * 1.12);
      break;
    }

    case 'skewSweep': {
      const p = easeSwiss(rawU);
      const tx = -(1 - p) * 56 * refS;
      const skewRad = ((-22 * (1 - p)) * Math.PI) / 180;
      const cx = maskLeft + maskW / 2;
      ctx.translate(cx + tx, 0);
      ctx.transform(1, 0, Math.tan(skewRad), 1, 0, 0);
      ctx.translate(-cx, 0);
      drawTextElement(p, finalTrackPx);
      break;
    }

    case 'baselineBounce': {
      // Exact 3-stop keyframes: 0% ty -72 scaleY 1.12 alpha 0 -> 55% ty +8 scaleY 0.95 alpha 1 -> 100% ty 0 scaleY 1
      let ty = 0;
      let sy = 1;
      let a = 1;
      if (rawU < 0.55) {
        const q = easeSpring(rawU / 0.55);
        ty = (-72 + (8 - -72) * q) * refS;
        sy = 1.12 + (0.95 - 1.12) * q;
        a = clamp(rawU / 0.25, 0, 1);
      } else {
        const q = easeSpring((rawU - 0.55) / 0.45);
        ty = 8 * (1 - q) * refS;
        sy = 0.95 + (1.0 - 0.95) * q;
        a = 1;
      }
      const cx = maskLeft + maskW / 2;
      const by = maskTop + maskH;
      ctx.translate(cx, by + ty);
      ctx.scale(1, sy);
      ctx.translate(-cx, -by);
      drawTextElement(a, finalTrackPx);
      break;
    }

    case 'charCascade': {
      const parts = mText.parts;
      if (parts.length <= 1 || isRtl) {
        const p = easeSwiss(rawU);
        drawTextElement(p, finalTrackPx, 0, (1 - p) * maskH * 1.05);
      } else {
        const charDur = Math.max(0.16, MOTION_BASE_DURATIONS.charCascade / speed);
        const stagger = CHAR_CASCADE_STAGGER / speed;
        if (style.isPill) {
          const pillP = easeSwiss(clamp(elapsed / charDur, 0, 1));
          ctx.save();
          ctx.globalAlpha *= pillP;
          ctx.fillStyle = style.accent;
          roundRectPath(ctx, maskLeft, maskTop, maskW, maskH, Math.max(1.5, 2 * refS));
          ctx.fill();
          ctx.restore();
        }
        ctx.font = spec.font;
        ctx.fillStyle = textColor;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        let curX = maskLeft + mPadX;
        for (let ci = 0; ci < parts.length; ci++) {
          const cElapsed = elapsed - ci * stagger;
          if (cElapsed > 0) {
            const cp = easeSwiss(clamp(cElapsed / charDur, 0, 1));
            const ty = (1 - cp) * maskH * 1.05;
            const rot = ((1 - cp) * 4 * Math.PI) / 180;
            const chW = mText.widths[ci];
            ctx.save();
            ctx.globalAlpha *= cp;
            ctx.translate(curX + chW / 2, textCenterY + ty);
            ctx.rotate(rot);
            ctx.fillText(parts[ci], -chW / 2, 0);
            ctx.restore();
          }
          curX += mText.widths[ci] + finalTrackPx;
        }
      }
      break;
    }

    case 'fold3D': {
      const p = easeSwiss(rawU);
      const angleRad = ((-78 * (1 - p)) * Math.PI) / 180;
      const sy = Math.max(0.03, Math.cos(angleRad));
      const sx = 1 - Math.abs(Math.sin(angleRad)) * 0.1;
      const ty = (1 - p) * 18 * refS;
      const cx = maskLeft + maskW / 2;
      const bottomY = maskTop + maskH;
      ctx.translate(cx, bottomY + ty);
      ctx.scale(sx, sy);
      ctx.translate(-cx, -bottomY);
      drawTextElement(p, finalTrackPx);
      break;
    }

    case 'invertFlash': {
      const textAlpha = rawU < 0.35 ? 0 : rawU < 0.40 ? (rawU - 0.35) / 0.05 : 1;
      if (textAlpha > 0) {
        drawTextElement(textAlpha, finalTrackPx);
      }
      // Solid accent wipe block sweeping across mask box (including any italic overhang)
      const wipeW = maskW + italicPad + 4 * refS;
      let blockShift = 1.01;
      if (rawU < 0.42) {
        const q = easeSwiss(rawU / 0.42);
        blockShift = -1.01 + 1.01 * q;
      } else {
        const q = easeSwiss((rawU - 0.42) / 0.58);
        blockShift = 1.01 * q;
      }
      if (blockShift > -1.01 && blockShift < 1.01) {
        ctx.save();
        ctx.fillStyle = style.accent;
        ctx.fillRect(maskLeft - 2 * refS + blockShift * wipeW, maskTop - 2 * refS, wipeW, maskH + 4 * refS);
        ctx.restore();
      }
      break;
    }
  }

  ctx.restore();
  ctx.restore();
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderKinetikFrame(rc: SpecialPresetRenderContext) {
  const {
    ctx,
    width: W,
    height: H,
    time,
    duration,
    lyrics,
    metadata,
    renderConfig,
    customFontName,
    coverImg,
    coverImgWidth,
    coverImgHeight,
    coverCacheKey,
    liveBars,
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const kCfg = getKinetikConfig(renderConfig);
  const palette = resolveKinetikPalette(kCfg, renderConfig, coverImg, coverCacheKey);
  const { displayFont: sharedDisplayFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const fontScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const refS = Math.min(W, H) / 720;

  ctx.save();

  // 1. Background Stage (Obsidian / Warm Paper / Shared Theme / App Background)
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    if (kCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        Math.max(25, common.bgBlur),
        palette.isLight ? 1.06 : 0.34,
        palette.isLight ? 0.9 : 1.15,
        palette.isLight ? 0.25 : 0.45
      );
      ctx.fillStyle = hexToRgba(palette.bg, palette.isLight ? 0.42 : 0.55);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Extract timed words (zero demo text when lyrics are empty)
  const adaptedLines = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const words =
    renderConfig.showLyrics ?? true
      ? extractKinetikWords(adaptedLines, renderConfig.bgVocalMode ?? 'auto')
      : [];

  const activeIdx = findWordIndexAt(words, time);
  const activeWord = activeIdx >= 0 ? words[activeIdx] : null;
  const activeStyle = activeWord
    ? computeWordStyle(activeWord, activeIdx, W, H, kCfg, palette, fontScale)
    : null;

  // Deterministic smoothed crosshair registration target & beat energy
  let regX = 0.5;
  let regY = 0.5;
  let beatEnergy = 0;

  if (activeIdx >= 0) {
    // Walk back a few words so crosshair glide matches exponential 0.12/frame damping
    const startChain = Math.max(0, activeIdx - 5);
    let rx = 0.5;
    let ry = 0.5;
    for (let i = startChain; i <= activeIdx; i++) {
      const p = computeWordPosition(i, kCfg.layout, clamp(kCfg.chaos, 0, 100) / 100, kCfg.seed | 0);
      const nextStart = i + 1 <= activeIdx ? words[i + 1].start : time;
      const segDur = Math.max(0, nextStart - words[i].start);
      const blend = 1 - Math.exp(-segDur * 7.6);
      rx += (p.x / 100 - rx) * blend;
      ry += (p.y / 100 - ry) * blend;
    }
    regX = rx;
    regY = ry;

    const age = Math.max(0, time - activeWord!.start);
    beatEnergy = Math.exp(-age * 5.6);
  }

  // Boost beat energy with live audio spectrum average when available
  let liveAvg = 0;
  if (liveBars && liveBars.length > 0) {
    for (let i = 0; i < liveBars.length; i++) liveAvg += liveBars[i];
    liveAvg /= liveBars.length;
    beatEnergy = Math.max(beatEnergy, Math.min(1, liveAvg * 1.4));
  }

  // 2. Canvas 2D Swiss Motion Graphics Layer (Hairlines, Registration Marks, Waveform Ticks)
  if (kCfg.canvasFx) {
    const cx = regX * W;
    const cy = regY * H;

    // Crosshair hairlines
    ctx.strokeStyle = palette.lineCol;
    ctx.lineWidth = Math.max(1, refS);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, H);
    ctx.moveTo(0, cy);
    ctx.lineTo(W, cy);
    ctx.stroke();

    // Registration target ring
    const cross = (18 + beatEnergy * 16) * refS;
    ctx.strokeStyle = beatEnergy > 0.35 ? palette.primaryAccent : palette.tickCol;
    ctx.lineWidth = Math.max(1, refS);
    ctx.beginPath();
    ctx.arc(cx, cy, cross * 0.65, 0, Math.PI * 2);
    ctx.stroke();

    // Corner crop / registration marks
    const pad = 26 * refS;
    const arm = 12 * refS;
    ctx.strokeStyle = palette.tickCol;
    ctx.lineWidth = Math.max(1, refS);
    ctx.beginPath();
    const corners: ReadonlyArray<readonly [number, number, number, number]> = [
      [pad, pad, 1, 1],
      [W - pad, pad, -1, 1],
      [pad, H - pad, 1, -1],
      [W - pad, H - pad, -1, -1],
    ];
    for (const [x, y, dx, dy] of corners) {
      ctx.moveTo(x, y + dy * arm);
      ctx.lineTo(x, y);
      ctx.lineTo(x + dx * arm, y);
    }
    ctx.stroke();

    // Geometric waveform ticks along lower edge
    const tickCount = 48;
    const barW = Math.min(W - 80 * refS, 680 * refS);
    const startX = (W - barW) / 2;
    const baseY = H - Math.max(52 * refS, H * 0.085);

    ctx.strokeStyle = palette.tickCol;
    ctx.lineWidth = Math.max(1.2, 1.5 * refS);
    ctx.beginPath();
    for (let i = 0; i < tickCount; i++) {
      const tx = startX + (i / (tickCount - 1)) * barW;
      let amp: number;
      if (liveBars && liveBars.length > 0 && liveAvg > 0.002) {
        const pos = (i / (tickCount - 1)) * (liveBars.length - 1);
        const i0 = Math.floor(pos);
        const i1 = Math.min(liveBars.length - 1, i0 + 1);
        const barVal = liveBars[i0] + (liveBars[i1] - liveBars[i0]) * (pos - i0);
        amp = Math.max(2.5, barVal * 34) * refS;
      } else {
        const wave = Math.sin(time * 4.0 + i * 0.35) * 0.5 + 0.5;
        amp = (3 + wave * (4 + beatEnergy * 24)) * refS;
      }
      ctx.moveTo(tx, baseY - amp * 0.5);
      ctx.lineTo(tx, baseY + amp * 0.5);
    }
    ctx.stroke();
  }

  // 3. Ghost Trail (max 2 previous words)
  if (kCfg.ghost && activeIdx > 0) {
    for (let back = 2; back >= 1; back--) {
      const gIdx = activeIdx - back;
      if (gIdx < 0) continue;
      const gWord = words[gIdx];
      const spawnTime = words[gIdx + 1].start;
      const age = time - spawnTime;
      if (age >= 0 && age < GHOST_DURATION) {
        const gStyle = computeWordStyle(gWord, gIdx, W, H, kCfg, palette, fontScale);
        drawGhostWord(ctx, gStyle, gIdx, kCfg.seed | 0, age, W, H, refS, palette, sharedDisplayFont);
      }
    }
  }

  // 4. Active Word (with graceful fade during long instrumental breaks / outro)
  if (activeWord && activeStyle) {
    const nextWord = activeIdx + 1 < words.length ? words[activeIdx + 1] : null;
    const isLongGapAfter =
      !nextWord || nextWord.start - activeWord.end > LONG_GAP_THRESHOLD;
    let gapFadeAlpha = 1;
    if (isLongGapAfter && time > activeWord.end + HOLD_AFTER_END) {
      gapFadeAlpha = 1 - easeSwiss(clamp((time - (activeWord.end + HOLD_AFTER_END)) / GAP_FADE_DURATION, 0, 1));
    }

    if (gapFadeAlpha > 0.005) {
      const wordDur = nextWord
        ? Math.max(0.12, Math.min(activeWord.end, nextWord.start) - activeWord.start)
        : Math.max(0.25, activeWord.end - activeWord.start);
      drawActiveWord(
        ctx,
        activeStyle,
        activeIdx,
        wordDur,
        Math.max(0, time - activeWord.start),
        gapFadeAlpha,
        W,
        H,
        refS,
        kCfg,
        palette,
        sharedDisplayFont
      );
    }

    // 5. Upcoming Word Cue ("NEXT · <word>")
    if (kCfg.showNextCue && nextWord && gapFadeAlpha > 0.15) {
      const cueSize = Math.max(9, Math.round(11 * refS));
      const cueText = `NEXT · ${nextWord.text.toUpperCase()}`;
      const dashW = 14 * refS;
      const cueOffset = activeStyle.align === 'right' ? -18 : 6;
      ctx.save();
      ctx.font = `500 ${cueSize}px ${MONO_STACK}`;
      const cueMaxW = Math.min(W * 0.55, W - 40 * refS - dashW - 8 * refS);
      const cueRenderedW = Math.min(cueMaxW, ctx.measureText(cueText).width);
      const cueTotalW = dashW + 8 * refS + cueRenderedW;
      const rawCueX = (clamp(activeStyle.x + cueOffset, 8, 82) / 100) * W;
      const cueX = clamp(rawCueX, 20 * refS, Math.max(20 * refS, W - cueTotalW - 20 * refS));
      const cueY = (clamp(activeStyle.y + 13, 18, 84) / 100) * H;

      ctx.globalAlpha = 0.72 * gapFadeAlpha;
      ctx.strokeStyle = palette.muted;
      ctx.lineWidth = Math.max(1, refS);
      ctx.beginPath();
      ctx.moveTo(cueX, cueY);
      ctx.lineTo(cueX + dashW, cueY);
      ctx.stroke();

      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      drawEllipsisText(ctx, cueText, cueX + dashW + 8 * refS, cueY, cueMaxW);
      ctx.restore();
    }
  } else if (kCfg.showNextCue && words.length > 0 && time < words[0].start) {
    // Subtle leading cue shortly before the first lyric enters
    const dist = words[0].start - time;
    if (dist <= 2.2) {
      const fadeIn = easeSwiss(clamp((2.2 - dist) / 0.45, 0, 1));
      const cueSize = Math.max(9, Math.round(11 * refS));
      const dashW = 14 * refS;
      const label = `NEXT · ${words[0].text.toUpperCase()}`;
      ctx.save();
      ctx.font = `500 ${cueSize}px ${MONO_STACK}`;
      const totalW = dashW + 8 * refS + ctx.measureText(label).width;
      const startX = (W - totalW) / 2;
      const cueY = H * 0.56;
      ctx.globalAlpha = 0.65 * fadeIn;
      ctx.strokeStyle = palette.muted;
      ctx.lineWidth = Math.max(1, refS);
      ctx.beginPath();
      ctx.moveTo(startX, cueY);
      ctx.lineTo(startX + dashW, cueY);
      ctx.stroke();
      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, startX + dashW + 8 * refS, cueY);
      ctx.restore();
    }
  }

  // 6. Minimal Editorial Corner HUD (zero demo text — only renders real metadata / counters)
  if (kCfg.showHud) {
    const padX = Math.max(20, 42 * refS);
    const topY = Math.max(18, 38 * refS);
    const hudMonoSize = Math.max(9, Math.round(11 * refS));
    const titleSize = Math.max(11, Math.round(13 * refS));

    const showMetaTitle = (renderConfig.showTitle ?? true) && Boolean(metadata.title?.trim());
    const showMetaArtist = (renderConfig.showArtist ?? true) && Boolean(metadata.artist?.trim());
    const isNarrow = W / Math.max(1, H) < 0.85;

    // Reserve space for top-right word count & duration so left HUD never overlaps
    let rightLabel = '';
    let rightReservedW = 0;
    if (words.length > 0 || duration > 0) {
      const rightParts: string[] = [];
      if (words.length > 0) {
        const curNum = activeIdx >= 0 ? String(activeIdx + 1).padStart(2, '0') : '00';
        rightParts.push(`${curNum} / ${String(words.length).padStart(2, '0')}`);
      }
      if (duration > 0) {
        rightParts.push(`${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`);
      }
      rightLabel = rightParts.join('  ·  ');
      ctx.save();
      ctx.font = `500 ${hudMonoSize}px ${MONO_STACK}`;
      rightReservedW = ctx.measureText(rightLabel).width + 20 * refS;
      ctx.restore();
    }

    const leftMaxRight = W - padX - rightReservedW;
    let cursorX = padX;
    if (showMetaTitle || activeStyle) {
      const dotR = Math.max(2.5, 3.5 * refS);
      ctx.save();
      ctx.fillStyle = palette.primaryAccent;
      ctx.beginPath();
      ctx.arc(cursorX + dotR, topY, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      cursorX += dotR * 2 + 10 * refS;
    }

    if (showMetaTitle && cursorX < leftMaxRight) {
      ctx.save();
      ctx.font = `700 ${titleSize}px ${SANS_STACK}`;
      ctx.fillStyle = palette.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const titleLabel = showMetaArtist
        ? `${metadata.title.trim().toUpperCase()} — ${metadata.artist.trim()}`
        : metadata.title.trim().toUpperCase();
      const maxTitleW = Math.max(0, leftMaxRight - cursorX - (isNarrow ? 0 : 12 * refS));
      const drawnTitleW = Math.min(maxTitleW, ctx.measureText(titleLabel).width);
      drawEllipsisText(ctx, titleLabel, cursorX, topY, maxTitleW);
      cursorX += drawnTitleW + 16 * refS;
      ctx.restore();
    }

    // Technical timecode readout: F001 / 00:00.00 / ANIM_NAME (hidden on narrow portrait frames just like sample CSS)
    if (!isNarrow && (activeStyle || time > 0) && leftMaxRight - cursorX > 120 * refS) {
      const mm = String(Math.floor(Math.max(0, time) / 60)).padStart(2, '0');
      const ss = String(Math.floor(Math.max(0, time) % 60)).padStart(2, '0');
      const cs = String(Math.floor((Math.max(0, time) % 1) * 100)).padStart(2, '0');
      const clock = `${mm}:${ss}.${cs}`;
      const frameLabel = activeIdx >= 0 ? `F${String(activeIdx + 1).padStart(3, '0')}` : 'F000';
      const animLabel = activeStyle ? activeStyle.anim.toUpperCase() : '';

      ctx.save();
      ctx.font = `500 ${hudMonoSize}px ${MONO_STACK}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      let tx = cursorX;
      ctx.fillStyle = palette.muted;
      ctx.fillText(frameLabel, tx, topY);
      tx += ctx.measureText(frameLabel).width + 8 * refS;
      ctx.fillText('/', tx, topY);
      tx += ctx.measureText('/').width + 8 * refS;
      ctx.fillStyle = palette.ink;
      ctx.fillText(clock, tx, topY);
      tx += ctx.measureText(clock).width + 10 * refS;
      if (animLabel && tx + ctx.measureText(animLabel).width <= leftMaxRight) {
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = palette.muted;
        ctx.fillText(animLabel, tx, topY);
      }
      ctx.restore();
    }

    // Top-right word count & duration
    if (rightLabel) {
      ctx.save();
      ctx.font = `500 ${hudMonoSize}px ${MONO_STACK}`;
      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(rightLabel, W - padX, topY);
      ctx.restore();
    }
  }

  // 7. Subtle Film Grain Overlay
  if (kCfg.filmGrain && !hasCustomBackdropDrawn) {
    const tile = getGrainTile();
    if (tile) {
      const pattern = ctx.createPattern(tile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalAlpha = palette.grainOpacity;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const KinetikSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
  config,
  setConfig,
  renderFps,
  setRenderFps,
  customFontName,
  onFontUpload,
  onClearCustomFont,
  hasVideoTrack,
}) => {
  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const kCfg: KinetikSpecialConfig = {
    ...DEFAULT_KINETIK_CONFIG,
    ...(sp.kinetik || {}),
  };

  const updateKinetik = (patch: Partial<KinetikSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        kinetik: {
          ...kCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Type size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Kinetik Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Swiss editorial kinetic typography with 10 motion families
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
            title="Kinetic motion wipes look sharpest at 60 FPS"
          >
            Set 60 FPS
          </button>
        )}
      </div>

      {/* Stage Theme */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Stage Theme</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'obsidian', label: 'Obsidian' },
              { id: 'paper', label: 'Warm Paper' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: KinetikStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetik({ stageTheme: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                kCfg.stageTheme === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Layout Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Layout Mode</span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'asymmetric', label: 'Asymmetric' },
              { id: 'stack', label: 'Stack' },
              { id: 'horizon', label: 'Horizon' },
              { id: 'diagonal', label: 'Diagonal' },
            ] as ReadonlyArray<{ id: KinetikLayoutMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetik({ layout: opt.id })}
              className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all ${
                kCfg.layout === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Motion Preset */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Motion Preset</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'all', label: 'All Random' },
              { id: 'mask', label: 'Mask Wipe' },
              { id: 'spring', label: 'Spring Slam' },
              { id: 'drift', label: 'Editorial' },
              { id: 'slot', label: 'Slot Roll' },
              { id: 'cascade', label: 'Cascade' },
            ] as ReadonlyArray<{ id: KinetikMotionPreset; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetik({ motionPreset: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                kCfg.motionPreset === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Font Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Typeface Mode</span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'mix', label: 'Editorial Mix' },
              { id: 'display', label: 'Display Sans' },
              { id: 'serif', label: 'Italic Serif' },
              { id: 'mono', label: 'Mono' },
              { id: 'shared', label: 'Shared / Custom Font' },
            ] as ReadonlyArray<{ id: KinetikFontMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetik({ fontMode: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                opt.id === 'shared' ? 'col-span-2' : ''
              } ${
                kCfg.fontMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Accent Palette */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Accent Palette</span>
        <div className="grid grid-cols-5 gap-1.5">
          {(
            [
              {
                id: 'mix',
                label: 'Mix',
                bg: 'linear-gradient(120deg, #e84a27 0 33%, #d4e83a 33% 66%, #f2f0eb 66% 100%)',
              },
              { id: 'vermilion', label: 'Verm.', bg: '#e84a27' },
              { id: 'chartreuse', label: 'Chart.', bg: '#d4e83a' },
              { id: 'bone', label: 'Bone', bg: kCfg.stageTheme === 'paper' ? '#141414' : '#f2f0eb' },
              {
                id: 'shared',
                label: 'Theme',
                bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50% 100%)',
              },
            ] as ReadonlyArray<{ id: KinetikAccentPalette; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateKinetik({ palette: sw.id })}
              title={sw.label}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                kCfg.palette === sw.id
                  ? 'border-purple-400 bg-purple-600/20'
                  : 'border-white/10 bg-zinc-800/40 hover:border-white/25'
              }`}
            >
              <span
                className="w-full h-5 rounded-sm border border-white/10 block"
                style={{ background: sw.bg }}
              />
              <span className="text-[9px] text-zinc-300 font-mono leading-none">{sw.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Chaos & Motion Speed */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Randomness / Chaos
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">{kCfg.chaos}%</span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Kinetik Randomness Chaos"
              min={0}
              max={100}
              step={1}
              value={kCfg.chaos}
              onChange={e => updateKinetik({ chaos: parseInt(e.target.value, 10) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Motion Speed
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">{kCfg.speed.toFixed(2)}×</span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Kinetik Motion Speed"
              min={0.5}
              max={1.8}
              step={0.05}
              value={kCfg.speed}
              onChange={e => updateKinetik({ speed: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>
      </div>

      {/* Choreography Seed */}
      <SpecialSeedControl
        label="Choreography Seed"
        seed={kCfg.seed}
        defaultSeed={DEFAULT_KINETIK_CONFIG.seed}
        onChange={seed => updateKinetik({ seed })}
      />

      {/* Visual Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Ghost Trail"
          description="Fade previous words behind active typography"
          checked={kCfg.ghost}
          onChange={val => updateKinetik({ ghost: val })}
        />
        <SpecialToggleRow
          label="Canvas Audio FX"
          description="Crosshair hairlines, registration marks & waveform ticks"
          checked={kCfg.canvasFx}
          onChange={val => updateKinetik({ canvasFx: val })}
        />
        <SpecialToggleRow
          label="Next Word Cue"
          description="Show subtle upcoming word indicator"
          checked={kCfg.showNextCue}
          onChange={val => updateKinetik({ showNextCue: val })}
        />
        <SpecialToggleRow
          label="Editorial Corner HUD"
          description="Show track title, timecode & word counter"
          checked={kCfg.showHud}
          onChange={val => updateKinetik({ showHud: val })}
        />
        <SpecialToggleRow
          label="Film Grain"
          description="Subtle procedural Swiss print grain texture"
          checked={kCfg.filmGrain}
          onChange={val => updateKinetik({ filmGrain: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album art behind the Swiss stage"
          checked={kCfg.coverBackdrop}
          onChange={val => updateKinetik({ coverBackdrop: val })}
        />
      </div>

      <SpecialSharedSettings
        config={config}
        setConfig={setConfig}
        customFontName={customFontName}
        onFontUpload={onFontUpload}
        onClearCustomFont={onClearCustomFont}
        hasVideoTrack={hasVideoTrack}
        showAlignment={false}
      />
    </div>
  );
};

// ── Preset Export ────────────────────────────────────────────────────────────

export const kinetikPreset: SpecialPresetDefinition = {
  id: 'special_kinetik',
  label: 'Kinetik ✨',
  shortLabel: 'Kinetik',
  description:
    'Swiss editorial kinetic typography visualizer with 10 motion families, ghost trails, and registration crosshairs.',
  recommendedFps: 60,
  bitrateMultiplier: 1.5,
  renderFrame: renderKinetikFrame,
  SettingsPanel: KinetikSettingsPanel,
  preloadAssets: async () => {
    await ensureEditorialFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.kinetik && typeof rawSpecialPresets.kinetik === 'object'
        ? rawSpecialPresets.kinetik
        : {};
    const validThemes: readonly KinetikStageTheme[] = ['obsidian', 'paper', 'shared'];
    const validLayouts: readonly KinetikLayoutMode[] = ['asymmetric', 'stack', 'horizon', 'diagonal'];
    const validPresets: readonly KinetikMotionPreset[] = [
      'all',
      'mask',
      'spring',
      'drift',
      'slot',
      'cascade',
    ];
    const validFonts: readonly KinetikFontMode[] = ['mix', 'display', 'serif', 'mono', 'shared'];
    const validPalettes: readonly KinetikAccentPalette[] = [
      'mix',
      'vermilion',
      'chartreuse',
      'bone',
      'shared',
    ];

    const chaosNum = Number(src.chaos);
    const speedNum = Number(src.speed);
    const seedNum = Number(src.seed);

    return {
      kinetik: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_KINETIK_CONFIG.stageTheme,
        layout: validLayouts.includes(src.layout) ? src.layout : DEFAULT_KINETIK_CONFIG.layout,
        motionPreset: validPresets.includes(src.motionPreset)
          ? src.motionPreset
          : DEFAULT_KINETIK_CONFIG.motionPreset,
        chaos: clamp(
          Number.isFinite(chaosNum) ? Math.round(chaosNum) : DEFAULT_KINETIK_CONFIG.chaos,
          0,
          100
        ),
        speed: clamp(
          Number.isFinite(speedNum) ? Math.round(speedNum * 20) / 20 : DEFAULT_KINETIK_CONFIG.speed,
          0.5,
          1.8
        ),
        fontMode: validFonts.includes(src.fontMode)
          ? src.fontMode
          : DEFAULT_KINETIK_CONFIG.fontMode,
        palette: validPalettes.includes(src.palette)
          ? src.palette
          : DEFAULT_KINETIK_CONFIG.palette,
        ghost: src.ghost !== undefined ? Boolean(src.ghost) : DEFAULT_KINETIK_CONFIG.ghost,
        canvasFx:
          src.canvasFx !== undefined ? Boolean(src.canvasFx) : DEFAULT_KINETIK_CONFIG.canvasFx,
        filmGrain:
          src.filmGrain !== undefined ? Boolean(src.filmGrain) : DEFAULT_KINETIK_CONFIG.filmGrain,
        showNextCue:
          src.showNextCue !== undefined
            ? Boolean(src.showNextCue)
            : DEFAULT_KINETIK_CONFIG.showNextCue,
        showHud: src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_KINETIK_CONFIG.showHud,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_KINETIK_CONFIG.coverBackdrop,
        seed: sanitizeSpecialSeed(seedNum, DEFAULT_KINETIK_CONFIG.seed),
      } satisfies KinetikSpecialConfig,
    };
  },
};
