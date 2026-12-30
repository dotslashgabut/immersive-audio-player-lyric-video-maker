import React from 'react';
import { Sliders } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawBlurBackdrop,
  drawEllipsisText,
  ensureRtlFontFallback,
  formatClipTime,
  getCommonConfig,
  hasRtlChars,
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
  DEFAULT_VECTOR_STAGE_CONFIG,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
  type VectorStageAccent,
  type VectorStageBackdrop,
  type VectorStageScene,
  type VectorStageSpecialConfig,
  type VectorStageTheme,
} from './types';

// ── Constants & Design Tokens (VECTOR Procedural Motion Stage) ───────────────

type SceneKey = Exclude<VectorStageScene, 'auto'>;

const SCENE_LIST: readonly SceneKey[] = [
  'slit',
  'spring',
  'ribbon',
  'poster',
  'elastic',
  'orbital',
  'glyphs',
];

const SCENE_LABELS: Record<VectorStageScene, string> = {
  auto: 'AUTO-CYCLE',
  slit: 'SLIT-SCAN APERTURE',
  spring: 'SPRING PHYSICS',
  ribbon: 'KINETIC RIBBON',
  poster: 'BRUTALIST SPLIT-AXIS',
  elastic: 'ELASTIC TRACKING',
  orbital: 'ORBITAL 3D PLANE',
  glyphs: 'MICRO-GLYPHS',
};

const GLYPH_POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/#*+-_';

const INTER_STACK = `'Inter', 'Space Grotesk', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const SERIF_STACK = `'Instrument Serif', 'Playfair Display', Georgia, 'Noto Sans Arabic', 'Open Sans', serif`;
const SYNE_STACK = `'Syne', 'Space Grotesk', 'Archivo Black', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const GROTESK_STACK = `'Space Grotesk', 'Inter', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const MONO_STACK = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

const FONT_CLASSES = ['inter', 'serif', 'syne', 'grotesk', 'mono'] as const;

// ── Local Bundled Font Loader (Offline-First, CDN Fallback If Missing) ──────

let vectorFontsPromise: Promise<void> | null = null;

function ensureVectorFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (vectorFontsPromise) return vectorFontsPromise;

  vectorFontsPromise = (async () => {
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
            document.fonts.load('800 64px "Syne"', 'AaBbZz'),
            document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          ]),
          new Promise<PromiseSettledResult<FontFace[]>[]>(resolve =>
            setTimeout(() => resolve([]), 1600)
          ),
        ]);
        return (
          results.length === 2 &&
          results.every(r => r.status === 'fulfilled' && r.value.length > 0 && r.value.every(f => f.status === 'loaded'))
        );
      };

      if (await loadTargets()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (!document.getElementById('vector-stage-fonts')) {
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
        link.id = 'vector-stage-fonts';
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
            document.fonts.load('800 64px "Syne"', 'AaBbZz'),
            document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1600)),
        ]);
      }
    } catch {
      // Fallback silently to bundled Space Grotesk / Playfair Display / Inter
    }
  })();

  return vectorFontsPromise;
}

// ── Deterministic Hash, Analytical Damped Spring & Grain Tile ────────────────

function hash01(a: number, b: number, c: number): number {
  let h =
    (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/** Closed-form underdamped spring response from 1 → 0 (100% deterministic for scrubbing & export!) */
function dampedSpringOffset(t: number, stiffnessMult: number): number {
  if (t <= 0) return 1;
  const omega = 13.4 * Math.sqrt(clamp(stiffnessMult, 0.4, 2.2));
  const zeta = 0.52;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  return Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
}

let grainTile: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement | null {
  if (grainTile) return grainTile;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const gx = c.getContext('2d');
  if (!gx) return null;
  const img = gx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(hash01(i, 59, 23) * 255);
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

interface ResolvedVectorTheme {
  isLight: boolean;
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentInk: string;
  line: string;
  grainOpacity: number;
}

function resolveVectorTheme(
  vCfg: VectorStageSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedVectorTheme {
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
  const isLight =
    vCfg.stageTheme === 'light' ? true : vCfg.stageTheme === 'dark' ? false : Boolean(theme.light);

  let accent = '#c8ff54';
  switch (vCfg.accentId) {
    case 'orange':
      accent = '#ff5722';
      break;
    case 'paper':
      accent = isLight ? '#0e0e0e' : '#f2f2f0';
      break;
    case 'amber':
      accent = '#f5b700';
      break;
    case 'shared':
      accent = sharedAccent;
      break;
    case 'lime':
    default:
      accent = isLight ? '#84cc16' : '#c8ff54';
      break;
  }

  const accentInk = vCfg.accentId === 'paper' && isLight ? '#f2f2f0' : '#0c0c0c';

  if (vCfg.stageTheme === 'shared') {
    return {
      isLight,
      bg: theme.bgTop,
      text: theme.titleColor,
      muted: theme.artistColor,
      accent,
      accentInk,
      line: isLight ? 'rgba(14,14,14,0.08)' : 'rgba(255,255,255,0.075)',
      grainOpacity: isLight ? 0.025 : 0.035,
    };
  }

  if (isLight) {
    return {
      isLight: true,
      bg: '#f3f3f1',
      text: '#0e0e0e',
      muted: '#6e6e6e',
      accent,
      accentInk,
      line: 'rgba(14,14,14,0.07)',
      grainOpacity: 0.025,
    };
  }

  return {
    isLight: false,
    bg: '#0c0c0c',
    text: '#f2f2f0',
    muted: '#858585',
    accent,
    accentInk,
    line: 'rgba(255,255,255,0.068)',
    grainOpacity: 0.035,
  };
}

function getVectorStageConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): VectorStageSpecialConfig {
  const raw = rcConfig?.specialPresets?.vectorStage;
  if (!raw) return DEFAULT_VECTOR_STAGE_CONFIG;
  return { ...DEFAULT_VECTOR_STAGE_CONFIG, ...raw };
}

function getWordFontSpec(
  cls: (typeof FONT_CLASSES)[number],
  baseFs: number,
  appOverride: string | null,
  rawText: string
): { css: string; fs: number; text: string; isMono: boolean } {
  if (appOverride) {
    return { css: `800 ${baseFs.toFixed(1)}px ${appOverride}`, fs: baseFs, text: rawText, isMono: false };
  }
  switch (cls) {
    case 'serif': {
      const fs = baseFs * 1.14;
      return { css: `italic 400 ${fs.toFixed(1)}px ${SERIF_STACK}`, fs, text: rawText, isMono: false };
    }
    case 'syne':
      return {
        css: `800 ${baseFs.toFixed(1)}px ${SYNE_STACK}`,
        fs: baseFs,
        text: rawText.toUpperCase(),
        isMono: false,
      };
    case 'grotesk':
      return { css: `700 ${baseFs.toFixed(1)}px ${GROTESK_STACK}`, fs: baseFs, text: rawText, isMono: false };
    case 'mono': {
      const fs = baseFs * 0.68;
      return {
        css: `500 ${fs.toFixed(1)}px ${MONO_STACK}`,
        fs,
        text: rawText.toUpperCase(),
        isMono: true,
      };
    }
    default:
      return { css: `900 ${baseFs.toFixed(1)}px ${INTER_STACK}`, fs: baseFs, text: rawText, isMono: false };
  }
}

// ── 4 Architectural Canvas Backdrops ─────────────────────────────────────────

function drawVectorGuides(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedVectorTheme,
  bass: number,
  kick: number,
  reactivity: number
) {
  const kickBoost = kick * reactivity;
  const x1 = W / 3;
  const x2 = (W * 2) / 3;
  const y1 = H / 3;
  const y2 = (H * 2) / 3;

  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, 0);
  ctx.lineTo(x1, H);
  ctx.moveTo(x2, 0);
  ctx.lineTo(x2, H);
  ctx.moveTo(0, y1);
  ctx.lineTo(W, y1);
  ctx.moveTo(0, y2);
  ctx.lineTo(W, y2);
  ctx.stroke();

  const arm = (8 + kickBoost * 16) * (Math.min(W, H) / 800);
  ctx.strokeStyle = kickBoost > 0.16 ? hexToRgba(theme.accent, 0.35 + kickBoost * 0.4) : theme.line;
  const crossPts: ReadonlyArray<readonly [number, number]> = [
    [x1, y1],
    [x2, y1],
    [x1, y2],
    [x2, y2],
    [W / 2, H / 2],
  ];
  for (const [px, py] of crossPts) {
    ctx.beginPath();
    ctx.moveTo(px - arm, py);
    ctx.lineTo(px + arm, py);
    ctx.moveTo(px, py - arm);
    ctx.lineTo(px, py + arm);
    ctx.stroke();
  }

  // Edge ruler ticks
  ctx.fillStyle = theme.isLight ? 'rgba(14,14,14,0.16)' : 'rgba(255,255,255,0.16)';
  const stepX = Math.max(36, W / 28);
  for (let x = stepX; x < W - stepX; x += stepX) {
    const isMajor = Math.round(x / stepX) % 4 === 0;
    const h = (isMajor ? 10 : 4) + kickBoost * 6;
    ctx.fillRect(x, 0, 1, h);
    ctx.fillRect(x, H - h, 1, h);
  }

  // Center frame rectangle
  const padX = W * 0.08 - kickBoost * 10;
  const padY = H * 0.12 - kickBoost * 8;
  ctx.strokeStyle = theme.line;
  ctx.strokeRect(padX, padY, W - padX * 2, H - padY * 2);

  // Coordinate readout
  const stampFs = Math.max(9, Math.round(Math.min(W, H) * 0.014));
  ctx.font = `400 ${stampFs}px ${MONO_STACK}`;
  ctx.fillStyle = theme.isLight ? 'rgba(14,14,14,0.28)' : 'rgba(255,255,255,0.24)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    `X:${Math.round(W)}  Y:${Math.round(H)}  IMP:${Math.round(bass * 100)}`,
    Math.max(20, W * 0.02),
    H - Math.max(18, H * 0.03)
  );
}

function drawContourOscilloscope(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedVectorTheme,
  barsData: Float32Array | null,
  overall: number,
  bass: number,
  reactivity: number,
  time: number
) {
  const cy = H / 2;
  const amp = H * 0.18 * reactivity;
  const samples = 96;

  for (let layer = 0; layer < 3; layer++) {
    const sign = layer === 1 ? -1 : 1;
    const sc = layer === 2 ? 0.48 : 1;
    ctx.beginPath();
    ctx.strokeStyle =
      layer === 0
        ? hexToRgba(theme.accent, 0.35 + overall * 0.4)
        : theme.isLight
          ? `rgba(14,14,14,${layer === 1 ? 0.12 : 0.2})`
          : `rgba(255,255,255,${layer === 1 ? 0.12 : 0.22})`;
    ctx.lineWidth = layer === 0 ? 1.5 + bass * 1.5 : 1;

    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      const x = u * W;
      const env = Math.sin(u * Math.PI);
      let v = 0.08 * Math.sin(u * 20 + time * 4 + layer);
      if (barsData && barsData.length > 0) {
        const bIdx = Math.min(barsData.length - 1, Math.floor(Math.abs(u - 0.5) * 2 * (barsData.length - 1)));
        v = barsData[bIdx] * Math.sin(u * 32 - time * 8 + layer * 0.9);
      }
      const y = cy + v * amp * env * sign * sc;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function drawFrequencySlices(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedVectorTheme,
  barsData: Float32Array | null,
  reactivity: number,
  time: number
) {
  const count = 64;
  const span = W * 0.88;
  const startX = (W - span) / 2;
  const step = span / count;
  const baseY = H - H * 0.1;
  const maxH = H * 0.34 * reactivity;
  const baseColor = theme.isLight ? 'rgba(14,14,14,0.15)' : 'rgba(255,255,255,0.16)';

  for (let i = 0; i < count; i++) {
    let raw = 0.08 + 0.08 * Math.abs(Math.sin(time * 2.5 + i * 0.25));
    if (barsData && barsData.length > 0) {
      const idx = Math.min(barsData.length - 1, Math.floor((i / count) * barsData.length));
      raw = barsData[idx];
    }
    const bh = Math.max(2, raw * maxH);
    const capH = bh + 6 + 10 * (0.5 + 0.5 * Math.sin(time * 3 + i * 0.4));
    const x = startX + i * step;

    ctx.fillStyle = raw > 0.6 ? hexToRgba(theme.accent, 0.72) : baseColor;
    ctx.fillRect(x, baseY - bh, 1.5, bh);

    ctx.fillStyle = hexToRgba(theme.accent, 0.55);
    ctx.fillRect(x - 1, baseY - capH, 3.5, 1.5);
  }
}

function drawTypographicEcho(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  theme: ResolvedVectorTheme,
  word: string,
  bass: number,
  reactivity: number,
  time: number
) {
  const labelWord = (word || 'VECTOR').toUpperCase();
  const fs = Math.min(W * 0.28, H * 0.42, 340);
  ctx.save();
  ctx.font = `800 ${fs.toFixed(1)}px ${SYNE_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  setCanvasDirection(ctx, isRtlText(labelWord));
  ctx.fillStyle = theme.isLight
    ? `rgba(14,14,14,${0.035 + bass * 0.05 * reactivity})`
    : `rgba(255,255,255,${0.03 + bass * 0.05 * reactivity})`;

  const unitText = `${labelWord}   ·   `;
  const unitW = Math.max(W * 0.4, ctx.measureText(unitText).width);
  const shift = -((time * (48 + bass * 42 * reactivity)) % unitW);
  for (let x = shift; x < W + unitW; x += unitW) {
    ctx.fillText(unitText, x, H / 2);
  }
  ctx.restore();
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderVectorStageFrame(rc: SpecialPresetRenderContext) {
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

  const vCfg = getVectorStageConfig(renderConfig);
  const common = getCommonConfig(renderConfig);
  const theme = resolveVectorTheme(vCfg, renderConfig, coverImg, coverCacheKey);
  const seed = sanitizeSpecialSeed(vCfg.seed, DEFAULT_VECTOR_STAGE_CONFIG.seed);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.6, 1.5);
  const speed = clamp(vCfg.speed, 0.5, 2.0);
  const react = clamp(vCfg.reactivity, 0, 2.4);

  // Audio energy
  const barsSrc = liveBars && liveBars.length > 0 ? liveBars : null;
  let bass = 0;
  let mid = 0;
  let treble = 0;
  if (barsSrc) {
    const n = barsSrc.length;
    const bEnd = Math.max(1, Math.floor(n * 0.16));
    const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.52));
    for (let i = 0; i < bEnd; i++) bass += barsSrc[i];
    for (let i = bEnd; i < mEnd; i++) mid += barsSrc[i];
    for (let i = mEnd; i < n; i++) treble += barsSrc[i];
    bass = clamp(bass / bEnd, 0, 1);
    mid = clamp(mid / (mEnd - bEnd), 0, 1);
    treble = clamp(treble / Math.max(1, n - mEnd), 0, 1);
  } else if (staticPeaks && staticPeaks.length > 0 && duration > 0) {
    const pIdx = Math.floor(clamp(time / duration, 0, 0.999) * staticPeaks.length);
    const pk = staticPeaks[pIdx] * 0.6;
    bass = pk;
    mid = pk * 0.78;
    treble = pk * 0.65;
  } else {
    bass = Math.pow(1 - ((time * 2) % 1), 3) * 0.35;
    mid = 0.15 + 0.1 * Math.sin(time * 2.7);
    treble = 0.1 + 0.08 * Math.sin(time * 5.2);
  }
  const overall = bass * 0.5 + mid * 0.35 + treble * 0.15;
  const kick = Math.max(0, (bass - 0.38) * 1.6);

  // Active lyric cue: prioritize main lyrics & immediately switch to next overlapping line.
  // When displaying attached background vocals, keep them visible until the next line starts.
  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase || 'none');
  const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
  const displayBgVocals = vCfg.showBgVocals && bgVocalMode !== 'always-hide';
  const mainLines = adapted.filter(l => !(l.isBg && bgVocalMode === 'always-hide'));
  const resolvedLine = resolveActiveSpecialLineIndex(mainLines, time, {
    useWordBounds: !displayBgVocals,
  });
  let activeIdx = resolvedLine.activeIdx;
  let cueStart = resolvedLine.bounds ? resolvedLine.bounds.start : 0;
  let cueEnd = resolvedLine.bounds ? resolvedLine.effectiveEnd : 0;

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
        cueStart = prev.start;
        cueEnd = nextMainStart;
      } else if (nextMainStart === Infinity && time <= prev.end + 1.5) {
        activeIdx = resolvedLine.lastLineIdx;
        cueStart = prev.start;
        cueEnd = prev.end + 1.5;
      }
    }
  }

  const cue = activeIdx >= 0 ? mainLines[activeIdx] : null;
  if (cue && !resolvedLine.bounds && cueEnd <= cueStart) {
    cueStart = cue.start;
    cueEnd = cue.end;
  }
  const mainCueStart = cue?.words[0]?.start ?? cueStart;
  const lineWords = cue ? cue.words.map(w => w.text.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const frac = cue ? clamp((time - mainCueStart) / Math.max(0.1, cueEnd - mainCueStart), 0, 0.999) : 0;
  const activeWordIdx = lineWords.length > 0 ? Math.floor(frac * lineWords.length) : 0;
  const activeWord = lineWords[activeWordIdx] || metadata.title || 'VECTOR';

  // Determine choreography engine
  const sceneKey: SceneKey =
    vCfg.sceneMode === 'auto'
      ? activeIdx >= 0
        ? SCENE_LIST[Math.floor((activeIdx + Math.floor(hash01(activeIdx, seed, 3) * 7)) % SCENE_LIST.length)]
        : 'slit'
      : vCfg.sceneMode;

  ctx.save();

  // 1. Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);
    if (vCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        common.bgBlur,
        theme.isLight ? 1.1 : 0.34,
        1.1,
        theme.isLight ? 0.2 : 0.36
      );
      ctx.fillStyle = hexToRgba(theme.bg, theme.isLight ? 0.68 : 0.56);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Canvas Architectural Backdrop
  if (vCfg.backdropMode !== 'off') {
    const vizBars = barsSrc || staticPeaks;
    if (vCfg.backdropMode === 'guides') {
      drawVectorGuides(ctx, W, H, theme, bass, kick, react);
    } else if (vCfg.backdropMode === 'contour') {
      drawContourOscilloscope(ctx, W, H, theme, vizBars, overall, bass, react, time);
    } else if (vCfg.backdropMode === 'slices') {
      drawFrequencySlices(ctx, W, H, theme, vizBars, react, time);
    } else if (vCfg.backdropMode === 'echo') {
      drawTypographicEcho(ctx, W, H, theme, activeWord, bass, react, time);
    }
  }

  // 3. Minimalist Top Brand Bar HUD
  const padX = Math.max(22, W * 0.036);
  if (vCfg.showHud) {
    const topY = Math.max(24, H * 0.048);
    const hudFs = Math.max(10, Math.round(Math.min(W, H) * 0.0155));

    ctx.save();
    // Rotating diamond mark
    const markSize = Math.max(7, hudFs * 0.65) * (1 + kick * 0.35);
    ctx.save();
    ctx.translate(padX + markSize / 2, topY);
    ctx.rotate(((45 + bass * 45) * Math.PI) / 180);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(-markSize / 2, -markSize / 2, markSize, markSize);
    ctx.restore();

    ctx.font = `700 ${hudFs}px ${MONO_STACK}`;
    ctx.fillStyle = theme.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const leftText = (metadata.title || 'VECTOR').toUpperCase();
    const maxTitleW = W * 0.38;
    drawEllipsisText(ctx, leftText, padX + hudFs * 1.4, topY + 0.5, maxTitleW);

    ctx.font = `400 ${Math.max(9, hudFs * 0.88)}px ${MONO_STACK}`;
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'right';
    const timeStr =
      duration > 0
        ? `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`
        : formatClipTime(time);
    ctx.fillText(`${SCENE_LABELS[sceneKey]}  ·  ${timeStr}`, W - padX, topY + 0.5);
    ctx.restore();
  }

  // 4. 7 Procedural Motion-Design Choreography Engines
  if (cue && lineWords.length > 0) {
    const tElapsed = Math.max(0, time - mainCueStart) * speed;
    const baseFs = clamp(Math.min(W * 0.068, H * 0.115), 30, 112) * textScale;
    const maxW = Math.min(W * 0.86, 1220 * (W / 1280));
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

    const pickCls = (i: number): (typeof FONT_CLASSES)[number] => {
      if (!vCfg.fontMixer) return 'inter';
      const offset = (activeIdx + seed) % FONT_CLASSES.length;
      return FONT_CLASSES[(i + offset) % FONT_CLASSES.length];
    };

    const pickColorTreatment = (i: number, total: number): 'normal' | 'accent' | 'outline' => {
      if (!vCfg.fontMixer) return 'normal';
      if (i === Math.floor(total / 2)) return 'accent';
      if (i === total - 1 && total > 2) return 'outline';
      return 'normal';
    };

    const drawStyledToken = (
      text: string,
      fontCss: string,
      fs: number,
      treatment: 'normal' | 'accent' | 'outline' | 'pill',
      cx: number,
      cy: number,
      overrideColor?: string
    ) => {
      ctx.font = fontCss;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      setCanvasDirection(ctx, isRtlText(text));
      if (treatment === 'pill') {
        const tw = ctx.measureText(text).width;
        const pw = tw + fs * 0.36;
        const ph = fs * 1.08;
        roundRectPath(ctx, cx - pw / 2, cy - ph / 2, pw, ph, fs * 0.08);
        ctx.fillStyle = theme.accent;
        ctx.fill();
        ctx.fillStyle = theme.accentInk;
        ctx.fillText(text, cx, cy);
      } else if (treatment === 'outline') {
        ctx.strokeStyle = overrideColor || theme.text;
        ctx.lineWidth = Math.max(1.2, fs * 0.02);
        ctx.strokeText(text, cx, cy);
      } else {
        ctx.fillStyle = overrideColor || (treatment === 'accent' ? theme.accent : theme.text);
        ctx.fillText(text, cx, cy);
      }
    };

    const measureWords = (scaleFactor = 1) =>
      lineWords.map((raw, i) => {
        const cls = pickCls(i);
        const spec = getWordFontSpec(cls, baseFs * scaleFactor, appOverride, raw);
        ctx.font = spec.css;
        return {
          ...spec,
          w: ctx.measureText(spec.text).width,
          i,
          treatment: pickColorTreatment(i, lineWords.length),
        };
      });

    const layoutFlexRows = (items: ReturnType<typeof measureWords>, gapX: number) => {
      const rows: (typeof items)[] = [];
      let cur: typeof items = [];
      let cw = 0;
      for (const it of items) {
        if (cur.length > 0 && cw + gapX + it.w > maxW) {
          rows.push(cur);
          cur = [it];
          cw = it.w;
        } else {
          cw += (cur.length > 0 ? gapX : 0) + it.w;
          cur.push(it);
        }
      }
      if (cur.length > 0) rows.push(cur);
      return rows;
    };

    const lineIsRtl = isRtlText(cue.text);
    const drawCenterY = H * (displayBgVocals && cue.bgLines.length > 0 ? 0.45 : 0.49);

    if (sceneKey === 'slit' || sceneKey === 'spring' || sceneKey === 'orbital') {
      const items = measureWords(1);
      const gapX = baseFs * 0.28;
      const rowStep = baseFs * 1.12;
      const rows = layoutFlexRows(items, gapX);
      const totalH = rows.length * rowStep;
      const fitK = Math.min(1, (H * 0.62) / Math.max(1, totalH));

      ctx.save();
      ctx.translate(W / 2, drawCenterY);
      ctx.scale(fitK, fitK);
      ctx.translate(-W / 2, -drawCenterY);

      let y = drawCenterY - totalH / 2 + rowStep / 2;
      for (const row of rows) {
        const rw = row.reduce((acc, it) => acc + it.w, 0) + Math.max(0, row.length - 1) * gapX;
        let x = (W - rw) / 2;

        for (const { item: it } of reorderWordsVisually(row, tok => tok.text, lineIsRtl)) {
          const cx = x + it.w / 2;
          ctx.save();

          if (sceneKey === 'slit') {
            const delay = it.i * 0.085;
            const p = clamp((tElapsed - delay) / 0.52, 0, 1);
            const eased = 1 - Math.pow(1 - p, 4);
            const dir = it.i % 2 === 0 ? 1 : -1;
            const boxH = it.fs * 1.3;
            ctx.beginPath();
            ctx.rect(cx - it.w * 0.7, y - boxH / 2, it.w * 1.4, boxH);
            ctx.clip();
            ctx.globalAlpha = clamp(eased * 1.4, 0, 1);
            ctx.translate(cx, y + (1 - eased) * boxH * 0.9 * dir);
            ctx.transform(1, (1 - eased) * 0.2 * dir, 0, 1, 0, 0);
            drawStyledToken(it.text, it.css, it.fs, it.treatment, 0, 0);
          } else if (sceneKey === 'spring') {
            const delay = it.i * 0.055;
            const ts = tElapsed - delay;
            if (ts <= 0) {
              ctx.restore();
              x += it.w + gapX;
              continue;
            }
            const spVal = dampedSpringOffset(ts, vCfg.stiffness);
            const yOff = -spVal * 130 - bass * 18 * react;
            const rot = spVal * ((it.i % 2 === 0 ? -18 : 18) * (Math.PI / 180));
            const sc = (1 - spVal * 0.28) + bass * 0.12 * react;
            ctx.translate(cx, y + yOff);
            ctx.rotate(rot);
            ctx.scale(sc, sc);
            drawStyledToken(it.text, it.css, it.fs, it.treatment, 0, 0);
          } else {
            // orbital
            const delay = it.i * 0.075;
            const p = clamp((tElapsed - delay) / 0.56, 0, 1);
            const e = 1 - Math.pow(1 - p, 3);
            const scY = Math.max(0.04, Math.cos((1 - e) * 1.35));
            const sc = 0.78 + e * 0.22 + bass * 0.08 * react;
            ctx.globalAlpha = e;
            ctx.translate(cx, y);
            ctx.scale(sc, sc * scY);
            drawStyledToken(it.text, it.css, it.fs, it.treatment, 0, 0);
          }

          ctx.restore();
          x += it.w + gapX;
        }
        y += rowStep;
      }
      ctx.restore();
    } else if (sceneKey === 'ribbon') {
      const items = measureWords(1.1);
      const gapX = baseFs * 0.45;
      const singleRowW = Math.max(
        W * 0.8,
        items.reduce((acc, it) => acc + it.w, 0) + items.length * gapX
      );
      const scrollA = -((tElapsed * (150 + bass * 210 * react)) % singleRowW);
      const scrollB = ((tElapsed * (95 + bass * 140 * react)) % singleRowW) - singleRowW;
      const rowAY = drawCenterY - baseFs * 0.34;
      const rowBY = drawCenterY + baseFs * 0.62;

      // Primary marquee row
      const orderedItems = reorderWordsVisually(items, tok => tok.text, lineIsRtl);
      for (let rep = 0; rep < 3; rep++) {
        let rx = scrollA + rep * singleRowW;
        for (const { item: it } of orderedItems) {
          const isActive = it.i === activeWordIdx;
          ctx.save();
          const cx = rx + it.w / 2;
          ctx.translate(cx, rowAY);
          if (isActive) ctx.scale(1.07, 1.07);
          drawStyledToken(
            it.text,
            it.css,
            it.fs,
            isActive ? 'accent' : 'normal',
            0,
            0,
            isActive ? theme.accent : theme.text
          );
          ctx.restore();
          rx += it.w + gapX;
        }
      }

      // Secondary opposing mono row
      const monoFs = Math.max(16, baseFs * 0.38);
      ctx.font = `500 ${monoFs.toFixed(1)}px ${MONO_STACK}`;
      ctx.fillStyle = hexToRgba(theme.muted, 0.5);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      setCanvasDirection(ctx, lineIsRtl);
      const secText = lineWords.map(w => `${w.toUpperCase()} //`).join('   ') + '   ';
      const secW = Math.max(W * 0.6, ctx.measureText(secText).width);
      const secOff = scrollB % secW;
      for (let x = secOff; x < W + secW; x += secW) {
        ctx.fillText(secText, x, rowBY);
      }
    } else if (sceneKey === 'poster') {
      // Brutalist Split-Axis Poster
      const slots: ReadonlyArray<{
        xFrac: number;
        yFrac: number;
        align: 'left' | 'right';
        scale: number;
      }> = [
        { xFrac: 0.08, yFrac: 0.22, align: 'left', scale: 1.12 },
        { xFrac: 0.92, yFrac: 0.35, align: 'right', scale: 0.82 },
        { xFrac: 0.14, yFrac: 0.52, align: 'left', scale: 1.25 },
        { xFrac: 0.88, yFrac: 0.66, align: 'right', scale: 0.92 },
        { xFrac: 0.10, yFrac: 0.78, align: 'left', scale: 1.05 },
        { xFrac: 0.92, yFrac: 0.84, align: 'right', scale: 0.86 },
      ];

      lineWords.slice(0, 6).forEach((raw, i) => {
        const slot = slots[i % slots.length];
        const p = clamp((tElapsed - i * 0.08) / 0.45, 0, 1);
        const e = 1 - Math.pow(1 - p, 3);
        const fromX = slot.align === 'right' ? 60 : -60;
        const spec = getWordFontSpec(pickCls(i), baseFs * slot.scale, appOverride, raw);
        const isPill = i === Math.min(2, lineWords.length - 1);
        const treatment = isPill ? 'pill' : i === 1 ? 'outline' : 'normal';

        ctx.font = spec.css;
        const tw = ctx.measureText(spec.text).width;
        const px = W * slot.xFrac + (1 - e) * fromX;
        const py = H * slot.yFrac;
        const cx = slot.align === 'right' ? px - tw / 2 : px + tw / 2;
        const sc = 0.94 + e * 0.06 + bass * 0.055 * react;

        ctx.save();
        ctx.globalAlpha = e;
        ctx.translate(cx, py);
        ctx.scale(sc, sc);
        drawStyledToken(spec.text, spec.css, spec.fs, treatment, 0, 0);
        ctx.restore();
      });

      // Vertical sequence stamp
      ctx.save();
      ctx.translate(W - Math.max(20, W * 0.03), H / 2);
      ctx.rotate(Math.PI / 2);
      ctx.font = `400 ${Math.max(9, Math.round(Math.min(W, H) * 0.014))}px ${MONO_STACK}`;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`SEQ.${String(activeIdx + 1).padStart(2, '0')} / VECTOR ENGINE`, 0, 0);
      ctx.restore();
    } else if (sceneKey === 'elastic') {
      // Elastic Variable Tracking (vertical stack with bass horizontal stretch)
      const items = measureWords(0.95);
      const rowStep = baseFs * 1.02;
      const totalH = items.length * rowStep;
      const fitK = Math.min(1, (H * 0.68) / Math.max(1, totalH));

      ctx.save();
      ctx.translate(W / 2, drawCenterY);
      ctx.scale(fitK, fitK);
      ctx.translate(-W / 2, -drawCenterY);

      items.forEach((it, idx) => {
        const p = clamp((tElapsed - idx * 0.07) / 0.48, 0, 1);
        const e = 1 - Math.pow(1 - p, 3);
        const stretch = 1 + Math.sin(tElapsed * 2.4 + idx * 1.1) * 0.1 + mid * 0.25 * react;
        const scX = (0.75 + e * 0.25) * stretch;
        const y = drawCenterY - totalH / 2 + rowStep * (idx + 0.5);

        ctx.save();
        ctx.globalAlpha = e;
        ctx.translate(W / 2, y);
        ctx.scale(scX, 1);
        drawStyledToken(
          it.text,
          it.css,
          it.fs,
          idx === 1 ? 'accent' : 'normal',
          0,
          0,
          idx === 1 ? theme.accent : theme.text
        );
        ctx.restore();
      });
      ctx.restore();
    } else if (sceneKey === 'glyphs') {
      // Staggered Micro-Glyphs (deterministic scramble -> settle)
      const items = measureWords(1);
      const gapX = baseFs * 0.34;
      const rowStep = baseFs * 1.12;
      const rows = layoutFlexRows(items, gapX);
      const totalH = rows.length * rowStep;
      const fitK = Math.min(1, (H * 0.62) / Math.max(1, totalH));

      ctx.save();
      ctx.translate(W / 2, drawCenterY);
      ctx.scale(fitK, fitK);
      ctx.translate(-W / 2, -drawCenterY);

      let charGlobal = 0;
      let y = drawCenterY - totalH / 2 + rowStep / 2;
      const frameTick = Math.floor(time * 24);

      for (const row of rows) {
        const rw = row.reduce((acc, it) => acc + it.w, 0) + Math.max(0, row.length - 1) * gapX;
        let x = (W - rw) / 2;

        for (const { item: it } of reorderWordsVisually(row, tok => tok.text, lineIsRtl)) {
          const chars = Array.from(it.text);
          ctx.font = it.css;
          const totalW = it.w;

          if (hasRtlChars(it.text)) {
            // Keep cursive RTL words whole so Arabic ligatures & combining marks stay connected
            const delay = charGlobal * 0.022;
            const settleAt = delay + 0.36;
            const gx = x + totalW / 2;

            if (tElapsed >= delay) {
              const settled = tElapsed >= settleAt;
              const scrambleLen = Math.min(4, Math.max(1, chars.length));
              const displayWord = settled
                ? it.text
                : Array.from({ length: scrambleLen }, (_, k) =>
                    GLYPH_POOL[Math.floor(hash01(charGlobal + k, frameTick, seed) * GLYPH_POOL.length)]
                  ).join('');
              const jx = settled ? 0 : (hash01(charGlobal, frameTick, 7) - 0.5) * 4;
              const jy = settled
                ? -bass * 8 * react
                : (hash01(charGlobal, frameTick, 13) - 0.5) * 4;
              ctx.save();
              ctx.globalAlpha = settled ? 1 : 0.85;
              drawStyledToken(displayWord, it.css, it.fs, it.treatment, gx + jx, y + jy);
              ctx.restore();
            }
            charGlobal += Math.max(1, chars.length);
          } else {
            const charW = chars.length > 0 ? totalW / chars.length : 0;

            chars.forEach((ch, ci) => {
              const delay = charGlobal * 0.022;
              const settleAt = delay + 0.36;
              const gx = x + (ci + 0.5) * charW;

              if (tElapsed >= delay) {
                const settled = tElapsed >= settleAt;
                const displayChar = settled
                  ? ch
                  : GLYPH_POOL[Math.floor(hash01(charGlobal, frameTick, seed) * GLYPH_POOL.length)];
                const jx = settled ? 0 : (hash01(charGlobal, frameTick, 7) - 0.5) * 4;
                const jy = settled
                  ? -bass * 8 * react
                  : (hash01(charGlobal, frameTick, 13) - 0.5) * 4;
                ctx.save();
                ctx.globalAlpha = settled ? 1 : 0.85;
                drawStyledToken(displayChar, it.css, it.fs, it.treatment, gx + jx, y + jy);
                ctx.restore();
              }
              charGlobal++;
            });
          }
          x += totalW + gapX;
        }
        y += rowStep;
      }
      ctx.restore();
    }

    // Background Vocal Tier
    if (displayBgVocals && cue.bgLines.length > 0) {
      const bgText = cue.bgLines
        .map(b => b.text.trim())
        .filter(Boolean)
        .join(' · ');
      if (bgText) {
        const bgFs = clamp(Math.min(W, H) * 0.028, 14, 28) * textScale;
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.font = `italic 400 ${bgFs.toFixed(1)}px ${SERIF_STACK}`;
        ctx.fillStyle = theme.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawEllipsisText(ctx, bgText, W / 2, H * 0.84, W * 0.82);
        ctx.restore();
      }
    }
  }

  // 5. Film Grain Overlay
  if (vCfg.filmGrain && !hasCustomBackdropDrawn) {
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

const VectorStageSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const vCfg: VectorStageSpecialConfig = {
    ...DEFAULT_VECTOR_STAGE_CONFIG,
    ...(sp.vectorStage || {}),
  };

  const updateVector = (patch: Partial<VectorStageSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        vectorStage: {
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
          <Sliders size={14} className="text-lime-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Vector Stage Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              7 procedural motion-design engines &amp; architectural guides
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
            ] as ReadonlyArray<{ id: VectorStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVector({ stageTheme: opt.id })}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all ${
                vCfg.stageTheme === opt.id
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Choreography Engine */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
          Choreography Engine
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'auto', label: 'Auto-Cycle Per Line' },
              { id: 'slit', label: 'Slit-Scan Aperture' },
              { id: 'spring', label: 'Spring Physics' },
              { id: 'ribbon', label: 'Kinetic Ribbon' },
              { id: 'poster', label: 'Brutalist Poster' },
              { id: 'elastic', label: 'Elastic Tracking' },
              { id: 'orbital', label: 'Orbital 3D Plane' },
              { id: 'glyphs', label: 'Micro-Glyphs' },
            ] as ReadonlyArray<{ id: VectorStageScene; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVector({ sceneMode: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                vCfg.sceneMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas Backdrop */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Canvas Backdrop</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'guides', label: 'Guides' },
              { id: 'contour', label: 'Oscilloscope' },
              { id: 'slices', label: 'Freq Slices' },
              { id: 'echo', label: 'Type Echo' },
              { id: 'off', label: 'Off' },
            ] as ReadonlyArray<{ id: VectorStageBackdrop; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateVector({ backdropMode: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                opt.id === 'off' ? 'col-span-2' : ''
              } ${
                vCfg.backdropMode === opt.id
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
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Accent Swatch</span>
        <div className="grid grid-cols-5 gap-1.5">
          {(
            [
              { id: 'lime', label: 'Lime', bg: '#c8ff54' },
              { id: 'orange', label: 'Orange', bg: '#ff5722' },
              { id: 'paper', label: 'Paper', bg: vCfg.stageTheme === 'light' ? '#0e0e0e' : '#f2f2f0' },
              { id: 'amber', label: 'Amber', bg: '#f5b700' },
              { id: 'shared', label: 'Theme', bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50%)' },
            ] as ReadonlyArray<{ id: VectorStageAccent; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateVector({ accentId: sw.id })}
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

      {/* Physics Sliders */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Spring Stiffness / Snap
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {vCfg.stiffness.toFixed(1)}×
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Vector Stage Spring Stiffness"
              min={0.4}
              max={2.2}
              step={0.1}
              value={vCfg.stiffness}
              onChange={e => updateVector({ stiffness: parseFloat(e.target.value) })}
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
              aria-label="Vector Stage Audio Reactivity"
              min={0}
              max={2.4}
              step={0.1}
              value={vCfg.reactivity}
              onChange={e => updateVector({ reactivity: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
              Motion Speed
            </span>
            <span className="text-[10px] text-zinc-400 font-mono">
              {vCfg.speed.toFixed(1)}×
            </span>
          </div>
          <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
            <input
              type="range"
              aria-label="Vector Stage Motion Speed"
              min={0.5}
              max={2.0}
              step={0.1}
              value={vCfg.speed}
              onChange={e => updateVector({ speed: parseFloat(e.target.value) })}
              className={SPECIAL_SLIDER_CLASS}
            />
          </div>
        </div>
      </div>

      {/* Seed Control */}
      <SpecialSeedControl
        label="Choreography Seed"
        seed={vCfg.seed}
        defaultSeed={DEFAULT_VECTOR_STAGE_CONFIG.seed}
        onChange={seed => updateVector({ seed })}
      />

      {/* Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Typography Mixer"
          description="Alternate Inter, Serif, Syne, Grotesk & Mono per word"
          checked={vCfg.fontMixer}
          onChange={val => updateVector({ fontMixer: val })}
        />
        <SpecialToggleRow
          label="Background Vocals"
          description="Show italic whisper tier below active choreography"
          checked={vCfg.showBgVocals}
          onChange={val => updateVector({ showBgVocals: val })}
        />
        <SpecialToggleRow
          label="Film Grain"
          description="Subtle procedural monochrome print grain"
          checked={vCfg.filmGrain}
          onChange={val => updateVector({ filmGrain: val })}
        />
        <SpecialToggleRow
          label="Architectural Brand HUD"
          description="Show rotating diamond mark, title, scene tag & clock"
          checked={vCfg.showHud}
          onChange={val => updateVector({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album cover behind the vector stage"
          checked={vCfg.coverBackdrop}
          onChange={val => updateVector({ coverBackdrop: val })}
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

export const vectorStagePreset: SpecialPresetDefinition = {
  id: 'special_vector_stage',
  label: 'Vector Stage ✨',
  shortLabel: 'Vector Stage',
  description:
    'Procedural motion-design stage with 7 choreography engines, damped spring physics, and 4 architectural backdrops.',
  recommendedFps: 60,
  bitrateMultiplier: 1.5,
  renderFrame: renderVectorStageFrame,
  SettingsPanel: VectorStageSettingsPanel,
  preloadAssets: async () => {
    await ensureVectorFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.vectorStage && typeof rawSpecialPresets.vectorStage === 'object'
        ? rawSpecialPresets.vectorStage
        : {};
    const validThemes: readonly VectorStageTheme[] = ['dark', 'light', 'shared'];
    const validScenes: readonly VectorStageScene[] = [
      'auto',
      'slit',
      'spring',
      'ribbon',
      'poster',
      'elastic',
      'orbital',
      'glyphs',
    ];
    const validBgs: readonly VectorStageBackdrop[] = ['guides', 'contour', 'slices', 'echo', 'off'];
    const validAccents: readonly VectorStageAccent[] = ['lime', 'orange', 'paper', 'amber', 'shared'];

    const stiffNum = Number(src.stiffness);
    const reactNum = Number(src.reactivity);
    const spdNum = Number(src.speed);

    return {
      vectorStage: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_VECTOR_STAGE_CONFIG.stageTheme,
        sceneMode: validScenes.includes(src.sceneMode)
          ? src.sceneMode
          : DEFAULT_VECTOR_STAGE_CONFIG.sceneMode,
        backdropMode: validBgs.includes(src.backdropMode)
          ? src.backdropMode
          : DEFAULT_VECTOR_STAGE_CONFIG.backdropMode,
        accentId: validAccents.includes(src.accentId)
          ? src.accentId
          : DEFAULT_VECTOR_STAGE_CONFIG.accentId,
        fontMixer:
          src.fontMixer !== undefined
            ? Boolean(src.fontMixer)
            : DEFAULT_VECTOR_STAGE_CONFIG.fontMixer,
        stiffness: clamp(
          Number.isFinite(stiffNum)
            ? Math.round(stiffNum * 10) / 10
            : DEFAULT_VECTOR_STAGE_CONFIG.stiffness,
          0.4,
          2.2
        ),
        reactivity: clamp(
          Number.isFinite(reactNum)
            ? Math.round(reactNum * 10) / 10
            : DEFAULT_VECTOR_STAGE_CONFIG.reactivity,
          0,
          2.4
        ),
        speed: clamp(
          Number.isFinite(spdNum)
            ? Math.round(spdNum * 10) / 10
            : DEFAULT_VECTOR_STAGE_CONFIG.speed,
          0.5,
          2.0
        ),
        showBgVocals:
          src.showBgVocals !== undefined
            ? Boolean(src.showBgVocals)
            : DEFAULT_VECTOR_STAGE_CONFIG.showBgVocals,
        filmGrain:
          src.filmGrain !== undefined
            ? Boolean(src.filmGrain)
            : DEFAULT_VECTOR_STAGE_CONFIG.filmGrain,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_VECTOR_STAGE_CONFIG.showHud,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_VECTOR_STAGE_CONFIG.coverBackdrop,
        seed: sanitizeSpecialSeed(src.seed, DEFAULT_VECTOR_STAGE_CONFIG.seed),
      } satisfies VectorStageSpecialConfig,
    };
  },
};
