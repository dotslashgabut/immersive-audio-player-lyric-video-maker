import React from 'react';
import { Activity } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawCoverThumbBox,
  drawEllipsisText,
  easeOutCubic,
  fgRgba,
  formatClipTime,
  getCommonConfig,
  hasRtlChars,
  hexToRgba,
  isRtlText,
  reorderWordsVisually,
  resolveSpecialFonts,
  resolveThemeAndAccent,
  sanitizeSpecialSeed,
  setCanvasDirection,
  type AdaptedSpecialLine,
  type AdaptedSpecialWord,
} from './shared';
import {
  SPECIAL_SLIDER_CLASS,
  SpecialSeedControl,
  SpecialSharedSettings,
  SpecialToggleRow,
} from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_TETRIS_TEXT_CONFIG,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
  type TetrisTextClearMode,
  type TetrisTextFontMode,
  type TetrisTextGlyphStyle,
  type TetrisTextPalette,
  type TetrisTextSpecialConfig,
} from './types';

// ── Constants & Classic Retro Palettes ───────────────────────────────────────

const PIXEL_FONT = `'Press Start 2P', 'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;
const VT_FONT = `'VT323', 'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;
const MONO_FONT = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;

const WELL_COLS = 10;
const CLEAR_FLASH_DUR = 0.56;
const LOCK_FLASH_DUR = 0.14;
const PILE_MAX_LINES = 6;

interface ResolvedTetrisPalette {
  outerBg: string;
  wellBg: string;
  panelBg: string;
  borderOuter: string;
  borderInner: string;
  borderHighlight: string;
  gridLine: string;
  labelColor: string;
  hudText: string;
  flashColor: string;
  shadowColor: string;
  ghostAlpha: number;
  scanlineAlpha: number;
  pieceColors: readonly string[];
  accent: string;
  isLight: boolean;
}

const NES_PIECES = [
  '#00F0F0', // I - Cyan
  '#F5E51B', // O - Yellow
  '#B84CFF', // T - Purple
  '#39E639', // S - Green
  '#FF4242', // Z - Red
  '#4B8BFF', // J - Blue
  '#FF9F1C', // L - Orange
] as const;

const GAMEBOY_PIECES = ['#0f380f', '#306230', '#0f380f', '#245224', '#0f380f', '#306230'] as const;

const SYNTH_PIECES = ['#00F5FF', '#FF2A85', '#B8FF2C', '#FFB800', '#9B5CFF', '#FF6B4A'] as const;

const CRT_GREEN_PIECES = ['#33FF66', '#66FF99', '#22CC55', '#99FFBB', '#44EE77'] as const;

function resolveTetrisPalette(
  tCfg: TetrisTextSpecialConfig,
  renderConfig: SpecialPresetRenderContext['renderConfig'],
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): ResolvedTetrisPalette {
  const common = getCommonConfig(renderConfig);
  const { theme, accent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);

  if (tCfg.palette === 'gameboy') {
    return {
      outerBg: '#8bac0f',
      wellBg: '#9bbc0f',
      panelBg: '#8bac0f',
      borderOuter: '#0f380f',
      borderInner: '#306230',
      borderHighlight: '#9bbc0f',
      gridLine: 'rgba(15, 56, 15, 0.14)',
      labelColor: '#306230',
      hudText: '#0f380f',
      flashColor: '#d7ec72',
      shadowColor: 'rgba(15, 56, 15, 0.22)',
      ghostAlpha: 0.28,
      scanlineAlpha: 0.08,
      pieceColors: GAMEBOY_PIECES,
      accent: '#0f380f',
      isLight: true,
    };
  }

  if (tCfg.palette === 'synth') {
    return {
      outerBg: '#090616',
      wellBg: '#0e0a22',
      panelBg: '#120d2a',
      borderOuter: '#ff2a85',
      borderInner: '#00f5ff',
      borderHighlight: '#ffe8f5',
      gridLine: 'rgba(0, 245, 255, 0.08)',
      labelColor: '#8e85c4',
      hudText: '#f4eeff',
      flashColor: '#ffffff',
      shadowColor: 'rgba(0, 0, 0, 0.85)',
      ghostAlpha: 0.26,
      scanlineAlpha: 0.13,
      pieceColors: SYNTH_PIECES,
      accent: '#00f5ff',
      isLight: false,
    };
  }

  if (tCfg.palette === 'crt_green') {
    return {
      outerBg: '#060a06',
      wellBg: '#081008',
      panelBg: '#0a140a',
      borderOuter: '#33ff66',
      borderInner: '#1a8833',
      borderHighlight: '#b8ffcc',
      gridLine: 'rgba(51, 255, 102, 0.08)',
      labelColor: '#3fa85a',
      hudText: '#ccffd8',
      flashColor: '#e8ffee',
      shadowColor: 'rgba(0, 0, 0, 0.9)',
      ghostAlpha: 0.24,
      scanlineAlpha: 0.14,
      pieceColors: CRT_GREEN_PIECES,
      accent: '#33ff66',
      isLight: false,
    };
  }

  if (tCfg.palette === 'shared') {
    const isLight = Boolean(theme.light);
    return {
      outerBg: theme.bgBottom,
      wellBg: theme.bgTop,
      panelBg: theme.cardBg,
      borderOuter: accent,
      borderInner: fgRgba(theme, 0.28),
      borderHighlight: theme.titleColor,
      gridLine: fgRgba(theme, isLight ? 0.08 : 0.06),
      labelColor: theme.artistColor,
      hudText: theme.titleColor,
      flashColor: isLight ? '#141414' : '#ffffff',
      shadowColor: isLight ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.8)',
      ghostAlpha: 0.26,
      scanlineAlpha: isLight ? 0.04 : 0.1,
      pieceColors: [accent, theme.titleColor, theme.artistColor],
      accent,
      isLight,
    };
  }

  // Classic NES Arcade (default)
  return {
    outerBg: '#070811',
    wellBg: '#030308',
    panelBg: '#0c0f1d',
    borderOuter: '#5b82c4',
    borderInner: '#2a3d66',
    borderHighlight: '#c6dcff',
    gridLine: 'rgba(130, 170, 240, 0.09)',
    labelColor: '#7e93bd',
    hudText: '#f4f7ff',
    flashColor: '#ffffff',
    shadowColor: 'rgba(0, 0, 0, 0.92)',
    ghostAlpha: 0.28,
    scanlineAlpha: 0.12,
    pieceColors: NES_PIECES,
    accent: '#00F0F0',
    isLight: false,
  };
}

// ── Deterministic Hash & Scanline Cache ──────────────────────────────────────

function hash01(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

let scanlineTile: HTMLCanvasElement | null = null;
function getScanlineTile(): HTMLCanvasElement | null {
  if (scanlineTile) return scanlineTile;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = 'rgba(0,0,0,1)';
  g.fillRect(0, 0, 4, 2);
  scanlineTile = c;
  return c;
}

// ── Bevelled Classic Arcade Frame Helper ─────────────────────────────────────

function drawArcadeBox(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ResolvedTetrisPalette,
  unit: number,
  fillBg = true
) {
  const bOuter = Math.max(2, Math.round(unit * 3));
  const bInner = Math.max(1.5, Math.round(unit * 1.6));
  const gap = Math.max(2, Math.round(unit * 2));

  if (fillBg) {
    ctx.fillStyle = palette.panelBg;
    ctx.fillRect(x, y, w, h);
  }

  // Outer frame
  ctx.strokeStyle = palette.borderOuter;
  ctx.lineWidth = bOuter;
  ctx.strokeRect(x + bOuter / 2, y + bOuter / 2, w - bOuter, h - bOuter);

  // Subtle inner pixel bevel line
  ctx.strokeStyle = palette.borderInner;
  ctx.lineWidth = bInner;
  ctx.strokeRect(
    x + bOuter + gap,
    y + bOuter + gap,
    w - (bOuter + gap) * 2,
    h - (bOuter + gap) * 2
  );

  // Crisp 8-bit corner rivets
  const dot = Math.max(2, Math.round(unit * 2.5));
  ctx.fillStyle = palette.borderHighlight;
  ctx.fillRect(x, y, dot, dot);
  ctx.fillRect(x + w - dot, y, dot, dot);
  ctx.fillRect(x, y + h - dot, dot, dot);
  ctx.fillRect(x + w - dot, y + h - dot, dot, dot);
}

// ── Text-Based Tetris Data Extraction & Chunking ─────────────────────────────

interface FlatTetrisWord {
  globalIdx: number;
  lineIdx: number;
  text: string;
  start: number;
  end: number;
  colorIdx: number;
  rotStartDeg: number;
  part: string;
}

interface FlatTetrisLine {
  lineIdx: number;
  words: FlatTetrisWord[];
  start: number;
  end: number;
  part: string;
  colorIdx: number;
}

interface WrappedSubRow {
  words: FlatTetrisWord[];
  widths: number[];
  totalW: number;
}

interface PlacedLine {
  line: FlatTetrisLine;
  subRows: WrappedSubRow[];
}

function getTetrisConfig(
  rcConfig?: SpecialPresetRenderContext['renderConfig']
): TetrisTextSpecialConfig {
  const raw = rcConfig?.specialPresets?.tetrisText;
  if (!raw) return DEFAULT_TETRIS_TEXT_CONFIG;
  return {
    ...DEFAULT_TETRIS_TEXT_CONFIG,
    ...raw,
  };
}

function resolveLyricFontFamily(
  fontMode: TetrisTextFontMode,
  sharedDisplayFont: string
): string {
  switch (fontMode) {
    case 'pixel':
      return PIXEL_FONT;
    case 'mono':
      return MONO_FONT;
    case 'shared':
      return sharedDisplayFont;
    default:
      return VT_FONT;
  }
}

function extractTetrisLines(
  adapted: AdaptedSpecialLine[],
  bgVocalMode: string,
  paletteLen: number,
  seed: number
): { lines: FlatTetrisLine[]; allWords: FlatTetrisWord[] } {
  const lines: FlatTetrisLine[] = [];
  const allWords: FlatTetrisWord[] = [];

  for (const l of adapted) {
    if (l.isBg && bgVocalMode === 'always-hide') continue;
    const cleanedWords: FlatTetrisWord[] = [];
    const lineIdx = lines.length;
    const lineColorIdx = (lineIdx + Math.floor(hash01(lineIdx, seed, 3) * paletteLen)) % paletteLen;

    for (const w of l.words) {
      const txt = w.text.replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const gIdx = allWords.length;
      const rotRoll = hash01(gIdx, seed, 17);
      let rotStartDeg = 0;
      // Rotate shorter words +/-90 deg at spawn like classic falling tetrominoes
      if (txt.length <= 9 && !hasRtlChars(txt)) {
        if (rotRoll < 0.22) rotStartDeg = -90;
        else if (rotRoll < 0.44) rotStartDeg = 90;
      }

      const fw: FlatTetrisWord = {
        globalIdx: gIdx,
        lineIdx,
        text: txt,
        start: w.start,
        end: Math.max(w.start + 0.08, w.end),
        colorIdx:
          (lineColorIdx + Math.floor(hash01(gIdx, seed, 7) * 3)) % Math.max(1, paletteLen),
        rotStartDeg,
        part: l.part || '',
      };
      cleanedWords.push(fw);
      allWords.push(fw);
    }

    if (cleanedWords.length > 0) {
      lines.push({
        lineIdx,
        words: cleanedWords,
        start: cleanedWords[0].start,
        end: cleanedWords[cleanedWords.length - 1].end,
        part: l.part || '',
        colorIdx: lineColorIdx,
      });
    }
  }

  return { lines, allWords };
}

function wrapTetrisLine(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  words: FlatTetrisWord[],
  maxW: number,
  spaceW: number
): WrappedSubRow[] {
  const rows: WrappedSubRow[] = [];
  let curWords: FlatTetrisWord[] = [];
  let curWidths: number[] = [];
  let curW = 0;

  for (const w of words) {
    const ww = ctx.measureText(w.text).width;
    const needed = curWords.length > 0 ? curW + spaceW + ww : ww;
    if (curWords.length > 0 && needed > maxW) {
      rows.push({ words: curWords, widths: curWidths, totalW: curW });
      curWords = [w];
      curWidths = [ww];
      curW = ww;
    } else {
      curWords.push(w);
      curWidths.push(ww);
      curW = needed;
    }
  }
  if (curWords.length > 0) {
    rows.push({ words: curWords, widths: curWidths, totalW: curW });
  }
  return rows;
}

// ── Arcade Glyph Renderer (Text Only — No Blocks!) ───────────────────────────

function drawTetrisGlyphText(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  palette: ResolvedTetrisPalette,
  tCfg: TetrisTextSpecialConfig,
  fontSize: number,
  unit: number,
  alpha: number,
  isGhost = false,
  flashMix = 0,
  isActiveSinging = false
) {
  if (alpha <= 0.01) return;
  ctx.save();
  setCanvasDirection(ctx, isRtlText(text));
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (isGhost) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, unit * 1.4);
    ctx.setLineDash([Math.max(2, unit * 2.5), Math.max(2, unit * 2.5)]);
    ctx.strokeText(text, x, y);
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  const drawColor = flashMix > 0.5 ? palette.flashColor : color;

  if (tCfg.glyphStyle === 'hollow') {
    if (tCfg.glow && (isActiveSinging || flashMix > 0.2)) {
      ctx.shadowColor = drawColor;
      ctx.shadowBlur = fontSize * 0.45;
    }
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = Math.max(1.2, fontSize * 0.065);
    ctx.strokeText(text, x, y);
    if (isActiveSinging || flashMix > 0.5) {
      ctx.globalAlpha = alpha * (flashMix > 0.5 ? 0.9 : 0.24);
      ctx.fillStyle = drawColor;
      ctx.fillText(text, x, y);
    }
  } else if (tCfg.glyphStyle === 'echo') {
    const off = Math.max(2, Math.round(fontSize * 0.08));
    ctx.save();
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = palette.borderOuter;
    ctx.fillText(text, x - off, y - off * 0.6);
    ctx.fillStyle = drawColor;
    ctx.fillText(text, x + off, y + off * 0.6);
    ctx.restore();
    if (tCfg.glow && (isActiveSinging || flashMix > 0.2)) {
      ctx.shadowColor = drawColor;
      ctx.shadowBlur = fontSize * 0.38;
    }
    ctx.fillStyle = drawColor;
    ctx.fillText(text, x, y);
  } else {
    // Classic crisp 'arcade' hard pixel drop shadow
    const shOff = Math.max(1.5, Math.round(fontSize * 0.075));
    ctx.fillStyle = palette.shadowColor;
    ctx.fillText(text, x + shOff, y + shOff);

    if (tCfg.glow && (isActiveSinging || flashMix > 0.2)) {
      ctx.shadowColor = drawColor;
      ctx.shadowBlur = fontSize * (flashMix > 0.2 ? 0.55 : 0.32);
    }
    ctx.fillStyle = drawColor;
    ctx.fillText(text, x, y);
  }

  ctx.restore();
}

// ── Pixel Spark Particle Burst (Deterministic) ───────────────────────────────

function drawPixelSparks(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  spreadW: number,
  age: number,
  duration: number,
  count: number,
  seedA: number,
  color: string,
  unit: number
) {
  if (age < 0 || age >= duration) return;
  const q = age / duration;
  const e = easeOutCubic(q);
  const pxSize = Math.max(2, Math.round(unit * 4));
  const alpha = (1 - q) * 0.95;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const rx = (hash01(seedA, i, 31) - 0.5) * spreadW;
    const vx = (hash01(seedA, i, 32) - 0.5) * 90 * unit;
    const vy = -(hash01(seedA, i, 33) * 70 + 18) * unit;
    const gravity = 150 * unit;
    const x = centerX + rx + vx * e;
    const y = centerY + vy * e + 0.5 * gravity * q * q;
    const s = pxSize * (0.65 + hash01(seedA, i, 34) * 0.7);
    ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), Math.round(s), Math.round(s));
  }
  ctx.restore();
}

// ── Chunk Resolution for Clear Modes ─────────────────────────────────────────

interface TetrisChunk {
  chunkIdx: number;
  lines: FlatTetrisLine[];
  spawnStart: number;
  clearStart: number;
  clearEnd: number;
  label: string;
  bonusPerLevel: number;
}

function buildChunks(
  lines: FlatTetrisLine[],
  clearMode: TetrisTextClearMode,
  dropTime: number
): TetrisChunk[] {
  if (clearMode === 'pile' || lines.length === 0) return [];
  const groupSize = clearMode === 'tetris' ? 4 : clearMode === 'pair' ? 2 : 1;
  const chunks: TetrisChunk[] = [];

  for (let i = 0; i < lines.length; i += groupSize) {
    const slice = lines.slice(i, i + groupSize);
    const first = slice[0];
    const last = slice[slice.length - 1];
    const lastWord = last.words[last.words.length - 1];
    const nextFirst = lines[i + groupSize]?.words[0];

    let clearStart = Math.max(lastWord.start + 0.14, lastWord.end);
    if (nextFirst) {
      const cap = nextFirst.start - CLEAR_FLASH_DUR * 0.55;
      clearStart = Math.min(clearStart, Math.max(lastWord.start + 0.08, cap));
    }
    const clearEnd = clearStart + CLEAR_FLASH_DUR;

    const n = slice.length;
    const label =
      n >= 4 ? 'TETRIS!' : n === 3 ? 'TRIPLE!' : n === 2 ? 'DOUBLE!' : 'LINE CLEAR!';
    const bonusPerLevel = n >= 4 ? 800 : n === 3 ? 500 : n === 2 ? 300 : 100;

    chunks.push({
      chunkIdx: chunks.length,
      lines: slice,
      spawnStart: Math.max(0, first.start - dropTime),
      clearStart,
      clearEnd,
      label,
      bonusPerLevel,
    });
  }
  return chunks;
}

// ── Main Frame Renderer ──────────────────────────────────────────────────────

function renderTetrisTextFrame(rc: SpecialPresetRenderContext) {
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
    coverVideo,
    liveBars,
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const tCfg = getTetrisConfig(renderConfig);
  const palette = resolveTetrisPalette(tCfg, renderConfig, coverImg, coverCacheKey);
  const { displayFont: sharedDisplayFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const lyricFamily = resolveLyricFontFamily(tCfg.fontMode, sharedDisplayFont);
  const fontScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const unit = Math.min(W, H) / 720;
  const isLandscape = W / Math.max(1, H) >= 1.15;
  const activeVideoCover = common.videoCover ? coverVideo : null;

  ctx.save();

  // 1. Cabinet Background
  if (!hasCustomBackdropDrawn) {
    ctx.fillStyle = palette.outerBg;
    ctx.fillRect(0, 0, W, H);
  }

  // Extract structured lyric lines & words (zero demo text!)
  const adapted = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const { lines, allWords } =
    renderConfig.showLyrics ?? true
      ? extractTetrisLines(adapted, renderConfig.bgVocalMode ?? 'auto', palette.pieceColors.length, tCfg.seed | 0)
      : { lines: [], allWords: [] };

  const dropTime = clamp(tCfg.dropTime, 0.35, 1.6);
  const chunks = buildChunks(lines, tCfg.clearMode, dropTime);

  // Determine active chunk or pile slice & score/lines/level stats
  let clearedLinesCount = 0;
  let score = 0;
  let activeChunk: TetrisChunk | null = null;
  let visibleLines: FlatTetrisLine[] = [];
  let clearAge = -1;
  let clearBanner = '';
  let clearBonusShown = 0;
  let shakeY = 0;

  // Count words already locked for live score
  let lockedWordCount = 0;
  let lastLockedWord: FlatTetrisWord | null = null;
  for (const w of allWords) {
    if (time >= w.start) {
      lockedWordCount++;
      lastLockedWord = w;
    } else {
      break;
    }
  }

  if (tCfg.clearMode !== 'pile') {
    for (const ch of chunks) {
      if (time >= ch.clearEnd) {
        const levelAtClear = Math.min(10, 1 + Math.floor(clearedLinesCount / 4));
        clearedLinesCount += ch.lines.length;
        score += ch.bonusPerLevel * levelAtClear;
      } else if (time >= ch.spawnStart) {
        activeChunk = ch;
        break;
      } else {
        break;
      }
    }
    if (activeChunk) {
      visibleLines = activeChunk.lines;
      if (time >= activeChunk.clearStart) {
        clearAge = time - activeChunk.clearStart;
        clearBanner = activeChunk.label;
        const lv = Math.min(10, 1 + Math.floor(clearedLinesCount / 4));
        clearBonusShown = activeChunk.bonusPerLevel * lv;
        if (tCfg.screenShake && clearAge < 0.22) {
          shakeY = Math.sin(clearAge * 95) * (1 - clearAge / 0.22) * 5 * unit;
        }
      }
    }
  } else {
    // Rolling pile mode: keep up to PILE_MAX_LINES most recent started/spawned lines
    const started: FlatTetrisLine[] = [];
    for (const l of lines) {
      if (time >= l.start - dropTime) started.push(l);
      else break;
    }
    if (started.length > PILE_MAX_LINES) {
      clearedLinesCount = started.length - PILE_MAX_LINES;
      score += clearedLinesCount * 100;
      visibleLines = started.slice(-PILE_MAX_LINES);
    } else {
      visibleLines = started;
    }
  }

  const level = Math.min(10, 1 + Math.floor(clearedLinesCount / 4));
  score += lockedWordCount * 100 * Math.min(4, level);

  // Subtle vertical thump on word lock-in
  if (tCfg.screenShake && lastLockedWord) {
    const lockAge = time - lastLockedWord.start;
    if (lockAge >= 0 && lockAge < 0.08) {
      shakeY += (1 - lockAge / 0.08) * 2.5 * unit;
    }
  }

  // Next 3 upcoming words (strictly future words not yet locked)
  const upcomingWords: FlatTetrisWord[] = [];
  for (let i = lockedWordCount; i < allWords.length && upcomingWords.length < 3; i++) {
    upcomingWords.push(allWords[i]);
  }

  // 2. Responsive Arcade Cabinet Geometry
  const padOuter = Math.max(14, Math.round(unit * 22));
  const titleStripH =
    tCfg.showHud && ((renderConfig.showTitle ?? true) && Boolean(metadata.title?.trim()))
      ? Math.round(unit * 34)
      : 0;

  let wellX = 0;
  let wellY = 0;
  let wellW = 0;
  let wellH = 0;

  let leftPanel = { x: 0, y: 0, w: 0, h: 0 };
  let rightPanel = { x: 0, y: 0, w: 0, h: 0 };
  let topStrip = { x: 0, y: 0, w: 0, h: 0 };
  let botStrip = { x: 0, y: 0, w: 0, h: 0 };

  if (isLandscape) {
    const gap = Math.round(unit * 18);
    const sideW = Math.round(clamp(W * 0.2, 150 * unit, 260 * unit));
    const maxWellW = W - padOuter * 2 - sideW * 2 - gap * 2;
    wellH = H - padOuter * 2 - titleStripH;
    wellW = Math.min(maxWellW, Math.round(wellH * 0.88));
    // Ensure well stays generous for reading text
    if (wellW < W * 0.42 && maxWellW >= W * 0.42) wellW = Math.round(Math.min(maxWellW, W * 0.5));
    const totalW = sideW * 2 + wellW + gap * 2;
    const startX = Math.round((W - totalW) / 2);
    wellY = Math.round(padOuter + titleStripH);
    leftPanel = { x: startX, y: wellY, w: sideW, h: wellH };
    wellX = startX + sideW + gap;
    rightPanel = { x: wellX + wellW + gap, y: wellY, w: sideW, h: wellH };
  } else {
    const topHudH = tCfg.showHud ? Math.round(unit * 82) : 0;
    const botHudH = tCfg.showHud ? Math.round(unit * 68) : 0;
    const gap = Math.round(unit * 12);
    wellX = padOuter;
    wellW = W - padOuter * 2;
    topStrip = { x: padOuter, y: padOuter + titleStripH, w: wellW, h: topHudH };
    wellY = Math.round(padOuter + titleStripH + (topHudH ? topHudH + gap : 0));
    wellH = Math.max(120, H - wellY - padOuter - (botHudH ? botHudH + gap : 0));
    botStrip = { x: padOuter, y: wellY + wellH + gap, w: wellW, h: botHudH };
  }

  // Apply micro-shake to the playfield well & side HUD
  ctx.save();
  ctx.translate(0, Math.round(shakeY));

  // Optional top title bar (real metadata only — zero demo brand)
  if (titleStripH > 0) {
    const showArtist = (renderConfig.showArtist ?? true) && Boolean(metadata.artist?.trim());
    const tLabel = showArtist
      ? `${metadata.title.trim().toUpperCase()} - ${metadata.artist.trim().toUpperCase()}`
      : metadata.title.trim().toUpperCase();
    ctx.save();
    ctx.font = `400 ${Math.max(9, Math.round(12 * unit))}px ${PIXEL_FONT}`;
    ctx.fillStyle = palette.accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawEllipsisText(ctx, tLabel, W / 2, padOuter + titleStripH * 0.42, W - padOuter * 2);
    ctx.restore();
  }

  // 3. Draw Playfield Well Background, Grid & Bevel Border
  const wellPad = Math.max(10, Math.round(unit * 14));
  const innerX = wellX + wellPad;
  const innerY = wellY + wellPad;
  const innerW = wellW - wellPad * 2;
  const innerH = wellH - wellPad * 2;

  ctx.fillStyle = palette.wellBg;
  ctx.fillRect(wellX, wellY, wellW, wellH);

  // Authentic faint matrix grid inside the well (10 cols, square-ish rows)
  if (tCfg.showGrid) {
    const colW = innerW / WELL_COLS;
    const rowStep = Math.max(18, colW * 0.85);
    ctx.save();
    ctx.strokeStyle = palette.gridLine;
    ctx.lineWidth = Math.max(1, unit * 1);
    ctx.beginPath();
    for (let c = 1; c < WELL_COLS; c++) {
      const gx = Math.round(innerX + c * colW) + 0.5;
      ctx.moveTo(gx, innerY);
      ctx.lineTo(gx, innerY + innerH);
    }
    for (let gy = innerY + innerH; gy > innerY; gy -= rowStep) {
      const ry = Math.round(gy) + 0.5;
      ctx.moveTo(innerX, ry);
      ctx.lineTo(innerX + innerW, ry);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4. Layout & Render Falling + Locked Text Pieces Inside the Well
  ctx.save();
  ctx.beginPath();
  ctx.rect(innerX - 4, innerY - 4, innerW + 8, innerH + 8);
  ctx.clip();

  if (visibleLines.length > 0) {
    const baseRatio = tCfg.fontMode === 'pixel' ? 0.048 : tCfg.fontMode === 'vt323' ? 0.095 : 0.068;
    const targetFontSize = Math.max(14, Math.round(Math.min(innerW * baseRatio, 68 * unit) * fontScale));
    let fontSize = targetFontSize;
    const lineHeightFactor = tCfg.fontMode === 'pixel' ? 1.55 : 1.18;
    const maxRowW = innerW * 0.94;

    const measureAll = (
      fs: number
    ): { placed: PlacedLine[]; totalRows: number; maxRowWidthSeen: number; spaceW: number } => {
      ctx.font = `400 ${fs}px ${lyricFamily}`;
      const spaceW = Math.max(fs * 0.36, ctx.measureText(' ').width * 1.15);
      const placed: PlacedLine[] = [];
      let totalRows = 0;
      let maxRowWidthSeen = 0;
      for (const l of visibleLines) {
        const subRows = wrapTetrisLine(ctx, l.words, maxRowW, spaceW);
        placed.push({ line: l, subRows });
        totalRows += subRows.length;
        for (const sr of subRows) {
          if (sr.totalW > maxRowWidthSeen) maxRowWidthSeen = sr.totalW;
        }
      }
      return { placed, totalRows, maxRowWidthSeen, spaceW };
    };

    let layout = measureAll(fontSize);
    const maxAllowedRowsHeight = innerH * 0.86;
    // Shrink gently if wrapped lines exceed well height OR any single word exceeds well width
    for (let attempt = 0; attempt < 5; attempt++) {
      const neededH =
        layout.totalRows * fontSize * lineHeightFactor +
        (visibleLines.length - 1) * fontSize * 0.25;
      const heightRatio = neededH > maxAllowedRowsHeight ? maxAllowedRowsHeight / neededH : 1;
      const widthRatio =
        layout.maxRowWidthSeen > maxRowW ? maxRowW / layout.maxRowWidthSeen : 1;
      const shrink = Math.min(heightRatio, widthRatio);
      if (shrink >= 0.99 || fontSize <= 12) break;
      fontSize = Math.max(12, Math.floor(fontSize * shrink * 0.95));
      layout = measureAll(fontSize);
    }

    const rowH = fontSize * lineHeightFactor;
    const lineGap = fontSize * 0.22;
    const stackBottomY = innerY + innerH - Math.max(8, unit * 10);
    const gridCellStepY = Math.max(fontSize * 0.72, innerH / 16);

    // Assign bottom-up Y positions per line (chunkLine 0 at bottom, chunkLine N on top!)
    // Within a single wrapped line, subRow 0 sits above subRow 1 so reading order stays natural!
    let cursorBottomY = stackBottomY;
    const rowRenderItems: Array<{
      word: FlatTetrisWord;
      targetX: number;
      targetY: number;
      wordW: number;
      lineIdx: number;
      isCurrentLine: boolean;
    }> = [];

    for (const pl of layout.placed) {
      const lineBottom = cursorBottomY;
      const lineTop = lineBottom - pl.subRows.length * rowH;
      const isCurrentLine = time >= pl.line.start - dropTime && time <= pl.line.end + 0.12;
      const lineIsRtl = isRtlText(pl.line.words.map(w => w.text).join(' '));

      for (let sr = 0; sr < pl.subRows.length; sr++) {
        const row = pl.subRows[sr];
        const rowCenterY = lineTop + sr * rowH + rowH * 0.5;
        const visRow = reorderWordsVisually(row.words, w => w.text, lineIsRtl);
        let rx = innerX + (innerW - row.totalW) / 2;
        for (let vi = 0; vi < visRow.length; vi++) {
          const vw = visRow[vi];
          const w = vw.item;
          const ww = row.widths[vw.logicalIndex];
          rowRenderItems.push({
            word: w,
            targetX: rx + ww / 2,
            targetY: rowCenterY,
            wordW: ww,
            lineIdx: pl.line.lineIdx,
            isCurrentLine,
          });
          rx += ww + layout.spaceW;
        }
      }
      cursorBottomY = lineTop - lineGap;
    }

    const isClearing = clearAge >= 0;
    const clearBlinkWhite = isClearing && Math.floor(clearAge * 18) % 2 === 0;
    const clearFadeOut = isClearing && clearAge > CLEAR_FLASH_DUR * 0.62
      ? 1 - (clearAge - CLEAR_FLASH_DUR * 0.62) / (CLEAR_FLASH_DUR * 0.38)
      : 1;

    ctx.font = `400 ${fontSize}px ${lyricFamily}`;
    const wellCenterX = innerX + innerW / 2;

    for (const item of rowRenderItems) {
      const { word, targetX, targetY, wordW } = item;
      const pieceColor = palette.pieceColors[word.colorIdx % palette.pieceColors.length];
      const spawnTime = word.start - dropTime;

      if (time < spawnTime) continue;

      if (isClearing) {
        // Classic NES white strobe line-clear flash!
        drawTetrisGlyphText(
          ctx,
          word.text,
          targetX,
          targetY,
          pieceColor,
          palette,
          tCfg,
          fontSize,
          unit,
          clamp(clearFadeOut, 0, 1),
          false,
          clearBlinkWhite ? 1 : 0,
          true
        );
        continue;
      }

      if (time < word.start) {
        // Falling Text Piece!
        const rawP = clamp((time - spawnTime) / dropTime, 0, 1);
        const dropStartY = innerY - fontSize * 0.6;
        let curY: number;
        let curX: number;
        let rotDeg = 0;

        if (tCfg.gravity === 'stepped') {
          // Authentic discrete classic Tetris cell ticks
          const totalTravel = Math.max(gridCellStepY, targetY - dropStartY);
          const steps = Math.max(4, Math.round(totalTravel / gridCellStepY));
          const stepIdx = Math.min(steps, Math.floor(rawP * steps));
          curY = stepIdx >= steps ? targetY : dropStartY + (stepIdx / steps) * totalTravel;

          // Slide laterally into column slot halfway down
          const spawnX = wellCenterX + (targetX - wellCenterX) * 0.45;
          const xSteps = 4;
          const xStep = Math.min(xSteps, Math.floor(clamp(rawP / 0.58, 0, 1) * xSteps));
          curX = spawnX + ((targetX - spawnX) * xStep) / xSteps;

          // Snap upright from +/-90 deg before landing
          if (tCfg.allowRotation && word.rotStartDeg !== 0 && rawP < 0.44) {
            rotDeg = word.rotStartDeg;
          }
        } else {
          // Smooth arcade descent
          const easeP = rawP * rawP * 0.35 + rawP * 0.65;
          curY = dropStartY + (targetY - dropStartY) * easeP;
          const xP = easeOutCubic(clamp(rawP / 0.6, 0, 1));
          const spawnX = wellCenterX + (targetX - wellCenterX) * 0.45;
          curX = spawnX + (targetX - spawnX) * xP;
          if (tCfg.allowRotation && word.rotStartDeg !== 0 && rawP < 0.48) {
            const rotP = easeOutCubic(rawP / 0.48);
            rotDeg = word.rotStartDeg * (1 - rotP);
          }
        }

        // Ghost Drop Preview directly at final resting slot!
        if (tCfg.showGhost && curY < targetY - fontSize * 0.3) {
          drawTetrisGlyphText(
            ctx,
            word.text,
            targetX,
            targetY,
            pieceColor,
            palette,
            tCfg,
            fontSize,
            unit,
            palette.ghostAlpha,
            true
          );
        }

        // Draw falling text piece
        ctx.save();
        ctx.translate(curX, curY);
        if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
        ctx.font = `400 ${fontSize}px ${lyricFamily}`;
        drawTetrisGlyphText(
          ctx,
          word.text,
          0,
          0,
          pieceColor,
          palette,
          tCfg,
          fontSize,
          unit,
          0.95,
          false,
          0,
          true
        );
        ctx.restore();
      } else {
        // Locked & Singing / Resting Text Piece!
        const lockAge = time - word.start;
        const isSinging = time <= word.end;
        const flashMix = lockAge < LOCK_FLASH_DUR ? 1 - lockAge / LOCK_FLASH_DUR : 0;
        const restAlpha = isSinging ? 1 : item.isCurrentLine ? 0.92 : 0.72;
        const popScale = lockAge < 0.14 ? 1 + (1 - lockAge / 0.14) * 0.08 : 1;

        ctx.save();
        ctx.translate(targetX, targetY);
        if (popScale !== 1) ctx.scale(popScale, popScale);
        ctx.font = `400 ${fontSize}px ${lyricFamily}`;
        drawTetrisGlyphText(
          ctx,
          word.text,
          0,
          0,
          pieceColor,
          palette,
          tCfg,
          fontSize,
          unit,
          restAlpha,
          false,
          flashMix,
          isSinging
        );
        ctx.restore();

        // Retro square pixel dust puff on lock-in
        if (lockAge < 0.36) {
          drawPixelSparks(
            ctx,
            targetX,
            targetY + fontSize * 0.32,
            wordW * 0.85,
            lockAge,
            0.36,
            6,
            word.globalIdx * 17 + (tCfg.seed | 0),
            pieceColor,
            unit
          );
        }
      }
    }

    // Line-clear pixel bursts + arcade banner ("TETRIS!" / "DOUBLE!" / "LINE CLEAR!")
    if (isClearing) {
      const burstY = Math.max(innerY + innerH * 0.4, (cursorBottomY + stackBottomY) * 0.5);
      drawPixelSparks(
        ctx,
        wellCenterX,
        burstY,
        innerW * 0.85,
        clearAge,
        CLEAR_FLASH_DUR,
        28,
        (activeChunk?.chunkIdx ?? 0) * 97 + (tCfg.seed | 0),
        palette.flashColor,
        unit
      );
      drawPixelSparks(
        ctx,
        wellCenterX,
        burstY,
        innerW * 0.85,
        clearAge,
        CLEAR_FLASH_DUR,
        22,
        (activeChunk?.chunkIdx ?? 0) * 131 + (tCfg.seed | 0),
        palette.accent,
        unit
      );

      const bFade = clamp(1 - (clearAge / CLEAR_FLASH_DUR) * 0.5, 0, 1);
      const liftY = burstY - clearAge * 38 * unit;
      ctx.save();
      ctx.globalAlpha = bFade;
      ctx.font = `400 ${Math.max(14, Math.round(28 * unit))}px ${PIXEL_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const sh = Math.max(2, Math.round(3 * unit));
      ctx.fillStyle = palette.shadowColor;
      ctx.fillText(clearBanner, wellCenterX + sh, liftY + sh);
      ctx.fillStyle = clearBlinkWhite ? palette.flashColor : palette.accent;
      ctx.fillText(clearBanner, wellCenterX, liftY);

      ctx.font = `400 ${Math.max(10, Math.round(14 * unit))}px ${PIXEL_FONT}`;
      ctx.fillStyle = palette.hudText;
      ctx.fillText(`+${clearBonusShown}`, wellCenterX, liftY + Math.max(18, 28 * unit));
      ctx.restore();
    }
  }

  ctx.restore(); // end well clip

  // Well Bevel Border
  drawArcadeBox(ctx, wellX, wellY, wellW, wellH, palette, unit, false);

  // 5. Arcade Side / Top / Bottom Panels (Real game stats & song data — zero demo lyrics)
  if (tCfg.showHud) {
    const labelFs = Math.max(8, Math.round(10 * unit));
    const valFs = Math.max(10, Math.round(14 * unit));
    const subFs = Math.max(9, Math.round(11 * unit));

    const drawLedMeter = (mx: number, my: number, mw: number, mh: number, barsCount: number) => {
      const gap = Math.max(2, Math.round(unit * 2.5));
      const bw = Math.max(2, (mw - gap * (barsCount - 1)) / barsCount);
      const segH = Math.max(3, Math.round(unit * 4));
      const segGap = Math.max(2, Math.round(unit * 2));
      const maxSegs = Math.max(2, Math.floor(mh / (segH + segGap)));

      let avg = 0;
      if (liveBars && liveBars.length > 0) {
        for (let i = 0; i < liveBars.length; i++) avg += liveBars[i];
        avg /= liveBars.length;
      }

      for (let i = 0; i < barsCount; i++) {
        let amp = 0;
        if (liveBars && liveBars.length > 0 && avg > 0.002) {
          const pos = (i / Math.max(1, barsCount - 1)) * (liveBars.length - 1);
          const i0 = Math.floor(pos);
          const i1 = Math.min(liveBars.length - 1, i0 + 1);
          amp = clamp(liveBars[i0] + (liveBars[i1] - liveBars[i0]) * (pos - i0), 0.06, 1);
        } else {
          amp = 0.14 + (Math.sin(time * 3.8 + i * 0.7) * 0.5 + 0.5) * 0.25;
        }
        const lit = Math.max(1, Math.round(amp * maxSegs));
        const bx = mx + i * (bw + gap);
        for (let s = 0; s < lit; s++) {
          const sy = my + mh - (s + 1) * segH - s * segGap;
          const col = palette.pieceColors[s % palette.pieceColors.length];
          ctx.fillStyle = s >= maxSegs - 1 && !palette.isLight ? '#FF4242' : col;
          ctx.fillRect(bx, sy, bw, segH);
        }
      }
    };

    if (isLandscape) {
      const lp = leftPanel;
      const rp = rightPanel;
      const innerP = Math.round(unit * 14);
      const boxGap = Math.round(unit * 14);

      // LEFT PANEL: Cover (if enabled & loaded) + HOLD + TIME + LED Audio Meter
      let ly = lp.y;
      const showCover = (renderConfig.showCover ?? true) && (coverImg || activeVideoCover);
      if (showCover) {
        const covBoxH = Math.min(lp.w, Math.round(lp.h * 0.34));
        drawArcadeBox(ctx, lp.x, ly, lp.w, covBoxH, palette, unit, true);
        const thumbSide = Math.max(32, Math.min(lp.w - innerP * 2, covBoxH - innerP * 2));
        drawCoverThumbBox(
          ctx,
          lp.x + (lp.w - thumbSide) / 2,
          ly + (covBoxH - thumbSide) / 2,
          thumbSide,
          0,
          {
            name: 'Tetris',
            bgTop: palette.wellBg,
            bgBottom: palette.outerBg,
            accentFromCover: false,
            accent: palette.accent,
            cardBg: palette.panelBg,
            coverFallbackTo: palette.wellBg,
            titleColor: palette.hudText,
            artistColor: palette.labelColor,
            infoColor: palette.labelColor,
            timeColor: palette.labelColor,
            barIdleColor: palette.gridLine,
            glowWithCover: 0,
            glowNoCover: 0,
          },
          palette.accent,
          coverImg,
          coverImgWidth,
          coverImgHeight,
          activeVideoCover
        );
        ly += covBoxH + boxGap;
      }

      // HOLD Box (previous locked word / section)
      const holdH = Math.round(Math.min(lp.h * 0.25, 130 * unit));
      drawArcadeBox(ctx, lp.x, ly, lp.w, holdH, palette, unit, true);
      ctx.font = `400 ${labelFs}px ${PIXEL_FONT}`;
      ctx.fillStyle = palette.labelColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('HOLD', lp.x + lp.w / 2, ly + innerP);
      if (lastLockedWord) {
        const holdCol = palette.pieceColors[lastLockedWord.colorIdx % palette.pieceColors.length];
        ctx.font = `400 ${Math.max(14, Math.round(28 * unit))}px ${lyricFamily}`;
        ctx.fillStyle = holdCol;
        ctx.textBaseline = 'middle';
        drawEllipsisText(ctx, lastLockedWord.text, lp.x + lp.w / 2, ly + holdH * 0.56, lp.w - innerP * 2);
        if (lastLockedWord.part) {
          ctx.font = `400 ${Math.max(7, Math.round(8 * unit))}px ${PIXEL_FONT}`;
          ctx.fillStyle = palette.labelColor;
          drawEllipsisText(
            ctx,
            lastLockedWord.part.toUpperCase(),
            lp.x + lp.w / 2,
            ly + holdH - innerP * 1.15,
            lp.w - innerP * 2
          );
        }
      }
      ly += holdH + boxGap;

      // TIME Box + Audio LED Meter filling remaining left column
      const remH = Math.max(80, lp.y + lp.h - ly);
      drawArcadeBox(ctx, lp.x, ly, lp.w, remH, palette, unit, true);
      ctx.font = `400 ${labelFs}px ${PIXEL_FONT}`;
      ctx.fillStyle = palette.labelColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('TIME', lp.x + lp.w / 2, ly + innerP);
      const timeStr =
        duration > 0
          ? `${formatClipTime(clamp(time, 0, duration))}/${formatClipTime(duration)}`
          : formatClipTime(time);
      ctx.font = `400 ${subFs}px ${MONO_FONT}`;
      ctx.fillStyle = palette.hudText;
      drawEllipsisText(ctx, timeStr, lp.x + lp.w / 2, ly + innerP + labelFs * 1.8, lp.w - innerP * 1.6);

      const meterTop = ly + innerP + labelFs * 1.8 + subFs * 2.2;
      const meterH = ly + remH - innerP - meterTop;
      if (meterH > 24 * unit) {
        drawLedMeter(lp.x + innerP, meterTop, lp.w - innerP * 2, meterH, 10);
      }

      // RIGHT PANEL: NEXT (3 upcoming words) + SCORE + LINES + LEVEL
      let ry = rp.y;
      const nextH = Math.round(Math.min(rp.h * 0.44, 230 * unit));
      drawArcadeBox(ctx, rp.x, ry, rp.w, nextH, palette, unit, true);
      ctx.font = `400 ${labelFs}px ${PIXEL_FONT}`;
      ctx.fillStyle = palette.labelColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('NEXT', rp.x + rp.w / 2, ry + innerP);

      if (upcomingWords.length > 0) {
        const slotAreaTop = ry + innerP + labelFs * 2.2;
        const slotAreaH = nextH - innerP * 1.8 - labelFs * 2.2;
        const slotH = slotAreaH / 3;
        ctx.textBaseline = 'middle';
        for (let i = 0; i < upcomingWords.length; i++) {
          const uw = upcomingWords[i];
          const col = palette.pieceColors[uw.colorIdx % palette.pieceColors.length];
          const fs = Math.max(13, Math.round((i === 0 ? 28 : 21) * unit));
          ctx.font = `400 ${fs}px ${lyricFamily}`;
          ctx.globalAlpha = i === 0 ? 1 : 0.72 - i * 0.14;
          ctx.fillStyle = col;
          drawEllipsisText(
            ctx,
            uw.text,
            rp.x + rp.w / 2,
            slotAreaTop + slotH * (i + 0.5),
            rp.w - innerP * 1.8
          );
        }
        ctx.globalAlpha = 1;
      }
      ry += nextH + boxGap;

      // SCORE / LINES / LEVEL stacked cleanly
      const statsH = Math.max(96, rp.y + rp.h - ry);
      drawArcadeBox(ctx, rp.x, ry, rp.w, statsH, palette, unit, true);
      const statItems = [
        { k: 'SCORE', v: String(Math.floor(score)).padStart(6, '0') },
        { k: 'LINES', v: String(clearedLinesCount).padStart(3, '0') },
        { k: 'LEVEL', v: String(level).padStart(2, '0') },
      ];
      const sSlot = (statsH - innerP * 1.6) / 3;
      for (let i = 0; i < statItems.length; i++) {
        const cy = ry + innerP * 0.9 + sSlot * (i + 0.5);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.font = `400 ${labelFs}px ${PIXEL_FONT}`;
        ctx.fillStyle = palette.labelColor;
        ctx.fillText(statItems[i].k, rp.x + rp.w / 2, cy - 3 * unit);

        ctx.textBaseline = 'top';
        ctx.font = `400 ${valFs}px ${PIXEL_FONT}`;
        ctx.fillStyle = i === 0 ? palette.accent : palette.hudText;
        ctx.fillText(statItems[i].v, rp.x + rp.w / 2, cy + 4 * unit);
      }
    } else {
      // Portrait / Square compact top strip & bottom strip
      if (topStrip.h > 0) {
        drawArcadeBox(ctx, topStrip.x, topStrip.y, topStrip.w, topStrip.h, palette, unit, true);
        const colW = topStrip.w / 4;
        const midY = topStrip.y + topStrip.h / 2;
        const topCols = [
          { k: 'SCORE', v: String(Math.floor(score)).padStart(6, '0'), c: palette.accent },
          { k: 'LINES', v: String(clearedLinesCount).padStart(3, '0'), c: palette.hudText },
          { k: 'LVL', v: String(level).padStart(2, '0'), c: palette.hudText },
          {
            k: 'NEXT',
            v: upcomingWords[0]?.text || '',
            c: upcomingWords[0]
              ? palette.pieceColors[upcomingWords[0].colorIdx % palette.pieceColors.length]
              : palette.labelColor,
          },
        ];
        for (let i = 0; i < topCols.length; i++) {
          const cx = topStrip.x + colW * (i + 0.5);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.font = `400 ${Math.max(7, Math.round(9 * unit))}px ${PIXEL_FONT}`;
          ctx.fillStyle = palette.labelColor;
          ctx.fillText(topCols[i].k, cx, midY - 4 * unit);

          ctx.textBaseline = 'top';
          ctx.font =
            i === 3
              ? `400 ${Math.max(13, Math.round(22 * unit))}px ${lyricFamily}`
              : `400 ${Math.max(9, Math.round(12 * unit))}px ${PIXEL_FONT}`;
          ctx.fillStyle = topCols[i].c;
          drawEllipsisText(ctx, topCols[i].v, cx, midY + 4 * unit, colW - 10 * unit);
        }
      }

      if (botStrip.h > 0) {
        drawArcadeBox(ctx, botStrip.x, botStrip.y, botStrip.w, botStrip.h, palette, unit, true);
        const innerP = Math.round(unit * 12);
        const meterW = botStrip.w * 0.52;
        drawLedMeter(
          botStrip.x + innerP,
          botStrip.y + innerP,
          meterW,
          botStrip.h - innerP * 2,
          14
        );
        const timeStr =
          duration > 0
            ? `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`
            : formatClipTime(time);
        ctx.font = `400 ${Math.max(9, Math.round(12 * unit))}px ${MONO_FONT}`;
        ctx.fillStyle = palette.hudText;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(timeStr, botStrip.x + botStrip.w - innerP, botStrip.y + botStrip.h / 2);
      }
    }
  }

  ctx.restore(); // end shake

  // 6. Subtle CRT Scanlines Overlay
  if (tCfg.scanlines && !hasCustomBackdropDrawn) {
    const tile = getScanlineTile();
    if (tile) {
      const pattern = ctx.createPattern(tile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalAlpha = palette.scanlineAlpha;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

// ── Settings Panel ───────────────────────────────────────────────────────────

const TetrisTextSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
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
  const tCfg: TetrisTextSpecialConfig = {
    ...DEFAULT_TETRIS_TEXT_CONFIG,
    ...(sp.tetrisText || {}),
  };

  const updateTetris = (patch: Partial<TetrisTextSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        tetrisText: {
          ...tCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Activity size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Tetris Text Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Classic falling-block arcade game powered by words, not blocks
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
            title="Falling pieces & flash clears look best at 60 FPS"
          >
            Set 60 FPS
          </button>
        )}
      </div>

      {/* Retro Palette */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Arcade Palette</span>
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              {
                id: 'nes',
                label: 'NES',
                bg: 'linear-gradient(120deg, #00F0F0 0 25%, #F5E51B 25% 50%, #B84CFF 50% 75%, #FF4242 75% 100%)',
              },
              {
                id: 'gameboy',
                label: 'DMG',
                bg: 'linear-gradient(120deg, #9bbc0f 0 50%, #306230 50% 75%, #0f380f 75% 100%)',
              },
              {
                id: 'synth',
                label: 'Synth',
                bg: 'linear-gradient(120deg, #00f5ff 0 33%, #ff2a85 33% 66%, #b8ff2c 66% 100%)',
              },
              {
                id: 'crt_green',
                label: 'CRT',
                bg: 'linear-gradient(120deg, #060a06 0 40%, #33ff66 40% 100%)',
              },
              {
                id: 'shared',
                label: 'Theme',
                bg: 'linear-gradient(120deg, #9333ea 0 50%, #E8A33D 50% 100%)',
              },
            ] as ReadonlyArray<{ id: TetrisTextPalette; label: string; bg: string }>
          ).map(sw => (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateTetris({ palette: sw.id })}
              className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition-all ${
                tCfg.palette === sw.id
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

      {/* Clear Mode */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Line Clear Mode</span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'tetris', label: 'Tetris (4 Lines)' },
              { id: 'pair', label: 'Double (2 Lines)' },
              { id: 'each', label: 'Single (Every Line)' },
              { id: 'pile', label: 'Rolling Pile' },
            ] as ReadonlyArray<{ id: TetrisTextClearMode; label: string }>
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateTetris({ clearMode: opt.id })}
              className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                tCfg.clearMode === opt.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Gravity & Glyph Style */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Drop Gravity</span>
          <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
            {(['stepped', 'smooth'] as const).map(g => (
              <button
                key={g}
                type="button"
                onClick={() => updateTetris({ gravity: g })}
                className={`flex-1 py-1.5 rounded-md text-[11px] font-medium capitalize transition-all ${
                  tCfg.gravity === g
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Text Style</span>
          <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
            {(
              [
                { id: 'arcade', label: 'Solid' },
                { id: 'hollow', label: 'Line' },
                { id: 'echo', label: 'Echo' },
              ] as ReadonlyArray<{ id: TetrisTextGlyphStyle; label: string }>
            ).map(s => (
              <button
                key={s.id}
                type="button"
                onClick={() => updateTetris({ glyphStyle: s.id })}
                className={`flex-1 py-1.5 rounded-md text-[10px] font-medium transition-all ${
                  tCfg.glyphStyle === s.id
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Lyric Font */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Lyric Font</span>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'vt323', label: 'VT323' },
              { id: 'pixel', label: '8-Bit' },
              { id: 'mono', label: 'Mono' },
              { id: 'shared', label: 'Shared' },
            ] as ReadonlyArray<{ id: TetrisTextFontMode; label: string }>
          ).map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => updateTetris({ fontMode: f.id })}
              className={`py-1.5 px-1.5 rounded-lg border text-xs font-medium transition-all ${
                tCfg.fontMode === f.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drop Fall Time */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Drop Lead Time</span>
          <span className="text-[10px] text-zinc-400 font-mono">{tCfg.dropTime.toFixed(2)}s</span>
        </div>
        <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
          <input
            type="range"
            aria-label="Tetris Text Drop Time"
            min={0.35}
            max={1.6}
            step={0.05}
            value={tCfg.dropTime}
            onChange={e => updateTetris({ dropTime: parseFloat(e.target.value) })}
            className={SPECIAL_SLIDER_CLASS}
          />
        </div>
      </div>

      {/* Piece Colors & Spins Seed */}
      <SpecialSeedControl
        label="Piece Colors & Spins Seed"
        seed={tCfg.seed}
        defaultSeed={DEFAULT_TETRIS_TEXT_CONFIG.seed}
        onChange={seed => updateTetris({ seed })}
      />

      {/* Feature Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Ghost Drop Preview"
          description="Show dashed wireframe landing preview beneath falling words"
          checked={tCfg.showGhost}
          onChange={val => updateTetris({ showGhost: val })}
        />
        <SpecialToggleRow
          label="Rotate on Drop"
          description="Short words drop in rotated ±90° and snap upright to land"
          checked={tCfg.allowRotation}
          onChange={val => updateTetris({ allowRotation: val })}
        />
        <SpecialToggleRow
          label="CRT Scanlines"
          description="Subtle horizontal arcade monitor scanlines"
          checked={tCfg.scanlines}
          onChange={val => updateTetris({ scanlines: val })}
        />
        <SpecialToggleRow
          label="Phosphor Glow"
          description="Add soft retro glow to falling, active & clearing text"
          checked={tCfg.glow}
          onChange={val => updateTetris({ glow: val })}
        />
        <SpecialToggleRow
          label="Matrix Grid"
          description="Show recessed 10-column well grid lines"
          checked={tCfg.showGrid}
          onChange={val => updateTetris({ showGrid: val })}
        />
        <SpecialToggleRow
          label="Arcade Side HUD"
          description="Show HOLD, NEXT, SCORE, LINES, LEVEL & LED meter"
          checked={tCfg.showHud}
          onChange={val => updateTetris({ showHud: val })}
        />
        <SpecialToggleRow
          label="Impact Shake"
          description="Subtle cabinet thump on word lock-in and line clears"
          checked={tCfg.screenShake}
          onChange={val => updateTetris({ screenShake: val })}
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

export const tetrisTextPreset: SpecialPresetDefinition = {
  id: 'special_tetris_text',
  label: 'Tetris Text ✨',
  shortLabel: 'Tetris Text',
  description:
    'Classic arcade Tetris playfield built with falling words instead of blocks, ghost drop previews, and line-clear flashes.',
  recommendedFps: 60,
  bitrateMultiplier: 1.5,
  renderFrame: renderTetrisTextFrame,
  SettingsPanel: TetrisTextSettingsPanel,
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.tetrisText && typeof rawSpecialPresets.tetrisText === 'object'
        ? rawSpecialPresets.tetrisText
        : {};
    const validPalettes: readonly TetrisTextPalette[] = [
      'nes',
      'gameboy',
      'synth',
      'crt_green',
      'shared',
    ];
    const validClearModes: readonly TetrisTextClearMode[] = ['tetris', 'pair', 'each', 'pile'];
    const validGravity: readonly ('stepped' | 'smooth')[] = ['stepped', 'smooth'];
    const validGlyphs: readonly TetrisTextGlyphStyle[] = ['arcade', 'hollow', 'echo'];
    const validFonts: readonly TetrisTextFontMode[] = ['vt323', 'pixel', 'mono', 'shared'];

    const dropNum = Number(src.dropTime);
    const seedNum = Number(src.seed);

    return {
      tetrisText: {
        palette: validPalettes.includes(src.palette)
          ? src.palette
          : DEFAULT_TETRIS_TEXT_CONFIG.palette,
        clearMode: validClearModes.includes(src.clearMode)
          ? src.clearMode
          : DEFAULT_TETRIS_TEXT_CONFIG.clearMode,
        gravity: validGravity.includes(src.gravity)
          ? src.gravity
          : DEFAULT_TETRIS_TEXT_CONFIG.gravity,
        glyphStyle: validGlyphs.includes(src.glyphStyle)
          ? src.glyphStyle
          : DEFAULT_TETRIS_TEXT_CONFIG.glyphStyle,
        fontMode: validFonts.includes(src.fontMode)
          ? src.fontMode
          : DEFAULT_TETRIS_TEXT_CONFIG.fontMode,
        dropTime: clamp(
          Number.isFinite(dropNum)
            ? Math.round(dropNum * 20) / 20
            : DEFAULT_TETRIS_TEXT_CONFIG.dropTime,
          0.35,
          1.6
        ),
        showGhost:
          src.showGhost !== undefined ? Boolean(src.showGhost) : DEFAULT_TETRIS_TEXT_CONFIG.showGhost,
        allowRotation:
          src.allowRotation !== undefined
            ? Boolean(src.allowRotation)
            : DEFAULT_TETRIS_TEXT_CONFIG.allowRotation,
        scanlines:
          src.scanlines !== undefined ? Boolean(src.scanlines) : DEFAULT_TETRIS_TEXT_CONFIG.scanlines,
        glow: src.glow !== undefined ? Boolean(src.glow) : DEFAULT_TETRIS_TEXT_CONFIG.glow,
        showGrid:
          src.showGrid !== undefined ? Boolean(src.showGrid) : DEFAULT_TETRIS_TEXT_CONFIG.showGrid,
        showHud:
          src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_TETRIS_TEXT_CONFIG.showHud,
        screenShake:
          src.screenShake !== undefined
            ? Boolean(src.screenShake)
            : DEFAULT_TETRIS_TEXT_CONFIG.screenShake,
        seed: sanitizeSpecialSeed(seedNum, DEFAULT_TETRIS_TEXT_CONFIG.seed),
      } satisfies TetrisTextSpecialConfig,
    };
  },
};
