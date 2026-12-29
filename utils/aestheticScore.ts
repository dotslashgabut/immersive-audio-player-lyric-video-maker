import { RenderConfig, VideoPreset } from '../types';
import { extractPrimaryFontName, singleWeightFonts } from './fonts';
import { PRESET_DEFINITIONS } from './presetDefinitions';

export type AestheticGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export type AestheticCategoryKey = 'contrast' | 'harmony' | 'typography' | 'balance';

export interface AestheticCategoryScore {
    key: AestheticCategoryKey;
    label: string;
    score: number; // 0 - 100
    summary: string;
}

export interface AestheticInsight {
    type: 'positive' | 'warning' | 'tip';
    category: AestheticCategoryKey;
    message: string;
}

export interface AestheticAnalysis {
    overall: number; // 0 - 100
    grade: AestheticGrade;
    verdict: string;
    contrastRatio: number; // WCAG contrast ratio (1 - 21)
    harmonyType: string;
    categories: {
        contrast: AestheticCategoryScore;
        harmony: AestheticCategoryScore;
        typography: AestheticCategoryScore;
        balance: AestheticCategoryScore;
    };
    insights: AestheticInsight[];
}

export interface RGB {
    r: number;
    g: number;
    b: number;
}

export interface HSL {
    h: number; // 0 - 360
    s: number; // 0 - 1
    l: number; // 0 - 1
}

const clamp = (val: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, val));

export interface RGBA extends RGB {
    a: number; // 0 - 1
}

const NAMED_COLORS: Record<string, RGBA> = {
    white: { r: 255, g: 255, b: 255, a: 1 },
    black: { r: 0, g: 0, b: 0, a: 1 },
    transparent: { r: 0, g: 0, b: 0, a: 0 },
    red: { r: 255, g: 0, b: 0, a: 1 },
    green: { r: 0, g: 128, b: 0, a: 1 },
    blue: { r: 0, g: 0, b: 255, a: 1 },
    yellow: { r: 255, g: 255, b: 0, a: 1 },
    orange: { r: 255, g: 165, b: 0, a: 1 },
    purple: { r: 128, g: 0, b: 128, a: 1 },
    pink: { r: 255, g: 192, b: 203, a: 1 },
    cyan: { r: 0, g: 255, b: 255, a: 1 },
    magenta: { r: 255, g: 0, b: 255, a: 1 },
    gray: { r: 128, g: 128, b: 128, a: 1 },
    grey: { r: 128, g: 128, b: 128, a: 1 },
    gold: { r: 255, g: 215, b: 0, a: 1 },
    silver: { r: 192, g: 192, b: 192, a: 1 },
};

const parseChannel = (raw: string, max: number): number => {
    const v = raw.trim();
    if (v.endsWith('%')) return clamp((parseFloat(v) / 100) * max, 0, max);
    return clamp(parseFloat(v), 0, max);
};

const parseAlpha = (raw?: string): number => {
    if (raw === undefined || raw === '') return 1;
    const v = raw.trim();
    const n = v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v);
    return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
};

function hslToRgbObj(h: number, s: number, l: number): RGB {
    const hex = hslToHex(h, s, l);
    return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16),
    };
}

/**
 * Parses hex (#RGB/#RGBA/#RRGGBB/#RRGGBBAA), rgb()/rgba() (comma or space syntax, % channels),
 * hsl()/hsla() and a few common named colors. Returns alpha as well.
 */
export function parseCssColorToRgba(input?: string | null): RGBA | null {
    if (!input || typeof input !== 'string') return null;
    const trimmed = input.trim().toLowerCase();

    const named = NAMED_COLORS[trimmed];
    if (named) return { ...named };

    const hex = /^#?([a-f\d]{3,8})$/i.exec(trimmed);
    if (hex && [3, 4, 6, 8].includes(hex[1].length)) {
        let h = hex[1];
        if (h.length <= 4) h = h.split('').map(c => c + c).join('');
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16),
            a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        };
    }

    const fn = /^(rgba?|hsla?)\(\s*([^)]*)\)/i.exec(trimmed);
    if (fn) {
        const parts = fn[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
        if (parts.length < 3) return null;
        if (fn[1].startsWith('rgb')) {
            return {
                r: Math.round(parseChannel(parts[0], 255)),
                g: Math.round(parseChannel(parts[1], 255)),
                b: Math.round(parseChannel(parts[2], 255)),
                a: parseAlpha(parts[3]),
            };
        }
        const h = parseFloat(parts[0]);
        const s = parseFloat(parts[1]) / 100;
        const l = parseFloat(parts[2]) / 100;
        if (![h, s, l].every(Number.isFinite)) return null;
        return { ...hslToRgbObj(h, s, l), a: parseAlpha(parts[3]) };
    }

    return null;
}

export function parseCssColorToRgb(input?: string | null): RGB | null {
    const parsed = parseCssColorToRgba(input);
    if (!parsed) return null;
    return { r: parsed.r, g: parsed.g, b: parsed.b };
}

const GRADIENT_COLOR_RE = /#[a-f\d]{8}\b|#[a-f\d]{6}\b|#[a-f\d]{4}\b|#[a-f\d]{3}\b|(?:rgba?|hsla?)\([^)]*\)|\b(?:white|black|transparent|red|green|blue|yellow|orange|purple|pink|cyan|magenta|gr[ae]y|gold|silver)\b/gi;

/** Extracts gradient color stops IN ORDER (hex, rgb[a], hsl[a], named) including alpha. */
export function extractColorStopsFromGradient(gradient?: string | null): RGBA[] {
    if (!gradient || typeof gradient !== 'string') return [];
    const results: RGBA[] = [];
    const matches = gradient.match(GRADIENT_COLOR_RE) || [];
    for (const m of matches) {
        const parsed = parseCssColorToRgba(m);
        if (parsed) results.push(parsed);
    }
    return results;
}

export function extractColorsFromGradient(gradient?: string | null): RGB[] {
    return extractColorStopsFromGradient(gradient)
        .filter(c => c.a > 0.05)
        .map(({ r, g, b }) => ({ r, g, b }));
}

/** Alpha-composites `top` over an opaque `base` color. */
function blendOver(top: RGBA, base: RGB): RGB {
    const a = clamp(top.a, 0, 1);
    return {
        r: Math.round(top.r * a + base.r * (1 - a)),
        g: Math.round(top.g * a + base.g * (1 - a)),
        b: Math.round(top.b * a + base.b * (1 - a)),
    };
}

export function rgbToHex({ r, g, b }: RGB): string {
    const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hslToHex(h: number, s: number, l: number): string {
    const hue = ((h % 360) + 360) % 360;
    const sat = clamp(s, 0, 1);
    const light = clamp(l, 0, 1);

    const c = (1 - Math.abs(2 * light - 1)) * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = light - c / 2;

    let r1 = 0, g1 = 0, b1 = 0;
    if (hue < 60) { r1 = c; g1 = x; b1 = 0; }
    else if (hue < 120) { r1 = x; g1 = c; b1 = 0; }
    else if (hue < 180) { r1 = 0; g1 = c; b1 = x; }
    else if (hue < 240) { r1 = 0; g1 = x; b1 = c; }
    else if (hue < 300) { r1 = x; g1 = 0; b1 = c; }
    else { r1 = c; g1 = 0; b1 = x; }

    return rgbToHex({
        r: (r1 + m) * 255,
        g: (g1 + m) * 255,
        b: (b1 + m) * 255,
    });
}

export function rgbToHsl({ r, g, b }: RGB): HSL {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;

    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const l = (max + min) / 2;

    if (d === 0) {
        return { h: 0, s: 0, l };
    }

    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    switch (max) {
        case rn:
            h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
            break;
        case gn:
            h = ((bn - rn) / d + 2) * 60;
            break;
        case bn:
            h = ((rn - gn) / d + 4) * 60;
            break;
    }

    return { h, s, l };
}

export function relativeLuminance({ r, g, b }: RGB): number {
    const channel = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastRatio(c1: RGB, c2: RGB): number {
    const l1 = relativeLuminance(c1);
    const l2 = relativeLuminance(c2);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
}

function darkenRgb(rgb: RGB, factor: number): RGB {
    const mult = clamp(1 - factor, 0, 1);
    return {
        r: Math.round(rgb.r * mult),
        g: Math.round(rgb.g * mult),
        b: Math.round(rgb.b * mult),
    };
}

function hueDistance(h1: number, h2: number): number {
    const diff = Math.abs(h1 - h2) % 360;
    return diff > 180 ? 360 - diff : diff;
}

type FontArchetype = 'sans' | 'serif' | 'display' | 'script' | 'playful' | 'mono' | 'decorative' | 'intl';

const SCRIPT_FONTS = new Set([
    'Dancing Script', 'Pacifico', 'Great Vibes', 'Satisfy', 'Shadows Into Light',
    'Caveat', 'Indie Flower', 'Kalam', 'Sacramento',
]);

const SERIF_FONTS = new Set([
    'Playfair Display', 'Merriweather', 'Lora', 'Crimson Text', 'EB Garamond',
    'Libre Baskerville', 'Cinzel', 'Georgia', 'Cambria', 'Times New Roman', 'Times',
]);

const DISPLAY_FONTS = new Set([
    'Bebas Neue', 'Anton', 'Oswald', 'Archivo Black', 'Staatliches', 'Righteous', 'Bungee',
]);

const PLAYFUL_FONTS = new Set([
    'Fredoka One', 'Bangers', 'Luckiest Guy', 'Chewy', 'Bubblegum Sans',
    'Cherry Cream Soda', 'Patrick Hand',
]);

const MONO_TECH_FONTS = new Set([
    'Orbitron', 'Audiowide', 'Share Tech Mono', 'VT323', 'Press Start 2P',
    'Fira Code', 'JetBrains Mono', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas',
]);

const DECORATIVE_FONTS = new Set([
    'Metal Mania', 'UnifrakturMaguntia', 'Creepster', 'Pirata One',
    'Rubik Moonrocks', 'Nabla',
]);

const INTL_FONTS = new Set([
    'Noto Sans SC', 'Noto Sans JP', 'Noto Sans KR', 'Noto Sans Arabic', 'Noto Sans Devanagari',
]);

const lowerSet = (s: Set<string>) => new Set(Array.from(s, v => v.toLowerCase()));
const SCRIPT_FONTS_L = lowerSet(SCRIPT_FONTS);
const SERIF_FONTS_L = lowerSet(SERIF_FONTS);
const DISPLAY_FONTS_L = lowerSet(DISPLAY_FONTS);
const PLAYFUL_FONTS_L = lowerSet(PLAYFUL_FONTS);
const MONO_TECH_FONTS_L = lowerSet(MONO_TECH_FONTS);
const DECORATIVE_FONTS_L = lowerSet(DECORATIVE_FONTS);
const INTL_FONTS_L = lowerSet(INTL_FONTS);

function classifyFont(fontCss?: string): { primary: string; archetype: FontArchetype } {
    if (!fontCss) return { primary: 'System Sans', archetype: 'sans' };
    const primary = extractPrimaryFontName(fontCss) || fontCss;
    const key = primary.toLowerCase();
    // Generic fallback = last family in the stack (e.g. "..., serif")
    const stack = fontCss.split(',').map(s => s.trim().replace(/['"]/g, '').toLowerCase());
    const generic = stack[stack.length - 1];

    if (SCRIPT_FONTS_L.has(key) || generic === 'cursive') return { primary, archetype: 'script' };
    if (DECORATIVE_FONTS_L.has(key) || generic === 'fantasy') return { primary, archetype: 'decorative' };
    if (PLAYFUL_FONTS_L.has(key)) return { primary, archetype: 'playful' };
    if (DISPLAY_FONTS_L.has(key)) return { primary, archetype: 'display' };
    if (MONO_TECH_FONTS_L.has(key) || key.includes('mono') || generic === 'monospace') {
        return { primary, archetype: 'mono' };
    }
    if (INTL_FONTS_L.has(key)) return { primary, archetype: 'intl' };
    // Only treat as serif based on the primary family name or an explicit generic `serif`
    // fallback (previously "Foo Serif, sans-serif" vs "Foo, serif, sans-serif" were misjudged).
    if (
        SERIF_FONTS_L.has(key) ||
        (key.includes('serif') && !key.includes('sans')) ||
        generic === 'serif'
    ) {
        return { primary, archetype: 'serif' };
    }
    return { primary, archetype: 'sans' };
}

/**
 * Mirrors canvasRenderer's highlight color resolution (the exported video is the ground truth):
 * when custom highlight colors are OFF, effect-specific preset colors override the config values.
 */
function resolveRenderedHighlightColors(config: RenderConfig): { color: string; bg: string } {
    let color = config.highlightColor || '#fb923c';
    let bg = config.highlightBackground || '#ffffff';
    const effect = config.highlightEffect || 'none';
    if (!config.useCustomHighlightColors) {
        if (effect.includes('blue') || effect.includes('cyan')) { color = '#3b82f6'; bg = '#3b82f6'; }
        else if (effect.includes('purple')) { color = '#a855f7'; bg = '#a855f7'; }
        else if (effect.includes('green')) { color = '#22c55e'; bg = '#22c55e'; }
        else if (effect.includes('pink')) { color = '#ec4899'; bg = '#ec4899'; }
        else if (effect.includes('neon')) { color = '#ffffff'; bg = '#ffffff'; }
        else if (effect.includes('gold')) { color = '#FFD700'; bg = '#B8860B'; }
        else if (effect.includes('chrome')) { color = '#E0E0E0'; bg = '#757575'; }
        else if (effect.includes('fire')) { color = '#FF4500'; bg = '#FF0000'; }
        else if (effect.includes('glass')) { color = '#ffffff'; bg = 'rgba(255,255,255,0.1)'; }
        else if (effect === 'karaoke') { color = '#fb923c'; bg = '#fb923c'; }
    }
    return { color, bg };
}

function getEffectiveBackgroundStops(config: RenderConfig): {
    stops: RGB[];
    isDynamicMedia: boolean;
} {
    const src = config.backgroundSource || 'custom';
    const realColor = Boolean(config.useRealColorMedia);
    const hasBottomOverlay = Boolean(config.enableGradientOverlay);
    const overlayExtraDim =
        hasBottomOverlay && config.contentPosition === 'bottom'
            ? 0.55
            : hasBottomOverlay && config.contentPosition === 'center'
                ? 0.22
                : 0;

    if (src === 'color') {
        const base = parseCssColorToRgb(config.backgroundColor) || { r: 0, g: 0, b: 0 };
        const dimmed = realColor ? base : darkenRgb(base, 0.2);
        const effective = overlayExtraDim > 0 ? darkenRgb(dimmed, overlayExtraDim) : dimmed;
        return { stops: [effective], isDynamicMedia: false };
    }

    if (src === 'smart-gradient') {
        const base = parseCssColorToRgb(config.backgroundColor) || { r: 49, g: 46, b: 129 };
        const mid = { r: Math.floor(base.r * 0.6), g: Math.floor(base.g * 0.6), b: Math.floor(base.b * 0.6) };
        const end = { r: 0, g: 0, b: 0 };
        const rawStops = [base, mid, end];
        const stops = rawStops.map(s => {
            const d = realColor ? s : darkenRgb(s, 0.5);
            return overlayExtraDim > 0 ? darkenRgb(d, overlayExtraDim) : d;
        });
        return { stops, isDynamicMedia: false };
    }

    if (src === 'gradient') {
        // Semi-transparent stops are composited over the black canvas base
        const parsed = extractColorStopsFromGradient(config.backgroundGradient)
            .map(c => blendOver(c, { r: 0, g: 0, b: 0 }));
        const rawStops = parsed.length > 0
            ? parsed
            : [{ r: 49, g: 46, b: 129 }, { r: 88, g: 28, b: 135 }, { r: 0, g: 0, b: 0 }];
        const stops = rawStops.map(s => {
            const d = realColor ? s : darkenRgb(s, 0.2);
            return overlayExtraDim > 0 ? darkenRgb(d, overlayExtraDim) : d;
        });
        return { stops, isDynamicMedia: false };
    }

    if (src === 'threejs') {
        const bg = parseCssColorToRgb(config.threejsBgColor) || { r: 0, g: 0, b: 0 };
        const theme = parseCssColorToRgb(config.threejsColor) || { r: 168, g: 85, b: 247 };
        const blended = {
            r: Math.round(bg.r * 0.75 + theme.r * 0.25),
            g: Math.round(bg.g * 0.75 + theme.g * 0.25),
            b: Math.round(bg.b * 0.75 + theme.b * 0.25),
        };
        const stops = [bg, blended].map(s => {
            const d = realColor ? s : darkenRgb(s, 0.3);
            return overlayExtraDim > 0 ? darkenRgb(d, overlayExtraDim) : d;
        });
        return { stops, isDynamicMedia: false };
    }

    // Dynamic media sources: custom cover, timeline, uploaded image/video
    // Model dark, mid-tone, and bright regions of typical cover/media imagery
    const sampleMedia: RGB[] = [
        { r: 28, g: 28, b: 34 },
        { r: 115, g: 115, b: 125 },
        { r: 205, g: 205, b: 212 },
    ];
    const dimFactor = realColor ? 0 : 0.5;
    const stops = sampleMedia.map(s => {
        const d = darkenRgb(s, dimFactor);
        return overlayExtraDim > 0 ? darkenRgb(d, overlayExtraDim) : d;
    });
    return { stops, isDynamicMedia: true };
}

function resolveGridZone(
    pos?: RenderConfig['infoPosition'],
): string {
    return pos || 'top-left';
}

function resolveLyricPrimaryZones(config: RenderConfig): string[] {
    const v = config.contentPosition || 'center';
    const h = config.textAlign || 'center';
    const vMap = v === 'top' ? 'top' : v === 'bottom' ? 'bottom' : 'middle';
    const hMap = h === 'left' ? 'left' : h === 'right' ? 'right' : 'center';

    if (vMap === 'middle') {
        const main = `${hMap}-middle`;
        if (config.lyricDisplayMode === 'all') {
            return [main, 'center-middle', 'top-center', 'bottom-center'];
        }
        return [main];
    }
    return [`${vMap}-${hMap}`, `${vMap}-center`];
}

function scoreToGrade(score: number): { grade: AestheticGrade; verdict: string } {
    if (score >= 88) return { grade: 'S', verdict: 'Masterpiece' };
    if (score >= 76) return { grade: 'A', verdict: 'Harmonious' };
    if (score >= 62) return { grade: 'B', verdict: 'Balanced' };
    if (score >= 48) return { grade: 'C', verdict: 'Experimental' };
    return { grade: 'D', verdict: 'Clashing' };
}

/**
 * Evaluates a RenderConfig across Contrast & Readability, Color Harmony,
 * Typography & Hierarchy, and Layout & Motion Balance.
 */
export function analyzeAestheticScore(
    rawConfig: RenderConfig,
    preset: VideoPreset = 'custom',
): AestheticAnalysis {
    const presetOverrides = preset !== 'custom' ? (PRESET_DEFINITIONS[preset] || {}) : {};
    const config: RenderConfig = { ...rawConfig, ...presetOverrides };

    const insights: AestheticInsight[] = [];

    // =========================================================================
    // 1. CONTRAST & READABILITY (30%)
    // =========================================================================
    const { stops: bgStops, isDynamicMedia } = getEffectiveBackgroundStops(config);
    // karaoke-smooth-white forces white base text in the renderer
    const fontRgb =
        config.highlightEffect === 'karaoke-smooth-white'
            ? { r: 255, g: 255, b: 255 }
            : parseCssColorToRgb(config.fontColor) || { r: 255, g: 255, b: 255 };
    const renderedHl = resolveRenderedHighlightColors(config);
    const highlightRgb = parseCssColorToRgb(renderedHl.color) || { r: 251, g: 146, b: 60 };
    const highlightBgRgba = parseCssColorToRgba(renderedHl.bg) || { ...highlightRgb, a: 1 };

    const ratios = bgStops.map(bg => getContrastRatio(fontRgb, bg));
    const minRatio = Math.min(...ratios);
    const avgRatio = ratios.reduce((acc, r) => acc + r, 0) / ratios.length;
    // Weighted effective contrast (leans toward worst-case stop so gradient/media hotspots are caught)
    const effectiveContrast = Number((minRatio * 0.6 + avgRatio * 0.4).toFixed(2));

    let contrastScore = 100;
    if (effectiveContrast >= 7.0) {
        contrastScore = 96 + Math.min(4, (effectiveContrast - 7) / 3.5);
    } else if (effectiveContrast >= 4.5) {
        contrastScore = 80 + ((effectiveContrast - 4.5) / 2.5) * 16;
    } else if (effectiveContrast >= 3.0) {
        contrastScore = 56 + ((effectiveContrast - 3.0) / 1.5) * 24;
    } else {
        contrastScore = Math.max(12, ((effectiveContrast - 1.0) / 2.0) * 56);
    }

    const textEffect = config.textEffect === 'preset' ? 'shadow' : (config.textEffect || 'none');
    const protectiveEffects = new Set(['shadow', 'outline', 'glow', 'neon', '3d', 'glass', 'comic']);
    const lowLegibilityEffects = new Set(['emboss', 'vhs', 'glitch-text', 'hologram']);

    if (protectiveEffects.has(textEffect)) {
        contrastScore += isDynamicMedia || effectiveContrast < 5.5 ? 7 : 3;
    } else if (isDynamicMedia && textEffect === 'none' && (config.backgroundBlurStrength ?? 0) < 6 && !config.enableGradientOverlay) {
        contrastScore -= 12;
        insights.push({
            type: 'warning',
            category: 'contrast',
            message: 'Media background has no text shadow/outline, blur, or gradient overlay.',
        });
    }

    if (lowLegibilityEffects.has(textEffect)) {
        contrastScore -= 9;
    }

    if (isDynamicMedia && (config.backgroundBlurStrength ?? 0) >= 8 && (config.backgroundBlurStrength ?? 0) <= 28) {
        contrastScore += 4;
    }

    // Highlight legibility & separation
    const hlEffect = config.highlightEffect || 'karaoke';
    // Canvas renderer draws #000000 text inside pill/box/rounded/fill shapes.
    // ('background' is NOT one of them: it keeps colored text over a translucent tint.)
    const isShapeFillKaraoke =
        hlEffect.includes('pill') ||
        hlEffect.includes('box') ||
        hlEffect.includes('rounded') ||
        hlEffect.includes('fill');

    if (hlEffect !== 'none') {
        if (isShapeFillKaraoke) {
            // Composite (possibly translucent) highlight box over each background stop
            const blackOnBox = Math.min(
                ...bgStops.map(bg => getContrastRatio({ r: 0, g: 0, b: 0 }, blendOver(highlightBgRgba, bg))),
            );
            if (blackOnBox < 4.5) {
                contrastScore -= 14;
                insights.push({
                    type: 'warning',
                    category: 'contrast',
                    message: `Dark highlight box (${renderedHl.bg}) makes black active text hard to read.`,
                });
            }
        } else if (
            !hlEffect.includes('rainbow') &&
            !hlEffect.includes('gold') &&
            !hlEffect.includes('chrome') &&
            !hlEffect.includes('fire') &&
            !hlEffect.includes('cyberpunk') &&
            !hlEffect.includes('neon-multi')
        ) {
            const hlContrast = Math.min(...bgStops.map(bg => getContrastRatio(highlightRgb, bg)));
            if (hlContrast < 3.0) {
                contrastScore -= 12;
                insights.push({
                    type: 'warning',
                    category: 'contrast',
                    message: `Highlight color has low contrast (${hlContrast.toFixed(1)}:1) against the background.`,
                });
            }
            const fontToHlRatio = getContrastRatio(fontRgb, highlightRgb);
            const fontHsl = rgbToHsl(fontRgb);
            const hlHsl = rgbToHsl(highlightRgb);
            const colorDiff =
                hueDistance(fontHsl.h, hlHsl.h) * Math.max(fontHsl.s, hlHsl.s) +
                Math.abs(fontHsl.s - hlHsl.s) * 90 +
                Math.abs(fontHsl.l - hlHsl.l) * 100;

            if (fontToHlRatio < 1.25 && colorDiff < 25 && !hlEffect.includes('scale') && !hlEffect.includes('bounce')) {
                contrastScore -= 8;
                insights.push({
                    type: 'tip',
                    category: 'contrast',
                    message: 'Active highlight color is nearly identical to base lyric color.',
                });
            }
        }
    }

    if (config.textDecoration === 'line-through') {
        contrastScore -= 16;
        insights.push({
            type: 'warning',
            category: 'contrast',
            message: 'Strikethrough text decoration reduces lyric readability.',
        });
    }
    if (config.textCase === 'invert') {
        contrastScore -= 14;
        insights.push({
            type: 'warning',
            category: 'contrast',
            message: 'Inverted letter casing ("iNVERT") disrupts reading flow.',
        });
    }

    contrastScore = Math.round(clamp(contrastScore, 0, 100));

    if (effectiveContrast >= 7.0 && contrastScore >= 85) {
        insights.push({
            type: 'positive',
            category: 'contrast',
            message: `Crisp AAA lyric contrast (${effectiveContrast.toFixed(1)}:1).`,
        });
    } else if (effectiveContrast < 3.5) {
        insights.push({
            type: 'warning',
            category: 'contrast',
            message: `Low lyric contrast (${effectiveContrast.toFixed(1)}:1 — aim for 4.5:1+).`,
        });
    }

    const contrastSummary =
        effectiveContrast >= 7.0
            ? `AAA ${effectiveContrast.toFixed(1)}:1`
            : effectiveContrast >= 4.5
                ? `AA ${effectiveContrast.toFixed(1)}:1`
                : `Low ${effectiveContrast.toFixed(1)}:1`;

    // =========================================================================
    // 2. COLOR HARMONY (25%)
    // =========================================================================
    const paletteColors: RGB[] = [];
    if (!isDynamicMedia) {
        if (config.backgroundSource === 'gradient') {
            paletteColors.push(...extractColorsFromGradient(config.backgroundGradient));
        } else if (config.backgroundSource === 'color' || config.backgroundSource === 'smart-gradient') {
            const c = parseCssColorToRgb(config.backgroundColor);
            if (c) paletteColors.push(c);
        } else if (config.backgroundSource === 'threejs') {
            const c1 = parseCssColorToRgb(config.threejsColor);
            const c2 = parseCssColorToRgb(config.threejsBgColor);
            if (c1) paletteColors.push(c1);
            if (c2) paletteColors.push(c2);
        }
    }

    paletteColors.push(fontRgb);
    if (hlEffect !== 'none') paletteColors.push(highlightRgb);

    if (config.showTitle || config.showArtist) {
        const infoRgb = parseCssColorToRgb(config.infoFontColor);
        if (infoRgb) paletteColors.push(infoRgb);
    }
    if (config.showChannelInfo) {
        const chRgb = parseCssColorToRgb(config.channelInfoFontColor);
        if (chRgb) paletteColors.push(chRgb);
    }
    if (config.showFloatingNotes) {
        const fnText = parseCssColorToRgb(config.floatingNotesFontColor);
        if (fnText) paletteColors.push(fnText);
        if (config.floatingNotesShape !== 'none') {
            const fnFill = parseCssColorToRgb(config.floatingNotesFillColor);
            if (fnFill) paletteColors.push(fnFill);
        }
    }
    if (config.showVisualization && (config.visualizationColorMode === 'custom' || config.visualizationColorMode === 'gradient')) {
        const v1 = parseCssColorToRgb(config.visualizationColor1);
        const v2 = parseCssColorToRgb(config.visualizationColor2);
        if (v1) paletteColors.push(v1);
        if (v2) paletteColors.push(v2);
    }

    const hslPalette = paletteColors.map(rgbToHsl);
    // Chromatic colors (exclude near-white, near-black, and neutral grays)
    const chromatic = hslPalette.filter(c => c.s >= 0.22 && c.l >= 0.1 && c.l <= 0.9);

    // Cluster chromatic hues within 24 degrees so near-identical hues count as 1 hue family
    const hueClusters: number[] = [];
    for (const c of chromatic) {
        const match = hueClusters.some(existingHue => hueDistance(existingHue, c.h) <= 24);
        if (!match) hueClusters.push(c.h);
    }

    let harmonyScore = 86;
    let harmonyType = 'Clean Neutral';

    if (hueClusters.length === 0) {
        harmonyType = 'Monochrome';
        harmonyScore = 88;
    } else if (hueClusters.length === 1) {
        harmonyType = 'Neutral + Accent';
        harmonyScore = 94;
    } else if (hueClusters.length === 2) {
        const d = hueDistance(hueClusters[0], hueClusters[1]);
        if (d <= 48) {
            harmonyType = 'Analogous';
            harmonyScore = 93;
        } else if (d >= 150) {
            harmonyType = 'Complementary';
            harmonyScore = 92;
        } else if (d >= 110 && d < 150) {
            harmonyType = 'Triadic / Split';
            harmonyScore = 87;
        } else {
            harmonyType = 'Dual Accent';
            harmonyScore = 76;
        }
    } else if (hueClusters.length === 3) {
        const d01 = hueDistance(hueClusters[0], hueClusters[1]);
        const d12 = hueDistance(hueClusters[1], hueClusters[2]);
        const d02 = hueDistance(hueClusters[0], hueClusters[2]);
        const sorted = [d01, d12, d02].sort((a, b) => a - b);

        if (sorted[2] <= 75) {
            harmonyType = 'Analogous Triad';
            harmonyScore = 90;
        } else if (sorted[0] <= 45 && sorted[1] >= 125) {
            harmonyType = 'Split-Complementary';
            harmonyScore = 89;
        } else if (sorted[0] >= 95 && sorted[1] >= 100) {
            harmonyType = 'Triadic';
            harmonyScore = 84;
        } else {
            harmonyType = 'Multi-Tone';
            harmonyScore = 68;
        }
    } else {
        harmonyType = `${hueClusters.length}-Hue Mix`;
        harmonyScore = Math.max(38, 74 - (hueClusters.length - 3) * 12);
        insights.push({
            type: 'warning',
            category: 'harmony',
            message: `${hueClusters.length} competing accent hues create palette clutter.`,
        });
    }

    // Base lyric color check: overly saturated neon base text fatigues the eyes compared to crisp light/pastel tint
    const fontHsl = rgbToHsl(fontRgb);
    if (fontHsl.s > 0.65 && fontHsl.l > 0.25 && fontHsl.l < 0.78) {
        harmonyScore -= 10;
        insights.push({
            type: 'tip',
            category: 'harmony',
            message: 'Neutral or lightly tinted base lyric text lets the active highlight pop more cleanly.',
        });
    } else if (fontHsl.s <= 0.28 && fontHsl.l >= 0.85) {
        harmonyScore += 4;
    }

    // Gradient stop smoothness check
    if (config.backgroundSource === 'gradient') {
        const gradStops = extractColorsFromGradient(config.backgroundGradient).map(rgbToHsl);
        if (gradStops.length >= 3) {
            const first = gradStops[0];
            const mid = gradStops[1];
            const last = gradStops[gradStops.length - 1];
            // Muddy mid-transition: 3 highly saturated stops jumping across opposite sides of color wheel
            if (first.s > 0.55 && mid.s > 0.55 && last.s > 0.55) {
                const jump1 = hueDistance(first.h, mid.h);
                const jump2 = hueDistance(mid.h, last.h);
                if (jump1 > 115 && jump2 > 115) {
                    harmonyScore -= 12;
                    insights.push({
                        type: 'warning',
                        category: 'harmony',
                        message: 'Gradient jumps across opposite saturated hues, creating muddy mid-tones.',
                    });
                }
            }
        }
    }

    // Metadata color consistency bonus
    const infoVisible = Boolean(config.showTitle || config.showArtist);
    if (infoVisible && config.infoFontColor) {
        const infoHsl = rgbToHsl(parseCssColorToRgb(config.infoFontColor) || fontRgb);
        if (infoHsl.s > 0.6 && hueDistance(infoHsl.h, rgbToHsl(highlightRgb).h) > 45 && hueDistance(infoHsl.h, fontHsl.h) > 45) {
            harmonyScore -= 6;
        }
    }

    harmonyScore = Math.round(clamp(harmonyScore, 0, 100));
    if (harmonyScore >= 88) {
        insights.push({
            type: 'positive',
            category: 'harmony',
            message: `Cohesive ${harmonyType.toLowerCase()} color palette.`,
        });
    }

    // =========================================================================
    // 3. TYPOGRAPHY & HIERARCHY (20%)
    // =========================================================================
    let typoScore = 92;
    const lyricFont = classifyFont(config.fontFamily);
    const activeFonts: { slot: string; primary: string; archetype: FontArchetype }[] = [
        { slot: 'lyrics', ...lyricFont },
    ];

    if (infoVisible) {
        activeFonts.push({ slot: 'info', ...classifyFont(config.infoFontFamily || config.fontFamily) });
    }
    if (config.showChannelInfo) {
        activeFonts.push({ slot: 'channel', ...classifyFont(config.channelInfoFontFamily || config.fontFamily) });
    }
    if (config.showFloatingNotes && config.floatingNotesLayout !== 'media-only') {
        activeFonts.push({ slot: 'notes', ...classifyFont(config.floatingNotesFontFamily || config.fontFamily) });
    }

    const uniqueFamilies = new Set(activeFonts.map(f => f.primary.toLowerCase()));
    const expressiveArchetypes = new Set<FontArchetype>(['script', 'decorative', 'playful']);
    const expressiveFamilies = new Set(
        activeFonts.filter(f => expressiveArchetypes.has(f.archetype)).map(f => f.primary.toLowerCase()),
    );

    if (uniqueFamilies.size > 2) {
        typoScore -= (uniqueFamilies.size - 2) * 10;
        insights.push({
            type: 'warning',
            category: 'typography',
            message: `${uniqueFamilies.size} different font families active — 1 or 2 creates stronger hierarchy.`,
        });
    }

    if (expressiveFamilies.size >= 2) {
        typoScore -= 14;
        insights.push({
            type: 'warning',
            category: 'typography',
            message: 'Multiple decorative/script fonts compete for attention; pair expressive lyrics with clean sans.',
        });
    }

    // ALL CAPS on script/calligraphy fonts is notoriously illegible
    if (lyricFont.archetype === 'script' && config.textCase === 'upper') {
        typoScore -= 18;
        insights.push({
            type: 'warning',
            category: 'typography',
            message: `Uppercase ("ALL CAPS") on script font "${lyricFont.primary}" hurts legibility.`,
        });
    }

    // Synthetic italic on single-weight display/pixel/blackletter fonts
    if (config.fontStyle === 'italic' && singleWeightFonts.includes(lyricFont.primary) && lyricFont.archetype !== 'script') {
        typoScore -= 6;
    }

    // Scale & vertical rhythm vs display mode
    const scale = config.fontSizeScale ?? 1.0;
    const secScale = config.secondaryFontSizeScale ?? 1.0;
    const lineHeight = config.lyricLineHeight ?? 1.3;
    const lineSpacing = config.lyricLineSpacing ?? 1.0;
    const displayMode = config.lyricDisplayMode || 'all';
    const isMultiLineMode = ['all', 'previous-next', 'next-only'].includes(displayMode) || displayMode.startsWith('static-');

    if (isMultiLineMode) {
        if (scale > 1.55) {
            typoScore -= Math.min(16, Math.round((scale - 1.55) * 28));
            insights.push({
                type: 'warning',
                category: 'typography',
                message: `Large font scale (${scale.toFixed(2)}x) in multi-line "${displayMode}" mode risks wrapping/crowding.`,
            });
        } else if (scale < 0.7) {
            typoScore -= 10;
        }

        if (secScale > scale * 1.08) {
            typoScore -= 12;
            insights.push({
                type: 'warning',
                category: 'typography',
                message: 'Secondary lyric lines are scaled larger than the active lyric line.',
            });
        } else if (secScale >= scale * 0.65 && secScale <= scale * 1.0) {
            typoScore += 4;
        }

        if (lineSpacing < 0.75 || lineHeight < 1.12) {
            typoScore -= 12;
            insights.push({
                type: 'warning',
                category: 'typography',
                message: 'Tight line height/spacing causes multi-line lyrics to feel cramped.',
            });
        } else if (lineSpacing > 1.85 || lineHeight > 1.85) {
            typoScore -= 7;
        }
    } else {
        // Single line / word-only mode
        if (scale < 0.85) {
            typoScore -= 10;
            insights.push({
                type: 'tip',
                category: 'typography',
                message: `Single-line mode ("${displayMode}") looks stronger with a larger font scale (1.0x–1.6x).`,
            });
        } else if (scale >= 1.0 && scale <= 1.75) {
            typoScore += 4;
        }
    }

    if (config.textDecoration === 'underline') {
        typoScore -= 5;
    }

    typoScore = Math.round(clamp(typoScore, 0, 100));
    const typoSummary =
        uniqueFamilies.size === 1
            ? `Unified ${lyricFont.archetype}`
            : uniqueFamilies.size === 2
                ? `Paired (${lyricFont.archetype})`
                : `${uniqueFamilies.size} fonts mixed`;

    if (typoScore >= 88) {
        insights.push({
            type: 'positive',
            category: 'typography',
            message: `Balanced typography (${lyricFont.primary}, ${scale.toFixed(1)}x scale).`,
        });
    }

    // =========================================================================
    // 4. LAYOUT & MOTION BALANCE (25%)
    // =========================================================================
    let balanceScore = 94;

    // Spatial collision detection across 3x3 zones
    const occupiedZones = new Map<string, string[]>();
    const registerZone = (zone: string, label: string) => {
        const list = occupiedZones.get(zone) || [];
        list.push(label);
        occupiedZones.set(zone, list);
    };

    if (infoVisible || config.showCover) {
        registerZone(resolveGridZone(config.infoPosition), 'Song Info');
    }
    if (config.showChannelInfo) {
        registerZone(resolveGridZone(config.channelInfoPosition || 'bottom-right'), 'Channel Info');
    }
    if (config.showFloatingNotes) {
        registerZone(resolveGridZone(config.floatingNotesPosition || 'bottom-left'), 'Floating Notes');
    }

    const lyricZones = config.showLyrics !== false ? resolveLyricPrimaryZones(config) : [];
    const primaryLyricZone = lyricZones[0];
    const secondaryLyricZones = new Set(lyricZones.slice(1).filter(z => z !== primaryLyricZone));

    let hasOverlap = false;
    occupiedZones.forEach((items, zone) => {
        if (items.length > 1) {
            hasOverlap = true;
            balanceScore -= (items.length - 1) * 18;
            insights.push({
                type: 'warning',
                category: 'balance',
                message: `${items.join(' & ')} overlap at ${zone}.`,
            });
        }
        if (primaryLyricZone && zone === primaryLyricZone) {
            hasOverlap = true;
            balanceScore -= 16;
            insights.push({
                type: 'warning',
                category: 'balance',
                message: `${items.join(', ')} overlaps primary lyric position (${zone}).`,
            });
        } else if (zone === 'center-middle' && config.showLyrics !== false) {
            hasOverlap = true;
            balanceScore -= 14;
            insights.push({
                type: 'warning',
                category: 'balance',
                message: `${items.join(', ')} placed at center-middle competes with lyrics.`,
            });
        } else if (secondaryLyricZones.has(zone)) {
            // Secondary lyric area (wrapped/adjacent lines) was computed but never checked before
            hasOverlap = true;
            balanceScore -= 8;
            insights.push({
                type: 'tip',
                category: 'balance',
                message: `${items.join(', ')} sits near the lyric area (${zone}); long lines may collide.`,
            });
        }
    });

    // Oversized corner metadata/watermarks steal focus from lyrics
    if ((infoVisible || config.showCover) && (config.infoSizeScale ?? 1.0) > 1.45) {
        balanceScore -= 7;
    }
    if (config.showChannelInfo && (config.channelInfoSizeScale ?? 1.0) > 1.35) {
        balanceScore -= 8;
        insights.push({
            type: 'tip',
            category: 'balance',
            message: 'Large channel watermark (>1.35x) distracts from main lyric focus.',
        });
    }

    // Motion & Visual FX intensity budget (0 = calm, ~10+ = chaotic overload)
    let fxLoad = 0;
    const heavyTextFx = new Set(['vhs', 'cyberpunk', 'glitch-text', 'fire', 'rainbow', 'neon-multi', 'comic']);
    const mediumTextFx = new Set(['neon', '3d', 'chrome', 'gold', 'retro', 'hologram', 'mirror', 'frozen']);
    if (heavyTextFx.has(textEffect)) fxLoad += 2.5;
    else if (mediumTextFx.has(textEffect)) fxLoad += 1.5;
    else if (textEffect !== 'none') fxLoad += 0.5;

    const heavyAnim = new Set(['shake', 'wobble', 'jello', 'rubberband', 'flash', 'tada', 'spin', 'glitch']);
    const mediumAnim = new Set(['bounce', 'wave', 'heartbeat', 'swing', 'rotate', 'typewriter']);
    const anim = config.textAnimation || 'none';
    if (heavyAnim.has(anim)) fxLoad += 2.8;
    else if (mediumAnim.has(anim)) fxLoad += 1.5;
    else if (anim !== 'none') fxLoad += 0.6;

    const heavyTrans = new Set(['shatter', 'spiral', 'lightspeed', 'roll', 'elastic', 'scale-rotate', 'flip']);
    const trans = config.transitionEffect || 'none';
    if (heavyTrans.has(trans)) fxLoad += 2.0;
    else if (trans !== 'none' && trans !== 'fade') fxLoad += 0.8;

    const heavyHl = ['shatter', 'spin', 'glitch', 'vhs', 'cyberpunk', 'fire', 'rainbow', 'flash', 'tada', 'jello', 'shake', 'lightspeed', 'spiral'];
    if (heavyHl.some(k => hlEffect.includes(k))) fxLoad += 2.5;
    else if (hlEffect !== 'none' && !['karaoke', 'karaoke-smooth', 'karaoke-smooth-white', 'color', 'karaoke-soft-glow'].includes(hlEffect)) {
        fxLoad += 1.0;
    }

    if (config.showVisualization) {
        const vizOpacity = config.visualizationOpacity ?? 0.6;
        const vizPos = config.visualizationPosition || 'bottom';
        const vizCenterClash =
            (vizPos === 'full' || vizPos === 'center') && config.contentPosition === 'center';
        fxLoad += vizOpacity * (vizCenterClash ? 3.2 : 1.6);

        if (vizCenterClash && vizOpacity > 0.55) {
            balanceScore -= 12;
            insights.push({
                type: 'warning',
                category: 'balance',
                message: `High-opacity ${vizPos} audio visualizer (${Math.round(vizOpacity * 100)}%) competes with centered lyrics.`,
            });
        }
    }

    if (fxLoad > 6.5) {
        const overloadPenalty = Math.min(28, Math.round((fxLoad - 6.5) * 6.5));
        balanceScore -= overloadPenalty;
        insights.push({
            type: 'warning',
            category: 'balance',
            message: 'Stacked intense animations, transitions, and text FX cause visual overload.',
        });
    } else if (fxLoad >= 1.0 && fxLoad <= 4.5 && !hasOverlap) {
        balanceScore += 4;
        insights.push({
            type: 'positive',
            category: 'balance',
            message: 'Clean spatial layout with well-restrained motion & effects.',
        });
    }

    // Extreme edge margins clipping risk
    if (
        (config.contentPosition === 'top' && ((config.marginTopScale ?? 1) < 0.45 || (config.marginTopScale ?? 1) > 2.3)) ||
        (config.contentPosition === 'bottom' && ((config.marginBottomScale ?? 1) < 0.45 || (config.marginBottomScale ?? 1) > 2.3))
    ) {
        balanceScore -= 8;
    }

    balanceScore = Math.round(clamp(balanceScore, 0, 100));
    const balanceSummary = hasOverlap
        ? 'Zone overlap'
        : fxLoad > 6.5
            ? 'High FX load'
            : fxLoad <= 4.5
                ? 'Clean & focused'
                : 'Dynamic FX';

    // =========================================================================
    // OVERALL WEIGHTED SCORE & INSIGHT PRIORITIZATION
    // =========================================================================
    const overall = Math.round(
        clamp(
            contrastScore * 0.30 +
            harmonyScore * 0.25 +
            typoScore * 0.20 +
            balanceScore * 0.25,
            0,
            100,
        ),
    );

    const { grade, verdict } = scoreToGrade(overall);

    // Sort insights: warnings first, then tips, then positives (cap at 5 concise items)
    const priorityOrder: Record<AestheticInsight['type'], number> = {
        warning: 0,
        tip: 1,
        positive: 2,
    };
    const sortedInsights = [...insights]
        .sort((a, b) => priorityOrder[a.type] - priorityOrder[b.type])
        .slice(0, 5);

    return {
        overall,
        grade,
        verdict,
        contrastRatio: effectiveContrast,
        harmonyType,
        categories: {
            contrast: {
                key: 'contrast',
                label: 'Contrast',
                score: contrastScore,
                summary: contrastSummary,
            },
            harmony: {
                key: 'harmony',
                label: 'Harmony',
                score: harmonyScore,
                summary: harmonyType,
            },
            typography: {
                key: 'typography',
                label: 'Typography',
                score: typoScore,
                summary: typoSummary,
            },
            balance: {
                key: 'balance',
                label: 'Balance',
                score: balanceScore,
                summary: balanceSummary,
            },
        },
        insights: sortedInsights,
    };
}
