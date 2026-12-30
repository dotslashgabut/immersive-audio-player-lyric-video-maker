import React from 'react';
import { Activity } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawBlurBackdrop,
  drawEllipsisText,
  ensureRtlFontFallback,
  formatClipTime,
  getCommonConfig,
  hexToRgba,
  isRtlText,
  reorderWordsVisually,
  resolveThemeAndAccent,
  resolveActiveSpecialLineIndex,
  roundRectPath,
  sanitizeSpecialSeed,
  setCanvasDirection,
} from './shared';
import {
  SPECIAL_SLIDER_CLASS,
  SpecialSeedControl,
  SpecialSharedSettings,
  SpecialToggleRow,
} from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_KINETIC_STAGE_CONFIG,
  type KineticStageAccent,
  type KineticStageSpecialConfig,
  type KineticStageTheme,
  type KineticStageVizMode,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

// ── Constants & Design Tokens (KINETIC Minimalist Editorial) ─────────────────

const WORD_STYLES = [
  'clean-sans',
  'italic-serif',
  'outline',
  'solid-pill',
  'mono-caps',
  'light-editorial',
  'chroma-split',
  'gradient-sweep',
] as const;

const WORD_STYLE_LABELS: Record<(typeof WORD_STYLES)[number], string> = {
  'clean-sans': 'Clean Sans',
  'italic-serif': 'Italic Serif',
  outline: 'Outline',
  'solid-pill': 'Solid Pill',
  'mono-caps': 'Mono Caps',
  'light-editorial': 'Light Thin',
  'chroma-split': 'Chroma Split',
  'gradient-sweep': 'Gradient',
};

const WORD_ANIMS = [
  'rise-blur',
  'drop-tilt',
  'pop-scale',
  'slide-side',
  'mask-reveal',
  'flip-y',
] as const;

const WORD_ANIM_LABELS: Record<(typeof WORD_ANIMS)[number], string> = {
  'rise-blur': 'Rise Blur',
  'drop-tilt': 'Drop Tilt',
  'pop-scale': 'Pop Scale',
  'slide-side': 'Slide Side',
  'mask-reveal': 'Mask Wipe',
  'flip-y': 'Flip Y',
};

const INTER_STACK = `'Inter', 'Space Grotesk', 'Noto Sans Arabic', 'Open Sans', system-ui, sans-serif`;
const SERIF_STACK = `'Instrument Serif', 'Playfair Display', Georgia, 'Noto Sans Arabic', 'Open Sans', serif`;
const MONO_STACK = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

// ── Local Bundled Font Loader (Offline-First, CDN Fallback If Missing) ──────

let kineticStageFontsPromise: Promise<void> | null = null;

function ensureKineticStageFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (kineticStageFontsPromise) return kineticStageFontsPromise;

  kineticStageFontsPromise = (async () => {
    try {
      const loadLocal = async (): Promise<boolean> => {
        if (!document.fonts?.load) return true;
        if (document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise<void>(resolve => setTimeout(resolve, 400)),
          ]);
        }
        const faces = await Promise.race([
          document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          new Promise<FontFace[]>(resolve => setTimeout(() => resolve([]), 1500)),
        ]);
        return faces.length > 0 && faces.every(f => f.status === 'loaded');
      };

      if (await loadLocal()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (!document.getElementById('kinetic-stage-fonts')) {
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
        link.id = 'kinetic-stage-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap';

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
          document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          new Promise<void>(resolve => setTimeout(resolve, 1500)),
        ]);
      }
    } catch {
      // Fallback gracefully to bundled Playfair Display / Inter / JetBrains Mono
    }
  })();

  return kineticStageFontsPromise;
}

// ── Deterministic Hash, Easing & Procedural Grain ────────────────────────────

function hash01(a: number, b: number, c: number): number {
  let h =
    (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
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

const easeEditorial = (x: number) => cubicBezier(0.16, 1, 0.3, 1, x);
const easeSpring = (x: number) => cubicBezier(0.34, 1.56, 0.64, 1, x);
const easeMask = (x: number) => cubicBezier(0.22, 1, 0.36, 1, x);
const easeExit = (x: number) => cubicBezier(0.4, 0, 1, 1, x);

let grainTile: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement | null {
  if (grainTile) return grainTile;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 140;
  c.height = 140;
  const gx = c.getContext('2d');
  if (!gx) return null;
  const img = gx.createImageData(140, 140);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(hash01(i, 41, 17) * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  gx.putImageData(img, 0, 0);
  grainTile = c;
  return c;
}

// ── Theme & Config Resolution ────────────────────────────────────────────────

interface ResolvedKineticTheme {
  isLight: boolean;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentInk: string;
  grainOpacity: number;
  vignetteColor: string;
}

function resolveKineticTheme(
  kCfg: KineticStageSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedKineticTheme {
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);

  const isLight =
    kCfg.stageTheme === 'light' ? true : kCfg.stageTheme === 'dark' ? false : Boolean(theme.light);

  let accent = '#c8ff54';
  switch (kCfg.accentId) {
    case 'white':
      accent = isLight ? '#0b0b0c' : '#f4f4f6';
      break;
    case 'ember':
      accent = '#ff6b35';
      break;
    case 'cyan':
      accent = '#56e3ff';
      break;
    case 'shared':
      accent = sharedAccent;
      break;
    case 'lime':
    default:
      accent = isLight ? '#84cc16' : '#c8ff54';
      break;
  }

  const accentInk =
    kCfg.accentId === 'white' && isLight ? '#f4f4f6' : '#0b0b0c';

  if (kCfg.stageTheme === 'shared') {
    return {
      isLight,
      bg: theme.bgTop,
      text: theme.titleColor,
      muted: theme.artistColor,
      accent,
      accentInk,
      grainOpacity: isLight ? 0.028 : 0.04,
      vignetteColor: theme.vignette || 'rgba(11,11,12,0.62)',
    };
  }

  if (isLight) {
    return {
      isLight: true,
      bg: '#f4f4f2',
      text: '#0b0b0c',
      muted: '#66666d',
      accent,
      accentInk,
      grainOpacity: 0.028,
      vignetteColor: 'rgba(235,235,232,0.65)',
    };
  }

  return {
    isLight: false,
    bg: '#0b0b0c',
    text: '#f4f4f6',
    muted: '#8a8a93',
    accent,
    accentInk,
    grainOpacity: 0.04,
    vignetteColor: 'rgba(11,11,12,0.65)',
  };
}

function getKineticStageConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): KineticStageSpecialConfig {
  const raw = rcConfig?.specialPresets?.kineticStage;
  if (!raw) return DEFAULT_KINETIC_STAGE_CONFIG;
  return { ...DEFAULT_KINETIC_STAGE_CONFIG, ...raw };
}

// ── 4 Architectural Canvas Visualizers ───────────────────────────────────────

function drawSignalBars(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedKineticTheme,
  barsData: Float32Array | null,
  intensity: number,
  time: number
) {
  const bars = Math.min(64, Math.floor(W / 16));
  const totalW = W * 0.86;
  const startX = (W - totalW) / 2;
  const step = totalW / bars;
  const baseY = H - H * 0.1;
  const maxH = H * 0.26 * intensity;
  const neutral = theme.isLight ? 'rgba(11,11,12,0.12)' : 'rgba(255,255,255,0.14)';

  for (let i = 0; i < bars; i++) {
    const mirrored = Math.abs(i - bars / 2) / (bars / 2);
    let raw = 0.06 + 0.04 * Math.sin(time * 2.5 + i * 0.3);
    if (barsData && barsData.length > 0) {
      const binIdx = Math.min(barsData.length - 1, Math.floor(mirrored * (barsData.length - 1)));
      raw = barsData[binIdx];
    }
    const bh = Math.max(3, raw * maxH * (1 - mirrored * 0.35));
    const x = startX + i * step;
    ctx.fillStyle = raw > 0.52 ? hexToRgba(theme.accent, 0.62) : neutral;
    ctx.fillRect(x, baseY - bh, Math.max(2, W / 640), bh);
  }
}

function drawAcousticGrid(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedKineticTheme,
  bass: number,
  intensity: number,
  time: number
) {
  const cell = Math.max(46, Math.min(W, H) * 0.068);
  const cols = Math.floor(W / cell);
  const rows = Math.floor(H / cell);
  const gapX = W / (cols + 1);
  const gapY = H / (rows + 1);
  const cx = W / 2;
  const cy = H / 2;
  const phase = time * 0.9;
  const boost = bass * intensity;

  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const px = c * gapX;
      const py = r * gapY;
      const dist = Math.hypot(px - cx, py - cy);
      const wave = Math.sin(dist * 0.015 - phase * 2.8) * 0.5 + 0.5;
      const radius = (1 + wave * boost * 3.8) * (Math.min(W, H) / 900);
      const alpha = 0.06 + wave * boost * 0.34;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0.8, radius), 0, Math.PI * 2);
      ctx.fillStyle =
        wave > 0.78 && boost > 0.2
          ? hexToRgba(theme.accent, alpha)
          : theme.isLight
            ? `rgba(11,11,12,${alpha})`
            : `rgba(255,255,255,${alpha})`;
      ctx.fill();
    }
  }
}

function drawPulseRings(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedKineticTheme,
  bass: number,
  mid: number,
  intensity: number,
  time: number
) {
  const cx = W / 2;
  const cy = H / 2;
  const minDim = Math.min(W, H);
  const neutral = theme.isLight ? 'rgba(11,11,12,0.09)' : 'rgba(255,255,255,0.09)';
  const phase = time * 0.85;

  for (let i = 0; i < 6; i++) {
    const baseR = minDim * (0.16 + i * 0.075);
    const pulse = (i % 2 === 0 ? bass : mid) * (minDim * 0.045) * intensity;
    const r = baseR + pulse;
    const startA = phase * (i % 2 === 0 ? 0.35 : -0.25) + i * 0.8;
    const span = Math.PI * (0.6 + (i % 3) * 0.35);

    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + span);
    ctx.strokeStyle =
      i === 1 || i === 4 ? hexToRgba(theme.accent, 0.28 + bass * 0.42) : neutral;
    ctx.lineWidth = Math.max(1, minDim / 720);
    ctx.stroke();
  }
}

function drawWaveformLine(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedKineticTheme,
  barsData: Float32Array | null,
  overall: number,
  intensity: number,
  time: number
) {
  const cy = H / 2;
  const amp = H * 0.14 * intensity;

  ctx.beginPath();
  ctx.strokeStyle = theme.isLight ? 'rgba(11,11,12,0.06)' : 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  ctx.moveTo(0, cy);
  ctx.lineTo(W, cy);
  ctx.stroke();

  const samples = 96;
  ctx.beginPath();
  ctx.strokeStyle = hexToRgba(theme.accent, 0.38 + overall * 0.45);
  ctx.lineWidth = Math.max(1.5, Math.min(W, H) / 600);
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    const x = u * W;
    const env = Math.sin(u * Math.PI);
    let ampSample = 0.08 * Math.sin(u * 18 + time * 4);
    if (barsData && barsData.length > 0) {
      const bIdx = Math.min(barsData.length - 1, Math.floor(Math.abs(u - 0.5) * 2 * (barsData.length - 1)));
      ampSample = barsData[bIdx] * Math.sin(u * 30 - time * 8);
    }
    const y = cy + ampSample * amp * env;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderKineticStageFrame(rc: SpecialPresetRenderContext) {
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
    staticPeaks,
    hasCustomBackdropDrawn,
  } = rc;

  const kCfg = getKineticStageConfig(renderConfig);
  const common = getCommonConfig(renderConfig);
  const theme = resolveKineticTheme(kCfg, renderConfig, coverImg, coverCacheKey);
  const seed = sanitizeSpecialSeed(kCfg.seed, DEFAULT_KINETIC_STAGE_CONFIG.seed);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.6, 1.5);
  const speed = clamp(kCfg.wordSpeed, 0.5, 2.0);
  const wordDur = 0.58 / speed;

  // Audio energy bands
  const barsSrc = liveBars && liveBars.length > 0 ? liveBars : null;
  let bass = 0;
  let mid = 0;
  let overall = 0;
  if (barsSrc) {
    const n = barsSrc.length;
    const bEnd = Math.max(1, Math.floor(n * 0.18));
    const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.55));
    for (let i = 0; i < bEnd; i++) bass += barsSrc[i];
    for (let i = bEnd; i < mEnd; i++) mid += barsSrc[i];
    bass = clamp(bass / bEnd, 0, 1);
    mid = clamp(mid / (mEnd - bEnd), 0, 1);
    overall = clamp(bass * 0.55 + mid * 0.45, 0, 1);
  } else if (staticPeaks && staticPeaks.length > 0 && duration > 0) {
    const pIdx = Math.floor(clamp(time / duration, 0, 0.999) * staticPeaks.length);
    const pk = staticPeaks[pIdx] * 0.55;
    bass = pk;
    mid = pk * 0.8;
    overall = pk * 0.9;
  } else {
    bass = 0.12 + 0.08 * Math.sin(time * 3.1);
    mid = 0.1 + 0.06 * Math.sin(time * 2.3 + 1);
    overall = 0.11;
  }

  ctx.save();

  // 1. Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);
    if (kCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        common.bgBlur,
        theme.isLight ? 1.1 : 0.36,
        1.1,
        theme.isLight ? 0.22 : 0.4
      );
      ctx.fillStyle = hexToRgba(theme.bg, theme.isLight ? 0.68 : 0.56);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Canvas Architectural Visualizer
  if (kCfg.vizMode !== 'off') {
    const vizBars = barsSrc || staticPeaks;
    if (kCfg.vizMode === 'bars') drawSignalBars(ctx, W, H, theme, vizBars, kCfg.intensity, time);
    else if (kCfg.vizMode === 'grid') drawAcousticGrid(ctx, W, H, theme, bass, kCfg.intensity, time);
    else if (kCfg.vizMode === 'rings') drawPulseRings(ctx, W, H, theme, bass, mid, kCfg.intensity, time);
    else if (kCfg.vizMode === 'wave') drawWaveformLine(ctx, W, H, theme, vizBars, overall, kCfg.intensity, time);
  }

  // 3. Vignette
  if (kCfg.vignette && !hasCustomBackdropDrawn) {
    const vg = ctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.22,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.72
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, theme.vignetteColor);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  // 4. Minimalist Corner HUD
  const padX = Math.max(22, W * 0.04);
  if (kCfg.showHud) {
    const topY = Math.max(24, H * 0.048);
    const hudFs = Math.max(10, Math.round(Math.min(W, H) * 0.017));

    ctx.save();
    ctx.beginPath();
    ctx.arc(padX + 4, topY, Math.max(3, hudFs * 0.28), 0, Math.PI * 2);
    ctx.fillStyle = theme.accent;
    ctx.fill();

    ctx.font = `800 ${hudFs}px ${INTER_STACK}`;
    ctx.fillStyle = theme.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const titleLabel = (metadata.title || 'KINETIC').toUpperCase();
    drawEllipsisText(ctx, titleLabel, padX + hudFs * 1.15, topY + 0.5, W * 0.55);

    ctx.font = `500 ${hudFs}px ${MONO_STACK}`;
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'right';
    const timeStr =
      duration > 0
        ? `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`
        : formatClipTime(time);
    ctx.fillText(timeStr, W - padX, topY + 0.5);
    ctx.restore();
  }

  // 5. Kinetic Typography Lyrics
  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase || 'none');
  const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
  const displayBgVocals = kCfg.showBgVocals && bgVocalMode !== 'always-hide';
  const mainLines = adapted.filter(l => !(l.isBg && bgVocalMode === 'always-hide'));

  // Prioritize main lyrics over standalone bg vocals & immediately switch to next overlapping line.
  // When displaying attached background vocals, include composite bgLines bounds so they stay visible until the next line.
  const resolvedLine = resolveActiveSpecialLineIndex(mainLines, time, {
    useWordBounds: !displayBgVocals,
  });
  let activeIdx = resolvedLine.activeIdx;
  let lStart = resolvedLine.bounds?.start ?? 0;
  let lEnd = resolvedLine.effectiveEnd;

  // Keep active line's background vocal visible right up until the next main line starts
  if (activeIdx < 0 && displayBgVocals && resolvedLine.lastLineIdx >= 0) {
    const prev = mainLines[resolvedLine.lastLineIdx];
    if (prev && prev.bgLines.length > 0) {
      let nextMainStart = Infinity;
      for (let i = resolvedLine.lastLineIdx + 1; i < mainLines.length; i++) {
        if (!mainLines[i].isBg) {
          nextMainStart = mainLines[i].start;
          break;
        }
      }
      if (time >= prev.start && time < nextMainStart && nextMainStart - prev.end <= 3.0) {
        activeIdx = resolvedLine.lastLineIdx;
        lStart = prev.start;
        lEnd = nextMainStart;
      } else if (nextMainStart === Infinity && time <= prev.end + 1.5) {
        activeIdx = resolvedLine.lastLineIdx;
        lStart = prev.start;
        lEnd = prev.end + 1.5;
      }
    }
  }

  if (activeIdx >= 0 && mainLines[activeIdx]) {
    const line = mainLines[activeIdx];
    const lineWords = line.words.filter(w => w.text.trim().length > 0);
    // Anchor word entrance animation start to the main lyric's first word (not a leading bgLine)
    const wordAnimStart = lineWords[0]?.start ?? lStart;
    const fadeOutDur = Math.min(0.28, Math.max(0.08, (lEnd - lStart) * 0.3));
    const exitStart = lEnd - fadeOutDur;
    const exitP = time > exitStart ? clamp((time - exitStart) / Math.max(0.05, fadeOutDur), 0, 1) : 0;
    const exitE = easeExit(exitP);

    const baseFs = clamp(Math.min(W * 0.064, H * 0.098), 28, 98) * textScale;
    const maxLineW = Math.min(W * 0.84, 1180 * (W / 1280));
    const appOverride =
      common.fontPreset === 'app' && (customFontName || renderConfig.fontFamily)
        ? ensureRtlFontFallback(
            renderConfig.fontFamily === 'CustomFont'
              ? `'CustomFont', sans-serif`
              : renderConfig.fontFamily,
            true,
            true
          )
        : null;

    const styledWords = lineWords.map((w, wi) => {
      const rawTxt = w.text.replace(/\s+/g, ' ').trim();
      const styleIdx = kCfg.randomStyles
        ? Math.floor(hash01(activeIdx * 29 + wi, seed, 11) * WORD_STYLES.length)
        : clamp(kCfg.styleIndex, 0, WORD_STYLES.length - 1);
      const animIdx = kCfg.randomAnims
        ? Math.floor(hash01(activeIdx * 37 + wi, seed, 19) * WORD_ANIMS.length)
        : clamp(kCfg.animIndex, 0, WORD_ANIMS.length - 1);
      const styleName = WORD_STYLES[styleIdx];
      const animName = WORD_ANIMS[animIdx];

      let fs = baseFs;
      let txt = rawTxt;
      let fontCss = `900 ${fs.toFixed(1)}px ${appOverride || INTER_STACK}`;
      let padXWord = 0;

      if (styleName === 'italic-serif') {
        fs = baseFs * 1.12;
        fontCss = `italic 400 ${fs.toFixed(1)}px ${appOverride || SERIF_STACK}`;
      } else if (styleName === 'outline') {
        fontCss = `800 ${fs.toFixed(1)}px ${appOverride || INTER_STACK}`;
      } else if (styleName === 'solid-pill') {
        fs = baseFs * 0.88;
        fontCss = `800 ${fs.toFixed(1)}px ${appOverride || INTER_STACK}`;
        padXWord = fs * 0.22;
      } else if (styleName === 'mono-caps') {
        fs = baseFs * 0.64;
        txt = rawTxt.toUpperCase();
        fontCss = `500 ${fs.toFixed(1)}px ${appOverride || MONO_STACK}`;
      } else if (styleName === 'light-editorial') {
        fontCss = `200 ${fs.toFixed(1)}px ${appOverride || INTER_STACK}`;
      }

      ctx.font = fontCss;
      const wText = ctx.measureText(txt).width;
      return {
        txt,
        start: w.start,
        wi,
        styleName,
        animName,
        fs,
        fontCss,
        wText,
        padXWord,
        totalW: wText + padXWord * 2,
      };
    });

    const wordGap = baseFs * 0.25;
    const rowGap = baseFs * 0.18;
    const rows: typeof styledWords[] = [];
    let curRow: typeof styledWords = [];
    let curW = 0;

    for (const sw of styledWords) {
      if (curRow.length > 0 && curW + wordGap + sw.totalW > maxLineW) {
        rows.push(curRow);
        curRow = [sw];
        curW = sw.totalW;
      } else {
        curW += (curRow.length > 0 ? wordGap : 0) + sw.totalW;
        curRow.push(sw);
      }
    }
    if (curRow.length > 0) rows.push(curRow);

    const rowStep = baseFs * 1.1;
    const totalH = rows.length * rowStep + Math.max(0, rows.length - 1) * rowGap;
    const hasBg = displayBgVocals && line.bgLines && line.bgLines.length > 0;
    const centerY = H * (hasBg ? 0.46 : 0.49);
    const maxAvailH = H * 0.64;
    const fitK = Math.min(1, maxAvailH / Math.max(1, totalH));

    ctx.save();
    ctx.translate(W / 2, centerY);
    ctx.scale(fitK, fitK);
    ctx.translate(-W / 2, -centerY);

    const lineIsRtl = isRtlText(line.text);
    let y = centerY - totalH / 2 + rowStep / 2;
    for (const row of rows) {
      const rw =
        row.reduce((acc, sw) => acc + sw.totalW, 0) + Math.max(0, row.length - 1) * wordGap;
      let x = (W - rw) / 2;
      const visRow = reorderWordsVisually(row, sw => sw.txt, lineIsRtl);

      for (const { item: sw, isRtl: wordIsRtl } of visRow) {
        const enterDelay = (sw.wi * 0.065) / speed;
        const enterStart = wordAnimStart + enterDelay;
        const pEnter = clamp((time - enterStart) / wordDur, 0, 1);
        const isPending = time < sw.start;

        let tx = 0;
        let ty = 0;
        let scX = 1;
        let scY = 1;
        let rot = 0;
        let skewX = 0;
        let blurPx = 0;
        let alpha = isPending ? 0.22 : 1;
        let clipTopFrac = 0;

        if (pEnter <= 0) {
          alpha = 0;
        } else if (pEnter < 1) {
          const eEd = easeEditorial(pEnter);
          const q = 1 - eEd;
          alpha *= clamp(pEnter * 2.4, 0, 1);

          switch (sw.animName) {
            case 'rise-blur':
              ty = q * 38;
              scX = scY = 0.94 + 0.06 * eEd;
              blurPx = q * 10;
              break;
            case 'drop-tilt':
              ty = -q * 46;
              rot = ((-7 * Math.PI) / 180) * q;
              scX = scY = 0.96 + 0.04 * eEd;
              break;
            case 'pop-scale': {
              const eSp = easeSpring(pEnter);
              scX = scY = 0.55 + 0.45 * eSp;
              break;
            }
            case 'slide-side':
              tx = (wordIsRtl ? 1 : -1) * q * 44;
              skewX = (wordIsRtl ? -1 : 1) * q * 0.14;
              blurPx = q * 6;
              break;
            case 'mask-reveal': {
              const eMk = easeMask(pEnter);
              clipTopFrac = 1 - eMk;
              ty = (1 - eMk) * 16;
              break;
            }
            case 'flip-y':
              scX = Math.max(0.05, Math.cos((1 - eEd) * (Math.PI * 0.43)));
              break;
          }
        }

        if (exitP > 0) {
          ty -= exitE * 26;
          scX *= 1 - exitE * 0.04;
          scY *= 1 - exitE * 0.04;
          blurPx += exitE * 6;
          alpha *= 1 - exitE;
        }

        if (alpha > 0.01) {
          const cx = x + sw.totalW / 2;
          ctx.save();
          ctx.globalAlpha = clamp(alpha, 0, 1);
          ctx.translate(cx + tx, y + ty);
          if (rot !== 0) ctx.rotate(rot);
          if (skewX !== 0) ctx.transform(1, 0, skewX, 1, 0, 0);
          ctx.scale(scX, scY);
          if (blurPx > 0.4) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;

          if (clipTopFrac > 0.005) {
            const boxH = sw.fs * 1.45;
            const yTop = -boxH / 2 + boxH * clipTopFrac;
            ctx.beginPath();
            ctx.rect(-sw.totalW * 0.7, yTop, sw.totalW * 1.4, boxH * (1 - clipTopFrac));
            ctx.clip();
          }

          ctx.font = sw.fontCss;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          setCanvasDirection(ctx, wordIsRtl);

          switch (sw.styleName) {
            case 'solid-pill': {
              const bh = sw.fs * 1.08;
              roundRectPath(ctx, -sw.totalW / 2, -bh / 2, sw.totalW, bh, sw.fs * 0.14);
              ctx.fillStyle = theme.accent;
              ctx.fill();
              ctx.fillStyle = theme.accentInk;
              ctx.fillText(sw.txt, 0, 0);
              break;
            }
            case 'outline':
              ctx.strokeStyle = theme.text;
              ctx.lineWidth = Math.max(1.2, sw.fs * 0.025);
              ctx.strokeText(sw.txt, 0, 0);
              break;
            case 'mono-caps':
              ctx.fillStyle = theme.accent;
              ctx.fillText(sw.txt, 0, 0);
              break;
            case 'chroma-split': {
              const off = sw.fs * 0.035;
              ctx.fillStyle = 'rgba(255,72,108,0.72)';
              ctx.fillText(sw.txt, off, 0);
              ctx.fillStyle = 'rgba(64,214,255,0.72)';
              ctx.fillText(sw.txt, -off, 0);
              ctx.fillStyle = theme.text;
              ctx.fillText(sw.txt, 0, 0);
              break;
            }
            case 'gradient-sweep': {
              const grad = ctx.createLinearGradient(-sw.wText / 2, -sw.fs * 0.4, sw.wText / 2, sw.fs * 0.4);
              grad.addColorStop(0.15, theme.text);
              grad.addColorStop(0.55, theme.accent);
              grad.addColorStop(0.95, theme.muted);
              ctx.fillStyle = grad;
              ctx.fillText(sw.txt, 0, 0);
              break;
            }
            default:
              ctx.fillStyle = theme.text;
              ctx.fillText(sw.txt, 0, 0);
              break;
          }

          ctx.restore();
        }
        x += sw.totalW + wordGap;
      }
      y += rowStep + rowGap;
    }

    ctx.restore();

    // Background Vocal Subtitle Tier
    if (hasBg) {
      const bgText = line.bgLines
        .map(b => b.text.trim())
        .filter(Boolean)
        .join(' · ');
      if (bgText) {
        const bgFs = clamp(Math.min(W, H) * 0.028, 14, 28) * textScale;
        ctx.save();
        ctx.globalAlpha = 0.82 * (1 - exitE);
        ctx.font = `italic 400 ${bgFs.toFixed(1)}px ${SERIF_STACK}`;
        ctx.fillStyle = theme.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawEllipsisText(ctx, bgText, W / 2, centerY + (totalH * fitK) / 2 + bgFs * 1.45, W * 0.82);
        ctx.restore();
      }
    }
  }

  // 6. Film Grain Overlay
  if (kCfg.filmGrain && !hasCustomBackdropDrawn) {
    const tile = getGrainTile();
    if (tile) {
      const pat = ctx.createPattern(tile, 'repeat');
      if (pat) {
        ctx.save();
        ctx.globalAlpha = theme.grainOpacity;
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const KineticStageSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const kCfg: KineticStageSpecialConfig = {
    ...DEFAULT_KINETIC_STAGE_CONFIG,
    ...(sp.kineticStage || {}),
  };

  const updateKinetic = (patch: Partial<KineticStageSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        kineticStage: {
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
          <Activity size={14} className="text-lime-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Kinetic Stage Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Minimalist editorial typography with 4 architectural visualizers
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
          >
            Set 60 FPS
          </button>
        )}
      </div>

      {/* Stage Theme */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Stage Theme</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          {(
            [
              { id: 'dark', label: 'Charcoal' },
              { id: 'light', label: 'Paper' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: KineticStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetic({ stageTheme: opt.id })}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all ${
                kCfg.stageTheme === opt.id
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visualizer Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
          2D Canvas Visualizer
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'bars', label: 'Signal Bars' },
              { id: 'grid', label: 'Acoustic Grid' },
              { id: 'rings', label: 'Pulse Rings' },
              { id: 'wave', label: 'Waveform' },
              { id: 'off', label: 'Off' },
            ] as ReadonlyArray<{ id: KineticStageVizMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateKinetic({ vizMode: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                opt.id === 'off' ? 'col-span-2' : ''
              } ${
                kCfg.vizMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Accent Swatches */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Accent Color</span>
        <div className="grid grid-cols-5 gap-1.5">
          {(
            [
              { id: 'lime', label: 'Lime', bg: '#c8ff54' },
              { id: 'white', label: 'White', bg: kCfg.stageTheme === 'light' ? '#0b0b0c' : '#f4f4f6' },
              { id: 'ember', label: 'Ember', bg: '#ff6b35' },
              { id: 'cyan', label: 'Cyan', bg: '#56e3ff' },
              { id: 'shared', label: 'Theme', bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50%)' },
            ] as ReadonlyArray<{ id: KineticStageAccent; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateKinetic({ accentId: sw.id })}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                kCfg.accentId === sw.id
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

      {/* Locked Style / Anim selectors when Random is disabled */}
      {!kCfg.randomStyles && (
        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Fixed Word Style</span>
          <div className="grid grid-cols-2 gap-1">
            {WORD_STYLES.map((st, idx) => (
              <button
                key={st}
                type="button"
                onClick={() => updateKinetic({ styleIndex: idx })}
                className={`py-1.5 px-2 rounded-md border text-[10px] font-medium transition-all ${
                  kCfg.styleIndex === idx
                    ? 'bg-purple-600/60 border-purple-400 text-white'
                    : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {WORD_STYLE_LABELS[st]}
              </button>
            ))}
          </div>
        </div>
      )}

      {!kCfg.randomAnims && (
        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Fixed Animation</span>
          <div className="grid grid-cols-3 gap-1">
            {WORD_ANIMS.map((an, idx) => (
              <button
                key={an}
                type="button"
                onClick={() => updateKinetic({ animIndex: idx })}
                className={`py-1.5 px-2 rounded-md border text-[10px] font-medium transition-all ${
                  kCfg.animIndex === idx
                    ? 'bg-purple-600/60 border-purple-400 text-white'
                    : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {WORD_ANIM_LABELS[an]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sliders */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Visualizer Intensity
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {kCfg.intensity === 0 ? '0.0× (Off)' : `${kCfg.intensity.toFixed(1)}×`}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Kinetic Stage Visualizer Intensity"
              min={0}
              max={2.2}
              step={0.1}
              value={kCfg.intensity}
              onChange={e => updateKinetic({ intensity: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Word Animation Speed
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {kCfg.wordSpeed.toFixed(1)}×
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Kinetic Stage Word Animation Speed"
              min={0.5}
              max={2.0}
              step={0.1}
              value={kCfg.wordSpeed}
              onChange={e => updateKinetic({ wordSpeed: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>
      </div>

      {/* Seed Control */}
      <SpecialSeedControl
        label="Typography & Motion Seed"
        seed={kCfg.seed}
        defaultSeed={DEFAULT_KINETIC_STAGE_CONFIG.seed}
        onChange={seed => updateKinetic({ seed })}
      />

      {/* Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Random Word Styles"
          description="Mix 8 editorial type treatments per word"
          checked={kCfg.randomStyles}
          onChange={val => updateKinetic({ randomStyles: val })}
        />
        <SpecialToggleRow
          label="Random Animations"
          description="Mix 6 kinetic entrances per word"
          checked={kCfg.randomAnims}
          onChange={val => updateKinetic({ randomAnims: val })}
        />
        <SpecialToggleRow
          label="Background Vocals"
          description="Show italic serif whisper line below main lyrics"
          checked={kCfg.showBgVocals}
          onChange={val => updateKinetic({ showBgVocals: val })}
        />
        <SpecialToggleRow
          label="Film Grain"
          description="Subtle procedural monochrome print texture"
          checked={kCfg.filmGrain}
          onChange={val => updateKinetic({ filmGrain: val })}
        />
        <SpecialToggleRow
          label="Radial Vignette"
          description="Soft edge darkening for center typography focus"
          checked={kCfg.vignette}
          onChange={val => updateKinetic({ vignette: val })}
        />
        <SpecialToggleRow
          label="Corner Track HUD"
          description="Show accent dot, track title & elapsed time"
          checked={kCfg.showHud}
          onChange={val => updateKinetic({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album art behind the editorial stage"
          checked={kCfg.coverBackdrop}
          onChange={val => updateKinetic({ coverBackdrop: val })}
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

export const kineticStagePreset: SpecialPresetDefinition = {
  id: 'special_kinetic_stage',
  label: 'Kinetic Stage ✨',
  shortLabel: 'Kinetic Stage',
  description:
    'Minimalist dark/paper editorial visualizer with 8 word styles, 6 animations, and 4 architectural canvas visualizers.',
  recommendedFps: 60,
  bitrateMultiplier: 1.4,
  renderFrame: renderKineticStageFrame,
  SettingsPanel: KineticStageSettingsPanel,
  preloadAssets: async () => {
    await ensureKineticStageFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.kineticStage && typeof rawSpecialPresets.kineticStage === 'object'
        ? rawSpecialPresets.kineticStage
        : {};
    const validThemes: readonly KineticStageTheme[] = ['dark', 'light', 'shared'];
    const validViz: readonly KineticStageVizMode[] = ['bars', 'grid', 'rings', 'wave', 'off'];
    const validAccents: readonly KineticStageAccent[] = ['lime', 'white', 'ember', 'cyan', 'shared'];
    const intNum = Number(src.intensity);
    const spdNum = Number(src.wordSpeed);
    const stIdx = Number(src.styleIndex);
    const anIdx = Number(src.animIndex);

    return {
      kineticStage: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_KINETIC_STAGE_CONFIG.stageTheme,
        vizMode: validViz.includes(src.vizMode)
          ? src.vizMode
          : DEFAULT_KINETIC_STAGE_CONFIG.vizMode,
        accentId: validAccents.includes(src.accentId)
          ? src.accentId
          : DEFAULT_KINETIC_STAGE_CONFIG.accentId,
        randomStyles:
          src.randomStyles !== undefined
            ? Boolean(src.randomStyles)
            : DEFAULT_KINETIC_STAGE_CONFIG.randomStyles,
        randomAnims:
          src.randomAnims !== undefined
            ? Boolean(src.randomAnims)
            : DEFAULT_KINETIC_STAGE_CONFIG.randomAnims,
        styleIndex: clamp(Number.isFinite(stIdx) ? Math.round(stIdx) : 0, 0, WORD_STYLES.length - 1),
        animIndex: clamp(Number.isFinite(anIdx) ? Math.round(anIdx) : 0, 0, WORD_ANIMS.length - 1),
        intensity: clamp(
          Number.isFinite(intNum)
            ? Math.round(intNum * 10) / 10
            : DEFAULT_KINETIC_STAGE_CONFIG.intensity,
          0,
          2.2
        ),
        wordSpeed: clamp(
          Number.isFinite(spdNum)
            ? Math.round(spdNum * 10) / 10
            : DEFAULT_KINETIC_STAGE_CONFIG.wordSpeed,
          0.5,
          2.0
        ),
        showBgVocals:
          src.showBgVocals !== undefined
            ? Boolean(src.showBgVocals)
            : DEFAULT_KINETIC_STAGE_CONFIG.showBgVocals,
        filmGrain:
          src.filmGrain !== undefined
            ? Boolean(src.filmGrain)
            : DEFAULT_KINETIC_STAGE_CONFIG.filmGrain,
        vignette:
          src.vignette !== undefined
            ? Boolean(src.vignette)
            : DEFAULT_KINETIC_STAGE_CONFIG.vignette,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_KINETIC_STAGE_CONFIG.showHud,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_KINETIC_STAGE_CONFIG.coverBackdrop,
        seed: sanitizeSpecialSeed(src.seed, DEFAULT_KINETIC_STAGE_CONFIG.seed),
      } satisfies KineticStageSpecialConfig,
    };
  },
};
