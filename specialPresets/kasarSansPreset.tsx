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
  DEFAULT_KASAR_SANS_CONFIG,
  type KasarSansMode,
  type KasarSansSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

const KASAR_FONT_FACE = 'Kasar Sans';
const KASAR_FONT_URL = './fonts/kasar-sans/KasarSans.woff2';
const KASAR_FONT_STACK = '"Kasar Sans", "Inter", system-ui, sans-serif';
const KASAR_JS_URL = './fonts/kasar-sans/kasar.js';

interface KasarHit {
  typed: string;
  out: string;
  start: number;
  end: number;
  changed: boolean;
}

interface KasarApi {
  roughen: (text: string, mode?: KasarSansMode) => string;
  find: (text: string, mode?: KasarSansMode) => KasarHit[];
  analyze: (text: string, mode?: KasarSansMode) => { text: string; hits: KasarHit[] };
}

let kasarLoadPromise: Promise<void> | null = null;
let loadedKasarApi: KasarApi | null = null;

function getKasarApi(): KasarApi | null {
  if (loadedKasarApi) return loadedKasarApi;
  if (typeof globalThis !== 'undefined') {
    const candidate = (globalThis as any).Kasar as KasarApi | undefined;
    if (candidate && typeof candidate.find === 'function') {
      loadedKasarApi = candidate;
      return candidate;
    }
  }
  return null;
}

export function ensureKasarScript(): Promise<void> {
  if (getKasarApi()) return Promise.resolve();
  if (typeof document === 'undefined') return Promise.resolve();
  if (kasarLoadPromise) return kasarLoadPromise;

  kasarLoadPromise = new Promise<void>(resolve => {
    const existing = document.getElementById('kasar-sans-script') as HTMLScriptElement | null;
    if (existing) {
      if (getKasarApi()) {
        resolve();
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          getKasarApi();
          resolve();
        },
        { once: true }
      );
      existing.addEventListener('error', () => resolve(), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = 'kasar-sans-script';
    script.src = KASAR_JS_URL;
    script.async = true;
    script.onload = () => {
      getKasarApi();
      resolve();
    };
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  return kasarLoadPromise;
}

export function findKasarHitsInSlice(
  text: string,
  mode: KasarSansMode,
  sentenceCtx?: ContextSentenceSlice
): KasarHit[] {
  const api = getKasarApi();
  if (!api || !text) return [];
  const prefix = sentenceCtx?.prefix || '';
  const suffix = sentenceCtx?.suffix || '';
  if (!prefix && !suffix) return api.find(text, mode).filter(h => h.changed);

  const evalText = (prefix ? `${prefix} ` : '') + text + (suffix ? ` ${suffix}` : '');
  const offset = prefix ? prefix.length + 1 : 0;
  const endLimit = offset + text.length;
  return api
    .find(evalText, mode)
    .filter(h => h.changed && h.start >= offset && h.end <= endLimit)
    .map(h => ({ ...h, start: h.start - offset, end: h.end - offset }));
}

function resolveKasarDisplayLine(
  text: string,
  mode: KasarSansMode,
  sentenceCtx?: ContextSentenceSlice
): { displayText: string; spans: Array<{ start: number; end: number }>; hasMatches: boolean } {
  const hits = findKasarHitsInSlice(text, mode, sentenceCtx);
  if (hits.length === 0) {
    return { displayText: text, spans: [], hasMatches: false };
  }

  let displayText = '';
  let last = 0;
  const spans: Array<{ start: number; end: number }> = [];
  for (const h of hits) {
    displayText += text.slice(last, h.start);
    const start = displayText.length;
    displayText += h.out;
    // Stealth mode (ss01) replaces words with NO underline squiggle
    if (mode !== 'stealth') {
      spans.push({ start, end: displayText.length });
    }
    last = h.end;
  }
  displayText += text.slice(last);
  return { displayText, spans, hasMatches: true };
}

function buildKasarOriginalSegments(
  fullText: string,
  visibleLen: number,
  mode: KasarSansMode,
  sentenceCtx?: ContextSentenceSlice
): { segments: OriginalHighlightSegment[]; hasMatches: boolean } {
  const hits = findKasarHitsInSlice(fullText, mode, sentenceCtx);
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

const KASAR_MODE_LABEL: Record<KasarSansMode, string> = {
  default: 'Balanced',
  stealth: 'Stealth (ss01)',
  chaos: 'Chaos (ss02)',
  puns: 'Puns Only (ss03)',
  flame: 'Flame (ss04)',
};

function renderKasarSansFrame(rc: SpecialPresetRenderContext): void {
  const cfg: KasarSansSpecialConfig = {
    ...DEFAULT_KASAR_SANS_CONFIG,
    ...(rc.renderConfig.specialPresets?.kasarSans || {}),
  };

  renderContextualFontFrame(rc, cfg, {
    cacheKey: `kasar-${cfg.kasarMode}`,
    fontLabel: 'Kasar Sans',
    fontFaceFamily: KASAR_FONT_FACE,
    heroFontStack: KASAR_FONT_STACK,
    defaultHeaderRight: `${KASAR_MODE_LABEL[cfg.kasarMode]} — Reverse of Sopan Sans`,
    defaultUnderlineLight: '#d11a42',
    defaultUnderlineDark: '#ff4d6d',
    underlineGradient: cfg.kasarMode === 'flame' ? ['#f97316', '#d11a42'] : undefined,
    strikethroughOriginal: cfg.strikethroughOriginal,
    buildOriginalSegments: (fullText, visibleLen, sentenceCtx) =>
      buildKasarOriginalSegments(fullText, visibleLen, cfg.kasarMode, sentenceCtx),
    resolveDisplayLine: (text, sentenceCtx) =>
      resolveKasarDisplayLine(text, cfg.kasarMode, sentenceCtx),
  });
}

const KasarSansSettingsPanel: React.FC<SpecialPresetSettingsProps> = props => {
  const sp = props.config.specialPresets || createDefaultSpecialPresetsConfig();
  const cfg: KasarSansSpecialConfig = {
    ...DEFAULT_KASAR_SANS_CONFIG,
    ...(sp.kasarSans || {}),
  };

  const update = (patch: Partial<KasarSansSpecialConfig>) => {
    props.setConfig({
      ...props.config,
      specialPresets: {
        ...sp,
        kasarSans: { ...cfg, ...patch },
      },
    });
  };

  return (
    <ContextSansCommonControls
      title="Kasar Sans"
      badge="calt + ss01–ss04"
      defaultUnderlineColor={DEFAULT_KASAR_SANS_CONFIG.underlineColor}
      cfg={cfg}
      update={update}
      sharedProps={props}
      extraHeader={
        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Kasar Mode</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'default', label: 'Balanced' },
                { id: 'stealth', label: 'Stealth' },
                { id: 'chaos', label: 'Chaos' },
                { id: 'puns', label: 'Puns Only' },
                { id: 'flame', label: 'Flame' },
              ] as ReadonlyArray<{ id: KasarSansMode; label: string }>
            ).map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => update({ kasarMode: m.id })}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-medium border transition-all ${
                  cfg.kasarMode === m.id
                    ? 'bg-purple-600 border-purple-500 text-white'
                    : 'bg-zinc-800/40 border-white/10 text-zinc-300 hover:border-white/25'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      }
      extraOriginalControls={
        <SpecialToggleRow
          label="Strikethrough Original Words"
          description="Cross out replaced words on the original line"
          checked={cfg.strikethroughOriginal}
          onChange={val => update({ strikethroughOriginal: val })}
        />
      }
    />
  );
};

export const kasarSansPreset: SpecialPresetDefinition = {
  id: 'special_kasar_sans',
  label: 'Kasar Sans ✨',
  shortLabel: 'Kasar Sans',
  description:
    'The reverse of Sopan Sans — turns polite Indonesian & English text into context-aware curses and regional puns with Balanced, Stealth, Chaos, Puns Only, and Flame modes.',
  recommendedFps: 60,
  bitrateMultiplier: 1.0,
  renderFrame: renderKasarSansFrame,
  SettingsPanel: KasarSansSettingsPanel,
  preloadAssets: async config => {
    await Promise.allSettled([
      ensureContextFontRegistered(
        KASAR_FONT_FACE,
        KASAR_FONT_URL,
        'ini bagus banget what the heck'
      ),
      ensureKasarScript(),
      preloadContextMarkImage(config.specialPresets?.kasarSans?.markImage),
    ]);
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.kasarSans && typeof rawSpecialPresets.kasarSans === 'object'
        ? rawSpecialPresets.kasarSans
        : {};
    const validModes: readonly KasarSansMode[] = ['default', 'stealth', 'chaos', 'puns', 'flame'];
    return {
      kasarSans: {
        ...sanitizeContextSansBaseConfig(src, DEFAULT_KASAR_SANS_CONFIG),
        kasarMode: validModes.includes(src.kasarMode)
          ? src.kasarMode
          : DEFAULT_KASAR_SANS_CONFIG.kasarMode,
        strikethroughOriginal:
          src.strikethroughOriginal !== undefined
            ? Boolean(src.strikethroughOriginal)
            : DEFAULT_KASAR_SANS_CONFIG.strikethroughOriginal,
      } satisfies KasarSansSpecialConfig,
    };
  },
};
