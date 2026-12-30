import React from 'react';
import { Layout } from '../components/Icons';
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
  DEFAULT_LYRIC_POSTER_CONFIG,
  type LyricPosterMotion,
  type LyricPosterPalette,
  type LyricPosterSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

// ── Constants & Design Tokens (Lyric Poster) ─────────────────────────────────

type PosterFontSpec = {
  weight: string;
  style: string;
  family: string;
  upper: boolean;
};

const POSTER_FONTS: readonly PosterFontSpec[] = [
  {
    weight: '900',
    style: 'normal',
    family: `"Big Shoulders Display", "Anton", "Oswald", Impact, "Noto Sans Arabic", "Open Sans", sans-serif`,
    upper: true,
  },
  {
    weight: '800',
    style: 'normal',
    family: `"Unbounded", "Archivo Black", "Space Grotesk", "Arial Black", "Noto Sans Arabic", "Open Sans", sans-serif`,
    upper: true,
  },
  {
    weight: '400',
    style: 'italic',
    family: `"Instrument Serif", "Playfair Display", Georgia, "Noto Sans Arabic", "Open Sans", serif`,
    upper: false,
  },
];

// [bg, fg, accent]
const POSTER_PALETTES: ReadonlyArray<readonly [string, string, string]> = [
  ['#1f2fd1', '#ffffff', '#ffd23f'], // 0: Cobalt
  ['#32103a', '#ffe4ef', '#ff6fae'], // 1: Plum
  ['#e8ecef', '#11141b', '#2f55ff'], // 2: Paper
  ['#0e3f35', '#e9f6d2', '#ffb000'], // 3: Pine
  ['#e8432a', '#fff4e6', '#1c0d0a'], // 4: Tomato
];

const PALETTE_INDEX_MAP: Record<Exclude<LyricPosterPalette, 'auto' | 'shared'>, number> = {
  cobalt: 0,
  plum: 1,
  paper: 2,
  pine: 3,
  tomato: 4,
};

const MOTION_INDEX_MAP: Record<Exclude<LyricPosterMotion, 'random'>, number> = {
  rise: 0,
  slam: 1,
  wipe: 2,
  flip: 3,
  focus: 4,
  slide: 5,
};

const MONO_FONT = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

// ── Local Bundled Font Loader (Offline-First, CDN Fallback If Missing) ──────

let posterFontsPromise: Promise<void> | null = null;
let posterFontEpoch = 0;

function ensurePosterFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (posterFontsPromise) return posterFontsPromise;

  posterFontsPromise = (async () => {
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
            document.fonts.load('900 48px "Big Shoulders Display"', 'AaBbZz'),
            document.fonts.load('800 48px "Unbounded"', 'AaBbZz'),
            document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          ]),
          new Promise<PromiseSettledResult<FontFace[]>[]>(resolve =>
            setTimeout(() => resolve([]), 1800)
          ),
        ]);
        return (
          results.length === 3 &&
          results.every(r => r.status === 'fulfilled' && r.value.length > 0 && r.value.every(f => f.status === 'loaded'))
        );
      };

      if (await loadTargets()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (!document.getElementById('lyric-poster-fonts')) {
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
        link.id = 'lyric-poster-fonts';
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href =
          'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&family=Instrument+Serif:ital@1&family=Unbounded:wght@800&display=swap';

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
            document.fonts.load('900 48px "Big Shoulders Display"', 'AaBbZz'),
            document.fonts.load('800 48px "Unbounded"', 'AaBbZz'),
            document.fonts.load('italic 400 48px "Instrument Serif"', 'AaBbZz'),
          ]),
          new Promise<void>(resolve => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // Fallback to locally bundled fonts silently
    } finally {
      posterFontEpoch++;
      compositionCache.clear();
    }
  })();

  return posterFontsPromise;
}

// ── Deterministic Mulberry32 PRNG ────────────────────────────────────────────

function makeRng(seedInput: number): () => number {
  let a = seedInput | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function posterFontCss(f: PosterFontSpec, sizePx: number): string {
  return `${f.style} ${f.weight} ${Math.max(8, sizePx).toFixed(1)}px ${f.family}`;
}

function easeOutQuart(p: number): number {
  const c = clamp(p, 0, 1);
  return 1 - Math.pow(1 - c, 4);
}

// ── Config Helper ────────────────────────────────────────────────────────────

function getPosterConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): LyricPosterSpecialConfig {
  const raw = rcConfig?.specialPresets?.lyricPoster;
  if (!raw) return DEFAULT_LYRIC_POSTER_CONFIG;
  return { ...DEFAULT_LYRIC_POSTER_CONFIG, ...raw };
}

// ── Poster Composition Engine (Cached per Line / Size / Seed) ────────────────

interface PosterWord {
  s: string;
  k: number;
  f: PosterFontSpec;
  size: number;
  x: number;
  y: number;
  w: number;
  a: number;
  d: number;
  hero: boolean;
  outline: boolean;
}

interface ComposedPoster {
  words: PosterWord[];
  count: number;
  motionIdx: number;
  palIdx: number;
}

function pickPosterPaletteIndex(seed: number, lineIdx: number): number {
  const r = makeRng(seed * 997 + lineIdx * 131 + 7919);
  return (r() * POSTER_PALETTES.length) | 0;
}

const compositionCache = new Map<string, ComposedPoster>();

function composePosterLine(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  line: AdaptedSpecialLine,
  cleanWordTexts: string[],
  lineIdx: number,
  W: number,
  H: number,
  seed: number,
  textScale: number,
  allowOutline: boolean,
  respectUserCase: boolean,
  safeTopFrac: number,
  safeBottomFrac: number,
  userAlign: 'left' | 'center' | 'right' | undefined,
  forceFontFamily: string | null
): ComposedPoster {
  const fontsReady = typeof document !== 'undefined' ? document.fonts?.status || 'loaded' : 'ssr';
  const cacheKey = [
    posterFontEpoch,
    fontsReady,
    lineIdx,
    cleanWordTexts.join(' '),
    Math.round(W),
    Math.round(H),
    seed,
    textScale.toFixed(2),
    allowOutline ? 1 : 0,
    respectUserCase ? 1 : 0,
    safeTopFrac.toFixed(2),
    safeBottomFrac.toFixed(2),
    userAlign || 'auto',
    forceFontFamily || '',
  ].join('|');

  const hit = compositionCache.get(cacheKey);
  if (hit) return hit;

  const r = makeRng(seed * 997 + lineIdx * 131);
  if (!cleanWordTexts.length) {
    return { words: [], count: 0, motionIdx: 0, palIdx: 0 };
  }

  const hero = cleanWordTexts.reduce(
    (best, w, k) => (w.length + r() * 3 > cleanWordTexts[best].length + 1.5 ? k : best),
    0
  );

  const rows: number[][] = [];
  let row: number[] = [];
  cleanWordTexts.forEach((_w, k) => {
    if (k === hero) {
      if (row.length) rows.push(row);
      rows.push([k]);
      row = [];
      return;
    }
    row.push(k);
    const joined = row.map(n => cleanWordTexts[n]).join(' ');
    if (joined.length && (r() < 0.4 || joined.length > 11)) {
      rows.push(row);
      row = [];
    }
  });
  if (row.length) rows.push(row);

  const mainFontIdx = r() < 0.5 ? 0 : 1;
  const alignMode =
    userAlign === 'left' ? 0 : userAlign === 'right' ? 2 : userAlign === 'center' ? 1 : (r() * 3) | 0;
  const maxW = W * 0.84;
  const availTop = H * safeTopFrac;
  const availH = Math.max(H * 0.35, H * (1 - safeTopFrac - safeBottomFrac));

  const customOverrideFont = (idx: number): PosterFontSpec => {
    const base = POSTER_FONTS[idx];
    if (!forceFontFamily) return base;
    return { ...base, family: forceFontFamily };
  };

  const built = rows.map(ids => {
    const isHero = ids[0] === hero;
    const fIdx = isHero ? mainFontIdx : r() < 0.45 ? 2 : mainFontIdx;
    const f = customOverrideFont(fIdx);

    const items = ids.map(k => {
      // Honor explicit user textCase overrides; otherwise use the poster font's natural case
      const s = !respectUserCase && f.upper ? cleanWordTexts[k].toUpperCase() : cleanWordTexts[k];
      ctx.font = posterFontCss(f, 100);
      const m = ctx.measureText(s);
      return { k, s, baseW: Math.max(1, m.width), w: 0, a: 0, d: 0 };
    });

    const totalBase =
      items.reduce((acc, x) => acc + x.baseW, 0) + Math.max(0, items.length - 1) * 24;
    // Apply textScale to target height FIRST, then strictly clamp to maxW so text never overflows horizontally
    const desiredSize = availH * (isHero ? 0.52 : 0.24) * textScale;
    const widthFitSize = (maxW / Math.max(1, totalBase)) * 100;
    const size = Math.max(12, Math.min(widthFitSize, desiredSize));

    ctx.font = posterFontCss(f, size);
    items.forEach(x => {
      const m = ctx.measureText(x.s);
      x.w = Math.max(1, m.width);
      // Avoid `||` so legitimate 0px descenders (e.g. "ALL") aren't inflated with fake padding
      x.a =
        typeof m.actualBoundingBoxAscent === 'number' && m.actualBoundingBoxAscent > 0
          ? m.actualBoundingBoxAscent
          : size * 0.78;
      x.d =
        typeof m.actualBoundingBoxDescent === 'number' && m.actualBoundingBoxDescent >= 0
          ? m.actualBoundingBoxDescent
          : size * 0.16;
    });

    const gap = size * 0.24;
    const rowWidth =
      items.reduce((acc, x) => acc + x.w, 0) + Math.max(0, items.length - 1) * gap;

    return {
      items,
      f,
      size,
      isHero,
      gap,
      rowWidth,
      a: Math.max(...items.map(x => x.a)),
      d: Math.max(...items.map(x => x.d)),
    };
  });

  const rowGap = H * 0.025;
  const totalTall =
    built.reduce((acc, b) => acc + b.a + b.d, 0) + rowGap * Math.max(0, built.length - 1);
  const maxRowW = Math.max(...built.map(b => b.rowWidth), 1);
  const fitK = Math.min(
    1,
    availH / Math.max(1, totalTall),
    maxW / maxRowW
  );
  let y = availTop + (availH - totalTall * fitK) / 2;

  const lineIsRtl = isRtlText(cleanWordTexts.join(' '));
  const out: PosterWord[] = [];
  for (const b of built) {
    const rw = b.rowWidth * fitK;
    let x = alignMode === 0 ? W * 0.08 : alignMode === 1 ? (W - rw) / 2 : W * 0.92 - rw;
    y += b.a * fitK;
    const visItems = reorderWordsVisually(b.items, it => it.s, lineIsRtl);
    for (const vw of visItems) {
      const it = vw.item;
      out.push({
        s: it.s,
        k: it.k,
        f: b.f,
        size: b.size * fitK,
        x: x + (it.w * fitK) / 2,
        y,
        w: it.w * fitK,
        a: it.a * fitK,
        d: it.d * fitK,
        hero: b.isHero,
        outline: allowOutline && !b.isHero && r() < 0.14,
      });
      x += (it.w + b.gap) * fitK;
    }
    y += (b.d + rowGap) * fitK;
  }

  const composed: ComposedPoster = {
    words: out,
    count: cleanWordTexts.length,
    motionIdx: (r() * 6) | 0,
    palIdx: pickPosterPaletteIndex(seed, lineIdx),
  };

  if (compositionCache.size > 160) {
    const oldest = compositionCache.keys().next().value;
    if (oldest) compositionCache.delete(oldest);
  }
  compositionCache.set(cacheKey, composed);
  return composed;
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderLyricPosterFrame(rc: SpecialPresetRenderContext) {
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

  const pCfg = getPosterConfig(renderConfig);
  const common = getCommonConfig(renderConfig);
  const { theme, accent: sharedAccent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.55, 1.55);
  const reactivity = clamp(
    Number.isFinite(Number(pCfg.reactivity)) ? Number(pCfg.reactivity) : 1.0,
    0,
    2.0
  );
  const respectUserCase = Boolean(renderConfig.textCase && renderConfig.textCase !== 'none');

  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase || 'none');
  const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
  const activeLines = adapted.filter(l => !(l.isBg && bgVocalMode === 'always-hide'));

  // Prioritize main lyrics over background vocals AND jump immediately to the next overlapping main line
  const resolvedLine = resolveActiveSpecialLineIndex(activeLines, time, { useWordBounds: true });
  const activeIdx = resolvedLine.activeIdx;
  const lastLineIdx = resolvedLine.lastLineIdx;
  const line = activeIdx >= 0 ? activeLines[activeIdx] : null;
  const lineBounds = resolvedLine.bounds
    ? { start: resolvedLine.bounds.start, end: resolvedLine.effectiveEnd }
    : null;
  const seed = sanitizeSpecialSeed(pCfg.seed, DEFAULT_LYRIC_POSTER_CONFIG.seed);

  // Extract filtered words consistently so word timing indices ALWAYS match layout word indices
  const cleanLineWords = line
    ? line.words
        .map(w => ({ ...w, cleanText: w.text.replace(/\s+/g, ' ').trim() }))
        .filter(w => w.cleanText.length > 0)
    : [];
  const cleanWordTexts =
    cleanLineWords.length > 0
      ? cleanLineWords.map(w => w.cleanText)
      : line
        ? line.text.split(/\s+/).filter(Boolean)
        : [];

  const forceFont =
    common.fontPreset === 'app' && (customFontName || renderConfig.fontFamily)
      ? ensureRtlFontFallback(
          renderConfig.fontFamily === 'CustomFont'
            ? `'CustomFont', sans-serif`
            : renderConfig.fontFamily,
          true,
          true
        )
      : null;

  const safeTopFrac = pCfg.showHud ? 0.11 : 0.08;
  const safeBottomFrac = pCfg.showBars ? 0.14 : 0.08;

  const composed =
    line && activeIdx >= 0
      ? composePosterLine(
          ctx,
          line,
          cleanWordTexts,
          activeIdx,
          W,
          H,
          seed,
          textScale,
          pCfg.allowOutline,
          respectUserCase,
          safeTopFrac,
          safeBottomFrac,
          undefined,
          forceFont
        )
      : null;

  // Determine Palette [bg, fg, accent] — stable across short pauses between lines
  let bg = '#1f2fd1';
  let fg = '#ffffff';
  let acc = '#ffd23f';
  let isLightBg = false;

  if (pCfg.palette === 'shared') {
    bg = theme.bgTop;
    fg = theme.titleColor;
    acc = sharedAccent;
    isLightBg = Boolean(theme.light);
  } else if (pCfg.palette === 'auto') {
    const finalPalIdx =
      composed !== null
        ? composed.palIdx
        : lastLineIdx >= 0
          ? pickPosterPaletteIndex(seed, lastLineIdx)
          : Math.abs(seed) % POSTER_PALETTES.length;
    const pal = POSTER_PALETTES[finalPalIdx];
    [bg, fg, acc] = pal;
    isLightBg = finalPalIdx === PALETTE_INDEX_MAP.paper;
  } else {
    const pIdx = PALETTE_INDEX_MAP[pCfg.palette];
    const pal = POSTER_PALETTES[pIdx];
    [bg, fg, acc] = pal;
    isLightBg = pIdx === PALETTE_INDEX_MAP.paper;
  }

  // Multi-band sensitive audio energy scaled by reactivity (0 = completely calm/off)
  let rawAudio = 0;
  if (liveBars && liveBars.length > 0) {
    const n = liveBars.length;
    const bEnd = Math.max(1, Math.floor(n * 0.2));
    const mEnd = Math.max(bEnd + 1, Math.floor(n * 0.55));
    let lowSum = 0;
    let midSum = 0;
    for (let i = 0; i < bEnd; i++) lowSum += liveBars[i];
    for (let i = bEnd; i < mEnd; i++) midSum += liveBars[i];
    rawAudio = clamp((lowSum / bEnd) * 0.68 + (midSum / (mEnd - bEnd)) * 0.32, 0, 1);
  } else if (staticPeaks && staticPeaks.length > 0 && duration > 0) {
    const pIdx = Math.floor(clamp(time / duration, 0, 0.999) * staticPeaks.length);
    rawAudio = clamp(staticPeaks[pIdx] * 0.78, 0, 1);
  } else {
    rawAudio = Math.pow(1 - ((time * 2) % 1), 3) * 0.38;
  }
  const bass = reactivity <= 0 ? 0 : clamp(Math.pow(rawAudio * 1.25, 0.8) * reactivity, 0, 2.0);

  ctx.save();

  // 1. Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (pCfg.coverBackdrop && coverImg && coverImgWidth > 0 && coverImgHeight > 0) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        common.bgBlur,
        isLightBg ? 1.12 : 0.45,
        1.15,
        isLightBg ? 0.22 : 0.28
      );
      ctx.fillStyle = hexToRgba(bg, isLightBg ? 0.68 : 0.55);
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Bottom 64-bar equalizer strip
  if (pCfg.showBars) {
    const barCount = 64;
    const totalW = W * 0.84;
    const startX = W * 0.08;
    const slotW = totalW / barCount;
    const barW = slotW * 0.45;
    const maxBarH = H * 0.055 * reactivity;
    const baseY = H * 0.95;

    ctx.fillStyle = hexToRgba(fg, 0.92);
    for (let b = 0; b < barCount; b++) {
      let v = 0;
      if (reactivity > 0) {
        if (liveBars && liveBars.length > 0) {
          const srcIdx = Math.floor((b / barCount) * liveBars.length);
          v = clamp(liveBars[srcIdx], 0.03, 1);
        } else if (staticPeaks && staticPeaks.length > 0) {
          const srcIdx = Math.floor((b / barCount) * staticPeaks.length);
          v = clamp(staticPeaks[srcIdx] * (0.65 + 0.35 * Math.sin(time * 4 + b * 0.5)), 0.04, 1);
        } else {
          v = 0.12 + 0.1 * Math.sin(time * 4 + b * 0.5);
        }
      }
      const bh = v * maxBarH + 2;
      ctx.fillRect(startX + b * slotW, baseY - bh, barW, bh);
    }
  }

  // 3. Optional minimalist corner HUD
  if (pCfg.showHud) {
    const padX = W * 0.08;
    const padY = H * 0.048;
    const hudFs = Math.max(10, Math.round(Math.min(W, H) * 0.017));
    ctx.save();
    ctx.font = `500 ${hudFs}px ${MONO_FONT}`;
    ctx.fillStyle = hexToRgba(fg, 0.65);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const metaStr = [metadata.title, metadata.artist].filter(Boolean).join(' — ');
    if (metaStr) drawEllipsisText(ctx, metaStr.toUpperCase(), padX, padY, W * 0.55);

    ctx.textAlign = 'right';
    const timeStr =
      duration > 0
        ? `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`
        : formatClipTime(time);
    ctx.fillText(timeStr, W - padX, padY);
    ctx.restore();
  }

  // 4. Composed Animated Poster Typography
  if (line && lineBounds && composed && composed.words.length > 0) {
    const lineIsRtl = isRtlText(line.text);
    const lStart = lineBounds.start;
    const lEnd = lineBounds.end;
    const len = Math.max(0.25, lEnd - lStart);
    const fadeOutDur = Math.min(0.22, len * 0.3);
    const out = clamp((time - (lEnd - fadeOutDur)) / Math.max(0.05, fadeOutDur), 0, 1);
    const m = pCfg.motion === 'random' ? composed.motionIdx : MOTION_INDEX_MAP[pCfg.motion];
    const step = Math.min(0.32, (len * 0.6) / Math.max(1, composed.count));

    for (const w of composed.words) {
      const timedStart = cleanLineWords[w.k]?.start;
      const rawAt = timedStart !== undefined ? timedStart : lStart + w.k * step;
      const at = clamp(rawAt, lStart, Math.max(lStart, lEnd - 0.12));
      const p = clamp((time - at) / 0.45, 0, 1);
      if (p <= 0) continue;

      const wordDirRtl = isRtlText(w.s, lineIsRtl);
      const e = easeOutQuart(p);
      const q = 1 - e;
      const h = w.a + w.d;
      const padClipX = Math.max(8, w.size * 0.24);
      const padClipY = Math.max(8, w.size * 0.16);

      ctx.save();
      ctx.translate(w.x, w.y - out * out * H * 0.05);
      ctx.globalAlpha = clamp(p * 3, 0, 1) * (1 - out);

      // 6 Poster Entrance Motions
      if (m === 0) {
        // Rise (masked baseline reveal with generous italic overhang padding)
        ctx.beginPath();
        ctx.rect(-w.w / 2 - padClipX, -w.a - padClipY, w.w + padClipX * 2, h + padClipY * 2);
        ctx.clip();
        ctx.translate(0, q * (h + padClipY));
      } else if (m === 1) {
        // Slam (big scale + tilt)
        const s = 1 + q * 1.2;
        ctx.translate(0, -w.a / 2);
        ctx.scale(s, s);
        ctx.rotate(q * (w.k % 2 ? 0.12 : -0.12));
        ctx.translate(0, w.a / 2);
      } else if (m === 2) {
        // Wipe (horizontal clip reveal with italic tail headroom; right-to-left for RTL words)
        const fullClipW = w.w + padClipX * 2;
        const clipW = fullClipW * e;
        ctx.beginPath();
        ctx.rect(
          wordDirRtl ? -w.w / 2 - padClipX + (fullClipW - clipW) : -w.w / 2 - padClipX,
          -w.a - padClipY,
          clipW,
          h + padClipY * 2
        );
        ctx.clip();
      } else if (m === 3) {
        // Flip (vertical squash reveal)
        ctx.translate(0, -w.a / 2);
        ctx.scale(1, Math.max(0.02, e));
        ctx.translate(0, w.a / 2);
      } else if (m === 4) {
        // Focus (blur sharpen)
        if (q > 0.01) {
          ctx.filter = `blur(${(q * w.size * 0.12).toFixed(1)}px)`;
        }
      } else if (m === 5) {
        // Slide (alternating horizontal sweep)
        ctx.translate((w.k % 2 ? 1 : -1) * q * W * 0.25, 0);
      }

      if (w.hero && pCfg.bassPulse && reactivity > 0) {
        const s = 1 + bass * 0.065;
        ctx.scale(s, s);
      }

      ctx.font = posterFontCss(w.f, w.size);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      setCanvasDirection(ctx, wordDirRtl);

      if (w.outline) {
        ctx.strokeStyle = fg;
        ctx.lineWidth = Math.max(1, w.size * 0.018);
        ctx.lineJoin = 'round';
        ctx.strokeText(w.s, 0, 0);
      } else {
        ctx.fillStyle = w.hero ? acc : fg;
        ctx.fillText(w.s, 0, 0);
      }

      ctx.restore();
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const LyricPosterSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const pCfg: LyricPosterSpecialConfig = {
    ...DEFAULT_LYRIC_POSTER_CONFIG,
    ...(sp.lyricPoster || {}),
  };

  const updatePoster = (patch: Partial<LyricPosterSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        lyricPoster: {
          ...pCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layout size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Lyric Poster Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Animated typographic posters with hero words &amp; bold palettes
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

      {/* Motion */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Entrance Motion</span>
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'random', label: 'Random' },
              { id: 'rise', label: 'Rise' },
              { id: 'slam', label: 'Slam' },
              { id: 'wipe', label: 'Wipe' },
              { id: 'flip', label: 'Flip' },
              { id: 'focus', label: 'Focus' },
              { id: 'slide', label: 'Slide' },
            ] as ReadonlyArray<{ id: LyricPosterMotion; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updatePoster({ motion: opt.id })}
              className={`py-1.5 px-1 rounded-lg border text-[10px] font-medium transition-all ${
                opt.id === 'random' ? 'col-span-2' : ''
              } ${
                pCfg.motion === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Color Palette */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Poster Palette</span>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              {
                id: 'auto',
                label: 'Auto',
                bg: 'linear-gradient(120deg, #1f2fd1 0 33%, #e8432a 33% 66%, #0e3f35 66% 100%)',
              },
              { id: 'cobalt', label: 'Cobalt', bg: 'linear-gradient(120deg, #1f2fd1 0 65%, #ffd23f 65%)' },
              { id: 'plum', label: 'Plum', bg: 'linear-gradient(120deg, #32103a 0 65%, #ff6fae 65%)' },
              { id: 'paper', label: 'Paper', bg: 'linear-gradient(120deg, #e8ecef 0 65%, #2f55ff 65%)' },
              { id: 'pine', label: 'Pine', bg: 'linear-gradient(120deg, #0e3f35 0 65%, #ffb000 65%)' },
              { id: 'tomato', label: 'Tomato', bg: 'linear-gradient(120deg, #e8432a 0 65%, #1c0d0a 65%)' },
              { id: 'shared', label: 'Theme', bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50%)' },
            ] as ReadonlyArray<{ id: LyricPosterPalette; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updatePoster({ palette: sw.id })}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                sw.id === 'auto' ? 'col-span-2' : ''
              } ${
                pCfg.palette === sw.id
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

      {/* Audio Reactivity Slider */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
            Audio Reactivity
          </span>
          <span className="text-[10px] text-zinc-400 font-mono">
            {pCfg.reactivity === 0 ? '0.0× (Off)' : `${pCfg.reactivity.toFixed(1)}×`}
          </span>
        </div>
        <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
          <input
            type="range"
            aria-label="Lyric Poster Audio Reactivity"
            min={0}
            max={2.0}
            step={0.1}
            value={pCfg.reactivity}
            onChange={e => updatePoster({ reactivity: parseFloat(e.target.value) })}
            className={SPECIAL_SLIDER_CLASS}
          />
        </div>
      </div>

      {/* Layout Seed */}
      <SpecialSeedControl
        label="Poster Layout Seed"
        seed={pCfg.seed}
        defaultSeed={DEFAULT_LYRIC_POSTER_CONFIG.seed}
        onChange={seed => updatePoster({ seed })}
      />

      {/* Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Equalizer Bar Strip"
          description="Show 64 minimal audio bars along the bottom edge"
          checked={pCfg.showBars}
          onChange={val => updatePoster({ showBars: val })}
        />
        <SpecialToggleRow
          label="Hero Bass Pulse"
          description="Scale hero words subtly on bass hits"
          checked={pCfg.bassPulse}
          onChange={val => updatePoster({ bassPulse: val })}
        />
        <SpecialToggleRow
          label="Outlined Supporting Words"
          description="Occasionally style non-hero words as clean strokes"
          checked={pCfg.allowOutline}
          onChange={val => updatePoster({ allowOutline: val })}
        />
        <SpecialToggleRow
          label="Corner Track HUD"
          description="Show subtle title & timestamp along top margin"
          checked={pCfg.showHud}
          onChange={val => updatePoster({ showHud: val })}
        />
        <SpecialToggleRow
          label="Cover Art Backdrop"
          description="Blend blurred album cover subtly beneath poster color"
          checked={pCfg.coverBackdrop}
          onChange={val => updatePoster({ coverBackdrop: val })}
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

export const lyricPosterPreset: SpecialPresetDefinition = {
  id: 'special_lyric_poster',
  label: 'Lyric Poster ✨',
  shortLabel: 'Lyric Poster',
  description:
    'Bold typographic poster visualizer turning each lyric line into a stacked editorial print with 5 color palettes and 6 motions.',
  recommendedFps: 60,
  bitrateMultiplier: 1.4,
  renderFrame: renderLyricPosterFrame,
  SettingsPanel: LyricPosterSettingsPanel,
  preloadAssets: async () => {
    await ensurePosterFonts();
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.lyricPoster && typeof rawSpecialPresets.lyricPoster === 'object'
        ? rawSpecialPresets.lyricPoster
        : {};
    const validMotions: readonly LyricPosterMotion[] = [
      'random',
      'rise',
      'slam',
      'wipe',
      'flip',
      'focus',
      'slide',
    ];
    const validPalettes: readonly LyricPosterPalette[] = [
      'auto',
      'cobalt',
      'plum',
      'paper',
      'pine',
      'tomato',
      'shared',
    ];

    const reactNum = Number(src.reactivity);

    return {
      lyricPoster: {
        motion: validMotions.includes(src.motion)
          ? src.motion
          : DEFAULT_LYRIC_POSTER_CONFIG.motion,
        palette: validPalettes.includes(src.palette)
          ? src.palette
          : DEFAULT_LYRIC_POSTER_CONFIG.palette,
        showBars:
          src.showBars !== undefined ? Boolean(src.showBars) : DEFAULT_LYRIC_POSTER_CONFIG.showBars,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_LYRIC_POSTER_CONFIG.showHud,
        bassPulse:
          src.bassPulse !== undefined
            ? Boolean(src.bassPulse)
            : DEFAULT_LYRIC_POSTER_CONFIG.bassPulse,
        allowOutline:
          src.allowOutline !== undefined
            ? Boolean(src.allowOutline)
            : DEFAULT_LYRIC_POSTER_CONFIG.allowOutline,
        coverBackdrop:
          src.coverBackdrop !== undefined
            ? Boolean(src.coverBackdrop)
            : DEFAULT_LYRIC_POSTER_CONFIG.coverBackdrop,
        reactivity: clamp(
          Number.isFinite(reactNum)
            ? Math.round(reactNum * 10) / 10
            : DEFAULT_LYRIC_POSTER_CONFIG.reactivity,
          0,
          2.0
        ),
        seed: sanitizeSpecialSeed(src.seed, DEFAULT_LYRIC_POSTER_CONFIG.seed),
      } satisfies LyricPosterSpecialConfig,
    };
  },
};
