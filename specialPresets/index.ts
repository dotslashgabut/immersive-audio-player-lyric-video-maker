import type { RenderConfig, VideoPreset } from '../types';
import { bubbleGamePreset } from './bubbleGamePreset';
import { classicCardPreset } from './classicCardPreset';
import { fullLyricsPreset } from './fullLyricsPreset';
import { kinetikPreset } from './kinetikPreset';
import { tetrisTextPreset } from './tetrisTextPreset';
import { verseMotionPreset } from './verseMotionPreset';
import { versoPreset } from './versoPreset';
import { sanitizeCommonSpecialConfig } from './shared';
import {
  createDefaultSpecialPresetsConfig,
  type SpecialPresetDefinition,
  type SpecialPresetId,
  type SpecialPresetsConfig,
} from './types';

/**
 * Central Registry of Special Visual Presets.
 *
 * To add a new special visual preset in the future:
 * 1. Add its ID to `SpecialPresetId` in `./types.ts`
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
