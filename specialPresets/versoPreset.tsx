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
  reorderWordsVisually,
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
  DEFAULT_VERSO_CONFIG,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
  type VersoAccentId,
  type VersoCanvasMode,
  type VersoLayoutMode,
  type VersoSpecialConfig,
  type VersoStageTheme,
} from './types';

// ── Constants & Design Tokens (VERSO Matte Editorial) ────────────────────────

type LayoutKey = 'poster' | 'split' | 'cascade' | 'architectural';

type WordTreatment =
  | 't-syne'
  | 't-fraunces'
  | 't-upper'
  | 't-thin'
  | 't-block'
  | 't-mono'
  | 't-drop'
  | 't-strike';

type WordAnim =
  | 'a-curtain'
  | 'a-slot'
  | 'a-snap'
  | 'a-drift'
  | 'a-tilt'
  | 'a-stretch'
  | 'a-focus';

const LAYOUT_KEYS: readonly LayoutKey[] = ['poster', 'split', 'cascade', 'architectural'];
const LAYOUT_LABELS: Record<LayoutKey, string> = {
  poster: 'POSTER',
  split: 'SPLIT',
  cascade: 'CASCADE',
  architectural: 'BLOCK',
};

const WORD_TREATMENTS: readonly WordTreatment[] = [
  't-syne',
  't-fraunces',
  't-upper',
  't-thin',
  't-block',
  't-mono',
  't-drop',
  't-strike',
];

const WORD_ANIMATIONS: readonly WordAnim[] = [
  'a-curtain',
  'a-slot',
  'a-snap',
  'a-drift',
  'a-tilt',
  'a-stretch',
  'a-focus',
];

const ANIM_BASE_DUR: Record<WordAnim, number> = {
  'a-curtain': 0.62,
  'a-slot': 0.56,
  'a-snap': 0.48,
  'a-drift': 0.58,
  'a-tilt': 0.64,
  'a-stretch': 0.60,
  'a-focus': 0.66,
};

const SYNE_STACK = `'Syne', 'Space Grotesk', 'Inter', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const FRAUNCES_STACK = `'Fraunces', 'Playfair Display', Georgia, 'Noto Sans Arabic', 'Open Sans', serif`;
const DM_SANS_STACK = `'DM Sans', 'Inter', 'Space Grotesk', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const PLEX_MONO_STACK = `'IBM Plex Mono', 'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

const LONG_GAP_THRESHOLD = 1.6;
const EXIT_DURATION = 0.24;

// ── Local Bundled VERSO Editorial Fonts (Offline-First, CDN Fallback) ────────

let versoFontsPromise: Promise<void> | null = null;

function ensureVersoFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (versoFontsPromise) return versoFontsPromise;

  versoFontsPromise = (async () => {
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
            document.fonts.load('italic 300 64px "Fraunces"', 'AaBbZz0123456789'),
            document.fonts.load('600 64px "Fraunces"', 'AaBbZz0123456789'),
            document.fonts.load('800 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('200 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('400 24px "IBM Plex Mono"', 'AaBbZz0123456789'),
          ]),
          new Promise<PromiseSettledResult<FontFace[]>[]>(resolve =>
            setTimeout(() => resolve([]), 1800)
          ),
        ]);
        return (
          results.length === 6 &&
          results.every(r => r.status === 'fulfilled' && r.value.length > 0 && r.value.every(f => f.status === 'loaded'))
        );
      };

      if (await loadTargets()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (!document.getElementById('verso-editorial-fonts')) {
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
        link.id = 'verso-editorial-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@0,200;0,400;0,500;0,700;0,800;1,400&family=Fraunces:ital,wght@0,300;0,600;1,300;1,400&family=IBM+Plex+Mono:wght@400;500&family=Syne:wght@700;800&display=swap';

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
            document.fonts.load('italic 300 64px "Fraunces"', 'AaBbZz0123456789'),
            document.fonts.load('600 64px "Fraunces"', 'AaBbZz0123456789'),
            document.fonts.load('800 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('200 64px "DM Sans"', 'AaBbZz0123456789'),
            document.fonts.load('400 24px "IBM Plex Mono"', 'AaBbZz0123456789'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // Silently fall back to locally bundled Space Grotesk / Inter / Playfair Display / JetBrains Mono
    }
  })();

  return versoFontsPromise;
}

// ── Deterministic Hash, Easing & Procedural Grain Tile ───────────────────────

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

const easeSwiss = (x: number) => cubicBezier(0.16, 1, 0.3, 1, x);
const easeOutQuart = (x: number) => cubicBezier(0.22, 1, 0.36, 1, x);
const easeSpring = (x: number) => cubicBezier(0.34, 1.56, 0.64, 1, x);
const easeExit = (x: number) => cubicBezier(0.4, 0, 1, 1, x);

let grainTile: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement | null {
  if (grainTile) return grainTile;
  if (typeof document === 'undefined') return null;
  const size = 160;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const img = gCtx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(hash01(i, 37, 11) * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  gCtx.putImageData(img, 0, 0);
  grainTile = c;
  return c;
}

// ── Grapheme Splitting & Tracked Text ────────────────────────────────────────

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

function drawTrackedLeft(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  parts: string[],
  widths: number[],
  startX: number,
  centerY: number,
  trackingPx: number
) {
  let x = startX;
  for (let i = 0; i < parts.length; i++) {
    ctx.fillText(parts[i], x, centerY);
    x += widths[i] + trackingPx;
  }
}

function contrastInkForColor(color: string, lightFallback: string, darkFallback: string): string {
  const hexMatch = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (hexMatch) {
    const n = parseInt(hexMatch[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? darkFallback : lightFallback;
  }
  const rgbMatch = /rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(color);
  if (rgbMatch) {
    const lum =
      0.2126 * Number(rgbMatch[1]) + 0.7152 * Number(rgbMatch[2]) + 0.0722 * Number(rgbMatch[3]);
    return lum > 140 ? darkFallback : lightFallback;
  }
  return darkFallback;
}

// ── Theme & Config Resolution ────────────────────────────────────────────────

function getVersoConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): VersoSpecialConfig {
  const raw = rcConfig?.specialPresets?.verso;
  if (!raw) return DEFAULT_VERSO_CONFIG;
  return {
    ...DEFAULT_VERSO_CONFIG,
    ...raw,
  };
}

interface ResolvedVersoTheme {
  isLight: boolean;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentInk: string;
  hairline: string;
  neutralViz: string;
  grainOpacity: number;
}

function resolveVersoTheme(
  vCfg: VersoSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedVersoTheme {
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);

  const resolveAccent = (boneHex: string) => {
    switch (vCfg.accentId) {
      case 'vermilion':
        return '#ff4d2e';
      case 'brass':
        return '#d4af7a';
      case 'sage':
        return '#8fa89b';
      case 'shared':
        return sharedAccent;
      default:
        return boneHex;
    }
  };

  if (vCfg.stageTheme === 'light') {
    const accent = resolveAccent('#111111');
    return {
      isLight: true,
      bg: '#f3f2ee',
      text: '#111111',
      muted: '#6e6d68',
      accent,
      accentInk: contrastInkForColor(accent, '#f3f2ee', '#111111'),
      hairline: 'rgba(17, 17, 17, 0.18)',
      neutralViz: 'rgba(17, 17, 17, 0.085)',
      grainOpacity: 0.026,
    };
  }

  if (vCfg.stageTheme === 'shared') {
    const isLight = Boolean(theme.light);
    const accent = resolveAccent(theme.titleColor);
    return {
      isLight,
      bg: theme.bgTop,
      text: theme.titleColor,
      muted: theme.artistColor,
      accent,
      accentInk: contrastInkForColor(accent, '#f3f2ee', '#0b0b0b'),
      hairline: fgRgba(theme, 0.18),
      neutralViz: fgRgba(theme, 0.085),
      grainOpacity: isLight ? 0.026 : 0.038,
    };
  }

  const accent = resolveAccent('#f2f2f0');
  return {
    isLight: false,
    bg: '#0b0b0b',
    text: '#f2f2f0',
    muted: '#7e7e7a',
    accent,
    accentInk: contrastInkForColor(accent, '#f2f2f0', '#0b0b0b'),
    hairline: 'rgba(242, 242, 240, 0.16)',
    neutralViz: 'rgba(242, 242, 240, 0.08)',
    grainOpacity: 0.038,
  };
}

// ── Energy Sampling (from liveBars when available) ───────────────────────────

function sampleVersoEnergy(liveBars: Float32Array | null): {
  bass: number;
  mid: number;
  treble: number;
} {
  if (!liveBars || liveBars.length === 0) {
    return { bass: 0, mid: 0, treble: 0 };
  }
  const n = liveBars.length;
  const bEnd = Math.max(1, Math.floor(n * 0.2));
  const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.56));
  let b = 0;
  let m = 0;
  let tr = 0;
  for (let i = 0; i < bEnd; i++) b += liveBars[i];
  for (let i = bEnd; i < mEnd; i++) m += liveBars[i];
  for (let i = mEnd; i < n; i++) tr += liveBars[i];
  return {
    bass: clamp(b / bEnd, 0, 1),
    mid: clamp(m / Math.max(1, mEnd - bEnd), 0, 1),
    treble: clamp(tr / Math.max(1, n - mEnd), 0, 1),
  };
}

// ── 4 Matte 2D Canvas Visualizer Modes ───────────────────────────────────────

function drawVersoVisualizer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  time: number,
  vCfg: VersoSpecialConfig,
  palette: ResolvedVersoTheme,
  liveBars: Float32Array | null,
  energy: { bass: number; mid: number; treble: number },
  refS: number
) {
  const phase = time * 0.72;
  const react = clamp(vCfg.reactivity, 0, 2);

  ctx.save();
  if (vCfg.canvasMode === 'threads') {
    const threads = 5;
    const baseY = H * 0.56;
    const pts = 8;
    for (let t = 0; t < threads; t++) {
      ctx.beginPath();
      const offsetY = (t - 2) * 28 * refS;
      const amp = (12 + t * 8) * refS * (0.25 + energy.bass * 2.1 * react);
      const speed = phase * (0.7 + t * 0.18);

      for (let i = 0; i <= pts; i++) {
        const x = (i / pts) * W;
        const env = Math.sin((i / pts) * Math.PI);
        const wave = Math.sin(i * 0.9 + speed + t * 1.1) * amp * env;
        const y = baseY + offsetY + wave;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          const prevX = ((i - 1) / pts) * W;
          ctx.quadraticCurveTo(prevX, y - wave * 0.35, (prevX + x) / 2, y);
        }
      }
      ctx.strokeStyle =
        t === 2 ? hexToRgba(palette.accent, 0.26 + energy.mid * 0.32) : palette.neutralViz;
      ctx.lineWidth = (t === 2 ? 1.25 : 0.9) * refS;
      ctx.stroke();
    }
  } else if (vCfg.canvasMode === 'compass') {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const baseR = Math.min(W, H) * 0.34;
    const ticks = 72;

    for (let i = 0; i < ticks; i++) {
      const angle = (i / ticks) * Math.PI * 2 + phase * 0.08;
      let bin = 0;
      if (liveBars && liveBars.length > 0) {
        bin = liveBars[(i * 2) % liveBars.length];
      }
      const isMajor = i % 9 === 0;
      const innerR = baseR + energy.bass * 18 * refS * react;
      const len = ((isMajor ? 18 : 7) + bin * 34 * react) * refS;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
      ctx.lineTo(cx + Math.cos(angle) * (innerR + len), cy + Math.sin(angle) * (innerR + len));
      ctx.strokeStyle = isMajor
        ? hexToRgba(palette.accent, 0.35 + energy.bass * 0.4)
        : palette.neutralViz;
      ctx.lineWidth = (isMajor ? 1.25 : 0.85) * refS;
      ctx.stroke();
    }
  } else if (vCfg.canvasMode === 'curtain') {
    const cols = 28;
    const colW = W / cols;
    for (let i = 0; i < cols; i++) {
      const bin =
        liveBars && liveBars.length > 0 ? liveBars[(i * 2) % liveBars.length] : 0.03;
      const strength = Math.min(1, bin * react);
      const alpha = strength * 0.085;
      if (alpha < 0.004) continue;
      const grad = ctx.createLinearGradient(0, H, 0, H * 0.15);
      grad.addColorStop(0, hexToRgba(palette.accent, alpha));
      grad.addColorStop(1, hexToRgba(palette.accent, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(i * colW, 0, Math.max(1, colW - 2 * refS), H);
    }
  } else {
    // Silent Pulse
    const cx = W * 0.5;
    const cy = H * 0.5;
    const cycle = (phase * 0.18) % 0.28;
    const r = Math.min(W, H) * (0.2 + cycle) + energy.bass * 28 * refS * react;
    const alpha = Math.max(0, 0.22 - cycle * 0.65);

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(palette.accent, alpha + energy.bass * 0.14);
    ctx.lineWidth = Math.max(1, refS);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(W, H) * 0.16 + energy.mid * 14 * refS * react, 0, Math.PI * 2);
    ctx.strokeStyle = palette.neutralViz;
    ctx.lineWidth = Math.max(0.8, 0.8 * refS);
    ctx.stroke();
  }
  ctx.restore();
}

// ── Word Typography Treatments & Kinetic Measurements ────────────────────────

interface StyledWord {
  rawText: string;
  displayText: string;
  start: number;
  end: number;
  treatment: WordTreatment;
  anim: WordAnim;
  font: string;
  fontSize: number;
  trackingPx: number;
  isItalic: boolean;
  isBlock: boolean;
  isStrike: boolean;
  color: string;
  bgColor: string;
  padX: number;
  padTop: number;
  padBot: number;
  yOffset: number;
  measured: { totalW: number; parts: string[]; widths: number[] };
  boxW: number;
  boxH: number;
}

function chooseLayoutForLine(
  lineIdx: number,
  mode: VersoLayoutMode,
  seed: number
): LayoutKey {
  if (mode !== 'auto') return mode;
  // Deterministic non-repeating sequence matching the HTML's filter(l !== prev)
  let prev: LayoutKey = 'architectural';
  let picked: LayoutKey = 'poster';
  const startIdx = Math.max(0, lineIdx - 8);
  for (let i = startIdx; i <= lineIdx; i++) {
    const pool = LAYOUT_KEYS.filter(k => k !== prev);
    picked = pool[Math.floor(hash01(i, seed, 5) * pool.length)];
    prev = picked;
  }
  return picked;
}

function buildStyledWord(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  start: number,
  end: number,
  lineIdx: number,
  wordIdx: number,
  baseFontSize: number,
  vCfg: VersoSpecialConfig,
  palette: ResolvedVersoTheme
): StyledWord {
  const seed = vCfg.seed | 0;
  const treatment: WordTreatment = vCfg.randomStyles
    ? WORD_TREATMENTS[Math.floor(hash01(lineIdx * 31 + wordIdx, seed, 19) * WORD_TREATMENTS.length)]
    : WORD_TREATMENTS[wordIdx % 2 === 0 ? 0 : 1];

  const anim: WordAnim = vCfg.randomAnims
    ? WORD_ANIMATIONS[Math.floor(hash01(lineIdx * 37 + wordIdx, seed, 23) * WORD_ANIMATIONS.length)]
    : WORD_ANIMATIONS[0];

  let font = `800 ${baseFontSize}px ${SYNE_STACK}`;
  let fontSize = baseFontSize;
  let trackingEm = -0.04;
  let displayText = text;
  let isItalic = false;
  let isBlock = false;
  let isStrike = false;
  let color = palette.text;
  let bgColor = 'transparent';
  let padX = 0;
  let padTop = 0;
  let padBot = 0;
  let yOffset = 0;

  switch (treatment) {
    case 't-syne':
      fontSize = baseFontSize;
      font = `800 ${fontSize}px ${SYNE_STACK}`;
      trackingEm = -0.04;
      break;
    case 't-fraunces':
      fontSize = baseFontSize * 1.12;
      font = `italic 300 ${fontSize}px ${FRAUNCES_STACK}`;
      trackingEm = -0.02;
      isItalic = true;
      break;
    case 't-upper':
      fontSize = baseFontSize * 0.9;
      font = `800 ${fontSize}px ${DM_SANS_STACK}`;
      trackingEm = -0.03;
      displayText = text.toUpperCase();
      break;
    case 't-thin':
      fontSize = baseFontSize;
      font = `200 ${fontSize}px ${DM_SANS_STACK}`;
      trackingEm = 0.01;
      break;
    case 't-block':
      fontSize = baseFontSize * 0.82;
      font = `700 ${fontSize}px ${DM_SANS_STACK}`;
      trackingEm = -0.025;
      isBlock = true;
      color = palette.accentInk;
      bgColor = palette.accent;
      padX = fontSize * 0.18;
      padTop = fontSize * 0.06;
      padBot = fontSize * 0.08;
      break;
    case 't-mono':
      fontSize = baseFontSize * 0.54;
      font = `400 ${fontSize}px ${PLEX_MONO_STACK}`;
      trackingEm = 0.09;
      displayText = text.toUpperCase();
      color = palette.accent;
      break;
    case 't-drop':
      fontSize = baseFontSize * 1.18;
      font = `600 ${fontSize}px ${FRAUNCES_STACK}`;
      trackingEm = -0.03;
      yOffset = fontSize * 0.06;
      break;
    case 't-strike':
      fontSize = baseFontSize;
      font = `500 ${fontSize}px ${DM_SANS_STACK}`;
      trackingEm = -0.02;
      color = palette.muted;
      isStrike = true;
      break;
  }

  ctx.font = font;
  const trackingPx = trackingEm * fontSize;
  const isRtl = hasRtlChars(displayText);
  const measured = measureTracked(ctx, displayText, trackingPx, !isRtl);
  const boxW = measured.totalW + padX * 2;
  const boxH = fontSize * 1.04 + padTop + padBot;

  return {
    rawText: text,
    displayText,
    start,
    end: Math.max(start + 0.08, end),
    treatment,
    anim,
    font,
    fontSize,
    trackingPx,
    isItalic,
    isBlock,
    isStrike,
    color,
    bgColor,
    padX,
    padTop,
    padBot,
    yOffset,
    measured,
    boxW,
    boxH,
  };
}

interface PositionedWord {
  word: StyledWord;
  x: number; // left edge of box
  centerY: number;
  idx: number;
}

function wrapWordsIntoRows(
  words: StyledWord[],
  maxW: number,
  colGap: number
): Array<{ words: StyledWord[]; width: number; height: number }> {
  const rows: Array<{ words: StyledWord[]; width: number; height: number }> = [];
  let cur: StyledWord[] = [];
  let curW = 0;
  let curH = 0;

  for (const w of words) {
    const needed = cur.length > 0 ? curW + colGap + w.boxW : w.boxW;
    if (cur.length > 0 && needed > maxW) {
      rows.push({ words: cur, width: curW, height: curH });
      cur = [w];
      curW = w.boxW;
      curH = w.boxH;
    } else {
      cur.push(w);
      curW = needed;
      curH = Math.max(curH, w.boxH);
    }
  }
  if (cur.length > 0) rows.push({ words: cur, width: curW, height: curH });
  return rows;
}

function layoutLineComposition(
  words: StyledWord[],
  layout: LayoutKey,
  stageLeft: number,
  stageW: number,
  baseFontSize: number,
  refS: number,
  lineIsRtl: boolean
): { positioned: PositionedWord[]; totalH: number; metaAlign: 'left' | 'center' | 'right' | 'split' } {
  const colGap = baseFontSize * 0.24;
  const rowGap = baseFontSize * 0.1;
  const positioned: PositionedWord[] = [];

  const placeRowWords = (
    rowWords: StyledWord[],
    startX: number,
    rowCenterY: number,
    gap: number,
    baseLogicalIdx: number
  ) => {
    const vis = reorderWordsVisually(rowWords, w => w.displayText, lineIsRtl);
    let x = startX;
    for (const vw of vis) {
      const w = vw.item;
      positioned.push({
        word: w,
        x,
        centerY: rowCenterY + w.yOffset,
        idx: baseLogicalIdx + vw.logicalIndex,
      });
      x += w.boxW + gap;
    }
  };

  if (layout === 'split' && words.length >= 2) {
    const mid = Math.ceil(words.length / 2);
    const groupMaxW = stageW * 0.82;
    const topWords = words.slice(0, mid);
    const botWords = words.slice(mid);
    const topRows = wrapWordsIntoRows(topWords, groupMaxW, colGap);
    const botRows = wrapWordsIntoRows(botWords, groupMaxW, colGap);
    const splitGap = clamp(stageW * 0.045, 28 * refS, 72 * refS);

    let y = 0;
    let logicalOffset = 0;
    for (const r of topRows) {
      const x = lineIsRtl ? stageLeft + stageW - r.width : stageLeft;
      placeRowWords(r.words, x, y + r.height * 0.5, colGap, logicalOffset);
      logicalOffset += r.words.length;
      y += r.height + rowGap;
    }
    y += splitGap;
    for (const r of botRows) {
      const x = lineIsRtl ? stageLeft : stageLeft + stageW - r.width;
      placeRowWords(r.words, x, y + r.height * 0.5, colGap, logicalOffset);
      logicalOffset += r.words.length;
      y += r.height + rowGap;
    }
    return { positioned, totalH: Math.max(0, y - rowGap), metaAlign: 'split' };
  }

  if (layout === 'cascade') {
    const chunkSize = words.length <= 3 ? 1 : 2;
    let y = 0;
    let rowIdx = 0;
    let logicalOffset = 0;
    for (let i = 0; i < words.length; i += chunkSize) {
      const slice = words.slice(i, i + chunkSize);
      const naturalW = slice.reduce((acc, w) => acc + w.boxW, 0) + Math.max(0, slice.length - 1) * colGap;
      const desiredIndent = Math.min(rowIdx * stageW * 0.1, stageW * 0.34);
      const maxIndent = Math.max(0, stageW - naturalW);
      const indent = Math.min(desiredIndent, maxIndent);
      const subRows = wrapWordsIntoRows(slice, Math.max(120, stageW - indent), colGap * 0.92);

      for (const r of subRows) {
        const clampedIndent = Math.min(indent, Math.max(0, stageW - r.width));
        const x = lineIsRtl
          ? stageLeft + stageW - clampedIndent - r.width
          : stageLeft + clampedIndent;
        placeRowWords(r.words, x, y + r.height * 0.5, colGap * 0.92, logicalOffset);
        logicalOffset += r.words.length;
        y += r.height + rowGap * 0.7;
      }
      rowIdx++;
    }
    return {
      positioned,
      totalH: Math.max(0, y - rowGap * 0.7),
      metaAlign: lineIsRtl ? 'right' : 'left',
    };
  }

  if (layout === 'architectural') {
    const maxW = Math.min(960 * Math.max(0.85, refS), stageW * 0.94);
    const rows = wrapWordsIntoRows(words, maxW, colGap * 0.92);
    let y = 0;
    let logicalOffset = 0;
    for (const r of rows) {
      const x = stageLeft + (stageW - r.width) / 2;
      placeRowWords(r.words, x, y + r.height * 0.5, colGap * 0.92, logicalOffset);
      logicalOffset += r.words.length;
      y += r.height + rowGap;
    }
    return { positioned, totalH: Math.max(0, y - rowGap), metaAlign: 'center' };
  }

  // Default: 'poster' (Start-anchored monumental stack: left for LTR, right for RTL)
  const rows = wrapWordsIntoRows(words, stageW * 0.92, colGap);
  let y = 0;
  let logicalOffset = 0;
  for (const r of rows) {
    const x = lineIsRtl ? stageLeft + stageW - r.width : stageLeft;
    placeRowWords(r.words, x, y + r.height * 0.5, colGap, logicalOffset);
    logicalOffset += r.words.length;
    y += r.height + rowGap * 0.85;
  }
  return {
    positioned,
    totalH: Math.max(0, y - rowGap * 0.85),
    metaAlign: lineIsRtl ? 'right' : 'left',
  };
}

// ── Single Word Kinetic Renderer (All 7 Animations + Pending + Exit) ─────────

function drawVersoWord(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pw: PositionedWord,
  originY: number,
  time: number,
  lineStart: number,
  exitAge: number,
  motionSpeed: number,
  palette: ResolvedVersoTheme,
  refS: number
) {
  const w = pw.word;
  const cx = pw.x + w.boxW / 2;
  const cy = originY + pw.centerY;
  const isRtl = hasRtlChars(w.displayText);
  const wordDirRtl = isRtlText(w.displayText);

  // Pending word state before w.start (dimmed 0.2 opacity just like .word.pending)
  const isPending = time < w.start;

  const baseAnimDur = ANIM_BASE_DUR[w.anim] / motionSpeed;
  // Trigger animation cleanly at word start (or tiny stagger if line-interpolated near lineStart)
  const animStart = Math.max(lineStart, w.start);
  const rawU = isPending ? 1 : clamp((time - animStart) / Math.max(0.16, baseAnimDur), 0, 1);

  let alpha = isPending ? 0.2 : 1;
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let blurPx = 0;
  let trackOverride = w.trackingPx;
  let clipCurtain = 0; // 0 = no clip, >0 = fraction hidden from top

  if (!isPending && rawU < 1) {
    switch (w.anim) {
      case 'a-curtain': {
        const p = easeOutQuart(rawU);
        alpha *= 0.15 + 0.85 * p;
        clipCurtain = 1 - p;
        ty = (1 - p) * 18 * refS;
        break;
      }
      case 'a-slot': {
        const p = easeSwiss(rawU);
        alpha *= p;
        ty = (1 - p) * 42 * refS;
        blurPx = (1 - p) * 8 * refS;
        break;
      }
      case 'a-snap': {
        if (rawU < 0.62) {
          const q = easeSpring(rawU / 0.62);
          alpha *= clamp(rawU / 0.35, 0, 1);
          sx = sy = 0.62 + (1.04 - 0.62) * q;
        } else {
          const q = easeSpring((rawU - 0.62) / 0.38);
          sx = sy = 1.04 + (1.0 - 1.04) * q;
        }
        break;
      }
      case 'a-drift': {
        const p = easeSwiss(rawU);
        alpha *= p;
        tx = -(1 - p) * 48 * refS;
        blurPx = (1 - p) * 4 * refS;
        break;
      }
      case 'a-tilt': {
        const p = easeSwiss(rawU);
        alpha *= p;
        const rad = ((-55 * (1 - p)) * Math.PI) / 180;
        sy = Math.max(0.04, Math.cos(rad));
        sx = 1 - Math.abs(Math.sin(rad)) * 0.08;
        ty = (1 - p) * 18 * refS;
        break;
      }
      case 'a-stretch': {
        const p = easeOutQuart(rawU);
        alpha *= p;
        sx = 0.72 + 0.28 * p;
        sy = 1.18 - 0.18 * p;
        trackOverride = (0.12 * (1 - p)) * w.fontSize + w.trackingPx * p;
        break;
      }
      case 'a-focus': {
        const p = easeOutQuart(rawU);
        alpha *= p;
        blurPx = (1 - p) * 12 * refS;
        sx = sy = 1.06 - 0.06 * p;
        break;
      }
    }
  }

  // Exit transition (k-exit: ty -18px, blur 5px, alpha -> 0)
  if (exitAge > 0) {
    const delayed = Math.max(0, exitAge - pw.idx * 0.018);
    const ep = easeExit(clamp(delayed / EXIT_DURATION, 0, 1));
    alpha *= 1 - ep;
    ty -= ep * 18 * refS;
    blurPx = Math.max(blurPx, ep * 5 * refS);
  }

  if (alpha <= 0.008) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx + tx, cy + ty);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);

  if (clipCurtain > 0.005) {
    const topClip = -w.boxH * 0.55 + w.boxH * 1.15 * clipCurtain;
    ctx.beginPath();
    ctx.rect(-w.boxW * 0.65, topClip, w.boxW * 1.45, w.boxH * 1.3);
    ctx.clip();
  }

  const clampedBlur = Math.min(18 * refS, blurPx);
  if (clampedBlur > 0.25) {
    ctx.filter = `blur(${clampedBlur.toFixed(1)}px)`;
  }

  ctx.font = w.font;
  const measured =
    trackOverride === w.trackingPx
      ? w.measured
      : measureTracked(ctx, w.displayText, trackOverride, !isRtl);
  const drawBoxW = measured.totalW + w.padX * 2;

  if (w.isBlock) {
    ctx.fillStyle = w.bgColor;
    roundRectPath(
      ctx,
      -drawBoxW / 2,
      -w.boxH / 2,
      drawBoxW,
      w.boxH,
      Math.max(2, w.fontSize * 0.08)
    );
    ctx.fill();
  }

  ctx.fillStyle = w.color;
  setCanvasDirection(ctx, wordDirRtl);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawTrackedLeft(ctx, measured.parts, measured.widths, -measured.totalW / 2, 0, trackOverride);

  if (w.isStrike) {
    ctx.fillStyle = palette.accent;
    const thick = Math.max(1.5, w.fontSize * 0.06);
    ctx.fillRect(-measured.totalW / 2, -thick / 2, measured.totalW, thick);
  }

  ctx.filter = 'none';
  ctx.restore();
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderVersoFrame(rc: SpecialPresetRenderContext) {
  const {
    ctx,
    width: W,
    height: H,
    time,
    duration,
    lyrics,
    metadata,
    renderConfig,
    coverImg,
    coverImgWidth,
    coverImgHeight,
    coverCacheKey,
    liveBars,
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const vCfg = getVersoConfig(renderConfig);
  const palette = resolveVersoTheme(vCfg, renderConfig, coverImg, coverCacheKey);
  const fontScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const refS = Math.min(W, H) / 720;
  const energy = sampleVersoEnergy(liveBars);

  ctx.save();

  // 1. Matte Stage Background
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
        palette.isLight ? 1.06 : 0.34,
        palette.isLight ? 0.85 : 1.05,
        palette.isLight ? 0.25 : 0.42
      );
      ctx.fillStyle = hexToRgba(palette.bg, palette.isLight ? 0.48 : 0.58);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Pure 2D Minimal Matte Audio Visualizer
  if (vCfg.vizOn) {
    drawVersoVisualizer(ctx, W, H, time, vCfg, palette, liveBars, energy, refS);
  }

  // 3. Extract Adapted Lines (zero demo text!)
  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
  const mainLines: AdaptedSpecialLine[] =
    renderConfig.showLyrics ?? true
      ? adapted.filter(l => !(l.isBg && bgVocalMode === 'always-hide') && l.words.length > 0)
      : [];

  // Find active line index
  let activeIdx = -1;
  if (mainLines.length > 0 && time >= mainLines[0].start) {
    let lo = 0;
    let hi = mainLines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (mainLines[mid].start <= time) lo = mid;
      else hi = mid - 1;
    }
    activeIdx = lo;
  }

  // 4. Subtle Bass-Reactive Breathing Composition Frame
  const bassScale = 1 + energy.bass * 0.032 * clamp(vCfg.reactivity, 0, 2);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(bassScale, bassScale);
  ctx.translate(-W / 2, -H / 2);

  if (activeIdx >= 0) {
    const line = mainLines[activeIdx];
    const nextLine = activeIdx + 1 < mainLines.length ? mainLines[activeIdx + 1] : null;

    // Exit animation right before next line OR after long gap
    let exitAge = 0;
    let hideAfterGap = false;
    if (nextLine) {
      const gap = nextLine.start - line.end;
      if (gap > LONG_GAP_THRESHOLD && time > line.end + 0.4) {
        exitAge = time - (line.end + 0.4);
        if (exitAge > EXIT_DURATION + line.words.length * 0.018 + 0.08) hideAfterGap = true;
      } else if (time > nextLine.start - EXIT_DURATION * 0.65) {
        exitAge = time - (nextLine.start - EXIT_DURATION * 0.65);
      }
    } else if (time > line.end + 0.6) {
      exitAge = time - (line.end + 0.6);
      if (exitAge > EXIT_DURATION + line.words.length * 0.018 + 0.08) hideAfterGap = true;
    }

    if (!hideAfterGap) {
      const padX = Math.max(24, W * 0.07);
      const stageW = Math.min(1400 * Math.max(0.9, refS), W - padX * 2);
      const centeredLeft = (W - stageW) / 2;
      const layout = chooseLayoutForLine(activeIdx, vCfg.layoutMode, vCfg.seed | 0);
      const maxStageH = H * 0.68;

      let baseFontSize = clamp(W * 0.056, 32 * refS, 92 * refS) * fontScale;
      const lineIsRtl = isRtlText(line.text);
      const rawWords = line.words
        .map(w => ({ text: w.text.replace(/\s+/g, ' ').trim(), start: w.start, end: w.end }))
        .filter(w => w.text.length > 0);

      let styledWords = rawWords.map((w, wi) =>
        buildStyledWord(ctx, w.text, w.start, w.end, activeIdx, wi, baseFontSize, vCfg, palette)
      );
      let comp = layoutLineComposition(
        styledWords,
        layout,
        centeredLeft,
        stageW,
        baseFontSize,
        refS,
        lineIsRtl
      );

      // Fit composition cleanly within vertical bounds (and longest word horizontally)
      for (let attempt = 0; attempt < 5; attempt++) {
        const widest = styledWords.reduce((m, sw) => Math.max(m, sw.boxW), 0);
        const hRatio = comp.totalH > maxStageH ? maxStageH / comp.totalH : 1;
        const wRatio = widest > stageW * 0.94 ? (stageW * 0.94) / widest : 1;
        const shrink = Math.min(hRatio, wRatio);
        if (shrink >= 0.99 || baseFontSize <= 18) break;
        baseFontSize = Math.max(18, baseFontSize * shrink * 0.94);
        styledWords = rawWords.map((w, wi) =>
          buildStyledWord(ctx, w.text, w.start, w.end, activeIdx, wi, baseFontSize, vCfg, palette)
        );
        comp = layoutLineComposition(
          styledWords,
          layout,
          centeredLeft,
          stageW,
          baseFontSize,
          refS,
          lineIsRtl
        );
      }

      const metaH = vCfg.showLineMeta ? 28 * refS : 0;
      const hasBgLine =
        vCfg.showBgVocals && bgVocalMode !== 'always-hide' && line.bgLines && line.bgLines.length > 0;
      const bgText = hasBgLine
        ? line.bgLines
            .map(b => b.text.trim())
            .filter(Boolean)
            .join(' · ')
        : '';
      const bgH = bgText ? Math.max(22 * refS, clamp(W * 0.018, 14 * refS, 24 * refS) + 22 * refS) : 0;
      const blockTotalH = metaH + comp.totalH + bgH;
      const originTop = (H - blockTotalH) / 2;
      const wordsOriginY = originTop + metaH;

      // 4a. Subtle Line Index Meta (01 / 08  —  POSTER)
      if (vCfg.showLineMeta) {
        const metaAlpha = exitAge > 0 ? clamp(1 - exitAge / EXIT_DURATION, 0, 1) : 1;
        const metaFs = Math.max(9, Math.round(11 * refS));
        const pad2 = (n: number) => String(n).padStart(2, '0');
        const idxText = `${pad2(activeIdx + 1)} / ${pad2(mainLines.length)}`;
        const layoutText = LAYOUT_LABELS[layout];
        const metaY = originTop + metaFs * 0.5;
        const ruleW = 28 * refS;

        ctx.save();
        ctx.globalAlpha = metaAlpha;
        ctx.font = `500 ${metaFs}px ${PLEX_MONO_STACK}`;
        ctx.textBaseline = 'middle';

        const idxW = ctx.measureText(idxText).width;
        const layW = ctx.measureText(layoutText).width;

        if (comp.metaAlign === 'split') {
          ctx.fillStyle = palette.muted;
          ctx.textAlign = 'left';
          ctx.fillText(idxText, centeredLeft, metaY);
          ctx.fillStyle = palette.hairline;
          ctx.fillRect(centeredLeft + idxW + 12 * refS, metaY, ruleW, Math.max(1, refS));

          ctx.fillStyle = hexToRgba(palette.accent, 0.85);
          ctx.textAlign = 'right';
          ctx.fillText(layoutText, centeredLeft + stageW, metaY);
        } else {
          const totalMetaW = idxW + 12 * refS + ruleW + 12 * refS + layW;
          const startX =
            comp.metaAlign === 'center'
              ? W / 2 - totalMetaW / 2
              : comp.metaAlign === 'right'
              ? layout === 'cascade'
                ? centeredLeft + stageW * 0.96 - totalMetaW
                : centeredLeft + stageW - totalMetaW
              : layout === 'cascade'
              ? centeredLeft + stageW * 0.04
              : centeredLeft;
          ctx.fillStyle = palette.muted;
          ctx.textAlign = 'left';
          ctx.fillText(idxText, startX, metaY);
          ctx.fillStyle = palette.hairline;
          ctx.fillRect(startX + idxW + 12 * refS, metaY, ruleW, Math.max(1, refS));
          ctx.fillStyle = hexToRgba(palette.accent, 0.85);
          ctx.fillText(layoutText, startX + idxW + 12 * refS + ruleW + 12 * refS, metaY);
        }
        ctx.restore();
      }

      // 4b. Asymmetric Kinetic Words
      const motionSpeed = clamp(vCfg.motionSpeed, 0.5, 2.0);
      for (const pw of comp.positioned) {
        drawVersoWord(
          ctx,
          pw,
          wordsOriginY,
          time,
          line.start,
          exitAge,
          motionSpeed,
          palette,
          refS
        );
      }

      // 4c. Whisper-Quiet Background Vocal Line (ttm:role="x-bg")
      if (bgText) {
        const bgFs = clamp(W * 0.018, 13 * refS, 24 * refS);
        const firstBgStart = line.bgLines[0]?.start ?? line.start;
        const bgFadeIn = easeOutQuart(clamp((time - (firstBgStart - 0.15)) / 0.45, 0, 1));
        const bgExit = exitAge > 0 ? clamp(1 - exitAge / EXIT_DURATION, 0, 1) : 1;
        const bgVis = bgFadeIn * bgExit;
        if (bgVis > 0.01) {
          const bgY = wordsOriginY + comp.totalH + 26 * refS + (1 - bgFadeIn) * 8 * refS;
          ctx.save();
          ctx.globalAlpha = 0.72 * bgVis;
          ctx.font = `italic 300 ${bgFs}px ${FRAUNCES_STACK}`;
          ctx.fillStyle = palette.muted;
          ctx.textBaseline = 'middle';
          if (layout === 'split') {
            ctx.textAlign = 'right';
            drawEllipsisText(ctx, bgText, centeredLeft + stageW, bgY, stageW * 0.85);
          } else if (layout === 'cascade') {
            ctx.textAlign = 'right';
            drawEllipsisText(ctx, bgText, centeredLeft + stageW * 0.94, bgY, stageW * 0.82);
          } else if (layout === 'architectural') {
            ctx.textAlign = 'center';
            drawEllipsisText(ctx, bgText, W / 2, bgY, stageW * 0.88);
          } else {
            ctx.textAlign = 'left';
            drawEllipsisText(ctx, bgText, centeredLeft + 4 * refS, bgY, stageW * 0.88);
          }
          ctx.restore();
        }
      }
    }
  }

  ctx.restore(); // end bass-breathing composition frame

  // 5. Minimal Editorial Corner HUD (zero demo text — real metadata / clock only)
  if (vCfg.showHud) {
    const padX = Math.max(20, 32 * refS);
    const topY = Math.max(18, 30 * refS);
    const botY = H - Math.max(18, 28 * refS);
    const monoFs = Math.max(9, Math.round(11 * refS));
    const showTitle = (renderConfig.showTitle ?? true) && Boolean(metadata.title?.trim());
    const showArtist = (renderConfig.showArtist ?? true) && Boolean(metadata.artist?.trim());

    if (showTitle) {
      const sq = Math.max(4, Math.round(6 * refS));
      ctx.save();
      ctx.fillStyle = palette.accent;
      ctx.fillRect(padX, topY - sq / 2, sq, sq);
      ctx.font = `700 ${Math.max(10, Math.round(13 * refS))}px ${SYNE_STACK}`;
      ctx.fillStyle = palette.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const label = showArtist
        ? `${metadata.title.trim().toUpperCase()} — ${metadata.artist.trim()}`
        : metadata.title.trim().toUpperCase();
      drawEllipsisText(ctx, label, padX + sq + 10 * refS, topY, W - padX * 2 - sq - 14 * refS);
      ctx.restore();
    }

    // Razor-thin bottom progress line + minimal timestamp
    if (duration > 0) {
      const progress = clamp(time / duration, 0, 1);
      ctx.save();
      ctx.fillStyle = palette.hairline;
      ctx.fillRect(0, H - Math.max(1.5, 2 * refS), W, Math.max(1.5, 2 * refS));
      ctx.fillStyle = palette.accent;
      ctx.fillRect(0, H - Math.max(1.5, 2 * refS), W * progress, Math.max(1.5, 2 * refS));

      ctx.font = `400 ${monoFs}px ${PLEX_MONO_STACK}`;
      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`,
        padX,
        botY
      );
      ctx.restore();
    }
  }

  // 6. Procedural Film Grain Overlay
  if (vCfg.filmGrain && !hasCustomBackdropDrawn) {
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

const VersoSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const vCfg: VersoSpecialConfig = {
    ...DEFAULT_VERSO_CONFIG,
    ...(sp.verso || {}),
  };

  const updateVerso = (patch: Partial<VersoSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        verso: {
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
          <Type size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Verso Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Asymmetric editorial line compositions &amp; matte audio visualizers
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
            title="Kinetic entrances look smoothest at 60 FPS"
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
              { id: 'dark', label: 'Charcoal' },
              { id: 'light', label: 'Warm Paper' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: VersoStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerso({ stageTheme: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-all ${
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

      {/* Layout Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Layout Mode</span>
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'poster', label: 'Poster' },
              { id: 'split', label: 'Split' },
              { id: 'cascade', label: 'Casc.' },
              { id: 'architectural', label: 'Block' },
            ] as ReadonlyArray<{ id: VersoLayoutMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerso({ layoutMode: opt.id })}
              className={`py-1.5 px-1 rounded-lg border text-[10px] font-medium transition-all ${
                vCfg.layoutMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas Visualizer Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
          Canvas Visualizer Mode
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'threads', label: 'Horizon Threads' },
              { id: 'compass', label: 'Radial Compass' },
              { id: 'curtain', label: 'Tonal Curtain' },
              { id: 'pulse', label: 'Silent Pulse' },
            ] as ReadonlyArray<{ id: VersoCanvasMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVerso({ canvasMode: opt.id })}
              className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all ${
                vCfg.canvasMode === opt.id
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
              { id: 'bone', label: 'Bone', bg: vCfg.stageTheme === 'light' ? '#111111' : '#f2f2f0' },
              { id: 'vermilion', label: 'Verm.', bg: '#ff4d2e' },
              { id: 'brass', label: 'Brass', bg: '#d4af7a' },
              { id: 'sage', label: 'Sage', bg: '#8fa89b' },
              {
                id: 'shared',
                label: 'Theme',
                bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50% 100%)',
              },
            ] as ReadonlyArray<{ id: VersoAccentId; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateVerso({ accentId: sw.id })}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                vCfg.accentId === sw.id
                  ? 'border-purple-400 bg-purple-600/20'
                  : 'border-white/10 bg-zinc-800/40 hover:border-white/25'
              }`}
            >
              <span
                className="w-full h-4 rounded-sm border border-white/10 block"
                style={{ background: sw.bg }}
              />
              <span className="text-[9px] text-zinc-300 font-mono leading-none">{sw.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Motion Speed & Reactivity */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Motion Speed
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {vCfg.motionSpeed.toFixed(1)}×
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Verso Motion Speed"
              min={0.5}
              max={2.0}
              step={0.1}
              value={vCfg.motionSpeed}
              onChange={e => updateVerso({ motionSpeed: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Audio Reactivity
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {vCfg.reactivity === 0 ? '0.0× (Off)' : `${vCfg.reactivity.toFixed(1)}×`}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Verso Audio Reactivity"
              min={0}
              max={2.0}
              step={0.1}
              value={vCfg.reactivity}
              onChange={e => updateVerso({ reactivity: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>
      </div>

      {/* Styles & Layouts Seed */}
      <SpecialSeedControl
        label="Styles & Layouts Seed"
        seed={vCfg.seed}
        defaultSeed={DEFAULT_VERSO_CONFIG.seed}
        onChange={seed => updateVerso({ seed })}
      />

      {/* Feature Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Random Word Styles"
          description="Mix 8 editorial type treatments per word"
          checked={vCfg.randomStyles}
          onChange={val => updateVerso({ randomStyles: val })}
        />
        <SpecialToggleRow
          label="Random Animations"
          description="Mix 7 kinetic entrance animations per word"
          checked={vCfg.randomAnims}
          onChange={val => updateVerso({ randomAnims: val })}
        />
        <SpecialToggleRow
          label="Canvas Visualizer"
          description="Show subtle matte audio-reactive background graphics"
          checked={vCfg.vizOn}
          onChange={val => updateVerso({ vizOn: val })}
        />
        <SpecialToggleRow
          label="Line Index Counter"
          description="Show 01 / NN counter and active layout tag"
          checked={vCfg.showLineMeta}
          onChange={val => updateVerso({ showLineMeta: val })}
        />
        <SpecialToggleRow
          label="Background Vocals"
          description="Show italic whisper lines below main lyrics"
          checked={vCfg.showBgVocals}
          onChange={val => updateVerso({ showBgVocals: val })}
        />
        <SpecialToggleRow
          label="Film Grain"
          description="Subtle procedural monochrome print grain"
          checked={vCfg.filmGrain}
          onChange={val => updateVerso({ filmGrain: val })}
        />
        <SpecialToggleRow
          label="Editorial Corner HUD"
          description="Show track title, bottom progress bar & timestamp"
          checked={vCfg.showHud}
          onChange={val => updateVerso({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album art behind the matte stage"
          checked={vCfg.coverBackdrop}
          onChange={val => updateVerso({ coverBackdrop: val })}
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

export const versoPreset: SpecialPresetDefinition = {
  id: 'special_verso',
  label: 'Verso ✨',
  shortLabel: 'Verso',
  description:
    'Asymmetric editorial line compositions with 8 word treatments, 7 kinetic entrances, and 4 matte audio visualizers.',
  recommendedFps: 60,
  bitrateMultiplier: 1.4,
  renderFrame: renderVersoFrame,
  SettingsPanel: VersoSettingsPanel,
  preloadAssets: async () => {
    await ensureVersoFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.verso && typeof rawSpecialPresets.verso === 'object'
        ? rawSpecialPresets.verso
        : {};
    const validThemes: readonly VersoStageTheme[] = ['dark', 'light', 'shared'];
    const validLayouts: readonly VersoLayoutMode[] = [
      'auto',
      'poster',
      'split',
      'cascade',
      'architectural',
    ];
    const validCanvas: readonly VersoCanvasMode[] = ['threads', 'compass', 'curtain', 'pulse'];
    const validAccents: readonly VersoAccentId[] = ['bone', 'vermilion', 'brass', 'sage', 'shared'];

    const speedNum = Number(src.motionSpeed);
    const reactNum = Number(src.reactivity);
    const seedNum = Number(src.seed);

    return {
      verso: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_VERSO_CONFIG.stageTheme,
        layoutMode: validLayouts.includes(src.layoutMode)
          ? src.layoutMode
          : DEFAULT_VERSO_CONFIG.layoutMode,
        canvasMode: validCanvas.includes(src.canvasMode)
          ? src.canvasMode
          : DEFAULT_VERSO_CONFIG.canvasMode,
        accentId: validAccents.includes(src.accentId)
          ? src.accentId
          : DEFAULT_VERSO_CONFIG.accentId,
        randomStyles:
          src.randomStyles !== undefined
            ? Boolean(src.randomStyles)
            : DEFAULT_VERSO_CONFIG.randomStyles,
        randomAnims:
          src.randomAnims !== undefined
            ? Boolean(src.randomAnims)
            : DEFAULT_VERSO_CONFIG.randomAnims,
        vizOn: src.vizOn !== undefined ? Boolean(src.vizOn) : DEFAULT_VERSO_CONFIG.vizOn,
        filmGrain:
          src.filmGrain !== undefined ? Boolean(src.filmGrain) : DEFAULT_VERSO_CONFIG.filmGrain,
        showLineMeta:
          src.showLineMeta !== undefined
            ? Boolean(src.showLineMeta)
            : DEFAULT_VERSO_CONFIG.showLineMeta,
        showBgVocals:
          src.showBgVocals !== undefined
            ? Boolean(src.showBgVocals)
            : DEFAULT_VERSO_CONFIG.showBgVocals,
        showHud: src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_VERSO_CONFIG.showHud,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_VERSO_CONFIG.coverBackdrop,
        motionSpeed: clamp(
          Number.isFinite(speedNum)
            ? Math.round(speedNum * 10) / 10
            : DEFAULT_VERSO_CONFIG.motionSpeed,
          0.5,
          2.0
        ),
        reactivity: clamp(
          Number.isFinite(reactNum)
            ? Math.round(reactNum * 10) / 10
            : DEFAULT_VERSO_CONFIG.reactivity,
          0,
          2.0
        ),
        seed: sanitizeSpecialSeed(seedNum, DEFAULT_VERSO_CONFIG.seed),
      } satisfies VersoSpecialConfig,
    };
  },
};
