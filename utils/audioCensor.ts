import type { LyricLine } from '../types';
import {
  DEFAULT_CUSTOM_CONTEXT_CONFIG,
  type CustomContextMatchMode,
  type CustomContextSpecialConfig,
  type KasarSansMode,
} from '../specialPresets/types';
import {
  detectColrSquiggleCharRanges,
  ensureContextFontRegistered,
  type ContextSentenceSlice,
} from '../specialPresets/contextSansCore';
import { findCustomHitsInSlice } from '../specialPresets/customContextPreset';
import { ensureSopanSoftenScript, findSopanHitsInSlice } from '../specialPresets/sopanSansPreset';
import { ensureKasarScript, findKasarHitsInSlice } from '../specialPresets/kasarSansPreset';
import { SLOP_FONT_FACE, SLOP_FONT_STACK, SLOP_FONT_URL } from '../specialPresets/slopSansPreset';
import { SAWIT_FONT_FACE, SAWIT_FONT_STACK, SAWIT_FONT_URL } from '../specialPresets/sawitSansPreset';
import { audioBufferToWav } from './timelineAudioMixer';

// ── Types ────────────────────────────────────────────────────────────────────

export type AudioCensorPresetSource =
  | 'custom_context'
  | 'sopan_sans'
  | 'kasar_sans'
  | 'slop_sans'
  | 'sawit_sans'
  | 'manual';

export type BuiltinCensorSoundId =
  | 'mute'
  | 'beep'
  | 'beep_low'
  | 'noise'
  | 'siren'
  | 'radio_bleep'
  | 'scratch'
  | 'duck';

export type AudioCensorSoundId = BuiltinCensorSoundId | `custom:${string}`;

export type CustomSoundFitMode = 'trim' | 'loop' | 'full';

export interface CustomCensorSound {
  id: string;
  name: string;
  file: File;
  url: string;
  duration: number;
  size: number;
}

export interface AudioCensorConfig {
  presetSource: AudioCensorPresetSource;
  kasarMode: KasarSansMode;
  // Custom Context rule fields (mirrors CustomContextSpecialConfig)
  matchMode: CustomContextMatchMode;
  wordlist: string;
  wordPairs: string;
  charList: string;
  charPairs: string;
  whitelist: string;
  contextTriggers: string;
  caseSensitive: boolean;
  wholeWordOnly: boolean;
  // Manual word-block overrides ("lineIdx:wordIdx")
  manualIncludeIds: string[];
  manualExcludeIds: string[];
  // Replacement sound settings
  soundMode: 'single' | 'multi';
  singleSound: AudioCensorSoundId;
  multiSoundPool: AudioCensorSoundId[];
  randomSeed: number;
  beepFrequency: number; // Hz (400..2400)
  sfxVolume: number; // 0..1.5
  originalDuckLevel: number; // 0..1 (0 = full mute of original during censored block)
  paddingMs: number; // 0..200
  fadeMs: number; // 2..60
  mergeGapMs: number; // 0..250
  customSoundFitMode: CustomSoundFitMode;
}

export interface CensorWordBlock {
  id: string; // `${lineIndex}:${wordIndex}`
  lineIndex: number;
  wordIndex: number;
  text: string;
  startChar: number;
  endChar: number;
  startTime: number;
  endTime: number;
  ruleMatched: boolean;
  isCensored: boolean;
  status: 'rule' | 'manual' | 'excluded' | 'none';
}

export interface CensorLineBlock {
  lineIndex: number;
  text: string;
  startTime: number;
  endTime: number;
  hasWordTimestamps: boolean;
  words: CensorWordBlock[];
}

export interface CensorRegion {
  startTime: number;
  endTime: number;
  words: string[];
  soundId: AudioCensorSoundId;
}

export interface BuiltinSoundMeta {
  id: BuiltinCensorSoundId;
  label: string;
  shortLabel: string;
  description: string;
}

export const BUILTIN_CENSOR_SOUNDS: readonly BuiltinSoundMeta[] = [
  { id: 'mute', label: 'Blank / Mute', shortLabel: 'Mute', description: 'Complete silence (blank sound)' },
  { id: 'beep', label: 'Censor Beep (1kHz)', shortLabel: 'Beep', description: 'Classic broadcast TV bleep tone' },
  { id: 'noise', label: 'Static Noise', shortLabel: 'Noise', description: 'TV static / white-pink noise burst' },
  { id: 'siren', label: 'Siren Alarm', shortLabel: 'Siren', description: 'Wailing alert siren sweep' },
  { id: 'radio_bleep', label: 'Radio Squelch', shortLabel: 'Radio', description: 'Walkie-talkie chirp & static burst' },
  { id: 'scratch', label: 'Vinyl Scratch', shortLabel: 'Scratch', description: 'DJ record scratch effect' },
  { id: 'beep_low', label: 'Low Tone Bleep', shortLabel: 'Low Beep', description: 'Softer 480Hz retro censor tone' },
  { id: 'duck', label: 'Muffle / Duck', shortLabel: 'Muffle', description: 'Heavily ducked & muffled original audio' },
];

export const AUDIO_CENSOR_PRESET_OPTIONS: ReadonlyArray<{
  id: AudioCensorPresetSource;
  label: string;
  badge: string;
  description: string;
}> = [
  {
    id: 'custom_context',
    label: 'Custom Context',
    badge: 'Wordlist / Rules',
    description: 'Custom wordlist, word pairs, context triggers, and whitelist (same engine as Custom Context preset).',
  },
  {
    id: 'sopan_sans',
    label: 'Sopan Sans',
    badge: 'ID + EN Profanity',
    description: 'Automatically matches Indonesian & English curse words using Sopan Sans rules.',
  },
  {
    id: 'kasar_sans',
    label: 'Kasar Sans',
    badge: 'Context Rules',
    description: 'Matches polite phrases targeted by Kasar Sans (supports Balanced / Stealth / Chaos / Puns / Flame).',
  },
  {
    id: 'slop_sans',
    label: 'Slop Sans',
    badge: 'AI Clichés',
    description: 'Matches English AI clichés using SlopSans.woff2 OpenType contextual rules.',
  },
  {
    id: 'sawit_sans',
    label: 'Sawit Sans',
    badge: 'ID Critique',
    description: 'Matches government-critique phrases using SawitSans.woff2 OpenType contextual rules.',
  },
  {
    id: 'manual',
    label: 'Manual Selection Only',
    badge: 'Click Blocks',
    description: 'No automatic wordlist — only censor word blocks you click in the preview.',
  },
];

export const AUDIO_CENSOR_STORAGE_KEY = 'immersive_audio_censor_config_v1';

export function createDefaultAudioCensorConfig(): AudioCensorConfig {
  return {
    presetSource: 'custom_context',
    kasarMode: 'default',
    matchMode: DEFAULT_CUSTOM_CONTEXT_CONFIG.matchMode,
    wordlist: DEFAULT_CUSTOM_CONTEXT_CONFIG.wordlist,
    wordPairs: DEFAULT_CUSTOM_CONTEXT_CONFIG.wordPairs,
    charList: DEFAULT_CUSTOM_CONTEXT_CONFIG.charList,
    charPairs: DEFAULT_CUSTOM_CONTEXT_CONFIG.charPairs,
    whitelist: DEFAULT_CUSTOM_CONTEXT_CONFIG.whitelist,
    contextTriggers: DEFAULT_CUSTOM_CONTEXT_CONFIG.contextTriggers,
    caseSensitive: DEFAULT_CUSTOM_CONTEXT_CONFIG.caseSensitive,
    wholeWordOnly: DEFAULT_CUSTOM_CONTEXT_CONFIG.wholeWordOnly,
    manualIncludeIds: [],
    manualExcludeIds: [],
    soundMode: 'single',
    singleSound: 'beep',
    multiSoundPool: ['beep', 'noise', 'siren'],
    randomSeed: 1,
    beepFrequency: 1000,
    sfxVolume: 0.75,
    originalDuckLevel: 0,
    paddingMs: 25,
    fadeMs: 12,
    mergeGapMs: 60,
    customSoundFitMode: 'trim',
  };
}

export function loadAudioCensorConfig(): AudioCensorConfig {
  const defaults = createDefaultAudioCensorConfig();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(AUDIO_CENSOR_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const validPresets: readonly AudioCensorPresetSource[] = [
      'custom_context',
      'sopan_sans',
      'kasar_sans',
      'slop_sans',
      'sawit_sans',
      'manual',
    ];
    const validKasar: readonly KasarSansMode[] = ['default', 'stealth', 'chaos', 'puns', 'flame'];
    const validFit: readonly CustomSoundFitMode[] = ['trim', 'loop', 'full'];
    const rawSingle = typeof parsed.singleSound === 'string' ? parsed.singleSound : defaults.singleSound;
    const singleSound: AudioCensorSoundId = rawSingle.startsWith('custom:')
      ? defaults.singleSound
      : (rawSingle as AudioCensorSoundId);
    const rawPool = Array.isArray(parsed.multiSoundPool)
      ? parsed.multiSoundPool.filter((id: unknown): id is AudioCensorSoundId => typeof id === 'string' && !id.startsWith('custom:'))
      : defaults.multiSoundPool;

    return {
      ...defaults,
      presetSource: validPresets.includes(parsed.presetSource) ? parsed.presetSource : defaults.presetSource,
      kasarMode: validKasar.includes(parsed.kasarMode) ? parsed.kasarMode : defaults.kasarMode,
      matchMode: parsed.matchMode === 'character' ? 'character' : 'word',
      wordlist: typeof parsed.wordlist === 'string' ? parsed.wordlist.slice(0, 20000) : defaults.wordlist,
      wordPairs: typeof parsed.wordPairs === 'string' ? parsed.wordPairs.slice(0, 30000) : defaults.wordPairs,
      charList: typeof parsed.charList === 'string' ? parsed.charList.slice(0, 10000) : defaults.charList,
      charPairs: typeof parsed.charPairs === 'string' ? parsed.charPairs.slice(0, 15000) : defaults.charPairs,
      whitelist: typeof parsed.whitelist === 'string' ? parsed.whitelist.slice(0, 20000) : defaults.whitelist,
      contextTriggers: typeof parsed.contextTriggers === 'string' ? parsed.contextTriggers.slice(0, 10000) : defaults.contextTriggers,
      caseSensitive: typeof parsed.caseSensitive === 'boolean' ? parsed.caseSensitive : defaults.caseSensitive,
      wholeWordOnly: typeof parsed.wholeWordOnly === 'boolean' ? parsed.wholeWordOnly : defaults.wholeWordOnly,
      // Do not persist track-specific manual overrides across sessions
      manualIncludeIds: [],
      manualExcludeIds: [],
      soundMode: parsed.soundMode === 'multi' ? 'multi' : 'single',
      singleSound,
      multiSoundPool: rawPool.length > 0 ? rawPool : defaults.multiSoundPool,
      randomSeed: typeof parsed.randomSeed === 'number' && Number.isFinite(parsed.randomSeed) ? parsed.randomSeed : defaults.randomSeed,
      beepFrequency: typeof parsed.beepFrequency === 'number' ? Math.max(300, Math.min(2800, parsed.beepFrequency)) : defaults.beepFrequency,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? Math.max(0, Math.min(1.5, parsed.sfxVolume)) : defaults.sfxVolume,
      originalDuckLevel: typeof parsed.originalDuckLevel === 'number' ? Math.max(0, Math.min(1, parsed.originalDuckLevel)) : defaults.originalDuckLevel,
      paddingMs: typeof parsed.paddingMs === 'number' ? Math.max(0, Math.min(250, parsed.paddingMs)) : defaults.paddingMs,
      fadeMs: typeof parsed.fadeMs === 'number' ? Math.max(2, Math.min(80, parsed.fadeMs)) : defaults.fadeMs,
      mergeGapMs: typeof parsed.mergeGapMs === 'number' ? Math.max(0, Math.min(300, parsed.mergeGapMs)) : defaults.mergeGapMs,
      customSoundFitMode: validFit.includes(parsed.customSoundFitMode) ? parsed.customSoundFitMode : defaults.customSoundFitMode,
    };
  } catch {
    return defaults;
  }
}

export function saveAudioCensorConfig(cfg: AudioCensorConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const toStore = {
      ...cfg,
      manualIncludeIds: [],
      manualExcludeIds: [],
      singleSound: cfg.singleSound.startsWith('custom:') ? 'beep' : cfg.singleSound,
      multiSoundPool: cfg.multiSoundPool.filter(id => !id.startsWith('custom:')),
    };
    window.localStorage.setItem(AUDIO_CENSOR_STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // ignore storage quota errors
  }
}

// ── Preset Asset Preloader ───────────────────────────────────────────────────

export async function preloadAudioCensorPresetAssets(presetSource: AudioCensorPresetSource): Promise<void> {
  if (presetSource === 'sopan_sans') {
    await ensureSopanSoftenScript();
  } else if (presetSource === 'kasar_sans') {
    await ensureKasarScript();
  } else if (presetSource === 'slop_sans') {
    await ensureContextFontRegistered(
      SLOP_FONT_FACE,
      SLOP_FONT_URL,
      'Let that sink in. A rich tapestry of innovation. delve into'
    );
  } else if (presetSource === 'sawit_sans') {
    await ensureContextFontRegistered(
      SAWIT_FONT_FACE,
      SAWIT_FONT_URL,
      'Pemerintah tidak becus mengurus banjir. Ini cuma pencitraan.'
    );
  }
}

// ── Word-Block Matching & Timing Resolution ──────────────────────────────────

const SENTENCE_END_RE = /[.!?…]["'”’)\]]*$/;

function firstWordLower(text: string): string {
  const m = text.match(/[A-Za-z0-9'’]+/);
  return m ? m[0].toLowerCase() : '';
}

function startsWithUppercaseWord(text: string): boolean {
  const m = text.match(/[A-Za-z]/);
  return Boolean(m && m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase());
}

/**
 * Mirrors `buildAdjacentSentenceContext` in `specialPresets/contextSansCore.tsx`:
 * only bridges adjacent lines that genuinely continue the same sentence (not a new
 * capitalized sentence and not repeating the same opening word like `"let that sink in"` /
 * `"let that sink into the sand."`).
 */
function buildLineSentenceContext(
  lines: LyricLine[],
  idx: number,
  maxNeighbors = 2,
  maxGapSec = 1.2
): ContextSentenceSlice {
  const cur = lines[idx];
  if (!cur) return { prefix: '', suffix: '' };

  const MAX_TOTAL_CHARS = 280;
  const isLikelyContinuation = (prevTxt: string, nextTxt: string): boolean => {
    if (!prevTxt || !nextTxt) return false;
    if (SENTENCE_END_RE.test(prevTxt)) return false;
    if (startsWithUppercaseWord(nextTxt)) return false;
    const w1 = firstWordLower(prevTxt);
    const w2 = firstWordLower(nextTxt);
    if (w1 && w2 && w1 === w2) return false;
    return true;
  };

  let totalLen = (cur.text || '').trim().length;
  const prevParts: string[] = [];
  for (let i = idx - 1; i >= 0 && prevParts.length < maxNeighbors; i--) {
    const prev = lines[i];
    const next = lines[i + 1];
    const prevTxt = (prev.text || '').trim();
    const nextTxt = (next.text || '').trim();
    if (!isLikelyContinuation(prevTxt, nextTxt)) break;
    const prevEnd = prev.endTime ?? next.time;
    if (next.time - prevEnd > maxGapSec) break;
    if (totalLen + prevTxt.length + 1 > MAX_TOTAL_CHARS) break;
    prevParts.unshift(prevTxt);
    totalLen += prevTxt.length + 1;
  }

  const nextParts: string[] = [];
  for (let i = idx + 1; i < lines.length && nextParts.length < maxNeighbors; i++) {
    const curr = lines[i - 1];
    const next = lines[i];
    const currTxt = (curr.text || '').trim();
    const nextTxt = (next.text || '').trim();
    if (!isLikelyContinuation(currTxt, nextTxt)) break;
    const currEnd = curr.endTime ?? next.time;
    if (next.time - currEnd > maxGapSec) break;
    if (totalLen + nextTxt.length + 1 > MAX_TOTAL_CHARS) break;
    nextParts.push(nextTxt);
    totalLen += nextTxt.length + 1;
  }

  return {
    prefix: prevParts.join(' '),
    suffix: nextParts.join(' '),
  };
}

function findHitRangesForLine(
  text: string,
  config: AudioCensorConfig,
  sentenceCtx: ContextSentenceSlice
): Array<{ start: number; end: number }> {
  if (!text.trim() || config.presetSource === 'manual') return [];

  if (config.presetSource === 'custom_context') {
    const customCfg: CustomContextSpecialConfig = {
      ...DEFAULT_CUSTOM_CONTEXT_CONFIG,
      matchMode: config.matchMode,
      wordlist: config.wordlist,
      wordPairs: config.wordPairs,
      charList: config.charList,
      charPairs: config.charPairs,
      whitelist: config.whitelist,
      contextTriggers: config.contextTriggers,
      caseSensitive: config.caseSensitive,
      wholeWordOnly: config.wholeWordOnly,
    };
    return findCustomHitsInSlice(text, customCfg, sentenceCtx).map(h => ({
      start: h.start,
      end: h.end,
    }));
  }

  if (config.presetSource === 'sopan_sans') {
    return findSopanHitsInSlice(text, sentenceCtx).map(h => ({
      start: h.start,
      end: h.end,
    }));
  }

  if (config.presetSource === 'kasar_sans') {
    return findKasarHitsInSlice(text, config.kasarMode, sentenceCtx).map(h => ({
      start: h.start,
      end: h.end,
    }));
  }

  if (config.presetSource === 'slop_sans') {
    return detectColrSquiggleCharRanges(text, SLOP_FONT_FACE, SLOP_FONT_STACK, 'slop', sentenceCtx);
  }

  if (config.presetSource === 'sawit_sans') {
    return detectColrSquiggleCharRanges(text, SAWIT_FONT_FACE, SAWIT_FONT_STACK, 'sawit', sentenceCtx);
  }

  return [];
}

export function buildCensorLineBlocks(
  lyrics: LyricLine[],
  totalDuration: number,
  config: AudioCensorConfig
): CensorLineBlock[] {
  if (!lyrics || lyrics.length === 0) return [];
  const manualInc = new Set(config.manualIncludeIds);
  const manualExc = new Set(config.manualExcludeIds);
  const result: CensorLineBlock[] = [];

  for (let li = 0; li < lyrics.length; li++) {
    const line = lyrics[li];
    const nextLine = lyrics[li + 1];
    const rawText = (line.text || '').trim();
    const hasWords = Boolean(line.words && line.words.length > 0);
    if (!rawText && !hasWords) continue;

    const lineStart = Math.max(0, Number.isFinite(line.time) ? line.time : 0);
    let lineEnd =
      line.endTime !== undefined && Number.isFinite(line.endTime) && line.endTime > lineStart
        ? line.endTime
        : nextLine && Number.isFinite(nextLine.time) && nextLine.time > lineStart
          ? nextLine.time
          : totalDuration > lineStart
            ? Math.min(totalDuration, lineStart + 3.5)
            : lineStart + 3.0;
    if (hasWords && line.words) {
      const lastWordEnd = line.words[line.words.length - 1]?.endTime;
      if (lastWordEnd && lastWordEnd > lineEnd) lineEnd = lastWordEnd;
    }

    // Build unified text & word token spans
    const tokenSpans: Array<{
      text: string;
      startChar: number;
      endChar: number;
      startTime: number;
      endTime: number;
    }> = [];
    let evalText = rawText;

    if (hasWords && line.words) {
      const builtParts: string[] = [];
      let cursor = 0;
      for (let wi = 0; wi < line.words.length; wi++) {
        const w = line.words[wi];
        const wText = (w.text || '').trim();
        if (!wText) continue;
        if (builtParts.length > 0) {
          builtParts.push(' ');
          cursor += 1;
        }
        const startChar = cursor;
        builtParts.push(wText);
        cursor += wText.length;
        const wStart = Math.max(0, Number.isFinite(w.startTime) ? w.startTime : lineStart);
        const wEnd = Math.max(
          wStart + 0.04,
          Number.isFinite(w.endTime) && w.endTime > wStart ? w.endTime : wStart + 0.2
        );
        tokenSpans.push({
          text: wText,
          startChar,
          endChar: cursor,
          startTime: wStart,
          endTime: wEnd,
        });
      }
      evalText = builtParts.join('');
    } else {
      const matches = Array.from(evalText.matchAll(/\S+/g));
      const totalChars = matches.reduce((sum, m) => sum + Math.max(1, m[0].length), 0) || 1;
      const lineDur = Math.max(0.15, lineEnd - lineStart);
      let charAcc = 0;
      for (const m of matches) {
        const wText = m[0];
        const startChar = m.index ?? 0;
        const endChar = startChar + wText.length;
        const weight = Math.max(1, wText.length);
        const wStart = lineStart + (charAcc / totalChars) * lineDur;
        charAcc += weight;
        const wEnd = lineStart + (charAcc / totalChars) * lineDur;
        tokenSpans.push({
          text: wText,
          startChar,
          endChar,
          startTime: wStart,
          endTime: Math.max(wStart + 0.04, wEnd),
        });
      }
    }

    const sentenceCtx =
      config.presetSource === 'sawit_sans'
        ? buildLineSentenceContext(lyrics, li, 4, 2.5)
        : buildLineSentenceContext(lyrics, li);
    const hitRanges = findHitRangesForLine(evalText, config, sentenceCtx);

    const words: CensorWordBlock[] = tokenSpans.map((tok, wi) => {
      const id = `${li}:${wi}`;
      const ruleMatched = hitRanges.some(h => tok.startChar < h.end && tok.endChar > h.start);
      let status: CensorWordBlock['status'] = 'none';
      let isCensored = false;
      if (ruleMatched) {
        if (manualExc.has(id)) {
          status = 'excluded';
          isCensored = false;
        } else {
          status = 'rule';
          isCensored = true;
        }
      } else if (manualInc.has(id)) {
        status = 'manual';
        isCensored = true;
      }
      return {
        id,
        lineIndex: li,
        wordIndex: wi,
        text: tok.text,
        startChar: tok.startChar,
        endChar: tok.endChar,
        startTime: tok.startTime,
        endTime: tok.endTime,
        ruleMatched,
        isCensored,
        status,
      };
    });

    result.push({
      lineIndex: li,
      text: evalText,
      startTime: lineStart,
      endTime: lineEnd,
      hasWordTimestamps: hasWords,
      words,
    });
  }

  return result;
}

// ── Deterministic PRNG & Region Merging ──────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = (seed | 0) + 0x6d2b79f5;
  return () => {
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveEffectiveSoundPool(
  config: AudioCensorConfig,
  customSounds: CustomCensorSound[]
): AudioCensorSoundId[] {
  const customIds = new Set(customSounds.map(s => `custom:${s.id}`));
  const isValid = (id: AudioCensorSoundId): boolean =>
    id.startsWith('custom:') ? customIds.has(id) : BUILTIN_CENSOR_SOUNDS.some(b => b.id === id);

  if (config.soundMode === 'multi') {
    const valid = config.multiSoundPool.filter(isValid);
    if (valid.length > 0) return valid;
  }
  if (isValid(config.singleSound)) return [config.singleSound];
  return ['beep'];
}

export function resolveCensorRegions(
  lineBlocks: CensorLineBlock[],
  totalDuration: number,
  config: AudioCensorConfig,
  customSounds: CustomCensorSound[]
): CensorRegion[] {
  const padSec = Math.max(0, config.paddingMs) / 1000;
  const mergeGapSec = Math.max(0, config.mergeGapMs) / 1000;
  const maxDur = totalDuration > 0 ? totalDuration : Infinity;

  const raw: Array<{ startTime: number; endTime: number; words: string[] }> = [];
  for (const line of lineBlocks) {
    for (const w of line.words) {
      if (!w.isCensored) continue;
      const startTime = Math.max(0, w.startTime - padSec);
      const endTime = Math.min(maxDur, Math.max(startTime + 0.04, w.endTime + padSec));
      raw.push({ startTime, endTime, words: [w.text] });
    }
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.startTime - b.startTime);

  const merged: Array<{ startTime: number; endTime: number; words: string[] }> = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = raw[i];
    if (cur.startTime <= prev.endTime + mergeGapSec) {
      prev.endTime = Math.max(prev.endTime, cur.endTime);
      prev.words.push(...cur.words);
    } else {
      merged.push(cur);
    }
  }

  const pool = resolveEffectiveSoundPool(config, customSounds);
  const rand = mulberry32(config.randomSeed || 1);
  let lastPickIdx = -1;

  return merged.map(reg => {
    let pickIdx = 0;
    if (pool.length > 1) {
      pickIdx = Math.floor(rand() * pool.length);
      // Avoid immediate repeat when pool has >= 2 sounds for better variety
      if (pickIdx === lastPickIdx) {
        pickIdx = (pickIdx + 1 + Math.floor(rand() * (pool.length - 1))) % pool.length;
      }
      lastPickIdx = pickIdx;
    }
    return {
      ...reg,
      soundId: pool[pickIdx],
    };
  });
}

// ── Built-in Censor SFX DSP Generators ───────────────────────────────────────

function generateBuiltinSoundSamples(
  soundId: BuiltinCensorSoundId,
  lengthSamples: number,
  sampleRate: number,
  config: AudioCensorConfig,
  rng: () => number
): Float32Array {
  const out = new Float32Array(lengthSamples);
  if (soundId === 'mute' || soundId === 'duck' || lengthSamples <= 0) {
    return out;
  }

  const vol = Math.max(0, Math.min(1.5, config.sfxVolume));

  if (soundId === 'beep') {
    const freq = Math.max(300, Math.min(2800, config.beepFrequency || 1000));
    const twoPiF = 2 * Math.PI * freq;
    for (let i = 0; i < lengthSamples; i++) {
      const t = i / sampleRate;
      // Classic broadcast 1kHz tone with tiny 2nd harmonic for realism
      out[i] = (0.85 * Math.sin(twoPiF * t) + 0.08 * Math.sin(twoPiF * 2 * t)) * 0.55 * vol;
    }
  } else if (soundId === 'beep_low') {
    const freq = 480;
    const twoPiF = 2 * Math.PI * freq;
    for (let i = 0; i < lengthSamples; i++) {
      const t = i / sampleRate;
      out[i] = (0.8 * Math.sin(twoPiF * t) + 0.15 * Math.sin(twoPiF * 1.5 * t)) * 0.5 * vol;
    }
  } else if (soundId === 'noise') {
    // Pink-ish filtered TV static noise
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < lengthSamples; i++) {
      const white = rng() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      const sample = (b0 + b1 + b2 + white * 0.35) * 0.42;
      out[i] = Math.max(-1, Math.min(1, sample * vol));
    }
  } else if (soundId === 'siren') {
    // Wailing siren sweep between 680Hz and 1420Hz
    let phase = 0;
    const lfoRate = 2.6; // Hz
    for (let i = 0; i < lengthSamples; i++) {
      const t = i / sampleRate;
      const sweep = 0.5 - 0.5 * Math.cos(2 * Math.PI * lfoRate * t);
      const instFreq = 680 + sweep * 740;
      phase += (2 * Math.PI * instFreq) / sampleRate;
      const wave = 0.72 * Math.sin(phase) + 0.22 * Math.sin(phase * 2) + 0.06 * Math.sin(phase * 3);
      out[i] = Math.max(-1, Math.min(1, wave * 0.52 * vol));
    }
  } else if (soundId === 'radio_bleep') {
    // Short high chirp + walkie-talkie squelch static
    const chirpSamples = Math.min(Math.floor(sampleRate * 0.06), Math.floor(lengthSamples * 0.35));
    let lp = 0;
    for (let i = 0; i < lengthSamples; i++) {
      const t = i / sampleRate;
      if (i < chirpSamples) {
        const f = 1400 + (i / Math.max(1, chirpSamples)) * 600;
        out[i] = Math.sin(2 * Math.PI * f * t) * 0.5 * vol;
      } else {
        const white = rng() * 2 - 1;
        lp = lp * 0.65 + white * 0.35;
        const crackle = rng() > 0.96 ? (rng() * 2 - 1) * 0.6 : 0;
        out[i] = Math.max(-1, Math.min(1, (lp * 0.55 + crackle) * 0.55 * vol));
      }
    }
  } else if (soundId === 'scratch') {
    // Vinyl record scratch: fast pitch-modulated saw/noise gesture
    let phase = 0;
    let lp = 0;
    const dur = Math.max(0.05, lengthSamples / sampleRate);
    for (let i = 0; i < lengthSamples; i++) {
      const u = i / Math.max(1, lengthSamples - 1);
      // Forward-backward scratch envelope
      const vel = Math.sin(u * Math.PI * 3.0) * (1 - 0.3 * u);
      const freq = 180 + Math.abs(vel) * 1100;
      phase += (2 * Math.PI * freq) / sampleRate;
      const tone = Math.sin(phase) * 0.5 + Math.sin(phase * 2.13) * 0.25;
      const grit = rng() * 2 - 1;
      lp = lp * 0.72 + grit * 0.28;
      const env = Math.sin(Math.min(1, u * 6) * (Math.PI / 2)) * (1 - 0.15 * u);
      out[i] = Math.max(-1, Math.min(1, (tone * 0.65 + lp * 0.45) * env * 0.55 * vol * (dur > 0 ? 1 : 0)));
    }
  }

  return out;
}

// ── Audio Decoding & Resampling Helpers ──────────────────────────────────────

async function resampleAudioBuffer(buffer: AudioBuffer, targetSampleRate: number): Promise<AudioBuffer> {
  if (buffer.sampleRate === targetSampleRate) return buffer;
  const offline = new OfflineAudioContext(
    buffer.numberOfChannels,
    Math.max(1, Math.ceil(buffer.duration * targetSampleRate)),
    targetSampleRate
  );
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(arrayBuf.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

// ── Core Audio Censor Renderer ───────────────────────────────────────────────

export async function renderCensoredAudioBuffer(
  sourceAudio: Blob | AudioBuffer,
  lyrics: LyricLine[],
  config: AudioCensorConfig,
  customSounds: CustomCensorSound[],
  onProgress?: (msg: string) => void
): Promise<{ buffer: AudioBuffer; regions: CensorRegion[] }> {
  onProgress?.('Preloading preset rules...');
  await preloadAudioCensorPresetAssets(config.presetSource);

  onProgress?.('Decoding base audio...');
  const baseBuffer =
    sourceAudio instanceof AudioBuffer ? sourceAudio : await decodeAudioBlob(sourceAudio);

  const lineBlocks = buildCensorLineBlocks(lyrics, baseBuffer.duration, config);
  const regions = resolveCensorRegions(lineBlocks, baseBuffer.duration, config, customSounds);

  if (regions.length === 0) {
    return { buffer: baseBuffer, regions: [] };
  }

  const sampleRate = baseBuffer.sampleRate;
  const numChannels = baseBuffer.numberOfChannels;
  const totalSamples = baseBuffer.length;

  // Decode any needed custom sounds
  const neededCustomIds = new Set<string>();
  for (const reg of regions) {
    if (reg.soundId.startsWith('custom:')) {
      neededCustomIds.add(reg.soundId.slice('custom:'.length));
    }
  }
  const decodedCustomMap = new Map<string, AudioBuffer>();
  if (neededCustomIds.size > 0) {
    onProgress?.(`Decoding ${neededCustomIds.size} custom sound(s)...`);
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const decodeCtx = new AudioCtx();
    try {
      for (const id of neededCustomIds) {
        const entry = customSounds.find(s => s.id === id);
        if (!entry) continue;
        try {
          const ab = await entry.file.arrayBuffer();
          let buf = await decodeCtx.decodeAudioData(ab.slice(0));
          if (buf.sampleRate !== sampleRate) {
            buf = await resampleAudioBuffer(buf, sampleRate);
          }
          decodedCustomMap.set(id, buf);
        } catch {
          // Skip broken custom sound; will fall back to beep
        }
      }
    } finally {
      await decodeCtx.close().catch(() => {});
    }
  }

  onProgress?.(`Applying ${regions.length} censor region(s)...`);

  // Create output AudioBuffer copy
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const outCtx = new AudioCtx({ sampleRate });
  const outBuffer = outCtx.createBuffer(numChannels, totalSamples, sampleRate);
  await outCtx.close().catch(() => {});

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const data = new Float32Array(baseBuffer.getChannelData(ch));
    channels.push(data);
  }

  const fadeSamplesBase = Math.max(16, Math.round((Math.max(2, config.fadeMs) / 1000) * sampleRate));
  const sfxVol = Math.max(0, Math.min(1.5, config.sfxVolume));
  const rng = mulberry32((config.randomSeed || 1) + 9973);

  for (const reg of regions) {
    const startIdx = Math.max(0, Math.min(totalSamples - 1, Math.floor(reg.startTime * sampleRate)));
    const endIdx = Math.max(startIdx + 1, Math.min(totalSamples, Math.ceil(reg.endTime * sampleRate)));
    const regionLen = endIdx - startIdx;
    if (regionLen <= 0) continue;

    const fadeSamples = Math.min(fadeSamplesBase, Math.floor(regionLen / 3));
    const isCustom = reg.soundId.startsWith('custom:');
    const customBuf = isCustom ? decodedCustomMap.get(reg.soundId.slice('custom:'.length)) : undefined;

    if (isCustom && customBuf) {
      const fitMode = config.customSoundFitMode || 'trim';
      const customLen = customBuf.length;
      const writeEndIdx =
        fitMode === 'full'
          ? Math.min(totalSamples, startIdx + Math.max(regionLen, customLen))
          : endIdx;
      const writeLen = writeEndIdx - startIdx;
      const writeFade = Math.min(fadeSamplesBase, Math.floor(writeLen / 3));
      const duckLevel = Math.max(0, Math.min(1, config.originalDuckLevel));

      for (let ch = 0; ch < numChannels; ch++) {
        const dest = channels[ch];
        const srcCh = customBuf.getChannelData(Math.min(ch, customBuf.numberOfChannels - 1));
        for (let i = 0; i < writeLen; i++) {
          let env = 1;
          if (writeFade > 0) {
            if (i < writeFade) env = i / writeFade;
            else if (i >= writeLen - writeFade) env = (writeLen - 1 - i) / writeFade;
          }
          let sfxSample = 0;
          if (fitMode === 'loop') {
            sfxSample = srcCh[i % customLen] * sfxVol;
          } else if (i < customLen) {
            sfxSample = srcCh[i] * sfxVol;
          }
          const origGain = 1 - env * (1 - duckLevel);
          const mixed = dest[startIdx + i] * origGain + sfxSample * env;
          dest[startIdx + i] = Math.max(-1, Math.min(1, mixed));
        }
      }
      continue;
    }

    // Built-in sound (or fallback to beep if custom sound failed)
    const builtinId: BuiltinCensorSoundId = isCustom
      ? 'beep'
      : (reg.soundId as BuiltinCensorSoundId);
    const duckLevel =
      builtinId === 'duck'
        ? Math.max(0.06, Math.min(0.2, config.originalDuckLevel || 0.08))
        : Math.max(0, Math.min(1, config.originalDuckLevel));

    const monoSfx = generateBuiltinSoundSamples(builtinId, regionLen, sampleRate, config, rng);

    for (let ch = 0; ch < numChannels; ch++) {
      const dest = channels[ch];
      let lpState = 0;
      for (let i = 0; i < regionLen; i++) {
        let env = 1;
        if (fadeSamples > 0) {
          if (i < fadeSamples) env = i / fadeSamples;
          else if (i >= regionLen - fadeSamples) env = (regionLen - 1 - i) / fadeSamples;
        }
        let origSample = dest[startIdx + i];
        if (builtinId === 'duck') {
          // Simple low-pass muffle on the ducked original
          lpState = lpState * 0.92 + origSample * 0.08;
          origSample = lpState;
        }
        const origGain = 1 - env * (1 - duckLevel);
        const mixed = origSample * origGain + monoSfx[i] * env;
        dest[startIdx + i] = Math.max(-1, Math.min(1, mixed));
      }
    }
  }

  for (let ch = 0; ch < numChannels; ch++) {
    outBuffer.copyToChannel(channels[ch], ch);
  }

  return { buffer: outBuffer, regions };
}

export async function renderCensoredAudioWav(
  sourceAudio: Blob | AudioBuffer,
  lyrics: LyricLine[],
  config: AudioCensorConfig,
  customSounds: CustomCensorSound[],
  baseFileName = 'audio',
  onProgress?: (msg: string) => void
): Promise<{ blob: Blob; file: File; duration: number; regionsCount: number }> {
  const { buffer, regions } = await renderCensoredAudioBuffer(
    sourceAudio,
    lyrics,
    config,
    customSounds,
    onProgress
  );
  onProgress?.('Encoding WAV...');
  const wavArrayBuffer = audioBufferToWav(buffer);
  const blob = new Blob([wavArrayBuffer], { type: 'audio/wav' });
  const cleanName = baseFileName.replace(/\.[^/.]+$/, '');
  const file = new File([blob], `${cleanName}_censored.wav`, { type: 'audio/wav' });
  return {
    blob,
    file,
    duration: buffer.duration,
    regionsCount: regions.length,
  };
}

// ── Quick Sound Audition Helper ──────────────────────────────────────────────

let activeAuditionCtx: AudioContext | null = null;

export async function auditionCensorSound(
  soundId: AudioCensorSoundId,
  customSounds: CustomCensorSound[],
  config: AudioCensorConfig
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (activeAuditionCtx) {
    try {
      await activeAuditionCtx.close();
    } catch {
      // ignore
    }
    activeAuditionCtx = null;
  }

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  activeAuditionCtx = ctx;

  try {
    if (soundId.startsWith('custom:')) {
      const id = soundId.slice('custom:'.length);
      const entry = customSounds.find(s => s.id === id);
      if (!entry) return;
      const ab = await entry.file.arrayBuffer();
      const buf = await ctx.decodeAudioData(ab.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1.5, config.sfxVolume));
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      const playSec = Math.min(buf.duration, 2.5);
      src.stop(ctx.currentTime + playSec);
      src.onended = () => {
        if (activeAuditionCtx === ctx) {
          activeAuditionCtx = null;
          void ctx.close().catch(() => {});
        }
      };
      return;
    }

    const durSec = 0.55;
    const len = Math.floor(ctx.sampleRate * durSec);
    const samples = generateBuiltinSoundSamples(
      soundId as BuiltinCensorSoundId,
      len,
      ctx.sampleRate,
      config,
      mulberry32(42)
    );
    // Apply gentle 12ms fade in/out
    const fade = Math.min(Math.floor(ctx.sampleRate * 0.012), Math.floor(len / 4));
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      samples[i] *= g;
      samples[len - 1 - i] *= g;
    }
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    buf.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    src.onended = () => {
      if (activeAuditionCtx === ctx) {
        activeAuditionCtx = null;
        void ctx.close().catch(() => {});
      }
    };
  } catch {
    if (activeAuditionCtx === ctx) {
      activeAuditionCtx = null;
    }
    await ctx.close().catch(() => {});
  }
}

export function getAudioCensorSoundLabel(
  soundId: AudioCensorSoundId,
  customSounds: CustomCensorSound[]
): string {
  if (soundId.startsWith('custom:')) {
    const id = soundId.slice('custom:'.length);
    const found = customSounds.find(s => s.id === id);
    return found ? found.name : 'Custom Sound';
  }
  return BUILTIN_CENSOR_SOUNDS.find(s => s.id === soundId)?.shortLabel || soundId;
}

export function getAudioCensorPresetLabel(presetSource: AudioCensorPresetSource): string {
  return AUDIO_CENSOR_PRESET_OPTIONS.find(p => p.id === presetSource)?.label || presetSource;
}
