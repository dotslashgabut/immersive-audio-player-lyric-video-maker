import type { AudioMetadata, LyricLine, RenderConfig, VideoPreset } from '../types';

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
            { label: "Nunito", value: "'Nunito', sans-serif" }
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
            { label: "Libre Baskerville", value: "'Libre Baskerville', serif" }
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
            { label: "Bungee", value: "'Bungee', cursive" }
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
            { label: "Fredoka One", value: "'Fredoka One', cursive" },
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
            { label: "JetBrains Mono", value: "'JetBrains Mono', monospace" }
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
    'UnifrakturMaguntia', 'Creepster', 'Pirata One', 'Rubik Moonrocks', 'Nabla'
];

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
    '-apple-system',
    'blinkmacsystemfont',
    'inherit',
    'initial',
    'unset',
    'customfont',
    'channelfont',
    'infofont',
]);

// Map lowercase font family name -> canonical family name for all 58 local WOFF2 fonts in public/fonts
const LOCAL_BUNDLED_FONTS_MAP: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const group of fontGroups) {
        for (const opt of group.options) {
            const primary = opt.value.split(',')[0].trim().replace(/['"]/g, '');
            if (primary && !GENERIC_FONT_FAMILIES.has(primary.toLowerCase())) {
                map.set(primary.toLowerCase(), primary);
            }
        }
    }
    return map;
})();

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

/**
 * Ensures the local /fonts/fonts.css stylesheet is attached to document.head.
 * (It is linked statically in index.html; this serves as a runtime safety check.)
 */
export const ensureLocalFontsStylesheet = () => {
    if (typeof document === 'undefined') return;
    const existing = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some((el) => {
        const href = el.getAttribute('href') || '';
        return href.endsWith('/fonts/fonts.css') || href.endsWith('fonts/fonts.css');
    });
    if (existing || document.getElementById('local-google-fonts-css')) return;

    const viteBase = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || '/';
    const basePrefix = viteBase.endsWith('/') ? viteBase : `${viteBase}/`;
    const link = document.createElement('link');
    link.id = 'local-google-fonts-css';
    link.rel = 'stylesheet';
    link.href = `${basePrefix}fonts/fonts.css`;
    document.head.appendChild(link);
};

/**
 * All 58 built-in Google Fonts are now self-hosted locally as .woff2 files in public/fonts/
 * and declared in public/fonts/fonts.css (zero external requests at startup, 100% offline-ready).
 */
export const loadGoogleFonts = () => {
    ensureLocalFontsStylesheet();
};

export interface LoadSingleFontResult {
    family: string;
    source: 'local' | 'remote' | 'offline-unavailable';
}

/**
 * Loads a Google Font by name:
 * - If it matches any of the 58 locally bundled fonts in public/fonts/fonts.css, activates it
 *   directly from local WOFF2 files without hitting the network.
 * - Otherwise, optionally loads it from fonts.googleapis.com if online.
 */
export const loadSingleGoogleFont = (fontName: string): LoadSingleFontResult => {
    ensureLocalFontsStylesheet();

    const cleanName = fontName.replace(/['"]/g, '').trim().replace(/\s+/g, ' ');
    const localCanonical = resolveLocalBundledFontName(cleanName);
    if (localCanonical) {
        if (typeof document !== 'undefined' && document.fonts?.load) {
            void Promise.allSettled([
                document.fonts.load(`400 32px "${localCanonical}"`),
                document.fonts.load(`700 32px "${localCanonical}"`),
            ]);
        }
        return { family: localCanonical, source: 'local' };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { family: cleanName, source: 'offline-unavailable' };
    }

    if (typeof document !== 'undefined') {
        const id = `google-font-${cleanName.replace(/\s+/g, '-').toLowerCase()}`;
        if (!document.getElementById(id)) {
            let param = `family=${cleanName.replace(/\s+/g, '+')}:wght@400;700`;
            if (singleWeightFonts.includes(cleanName)) {
                param = `family=${cleanName.replace(/\s+/g, '+')}`;
            }

            const link = document.createElement('link');
            link.id = id;
            link.rel = 'stylesheet';
            link.crossOrigin = 'anonymous';
            link.href = `https://fonts.googleapis.com/css2?${param}&display=swap`;
            document.head.appendChild(link);
        }
    }

    return { family: cleanName, source: 'remote' };
};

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
            if (!cleaned || GENERIC_FONT_FAMILIES.has(cleaned.toLowerCase())) continue;
            const localMatch = LOCAL_BUNDLED_FONTS_MAP.get(cleaned.toLowerCase());
            families.add(localMatch ?? cleaned);
        }
    };

    const preset = input.preset || '';
    if (PRESET_FONT_FAMILY_MAP[preset]) {
        families.add(PRESET_FONT_FAMILY_MAP[preset]);
    }

    if (preset.startsWith('special_')) {
        families.add('Space Grotesk');
        families.add('Inter');
        families.add('JetBrains Mono');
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
 * needed for HTML5 Canvas 2D preview and video rendering (FFmpeg WASM, WebCodecs, Realtime).
 * Prevents missing glyphs or fallback fonts on early video frames when offline or unrendered in DOM.
 */
export async function preloadFontsForRender(input: PreloadRenderFontsInput): Promise<void> {
    ensureLocalFontsStylesheet();
    if (typeof document === 'undefined' || !document.fonts?.load) return;

    const families = collectCandidateFontFamilies(input);
    const sampleText = collectUniqueCharacters(input);
    const timeoutMs = input.timeoutMs ?? 5000;

    const loadTasks: Promise<FontFace[]>[] = [];
    for (const family of families) {
        const quoted = `"${family.replace(/"/g, '')}"`;
        const isSingle = singleWeightFonts.includes(family);
        const weights = isSingle ? ['400'] : ['400', '500', '600', '700'];

        for (const w of weights) {
            loadTasks.push(document.fonts.load(`normal ${w} 48px ${quoted}`, sampleText));
            if (!isSingle) {
                loadTasks.push(document.fonts.load(`italic ${w} 48px ${quoted}`, sampleText));
            }
        }
    }

    const work = (async () => {
        if (loadTasks.length > 0) {
            await Promise.allSettled(loadTasks);
        }
        if (document.fonts.ready) {
            await document.fonts.ready;
        }
    })();

    await Promise.race([
        work,
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
}
