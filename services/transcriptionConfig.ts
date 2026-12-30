import { useState, useEffect, useCallback } from 'react';

export type TranscriptionProvider = 'gemini' | 'cohere' | 'whisperx' | 'speechcpp' | 'audiocpp';

export interface GeminiTranscribeConfig {
  apiKey: string;
  model: string;
  granularity: 'line' | 'word';
}

export interface CohereTranscribeConfig {
  url: string;
  apiKey: string;
  model: string;
  mode: 'transcribe' | 'align';
  language: string;
  resolution: '10ms' | '80ms';
  transcriptMode: 'verbatim' | 'clean';
  punctuation: boolean;
  wordTimestamps: boolean;
  maxTokens: number;
  numBeams: number;
  temperature: number;
  repPenalty: number;
}

export interface WhisperXTranscribeConfig {
  url: string;
  apiMode: 'v2' | 'v1';
  task: 'transcribe' | 'translate';
  model: string;
  device: 'auto' | 'cuda' | 'cpu';
  computeType: 'auto' | 'int8' | 'float16' | 'float32';
  language: string;
  batchSize: number;
  align: boolean;
  autoFallback: boolean;
  diarize: boolean;
  minSpeakers: number;
  maxSpeakers: number;
  keepSegments: boolean;
}

export type SpeechCppVadMode = 'auto_detect' | 'auto' | 'server_vad' | 'off';
export type SpeechCppTranscriptMode = '' | 'verbatim' | 'clean' | 'intended';
export type SpeechCppDecodingMode = '' | 'beam' | 'greedy';
export type SpeechCppNoiseReduction = '' | 'near_field' | 'far_field';

export interface SpeechCppTranscribeConfig {
  url: string;
  apiKey: string;
  model: string;
  language: string;
  vadMode: SpeechCppVadMode;
  vadThreshold: number;
  vadPrefixPaddingMs: number;
  vadSilenceDurationMs: number;
  transcriptMode: SpeechCppTranscriptMode;
  decoding: SpeechCppDecodingMode;
  wordTimestamps: boolean;
  diarize: boolean;
  noiseReduction: SpeechCppNoiseReduction;
  prompt: string;
  keywords: string;
  keepSegments: boolean;
}

export type AudioCppMode = 'transcribe' | 'align';
export type AudioCppChunkSec = 0 | 25 | 30 | 60 | 90 | 120 | 300;

export interface AudioCppTranscribeConfig {
  url: string;
  apiKey: string;
  model: string;
  mode: AudioCppMode;
  language: string;
  prompt: string;
  returnTimestamps: boolean;
  alignBatched: boolean;
  maxChunkSec: AudioCppChunkSec;
  optionsJson: string;
  keepSegments: boolean;
}

export interface LineBreakOptions {
  pauseGap: number;
  maxWords: number;
  breakDot: boolean;
  breakComma: boolean;
}

export interface TranscriptionConfig {
  provider: TranscriptionProvider;
  gemini: GeminiTranscribeConfig;
  cohere: CohereTranscribeConfig;
  whisperx: WhisperXTranscribeConfig;
  speechcpp: SpeechCppTranscribeConfig;
  audiocpp: AudioCppTranscribeConfig;
  lineBreak: LineBreakOptions;
  showLineTs: boolean;
  showWordTs: boolean;
  autoScroll: boolean;
}

export const TRANSCRIBE_CFG_KEY = 'iap_transcribe_cfg';
export const TRANSCRIBE_DEFAULTS_VERSION = 2;
/** @deprecated Plaintext API key storage key; purged automatically on load/save. */
export const GEMINI_API_KEY_STORAGE = 'gemini_api_key';
export const TRANSCRIBE_CFG_EVENT = 'iap-transcribe-cfg-changed';
export const TRANSCRIBE_MODELS_CACHE_KEY = 'iap_transcribe_models_cache';

// API keys are intentionally kept in memory only and never persisted to Web Storage.
const memoryApiKeys: { gemini: string; cohere: string; speechcpp: string; audiocpp: string } = {
  gemini: '',
  cohere: '',
  speechcpp: '',
  audiocpp: '',
};

type StoredTranscriptionConfig = Omit<TranscriptionConfig, 'gemini' | 'cohere' | 'speechcpp' | 'audiocpp'> & {
  gemini: Omit<GeminiTranscribeConfig, 'apiKey'>;
  cohere: Omit<CohereTranscribeConfig, 'apiKey'>;
  speechcpp: Omit<SpeechCppTranscribeConfig, 'apiKey'>;
  audiocpp: Omit<AudioCppTranscribeConfig, 'apiKey'>;
  defaultsVersion?: number;
};

function sanitizeConfigForStorage(cfg: TranscriptionConfig): StoredTranscriptionConfig {
  const { apiKey: _geminiApiKey, ...geminiRest } = cfg.gemini;
  const { apiKey: _cohereApiKey, ...cohereRest } = cfg.cohere;
  const { apiKey: _speechcppApiKey, ...speechcppRest } = cfg.speechcpp;
  const { apiKey: _audiocppApiKey, ...audiocppRest } = cfg.audiocpp;
  return {
    ...cfg,
    gemini: geminiRest,
    cohere: cohereRest,
    speechcpp: speechcppRest,
    audiocpp: audiocppRest,
    defaultsVersion: TRANSCRIBE_DEFAULTS_VERSION,
  };
}

/**
 * Removes any legacy plaintext API keys previously written to localStorage.
 */
export function purgeLegacyApiKeysFromStorage(): void {
  try {
    if (localStorage.getItem(GEMINI_API_KEY_STORAGE) !== null) {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE);
    }
    const rawStr = localStorage.getItem(TRANSCRIBE_CFG_KEY);
    if (!rawStr) return;

    let raw: Record<string, any>;
    try {
      raw = JSON.parse(rawStr);
    } catch {
      if (/apikey|api_key|api-key/i.test(rawStr)) {
        localStorage.removeItem(TRANSCRIBE_CFG_KEY);
      }
      return;
    }

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;

    let dirty = false;
    if (raw.gemini && typeof raw.gemini === 'object' && 'apiKey' in raw.gemini) {
      delete raw.gemini.apiKey;
      dirty = true;
    }
    if (raw.cohere && typeof raw.cohere === 'object' && 'apiKey' in raw.cohere) {
      delete raw.cohere.apiKey;
      dirty = true;
    }
    if (raw.speechcpp && typeof raw.speechcpp === 'object' && 'apiKey' in raw.speechcpp) {
      delete raw.speechcpp.apiKey;
      dirty = true;
    }
    if (raw.audiocpp && typeof raw.audiocpp === 'object' && 'apiKey' in raw.audiocpp) {
      delete raw.audiocpp.apiKey;
      dirty = true;
    }
    if (dirty) {
      localStorage.setItem(TRANSCRIBE_CFG_KEY, JSON.stringify(raw));
    }
  } catch {
    // Ignore storage access errors (privacy mode / disabled storage)
  }
}

if (typeof window !== 'undefined') {
  purgeLegacyApiKeysFromStorage();
}

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';
export const DEFAULT_COHERE_MODEL = 'CohereLabs/cohere-transcribe-2.0-nano';
export const DEFAULT_WHISPERX_MODEL = 'small';

export const DEFAULT_GEMINI_MODELS = [
  { value: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite (Latest)' },
  { value: 'gemini-flash-latest', label: 'Gemini Flash (Latest)' },
  { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
];

export const COHERE_MODELS = [
  { value: 'CohereLabs/cohere-transcribe-2.0-nano', label: 'cohere-transcribe-2.0-nano (450M · Fast)' },
  { value: 'CohereLabs/cohere-transcribe-2.0', label: 'cohere-transcribe-2.0 (2B · Accurate)' },
];

export const COHERE_LANGUAGES = [
  { value: 'auto', label: 'Auto-detect (14)' },
  { value: 'en', label: 'English (en)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'ko', label: 'Korean (ko)' },
  { value: 'zh', label: 'Mandarin (zh)' },
  { value: 'vi', label: 'Vietnamese (vi)' },
  { value: 'ar', label: 'Arabic (ar)' },
  { value: 'de', label: 'German (de)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'it', label: 'Italian (it)' },
  { value: 'pt', label: 'Portuguese (pt)' },
  { value: 'nl', label: 'Dutch (nl)' },
  { value: 'pl', label: 'Polish (pl)' },
  { value: 'el', label: 'Greek (el)' },
];

export const DEFAULT_WHISPERX_MODELS = [
  'tiny',
  'base',
  'small',
  'medium',
  'large-v2',
  'large-v3',
  'turbo',
];

export const WHISPERX_LANGUAGES = [
  { value: 'auto', label: 'Auto detect' },
  { value: 'id', label: 'Indonesian (id)' },
  { value: 'en', label: 'English (en)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'zh', label: 'Chinese (zh)' },
  { value: 'ko', label: 'Korean (ko)' },
  { value: 'ms', label: 'Malay (ms)' },
  { value: 'th', label: 'Thai (th)' },
  { value: 'vi', label: 'Vietnamese (vi)' },
  { value: 'ar', label: 'Arabic (ar)' },
  { value: 'de', label: 'German (de)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'pt', label: 'Portuguese (pt)' },
  { value: 'ru', label: 'Russian (ru)' },
  { value: 'it', label: 'Italian (it)' },
  { value: 'hi', label: 'Hindi (hi)' },
];

export const SPEECHCPP_LANGUAGES = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'en', label: 'English (en)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'zh', label: 'Chinese (zh)' },
  { value: 'yue', label: 'Cantonese (yue)' },
  { value: 'ko', label: 'Korean (ko)' },
  { value: 'id', label: 'Indonesian (id)' },
  { value: 'ms', label: 'Malay (ms)' },
  { value: 'th', label: 'Thai (th)' },
  { value: 'vi', label: 'Vietnamese (vi)' },
  { value: 'fil', label: 'Filipino (fil)' },
  { value: 'ar', label: 'Arabic (ar)' },
  { value: 'hi', label: 'Hindi (hi)' },
  { value: 'fa', label: 'Persian (fa)' },
  { value: 'tr', label: 'Turkish (tr)' },
  { value: 'ru', label: 'Russian (ru)' },
  { value: 'uk', label: 'Ukrainian (uk)' },
  { value: 'de', label: 'German (de)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'pt', label: 'Portuguese (pt)' },
  { value: 'it', label: 'Italian (it)' },
  { value: 'nl', label: 'Dutch (nl)' },
  { value: 'pl', label: 'Polish (pl)' },
  { value: 'cs', label: 'Czech (cs)' },
  { value: 'sv', label: 'Swedish (sv)' },
  { value: 'da', label: 'Danish (da)' },
  { value: 'fi', label: 'Finnish (fi)' },
  { value: 'el', label: 'Greek (el)' },
  { value: 'ro', label: 'Romanian (ro)' },
  { value: 'hu', label: 'Hungarian (hu)' },
  { value: 'bg', label: 'Bulgarian (bg)' },
  { value: 'hr', label: 'Croatian (hr)' },
  { value: 'sk', label: 'Slovak (sk)' },
  { value: 'sl', label: 'Slovenian (sl)' },
  { value: 'lt', label: 'Lithuanian (lt)' },
  { value: 'lv', label: 'Latvian (lv)' },
  { value: 'et', label: 'Estonian (et)' },
  { value: 'mk', label: 'Macedonian (mk)' },
];

export const AUDIOCPP_LANGUAGES = SPEECHCPP_LANGUAGES;

export const AUDIOCPP_CHUNK_OPTIONS: { value: AudioCppChunkSec; label: string }[] = [
  { value: 0, label: 'Auto (only >24 MB)' },
  { value: 25, label: '25s' },
  { value: 30, label: '30s' },
  { value: 60, label: '60s' },
  { value: 90, label: '90s (Qwen3 safe)' },
  { value: 120, label: '120s (2 min)' },
  { value: 300, label: '300s (5 min)' },
];

export interface AudioCppCachedModel {
  id: string;
  task: string;
  family: string;
  device: string;
  loaded: boolean;
}

export interface CachedModelsMap {
  gemini?: { value: string; label: string }[];
  whisperx?: { value: string; label: string; cached?: boolean }[];
  speechcpp?: { value: string; label: string }[];
  speechcppActiveId?: string;
  audiocpp?: AudioCppCachedModel[];
}

export function createDefaultTranscriptionConfig(): TranscriptionConfig {
  return {
    provider: 'cohere',
    gemini: {
      apiKey: '',
      model: DEFAULT_GEMINI_MODEL,
      granularity: 'line',
    },
    cohere: {
      url: 'http://127.0.0.1:8000',
      apiKey: '',
      model: DEFAULT_COHERE_MODEL,
      mode: 'transcribe',
      language: 'auto',
      resolution: '10ms',
      transcriptMode: 'verbatim',
      punctuation: true,
      wordTimestamps: true,
      maxTokens: 512,
      numBeams: 1,
      temperature: 0,
      repPenalty: 1.0,
    },
    whisperx: {
      url: 'http://127.0.0.1:8765',
      apiMode: 'v2',
      task: 'transcribe',
      model: DEFAULT_WHISPERX_MODEL,
      device: 'auto',
      computeType: 'auto',
      language: 'auto',
      batchSize: 4,
      align: true,
      autoFallback: true,
      diarize: false,
      minSpeakers: 0,
      maxSpeakers: 0,
      keepSegments: false,
    },
    speechcpp: {
      url: 'http://127.0.0.1:8080',
      apiKey: '',
      model: '',
      language: 'auto',
      vadMode: 'auto_detect',
      vadThreshold: 0.5,
      vadPrefixPaddingMs: 300,
      vadSilenceDurationMs: 500,
      transcriptMode: '',
      decoding: '',
      wordTimestamps: true,
      diarize: false,
      noiseReduction: '',
      prompt: '',
      keywords: '',
      keepSegments: false,
    },
    audiocpp: {
      url: 'http://127.0.0.1:8080',
      apiKey: '',
      model: '',
      mode: 'transcribe',
      language: 'auto',
      prompt: '',
      returnTimestamps: true,
      alignBatched: false,
      maxChunkSec: 0,
      optionsJson: '',
      keepSegments: false,
    },
    lineBreak: {
      pauseGap: 0.6,
      maxWords: 10,
      breakDot: false,
      breakComma: false,
    },
    showLineTs: true,
    showWordTs: false,
    autoScroll: true,
  };
}

export function clampNum(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export function loadTranscriptionConfig(): TranscriptionConfig {
  const defaults = createDefaultTranscriptionConfig();
  defaults.gemini.apiKey = memoryApiKeys.gemini;
  defaults.cohere.apiKey = memoryApiKeys.cohere;
  defaults.speechcpp.apiKey = memoryApiKeys.speechcpp;
  defaults.audiocpp.apiKey = memoryApiKeys.audiocpp;

  purgeLegacyApiKeysFromStorage();

  try {
    const rawStr = localStorage.getItem(TRANSCRIBE_CFG_KEY);
    const raw = JSON.parse(rawStr || '{}') as Partial<StoredTranscriptionConfig>;
    const needsDefaultsMigration = Boolean(rawStr) && raw.defaultsVersion !== TRANSCRIBE_DEFAULTS_VERSION;

    let provider: TranscriptionProvider =
      raw.provider === 'cohere' ||
      raw.provider === 'whisperx' ||
      raw.provider === 'speechcpp' ||
      raw.provider === 'audiocpp' ||
      raw.provider === 'gemini'
        ? raw.provider
        : defaults.provider;

    const mergedGemini: GeminiTranscribeConfig = {
      ...defaults.gemini,
      ...(raw.gemini || {}),
      apiKey: memoryApiKeys.gemini,
    };

    if (needsDefaultsMigration) {
      if (mergedGemini.model === 'gemini-flash-latest') {
        mergedGemini.model = DEFAULT_GEMINI_MODEL;
      }
      if (!raw.provider || raw.provider === 'gemini') {
        provider = defaults.provider;
      }
    }

    const mergedCohere: CohereTranscribeConfig = {
      ...defaults.cohere,
      ...(raw.cohere || {}),
      apiKey: memoryApiKeys.cohere,
    };
    mergedCohere.maxTokens = Math.round(clampNum(Number(mergedCohere.maxTokens), 32, 4096, defaults.cohere.maxTokens));
    mergedCohere.numBeams = Math.round(clampNum(Number(mergedCohere.numBeams), 1, 8, defaults.cohere.numBeams));
    mergedCohere.temperature = clampNum(Number(mergedCohere.temperature), 0, 1.5, defaults.cohere.temperature);
    mergedCohere.repPenalty = clampNum(Number(mergedCohere.repPenalty), 0.8, 2.0, defaults.cohere.repPenalty);

    const mergedWhisperX: WhisperXTranscribeConfig = {
      ...defaults.whisperx,
      ...(raw.whisperx || {}),
    };
    mergedWhisperX.batchSize = Math.round(clampNum(Number(mergedWhisperX.batchSize), 1, 64, defaults.whisperx.batchSize));
    mergedWhisperX.minSpeakers = Math.round(clampNum(Number(mergedWhisperX.minSpeakers), 0, 30, 0));
    mergedWhisperX.maxSpeakers = Math.round(clampNum(Number(mergedWhisperX.maxSpeakers), 0, 30, 0));
    if (mergedWhisperX.apiMode !== 'v1' && mergedWhisperX.apiMode !== 'v2') {
      mergedWhisperX.apiMode = defaults.whisperx.apiMode;
    }

    const rawSc: Partial<SpeechCppTranscribeConfig> =
      raw.speechcpp && typeof raw.speechcpp === 'object' ? raw.speechcpp : {};
    const mergedSpeechCpp: SpeechCppTranscribeConfig = {
      url: typeof rawSc.url === 'string' && rawSc.url.trim() ? rawSc.url.trim() : defaults.speechcpp.url,
      apiKey: memoryApiKeys.speechcpp,
      model: typeof rawSc.model === 'string' ? rawSc.model : defaults.speechcpp.model,
      language: typeof rawSc.language === 'string' && rawSc.language ? rawSc.language : defaults.speechcpp.language,
      vadMode:
        rawSc.vadMode === 'auto_detect' ||
        rawSc.vadMode === 'auto' ||
        rawSc.vadMode === 'server_vad' ||
        rawSc.vadMode === 'off'
          ? rawSc.vadMode
          : defaults.speechcpp.vadMode,
      vadThreshold: clampNum(Number(rawSc.vadThreshold), 0.05, 0.95, defaults.speechcpp.vadThreshold),
      vadPrefixPaddingMs: Math.round(
        clampNum(Number(rawSc.vadPrefixPaddingMs), 0, 2000, defaults.speechcpp.vadPrefixPaddingMs)
      ),
      vadSilenceDurationMs: Math.round(
        clampNum(Number(rawSc.vadSilenceDurationMs), 100, 5000, defaults.speechcpp.vadSilenceDurationMs)
      ),
      transcriptMode:
        rawSc.transcriptMode === '' ||
        rawSc.transcriptMode === 'verbatim' ||
        rawSc.transcriptMode === 'clean' ||
        rawSc.transcriptMode === 'intended'
          ? rawSc.transcriptMode
          : defaults.speechcpp.transcriptMode,
      decoding:
        rawSc.decoding === '' || rawSc.decoding === 'beam' || rawSc.decoding === 'greedy'
          ? rawSc.decoding
          : defaults.speechcpp.decoding,
      wordTimestamps: rawSc.wordTimestamps !== undefined ? Boolean(rawSc.wordTimestamps) : defaults.speechcpp.wordTimestamps,
      diarize: Boolean(rawSc.diarize),
      noiseReduction:
        rawSc.noiseReduction === '' || rawSc.noiseReduction === 'near_field' || rawSc.noiseReduction === 'far_field'
          ? rawSc.noiseReduction
          : defaults.speechcpp.noiseReduction,
      prompt: typeof rawSc.prompt === 'string' ? rawSc.prompt : '',
      keywords: typeof rawSc.keywords === 'string' ? rawSc.keywords : '',
      keepSegments: Boolean(rawSc.keepSegments),
    };

    const rawAc: Partial<AudioCppTranscribeConfig> =
      raw.audiocpp && typeof raw.audiocpp === 'object' ? raw.audiocpp : {};
    const validChunkValues: AudioCppChunkSec[] = [0, 25, 30, 60, 90, 120, 300];
    const parsedChunk = Number(rawAc.maxChunkSec);
    const mergedAudioCpp: AudioCppTranscribeConfig = {
      url: typeof rawAc.url === 'string' && rawAc.url.trim() ? rawAc.url.trim() : defaults.audiocpp.url,
      apiKey: memoryApiKeys.audiocpp,
      model: typeof rawAc.model === 'string' ? rawAc.model : defaults.audiocpp.model,
      mode: rawAc.mode === 'align' ? 'align' : 'transcribe',
      language: typeof rawAc.language === 'string' && rawAc.language ? rawAc.language : defaults.audiocpp.language,
      prompt: typeof rawAc.prompt === 'string' ? rawAc.prompt : '',
      returnTimestamps:
        rawAc.returnTimestamps !== undefined ? Boolean(rawAc.returnTimestamps) : defaults.audiocpp.returnTimestamps,
      alignBatched: Boolean(rawAc.alignBatched),
      maxChunkSec: validChunkValues.includes(parsedChunk as AudioCppChunkSec)
        ? (parsedChunk as AudioCppChunkSec)
        : 0,
      optionsJson: typeof rawAc.optionsJson === 'string' ? rawAc.optionsJson : '',
      keepSegments: Boolean(rawAc.keepSegments),
    };

    const mergedLineBreak: LineBreakOptions = {
      pauseGap: clampNum(Number(raw.lineBreak?.pauseGap), 0.2, 2.0, defaults.lineBreak.pauseGap),
      maxWords: Math.round(clampNum(Number(raw.lineBreak?.maxWords), 2, 40, defaults.lineBreak.maxWords)),
      breakDot: Boolean(raw.lineBreak?.breakDot),
      breakComma: Boolean(raw.lineBreak?.breakComma),
    };

    const loaded: TranscriptionConfig = {
      provider,
      gemini: mergedGemini,
      cohere: mergedCohere,
      whisperx: mergedWhisperX,
      speechcpp: mergedSpeechCpp,
      audiocpp: mergedAudioCpp,
      lineBreak: mergedLineBreak,
      showLineTs: raw.showLineTs !== undefined ? Boolean(raw.showLineTs) : defaults.showLineTs,
      showWordTs: raw.showWordTs !== undefined ? Boolean(raw.showWordTs) : defaults.showWordTs,
      autoScroll: raw.autoScroll !== undefined ? Boolean(raw.autoScroll) : defaults.autoScroll,
    };

    if (needsDefaultsMigration) {
      try {
        localStorage.setItem(TRANSCRIBE_CFG_KEY, JSON.stringify(sanitizeConfigForStorage(loaded)));
      } catch {
        // Ignore storage quota / privacy mode errors
      }
    }

    return loaded;
  } catch {
    return defaults;
  }
}

export function saveTranscriptionConfig(cfg: TranscriptionConfig): void {
  memoryApiKeys.gemini = cfg.gemini.apiKey || '';
  memoryApiKeys.cohere = cfg.cohere.apiKey || '';
  memoryApiKeys.speechcpp = cfg.speechcpp.apiKey || '';
  memoryApiKeys.audiocpp = cfg.audiocpp.apiKey || '';

  try {
    localStorage.setItem(TRANSCRIBE_CFG_KEY, JSON.stringify(sanitizeConfigForStorage(cfg)));
    if (localStorage.getItem(GEMINI_API_KEY_STORAGE) !== null) {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TRANSCRIBE_CFG_EVENT));
  }
}

export function loadCachedModels(): CachedModelsMap {
  try {
    const cached = JSON.parse(localStorage.getItem(TRANSCRIBE_MODELS_CACHE_KEY) || '{}') as CachedModelsMap;
    if (Array.isArray(cached.gemini) && cached.gemini.length > 1) {
      const liteIdx = cached.gemini.findIndex(m => m.value === DEFAULT_GEMINI_MODEL);
      const flashIdx = cached.gemini.findIndex(m => m.value === 'gemini-flash-latest');
      if (liteIdx > 0 && (flashIdx === -1 || liteIdx > flashIdx)) {
        const reordered = [...cached.gemini];
        const [lite] = reordered.splice(liteIdx, 1);
        reordered.unshift(lite);
        cached.gemini = reordered;
      }
    }
    return cached;
  } catch {
    return {};
  }
}

export function saveCachedModels(patch: Partial<CachedModelsMap>): CachedModelsMap {
  const next: CachedModelsMap = { ...loadCachedModels(), ...patch };
  try {
    localStorage.setItem(TRANSCRIBE_MODELS_CACHE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(TRANSCRIBE_CFG_EVENT));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function resolveGeminiApiKey(configKey?: string): string {
  // Only allow env-provided keys during local dev server; never rely on keys baked into production builds.
  const envKey = import.meta.env.DEV
    ? (typeof process !== 'undefined' && process.env && (process.env.GEMINI_API_KEY || process.env.API_KEY)) ||
      import.meta.env.VITE_GEMINI_API_KEY ||
      ''
    : '';
  return (configKey || envKey || '').trim();
}

export function getProviderLabel(provider: TranscriptionProvider): string {
  if (provider === 'cohere') return 'Cohere Transcribe 2';
  if (provider === 'whisperx') return 'WhisperX Local';
  if (provider === 'speechcpp') return 'speech.cpp';
  if (provider === 'audiocpp') return 'audio.cpp';
  return 'Gemini AI';
}

export function getProviderShortLabel(provider: TranscriptionProvider): string {
  if (provider === 'cohere') return 'Cohere 2';
  if (provider === 'whisperx') return 'WhisperX';
  if (provider === 'speechcpp') return 'speech.cpp';
  if (provider === 'audiocpp') return 'audio.cpp';
  return 'Gemini';
}

export function getGeminiModelOptions(
  cached?: { value: string; label: string }[],
  currentModel?: string
): { value: string; label: string }[] {
  const base = cached && cached.length > 0 ? cached : DEFAULT_GEMINI_MODELS;
  const list = [...base];
  if (currentModel && !list.some(m => m.value === currentModel)) {
    list.unshift({ value: currentModel, label: `${currentModel} (Custom)` });
  }
  return list;
}

export function getWhisperXModelOptions(
  cached?: { value: string; label: string; cached?: boolean }[],
  currentModel?: string
): { value: string; label: string }[] {
  const base =
    cached && cached.length > 0
      ? cached.map(m => ({ value: m.value, label: m.cached ? `${m.value} (cached)` : m.label }))
      : DEFAULT_WHISPERX_MODELS.map(m => ({ value: m, label: m }));
  const list = [...base];
  if (currentModel && !list.some(m => m.value === currentModel)) {
    list.unshift({ value: currentModel, label: currentModel });
  }
  return list;
}

export function getSpeechCppModelOptions(
  cached?: { value: string; label: string }[],
  activeRecognitionId?: string,
  currentModel?: string
): { value: string; label: string }[] {
  const autoLabel = activeRecognitionId
    ? `Auto (${activeRecognitionId})`
    : 'Auto (server active model)';
  const list: { value: string; label: string }[] = [{ value: '', label: autoLabel }];
  const seen = new Set<string>(['']);

  if (activeRecognitionId && !seen.has(activeRecognitionId)) {
    seen.add(activeRecognitionId);
    list.push({ value: activeRecognitionId, label: activeRecognitionId });
  }
  if (Array.isArray(cached)) {
    for (const m of cached) {
      if (m.value && !seen.has(m.value)) {
        seen.add(m.value);
        list.push({ value: m.value, label: m.label || m.value });
      }
    }
  }
  if (currentModel && !seen.has(currentModel)) {
    seen.add(currentModel);
    list.push({ value: currentModel, label: `${currentModel} (saved)` });
  }
  return list;
}

export function isAudioCppAlignModel(m: AudioCppCachedModel): boolean {
  const task = (m.task || '').toLowerCase();
  return (
    task === 'align' ||
    task === 'alignment' ||
    task === 'forced_align' ||
    task === 'forced_alignment' ||
    (!task && /align/i.test(`${m.id} ${m.family}`))
  );
}

export function isAudioCppAsrModel(m: AudioCppCachedModel): boolean {
  if (isAudioCppAlignModel(m)) return false;
  const task = (m.task || '').toLowerCase();
  return (
    task === 'asr' ||
    task === 'transcription' ||
    task === 'transcribe' ||
    task === 'stt' ||
    (!task && /asr|whisper|parakeet|nemotron|cohere|gigaam|sensevoice|moonshine|vibevoice/i.test(`${m.id} ${m.family}`))
  );
}

export function getAudioCppModelOptions(
  cached: AudioCppCachedModel[] | undefined,
  mode: AudioCppMode,
  currentModel?: string
): { value: string; label: string }[] {
  const isAlign = mode === 'align';
  const all = Array.isArray(cached) ? cached : [];
  const specific = all.filter(isAlign ? isAudioCppAlignModel : isAudioCppAsrModel);
  const primaryList = specific.length > 0 ? specific : all;
  const firstAuto = primaryList.length > 0 ? primaryList[0].id : '';
  const autoLabel = firstAuto
    ? `Auto (${firstAuto})`
    : isAlign
      ? 'Auto (first align model)'
      : 'Auto (first ASR model)';
  const list: { value: string; label: string }[] = [{ value: '', label: autoLabel }];
  const seen = new Set<string>(['']);

  for (const m of primaryList) {
    if (!m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    const meta = [m.family || m.task, m.loaded ? 'loaded' : ''].filter(Boolean).join(' · ');
    list.push({ value: m.id, label: meta ? `${m.id} (${meta})` : m.id });
  }
  for (const m of all) {
    if (!m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    const tag = m.task || m.family || 'other';
    list.push({ value: m.id, label: `${m.id} (${tag})` });
  }
  if (currentModel && !seen.has(currentModel)) {
    seen.add(currentModel);
    list.push({ value: currentModel, label: `${currentModel} (saved)` });
  }
  return list;
}

/**
 * Shared React hook that stays synchronized across Header Settings popup,
 * PlaylistEditor, and multiple tabs (non-secret settings via localStorage;
 * API keys stay in memory only for the current tab via custom events).
 */
export function useTranscriptionConfig() {
  const [config, setConfigState] = useState<TranscriptionConfig>(() => loadTranscriptionConfig());
  const [cachedModels, setCachedModelsState] = useState<CachedModelsMap>(() => loadCachedModels());

  useEffect(() => {
    const sync = () => {
      setConfigState(loadTranscriptionConfig());
      setCachedModelsState(loadCachedModels());
    };
    window.addEventListener(TRANSCRIBE_CFG_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TRANSCRIBE_CFG_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const updateConfig = useCallback((updater: (prev: TranscriptionConfig) => TranscriptionConfig) => {
    setConfigState(prev => {
      const next = updater(prev);
      saveTranscriptionConfig(next);
      return next;
    });
  }, []);

  const resetConfig = useCallback(() => {
    const next = createDefaultTranscriptionConfig();
    saveTranscriptionConfig(next);
    setConfigState(next);
    return next;
  }, []);

  const updateCachedModels = useCallback((patch: Partial<CachedModelsMap>) => {
    const next = saveCachedModels(patch);
    setCachedModelsState(next);
  }, []);

  return {
    config,
    updateConfig,
    resetConfig,
    cachedModels,
    updateCachedModels,
  };
}
