import React, { useRef } from 'react';
import { Palette, RefreshCw, RotateCcw, Sliders, Trash2, Upload } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawBlurBackdrop,
  drawEllipsisText,
  easeOutCubic,
  formatClipTime,
  getCommonConfig,
  hexToRgba,
  isRtlText,
  normalizeHex6,
  resolveActiveSpecialLineIndex,
  resolveThemeAndAccent,
  setCanvasDirection,
  splitGraphemesSafe,
  type AdaptedSpecialLine,
} from './shared';
import {
  SPECIAL_SLIDER_CLASS,
  SpecialSharedSettings,
  SpecialToggleRow,
} from './SpecialSharedSettings';
import {
  DEFAULT_CONTEXT_MARK_EMOJIS,
  type ContextSansAnimation,
  type ContextSansBaseConfig,
  type ContextSansMarkStyle,
  type ContextSansOriginalLabel,
  type ContextSansStageTheme,
  type ContextSansUnderlineEffect,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

// ── Shared Tokens & Helpers for OpenType calt/COLR Font Presets ──────────────

export const PLAIN_CONTEXT_FONT_FAMILY = '"Inter", ui-sans-serif, system-ui, sans-serif';

export const CONTEXT_UNDERLINE_SWATCHES: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'Editorial Red', color: '#c9323a' },
  { label: 'Slop Red', color: '#fa2b40' },
  { label: 'Highlight Yellow', color: '#facc15' },
  { label: 'Amber', color: '#e8a33d' },
  { label: 'Cobalt', color: '#2f55ff' },
  { label: 'Emerald', color: '#10b981' },
  { label: 'Violet', color: '#8b5cf6' },
  { label: 'Rose', color: '#ec4899' },
  { label: 'White', color: '#ffffff' },
  { label: 'Ink Black', color: '#12101a' },
];

function resolveReadableHighlight(color: string, isLightBg: boolean, fallbackInk: string): string {
  const clean = normalizeHex6(color, fallbackInk).slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (!isLightBg && lum < 0.18) return fallbackInk;
  if (isLightBg && lum > 0.88) return fallbackInk;
  return `#${clean}`;
}

export interface ContextResolvedPalette {
  paper: string;
  ink: string;
  soft: string;
  line: string;
  pillBg: string;
  highlight: string;
  isLight: boolean;
}

export interface OriginalHighlightSegment {
  text: string;
  highlighted: boolean;
}

export interface ContextSentenceSlice {
  /** Text from preceding `<p>` line(s) in the same sentence (empty if line starts a sentence). */
  prefix: string;
  /** Text from following `<p>` line(s) in the same sentence (empty if line ends a sentence). */
  suffix: string;
}

export interface ContextVariantHooks {
  /** Unique cache key namespace for this font/variant (e.g., `'sopan'`, `'slop'`, `'slop-id'`). */
  cacheKey: string;
  /** Display name in header & status pill (e.g., `'Sopan Sans'`, `'Slop Sans'`). */
  fontLabel: string;
  /** Exact `@font-face` family name (e.g., `'Sopan Sans'`). */
  fontFaceFamily: string;
  /** CSS font stack for rendering the hero line. */
  heroFontStack: string;
  /** Optional override font family for JS-rewritten hero & original text (e.g. Custom Sans). */
  heroDisplayFont?: string;
  /** Default subtitle on right side of header when track metadata is empty. */
  defaultHeaderRight: string;
  /** Default underline hex color for light mode. */
  defaultUnderlineLight: string;
  /** Default underline hex color for dark mode. */
  defaultUnderlineDark?: string;
  /** Optional linear gradient [startHex, endHex] for vector wave squiggle (e.g. Kasar Sans Flame mode). */
  underlineGradient?: [string, string];
  /** Optional strikethrough on highlighted original segments (e.g., Sopan Sans). */
  strikethroughOriginal?: boolean;
  /** Optional word-level segment builder for the original sub-line (e.g., `Sopan.find()`). */
  buildOriginalSegments?: (
    fullText: string,
    visibleLen: number,
    sentenceCtx?: ContextSentenceSlice
  ) => { segments: OriginalHighlightSegment[]; hasMatches: boolean };
  /** Whether to highlight `squiggleSpans` extracted from the font's COLR layer on the original sub-line. */
  useSquiggleSpanHighlight?: boolean;
  /** Draw COLR underline layer underneath glyphs so descenders (g, p, y) stay crisp on top (e.g. Sawit Sans palm trees). */
  drawSquiggleUnderText?: boolean;
  /**
   * For fonts whose context carries across commas until sentence-ending punctuation
   * (e.g. Sawit Sans `.gov` trigger resets at `.` / `!` / `?`, not `,`), prefer breaking
   * at sentence boundaries before commas when wrapping long lines.
   */
  keepCommaTogether?: boolean;
  /**
   * Extract the COLR underline/icon layer from the OpenType font, but render the
   * foreground text using `PLAIN_CONTEXT_FONT_FAMILY` (`Inter`). Avoids the Windows
   * DirectWrite/Chromium bug in `SawitSans` where COLR base layers draw overlapping `A`s.
   */
  usePlainTextWithColrSquiggle?: boolean;
  /**
   * Optional exact full-line JS rewrite hook (e.g., Sopan Sans `soften.js`).
   * Avoids Chromium Canvas 2D's `ccmp` word-by-word shaping cache dropping
   * multi-word sentence context, while keeping pixel-crisp vector squiggles.
   */
  resolveDisplayLine?: (
    text: string,
    sentenceCtx?: ContextSentenceSlice
  ) => {
    displayText: string;
    spans: Array<{ start: number; end: number }>;
    hasMatches: boolean;
  };
}

export function getContextPalette(
  stageTheme: ContextSansStageTheme,
  underlineColor: string,
  sharedBg: string,
  sharedIsLight: boolean,
  sharedTitle: string,
  sharedSoft: string
): ContextResolvedPalette {
  if (stageTheme === 'dark') {
    const ink = '#f5f0e6';
    return {
      paper: '#111014',
      ink,
      soft: '#9e978b',
      line: '#2a2732',
      pillBg: 'rgba(255, 255, 255, 0.04)',
      highlight: resolveReadableHighlight(underlineColor, false, ink),
      isLight: false,
    };
  }
  if (stageTheme === 'shared') {
    return {
      paper: sharedBg,
      ink: sharedTitle,
      soft: sharedSoft,
      line: sharedIsLight ? 'rgba(18, 16, 26, 0.16)' : 'rgba(255, 255, 255, 0.16)',
      pillBg: sharedIsLight ? 'rgba(18, 16, 26, 0.04)' : 'rgba(255, 255, 255, 0.06)',
      highlight: resolveReadableHighlight(underlineColor, sharedIsLight, sharedTitle),
      isLight: sharedIsLight,
    };
  }
  // Exact warm editorial paper palette from sopansans.clarissabuilds.com
  const ink = '#12101a';
  return {
    paper: '#fcf5e6',
    ink,
    soft: '#6d685c',
    line: '#e4d9c0',
    pillBg: 'rgba(18, 16, 26, 0.025)',
    highlight: resolveReadableHighlight(underlineColor, true, ink),
    isLight: true,
  };
}

// ── Shared Font Registration & Readiness ─────────────────────────────────────

const registeredFontPromises = new Map<string, Promise<void>>();
let interLoadPromise: Promise<void> | null = null;

export function ensureInterBaseFont(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve();
  if (interLoadPromise) return interLoadPromise;
  interLoadPromise = Promise.allSettled([
    document.fonts.load('400 32px "Inter"', 'AaBbZz'),
    document.fonts.load('500 32px "Inter"', 'AaBbZz'),
  ]).then(() => undefined);
  return interLoadPromise;
}

export function ensureContextFontRegistered(
  family: string,
  url: string,
  sampleText = 'AaBbZz what the fuck let that sink in'
): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const key = family.toLowerCase();
  const existing = registeredFontPromises.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const alreadyDeclared = Array.from(document.fonts).some(
        f => f.family.replace(/['"]/g, '').toLowerCase() === key
      );
      if (!alreadyDeclared && typeof FontFace !== 'undefined') {
        const face = new FontFace(family, `url("${url}") format("woff2")`, {
          style: 'normal',
          weight: '400',
          display: 'block',
        });
        document.fonts.add(face);
        await face.load();
      } else {
        await document.fonts.load(`400 48px "${family}"`, sampleText);
      }
      await ensureInterBaseFont();
    } catch {
      // Gracefully fall back to Inter if font fails to load
    }
  })();

  registeredFontPromises.set(key, task);
  return task;
}

const readyFontCache = new Set<string>();

export function isContextFontReady(family: string): boolean {
  const key = family.toLowerCase();
  if (readyFontCache.has(key)) return true;
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const face of document.fonts) {
    if (face.family.replace(/['"]/g, '').toLowerCase() === key) {
      if (face.status === 'loaded') {
        readyFontCache.add(key);
        return true;
      }
      return false;
    }
  }
  return false;
}

// ── Hidden DOM Scratch Canvases + Dual-Pass COLR Layer Separator ─────────────

interface LineLayerEntry {
  key: string;
  width: number;
  height: number;
  baselineY: number;
  padX: number;
  leftAligned: boolean;
  textMask: HTMLCanvasElement | null;
  squiggleMask: HTMLCanvasElement | null;
  hasSquiggle: boolean;
  squiggleSpans: Array<[number, number]>;
  textWidth: number;
  lastUsed: number;
  tintedTextColor?: string;
  tintedTextCanvas?: HTMLCanvasElement;
  tintedSquiggleColor?: string;
  tintedSquiggleCanvas?: HTMLCanvasElement;
}

const MAX_LAYER_CACHE = 96;
const lineLayerCache = new Map<string, LineLayerEntry>();
let scratchHost: HTMLDivElement | null = null;
let scratchA: HTMLCanvasElement | null = null;
let scratchB: HTMLCanvasElement | null = null;
let measureScratch: HTMLCanvasElement | null = null;
let measureScratchCtx: CanvasRenderingContext2D | null = null;
let cacheTick = 0;

function ensureScratchHost(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (scratchHost && scratchHost.isConnected) return scratchHost;
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-99999px;top:-99999px;width:1px;height:1px;overflow:hidden;pointer-events:none;opacity:0;';
  document.body.appendChild(host);
  scratchHost = host;
  return host;
}

/** Dedicated 16x16 never-resized DOM-attached canvas context for `measureText` with `calt` enabled. */
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (measureScratch && measureScratch.isConnected && measureScratchCtx) {
    return measureScratchCtx;
  }
  const canvas = measureScratch || document.createElement('canvas');
  if (!measureScratch) {
    canvas.width = 16;
    canvas.height = 16;
    canvas.style.fontFeatureSettings = '"calt" 1';
    canvas.style.fontVariantLigatures = 'contextual';
    measureScratch = canvas;
  }
  const host = ensureScratchHost();
  if (host && !canvas.isConnected) {
    host.appendChild(canvas);
  }
  measureScratchCtx = canvas.getContext('2d', { willReadFrequently: true });
  return measureScratchCtx;
}

function getScratchCanvas(slot: 'a' | 'b', w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const existing = slot === 'a' ? scratchA : scratchB;
  const canvas = existing || document.createElement('canvas');
  if (!existing) {
    // Chromium Canvas 2D only enables OpenType `calt` (required by SlopSans.woff2 and variants)
    // when the canvas is attached to the DOM with `font-variant-ligatures: contextual`.
    canvas.style.fontFeatureSettings = '"calt" 1';
    canvas.style.fontVariantLigatures = 'contextual';
    if (slot === 'a') scratchA = canvas;
    else scratchB = canvas;
  }
  const host = ensureScratchHost();
  if (host && !canvas.isConnected) {
    host.appendChild(canvas);
  }
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return canvas;
}

function tintMaskCanvas(
  mask: HTMLCanvasElement,
  color: string,
  target?: HTMLCanvasElement
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const out = target || document.createElement('canvas');
  if (out.width !== mask.width) out.width = mask.width;
  if (out.height !== mask.height) out.height = mask.height;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

function extractLineLayers(
  lines: string[],
  fontFamily: string,
  fontSize: number,
  lineHeight: number,
  _maxWidth: number,
  cacheNamespace: string
): LineLayerEntry | null {
  if (typeof document === 'undefined') return null;
  const roundedFs = Math.max(12, Math.round(fontSize));
  const roundedLh = Math.round(lineHeight);
  const leftAligned = lines.length === 1 && !isRtlText(lines[0]);
  const textJoined = lines.join('\n');
  const key = `${cacheNamespace}|${roundedFs}|${roundedLh}|${leftAligned ? 'L' : 'C'}|${textJoined}`;
  const cached = lineLayerCache.get(key);
  if (cached) {
    cached.lastUsed = ++cacheTick;
    return cached;
  }

  const pCtx = getMeasureContext();
  if (!pCtx) return null;
  pCtx.font = `400 ${roundedFs}px ${fontFamily}`;

  let measuredMax = 0;
  for (const ln of lines) {
    const mw = pCtx.measureText(ln).width;
    if (mw > measuredMax) measuredMax = mw;
  }
  const padX = Math.ceil(roundedFs * 0.35);
  const padTop = Math.ceil(roundedFs * 0.38);
  const padBottom = Math.ceil(roundedFs * 0.56);
  // Never clip to viewport maxWidth: keep full unwrapped single-line shaping intact
  // across aspect-ratio/resolution changes so OpenType `calt` preserves cross-line context.
  const w = Math.max(16, Math.min(8192, Math.ceil(measuredMax + padX * 2)));
  const h = Math.max(
    16,
    Math.ceil(padTop + roundedLh * (lines.length - 1) + roundedFs + padBottom)
  );
  const baselineY = Math.round(padTop + roundedFs * 0.86);

  const cA = getScratchCanvas('a', w, h);
  const cB = getScratchCanvas('b', w, h);
  const ctxA = cA?.getContext('2d', { willReadFrequently: true });
  const ctxB = cB?.getContext('2d', { willReadFrequently: true });
  if (!cA || !cB || !ctxA || !ctxB) return null;

  const drawPass = (ctx: CanvasRenderingContext2D, fill: string) => {
    ctx.clearRect(0, 0, w, h);
    ctx.font = `400 ${roundedFs}px ${fontFamily}`;
    ctx.textAlign = leftAligned ? 'left' : 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = fill;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      setCanvasDirection(ctx, isRtlText(ln));
      ctx.fillText(ln, leftAligned ? padX : w / 2, baselineY + i * roundedLh);
    }
  };

  drawPass(ctxA, '#000000');
  drawPass(ctxB, '#ffffff');

  const imgA = ctxA.getImageData(0, 0, w, h);
  const imgB = ctxB.getImageData(0, 0, w, h);
  const dA = imgA.data;
  const dB = imgB.data;

  const textMask = document.createElement('canvas');
  textMask.width = w;
  textMask.height = h;
  const tmCtx = textMask.getContext('2d');

  const squiggleMask = document.createElement('canvas');
  squiggleMask.width = w;
  squiggleMask.height = h;
  const smCtx = squiggleMask.getContext('2d');
  if (!tmCtx || !smCtx) return null;

  const tOut = tmCtx.createImageData(w, h);
  const sOut = smCtx.createImageData(w, h);
  const dt = tOut.data;
  const ds = sOut.data;

  const colHasSquiggle = new Uint8Array(w);
  let hasSquiggle = false;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = rowOff + x * 4;
      const a1 = dA[i + 3];
      if (a1 === 0) continue;

      const a2 = dB[i + 3];
      const alpha = a1 / 255;
      const pr1 = (dA[i] * a1) / 255;
      const pg1 = (dA[i + 1] * a1) / 255;
      const pb1 = (dA[i + 2] * a1) / 255;
      const pr2 = (dB[i] * a2) / 255;
      const pg2 = (dB[i + 1] * a2) / 255;
      const pb2 = (dB[i + 2] * a2) / 255;

      const rawVis = ((pr2 - pr1) + (pg2 - pg1) + (pb2 - pb1)) / 765;
      const textVis = rawVis < 0 ? 0 : rawVis > 1 ? 1 : rawVis;

      let sA = 0;
      let tA = 0;
      if (textVis >= alpha - 0.015) {
        tA = alpha;
        sA = 0;
      } else if (textVis < 0.015) {
        tA = 0;
        sA = alpha;
      } else {
        const d1 = 1 - textVis;
        const rawS = (alpha - textVis) / (d1 > 0.06 ? d1 : 0.06);
        sA = rawS < 0 ? 0 : rawS > 1 ? 1 : rawS;
        const d2 = 1 - sA;
        const rawT = textVis / (d2 > 0.06 ? d2 : 0.06);
        tA = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
      }

      if (tA > 0.01) {
        dt[i] = 255;
        dt[i + 1] = 255;
        dt[i + 2] = 255;
        dt[i + 3] = Math.round(tA * 255);
      }
      if (sA > 0.06) {
        ds[i] = 255;
        ds[i + 1] = 255;
        ds[i + 2] = 255;
        ds[i + 3] = Math.round(sA * 255);
        colHasSquiggle[x] = 1;
        hasSquiggle = true;
      }
    }
  }

  tmCtx.putImageData(tOut, 0, 0);
  smCtx.putImageData(sOut, 0, 0);

  const squiggleSpans: Array<[number, number]> = [];
  if (hasSquiggle && lines.length === 1 && measuredMax > 2) {
    const startX = leftAligned ? padX : (w - measuredMax) / 2;
    let inRun = false;
    let runStart = 0;
    const minGapPx = Math.max(2, Math.round(roundedFs * 0.08));
    let gap = 0;

    for (let x = 0; x < w; x++) {
      if (colHasSquiggle[x]) {
        if (!inRun) {
          inRun = true;
          runStart = x;
        }
        gap = 0;
      } else if (inRun) {
        gap++;
        if (gap > minGapPx) {
          const endX = x - gap;
          if (endX - runStart >= 3) {
            const n0 = clamp((runStart - startX) / measuredMax, 0, 1);
            const n1 = clamp((endX - startX) / measuredMax, 0, 1);
            if (n1 - n0 > 0.015) squiggleSpans.push([n0, n1]);
          }
          inRun = false;
          gap = 0;
        }
      }
    }
    if (inRun) {
      const endX = w - gap - 1;
      if (endX - runStart >= 3) {
        const n0 = clamp((runStart - startX) / measuredMax, 0, 1);
        const n1 = clamp((endX - startX) / measuredMax, 0, 1);
        if (n1 - n0 > 0.015) squiggleSpans.push([n0, n1]);
      }
    }
  }

  if (lineLayerCache.size >= MAX_LAYER_CACHE) {
    let oldestKey: string | null = null;
    let oldestTick = Infinity;
    for (const [k, v] of lineLayerCache) {
      if (v.lastUsed < oldestTick) {
        oldestTick = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) lineLayerCache.delete(oldestKey);
  }

  const entry: LineLayerEntry = {
    key,
    width: w,
    height: h,
    baselineY,
    padX,
    leftAligned,
    textMask,
    squiggleMask: hasSquiggle ? squiggleMask : null,
    hasSquiggle,
    squiggleSpans,
    textWidth: measuredMax,
    lastUsed: ++cacheTick,
  };
  lineLayerCache.set(key, entry);
  return entry;
}

/**
 * Extracts character index ranges `[start, end)` in `text` that have a COLR
 * underline/squiggle layer in an OpenType `calt`+`COLR` font (e.g. Slop Sans, Sawit Sans).
 */
export function detectColrSquiggleCharRanges(
  text: string,
  fontFaceFamily: string,
  fontFamily: string,
  cacheNamespace: string,
  sentenceCtx?: ContextSentenceSlice
): Array<{ start: number; end: number }> {
  if (!text || typeof document === 'undefined') return [];
  // Do NOT probe or populate lineLayerCache until the OpenType WOFF2 font is actually loaded;
  // otherwise fallback Inter gets cached with hasSquiggle=false and masks real matches later.
  if (!isContextFontReady(fontFaceFamily)) return [];

  const mCtx = getMeasureContext();
  if (!mCtx) return [];
  mCtx.font = `400 40px ${fontFamily}`;
  setCanvasDirection(mCtx, false);

  let prefix = sentenceCtx?.prefix || '';
  let suffix = sentenceCtx?.suffix || '';
  let evalText = (prefix ? `${prefix} ` : '') + text + (suffix ? ` ${suffix}` : '');
  let offset = prefix ? prefix.length + 1 : 0;

  let entry = extractLineLayers([evalText], fontFamily, 40, 52, 4096, `${cacheNamespace}-probe`);

  // Monotonicity guard (same as renderContextualFontFrame):
  // If bridging adjacent lines cancels a highlight that `text` already had on its own
  // (e.g. SlopSans CUES guard when followed by another word), fall back to `text` alone!
  if ((prefix || suffix) && entry) {
    const soloEntry = extractLineLayers([text], fontFamily, 40, 52, 4096, `${cacheNamespace}-probe`);
    if (soloEntry && soloEntry.hasSquiggle) {
      const soloCov = soloEntry.squiggleSpans.reduce((s, [a, b]) => s + (b - a), 0);
      const tS = mCtx.measureText(evalText.slice(0, offset)).width;
      const tE = mCtx.measureText(evalText.slice(0, offset + text.length)).width;
      const tW = Math.max(1, tE - tS);
      const evalW = Math.max(1, entry.textWidth);
      const bridgedCov = entry.squiggleSpans.reduce((s, [a, b]) => {
        const c0 = clamp((a * evalW - tS) / tW, 0, 1);
        const c1 = clamp((b * evalW - tS) / tW, 0, 1);
        return s + Math.max(0, c1 - c0);
      }, 0);
      if (bridgedCov < soloCov - 0.02) {
        entry = soloEntry;
        prefix = '';
        suffix = '';
        evalText = text;
        offset = 0;
      }
    }
  }

  if (!entry || !entry.hasSquiggle || entry.squiggleSpans.length === 0 || entry.textWidth <= 1) {
    return [];
  }

  const endLimit = offset + text.length;
  const totalLen = evalText.length;
  const charX = new Float64Array(totalLen + 1);
  charX[0] = 0;
  for (let i = 1; i <= totalLen; i++) {
    charX[i] = mCtx.measureText(evalText.slice(0, i)).width;
  }
  const measuredTotal = charX[totalLen] || entry.textWidth;
  if (measuredTotal <= 1) return [];

  const ranges: Array<{ start: number; end: number }> = [];
  for (const [n0, n1] of entry.squiggleSpans) {
    const px0 = n0 * measuredTotal;
    const px1 = n1 * measuredTotal;
    let cStart = totalLen;
    let cEnd = 0;
    for (let i = 0; i < totalLen; i++) {
      const mid = (charX[i] + charX[i + 1]) * 0.5;
      if (mid >= px0) {
        cStart = i;
        break;
      }
    }
    for (let i = totalLen - 1; i >= cStart; i--) {
      const mid = (charX[i] + charX[i + 1]) * 0.5;
      if (mid <= px1) {
        cEnd = i + 1;
        break;
      }
    }
    if (cEnd <= cStart) continue;
    const localStart = Math.max(0, cStart - offset);
    const localEnd = Math.min(text.length, cEnd - offset);
    if (localEnd > localStart && cEnd > offset && cStart < endLimit) {
      ranges.push({ start: localStart, end: localEnd });
    }
  }
  return ranges;
}

// ── Layout, Punctuation-Aware Wrapping & Typewriter Timing ───────────────────

const STRONG_BREAK_RE = /[.!?…;]+["'”’)\]]*$/;
const SENTENCE_END_RE = /[.!?…]["'”’)\]]*$/;
const SOFT_BREAK_RE = /[,:—–]+["'”’)\]]*$/;

function firstWordLower(text: string): string {
  const m = text.match(/[A-Za-z0-9'’]+/);
  return m ? m[0].toLowerCase() : '';
}

function startsWithUppercaseWord(text: string): boolean {
  const m = text.match(/[A-Za-z]/);
  return Boolean(m && m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase());
}

/**
 * Collects adjacent `<p>` / LRC lines that belong to the same broken sentence
 * (previous line does not end with `.`/`!`/`?`, next line continues in lowercase
 * without repeating the opener, gap <= 1.2s) so phrases split across subtitle lines
 * (e.g. `"unlocking your full"` + `"potential"`) still trigger contextual alternates.
 */
function buildAdjacentSentenceContext(
  lines: AdaptedSpecialLine[],
  idx: number
): ContextSentenceSlice {
  if (idx < 0 || idx >= lines.length) return { prefix: '', suffix: '' };
  const cur = lines[idx];
  if (!cur || cur.isBg) return { prefix: '', suffix: '' };

  const MAX_NEIGHBORS = 2;
  const MAX_GAP_SEC = 1.2;
  const MAX_TOTAL_CHARS = 280;

  const isLikelyContinuation = (prevTxt: string, nextTxt: string): boolean => {
    if (!prevTxt || !nextTxt) return false;
    if (SENTENCE_END_RE.test(prevTxt)) return false;
    // New capitalized sentence or repeated opening word (e.g. "let that sink in" / "let that sink into...")
    if (startsWithUppercaseWord(nextTxt)) return false;
    const w1 = firstWordLower(prevTxt);
    const w2 = firstWordLower(nextTxt);
    if (w1 && w2 && w1 === w2) return false;
    return true;
  };

  let totalLen = cur.text.trim().length;
  const prevParts: string[] = [];
  let cursor = idx;
  while (prevParts.length < MAX_NEIGHBORS && cursor > 0) {
    const prev = lines[cursor - 1];
    const curr = lines[cursor];
    if (!prev || prev.isBg) break;
    const prevTxt = prev.text.trim();
    const currTxt = curr.text.trim();
    if (!isLikelyContinuation(prevTxt, currTxt)) break;
    if (curr.start - prev.end > MAX_GAP_SEC) break;
    if (totalLen + prevTxt.length + 1 > MAX_TOTAL_CHARS) break;
    prevParts.unshift(prevTxt);
    totalLen += prevTxt.length + 1;
    cursor--;
  }

  const nextParts: string[] = [];
  cursor = idx;
  while (nextParts.length < MAX_NEIGHBORS && cursor + 1 < lines.length) {
    const curr = lines[cursor];
    const next = lines[cursor + 1];
    if (!next || next.isBg) break;
    const currTxt = curr.text.trim();
    const nextTxt = next.text.trim();
    if (!isLikelyContinuation(currTxt, nextTxt)) break;
    if (next.start - curr.end > MAX_GAP_SEC) break;
    if (totalLen + nextTxt.length + 1 > MAX_TOTAL_CHARS) break;
    nextParts.push(nextTxt);
    totalLen += nextTxt.length + 1;
    cursor++;
  }

  return {
    prefix: prevParts.join(' '),
    suffix: nextParts.join(' '),
  };
}

function hasSentenceBreakInLine(text: string): boolean {
  return /[.!?…;]["'”’)\]]*\s+\S/.test(text);
}

function wrapLinesWithRanges(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  keepCommaTogether = false
): Array<{ text: string; start: number; end: number }> {
  const tokens = Array.from(text.matchAll(/\S+/g));
  if (tokens.length === 0) return [{ text, start: 0, end: text.length }];

  const out: Array<{ text: string; start: number; end: number }> = [];
  let lineStartIdx = 0;

  while (lineStartIdx < tokens.length) {
    const lineStart = tokens[lineStartIdx].index ?? 0;
    let lineEndIdx = lineStartIdx;
    let lastStrongIdx = -1;
    let lastSoftIdx = -1;

    while (lineEndIdx < tokens.length) {
      const tEnd = (tokens[lineEndIdx].index ?? 0) + tokens[lineEndIdx][0].length;
      const candidate = text.slice(lineStart, tEnd);
      if (lineEndIdx > lineStartIdx && ctx.measureText(candidate).width > maxWidth) {
        break;
      }
      const rawTok = tokens[lineEndIdx][0];
      if (STRONG_BREAK_RE.test(rawTok)) {
        lastStrongIdx = lineEndIdx;
      } else if (SOFT_BREAK_RE.test(rawTok)) {
        lastSoftIdx = lineEndIdx;
      }
      lineEndIdx++;
    }

    const hitEnd = lineEndIdx >= tokens.length;
    let commitEndIdx = lineEndIdx - 1;

    if (!hitEnd) {
      // Prefer breaking right after sentence/clause punctuation (`.` `!` `?` `;`, then `,`)
      // so contextual phrases stay intact on one visual line in long transcripts/subtitles.
      if (lastStrongIdx >= lineStartIdx) {
        commitEndIdx = lastStrongIdx;
      } else if (!keepCommaTogether && lastSoftIdx > lineStartIdx) {
        const softEnd = (tokens[lastSoftIdx].index ?? 0) + tokens[lastSoftIdx][0].length;
        const softW = ctx.measureText(text.slice(lineStart, softEnd)).width;
        if (softW >= maxWidth * 0.25) {
          commitEndIdx = lastSoftIdx;
        }
      } else if (keepCommaTogether && lastSoftIdx > lineStartIdx) {
        const softEnd = (tokens[lastSoftIdx].index ?? 0) + tokens[lastSoftIdx][0].length;
        const softW = ctx.measureText(text.slice(lineStart, softEnd)).width;
        if (softW >= maxWidth * 0.45) {
          commitEndIdx = lastSoftIdx;
        }
      }
    }

    const lineEnd = (tokens[commitEndIdx].index ?? 0) + tokens[commitEndIdx][0].length;
    out.push({ text: text.slice(lineStart, lineEnd), start: lineStart, end: lineEnd });
    lineStartIdx = commitEndIdx + 1;
  }

  return out;
}

function wrapPlainLines(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  keepCommaTogether = false
): string[] {
  return wrapLinesWithRanges(ctx, text, maxWidth, keepCommaTogether).map(r => r.text);
}

/**
 * Splits text explicitly after sentence punctuation (`.`, `!`, `?`, `;`) when
 * each sentence can stay comfortably large and preserve its contextual scope.
 */
function splitBySentenceWithRanges(
  text: string
): Array<{ text: string; start: number; end: number }> {
  const tokens = Array.from(text.matchAll(/\S+/g));
  if (tokens.length <= 1) return [{ text, start: 0, end: text.length }];
  const parts: Array<{ text: string; start: number; end: number }> = [];
  let start = tokens[0].index ?? 0;
  for (let i = 0; i < tokens.length; i++) {
    const end = (tokens[i].index ?? 0) + tokens[i][0].length;
    if (STRONG_BREAK_RE.test(tokens[i][0]) && i < tokens.length - 1) {
      parts.push({ text: text.slice(start, end), start, end });
      start = tokens[i + 1].index ?? end;
    } else if (i === tokens.length - 1) {
      parts.push({ text: text.slice(start, end), start, end });
    }
  }
  return parts.length > 0 ? parts : [{ text, start: 0, end: text.length }];
}

function splitBySentencePunctuation(text: string): string[] {
  return splitBySentenceWithRanges(text).map(r => r.text);
}

const MAX_HERO_LAYOUT_CACHE = 64;
const heroLayoutCache = new Map<string, { fontSize: number; lineHeight: number; lines: string[] }>();

function fitHeroLayout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  fontFamily: string,
  maxWidth: number,
  maxHeight: number,
  refSize: number,
  isPortrait: boolean,
  heroScale: number,
  keepCommaTogether = false,
  fixedFontSize = false
): { fontSize: number; lineHeight: number; lines: string[] } {
  const cacheKey = `${fontFamily}|${Math.round(maxWidth)}|${Math.round(maxHeight)}|${Math.round(refSize)}|${isPortrait ? 1 : 0}|${heroScale}|${keepCommaTogether ? 1 : 0}|${fixedFontSize ? 1 : 0}|${text}`;
  const cached = heroLayoutCache.get(cacheKey);
  if (cached) return cached;

  const store = (res: { fontSize: number; lineHeight: number; lines: string[] }) => {
    if (heroLayoutCache.size >= MAX_HERO_LAYOUT_CACHE) {
      const firstKey = heroLayoutCache.keys().next().value;
      if (firstKey) heroLayoutCache.delete(firstKey);
    }
    heroLayoutCache.set(cacheKey, res);
    return res;
  };

  // All font-size and wrap thresholds MUST scale proportionally with `refSize = Math.min(W, H)`
  // so Normal Web Preview, Fullscreen Preview, 720p, and 1080p Image Capture/Export produce
  // identical line counts, identical word-wrap break points, and identical proportions!
  const minWrapFs = Math.max(10, refSize * 0.024);

  if (fixedFontSize) {
    // Fixed font size mode: keep the exact same font size across every lyric line,
    // controlled by `heroScale`, wrapping cleanly at punctuation / word boundaries.
    const fixedFs = clamp(
      (isPortrait ? 0.07 : 0.066) * refSize * heroScale,
      minWrapFs,
      refSize * 0.25
    );
    ctx.font = `400 ${fixedFs}px ${fontFamily}`;
    const wrapped = wrapPlainLines(ctx, text, maxWidth, keepCommaTogether);
    const lh = fixedFs * 1.38;
    if (wrapped.length * lh <= maxHeight) {
      return store({ fontSize: fixedFs, lineHeight: lh, lines: wrapped });
    }
    // Safety floor only if a huge paragraph overflows vertical stage height
    const fitRatio = clamp(maxHeight / Math.max(1, wrapped.length * lh), 0.45, 1);
    const safeFs = Math.max(minWrapFs, fixedFs * fitRatio);
    ctx.font = `400 ${safeFs}px ${fontFamily}`;
    return store({
      fontSize: safeFs,
      lineHeight: safeFs * 1.36,
      lines: wrapPlainLines(ctx, text, maxWidth, keepCommaTogether),
    });
  }

  const baseMax = isPortrait
    ? clamp(maxWidth * 0.14, refSize * 0.055, refSize * 0.16)
    : clamp(maxWidth * 0.115, refSize * 0.06, refSize * 0.18);
  const maxFs = clamp(baseMax * heroScale, refSize * 0.03, refSize * 0.25);
  const minSingleFs = clamp(
    (isPortrait ? 0.048 : 0.05) * refSize * Math.min(heroScale, 1.15),
    refSize * 0.028,
    maxFs
  );
  const fsStep = Math.max(0.75, refSize * 0.004);

  ctx.font = `400 100px ${fontFamily}`;
  const rawW = Math.max(1, ctx.measureText(text || ' ').width);
  const idealSingleFs = (maxWidth / rawW) * 96;

  // If a long conversation/subtitle line contains sentence punctuation (`.` `!` `?` `;`)
  // and shrinking to 1 line would make it small, break cleanly between sentences so each
  // sentence stays large and keeps its contextual OpenType effect intact.
  if (hasSentenceBreakInLine(text) && idealSingleFs < minSingleFs * 1.65) {
    const sentences = splitBySentencePunctuation(text);
    if (sentences.length >= 2 && sentences.length <= 4) {
      const widest = Math.max(1, ...sentences.map(s => ctx.measureText(s).width));
      const sentFs = clamp((maxWidth / widest) * 94, minWrapFs, maxFs * 0.9);
      const sentLh = sentFs * 1.38;
      if (sentFs > idealSingleFs * 1.08 && sentences.length * sentLh <= maxHeight) {
        return store({ fontSize: sentFs, lineHeight: sentLh, lines: sentences });
      }
    }
  }

  if (idealSingleFs >= minSingleFs) {
    const fontSize = clamp(idealSingleFs, minSingleFs, maxFs);
    return store({ fontSize, lineHeight: fontSize * 1.42, lines: [text] });
  }

  for (let targetLines = 2; targetLines <= 4; targetLines++) {
    const startFs = clamp(maxFs * (0.9 - (targetLines - 2) * 0.12), minWrapFs, maxFs);
    for (let fs = startFs; fs >= minWrapFs; fs -= fsStep) {
      ctx.font = `400 ${fs}px ${fontFamily}`;
      const wrapped = wrapPlainLines(ctx, text, maxWidth, keepCommaTogether);
      const lh = fs * 1.38;
      if (wrapped.length <= targetLines && wrapped.length * lh <= maxHeight) {
        return store({ fontSize: fs, lineHeight: lh, lines: wrapped });
      }
    }
  }

  const fallbackFs = clamp(refSize * 0.032 * heroScale, minWrapFs, refSize * 0.06);
  ctx.font = `400 ${fallbackFs}px ${fontFamily}`;
  return store({
    fontSize: fallbackFs,
    lineHeight: fallbackFs * 1.36,
    lines: wrapPlainLines(ctx, text, maxWidth, keepCommaTogether),
  });
}

/** Draws a crisp sine-wave squiggle matching SopanSans `build_font.py` geometry. */
function drawWaveSquiggle(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x0: number,
  x1: number,
  baselineY: number,
  fontSize: number,
  color: string,
  gradientColors?: [string, string]
): void {
  const width = x1 - x0;
  if (width < 2) return;
  const waveLen = Math.max(8, 0.29 * fontSize);
  const cycles = Math.max(1, Math.round(width / waveLen));
  const amp = Math.max(1.2, 0.027 * fontSize);
  const pen = Math.max(1.4, 0.042 * fontSize);
  const centerY = baselineY + 0.22 * fontSize;
  const steps = Math.max(16, cycles * 12);

  ctx.save();
  if (gradientColors) {
    const grad = ctx.createLinearGradient(x0, centerY, x1, centerY);
    grad.addColorStop(0, gradientColors[0]);
    grad.addColorStop(1, gradientColors[1]);
    ctx.strokeStyle = grad;
  } else {
    ctx.strokeStyle = color;
  }
  ctx.lineWidth = pen;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const px = x0 + t * width;
    const py = centerY + Math.sin(t * cycles * Math.PI * 2) * amp;
    if (s === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const markImageCache = new Map<string, HTMLImageElement>();

export function getCachedMarkImage(src: string | undefined): HTMLImageElement | null {
  if (!src || typeof Image === 'undefined') return null;
  const cached = markImageCache.get(src);
  if (cached) return cached;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  if (markImageCache.size >= 24) {
    const firstKey = markImageCache.keys().next().value;
    if (firstKey) markImageCache.delete(firstKey);
  }
  markImageCache.set(src, img);
  return img;
}

export function preloadContextMarkImage(src: string | undefined): Promise<void> {
  if (!src || typeof Image === 'undefined') return Promise.resolve();
  const img = getCachedMarkImage(src);
  if (!img) return Promise.resolve();
  if (img.complete && img.naturalWidth > 0) return Promise.resolve();
  return new Promise<void>(resolve => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  });
}

export const CONTEXT_EMOJI_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '🤬 🔥 💀', value: '🤬 🔥 💀 🚫' },
  { label: '🙈 🙊 🙉', value: '🙈 🙊 🙉' },
  { label: '✨ ⭐ 💫', value: '✨ ⭐ 💫' },
  { label: '🌴 🌴 🌴', value: '🌴' },
  { label: '❤️ 💜 💙', value: '❤️ 💜 💙' },
];

const CONTEXT_EMOJI_FONT =
  '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';

let cachedEmojiPoolKey = '';
let cachedEmojiPool: string[] = ['🚫'];

function getCachedEmojiPool(markEmojis: string | undefined): string[] {
  const raw = (markEmojis && markEmojis.trim()) || DEFAULT_CONTEXT_MARK_EMOJIS;
  if (raw === cachedEmojiPoolKey) return cachedEmojiPool;
  const cleaned = raw.replace(/[,;\r\n]+/g, ' ');
  const pool = splitGraphemesSafe(cleaned).filter(g => g.trim().length > 0);
  cachedEmojiPoolKey = raw;
  cachedEmojiPool = pool.length > 0 ? pool : ['🚫'];
  return cachedEmojiPool;
}

/**
 * Draws the configured mark style (`underline`, `censor`, `strikethrough`, `cross`, `highlight`,
 * `emoji`, `image`) over or under a flagged span `[x0, x1]`.
 */
function drawSpanMark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  style: ContextSansMarkStyle,
  x0: number,
  x1: number,
  baselineY: number,
  fontSize: number,
  color: string,
  isLight: boolean,
  wipe: number,
  gradientColors?: [string, string],
  markEmojis?: string,
  markImage?: string,
  spanIndex = 0
): void {
  const fullW = x1 - x0;
  if (style === 'none' || fullW < 2) return;
  const clampedWipe = clamp(wipe, 0, 1);
  if (clampedWipe <= 0.001) return;

  if (style === 'underline') {
    const drawX1 = clampedWipe < 0.999 ? x0 + fullW * clampedWipe : x1;
    drawWaveSquiggle(ctx, x0, drawX1, baselineY, fontSize, color, gradientColors);
    return;
  }

  ctx.save();
  if (style === 'emoji') {
    const emojis = getCachedEmojiPool(markEmojis);
    const emojiFs = Math.max(12, Math.round(Math.min(fontSize * 0.88, Math.max(fontSize * 0.62, fullW * 1.15))));
    const slotW = emojiFs * 1.06;
    const count = Math.max(1, Math.round(fullW / slotW));
    const step = fullW / count;
    const centerY = baselineY - fontSize * 0.34;
    if (clampedWipe < 0.999) {
      ctx.beginPath();
      ctx.rect(
        x0 - fontSize * 0.25,
        baselineY - fontSize * 1.15,
        (fullW + fontSize * 0.5) * clampedWipe,
        fontSize * 1.6
      );
      ctx.clip();
    }
    setCanvasDirection(ctx, false);
    ctx.font = `${emojiFs}px ${CONTEXT_EMOJI_FONT}`;
    ctx.fillStyle = isLight ? '#12101a' : '#f5f0e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < count; k++) {
      const glyph = emojis[(spanIndex + k) % emojis.length];
      ctx.fillText(glyph, x0 + (k + 0.5) * step, centerY);
    }
    ctx.restore();
    return;
  }

  if (style === 'image') {
    const img = getCachedMarkImage(markImage);
    const centerY = baselineY - fontSize * 0.34;
    const boxTop = baselineY - fontSize * 0.88;
    const boxH = fontSize * 1.1;
    if (clampedWipe < 0.999) {
      ctx.beginPath();
      ctx.rect(x0 - fontSize * 0.12, boxTop - fontSize * 0.1, (fullW + fontSize * 0.24) * clampedWipe, boxH + fontSize * 0.2);
      ctx.clip();
    }
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const aspect = img.naturalWidth / img.naturalHeight;
      const tileH = boxH;
      const tileW = Math.max(4, tileH * aspect);
      if (tileW >= fullW * 0.62) {
        // Wide/banner image or short span: fit cleanly inside the span preserving aspect ratio
        const drawW = Math.min(fullW, tileW);
        const drawH = drawW / aspect;
        const clampedH = Math.min(boxH * 1.12, drawH);
        const clampedW = clampedH * aspect;
        ctx.drawImage(img, x0 + (fullW - clampedW) / 2, centerY - clampedH / 2, clampedW, clampedH);
      } else {
        // Icon / square SVG/PNG: tile cleanly across the hidden word span
        const count = Math.max(1, Math.round(fullW / (tileW * 1.08)));
        const step = fullW / count;
        const drawW = Math.min(tileW, step * 0.94);
        const drawH = drawW / aspect;
        for (let k = 0; k < count; k++) {
          const cx = x0 + (k + 0.5) * step;
          ctx.drawImage(img, cx - drawW / 2, centerY - drawH / 2, drawW, drawH);
        }
      }
    } else {
      // Fallback dashed placeholder pill when no image is uploaded yet
      ctx.fillStyle = hexToRgba(color, isLight ? 0.14 : 0.2);
      traceRoundedRect(ctx, x0, boxTop, fullW, boxH, Math.max(3, fontSize * 0.1));
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, 0.7);
      ctx.lineWidth = Math.max(1.5, fontSize * 0.04);
      ctx.setLineDash([Math.max(3, fontSize * 0.1), Math.max(2, fontSize * 0.08)]);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (style === 'highlight') {
    const padX = Math.max(2, fontSize * 0.08);
    const rx = x0 - padX;
    const rw = (fullW + padX * 2) * clampedWipe;
    const ry = baselineY - fontSize * 0.84;
    const rh = fontSize * 1.08;
    const alpha = isLight ? 0.34 : 0.42;
    if (gradientColors) {
      const grad = ctx.createLinearGradient(rx, ry, rx + fullW + padX * 2, ry);
      grad.addColorStop(0, hexToRgba(gradientColors[0], alpha));
      grad.addColorStop(1, hexToRgba(gradientColors[1], alpha));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = hexToRgba(color, alpha);
    }
    traceRoundedRect(ctx, rx, ry, rw, rh, Math.max(2, fontSize * 0.12));
    ctx.fill();
    ctx.restore();
    return;
  }

  if (style === 'censor') {
    const padX = Math.max(2, fontSize * 0.06);
    const rx = x0 - padX;
    const rw = (fullW + padX * 2) * clampedWipe;
    const ry = baselineY - fontSize * 0.85;
    const rh = fontSize * 1.08;
    if (gradientColors) {
      const grad = ctx.createLinearGradient(rx, ry, rx + fullW + padX * 2, ry);
      grad.addColorStop(0, gradientColors[0]);
      grad.addColorStop(1, gradientColors[1]);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = color;
    }
    traceRoundedRect(ctx, rx, ry, rw, rh, Math.max(1, fontSize * 0.04));
    ctx.fill();
    ctx.restore();
    return;
  }

  if (style === 'strikethrough') {
    const padX = Math.max(1, fontSize * 0.04);
    const sx = x0 - padX;
    const ex = sx + (fullW + padX * 2) * clampedWipe;
    const midY = baselineY - fontSize * 0.3;
    if (gradientColors) {
      const grad = ctx.createLinearGradient(sx, midY, sx + fullW + padX * 2, midY);
      grad.addColorStop(0, gradientColors[0]);
      grad.addColorStop(1, gradientColors[1]);
      ctx.strokeStyle = grad;
    } else {
      ctx.strokeStyle = color;
    }
    ctx.lineWidth = Math.max(2, fontSize * 0.078);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, midY);
    ctx.lineTo(ex, midY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (style === 'cross') {
    const padX = Math.max(1, fontSize * 0.03);
    const lx = x0 - padX;
    const rx = x1 + padX;
    const topY = baselineY - fontSize * 0.78;
    const botY = baselineY + fontSize * 0.14;
    if (gradientColors) {
      const grad = ctx.createLinearGradient(lx, topY, rx, botY);
      grad.addColorStop(0, gradientColors[0]);
      grad.addColorStop(1, gradientColors[1]);
      ctx.strokeStyle = grad;
    } else {
      ctx.strokeStyle = color;
    }
    ctx.lineWidth = Math.max(2, fontSize * 0.068);
    ctx.lineCap = 'round';
    const p1 = clamp(clampedWipe * 2, 0, 1);
    const p2 = clamp((clampedWipe - 0.5) * 2, 0, 1);
    ctx.beginPath();
    if (p1 > 0.001) {
      ctx.moveTo(lx, topY);
      ctx.lineTo(lx + (rx - lx) * p1, topY + (botY - topY) * p1);
    }
    if (p2 > 0.001) {
      ctx.moveTo(rx, topY);
      ctx.lineTo(rx + (lx - rx) * p2, topY + (botY - topY) * p2);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.restore();
}

let lastTwLineRef: AdaptedSpecialLine | null = null;
let lastTwText = '';
let lastTwGraphemes: string[] = [];
let lastTwWordOffsets: Array<{ startIdx: number; endIdx: number; start: number; end: number }> = [];

function getCachedTypewriterMeta(line: AdaptedSpecialLine, fullText: string) {
  if (lastTwLineRef === line && lastTwText === fullText) {
    return { graphemes: lastTwGraphemes, wordOffsets: lastTwWordOffsets };
  }
  const graphemes = splitGraphemesSafe(fullText);
  const totalLen = graphemes.length;
  const wordOffsets: Array<{ startIdx: number; endIdx: number; start: number; end: number }> = [];
  if (line.words && line.words.length > 1) {
    let idx = 0;
    for (const w of line.words) {
      const len = splitGraphemesSafe(w.text).length;
      wordOffsets.push({
        startIdx: idx,
        endIdx: Math.min(totalLen, idx + len),
        start: w.start,
        end: Math.max(w.start + 0.04, w.end),
      });
      idx += len;
    }
  }
  lastTwLineRef = line;
  lastTwText = fullText;
  lastTwGraphemes = graphemes;
  lastTwWordOffsets = wordOffsets;
  return { graphemes, wordOffsets };
}

function computeTypewriterVisibleCount(
  line: AdaptedSpecialLine,
  fullText: string,
  time: number,
  boundsStart: number,
  boundsEnd: number,
  speed: number
): { count: number; doneAtSec: number; graphemes: string[] } {
  const { graphemes, wordOffsets } = getCachedTypewriterMeta(line, fullText);
  const totalLen = graphemes.length;
  if (totalLen === 0) return { count: 0, doneAtSec: 0, graphemes };

  const lineDur = Math.max(0.45, boundsEnd - boundsStart);
  const elapsed = Math.max(0, time - boundsStart);
  const effSpeed = clamp(speed, 0.5, 2.0);

  if (wordOffsets.length > 1) {
    const lastWord = wordOffsets[wordOffsets.length - 1];
    const effTime = boundsStart + elapsed * effSpeed;

    if (effTime >= lastWord.end) {
      const doneAt = Math.max(0, (lastWord.end - boundsStart) / effSpeed);
      return { count: totalLen, doneAtSec: Math.max(0, elapsed - doneAt), graphemes };
    }

    for (const wo of wordOffsets) {
      if (effTime < wo.start) {
        return { count: wo.startIdx, doneAtSec: -1, graphemes };
      }
      if (effTime <= wo.end) {
        const p = clamp((effTime - wo.start) / Math.max(0.03, wo.end - wo.start), 0, 1);
        const clamped = Math.min(wo.endIdx, wo.startIdx + Math.max(1, Math.ceil(p * (wo.endIdx - wo.startIdx))));
        return { count: clamped, doneAtSec: clamped >= totalLen ? 0 : -1, graphemes };
      }
    }
  }

  const typingDur = clamp((lineDur * 0.62) / effSpeed, 0.35, Math.max(0.35, lineDur - 0.25));
  if (elapsed >= typingDur) {
    return { count: totalLen, doneAtSec: elapsed - typingDur, graphemes };
  }
  const p = clamp(elapsed / typingDur, 0, 1);
  return { count: Math.max(1, Math.min(totalLen, Math.ceil(p * totalLen))), doneAtSec: -1, graphemes };
}

let lastWordLineRef: AdaptedSpecialLine | null = null;
let lastWordText = '';
let lastWordSpans: Array<{ charEnd: number; start: number; end: number }> = [];

function getCachedWordRevealMeta(line: AdaptedSpecialLine, fullText: string) {
  if (lastWordLineRef === line && lastWordText === fullText) {
    return lastWordSpans;
  }
  const spans: Array<{ charEnd: number; start: number; end: number }> = [];
  if (line.words && line.words.length > 0) {
    let cursor = 0;
    const totalLen = fullText.length;
    for (let i = 0; i < line.words.length; i++) {
      const w = line.words[i];
      const token = w.text.trim();
      let charEnd = cursor;
      if (token.length > 0) {
        const found = fullText.indexOf(token, cursor);
        if (found >= 0 && found - cursor <= 8) {
          charEnd = Math.min(totalLen, found + token.length);
        } else {
          charEnd = Math.min(totalLen, cursor + w.text.length);
        }
      } else {
        charEnd = Math.min(totalLen, cursor + w.text.length);
      }
      if (i === line.words.length - 1) {
        charEnd = totalLen;
      }
      spans.push({
        charEnd,
        start: w.start,
        end: Math.max(w.start + 0.04, w.end),
      });
      cursor = charEnd;
    }
  } else {
    const tokens = Array.from(fullText.matchAll(/\S+/g));
    const count = tokens.length;
    const dur = Math.max(0.35, line.end - line.start);
    for (let i = 0; i < count; i++) {
      const t = tokens[i];
      const charEnd = i === count - 1 ? fullText.length : (t.index ?? 0) + t[0].length;
      const start = line.start + (dur * i) / Math.max(1, count);
      const end = line.start + (dur * (i + 1)) / Math.max(1, count);
      spans.push({ charEnd, start, end });
    }
  }
  lastWordLineRef = line;
  lastWordText = fullText;
  lastWordSpans = spans;
  return spans;
}

function computeWordRevealState(
  line: AdaptedSpecialLine,
  fullText: string,
  time: number
): { charCount: number; doneAtSec: number } {
  const spans = getCachedWordRevealMeta(line, fullText);
  if (spans.length === 0) return { charCount: fullText.length, doneAtSec: 0 };

  let charCount = 0;
  let allRevealed = false;
  for (let i = 0; i < spans.length; i++) {
    if (time >= spans[i].start - 0.005) {
      charCount = spans[i].charEnd;
      if (i === spans.length - 1) allRevealed = true;
    } else {
      break;
    }
  }
  const lastSpan = spans[spans.length - 1];
  const doneAtSec = allRevealed ? Math.max(0, time - lastSpan.start) : -1;
  return { charCount, doneAtSec };
}

function drawPill(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  h: number,
  fontSize: number,
  palette: ContextResolvedPalette,
  active = false
): number {
  ctx.save();
  ctx.font = `400 ${fontSize}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
  const tw = ctx.measureText(text).width;
  const w = tw + h * 0.96;
  const r = h / 2;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, -Math.PI / 2);
  ctx.closePath();

  ctx.fillStyle = active ? hexToRgba(palette.highlight, palette.isLight ? 0.08 : 0.14) : palette.pillBg;
  ctx.fill();
  ctx.strokeStyle = active ? hexToRgba(palette.highlight, 0.55) : palette.line;
  ctx.lineWidth = Math.max(1, fontSize * 0.065);
  ctx.stroke();

  ctx.fillStyle = active ? palette.highlight : palette.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + fontSize * 0.04);
  ctx.restore();
  return w;
}

function resolveOriginalPrefix(cfg: ContextSansBaseConfig): string {
  const customPrefix = cfg.customOriginalLabel?.trim() || '';
  return cfg.originalLabel === 'typed'
    ? 'You typed: '
    : cfg.originalLabel === 'original'
      ? 'Original: '
      : cfg.originalLabel === 'custom'
        ? customPrefix
          ? `${customPrefix} `
          : ''
        : '';
}

let lastOrigBlockKey = '';
let lastOrigBlockH = 0;

function measureOriginalSublineBlockHeight(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  cfg: ContextSansBaseConfig
): number {
  if (!cfg.showOriginalText || !text) return 0;
  const fs = Math.max(9, fontSize);
  if (!cfg.fixedFontSize) return fs;
  const prefix = resolveOriginalPrefix(cfg);
  const key = `${Math.round(maxWidth)}|${Math.round(fs * 10)}|${prefix}|${text}`;
  if (key === lastOrigBlockKey) return lastOrigBlockH;
  ctx.save();
  ctx.font = `400 ${fs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
  const rows = wrapLinesWithRanges(ctx, prefix + text, maxWidth);
  ctx.restore();
  const rowCount = Math.max(1, rows.length);
  lastOrigBlockKey = key;
  lastOrigBlockH = fs + (rowCount - 1) * fs * 1.42;
  return lastOrigBlockH;
}

function drawOriginalSubline(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  options: {
    text: string;
    visibleLen: number;
    centerX: number;
    y: number;
    maxWidth: number;
    fontSize: number;
    palette: ContextResolvedPalette;
    cfg: ContextSansBaseConfig;
    hooks: ContextVariantHooks;
    sentenceCtx?: ContextSentenceSlice;
    slopSpans: Array<[number, number]>;
    heroHasSquiggle: boolean;
    alpha: number;
  }
): void {
  const {
    text,
    visibleLen,
    centerX,
    y,
    maxWidth,
    fontSize,
    palette,
    cfg,
    hooks,
    sentenceCtx,
    slopSpans,
    heroHasSquiggle,
    alpha,
  } = options;

  if (!cfg.showOriginalText || alpha <= 0.01 || !text || visibleLen <= 0) return;

  const built = hooks.buildOriginalSegments
    ? hooks.buildOriginalSegments(text, visibleLen, sentenceCtx)
    : { segments: [{ text: text.slice(0, visibleLen), highlighted: false }], hasMatches: false };

  const isChanged = built.hasMatches || heroHasSquiggle || slopSpans.length > 0;
  if (cfg.onlyWhenChanged && !isChanged) return;

  const prefix = resolveOriginalPrefix(cfg);

  ctx.save();
  ctx.globalAlpha *= alpha;

  const fs = Math.max(9, fontSize);
  ctx.font = `400 ${fs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  const segments: OriginalHighlightSegment[] = [];
  if (prefix) segments.push({ text: prefix, highlighted: false });
  if (cfg.highlightOriginalWords && built.hasMatches) {
    segments.push(...built.segments);
  } else {
    segments.push({ text: text.slice(0, visibleLen), highlighted: false });
  }

  // Fixed Size mode: keep original font size constant and wrap cleanly by words
  if (cfg.fixedFontSize) {
    const fullOriginal = prefix + text;
    const visibleFullLen = prefix.length + visibleLen;
    const wrappedRows = wrapLinesWithRanges(ctx, fullOriginal, maxWidth);
    const lineHeight = fs * 1.42;
    const shownText = text.slice(0, visibleLen);
    const fullShownW = Math.max(1, ctx.measureText(shownText).width);

    // Flatten segment ranges in `[0..visibleFullLen]` coordinates
    const segRanges: Array<{ start: number; end: number; highlighted: boolean }> = [];
    let segCursor = 0;
    for (const seg of segments) {
      const next = segCursor + seg.text.length;
      if (next > segCursor) {
        segRanges.push({ start: segCursor, end: next, highlighted: seg.highlighted });
      }
      segCursor = next;
    }

    setCanvasDirection(ctx, isRtlText(text));

    for (let i = 0; i < wrappedRows.length; i++) {
      const row = wrappedRows[i];
      if (row.start >= visibleFullLen) break;
      const rowVisEnd = Math.min(row.end, visibleFullLen);
      const rowVisText = fullOriginal.slice(row.start, rowVisEnd);
      if (!rowVisText) continue;

      const rowY = y + i * lineHeight;
      const rowW = ctx.measureText(rowVisText).width;
      let drawX = centerX - rowW / 2;

      if (
        hooks.useSquiggleSpanHighlight &&
        cfg.highlightOriginalWords &&
        slopSpans.length > 0 &&
        visibleLen > 0
      ) {
        const rowTextStart = Math.max(0, row.start - prefix.length);
        const rowTextEnd = Math.max(0, rowVisEnd - prefix.length);
        if (rowTextEnd > rowTextStart) {
          const cumBefore = ctx.measureText(shownText.slice(0, rowTextStart)).width;
          const cumAfter = ctx.measureText(shownText.slice(0, rowTextEnd)).width;
          const rowPrefixW =
            row.start < prefix.length
              ? ctx.measureText(fullOriginal.slice(row.start, Math.min(prefix.length, rowVisEnd))).width
              : 0;
          ctx.save();
          for (const [n0, n1] of slopSpans) {
            const p0 = n0 * fullShownW;
            const p1 = n1 * fullShownW;
            const ov0 = Math.max(p0, cumBefore);
            const ov1 = Math.min(p1, cumAfter);
            if (ov1 - ov0 < 2) continue;
            const sx = drawX + rowPrefixW + (ov0 - cumBefore);
            const spanW = Math.max(4, ov1 - ov0);
            ctx.fillStyle = hexToRgba(palette.highlight, palette.isLight ? 0.13 : 0.22);
            ctx.fillRect(sx - 2, rowY - fs * 0.88, spanW + 4, fs * 1.16);
            ctx.fillStyle = hexToRgba(palette.highlight, 0.85);
            ctx.fillRect(sx, rowY + fs * 0.2, spanW, Math.max(1.5, fs * 0.08));
          }
          ctx.restore();
        }
      }

      for (const sr of segRanges) {
        const ovStart = Math.max(sr.start, row.start);
        const ovEnd = Math.min(sr.end, rowVisEnd);
        if (ovEnd <= ovStart) continue;
        const chunk = fullOriginal.slice(ovStart, ovEnd);
        const chunkW = ctx.measureText(chunk).width;
        ctx.fillStyle = sr.highlighted ? palette.highlight : palette.soft;
        ctx.fillText(chunk, drawX, rowY);
        if (sr.highlighted && hooks.strikethroughOriginal) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(palette.highlight, 0.85);
          ctx.lineWidth = Math.max(1.2, fs * 0.075);
          ctx.beginPath();
          ctx.moveTo(drawX, rowY - fs * 0.3);
          ctx.lineTo(drawX + chunkW, rowY - fs * 0.3);
          ctx.stroke();
          ctx.restore();
        }
        drawX += chunkW;
      }
    }

    ctx.restore();
    return;
  }

  const fullW = ctx.measureText(prefix + text).width;
  const effFs = fullW > maxWidth ? Math.max(8, (maxWidth / fullW) * fs * 0.98) : fs;
  ctx.font = `400 ${effFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;

  const totalW = segments.reduce((sum, s) => sum + ctx.measureText(s.text).width, 0);
  const fullShownW = Math.max(1, ctx.measureText(text.slice(0, visibleLen)).width);
  const prefixW = prefix ? ctx.measureText(prefix).width : 0;

  let drawX = centerX - totalW / 2;
  setCanvasDirection(ctx, isRtlText(text));

  if (
    hooks.useSquiggleSpanHighlight &&
    cfg.highlightOriginalWords &&
    slopSpans.length > 0 &&
    visibleLen > 0
  ) {
    const textStartX = drawX + prefixW;
    ctx.save();
    for (const [n0, n1] of slopSpans) {
      const sx = textStartX + n0 * fullShownW;
      const ex = textStartX + n1 * fullShownW;
      const spanW = Math.max(4, ex - sx);
      ctx.fillStyle = hexToRgba(palette.highlight, palette.isLight ? 0.13 : 0.22);
      ctx.fillRect(sx - 2, y - effFs * 0.88, spanW + 4, effFs * 1.16);
      ctx.fillStyle = hexToRgba(palette.highlight, 0.85);
      ctx.fillRect(sx, y + effFs * 0.2, spanW, Math.max(1.5, effFs * 0.08));
    }
    ctx.restore();
  }

  for (const seg of segments) {
    const segW = ctx.measureText(seg.text).width;
    ctx.fillStyle = seg.highlighted ? palette.highlight : palette.soft;
    ctx.fillText(seg.text, drawX, y);
    if (seg.highlighted && hooks.strikethroughOriginal) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(palette.highlight, 0.85);
      ctx.lineWidth = Math.max(1.2, effFs * 0.075);
      ctx.beginPath();
      ctx.moveTo(drawX, y - effFs * 0.3);
      ctx.lineTo(drawX + segW, y - effFs * 0.3);
      ctx.stroke();
      ctx.restore();
    }
    drawX += segW;
  }

  ctx.restore();
}

// ── Manual Audio Censor Word-Block Sync Helper ───────────────────────────────

function resolveManualCensorWordSpans(
  lyrics: SpecialPresetRenderContext['lyrics'],
  activeLine: AdaptedSpecialLine | null,
  lineText: string,
  renderConfig: SpecialPresetRenderContext['renderConfig']
): { includeSpans: Array<{ start: number; end: number }>; excludeSpans: Array<{ start: number; end: number }> } {
  const empty = { includeSpans: [], excludeSpans: [] };
  if (!renderConfig.includeAudioCensorManualWords || !activeLine || !lineText) return empty;
  const incIds = renderConfig.audioCensorManualIncludeIds;
  const excIds = renderConfig.audioCensorManualExcludeIds;
  if ((!incIds || incIds.length === 0) && (!excIds || excIds.length === 0)) return empty;

  // Locate original index in rc.lyrics matching activeLine
  const targetText = activeLine.text.trim();
  let origIdx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    const l = lyrics[i];
    if (Math.abs((l.time || 0) - activeLine.start) < 0.08 && (l.text || '').trim() === targetText) {
      origIdx = i;
      break;
    }
  }
  if (origIdx < 0) {
    // Fallback: match by exact text if timestamps shifted slightly
    origIdx = lyrics.findIndex(l => (l.text || '').trim() === targetText);
  }
  if (origIdx < 0) return empty;

  const incSet = incIds && incIds.length > 0 ? new Set(incIds) : null;
  const excSet = excIds && excIds.length > 0 ? new Set(excIds) : null;
  const includeSpans: Array<{ start: number; end: number }> = [];
  const excludeSpans: Array<{ start: number; end: number }> = [];

  const tokens = Array.from(lineText.matchAll(/\S+/g));
  for (let wi = 0; wi < tokens.length; wi++) {
    const id = `${origIdx}:${wi}`;
    const start = tokens[wi].index ?? 0;
    const end = start + tokens[wi][0].length;
    if (incSet?.has(id)) includeSpans.push({ start, end });
    if (excSet?.has(id)) excludeSpans.push({ start, end });
  }
  return { includeSpans, excludeSpans };
}

// ── Shared Frame Renderer ────────────────────────────────────────────────────

let lastAdaptedLyricsRef: unknown = null;
let lastAdaptedDuration = -1;
let lastAdaptedResult: AdaptedSpecialLine[] = [];
let lastAdaptedUnsynced = false;

function getCachedAdaptedLyrics(
  lyrics: SpecialPresetRenderContext['lyrics'],
  duration: number
): { adapted: AdaptedSpecialLine[]; isUnsynced: boolean } {
  if (lyrics === lastAdaptedLyricsRef && duration === lastAdaptedDuration) {
    return { adapted: lastAdaptedResult, isUnsynced: lastAdaptedUnsynced };
  }
  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, 'none');
  const nonEmptyRaw = (lyrics || []).filter(l => l.text && l.text.trim().length > 0);
  const isUnsynced =
    adapted.length > 1 &&
    nonEmptyRaw.every(
      l =>
        (!l.time || l.time <= 0) &&
        (!l.endTime || l.endTime <= 0) &&
        (!l.words || l.words.length === 0)
    );
  lastAdaptedLyricsRef = lyrics;
  lastAdaptedDuration = duration;
  lastAdaptedResult = adapted;
  lastAdaptedUnsynced = isUnsynced;
  return { adapted, isUnsynced };
}

export function renderContextualFontFrame(
  rc: SpecialPresetRenderContext,
  cfg: ContextSansBaseConfig,
  hooks: ContextVariantHooks
): void {
  const { ctx, width: W, height: H, time, duration, lyrics, metadata, renderConfig } = rc;
  const common = getCommonConfig(renderConfig);
  const { theme: sharedTheme } = resolveThemeAndAccent(common, rc.coverImg, rc.coverCacheKey);

  const defaultUnderline =
    cfg.stageTheme === 'dark' && hooks.defaultUnderlineDark
      ? hooks.defaultUnderlineDark
      : hooks.defaultUnderlineLight;
  const underlineColor = cfg.useCustomUnderlineColor
    ? normalizeHex6(cfg.underlineColor, defaultUnderline)
    : defaultUnderline;

  const palette = getContextPalette(
    cfg.stageTheme,
    underlineColor,
    sharedTheme.bgTop,
    Boolean(sharedTheme.light),
    sharedTheme.titleColor,
    sharedTheme.artistColor
  );

  // 1. Background
  if (cfg.stageTheme === 'shared' && rc.hasCustomBackdropDrawn) {
    // App background already drawn behind transparent canvas
  } else if (cfg.stageTheme === 'shared') {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, sharedTheme.bgTop);
    bgGrad.addColorStop(1, sharedTheme.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
    if (rc.coverImg) {
      drawBlurBackdrop(
        ctx,
        W,
        H,
        rc.coverImg,
        rc.coverImgWidth,
        rc.coverImgHeight,
        common.bgBlur,
        sharedTheme.light ? 1.05 : 0.72,
        1.08,
        0.25
      );
    }
  } else {
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, W, H);
  }

  const isPortrait = H > W;
  const refSize = Math.min(W, H);
  const padX = Math.round(W * (isPortrait ? 0.08 : 0.075));
  const padY = Math.round(H * (isPortrait ? 0.055 : 0.06));
  const contentW = Math.max(120, W - padX * 2);
  const headerFs = Math.max(9, refSize * (isPortrait ? 0.028 : 0.024));

  // 2. Editorial Header
  if (cfg.showHeader) {
    ctx.save();
    ctx.font = `400 ${headerFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'left';
    ctx.fillText(hooks.fontLabel, padX, padY);

    const trackParts: string[] = [];
    if (metadata.title?.trim()) trackParts.push(metadata.title.trim());
    if (metadata.artist?.trim()) trackParts.push(metadata.artist.trim());
    const rightText = trackParts.length > 0 ? trackParts.join(' — ') : hooks.defaultHeaderRight;

    ctx.fillStyle = palette.soft;
    ctx.textAlign = 'right';
    drawEllipsisText(ctx, rightText, W - padX, padY, contentW * 0.58);

    const lineY = padY + headerFs * 1.65;
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = Math.max(1, Math.min(W, H) * 0.0012);
    ctx.beginPath();
    ctx.moveTo(padX, lineY);
    ctx.lineTo(W - padX, lineY);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Resolve active lyric line (exact casing preserved for OpenType calt)
  const { adapted, isUnsynced } = getCachedAdaptedLyrics(lyrics, duration);

  const stageTop = cfg.showHeader ? padY + headerFs * 2.4 : padY;
  const stageBottom = cfg.showStatusBar ? H - padY - headerFs * 3.1 : H - padY;
  const stageCenterY = (stageTop + stageBottom) / 2;
  const stageHeight = Math.max(120, stageBottom - stageTop);

  // Empty or unsynced state: NEVER show sample/example text or track title in the hero
  if (adapted.length === 0 || isUnsynced) {
    const titleFs = Math.max(12, refSize * (isPortrait ? 0.044 : 0.036));
    const subFs = Math.max(9, titleFs * 0.56);
    const heading = adapted.length === 0 ? 'No lyrics loaded' : 'Lyrics are not synced';
    const sub =
      adapted.length === 0
        ? 'Add lyrics, subtitles, or a transcript to preview'
        : 'Add timestamps or sync lyrics to display line by line';

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 ${titleFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = 0.72;
    ctx.fillText(heading, W / 2, stageCenterY - subFs * 0.9);
    ctx.font = `400 ${subFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
    ctx.fillStyle = palette.soft;
    ctx.globalAlpha = 0.9;
    drawEllipsisText(ctx, sub, W / 2, stageCenterY + titleFs * 0.65, contentW * 0.88);
    ctx.restore();
  } else {
  const { activeIdx, lastLineIdx, bounds, effectiveEnd } = resolveActiveSpecialLineIndex(adapted, time);
  // For fade/slide, keep only a short graceful exit tail (0.28s) so lines don't pop back after fading out.
  const maxTailSec = cfg.animationMode === 'fade' || cfg.animationMode === 'slide' ? 0.28 : 1.2;
  const activeLine: AdaptedSpecialLine | null =
    activeIdx >= 0
      ? adapted[activeIdx]
      : lastLineIdx >= 0 && time < (adapted[lastLineIdx]?.end ?? 0) + maxTailSec
        ? adapted[lastLineIdx]
        : null;

  const resolvedLineIdx =
    activeIdx >= 0
      ? activeIdx
      : lastLineIdx >= 0 && activeLine
        ? lastLineIdx
        : -1;
  const sentenceCtx = buildAdjacentSentenceContext(adapted, resolvedLineIdx);
  const fullText = (activeLine?.text || '').trim();
  const prevLine = activeIdx > 0 ? adapted[activeIdx - 1] : null;
  const nextLine =
    activeIdx >= 0 && activeIdx + 1 < adapted.length
      ? adapted[activeIdx + 1]
      : null;

  const lineStart = activeIdx >= 0 ? (bounds?.start ?? activeLine?.start ?? 0) : (activeLine?.start ?? 0);
  const lineEnd =
    activeIdx >= 0
      ? Math.max(lineStart + 0.35, effectiveEnd)
      : Math.max(lineStart + 0.35, activeLine?.end ?? lineStart + 3.5);
  const lineDur = Math.max(0.35, lineEnd - lineStart);
  const elapsed = Math.max(0, time - lineStart);
  const remain = Math.max(0, lineEnd - time);
  const tailElapsed = activeIdx < 0 && activeLine ? Math.max(0, time - activeLine.end) : -1;

  let enterAlpha = 1;
  let offsetY = 0;
  let visibleText = fullText;
  let visibleCharCount = fullText.length;
  let showCursor = false;
  let doneTypingAgo = 10;

  if (activeLine && fullText) {
    if (cfg.animationMode === 'fade') {
      const inDur = Math.min(0.26, lineDur * 0.28);
      const outDur = Math.min(0.2, lineDur * 0.22);
      if (tailElapsed >= 0) {
        enterAlpha = easeOutCubic(clamp(1 - tailElapsed / 0.24, 0, 1));
      } else {
        const inP = elapsed <= 0.001 ? 1 : easeOutCubic(clamp(elapsed / inDur, 0, 1));
        const hasImmediateNext =
          activeIdx >= 0 &&
          activeIdx + 1 < adapted.length &&
          adapted[activeIdx + 1].start - lineEnd < 0.06;
        const outP = hasImmediateNext ? easeOutCubic(clamp(remain / outDur, 0, 1)) : 1;
        enterAlpha = inP * outP;
      }
    } else if (cfg.animationMode === 'slide') {
      const inDur = Math.min(0.32, lineDur * 0.3);
      const outDur = Math.min(0.22, lineDur * 0.24);
      const slideDist = refSize * 0.028;
      if (tailElapsed >= 0) {
        const tP = easeOutCubic(clamp(tailElapsed / 0.24, 0, 1));
        enterAlpha = 1 - tP;
        offsetY = -tP * slideDist * 0.65;
      } else {
        const inP = elapsed <= 0.001 ? 1 : easeOutCubic(clamp(elapsed / inDur, 0, 1));
        const hasImmediateNext =
          activeIdx >= 0 &&
          activeIdx + 1 < adapted.length &&
          adapted[activeIdx + 1].start - lineEnd < 0.06;
        const outP = hasImmediateNext ? easeOutCubic(clamp(remain / outDur, 0, 1)) : 1;
        enterAlpha = inP * outP;
        offsetY = (1 - inP) * slideDist - (1 - outP) * slideDist * 0.65;
      }
    } else if (cfg.animationMode === 'typewriter') {
      const tw = computeTypewriterVisibleCount(activeLine, fullText, time, lineStart, lineEnd, cfg.typewriterSpeed);
      visibleCharCount = tw.graphemes.slice(0, tw.count).join('').length;
      visibleText = fullText.slice(0, visibleCharCount);
      doneTypingAgo = tw.doneAtSec;
      showCursor = cfg.typewriterCursor && (doneTypingAgo < 0 || doneTypingAgo < 1.1);
    } else if (cfg.animationMode === 'word') {
      const wb = computeWordRevealState(activeLine, fullText, time);
      visibleText = fullText.slice(0, wb.charCount).trimEnd();
      visibleCharCount = visibleText.length;
      doneTypingAgo = wb.doneAtSec;
      showCursor = false;
    }
  }

  // Optional neighbor lines
  if (cfg.showNeighborLines && activeLine && adapted.length > 1) {
    const neighborFs = Math.max(9, refSize * 0.026 * cfg.originalScale);
    ctx.save();
    ctx.font = `400 ${neighborFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.soft;
    if (prevLine?.text?.trim()) {
      ctx.globalAlpha = 0.28;
      drawEllipsisText(ctx, prevLine.text.trim(), W / 2, stageTop + stageHeight * 0.14, contentW * 0.85);
    }
    if (nextLine?.text?.trim()) {
      ctx.globalAlpha = 0.24;
      drawEllipsisText(ctx, nextLine.text.trim(), W / 2, stageBottom - stageHeight * 0.14, contentW * 0.85);
    }
    ctx.restore();
  }

  // 4. Center Hero Line + Original Sub-line Underneath
  if (fullText) {
    const activeFontReady = isContextFontReady(hooks.fontFaceFamily);
    const activeHeroFamily =
      cfg.showRawInHero || !activeFontReady ? PLAIN_CONTEXT_FONT_FAMILY : hooks.heroFontStack;

    const heroLayout = fitHeroLayout(
      ctx,
      fullText,
      PLAIN_CONTEXT_FONT_FAMILY,
      contentW * 0.96,
      stageHeight * (cfg.showOriginalText ? 0.62 : 0.78),
      refSize,
      isPortrait,
      cfg.heroScale,
      Boolean(hooks.keepCommaTogether),
      Boolean(cfg.fixedFontSize)
    );

    const origFs = Math.max(10, refSize * (isPortrait ? 0.033 : 0.028) * cfg.originalScale);
    const origBlockH = measureOriginalSublineBlockHeight(
      ctx,
      fullText,
      contentW * 0.92,
      origFs,
      cfg
    );
    const gapBetween = cfg.showOriginalText ? heroLayout.fontSize * 0.48 : 0;
    const totalHeroH = heroLayout.lines.length * heroLayout.lineHeight;
    const blockH = totalHeroH + (cfg.showOriginalText ? gapBetween + origBlockH : 0);
    const blockTopY = stageCenterY - blockH / 2 + offsetY;
    const heroCenterY = blockTopY + totalHeroH / 2;
    const markStyle: ContextSansMarkStyle = cfg.markStyle || 'underline';
    const markGradient = !cfg.useCustomUnderlineColor ? hooks.underlineGradient : undefined;

    const isProgressiveReveal = cfg.animationMode === 'typewriter' || cfg.animationMode === 'word';

    const displayLines =
      activeLine && isProgressiveReveal && heroLayout.lines.length === 1
        ? [visibleText || ' ']
        : activeLine && isProgressiveReveal
          ? (() => {
              const out: string[] = [];
              let rem = visibleCharCount;
              for (const ln of heroLayout.lines) {
                if (rem <= 0) break;
                const take = Math.min(ln.length, rem);
                out.push(ln.slice(0, take));
                rem -= ln.length + 1;
              }
              return out.length > 0 ? out : [' '];
            })()
          : heroLayout.lines;

    let squiggleAlpha = 1;
    let squiggleWipe = 1;
    if (activeLine && cfg.underlineEffect === 'draw') {
      squiggleWipe = isProgressiveReveal ? 1 : easeOutCubic(clamp((elapsed - 0.12) / 0.55, 0, 1));
    } else if (cfg.underlineEffect === 'pulse') {
      squiggleAlpha = 0.72 + 0.28 * Math.sin(time * 3.8);
    }

    let slopSpans: Array<[number, number]> = [];
    let heroHasSquiggle = false;
    let origLineY = blockTopY + totalHeroH + gapBetween;
    let caretFirstBaseline = blockTopY + heroLayout.fontSize * 0.86;
    let caretLineHeight = heroLayout.lineHeight;
    let caretFontSize = heroLayout.fontSize;
    let caretText = displayLines[displayLines.length - 1] || '';
    let caretLineIdx = Math.max(0, displayLines.length - 1);
    let caretFontFamily = activeHeroFamily;

    ctx.save();
    ctx.globalAlpha = enterAlpha;

    const useResolvedRewrite = !cfg.showRawInHero && Boolean(hooks.resolveDisplayLine);
    const useLayerExtraction =
      !useResolvedRewrite &&
      !cfg.showRawInHero &&
      activeFontReady &&
      displayLines.some(ln => ln.trim().length > 0);

    const hideFlaggedText = markStyle === 'emoji' || markStyle === 'image';
    const displayFont = hooks.heroDisplayFont || PLAIN_CONTEXT_FONT_FAMILY;

    if (useResolvedRewrite && hooks.resolveDisplayLine) {
      // Exact full-line JS rewrite (e.g. Sopan Sans soften.js / Kasar Sans kasar.js / Custom Sans):
      // preserves 100% of multi-word & cross-<p> sentence context across Chromium Canvas 2D & wrapped lines.
      const sourceText = activeLine && isProgressiveReveal ? visibleText : fullText;
      const activeSentenceCtx: ContextSentenceSlice = {
        prefix: sentenceCtx.prefix,
        suffix: sourceText.length >= fullText.length ? sentenceCtx.suffix : '',
      };
      const resolved = hooks.resolveDisplayLine(sourceText, activeSentenceCtx);
      const drawText = resolved.displayText;
      caretFontFamily = displayFont;

      // Merge manual Audio Censor word-block selections/exclusions when enabled
      const manualSpans = resolveManualCensorWordSpans(lyrics, activeLine, drawText, renderConfig);
      const effectiveSpans: Array<{ start: number; end: number }> = [];
      for (const sp of resolved.spans) {
        const excluded = manualSpans.excludeSpans.some(ex => sp.start < ex.end && sp.end > ex.start);
        if (!excluded) effectiveSpans.push(sp);
      }
      for (const inc of manualSpans.includeSpans) {
        const alreadyCovered = effectiveSpans.some(sp => inc.start >= sp.start && inc.end <= sp.end);
        if (!alreadyCovered) effectiveSpans.push(inc);
      }
      effectiveSpans.sort((a, b) => a.start - b.start);

      // Measure layout using FULL rewritten sentence so font size stays stable while typing
      const fullResolved = hooks.resolveDisplayLine(fullText, sentenceCtx);
      const stableLayout = fitHeroLayout(
        ctx,
        fullResolved.displayText || fullText,
        displayFont,
        contentW * 0.96,
        stageHeight * (cfg.showOriginalText ? 0.62 : 0.78),
        refSize,
        isPortrait,
        cfg.heroScale,
        Boolean(hooks.keepCommaTogether),
        Boolean(cfg.fixedFontSize)
      );

      ctx.font = `400 ${stableLayout.fontSize}px ${displayFont}`;
      const fullSentCount = splitBySentenceWithRanges(fullResolved.displayText || fullText).length;
      const wrappedRows =
        stableLayout.lines.length <= 1
          ? [{ text: drawText, start: 0, end: drawText.length }]
          : !cfg.fixedFontSize && fullSentCount >= 2 && stableLayout.lines.length === fullSentCount
            ? splitBySentenceWithRanges(drawText)
            : wrapLinesWithRanges(ctx, drawText, contentW * 0.96, Boolean(hooks.keepCommaTogether));

      const resolvedHeroH = wrappedRows.length * stableLayout.lineHeight;
      const resolvedBlockH = resolvedHeroH + (cfg.showOriginalText ? gapBetween + origBlockH : 0);
      const resolvedTopY = stageCenterY - resolvedBlockH / 2 + offsetY;
      origLineY = resolvedTopY + resolvedHeroH + gapBetween;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = palette.ink;

      let globalSpanIdx = 0;
      for (let i = 0; i < wrappedRows.length; i++) {
        const row = wrappedRows[i];
        const baselineY = resolvedTopY + stableLayout.fontSize * 0.86 + i * stableLayout.lineHeight;
        const rowW = ctx.measureText(row.text).width;
        const rowX = W / 2 - rowW / 2;

        const rowMarkSpans: Array<{ x0: number; x1: number; relStart: number; relEnd: number; idx: number }> = [];
        if (effectiveSpans.length > 0 && row.text.trim().length > 0) {
          for (const sp of effectiveSpans) {
            const ovStart = Math.max(sp.start, row.start);
            const ovEnd = Math.min(sp.end, row.end);
            if (ovEnd <= ovStart) continue;
            heroHasSquiggle = true;
            const relStart = ovStart - row.start;
            const relEnd = ovEnd - row.start;
            const x0 = rowX + ctx.measureText(row.text.slice(0, relStart)).width;
            const x1 = rowX + ctx.measureText(row.text.slice(0, relEnd)).width;
            rowMarkSpans.push({ x0, x1, relStart, relEnd, idx: globalSpanIdx++ });
          }
        }

        const drawRowMarks = () => {
          if (rowMarkSpans.length === 0) return;
          ctx.save();
          ctx.globalAlpha = enterAlpha * squiggleAlpha;
          for (const sp of rowMarkSpans) {
            drawSpanMark(
              ctx,
              markStyle,
              sp.x0,
              sp.x1,
              baselineY,
              stableLayout.fontSize,
              underlineColor,
              palette.isLight,
              squiggleWipe,
              markGradient,
              cfg.markEmojis,
              cfg.markImage,
              sp.idx
            );
          }
          ctx.restore();
        };

        if (markStyle === 'highlight') drawRowMarks();

        setCanvasDirection(ctx, isRtlText(row.text));
        ctx.fillStyle = palette.ink;
        if (hideFlaggedText && rowMarkSpans.length > 0 && !isRtlText(row.text)) {
          // Draw only the unflagged text chunks so emoji/image marks completely hide the flagged word
          let cursor = 0;
          for (const sp of rowMarkSpans) {
            if (sp.relStart > cursor) {
              const segX = rowX + ctx.measureText(row.text.slice(0, cursor)).width;
              ctx.fillText(row.text.slice(cursor, sp.relStart), segX, baselineY);
            }
            cursor = Math.max(cursor, sp.relEnd);
          }
          if (cursor < row.text.length) {
            const segX = rowX + ctx.measureText(row.text.slice(0, cursor)).width;
            ctx.fillText(row.text.slice(cursor), segX, baselineY);
          }
        } else {
          ctx.fillText(row.text, rowX, baselineY);
        }

        if (markStyle !== 'highlight') drawRowMarks();
      }

      caretText = wrappedRows[wrappedRows.length - 1]?.text || '';
      caretLineIdx = Math.max(0, wrappedRows.length - 1);

      // Update caret Y/size reference cleanly using stableLayout
      if (showCursor && (doneTypingAgo < 0 || Math.floor(time * 2.2) % 2 === 0)) {
        const lw = caretText.trim().length > 0 ? ctx.measureText(caretText).width : 0;
        const caretX = W / 2 + lw / 2 + Math.max(4, stableLayout.fontSize * 0.08);
        const caretH = stableLayout.fontSize * 0.9;
        const caretY =
          resolvedTopY +
          stableLayout.fontSize * 0.86 +
          caretLineIdx * stableLayout.lineHeight -
          stableLayout.fontSize * 0.78;
        ctx.fillStyle = palette.highlight;
        ctx.globalAlpha = enterAlpha * (doneTypingAgo > 0 ? clamp(1 - doneTypingAgo / 1.1, 0, 1) : 0.9);
        ctx.fillRect(caretX, caretY, Math.max(2, stableLayout.fontSize * 0.042), caretH);
      }
    } else if (useLayerExtraction) {
      const sourceText = activeLine && isProgressiveReveal ? visibleText : fullText;
      const alignedFs = Math.max(12, Math.round(heroLayout.fontSize));
      const alignedLh = Math.round(heroLayout.lineHeight);
      const canSliceSingleLine = !isRtlText(sourceText) && sourceText.trim().length > 0;

      // Bridge adjacent `<p>` lines belonging to the same sentence (e.g. `"unlocking your full"` + `"potential"`)
      // while shaping on 1 unwrapped line, then slice strictly `[targetStart .. targetEnd]` for display.
      // Monotonicity guard: if bridging would cancel a highlight that `sourceText` already had on its own
      // (e.g. SlopSans CUES guard when followed by another word), fall back to `sourceText` alone!
      let ctxPrefix = canSliceSingleLine ? sentenceCtx.prefix : '';
      let ctxSuffix = canSliceSingleLine && sourceText.length >= fullText.length ? sentenceCtx.suffix : '';
      let evalText = (ctxPrefix ? `${ctxPrefix} ` : '') + sourceText + (ctxSuffix ? ` ${ctxSuffix}` : '');
      let targetOffset = ctxPrefix ? ctxPrefix.length + 1 : 0;

      const layerLines = canSliceSingleLine ? [evalText] : displayLines;
      let layers = extractLineLayers(
        layerLines,
        activeHeroFamily,
        alignedFs,
        alignedLh,
        contentW,
        hooks.cacheKey
      );

      if (canSliceSingleLine && (ctxPrefix || ctxSuffix) && layers) {
        const soloLayers = extractLineLayers(
          [sourceText],
          activeHeroFamily,
          alignedFs,
          alignedLh,
          contentW,
          hooks.cacheKey
        );
        if (soloLayers && soloLayers.hasSquiggle) {
          const soloCov = soloLayers.squiggleSpans.reduce((s, [a, b]) => s + (b - a), 0);
          const probeX = getMeasureContext();
          if (probeX) probeX.font = `400 ${alignedFs}px ${activeHeroFamily}`;
          const tS = probeX ? probeX.measureText(evalText.slice(0, targetOffset)).width : 0;
          const tE = probeX ? probeX.measureText(evalText.slice(0, targetOffset + sourceText.length)).width : layers.textWidth;
          const tW = Math.max(1, tE - tS);
          const evalW = Math.max(1, layers.textWidth);
          const bridgedCov = layers.squiggleSpans.reduce((s, [a, b]) => {
            const c0 = clamp((a * evalW - tS) / tW, 0, 1);
            const c1 = clamp((b * evalW - tS) / tW, 0, 1);
            return s + Math.max(0, c1 - c0);
          }, 0);
          if (bridgedCov < soloCov - 0.02) {
            layers = soloLayers;
            ctxPrefix = '';
            ctxSuffix = '';
            evalText = sourceText;
            targetOffset = 0;
          }
        }
      }

      if (layers && layers.textMask) {
        if (layers.tintedTextColor !== palette.ink || !layers.tintedTextCanvas) {
          layers.tintedTextCanvas = tintMaskCanvas(layers.textMask, palette.ink, layers.tintedTextCanvas) || undefined;
          layers.tintedTextColor = palette.ink;
        }
        if (layers.squiggleMask) {
          if (layers.tintedSquiggleColor !== underlineColor || !layers.tintedSquiggleCanvas) {
            layers.tintedSquiggleCanvas =
              tintMaskCanvas(layers.squiggleMask, underlineColor, layers.tintedSquiggleCanvas) || undefined;
            layers.tintedSquiggleColor = underlineColor;
          }
        }

        // Compute wrapped visual row ranges against `sourceText` using heroLayout's exact fontSize
        // (avoids rounding-up `alignedFs` pushing a boundary word onto an extra row).
        let wrappedRows: Array<{ text: string; start: number; end: number }> = [];
        if (canSliceSingleLine && layers.leftAligned) {
          ctx.font = `400 ${heroLayout.fontSize}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
          const fullSentCount = splitBySentenceWithRanges(fullText).length;
          wrappedRows =
            heroLayout.lines.length <= 1
              ? [{ text: sourceText, start: 0, end: sourceText.length }]
              : !cfg.fixedFontSize && fullSentCount >= 2 && heroLayout.lines.length === fullSentCount
                ? splitBySentenceWithRanges(sourceText)
                : wrapLinesWithRanges(ctx, sourceText, contentW * 0.96, Boolean(hooks.keepCommaTogether));
        }

        const useMultiRowSlice = canSliceSingleLine && layers.leftAligned && wrappedRows.length > 0;
        const actualHeroH = useMultiRowSlice ? wrappedRows.length * alignedLh : totalHeroH;
        const actualBlockH = actualHeroH + (cfg.showOriginalText ? gapBetween + origBlockH : 0);
        const actualTopY = stageCenterY - actualBlockH / 2 + offsetY;
        const firstLineBaseline = actualTopY + alignedFs * 0.86;
        if (useMultiRowSlice) {
          origLineY = actualTopY + actualHeroH + gapBetween;
          caretFirstBaseline = firstLineBaseline;
          caretLineHeight = alignedLh;
          caretFontSize = alignedFs;
          caretText = wrappedRows[wrappedRows.length - 1]?.text || '';
          caretLineIdx = Math.max(0, wrappedRows.length - 1);
        }

        if (useMultiRowSlice) {
          // Measure slice X offsets with the exact same font stack used to render `layers`
          const mCtx = getMeasureContext();
          if (mCtx) {
            mCtx.font = `400 ${alignedFs}px ${activeHeroFamily}`;
            setCanvasDirection(mCtx, false);
          }

          if (layers.hasSquiggle && layers.tintedSquiggleCanvas) {
            heroHasSquiggle = true;
            if (ctxPrefix || ctxSuffix) {
              // Project `layers.squiggleSpans` (normalized to `evalText`) strictly onto `[targetStart..targetEnd]`
              const tStartPx = mCtx ? mCtx.measureText(evalText.slice(0, targetOffset)).width : 0;
              const tEndPx = mCtx
                ? mCtx.measureText(evalText.slice(0, targetOffset + sourceText.length)).width
                : layers.textWidth;
              const tW = Math.max(1, tEndPx - tStartPx);
              const evalW = Math.max(1, layers.textWidth);
              const mapped: Array<[number, number]> = [];
              for (const [n0, n1] of layers.squiggleSpans) {
                const p0 = n0 * evalW;
                const p1 = n1 * evalW;
                const c0 = clamp((p0 - tStartPx) / tW, 0, 1);
                const c1 = clamp((p1 - tStartPx) / tW, 0, 1);
                if (c1 - c0 > 0.015) mapped.push([c0, c1]);
              }
              slopSpans = mapped;
            } else {
              slopSpans = layers.squiggleSpans;
            }
          }

          let colrSpanIdx = 0;
          for (let i = 0; i < wrappedRows.length; i++) {
            const row = wrappedRows[i];
            if (!row.text.trim()) continue;
            const rowBaseline = firstLineBaseline + i * alignedLh;
            const drawY = Math.round(rowBaseline - layers.baselineY);

            const srcStartX =
              layers.padX +
              (mCtx ? mCtx.measureText(evalText.slice(0, targetOffset + row.start)).width : 0);
            const srcEndX =
              layers.padX +
              (mCtx ? mCtx.measureText(evalText.slice(0, targetOffset + row.end)).width : layers.textWidth);
            const sx = Math.max(0, Math.floor(srcStartX) - 1);
            const sxEnd = Math.min(layers.width, Math.ceil(srcEndX) + 1);
            const sw = Math.max(1, sxEnd - sx);
            const dstX = Math.round(W / 2 - sw / 2);

            const rowOverlaySpans: Array<{ x0: number; x1: number; idx: number }> = [];
            if (layers.hasSquiggle && markStyle !== 'underline' && layers.squiggleSpans.length > 0) {
              for (const [n0, n1] of layers.squiggleSpans) {
                const spanSrc0 = layers.padX + n0 * layers.textWidth;
                const spanSrc1 = layers.padX + n1 * layers.textWidth;
                const ov0 = Math.max(spanSrc0, srcStartX);
                const ov1 = Math.min(spanSrc1, srcEndX);
                if (ov1 - ov0 < 2) continue;
                rowOverlaySpans.push({
                  x0: dstX + (ov0 - sx),
                  x1: dstX + (ov1 - sx),
                  idx: colrSpanIdx++,
                });
              }
            }

            const drawRowSquiggle = () => {
              if (!layers.hasSquiggle || markStyle === 'none') return;
              if (markStyle === 'underline') {
                if (!layers.tintedSquiggleCanvas) return;
                ctx.save();
                ctx.globalAlpha = enterAlpha * squiggleAlpha;
                if (squiggleWipe < 0.999) {
                  ctx.beginPath();
                  ctx.rect(dstX, drawY, sw * squiggleWipe, layers.height);
                  ctx.clip();
                }
                ctx.drawImage(layers.tintedSquiggleCanvas, sx, 0, sw, layers.height, dstX, drawY, sw, layers.height);
                ctx.restore();
                return;
              }
              if (rowOverlaySpans.length === 0) return;
              ctx.save();
              ctx.globalAlpha = enterAlpha * squiggleAlpha;
              for (const sp of rowOverlaySpans) {
                drawSpanMark(
                  ctx,
                  markStyle,
                  sp.x0,
                  sp.x1,
                  rowBaseline,
                  alignedFs,
                  underlineColor,
                  palette.isLight,
                  squiggleWipe,
                  markGradient,
                  cfg.markEmojis,
                  cfg.markImage,
                  sp.idx
                );
              }
              ctx.restore();
            };

            const drawRowText = () => {
              ctx.save();
              if (hideFlaggedText && rowOverlaySpans.length > 0) {
                // Punch out flagged span rectangles with even-odd clip so text is completely hidden behind emoji/image
                const holePad = Math.max(2, alignedFs * 0.04);
                ctx.beginPath();
                ctx.rect(0, 0, W, H);
                for (const sp of rowOverlaySpans) {
                  ctx.rect(
                    sp.x0 - holePad,
                    rowBaseline - alignedFs * 0.95,
                    sp.x1 - sp.x0 + holePad * 2,
                    alignedFs * 1.32
                  );
                }
                ctx.clip('evenodd');
              }
              if (hooks.usePlainTextWithColrSquiggle) {
                ctx.font = `400 ${alignedFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
                ctx.fillStyle = palette.ink;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'alphabetic';
                setCanvasDirection(ctx, isRtlText(row.text));
                ctx.fillText(row.text, W / 2, rowBaseline);
              } else if (layers.tintedTextCanvas) {
                ctx.drawImage(layers.tintedTextCanvas, sx, 0, sw, layers.height, dstX, drawY, sw, layers.height);
              }
              ctx.restore();
            };

            const drawMarkUnderText =
              markStyle === 'highlight' || (markStyle === 'underline' && Boolean(hooks.drawSquiggleUnderText));
            if (drawMarkUnderText) {
              drawRowSquiggle();
              drawRowText();
            } else {
              drawRowText();
              drawRowSquiggle();
            }

            // Draw any manual Audio Censor word-block marks on COLR presets (Slop Sans / Sawit Sans)
            const colrManual = resolveManualCensorWordSpans(lyrics, activeLine, sourceText, renderConfig);
            if (colrManual.includeSpans.length > 0 && row.text.trim().length > 0) {
              ctx.save();
              ctx.font = `400 ${alignedFs}px ${hooks.usePlainTextWithColrSquiggle ? PLAIN_CONTEXT_FONT_FAMILY : activeHeroFamily}`;
              const rowW = ctx.measureText(row.text).width;
              const rowLeftX = W / 2 - rowW / 2;
              ctx.globalAlpha = enterAlpha * squiggleAlpha;
              let mIdx = 0;
              for (const sp of colrManual.includeSpans) {
                const ovStart = Math.max(sp.start, row.start);
                const ovEnd = Math.min(sp.end, row.end);
                if (ovEnd <= ovStart) continue;
                heroHasSquiggle = true;
                const relStart = ovStart - row.start;
                const relEnd = ovEnd - row.start;
                const mx0 = rowLeftX + ctx.measureText(row.text.slice(0, relStart)).width;
                const mx1 = rowLeftX + ctx.measureText(row.text.slice(0, relEnd)).width;
                drawSpanMark(
                  ctx,
                  markStyle,
                  mx0,
                  mx1,
                  rowBaseline,
                  alignedFs,
                  underlineColor,
                  palette.isLight,
                  squiggleWipe,
                  markGradient,
                  cfg.markEmojis,
                  cfg.markImage,
                  100 + mIdx++
                );
              }
              ctx.restore();
            }
          }
        } else {
          // Centered fallback (RTL lines)
          const drawX = Math.round(W / 2 - layers.width / 2);
          const drawY = Math.round(firstLineBaseline - layers.baselineY);
          const spanOriginX = drawX + (layers.width - layers.textWidth) / 2;
          const rtlOverlaySpans =
            layers.hasSquiggle && markStyle !== 'underline'
              ? layers.squiggleSpans.map(([n0, n1], idx) => ({
                  x0: spanOriginX + n0 * layers.textWidth,
                  x1: spanOriginX + n1 * layers.textWidth,
                  idx,
                }))
              : [];

          const drawSquiggle = () => {
            if (!layers.hasSquiggle) return;
            heroHasSquiggle = true;
            slopSpans = layers.squiggleSpans;
            if (markStyle === 'none') return;
            if (markStyle === 'underline') {
              if (!layers.tintedSquiggleCanvas) return;
              ctx.save();
              ctx.globalAlpha = enterAlpha * squiggleAlpha;
              if (squiggleWipe < 0.999) {
                ctx.beginPath();
                ctx.rect(drawX, drawY, layers.width * squiggleWipe, layers.height);
                ctx.clip();
              }
              ctx.drawImage(layers.tintedSquiggleCanvas, drawX, drawY);
              ctx.restore();
              return;
            }
            if (rtlOverlaySpans.length === 0) return;
            ctx.save();
            ctx.globalAlpha = enterAlpha * squiggleAlpha;
            for (const sp of rtlOverlaySpans) {
              drawSpanMark(
                ctx,
                markStyle,
                sp.x0,
                sp.x1,
                firstLineBaseline,
                alignedFs,
                underlineColor,
                palette.isLight,
                squiggleWipe,
                markGradient,
                cfg.markEmojis,
                cfg.markImage,
                sp.idx
              );
            }
            ctx.restore();
          };

          const drawCleanText = () => {
            ctx.save();
            if (hideFlaggedText && rtlOverlaySpans.length > 0) {
              const holePad = Math.max(2, alignedFs * 0.04);
              ctx.beginPath();
              ctx.rect(0, 0, W, H);
              for (const sp of rtlOverlaySpans) {
                ctx.rect(
                  sp.x0 - holePad,
                  firstLineBaseline - alignedFs * 0.95,
                  sp.x1 - sp.x0 + holePad * 2,
                  alignedFs * 1.32
                );
              }
              ctx.clip('evenodd');
            }
            if (hooks.usePlainTextWithColrSquiggle) {
              ctx.font = `400 ${alignedFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
              ctx.fillStyle = palette.ink;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'alphabetic';
              for (let i = 0; i < displayLines.length; i++) {
                const ln = displayLines[i];
                setCanvasDirection(ctx, isRtlText(ln));
                ctx.fillText(ln, W / 2, firstLineBaseline + i * alignedLh);
              }
            } else if (layers.tintedTextCanvas) {
              ctx.drawImage(layers.tintedTextCanvas, drawX, drawY);
            }
            ctx.restore();
          };

          const drawMarkUnderText =
            markStyle === 'highlight' || (markStyle === 'underline' && Boolean(hooks.drawSquiggleUnderText));
          if (drawMarkUnderText) {
            drawSquiggle();
            drawCleanText();
          } else {
            drawCleanText();
            drawSquiggle();
          }
        }
      } else {
        ctx.font = `400 ${heroLayout.fontSize}px ${activeHeroFamily}`;
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        for (let i = 0; i < displayLines.length; i++) {
          ctx.fillText(displayLines[i], W / 2, blockTopY + heroLayout.fontSize * 0.86 + i * heroLayout.lineHeight);
        }
      }
    } else {
      ctx.font = `400 ${heroLayout.fontSize}px ${displayFont}`;
      ctx.fillStyle = palette.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      for (let i = 0; i < displayLines.length; i++) {
        const ln = displayLines[i];
        setCanvasDirection(ctx, isRtlText(ln));
        ctx.fillText(ln, W / 2, blockTopY + heroLayout.fontSize * 0.86 + i * heroLayout.lineHeight);
      }
    }

    if (
      !useResolvedRewrite &&
      showCursor &&
      displayLines.length > 0 &&
      (doneTypingAgo < 0 || Math.floor(time * 2.2) % 2 === 0)
    ) {
      ctx.font = `400 ${caretFontSize}px ${caretFontFamily}`;
      const lw = caretText.trim().length > 0 ? ctx.measureText(caretText).width : 0;
      const caretX = W / 2 + lw / 2 + Math.max(4, caretFontSize * 0.08);
      const caretH = caretFontSize * 0.9;
      const caretY = caretFirstBaseline + caretLineIdx * caretLineHeight - caretFontSize * 0.78;
      ctx.fillStyle = cfg.showRawInHero ? palette.ink : palette.highlight;
      ctx.globalAlpha = enterAlpha * (doneTypingAgo > 0 ? clamp(1 - doneTypingAgo / 1.1, 0, 1) : 0.9);
      ctx.fillRect(caretX, caretY, Math.max(2, caretFontSize * 0.042), caretH);
    }

    ctx.restore();

    if (cfg.showOriginalText) {
      drawOriginalSubline(ctx, {
        text: fullText,
        visibleLen: activeLine && isProgressiveReveal ? visibleCharCount : fullText.length,
        centerX: W / 2,
        y: origLineY,
        maxWidth: contentW * 0.92,
        fontSize: origFs,
        palette,
        cfg,
        hooks,
        sentenceCtx,
        slopSpans,
        heroHasSquiggle,
        alpha: enterAlpha,
      });
    }
  }
  }

  // 5. Minimal Editorial Status Pills
  if (cfg.showStatusBar) {
    const pillFs = Math.max(8, refSize * (isPortrait ? 0.022 : 0.0185));
    const pillH = pillFs * 2.15;
    const gap = pillFs * 0.65;
    const barY = H - padY - pillH;
    const pills: Array<{ text: string; active?: boolean }> = [
      { text: hooks.fontLabel, active: !cfg.showRawInHero },
      { text: cfg.showRawInHero ? 'Original View' : 'Show Original: ' + (cfg.showOriginalText ? 'On' : 'Off') },
    ];
    if (duration > 0) pills.push({ text: `${formatClipTime(time)} / ${formatClipTime(duration)}` });

    ctx.save();
    ctx.font = `400 ${pillFs}px ${PLAIN_CONTEXT_FONT_FAMILY}`;
    const widths = pills.map(p => ctx.measureText(p.text).width + pillH * 0.96);
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (pills.length - 1);
    let px = W / 2 - totalW / 2;
    for (let i = 0; i < pills.length; i++) {
      drawPill(ctx, pills[i].text, px, barY, pillH, pillFs, palette, pills[i].active);
      px += widths[i] + gap;
    }
    ctx.restore();
  }

  // 6. Subtle Progress Hairline
  if (cfg.showProgressLine && duration > 0) {
    const barH = Math.max(2, Math.round(H * 0.0035));
    ctx.fillStyle = palette.line;
    ctx.fillRect(0, H - barH, W, barH);
    ctx.fillStyle = palette.highlight;
    ctx.fillRect(0, H - barH, W * clamp(time / duration, 0, 1), barH);
  }
}

// ── Shared Config Sanitizer ──────────────────────────────────────────────────

export function sanitizeContextSansBaseConfig(
  src: Record<string, any>,
  defaults: ContextSansBaseConfig
): ContextSansBaseConfig {
  const validThemes: readonly ContextSansStageTheme[] = ['light', 'dark', 'shared'];
  const validMarkStyles: readonly ContextSansMarkStyle[] = [
    'none',
    'underline',
    'highlight',
    'censor',
    'strikethrough',
    'cross',
    'emoji',
    'image',
  ];
  const validAnims: readonly ContextSansAnimation[] = ['none', 'fade', 'slide', 'typewriter', 'word'];
  const validEffects: readonly ContextSansUnderlineEffect[] = ['instant', 'draw', 'pulse'];
  const validLabels: readonly ContextSansOriginalLabel[] = ['typed', 'original', 'custom', 'none'];
  const twSpeed = Number(src.typewriterSpeed);
  const heroScale = Number(src.heroScale);
  const origScale = Number(src.originalScale);

  return {
    stageTheme: validThemes.includes(src.stageTheme) ? src.stageTheme : defaults.stageTheme,
    underlineColor: normalizeHex6(src.underlineColor, defaults.underlineColor),
    useCustomUnderlineColor:
      src.useCustomUnderlineColor !== undefined
        ? Boolean(src.useCustomUnderlineColor)
        : defaults.useCustomUnderlineColor,
    markStyle: validMarkStyles.includes(src.markStyle) ? src.markStyle : defaults.markStyle,
    markEmojis:
      typeof src.markEmojis === 'string' && src.markEmojis.trim().length > 0
        ? src.markEmojis.slice(0, 120)
        : defaults.markEmojis,
    markImage:
      typeof src.markImage === 'string' && src.markImage.startsWith('data:image/')
        ? src.markImage
        : defaults.markImage,
    animationMode: validAnims.includes(src.animationMode) ? src.animationMode : defaults.animationMode,
    underlineEffect: validEffects.includes(src.underlineEffect)
      ? src.underlineEffect
      : defaults.underlineEffect,
    typewriterSpeed: clamp(
      Number.isFinite(twSpeed) ? Math.round(twSpeed * 10) / 10 : defaults.typewriterSpeed,
      0.5,
      2.0
    ),
    typewriterCursor:
      src.typewriterCursor !== undefined ? Boolean(src.typewriterCursor) : defaults.typewriterCursor,
    showOriginalText:
      src.showOriginalText !== undefined ? Boolean(src.showOriginalText) : defaults.showOriginalText,
    showRawInHero:
      src.showRawInHero !== undefined ? Boolean(src.showRawInHero) : defaults.showRawInHero,
    originalLabel: validLabels.includes(src.originalLabel) ? src.originalLabel : defaults.originalLabel,
    customOriginalLabel:
      typeof src.customOriginalLabel === 'string'
        ? src.customOriginalLabel.slice(0, 48)
        : defaults.customOriginalLabel,
    highlightOriginalWords:
      src.highlightOriginalWords !== undefined
        ? Boolean(src.highlightOriginalWords)
        : defaults.highlightOriginalWords,
    onlyWhenChanged:
      src.onlyWhenChanged !== undefined ? Boolean(src.onlyWhenChanged) : defaults.onlyWhenChanged,
    fixedFontSize:
      src.fixedFontSize !== undefined ? Boolean(src.fixedFontSize) : defaults.fixedFontSize,
    heroScale: clamp(
      Number.isFinite(heroScale) ? Math.round(heroScale * 20) / 20 : defaults.heroScale,
      0.6,
      1.6
    ),
    originalScale: clamp(
      Number.isFinite(origScale) ? Math.round(origScale * 20) / 20 : defaults.originalScale,
      0.6,
      1.6
    ),
    showHeader: src.showHeader !== undefined ? Boolean(src.showHeader) : defaults.showHeader,
    showStatusBar:
      src.showStatusBar !== undefined ? Boolean(src.showStatusBar) : defaults.showStatusBar,
    showProgressLine:
      src.showProgressLine !== undefined ? Boolean(src.showProgressLine) : defaults.showProgressLine,
    showNeighborLines:
      src.showNeighborLines !== undefined ? Boolean(src.showNeighborLines) : defaults.showNeighborLines,
  };
}

// ── Reusable Settings Controls (rendered inside components/RenderSettings.tsx) ─

interface ContextSansCommonControlsProps {
  title: string;
  badge: string;
  defaultUnderlineColor: string;
  cfg: ContextSansBaseConfig;
  update: (patch: Partial<ContextSansBaseConfig>) => void;
  sharedProps: SpecialPresetSettingsProps;
  extraHeader?: React.ReactNode;
  extraOriginalControls?: React.ReactNode;
}

export const ContextSansCommonControls: React.FC<ContextSansCommonControlsProps> = ({
  title,
  badge,
  defaultUnderlineColor,
  cfg,
  update,
  sharedProps,
  extraHeader,
  extraOriginalControls,
}) => {
  const markImageInputRef = useRef<HTMLInputElement>(null);
  const displayColor = cfg.useCustomUnderlineColor
    ? normalizeHex6(cfg.underlineColor, defaultUnderlineColor)
    : defaultUnderlineColor;
  const activeMarkStyle: ContextSansMarkStyle = cfg.markStyle || 'underline';

  const handleMarkImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (!file.type.startsWith('image/') && !isSvg) {
      e.target.value = '';
      return;
    }
    if (isSvg) {
      try {
        let txt = await file.text();
        const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
        const svg = doc.documentElement;
        if (svg && svg.nodeName.toLowerCase() === 'svg') {
          const vb = (svg.getAttribute('viewBox') || '')
            .trim()
            .split(/[\s,]+/)
            .map(Number);
          const w = vb.length === 4 && vb[2] > 0 ? vb[2] : parseFloat(svg.getAttribute('width') || '') || 256;
          const h = vb.length === 4 && vb[3] > 0 ? vb[3] : parseFloat(svg.getAttribute('height') || '') || 256;
          const k = 256 / Math.max(w, h);
          svg.setAttribute('width', String(Math.round(w * k)));
          svg.setAttribute('height', String(Math.round(h * k)));
          if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          txt = new XMLSerializer().serializeToString(svg);
        }
        const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(txt);
        void preloadContextMarkImage(dataUrl);
        update({ markImage: dataUrl, markStyle: 'image' });
      } catch {
        // Ignore malformed SVG
      }
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      if (typeof ev.target?.result === 'string') {
        void preloadContextMarkImage(ev.target.result);
        update({ markImage: ev.target.result, markStyle: 'image' });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
          {title}
        </span>
        <span className="text-[10px] font-mono text-zinc-500">{badge}</span>
      </div>

      {extraHeader}

      {/* Theme Selector */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Theme</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'light', label: 'Light Paper', bg: '#fcf5e6', fg: '#12101a' },
              { id: 'dark', label: 'Dark Ink', bg: '#111014', fg: '#f5f0e6' },
              { id: 'shared', label: 'Shared', bg: 'linear-gradient(120deg,#9333ea 0 50%,#e8a33d 50%)', fg: '#fff' },
            ] as ReadonlyArray<{ id: ContextSansStageTheme; label: string; bg: string; fg: string }>
          ).map(th => (
            <button
              key={th.id}
              type="button"
              onClick={() => update({ stageTheme: th.id })}
              className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-all ${
                cfg.stageTheme === th.id
                  ? 'border-purple-400 bg-purple-600/20 text-white'
                  : 'border-white/10 bg-zinc-800/40 text-zinc-300 hover:border-white/25'
              }`}
            >
              <span
                className="w-full h-4 rounded-sm border border-black/15 flex items-center justify-center text-[9px] font-bold"
                style={{ background: th.bg, color: th.fg }}
              >
                Aa
              </span>
              <span className="text-[10px] leading-none">{th.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Mark Style */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Mark Style</span>
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'none', label: 'None', title: 'No mark' },
              { id: 'underline', label: 'Underline', title: 'Underline' },
              { id: 'highlight', label: 'Highlight', title: 'Text Highlight' },
              { id: 'censor', label: 'Censor', title: 'Censor Block' },
              { id: 'strikethrough', label: 'Strike', title: 'Strikethrough' },
              { id: 'cross', label: 'Cross', title: 'Cross Out (X)' },
              { id: 'emoji', label: 'Emoji', title: 'Emoji Replacement' },
              { id: 'image', label: 'Image', title: 'Image / SVG Replacement' },
            ] as ReadonlyArray<{ id: ContextSansMarkStyle; label: string; title: string }>
          ).map(st => (
            <button
              key={st.id}
              type="button"
              title={st.title}
              onClick={() => update({ markStyle: st.id })}
              className={`px-1.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all truncate ${
                activeMarkStyle === st.id
                  ? 'bg-purple-600 border-purple-500 text-white'
                  : 'bg-zinc-800/40 border-white/10 text-zinc-300 hover:border-white/25'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {activeMarkStyle === 'emoji' && (
          <div className="bg-zinc-800/30 border border-white/5 rounded-lg p-2.5 space-y-2 mt-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-zinc-400">Replacement Emojis (hides flagged text)</span>
            </div>
            <input
              type="text"
              aria-label="Mark Emojis"
              maxLength={120}
              value={cfg.markEmojis ?? DEFAULT_CONTEXT_MARK_EMOJIS}
              onChange={e => update({ markEmojis: e.target.value })}
              placeholder="🤬 🔥 💀 🚫"
              className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
            />
            <div className="flex flex-wrap gap-1">
              {CONTEXT_EMOJI_PRESETS.map(p => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => update({ markEmojis: p.value })}
                  className={`px-2 py-1 rounded-md text-[11px] border transition-colors ${
                    (cfg.markEmojis || '').trim() === p.value
                      ? 'bg-purple-600/30 border-purple-400 text-white'
                      : 'bg-zinc-800/60 border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeMarkStyle === 'image' && (
          <div className="bg-zinc-800/30 border border-white/5 rounded-lg p-2.5 space-y-2 mt-1.5">
            <span className="text-[10px] text-zinc-400 block">
              Replacement Image / SVG (hides flagged text)
            </span>
            <input
              ref={markImageInputRef}
              type="file"
              accept="image/*,.svg"
              onChange={handleMarkImageUpload}
              className="hidden"
            />
            {cfg.markImage ? (
              <div className="flex items-center gap-2.5 bg-zinc-900/70 p-2 rounded-lg border border-white/10">
                <div className="w-9 h-9 rounded bg-zinc-800 flex items-center justify-center overflow-hidden border border-white/10 shrink-0">
                  <img src={cfg.markImage} alt="Mark" className="w-full h-full object-contain" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-zinc-200 truncate">Image / SVG Loaded</p>
                  <button
                    type="button"
                    onClick={() => update({ markImage: undefined })}
                    className="text-[10px] text-red-400 hover:text-red-300 flex items-center gap-1 mt-0.5"
                  >
                    <Trash2 size={10} /> Remove
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => markImageInputRef.current?.click()}
                  className="p-1.5 hover:bg-white/10 rounded-md text-zinc-400 hover:text-white transition-colors"
                  title="Change Image / SVG"
                  aria-label="Change Mark Image"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => markImageInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 bg-zinc-800/60 border border-dashed border-white/15 hover:border-purple-500/50 rounded-lg px-3 py-2.5 text-zinc-400 hover:text-purple-300 transition-colors"
              >
                <Upload size={14} />
                <span className="text-xs">Upload Image / SVG</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Underline / Mark Color */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1 flex items-center gap-1">
            <Palette size={11} /> Mark Color
          </span>
          {cfg.useCustomUnderlineColor && (
            <button
              type="button"
              onClick={() =>
                update({ useCustomUnderlineColor: false, underlineColor: defaultUnderlineColor })
              }
              className="text-[10px] text-zinc-400 hover:text-purple-300 flex items-center gap-0.5 transition-colors"
            >
              <RotateCcw size={10} /> Default
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 bg-zinc-800/40 border border-white/10 rounded-lg p-2">
          <input
            type="color"
            aria-label="Underline Color"
            value={displayColor}
            onChange={e => update({ useCustomUnderlineColor: true, underlineColor: e.target.value })}
            className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
          />
          <div className="flex flex-wrap gap-1.5 flex-1">
            {CONTEXT_UNDERLINE_SWATCHES.map(sw => (
              <button
                key={sw.color}
                type="button"
                title={sw.label}
                aria-label={sw.label}
                onClick={() => update({ useCustomUnderlineColor: true, underlineColor: sw.color })}
                className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${
                  displayColor.toLowerCase() === sw.color.toLowerCase()
                    ? 'border-purple-300 ring-2 ring-purple-500/70'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: sw.color }}
              />
            ))}
          </div>
          <span className="text-[10px] font-mono text-zinc-400 shrink-0">{displayColor.toUpperCase()}</span>
        </div>
      </div>

      {/* Animation & Transition */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1 flex items-center gap-1">
          <Sliders size={11} /> Animation / Transition
        </span>
        <div className="grid grid-cols-6 gap-1.5">
          {(
            [
              { id: 'none', label: 'None', title: 'No animation', span: 'col-span-2' },
              { id: 'fade', label: 'Fade', title: 'Fade in/out', span: 'col-span-2' },
              { id: 'slide', label: 'Slide', title: 'Slide in/out', span: 'col-span-2' },
              { id: 'typewriter', label: 'Typewriter', title: 'Type character by character', span: 'col-span-3' },
              { id: 'word', label: 'Word Sync', title: 'Reveal word-by-word synced to word timestamps', span: 'col-span-3' },
            ] as ReadonlyArray<{ id: ContextSansAnimation; label: string; title: string; span: string }>
          ).map(a => (
            <button
              key={a.id}
              type="button"
              title={a.title}
              onClick={() => update({ animationMode: a.id })}
              className={`${a.span} px-1.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all ${
                cfg.animationMode === a.id
                  ? 'bg-purple-600 border-purple-500 text-white'
                  : 'bg-zinc-800/40 border-white/10 text-zinc-300 hover:border-white/25'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>

        {cfg.animationMode === 'typewriter' && (
          <div className="bg-zinc-800/30 border border-white/5 rounded-lg p-2.5 space-y-2 mt-1.5">
            <div className="space-y-1">
              <div className="flex justify-between text-[10px]">
                <span className="text-zinc-400">Typewriter Speed</span>
                <span className="text-zinc-300 font-mono">{cfg.typewriterSpeed.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                aria-label="Typewriter Speed"
                min={0.5}
                max={2.0}
                step={0.1}
                value={cfg.typewriterSpeed}
                onChange={e => update({ typewriterSpeed: parseFloat(e.target.value) })}
                className={SPECIAL_SLIDER_CLASS}
              />
            </div>
            <SpecialToggleRow
              label="Blinking Cursor"
              description="Show minimal caret while typing"
              checked={cfg.typewriterCursor}
              onChange={val => update({ typewriterCursor: val })}
            />
          </div>
        )}
      </div>

      {/* Mark Effect */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Mark Effect</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'instant', label: 'Instant' },
              { id: 'draw', label: 'Draw-In' },
              { id: 'pulse', label: 'Subtle Pulse' },
            ] as ReadonlyArray<{ id: ContextSansUnderlineEffect; label: string }>
          ).map(eff => (
            <button
              key={eff.id}
              type="button"
              onClick={() => update({ underlineEffect: eff.id })}
              className={`px-2 py-1.5 rounded-lg text-[10px] font-medium border transition-all ${
                cfg.underlineEffect === eff.id
                  ? 'bg-purple-600 border-purple-500 text-white'
                  : 'bg-zinc-800/40 border-white/10 text-zinc-300 hover:border-white/25'
              }`}
            >
              {eff.label}
            </button>
          ))}
        </div>
      </div>

      {/* Typography Size */}
      <div className="space-y-2 bg-zinc-800/30 border border-white/5 rounded-lg p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] text-zinc-500 font-bold uppercase">Typography Size</div>
          <div className="inline-flex rounded-md border border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => update({ fixedFontSize: false })}
              className={`px-2 py-0.5 text-[10px] font-medium transition-colors ${
                !cfg.fixedFontSize
                  ? 'bg-purple-600 text-white'
                  : 'bg-zinc-800/60 text-zinc-400 hover:text-zinc-200'
              }`}
              title="Scale each line dynamically to fit stage width"
            >
              Auto-Fit
            </button>
            <button
              type="button"
              onClick={() => update({ fixedFontSize: true })}
              className={`px-2 py-0.5 text-[10px] font-medium transition-colors ${
                cfg.fixedFontSize
                  ? 'bg-purple-600 text-white'
                  : 'bg-zinc-800/60 text-zinc-400 hover:text-zinc-200'
              }`}
              title="Keep a constant font size across all lines"
            >
              Fixed Size
            </button>
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span className="text-zinc-300">Main Line Size</span>
            <span className="text-zinc-400 font-mono">{cfg.heroScale.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            aria-label="Main Line Font Size"
            min={0.6}
            max={1.6}
            step={0.05}
            value={cfg.heroScale}
            onChange={e => update({ heroScale: parseFloat(e.target.value) })}
            className={SPECIAL_SLIDER_CLASS}
          />
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span className="text-zinc-300">Original Text Size</span>
            <span className="text-zinc-400 font-mono">{cfg.originalScale.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            aria-label="Original Text Font Size"
            min={0.6}
            max={1.6}
            step={0.05}
            value={cfg.originalScale}
            onChange={e => update({ originalScale: parseFloat(e.target.value) })}
            className={SPECIAL_SLIDER_CLASS}
          />
        </div>
      </div>

      {/* Original Text Display */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Original Text Display</span>
        <SpecialToggleRow
          label="Show Original Text"
          description="Show original line underneath the main line"
          checked={cfg.showOriginalText}
          onChange={val => update({ showOriginalText: val })}
        />
        <SpecialToggleRow
          label="Show Original in Main Line"
          description='Disable contextual alternates in main line ("Show the original")'
          checked={cfg.showRawInHero}
          onChange={val => update({ showRawInHero: val })}
        />
        {cfg.showOriginalText && (
          <>
            <div className="space-y-1.5">
              <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Original Label</span>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'typed', label: 'You typed:' },
                    { id: 'original', label: 'Original:' },
                    { id: 'custom', label: 'Custom' },
                    { id: 'none', label: 'No label' },
                  ] as ReadonlyArray<{ id: ContextSansOriginalLabel; label: string }>
                ).map(lbl => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => update({ originalLabel: lbl.id })}
                    className={`px-1.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all truncate ${
                      cfg.originalLabel === lbl.id
                        ? 'bg-purple-600 border-purple-500 text-white'
                        : 'bg-zinc-800/40 border-white/10 text-zinc-300 hover:border-white/25'
                    }`}
                  >
                    {lbl.label}
                  </button>
                ))}
              </div>
              {cfg.originalLabel === 'custom' && (
                <input
                  type="text"
                  aria-label="Custom Original Label"
                  maxLength={48}
                  value={cfg.customOriginalLabel}
                  onChange={e => update({ customOriginalLabel: e.target.value })}
                  placeholder="e.g. Teks asli:"
                  className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
              )}
            </div>
            <SpecialToggleRow
              label="Highlight Changed Words"
              description="Tint flagged/replaced words with underline color"
              checked={cfg.highlightOriginalWords}
              onChange={val => update({ highlightOriginalWords: val })}
            />
            {extraOriginalControls}
            <SpecialToggleRow
              label="Only Show When Changed"
              description="Hide original line unless a word is flagged or replaced"
              checked={cfg.onlyWhenChanged}
              onChange={val => update({ onlyWhenChanged: val })}
            />
          </>
        )}
      </div>

      {/* Layout Chrome */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Layout Elements</span>
        <SpecialToggleRow
          label="Top Header Bar"
          description="Show font title & track info"
          checked={cfg.showHeader}
          onChange={val => update({ showHeader: val })}
        />
        <SpecialToggleRow
          label="Bottom Status Pills"
          description="Minimal rounded status pills and time indicator"
          checked={cfg.showStatusBar}
          onChange={val => update({ showStatusBar: val })}
        />
        <SpecialToggleRow
          label="Progress Hairline"
          description="Thin progress bar along the bottom edge"
          checked={cfg.showProgressLine}
          onChange={val => update({ showProgressLine: val })}
        />
        <SpecialToggleRow
          label="Neighbor Lyric Lines"
          description="Show faded previous and next lines for context"
          checked={cfg.showNeighborLines}
          onChange={val => update({ showNeighborLines: val })}
        />
      </div>

      {cfg.stageTheme === 'shared' && (
        <SpecialSharedSettings
          config={sharedProps.config}
          setConfig={sharedProps.setConfig}
          customFontName={sharedProps.customFontName}
          onFontUpload={sharedProps.onFontUpload}
          onClearCustomFont={sharedProps.onClearCustomFont}
          hasVideoTrack={sharedProps.hasVideoTrack}
          showAlignment={false}
        />
      )}
    </div>
  );
};
