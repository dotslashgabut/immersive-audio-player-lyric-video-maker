import React from 'react';
import { Sparkles } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawBlurBackdrop,
  drawEllipsisText,
  fgRgba,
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
  DEFAULT_VERSE_MOTION_CONFIG,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
  type VerseMotionAnimMode,
  type VerseMotionPalette,
  type VerseMotionSpecialConfig,
  type VerseMotionStageTheme,
  type VerseMotionTypeMode,
} from './types';

// ── Constants & Design Tokens (VERSE Studio) ─────────────────────────────────

type VerseAnimation =
  | 'wordRise'
  | 'wordPop'
  | 'wordSlide'
  | 'wordBlur'
  | 'wordSpin'
  | 'wordFloat'
  | 'wordStretch'
  | 'wordGlitch';

const ALL_ANIMATIONS: readonly VerseAnimation[] = [
  'wordRise',
  'wordPop',
  'wordSlide',
  'wordBlur',
  'wordSpin',
  'wordFloat',
  'wordStretch',
  'wordGlitch',
];

const MODE_TO_ANIM: Record<Exclude<VerseMotionAnimMode, 'random'>, VerseAnimation> = {
  rise: 'wordRise',
  pop: 'wordPop',
  blur: 'wordBlur',
  slide: 'wordSlide',
  spin: 'wordSpin',
  float: 'wordFloat',
  stretch: 'wordStretch',
  glitch: 'wordGlitch',
};

const ANIM_LABELS: Record<VerseAnimation, string> = {
  wordRise: 'SOFT RISE',
  wordPop: 'POP / BOUNCE',
  wordSlide: 'SIDE SWEEP',
  wordBlur: 'DREAM BLUR',
  wordSpin: '3D TURN',
  wordFloat: 'GENTLE FLOAT',
  wordStretch: 'STRETCH',
  wordGlitch: 'SOFT GLITCH',
};

const SANS_STACK = `'DM Sans', 'Inter', 'Space Grotesk', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const SERIF_STACK = `'Playfair Display', Georgia, 'Noto Sans Arabic', 'Open Sans', serif`;
const MONO_STACK = `'DM Mono', 'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

const LONG_GAP_THRESHOLD = 2.2;
const HOLD_AFTER_END = 1.2;
const EXIT_DURATION = 0.32;

// ── Local Bundled DM Sans / DM Mono (Offline-First, CDN Fallback If Missing) ─

let dmFontsPromise: Promise<void> | null = null;

function ensureVerseFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (dmFontsPromise) return dmFontsPromise;

  dmFontsPromise = (async () => {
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
            document.fonts.load('800 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('500 24px "DM Mono"', 'AaBbZz0123456789'),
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

      if (!document.getElementById('verse-motion-fonts')) {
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
        link.id = 'verse-motion-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:ital,wght@0,500;0,700;0,800;1,700;1,800&display=swap';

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
            document.fonts.load('800 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('500 24px "DM Mono"', 'AaBbZz0123456789'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // Silently fall back to locally bundled Inter / Space Grotesk / JetBrains Mono
    }
  })();

  return dmFontsPromise;
}

// ── Deterministic Hash / Easing ──────────────────────────────────────────────

function hash01(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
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

const easeVerse = (x: number) => cubicBezier(0.2, 0.8, 0.2, 1, x);
const easeOutQuad = (x: number) => 1 - (1 - clamp(x, 0, 1)) * (1 - clamp(x, 0, 1));

// ── Grapheme Splitting & Word Extraction ─────────────────────────────────────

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
  if (graphemeSegmenter) return Array.from(graphemeSegmenter.segment(text), x => x.segment);
  return Array.from(text);
}

interface VerseWord {
  text: string;
  start: number;
  end: number;
  part: string;
  isBg: boolean;
}

let wordsCache: {
  lines: AdaptedSpecialLine[];
  bgVocalMode: string;
  words: VerseWord[];
} | null = null;

function extractVerseWords(lines: AdaptedSpecialLine[], bgVocalMode: string): VerseWord[] {
  if (!lines.length) return [];
  if (wordsCache && wordsCache.lines === lines && wordsCache.bgVocalMode === bgVocalMode) {
    return wordsCache.words;
  }

  const out: VerseWord[] = [];
  for (const line of lines) {
    if (line.isBg && bgVocalMode === 'always-hide') continue;
    for (const w of line.words) {
      const txt = w.text.replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      out.push({
        text: txt,
        start: w.start,
        end: Math.max(w.start + 0.08, w.end),
        part: line.part || '',
        isBg: line.isBg,
      });
    }
  }

  out.sort((a, b) => a.start - b.start);
  wordsCache = { lines, bgVocalMode, words: out };
  return out;
}

function findWordIndexAt(words: VerseWord[], t: number): number {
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

// ── Tracked Text Helper ──────────────────────────────────────────────────────

function measureTracked(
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

function drawTrackedCentered(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  parts: string[],
  widths: number[],
  totalW: number,
  centerX: number,
  baselineY: number,
  trackingPx: number,
  strokeOnly: boolean
) {
  let x = centerX - totalW / 2;
  ctx.textAlign = 'left';
  for (let i = 0; i < parts.length; i++) {
    if (strokeOnly) ctx.strokeText(parts[i], x, baselineY);
    else ctx.fillText(parts[i], x, baselineY);
    x += widths[i] + trackingPx;
  }
}

// ── Palette & Config Resolution ──────────────────────────────────────────────

function getVerseConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): VerseMotionSpecialConfig {
  const raw = rcConfig?.specialPresets?.verseMotion;
  if (!raw) return DEFAULT_VERSE_MOTION_CONFIG;
  return {
    ...DEFAULT_VERSE_MOTION_CONFIG,
    ...raw,
  };
}

interface ResolvedVerseTheme {
  isLight: boolean;
  bg: string;
  ink: string;
  before: string;
  after: string;
  micro: string;
  hint: string;
  eyebrow: string;
  caption: string;
  gridCol: string;
  vignetteEdge: string;
  lime: string;
  lavender: string;
  cyan: string;
  accent: string;
  sharedAccent: string;
  glowLav: string;
  glowLime: string;
  glowCyan: string;
  waveFrom: string;
  waveTo: string;
  shadowCol: string;
}

function resolveVerseTheme(
  vCfg: VerseMotionSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedVerseTheme {
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);

  const pickAccent = (lime: string, lav: string, cyan: string, ink: string) => {
    switch (vCfg.palette) {
      case 'lime':
        return lime;
      case 'lavender':
        return lav;
      case 'cyan':
        return cyan;
      case 'white':
        return ink;
      case 'shared':
        return sharedAccent;
      default:
        return lime;
    }
  };

  if (vCfg.stageTheme === 'light') {
    const lime = '#6f961a';
    const lav = '#6d57c7';
    const cyan = '#248f85';
    const ink = '#181a1d';
    const accent = pickAccent(lime, lav, cyan, ink);
    return {
      isLight: true,
      bg: '#e9e8e2',
      ink,
      before: '#696d75',
      after: '#4d5159',
      micro: '#5a5e66',
      hint: '#6b6f78',
      eyebrow: '#646870',
      caption: '#5d6169',
      gridCol: 'rgba(24, 26, 29, 0.055)',
      vignetteEdge: 'rgba(39, 40, 27, 0.12)',
      lime,
      lavender: lav,
      cyan,
      accent,
      sharedAccent,
      glowLav: 'rgba(128, 107, 214, 0.22)',
      glowLime: 'rgba(178, 221, 79, 0.24)',
      glowCyan: 'rgba(60, 170, 160, 0.16)',
      waveFrom: '#806bd6',
      waveTo: accent,
      shadowCol: 'rgba(24, 26, 29, 0.12)',
    };
  }

  if (vCfg.stageTheme === 'shared') {
    const isLight = Boolean(theme.light);
    const lime = isLight ? '#6f961a' : '#c9f36a';
    const lav = isLight ? '#6d57c7' : '#c2b4ff';
    const cyan = isLight ? '#248f85' : '#9bece2';
    const accent = pickAccent(lime, lav, cyan, theme.titleColor);
    return {
      isLight,
      bg: theme.bgTop,
      ink: theme.titleColor,
      before: fgRgba(theme, 0.56),
      after: fgRgba(theme, 0.72),
      micro: fgRgba(theme, 0.68),
      hint: fgRgba(theme, 0.48),
      eyebrow: fgRgba(theme, 0.58),
      caption: fgRgba(theme, 0.52),
      gridCol: fgRgba(theme, isLight ? 0.05 : 0.032),
      vignetteEdge: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.2)',
      lime,
      lavender: lav,
      cyan,
      accent,
      sharedAccent,
      glowLav: hexToRgba('#b8a6ff', isLight ? 0.16 : 0.18),
      glowLime: hexToRgba(sharedAccent, isLight ? 0.16 : 0.18),
      glowCyan: hexToRgba('#8ce5dc', isLight ? 0.12 : 0.12),
      waveFrom: '#a6a0ff',
      waveTo: accent,
      shadowCol: isLight ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.34)',
    };
  }

  const lime = '#c9f36a';
  const lav = '#c2b4ff';
  const cyan = '#9bece2';
  const ink = '#f4f2ed';
  const accent = pickAccent(lime, lav, cyan, ink);
  return {
    isLight: false,
    bg: vCfg.stageTheme === 'slate' ? '#171821' : '#0d0e12',
    ink,
    before: '#777b87',
    after: '#a3a5ae',
    micro: '#a4a7b2',
    hint: '#747784',
    eyebrow: '#888c98',
    caption: '#777b87',
    gridCol: 'rgba(255, 255, 255, 0.032)',
    vignetteEdge: 'rgba(0, 0, 0, 0.16)',
    lime,
    lavender: lav,
    cyan,
    accent,
    sharedAccent,
    glowLav: 'rgba(184, 166, 255, 0.19)',
    glowLime: 'rgba(201, 243, 106, 0.135)',
    glowCyan: 'rgba(140, 229, 220, 0.095)',
    waveFrom: '#a6a0ff',
    waveTo: accent,
    shadowCol: 'rgba(0, 0, 0, 0.34)',
  };
}

interface WordRenderStyle {
  anim: VerseAnimation;
  color: string;
  isSerif: boolean;
  isItalicSans: boolean;
  isOutline: boolean;
}

function computeWordStyle(
  index: number,
  vCfg: VerseMotionSpecialConfig,
  palette: ResolvedVerseTheme
): WordRenderStyle {
  const seed = vCfg.seed | 0;
  const chaos = clamp(vCfg.chaos, 0, 100);

  let anim: VerseAnimation;
  if (vCfg.animMode === 'random') {
    anim =
      chaos < 7
        ? 'wordRise'
        : ALL_ANIMATIONS[Math.floor(hash01(index, seed, 11) * ALL_ANIMATIONS.length)];
  } else {
    anim = MODE_TO_ANIM[vCfg.animMode] || 'wordRise';
  }

  let color = palette.ink;
  if (vCfg.palette === 'mix') {
    const pool = [palette.lime, palette.lavender, palette.cyan, palette.ink];
    color = pool[Math.floor(hash01(index, seed, 12) * pool.length)];
  } else if (vCfg.palette === 'lime') {
    color = palette.lime;
  } else if (vCfg.palette === 'lavender') {
    color = palette.lavender;
  } else if (vCfg.palette === 'cyan') {
    color = palette.cyan;
  } else if (vCfg.palette === 'shared') {
    color = palette.sharedAccent;
  }

  const roll = hash01(index, seed, 13) * 100;
  const isSerif =
    vCfg.typeMode === 'serif' ||
    (vCfg.typeMode === 'mix' && vCfg.randomFont && roll < Math.max(8, chaos * 0.42));
  const isItalicSans =
    !isSerif && vCfg.typeMode === 'mix' && vCfg.randomFont && roll > 88;
  const isOutline =
    vCfg.palette === 'white' && chaos > 25 && hash01(index, seed, 14) < 0.18;

  return { anim, color, isSerif, isItalicSans, isOutline };
}

// ── Masked Studio Grid Tile Cache ────────────────────────────────────────────

let gridCache: { key: string; canvas: HTMLCanvasElement } | null = null;

function getMaskedGridCanvas(
  W: number,
  H: number,
  gridCol: string,
  cellSize: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${W}|${H}|${gridCol}|${cellSize}`;
  if (gridCache && gridCache.key === key) return gridCache.canvas;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;

  gCtx.strokeStyle = gridCol;
  gCtx.lineWidth = Math.max(1, cellSize / 48);
  gCtx.beginPath();
  for (let x = 0; x <= W; x += cellSize) {
    gCtx.moveTo(x + 0.5, 0);
    gCtx.lineTo(x + 0.5, H);
  }
  for (let y = 0; y <= H; y += cellSize) {
    gCtx.moveTo(0, y + 0.5);
    gCtx.lineTo(W, y + 0.5);
  }
  gCtx.stroke();

  // Vertical fade mask matching CSS mask-image: linear-gradient(to bottom, transparent, black 20%, black 80%, transparent)
  gCtx.globalCompositeOperation = 'destination-in';
  const mask = gCtx.createLinearGradient(0, 0, 0, H);
  mask.addColorStop(0, 'rgba(0,0,0,0)');
  mask.addColorStop(0.2, 'rgba(0,0,0,1)');
  mask.addColorStop(0.8, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  gCtx.fillStyle = mask;
  gCtx.fillRect(0, 0, W, H);
  gCtx.globalCompositeOperation = 'source-over';

  gridCache = { key, canvas: c };
  return c;
}

// ── Ambient Radial Glows (Deterministic Drifting Orbs) ───────────────────────

function drawAmbientGlows(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  time: number,
  refS: number,
  palette: ResolvedVerseTheme
) {
  const drawOrb = (
    baseX: number,
    baseY: number,
    radius: number,
    color: string,
    period: number,
    dir: 1 | -1
  ) => {
    const phase = 0.5 - 0.5 * Math.cos((Math.PI * time) / period);
    const drift = dir === 1 ? phase : 1 - phase;
    const ox = baseX + drift * 28 * refS;
    const oy = baseY - drift * 24 * refS;
    const r = radius * (1 + drift * 0.15);

    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
    g.addColorStop(0, color);
    g.addColorStop(0.7, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
  };

  ctx.save();
  ctx.globalAlpha = 0.85;
  drawOrb(W * 0.09 + 140 * refS, H * 0.04 + 140 * refS, 210 * refS, palette.glowLav, 13, 1);
  drawOrb(W * 0.96 - 180 * refS, H * 1.16 - 180 * refS, 260 * refS, palette.glowLime, 16, -1);
  drawOrb(W * 0.81 - 110 * refS, H * 0.36 + 110 * refS, 165 * refS, palette.glowCyan, 18, 1);
  ctx.restore();
}

// ── Main Hero Word Renderer (All 8 Animations) ───────────────────────────────

function drawHeroWord(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  style: WordRenderStyle,
  animProgress: number,
  exitProgress: number,
  centerX: number,
  centerY: number,
  W: number,
  H: number,
  refS: number,
  vCfg: VerseMotionSpecialConfig,
  palette: ResolvedVerseTheme,
  fontScale: number,
  sharedDisplayFont: string
) {
  const isSharedFont = vCfg.typeMode === 'shared';
  const baseFontSize = clamp(W * 0.08, 42 * refS, 136 * refS) * fontScale;
  const maxByHeight = H * 0.28;
  const initialSize = Math.min(baseFontSize, maxByHeight);

  const fontFamily = isSharedFont
    ? sharedDisplayFont
    : style.isSerif
    ? SERIF_STACK
    : SANS_STACK;
  const fontWeight = style.isSerif ? '600' : '800';
  const fontStyle = style.isSerif || style.isItalicSans ? 'italic' : 'normal';
  const baseTrackEm = style.isSerif ? -0.045 : isSharedFont ? -0.03 : -0.065;
  const isRtl = hasRtlChars(text);
  const wordDirRtl = isRtlText(text);

  // Measure and fit long words inside 86% canvas width
  ctx.font = `${fontStyle} ${fontWeight} ${initialSize}px ${fontFamily}`;
  const rawTrack = baseTrackEm * initialSize;
  const rawMeasured = measureTracked(ctx, text, rawTrack, !isRtl);
  const fitScale = Math.min(1, (W * 0.86) / Math.max(1, rawMeasured.totalW));
  const fSize = initialSize * fitScale;
  const fontStr = `${fontStyle} ${fontWeight} ${fSize}px ${fontFamily}`;
  const baseTrackPx = baseTrackEm * fSize;

  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let rotDeg = 0;
  let skewXDeg = 0;
  let blurPx = 0;
  let alpha = 1;
  let dynTrackPx = baseTrackPx;
  let glitchSplit = 0;

  switch (style.anim) {
    case 'wordRise': {
      const p = easeVerse(animProgress);
      alpha = p;
      ty = (1 - p) * 36 * refS;
      sx = sy = 0.92 + 0.08 * p;
      blurPx = (1 - p) * 12 * refS;
      break;
    }

    case 'wordPop': {
      if (animProgress < 0.7) {
        const q = easeVerse(animProgress / 0.7);
        alpha = q;
        sx = sy = 0.35 + (1.08 - 0.35) * q;
        rotDeg = -10 + 12 * q;
        blurPx = (1 - q) * 8 * refS;
      } else {
        const q = easeVerse((animProgress - 0.7) / 0.3);
        alpha = 1;
        sx = sy = 1.08 + (1.0 - 1.08) * q;
        rotDeg = 2 * (1 - q);
      }
      break;
    }

    case 'wordSlide': {
      const p = easeVerse(animProgress);
      alpha = p;
      tx = -(1 - p) * 70 * refS;
      skewXDeg = -(1 - p) * 12;
      blurPx = (1 - p) * 5 * refS;
      break;
    }

    case 'wordBlur': {
      const p = easeVerse(animProgress);
      alpha = p;
      blurPx = (1 - p) * 22 * refS;
      sx = sy = 1.15 + (1.0 - 1.15) * p;
      dynTrackPx = (0.2 * (1 - p) + baseTrackEm * p) * fSize;
      break;
    }

    case 'wordSpin': {
      const p = easeVerse(animProgress);
      alpha = p;
      const angleRad = ((1 - p) * 75 * Math.PI) / 180;
      sx = Math.max(0.04, Math.cos(angleRad));
      sy = 1 + Math.sin(angleRad) * 0.06;
      ty = (1 - p) * 12 * refS;
      break;
    }

    case 'wordFloat': {
      const p = easeVerse(animProgress);
      alpha = p;
      ty = (1 - p) * 22 * refS;
      rotDeg = (1 - p) * 5;
      sx = sy = 0.94 + 0.06 * p;
      break;
    }

    case 'wordStretch': {
      const p = easeVerse(animProgress);
      alpha = p;
      sx = 0.15 + 0.85 * p;
      sy = 1.2 - 0.2 * p;
      blurPx = (1 - p) * 6 * refS;
      break;
    }

    case 'wordGlitch': {
      if (animProgress < 0.35) {
        const q = easeVerse(animProgress / 0.35);
        alpha = q;
        tx = (9 + (-4 - 9) * q) * refS;
        ty = (-5 + (2 - -5) * q) * refS;
        blurPx = (1 - q) * 3 * refS;
        glitchSplit = (1 - q * 0.55) * 5.5 * refS;
      } else if (animProgress < 0.6) {
        const q = easeVerse((animProgress - 0.35) / 0.25);
        tx = (-4 + (2 - -4) * q) * refS;
        ty = (2 + (-1 - 2) * q) * refS;
        glitchSplit = (1 - q) * 2.5 * refS;
      } else {
        const q = easeVerse((animProgress - 0.6) / 0.4);
        tx = 2 * (1 - q) * refS;
        ty = -1 * (1 - q) * refS;
      }
      break;
    }
  }

  // Long instrumental gap / outro fade (wordFade)
  if (exitProgress > 0) {
    const ep = easeOutQuad(exitProgress);
    alpha *= 1 - ep;
    ty -= ep * 15 * refS;
    blurPx = Math.max(blurPx, ep * 8 * refS);
  }

  if (alpha <= 0.005) return;

  ctx.save();
  ctx.font = fontStr;
  const measured = measureTracked(ctx, text, dynTrackPx, !isRtl);
  const clampedBlur = Math.min(24 * refS, blurPx);

  ctx.translate(centerX + tx, centerY + ty);
  if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
  if (skewXDeg !== 0) ctx.transform(1, 0, Math.tan((skewXDeg * Math.PI) / 180), 1, 0, 0);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);

  if (clampedBlur > 0.25) {
    ctx.filter = `blur(${clampedBlur.toFixed(1)}px)`;
  }

  ctx.textBaseline = 'middle';
  setCanvasDirection(ctx, wordDirRtl);

  // Soft chromatic split channels for wordGlitch entrance
  if (glitchSplit > 0.2) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.72;
    ctx.fillStyle = '#a6a0ff';
    drawTrackedCentered(
      ctx,
      measured.parts,
      measured.widths,
      measured.totalW,
      -glitchSplit,
      0,
      dynTrackPx,
      false
    );
    ctx.fillStyle = '#9bece2';
    drawTrackedCentered(
      ctx,
      measured.parts,
      measured.widths,
      measured.totalW,
      glitchSplit,
      0,
      dynTrackPx,
      false
    );
    ctx.restore();
  }

  ctx.globalAlpha = alpha;
  if (style.isOutline) {
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = Math.max(1.2, 1.8 * refS);
    drawTrackedCentered(
      ctx,
      measured.parts,
      measured.widths,
      measured.totalW,
      0,
      0,
      dynTrackPx,
      true
    );
  } else {
    ctx.shadowColor = palette.shadowCol;
    ctx.shadowBlur = 32 * refS;
    ctx.shadowOffsetY = 10 * refS;
    ctx.fillStyle = style.color;
    drawTrackedCentered(
      ctx,
      measured.parts,
      measured.widths,
      measured.totalW,
      0,
      0,
      dynTrackPx,
      false
    );
  }

  ctx.filter = 'none';
  ctx.restore();
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderVerseMotionFrame(rc: SpecialPresetRenderContext) {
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
  const vCfg = getVerseConfig(renderConfig);
  const palette = resolveVerseTheme(vCfg, renderConfig, coverImg, coverCacheKey);
  const { displayFont: sharedDisplayFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const fontScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const refS = Math.min(W, H) / 720;

  ctx.save();

  // 1. Base Studio Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    if (vCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        Math.max(24, common.bgBlur),
        palette.isLight ? 1.05 : 0.34,
        palette.isLight ? 0.85 : 1.15,
        palette.isLight ? 0.25 : 0.45
      );
      ctx.fillStyle = hexToRgba(palette.bg, palette.isLight ? 0.45 : 0.55);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Masked 48px Grid Backdrop
  if (vCfg.showGrid && !hasCustomBackdropDrawn) {
    const cellSize = Math.max(24, Math.round(48 * refS));
    const gridCanvas = getMaskedGridCanvas(W, H, palette.gridCol, cellSize);
    if (gridCanvas) ctx.drawImage(gridCanvas, 0, 0);
  }

  // 3. Ambient Drifting Radial Glows
  if (vCfg.glow) {
    drawAmbientGlows(ctx, W, H, time, refS, palette);
  }

  // Extract timed words (zero demo text when lyrics are empty)
  const adaptedLines = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const words =
    renderConfig.showLyrics ?? true
      ? extractVerseWords(adaptedLines, renderConfig.bgVocalMode ?? 'auto')
      : [];
  const activeIdx = findWordIndexAt(words, time);
  const activeWord = activeIdx >= 0 ? words[activeIdx] : null;
  const prevWord = activeIdx > 0 ? words[activeIdx - 1] : null;
  const nextWord =
    activeIdx >= 0 && activeIdx + 1 < words.length
      ? words[activeIdx + 1]
      : activeIdx === -1 && words.length > 0 && words[0].start - time <= 2.2
      ? words[0]
      : null;

  // Center layout geometry
  const centerX = W / 2;
  const hasBars = vCfg.bars;
  const centerY = H * (hasBars ? 0.465 : 0.5);

  const heroEstH = Math.min(clamp(W * 0.08, 42 * refS, 136 * refS) * fontScale, H * 0.28);
  const ctxSize = clamp(Math.min(W, H) * 0.024, 12 * refS, 20 * refS);
  const microSize = Math.max(9, Math.round(10 * refS));
  const eyebrowY = centerY - heroEstH * 0.62 - ctxSize * 2.7 - 22 * refS;
  const beforeY = centerY - heroEstH * 0.62 - 14 * refS;
  const afterY = centerY + heroEstH * 0.62 + 16 * refS;
  const captionY = afterY + ctxSize * 1.65 + 22 * refS;
  const waveY = (vCfg.showWordCounter && words.length > 0 ? captionY + 34 * refS : afterY + 46 * refS);

  // Determine long instrumental break / outro fade
  let exitProgress = 0;
  let activeAnim: VerseAnimation | null = null;
  if (activeWord) {
    const gapNext = activeIdx + 1 < words.length ? words[activeIdx + 1] : null;
    const isLongGapAfter = !gapNext || gapNext.start - activeWord.end > LONG_GAP_THRESHOLD;
    if (isLongGapAfter && time > activeWord.end + HOLD_AFTER_END) {
      exitProgress = clamp((time - (activeWord.end + HOLD_AFTER_END)) / EXIT_DURATION, 0, 1);
    }

    const style = computeWordStyle(activeIdx, vCfg, palette);
    activeAnim = style.anim;
    const baseAnimDur = 0.45 + clamp(vCfg.wordDuration, 0.25, 1.8) * 0.36;
    const wordSpan = gapNext
      ? Math.max(0.14, Math.min(activeWord.end, gapNext.start) - activeWord.start)
      : Math.max(0.28, activeWord.end - activeWord.start);
    const animDur = Math.max(0.16, Math.min(baseAnimDur, Math.max(0.28, wordSpan * 1.9)));
    const animProgress = clamp((time - activeWord.start) / animDur, 0, 1);

    const contextAlpha = 1 - exitProgress;

    // 4a. Optional Eyebrow (real song section label `part` only — zero demo text)
    if (vCfg.showEyebrow && activeWord.part.trim() && contextAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = contextAlpha * 0.9;
      ctx.font = `500 ${microSize}px ${MONO_STACK}`;
      ctx.fillStyle = palette.eyebrow;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const partRaw = activeWord.part.trim().toUpperCase();
      const partLabel = hasRtlChars(partRaw) ? partRaw : splitGraphemes(partRaw).join(' ');
      drawEllipsisText(ctx, partLabel, centerX, Math.max(46 * refS, eyebrowY), W * 0.8);
      ctx.restore();
    }

    // 4b. Context Word Before
    if (vCfg.showContext && prevWord && contextAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = contextAlpha * 0.65;
      ctx.font = `500 ${ctxSize}px ${SANS_STACK}`;
      ctx.fillStyle = palette.before;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawEllipsisText(ctx, prevWord.text, centerX, beforeY, W * 0.82);
      ctx.restore();
    }

    // 4c. Hero Active Word
    if (exitProgress < 1) {
      drawHeroWord(
        ctx,
        activeWord.text,
        style,
        animProgress,
        exitProgress,
        centerX,
        centerY,
        W,
        H,
        refS,
        vCfg,
        palette,
        fontScale,
        sharedDisplayFont
      );
    }

    // 4d. Context Word After
    if (vCfg.showContext && nextWord && contextAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = contextAlpha * 0.82;
      ctx.font = `500 ${ctxSize}px ${SANS_STACK}`;
      ctx.fillStyle = palette.after;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawEllipsisText(ctx, nextWord.text, centerX, afterY, W * 0.82);
      ctx.restore();
    }

    // 4e. Word Counter Caption
    if (vCfg.showWordCounter && words.length > 0 && contextAlpha > 0.02) {
      const cap = `WORD ${String(activeIdx + 1).padStart(2, '0')}  /  ${String(words.length).padStart(2, '0')}`;
      ctx.save();
      ctx.globalAlpha = contextAlpha * 0.9;
      ctx.font = `500 ${microSize}px ${MONO_STACK}`;
      ctx.fillStyle = palette.caption;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cap, centerX, captionY);
      ctx.restore();
    }
  } else if (vCfg.showContext && nextWord) {
    // Subtle preview of the first word shortly before the song vocals begin
    const fade = easeVerse(clamp((2.2 - (nextWord.start - time)) / 0.5, 0, 1));
    ctx.save();
    ctx.globalAlpha = fade * 0.72;
    ctx.font = `500 ${ctxSize}px ${SANS_STACK}`;
    ctx.fillStyle = palette.after;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsisText(ctx, nextWord.text, centerX, centerY + 10 * refS, W * 0.82);
    ctx.restore();
  }

  // 5. 48-Bar Lavender → Accent Gradient Waveform
  if (hasBars) {
    const barCount = 48;
    const waveW = Math.min(390 * refS, W * 0.75);
    const barW = Math.max(2, 3 * refS);
    const gap = Math.max(1.5, (waveW - barCount * barW) / (barCount - 1));
    const maxBarH = 42 * refS;
    const minBarH = 4 * refS;
    const clampedWaveY = Math.min(H - 58 * refS, waveY);
    const startX = centerX - (barCount * barW + (barCount - 1) * gap) / 2;

    let liveAvg = 0;
    if (liveBars && liveBars.length > 0) {
      for (let i = 0; i < liveBars.length; i++) liveAvg += liveBars[i];
      liveAvg /= liveBars.length;
    }

    ctx.save();
    ctx.globalAlpha = 0.84;
    const grad = ctx.createLinearGradient(0, clampedWaveY + maxBarH / 2, 0, clampedWaveY - maxBarH / 2);
    grad.addColorStop(0, palette.waveFrom);
    grad.addColorStop(1, palette.waveTo);
    ctx.fillStyle = grad;

    for (let i = 0; i < barCount; i++) {
      const bx = startX + i * (barW + gap);
      let level: number;
      if (liveBars && liveBars.length > 0 && liveAvg > 0.002) {
        const pos = (i / (barCount - 1)) * (liveBars.length - 1);
        const i0 = Math.floor(pos);
        const i1 = Math.min(liveBars.length - 1, i0 + 1);
        level = clamp(liveBars[i0] + (liveBars[i1] - liveBars[i0]) * (pos - i0), 0.08, 1);
      } else {
        const barMax = 0.18 + hash01(i, 41, 7) * 0.82;
        const phaseOffset = hash01(i, 53, 13) * 0.9;
        const pulse = 0.5 - 0.5 * Math.cos(((time + phaseOffset) / 0.85) * Math.PI);
        level = 0.22 + (barMax - 0.22) * pulse;
      }
      const bh = Math.max(minBarH, level * maxBarH);
      roundRectPath(ctx, bx, clampedWaveY - bh / 2, barW, bh, barW / 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 6. Subtle Stage Vignette (matches CSS ::after radial-gradient)
  if (!hasCustomBackdropDrawn) {
    const vig = ctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.25,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, palette.vignetteEdge);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  // 7. Minimal Stage Corner Micro-HUD (zero demo text — real metadata / counters only)
  if (vCfg.showHud) {
    const padX = Math.max(18, 28 * refS);
    const topY = Math.max(18, 24 * refS);
    const botY = H - Math.max(18, 22 * refS);
    const hudSize = Math.max(9, Math.round(10 * refS));

    const showMetaTitle = (renderConfig.showTitle ?? true) && Boolean(metadata.title?.trim());
    const showMetaArtist = (renderConfig.showArtist ?? true) && Boolean(metadata.artist?.trim());

    // Top-right frame counter with glowing accent dot
    let rightTopW = 0;
    if (words.length > 0 || time > 0) {
      const fLabel = `FRAME ${String(activeIdx >= 0 ? activeIdx + 1 : 0).padStart(3, '0')}`;
      ctx.save();
      ctx.font = `500 ${hudSize}px ${MONO_STACK}`;
      rightTopW = ctx.measureText(fLabel).width + 26 * refS;
      const dotR = Math.max(2.2, 2.8 * refS);
      ctx.fillStyle = palette.micro;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fLabel, W - padX, topY);
      const dotX = W - padX - ctx.measureText(fLabel).width - 10 * refS;
      ctx.fillStyle = palette.accent;
      ctx.shadowColor = palette.accent;
      ctx.shadowBlur = 8 * refS;
      ctx.beginPath();
      ctx.arc(dotX, topY, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Top-left real song title / artist
    if (showMetaTitle) {
      ctx.save();
      ctx.font = `500 ${hudSize}px ${MONO_STACK}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const maxTopW = Math.max(0, W - padX * 2 - rightTopW);
      const titleUpper = metadata.title.trim().toUpperCase();
      if (showMetaArtist) {
        const artistUpper = metadata.artist.trim().toUpperCase();
        const combined = `${titleUpper}  —  ${artistUpper}`;
        if (ctx.measureText(combined).width <= maxTopW) {
          ctx.fillStyle = palette.micro;
          ctx.fillText(titleUpper, padX, topY);
          const tw = ctx.measureText(titleUpper).width;
          ctx.globalAlpha = 0.4;
          ctx.fillText('  —  ', padX + tw, topY);
          const sepW = ctx.measureText('  —  ').width;
          ctx.globalAlpha = 1;
          ctx.fillStyle = palette.accent;
          ctx.fillText(artistUpper, padX + tw + sepW, topY);
        } else {
          ctx.fillStyle = palette.micro;
          drawEllipsisText(ctx, combined, padX, topY, maxTopW);
        }
      } else {
        ctx.fillStyle = palette.accent;
        drawEllipsisText(ctx, titleUpper, padX, topY, maxTopW);
      }
      ctx.restore();
    }

    // Bottom-left active motion engine label (only when a word is active)
    if (activeAnim && exitProgress < 0.99) {
      ctx.save();
      ctx.font = `400 ${hudSize}px ${MONO_STACK}`;
      ctx.fillStyle = palette.hint;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${ANIM_LABELS[activeAnim]}  ·  LIVE SYNC`, padX, botY);
      ctx.restore();
    }

    // Bottom-right clock readout (HH:MM:SS matching sample HTML)
    if (duration > 0 || time > 0) {
      const clampedT = Math.max(0, time);
      const hh = String(Math.floor(clampedT / 3600)).padStart(2, '0');
      const mm = String(Math.floor((clampedT % 3600) / 60)).padStart(2, '0');
      const ss = String(Math.floor(clampedT % 60)).padStart(2, '0');
      ctx.save();
      ctx.font = `400 ${hudSize}px ${MONO_STACK}`;
      ctx.fillStyle = palette.hint;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${hh}:${mm}:${ss}`, W - padX, botY);
      ctx.restore();
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const VerseMotionSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const vCfg: VerseMotionSpecialConfig = {
    ...DEFAULT_VERSE_MOTION_CONFIG,
    ...(sp.verseMotion || {}),
  };

  const updateVerse = (patch: Partial<VerseMotionSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        verseMotion: {
          ...vCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Verse Motion Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Centered atmospheric lyric studio with 8 word animations
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
            title="Blur & pop animations look smoothest at 60 FPS"
          >
            Set 60 FPS
          </button>
        )}
      </div>

      {/* Stage Theme */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Stage Theme</span>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'dark', label: 'Dark' },
              { id: 'slate', label: 'Slate' },
              { id: 'light', label: 'Paper' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: VerseMotionStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerse({ stageTheme: opt.id })}
              className={`py-1.5 px-1.5 rounded-lg border text-xs font-medium transition-all ${
                vCfg.stageTheme === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Animation Style */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Animation Style</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'random', label: 'Surprise Me' },
              { id: 'rise', label: 'Soft Rise' },
              { id: 'pop', label: 'Pop / Bounce' },
              { id: 'blur', label: 'Dream Blur' },
              { id: 'slide', label: 'Side Sweep' },
              { id: 'spin', label: '3D Turn' },
              { id: 'float', label: 'Float' },
              { id: 'stretch', label: 'Stretch' },
              { id: 'glitch', label: 'Soft Glitch' },
            ] as ReadonlyArray<{ id: VerseMotionAnimMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerse({ animMode: opt.id })}
              className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium transition-all ${
                vCfg.animMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Type Personality */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Type Personality</span>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'mix', label: 'Mix' },
              { id: 'sans', label: 'Sans' },
              { id: 'serif', label: 'Serif' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: VerseMotionTypeMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerse({ typeMode: opt.id })}
              className={`py-1.5 px-1.5 rounded-lg border text-xs font-medium transition-all ${
                vCfg.typeMode === opt.id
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
        <div className="grid grid-cols-6 gap-1">
          {(
            [
              {
                id: 'mix',
                label: 'Mix',
                bg: 'conic-gradient(#c9f36a, #b8a6ff, #8ce5dc, #f2a8c2, #c9f36a)',
              },
              { id: 'lime', label: 'Lime', bg: '#c9f36a' },
              { id: 'lavender', label: 'Lav.', bg: '#b8a6ff' },
              { id: 'cyan', label: 'Cyan', bg: '#8ce5dc' },
              { id: 'white', label: 'Mono', bg: '#f1eee5' },
              {
                id: 'shared',
                label: 'Theme',
                bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50% 100%)',
              },
            ] as ReadonlyArray<{ id: VerseMotionPalette; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateVerse({ palette: sw.id })}
              title={sw.label}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                vCfg.palette === sw.id
                  ? 'border-purple-400 bg-purple-600/20'
                  : 'border-white/10 bg-zinc-800/40 hover:border-white/25'
              }`}
            >
              <span
                className="w-full h-4 rounded-sm border border-white/10 block"
                style={{ background: sw.bg }}
              />
              <span className="text-[8px] text-zinc-300 font-mono leading-none">{sw.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Randomness & Word Duration */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Randomness</span>
            <span className="text-[10px] text-zinc-400 font-mono">{vCfg.chaos}%</span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Verse Motion Randomness"
              min={0}
              max={100}
              step={1}
              value={vCfg.chaos}
              onChange={e => updateVerse({ chaos: parseInt(e.target.value, 10) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Animation Duration
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {vCfg.wordDuration.toFixed(2)}s
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Verse Motion Animation Duration"
              min={0.25}
              max={1.8}
              step={0.05}
              value={vCfg.wordDuration}
              onChange={e => updateVerse({ wordDuration: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>
      </div>

      {/* Motion & Style Seed */}
      <SpecialSeedControl
        label="Motion & Style Seed"
        seed={vCfg.seed}
        defaultSeed={DEFAULT_VERSE_MOTION_CONFIG.seed}
        onChange={seed => updateVerse({ seed })}
      />

      {/* Extra Atmosphere Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Ambient Glow"
          description="Soft drifting lavender, lime & cyan radial orbs"
          checked={vCfg.glow}
          onChange={val => updateVerse({ glow: val })}
        />
        <SpecialToggleRow
          label="Audio-Reactive Bars"
          description="48 lavender-to-accent gradient bars below the word"
          checked={vCfg.bars}
          onChange={val => updateVerse({ bars: val })}
        />
        <SpecialToggleRow
          label="Random Font Changes"
          description="Alternate sans, italic sans & serif in Mix mode"
          checked={vCfg.randomFont}
          onChange={val => updateVerse({ randomFont: val })}
        />
        <SpecialToggleRow
          label="Stage Grid Backdrop"
          description="Subtle masked 48px studio grid"
          checked={vCfg.showGrid}
          onChange={val => updateVerse({ showGrid: val })}
        />
        <SpecialToggleRow
          label="Previous / Next Words"
          description="Show subtle context words above & below the hero word"
          checked={vCfg.showContext}
          onChange={val => updateVerse({ showContext: val })}
        />
        <SpecialToggleRow
          label="Song Part Eyebrow"
          description="Show section label above words when present in lyrics"
          checked={vCfg.showEyebrow}
          onChange={val => updateVerse({ showEyebrow: val })}
        />
        <SpecialToggleRow
          label="Word Counter Caption"
          description="Show WORD 01 / NN caption below the word"
          checked={vCfg.showWordCounter}
          onChange={val => updateVerse({ showWordCounter: val })}
        />
        <SpecialToggleRow
          label="Stage Corner HUD"
          description="Show track title, frame count, animation label & clock"
          checked={vCfg.showHud}
          onChange={val => updateVerse({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album art behind the ambient studio stage"
          checked={vCfg.coverBackdrop}
          onChange={val => updateVerse({ coverBackdrop: val })}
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

export const verseMotionPreset: SpecialPresetDefinition = {
  id: 'special_verse_motion',
  label: 'Verse Motion ✨',
  shortLabel: 'Verse Motion',
  description:
    'Centered atmospheric lyric studio with ambient radial glows, 8 word animations, grid backdrop, and gradient waveform bars.',
  recommendedFps: 60,
  bitrateMultiplier: 1.4,
  renderFrame: renderVerseMotionFrame,
  SettingsPanel: VerseMotionSettingsPanel,
  preloadAssets: async () => {
    await ensureVerseFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.verseMotion && typeof rawSpecialPresets.verseMotion === 'object'
        ? rawSpecialPresets.verseMotion
        : {};
    const validThemes: readonly VerseMotionStageTheme[] = ['dark', 'slate', 'light', 'shared'];
    const validModes: readonly VerseMotionAnimMode[] = [
      'random',
      'rise',
      'pop',
      'blur',
      'slide',
      'spin',
      'float',
      'stretch',
      'glitch',
    ];
    const validTypes: readonly VerseMotionTypeMode[] = ['mix', 'sans', 'serif', 'shared'];
    const validPalettes: readonly VerseMotionPalette[] = [
      'mix',
      'lime',
      'lavender',
      'cyan',
      'white',
      'shared',
    ];

    const chaosNum = Number(src.chaos);
    const durNum = Number(src.wordDuration);
    const seedNum = Number(src.seed);

    return {
      verseMotion: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_VERSE_MOTION_CONFIG.stageTheme,
        animMode: validModes.includes(src.animMode)
          ? src.animMode
          : DEFAULT_VERSE_MOTION_CONFIG.animMode,
        chaos: clamp(
          Number.isFinite(chaosNum) ? Math.round(chaosNum) : DEFAULT_VERSE_MOTION_CONFIG.chaos,
          0,
          100
        ),
        wordDuration: clamp(
          Number.isFinite(durNum)
            ? Math.round(durNum * 20) / 20
            : DEFAULT_VERSE_MOTION_CONFIG.wordDuration,
          0.25,
          1.8
        ),
        typeMode: validTypes.includes(src.typeMode)
          ? src.typeMode
          : DEFAULT_VERSE_MOTION_CONFIG.typeMode,
        palette: validPalettes.includes(src.palette)
          ? src.palette
          : DEFAULT_VERSE_MOTION_CONFIG.palette,
        glow: src.glow !== undefined ? Boolean(src.glow) : DEFAULT_VERSE_MOTION_CONFIG.glow,
        bars: src.bars !== undefined ? Boolean(src.bars) : DEFAULT_VERSE_MOTION_CONFIG.bars,
        randomFont:
          src.randomFont !== undefined
            ? Boolean(src.randomFont)
            : DEFAULT_VERSE_MOTION_CONFIG.randomFont,
        showGrid:
          src.showGrid !== undefined ? Boolean(src.showGrid) : DEFAULT_VERSE_MOTION_CONFIG.showGrid,
        showContext:
          src.showContext !== undefined
            ? Boolean(src.showContext)
            : DEFAULT_VERSE_MOTION_CONFIG.showContext,
        showEyebrow:
          src.showEyebrow !== undefined
            ? Boolean(src.showEyebrow)
            : DEFAULT_VERSE_MOTION_CONFIG.showEyebrow,
        showWordCounter:
          src.showWordCounter !== undefined
            ? Boolean(src.showWordCounter)
            : DEFAULT_VERSE_MOTION_CONFIG.showWordCounter,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_VERSE_MOTION_CONFIG.showHud,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_VERSE_MOTION_CONFIG.coverBackdrop,
        seed: sanitizeSpecialSeed(seedNum, DEFAULT_VERSE_MOTION_CONFIG.seed),
      } satisfies VerseMotionSpecialConfig,
    };
  },
};
