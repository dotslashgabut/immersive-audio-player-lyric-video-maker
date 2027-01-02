import React, { useEffect, useRef, useState } from 'react';
import { FileText, Info, RefreshCw, Trash2, Type, Upload } from '../components/Icons';
import { fontGroups, verifyBundledFontListWithFallback } from '../utils/fonts';
import {
  ContextSansCommonControls,
  ensureInterBaseFont,
  PLAIN_CONTEXT_FONT_FAMILY,
  preloadContextMarkImage,
  renderContextualFontFrame,
  sanitizeContextSansBaseConfig,
  type ContextSentenceSlice,
  type OriginalHighlightSegment,
} from './contextSansCore';
import { SpecialToggleRow } from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_CUSTOM_CONTEXT_CONFIG,
  type CustomContextFontChoice,
  type CustomContextMatchMode,
  type CustomContextSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

export interface CustomHit {
  start: number;
  end: number;
  typed: string;
  replacement: string | null;
}

interface CompiledCustomRules {
  cacheKey: string;
  triggerCount: number;
  triggerRegex: RegExp | null;
  matchRegex: RegExp | null;
  whitelistRegex: RegExp | null;
  pairLookup: Map<string, string>;
  caseSensitive: boolean;
}

let lastCompiledRules: CompiledCustomRules | null = null;
const MAX_CUSTOM_HITS_CACHE = 128;
let customHitsCacheKey = '';
const customHitsCache = new Map<string, CustomHit[]>();

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseWordList(raw: string): string[] {
  if (!raw) return [];
  const parts = raw
    .split(/[\n,]+/)
    .map(s => s.trim())
    .filter(Boolean);
  return Array.from(new Set(parts));
}

function parseWordPairs(raw: string): Array<{ find: string; replace: string }> {
  if (!raw) return [];
  const out: Array<{ find: string; replace: string }> = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const sepMatch = line.match(/\s*(?:=>|->|=)\s*/);
    if (!sepMatch || sepMatch.index === undefined) continue;
    const find = line.slice(0, sepMatch.index).trim();
    const replace = line.slice(sepMatch.index + sepMatch[0].length).trim();
    if (find) {
      out.push({ find, replace });
    }
  }
  return out;
}

function buildPatternRegex(
  terms: string[],
  caseSensitive: boolean,
  wholeWordOnly: boolean,
  global: boolean
): RegExp | null {
  if (terms.length === 0) return null;
  const sorted = [...terms].sort((a, b) => b.length - a.length);
  const flags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}u`;
  try {
    const body = sorted
      .map(t => {
        // Allow flexible whitespace inside multi-word phrases
        const escaped = escapeRegexLiteral(t).replace(/\s+/g, '\\s+');
        if (!wholeWordOnly) return escaped;
        // Apply word boundaries only on sides that start/end with a word char
        // so emojis and symbols (e.g. 🔥, ❤️) still match even when attached to words.
        const lead = /^[\p{L}\p{N}_]/u.test(t) ? '(?<![\\p{L}\\p{N}_])' : '';
        const trail = /[\p{L}\p{N}_]$/u.test(t) ? '(?![\\p{L}\\p{N}_])' : '';
        return `${lead}${escaped}${trail}`;
      })
      .join('|');
    return new RegExp(`(?:${body})`, flags);
  } catch {
    // Fallback without lookbehind if browser lacks Unicode lookbehind support
    const fallbackFlags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}`;
    const body = sorted
      .map(t => {
        const escaped = escapeRegexLiteral(t).replace(/\s+/g, '\\s+');
        if (!wholeWordOnly) return escaped;
        const lead = /^\w/.test(t) ? '\\b' : '';
        const trail = /\w$/.test(t) ? '\\b' : '';
        return `${lead}${escaped}${trail}`;
      })
      .join('|');
    return new RegExp(`(?:${body})`, fallbackFlags);
  }
}

function getCompiledRules(cfg: CustomContextSpecialConfig): CompiledCustomRules {
  const isCharMode = cfg.matchMode === 'character';
  const rawList = isCharMode ? cfg.charList : cfg.wordlist;
  const rawPairs = isCharMode ? cfg.charPairs : cfg.wordPairs;
  const key = `${cfg.matchMode}\0${rawList}\0${rawPairs}\0${cfg.whitelist}\0${cfg.contextTriggers}\0${cfg.caseSensitive ? 1 : 0}\0${cfg.wholeWordOnly ? 1 : 0}`;
  if (lastCompiledRules && lastCompiledRules.cacheKey === key) {
    return lastCompiledRules;
  }

  const triggers = parseWordList(cfg.contextTriggers);
  const activeList = parseWordList(rawList);
  const whitelist = parseWordList(cfg.whitelist);
  const pairs = parseWordPairs(rawPairs);

  const pairLookup = new Map<string, string>();
  const allTerms: string[] = [];
  const seenKeys = new Set<string>();

  for (const p of pairs) {
    const norm = isCharMode ? p.find : p.find.replace(/\s+/g, ' ');
    const k = cfg.caseSensitive ? norm : norm.toLowerCase();
    pairLookup.set(k, p.replace);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      allTerms.push(norm);
    }
  }
  for (const w of activeList) {
    const norm = isCharMode ? w : w.replace(/\s+/g, ' ');
    const k = cfg.caseSensitive ? norm : norm.toLowerCase();
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      allTerms.push(norm);
    }
  }

  const compiled: CompiledCustomRules = {
    cacheKey: key,
    triggerCount: triggers.length,
    triggerRegex: buildPatternRegex(triggers, cfg.caseSensitive, cfg.wholeWordOnly, false),
    matchRegex: buildPatternRegex(allTerms, cfg.caseSensitive, isCharMode ? false : cfg.wholeWordOnly, true),
    whitelistRegex: buildPatternRegex(whitelist, cfg.caseSensitive, cfg.wholeWordOnly, true),
    pairLookup,
    caseSensitive: cfg.caseSensitive,
  };
  lastCompiledRules = compiled;
  if (customHitsCacheKey !== key) {
    customHitsCache.clear();
    customHitsCacheKey = key;
  }
  return compiled;
}

export function findCustomHitsInSlice(
  text: string,
  cfg: CustomContextSpecialConfig,
  sentenceCtx?: ContextSentenceSlice
): CustomHit[] {
  if (!text) return [];
  const rules = getCompiledRules(cfg);
  if (!rules.matchRegex) return [];

  const prefix = sentenceCtx?.prefix || '';
  const suffix = sentenceCtx?.suffix || '';
  const hitKey = `${prefix}\0${text}\0${suffix}`;
  const cachedHits = customHitsCache.get(hitKey);
  if (cachedHits) return cachedHits;

  const evalSentence = (prefix ? `${prefix} ` : '') + text + (suffix ? ` ${suffix}` : '');

  if (rules.triggerRegex) {
    if (!rules.triggerRegex.test(evalSentence)) {
      if (customHitsCache.size >= MAX_CUSTOM_HITS_CACHE) {
        const firstKey = customHitsCache.keys().next().value;
        if (firstKey !== undefined) customHitsCache.delete(firstKey);
      }
      customHitsCache.set(hitKey, []);
      return [];
    }
  }

  const blockedRanges: Array<[number, number]> = [];
  if (rules.whitelistRegex) {
    const offset = prefix ? prefix.length + 1 : 0;
    const endLimit = offset + text.length;
    rules.whitelistRegex.lastIndex = 0;
    let wm: RegExpExecArray | null;
    while ((wm = rules.whitelistRegex.exec(evalSentence)) !== null) {
      if (!wm[0]) {
        rules.whitelistRegex.lastIndex++;
        continue;
      }
      const wStart = wm.index;
      const wEnd = wm.index + wm[0].length;
      if (wEnd > offset && wStart < endLimit) {
        blockedRanges.push([Math.max(0, wStart - offset), Math.min(text.length, wEnd - offset)]);
      }
    }
  }

  const hits: CustomHit[] = [];
  rules.matchRegex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = rules.matchRegex.exec(text)) !== null) {
    const matched = m[0];
    if (!matched) {
      rules.matchRegex.lastIndex++;
      continue;
    }
    const mStart = m.index;
    const mEnd = m.index + matched.length;
    if (blockedRanges.length > 0 && blockedRanges.some(([b0, b1]) => mStart < b1 && mEnd > b0)) {
      continue;
    }
    const normMatched = matched.replace(/\s+/g, ' ');
    const lookupKey = rules.caseSensitive ? normMatched : normMatched.toLowerCase();
    const replacement = rules.pairLookup.has(lookupKey) ? (rules.pairLookup.get(lookupKey) ?? '') : null;
    hits.push({
      start: mStart,
      end: mEnd,
      typed: matched,
      replacement,
    });
  }
  if (customHitsCache.size >= MAX_CUSTOM_HITS_CACHE) {
    const firstKey = customHitsCache.keys().next().value;
    if (firstKey !== undefined) customHitsCache.delete(firstKey);
  }
  customHitsCache.set(hitKey, hits);
  return hits;
}

function resolveCustomDisplayLine(
  text: string,
  cfg: CustomContextSpecialConfig,
  sentenceCtx?: ContextSentenceSlice
): {
  displayText: string;
  spans: Array<{ start: number; end: number }>;
  hasMatches: boolean;
} {
  const hits = findCustomHitsInSlice(text, cfg, sentenceCtx);
  if (hits.length === 0) {
    return { displayText: text, spans: [], hasMatches: false };
  }

  let displayText = '';
  let last = 0;
  const spans: Array<{ start: number; end: number }> = [];
  for (const h of hits) {
    displayText += text.slice(last, h.start);
    const start = displayText.length;
    const outWord = h.replacement !== null ? h.replacement : h.typed;
    displayText += outWord;
    if (displayText.length > start) {
      spans.push({ start, end: displayText.length });
    }
    last = h.end;
  }
  displayText += text.slice(last);
  return { displayText, spans, hasMatches: true };
}

function buildCustomOriginalSegments(
  fullText: string,
  visibleLen: number,
  cfg: CustomContextSpecialConfig,
  sentenceCtx?: ContextSentenceSlice
): { segments: OriginalHighlightSegment[]; hasMatches: boolean } {
  const hits = findCustomHitsInSlice(fullText, cfg, sentenceCtx);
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

function resolveCustomContextFontStack(
  fontChoice: CustomContextFontChoice,
  customFontName: string | null,
  appFontFamily?: string
): string {
  switch (fontChoice) {
    case 'space':
      return '"Space Grotesk", "Inter", ui-sans-serif, system-ui, sans-serif';
    case 'serif':
      return '"Playfair Display", "Gelasio", Georgia, serif';
    case 'mono':
      return '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    case 'custom':
      if (appFontFamily === 'CustomFont' && customFontName) {
        return '"CustomFont", "Inter", ui-sans-serif, sans-serif';
      }
      if (appFontFamily) return appFontFamily;
      if (customFontName) return '"CustomFont", "Inter", ui-sans-serif, sans-serif';
      return PLAIN_CONTEXT_FONT_FAMILY;
    case 'inter':
    default:
      return PLAIN_CONTEXT_FONT_FAMILY;
  }
}

function renderCustomContextFrame(rc: SpecialPresetRenderContext): void {
  const cfg: CustomContextSpecialConfig = {
    ...DEFAULT_CUSTOM_CONTEXT_CONFIG,
    ...(rc.renderConfig.specialPresets?.customContext || {}),
  };

  const title = cfg.customTitle?.trim() || 'Custom Context';
  const fontStack = resolveCustomContextFontStack(
    cfg.fontChoice,
    rc.customFontName,
    rc.renderConfig.fontFamily
  );
  const triggerCount = getCompiledRules(cfg).triggerCount;
  const headerRight =
    triggerCount > 0
      ? `Context-triggered (${triggerCount} ${triggerCount === 1 ? 'trigger' : 'triggers'})`
      : cfg.matchMode === 'character'
        ? 'Custom character rules'
        : 'Custom wordlist & word pairing';

  renderContextualFontFrame(rc, cfg, {
    cacheKey: `custom-context-${cfg.fontChoice}`,
    fontLabel: title,
    fontFaceFamily: 'Inter',
    heroFontStack: fontStack,
    heroDisplayFont: fontStack,
    defaultHeaderRight: headerRight,
    defaultUnderlineLight: '#8b5cf6',
    defaultUnderlineDark: '#a78bfa',
    strikethroughOriginal: cfg.strikethroughOriginal,
    buildOriginalSegments: (fullText, visibleLen, sentenceCtx) =>
      buildCustomOriginalSegments(fullText, visibleLen, cfg, sentenceCtx),
    resolveDisplayLine: (text, sentenceCtx) => resolveCustomDisplayLine(text, cfg, sentenceCtx),
  });
}

const FONT_CHOICE_OPTIONS: ReadonlyArray<{ id: CustomContextFontChoice; label: string; preview?: string }> = [
  { id: 'inter', label: 'Inter', preview: '"Inter", sans-serif' },
  { id: 'space', label: 'Space Grotesk', preview: '"Space Grotesk", sans-serif' },
  { id: 'serif', label: 'Serif', preview: '"Playfair Display", Georgia, serif' },
  { id: 'mono', label: 'Mono', preview: '"JetBrains Mono", monospace' },
  { id: 'custom', label: 'Custom / App Font' },
];

/** Debounced textarea that avoids re-rendering App/RenderSettings on every keystroke. */
const DebouncedTextarea: React.FC<{
  value: string;
  onCommit: (next: string) => void;
  rows: number;
  placeholder?: string;
  ariaLabel: string;
  title?: string;
  mono?: boolean;
}> = ({ value, onCommit, rows, placeholder, ariaLabel, title, mono }) => {
  const [draft, setDraft] = useState(value);
  const timerRef = useRef<number | null>(null);
  const latestCommitRef = useRef(onCommit);
  latestCommitRef.current = onCommit;

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setDraft(next);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      latestCommitRef.current(next);
    }, 150);
  };

  const handleBlur = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      latestCommitRef.current(draft);
    }
  };

  return (
    <textarea
      rows={rows}
      aria-label={ariaLabel}
      title={title}
      value={draft}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={placeholder}
      className={`w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs ${
        mono ? 'font-mono ' : ''
      }text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500 resize-y`}
    />
  );
};

const CustomContextSettingsPanel: React.FC<SpecialPresetSettingsProps> = props => {
  const fontInputRef = useRef<HTMLInputElement>(null);
  const contextTriggersFileRef = useRef<HTMLInputElement>(null);
  const wordlistFileRef = useRef<HTMLInputElement>(null);
  const wordPairsFileRef = useRef<HTMLInputElement>(null);
  const charListFileRef = useRef<HTMLInputElement>(null);
  const charPairsFileRef = useRef<HTMLInputElement>(null);
  const whitelistFileRef = useRef<HTMLInputElement>(null);
  const sp = props.config.specialPresets || createDefaultSpecialPresetsConfig();
  const cfg: CustomContextSpecialConfig = {
    ...DEFAULT_CUSTOM_CONTEXT_CONFIG,
    ...(sp.customContext || {}),
  };
  const isCharMode = cfg.matchMode === 'character';

  const update = (patch: Partial<CustomContextSpecialConfig>) => {
    props.setConfig({
      ...props.config,
      specialPresets: {
        ...sp,
        customContext: { ...cfg, ...patch },
      },
    });
  };

  const handleLoadTextFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'contextTriggers' | 'wordlist' | 'wordPairs' | 'charList' | 'charPairs' | 'whitelist',
    maxLen: number
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      if (typeof ev.target?.result === 'string') {
        const cleaned = ev.target.result
          .replace(/^\uFEFF/, '')
          .replace(/\r\n?/g, '\n')
          .trim()
          .slice(0, maxLen);
        update({ [field]: cleaned });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <ContextSansCommonControls
      title="Custom Context"
      badge="Custom Rules"
      defaultUnderlineColor={DEFAULT_CUSTOM_CONTEXT_CONFIG.underlineColor}
      cfg={cfg}
      update={update}
      sharedProps={props}
      extraHeader={
        <div className="space-y-3 bg-zinc-800/30 border border-white/5 rounded-lg p-2.5">
          {/* Bidirectional Sync with Audio Censor tab */}
          {(props.onSyncFromAudioCensor || props.onSyncToAudioCensor) && (
            <div className="flex items-center justify-between gap-1.5 pb-2 border-b border-white/5">
              <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wide">
                Audio Censor Sync
              </span>
              <div className="flex items-center gap-1">
                {props.onSyncFromAudioCensor && (
                  <button
                    type="button"
                    onClick={props.onSyncFromAudioCensor}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/30 text-[10px] text-purple-200 transition-colors"
                    title="Pull wordlist, pairs, context triggers, and whitelist from Audio Censor tab"
                  >
                    <RefreshCw size={10} /> From Audio Censor
                  </button>
                )}
                {props.onSyncToAudioCensor && (
                  <button
                    type="button"
                    onClick={props.onSyncToAudioCensor}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/30 text-[10px] text-rose-200 transition-colors"
                    title="Push these Custom Context rules to Audio Censor tab"
                  >
                    <RefreshCw size={10} /> To Audio Censor
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Header Title */}
          <div className="space-y-1">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5">Header Title</span>
            <input
              type="text"
              aria-label="Custom Context Header Title"
              maxLength={40}
              value={cfg.customTitle}
              onChange={e => update({ customTitle: e.target.value })}
              placeholder="Custom Context"
              className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
            />
          </div>

          {/* Match Mode Tabs: Word / Phrase vs Characters */}
          <div className="space-y-1">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5">Target Mode</span>
            <div className="grid grid-cols-2 gap-1 bg-zinc-900/70 p-1 rounded-lg border border-white/10">
              {(
                [
                  { id: 'word', label: 'Word / Phrase' },
                  { id: 'character', label: 'Characters' },
                ] as ReadonlyArray<{ id: CustomContextMatchMode; label: string }>
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => update({ matchMode: tab.id })}
                  className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-all ${
                    cfg.matchMode === tab.id
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Main Context Triggers */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <span
                className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1 cursor-help"
                title="Optional context words/phrases (comma or new line). When filled, wordlist & pairing rules only trigger on sentences containing at least one context word."
              >
                Main Context Trigger (Optional)
                <Info size={11} className="text-zinc-500 shrink-0" />
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={contextTriggersFileRef}
                  type="file"
                  accept=".txt,text/plain"
                  onChange={e => handleLoadTextFile(e, 'contextTriggers', 10000)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => contextTriggersFileRef.current?.click()}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                  title="Load context triggers from .txt file"
                >
                  <FileText size={10} /> Load .txt
                </button>
              </div>
            </div>
            <DebouncedTextarea
              rows={2}
              ariaLabel="Main Context Triggers"
              value={cfg.contextTriggers}
              onCommit={val => update({ contextTriggers: val })}
              placeholder="Empty = always active. e.g. government, politics, AI, future"
            />
          </div>

          {!isCharMode ? (
            <>
              {/* Custom Wordlist */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5">
                    Custom Wordlist (Words / Phrases)
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={wordlistFileRef}
                      type="file"
                      accept=".txt,text/plain"
                      onChange={e => handleLoadTextFile(e, 'wordlist', 20000)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => wordlistFileRef.current?.click()}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                      title="Load wordlist from .txt file"
                    >
                      <FileText size={10} /> Load .txt
                    </button>
                  </div>
                </div>
                <DebouncedTextarea
                  rows={2}
                  ariaLabel="Custom Wordlist"
                  value={cfg.wordlist}
                  onCommit={val => update({ wordlist: val })}
                  placeholder="love, let that sink in, good night (comma or new line)"
                />
              </div>

              {/* Custom Word Pairs */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1 cursor-help"
                    title="One pair per line using =>, ->, or = (e.g. bad => good, bad -> good, bad = good)"
                  >
                    Custom Pairing Words (Replace)
                    <Info size={11} className="text-zinc-500 shrink-0" />
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={wordPairsFileRef}
                      type="file"
                      accept=".txt,text/plain"
                      onChange={e => handleLoadTextFile(e, 'wordPairs', 30000)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => wordPairsFileRef.current?.click()}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                      title="Load word pairs from .txt file (one pair per line using =>, ->, or =)"
                    >
                      <FileText size={10} /> Load .txt
                    </button>
                  </div>
                </div>
                <DebouncedTextarea
                  rows={3}
                  mono
                  ariaLabel="Custom Word Pairs"
                  title="One pair per line using =>, ->, or ="
                  value={cfg.wordPairs}
                  onCommit={val => update({ wordPairs: val })}
                  placeholder={'bad => good\nwhat the heck => what the fudge\nphrase => replacement'}
                />
              </div>
            </>
          ) : (
            <>
              {/* Custom Characters List */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1 cursor-help"
                    title="Characters or multi-character sequences to mark/highlight anywhere inside words (comma or new line separated)"
                  >
                    Custom Characters (Mark / Highlight)
                    <Info size={11} className="text-zinc-500 shrink-0" />
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={charListFileRef}
                      type="file"
                      accept=".txt,text/plain"
                      onChange={e => handleLoadTextFile(e, 'charList', 10000)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => charListFileRef.current?.click()}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                      title="Load character list from .txt file"
                    >
                      <FileText size={10} /> Load .txt
                    </button>
                  </div>
                </div>
                <DebouncedTextarea
                  rows={2}
                  mono
                  ariaLabel="Custom Characters"
                  value={cfg.charList}
                  onCommit={val => update({ charList: val })}
                  placeholder="a, e, i, o, u, ng, ch (comma or new line)"
                />
              </div>

              {/* Custom Character Pairs */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1 cursor-help"
                    title="Replace characters or character sequences anywhere in text. One pair per line using =>, ->, or ="
                  >
                    Character Pairs (Replace)
                    <Info size={11} className="text-zinc-500 shrink-0" />
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={charPairsFileRef}
                      type="file"
                      accept=".txt,text/plain"
                      onChange={e => handleLoadTextFile(e, 'charPairs', 15000)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => charPairsFileRef.current?.click()}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                      title="Load character pairs from .txt file (one pair per line using =>, ->, or =)"
                    >
                      <FileText size={10} /> Load .txt
                    </button>
                  </div>
                </div>
                <DebouncedTextarea
                  rows={3}
                  mono
                  ariaLabel="Character Pairs"
                  title="One pair per line using =>, ->, or ="
                  value={cfg.charPairs}
                  onCommit={val => update({ charPairs: val })}
                  placeholder={'a => 4\ne => 3\ni => 1\no => 0\nng => ŋ'}
                />
              </div>
            </>
          )}

          {/* Whitelist / Exceptions */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <span
                className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1 cursor-help"
                title="Words or phrases listed here will never be marked or replaced (even if they contain a wordlist/pair word)"
              >
                Whitelist / Exceptions (Optional)
                <Info size={11} className="text-zinc-500 shrink-0" />
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={whitelistFileRef}
                  type="file"
                  accept=".txt,text/plain"
                  onChange={e => handleLoadTextFile(e, 'whitelist', 20000)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => whitelistFileRef.current?.click()}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
                  title="Load whitelist / exceptions from .txt file"
                >
                  <FileText size={10} /> Load .txt
                </button>
              </div>
            </div>
            <DebouncedTextarea
              rows={2}
              ariaLabel="Whitelist Exceptions"
              title="Comma or new line separated words/phrases to exclude from marking or replacement"
              value={cfg.whitelist}
              onCommit={val => update({ whitelist: val })}
              placeholder="e.g. not bad, self love (comma or new line)"
            />
          </div>

          {/* Match Options */}
          <div className="space-y-1.5">
            {!isCharMode && (
              <SpecialToggleRow
                label="Whole Word Only"
                description="Avoid matching inside larger words"
                checked={cfg.wholeWordOnly}
                onChange={val => update({ wholeWordOnly: val })}
              />
            )}
            <SpecialToggleRow
              label="Case Sensitive"
              description="Match exact uppercase/lowercase"
              checked={cfg.caseSensitive}
              onChange={val => update({ caseSensitive: val })}
            />
          </div>

          {/* Font Family & Custom Font Upload */}
          <div className="space-y-1.5 pt-1 border-t border-white/5">
            <span className="text-[10px] text-zinc-500 font-bold uppercase ml-0.5 flex items-center gap-1">
              <Type size={11} /> Font Family
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {FONT_CHOICE_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ fontChoice: opt.id })}
                  style={opt.preview ? { fontFamily: opt.preview } : undefined}
                  className={`px-2 py-1.5 rounded-lg text-[10px] font-medium border transition-all truncate ${
                    opt.id === 'custom' ? 'col-span-2' : ''
                  } ${
                    cfg.fontChoice === opt.id
                      ? 'bg-purple-600 border-purple-500 text-white'
                      : 'bg-zinc-800/50 border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  {opt.id === 'custom' && props.config.fontFamily === 'CustomFont' && props.customFontName
                    ? `Custom: ${props.customFontName}`
                    : opt.label}
                </button>
              ))}
            </div>

            {cfg.fontChoice === 'custom' && (
              <div className="space-y-1 pt-0.5">
                <span className="text-[10px] text-zinc-400 font-medium ml-0.5 block">
                  App Font List
                </span>
                <select
                  aria-label="App Font Family"
                  value={props.config.fontFamily || 'ui-sans-serif, system-ui, sans-serif'}
                  onChange={e => {
                    const nextFont = e.target.value;
                    props.setConfig({
                      ...props.config,
                      fontFamily: nextFont,
                      specialPresets: {
                        ...sp,
                        customContext: { ...cfg, fontChoice: 'custom' },
                      },
                    });
                    if (nextFont !== 'CustomFont') {
                      void verifyBundledFontListWithFallback([nextFont]);
                      if (typeof document !== 'undefined' && document.fonts?.load) {
                        void document.fonts.load(`400 36px ${nextFont}`, 'AaBbZz').catch(() => {});
                      }
                    }
                  }}
                  className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
                >
                  {props.customFontName && (
                    <optgroup label="Uploaded Custom Font">
                      <option value="CustomFont">✨ {props.customFontName}</option>
                    </optgroup>
                  )}
                  {fontGroups.map(group => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map(f => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}

            <input
              ref={fontInputRef}
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              onChange={e => {
                props.onFontUpload(e);
                update({ fontChoice: 'custom' });
              }}
              className="hidden"
            />
            {props.customFontName ? (
              <div className="flex items-center gap-2 bg-zinc-900/70 border border-purple-500/30 rounded-lg px-2.5 py-1.5">
                <Type size={12} className="text-purple-400 shrink-0" />
                <span className="text-[11px] text-purple-300 font-medium truncate flex-1">
                  {props.customFontName}
                </span>
                <button
                  type="button"
                  onClick={() => fontInputRef.current?.click()}
                  className="p-1 rounded hover:bg-white/10 text-zinc-300 hover:text-white transition-colors"
                  title="Change Custom Font"
                  aria-label="Change Custom Font"
                >
                  <RefreshCw size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    props.onClearCustomFont();
                    if (cfg.fontChoice === 'custom') update({ fontChoice: 'inter' });
                  }}
                  className="p-1 text-zinc-500 hover:text-red-400 transition-colors"
                  title="Remove Custom Font"
                  aria-label="Remove Custom Font"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fontInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-1.5 bg-zinc-800/50 border border-dashed border-white/15 hover:border-purple-500/50 rounded-lg px-2.5 py-2 text-zinc-400 hover:text-purple-300 transition-colors"
              >
                <Upload size={12} />
                <span className="text-[11px]">Upload Custom Font (.ttf, .otf, .woff2)</span>
              </button>
            )}
          </div>
        </div>
      }
      extraOriginalControls={
        <SpecialToggleRow
          label="Strikethrough Original Words"
          description="Cross out matched/replaced words on the original line"
          checked={cfg.strikethroughOriginal}
          onChange={val => update({ strikethroughOriginal: val })}
        />
      }
    />
  );
};

export const customContextPreset: SpecialPresetDefinition = {
  id: 'special_custom_context',
  label: 'Custom Context ✨',
  shortLabel: 'Custom Context',
  description:
    'Fully customizable editorial lyric visualizer with your own wordlist, word-replacement pairs, optional context triggers, custom font, and underline/censor/emoji/image marks.',
  recommendedFps: 60,
  bitrateMultiplier: 1.0,
  renderFrame: renderCustomContextFrame,
  SettingsPanel: CustomContextSettingsPanel,
  preloadAssets: async config => {
    const markImage = config.specialPresets?.customContext?.markImage;
    await Promise.allSettled([
      ensureInterBaseFont(),
      preloadContextMarkImage(markImage),
    ]);
  },
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src =
      rawSpecialPresets?.customContext && typeof rawSpecialPresets.customContext === 'object'
        ? rawSpecialPresets.customContext
        : {};
    const validFonts: readonly CustomContextFontChoice[] = ['inter', 'space', 'serif', 'mono', 'custom'];
    const validMatchModes: readonly CustomContextMatchMode[] = ['word', 'character'];
    return {
      customContext: {
        ...sanitizeContextSansBaseConfig(src, DEFAULT_CUSTOM_CONTEXT_CONFIG),
        matchMode: validMatchModes.includes(src.matchMode)
          ? src.matchMode
          : DEFAULT_CUSTOM_CONTEXT_CONFIG.matchMode,
        wordlist:
          typeof src.wordlist === 'string'
            ? src.wordlist.slice(0, 20000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.wordlist,
        wordPairs:
          typeof src.wordPairs === 'string'
            ? src.wordPairs.slice(0, 30000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.wordPairs,
        charList:
          typeof src.charList === 'string'
            ? src.charList.slice(0, 10000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.charList,
        charPairs:
          typeof src.charPairs === 'string'
            ? src.charPairs.slice(0, 15000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.charPairs,
        whitelist:
          typeof src.whitelist === 'string'
            ? src.whitelist.slice(0, 20000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.whitelist,
        contextTriggers:
          typeof src.contextTriggers === 'string'
            ? src.contextTriggers.slice(0, 10000)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.contextTriggers,
        caseSensitive:
          src.caseSensitive !== undefined
            ? Boolean(src.caseSensitive)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.caseSensitive,
        wholeWordOnly:
          src.wholeWordOnly !== undefined
            ? Boolean(src.wholeWordOnly)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.wholeWordOnly,
        strikethroughOriginal:
          src.strikethroughOriginal !== undefined
            ? Boolean(src.strikethroughOriginal)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.strikethroughOriginal,
        customTitle:
          typeof src.customTitle === 'string'
            ? src.customTitle.slice(0, 40)
            : DEFAULT_CUSTOM_CONTEXT_CONFIG.customTitle,
        fontChoice: validFonts.includes(src.fontChoice)
          ? src.fontChoice
          : DEFAULT_CUSTOM_CONTEXT_CONFIG.fontChoice,
      } satisfies CustomContextSpecialConfig,
    };
  },
};
