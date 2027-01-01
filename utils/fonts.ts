import type { AudioMetadata, LyricLine, RenderConfig, VideoPreset } from '../types';
import { hasArabicChars, hasHebrewChars } from './rtl';

export const fontGroups = [
    {
        label: "Modern & Clean",
        options: [
            { label: "System Sans Serif", value: "ui-sans-serif, system-ui, sans-serif" },
            { label: "Space Grotesk", value: "'Space Grotesk', sans-serif" },
            { label: "Inter", value: "'Inter', sans-serif" },
            { label: "Roboto", value: "'Roboto', sans-serif" },
            { label: "Poppins", value: "'Poppins', sans-serif" },
            { label: "Montserrat", value: "'Montserrat', sans-serif" },
            { label: "Open Sans", value: "'Open Sans', sans-serif" },
            { label: "Lato", value: "'Lato', sans-serif" },
            { label: "Raleway", value: "'Raleway', sans-serif" },
            { label: "Outfit", value: "'Outfit', sans-serif" },
            { label: "Nunito", value: "'Nunito', sans-serif" },
            { label: "DM Sans", value: "'DM Sans', sans-serif" }
        ]
    },
    {
        label: "Classic & Elegant",
        options: [
            { label: "System Serif", value: "ui-serif, Georgia, serif" },
            { label: "Playfair Display", value: "'Playfair Display', serif" },
            { label: "Merriweather", value: "'Merriweather', serif" },
            { label: "Lora", value: "'Lora', serif" },
            { label: "Crimson Text", value: "'Crimson Text', serif" },
            { label: "EB Garamond", value: "'EB Garamond', serif" },
            { label: "Libre Baskerville", value: "'Libre Baskerville', serif" },
            { label: "Instrument Serif", value: "'Instrument Serif', serif" },
            { label: "Fraunces", value: "'Fraunces', serif" },
            { label: "Gelasio", value: "'Gelasio', serif" },
            { label: "Tinos", value: "'Tinos', serif" }
        ]
    },
    {
        label: "Display & Bold",
        options: [
            { label: "Bebas Neue", value: "'Bebas Neue', sans-serif" },
            { label: "Anton", value: "'Anton', sans-serif" },
            { label: "Oswald", value: "'Oswald', sans-serif" },
            { label: "Archivo Black", value: "'Archivo Black', sans-serif" },
            { label: "Staatliches", value: "'Staatliches', cursive" },
            { label: "Righteous", value: "'Righteous', cursive" },
            { label: "Bungee", value: "'Bungee', cursive" },
            { label: "Syne", value: "'Syne', sans-serif" },
            { label: "Big Shoulders Display", value: "'Big Shoulders Display', sans-serif" },
            { label: "Unbounded", value: "'Unbounded', sans-serif" }
        ]
    },
    {
        label: "Handwritten & Script",
        options: [
            { label: "Dancing Script", value: "'Dancing Script', cursive" },
            { label: "Pacifico", value: "'Pacifico', cursive" },
            { label: "Great Vibes", value: "'Great Vibes', cursive" },
            { label: "Satisfy", value: "'Satisfy', cursive" },
            { label: "Shadows Into Light", value: "'Shadows Into Light', cursive" },
            { label: "Caveat", value: "'Caveat', cursive" },
            { label: "Indie Flower", value: "'Indie Flower', cursive" },
            { label: "Kalam", value: "'Kalam', cursive" },
            { label: "Sacramento", value: "'Sacramento', cursive" }
        ]
    },
    {
        label: "Fun & Playful",
        options: [
            { label: "Fredoka", value: "'Fredoka', sans-serif" },
            { label: "Fredoka One", value: "'Fredoka One', cursive" },
            { label: "Bagel Fat One", value: "'Bagel Fat One', cursive" },
            { label: "Bangers", value: "'Bangers', cursive" },
            { label: "Luckiest Guy", value: "'Luckiest Guy', cursive" },
            { label: "Chewy", value: "'Chewy', cursive" },
            { label: "Bubblegum Sans", value: "'Bubblegum Sans', cursive" },
            { label: "Cherry Cream Soda", value: "'Cherry Cream Soda', cursive" },
            { label: "Patrick Hand", value: "'Patrick Hand', cursive" }
        ]
    },
    {
        label: "Tech & Futuristic",
        options: [
            { label: "System Monospace", value: "ui-monospace, monospace" },
            { label: "Orbitron", value: "'Orbitron', sans-serif" },
            { label: "Audiowide", value: "'Audiowide', cursive" },
            { label: "Share Tech Mono", value: "'Share Tech Mono', monospace" },
            { label: "VT323", value: "'VT323', monospace" },
            { label: "Press Start 2P", value: "'Press Start 2P', cursive" },
            { label: "Fira Code", value: "'Fira Code', monospace" },
            { label: "JetBrains Mono", value: "'JetBrains Mono', monospace" },
            { label: "DM Mono", value: "'DM Mono', monospace" },
            { label: "IBM Plex Mono", value: "'IBM Plex Mono', monospace" },
            { label: "Courier Prime", value: "'Courier Prime', monospace" }
        ]
    },
    {
        label: "Decorative & Themed",
        options: [
            { label: "Metal Mania", value: "'Metal Mania', cursive" },
            { label: "UnifrakturMaguntia", value: "'UnifrakturMaguntia', cursive" },
            { label: "Cinzel", value: "'Cinzel', serif" },
            { label: "Creepster", value: "'Creepster', cursive" },
            { label: "Pirata One", value: "'Pirata One', cursive" },
            { label: "Rubik Moonrocks", value: "'Rubik Moonrocks', cursive" },
            { label: "Nabla", value: "'Nabla', cursive" }
        ]
    },
    {
        label: "International & Multilingual",
        options: [
            { label: "Noto Sans SC (Chinese)", value: "'Noto Sans SC', sans-serif" },
            { label: "Noto Sans JP (Japanese)", value: "'Noto Sans JP', sans-serif" },
            { label: "Noto Sans KR (Korean)", value: "'Noto Sans KR', sans-serif" },
            { label: "Noto Sans Arabic (Arabic)", value: "'Noto Sans Arabic', sans-serif" },
            { label: "Noto Sans Devanagari (Hindi)", value: "'Noto Sans Devanagari', sans-serif" }
        ]
    }
];

export const singleWeightFonts = [
    'Metal Mania', 'Bebas Neue', 'Anton', 'Archivo Black', 'Staatliches', 'Righteous', 'Bungee',
    'Pacifico', 'Great Vibes', 'Satisfy', 'Shadows Into Light', 'Indie Flower', 'Sacramento',
    'Fredoka One', 'Bangers', 'Luckiest Guy', 'Chewy', 'Bubblegum Sans', 'Cherry Cream Soda',
    'Patrick Hand', 'Audiowide', 'Share Tech Mono', 'VT323', 'Press Start 2P',
    'UnifrakturMaguntia', 'Creepster', 'Pirata One', 'Rubik Moonrocks', 'Nabla',
    'Bagel Fat One'
];

// Bundled multi-weight families that only have a `normal` axis (no `italic` axis on Google Fonts CSS2)
const NORMAL_ONLY_MULTI_WEIGHT_FONTS = new Set([
    'Space Grotesk',
    'Outfit',
    'Oswald',
    'Dancing Script',
    'Caveat',
    'Kalam',
    'Orbitron',
    'Fira Code',
    'Cinzel',
    'Noto Sans SC',
    'Noto Sans JP',
    'Noto Sans KR',
    'Noto Sans Arabic',
    'Noto Sans Devanagari',
    'Syne',
    'Big Shoulders Display',
    'Unbounded',
    'Fredoka',
    'DM Mono',
    'IBM Plex Mono',
]);

// Discrete static weight overrides for Google Fonts CSS2 strict axis validation
const CUSTOM_CSS2_AXIS_SPEC: Record<string, string> = {
    'Kalam': 'wght@400;700',
    'Lato': 'ital,wght@0,400;0,700;1,400;1,700',
    'Crimson Text': 'ital,wght@0,400;0,600;0,700;1,400;1,700',
    'Poppins': 'ital,wght@0,400;0,500;0,600;0,700;1,400;1,700',
    'Instrument Serif': 'ital@0;1',
    'Syne': 'wght@400;700;800',
    'Big Shoulders Display': 'wght@400;700;800;900',
    'Unbounded': 'wght@400;700;800;900',
    'Fredoka': 'wght@400;500;600;700',
    'DM Mono': 'wght@400;500',
    'DM Sans': 'ital,wght@0,200;0,400;0,500;0,700;0,800;1,400;1,700;1,800',
    'Fraunces': 'ital,wght@0,300;0,400;0,600;0,700;1,300;1,400;1,600;1,700',
    'IBM Plex Mono': 'wght@400;500',
    'Tinos': 'ital,wght@0,400;0,700;1,400;1,700',
    'Courier Prime': 'ital,wght@0,400;0,700;1,400;1,700',
};

const GENERIC_FONT_FAMILIES = new Set([
    'sans-serif',
    'serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-sans-serif',
    'ui-serif',
    'ui-monospace',
    'ui-rounded',
    'math',
    'emoji',
    'fangsong',
    '-apple-system',
    'blinkmacsystemfont',
    'inherit',
    'initial',
    'unset',
    'revert',
    'revert-layer',
    'customfont',
    'channelfont',
    'infofont',
]);

// Built-in Windows / macOS / Linux OS fonts (including emoji & preset fallback stacks).
// Never request these from Google Fonts CDN or report them as missing/unsupported fonts.
const SYSTEM_OS_FONT_FAMILIES = new Set([
    // Serif (classic preset & editorial fallbacks)
    'georgia',
    'cambria',
    'times new roman',
    'times',
    'palatino',
    'palatino linotype',
    'book antiqua',
    'constantia',
    'garamond',
    'baskerville',
    'didot',
    'hoefler text',
    'liberation serif',
    'dejavu serif',
    'ms serif',
    // Sans-serif (system stacks & common OS fonts)
    'arial',
    'arial black',
    'helvetica',
    'helvetica neue',
    'segoe ui',
    'tahoma',
    'verdana',
    'trebuchet ms',
    'calibri',
    'candara',
    'corbel',
    'bahnschrift',
    'century gothic',
    'franklin gothic medium',
    'gill sans',
    'optima',
    'futura',
    'avenir',
    'avenir next',
    'impact',
    'lucida sans',
    'lucida sans unicode',
    'lucida grande',
    'comic sans ms',
    'chalkboard',
    'chalkboard se',
    'american typewriter',
    'san francisco',
    'sf pro',
    'sf pro display',
    'sf pro text',
    'liberation sans',
    'dejavu sans',
    'cantarell',
    'ms sans serif',
    'yu gothic',
    'meiryo',
    'ms gothic',
    'ms pgothic',
    'ms mincho',
    'malgun gothic',
    'microsoft yahei',
    'simsun',
    'simhei',
    'pingfang sc',
    'pingfang tc',
    'hiragino sans',
    'hiragino kaku gothic pro',
    // Monospace (monospace preset & OS code fonts)
    'sfmono-regular',
    'sf mono',
    'menlo',
    'monaco',
    'consolas',
    'liberation mono',
    'courier new',
    'courier',
    'lucida console',
    'andale mono',
    'dejavu sans mono',
    'cascadia code',
    'cascadia mono',
    // Emoji & symbol fonts (bubbleGamePreset & system fallbacks)
    'apple color emoji',
    'segoe ui emoji',
    'segoe ui symbol',
    'noto color emoji',
    'twemoji mozilla',
    'symbol',
    'webdings',
    'wingdings',
]);

export function isSystemOrGenericFontName(fontName: string | null | undefined): boolean {
    if (!fontName) return true;
    const lower = fontName.trim().replace(/['"]/g, '').toLowerCase();
    return !lower || GENERIC_FONT_FAMILIES.has(lower) || SYSTEM_OS_FONT_FAMILIES.has(lower);
}

// Map lowercase font family name -> canonical family name for all 71 local WOFF2 fonts in public/fonts
const LOCAL_BUNDLED_FONTS_MAP: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const group of fontGroups) {
        for (const opt of group.options) {
            const primary = opt.value.split(',')[0].trim().replace(/['"]/g, '');
            if (primary && !isSystemOrGenericFontName(primary)) {
                map.set(primary.toLowerCase(), primary);
            }
        }
    }
    return map;
})();

// Runtime tracking for local font failures & Google Fonts CDN fallback
const cdnFallbackFamilies = new Set<string>();
const cdnLoadPromises = new Map<string, Promise<boolean>>();
const pendingOfflineFallbackFamilies = new Set<string>();
let localStylesheetFailed = false;
let fontFallbackListenersAttached = false;

export function extractPrimaryFontName(fontCssValue: string | null | undefined): string {
    if (!fontCssValue) return '';
    return fontCssValue.split(',')[0].trim().replace(/['"]/g, '');
}

export function resolveLocalBundledFontName(fontCssValue: string | null | undefined): string | null {
    const primary = extractPrimaryFontName(fontCssValue);
    if (!primary) return null;
    return LOCAL_BUNDLED_FONTS_MAP.get(primary.toLowerCase()) ?? null;
}

export function isLocalBundledFont(fontCssValue: string | null | undefined): boolean {
    return resolveLocalBundledFontName(fontCssValue) !== null;
}

export function hasFontFallenBackToCdn(fontCssValue: string | null | undefined): boolean {
    const canonical = resolveLocalBundledFontName(fontCssValue) ?? extractPrimaryFontName(fontCssValue);
    return Boolean(canonical && cdnFallbackFamilies.has(canonical));
}

function normalizeFamilyKey(name: string): string {
    return name.replace(/['"]/g, '').trim().replace(/\s+/g, ' ');
}

function getFamilyLoadSpecs(family: string): Array<{ style: 'normal' | 'italic'; weight: string }> {
    if (singleWeightFonts.includes(family)) {
        return [{ style: 'normal', weight: '400' }];
    }
    if (family === 'Instrument Serif') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'italic', weight: '400' },
        ];
    }
    if (family === 'Syne') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '700' },
            { style: 'normal', weight: '800' },
        ];
    }
    if (family === 'Big Shoulders Display') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '700' },
            { style: 'normal', weight: '900' },
        ];
    }
    if (family === 'Unbounded') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '700' },
            { style: 'normal', weight: '800' },
        ];
    }
    if (family === 'DM Mono' || family === 'IBM Plex Mono') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '500' },
        ];
    }
    if (family === 'DM Sans') {
        return [
            { style: 'normal', weight: '200' },
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '500' },
            { style: 'normal', weight: '700' },
            { style: 'normal', weight: '800' },
            { style: 'italic', weight: '400' },
            { style: 'italic', weight: '700' },
            { style: 'italic', weight: '800' },
        ];
    }
    if (family === 'Fraunces') {
        return [
            { style: 'normal', weight: '300' },
            { style: 'normal', weight: '600' },
            { style: 'italic', weight: '300' },
            { style: 'italic', weight: '400' },
        ];
    }
    if (family === 'Kalam') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '700' },
        ];
    }
    if (NORMAL_ONLY_MULTI_WEIGHT_FONTS.has(family)) {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '500' },
            { style: 'normal', weight: '600' },
            { style: 'normal', weight: '700' },
        ];
    }
    if (family === 'Lato' || family === 'Tinos' || family === 'Courier Prime') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '700' },
            { style: 'italic', weight: '400' },
            { style: 'italic', weight: '700' },
        ];
    }
    if (family === 'Crimson Text') {
        return [
            { style: 'normal', weight: '400' },
            { style: 'normal', weight: '600' },
            { style: 'normal', weight: '700' },
            { style: 'italic', weight: '400' },
            { style: 'italic', weight: '700' },
        ];
    }
    return [
        { style: 'normal', weight: '400' },
        { style: 'normal', weight: '500' },
        { style: 'normal', weight: '600' },
        { style: 'normal', weight: '700' },
        { style: 'italic', weight: '400' },
        { style: 'italic', weight: '700' },
    ];
}

function buildGoogleFontCss2Query(family: string, simpleFallbackOnly = false): string {
    const encodedName = encodeURIComponent(family).replace(/%20/g, '+');
    if (simpleFallbackOnly || singleWeightFonts.includes(family)) {
        return `family=${encodedName}`;
    }
    if (CUSTOM_CSS2_AXIS_SPEC[family]) {
        return `family=${encodedName}:${CUSTOM_CSS2_AXIS_SPEC[family]}`;
    }
    if (NORMAL_ONLY_MULTI_WEIGHT_FONTS.has(family)) {
        return `family=${encodedName}:wght@400;500;600;700`;
    }
    if (LOCAL_BUNDLED_FONTS_MAP.has(family.toLowerCase())) {
        return `family=${encodedName}:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700`;
    }
    // Unbundled custom Google Font: try 400;700 first (caller retries simple `family=...` on 400 error)
    return `family=${encodedName}:wght@400;700`;
}

function ensureGoogleFontsPreconnect(): void {
    if (typeof document === 'undefined') return;
    if (document.getElementById('google-fonts-preconnect')) return;

    const preconnect1 = document.createElement('link');
    preconnect1.id = 'google-fonts-preconnect';
    preconnect1.rel = 'preconnect';
    preconnect1.href = 'https://fonts.googleapis.com';
    document.head.appendChild(preconnect1);

    const preconnect2 = document.createElement('link');
    preconnect2.id = 'google-fonts-gstatic-preconnect';
    preconnect2.rel = 'preconnect';
    preconnect2.href = 'https://fonts.gstatic.com';
    preconnect2.crossOrigin = 'anonymous';
    document.head.appendChild(preconnect2);
}

/**
 * Removes broken local `@font-face` rules for `family` from `/fonts/fonts.css` in CSSOM
 * so errored local rules do not compete with newly injected Google Fonts CDN `@font-face` rules.
 */
function purgeLocalCssFontFaceRules(family: string): void {
    if (typeof document === 'undefined' || !document.styleSheets) return;
    const targetLower = family.toLowerCase();

    for (let s = 0; s < document.styleSheets.length; s++) {
        const sheet = document.styleSheets[s];
        const href = sheet.href || '';
        if (!href.includes('/fonts/fonts.css') && !href.endsWith('fonts/fonts.css')) continue;

        try {
            const rules = sheet.cssRules;
            for (let i = rules.length - 1; i >= 0; i--) {
                const rule = rules[i];
                // CSSRule.FONT_FACE_RULE === 5
                if (rule.type === 5) {
                    const text = rule.cssText || '';
                    const match = /font-family:\s*['"]?([^;'"]+)['"]?/i.exec(text);
                    if (match && match[1].trim().toLowerCase() === targetLower) {
                        sheet.deleteRule(i);
                    }
                }
            }
        } catch {
            // Ignore cross-origin or read-only stylesheet restrictions
        }
    }
}

function loadStylesheetLink(id: string, href: string, timeoutMs = 4500): Promise<boolean> {
    if (typeof document === 'undefined') return Promise.resolve(false);

    const existing = document.getElementById(id) as HTMLLinkElement | null;
    if (existing) {
        if (existing.dataset.loaded === 'true') return Promise.resolve(true);
        if (existing.dataset.loaded === 'error') existing.remove();
    }

    return new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean, linkEl: HTMLLinkElement) => {
            if (settled) return;
            settled = true;
            linkEl.dataset.loaded = ok ? 'true' : 'error';
            resolve(ok);
        };

        const link = (document.getElementById(id) as HTMLLinkElement | null) ?? document.createElement('link');
        const isNew = !link.parentElement;
        link.id = id;
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.onload = () => finish(true, link);
        link.onerror = () => finish(false, link);

        if (isNew) {
            link.href = href;
            document.head.appendChild(link);
        }

        setTimeout(() => finish(false, link), timeoutMs);
    });
}

/**
 * Injects a Google Fonts CDN stylesheet for `rawFamily` (used both for missing/deleted local `.woff2`
 * auto-fallback and for unbundled custom Google Fonts). Automatically retries without weight axis
 * if a single-weight unbundled font returns HTTP 400 on `:wght@400;700`.
 */
export async function activateGoogleFontCdnFallback(
    rawFamily: string,
    reason = 'missing local font file'
): Promise<boolean> {
    if (typeof document === 'undefined') return false;

    const canonical = resolveLocalBundledFontName(rawFamily) ?? normalizeFamilyKey(rawFamily);
    if (!canonical || isSystemOrGenericFontName(canonical)) return false;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        pendingOfflineFallbackFamilies.add(canonical);
        return false;
    }

    const existingPromise = cdnLoadPromises.get(canonical);
    if (existingPromise) return existingPromise;

    const task = (async () => {
        ensureGoogleFontsPreconnect();

        const isBundled = LOCAL_BUNDLED_FONTS_MAP.has(canonical.toLowerCase());
        if (isBundled) {
            cdnFallbackFamilies.add(canonical);
            purgeLocalCssFontFaceRules(canonical);
            console.warn(
                `[Fonts] Local WOFF2 failed/missing for "${canonical}" (${reason}). Falling back to Google Fonts CDN...`
            );
        }

        const slug = canonical.replace(/\s+/g, '-').toLowerCase();
        const linkId = `google-font-${slug}`;
        const primaryQuery = buildGoogleFontCss2Query(canonical, false);
        let ok = await loadStylesheetLink(
            linkId,
            `https://fonts.googleapis.com/css2?${primaryQuery}&display=swap`
        );

        // Retry with default weight axis (`family=Name`) if strict CSS2 axis query failed (e.g. single-weight custom font)
        if (!ok && primaryQuery.includes(':')) {
            const existing = document.getElementById(linkId);
            existing?.remove();
            const simpleQuery = buildGoogleFontCss2Query(canonical, true);
            ok = await loadStylesheetLink(
                linkId,
                `https://fonts.googleapis.com/css2?${simpleQuery}&display=swap`
            );
        }

        if (ok) {
            pendingOfflineFallbackFamilies.delete(canonical);
        } else {
            cdnLoadPromises.delete(canonical);
        }
        return ok;
    })();

    cdnLoadPromises.set(canonical, task);
    return task;
}

function inspectDocumentFontFaces(family: string): { total: number; errored: number } {
    if (typeof document === 'undefined' || !document.fonts) return { total: 0, errored: 0 };
    const targetLower = family.toLowerCase();
    let total = 0;
    let errored = 0;

    document.fonts.forEach((face) => {
        const faceName = face.family.replace(/['"]/g, '').trim().toLowerCase();
        if (faceName === targetLower) {
            total++;
            if (face.status === 'error') {
                errored++;
            }
        }
    });

    return { total, errored };
}

function attachGlobalFontFallbackListeners(): void {
    if (fontFallbackListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
        return;
    }
    fontFallbackListenersAttached = true;

    // 1. Detect browser-initiated @font-face load errors in live DOM (e.g. deleted .woff2 returning 404)
    if (document.fonts && typeof document.fonts.addEventListener === 'function') {
        document.fonts.addEventListener('loadingerror', (event: Event) => {
            const fontEvent = event as Event & { fontfaces?: FontFace[] };
            const failedFamilies = new Set<string>();

            if (Array.isArray(fontEvent.fontfaces) && fontEvent.fontfaces.length > 0) {
                for (const face of fontEvent.fontfaces) {
                    const name = normalizeFamilyKey(face.family);
                    const canonical = resolveLocalBundledFontName(name);
                    if (canonical && !cdnFallbackFamilies.has(canonical)) {
                        failedFamilies.add(canonical);
                    }
                }
            } else {
                // Fallback scan if browser omits `event.fontfaces`
                document.fonts.forEach((face) => {
                    if (face.status === 'error') {
                        const canonical = resolveLocalBundledFontName(face.family);
                        if (canonical && !cdnFallbackFamilies.has(canonical)) {
                            failedFamilies.add(canonical);
                        }
                    }
                });
            }

            failedFamilies.forEach((fam) => {
                void activateGoogleFontCdnFallback(fam, 'DOM @font-face loadingerror');
            });
        });
    }

    // 2. Retry any failed local fonts once network connectivity returns
    window.addEventListener('online', () => {
        if (pendingOfflineFallbackFamilies.size === 0) return;
        const pending = Array.from(pendingOfflineFallbackFamilies);
        pending.forEach((fam) => {
            void activateGoogleFontCdnFallback(fam, 'network reconnected');
        });
    });
}

/**
 * Ensures the local /fonts/fonts.css stylesheet is attached to document.head
 * and attaches global @font-face error detection + Google Fonts CDN fallback listeners.
 */
export const ensureLocalFontsStylesheet = () => {
    if (typeof document === 'undefined') return;
    attachGlobalFontFallbackListeners();

    const existingLink = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find((el) => {
        const href = el.getAttribute('href') || '';
        return href.endsWith('/fonts/fonts.css') || href.endsWith('fonts/fonts.css');
    }) as HTMLLinkElement | undefined;

    if (existingLink) {
        if (!existingLink.dataset.fallbackBound) {
            existingLink.dataset.fallbackBound = 'true';
            existingLink.addEventListener('error', () => {
                localStylesheetFailed = true;
            });
        }
        return;
    }

    if (document.getElementById('local-google-fonts-css')) return;

    const viteBase = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || '/';
    const basePrefix = viteBase.endsWith('/') ? viteBase : `${viteBase}/`;
    const link = document.createElement('link');
    link.id = 'local-google-fonts-css';
    link.rel = 'stylesheet';
    link.href = `${basePrefix}fonts/fonts.css`;
    link.dataset.fallbackBound = 'true';
    link.onerror = () => {
        localStylesheetFailed = true;
    };
    document.head.appendChild(link);
};

/**
 * All 71 built-in Google Fonts are self-hosted locally as .woff2 files in public/fonts/
 * and declared in public/fonts/fonts.css (zero external requests when local files exist,
 * with automatic per-family fallback to Google Fonts CDN if any local font file is missing/deleted).
 */
export const loadGoogleFonts = () => {
    ensureLocalFontsStylesheet();
};

export interface LoadSingleFontResult {
    family: string;
    source: 'local' | 'remote' | 'offline-unavailable';
}

async function verifyBundledFontOrFallback(
    canonicalFamily: string,
    sampleText = BASE_ASCII_SAMPLE
): Promise<boolean> {
    if (typeof document === 'undefined' || !document.fonts?.load) return false;

    if (localStylesheetFailed || cdnFallbackFamilies.has(canonicalFamily)) {
        const ok = await activateGoogleFontCdnFallback(
            canonicalFamily,
            localStylesheetFailed ? 'fonts.css missing' : 'cached CDN fallback'
        );
        if (ok) {
            await loadFamilyFaces(canonicalFamily, sampleText);
        }
        return ok;
    }

    const preCheck = inspectDocumentFontFaces(canonicalFamily);
    // Wait briefly for /fonts/fonts.css if document.fonts has not parsed it yet
    if (preCheck.total === 0 && document.fonts.ready) {
        await Promise.race([
            document.fonts.ready,
            new Promise<void>((r) => setTimeout(r, 400)),
        ]);
    }

    const afterReady = inspectDocumentFontFaces(canonicalFamily);
    let localFailed = afterReady.total === 0 || afterReady.errored > 0;

    if (!localFailed) {
        const ok = await loadFamilyFaces(canonicalFamily, sampleText);
        const postCheck = inspectDocumentFontFaces(canonicalFamily);
        if (!ok || postCheck.errored > 0) {
            localFailed = true;
        }
    }

    if (!localFailed) return true;

    const cdnOk = await activateGoogleFontCdnFallback(canonicalFamily, 'local WOFF2 load error');
    if (cdnOk) {
        await loadFamilyFaces(canonicalFamily, sampleText);
    }
    return cdnOk;
}

async function loadFamilyFaces(family: string, sampleText: string): Promise<boolean> {
    if (typeof document === 'undefined' || !document.fonts?.load) return true;
    const quoted = `"${family.replace(/"/g, '')}"`;
    const specs = getFamilyLoadSpecs(family);

    const results = await Promise.allSettled(
        specs.map((sp) => document.fonts.load(`${sp.style} ${sp.weight} 48px ${quoted}`, sampleText))
    );

    let anyRejected = false;
    let totalLoadedFaces = 0;
    for (const res of results) {
        if (res.status === 'rejected') {
            anyRejected = true;
        } else {
            totalLoadedFaces += res.value.length;
        }
    }

    if (anyRejected) return false;
    if (sampleText.length > 0 && totalLoadedFaces === 0) return false;
    return true;
}

/**
 * Loads a Google Font by name:
 * - If it matches any of the 71 locally bundled fonts in public/fonts/fonts.css, activates it
 *   from local WOFF2 files and automatically falls back to Google Fonts CDN if local files were deleted.
 * - Otherwise, loads it from fonts.googleapis.com if online.
 */
export const loadSingleGoogleFont = (fontName: string): LoadSingleFontResult => {
    ensureLocalFontsStylesheet();

    const cleanName = normalizeFamilyKey(fontName);
    if (isSystemOrGenericFontName(cleanName)) {
        return { family: cleanName, source: 'local' };
    }
    const localCanonical = resolveLocalBundledFontName(cleanName);
    if (localCanonical) {
        const alreadyNeedsCdn = localStylesheetFailed || cdnFallbackFamilies.has(localCanonical);
        if (alreadyNeedsCdn && typeof navigator !== 'undefined' && navigator.onLine === false) {
            pendingOfflineFallbackFamilies.add(localCanonical);
            return { family: localCanonical, source: 'offline-unavailable' };
        }
        void verifyBundledFontOrFallback(localCanonical, BASE_ASCII_SAMPLE);
        return {
            family: localCanonical,
            source: alreadyNeedsCdn ? 'remote' : 'local',
        };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { family: cleanName, source: 'offline-unavailable' };
    }

    void activateGoogleFontCdnFallback(cleanName, 'custom Google Font request');
    return { family: cleanName, source: 'remote' };
};

/**
 * Verifies a list of bundled font families (e.g. when opening the FontSelector dropdown)
 * using their display labels, and automatically triggers Google Fonts CDN fallback for any
 * family whose local `.woff2` file was deleted.
 */
export async function verifyBundledFontListWithFallback(families?: string[]): Promise<void> {
    ensureLocalFontsStylesheet();
    if (typeof document === 'undefined' || !document.fonts?.load) return;

    const targets = families && families.length > 0
        ? families
            .map((f) => resolveLocalBundledFontName(f))
            .filter((f): f is string => Boolean(f))
        : Array.from(LOCAL_BUNDLED_FONTS_MAP.values());

    await Promise.allSettled(
        targets.map((family) => verifyBundledFontOrFallback(family, `${family} AaBb123`))
    );
}

export interface PreloadRenderFontsInput {
    preset?: VideoPreset | string | null;
    renderConfig?: RenderConfig | null;
    lyrics?: LyricLine[] | null;
    metadata?: AudioMetadata | null;
    extraTracks?: Array<{
        lyrics?: LyricLine[] | null;
        metadata?: AudioMetadata | null;
    }>;
    timeoutMs?: number;
}

const PRESET_FONT_FAMILY_MAP: Record<string, string> = {
    classic: 'Tinos',
    monospace: 'Courier Prime',
    metal: 'Metal Mania',
    kids: 'Fredoka One',
    sad: 'Shadows Into Light',
    romantic: 'Dancing Script',
    tech: 'Orbitron',
    gothic: 'UnifrakturMaguntia',
};

const BASE_ASCII_SAMPLE =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*()[]{}-_=+:;"\',.<>/?♪…';

function collectUniqueCharacters(input: PreloadRenderFontsInput, maxChars = 4096): string {
    const seen = new Set<string>();
    const addStr = (s: string | undefined | null) => {
        if (!s) return;
        for (const ch of s) {
            if (ch.trim().length === 0) continue;
            seen.add(ch);
            if (seen.size >= maxChars) return;
        }
    };

    addStr(BASE_ASCII_SAMPLE);

    const rc = input.renderConfig;
    if (rc) {
        addStr(rc.introText);
        addStr(rc.channelInfoText);
        addStr(rc.floatingNotesText);
    }

    const addMetadata = (m: AudioMetadata | null | undefined) => {
        if (!m) return;
        addStr(m.title);
        addStr(m.artist);
    };

    const addLyrics = (lines: LyricLine[] | null | undefined) => {
        if (!lines) return;
        for (const line of lines) {
            addStr(line.text);
            addStr(line.part);
            if (line.words) {
                for (const w of line.words) addStr(w.text);
            }
            if (line.bgLines) {
                for (const bg of line.bgLines) {
                    addStr(bg.text);
                    if (bg.words) {
                        for (const bw of bg.words) addStr(bw.text);
                    }
                }
            }
            if (seen.size >= maxChars) return;
        }
    };

    addMetadata(input.metadata);
    addLyrics(input.lyrics);

    if (input.extraTracks) {
        for (const t of input.extraTracks) {
            addMetadata(t.metadata);
            addLyrics(t.lyrics);
            if (seen.size >= maxChars) break;
        }
    }

    return Array.from(seen).join('');
}

function collectCandidateFontFamilies(input: PreloadRenderFontsInput): string[] {
    const families = new Set<string>();
    const addCssFont = (cssValue: string | null | undefined) => {
        if (!cssValue) return;
        for (const part of cssValue.split(',')) {
            const cleaned = part.trim().replace(/['"]/g, '');
            if (!cleaned || isSystemOrGenericFontName(cleaned)) continue;
            const localMatch = LOCAL_BUNDLED_FONTS_MAP.get(cleaned.toLowerCase());
            families.add(localMatch ?? cleaned);
        }
    };

    const preset = input.preset || '';
    if (PRESET_FONT_FAMILY_MAP[preset]) {
        families.add(PRESET_FONT_FAMILY_MAP[preset]);
    }

    if (preset === 'classic') {
        families.add('Gelasio');
    }

    if (preset === 'monospace') {
        families.add('JetBrains Mono');
    }

    if (preset.startsWith('special_')) {
        families.add('Space Grotesk');
        families.add('Inter');
        families.add('JetBrains Mono');
        if (input.renderConfig?.specialPresets?.common?.fontPreset === 'serif') {
            families.add('Gelasio');
            families.add('Playfair Display');
        }
    }

    if (preset === 'special_kinetik') {
        families.add('Syne');
        families.add('Instrument Serif');
        families.add('Archivo Black');
        families.add('Playfair Display');
    }

    if (preset === 'special_kinetic_stage') {
        families.add('Instrument Serif');
        families.add('Playfair Display');
    }

    if (preset === 'special_lyric_poster') {
        families.add('Big Shoulders Display');
        families.add('Unbounded');
        families.add('Instrument Serif');
        families.add('Anton');
        families.add('Archivo Black');
        families.add('Playfair Display');
    }

    if (preset === 'special_mochi_lyrics') {
        families.add('Bagel Fat One');
        families.add('Fredoka');
        families.add('Fredoka One');
        families.add('Pacifico');
        families.add('Caveat');
    }

    if (preset === 'special_vector_stage') {
        families.add('Syne');
        families.add('Instrument Serif');
        families.add('Archivo Black');
        families.add('Playfair Display');
    }

    if (
        preset === 'special_slop_sans' ||
        preset === 'special_sopan_sans' ||
        preset === 'special_sawit_sans' ||
        preset === 'special_kasar_sans' ||
        preset === 'special_custom_context'
    ) {
        families.add('Inter');
        if (preset === 'special_custom_context') {
            families.add('Space Grotesk');
            families.add('Playfair Display');
            families.add('JetBrains Mono');
        }
    }

    if (preset === 'special_verse_motion') {
        families.add('DM Sans');
        families.add('DM Mono');
        families.add('Playfair Display');
    }

    if (preset === 'special_tetris_text') {
        families.add('Press Start 2P');
        families.add('VT323');
    }

    if (preset === 'special_verso') {
        families.add('Syne');
        families.add('Fraunces');
        families.add('DM Sans');
        families.add('IBM Plex Mono');
        families.add('Playfair Display');
    }

    const rc = input.renderConfig;
    if (rc) {
        addCssFont(rc.fontFamily);
        addCssFont(rc.infoFontFamily);
        addCssFont(rc.channelInfoFontFamily);
        addCssFont(rc.floatingNotesFontFamily);

        if (rc.textEffect === 'retro' || rc.highlightEffect === 'karaoke-retro') {
            families.add('Press Start 2P');
        }
        if (rc.textEffect === 'cyberpunk' || rc.highlightEffect === 'karaoke-cyberpunk') {
            families.add('Orbitron');
        }
        if (rc.textEffect === 'comic' || rc.highlightEffect === 'karaoke-comic') {
            families.add('Bangers');
        }
    }

    return Array.from(families);
}

/**
 * Preloads all CSS @font-face WOFF2 subsets (including CJK / multilingual unicode-range slices)
 * needed for live preview, Canvas 2D snapshot, and video rendering (FFmpeg WASM, WebCodecs, Realtime).
 * If any local `.woff2` file (or unicode-range slice) is missing or fails to decode, automatically
 * falls back to Google Fonts CDN and awaits the CDN font download before returning.
 */
export async function preloadFontsForRender(input: PreloadRenderFontsInput): Promise<void> {
    ensureLocalFontsStylesheet();
    if (typeof document === 'undefined' || !document.fonts?.load) return;

    const sampleText = collectUniqueCharacters(input);
    const families = collectCandidateFontFamilies(input);
    if (hasArabicChars(sampleText) && !families.includes('Noto Sans Arabic')) {
        families.push('Noto Sans Arabic');
    }
    if (hasHebrewChars(sampleText) && !families.includes('Open Sans')) {
        families.push('Open Sans');
    }
    if (families.length === 0) return;

    const timeoutMs = input.timeoutMs ?? 6000;

    const work = (async () => {
        await Promise.allSettled(
            families.map(async (family) => {
                const bundledCanonical = resolveLocalBundledFontName(family);
                if (bundledCanonical) {
                    await verifyBundledFontOrFallback(bundledCanonical, sampleText);
                } else {
                    // External Google Font: ensure its CDN stylesheet is present, then load needed subsets
                    await activateGoogleFontCdnFallback(family, 'unbundled Google Font preload');
                    await loadFamilyFaces(family, sampleText);
                }
            })
        );
        if (document.fonts.ready) {
            await document.fonts.ready;
        }
    })();

    await Promise.race([
        work,
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
}
