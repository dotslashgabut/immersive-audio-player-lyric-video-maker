import React from 'react';
import {
  ContextSansCommonControls,
  ensureContextFontRegistered,
  preloadContextMarkImage,
  renderContextualFontFrame,
  sanitizeContextSansBaseConfig,
} from './contextSansCore';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_SLOP_SANS_CONFIG,
  type SlopSansSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

export const SLOP_FONT_FACE = 'Slop Sans';
export const SLOP_FONT_URL = './fonts/slop-sans/SlopSans.woff2';
export const SLOP_FONT_STACK = '"Slop Sans", "Inter", system-ui, sans-serif';

function renderSlopSansFrame(rc: SpecialPresetRenderContext): void {
  const cfg: SlopSansSpecialConfig = {
    ...DEFAULT_SLOP_SANS_CONFIG,
    ...(rc.renderConfig.specialPresets?.slopSans || {}),
  };

  renderContextualFontFrame(rc, cfg, {
    cacheKey: 'slop',
    fontLabel: 'Slop Sans',
    fontFaceFamily: SLOP_FONT_FACE,
    heroFontStack: SLOP_FONT_STACK,
    defaultHeaderRight: 'OpenType calt — AI cliché detector',
    defaultUnderlineLight: '#fa2b40',
    defaultUnderlineDark: '#ff4f5e',
    useSquiggleSpanHighlight: true,
  });
}

const SlopSansSettingsPanel: React.FC<SpecialPresetSettingsProps> = props => {
  const sp = props.config.specialPresets || createDefaultSpecialPresetsConfig();
  const cfg: SlopSansSpecialConfig = {
    ...DEFAULT_SLOP_SANS_CONFIG,
    ...(sp.slopSans || {}),
  };

  const update = (patch: Partial<SlopSansSpecialConfig>) => {
    props.setConfig({
      ...props.config,
      specialPresets: {
        ...sp,
        slopSans: { ...cfg, ...patch },
      },
    });
  };

  return (
    <ContextSansCommonControls
      title="Slop Sans"
      badge="calt + COLR"
      defaultUnderlineColor={DEFAULT_SLOP_SANS_CONFIG.underlineColor}
      cfg={cfg}
      update={update}
      sharedProps={props}
    />
  );
};

export const slopSansPreset: SpecialPresetDefinition = {
  id: 'special_slop_sans',
  label: 'Slop Sans ✨',
  shortLabel: 'Slop Sans',
  description:
    'Editorial lyric visualizer using SlopSans.woff2 OpenType contextual alternates to underline English AI clichés with custom underline color, themes, and typewriter effect.',
  recommendedFps: 60,
  bitrateMultiplier: 1.0,
  renderFrame: renderSlopSansFrame,
  SettingsPanel: SlopSansSettingsPanel,
  preloadAssets: async config => {
    await Promise.allSettled([
      ensureContextFontRegistered(
        SLOP_FONT_FACE,
        SLOP_FONT_URL,
        'Let that sink in. A rich tapestry of innovation. delve into'
      ),
      preloadContextMarkImage(config.specialPresets?.slopSans?.markImage),
    ]);
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.slopSans && typeof rawSpecialPresets.slopSans === 'object'
        ? rawSpecialPresets.slopSans
        : {};
    return {
      slopSans: sanitizeContextSansBaseConfig(src, DEFAULT_SLOP_SANS_CONFIG),
    };
  },
};
