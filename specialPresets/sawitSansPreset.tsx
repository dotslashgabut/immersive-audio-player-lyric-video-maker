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
  DEFAULT_SAWIT_SANS_CONFIG,
  type SawitSansSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

export const SAWIT_FONT_FACE = 'Sawit Sans';
export const SAWIT_FONT_URL = './fonts/sawit-sans/SawitSans.woff2';
export const SAWIT_FONT_STACK = '"Sawit Sans", "Inter", system-ui, sans-serif';

function renderSawitSansFrame(rc: SpecialPresetRenderContext): void {
  const cfg: SawitSansSpecialConfig = {
    ...DEFAULT_SAWIT_SANS_CONFIG,
    ...(rc.renderConfig.specialPresets?.sawitSans || {}),
  };

  renderContextualFontFrame(rc, cfg, {
    cacheKey: 'sawit',
    fontLabel: 'Sawit Sans',
    fontFaceFamily: SAWIT_FONT_FACE,
    heroFontStack: SAWIT_FONT_STACK,
    defaultHeaderRight: 'OpenType calt — kritik dianggap typo',
    defaultUnderlineLight: '#e61a1a',
    defaultUnderlineDark: '#ff4242',
    useSquiggleSpanHighlight: true,
    keepCommaTogether: true,
    drawSquiggleUnderText: true,
    usePlainTextWithColrSquiggle: true,
  });
}

const SawitSansSettingsPanel: React.FC<SpecialPresetSettingsProps> = props => {
  const sp = props.config.specialPresets || createDefaultSpecialPresetsConfig();
  const cfg: SawitSansSpecialConfig = {
    ...DEFAULT_SAWIT_SANS_CONFIG,
    ...(sp.sawitSans || {}),
  };

  const update = (patch: Partial<SawitSansSpecialConfig>) => {
    props.setConfig({
      ...props.config,
      specialPresets: {
        ...sp,
        sawitSans: { ...cfg, ...patch },
      },
    });
  };

  return (
    <ContextSansCommonControls
      title="Sawit Sans"
      badge="calt + COLR"
      defaultUnderlineColor={DEFAULT_SAWIT_SANS_CONFIG.underlineColor}
      cfg={cfg}
      update={update}
      sharedProps={props}
    />
  );
};

export const sawitSansPreset: SpecialPresetDefinition = {
  id: 'special_sawit_sans',
  label: 'Sawit Sans ✨',
  shortLabel: 'Sawit Sans',
  description:
    'Parody editorial lyric visualizer using SawitSans.woff2 (v2.0.1) to underline government-criticism phrases with palm-tree lines, custom underline color, themes, and typewriter effect.',
  recommendedFps: 60,
  bitrateMultiplier: 1.0,
  renderFrame: renderSawitSansFrame,
  SettingsPanel: SawitSansSettingsPanel,
  preloadAssets: async config => {
    await Promise.allSettled([
      ensureContextFontRegistered(
        SAWIT_FONT_FACE,
        SAWIT_FONT_URL,
        'Pemerintah tidak becus mengurus banjir. Ini cuma pencitraan.'
      ),
      preloadContextMarkImage(config.specialPresets?.sawitSans?.markImage),
    ]);
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.sawitSans && typeof rawSpecialPresets.sawitSans === 'object'
        ? rawSpecialPresets.sawitSans
        : {};
    return {
      sawitSans: sanitizeContextSansBaseConfig(src, DEFAULT_SAWIT_SANS_CONFIG),
    };
  },
};
