import React, { useRef } from 'react';
import { Sparkles, Upload, Trash2, RotateCcw } from '../components/Icons';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawCoverThumbBox,
  drawEllipsisText,
  easeSine,
  fgRgba,
  formatClipTime,
  getCommonConfig,
  getLyricBackdrop,
  hexToRgba,
  isRtlText,
  resolveSpecialFonts,
  resolveThemeAndAccent,
  roundRectPath,
  setCanvasDirection,
  type AdaptedSpecialLine,
} from './shared';
import { SpecialSharedSettings, SpecialToggleRow } from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_BUBBLE_GAME_CONFIG,
  DEFAULT_BUBBLE_GAME_EMOJIS,
  type BubbleGameCustomIcon,
  type BubbleGameSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

const GAME_PALETTE = ['#FF9EC4', '#8FD3FF', '#FFD36E', '#B6F28A', '#C9A8FF', '#FFAD8A', '#7FE6D2'];
const GAME_EMOJI_FONT =
  '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
const GAME_DEFAULT_EMOJI_LIST = [
  '🐱',
  '🐰',
  '🐻',
  '🐼',
  '🦊',
  '🐸',
  '🍓',
  '🍭',
  '⭐',
  '🌈',
  '🎵',
  '🦄',
];

const gameFrac = (x: number) => x - Math.floor(x);
const gameRnd = (a: number, b: number, c: number) =>
  gameFrac(Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + 1.7) * 43758.5453);

// Cache loaded HTMLImageElements for custom Bubble Game icons keyed by dataUrl
const customIconImageCache = new Map<string, HTMLImageElement>();

function getOrCreateCachedIconImage(dataUrl: string): HTMLImageElement | null {
  if (!dataUrl) return null;
  const cached = customIconImageCache.get(dataUrl);
  if (cached) return cached;
  const img = new Image();
  img.src = dataUrl;
  if (customIconImageCache.size > 64) {
    const oldest = customIconImageCache.keys().next().value;
    if (oldest) customIconImageCache.delete(oldest);
  }
  customIconImageCache.set(dataUrl, img);
  return img;
}

export async function preloadBubbleGameIcons(icons: BubbleGameCustomIcon[]): Promise<void> {
  if (!icons || icons.length === 0) return;
  await Promise.all(
    icons.map(
      icon =>
        new Promise<void>(resolve => {
          if (!icon?.dataUrl) {
            resolve();
            return;
          }
          const existing = customIconImageCache.get(icon.dataUrl);
          if (existing && existing.complete && (existing.naturalWidth > 0 || existing.width > 0)) {
            resolve();
            return;
          }
          const img = new Image();
          img.onload = () => {
            customIconImageCache.set(icon.dataUrl, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = icon.dataUrl;
        })
    )
  );
}

async function fileToNormalizedIconDataUrl(file: File): Promise<BubbleGameCustomIcon> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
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
    await preloadBubbleGameIcons([{ name: file.name, dataUrl }]);
    return { name: file.name, dataUrl };
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
  await preloadBubbleGameIcons([{ name: file.name, dataUrl }]);
  return { name: file.name, dataUrl };
}

let emojiListCache: { raw: string; list: string[] } = {
  raw: DEFAULT_BUBBLE_GAME_EMOJIS,
  list: GAME_DEFAULT_EMOJI_LIST,
};

function getGameEmojiList(rawEmojis: string): string[] {
  const raw = rawEmojis || '';
  if (emojiListCache.raw === raw) return emojiListCache.list;
  let parts: string[];
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (loc?: string, opts?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
    if (Seg) {
      parts = Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(raw), x => x.segment);
    } else {
      parts = Array.from(raw);
    }
  } catch {
    parts = Array.from(raw);
  }
  let list = parts.filter(g => g.trim());
  if (!list.length) list = GAME_DEFAULT_EMOJI_LIST;
  emojiListCache = { raw, list };
  return list;
}

interface GameUnit {
  k: number;
  text: string;
  start: number;
  end: number;
  ry: number;
  er: number;
  ci: number;
  ph: number;
  _rk?: string;
  _rows?: string[];
  _tw?: number;
}

let gameUnitsCache: {
  lines: AdaptedSpecialLine[];
  mode: 'word' | 'line';
  units: GameUnit[];
} | null = null;

function getGameUnits(lines: AdaptedSpecialLine[], mode: 'word' | 'line'): GameUnit[] | null {
  if (!lines || !lines.length) return null;
  if (gameUnitsCache && gameUnitsCache.lines === lines && gameUnitsCache.mode === mode) {
    return gameUnitsCache.units;
  }

  const units: GameUnit[] = [];
  const push = (text: string, start: number, end: number) => {
    const k = units.length;
    const r1 = gameFrac(Math.sin((k + 1) * 12.9898) * 43758.5453);
    const r2 = gameFrac(Math.sin((k + 7) * 78.233) * 12345.6789);
    units.push({
      k,
      text,
      start,
      end: Math.max(end, start + 0.3),
      ry: gameFrac(k * 0.6180339887 + 0.137) * 0.88 + r1 * 0.12,
      er: Math.floor(r2 * 100000),
      ci: (k * 3 + Math.floor(r1 * 7)) % GAME_PALETTE.length,
      ph: r1 * 6.283,
    });
  };

  for (const line of lines) {
    if (line.isBg) continue;
    if (mode === 'line') {
      const text = (line.text || '').replace(/\s+/g, ' ').trim();
      if (text) push(text, line.start, line.end);
    } else {
      for (const w of line.words) {
        const text = (w.text || '').trim();
        if (!text) continue;
        push(text, w.start, Math.max(w.start + 0.3, w.end));
      }
    }
  }

  units.sort((a, b) => a.start - b.start);
  units.forEach((u, i) => {
    u.k = i;
  });
  gameUnitsCache = { lines, mode, units };
  return units.length ? units : null;
}

function gameStarPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  R: number,
  r: number,
  rot: number
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const rad = i % 2 === 0 ? R : r;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function gameSparkPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  s: number
) {
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.closePath();
}

function gameLum(color: string): number {
  if (color.startsWith('rgb(')) {
    const nums = color
      .replace(/[^\d,]/g, '')
      .split(',')
      .map(Number);
    if (nums.length >= 3) {
      return (0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2]) / 255;
    }
  }
  let c = String(color || '').replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const n = parseInt(c, 16);
  if (isNaN(n)) return 0.4;
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

function gameWrap(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxRows: number
): string[] {
  const toks = text.split(/\s+/);
  const rows: string[] = [];
  let cur = '';
  for (const t of toks) {
    const test = cur ? cur + ' ' + t : t;
    if (cur && ctx.measureText(test).width > maxW) {
      rows.push(cur);
      cur = t;
    } else {
      cur = test;
    }
  }
  if (cur) rows.push(cur);
  if (rows.length > maxRows) {
    rows.length = maxRows;
    rows[maxRows - 1] = rows[maxRows - 1].replace(/\s+\S*$/, '') + '…';
  }
  return rows;
}

function getBubbleGameConfig(rcConfig?: SpecialPresetRenderContext['renderConfig']): BubbleGameSpecialConfig {
  const raw = rcConfig?.specialPresets?.bubbleGame;
  if (!raw) return DEFAULT_BUBBLE_GAME_CONFIG;
  return {
    ...DEFAULT_BUBBLE_GAME_CONFIG,
    ...raw,
    customIcons: Array.isArray(raw.customIcons) ? raw.customIcons : [],
  };
}

function gameDrawIcon(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  u: GameUnit,
  cx: number,
  cy: number,
  size: number,
  gameCfg: BubbleGameSpecialConfig
) {
  if (gameCfg.iconSource === 'image' && gameCfg.customIcons.length > 0) {
    const item = gameCfg.customIcons[u.er % gameCfg.customIcons.length];
    const img = item ? getOrCreateCachedIconImage(item.dataUrl) : null;
    if (img && img.complete) {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (iw && ih) {
        const sc = size / Math.max(iw, ih);
        try {
          ctx.drawImage(img, cx - (iw * sc) / 2, cy - (ih * sc) / 2, iw * sc, ih * sc);
        } catch {
          // fallback to emoji below if image decode pending
        }
        return;
      }
    }
  }
  const list = getGameEmojiList(gameCfg.emojis);
  ctx.font = `${Math.round(size * 0.92)}px ${GAME_EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText(list[u.er % list.length], cx, cy + size * 0.05);
}

function renderBubbleGameFrame(rc: SpecialPresetRenderContext) {
  const {
    ctx,
    width: W,
    height: H,
    time: t,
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
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const gameCfg = getBubbleGameConfig(renderConfig);
  const { theme, accent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
  const { displayFont, bodyFont, monoFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const scale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const minWH = Math.min(W, H);
  const landscape = W / H > 1.2;
  const isLine = gameCfg.unit === 'line';
  const activeVideoCover = common.videoCover ? coverVideo : null;

  ctx.save();

  // 1. Backdrop
  if (!hasCustomBackdropDrawn) {
    const backdropCanvas = getLyricBackdrop(
      W,
      H,
      theme,
      accent,
      common.bgBlur,
      coverImg,
      coverImgWidth,
      coverImgHeight,
      coverCacheKey
    );
    ctx.drawImage(backdropCanvas, 0, 0);
  }

  // 2. Play Field (Top)
  const zoneTop = H * (landscape ? 0.07 : 0.055);
  const zoneBot = gameCfg.showHud ? H * (landscape ? 0.68 : 0.74) : H * 0.9;
  const dir = gameCfg.direction || 'rtl';
  const vertical = dir === 'ttb' || dir === 'btt';
  const sign = dir === 'ltr' || dir === 'ttb' ? 1 : -1;
  const fieldBot = gameCfg.showHud ? H * (landscape ? 0.72 : 0.76) : H;
  const L = vertical ? fieldBot : W;
  const hitPos = L * (sign > 0 ? 0.42 : 0.58);
  const speed = L / (vertical ? (isLine ? 5.2 : 4.6) : isLine ? 4.2 : 3.4);
  const d = Math.round(minWH * (landscape ? 0.125 : 0.13));
  const fs = Math.max(14, Math.round(minWH * (isLine ? 0.034 : 0.044) * scale));
  const maxTextW = W * (isLine ? 0.46 : 0.4);
  const gap = d * 0.13;

  // Target Hit Line
  ctx.save();
  ctx.strokeStyle = fgRgba(theme, 0.13);
  ctx.lineWidth = Math.max(2, minWH * 0.003);
  ctx.setLineDash([minWH * 0.014, minWH * 0.014]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (vertical) {
    ctx.moveTo(W * 0.04, hitPos);
    ctx.lineTo(W * 0.96, hitPos);
  } else {
    ctx.moveTo(hitPos, zoneTop);
    ctx.lineTo(hitPos, zoneBot);
  }
  ctx.stroke();
  ctx.restore();

  const adaptedLines = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const units = (renderConfig.showLyrics ?? true) ? getGameUnits(adaptedLines, gameCfg.unit) : null;
  let score = 0;

  if (renderConfig.showLyrics ?? true) {
    if (!units) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.round(fs * 0.9)}px ${displayFont}`;
      ctx.fillStyle = fgRgba(theme, 0.45);
      ctx.fillText(
        'Load a TTML, eLRC, or LRC file to start Bubble Game',
        W / 2,
        (zoneTop + zoneBot) / 2
      );
    } else {
      const pillFont = `700 ${fs}px ${displayFont}`;
      ctx.font = pillFont;
      const onAccent = gameLum(accent) > 0.6 ? '#2b2140' : '#ffffff';
      const margin = vertical ? H * 0.2 : W * 0.35;
      const tBefore = (sign > 0 ? hitPos + margin : L - hitPos + margin) / speed;
      const tAfter = (sign > 0 ? L - hitPos + margin : hitPos + margin) / speed;

      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.start <= t) score++;
        if (u.start < t - tAfter || u.start > t + tBefore) continue;

        const rk = `${pillFont}|${maxTextW}`;
        if (u._rk !== rk) {
          ctx.font = pillFont;
          u._rows = gameWrap(ctx, u.text, maxTextW, 3);
          u._tw = Math.max(...u._rows.map(r => ctx.measureText(r).width), 10);
          u._rk = rk;
        }
        const rows = u._rows!;
        const lineH = fs * 1.22;
        const pw = (u._tw || 10) + fs * 1.5;
        const ph = rows.length * lineH + fs * 0.8;
        const uh = d + gap + ph;
        const uw = Math.max(d, pw);

        const s = t - u.start;
        const singAmt = easeSine(s / 0.12) * (1 - easeSine((t - u.end) / 0.25));
        const bump = s >= 0 && s < 0.45 ? Math.sin((Math.PI * s) / 0.45) : 0;
        const sc = 1 + 0.07 * singAmt + 0.1 * bump;
        const travel = hitPos + sign * s * speed;
        let cx: number;
        let cy: number;
        let ua = 1;

        if (vertical) {
          cy = travel - bump * d * 0.14;
          if (cy < -uh / 2 - 10 || cy > fieldBot + uh / 2 + 10) continue;
          const padL = W * 0.03;
          cx =
            padL +
            uw / 2 +
            u.ry * Math.max(0, W - padL * 2 - uw) +
            Math.sin(t * 2.4 + u.ph) * d * 0.07;
          if (gameCfg.showHud) {
            ua = clamp((fieldBot - (cy - uh / 2)) / (uh * 0.8), 0, 1);
          }
          if (ua <= 0.01) continue;
        } else {
          cx = travel;
          if (cx < -uw / 2 - 10 || cx > W + uw / 2 + 10) continue;
          const yTop = zoneTop + u.ry * Math.max(0, zoneBot - zoneTop - uh);
          cy = yTop + uh / 2 + Math.sin(t * 2.4 + u.ph) * d * 0.07 - bump * d * 0.14;
        }

        ctx.save();
        if (vertical && gameCfg.showHud) {
          ctx.beginPath();
          ctx.rect(0, 0, W, fieldBot);
          ctx.clip();
        }
        ctx.globalAlpha = ua;
        ctx.translate(cx, cy);
        ctx.scale(sc, sc);

        const by = -uh / 2 + d / 2;
        const r = d / 2;
        const col = GAME_PALETTE[u.ci];

        // Glossy Bubble
        ctx.save();
        if (singAmt > 0.01) {
          ctx.fillStyle = hexToRgba(accent, 0.3 * singAmt);
          ctx.beginPath();
          ctx.arc(0, by, r * (1 + 0.17 * singAmt), 0, Math.PI * 2);
          ctx.fill();
        }
        const g = ctx.createRadialGradient(-r * 0.3, by - r * 0.35, r * 0.1, 0, by, r);
        g.addColorStop(0, 'rgba(255,255,255,0.96)');
        g.addColorStop(0.55, hexToRgba(col, 0.62));
        g.addColorStop(1, hexToRgba(col, 0.95));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.lineWidth = Math.max(2, d * 0.03);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(0, by, r - ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.stroke();

        if (singAmt > 0.01) {
          ctx.lineWidth = Math.max(3, d * 0.05);
          ctx.strokeStyle = hexToRgba(accent, singAmt);
          ctx.beginPath();
          ctx.arc(0, by, r * (1 + 0.17 * singAmt) + ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.stroke();
        }

        gameDrawIcon(ctx, u, 0, by, d * 0.58, gameCfg);

        // Specular Shine
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.translate(-r * 0.42, by - r * 0.5);
        ctx.rotate(-0.7);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.2, r * 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Burst Sparkles
        if (s >= 0 && s < 1.25) {
          const nSp = 6 + Math.floor(gameRnd(u.k, 1, 0) * 8);
          const sparkCols = ['#FFE27A', '#FFFFFF', '#FFB3D9', '#BFF0FF', accent, col];
          ctx.save();
          for (let j = 0; j < nSp; j++) {
            const r1 = gameRnd(u.k, j, 2);
            const r2 = gameRnd(u.k, j, 3);
            const r3 = gameRnd(u.k, j, 4);
            const r4 = gameRnd(u.k, j, 5);
            const r5 = gameRnd(u.k, j, 6);
            const r6 = gameRnd(u.k, j, 8);
            const q = (s - r1 * 0.18) / (0.55 + r2 * 0.55);
            if (q <= 0 || q >= 1) continue;
            const e = 1 - Math.pow(1 - q, 3);
            const ang = ((j + r3 * 0.8) / nSp) * Math.PI * 2 + u.ph + (r4 - 0.5) * 0.9 * e;
            const rad = r * 0.85 + r * (0.45 + r5 * 1.15) * e;
            const px = Math.cos(ang) * rad;
            const py = by + Math.sin(ang) * rad - e * d * 0.16 * r6;
            const env = Math.sin(Math.PI * Math.min(1, q * 1.12));
            const tw = 0.72 + 0.28 * Math.sin(q * 20 + r6 * 6.283);
            const size = d * (0.05 + r4 * 0.11) * env * tw;
            if (size < 0.6) continue;
            ctx.globalAlpha = ua * clamp(env * 1.6, 0, 1);
            ctx.fillStyle = sparkCols[Math.floor(r5 * sparkCols.length) % sparkCols.length];
            const rot = r6 * 6.283 + q * (r1 < 0.5 ? 3.2 : -3.2);
            const kind = r2 < 0.55 ? 0 : r2 < 0.82 ? 1 : 2;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(rot);
            if (kind === 0) gameSparkPath(ctx, 0, 0, size * 1.25);
            else if (kind === 1) gameStarPath(ctx, 0, 0, size, size * 0.45, 0);
            else {
              ctx.beginPath();
              ctx.arc(0, 0, size * 0.55, 0, Math.PI * 2);
            }
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        }

        // Rim Twinkles while sung
        if (s >= 0.25 && t < u.end + 0.15) {
          ctx.save();
          for (let j = 0; j < 3; j++) {
            const cyc = s / 0.7 + j / 3;
            const c = Math.floor(cyc);
            const q = cyc - c;
            const rr = gameRnd(u.k * 31 + c, j, 11);
            const rr2 = gameRnd(u.k * 31 + c, j, 12);
            const ang = rr * Math.PI * 2;
            const rad = r * (1.08 + rr2 * 0.3);
            const env = Math.sin(Math.PI * q);
            const size = d * (0.045 + rr2 * 0.05) * env;
            if (size < 0.6) continue;
            ctx.globalAlpha = ua * env;
            ctx.fillStyle = rr2 > 0.5 ? '#FFE27A' : '#FFFFFF';
            ctx.save();
            ctx.translate(Math.cos(ang) * rad, by + Math.sin(ang) * rad);
            ctx.rotate(q * 2.4 * (rr > 0.5 ? 1 : -1));
            gameSparkPath(ctx, 0, 0, size * 1.3);
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        }

        // Speech-Bubble Text Pill
        const py = -uh / 2 + d + gap + ph / 2;
        const pr = rows.length > 1 ? fs * 0.8 : ph / 2;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.20)';
        roundRectPath(ctx, -pw / 2, py - ph / 2 + fs * 0.12, pw, ph, pr);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        roundRectPath(ctx, -pw / 2, py - ph / 2, pw, ph, pr);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-fs * 0.45, py - ph / 2 + 1);
        ctx.lineTo(0, py - ph / 2 - gap * 0.85);
        ctx.lineTo(fs * 0.45, py - ph / 2 + 1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        if (singAmt > 0.01) {
          ctx.save();
          ctx.globalAlpha = ua * singAmt;
          ctx.fillStyle = accent;
          roundRectPath(ctx, -pw / 2, py - ph / 2, pw, ph, pr);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-fs * 0.45, py - ph / 2 + 1);
          ctx.lineTo(0, py - ph / 2 - gap * 0.85);
          ctx.lineTo(fs * 0.45, py - ph / 2 + 1);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        ctx.font = pillFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const unitIsRtl = isRtlText(u.text);
        const ty0 = py - ph / 2 + fs * 0.4 + lineH / 2;
        for (let rI = 0; rI < rows.length; rI++) {
          setCanvasDirection(ctx, isRtlText(rows[rI], unitIsRtl));
          ctx.globalAlpha = ua * (1 - singAmt);
          ctx.fillStyle = '#2b2140';
          ctx.fillText(rows[rI], 0, ty0 + rI * lineH);
          if (singAmt > 0.01) {
            ctx.globalAlpha = ua * singAmt;
            ctx.fillStyle = onAccent;
            ctx.fillText(rows[rI], 0, ty0 + rI * lineH);
          }
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      }
    }
  }

  // 3. Ground / HUD (Bottom)
  if (gameCfg.showHud) {
    const grd = ctx.createLinearGradient(0, H * 0.7, 0, H);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, H * 0.7, W, H * 0.3);

    const padX = W * (landscape ? 0.065 : 0.075);
    const thumb = Math.round(minWH * (landscape ? 0.12 : 0.1));
    const thumbY = H * (landscape ? 0.755 : 0.795);

    const showCover = renderConfig.showCover ?? true;
    if (showCover) {
      drawCoverThumbBox(
        ctx,
        padX,
        thumbY,
        thumb,
        thumb * 0.22,
        theme,
        accent,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        activeVideoCover
      );
      ctx.save();
      ctx.lineWidth = Math.max(2, thumb * 0.03);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      roundRectPath(ctx, padX, thumbY, thumb, thumb, thumb * 0.22);
      ctx.stroke();
      ctx.restore();
    }

    // Score Pill (Right)
    const scoreFs = Math.round(minWH * 0.032);
    ctx.font = `700 ${scoreFs}px ${monoFont}`;
    const scoreTxt = String(score);
    const scW = ctx.measureText(scoreTxt).width;
    const spH = scoreFs * 1.9;
    const spW = scW + scoreFs * 3.0;
    const spX = W - padX - spW;
    const spY = thumbY + (thumb - spH) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRectPath(ctx, spX, spY, spW, spH, spH / 2);
    ctx.fill();
    ctx.fillStyle = '#FFE27A';
    gameStarPath(ctx, spX + scoreFs * 1.05, spY + spH / 2, scoreFs * 0.62, scoreFs * 0.28, 0);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.titleColor;
    ctx.fillText(scoreTxt, spX + scoreFs * 2.0, spY + spH / 2 + 1);

    // Title & Artist
    const metaX = showCover ? padX + thumb + thumb * 0.26 : padX;
    const metaMaxW = Math.max(40, spX - metaX - padX * 0.4);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if (renderConfig.showTitle ?? true) {
      ctx.font = `700 ${Math.round(minWH * (landscape ? 0.036 : 0.032))}px ${displayFont}`;
      ctx.fillStyle = theme.titleColor;
      drawEllipsisText(ctx, metadata.title || 'Untitled', metaX, thumbY + thumb * 0.44, metaMaxW);
    }

    if (renderConfig.showArtist ?? true) {
      ctx.font = `500 ${Math.round(minWH * (landscape ? 0.027 : 0.024))}px ${bodyFont}`;
      ctx.fillStyle = theme.artistColor;
      drawEllipsisText(ctx, metadata.artist || '', metaX, thumbY + thumb * 0.84, metaMaxW);
    }

    // Level / Progress Bar with Rotating Star
    const barY = H * (landscape ? 0.925 : 0.905);
    const bh = Math.max(10, minWH * 0.018);
    const bw = W - padX * 2;
    ctx.fillStyle = fgRgba(theme, 0.16);
    roundRectPath(ctx, padX, barY - bh / 2, bw, bh, bh / 2);
    ctx.fill();

    const pr2 = duration > 0 ? clamp(t / duration, 0, 1) : 0;
    const fillW = Math.max(bh, bw * pr2);
    ctx.fillStyle = accent;
    roundRectPath(ctx, padX, barY - bh / 2, fillW, bh, bh / 2);
    ctx.fill();

    ctx.save();
    ctx.fillStyle = '#FFE27A';
    gameStarPath(ctx, padX + fillW, barY, bh * 1.35, bh * 0.62, Math.sin(t * 2) * 0.25);
    ctx.fill();
    ctx.restore();

    if (duration > 0) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.font = `500 ${Math.round(minWH * 0.022)}px ${monoFont}`;
      ctx.fillStyle = fgRgba(theme, 0.52);
      ctx.fillText(
        `${formatClipTime(clamp(t, 0, duration))} / ${formatClipTime(duration)}`,
        W - padX,
        barY + bh * 1.6
      );
    }
  }

  ctx.restore();
}

const BubbleGameSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
  config,
  setConfig,
  renderFps,
  setRenderFps,
  customFontName,
  onFontUpload,
  onClearCustomFont,
  hasVideoTrack,
}) => {
  const iconInputRef = useRef<HTMLInputElement>(null);
  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const gameCfg: BubbleGameSpecialConfig = {
    ...DEFAULT_BUBBLE_GAME_CONFIG,
    ...(sp.bubbleGame || {}),
    customIcons: Array.isArray(sp.bubbleGame?.customIcons) ? sp.bubbleGame!.customIcons : [],
  };

  const updateGame = (patch: Partial<BubbleGameSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        bubbleGame: {
          ...gameCfg,
          ...patch,
        },
      },
    });
  };

  const handleIconFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    const loaded: BubbleGameCustomIcon[] = [];
    for (const f of files) {
      try {
        const icon = await fileToNormalizedIconDataUrl(f);
        loaded.push(icon);
      } catch (err) {
        console.warn('[BubbleGame] Failed to load custom icon:', f.name, err);
      }
    }
    if (loaded.length > 0) {
      updateGame({
        customIcons: [...gameCfg.customIcons, ...loaded],
        iconSource: 'image',
      });
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={14} className="text-purple-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
              Bubble Game Settings
            </h4>
            <p className="text-[10px] text-zinc-500 truncate">
              Rhythm-game gliding bubbles with sparkles &amp; score HUD
            </p>
          </div>
        </div>
        {renderFps < 60 && (
          <button
            type="button"
            onClick={() => setRenderFps(60)}
            className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/30 text-[10px] font-semibold text-purple-300 hover:text-purple-100 shrink-0 transition-all"
            title="Constant-speed motion looks best at 60 FPS"
          >
            Set 60 FPS
          </button>
        )}
      </div>

      {/* Bubble Text Unit */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Bubble Text</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateGame({ unit: 'word' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              gameCfg.unit === 'word'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Words
          </button>
          <button
            type="button"
            onClick={() => updateGame({ unit: 'line' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              gameCfg.unit === 'line'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Lines
          </button>
        </div>
      </div>

      {/* Bubble Direction */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Bubble Direction</span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'rtl', label: 'Right → Left' },
              { id: 'ltr', label: 'Left → Right' },
              { id: 'ttb', label: 'Top → Bottom' },
              { id: 'btt', label: 'Bottom → Top' },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => updateGame({ direction: d.id })}
              className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-all ${
                gameCfg.direction === d.id
                  ? 'bg-purple-600 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]'
                  : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bubble Icons */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Bubble Icons</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateGame({ iconSource: 'emoji' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              gameCfg.iconSource === 'emoji'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Emoji
          </button>
          <button
            type="button"
            onClick={() => updateGame({ iconSource: 'image' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              gameCfg.iconSource === 'image'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Custom PNG / SVG
          </button>
        </div>

        {/* Emoji Input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Emoji List</span>
            <button
              type="button"
              onClick={() => updateGame({ emojis: DEFAULT_BUBBLE_GAME_EMOJIS })}
              className="text-[10px] text-zinc-400 hover:text-purple-300 flex items-center gap-1 transition-colors"
              title="Reset default emojis"
            >
              <RotateCcw size={10} /> Reset
            </button>
          </div>
          <input
            type="text"
            aria-label="Bubble Game Emoji List"
            value={gameCfg.emojis}
            onChange={(e) => updateGame({ emojis: e.target.value })}
            placeholder={DEFAULT_BUBBLE_GAME_EMOJIS}
            className="w-full bg-zinc-800 border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
          />
        </div>

        {/* Custom PNG / SVG Upload */}
        <input
          ref={iconInputRef}
          type="file"
          accept="image/png,image/svg+xml,image/webp,image/jpeg,.png,.svg"
          multiple
          onChange={handleIconFilesUpload}
          className="hidden"
        />
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => iconInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 bg-zinc-800/50 border border-dashed border-white/10 hover:border-purple-500/50 rounded-lg px-3 py-2.5 text-xs text-zinc-400 hover:text-purple-300 transition-colors"
          >
            <Upload size={14} /> Upload PNG / SVG Icons (Multiple)
          </button>

          {gameCfg.customIcons.length > 0 && (
            <div className="p-2.5 rounded-lg bg-zinc-800/50 border border-purple-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-purple-300 font-mono font-semibold">
                  {gameCfg.customIcons.length}{' '}
                  {gameCfg.customIcons.length === 1 ? 'custom icon' : 'custom icons'} loaded
                </span>
                <button
                  type="button"
                  onClick={() => updateGame({ customIcons: [], iconSource: 'emoji' })}
                  className="text-[10px] text-red-400 hover:text-red-300 flex items-center gap-1 transition-colors"
                >
                  <Trash2 size={11} /> Clear All
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto custom-scrollbar">
                {gameCfg.customIcons.map((ic, idx) => (
                  <div
                    key={`${ic.name}-${idx}`}
                    className="relative group w-8 h-8 rounded-md bg-zinc-800 border border-white/10 p-1 flex items-center justify-center"
                    title={ic.name}
                  >
                    <img src={ic.dataUrl} alt={ic.name} className="w-full h-full object-contain" />
                    <button
                      type="button"
                      onClick={() => {
                        const next = gameCfg.customIcons.filter((_, i) => i !== idx);
                        updateGame({
                          customIcons: next,
                          ...(next.length === 0 ? { iconSource: 'emoji' } : {}),
                        });
                      }}
                      className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] leading-none hidden group-hover:flex items-center justify-center"
                      title="Remove icon"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Game HUD Toggle */}
      <SpecialToggleRow
        label="Game Score & Progress HUD"
        description="Show cover art, star score & progress bar"
        checked={gameCfg.showHud}
        onChange={(val) => updateGame({ showHud: val })}
      />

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

export const bubbleGamePreset: SpecialPresetDefinition = {
  id: 'special_bubble_game',
  label: 'Bubble Game ✨',
  shortLabel: 'Bubble Game',
  description: 'Rhythm-game gliding emoji/icon bubbles with speech pills, sparkles, and star score.',
  recommendedFps: 60,
  bitrateMultiplier: 1.8,
  renderFrame: renderBubbleGameFrame,
  SettingsPanel: BubbleGameSettingsPanel,
  preloadAssets: async (config) => {
    const icons = config.specialPresets?.bubbleGame?.customIcons;
    if (Array.isArray(icons) && icons.length > 0) {
      await preloadBubbleGameIcons(icons);
    }
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src = rawSpecialPresets?.bubbleGame && typeof rawSpecialPresets.bubbleGame === 'object'
      ? rawSpecialPresets.bubbleGame
      : {};
    const validUnits = ['word', 'line'] as const;
    const validDirs = ['rtl', 'ltr', 'ttb', 'btt'] as const;
    const validSources = ['emoji', 'image'] as const;

    const unit = validUnits.includes(src.unit) ? src.unit : DEFAULT_BUBBLE_GAME_CONFIG.unit;
    const direction = validDirs.includes(src.direction) ? src.direction : DEFAULT_BUBBLE_GAME_CONFIG.direction;
    const iconSource = validSources.includes(src.iconSource) ? src.iconSource : DEFAULT_BUBBLE_GAME_CONFIG.iconSource;
    const emojis = typeof src.emojis === 'string' && src.emojis.trim().length > 0
      ? src.emojis
      : DEFAULT_BUBBLE_GAME_EMOJIS;
    const customIcons: BubbleGameCustomIcon[] = Array.isArray(src.customIcons)
      ? src.customIcons
          .filter((it: any) => it && typeof it.dataUrl === 'string' && it.dataUrl.startsWith('data:'))
          .map((it: any) => ({
            name: typeof it.name === 'string' ? it.name : 'icon',
            dataUrl: it.dataUrl,
          }))
      : [];

    return {
      bubbleGame: {
        unit,
        direction,
        iconSource: iconSource === 'image' && customIcons.length === 0 ? 'emoji' : iconSource,
        emojis,
        customIcons,
        showHud: src.showHud !== undefined ? Boolean(src.showHud) : DEFAULT_BUBBLE_GAME_CONFIG.showHud,
      } satisfies BubbleGameSpecialConfig,
    };
  },
};
