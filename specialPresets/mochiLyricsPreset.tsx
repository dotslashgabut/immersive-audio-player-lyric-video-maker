import React from 'react';
import { Sparkles } from '../components/Icons';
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
  DEFAULT_MOCHI_LYRICS_CONFIG,
  type MochiLyricsSpecialConfig,
  type MochiStageTheme,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

// ── Constants & Design Tokens (Mochi Lyrics) ─────────────────────────────────

const BAGEL_STACK = `'Bagel Fat One', 'Fredoka One', 'Nunito', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const FREDOKA_STACK = `'Fredoka', 'Fredoka One', 'Nunito', 'Noto Sans Arabic', 'Open Sans', sans-serif`;
const PACIFICO_STACK = `'Pacifico', 'Dancing Script', 'Noto Sans Arabic', 'Open Sans', cursive`;
const CAVEAT_STACK = `'Caveat', 'Shadows Into Light', 'Noto Sans Arabic', 'Open Sans', cursive`;

type MochiAnim = 'pop' | 'drop' | 'rise' | 'spin' | 'jelly';
const MOCHI_ANIMS: readonly MochiAnim[] = ['pop', 'drop', 'rise', 'spin', 'jelly'];

interface MochiThemeTokens {
  isLight: boolean;
  bg: string;
  card: string;
  ink: string;
  pink: string;
  mint: string;
  sun: string;
  sky: string;
  eyeColor: string;
}

function resolveMochiTheme(
  mCfg: MochiLyricsSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): MochiThemeTokens {
  if (mCfg.stageTheme === 'dark') {
    return {
      isLight: false,
      bg: '#1c1533',
      card: '#2a2148',
      ink: '#f3edff',
      pink: '#ff85b8',
      mint: '#66e6c8',
      sun: '#ffd166',
      sky: '#8fb0ff',
      eyeColor: '#35295c',
    };
  }
  if (mCfg.stageTheme === 'shared') {
    const common = getCommonConfig(renderConfig);
    const { theme, accent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
    return {
      isLight: Boolean(theme.light),
      bg: theme.bgTop,
      card: theme.cardBg,
      ink: theme.titleColor,
      pink: accent,
      mint: theme.light ? '#1fb896' : '#66e6c8',
      sun: theme.light ? '#f5a400' : '#ffd166',
      sky: theme.light ? '#4d7fff' : '#8fb0ff',
      eyeColor: theme.light ? '#2d224e' : '#1b1430',
    };
  }
  return {
    isLight: true,
    bg: '#f6f2ff',
    card: '#ffffff',
    ink: '#35295c',
    pink: '#ff6fa8',
    mint: '#22bfa0',
    sun: '#f5a400',
    sky: '#5b8cff',
    eyeColor: '#35295c',
  };
}

// ── Local Bundled Font Loader (Offline-First, CDN Fallback If Missing) ──────

let mochiFontsPromise: Promise<void> | null = null;

function ensureMochiFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (mochiFontsPromise) return mochiFontsPromise;

  mochiFontsPromise = (async () => {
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
            document.fonts.load('400 48px "Bagel Fat One"', 'AaBbZz'),
            document.fonts.load('700 48px "Fredoka"', 'AaBbZz'),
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

      if (!document.getElementById('mochi-lyrics-fonts')) {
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
        link.id = 'mochi-lyrics-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=Bagel+Fat+One&family=Fredoka:wght@400;500;700&display=swap';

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
            document.fonts.load('400 48px "Bagel Fat One"', 'AaBbZz'),
            document.fonts.load('700 48px "Fredoka"', 'AaBbZz'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // Fallback gracefully to bundled Fredoka One / Pacifico / Caveat
    }
  })();

  return mochiFontsPromise;
}

// ── Deterministic Hash & Easing ──────────────────────────────────────────────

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

// Matches sample cubic-bezier(.2, 1.6, .4, 1)
const easeMochiPop = (x: number) => cubicBezier(0.2, 1.6, 0.4, 1, x);

// ── Cute Mochi Character Renderer (Word-Sync Hop + Elastic Physics + Faces) ──

interface MochiMotionState {
  jumpRatio: number; // 0 (grounded) .. 1+ (apex)
  scaleX: number;
  scaleY: number;
  tiltRad: number;
  expressionEnergy: number; // 0 (calm smile) .. 1 (joyful jump!)
  sparklePhase: number; // 0 (hidden) .. 1
  sparkleSeed: number;
}

function computeMochiMotion(
  time: number,
  audioEnergy: number,
  wordElapsed: number | null,
  hopDur: number,
  wordEmphasis: number,
  wordIdx: number,
  bounceMult: number,
  wordSyncHop: boolean
): MochiMotionState {
  const m = clamp(bounceMult, 0, 2.0);
  if (m <= 0.001) {
    return {
      jumpRatio: 0,
      scaleX: 1,
      scaleY: 1,
      tiltRad: 0,
      expressionEnergy: 0,
      sparklePhase: 0,
      sparkleSeed: wordIdx,
    };
  }

  let jumpRatio = 0;
  let sxDelta = 0;
  let syDelta = 0;
  let tilt = 0;
  let sparklePhase = 0;
  let expr = 0;

  // 1. Word-sync parabolic hop + elastic landing squash-and-stretch
  if (wordSyncHop && wordElapsed !== null && wordElapsed >= 0) {
    const dir = wordIdx % 2 === 0 ? 1 : -1;
    const amp = 0.62 + wordEmphasis * 0.45 + audioEnergy * 0.35;
    const landSettleDur = 0.28;

    if (wordElapsed < hopDur) {
      const u = wordElapsed / Math.max(0.08, hopDur);
      const arc = 4 * u * (1 - u); // smooth ballistic parabola 0 -> 1 -> 0
      jumpRatio += arc * 0.62 * amp;

      // Takeoff stretch, apex roundness, pre-land stretch
      const stretch = Math.cos(u * Math.PI * 2) * 0.14 * amp;
      syDelta += stretch;
      sxDelta -= stretch * 0.72;

      // Playful lean in flight
      tilt += Math.sin(u * Math.PI) * 0.11 * dir * amp;
      sparklePhase = u > 0.12 && u < 0.92 ? Math.sin(((u - 0.12) / 0.8) * Math.PI) : 0;
      expr = Math.max(expr, arc * (0.45 + audioEnergy * 0.6));
    } else if (wordElapsed < hopDur + landSettleDur) {
      // Natural spring-damped landing squash & rebound
      const lt = (wordElapsed - hopDur) / landSettleDur;
      const damp = Math.exp(-lt * 6.2);
      const squash = Math.sin(lt * Math.PI * 2.2) * damp;
      syDelta -= squash * 0.18 * amp;
      sxDelta += squash * 0.22 * amp;
      tilt += (1 - lt) * damp * 0.03 * dir;
      expr = Math.max(expr, (1 - lt) * 0.45 * audioEnergy);
    }
  }

  // 2. Responsive audio-driven hop / groove (sensitive even on soft melodic tracks!)
  const curvedAudio = Math.pow(clamp(audioEnergy * 1.4, 0, 1), 0.72);
  const audioLift = Math.max(0, curvedAudio - 0.22) * 0.42;
  jumpRatio += audioLift;

  // Gentle organic breathing + sway layered softly on top
  const breath = Math.sin(time * 3.1) * 0.035;
  const grooveSway = Math.sin(time * 2.4) * (0.025 + curvedAudio * 0.06);
  sxDelta += curvedAudio * 0.12 - breath * 0.5;
  syDelta += breath - curvedAudio * 0.04;
  tilt += grooveSway;

  expr = clamp(Math.max(expr, curvedAudio * 0.95), 0, 1);

  return {
    jumpRatio: clamp(jumpRatio * m, 0, 1.5),
    scaleX: clamp(1 + sxDelta * m, 0.72, 1.38),
    scaleY: clamp(1 + syDelta * m, 0.68, 1.38),
    tiltRad: clamp(tilt * m, -0.32, 0.32),
    expressionEnergy: clamp(expr * Math.min(1.2, m), 0, 1),
    sparklePhase: clamp(sparklePhase * Math.min(1, m), 0, 1),
    sparkleSeed: wordIdx,
  };
}

function drawMochiCharacter(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  floorY: number,
  mochiW: number,
  time: number,
  motion: MochiMotionState,
  palette: readonly string[],
  theme: MochiThemeTokens
) {
  const mochiH = mochiW / 1.15;
  const maxJumpPx = mochiH * 0.52;
  const jumpOffsetPx = motion.jumpRatio * maxJumpPx;
  const liftNorm = clamp(motion.jumpRatio / 1.0, 0, 1);

  // Double-blink naturally every ~4.6s
  const blinkCycle = time % 4.6;
  const isBlinking =
    (blinkCycle > 4.22 && blinkCycle < 4.34) ||
    (blinkCycle > 4.44 && blinkCycle < 4.56);

  ctx.save();

  // 1. Anchored Ground Shadow (shrinks & softens realistically as Mochi jumps!)
  const shadowScale = 1 - liftNorm * 0.42;
  const shadowAlpha = (theme.isLight ? 0.13 : 0.32) * (1 - liftNorm * 0.52);
  ctx.fillStyle = theme.isLight
    ? `rgba(53,41,92,${shadowAlpha.toFixed(3)})`
    : `rgba(0,0,0,${shadowAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(
    cx,
    floorY,
    mochiW * 0.43 * shadowScale * (0.9 + motion.scaleX * 0.1),
    mochiH * 0.085 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // 2. Cute Jump Sparkles / Motion Puffs on High Hops
  if (motion.sparklePhase > 0.08 && motion.jumpRatio > 0.18) {
    const spAlpha = motion.sparklePhase * clamp((motion.jumpRatio - 0.12) * 1.4, 0, 0.9);
    const spread = 0.55 + (1 - motion.sparklePhase) * 0.35;
    for (let s = 0; s < 4; s++) {
      const side = s % 2 === 0 ? -1 : 1;
      const tier = s < 2 ? -0.95 : -0.45;
      const sxPos = cx + side * mochiW * (spread + (s >= 2 ? 0.18 : 0.05));
      const syPos = floorY - jumpOffsetPx + mochiH * (tier - motion.sparklePhase * 0.12);
      const sr = mochiW * (s < 2 ? 0.045 : 0.03) * (0.6 + motion.sparklePhase * 0.5);
      const col = palette[(motion.sparkleSeed + s) % palette.length];

      ctx.save();
      ctx.globalAlpha = spAlpha;
      ctx.translate(sxPos, syPos);
      ctx.rotate(time * 3 + s);
      ctx.fillStyle = col;
      // 4-point mini star
      ctx.beginPath();
      for (let p = 0; p < 8; p++) {
        const a = (p * Math.PI) / 4;
        const r = p % 2 === 0 ? sr : sr * 0.38;
        if (p === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // 3. Mochi Body Transform (grounded bottom pivot + airborne jump + tilt)
  ctx.translate(cx, floorY - jumpOffsetPx);
  ctx.rotate(motion.tiltRad);
  ctx.scale(motion.scaleX, motion.scaleY);

  // Squishy mochi body (50% 50% 46% 46% / 60% 60% 40% 40%)
  const hw = mochiW / 2;
  const yTop = -mochiH;
  ctx.beginPath();
  ctx.moveTo(0, yTop);
  ctx.bezierCurveTo(hw * 0.68, yTop, hw, yTop + mochiH * 0.28, hw, yTop + mochiH * 0.62);
  ctx.bezierCurveTo(hw, yTop + mochiH * 0.92, hw * 0.72, 0, 0, 0);
  ctx.bezierCurveTo(-hw * 0.72, 0, -hw, yTop + mochiH * 0.92, -hw, yTop + mochiH * 0.62);
  ctx.bezierCurveTo(-hw, yTop + mochiH * 0.28, -hw * 0.68, yTop, 0, yTop);
  ctx.closePath();

  ctx.fillStyle = theme.pink;
  ctx.fill();

  // Subtle top glossy highlight sheen
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(-hw * 0.34, yTop + mochiH * 0.26, hw * 0.21, mochiH * 0.095, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks (warm slightly brighter when jumping happily!)
  const cheekAlpha = 0.28 + motion.expressionEnergy * 0.22;
  ctx.fillStyle = `rgba(255,255,255,${cheekAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-hw * 0.56, yTop + mochiH * 0.585, hw * 0.14, mochiH * 0.068, 0, 0, Math.PI * 2);
  ctx.ellipse(hw * 0.56, yTop + mochiH * 0.585, hw * 0.14, mochiH * 0.068, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive Eyes
  const eyeY = yTop + mochiH * 0.505;
  const eyeOffsetX = mochiW * 0.165;
  const isExcited = motion.expressionEnergy > 0.58 && !isBlinking;
  ctx.fillStyle = theme.eyeColor;
  ctx.strokeStyle = theme.eyeColor;

  if (isExcited) {
    // Joyful happy crescent eyes (^ ^)
    ctx.lineWidth = Math.max(2.2, mochiW * 0.036);
    ctx.lineCap = 'round';
    for (const ex of [-eyeOffsetX, eyeOffsetX]) {
      ctx.beginPath();
      ctx.arc(ex, eyeY + mochiH * 0.02, mochiW * 0.056, Math.PI * 1.12, Math.PI * 1.88, false);
      ctx.stroke();
    }
  } else {
    const eyeRx = mochiW * 0.046;
    const eyeRy = mochiH * 0.066;
    const eyeScaleY = isBlinking ? 0.14 : 1.0;
    for (const ex of [-eyeOffsetX, eyeOffsetX]) {
      ctx.save();
      ctx.translate(ex, eyeY);
      ctx.scale(1, eyeScaleY);
      ctx.beginPath();
      ctx.ellipse(0, 0, eyeRx, eyeRy, 0, 0, Math.PI * 2);
      ctx.fill();
      if (!isBlinking) {
        // Tiny eye glint sparkle
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.beginPath();
        ctx.arc(-eyeRx * 0.28, -eyeRy * 0.3, eyeRx * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = theme.eyeColor;
      }
      ctx.restore();
    }
  }

  // Expressive Mouth (gentle smile → open happy 'D' with tongue when excited!)
  const mY = yTop + mochiH * 0.585;
  if (motion.expressionEnergy > 0.52) {
    const mRx = mochiW * 0.088;
    const mRy = mochiH * (0.085 + motion.expressionEnergy * 0.04);
    ctx.beginPath();
    ctx.ellipse(0, mY - mRy * 0.12, mRx, mRy, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();

    // Cute tiny warm inner tongue
    ctx.fillStyle = '#ff9ec4';
    ctx.beginPath();
    ctx.ellipse(0, mY + mRy * 0.42, mRx * 0.58, mRy * 0.42, 0, 0, Math.PI, true);
    ctx.closePath();
    ctx.fill();
  } else {
    const mRx = mochiW * 0.072;
    const mRy = mochiH * (0.062 + motion.expressionEnergy * 0.025);
    ctx.beginPath();
    ctx.ellipse(0, mY, mRx, mRy, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

// ── Config Helper ────────────────────────────────────────────────────────────

function getMochiConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): MochiLyricsSpecialConfig {
  const raw = rcConfig?.specialPresets?.mochiLyrics;
  if (!raw) return DEFAULT_MOCHI_LYRICS_CONFIG;
  return { ...DEFAULT_MOCHI_LYRICS_CONFIG, ...raw };
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderMochiLyricsFrame(rc: SpecialPresetRenderContext) {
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

  const mCfg = getMochiConfig(renderConfig);
  const common = getCommonConfig(renderConfig);
  const theme = resolveMochiTheme(mCfg, renderConfig, coverImg, coverCacheKey);
  const palette = [theme.pink, theme.mint, theme.sun, theme.sky];
  const seed = sanitizeSpecialSeed(mCfg.seed, DEFAULT_MOCHI_LYRICS_CONFIG.seed);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.6, 1.5);
  const landscape = W > H * 1.15;

  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase || 'none');
  const activeLines = adapted.filter(
    l => !(l.isBg && (renderConfig.bgVocalMode ?? 'auto') === 'always-hide')
  );

  // Multi-band sensitive audio energy (bass + vocal mid + crisp treble)
  let audioEnergy = 0;
  if (liveBars && liveBars.length > 0) {
    const n = liveBars.length;
    const bEnd = Math.max(1, Math.floor(n * 0.2));
    const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.58));
    let bass = 0;
    let mid = 0;
    let treble = 0;
    for (let i = 0; i < bEnd; i++) bass += liveBars[i];
    for (let i = bEnd; i < mEnd; i++) mid += liveBars[i];
    for (let i = mEnd; i < n; i++) treble += liveBars[i];
    bass /= bEnd;
    mid /= mEnd - bEnd;
    treble /= Math.max(1, n - mEnd);
    audioEnergy = clamp(bass * 0.56 + mid * 0.32 + treble * 0.12, 0, 1);
  } else if (staticPeaks && staticPeaks.length > 0 && duration > 0) {
    const pIdx = Math.floor(clamp(time / duration, 0, 0.999) * staticPeaks.length);
    audioEnergy = clamp(staticPeaks[pIdx] * 0.72, 0, 1);
  } else {
    audioEnergy = 0.22 + 0.18 * Math.abs(Math.sin(time * Math.PI * 1.6));
  }

  // Locate active lyric line: prioritize main lyrics & immediately switch to next overlapping line
  const resolvedLine = resolveActiveSpecialLineIndex(activeLines, time, { useWordBounds: true });
  let activeIdx = resolvedLine.activeIdx;
  if (activeIdx < 0 && resolvedLine.lastLineIdx >= 0) {
    const prev = activeLines[resolvedLine.lastLineIdx];
    if (time <= prev.end + 1.5) activeIdx = resolvedLine.lastLineIdx;
  }
  if (activeIdx < 0 && time < 0.08 && activeLines.length > 0) activeIdx = 0;

  // Compute word-onset timing info for natural parabolic Mochi hop
  let wordElapsed: number | null = null;
  let hopDur = 0.34;
  let wordEmphasis = 0.4;
  let activeWordGlobalIdx = activeIdx >= 0 ? activeIdx : 0;

  if (activeIdx >= 0 && activeLines[activeIdx]) {
    const ws = activeLines[activeIdx].words;
    let wi = -1;
    for (let j = 0; j < ws.length; j++) {
      if (ws[j].start <= time) wi = j;
      else break;
    }
    if (wi >= 0) {
      const curW = ws[wi];
      const nextW = ws[wi + 1];
      wordElapsed = time - curW.start;
      const gap = nextW ? nextW.start - curW.start : Math.max(0.32, curW.end - curW.start);
      hopDur = clamp(gap * 0.85, 0.22, 0.44);
      const isLineStart = wi === 0;
      const lenFactor = clamp(curW.text.trim().length / 8, 0, 1);
      wordEmphasis = clamp((isLineStart ? 0.55 : 0.2) + lenFactor * 0.45, 0, 1);
      activeWordGlobalIdx = activeIdx * 17 + wi;
    }
  }

  ctx.save();

  // 1. Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);
    if (mCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        common.bgBlur,
        theme.isLight ? 1.12 : 0.45,
        1.1,
        theme.isLight ? 0.22 : 0.38
      );
      ctx.fillStyle = hexToRgba(theme.bg, theme.isLight ? 0.65 : 0.52);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Top Cute HUD Pill Header
  const padX = Math.max(20, W * 0.045);
  if (mCfg.showHud) {
    const topY = Math.max(22, H * 0.055);
    const titleFs = Math.max(12, Math.round(Math.min(W, H) * 0.025));
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `400 ${titleFs}px ${BAGEL_STACK}`;
    ctx.fillStyle = theme.ink;
    drawEllipsisText(ctx, metadata.title || 'Mochi Lyrics', padX, topY, W * 0.56);

    const timeStr =
      duration > 0
        ? `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`
        : formatClipTime(time);
    const chipFs = Math.max(10, Math.round(titleFs * 0.62));
    ctx.font = `700 ${chipFs}px ${FREDOKA_STACK}`;
    const chipW = ctx.measureText(timeStr).width + chipFs * 1.6;
    const chipH = chipFs * 2.0;
    roundRectPath(ctx, W - padX - chipW, topY - chipH / 2, chipW, chipH, chipH / 2);
    ctx.fillStyle = theme.card;
    ctx.fill();
    ctx.strokeStyle = hexToRgba(theme.ink, 0.12);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = theme.ink;
    ctx.fillText(timeStr, W - padX - chipW / 2, topY + 0.5);
    ctx.restore();
  }

  // 3. Layout geometry for Mochi + Lyrics + Bottom Pill Bars (with jump headroom!)
  const vizH = mCfg.showBars ? H * 0.14 : H * 0.03;
  const vizTop = H - vizH - H * 0.025;
  const mochiW = mCfg.showMochi ? clamp(H * 0.165, 64, 165) : 0;
  const mochiH = mochiW / 1.15;
  const topAnchor = mCfg.showHud ? H * 0.14 : H * 0.09;
  const mochiFloorY = mCfg.showMochi ? topAnchor + mochiH + H * 0.045 : topAnchor;

  if (mCfg.showMochi) {
    const motion = computeMochiMotion(
      time,
      audioEnergy,
      wordElapsed,
      hopDur,
      wordEmphasis,
      activeWordGlobalIdx,
      mCfg.bounceIntensity,
      mCfg.wordSyncHop !== false
    );
    drawMochiCharacter(ctx, W / 2, mochiFloorY, mochiW, time, motion, palette, theme);
  }

  // 4. Active Lyric Line (8 Mixed Candy Styles + 5 Bouncy Animations)
  if (activeIdx >= 0 && activeLines[activeIdx]) {
    const line = activeLines[activeIdx];
    const words = line.words.length > 0 ? line.words : [];
    const lyricAreaTop = mochiFloorY + H * 0.035;
    const lyricAreaBottom = vizTop - H * 0.03;
    const lyricAreaH = Math.max(80, lyricAreaBottom - lyricAreaTop);
    const maxLineW = Math.min(W * 0.88, landscape ? W * 0.82 : W * 0.9);
    const baseFs = clamp(Math.min(W * 0.065, H * 0.095), 26, 92) * textScale;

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

    // Assign deterministic style (never repeating previous word), color, anim, and tilt
    let prevStyle = -1;
    const styledWords = words.map((w, wi) => {
      const txt = w.text.replace(/\s+/g, ' ').trim();
      let styleIdx = 0;
      if (mCfg.mixedStyles) {
        styleIdx = Math.floor(hash01(activeIdx * 31 + wi, seed, 7) * 8);
        if (styleIdx === prevStyle) styleIdx = (styleIdx + 1) % 8;
      }
      prevStyle = styleIdx;
      const color = palette[Math.floor(hash01(activeIdx * 17 + wi, seed, 13) * palette.length)];
      const anim = MOCHI_ANIMS[Math.floor(hash01(activeIdx * 23 + wi, seed, 19) * MOCHI_ANIMS.length)];
      const rotDeg = (hash01(activeIdx * 41 + wi, seed, 29) * 8 - 4);
      const fs = styleIdx === 2 ? baseFs * 1.24 : baseFs;
      const fontCss = (() => {
        if (appOverride) return `700 ${fs.toFixed(1)}px ${appOverride}`;
        switch (styleIdx) {
          case 0:
          case 7:
            return `400 ${fs.toFixed(1)}px ${BAGEL_STACK}`;
          case 1:
            return `400 ${fs.toFixed(1)}px ${PACIFICO_STACK}`;
          case 2:
            return `700 ${fs.toFixed(1)}px ${CAVEAT_STACK}`;
          case 6:
            return `400 ${fs.toFixed(1)}px ${FREDOKA_STACK}`;
          default:
            return `700 ${fs.toFixed(1)}px ${FREDOKA_STACK}`;
        }
      })();
      ctx.font = fontCss;
      const rawW = ctx.measureText(txt).width;
      const padXWord = styleIdx === 4 ? fs * 0.28 : styleIdx === 7 ? fs * 0.06 : 0;
      return {
        txt,
        start: w.start,
        end: w.end,
        styleIdx,
        color,
        anim,
        rotRad: (rotDeg * Math.PI) / 180,
        fs,
        fontCss,
        w: rawW + padXWord * 2,
        padXWord,
      };
    }).filter(w => w.txt.length > 0);

    // Wrap into centered flex-like rows
    const wordGap = baseFs * 0.34;
    const rowGap = baseFs * 0.26;
    const rows: typeof styledWords[] = [];
    let curRow: typeof styledWords = [];
    let curW = 0;

    for (const sw of styledWords) {
      if (curRow.length > 0 && curW + wordGap + sw.w > maxLineW) {
        rows.push(curRow);
        curRow = [sw];
        curW = sw.w;
      } else {
        curW += (curRow.length > 0 ? wordGap : 0) + sw.w;
        curRow.push(sw);
      }
    }
    if (curRow.length > 0) rows.push(curRow);

    const rowHeight = baseFs * 1.24;
    const totalH = rows.length * rowHeight + Math.max(0, rows.length - 1) * rowGap;
    const fitScale = Math.min(1, lyricAreaH / Math.max(1, totalH));
    const centerY = lyricAreaTop + lyricAreaH / 2;

    ctx.save();
    ctx.translate(W / 2, centerY);
    ctx.scale(fitScale, fitScale);
    ctx.translate(-W / 2, -centerY);

    const lineIsRtl = isRtlText(line.text);
    let y = centerY - totalH / 2 + rowHeight / 2;
    for (const row of rows) {
      const rw =
        row.reduce((acc, sw) => acc + sw.w, 0) + Math.max(0, row.length - 1) * wordGap;
      let x = (W - rw) / 2;
      const visRow = reorderWordsVisually(row, sw => sw.txt, lineIsRtl);

      for (let wi = 0; wi < visRow.length; wi++) {
        const { item: sw, isRtl: wordIsRtl } = visRow[wi];
        const nextWordStart =
          styledWords[styledWords.indexOf(sw) + 1]?.start ?? Infinity;
        const isOn = time >= sw.start;
        const isNow = isOn && time < nextWordStart;
        const elapsed = isOn ? clamp((time - sw.start) / 0.5, 0, 1) : 0;
        const ep = easeMochiPop(elapsed);

        let tx = 0;
        let ty = 0;
        let scX = 1;
        let scY = 1;
        let rot = sw.rotRad;
        let alpha = isOn ? clamp(elapsed * 3.5, 0, 1) : 0.16;

        if (isOn && elapsed < 1) {
          const q = 1 - ep;
          if (sw.anim === 'pop') {
            const s = 0.2 + 0.8 * ep;
            scX = s;
            scY = s;
          } else if (sw.anim === 'drop') {
            ty = -0.85 * sw.fs * q;
          } else if (sw.anim === 'rise') {
            ty = 0.85 * sw.fs * q;
          } else if (sw.anim === 'spin') {
            const s = 0.5 + 0.5 * ep;
            scX = s;
            scY = s;
            rot += ((-35 * Math.PI) / 180) * q;
          } else if (sw.anim === 'jelly') {
            if (elapsed < 0.4) {
              const p = elapsed / 0.4;
              scX = 1.5 + (0.8 - 1.5) * p;
              scY = 0.4 + (1.25 - 0.4) * p;
            } else if (elapsed < 0.7) {
              const p = (elapsed - 0.4) / 0.3;
              scX = 0.8 + (1.1 - 0.8) * p;
              scY = 1.25 + (0.9 - 1.25) * p;
            } else {
              const p = (elapsed - 0.7) / 0.3;
              scX = 1.1 + (1.0 - 1.1) * p;
              scY = 0.9 + (1.0 - 0.9) * p;
            }
          }
        }

        const cx = x + sw.w / 2;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx + tx, y + ty);
        ctx.rotate(rot);
        ctx.scale(scX, scY);
        ctx.font = sw.fontCss;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        setCanvasDirection(ctx, wordIsRtl);

        if (isNow) {
          ctx.shadowColor = hexToRgba(sw.color, 0.35);
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = Math.max(3, sw.fs * 0.08);
        }

        // 8 Mochi Word Styles
        switch (sw.styleIdx) {
          case 0: // Bagel solid color
          case 1: // Pacifico script
            ctx.fillStyle = sw.color;
            ctx.fillText(sw.txt, 0, 0);
            break;
          case 2: // Caveat handwritten ink
            ctx.fillStyle = theme.ink;
            ctx.fillText(sw.txt, 0, 0);
            break;
          case 3: // Bubble stroke outline
            ctx.strokeStyle = sw.color;
            ctx.lineWidth = Math.max(3, sw.fs * 0.14);
            ctx.lineJoin = 'round';
            ctx.strokeText(sw.txt, 0, 0);
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = theme.bg;
            ctx.fillText(sw.txt, 0, 0);
            break;
          case 4: {
            // Solid pill badge
            const bh = sw.fs * 1.18;
            roundRectPath(ctx, -sw.w / 2, -bh / 2, sw.w, bh, sw.fs * 0.4);
            ctx.fillStyle = sw.color;
            ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = theme.bg;
            ctx.fillText(sw.txt, 0, 0);
            break;
          }
          case 5: // Hard offset shadow
            ctx.fillStyle = sw.color;
            ctx.fillText(sw.txt, sw.fs * 0.065, sw.fs * 0.065);
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = theme.ink;
            ctx.fillText(sw.txt, 0, 0);
            break;
          case 6: {
            // Wavy underline
            ctx.fillStyle = theme.ink;
            ctx.fillText(sw.txt, 0, 0);
            ctx.shadowColor = 'transparent';
            const uy = sw.fs * 0.48;
            const uw = sw.w * 0.94;
            const amp = Math.max(2, sw.fs * 0.065);
            ctx.strokeStyle = sw.color;
            ctx.lineWidth = Math.max(2, sw.fs * 0.075);
            ctx.lineCap = 'round';
            ctx.beginPath();
            const steps = 16;
            for (let s = 0; s <= steps; s++) {
              const px = -uw / 2 + (s / steps) * uw;
              const py = uy + Math.sin((s / steps) * Math.PI * 5) * amp;
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            break;
          }
          case 7: {
            // Pastel rainbow gradient fill
            const grad = ctx.createLinearGradient(-sw.w / 2, 0, sw.w / 2, 0);
            grad.addColorStop(0, theme.pink);
            grad.addColorStop(0.5, theme.sky);
            grad.addColorStop(1, theme.mint);
            ctx.fillStyle = grad;
            ctx.fillText(sw.txt, 0, 0);
            break;
          }
        }

        ctx.restore();
        x += sw.w + wordGap;
      }
      y += rowHeight + rowGap;
    }

    ctx.restore();
  }

  // 5. Bottom Rounded Candy Pill Visualizer
  if (mCfg.showBars) {
    const n = W < 600 ? 24 : 48;
    const step = W / n;
    const bw = step * 0.55;
    for (let k = 0; k < n; k++) {
      const dist = Math.abs(k - (n - 1) / 2) / (n / 2);
      let v = 0;
      if (liveBars && liveBars.length > 0) {
        const srcIdx = Math.floor(dist * (liveBars.length - 1));
        v = clamp(liveBars[srcIdx], 0, 1);
      } else if (staticPeaks && staticPeaks.length > 0) {
        const srcIdx = Math.floor(dist * (staticPeaks.length - 1));
        v = clamp(staticPeaks[srcIdx] * (0.55 + 0.35 * Math.sin(time * 4 + k * 0.35)), 0, 1);
      } else {
        v = 0.14 + 0.14 * Math.abs(Math.sin(time * 3.2 + k * 0.28));
      }
      const bh = bw + v * (vizH - bw);
      const bx = k * step + step * 0.22;
      const by = H - bh - H * 0.015;
      ctx.fillStyle = palette[Math.floor((k * 4) / n)];
      roundRectPath(ctx, bx, by, bw, bh, bw / 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const MochiLyricsSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const mCfg: MochiLyricsSpecialConfig = {
    ...DEFAULT_MOCHI_LYRICS_CONFIG,
    ...(sp.mochiLyrics || {}),
  };

  const updateMochi = (patch: Partial<MochiLyricsSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        mochiLyrics: {
          ...mCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={14} className="text-pink-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Mochi Lyrics Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Bouncing mochi mascot with 8 cute mixed candy word styles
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
              { id: 'light', label: 'Lavender' },
              { id: 'dark', label: 'Plum Night' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: MochiStageTheme; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateMochi({ stageTheme: opt.id })}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all ${
                mCfg.stageTheme === opt.id
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mochi Jump & Bounce Intensity */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
            Mochi Jump &amp; Bounce
          </span>
          <span className="text-[10px] text-zinc-400 font-mono">
            {mCfg.bounceIntensity === 0 ? '0.0× (Off)' : `${mCfg.bounceIntensity.toFixed(1)}×`}
          </span>
        </div>
        <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
          <input
            type="range"
            aria-label="Mochi Jump and Bounce Intensity"
            min={0}
            max={2.0}
            step={0.1}
            value={mCfg.bounceIntensity}
            onChange={e => updateMochi({ bounceIntensity: parseFloat(e.target.value) })}
            className={SPECIAL_SLIDER_CLASS}
          />
        </div>
      </div>

      {/* Style Seed */}
      <SpecialSeedControl
        label="Candy Style Seed"
        seed={mCfg.seed}
        defaultSeed={DEFAULT_MOCHI_LYRICS_CONFIG.seed}
        onChange={seed => updateMochi({ seed })}
      />

      {/* Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Show Mochi Mascot"
          description="Cute blinking mochi face with expressive reactions"
          checked={mCfg.showMochi}
          onChange={val => updateMochi({ showMochi: val })}
        />
        <SpecialToggleRow
          label="Word-Sync Hop"
          description="Parabolic jumps & landing squash synced to lyric words"
          checked={mCfg.wordSyncHop !== false}
          onChange={val => updateMochi({ wordSyncHop: val })}
        />
        <SpecialToggleRow
          label="Mixed Candy Styles"
          description="Mix 8 playful fonts, strokes, pills, waves & gradients"
          checked={mCfg.mixedStyles}
          onChange={val => updateMochi({ mixedStyles: val })}
        />
        <SpecialToggleRow
          label="Pastel Pill Visualizer"
          description="Show rainbow rounded bars along the bottom"
          checked={mCfg.showBars}
          onChange={val => updateMochi({ showBars: val })}
        />
        <SpecialToggleRow
          label="Top Title & Time Pill"
          description="Show track title and rounded time badge"
          checked={mCfg.showHud}
          onChange={val => updateMochi({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album cover behind the pastel stage"
          checked={mCfg.coverBackdrop}
          onChange={val => updateMochi({ coverBackdrop: val })}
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

export const mochiLyricsPreset: SpecialPresetDefinition = {
  id: 'special_mochi_lyrics',
  label: 'Mochi Lyrics ✨',
  shortLabel: 'Mochi Lyrics',
  description:
    'Playful pastel visualizer with a bouncing blinking mochi face, 8 mixed candy word styles, and pill bar visualizer.',
  recommendedFps: 60,
  bitrateMultiplier: 1.4,
  renderFrame: renderMochiLyricsFrame,
  SettingsPanel: MochiLyricsSettingsPanel,
  preloadAssets: async () => {
    await ensureMochiFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.mochiLyrics && typeof rawSpecialPresets.mochiLyrics === 'object'
        ? rawSpecialPresets.mochiLyrics
        : {};
    const validThemes: readonly MochiStageTheme[] = ['light', 'dark', 'shared'];
    const bounceNum = Number(src.bounceIntensity);

    return {
      mochiLyrics: {
        stageTheme: validThemes.includes(src.stageTheme)
          ? src.stageTheme
          : DEFAULT_MOCHI_LYRICS_CONFIG.stageTheme,
        showMochi:
          src.showMochi !== undefined
            ? Boolean(src.showMochi)
            : DEFAULT_MOCHI_LYRICS_CONFIG.showMochi,
        showBars:
          src.showBars !== undefined ? Boolean(src.showBars) : DEFAULT_MOCHI_LYRICS_CONFIG.showBars,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_MOCHI_LYRICS_CONFIG.showHud,
        mixedStyles:
          src.mixedStyles !== undefined
            ? Boolean(src.mixedStyles)
            : DEFAULT_MOCHI_LYRICS_CONFIG.mixedStyles,
        wordSyncHop:
          src.wordSyncHop !== undefined
            ? Boolean(src.wordSyncHop)
            : DEFAULT_MOCHI_LYRICS_CONFIG.wordSyncHop,
        bounceIntensity: clamp(
          Number.isFinite(bounceNum)
            ? Math.round(bounceNum * 10) / 10
            : DEFAULT_MOCHI_LYRICS_CONFIG.bounceIntensity,
          0,
          2.0
        ),
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_MOCHI_LYRICS_CONFIG.coverBackdrop,
        seed: sanitizeSpecialSeed(src.seed, DEFAULT_MOCHI_LYRICS_CONFIG.seed),
      } satisfies MochiLyricsSpecialConfig,
    };
  },
};
