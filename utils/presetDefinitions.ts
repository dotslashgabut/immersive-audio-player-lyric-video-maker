import type { RenderConfig, VideoPreset } from "../types";
import type { SpecialPresetId } from "../specialPresets/types";

export interface SpecialPresetCatalogItem {
    id: SpecialPresetId;
    label: string;
    shortLabel: string;
    defaultConfigPatch?: Partial<RenderConfig>;
}

/**
 * Pure metadata catalog for Special Visual Presets (zero React/UI dependencies).
 * Kept separate from `specialPresets/index.ts` so non-UI modules (`utils/presets.ts`,
 * `utils/aestheticScore.ts`, `utils/renderConfigOptions.ts`, workers, tests) can import
 * `PRESET_DEFINITIONS` without pulling in React preset panels or creating circular imports.
 */
export const SPECIAL_PRESET_CATALOG: readonly SpecialPresetCatalogItem[] = [
    { id: 'special_classic_card', label: 'Classic Card ✨', shortLabel: 'Classic Card' },
    { id: 'special_full_lyrics', label: 'Full Lyrics ✨', shortLabel: 'Full Lyrics' },
    { id: 'special_bubble_game', label: 'Bubble Game ✨', shortLabel: 'Bubble Game' },
    { id: 'special_kinetik', label: 'Kinetik ✨', shortLabel: 'Kinetik' },
    { id: 'special_verse_motion', label: 'Verse Motion ✨', shortLabel: 'Verse Motion' },
    { id: 'special_tetris_text', label: 'Tetris Text ✨', shortLabel: 'Tetris Text' },
    { id: 'special_verso', label: 'Verso ✨', shortLabel: 'Verso' },
    { id: 'special_lyric_poster', label: 'Lyric Poster ✨', shortLabel: 'Lyric Poster' },
    { id: 'special_mochi_lyrics', label: 'Mochi Lyrics ✨', shortLabel: 'Mochi Lyrics' },
    { id: 'special_kinetic_stage', label: 'Kinetic Stage ✨', shortLabel: 'Kinetic Stage' },
    { id: 'special_vector_stage', label: 'Vector Stage ✨', shortLabel: 'Vector Stage' },
    { id: 'special_slop_sans', label: 'Slop Sans ✨', shortLabel: 'Slop Sans' },
    { id: 'special_sopan_sans', label: 'Sopan Sans ✨', shortLabel: 'Sopan Sans' },
    { id: 'special_sawit_sans', label: 'Sawit Sans ✨', shortLabel: 'Sawit Sans' },
    { id: 'special_kasar_sans', label: 'Kasar Sans ✨', shortLabel: 'Kasar Sans' },
    { id: 'special_custom_context', label: 'Custom Context ✨', shortLabel: 'Custom Context' },
];

export const SPECIAL_PRESET_OPTIONS: Array<{ label: string; value: VideoPreset }> =
    SPECIAL_PRESET_CATALOG.map(p => ({
        label: p.label,
        value: p.id,
    }));

export const SPECIAL_PRESET_SHORT_OPTIONS: Array<{ label: string; value: VideoPreset }> =
    SPECIAL_PRESET_CATALOG.map(p => ({
        label: p.shortLabel,
        value: p.id,
    }));

export const SPECIAL_PRESET_DEFINITIONS: Partial<Record<VideoPreset, Partial<RenderConfig>>> =
    Object.fromEntries(
        SPECIAL_PRESET_CATALOG.map(p => [
            p.id,
            {
                fontSizeScale: 1.0,
                textAlign: 'center',
                ...(p.defaultConfigPatch || {}),
            } satisfies Partial<RenderConfig>,
        ])
    );

export const CORE_PRESET_DEFINITIONS: Partial<Record<VideoPreset, Partial<RenderConfig>>> = {
    'default': { fontSizeScale: 1.0, fontFamily: 'ui-sans-serif, system-ui, sans-serif', textCase: 'none', textAlign: 'center', fontColor: '#ffffff' },
    'large': { fontSizeScale: 1.8, fontFamily: 'ui-sans-serif, system-ui, sans-serif', fontColor: '#ffffff', fontWeight: 'bold' }, // font-black (approx)
    'classic': { fontSizeScale: 1.0, fontFamily: "'Tinos', 'Gelasio', ui-serif, Georgia, Cambria, \"Times New Roman\", Times, serif", fontColor: '#fef3c7', fontStyle: 'italic', fontWeight: 'bold' },
    'large_upper': { fontSizeScale: 1.6, fontFamily: 'ui-sans-serif, system-ui, sans-serif', textCase: 'upper', fontColor: '#ffffff', fontWeight: 'bold' },
    'monospace': { fontFamily: "'Courier Prime', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, \"Liberation Mono\", \"Courier New\", monospace", fontColor: '#ffffff', fontWeight: 'bold' },
    'big_center': { fontSizeScale: 1.6, fontFamily: 'ui-sans-serif, system-ui, sans-serif', textCase: 'upper', textAlign: 'center', contentPosition: 'center', fontColor: '#ffffff', fontWeight: 'bold' },
    'metal': { fontFamily: '"Metal Mania", cursive', fontSizeScale: 1.6, textCase: 'upper', fontColor: '#ffffff' },
    'kids': { fontFamily: '"Fredoka One", cursive', fontSizeScale: 1.6, textCase: 'upper', fontColor: '#ffffff' },
    'sad': { fontFamily: '"Shadows Into Light", cursive', fontSizeScale: 1.2, fontColor: '#e4e4e7' },
    'romantic': { fontFamily: '"Dancing Script", cursive', fontSizeScale: 1.2, fontColor: '#fce7f3', fontStyle: 'italic' },
    'tech': { fontFamily: '"Orbitron", sans-serif', fontSizeScale: 1.6, textCase: 'upper', fontColor: '#ecfeff', fontWeight: 'bold' },
    'gothic': { fontFamily: '"UnifrakturMaguntia", cursive', fontSizeScale: 1.2, fontColor: '#d4d4d8' }, // zinc-300
    'slideshow': { fontSizeScale: 0.6, fontColor: '#ffffff' },
    'just_video': {},
    'subtitle': { fontSizeScale: 0.6, contentPosition: 'bottom', fontColor: '#ffffff', lyricDisplayMode: 'active-only' },
    'testing': { fontSizeScale: 1.6 },
    'testing_up': { fontSizeScale: 1.6, textCase: 'upper' },
};

export const PRESET_DEFINITIONS: Partial<Record<VideoPreset, Partial<RenderConfig>>> = {
    ...SPECIAL_PRESET_DEFINITIONS,
    ...CORE_PRESET_DEFINITIONS,
};
