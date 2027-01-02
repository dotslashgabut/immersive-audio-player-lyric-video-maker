import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Activity,
  Sparkles,
  Server,
  Cpu,
  Terminal,
  Sliders,
  Mic,
  Upload,
  Loader2,
  Square,
  RefreshCw,
  Copy,
  Check,
  RotateCcw,
  Key,
  AlertTriangle,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
  FileCode,
  Search,
  Play,
  Info,
  VolumeX,
} from './Icons';
import { AudioCensorTab } from './AudioCensorTab';
import {
  createDefaultAudioCensorConfig,
  type AudioCensorConfig,
  type CustomCensorSound,
} from '../utils/audioCensor';
import type { CustomContextSpecialConfig } from '../specialPresets/types';
import { LyricLine } from '../types';
import { LYRIC_FILE_ACCEPT, parseLyricFileContent, parseTimestamp } from '../utils/parsers';
import { applyHotFixToNormalizedResult } from '../utils/lyricHotfix';
import { useUI } from '../contexts/UIContext';
import {
  AUDIOCPP_CHUNK_OPTIONS,
  AUDIOCPP_LANGUAGES,
  AudioCppChunkSec,
  COHERE_LANGUAGES,
  COHERE_MODELS,
  SPEECHCPP_LANGUAGES,
  SpeechCppDecodingMode,
  SpeechCppNoiseReduction,
  SpeechCppTranscriptMode,
  SpeechCppVadMode,
  TranscriptionProvider,
  WHISPERX_LANGUAGES,
  clampNum,
  getAudioCppModelOptions,
  getGeminiModelOptions,
  getProviderLabel,
  getProviderShortLabel,
  getSpeechCppModelOptions,
  getWhisperXModelOptions,
  resolveGeminiApiKey,
  useTranscriptionConfig,
} from '../services/transcriptionConfig';
import {
  fetchGeminiModels,
  inferAudioMimeType,
  transcribeAudio as transcribeWithGemini,
} from '../services/geminiService';
import {
  AudioCppServerInfo,
  HealthCheckResult,
  NormalizedTranscriptResult,
  NormalizedWord,
  SpeechCppServerInfo,
  abortLocalJob,
  blobToWavFile,
  buildAudioCppAlignBatches,
  buildPreviewLines,
  checkAudioCppHealth,
  checkCohereHealth,
  checkSpeechCppHealth,
  checkWhisperXHealth,
  detectAndNormalizeRawJson,
  fileToBase64,
  fmtClock,
  formatBytes,
  getAudioCppServeCommand,
  getSpeechCppServeCommand,
  isHttpsToHttpMix,
  normalizeAudioCppUrl,
  normalizeSpeechCppUrl,
  normalizedResultToLyricLines,
  runAudioCppTranscription,
  runCohereTranscription,
  runSpeechCppTranscription,
  runWhisperXTranscription,
  switchCohereModel,
} from '../services/localTranscribeService';

interface TranscriptionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'transcribe' | 'audio-censor';
  currentAudioFile: File | null;
  currentLyrics: LyricLine[];
  currentTrackTitle?: string;
  onApplyLyrics: (lyrics: LyricLine[], label: string, duration?: number) => void;
  onLoadAudioAndLyrics?: (file: File, lyrics: LyricLine[], label: string) => void;
  onLoadAudioOnly?: (file: File) => void;
  audioCensorConfig?: AudioCensorConfig;
  setAudioCensorConfig?: React.Dispatch<React.SetStateAction<AudioCensorConfig>>;
  customCensorSounds?: CustomCensorSound[];
  setCustomCensorSounds?: React.Dispatch<React.SetStateAction<CustomCensorSound[]>>;
  renderCustomContextConfig?: CustomContextSpecialConfig;
  onSyncToRenderCustomContext?: (
    rules: Pick<
      CustomContextSpecialConfig,
      | 'matchMode'
      | 'wordlist'
      | 'wordPairs'
      | 'charList'
      | 'charPairs'
      | 'whitelist'
      | 'contextTriggers'
      | 'caseSensitive'
      | 'wholeWordOnly'
    >
  ) => void;
}

const MAX_GEMINI_BYTES = 19.5 * 1024 * 1024;

function geminiSegmentsToNormalized(
  segments: { startTime: string; endTime: string; text: string; words?: { text: string; startTime: string; endTime: string }[] }[],
  file: File,
  model: string,
  granularity: 'line' | 'word'
): NormalizedTranscriptResult {
  const flatWords: NormalizedWord[] = [];
  const normSegments = segments.map(s => {
    const start = parseTimestamp(s.startTime);
    const end = Math.max(start, parseTimestamp(s.endTime));
    const words = (s.words || []).map(w => {
      const ws = parseTimestamp(w.startTime);
      const we = Math.max(ws, parseTimestamp(w.endTime));
      const nw: NormalizedWord = { word: w.text, start: ws, end: we };
      flatWords.push(nw);
      return nw;
    });
    return {
      start,
      end,
      text: s.text,
      words,
    };
  });

  return {
    provider: 'cohere', // compatible normalized shape for preview
    mode: granularity,
    model,
    device: 'cloud',
    filename: file.name,
    language: 'auto',
    duration: 0,
    text: normSegments.map(s => s.text).join('\n'),
    words: flatWords,
    segments: normSegments,
    warnings: [],
    raw: { provider: 'gemini', model, granularity, segments },
  };
}

function lyricLinesToNormalized(
  lyrics: LyricLine[],
  filename: string,
  provider: TranscriptionProvider
): NormalizedTranscriptResult {
  const flatWords: NormalizedWord[] = [];
  let maxEnd = 0;
  const segments = lyrics
    .filter(l => (l.text || '').trim().length > 0 || (l.words && l.words.length > 0))
    .map((l, idx, arr) => {
      const start = Math.max(0, Number.isFinite(l.time) ? l.time : 0);
      const nextStart = arr[idx + 1]?.time;
      const end =
        l.endTime !== undefined && Number.isFinite(l.endTime) && l.endTime > start
          ? l.endTime
          : nextStart !== undefined && nextStart > start
            ? nextStart
            : start + 2.5;
      if (end > maxEnd) maxEnd = end;
      const words: NormalizedWord[] = (l.words || []).map(w => {
        const ws = Math.max(0, Number.isFinite(w.startTime) ? w.startTime : start);
        const we = Math.max(ws + 0.02, Number.isFinite(w.endTime) && w.endTime > ws ? w.endTime : ws + 0.2);
        if (we > maxEnd) maxEnd = we;
        const nw: NormalizedWord = { word: w.text, start: ws, end: we };
        flatWords.push(nw);
        return nw;
      });
      return {
        start,
        end,
        text: l.text,
        words,
      };
    });

  return {
    provider: provider === 'gemini' ? 'cohere' : provider,
    mode: flatWords.length > 0 ? 'word' : 'line',
    model: 'imported-subtitle',
    device: 'local',
    filename: filename || 'imported.lrc',
    language: 'auto',
    duration: maxEnd,
    text: segments.map(s => s.text).join('\n'),
    words: flatWords,
    segments,
    warnings: [],
    elapsed: '—',
    raw: { imported: true, filename: filename || 'imported', lines: lyrics },
  };
}

export const TranscriptionSettingsModal: React.FC<TranscriptionSettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'transcribe',
  currentAudioFile,
  currentLyrics,
  currentTrackTitle,
  onApplyLyrics,
  onLoadAudioAndLyrics,
  onLoadAudioOnly,
  audioCensorConfig: propAudioCensorConfig,
  setAudioCensorConfig: propSetAudioCensorConfig,
  customCensorSounds: propCustomCensorSounds,
  setCustomCensorSounds: propSetCustomCensorSounds,
  renderCustomContextConfig,
  onSyncToRenderCustomContext,
}) => {
  const { toast, confirm } = useUI();
  const { config, updateConfig, resetConfig, cachedModels, updateCachedModels } = useTranscriptionConfig();

  const [modalMode, setModalMode] = useState<'transcribe' | 'audio-censor'>(initialTab);
  const [audioCensorCount, setAudioCensorCount] = useState(0);
  const [fallbackCensorConfig, setFallbackCensorConfig] = useState<AudioCensorConfig>(() =>
    createDefaultAudioCensorConfig()
  );
  const [fallbackCustomSounds, setFallbackCustomSounds] = useState<CustomCensorSound[]>([]);

  const audioCensorConfig = propAudioCensorConfig ?? fallbackCensorConfig;
  const setAudioCensorConfig = propSetAudioCensorConfig ?? setFallbackCensorConfig;
  const customCensorSounds = propCustomCensorSounds ?? fallbackCustomSounds;
  const setCustomCensorSounds = propSetCustomCensorSounds ?? setFallbackCustomSounds;

  useEffect(() => {
    if (isOpen) {
      setModalMode(initialTab || 'transcribe');
    }
  }, [isOpen, initialTab]);

  // Local UI state
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showCohereKey, setShowCohereKey] = useState(false);
  const [showSpeechCppKey, setShowSpeechCppKey] = useState(false);
  const [showAudioCppKey, setShowAudioCppKey] = useState(false);
  const [copiedServeCmd, setCopiedServeCmd] = useState(false);
  const [copiedAudioCppCmd, setCopiedAudioCppCmd] = useState(false);
  const [speechCppServerInfo, setSpeechCppServerInfo] = useState<SpeechCppServerInfo | null>(null);
  const [audioCppServerInfo, setAudioCppServerInfo] = useState<AudioCppServerInfo | null>(null);
  const [customGeminiModel, setCustomGeminiModel] = useState('');
  const [fetchingGeminiModels, setFetchingGeminiModels] = useState(false);
  const [switchingCohereModel, setSwitchingCohereModel] = useState(false);
  const [alignText, setAlignText] = useState('');
  const [audioCppAlignText, setAudioCppAlignText] = useState('');
  const [hfToken, setHfToken] = useState(''); // intentionally NOT saved to localStorage
  const [outputTab, setOutputTab] = useState<'preview' | 'json'>('preview');
  const [wordFilter, setWordFilter] = useState('');
  const [copiedJson, setCopiedJson] = useState(false);

  // Track last probed URLs to avoid auto-sending API keys to newly edited untrusted hosts on blur
  const lastCheckedUrlsRef = useRef<{ cohere: string; speechcpp: string; audiocpp: string }>({
    cohere: config.cohere.url,
    speechcpp: config.speechcpp.url,
    audiocpp: config.audiocpp.url,
  });

  // Import Raw JSON / Lyrics / Subtitle sub-modal
  const [showImportJson, setShowImportJson] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importJsonFileName, setImportJsonFileName] = useState('');
  const [importJsonSnapshot, setImportJsonSnapshot] = useState('');
  const [importJsonError, setImportJsonError] = useState('');
  const [importedSubLyrics, setImportedSubLyrics] = useState<LyricLine[] | null>(null);
  const [importedSubLabel, setImportedSubLabel] = useState('');
  const importFileInputRef = useRef<HTMLInputElement>(null);

  // Audio source inside modal (custom file / mic overrides player audio)
  const [customAudioFile, setCustomAudioFile] = useState<File | null>(null);
  const [customAudioSource, setCustomAudioSource] = useState<'file' | 'mic' | null>(null);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [previewTime, setPreviewTime] = useState(0);

  // Microphone recording state
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);
  const [micStatus, setMicStatus] = useState<{ msg: string; isError?: boolean } | null>(null);
  const micRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micChunksRef = useRef<Blob[]>([]);
  const micTimerRef = useRef<number | null>(null);

  // Per-provider isolated results + pre-hotfix original snapshots
  const [results, setResults] = useState<Partial<Record<TranscriptionProvider, NormalizedTranscriptResult>>>({});
  const [originalResults, setOriginalResults] = useState<Partial<Record<TranscriptionProvider, NormalizedTranscriptResult>>>({});
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const healthSeqRef = useRef(0);

  // Running job state
  const [isRunning, setIsRunning] = useState(false);
  const [isAborting, setIsAborting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ msg: string; tone: 'idle' | 'ok' | 'warn' | 'err' }>({
    msg: 'Ready. Press Ctrl+Enter to run.',
    tone: 'idle',
  });
  const [progress, setProgress] = useState<{ pct: number; indeterminate: boolean; visible: boolean }>({
    pct: 0,
    indeterminate: false,
    visible: false,
  });
  const [elapsedSec, setElapsedSec] = useState<string>('');
  const abortCtrlRef = useRef<AbortController | null>(null);
  const abortFallbackTimerRef = useRef<number | null>(null);
  const activeJobRef = useRef<{ provider: TranscriptionProvider; jobId: string | null } | null>(null);
  const abortRequestedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);

  const selectedAudioFile = customAudioFile || currentAudioFile || null;
  const activeResult = results[config.provider] || null;
  const hasOriginalSnapshot = Boolean(originalResults[config.provider]);

  const handleApplyHotFix = () => {
    if (!activeResult) return;
    const provider = config.provider;
    const { result: fixed, changed } = applyHotFixToNormalizedResult(activeResult);
    if (!changed) {
      toast.info('Timestamps & spacing are already clean.');
      return;
    }
    setOriginalResults(prev => (prev[provider] ? prev : { ...prev, [provider]: activeResult }));
    setResults(prev => ({ ...prev, [provider]: fixed }));
    toast.success('Hot Fix applied (cleaned whitespace, trimmed overlaps & filled word gaps).');
  };

  const handleRestoreOriginalTimestamps = () => {
    const provider = config.provider;
    const orig = originalResults[provider];
    if (!orig) return;
    setResults(prev => ({ ...prev, [provider]: orig }));
    setOriginalResults(prev => {
      const next = { ...prev };
      delete next[provider];
      return next;
    });
    toast.info('Restored original timestamps.');
  };
  const geminiModels = useMemo(
    () => getGeminiModelOptions(cachedModels.gemini, config.gemini.model),
    [cachedModels.gemini, config.gemini.model]
  );
  const whisperxModels = useMemo(
    () => getWhisperXModelOptions(cachedModels.whisperx, config.whisperx.model),
    [cachedModels.whisperx, config.whisperx.model]
  );
  const speechCppModels = useMemo(
    () =>
      getSpeechCppModelOptions(
        cachedModels.speechcpp,
        speechCppServerInfo?.recognition?.id || cachedModels.speechcppActiveId,
        config.speechcpp.model
      ),
    [cachedModels.speechcpp, cachedModels.speechcppActiveId, speechCppServerInfo, config.speechcpp.model]
  );
  const audioCppModels = useMemo(
    () =>
      getAudioCppModelOptions(
        audioCppServerInfo?.checked ? audioCppServerInfo.models : cachedModels.audiocpp,
        config.audiocpp.mode,
        config.audiocpp.model
      ),
    [audioCppServerInfo, cachedModels.audiocpp, config.audiocpp.mode, config.audiocpp.model]
  );
  const speechCppServeCmd = useMemo(() => getSpeechCppServeCommand(), []);
  const audioCppServeCmd = useMemo(() => getAudioCppServeCommand(), []);
  const speechCppHttpsMix = useMemo(
    () => isHttpsToHttpMix(normalizeSpeechCppUrl(config.speechcpp.url)),
    [config.speechcpp.url]
  );
  const audioCppHttpsMix = useMemo(
    () => isHttpsToHttpMix(normalizeAudioCppUrl(config.audiocpp.url)),
    [config.audiocpp.url]
  );

  // Manage preview object URL
  useEffect(() => {
    if (!isOpen || !selectedAudioFile) {
      setPreviewAudioUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewTime(0);
      return;
    }
    const url = URL.createObjectURL(selectedAudioFile);
    setPreviewAudioUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    setPreviewTime(0);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, selectedAudioFile]);

  // Sync preview playback highlight via RAF
  useEffect(() => {
    const audio = previewAudioRef.current;
    if (!audio || !isOpen) return;

    const tick = () => {
      setPreviewTime(audio.currentTime || 0);
      if (!audio.paused && !audio.ended) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    const onPlay = () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    };
    const onPause = () => {
      cancelAnimationFrame(rafRef.current);
      setPreviewTime(audio.currentTime || 0);
    };
    const onSeeked = () => setPreviewTime(audio.currentTime || 0);

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onPause);
    audio.addEventListener('seeked', onSeeked);
    return () => {
      cancelAnimationFrame(rafRef.current);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onPause);
      audio.removeEventListener('seeked', onSeeked);
    };
  }, [isOpen, previewAudioUrl]);

  // Auto-scroll active preview line during preview audio playback
  useEffect(() => {
    if (!isOpen || outputTab !== 'preview' || !config.autoScroll) return;
    const audio = previewAudioRef.current;
    const box = previewBoxRef.current;
    if (!audio || audio.paused || !box) return;
    const activeEl = box.querySelector('[data-preview-active="true"]') as HTMLElement | null;
    if (!activeEl) return;
    const r = activeEl.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top + 12 || r.bottom > b.bottom - 12) {
      box.scrollTo({
        top: Math.max(0, box.scrollTop + (r.top - b.top) - box.clientHeight / 3),
        behavior: 'smooth',
      });
    }
  }, [isOpen, outputTab, config.autoScroll, previewTime]);

  // Health check helper
  const runHealthCheck = useCallback(
    async (provider: TranscriptionProvider = config.provider, syncActiveModel = false, urlOverride?: string) => {
      const seq = ++healthSeqRef.current;
      if (provider === 'gemini') {
        const key = resolveGeminiApiKey(config.gemini.apiKey);
        setCheckingHealth(false);
        setHealth(
          key
            ? {
                ok: true,
                status: 'ok',
                label: `Key ready · ${config.gemini.model}`,
                detail: 'Gemini API key configured. Click Refresh Models to verify connectivity.',
              }
            : {
                ok: false,
                status: 'err',
                label: 'API Key required',
                detail: 'Paste your Gemini API Key (kept in memory only) or set GEMINI_API_KEY in .env.local for local dev.',
              }
        );
        return;
      }

      setCheckingHealth(true);
      setHealth({ ok: false, status: 'busy', label: 'Checking API...', detail: 'Pinging local server...' });
      const cohereCfg = urlOverride && provider === 'cohere' ? { ...config.cohere, url: urlOverride } : config.cohere;
      const speechCfg = urlOverride && provider === 'speechcpp' ? { ...config.speechcpp, url: urlOverride } : config.speechcpp;
      const audioCfg = urlOverride && provider === 'audiocpp' ? { ...config.audiocpp, url: urlOverride } : config.audiocpp;
      const whisperCfg = urlOverride && provider === 'whisperx' ? { ...config.whisperx, url: urlOverride } : config.whisperx;

      if (provider === 'cohere') {
        lastCheckedUrlsRef.current.cohere = cohereCfg.url;
      } else if (provider === 'speechcpp') {
        lastCheckedUrlsRef.current.speechcpp = speechCfg.url;
      } else if (provider === 'audiocpp') {
        lastCheckedUrlsRef.current.audiocpp = audioCfg.url;
      }

      const res =
        provider === 'cohere'
          ? await checkCohereHealth(cohereCfg)
          : provider === 'speechcpp'
            ? await checkSpeechCppHealth(speechCfg)
            : provider === 'audiocpp'
              ? await checkAudioCppHealth(audioCfg)
              : await checkWhisperXHealth(whisperCfg);

      if (seq !== healthSeqRef.current) return;
      setCheckingHealth(false);
      setHealth(res);

      if (provider === 'cohere') {
        if (res.resolvedUrl && res.resolvedUrl !== cohereCfg.url) {
          lastCheckedUrlsRef.current.cohere = res.resolvedUrl;
          updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, url: res.resolvedUrl! } }));
        }
        if (syncActiveModel && res.activeModel) {
          updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, model: res.activeModel! } }));
        }
      } else if (provider === 'whisperx' && res.whisperxModels && res.whisperxModels.length > 0) {
        updateCachedModels({ whisperx: res.whisperxModels });
        const modelNames = res.whisperxModels.map(m => m.value);
        if (!modelNames.includes(config.whisperx.model)) {
          const fallback = modelNames.includes('small') ? 'small' : modelNames[0];
          updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, model: fallback } }));
        }
      } else if (provider === 'speechcpp') {
        if (res.speechCppInfo) {
          setSpeechCppServerInfo(res.speechCppInfo);
        }
        if (res.speechCppModels) {
          updateCachedModels({
            speechcpp: res.speechCppModels,
            speechcppActiveId: res.speechCppInfo?.recognition?.id || '',
          });
        }
      } else if (provider === 'audiocpp') {
        if (res.audioCppInfo) {
          setAudioCppServerInfo(res.audioCppInfo);
        }
        if (res.audioCppModels) {
          updateCachedModels({
            audiocpp: res.audioCppModels,
          });
        }
      }
    },
    [
      config.provider,
      config.gemini.apiKey,
      config.gemini.model,
      config.cohere,
      config.whisperx,
      config.speechcpp,
      config.audiocpp,
      updateConfig,
      updateCachedModels,
    ]
  );

  // Trigger health check when opened or provider switched
  useEffect(() => {
    if (!isOpen) return;
    void runHealthCheck(config.provider, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, config.provider]);

  // Refresh mic devices on open
  const refreshMicDevices = useCallback(async (showFeedback = false) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
      setMicDevices(devices);
      if (showFeedback) {
        setMicStatus({
          msg: devices.length ? `${devices.length} microphone${devices.length === 1 ? '' : 's'} detected.` : 'No microphone detected.',
          isError: !devices.length,
        });
      }
    } catch (err: any) {
      if (showFeedback) setMicStatus({ msg: `Could not list microphones: ${err?.message || err}`, isError: true });
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void refreshMicDevices(false);
    }
  }, [isOpen, refreshMicDevices]);

  // Cleanup mic & timers on unmount
  useEffect(() => {
    return () => {
      if (micTimerRef.current) clearInterval(micTimerRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (abortFallbackTimerRef.current) clearTimeout(abortFallbackTimerRef.current);
      if (micRecorderRef.current?.state === 'recording') {
        try {
          micRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      micStreamRef.current?.getTracks().forEach(t => t.stop());
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Release active microphone stream and pause preview audio when modal closes
  useEffect(() => {
    if (isOpen) return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    if (micRecorderRef.current?.state === 'recording') {
      try {
        micRecorderRef.current.stop();
      } catch {
        // ignore
      }
    } else if (micStreamRef.current) {
      stopMicStream();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const stopMicStream = () => {
    if (micTimerRef.current) {
      clearInterval(micTimerRef.current);
      micTimerRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    setIsRecording(false);
  };

  const toggleMicRecording = async () => {
    if (isRecording && micRecorderRef.current?.state === 'recording') {
      micRecorderRef.current.stop();
      return;
    }

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setMicStatus({ msg: 'Microphone requires HTTPS or http://localhost / http://127.0.0.1.', isError: true });
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setMicStatus({ msg: 'Browser does not support MediaRecorder.', isError: true });
      return;
    }

    setMicStatus({ msg: 'Requesting microphone access...' });
    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedMicId
          ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      micStreamRef.current = stream;
      void refreshMicDevices(false);

      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = preferred.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      micRecorderRef.current = recorder;
      micChunksRef.current = [];

      recorder.ondataavailable = evt => {
        if (evt.data?.size > 0) micChunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        const actualMime = recorder.mimeType || micChunksRef.current[0]?.type || 'audio/webm';
        const ext = actualMime.includes('ogg') ? 'ogg' : actualMime.includes('mp4') ? 'm4a' : actualMime.includes('wav') ? 'wav' : 'webm';
        const blob = new Blob(micChunksRef.current, { type: actualMime });
        micChunksRef.current = [];
        micRecorderRef.current = null;
        stopMicStream();

        if (!blob.size) {
          setMicStatus({ msg: 'Recording is empty.', isError: true });
          return;
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const baseName = `mic-recording-${stamp}`;
        setMicStatus({ msg: 'Finalizing WAV recording...' });
        const wavFile = await blobToWavFile(blob, baseName);
        const finalFile = wavFile || new File([blob], `${baseName}.${ext}`, { type: actualMime });
        setCustomAudioFile(finalFile);
        setCustomAudioSource('mic');
        setMicStatus({ msg: `Ready (${formatBytes(finalFile.size)}).` });
      };

      recorder.start(250);
      setIsRecording(true);
      setMicSeconds(0);
      const startedAt = Date.now();
      setMicStatus({ msg: 'Recording... click again to stop.' });
      micTimerRef.current = window.setInterval(() => {
        setMicSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);
    } catch (err: any) {
      stopMicStream();
      setMicStatus({ msg: `Mic error: ${err?.message || err?.name || 'Access denied'}`, isError: true });
    }
  };

  // Timer helpers
  const startTimer = () => {
    const t0 = performance.now();
    setElapsedSec('0.0s');
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSec(`${((performance.now() - t0) / 1000).toFixed(1)}s`);
    }, 100);
    return t0;
  };

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Fetch live Gemini models
  const handleRefreshGeminiModels = async () => {
    const key = resolveGeminiApiKey(config.gemini.apiKey);
    if (!key) {
      toast.error('Enter your Gemini API Key first.');
      return;
    }
    setFetchingGeminiModels(true);
    try {
      const models = await fetchGeminiModels(key);
      updateCachedModels({ gemini: models });
      if (!models.some(m => m.value === config.gemini.model)) {
        updateConfig(prev => ({ ...prev, gemini: { ...prev.gemini, model: models[0].value } }));
      }
      toast.success(`Loaded ${models.length} available Gemini models.`);
      setHealth({
        ok: true,
        status: 'ok',
        label: `${models.length} models ready`,
        detail: 'Gemini API connection verified.',
      });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to fetch Gemini models.');
    } finally {
      setFetchingGeminiModels(false);
    }
  };

  // Cohere switch model
  const handleSwitchCohereModel = async () => {
    setSwitchingCohereModel(true);
    const target = config.cohere.model;
    setStatusMsg({ msg: `Switching Cohere model to ${target.split('/').pop()}...`, tone: 'idle' });
    setProgress({ pct: 0, indeterminate: true, visible: true });
    const t0 = startTimer();
    try {
      const res = await switchCohereModel(config.cohere, target);
      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
      updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, model: res.model } }));
      setStatusMsg({
        msg: res.fallbackUsed
          ? `Auto-fallback to ${res.model.split('/').pop()} on ${res.device || '?'} (${elapsed}s).`
          : `Loaded ${res.model.split('/').pop()} on ${res.device || '?'} (${elapsed}s).`,
        tone: res.fallbackUsed ? 'warn' : 'ok',
      });
      void runHealthCheck('cohere', true);
    } catch (err: any) {
      setStatusMsg({ msg: `Model switch error: ${err?.message || err}`, tone: 'err' });
      toast.error(err?.message || 'Model switch failed.');
    } finally {
      stopTimer();
      setProgress({ pct: 0, indeterminate: false, visible: false });
      setSwitchingCohereModel(false);
    }
  };

  const handleCopyServeCommand = async () => {
    try {
      await navigator.clipboard.writeText(speechCppServeCmd);
      setCopiedServeCmd(true);
      setTimeout(() => setCopiedServeCmd(false), 1800);
      toast.success('speech serve command copied.');
    } catch {
      toast.error('Failed to copy command.');
    }
  };

  const handleCopyAudioCppServeCommand = async () => {
    try {
      await navigator.clipboard.writeText(audioCppServeCmd);
      setCopiedAudioCppCmd(true);
      setTimeout(() => setCopiedAudioCppCmd(false), 1800);
      toast.success('audiocpp_server command copied.');
    } catch {
      toast.error('Failed to copy command.');
    }
  };

  // Run transcription
  const handleRun = useCallback(async () => {
    if (isRunning) return;
    if (!selectedAudioFile) {
      toast.error('Select an audio file (or load one in the player) first.');
      return;
    }

    const provider = config.provider;
    if (provider === 'gemini') {
      if (!navigator.onLine) {
        toast.error('No internet connection for Gemini transcription.');
        return;
      }
      const key = resolveGeminiApiKey(config.gemini.apiKey);
      if (!key) {
        toast.error('Please enter your Gemini API Key.');
        return;
      }
      if (selectedAudioFile.size > MAX_GEMINI_BYTES) {
        toast.error(`File is too large (${(selectedAudioFile.size / 1024 / 1024).toFixed(1)}MB). Gemini inline audio limit is ~20MB.`);
        return;
      }
    } else if (provider === 'cohere') {
      if (config.cohere.mode === 'align' && !alignText.trim()) {
        toast.error('Enter reference lyrics text for Cohere Forced Alignment.');
        return;
      }
    } else if (provider === 'audiocpp' && config.audiocpp.mode === 'align') {
      if (config.audiocpp.alignBatched) {
        const batchCount = buildAudioCppAlignBatches(currentLyrics, { maxWindowMs: 90000 }).length;
        if (!batchCount) {
          toast.error('No timed lyrics lines found in player for batched alignment. Load timed lyrics (.lrc/.srt) first.');
          return;
        }
      } else if (!audioCppAlignText.trim()) {
        toast.error('Enter reference lyrics text for audio.cpp Forced Alignment.');
        return;
      }
      if (!config.audiocpp.language || config.audiocpp.language === 'auto') {
        toast.error('Select a specific Language (not Auto-detect) for audio.cpp Forced Alignment.');
        return;
      }
    } else if (provider === 'whisperx') {
      if (config.whisperx.diarize && !hfToken.trim()) {
        toast.error('Enter a Hugging Face read token to enable diarization.');
        return;
      }
    }

    if (abortFallbackTimerRef.current) {
      clearTimeout(abortFallbackTimerRef.current);
      abortFallbackTimerRef.current = null;
    }
    setIsRunning(true);
    setIsAborting(false);
    abortRequestedRef.current = false;
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    activeJobRef.current = { provider, jobId: null };
    setProgress({ pct: 0, indeterminate: true, visible: true });
    setStatusMsg({ msg: `Starting ${getProviderLabel(provider)}...`, tone: 'idle' });
    const t0 = startTimer();

    try {
      let normalized: NormalizedTranscriptResult | null = null;

      if (provider === 'gemini') {
        setStatusMsg({ msg: `Uploading & transcribing with ${config.gemini.model}...`, tone: 'idle' });
        const base64 = await fileToBase64(selectedAudioFile);
        const mime = inferAudioMimeType(selectedAudioFile.name, selectedAudioFile.type);
        const segments = await transcribeWithGemini(
          config.gemini.model,
          base64,
          mime,
          resolveGeminiApiKey(config.gemini.apiKey),
          ctrl.signal,
          config.gemini.granularity
        );
        normalized = geminiSegmentsToNormalized(segments, selectedAudioFile, config.gemini.model, config.gemini.granularity);
      } else if (provider === 'cohere') {
        normalized = await runCohereTranscription(selectedAudioFile, config.cohere, {
          alignText,
          signal: ctrl.signal,
          onStatus: msg => setStatusMsg({ msg, tone: 'idle' }),
          onJobId: jobId => {
            if (activeJobRef.current) activeJobRef.current.jobId = jobId;
          },
        });
      } else if (provider === 'speechcpp') {
        normalized = await runSpeechCppTranscription(selectedAudioFile, config.speechcpp, {
          serverInfo: speechCppServerInfo,
          onServerInfo: info => {
            setSpeechCppServerInfo(info);
            const models: { value: string; label: string }[] = [];
            const seen = new Set<string>();
            if (info.recognition && !seen.has(info.recognition.id)) {
              seen.add(info.recognition.id);
              models.push({ value: info.recognition.id, label: info.recognition.id });
            }
            for (const id of info.genericModels) {
              if (!seen.has(id)) {
                seen.add(id);
                models.push({ value: id, label: id });
              }
            }
            updateCachedModels({
              speechcpp: models,
              speechcppActiveId: info.recognition?.id || '',
            });
          },
          signal: ctrl.signal,
          onStatus: msg => setStatusMsg({ msg, tone: 'idle' }),
          onProgress: (pct, ind) => setProgress({ pct, indeterminate: ind, visible: true }),
        });
      } else if (provider === 'audiocpp') {
        normalized = await runAudioCppTranscription(selectedAudioFile, config.audiocpp, {
          serverInfo: audioCppServerInfo,
          onServerInfo: info => {
            setAudioCppServerInfo(info);
            updateCachedModels({ audiocpp: info.models });
          },
          alignText: audioCppAlignText,
          timedLines: currentLyrics,
          signal: ctrl.signal,
          onStatus: msg => setStatusMsg({ msg, tone: 'idle' }),
          onProgress: (pct, ind) => setProgress({ pct, indeterminate: ind, visible: true }),
        });
      } else {
        normalized = await runWhisperXTranscription(selectedAudioFile, config.whisperx, {
          hfToken,
          signal: ctrl.signal,
          onStatus: msg => setStatusMsg({ msg, tone: 'idle' }),
          onProgress: (pct, ind) => setProgress({ pct, indeterminate: ind, visible: true }),
          onJobId: jobId => {
            if (activeJobRef.current) activeJobRef.current.jobId = jobId;
          },
        });
      }

      if (!normalized) {
        setStatusMsg({ msg: 'Request aborted.', tone: 'idle' });
        toast.info('Transcription aborted.');
        return;
      }

      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      normalized.elapsed = elapsed;
      setResults(prev => ({ ...prev, [provider]: normalized! }));
      setOriginalResults(prev => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      setOutputTab('preview');
      const warnState = normalized.warnings.length > 0 ? 'warn' : 'ok';
      const countPart =
        normalized.words.length > 0
          ? `${normalized.words.length} words`
          : normalized.segments.length > 0
            ? `${normalized.segments.length} segments`
            : 'text ready';
      setStatusMsg({
        msg: `Done in ${elapsed}s · ${countPart}.`,
        tone: warnState,
      });
      toast.success(`${getProviderLabel(provider)} completed (${elapsed}s).`);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatusMsg({ msg: 'Request aborted.', tone: 'idle' });
        toast.info('Transcription aborted.');
      } else {
        const msg = err?.message || String(err);
        setStatusMsg({ msg: `Error: ${msg}`, tone: 'err' });
        toast.error(msg);
      }
    } finally {
      stopTimer();
      if (abortFallbackTimerRef.current) {
        clearTimeout(abortFallbackTimerRef.current);
        abortFallbackTimerRef.current = null;
      }
      setProgress({ pct: 0, indeterminate: false, visible: false });
      abortCtrlRef.current = null;
      activeJobRef.current = null;
      abortRequestedRef.current = false;
      setIsAborting(false);
      setIsRunning(false);
    }
  }, [
    isRunning,
    selectedAudioFile,
    config,
    alignText,
    audioCppAlignText,
    currentLyrics,
    hfToken,
    speechCppServerInfo,
    audioCppServerInfo,
    updateCachedModels,
    toast,
  ]);

  const handleAbort = async () => {
    if (!isRunning || abortRequestedRef.current) return;
    abortRequestedRef.current = true;
    setIsAborting(true);
    setStatusMsg({ msg: 'Aborting active job...', tone: 'warn' });

    const job = activeJobRef.current;
    const ctrl = abortCtrlRef.current;
    if (job && job.jobId && (job.provider === 'cohere' || (job.provider === 'whisperx' && config.whisperx.apiMode === 'v2'))) {
      const timeoutMs = job.provider === 'whisperx' ? 6000 : 3500;
      if (abortFallbackTimerRef.current) clearTimeout(abortFallbackTimerRef.current);
      abortFallbackTimerRef.current = window.setTimeout(() => ctrl?.abort(), timeoutMs);
      const ok = await abortLocalJob(
        job.provider,
        job.provider === 'cohere' ? config.cohere.url : config.whisperx.url,
        job.jobId,
        job.provider === 'cohere' ? config.cohere.apiKey : undefined,
        config.whisperx.apiMode
      );
      if (!ok) {
        ctrl?.abort();
      }
    } else {
      ctrl?.abort();
    }
  };

  const keepProviderSegments =
    (config.provider === 'whisperx' && config.whisperx.keepSegments) ||
    (config.provider === 'speechcpp' && config.speechcpp.keepSegments) ||
    (config.provider === 'audiocpp' && config.audiocpp.keepSegments);

  // Preview lines computation
  const previewLines = useMemo(() => {
    if (!activeResult) return [];
    if (config.provider === 'gemini') {
      return activeResult.segments.map(seg => ({
        start: seg.start,
        end: seg.end,
        text: seg.text,
        words: seg.words,
        speaker: '',
      }));
    }
    return buildPreviewLines(activeResult, config.lineBreak, keepProviderSegments);
  }, [activeResult, config.provider, config.lineBreak, keepProviderSegments]);

  const convertActiveResultToLyrics = (): LyricLine[] => {
    if (!activeResult) return [];
    if (config.provider === 'gemini') {
      return activeResult.segments
        .map(s => ({
          time: s.start,
          endTime: s.end > s.start ? s.end : s.start + 0.5,
          text: s.text,
          words:
            s.words && s.words.length > 0
              ? s.words.map(w => ({ text: w.word, startTime: w.start, endTime: Math.max(w.start + 0.02, w.end) }))
              : undefined,
        }))
        .sort((a, b) => a.time - b.time);
    }
    return normalizedResultToLyricLines(activeResult, config.lineBreak, keepProviderSegments);
  };

  const getFileProviderTag = (provider: TranscriptionProvider): string =>
    provider === 'speechcpp' ? 'speech.cpp' : provider === 'audiocpp' ? 'audio.cpp' : provider;

  const handleApplyLyrics = async () => {
    if (!activeResult) return;
    const lyrics = convertActiveResultToLyrics();
    if (!lyrics.length) {
      toast.error('No lyric lines to apply.');
      return;
    }
    if (currentLyrics.length > 0) {
      const ok = await confirm(
        `Replace currently loaded lyrics (${currentLyrics.length} lines) with ${lyrics.length} lines from ${getProviderLabel(config.provider)}?`,
        'Replace Lyrics'
      );
      if (!ok) return;
    }
    const provTag = getFileProviderTag(config.provider);
    const label = `${activeResult.filename.replace(/\.[^/.]+$/, '')} (${provTag}).${lyrics.some(l => l.words?.length) ? 'elrc' : 'lrc'}`;
    onApplyLyrics(lyrics, label, activeResult.duration > 0 ? activeResult.duration : undefined);
    toast.success(`Applied ${lyrics.length} lines from ${getProviderLabel(config.provider)}.`);
    onClose();
  };

  const handleApplyAudioAndLyrics = async () => {
    if (!activeResult || !customAudioFile || !onLoadAudioAndLyrics) return;
    const lyrics = convertActiveResultToLyrics();
    if (!lyrics.length) {
      toast.error('No lyric lines to apply.');
      return;
    }
    const ok = await confirm(
      `Load "${customAudioFile.name}" and replace current lyrics with ${lyrics.length} lines?`,
      'Load Audio + Lyrics'
    );
    if (!ok) return;
    const provTag = getFileProviderTag(config.provider);
    const label = `${customAudioFile.name.replace(/\.[^/.]+$/, '')} (${provTag}).${lyrics.some(l => l.words?.length) ? 'elrc' : 'lrc'}`;
    onLoadAudioAndLyrics(customAudioFile, lyrics, label);
    setCustomAudioFile(null);
    setCustomAudioSource(null);
    toast.success(`Loaded audio and ${lyrics.length} lyric lines.`);
    onClose();
  };

  const handleImportJson = (mode: 'preview' | 'direct') => {
    setImportJsonError('');
    const trimmed = importJsonText.replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
      setImportJsonError('Paste lyrics/subtitle/JSON content or load a file first.');
      return;
    }

    let normalized: NormalizedTranscriptResult | null = null;
    let parsedSubtitleLyrics: LyricLine[] | null = null;
    let isGeminiJson = false;
    let targetProvider: TranscriptionProvider = config.provider;
    let importedFormatLabel = importJsonFileName || 'Imported';

    // 1. Try JSON (raw ASR output first, then fallback to parseLyricFileContent for Apple/App JSON)
    const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
    if (looksLikeJson) {
      try {
        const parsed = JSON.parse(trimmed);
        try {
          normalized = detectAndNormalizeRawJson(parsed, importJsonFileName, config.provider);
          normalized.elapsed = '—';
          normalized.raw = parsed;
          isGeminiJson =
            parsed?.provider === 'gemini' ||
            (Array.isArray(parsed?.segments) &&
              parsed.segments[0]?.startTime !== undefined &&
              parsed.segments[0]?.start === undefined);
          targetProvider = isGeminiJson
            ? 'gemini'
            : normalized.provider === 'whisperx'
              ? 'whisperx'
              : normalized.provider === 'speechcpp'
                ? 'speechcpp'
                : normalized.provider === 'audiocpp'
                  ? 'audiocpp'
                  : 'cohere';
          importedFormatLabel = `${getProviderShortLabel(targetProvider)} JSON`;
        } catch {
          // Fallback to generic JSON lyric parsers (Apple Music JSON, LyricLine[] JSON, etc.)
          const fromJsonLyrics = parseLyricFileContent(trimmed, importJsonFileName || 'imported.json');
          if (fromJsonLyrics.length > 0) {
            parsedSubtitleLyrics = fromJsonLyrics;
            normalized = lyricLinesToNormalized(fromJsonLyrics, importJsonFileName || 'imported.json', config.provider);
            importedFormatLabel = importJsonFileName || 'JSON Lyrics';
          } else {
            setImportJsonError('Unsupported JSON structure and could not parse as lyrics JSON.');
            return;
          }
        }
      } catch (err: any) {
        // Not valid JSON — try parsing as subtitle/lyrics text below
        const fromSub = parseLyricFileContent(trimmed, importJsonFileName || 'imported.lrc');
        if (fromSub.length > 0) {
          parsedSubtitleLyrics = fromSub;
          normalized = lyricLinesToNormalized(fromSub, importJsonFileName || 'imported.lrc', config.provider);
          importedFormatLabel = importJsonFileName || 'Lyrics/Subtitle';
        } else {
          setImportJsonError(`Invalid JSON / Subtitle: ${err?.message || err}`);
          return;
        }
      }
    } else {
      // 2. Parse as LRC / ELRC / SRT / VTT / ASS / TTML / XML / SUB / Plain Text
      const fromSub = parseLyricFileContent(trimmed, importJsonFileName || 'imported.lrc');
      if (fromSub.length === 0) {
        setImportJsonError('Could not parse any lyric/subtitle lines. Supported: .lrc, .elrc, .srt, .vtt, .ass, .ttml, .xml, .json, .txt');
        return;
      }
      parsedSubtitleLyrics = fromSub;
      normalized = lyricLinesToNormalized(fromSub, importJsonFileName || 'imported.lrc', config.provider);
      importedFormatLabel = importJsonFileName || 'Lyrics/Subtitle';
    }

    if (!normalized) {
      setImportJsonError('Failed to parse imported content.');
      return;
    }

    const targetKeepSegments =
      (targetProvider === 'whisperx' && config.whisperx.keepSegments) ||
      (targetProvider === 'speechcpp' && config.speechcpp.keepSegments) ||
      (targetProvider === 'audiocpp' && config.audiocpp.keepSegments);

    const resolvedLyrics: LyricLine[] =
      parsedSubtitleLyrics ||
      (isGeminiJson
        ? normalized.segments
            .map(s => ({
              time: s.start,
              endTime: s.end > s.start ? s.end : s.start + 0.5,
              text: s.text,
              words:
                s.words.length > 0
                  ? s.words.map(w => ({ text: w.word, startTime: w.start, endTime: Math.max(w.start + 0.02, w.end) }))
                  : undefined,
            }))
            .sort((a, b) => a.time - b.time)
        : normalizedResultToLyricLines(normalized, config.lineBreak, targetKeepSegments));

    if (!resolvedLyrics.length) {
      setImportJsonError('Parsed content produced 0 lyric lines.');
      return;
    }

    // Always store imported lyrics so Audio Censor tab can also use them immediately
    setImportedSubLyrics(resolvedLyrics);
    setImportedSubLabel(importedFormatLabel);

    if (mode === 'direct') {
      const baseName = (normalized.filename || importJsonFileName || 'imported').replace(/\.[^/.]+$/, '');
      const label = parsedSubtitleLyrics
        ? `${baseName}.${resolvedLyrics.some(l => l.words?.length) ? 'elrc' : 'lrc'}`
        : `${baseName} (${getFileProviderTag(targetProvider)}).${resolvedLyrics.some(l => l.words?.length) ? 'elrc' : 'lrc'}`;
      onApplyLyrics(resolvedLyrics, label, normalized.duration > 0 ? normalized.duration : undefined);
      setShowImportJson(false);
      if (modalMode !== 'audio-censor') {
        onClose();
      }
      toast.success(`Imported ${resolvedLyrics.length} lines from ${importedFormatLabel}.`);
      return;
    }

    if (modalMode === 'audio-censor') {
      setShowImportJson(false);
      toast.success(`Loaded ${resolvedLyrics.length} lines (${importedFormatLabel}) into Audio Censor preview.`);
      return;
    }

    setResults(prev => ({ ...prev, [targetProvider]: normalized! }));
    setOriginalResults(prev => {
      const next = { ...prev };
      delete next[targetProvider];
      return next;
    });
    updateConfig(prev => ({ ...prev, provider: targetProvider }));
    setOutputTab('preview');
    setShowImportJson(false);
    setStatusMsg({
      msg: `Imported ${importedFormatLabel} · ${resolvedLyrics.length} lines${normalized.words.length ? ` · ${normalized.words.length} words` : ''}.`,
      tone: 'ok',
    });
    toast.success(`Imported ${importedFormatLabel} into ${getProviderLabel(targetProvider)} preview.`);
  };

  const handleCopyJson = async () => {
    if (!activeResult) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeResult.raw, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      toast.error('Failed to copy JSON.');
    }
  };

  const handleReset = async () => {
    if (isRunning) return;
    const ok = await confirm(
      'Reset all transcription & local API settings (provider, URLs, API keys, models, line formatting) to defaults?',
      'Reset Settings'
    );
    if (!ok) return;
    const reset = resetConfig();
    lastCheckedUrlsRef.current = {
      cohere: reset.cohere.url,
      speechcpp: reset.speechcpp.url,
      audiocpp: reset.audiocpp.url,
    };
    setSpeechCppServerInfo(null);
    setAudioCppServerInfo(null);
    setAlignText('');
    setAudioCppAlignText('');
    setCustomGeminiModel('');
    setWordFilter('');
    toast.info('Transcription settings reset to defaults.');
  };

  // Keyboard shortcuts (Escape / Ctrl+Enter)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showImportJson) {
          setShowImportJson(false);
        } else {
          onClose();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !showImportJson && !isRunning && modalMode === 'transcribe') {
        e.preventDefault();
        e.stopPropagation();
        void handleRun();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, showImportJson, isRunning, modalMode, onClose, handleRun]);

  if (!isOpen) return null;

  const seekPreviewTo = (sec: number) => {
    const audio = previewAudioRef.current;
    if (!audio || !previewAudioUrl) return;
    audio.currentTime = Math.max(0, sec);
    void audio.play().catch(() => {});
  };

  const filterLower = wordFilter.trim().toLowerCase();
  const micClock = `${String(Math.floor(micSeconds / 60)).padStart(2, '0')}:${String(micSeconds % 60).padStart(2, '0')}`;
  const scRec = speechCppServerInfo?.recognition || null;
  const scHasTimestamps = Boolean(scRec?.options?.timestamps);
  const scHasSpeakers = Boolean(speechCppServerInfo?.hasDiarization || scRec?.options?.speakers);
  const acIsAlign = config.audiocpp.mode === 'align';
  const acSpecificModels = audioCppServerInfo?.checked
    ? acIsAlign
      ? audioCppServerInfo.alignModels
      : audioCppServerInfo.asrModels
    : [];
  const acPickedModel =
    acSpecificModels.find(m => m.id === config.audiocpp.model) || acSpecificModels[0] || null;
  const acAlignLineCount = audioCppAlignText.split(/\r?\n/).filter(l => l.trim()).length;
  const acAlignWordCount = audioCppAlignText.trim() ? audioCppAlignText.trim().split(/\s+/).length : 0;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!showImportJson && !isRunning) onClose();
      }}
    >
      <div
        className="no-minimal-mode-toggle w-full max-w-[1360px] h-[88vh] max-h-[92vh] bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Config and Transcription Settings"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-zinc-900/95 shrink-0">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h2 className="text-base font-bold text-white flex items-center gap-2 whitespace-nowrap">
              <Mic size={18} className="text-orange-400" />
              Config &amp; Transcription
            </h2>
            {/* Provider Tabs */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-white/10" role="tablist">
              {(
                [
                  { id: 'gemini', label: 'Gemini AI', icon: <Sparkles size={12} /> },
                  { id: 'cohere', label: 'Cohere 2', icon: <Server size={12} /> },
                  { id: 'whisperx', label: 'WhisperX', icon: <Activity size={12} /> },
                  { id: 'speechcpp', label: 'speech.cpp', icon: <Cpu size={12} /> },
                  { id: 'audiocpp', label: 'audio.cpp', icon: <Sliders size={12} /> },
                ] as { id: TranscriptionProvider; label: string; icon: React.ReactNode }[]
              ).map(tab => {
                const active = modalMode === 'transcribe' && config.provider === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    disabled={isRunning}
                    aria-selected={active}
                    onClick={() => {
                      setModalMode('transcribe');
                      updateConfig(prev => ({ ...prev, provider: tab.id }));
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                      active
                        ? 'bg-purple-600 text-white shadow'
                        : 'text-zinc-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                );
              })}
              <div className="w-px h-4 bg-white/10 mx-0.5" />
              <button
                type="button"
                role="tab"
                disabled={isRunning}
                aria-selected={modalMode === 'audio-censor'}
                onClick={() => setModalMode('audio-censor')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  modalMode === 'audio-censor'
                    ? 'bg-rose-600 text-white shadow'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <VolumeX size={12} />
                Audio Censor
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Health Pill (transcription providers) or Offline DSP Pill (Audio Censor) */}
            {modalMode === 'transcribe' ? (
            <button
              type="button"
              onClick={() => void runHealthCheck(config.provider, false)}
              title={health?.detail || 'Click to check API status'}
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[11px] font-medium transition-colors max-w-[280px] ${
                health?.status === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : health?.status === 'err'
                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                    : 'border-white/10 bg-zinc-950 text-zinc-400 hover:text-white'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  health?.status === 'ok'
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]'
                    : health?.status === 'err'
                      ? 'bg-red-400'
                      : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span className="truncate">{checkingHealth ? 'Checking...' : health?.label || 'Check API'}</span>
            </button>
            ) : (
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[11px] font-medium ${
                audioCensorCount > 0
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-white/10 bg-zinc-950 text-zinc-400'
              }`}
              title={`${audioCensorCount} word block${audioCensorCount === 1 ? '' : 's'} marked for censoring`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  audioCensorCount > 0 ? 'bg-rose-400' : 'bg-zinc-600'
                }`}
              />
              <span className="truncate tabular-nums">{audioCensorCount} censored</span>
            </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              title="Close (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Audio Censor Tab */}
        {modalMode === 'audio-censor' ? (
          <AudioCensorTab
            config={audioCensorConfig}
            setConfig={setAudioCensorConfig}
            customSounds={customCensorSounds}
            setCustomSounds={setCustomCensorSounds}
            selectedAudioFile={selectedAudioFile}
            playerLyrics={currentLyrics}
            transcriptLyrics={activeResult ? convertActiveResultToLyrics() : null}
            importedLyrics={importedSubLyrics}
            importedLyricsLabel={importedSubLabel}
            trackTitle={currentTrackTitle}
            renderCustomContextConfig={renderCustomContextConfig}
            onSyncToRenderCustomContext={onSyncToRenderCustomContext}
            onSelectAudioFile={file => {
              setCustomAudioFile(file);
              setCustomAudioSource('file');
            }}
            onLoadAudioOnly={onLoadAudioOnly}
            onLoadAudioAndLyrics={onLoadAudioAndLyrics}
            onOpenImportModal={() => {
              setImportJsonError('');
              setShowImportJson(true);
            }}
            autoScroll={config.autoScroll}
            onChangeAutoScroll={val => updateConfig(prev => ({ ...prev, autoScroll: val }))}
            showLineTs={config.showLineTs}
            onChangeShowLineTs={val => updateConfig(prev => ({ ...prev, showLineTs: val }))}
            showWordTs={config.showWordTs}
            onChangeShowWordTs={val => updateConfig(prev => ({ ...prev, showWordTs: val }))}
            onCensorCountChange={setAudioCensorCount}
            onClose={onClose}
          />
        ) : (
        <>
        {/* Body Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 grid grid-cols-1 lg:grid-cols-[390px_minmax(0,1fr)] gap-4 items-start">
          {/* LEFT COLUMN */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Connection & Provider Config Card */}
            <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                <span>{getProviderLabel(config.provider)} Settings</span>
                {config.provider !== 'gemini' && (
                  <span className="text-[10px] normal-case font-normal text-zinc-500">Local API</span>
                )}
              </div>

              {/* GEMINI */}
              {config.provider === 'gemini' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                      <Key size={11} /> Gemini API Key
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type={showGeminiKey ? 'text' : 'password'}
                        value={config.gemini.apiKey}
                        onChange={e => updateConfig(prev => ({ ...prev, gemini: { ...prev.gemini, apiKey: e.target.value } }))}
                        placeholder="Paste AIza... API key (or use .env.local)"
                        autoComplete="off"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGeminiKey(v => !v)}
                        className="px-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white transition-colors"
                        title={showGeminiKey ? 'Hide key' : 'Show key'}
                      >
                        {showGeminiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="text-[10px] text-zinc-500">Key is kept in memory only (not saved to localStorage).</p>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
                      <span>Model</span>
                      <button
                        type="button"
                        onClick={() => void handleRefreshGeminiModels()}
                        disabled={fetchingGeminiModels}
                        className="inline-flex items-center gap-1 text-[10px] text-purple-400 hover:text-purple-300 disabled:opacity-50"
                        title="Fetch live available models from your Gemini API key"
                      >
                        <RefreshCw size={10} className={fetchingGeminiModels ? 'animate-spin' : ''} />
                        {fetchingGeminiModels ? 'Loading...' : 'Refresh Models'}
                      </button>
                    </label>
                    <select
                      value={config.gemini.model}
                      onChange={e => updateConfig(prev => ({ ...prev, gemini: { ...prev.gemini, model: e.target.value } }))}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                    >
                      {geminiModels.map(m => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-[1fr_auto] gap-1.5 items-end">
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] text-zinc-500">Custom Model ID (optional override)</label>
                      <input
                        type="text"
                        value={customGeminiModel}
                        onChange={e => setCustomGeminiModel(e.target.value)}
                        placeholder="e.g. gemini-3.8-flash"
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 text-[11px] text-zinc-200 font-mono focus:outline-none focus:border-purple-500"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!customGeminiModel.trim()}
                      onClick={() => {
                        const m = customGeminiModel.trim();
                        if (!m) return;
                        updateConfig(prev => ({ ...prev, gemini: { ...prev.gemini, model: m } }));
                        setCustomGeminiModel('');
                        toast.success(`Using model: ${m}`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] text-zinc-200 disabled:opacity-40"
                    >
                      Use
                    </button>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">Granularity Mode</label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-white/10">
                      {(['line', 'word'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateConfig(prev => ({ ...prev, gemini: { ...prev.gemini, granularity: mode } }))}
                          className={`py-1 rounded-md text-xs font-medium transition-colors ${
                            config.gemini.granularity === mode
                              ? 'bg-purple-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {mode === 'line' ? 'Line (LRC/SRT)' : 'Word (Karaoke)'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-[10.5px] text-zinc-500 leading-relaxed flex gap-1.5 items-start">
                    <Info size={12} className="shrink-0 mt-0.5 text-zinc-500" />
                    Inline audio limit is ~20MB. Automatically handles Gemini 3+ thinkingLevel compatibility with fallback.
                  </p>
                </div>
              )}

              {/* COHERE TRANSCRIBE 2 */}
              {config.provider === 'cohere' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">API Base URL</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        disabled={isRunning}
                        value={config.cohere.url}
                        onChange={e => updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, url: e.target.value } }))}
                        onBlur={() => {
                          const changed = config.cohere.url.trim() !== lastCheckedUrlsRef.current.cohere.trim();
                          if (changed && config.cohere.apiKey.trim()) {
                            setStatusMsg({
                              msg: 'URL changed — click the health pill to verify connection.',
                              tone: 'idle',
                            });
                          } else {
                            void runHealthCheck('cohere', false, config.cohere.url.trim() || undefined);
                          }
                        }}
                        placeholder="http://127.0.0.1:8000"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          const defaultUrl = 'http://127.0.0.1:8000';
                          updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, url: defaultUrl } }));
                          void runHealthCheck('cohere', false, defaultUrl);
                        }}
                        title="Fill default URL (http://127.0.0.1:8000)"
                        aria-label="Fill default Cohere URL"
                        className="px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 text-[10px] font-medium shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw size={11} />
                        Default
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      API Key <span className="text-zinc-600 font-normal">(optional X-API-Key)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type={showCohereKey ? 'text' : 'password'}
                        value={config.cohere.apiKey}
                        onChange={e => updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, apiKey: e.target.value } }))}
                        onBlur={() => void runHealthCheck('cohere', false)}
                        placeholder="Leave blank if auth disabled"
                        autoComplete="off"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCohereKey(v => !v)}
                        className="px-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white"
                      >
                        {showCohereKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="text-[10px] text-zinc-500">Key is kept in memory only (not saved to localStorage).</p>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">Model (POST /models/switch)</label>
                    <div className="flex gap-1.5">
                      <select
                        value={config.cohere.model}
                        onChange={e => updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, model: e.target.value } }))}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        {COHERE_MODELS.map(m => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={switchingCohereModel || isRunning}
                        onClick={() => void handleSwitchCohereModel()}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs font-medium text-zinc-200 disabled:opacity-50"
                      >
                        {switchingCohereModel ? '...' : 'Switch'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-white/10">
                    {(['transcribe', 'align'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, mode } }))}
                        className={`py-1 rounded-md text-xs font-medium transition-colors ${
                          config.cohere.mode === mode
                            ? 'bg-orange-600 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {mode === 'transcribe' ? 'Transcribe' : 'Forced Align'}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Language</label>
                      <select
                        value={config.cohere.language}
                        onChange={e => updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, language: e.target.value } }))}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        {COHERE_LANGUAGES.map(l => (
                          <option key={l.value} value={l.value}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Resolution</label>
                      <select
                        value={config.cohere.resolution}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            cohere: { ...prev.cohere, resolution: e.target.value as '10ms' | '80ms' },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="10ms">10 ms (High)</option>
                        <option value="80ms">80 ms (Fast)</option>
                      </select>
                    </div>
                  </div>

                  {config.cohere.mode === 'transcribe' ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-medium text-zinc-400">Transcript Mode</label>
                        <select
                          value={config.cohere.transcriptMode}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              cohere: { ...prev.cohere, transcriptMode: e.target.value as 'verbatim' | 'clean' },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                        >
                          <option value="verbatim">verbatim</option>
                          <option value="clean">clean</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap gap-3 text-xs text-zinc-300">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.cohere.wordTimestamps}
                            onChange={e =>
                              updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, wordTimestamps: e.target.checked } }))
                            }
                            className="accent-orange-500"
                          />
                          word_timestamps
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.cohere.punctuation}
                            onChange={e =>
                              updateConfig(prev => ({ ...prev, cohere: { ...prev.cohere, punctuation: e.target.checked } }))
                            }
                            className="accent-orange-500"
                          />
                          punctuation
                        </label>
                      </div>

                      <details className="rounded-lg border border-white/10 bg-zinc-900/50 px-2.5 py-2">
                        <summary className="text-[11px] font-semibold text-zinc-400 cursor-pointer select-none">
                          Advanced Generation Parameters
                        </summary>
                        <div className="grid grid-cols-2 gap-2 mt-2.5">
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] text-zinc-500">max_new_tokens</label>
                            <input
                              type="number"
                              min={32}
                              max={4096}
                              step={32}
                              value={config.cohere.maxTokens}
                              onChange={e =>
                                updateConfig(prev => ({
                                  ...prev,
                                  cohere: { ...prev.cohere, maxTokens: clampNum(parseInt(e.target.value, 10), 32, 4096, 512) },
                                }))
                              }
                              className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] text-zinc-500">num_beams</label>
                            <input
                              type="number"
                              min={1}
                              max={8}
                              step={1}
                              value={config.cohere.numBeams}
                              onChange={e =>
                                updateConfig(prev => ({
                                  ...prev,
                                  cohere: { ...prev.cohere, numBeams: clampNum(parseInt(e.target.value, 10), 1, 8, 1) },
                                }))
                              }
                              className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] text-zinc-500">temperature</label>
                            <input
                              type="number"
                              min={0}
                              max={1.5}
                              step={0.1}
                              value={config.cohere.temperature}
                              onChange={e =>
                                updateConfig(prev => ({
                                  ...prev,
                                  cohere: { ...prev.cohere, temperature: clampNum(parseFloat(e.target.value), 0, 1.5, 0) },
                                }))
                              }
                              className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10px] text-zinc-500">repetition_penalty</label>
                            <input
                              type="number"
                              min={0.8}
                              max={2.0}
                              step={0.05}
                              value={config.cohere.repPenalty}
                              onChange={e =>
                                updateConfig(prev => ({
                                  ...prev,
                                  cohere: { ...prev.cohere, repPenalty: clampNum(parseFloat(e.target.value), 0.8, 2.0, 1.0) },
                                }))
                              }
                              className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                            />
                          </div>
                        </div>
                      </details>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span>Reference Lyrics (line breaks kept)</span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {alignText.split(/\r?\n/).filter(l => l.trim()).length}L · {alignText.trim() ? alignText.trim().split(/\s+/).length : 0}W
                        </span>
                      </div>
                      <textarea
                        value={alignText}
                        onChange={e => setAlignText(e.target.value)}
                        rows={4}
                        placeholder="Paste exact lyrics or transcript text here..."
                        className="w-full px-2.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-orange-500 resize-y"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            if (!currentLyrics.length) {
                              toast.info('No lyrics currently loaded in player.');
                              return;
                            }
                            setAlignText(currentLyrics.map(l => l.text.trim()).filter(Boolean).join('\n'));
                            toast.success(`Copied ${currentLyrics.length} lines from player.`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] text-zinc-200"
                        >
                          <Copy size={11} /> Fill from Player
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* WHISPERX LOCAL */}
              {config.provider === 'whisperx' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">API Base URL</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        disabled={isRunning}
                        value={config.whisperx.url}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, url: e.target.value } }))}
                        onBlur={() => void runHealthCheck('whisperx', false)}
                        placeholder="http://127.0.0.1:8765"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          const defaultUrl = 'http://127.0.0.1:8765';
                          updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, url: defaultUrl } }));
                          void runHealthCheck('whisperx', false, defaultUrl);
                        }}
                        title="Fill default URL (http://127.0.0.1:8765)"
                        aria-label="Fill default WhisperX URL"
                        className="px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 text-[10px] font-medium shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw size={11} />
                        Default
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">API Version</label>
                      <select
                        disabled={isRunning}
                        value={config.whisperx.apiMode}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            whisperx: { ...prev.whisperx, apiMode: e.target.value as 'v1' | 'v2' },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      >
                        <option value="v2">v2 · Async (progress)</option>
                        <option value="v1">v1 · Sync (OpenAI)</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Whisper Model</label>
                      <select
                        value={config.whisperx.model}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, model: e.target.value } }))}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        {whisperxModels.map(m => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Task Mode</label>
                      <select
                        value={config.whisperx.task}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            whisperx: { ...prev.whisperx, task: e.target.value as 'transcribe' | 'translate' },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="transcribe">Transcribe (original)</option>
                        <option value="translate">Translate (to English)</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Language</label>
                      <select
                        value={config.whisperx.language}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, language: e.target.value } }))}
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        {WHISPERX_LANGUAGES.map(l => (
                          <option key={l.value} value={l.value}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Device</label>
                      <select
                        value={config.whisperx.device}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            whisperx: { ...prev.whisperx, device: e.target.value as 'auto' | 'cuda' | 'cpu' },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="auto">Auto</option>
                        <option value="cuda">CUDA</option>
                        <option value="cpu">CPU</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Precision</label>
                      <select
                        value={config.whisperx.computeType}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            whisperx: {
                              ...prev.whisperx,
                              computeType: e.target.value as 'auto' | 'int8' | 'float16' | 'float32',
                            },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="auto">Auto</option>
                        <option value="int8">INT8</option>
                        <option value="float16">FP16</option>
                        <option value="float32">FP32</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400 flex justify-between">
                      <span>Batch Size</span>
                      <span className="font-mono text-orange-400">{config.whisperx.batchSize}</span>
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={16}
                      value={config.whisperx.batchSize}
                      onChange={e =>
                        updateConfig(prev => ({
                          ...prev,
                          whisperx: { ...prev.whisperx, batchSize: clampNum(parseInt(e.target.value, 10), 1, 16, 4) },
                        }))
                      }
                      className="accent-orange-500"
                    />
                  </div>

                  <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-zinc-300">
                    <label className={`inline-flex items-center gap-1.5 cursor-pointer ${config.whisperx.task === 'translate' ? 'opacity-50' : ''}`}>
                      <input
                        type="checkbox"
                        checked={config.whisperx.align}
                        disabled={config.whisperx.task === 'translate'}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, align: e.target.checked } }))}
                        className="accent-orange-500"
                      />
                      Word alignment
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.whisperx.autoFallback}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, autoFallback: e.target.checked } }))}
                        className="accent-orange-500"
                      />
                      Auto fallback
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.whisperx.diarize}
                        onChange={e => updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, diarize: e.target.checked } }))}
                        className="accent-orange-500"
                      />
                      Diarize speakers
                    </label>
                  </div>

                  {config.whisperx.diarize && (
                    <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-2.5 flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10.5px] font-medium text-zinc-400">Hugging Face Read Token</label>
                        <input
                          type="password"
                          value={hfToken}
                          onChange={e => setHfToken(e.target.value)}
                          placeholder="hf_..."
                          autoComplete="off"
                          className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] text-zinc-500">Min Speakers</label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={config.whisperx.minSpeakers}
                            onChange={e =>
                              updateConfig(prev => ({
                                ...prev,
                                whisperx: { ...prev.whisperx, minSpeakers: clampNum(parseInt(e.target.value, 10), 0, 30, 0) },
                              }))
                            }
                            className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] text-zinc-500">Max Speakers</label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={config.whisperx.maxSpeakers}
                            onChange={e =>
                              updateConfig(prev => ({
                                ...prev,
                                whisperx: { ...prev.whisperx, maxSpeakers: clampNum(parseInt(e.target.value, 10), 0, 30, 0) },
                              }))
                            }
                            className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-zinc-500">Token is kept in memory only (not saved to localStorage).</p>
                    </div>
                  )}
                </div>
              )}

              {/* SPEECH.CPP LOCAL */}
              {config.provider === 'speechcpp' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      API Base URL <span className="text-zinc-600 font-normal">(speech serve)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        disabled={isRunning}
                        value={config.speechcpp.url}
                        onChange={e => {
                          const val = e.target.value;
                          setSpeechCppServerInfo(null);
                          updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, url: val } }));
                        }}
                        onBlur={() => {
                          const trimmed = config.speechcpp.url.trim();
                          if (!trimmed) return;
                          const changed = trimmed !== lastCheckedUrlsRef.current.speechcpp.trim();
                          if (changed && config.speechcpp.apiKey.trim()) {
                            setStatusMsg({
                              msg: 'URL changed — click the health pill to verify connection.',
                              tone: 'idle',
                            });
                          } else {
                            void runHealthCheck('speechcpp', false, trimmed);
                          }
                        }}
                        placeholder="http://127.0.0.1:8080"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          const defaultUrl = 'http://127.0.0.1:8080';
                          setSpeechCppServerInfo(null);
                          updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, url: defaultUrl } }));
                          void runHealthCheck('speechcpp', false, defaultUrl);
                        }}
                        title="Fill default URL (http://127.0.0.1:8080)"
                        aria-label="Fill default speech.cpp URL"
                        className="px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 text-[10px] font-medium shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw size={11} />
                        Default
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      API Key <span className="text-zinc-600 font-normal">(optional Bearer for proxy)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type={showSpeechCppKey ? 'text' : 'password'}
                        value={config.speechcpp.apiKey}
                        onChange={e => updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, apiKey: e.target.value } }))}
                        onBlur={() => void runHealthCheck('speechcpp', false)}
                        placeholder="Leave blank for local speech serve"
                        autoComplete="off"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSpeechCppKey(v => !v)}
                        className="px-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white"
                        title={showSpeechCppKey ? 'Hide key' : 'Show key'}
                      >
                        {showSpeechCppKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="text-[10px] text-zinc-500">Key is kept in memory only (not saved to localStorage).</p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">
                      Recognition Model <span className="text-zinc-600 font-normal">(GET /v1/models)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        disabled={isRunning}
                        value={config.speechcpp.model}
                        onChange={e => updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, model: e.target.value } }))}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      >
                        {speechCppModels.map(m => (
                          <option key={m.value || '__auto__'} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isRunning || checkingHealth}
                        onClick={() => void runHealthCheck('speechcpp', true)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 hover:text-white disabled:opacity-50"
                        title="Refresh active models from /v1/models"
                        aria-label="Refresh speech.cpp models"
                      >
                        <RefreshCw size={13} className={checkingHealth ? 'animate-spin' : ''} />
                      </button>
                    </div>

                    {/* Active Server Capability Summary */}
                    {speechCppServerInfo?.checked && (
                      <div className="rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center gap-1.5">
                        {scRec ? (
                          <>
                            <span className="font-mono font-semibold text-zinc-100">{scRec.id}</span>
                            {(scRec.weightType || scRec.device) && (
                              <span className="text-zinc-500">
                                ({[scRec.weightType, scRec.device].filter(Boolean).join(' · ')})
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                scHasTimestamps
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                  : 'border-white/10 bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {scHasTimestamps ? 'Timestamps ✓' : 'Untimed text'}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                speechCppServerInfo.hasDetection
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                  : 'border-white/10 bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {speechCppServerInfo.hasDetection ? 'VAD ✓' : 'No VAD'}
                            </span>
                            {scHasSpeakers && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-purple-500/30 bg-purple-500/10 text-purple-300">
                                Diarize ✓
                              </span>
                            )}
                            {speechCppServerInfo.hasEnhancement && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                                Enhance ✓
                              </span>
                            )}
                          </>
                        ) : speechCppServerInfo.genericModels.length > 0 ? (
                          <span className="text-zinc-300">
                            {speechCppServerInfo.genericModels.length} OpenAI-compatible model
                            {speechCppServerInfo.genericModels.length === 1 ? '' : 's'} listed.
                          </span>
                        ) : (
                          <span className="text-amber-300 leading-snug">
                            No recognition model loaded yet. Pass an ASR model to{' '}
                            <code className="px-1 py-0.5 rounded bg-zinc-950 font-mono text-[10px]">speech serve</code> or
                            pick one at{' '}
                            <code className="px-1 py-0.5 rounded bg-zinc-950 font-mono text-[10px]">
                              {speechCppServerInfo.baseUrl}/
                            </code>
                            .
                          </span>
                        )}
                      </div>
                    )}

                    {/* Start Server Command Helper */}
                    <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Terminal size={11} className="text-orange-400" />
                          Start server (with CORS):
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyServeCommand()}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-200"
                          title="Copy speech serve command"
                        >
                          {copiedServeCmd ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                          {copiedServeCmd ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <code className="block px-2 py-1 rounded bg-zinc-950 border border-white/5 text-[10.5px] font-mono text-orange-200 break-all select-all">
                        {speechCppServeCmd}
                      </code>
                    </div>

                    <p
                      className={`text-[10px] leading-relaxed rounded-md px-2 py-1 ${
                        speechCppHttpsMix
                          ? 'border border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'text-zinc-500 px-0 py-0'
                      }`}
                    >
                      <b className={speechCppHttpsMix ? 'text-amber-300' : 'text-zinc-400'}>HTTPS → local HTTP:</b> use{' '}
                      <code className="font-mono">127.0.0.1</code>, allow browser <b>Local network</b> prompt
                      (Chrome/Edge), disable <b>Brave Shields</b> (Safari blocks HTTP on HTTPS).
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-zinc-400">Language</label>
                      <select
                        value={config.speechcpp.language}
                        onChange={e =>
                          updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, language: e.target.value } }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        {SPEECHCPP_LANGUAGES.map(l => (
                          <option key={l.value} value={l.value}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        className="text-[11px] font-medium text-zinc-400"
                        title="chunking_strategy: transcribe speech regions using a loaded detection model (e.g. silero-vad)"
                      >
                        VAD Chunking
                      </label>
                      <select
                        value={config.speechcpp.vadMode}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            speechcpp: { ...prev.speechcpp, vadMode: e.target.value as SpeechCppVadMode },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="auto_detect">Auto (use VAD if loaded)</option>
                        <option value="auto">server_vad (default)</option>
                        <option value="server_vad">server_vad (custom)</option>
                        <option value="off">Off (whole audio)</option>
                      </select>
                    </div>
                  </div>

                  {config.speechcpp.vadMode === 'server_vad' && (
                    <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-2.5 flex flex-col gap-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] text-zinc-500">threshold (0–1)</label>
                          <input
                            type="number"
                            min={0.05}
                            max={0.95}
                            step={0.05}
                            value={config.speechcpp.vadThreshold}
                            onChange={e =>
                              updateConfig(prev => ({
                                ...prev,
                                speechcpp: {
                                  ...prev.speechcpp,
                                  vadThreshold: clampNum(parseFloat(e.target.value), 0.05, 0.95, 0.5),
                                },
                              }))
                            }
                            className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] text-zinc-500">prefix_padding_ms</label>
                          <input
                            type="number"
                            min={0}
                            max={2000}
                            step={50}
                            value={config.speechcpp.vadPrefixPaddingMs}
                            onChange={e =>
                              updateConfig(prev => ({
                                ...prev,
                                speechcpp: {
                                  ...prev.speechcpp,
                                  vadPrefixPaddingMs: Math.round(
                                    clampNum(parseInt(e.target.value, 10), 0, 2000, 300)
                                  ),
                                },
                              }))
                            }
                            className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                          />
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">silence_duration_ms</label>
                        <input
                          type="number"
                          min={100}
                          max={5000}
                          step={50}
                          value={config.speechcpp.vadSilenceDurationMs}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              speechcpp: {
                                ...prev.speechcpp,
                                vadSilenceDurationMs: Math.round(
                                  clampNum(parseInt(e.target.value, 10), 100, 5000, 500)
                                ),
                              },
                            }))
                          }
                          className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label
                        className="text-[11px] font-medium text-zinc-400"
                        title="Supported by Cohere Transcribe (verbatim / clean) and Haas v1.5 (verbatim / intended)"
                      >
                        Transcript Mode
                      </label>
                      <select
                        value={config.speechcpp.transcriptMode}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            speechcpp: {
                              ...prev.speechcpp,
                              transcriptMode: e.target.value as SpeechCppTranscriptMode,
                            },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="">Model default</option>
                        <option value="verbatim">verbatim</option>
                        <option value="clean">clean (Cohere)</option>
                        <option value="intended">intended (Haas v1.5)</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        className="text-[11px] font-medium text-zinc-400"
                        title="Supported by ReazonSpeech v2 (beam / greedy)"
                      >
                        Decoding
                      </label>
                      <select
                        value={config.speechcpp.decoding}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            speechcpp: { ...prev.speechcpp, decoding: e.target.value as SpeechCppDecodingMode },
                          }))
                        }
                        className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                      >
                        <option value="">Model default</option>
                        <option value="beam">beam</option>
                        <option value="greedy">greedy (faster)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-zinc-300">
                    <label
                      className={`inline-flex items-center gap-1.5 cursor-pointer ${
                        config.speechcpp.diarize ? 'opacity-50' : ''
                      }`}
                      title="Request word and segment timestamps via verbose_json (automatically falls back when the loaded model is untimed, e.g. Qwen3-ASR)"
                    >
                      <input
                        type="checkbox"
                        checked={config.speechcpp.wordTimestamps}
                        disabled={config.speechcpp.diarize}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            speechcpp: { ...prev.speechcpp, wordTimestamps: e.target.checked },
                          }))
                        }
                        className="accent-orange-500"
                      />
                      Word &amp; segment timestamps
                    </label>
                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                      title="Request speaker labels (A, B, ...) via diarized_json (requires nemotron-3-diarization + silero-vad, or nemotron-3.5-transcribe)"
                    >
                      <input
                        type="checkbox"
                        checked={config.speechcpp.diarize}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            speechcpp: { ...prev.speechcpp, diarize: e.target.checked },
                          }))
                        }
                        className="accent-orange-500"
                      />
                      Speaker diarization
                    </label>
                  </div>

                  <details className="rounded-lg border border-white/10 bg-zinc-900/50 px-2.5 py-2">
                    <summary className="text-[11px] font-semibold text-zinc-400 cursor-pointer select-none">
                      Advanced Options (Prompt, Noise Reduction, Keywords)
                    </summary>
                    <div className="flex flex-col gap-2 mt-2.5">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">
                          Prompt <span className="text-zinc-600">(Qwen3-ASR, Nemotron, ZONOS3)</span>
                        </label>
                        <input
                          type="text"
                          value={config.speechcpp.prompt}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              speechcpp: { ...prev.speechcpp, prompt: e.target.value },
                            }))
                          }
                          placeholder="Names, terms, or song context..."
                          className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs text-zinc-200 focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">
                          Noise Reduction <span className="text-zinc-600">(requires enhance model)</span>
                        </label>
                        <select
                          value={config.speechcpp.noiseReduction}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              speechcpp: {
                                ...prev.speechcpp,
                                noiseReduction: e.target.value as SpeechCppNoiseReduction,
                              },
                            }))
                          }
                          className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs text-zinc-200 focus:outline-none focus:border-purple-500"
                        >
                          <option value="">Off</option>
                          <option value="near_field">near_field</option>
                          <option value="far_field">far_field</option>
                        </select>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-zinc-500">
                          Custom Keywords <span className="text-zinc-600">(Haas, one per line; disables timestamps)</span>
                        </label>
                        <textarea
                          rows={2}
                          value={config.speechcpp.keywords}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              speechcpp: { ...prev.speechcpp, keywords: e.target.value },
                            }))
                          }
                          placeholder="Haas=ハース,ハウス"
                          className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-purple-500 resize-y"
                        />
                      </div>
                    </div>
                  </details>

                  <p className="text-[10.5px] text-zinc-500 leading-relaxed flex gap-1.5 items-start">
                    <Info size={12} className="shrink-0 mt-0.5 text-zinc-500" />
                    Non-WAV audio (MP3, FLAC, M4A, OGG…) and files &gt;24 MB are automatically converted to 16-bit mono WAV in your browser.
                  </p>
                </div>
              )}

              {/* AUDIO.CPP LOCAL */}
              {config.provider === 'audiocpp' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      API Base URL <span className="text-zinc-600 font-normal">(audiocpp_server)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        disabled={isRunning}
                        value={config.audiocpp.url}
                        onChange={e => {
                          const val = e.target.value;
                          setAudioCppServerInfo(null);
                          updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, url: val } }));
                        }}
                        onBlur={() => {
                          const trimmed = config.audiocpp.url.trim();
                          if (!trimmed) return;
                          const changed = trimmed !== lastCheckedUrlsRef.current.audiocpp.trim();
                          if (changed && config.audiocpp.apiKey.trim()) {
                            setStatusMsg({
                              msg: 'URL changed — click the health pill to verify connection.',
                              tone: 'idle',
                            });
                          } else {
                            void runHealthCheck('audiocpp', false, trimmed);
                          }
                        }}
                        placeholder="http://127.0.0.1:8080"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          const defaultUrl = 'http://127.0.0.1:8080';
                          setAudioCppServerInfo(null);
                          updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, url: defaultUrl } }));
                          void runHealthCheck('audiocpp', false, defaultUrl);
                        }}
                        title="Fill default URL (http://127.0.0.1:8080)"
                        aria-label="Fill default audio.cpp URL"
                        className="px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 text-[10px] font-medium shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw size={11} />
                        Default
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      API Key <span className="text-zinc-600 font-normal">(optional Bearer token)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type={showAudioCppKey ? 'text' : 'password'}
                        value={config.audiocpp.apiKey}
                        onChange={e => updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, apiKey: e.target.value } }))}
                        onBlur={() => void runHealthCheck('audiocpp', false)}
                        placeholder="Leave blank if auth is disabled"
                        autoComplete="off"
                        spellCheck={false}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 font-mono focus:outline-none focus:border-purple-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAudioCppKey(v => !v)}
                        className="px-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white"
                        title={showAudioCppKey ? 'Hide key' : 'Show key'}
                      >
                        {showAudioCppKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="text-[10px] text-zinc-500">Key is kept in memory only (not saved to localStorage).</p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">
                      {acIsAlign ? 'Align Model' : 'ASR Model'}{' '}
                      <span className="text-zinc-600 font-normal">(GET /v1/models)</span>
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        disabled={isRunning}
                        value={config.audiocpp.model}
                        onChange={e => updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, model: e.target.value } }))}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      >
                        {audioCppModels.map(m => (
                          <option key={m.value || '__auto__'} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isRunning || checkingHealth}
                        onClick={() => void runHealthCheck('audiocpp', true)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 hover:text-white disabled:opacity-50"
                        title="Refresh configured models from /v1/models"
                        aria-label="Refresh audio.cpp models"
                      >
                        <RefreshCw size={13} className={checkingHealth ? 'animate-spin' : ''} />
                      </button>
                    </div>

                    {/* Server Model Summary */}
                    {audioCppServerInfo?.checked && (
                      <div className="rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center gap-1.5">
                        {audioCppServerInfo.modelsError ? (
                          <span className="text-amber-300">/v1/models error: {audioCppServerInfo.modelsError}</span>
                        ) : acPickedModel ? (
                          <>
                            <span className="font-mono font-semibold text-zinc-100">{acPickedModel.id}</span>
                            {(acPickedModel.family || acPickedModel.device) && (
                              <span className="text-zinc-500">
                                ({[acPickedModel.family, acPickedModel.device].filter(Boolean).join(' · ')})
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                              {acSpecificModels.length} {acIsAlign ? 'Align' : 'ASR'}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                acPickedModel.loaded
                                  ? 'border-purple-500/30 bg-purple-500/10 text-purple-300'
                                  : 'border-white/10 bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {acPickedModel.loaded ? 'Loaded' : 'Lazy'}
                            </span>
                          </>
                        ) : audioCppServerInfo.models.length > 0 ? (
                          <span className="text-zinc-300">
                            {audioCppServerInfo.models.length} model{audioCppServerInfo.models.length === 1 ? '' : 's'} configured (none tagged{' '}
                            <code className="font-mono text-[10px]">task: &quot;{acIsAlign ? 'align' : 'asr'}&quot;</code>).
                          </span>
                        ) : (
                          <span className="text-amber-300 leading-snug">
                            No models listed by <code className="font-mono text-[10px]">{audioCppServerInfo.baseUrl}/v1/models</code>. Configure models in <code className="font-mono text-[10px]">server.json</code>.
                          </span>
                        )}
                      </div>
                    )}

                    {/* Start Server Command Helper */}
                    <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Terminal size={11} className="text-orange-400" />
                          Start server (set <code className="font-mono">&quot;cors_origins&quot;: &quot;*&quot;</code>):
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyAudioCppServeCommand()}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-200"
                          title="Copy audiocpp_server command"
                        >
                          {copiedAudioCppCmd ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                          {copiedAudioCppCmd ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <code className="block px-2 py-1 rounded bg-zinc-950 border border-white/5 text-[10.5px] font-mono text-orange-200 break-all select-all">
                        {audioCppServeCmd}
                      </code>
                    </div>

                    <p
                      className={`text-[10px] leading-relaxed rounded-md px-2 py-1 ${
                        audioCppHttpsMix
                          ? 'border border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'text-zinc-500 px-0 py-0'
                      }`}
                    >
                      <b className={audioCppHttpsMix ? 'text-amber-300' : 'text-zinc-400'}>HTTPS → local HTTP:</b> use{' '}
                      <code className="font-mono">127.0.0.1</code>, allow browser <b>Local network</b> prompt
                      (Chrome/Edge), disable <b>Brave Shields</b> (Safari blocks HTTP on HTTPS).
                    </p>
                  </div>

                  {/* Mode Toggle */}
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-white/10">
                    {(['transcribe', 'align'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        disabled={isRunning}
                        onClick={() => updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, mode } }))}
                        className={`py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-50 ${
                          config.audiocpp.mode === mode
                            ? 'bg-orange-600 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {mode === 'transcribe' ? 'Transcribe' : 'Forced Align'}
                      </button>
                    ))}
                  </div>

                  {/* Language */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-zinc-400">
                      Language {acIsAlign && <span className="text-amber-400 font-normal">(required for align)</span>}
                    </label>
                    <select
                      value={config.audiocpp.language}
                      onChange={e =>
                        updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, language: e.target.value } }))
                      }
                      className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                    >
                      {AUDIOCPP_LANGUAGES.map(l => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!acIsAlign ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <label
                          className="text-[11px] font-medium text-zinc-400"
                          title="Split long audio at quiet frames before uploading to avoid encoder limits like Qwen3 max_source_positions (~110s per pass)"
                        >
                          Chunk Length <span className="text-zinc-600 font-normal">(quiet-frame split)</span>
                        </label>
                        <select
                          value={config.audiocpp.maxChunkSec}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              audiocpp: { ...prev.audiocpp, maxChunkSec: Number(e.target.value) as AudioCppChunkSec },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                        >
                          {AUDIOCPP_CHUNK_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap gap-3 text-xs text-zinc-300">
                        <label
                          className="inline-flex items-center gap-1.5 cursor-pointer"
                          title='Calls POST /v1/audio/transcriptions/details with options={"return_timestamps":true} to preserve words, segments, and speaker_turns (falls back to /v1/audio/transcriptions if unavailable)'
                        >
                          <input
                            type="checkbox"
                            checked={config.audiocpp.returnTimestamps}
                            onChange={e =>
                              updateConfig(prev => ({
                                ...prev,
                                audiocpp: { ...prev.audiocpp, returnTimestamps: e.target.checked },
                              }))
                            }
                            className="accent-orange-500"
                          />
                          Word &amp; segment timestamps
                        </label>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-medium text-zinc-400">
                          Prompt <span className="text-zinc-600 font-normal">(optional context)</span>
                        </label>
                        <input
                          type="text"
                          value={config.audiocpp.prompt}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              audiocpp: { ...prev.audiocpp, prompt: e.target.value },
                            }))
                          }
                          placeholder="Names, terms, or song context..."
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      <p className="text-[10.5px] text-zinc-500 leading-relaxed flex gap-1.5 items-start">
                        <Info size={12} className="shrink-0 mt-0.5 text-zinc-500" />
                        <span className="min-w-0 break-words">
                          Uses <code className="font-mono">/v1/audio/transcriptions/details</code> (falls back to <code className="font-mono">/v1/audio/transcriptions</code>). Non-WAV audio and files &gt;24 MB are converted to 16-bit mono WAV automatically.
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <label
                        className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer"
                        title="Use timed player lines and automatically slice audio into ≤ 90s batches for POST /v1/audio/alignments (avoids Qwen3's ~110s max_source_positions limit)"
                      >
                        <input
                          type="checkbox"
                          checked={config.audiocpp.alignBatched}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              audiocpp: { ...prev.audiocpp, alignBatched: e.target.checked },
                            }))
                          }
                          className="accent-orange-500"
                        />
                        Align timed player lines in ≤ 90s batches
                      </label>

                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span>Reference Lyrics (line breaks kept)</span>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {acAlignLineCount}L · {acAlignWordCount}W
                          </span>
                        </div>
                        <textarea
                          value={audioCppAlignText}
                          disabled={config.audiocpp.alignBatched}
                          onChange={e => setAudioCppAlignText(e.target.value)}
                          rows={4}
                          placeholder="Paste exact lyrics or transcript text here..."
                          className="w-full px-2.5 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-orange-500 resize-y disabled:opacity-50"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={config.audiocpp.alignBatched}
                            onClick={() => {
                              if (!currentLyrics.length) {
                                toast.info('No lyrics currently loaded in player.');
                                return;
                              }
                              setAudioCppAlignText(currentLyrics.map(l => l.text.trim()).filter(Boolean).join('\n'));
                              toast.success(`Copied ${currentLyrics.length} lines from player.`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] text-zinc-200 disabled:opacity-50"
                          >
                            <Copy size={11} /> Fill from Player
                          </button>
                        </div>
                      </div>

                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Calls <code className="font-mono">POST /v1/audio/alignments</code> (e.g. <code className="font-mono">qwen3_forced_aligner</code>). Select a specific <b>Language</b> (not Auto-detect). Enable batch mode above for songs longer than ~110s when timed lyrics are loaded.
                      </p>
                    </div>
                  )}

                  <details className="rounded-lg border border-white/10 bg-zinc-900/50 px-2.5 py-2">
                    <summary className="text-[11px] font-semibold text-zinc-400 cursor-pointer select-none">
                      Advanced Request Options (JSON)
                    </summary>
                    <div className="flex flex-col gap-1.5 mt-2">
                      <label className="text-[10px] text-zinc-500">
                        Extra <code className="font-mono">options</code> JSON{' '}
                        <span className="text-zinc-600">(model-specific, optional)</span>
                      </label>
                      <textarea
                        rows={2}
                        spellCheck={false}
                        value={config.audiocpp.optionsJson}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            audiocpp: { ...prev.audiocpp, optionsJson: e.target.value },
                          }))
                        }
                        placeholder='{"beam_size": 4, "temperature": 0}'
                        className="px-2 py-1 rounded bg-zinc-950 border border-white/10 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-purple-500 resize-y"
                      />
                      <p className="text-[10px] text-zinc-500">
                        Merged into the multipart <code className="font-mono">options</code> field for <code className="font-mono">/v1/audio/transcriptions/details</code> and <code className="font-mono">/v1/audio/alignments</code>.
                      </p>
                    </div>
                  </details>
                </div>
              )}
            </section>

            {/* Audio Input Card */}
            <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Audio Input</div>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*,video/*,.wav,.m4a,.mp3,.flac,.ogg,.opus,.aac,.aif,.aiff,.mp4,.mkv,.mov,.webm,.avi"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setCustomAudioFile(f);
                    setCustomAudioSource('file');
                    setMicStatus(null);
                  }
                  e.target.value = '';
                }}
              />

              {selectedAudioFile && (
                <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-orange-500/10 border border-orange-500/30">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate" title={selectedAudioFile.name}>
                      {customAudioFile ? selectedAudioFile.name : currentTrackTitle || selectedAudioFile.name}
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono">
                      {customAudioFile ? (customAudioSource === 'mic' ? 'Mic recording' : 'Custom file') : 'Player audio'} · {formatBytes(selectedAudioFile.size)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {customAudioFile && onLoadAudioOnly && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm(`Load "${customAudioFile.name}" into the player?`, 'Load Audio');
                          if (!ok) return;
                          onLoadAudioOnly(customAudioFile);
                          setCustomAudioFile(null);
                          setCustomAudioSource(null);
                          toast.success('Loaded audio into player.');
                        }}
                        className="px-2 py-1 rounded bg-orange-600/20 hover:bg-orange-600 border border-orange-500/40 text-[10px] font-semibold text-orange-300 hover:text-white transition-colors"
                      >
                        To Player
                      </button>
                    )}
                    {customAudioFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomAudioFile(null);
                          setCustomAudioSource(null);
                          setMicStatus(null);
                        }}
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300"
                      >
                        {currentAudioFile ? 'Use Player' : 'Clear'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div
                onClick={() => audioInputRef.current?.click()}
                onDragOver={e => {
                  e.preventDefault();
                  setIsDraggingAudio(true);
                }}
                onDragLeave={() => setIsDraggingAudio(false)}
                onDrop={e => {
                  e.preventDefault();
                  setIsDraggingAudio(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) {
                    setCustomAudioFile(f);
                    setCustomAudioSource('file');
                    setMicStatus(null);
                  }
                }}
                className={`border border-dashed rounded-lg p-3 text-center cursor-pointer transition-colors ${
                  isDraggingAudio
                    ? 'border-orange-500 bg-orange-500/10'
                    : 'border-white/15 bg-zinc-900/60 hover:border-purple-500/60 hover:bg-purple-500/5'
                }`}
              >
                <div className="text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5">
                  <Upload size={13} />
                  {selectedAudioFile ? 'Drop another file to override' : 'Drop audio/video file or click to browse'}
                </div>
                <div className="text-[10px] text-zinc-500 mt-0.5">Automatically uses loaded player audio when available</div>
              </div>

              {/* Microphone Recorder */}
              <div className="flex flex-col gap-1.5">
                <div className="flex gap-1.5">
                  <select
                    value={selectedMicId}
                    disabled={isRecording}
                    onChange={e => setSelectedMicId(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-zinc-900 border border-white/10 text-[11px] text-zinc-300 disabled:opacity-50"
                  >
                    <option value="">Default microphone</option>
                    {micDevices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microphone ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => void refreshMicDevices(true)}
                    className="px-2 rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white disabled:opacity-50"
                    title="Refresh microphone list"
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleMicRecording()}
                  className={`w-full py-1.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    isRecording
                      ? 'border-red-500/60 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                      : 'border-white/10 bg-zinc-900 text-zinc-200 hover:border-orange-500/50 hover:bg-orange-500/10'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                      Stop Recording ({micClock})
                    </>
                  ) : (
                    <>
                      <Mic size={13} />
                      Record from Microphone
                    </>
                  )}
                </button>
                {micStatus && (
                  <div className={`text-[10.5px] text-center ${micStatus.isError ? 'text-red-400' : 'text-zinc-400'}`}>
                    {micStatus.msg}
                  </div>
                )}
              </div>

              {previewAudioUrl && (
                <audio ref={previewAudioRef} src={previewAudioUrl} controls preload="metadata" className="w-full h-8 opacity-90" />
              )}

              {/* Run & Abort Controls */}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRunning || !selectedAudioFile}
                  onClick={() => void handleRun()}
                  className="flex-1 h-9 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isRunning ? <Loader2 size={14} className="animate-spin" /> : <Play size={13} fill="currentColor" />}
                  {(config.provider === 'cohere' && config.cohere.mode === 'align') ||
                  (config.provider === 'audiocpp' && config.audiocpp.mode === 'align')
                    ? 'Run Forced Alignment'
                    : config.provider === 'whisperx' && config.whisperx.task === 'translate'
                      ? 'Run Translation'
                      : 'Run Transcription'}
                </button>
                <button
                  type="button"
                  disabled={!isRunning || isAborting}
                  onClick={() => void handleAbort()}
                  className="h-9 px-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Square size={12} fill="currentColor" />
                  {isAborting ? 'Aborting...' : 'Abort'}
                </button>
              </div>

              {progress.visible && (
                <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden border border-white/5">
                  <div
                    className={`h-full bg-orange-500 transition-all duration-200 ${progress.indeterminate ? 'w-2/5 animate-pulse' : ''}`}
                    style={!progress.indeterminate ? { width: `${progress.pct}%` } : undefined}
                  />
                </div>
              )}

              <div
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                  statusMsg.tone === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : statusMsg.tone === 'warn'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      : statusMsg.tone === 'err'
                        ? 'border-red-500/30 bg-red-500/10 text-red-300'
                        : 'border-white/10 bg-zinc-900/70 text-zinc-400'
                }`}
              >
                <span className="truncate">{statusMsg.msg}</span>
                {elapsedSec && <span className="font-mono text-[10px] shrink-0 opacity-80">{elapsedSec}</span>}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN */}
          <div className="flex flex-col gap-3 min-w-0 h-full">
            <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3 flex-1 min-h-[420px]">
              {/* Stats Bar */}
              {activeResult && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[11px] text-zinc-400">
                  <span>
                    Provider: <b className="text-zinc-100">{getProviderLabel(config.provider)}</b>
                  </span>
                  <span>
                    Model: <b className="text-zinc-100 font-mono">{activeResult.model.split('/').pop()}</b>
                  </span>
                  <span>
                    Lang: <b className="text-zinc-100">{activeResult.language || 'auto'}</b>
                  </span>
                  <span>
                    Words: <b className="text-zinc-100">{activeResult.words.length}</b>
                  </span>
                  <span>
                    Lines: <b className="text-zinc-100">{previewLines.length}</b>
                  </span>
                  {activeResult.elapsed && (
                    <span>
                      Time: <b className="text-zinc-100">{activeResult.elapsed === '—' ? '—' : `${activeResult.elapsed}s`}</b>
                    </span>
                  )}
                </div>
              )}

              {/* Warnings */}
              {activeResult && activeResult.warnings.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {activeResult.warnings.map((w, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs"
                    >
                      <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-400" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Line Break Rules (Cohere, WhisperX & speech.cpp) */}
              {config.provider !== 'gemini' && (
                <div className="rounded-lg bg-zinc-900 border border-white/10 p-2.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    <span>Line Formatting (before applying)</span>
                    {config.provider === 'whisperx' && (
                      <label className="inline-flex items-center gap-1.5 normal-case font-medium text-zinc-300 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={config.whisperx.keepSegments}
                          onChange={e =>
                            updateConfig(prev => ({ ...prev, whisperx: { ...prev.whisperx, keepSegments: e.target.checked } }))
                          }
                          className="accent-orange-500"
                        />
                        Keep WhisperX segments
                      </label>
                    )}
                    {config.provider === 'speechcpp' && (
                      <label className="inline-flex items-center gap-1.5 normal-case font-medium text-zinc-300 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={config.speechcpp.keepSegments}
                          onChange={e =>
                            updateConfig(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, keepSegments: e.target.checked } }))
                          }
                          className="accent-orange-500"
                        />
                        Keep speech.cpp segments
                      </label>
                    )}
                    {config.provider === 'audiocpp' && (
                      <label className="inline-flex items-center gap-1.5 normal-case font-medium text-zinc-300 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={config.audiocpp.keepSegments}
                          onChange={e =>
                            updateConfig(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, keepSegments: e.target.checked } }))
                          }
                          className="accent-orange-500"
                        />
                        Keep audio.cpp segments
                      </label>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-200">
                    <label className="inline-flex items-center gap-2">
                      <span className="text-zinc-400">Line Pause</span>
                      <input
                        type="range"
                        min={0.2}
                        max={2.0}
                        step={0.1}
                        value={config.lineBreak.pauseGap}
                        onChange={e =>
                          updateConfig(prev => ({
                            ...prev,
                            lineBreak: { ...prev.lineBreak, pauseGap: clampNum(parseFloat(e.target.value), 0.2, 2.0, 0.6) },
                          }))
                        }
                        className="w-24 accent-orange-500"
                      />
                      <span className="font-mono text-[11px] text-orange-400 w-8">{config.lineBreak.pauseGap.toFixed(1)}s</span>
                    </label>

                    <label className="inline-flex items-center gap-1.5">
                      <span className="text-zinc-400">Max Words</span>
                      <span className="inline-flex items-stretch rounded border border-white/10 bg-zinc-950 overflow-hidden">
                        <input
                          type="number"
                          min={2}
                          max={40}
                          value={config.lineBreak.maxWords}
                          onChange={e =>
                            updateConfig(prev => ({
                              ...prev,
                              lineBreak: { ...prev.lineBreak, maxWords: Math.round(clampNum(parseInt(e.target.value, 10), 2, 40, 10)) },
                            }))
                          }
                          className="w-11 px-1.5 py-0.5 text-center text-xs font-mono bg-transparent text-zinc-100 focus:outline-none"
                        />
                        <span className="flex flex-col border-l border-white/10">
                          <button
                            type="button"
                            onClick={() =>
                              updateConfig(prev => ({
                                ...prev,
                                lineBreak: { ...prev.lineBreak, maxWords: Math.min(40, prev.lineBreak.maxWords + 1) },
                              }))
                            }
                            className="px-1 py-0 hover:bg-orange-600 text-zinc-400 hover:text-white leading-none flex-1 flex items-center"
                          >
                            <ChevronUp size={9} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateConfig(prev => ({
                                ...prev,
                                lineBreak: { ...prev.lineBreak, maxWords: Math.max(2, prev.lineBreak.maxWords - 1) },
                              }))
                            }
                            className="px-1 py-0 hover:bg-orange-600 text-zinc-400 hover:text-white leading-none flex-1 flex items-center border-t border-white/10"
                          >
                            <ChevronDown size={9} />
                          </button>
                        </span>
                      </span>
                    </label>

                    <label className="inline-flex items-center gap-1.5 cursor-pointer" title='New line after . ! ? … 。！？'>
                      <input
                        type="checkbox"
                        checked={config.lineBreak.breakDot}
                        onChange={e =>
                          updateConfig(prev => ({ ...prev, lineBreak: { ...prev.lineBreak, breakDot: e.target.checked } }))
                        }
                        className="accent-orange-500"
                      />
                      Break at &ldquo;.&rdquo;
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer" title='New line after , ; : ，、；：'>
                      <input
                        type="checkbox"
                        checked={config.lineBreak.breakComma}
                        onChange={e =>
                          updateConfig(prev => ({ ...prev, lineBreak: { ...prev.lineBreak, breakComma: e.target.checked } }))
                        }
                        className="accent-orange-500"
                      />
                      Break at &ldquo;,&rdquo;
                    </label>
                  </div>
                </div>
              )}

              {/* Preview / Raw JSON Header (single row on wide screens) */}
              <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-1.5">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-zinc-900 border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setOutputTab('preview')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      outputTab === 'preview' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputTab('json')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      outputTab === 'json' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Raw JSON
                  </button>
                </div>

                <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setImportJsonError('');
                      setShowImportJson(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] font-medium text-zinc-200 whitespace-nowrap shrink-0"
                    title="Import LRC, ELRC, SRT, VTT, ASS, TTML, XML, or Raw ASR JSON"
                  >
                    <FileCode size={11} /> Import
                  </button>
                  {outputTab === 'preview' && (
                    <>
                      <button
                        type="button"
                        disabled={!activeResult}
                        onClick={handleApplyHotFix}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-semibold text-amber-200 disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                        title="Hot Fix: tidy whitespace, remove empty words, trim line overlaps, and fill word timestamp gaps monotonically"
                      >
                        <Sparkles size={11} /> Hot Fix
                      </button>
                      <button
                        type="button"
                        disabled={!hasOriginalSnapshot}
                        onClick={handleRestoreOriginalTimestamps}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] font-medium text-zinc-300 disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                        title="Restore original timestamps before Hot Fix"
                      >
                        <RotateCcw size={11} /> Orig TS
                      </button>
                      <div className="relative shrink-0">
                        <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                        <input
                          type="text"
                          value={wordFilter}
                          onChange={e => setWordFilter(e.target.value)}
                          placeholder="Filter..."
                          className="w-28 pl-6 pr-6 py-1 rounded-lg bg-zinc-900 border border-white/10 text-[11px] text-zinc-200 focus:outline-none focus:border-purple-500"
                        />
                        {wordFilter && (
                          <button
                            type="button"
                            onClick={() => setWordFilter('')}
                            title="Clear filter"
                            aria-label="Clear filter"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                      <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                        <input
                          type="checkbox"
                          checked={config.autoScroll}
                          onChange={e => updateConfig(prev => ({ ...prev, autoScroll: e.target.checked }))}
                          className="accent-purple-500"
                        />
                        Auto-scroll
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                        <input
                          type="checkbox"
                          checked={config.showLineTs}
                          onChange={e => updateConfig(prev => ({ ...prev, showLineTs: e.target.checked }))}
                          className="accent-purple-500"
                        />
                        Line ts
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                        <input
                          type="checkbox"
                          checked={config.showWordTs}
                          onChange={e => updateConfig(prev => ({ ...prev, showWordTs: e.target.checked }))}
                          className="accent-purple-500"
                        />
                        Word ts
                      </label>
                    </>
                  )}
                </div>
              </div>

              {/* Output Area */}
              {outputTab === 'preview' ? (
                <div
                  ref={previewBoxRef}
                  className="flex-1 min-h-[260px] max-h-[460px] overflow-y-auto custom-scrollbar rounded-lg bg-zinc-900/90 border border-white/10 p-2.5 space-y-1"
                >
                  {previewLines.length === 0 ? (
                    <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center text-zinc-500 text-xs px-6 gap-2">
                      <p>
                        No <b className="text-zinc-300">{getProviderLabel(config.provider)}</b> result yet.
                      </p>
                      <p className="text-[11px] text-zinc-600 max-w-sm">
                        Configure your provider, select or record audio, and click <b className="text-zinc-400">Run Transcription</b> (or import Raw JSON from Cohere / WhisperX / speech.cpp / audio.cpp).
                      </p>
                    </div>
                  ) : (
                    previewLines.map((line, idx) => {
                      const isLineActive = previewTime >= line.start && previewTime <= line.end + 0.1;
                      return (
                        <div
                          key={idx}
                          data-preview-active={isLineActive ? 'true' : undefined}
                          className={`flex items-start gap-2 px-2 py-1.5 rounded-md transition-colors ${
                            isLineActive ? 'bg-purple-500/15 border border-purple-500/30' : 'hover:bg-white/5 border border-transparent'
                          }`}
                        >
                          <span className="text-[10px] font-mono text-zinc-600 w-5 text-right shrink-0 pt-0.5">
                            {idx + 1}
                          </span>
                          {config.showLineTs && (
                            <button
                              type="button"
                              onClick={() => seekPreviewTo(line.start)}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-purple-600 text-zinc-400 hover:text-white shrink-0 transition-colors"
                              title={`Jump to ${fmtClock(line.start)}`}
                            >
                              {fmtClock(line.start)}
                            </button>
                          )}
                          <div className="flex-1 flex flex-wrap gap-1 items-center">
                            {line.speaker && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/30">
                                {line.speaker}
                              </span>
                            )}
                            {line.words && line.words.length > 0 ? (
                              line.words.map((w, wi) => {
                                const wActive = previewTime >= w.start && previewTime <= w.end + 0.08;
                                const isMatch = filterLower && w.word.toLowerCase().includes(filterLower);
                                return (
                                  <button
                                    key={wi}
                                    type="button"
                                    onClick={() => seekPreviewTo(w.start)}
                                    title={`${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s`}
                                    className={`inline-flex flex-col items-start px-1.5 py-0.5 rounded text-xs transition-colors ${
                                      wActive
                                        ? 'bg-orange-500 text-white font-semibold'
                                        : isMatch
                                          ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400'
                                          : 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                                    }`}
                                  >
                                    <span>{w.word}</span>
                                    {config.showWordTs && (
                                      <span className="text-[9px] font-mono opacity-75">
                                        {fmtClock(w.start)}–{fmtClock(w.end)}
                                      </span>
                                    )}
                                  </button>
                                );
                              })
                            ) : (
                              <span className="text-xs text-zinc-200">{line.text}</span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col gap-2 min-h-[260px] max-h-[460px]">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={!activeResult}
                      onClick={() => void handleCopyJson()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] text-zinc-200 disabled:opacity-40"
                    >
                      {copiedJson ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                      {copiedJson ? 'Copied' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="flex-1 overflow-auto custom-scrollbar rounded-lg bg-zinc-900 border border-white/10 p-3 text-[11px] font-mono text-zinc-300 leading-relaxed">
                    {activeResult ? JSON.stringify(activeResult.raw, null, 2) : '{}'}
                  </pre>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-white/10 bg-zinc-950/60 shrink-0">
          <div className="text-[11px] text-zinc-500">
            {activeResult
              ? `Ready to apply ${previewLines.length} lines from ${getProviderLabel(config.provider)}.`
              : 'Settings sync automatically with Playlist Editor.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs text-zinc-300 disabled:opacity-40"
            >
              <RotateCcw size={13} /> Reset Defaults
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5"
            >
              Close
            </button>
            {customAudioFile && onLoadAudioAndLyrics && (
              <button
                type="button"
                disabled={!activeResult}
                onClick={() => void handleApplyAudioAndLyrics()}
                className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Load {customAudioSource === 'mic' ? 'Mic' : 'Audio'} + Lyrics
              </button>
            )}
            <button
              type="button"
              disabled={!activeResult}
              onClick={() => void handleApplyLyrics()}
              className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Apply Lyrics to Player
            </button>
          </div>
        </div>
        </>
        )}
      </div>

      {/* Import Raw JSON Sub-Modal */}
      {showImportJson && (
        <div
          className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowImportJson(false)}
        >
          <div
            className="w-full max-w-2xl bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FileCode size={16} className="text-orange-400" />
                Import Lyrics / Subtitle / Raw JSON
              </h3>
              <button onClick={() => setShowImportJson(false)} className="p-1 text-zinc-400 hover:text-white rounded">
                <X size={16} />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">
                  Supports <b>.lrc / .elrc / .srt / .vtt / .ass / .ttml / .xml / .sub / .txt</b> and Raw ASR JSON (Cohere, WhisperX, speech.cpp, audio.cpp, Apple JSON).
                </span>
                <div>
                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept={`${LYRIC_FILE_ACCEPT},.json,.txt,application/json,text/plain`}
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setImportJsonFileName(f.name);
                      const reader = new FileReader();
                      reader.onload = () => {
                        const txt = String(reader.result || '');
                        setImportJsonSnapshot(txt);
                        setImportJsonText(txt);
                      };
                      reader.readAsText(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs text-zinc-200"
                  >
                    Load File (.lrc, .srt, .json...)
                  </button>
                </div>
              </div>
              <textarea
                value={importJsonText}
                onChange={e => {
                  const val = e.target.value;
                  setImportJsonText(val);
                  if (val !== importJsonSnapshot) setImportJsonFileName('');
                }}
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  const f = e.dataTransfer.files?.[0];
                  if (!f) return;
                  e.preventDefault();
                  setImportJsonFileName(f.name);
                  const reader = new FileReader();
                  reader.onload = () => {
                    const txt = String(reader.result || '');
                    setImportJsonSnapshot(txt);
                    setImportJsonText(txt);
                  };
                  reader.readAsText(f);
                }}
                rows={10}
                spellCheck={false}
                placeholder={'Paste or drop .lrc / .srt / .vtt / .ass / .ttml or Raw JSON here...\ne.g. [00:12.50] <00:12.50> Hello <00:13.10> world\nor {"words":[{"word":"Hello","start":0.1,"end":0.4}]}'}
                className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-purple-500"
              />
              {importJsonError && (
                <div className="px-3 py-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-xs">
                  {importJsonError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-white/10 bg-zinc-950/60">
              <button
                type="button"
                onClick={() => setShowImportJson(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleImportJson('direct')}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs font-medium text-zinc-200"
              >
                Apply Direct
              </button>
              <button
                type="button"
                onClick={() => handleImportJson('preview')}
                className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white"
              >
                Preview &amp; Format
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TranscriptionSettingsModal;
