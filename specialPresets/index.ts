import type { RenderConfig, VideoPreset } from '../types';
import { bubbleGamePreset } from './bubbleGamePreset';
import { classicCardPreset } from './classicCardPreset';
import { customContextPreset } from './customContextPreset';
import { fullLyricsPreset } from './fullLyricsPreset';
import { kasarSansPreset } from './kasarSansPreset';
import { kineticStagePreset } from './kineticStagePreset';
import { kinetikPreset } from './kinetikPreset';
import { lyricPosterPreset } from './lyricPosterPreset';
import { mochiLyricsPreset } from './mochiLyricsPreset';
import { sawitSansPreset } from './sawitSansPreset';
import { slopSansPreset } from './slopSansPreset';
import { sopanSansPreset } from './sopanSansPreset';
import { tetrisTextPreset } from './tetrisTextPreset';
import { vectorStagePreset } from './vectorStagePreset';
import { verseMotionPreset } from './verseMotionPreset';
import { versoPreset } from './versoPreset';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_KINETIC_STAGE_CONFIG,
  DEFAULT_KINETIK_CONFIG,
  DEFAULT_LYRIC_POSTER_CONFIG,
  DEFAULT_MOCHI_LYRICS_CONFIG,
  DEFAULT_TETRIS_TEXT_CONFIG,
  DEFAULT_VECTOR_STAGE_CONFIG,
  DEFAULT_VERSE_MOTION_CONFIG,
  DEFAULT_VERSO_CONFIG,
  type SpecialPresetDefinition,
  type SpecialPresetId,
  type SpecialPresetsConfig,
} from './types';
import {
  generateRandomSpecialSeed,
  sanitizeCommonSpecialConfig,
  sanitizeSpecialSeed,
} from './shared';

/**
 * Central Registry of Special Visual Presets.
 *
 * To add a new special visual preset in the future:
 * 1. Add its ID to `SpecialPresetId` in `./types.ts` and `SPECIAL_PRESET_CATALOG` in `../utils/presetDefinitions.ts`
 * 2. Create `./<yourPreset>.tsx` exporting a `SpecialPresetDefinition`
 * 3. Append it to `SPECIAL_PRESETS` below!
 *
 * Dropdowns in `App.tsx` and `RenderSettings.tsx`, dynamic preset-specific settings panels,
 * JSON Export/Import validation, Live Preview, and Video Export (Realtime, WebCodecs, FFmpeg)
 * will automatically support it.
 */
export const SPECIAL_PRESETS: readonly SpecialPresetDefinition[] = [
  classicCardPreset,
  fullLyricsPreset,
  bubbleGamePreset,
  kinetikPreset,
  verseMotionPreset,
  tetrisTextPreset,
  versoPreset,
  lyricPosterPreset,
  mochiLyricsPreset,
  kineticStagePreset,
  vectorStagePreset,
  slopSansPreset,
  sopanSansPreset,
  sawitSansPreset,
  kasarSansPreset,
  customContextPreset,
];

export const SPECIAL_PRESET_MAP: ReadonlyMap<SpecialPresetId, SpecialPresetDefinition> = new Map(
  SPECIAL_PRESETS.map(p => [p.id, p])
);

export function isSpecialPreset(preset: string | undefined | null): preset is SpecialPresetId {
  if (!preset) return false;
  return SPECIAL_PRESET_MAP.has(preset as SpecialPresetId);
}

export function getSpecialPreset(
  preset: string | undefined | null
): SpecialPresetDefinition | undefined {
  if (!preset) return undefined;
  return SPECIAL_PRESET_MAP.get(preset as SpecialPresetId);
}

export const SPECIAL_PRESET_OPTIONS: Array<{ label: string; value: VideoPreset }> =
  SPECIAL_PRESETS.map(p => ({
    label: p.label,
    value: p.id,
  }));

export const SPECIAL_PRESET_SHORT_OPTIONS: Array<{ label: string; value: VideoPreset }> =
  SPECIAL_PRESETS.map(p => ({
    label: p.shortLabel,
    value: p.id,
  }));

export const SPECIAL_PRESET_DEFINITIONS: Partial<Record<VideoPreset, Partial<RenderConfig>>> =
  Object.fromEntries(
    SPECIAL_PRESETS.map(p => [
      p.id,
      {
        fontSizeScale: 1.0,
        textAlign: 'center',
        ...(p.defaultConfigPatch || {}),
      } satisfies Partial<RenderConfig>,
    ])
  );

export function sanitizeSpecialPresetsConfig(raw: unknown): SpecialPresetsConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const defaults = createDefaultSpecialPresetsConfig();
  const merged: Record<string, any> = {
    ...defaults,
    ...src,
    common: sanitizeCommonSpecialConfig(src.common),
  };

  for (const presetDef of SPECIAL_PRESETS) {
    const patch = presetDef.sanitizeConfig(src);
    Object.assign(merged, patch);
  }

  return merged as SpecialPresetsConfig;
}

const SEEDED_SPECIAL_PRESET_MAP: Partial<
  Record<
    SpecialPresetId,
    {
      configKey:
        | 'kinetik'
        | 'verseMotion'
        | 'tetrisText'
        | 'verso'
        | 'lyricPoster'
        | 'mochiLyrics'
        | 'kineticStage'
        | 'vectorStage';
      defaults: { seed: number };
    }
  >
> = {
  special_kinetik: { configKey: 'kinetik', defaults: DEFAULT_KINETIK_CONFIG },
  special_verse_motion: { configKey: 'verseMotion', defaults: DEFAULT_VERSE_MOTION_CONFIG },
  special_tetris_text: { configKey: 'tetrisText', defaults: DEFAULT_TETRIS_TEXT_CONFIG },
  special_verso: { configKey: 'verso', defaults: DEFAULT_VERSO_CONFIG },
  special_lyric_poster: { configKey: 'lyricPoster', defaults: DEFAULT_LYRIC_POSTER_CONFIG },
  special_mochi_lyrics: { configKey: 'mochiLyrics', defaults: DEFAULT_MOCHI_LYRICS_CONFIG },
  special_kinetic_stage: { configKey: 'kineticStage', defaults: DEFAULT_KINETIC_STAGE_CONFIG },
  special_vector_stage: { configKey: 'vectorStage', defaults: DEFAULT_VECTOR_STAGE_CONFIG },
};

export function randomizeActiveSpecialPresetSeed(
  preset: VideoPreset,
  config: RenderConfig
): { nextConfig: RenderConfig; nextSeed: number; presetLabel: string } | null {
  if (!isSpecialPreset(preset)) return null;
  const entry = SEEDED_SPECIAL_PRESET_MAP[preset];
  if (!entry) return null;

  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const currentSub = (sp[entry.configKey] as Record<string, any> | undefined) || {};
  const currentSeed = sanitizeSpecialSeed(currentSub.seed, entry.defaults.seed);
  const nextSeed = generateRandomSpecialSeed(currentSeed);
  const presetLabel = getSpecialPreset(preset)?.shortLabel || preset;

  const nextConfig: RenderConfig = {
    ...config,
    specialPresets: {
      ...sp,
      [entry.configKey]: {
        ...entry.defaults,
        ...currentSub,
        seed: nextSeed,
      },
    },
  };

  return { nextConfig, nextSeed, presetLabel };
}

export async function preloadSpecialPresetAssets(
  preset: VideoPreset,
  config: RenderConfig
): Promise<void> {
  const def = getSpecialPreset(preset);
  if (def?.preloadAssets) {
    await def.preloadAssets(config);
  }
}

export * from './types';
export { shiftLyricsWithWords } from './shared';
export {
  SPECIAL_VIDEO_BUCKETS,
  computePeaksFromAudioBuffer,
  computeWindowBarsFromAudioBuffer,
  computeBarsFromByteData,
  formatAudioBufferSpec,
} from './audioAnalysis';
