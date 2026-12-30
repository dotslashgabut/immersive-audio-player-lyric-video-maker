import type { LyricLine, RenderConfig } from '../types';
import {
  ensureRtlFontFallback,
  hasArabicChars,
  hasRtlChars,
  hasSpaceBetweenVisualWords,
  isRtlText,
  reorderWordsVisually,
  setCanvasDirection,
  splitGraphemesSafe,
} from '../utils/rtl';
import {
  DEFAULT_SPECIAL_COMMON_CONFIG,
  type SpecialCommonConfig,
  type SpecialFontPreset,
  type SpecialThemeId,
} from './types';

export {
  ensureRtlFontFallback,
  hasArabicChars,
  hasRtlChars,
  hasSpaceBetweenVisualWords,
  isRtlText,
  reorderWordsVisually,
  setCanvasDirection,
  splitGraphemesSafe,
};

export interface ResolvedSpecialTheme {
  name: string;
  custom?: boolean;
  light?: boolean;
  bgTop: string;
  bgBottom: string;
  accentFromCover: boolean;
  accent: string;
  cardBg: string;
  coverFallbackTo: string;
  titleColor: string;
  artistColor: string;
  infoColor: string;
  timeColor: string;
  barIdleColor: string;
  glowWithCover: number;
  glowNoCover: number;
  fgRGB?: string;
  scrimRGB?: string;
  vignette?: string;
}

export const SPECIAL_THEMES: Record<Exclude<SpecialThemeId, 'custom'>, ResolvedSpecialTheme> = {
  amber: {
    name: 'Amber Glow',
    bgTop: '#131215',
    bgBottom: '#0c0b0d',
    accentFromCover: true,
    accent: '#E8A33D',
    cardBg: '#1c1b20',
    coverFallbackTo: '#232227',
    titleColor: '#F3F0EA',
    artistColor: '#9C9AA5',
    infoColor: '#6f6d78',
    timeColor: '#5c5a64',
    barIdleColor: '#3A3A42',
    glowWithCover: 0.35,
    glowNoCover: 0.22,
  },
  midnight: {
    name: 'Midnight Blue',
    bgTop: '#0d1220',
    bgBottom: '#070a12',
    accentFromCover: false,
    accent: '#4D8FE8',
    cardBg: '#151b2b',
    coverFallbackTo: '#1b2438',
    titleColor: '#EAF1FC',
    artistColor: '#8FA0C2',
    infoColor: '#5E6E8C',
    timeColor: '#4C5A75',
    barIdleColor: '#28324a',
    glowWithCover: 0.38,
    glowNoCover: 0.24,
  },
  mono: {
    name: 'Mono Noir',
    bgTop: '#141414',
    bgBottom: '#0a0a0a',
    accentFromCover: false,
    accent: '#D8D8D8',
    cardBg: '#1c1c1c',
    coverFallbackTo: '#262626',
    titleColor: '#F5F5F5',
    artistColor: '#A8A8A8',
    infoColor: '#707070',
    timeColor: '#5a5a5a',
    barIdleColor: '#333333',
    glowWithCover: 0.12,
    glowNoCover: 0.08,
  },
  sunset: {
    name: 'Sunset Punch',
    bgTop: '#1c1013',
    bgBottom: '#0f0708',
    accentFromCover: false,
    accent: '#FF6B5F',
    cardBg: '#241416',
    coverFallbackTo: '#2c1a1c',
    titleColor: '#FFF3EE',
    artistColor: '#E8ADA3',
    infoColor: '#8C625B',
    timeColor: '#6E4C47',
    barIdleColor: '#3d2523',
    glowWithCover: 0.42,
    glowNoCover: 0.28,
  },
  neon: {
    name: 'Neon Pulse',
    bgTop: '#08120d',
    bgBottom: '#050a07',
    accentFromCover: false,
    accent: '#39FF88',
    cardBg: '#0f1b14',
    coverFallbackTo: '#122318',
    titleColor: '#EAFFF2',
    artistColor: '#8FCBA5',
    infoColor: '#4F7A61',
    timeColor: '#3D6049',
    barIdleColor: '#1f3327',
    glowWithCover: 0.4,
    glowNoCover: 0.22,
  },
};

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const SPECIAL_SEED_MIN = 1;
export const SPECIAL_SEED_MAX = 99999;

export function sanitizeSpecialSeed(raw: unknown, fallback = SPECIAL_SEED_MIN): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < SPECIAL_SEED_MIN) return fallback;
  return clamp(Math.round(n), SPECIAL_SEED_MIN, SPECIAL_SEED_MAX);
}

export function stepSpecialSeedSequential(current: number, delta: 1 | -1 = 1): number {
  const safe = sanitizeSpecialSeed(current);
  if (delta === 1) {
    return safe >= SPECIAL_SEED_MAX ? SPECIAL_SEED_MIN : safe + 1;
  }
  return safe <= SPECIAL_SEED_MIN ? SPECIAL_SEED_MAX : safe - 1;
}

export function generateRandomSpecialSeed(current?: number): number {
  const span = SPECIAL_SEED_MAX - SPECIAL_SEED_MIN + 1;
  let next = SPECIAL_SEED_MIN + Math.floor(Math.random() * span);
  if (current !== undefined && next === current) {
    next = next >= SPECIAL_SEED_MAX ? SPECIAL_SEED_MIN : next + 1;
  }
  return next;
}

export function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - clamp(x, 0, 1), 3);
}

export function easeInOutQuad(x: number): number {
  const c = clamp(x, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export function easeSine(x: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
}

export function formatClipTime(sec: number): string {
  const s0 = Math.max(0, sec || 0);
  const h = Math.floor(s0 / 3600);
  const m = Math.floor((s0 % 3600) / 60);
  const s = Math.floor(s0 % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseHex6(h: string | undefined | null): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function normalizeHex6(h: string | undefined | null, fallback: string): string {
  const parsed = parseHex6(h);
  if (!parsed) return fallback;
  return '#' + parsed.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function buildCustomTheme(bgHex: string, accHex: string): ResolvedSpecialTheme {
  const bg = parseHex6(bgHex) || [20, 18, 26];
  const mix = (a: number[], b: number[], k: number) =>
    a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const css = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;
  const lin = (v: number) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin(bg[0]) + 0.7152 * lin(bg[1]) + 0.0722 * lin(bg[2]);
  const light = lum > 0.42;
  const WHITE = [255, 255, 255];
  const BLACK = [0, 0, 0];
  const fg = light ? [22, 21, 27] : [244, 242, 238];
  const bgBottom = mix(bg, BLACK, light ? 0.1 : 0.38);

  return {
    name: 'Custom',
    custom: true,
    light,
    bgTop: css(bg),
    bgBottom: css(bgBottom),
    accentFromCover: false,
    accent: parseHex6(accHex) ? '#' + String(accHex).replace('#', '') : '#E8A33D',
    cardBg: css(mix(bg, light ? BLACK : WHITE, light ? 0.06 : 0.07)),
    coverFallbackTo: css(mix(bg, light ? BLACK : WHITE, 0.12)),
    titleColor: css(fg),
    artistColor: css(mix(fg, bg, 0.38)),
    infoColor: css(mix(fg, bg, 0.58)),
    timeColor: css(mix(fg, bg, 0.68)),
    barIdleColor: css(mix(bg, light ? BLACK : WHITE, light ? 0.16 : 0.18)),
    glowWithCover: light ? 0.28 : 0.36,
    glowNoCover: light ? 0.2 : 0.22,
    fgRGB: fg.join(','),
    scrimRGB: light ? bg.join(',') : '0,0,0',
    vignette: light ? `rgba(${bgBottom.join(',')},0.72)` : 'rgba(6,6,9,0.72)',
  };
}

let customThemeCache: { key: string; theme: ResolvedSpecialTheme } | null = null;

export function getCommonConfig(renderConfig?: RenderConfig): SpecialCommonConfig {
  const raw = renderConfig?.specialPresets?.common;
  if (!raw) return DEFAULT_SPECIAL_COMMON_CONFIG;
  return {
    ...DEFAULT_SPECIAL_COMMON_CONFIG,
    ...raw,
  };
}

export function getResolvedTheme(common: SpecialCommonConfig): ResolvedSpecialTheme {
  if (common.themeId === 'custom') {
    const key = `${common.customBg}|${common.customAccent}`;
    if (!customThemeCache || customThemeCache.key !== key) {
      customThemeCache = {
        key,
        theme: buildCustomTheme(common.customBg, common.customAccent),
      };
    }
    return customThemeCache.theme;
  }
  return SPECIAL_THEMES[common.themeId] || SPECIAL_THEMES.amber;
}

const coverAccentCache = new Map<string, string>();

export function getCoverAverageAccent(
  img: CanvasImageSource | null,
  cacheKey: string
): string {
  if (!img || !cacheKey) return '#E8A33D';
  const cached = coverAccentCache.get(cacheKey);
  if (cached) return cached;

  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const cx = c.getContext('2d');
    if (!cx) return '#E8A33D';
    cx.drawImage(img, 0, 0, 24, 24);
    const data = cx.getImageData(0, 0, 24, 24).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
    if (n === 0) return '#E8A33D';
    r = Math.round(r / n);
    g = Math.round(g / n);
    b = Math.round(b / n);
    const boost = (v: number) => clamp(Math.round(v * 1.15 + 10), 0, 255);
    const col = `rgb(${boost(r)},${boost(g)},${boost(b)})`;
    if (coverAccentCache.size > 32) {
      const first = coverAccentCache.keys().next().value;
      if (first) coverAccentCache.delete(first);
    }
    coverAccentCache.set(cacheKey, col);
    return col;
  } catch {
    return '#E8A33D';
  }
}

export function resolveThemeAndAccent(
  common: SpecialCommonConfig,
  coverImg: CanvasImageSource | null,
  coverCacheKey: string
): { theme: ResolvedSpecialTheme; accent: string } {
  const theme = getResolvedTheme(common);
  const accent = theme.accentFromCover
    ? getCoverAverageAccent(coverImg, coverCacheKey)
    : theme.accent;
  return { theme, accent };
}

export function fgRgba(theme: ResolvedSpecialTheme, a: number): string {
  return `rgba(${theme.fgRGB || '255,255,255'},${a})`;
}

export function hexToRgba(color: string | undefined, a: number): string {
  if (!color) return `rgba(232,163,61,${a})`;
  if (color.startsWith('rgb(')) {
    return color.replace('rgb(', 'rgba(').replace(')', `,${a})`);
  }
  if (color.startsWith('rgba(')) {
    return color.replace(/,[^,]+\)$/, `,${a})`);
  }
  let c = color.replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const num = parseInt(c, 16);
  if (isNaN(num)) return `rgba(232,163,61,${a})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${a})`;
}

export function resolveSpecialFonts(
  common: SpecialCommonConfig,
  renderConfig: RenderConfig,
  customFontName: string | null
): { displayFont: string; bodyFont: string; monoFont: string } {
  const monoFont = `'JetBrains Mono', 'Noto Sans Arabic', 'Open Sans', ui-monospace, monospace`;
  const preset: SpecialFontPreset = common.fontPreset || 'space';

  if (preset === 'app') {
    let appFont = renderConfig.fontFamily || `'Space Grotesk', sans-serif`;
    if (appFont === 'CustomFont' || customFontName) {
      if (renderConfig.fontFamily === 'CustomFont') {
        appFont = `'CustomFont', 'Space Grotesk', 'Inter', sans-serif`;
      }
    }
    const withRtl = ensureRtlFontFallback(appFont, true, true);
    return {
      displayFont: withRtl,
      bodyFont: withRtl,
      monoFont,
    };
  }
  if (preset === 'inter') {
    return {
      displayFont: `'Inter', 'Noto Sans Arabic', 'Open Sans', system-ui, sans-serif`,
      bodyFont: `'Inter', 'Noto Sans Arabic', 'Open Sans', system-ui, sans-serif`,
      monoFont,
    };
  }
  if (preset === 'mono') {
    return {
      displayFont: monoFont,
      bodyFont: monoFont,
      monoFont,
    };
  }
  if (preset === 'serif') {
    return {
      displayFont: `'Gelasio', 'Playfair Display', Georgia, 'Times New Roman', 'Noto Sans Arabic', 'Open Sans', serif`,
      bodyFont: `'Gelasio', 'Playfair Display', Georgia, 'Times New Roman', 'Noto Sans Arabic', 'Open Sans', serif`,
      monoFont,
    };
  }

  // Default: 'space' (ClipMaker signature typography)
  return {
    displayFont: `'Space Grotesk', 'Noto Sans Arabic', 'Open Sans', sans-serif`,
    bodyFont: `'Inter', 'Noto Sans Arabic', 'Open Sans', system-ui, sans-serif`,
    monoFont,
  };
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawEllipsisText(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number
) {
  if (!text || maxW <= 0) return;
  const prevDir = 'direction' in ctx ? ctx.direction : undefined;
  setCanvasDirection(ctx, isRtlText(text));
  if (ctx.measureText(text).width <= maxW) {
    ctx.fillText(text, x, y);
    if (prevDir !== undefined && 'direction' in ctx) ctx.direction = prevDir;
    return;
  }
  const graphemes = splitGraphemesSafe(text);
  let lo = 0;
  let hi = graphemes.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(graphemes.slice(0, mid).join('') + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  ctx.fillText(graphemes.slice(0, lo).join('') + '…', x, y);
  if (prevDir !== undefined && 'direction' in ctx) ctx.direction = prevDir;
}

export function drawCoverFit(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  img: CanvasImageSource,
  iw: number,
  ih: number,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (iw <= 0 || ih <= 0 || w <= 0 || h <= 0) return;
  const ir = iw / ih;
  const rr = w / h;
  let dw: number;
  let dh: number;
  let dx: number;
  let dy: number;
  if (ir > rr) {
    dh = h;
    dw = h * ir;
    dx = x - (dw - w) / 2;
    dy = y;
  } else {
    dw = w;
    dh = w / ir;
    dx = x;
    dy = y - (dh - h) / 2;
  }
  ctx.drawImage(img, dx, dy, dw, dh);
}

export function bgBlurPx(W: number, H: number, bgBlur: number): number {
  const v = clamp(Number(bgBlur) || 0, 0, 100);
  return (v / 100) * 140 * (Math.max(W, H) / 1920);
}

export function bgFilter(
  W: number,
  H: number,
  bgBlur: number,
  brightness: number,
  saturate: number
): string {
  const b = bgBlurPx(W, H, bgBlur);
  return (b > 0.4 ? `blur(${b.toFixed(1)}px) ` : '') + `brightness(${brightness}) saturate(${saturate})`;
}

export function drawBlurBackdrop(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  img: CanvasImageSource,
  iw: number,
  ih: number,
  bgBlur: number,
  brightness: number,
  saturate: number,
  alpha: number
) {
  if (iw <= 0 || ih <= 0) return;
  ctx.save();
  const maxDim = Math.max(W, H) * 1.45;
  const ir = iw / ih;
  let gw = maxDim;
  let gh = maxDim;
  if (ir > 1) gw = maxDim * ir;
  else if (ir < 1) gh = maxDim / ir;
  ctx.filter = bgFilter(W, H, bgBlur, brightness, saturate);
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, (W - gw) / 2, (H - gh) / 2, gw, gh);
  ctx.filter = 'none';
  ctx.restore();
}

export function drawMirroredBlurBackdrop(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  img: CanvasImageSource,
  iw: number,
  ih: number,
  coverW: number,
  coverH: number,
  bgBlur: number,
  brightness: number,
  saturate: number,
  alpha: number
) {
  const cw = Math.max(1, Math.ceil(coverW));
  const ch = Math.max(1, Math.ceil(coverH));
  const tile = document.createElement('canvas');
  tile.width = cw;
  tile.height = ch;
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  drawCoverFit(tctx, img, iw, ih, 0, 0, cw, ch);

  const pad = Math.ceil(bgBlurPx(W, H, bgBlur) * 2.5) + 8;
  const ext = document.createElement('canvas');
  ext.width = W + pad * 2;
  ext.height = H + pad * 2;
  const ex = ext.getContext('2d');
  if (!ex) return;

  const tx0 = Math.floor(-pad / cw);
  const tx1 = Math.floor((W + pad - 1) / cw);
  const ty0 = Math.floor(-pad / ch);
  const ty1 = Math.floor((H + pad - 1) / ch);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const fx = Math.abs(tx) % 2 === 1;
      const fy = Math.abs(ty) % 2 === 1;
      ex.save();
      ex.translate(pad + tx * cw + (fx ? cw : 0), pad + ty * ch + (fy ? ch : 0));
      ex.scale(fx ? -1 : 1, fy ? -1 : 1);
      ex.drawImage(tile, 0, 0);
      ex.restore();
    }
  }

  ctx.save();
  ctx.filter = bgFilter(W, H, bgBlur, brightness, saturate);
  ctx.globalAlpha = alpha;
  ctx.drawImage(ext, -pad, -pad);
  ctx.filter = 'none';
  ctx.restore();
}

let coverFadeLayer: { c: HTMLCanvasElement; x: CanvasRenderingContext2D } | null = null;

export function drawFadedCover(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  src: CanvasImageSource,
  sw: number,
  sh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  vertical: boolean,
  fadeFrac: number
) {
  const lw = Math.max(1, Math.ceil(w));
  const lh = Math.max(1, Math.ceil(h));
  if (!coverFadeLayer || coverFadeLayer.c.width !== lw || coverFadeLayer.c.height !== lh) {
    const c = document.createElement('canvas');
    c.width = lw;
    c.height = lh;
    const x2d = c.getContext('2d');
    if (!x2d) return;
    coverFadeLayer = { c, x: x2d };
  }
  const lx = coverFadeLayer.x;
  lx.globalCompositeOperation = 'source-over';
  lx.clearRect(0, 0, lw, lh);
  drawCoverFit(lx, src, sw, sh, 0, 0, lw, lh);

  const f = fadeFrac || 0.3;
  const g = vertical ? lx.createLinearGradient(0, 0, 0, lh) : lx.createLinearGradient(0, 0, lw, 0);
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    g.addColorStop((1 - f) + f * t, `rgba(0,0,0,${(0.5 + 0.5 * Math.cos(Math.PI * t)).toFixed(3)})`);
  }
  g.addColorStop(0, 'rgba(0,0,0,1)');
  lx.globalCompositeOperation = 'destination-in';
  lx.fillStyle = g;
  lx.fillRect(0, 0, lw, lh);
  lx.globalCompositeOperation = 'source-over';
  ctx.drawImage(coverFadeLayer.c, x, y, w, h);
}

const classicPlaceholderCache: Record<string, { key: string; c: HTMLCanvasElement }> = {};

export function getClassicPlaceholder(
  theme: ResolvedSpecialTheme,
  accent: string,
  withNote: boolean
): HTMLCanvasElement {
  const slot = withNote ? 'n' : 'b';
  const key = [theme.cardBg, theme.coverFallbackTo, accent].join('|');
  if (classicPlaceholderCache[slot] && classicPlaceholderCache[slot].key === key) {
    return classicPlaceholderCache[slot].c;
  }
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = theme.cardBg;
  x.fillRect(0, 0, S, S);
  const g = x.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, hexToRgba(accent, 0.9));
  g.addColorStop(1, theme.coverFallbackTo);
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  if (withNote) {
    x.fillStyle = 'rgba(255,255,255,0.85)';
    x.font = `${S * 0.32}px sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('♪', S / 2, S / 2 + S * 0.02);
  }
  classicPlaceholderCache[slot] = { key, c };
  return c;
}

let lyricBackdropCache: { key: string; canvas: HTMLCanvasElement } | null = null;

export function getLyricBackdrop(
  W: number,
  H: number,
  theme: ResolvedSpecialTheme,
  accent: string,
  bgBlur: number,
  coverImg: CanvasImageSource | null,
  coverW: number,
  coverH: number,
  coverKey: string
): HTMLCanvasElement {
  const key = [W, H, theme.name, theme.bgTop, accent, bgBlur, coverKey].join('|');
  if (lyricBackdropCache && lyricBackdropCache.key === key) {
    return lyricBackdropCache.canvas;
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(1, theme.bgBottom);
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  if (coverImg && coverW > 0 && coverH > 0) {
    if (theme.light) drawBlurBackdrop(x, W, H, coverImg, coverW, coverH, bgBlur, 1.05, 1.0, 0.32);
    else drawBlurBackdrop(x, W, H, coverImg, coverW, coverH, bgBlur, 0.42, 1.35, 0.85);
  }
  const rad = x.createRadialGradient(
    W * 0.5,
    H * 0.42,
    Math.min(W, H) * 0.08,
    W * 0.5,
    H * 0.42,
    Math.max(W, H) * 0.85
  );
  rad.addColorStop(0, hexToRgba(accent, 0.22));
  rad.addColorStop(1, theme.vignette || 'rgba(6,6,9,0.72)');
  x.fillStyle = rad;
  x.fillRect(0, 0, W, H);
  lyricBackdropCache = { key, canvas: c };
  return c;
}

let sharedLyricLayer: { c: HTMLCanvasElement; x: CanvasRenderingContext2D } | null = null;

export function getLyricLayer(W: number, h: number): { c: HTMLCanvasElement; x: CanvasRenderingContext2D } {
  const H = Math.max(1, Math.ceil(h));
  if (!sharedLyricLayer || sharedLyricLayer.c.width !== W || sharedLyricLayer.c.height !== H) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    sharedLyricLayer = { c, x: c.getContext('2d')! };
  }
  return sharedLyricLayer;
}

let sharedLyricScratch: {
  c: HTMLCanvasElement;
  x: CanvasRenderingContext2D;
  top: number;
  h: number;
} | null = null;

export function getLyricScratch(W: number, h: number) {
  const H = Math.max(1, Math.ceil(h));
  if (!sharedLyricScratch || sharedLyricScratch.c.width !== W || sharedLyricScratch.c.height < H) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = Math.max(H, 256);
    sharedLyricScratch = { c, x: c.getContext('2d')!, top: 0, h: 0 };
  }
  sharedLyricScratch.x.clearRect(0, 0, W, H);
  return sharedLyricScratch;
}

export function getAlignedRowX(
  W: number,
  padX: number,
  rowWidth: number,
  align: 'left' | 'center' | 'right'
): number {
  if (align === 'left') return padX;
  if (align === 'right') return W - padX - rowWidth;
  return (W - rowWidth) / 2;
}

// ── Lyric Adaptation & Word Metrics ──────────────────────────────────────────

export interface AdaptedSpecialWord {
  text: string;
  start: number;
  end: number;
  noSpaceAfter?: boolean;
  _ck?: string;
  _cw?: number;
  _ct?: number;
}

export interface AdaptedSpecialLine {
  start: number;
  end: number;
  text: string;
  part: string;
  isBg: boolean;
  words: AdaptedSpecialWord[];
  bgLines: AdaptedSpecialLine[];
}

export function lyricWordMetrics(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: AdaptedSpecialWord,
  fontKey: string
): AdaptedSpecialWord {
  if (w._ck !== fontKey) {
    ctx.font = fontKey;
    w._cw = ctx.measureText(w.text).width;
    w._ct = ctx.measureText(w.text.replace(/\s+$/, '')).width;
    w._ck = fontKey;
  }
  return w;
}

export function wrapLyricWords(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  words: AdaptedSpecialWord[],
  maxWidth: number,
  fontKey?: string
): Array<{ words: AdaptedSpecialWord[]; width: number }> {
  const rows: Array<{ words: AdaptedSpecialWord[]; width: number }> = [];
  let currentRow: AdaptedSpecialWord[] = [];
  let currentWidth = 0;

  for (const w of words) {
    const wWidth = fontKey ? lyricWordMetrics(ctx, w, fontKey)._cw! : ctx.measureText(w.text).width;
    if (currentRow.length > 0 && currentWidth + wWidth > maxWidth) {
      rows.push({ words: currentRow, width: currentWidth });
      currentRow = [w];
      currentWidth = wWidth;
    } else {
      currentRow.push(w);
      currentWidth += wWidth;
    }
  }
  if (currentRow.length > 0) {
    rows.push({ words: currentRow, width: currentWidth });
  }
  return rows;
}

function applyTextCasing(text: string, casing: RenderConfig['textCase'] | undefined, isFirst: boolean): string {
  if (!text || !casing || casing === 'none') return text;
  if (casing === 'upper') return text.toUpperCase();
  if (casing === 'lower') return text.toLowerCase();
  if (casing === 'title') {
    return text.replace(/\w\S*/g, t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
  }
  if (casing === 'sentence') {
    const lower = text.toLowerCase();
    return isFirst ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
  }
  if (casing === 'invert') {
    return text.replace(/\w\S*/g, t => t.charAt(0).toLowerCase() + t.slice(1).toUpperCase());
  }
  return text;
}

function buildWordsForLine(
  line: LyricLine,
  lineStart: number,
  lineEnd: number,
  casing: RenderConfig['textCase'] | undefined
): AdaptedSpecialWord[] {
  const rawWords = (line.words || []).filter(w => w.text !== '\n' && w.text.trim().length > 0);
  if (rawWords.length > 0) {
    const hyphenEnd = /[-‐‑‒–—―]$/;
    const hyphenStart = /^[-‐‑‒–—―]/;
    return rawWords.map((w, idx) => {
      const cased = applyTextCasing(w.text, casing, idx === 0);
      let txt = cased.replace(/\s+/g, ' ');
      if (idx === 0) txt = txt.replace(/^\s+/, '');
      const isLast = idx === rawWords.length - 1;
      let noSpaceAfter = false;
      if (isLast) {
        txt = txt.replace(/\s+$/, '');
      } else {
        const nextTxt = rawWords[idx + 1].text.trim();
        const noSpace = hyphenEnd.test(txt.trim()) || hyphenStart.test(nextTxt);
        noSpaceAfter = noSpace;
        if (!noSpace && !txt.endsWith(' ')) {
          txt += ' ';
        }
      }
      const st = w.startTime;
      const en = Math.max(st + 0.05, w.endTime || st + 0.3);
      return { text: txt, start: st, end: en, ...(noSpaceAfter ? { noSpaceAfter: true } : {}) };
    });
  }

  // Line-only lyrics: split into tokens (or CJK characters when there are no spaces) and interpolate timings
  const cleanLine = applyTextCasing(line.text.replace(/\s+/g, ' ').trim(), casing, true);
  if (!cleanLine) return [];

  const hasSpaces = /\s/.test(cleanLine);
  const cjkRe = /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/;
  const isCjkCharSplit = !hasSpaces && cjkRe.test(cleanLine) && cleanLine.length > 1;
  let tokens: string[] = [];

  if (isCjkCharSplit) {
    tokens = Array.from(cleanLine);
  } else {
    const rawParts = cleanLine.split(/(\s+)/);
    for (const part of rawParts) {
      if (/^\s+$/.test(part)) {
        if (tokens.length > 0) tokens[tokens.length - 1] += ' ';
      } else if (part) {
        tokens.push(part);
      }
    }
  }

  if (tokens.length === 0) return [];
  const totalChars = tokens.reduce((acc, tok) => acc + Math.max(1, tok.trim().length), 0);
  const spanDur = Math.max(0.25, lineEnd - lineStart);
  let cursor = lineStart;

  return tokens.map(tok => {
    const share = (Math.max(1, tok.trim().length) / totalChars) * spanDur;
    const w: AdaptedSpecialWord = {
      text: tok,
      start: cursor,
      end: cursor + share,
      ...(isCjkCharSplit ? { noSpaceAfter: true } : {}),
    };
    cursor += share;
    return w;
  });
}

let adaptedCache: {
  src: LyricLine[];
  durBucket: number;
  casing: string;
  lines: AdaptedSpecialLine[];
} | null = null;

export function adaptLyricsForSpecialPreset(
  lyrics: LyricLine[],
  duration: number,
  casing: RenderConfig['textCase'] = 'none'
): AdaptedSpecialLine[] {
  if (!lyrics || lyrics.length === 0) return [];
  const durBucket = Math.round((duration || 0) * 10);
  const caseKey = casing || 'none';
  if (
    adaptedCache &&
    adaptedCache.src === lyrics &&
    adaptedCache.durBucket === durBucket &&
    adaptedCache.casing === caseKey
  ) {
    return adaptedCache.lines;
  }

  const nonEmpty = lyrics.filter(l => l.text && l.text.trim().length > 0);
  const result: AdaptedSpecialLine[] = [];

  for (let i = 0; i < nonEmpty.length; i++) {
    const cur = nonEmpty[i];
    const next = nonEmpty[i + 1];
    const start = Math.max(0, cur.time);
    let end: number;
    if (cur.endTime !== undefined && cur.endTime > start) {
      end = cur.endTime;
    } else if (next) {
      end = Math.max(start + 0.35, next.time);
      if (end - start > 10) end = start + 5.5;
    } else {
      const candidateEnd = duration > start ? Math.min(duration, start + 5.0) : start + 3.5;
      end = Math.max(start + 0.5, candidateEnd);
    }

    const words = buildWordsForLine(cur, start, end, casing);
    if (words.length === 0) continue;

    const lastWordEnd = words[words.length - 1].end;
    if (lastWordEnd > end) end = lastWordEnd;

    const bgLines: AdaptedSpecialLine[] = [];
    if (cur.bgLines && cur.bgLines.length > 0) {
      for (const bg of cur.bgLines) {
        const bgStart = Math.max(0, bg.time);
        const bgEnd = bg.endTime !== undefined && bg.endTime > bgStart ? bg.endTime : Math.max(bgStart + 0.5, end);
        const bgWords = buildWordsForLine(bg, bgStart, bgEnd, casing);
        if (bgWords.length > 0) {
          bgLines.push({
            start: bgStart,
            end: Math.max(bgEnd, bgWords[bgWords.length - 1].end),
            text: applyTextCasing(bg.text, casing, true),
            part: '',
            isBg: true,
            words: bgWords,
            bgLines: [],
          });
        }
      }
    }

    const compositeStart = bgLines.length > 0
      ? Math.min(start, ...bgLines.map(b => b.start))
      : start;
    const compositeEnd = bgLines.length > 0
      ? Math.max(end, ...bgLines.map(b => b.end))
      : end;

    result.push({
      start: compositeStart,
      end: compositeEnd,
      text: words.map(w => w.text).join(''),
      part: cur.part || '',
      isBg: Boolean(cur.isBg),
      words,
      bgLines,
    });
  }

  adaptedCache = { src: lyrics, durBucket, casing: caseKey, lines: result };
  return result;
}

export interface VisualSpecialRowWord {
  word: AdaptedSpecialWord;
  trimmedText: string;
  trimmedW: number;
  advanceW: number;
  isRtl: boolean;
}

export function layoutVisualSpecialRow(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  rowWords: readonly AdaptedSpecialWord[],
  lineIsRtl: boolean,
  fontKey?: string,
  wScale = 1
): { items: VisualSpecialRowWord[]; totalWidth: number } {
  if (rowWords.length === 0) return { items: [], totalWidth: 0 };

  let spaceBaseW = 0;
  if (fontKey) {
    const prevFont = ctx.font;
    ctx.font = fontKey;
    spaceBaseW = ctx.measureText(' ').width;
    ctx.font = prevFont;
  } else {
    spaceBaseW = ctx.measureText(' ').width;
  }
  const spaceW = spaceBaseW * wScale;

  const hasSpaceAfterLogical = rowWords.map(
    (w, k) => k < rowWords.length - 1 && !w.noSpaceAfter
  );
  const visual = reorderWordsVisually(rowWords, w => w.text, lineIsRtl);

  let totalWidth = 0;
  const items: VisualSpecialRowWord[] = visual.map((vw, vi) => {
    const w = vw.item;
    if (fontKey) lyricWordMetrics(ctx, w, fontKey);
    const trimmedText = w.text.replace(/\s+$/, '');
    const trimmedW = fontKey
      ? (w._ct || 0) * wScale
      : ctx.measureText(trimmedText).width * wScale;
    const addSpace =
      vi < visual.length - 1 &&
      hasSpaceBetweenVisualWords(
        vw.logicalIndex,
        visual[vi + 1].logicalIndex,
        hasSpaceAfterLogical
      );
    const advanceW = trimmedW + (addSpace ? spaceW : 0);
    totalWidth += advanceW;
    return {
      word: w,
      trimmedText,
      trimmedW,
      advanceW,
      isRtl: vw.isRtl,
    };
  });

  return { items, totalWidth };
}

export function getSpecialLineDisplayBounds(
  line: AdaptedSpecialLine,
  useWordBounds = true
): { start: number; end: number } {
  if (useWordBounds && line.words.length > 0) {
    const firstWord = line.words[0];
    const lastWord = line.words[line.words.length - 1];
    return {
      start: Math.min(firstWord.start, lastWord.end),
      end: Math.max(firstWord.start + 0.05, lastWord.end),
    };
  }
  return { start: line.start, end: line.end };
}

/**
 * Selects the active display line for single-line / stage / poster presets:
 * - Main lyrics (!isBg) ALWAYS take priority over overlapping background vocals (isBg).
 * - When multiple main lines overlap (or share the same start timestamp), immediately
 *   switches to the next / latest-started line instead of waiting for the earlier line to end.
 * - Uses own word bounds by default so unrendered attached bgLines tails never block transitions.
 */
export function resolveActiveSpecialLineIndex(
  lines: AdaptedSpecialLine[],
  time: number,
  options?: { useWordBounds?: boolean }
): {
  activeIdx: number;
  lastLineIdx: number;
  bounds: { start: number; end: number } | null;
  effectiveEnd: number;
} {
  const useWordBounds = options?.useWordBounds !== false;
  let activeMainIdx = -1;
  let activeMainStart = -Infinity;
  let activeBgIdx = -1;
  let activeBgStart = -Infinity;
  let lastMainLineIdx = -1;
  let lastAnyLineIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const b = getSpecialLineDisplayBounds(l, useWordBounds);

    if (b.start <= time) {
      lastAnyLineIdx = i;
      if (!l.isBg) lastMainLineIdx = i;
    }

    if (time >= b.start && time < b.end) {
      if (!l.isBg) {
        if (activeMainIdx < 0 || b.start >= activeMainStart) {
          activeMainIdx = i;
          activeMainStart = b.start;
        }
      } else if (activeBgIdx < 0 || b.start >= activeBgStart) {
        activeBgIdx = i;
        activeBgStart = b.start;
      }
    }
  }

  const activeIdx = activeMainIdx >= 0 ? activeMainIdx : activeBgIdx;
  const lastLineIdx = lastMainLineIdx >= 0 ? lastMainLineIdx : lastAnyLineIdx;
  if (activeIdx < 0) {
    return { activeIdx: -1, lastLineIdx, bounds: null, effectiveEnd: 0 };
  }

  const bounds = getSpecialLineDisplayBounds(lines[activeIdx], useWordBounds);
  let effectiveEnd = bounds.end;

  // If the next main lyric starts BEFORE this line ends (overlap), cut/fade right before it takes over
  for (let i = activeIdx + 1; i < lines.length; i++) {
    const next = lines[i];
    if (next.isBg && !lines[activeIdx].isBg) continue;
    if (!lines[activeIdx].isBg && !next.isBg) {
      const nb = getSpecialLineDisplayBounds(next, useWordBounds);
      if (nb.start > bounds.start && nb.start < effectiveEnd) {
        effectiveEnd = nb.start;
      }
      break;
    }
    if (lines[activeIdx].isBg && !next.isBg) {
      const nb = getSpecialLineDisplayBounds(next, useWordBounds);
      if (nb.start > bounds.start && nb.start < effectiveEnd) {
        effectiveEnd = nb.start;
      }
      break;
    }
  }

  return { activeIdx, lastLineIdx, bounds, effectiveEnd };
}

export function shiftLyricsWithWords(lyrics: LyricLine[], offsetSec: number): LyricLine[] {
  if (!offsetSec || lyrics.length === 0) return lyrics;
  return lyrics.map(line => ({
    ...line,
    time: line.time + offsetSec,
    endTime: line.endTime !== undefined ? line.endTime + offsetSec : undefined,
    words: line.words
      ? line.words.map(w => ({
          ...w,
          startTime: w.startTime + offsetSec,
          endTime: w.endTime + offsetSec,
        }))
      : undefined,
    bgLines: line.bgLines ? shiftLyricsWithWords(line.bgLines, offsetSec) : undefined,
  }));
}

export function drawCoverThumbBox(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
  theme: ResolvedSpecialTheme,
  accent: string,
  coverImg: CanvasImageSource | null,
  coverW: number,
  coverH: number,
  coverVideo: HTMLVideoElement | null
) {
  ctx.save();
  roundRectPath(ctx, x, y, size, size, radius);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.clip();

  if (coverVideo && coverVideo.videoWidth && coverVideo.videoHeight) {
    const vw = coverVideo.videoWidth;
    const vh = coverVideo.videoHeight;
    const side = Math.min(vw, vh);
    try {
      ctx.drawImage(coverVideo, (vw - side) / 2, (vh - side) / 2, side, side, x, y, size, size);
    } catch {
      // ignore transient video frame read issue
    }
  } else if (coverImg && coverW > 0 && coverH > 0) {
    drawCoverFit(ctx, coverImg, coverW, coverH, x, y, size, size);
  } else {
    ctx.fillStyle = hexToRgba(accent, 0.85);
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.round(size * 0.46)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♪', x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();
}

export function sanitizeCommonSpecialConfig(raw: any): SpecialCommonConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const validThemes: SpecialThemeId[] = ['amber', 'midnight', 'mono', 'sunset', 'neon', 'custom'];
  const validFonts: SpecialFontPreset[] = ['space', 'inter', 'mono', 'serif', 'app'];
  const themeId: SpecialThemeId = validThemes.includes(src.themeId) ? src.themeId : 'amber';
  const fontPreset: SpecialFontPreset = validFonts.includes(src.fontPreset) ? src.fontPreset : 'space';
  const backdropMode = src.backdropMode === 'app_background' ? 'app_background' : 'theme';
  const bgBlur = clamp(
    isNaN(Number(src.bgBlur)) ? DEFAULT_SPECIAL_COMMON_CONFIG.bgBlur : Math.round(Number(src.bgBlur)),
    0,
    100
  );

  return {
    themeId,
    customAccent: normalizeHex6(src.customAccent, DEFAULT_SPECIAL_COMMON_CONFIG.customAccent),
    customBg: normalizeHex6(src.customBg, DEFAULT_SPECIAL_COMMON_CONFIG.customBg),
    bgBlur,
    backdropMode,
    fontPreset,
    videoCover: src.videoCover !== undefined ? Boolean(src.videoCover) : true,
  };
}
