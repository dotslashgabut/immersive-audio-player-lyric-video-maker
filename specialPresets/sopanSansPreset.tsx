import React from 'react';
import {
  ContextSansCommonControls,
  ensureContextFontRegistered,
  preloadContextMarkImage,
  renderContextualFontFrame,
  sanitizeContextSansBaseConfig,
  type ContextSentenceSlice,
  type OriginalHighlightSegment,
} from './contextSansCore';
import { SpecialToggleRow } from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_SOPAN_SANS_CONFIG,
  type SopanSansSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

const SOPAN_FONT_FACE = 'Sopan Sans';
const SOPAN_FONT_URL = './fonts/sopan-sans/SopanSans.woff2';
const SOPAN_FONT_STACK = '"Sopan Sans", "Inter", system-ui, sans-serif';
const SOPAN_SOFTEN_URL = './fonts/sopan-sans/soften.js';

interface SopanHit {
  start: number;
  end: number;
  typed: string;
  word: string;
}

interface SopanApi {
  find: (text: string) => SopanHit[];
  soften: (text: string) => string;
}

let softenLoadPromise: Promise<void> | null = null;
let loadedSopanApi: SopanApi | null = null;

function getSopanApi(): SopanApi | null {
  if (loadedSopanApi) return loadedSopanApi;
  if (typeof globalThis !== 'undefined') {
    const candidate = (globalThis as any).Sopan as SopanApi | undefined;
    if (candidate && typeof candidate.find === 'function') {
      loadedSopanApi = candidate;
      return candidate;
    }
  }
  return null;
}

export function ensureSopanSoftenScript(): Promise<void> {
  if (getSopanApi()) return Promise.resolve();
  if (typeof document === 'undefined') return Promise.resolve();
  if (softenLoadPromise) return softenLoadPromise;

  softenLoadPromise = new Promise<void>(resolve => {
    const existing = document.getElementById('sopan-soften-script') as HTMLScriptElement | null;
    if (existing) {
      if (getSopanApi()) {
        resolve();
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          getSopanApi();
          resolve();
        },
        { once: true }
      );
      existing.addEventListener('error', () => resolve(), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = 'sopan-soften-script';
    script.src = SOPAN_SOFTEN_URL;
    script.async = true;
    script.onload = () => {
      getSopanApi();
      resolve();
    };
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  return softenLoadPromise;
}

export function findSopanHitsInSlice(text: string, sentenceCtx?: ContextSentenceSlice): SopanHit[] {
  const api = getSopanApi();
  if (!api || !text) return [];
  const prefix = sentenceCtx?.prefix || '';
  const suffix = sentenceCtx?.suffix || '';
  if (!prefix && !suffix) return api.find(text);

  const evalText = (prefix ? `${prefix} ` : '') + text + (suffix ? ` ${suffix}` : '');
  const offset = prefix ? prefix.length + 1 : 0;
  const endLimit = offset + text.length;
  return api
    .find(evalText)
    .filter(h => h.start >= offset && h.end <= endLimit)
    .map(h => ({ ...h, start: h.start - offset, end: h.end - offset }));
}

function buildSopanOriginalSegments(
  fullText: string,
  visibleLen: number,
  sentenceCtx?: ContextSentenceSlice
): { segments: OriginalHighlightSegment[]; hasMatches: boolean } {
  const hits = findSopanHitsInSlice(fullText, sentenceCtx);
  const shown = fullText.slice(0, visibleLen);
  if (hits.length === 0) {
    return { segments: [{ text: shown, highlighted: false }], hasMatches: false };
  }

  const segments: OriginalHighlightSegment[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start >= visibleLen) break;
    if (h.start > cursor) {
      segments.push({ text: shown.slice(cursor, h.start), highlighted: false });
    }
    const endClamped = Math.min(h.end, visibleLen);
    if (endClamped > h.start) {
      segments.push({ text: shown.slice(h.start, endClamped), highlighted: true });
    }
    cursor = endClamped;
  }
  if (cursor < visibleLen) {
    segments.push({ text: shown.slice(cursor), highlighted: false });
  }
  return { segments, hasMatches: true };
}

function resolveSopanDisplayLine(
  text: string,
  sentenceCtx?: ContextSentenceSlice
): {
  displayText: string;
  spans: Array<{ start: number; end: number }>;
  hasMatches: boolean;
} {
  const hits = findSopanHitsInSlice(text, sentenceCtx);
  if (hits.length === 0) {
    return { displayText: text, spans: [], hasMatches: false };
  }

  let displayText = '';
  let last = 0;
  const spans: Array<{ start: number; end: number }> = [];
  for (const h of hits) {
    displayText += text.slice(last, h.start);
    const start = displayText.length;
    displayText += h.word;
    spans.push({ start, end: displayText.length });
    last = h.end;
  }
  displayText += text.slice(last);
  return { displayText, spans, hasMatches: true };
}

function renderSopanSansFrame(rc: SpecialPresetRenderContext): void {
  const cfg: SopanSansSpecialConfig = {
    ...DEFAULT_SOPAN_SANS_CONFIG,
    ...(rc.renderConfig.specialPresets?.sopanSans || {}),
  };

  renderContextualFontFrame(rc, cfg, {
    cacheKey: 'sopan',
    fontLabel: 'Sopan Sans',
    fontFaceFamily: SOPAN_FONT_FACE,
    heroFontStack: SOPAN_FONT_STACK,
    defaultHeaderRight: 'Indonesian & English',
    defaultUnderlineLight: '#c9323a',
    defaultUnderlineDark: '#ff4f5e',
    strikethroughOriginal: cfg.strikethroughOriginal,
    buildOriginalSegments: buildSopanOriginalSegments,
    resolveDisplayLine: resolveSopanDisplayLine,
  });
}

const SopanSansSettingsPanel: React.FC<SpecialPresetSettingsProps> = props => {
  const sp = props.config.specialPresets || createDefaultSpecialPresetsConfig();
  const cfg: SopanSansSpecialConfig = {
    ...DEFAULT_SOPAN_SANS_CONFIG,
    ...(sp.sopanSans || {}),
  };

  const update = (patch: Partial<SopanSansSpecialConfig>) => {
    props.setConfig({
      ...props.config,
      specialPresets: {
        ...sp,
        sopanSans: { ...cfg, ...patch },
      },
    });
  };

  return (
    <ContextSansCommonControls
      title="Sopan Sans"
      badge="calt + ccmp"
      defaultUnderlineColor={DEFAULT_SOPAN_SANS_CONFIG.underlineColor}
      cfg={cfg}
      update={update}
      sharedProps={props}
      extraOriginalControls={
        <SpecialToggleRow
          label="Strikethrough Original Words"
          description="Cross out softened words on the original line"
          checked={cfg.strikethroughOriginal}
          onChange={val => update({ strikethroughOriginal: val })}
        />
      }
    />
  );
};

export const sopanSansPreset: SpecialPresetDefinition = {
  id: 'special_sopan_sans',
  label: 'Sopan Sans ✨',
  shortLabel: 'Sopan Sans',
  description:
    'Editorial lyric visualizer inspired by sopansans.clarissabuilds.com using SopanSans.woff2 to soften Indonesian & English curse words with original text underneath.',
  recommendedFps: 60,
  bitrateMultiplier: 1.0,
  renderFrame: renderSopanSansFrame,
  SettingsPanel: SopanSansSettingsPanel,
  preloadAssets: async config => {
    await Promise.allSettled([
      ensureContextFontRegistered(
        SOPAN_FONT_FACE,
        SOPAN_FONT_URL,
        'AaBbZz what the fuck ah anjing lu this shit is annoying'
      ),
      ensureSopanSoftenScript(),
      preloadContextMarkImage(config.specialPresets?.sopanSans?.markImage),
    ]);
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.sopanSans && typeof rawSpecialPresets.sopanSans === 'object'
        ? rawSpecialPresets.sopanSans
        : {};
    return {
      sopanSans: {
        ...sanitizeContextSansBaseConfig(src, DEFAULT_SOPAN_SANS_CONFIG),
        strikethroughOriginal:
          src.strikethroughOriginal !== undefined
            ? Boolean(src.strikethroughOriginal)
            : DEFAULT_SOPAN_SANS_CONFIG.strikethroughOriginal,
      } satisfies SopanSansSpecialConfig,
    };
  },
};
