import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileCode,
  FileText,
  Info,
  Loader2,
  Music,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
  VolumeX,
  X,
} from './Icons';
import type { LyricLine } from '../types';
import type { CustomContextMatchMode, CustomContextSpecialConfig, KasarSansMode } from '../specialPresets/types';
import { useUI } from '../contexts/UIContext';
import {
  AUDIO_CENSOR_PRESET_OPTIONS,
  BUILTIN_CENSOR_SOUNDS,
  auditionCensorSound,
  buildCensorLineBlocks,
  createDefaultAudioCensorConfig,
  getAudioCensorSoundLabel,
  preloadAudioCensorPresetAssets,
  renderCensoredAudioWav,
  resolveCensorRegions,
  type AudioCensorConfig,
  type AudioCensorPresetSource,
  type AudioCensorSoundId,
  type CustomCensorSound,
  type CustomSoundFitMode,
} from '../utils/audioCensor';
import { fmtClock, formatBytes } from '../services/localTranscribeService';
import { applyHotFixToLyricLines } from '../utils/lyricHotfix';

interface AudioCensorTabProps {
  config: AudioCensorConfig;
  setConfig: React.Dispatch<React.SetStateAction<AudioCensorConfig>>;
  customSounds: CustomCensorSound[];
  setCustomSounds: React.Dispatch<React.SetStateAction<CustomCensorSound[]>>;
  selectedAudioFile: File | null;
  playerLyrics: LyricLine[];
  transcriptLyrics: LyricLine[] | null;
  importedLyrics?: LyricLine[] | null;
  importedLyricsLabel?: string;
  trackTitle?: string;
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
  onSelectAudioFile?: (file: File) => void;
  onLoadAudioOnly?: (file: File) => void;
  onLoadAudioAndLyrics?: (file: File, lyrics: LyricLine[], label: string) => void;
  onOpenImportModal?: () => void;
  autoScroll?: boolean;
  onChangeAutoScroll?: (val: boolean) => void;
  showLineTs?: boolean;
  onChangeShowLineTs?: (val: boolean) => void;
  showWordTs?: boolean;
  onChangeShowWordTs?: (val: boolean) => void;
  onCensorCountChange?: (count: number) => void;
  onClose?: () => void;
}

const KASAR_MODES: ReadonlyArray<{ id: KasarSansMode; label: string }> = [
  { id: 'default', label: 'Balanced' },
  { id: 'stealth', label: 'Stealth' },
  { id: 'chaos', label: 'Chaos' },
  { id: 'puns', label: 'Puns' },
  { id: 'flame', label: 'Flame' },
];

export const AudioCensorTab: React.FC<AudioCensorTabProps> = ({
  config,
  setConfig,
  customSounds,
  setCustomSounds,
  selectedAudioFile,
  playerLyrics,
  transcriptLyrics,
  importedLyrics = null,
  importedLyricsLabel = '',
  trackTitle,
  renderCustomContextConfig,
  onSyncToRenderCustomContext,
  onSelectAudioFile,
  onLoadAudioOnly,
  onLoadAudioAndLyrics,
  onOpenImportModal,
  autoScroll = true,
  onChangeAutoScroll,
  showLineTs = true,
  onChangeShowLineTs,
  showWordTs = false,
  onChangeShowWordTs,
  onCensorCountChange,
  onClose,
}) => {
  const { toast } = useUI();

  const [lyricsSource, setLyricsSource] = useState<'player' | 'imported' | 'transcript'>(() =>
    importedLyrics && importedLyrics.length > 0
      ? 'imported'
      : playerLyrics.length > 0
        ? 'player'
        : transcriptLyrics && transcriptLyrics.length > 0
          ? 'transcript'
          : 'player'
  );
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const [presetAssetsVersion, setPresetAssetsVersion] = useState(0);
  const [loadingPresetAssets, setLoadingPresetAssets] = useState(false);
  const [wordFilter, setWordFilter] = useState('');
  const [audioDuration, setAudioDuration] = useState(0);

  // Preview audio state (Original vs Censored)
  const [previewMode, setPreviewMode] = useState<'original' | 'censored'>('original');
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [censoredUrl, setCensoredUrl] = useState<string | null>(null);
  const [censoredFile, setCensoredFile] = useState<File | null>(null);
  const [censoredSignature, setCensoredSignature] = useState<string>('');
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [renderStatus, setRenderStatus] = useState('');
  const [previewTime, setPreviewTime] = useState(0);

  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number>(0);
  const customSoundInputRef = useRef<HTMLInputElement>(null);
  const baseAudioInputRef = useRef<HTMLInputElement>(null);
  const contextTriggersFileRef = useRef<HTMLInputElement>(null);
  const wordlistFileRef = useRef<HTMLInputElement>(null);
  const wordPairsFileRef = useRef<HTMLInputElement>(null);
  const charListFileRef = useRef<HTMLInputElement>(null);
  const charPairsFileRef = useRef<HTMLInputElement>(null);
  const whitelistFileRef = useRef<HTMLInputElement>(null);

  // Auto-switch to imported lyrics whenever a new subtitle/JSON is imported
  useEffect(() => {
    if (importedLyrics && importedLyrics.length > 0) {
      setLyricsSource('imported');
    }
  }, [importedLyrics]);

  // Auto-switch lyrics source if active source is empty and another has lines
  useEffect(() => {
    if (lyricsSource === 'imported' && (!importedLyrics || importedLyrics.length === 0)) {
      if (playerLyrics.length > 0) setLyricsSource('player');
      else if (transcriptLyrics && transcriptLyrics.length > 0) setLyricsSource('transcript');
    } else if (lyricsSource === 'player' && playerLyrics.length === 0) {
      if (importedLyrics && importedLyrics.length > 0) setLyricsSource('imported');
      else if (transcriptLyrics && transcriptLyrics.length > 0) setLyricsSource('transcript');
    } else if (lyricsSource === 'transcript' && (!transcriptLyrics || transcriptLyrics.length === 0)) {
      if (importedLyrics && importedLyrics.length > 0) setLyricsSource('imported');
      else if (playerLyrics.length > 0) setLyricsSource('player');
    }
  }, [lyricsSource, playerLyrics.length, transcriptLyrics, importedLyrics]);

  const baseLyrics = useMemo(() => {
    if (lyricsSource === 'imported' && importedLyrics && importedLyrics.length > 0) {
      return importedLyrics;
    }
    if (lyricsSource === 'transcript' && transcriptLyrics && transcriptLyrics.length > 0) {
      return transcriptLyrics;
    }
    return playerLyrics;
  }, [lyricsSource, playerLyrics, transcriptLyrics, importedLyrics]);

  const [hotfixedOverride, setHotfixedOverride] = useState<{
    sourceRef: LyricLine[];
    lines: LyricLine[];
  } | null>(null);

  const isHotfixActive = Boolean(hotfixedOverride && hotfixedOverride.sourceRef === baseLyrics);
  const activeLyrics = isHotfixActive ? hotfixedOverride!.lines : baseLyrics;

  const handleApplyCensorHotFix = () => {
    if (!activeLyrics.length) return;
    const { lines: fixed, changed } = applyHotFixToLyricLines(activeLyrics);
    if (!changed) {
      toast.info('Timestamps & spacing are already clean.');
      return;
    }
    setHotfixedOverride({ sourceRef: baseLyrics, lines: fixed });
    toast.success('Hot Fix applied to Audio Censor preview.');
  };

  const handleRestoreCensorOriginalTs = () => {
    if (!isHotfixActive) return;
    setHotfixedOverride(null);
    toast.info('Restored original timestamps.');
  };

  // Auto-scroll active preview line during preview audio playback
  useEffect(() => {
    if (!autoScroll) return;
    const audio = audioRef.current;
    const box = previewBoxRef.current;
    if (!audio || audio.paused || !box) return;
    const activeEl = box.querySelector('[data-censor-active="true"]') as HTMLElement | null;
    if (!activeEl) return;
    const r = activeEl.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top + 12 || r.bottom > b.bottom - 12) {
      box.scrollTo({
        top: Math.max(0, box.scrollTop + (r.top - b.top) - box.clientHeight / 3),
        behavior: 'smooth',
      });
    }
  }, [autoScroll, previewTime]);

  // Preload preset script/font assets whenever presetSource changes
  useEffect(() => {
    let cancelled = false;
    if (
      config.presetSource === 'sopan_sans' ||
      config.presetSource === 'kasar_sans' ||
      config.presetSource === 'slop_sans' ||
      config.presetSource === 'sawit_sans'
    ) {
      setLoadingPresetAssets(true);
      void preloadAudioCensorPresetAssets(config.presetSource).finally(() => {
        if (!cancelled) {
          setLoadingPresetAssets(false);
          setPresetAssetsVersion(v => v + 1);
        }
      });
    } else {
      setLoadingPresetAssets(false);
    }
    return () => {
      cancelled = true;
    };
  }, [config.presetSource]);

  // Create object URL for original audio preview
  useEffect(() => {
    if (!selectedAudioFile) {
      setOriginalUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setAudioDuration(0);
      return;
    }
    const url = URL.createObjectURL(selectedAudioFile);
    setOriginalUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedAudioFile]);

  // Cleanup censored object URL on unmount
  useEffect(() => {
    return () => {
      if (censoredUrl) URL.revokeObjectURL(censoredUrl);
      cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track audio playback time for live word highlighting
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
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
    const onLoadedMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      }
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onPause);
    audio.addEventListener('seeked', onPause);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    return () => {
      cancelAnimationFrame(rafRef.current);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onPause);
      audio.removeEventListener('seeked', onPause);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
    };
  }, [originalUrl, censoredUrl, previewMode]);

  const update = useCallback(
    (patch: Partial<AudioCensorConfig>) => {
      setConfig(prev => ({ ...prev, ...patch }));
    },
    [setConfig]
  );

  // Build interactive word blocks
  const lineBlocks = useMemo(() => {
    void presetAssetsVersion; // re-run after async font/script load
    return buildCensorLineBlocks(activeLyrics, audioDuration, config);
  }, [activeLyrics, audioDuration, config, presetAssetsVersion]);

  const regions = useMemo(
    () => resolveCensorRegions(lineBlocks, audioDuration, config, customSounds),
    [lineBlocks, audioDuration, config, customSounds]
  );

  // Map word startTime -> assigned soundId for tooltip display
  const findAssignedSoundForTime = useCallback(
    (startTime: number, endTime: number): AudioCensorSoundId | null => {
      const mid = (startTime + endTime) / 2;
      for (const r of regions) {
        if (mid >= r.startTime && mid <= r.endTime) return r.soundId;
      }
      return null;
    },
    [regions]
  );

  // Summary counts
  const stats = useMemo(() => {
    let totalWords = 0;
    let ruleCount = 0;
    let manualCount = 0;
    let excludedCount = 0;
    let hasAnyWordTiming = false;
    for (const line of lineBlocks) {
      if (line.hasWordTimestamps) hasAnyWordTiming = true;
      for (const w of line.words) {
        totalWords++;
        if (w.status === 'rule') ruleCount++;
        else if (w.status === 'manual') manualCount++;
        else if (w.status === 'excluded') excludedCount++;
      }
    }
    return {
      totalWords,
      censoredCount: ruleCount + manualCount,
      ruleCount,
      manualCount,
      excludedCount,
      hasAnyWordTiming,
    };
  }, [lineBlocks]);

  useEffect(() => {
    onCensorCountChange?.(stats.censoredCount);
  }, [stats.censoredCount, onCensorCountChange]);

  // Config signature for detecting stale censored preview
  const currentSignature = useMemo(
    () =>
      JSON.stringify({
        file: selectedAudioFile ? `${selectedAudioFile.name}:${selectedAudioFile.size}` : '',
        lyricsLen: activeLyrics.length,
        lyricsSource,
        config,
        customIds: customSounds.map(s => s.id),
      }),
    [selectedAudioFile, activeLyrics.length, lyricsSource, config, customSounds]
  );
  const isPreviewStale = Boolean(censoredUrl && censoredSignature !== currentSignature);

  // Toggle single word block
  const toggleWordBlock = (wordId: string, ruleMatched: boolean) => {
    setConfig(prev => {
      const inc = new Set(prev.manualIncludeIds);
      const exc = new Set(prev.manualExcludeIds);
      if (ruleMatched) {
        if (exc.has(wordId)) exc.delete(wordId);
        else exc.add(wordId);
      } else {
        if (inc.has(wordId)) inc.delete(wordId);
        else inc.add(wordId);
      }
      return {
        ...prev,
        manualIncludeIds: Array.from(inc),
        manualExcludeIds: Array.from(exc),
      };
    });
  };

  // Toggle entire line
  const toggleEntireLine = (lineIdx: number, censorAll: boolean) => {
    const line = lineBlocks.find(l => l.lineIndex === lineIdx);
    if (!line) return;
    setConfig(prev => {
      const inc = new Set(prev.manualIncludeIds);
      const exc = new Set(prev.manualExcludeIds);
      for (const w of line.words) {
        if (censorAll) {
          if (w.ruleMatched) exc.delete(w.id);
          else inc.add(w.id);
        } else {
          if (w.ruleMatched) exc.add(w.id);
          else inc.delete(w.id);
        }
      }
      return {
        ...prev,
        manualIncludeIds: Array.from(inc),
        manualExcludeIds: Array.from(exc),
      };
    });
  };

  // Upload custom censor sounds (supports multiple files at once)
  const handleUploadCustomSounds = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    const added: CustomCensorSound[] = [];
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const tempCtx = new AudioCtx();
    try {
      for (const file of files) {
        let dur = 0;
        try {
          const ab = await file.arrayBuffer();
          const buf = await tempCtx.decodeAudioData(ab.slice(0));
          dur = buf.duration;
        } catch {
          toast.error(`Could not decode "${file.name}".`);
          continue;
        }
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        added.push({
          id,
          name: file.name.replace(/\.[^/.]+$/, ''),
          file,
          url: URL.createObjectURL(file),
          duration: dur,
          size: file.size,
        });
      }
    } finally {
      await tempCtx.close().catch(() => {});
    }

    if (added.length === 0) return;
    setCustomSounds(prev => [...prev, ...added]);

    // If user uploaded multiple sounds, auto-add them to multi-sound pool;
    // if single sound and in single mode, select it immediately for convenience
    setConfig(prev => {
      const addedIds: AudioCensorSoundId[] = added.map(s => `custom:${s.id}` as AudioCensorSoundId);
      const nextPool: AudioCensorSoundId[] = Array.from(new Set([...prev.multiSoundPool, ...addedIds]));
      if (added.length > 1) {
        return {
          ...prev,
          soundMode: 'multi',
          multiSoundPool: nextPool,
        };
      }
      return {
        ...prev,
        singleSound: prev.soundMode === 'single' ? addedIds[0] : prev.singleSound,
        multiSoundPool: nextPool,
      };
    });
    toast.success(`Added ${added.length} custom sound${added.length > 1 ? 's' : ''}.`);
  };

  const handleRemoveCustomSound = (id: string) => {
    const soundId: AudioCensorSoundId = `custom:${id}`;
    setCustomSounds(prev => {
      const target = prev.find(s => s.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter(s => s.id !== id);
    });
    setConfig(prev => ({
      ...prev,
      singleSound: prev.singleSound === soundId ? 'beep' : prev.singleSound,
      multiSoundPool: prev.multiSoundPool.filter(x => x !== soundId),
    }));
  };

  const toggleMultiSoundPool = (soundId: AudioCensorSoundId) => {
    setConfig(prev => {
      const exists = prev.multiSoundPool.includes(soundId);
      const next = exists
        ? prev.multiSoundPool.filter(id => id !== soundId)
        : [...prev.multiSoundPool, soundId];
      return { ...prev, multiSoundPool: next };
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

  const handleSyncFromRenderCustomContext = () => {
    if (!renderCustomContextConfig) return;
    update({
      presetSource: 'custom_context',
      matchMode: renderCustomContextConfig.matchMode,
      wordlist: renderCustomContextConfig.wordlist,
      wordPairs: renderCustomContextConfig.wordPairs,
      charList: renderCustomContextConfig.charList,
      charPairs: renderCustomContextConfig.charPairs,
      whitelist: renderCustomContextConfig.whitelist,
      contextTriggers: renderCustomContextConfig.contextTriggers,
      caseSensitive: renderCustomContextConfig.caseSensitive,
      wholeWordOnly: renderCustomContextConfig.wholeWordOnly,
    });
    toast.success('Synced Custom Context rules from Render Settings.');
  };

  const [includeManualOnSync, setIncludeManualOnSync] = useState(true);

  const handleSyncToRenderCustomContext = () => {
    if (!onSyncToRenderCustomContext) return;
    let mergedWordlist = config.wordlist;
    let addedManualCount = 0;
    if (includeManualOnSync && config.matchMode === 'word' && config.manualIncludeIds.length > 0) {
      const manualWords: string[] = [];
      for (const line of lineBlocks) {
        for (const w of line.words) {
          if (w.status === 'manual') {
            const cleaned = w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim() || w.text.trim();
            if (cleaned) manualWords.push(cleaned);
          }
        }
      }
      if (manualWords.length > 0) {
        const existing = mergedWordlist
          .split(/[\n,]+/)
          .map(s => s.trim())
          .filter(Boolean);
        const existingLower = new Set(existing.map(s => (config.caseSensitive ? s : s.toLowerCase())));
        const uniqueNew: string[] = [];
        for (const mw of manualWords) {
          const key = config.caseSensitive ? mw : mw.toLowerCase();
          if (!existingLower.has(key)) {
            existingLower.add(key);
            uniqueNew.push(mw);
          }
        }
        addedManualCount = uniqueNew.length;
        if (uniqueNew.length > 0) {
          mergedWordlist = [...existing, ...uniqueNew].join(', ');
        }
      }
    }
    onSyncToRenderCustomContext({
      matchMode: config.matchMode,
      wordlist: mergedWordlist,
      wordPairs: config.wordPairs,
      charList: config.charList,
      charPairs: config.charPairs,
      whitelist: config.whitelist,
      contextTriggers: config.contextTriggers,
      caseSensitive: config.caseSensitive,
      wholeWordOnly: config.wholeWordOnly,
    });
    toast.success(
      addedManualCount > 0
        ? `Synced Custom Context rules + ${addedManualCount} manual word${addedManualCount === 1 ? '' : 's'} to Render Settings.`
        : 'Synced Custom Context rules to Render Settings.'
    );
  };

  // Render censored audio for live preview inside modal
  const handleRenderPreview = async () => {
    if (!selectedAudioFile) {
      toast.error('Load an audio file first.');
      return;
    }
    if (stats.censoredCount === 0) {
      toast.info('No words are currently marked for censoring. Click words in the preview or add rules.');
      return;
    }
    setIsRenderingPreview(true);
    setRenderStatus('Processing...');
    try {
      const res = await renderCensoredAudioWav(
        selectedAudioFile,
        activeLyrics,
        config,
        customSounds,
        trackTitle || selectedAudioFile.name,
        msg => setRenderStatus(msg)
      );
      const nextUrl = URL.createObjectURL(res.blob);
      setCensoredUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setCensoredFile(res.file);
      setCensoredSignature(currentSignature);
      setPreviewMode('censored');
      toast.success(`Censored preview ready (${res.regionsCount} region${res.regionsCount === 1 ? '' : 's'}).`);
    } catch (err: any) {
      toast.error(`Preview failed: ${err?.message || err}`);
    } finally {
      setIsRenderingPreview(false);
      setRenderStatus('');
    }
  };

  // Export censored audio (.wav)
  const handleExportWav = async () => {
    if (!selectedAudioFile) {
      toast.error('Load an audio file first.');
      return;
    }
    setIsExporting(true);
    setRenderStatus('Rendering WAV...');
    try {
      let fileToSave = censoredFile;
      let regionsCount = regions.length;
      if (!fileToSave || isPreviewStale) {
        const res = await renderCensoredAudioWav(
          selectedAudioFile,
          activeLyrics,
          config,
          customSounds,
          trackTitle || selectedAudioFile.name,
          msg => setRenderStatus(msg)
        );
        fileToSave = res.file;
        regionsCount = res.regionsCount;
        const nextUrl = URL.createObjectURL(res.blob);
        setCensoredUrl(prev => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
        setCensoredFile(res.file);
        setCensoredSignature(currentSignature);
      }

      const url = URL.createObjectURL(fileToSave);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileToSave.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${fileToSave.name} (${regionsCount} censored region${regionsCount === 1 ? '' : 's'}).`);
    } catch (err: any) {
      toast.error(`Export failed: ${err?.message || err}`);
    } finally {
      setIsExporting(false);
      setRenderStatus('');
    }
  };

  const handleLoadCensoredIntoPlayer = async () => {
    if (!selectedAudioFile || (!onLoadAudioOnly && !onLoadAudioAndLyrics)) return;
    setIsExporting(true);
    setRenderStatus('Preparing audio...');
    try {
      let fileToLoad = censoredFile;
      if (!fileToLoad || isPreviewStale) {
        const res = await renderCensoredAudioWav(
          selectedAudioFile,
          activeLyrics,
          config,
          customSounds,
          trackTitle || selectedAudioFile.name,
          msg => setRenderStatus(msg)
        );
        fileToLoad = res.file;
        setCensoredFile(res.file);
        setCensoredSignature(currentSignature);
      }
      if (activeLyrics.length > 0 && onLoadAudioAndLyrics) {
        const baseName = (trackTitle || selectedAudioFile.name).replace(/\.[^/.]+$/, '');
        const ext = activeLyrics.some(l => l.words && l.words.length > 0) ? 'elrc' : 'lrc';
        const label =
          lyricsSource === 'imported' && importedLyricsLabel
            ? importedLyricsLabel
            : `${baseName} (censored).${ext}`;
        onLoadAudioAndLyrics(fileToLoad, activeLyrics, label);
        toast.success(`Loaded "${fileToLoad.name}" + ${activeLyrics.length} lyric lines into player.`);
      } else if (onLoadAudioOnly) {
        onLoadAudioOnly(fileToLoad);
        toast.success(`Loaded "${fileToLoad.name}" into player.`);
      }
      onClose?.();
    } catch (err: any) {
      toast.error(`Failed: ${err?.message || err}`);
    } finally {
      setIsExporting(false);
      setRenderStatus('');
    }
  };

  const seekAudioTo = (sec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, sec);
    void audio.play().catch(() => {});
  };

  const activePreviewUrl = previewMode === 'censored' && censoredUrl ? censoredUrl : originalUrl;
  const filterLower = wordFilter.trim().toLowerCase();
  const isCharMode = config.matchMode === 'character';
  const showBeepFreq =
    (config.soundMode === 'single' && config.singleSound === 'beep') ||
    (config.soundMode === 'multi' && config.multiSoundPool.includes('beep'));

  return (
    <>
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 grid grid-cols-1 lg:grid-cols-[390px_minmax(0,1fr)] gap-4 items-start">
      {/* LEFT COLUMN: Preset Rules + Replacement Sound */}
      <div className="flex flex-col gap-3 min-w-0">
        {/* Source Audio & Lyrics Info */}
        <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Music size={12} className="text-purple-400" />
              Audio &amp; Text Source
            </span>
            {onSelectAudioFile && (
              <>
                <input
                  ref={baseAudioInputRef}
                  type="file"
                  accept="audio/*,video/*"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) onSelectAudioFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => baseAudioInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300"
                >
                  <Upload size={10} /> Change Audio
                </button>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-white/5 text-xs">
            <span className="truncate text-zinc-200 font-medium">
              {selectedAudioFile ? selectedAudioFile.name : 'No audio loaded'}
            </span>
            {selectedAudioFile && (
              <span className="text-[10px] text-zinc-500 font-mono shrink-0">
                {formatBytes(selectedAudioFile.size)}
              </span>
            )}
          </div>

          {((playerLyrics.length > 0 ? 1 : 0) +
            (importedLyrics && importedLyrics.length > 0 ? 1 : 0) +
            (transcriptLyrics && transcriptLyrics.length > 0 ? 1 : 0) >
            1) && (
            <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-zinc-900 border border-white/10">
              {playerLyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLyricsSource('player')}
                  className={`flex-1 py-1 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    lyricsSource === 'player' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Player ({playerLyrics.length})
                </button>
              )}
              {importedLyrics && importedLyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLyricsSource('imported')}
                  title={importedLyricsLabel || 'Imported lyrics/subtitle'}
                  className={`flex-1 py-1 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    lyricsSource === 'imported' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Imported ({importedLyrics.length})
                </button>
              )}
              {transcriptLyrics && transcriptLyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLyricsSource('transcript')}
                  className={`flex-1 py-1 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    lyricsSource === 'transcript' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Transcript ({transcriptLyrics.length})
                </button>
              )}
            </div>
          )}

          {activeLyrics.length > 0 && !stats.hasAnyWordTiming && (
            <p className="text-[10px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-md px-2 py-1 leading-snug">
              Line-level timestamps detected — word timings are automatically estimated per line. For exact word boundaries, run Word-level transcription or Forced Alignment.
            </p>
          )}
        </section>

        {/* Preset / Wordlist Rules Card */}
        <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Scissors size={12} className="text-rose-400" />
              Word Matching Preset (ContextSans)
            </span>
            {loadingPresetAssets && (
              <span className="inline-flex items-center gap-1 text-[10px] text-purple-300">
                <Loader2 size={10} className="animate-spin" /> Loading rules...
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {AUDIO_CENSOR_PRESET_OPTIONS.map(opt => {
              const active = config.presetSource === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ presetSource: opt.id as AudioCensorPresetSource })}
                  title={opt.description}
                  className={`flex flex-col items-start px-2.5 py-1.5 rounded-lg border text-left transition-all ${
                    active
                      ? 'bg-purple-600/25 border-purple-500 text-white shadow-sm'
                      : 'bg-zinc-900/70 border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <span className="text-[11px] font-semibold leading-tight">{opt.label}</span>
                  <span className={`text-[9.5px] ${active ? 'text-purple-200' : 'text-zinc-500'}`}>
                    {opt.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Kasar Sans Mode selector */}
          {config.presetSource === 'kasar_sans' && (
            <div className="space-y-1.5 pt-1 border-t border-white/5">
              <span className="text-[10px] text-zinc-500 font-bold uppercase">Kasar Sans Mode</span>
              <div className="grid grid-cols-5 gap-1">
                {KASAR_MODES.map(m => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => update({ kasarMode: m.id })}
                    className={`py-1 rounded-md text-[10px] font-medium border transition-colors ${
                      config.kasarMode === m.id
                        ? 'bg-purple-600 border-purple-500 text-white'
                        : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Custom Context Rule Settings (mirrors customContextPreset.tsx) */}
          {config.presetSource === 'custom_context' && (
            <div className="space-y-2.5 pt-2 border-t border-white/5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10px] text-zinc-400 font-semibold uppercase">Custom Context Rules</span>
                <div className="flex items-center gap-1">
                  {renderCustomContextConfig && (
                    <button
                      type="button"
                      onClick={handleSyncFromRenderCustomContext}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/30 text-[10px] text-purple-200 transition-colors"
                      title="Pull wordlist, word pairs, context triggers, and whitelist from Render Settings → Custom Context preset"
                    >
                      <RefreshCw size={10} /> From Render
                    </button>
                  )}
                  {onSyncToRenderCustomContext && (
                    <>
                      {stats.manualCount > 0 && !isCharMode && (
                        <label
                          className="inline-flex items-center gap-1 text-[10px] text-amber-200 cursor-pointer select-none px-1"
                          title="Also append manually clicked word blocks into Render Settings Custom Context wordlist when clicking To Render"
                        >
                          <input
                            type="checkbox"
                            checked={includeManualOnSync}
                            onChange={e => setIncludeManualOnSync(e.target.checked)}
                            className="accent-amber-500"
                          />
                          +Manual
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={handleSyncToRenderCustomContext}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/30 text-[10px] text-rose-200 transition-colors"
                        title="Push these Custom Context rules to Render Settings → Custom Context preset"
                      >
                        <RefreshCw size={10} /> To Render
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Match Mode */}
              <div className="grid grid-cols-2 gap-1 bg-zinc-900 p-1 rounded-lg border border-white/10">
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
                    className={`py-1 px-2 rounded-md text-[11px] font-medium transition-colors ${
                      config.matchMode === tab.id
                        ? 'bg-purple-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Main Context Trigger */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span
                    className="text-[10px] text-zinc-500 font-bold uppercase flex items-center gap-1 cursor-help"
                    title="Optional context words/phrases. When filled, rules only trigger on sentences containing at least one context word."
                  >
                    Main Context Trigger <Info size={10} />
                  </span>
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
                    className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                  >
                    <FileText size={10} /> .txt
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={config.contextTriggers}
                  onChange={e => update({ contextTriggers: e.target.value })}
                  placeholder="Empty = always active. e.g. government, politics, AI"
                  className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                />
              </div>

              {!isCharMode ? (
                <>
                  {/* Custom Wordlist */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-zinc-500 font-bold uppercase">
                        Custom Wordlist (Words / Phrases)
                      </span>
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
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                      >
                        <FileText size={10} /> .txt
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={config.wordlist}
                      onChange={e => update({ wordlist: e.target.value })}
                      placeholder="fuck, shit, bad word, phrase (comma or new line)"
                      className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                    />
                  </div>

                  {/* Custom Word Pairs */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-zinc-500 font-bold uppercase">
                        Pairing Words (Left side matched)
                      </span>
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
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                      >
                        <FileText size={10} /> .txt
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={config.wordPairs}
                      onChange={e => update({ wordPairs: e.target.value })}
                      placeholder={'bad => good\nwhat the heck => what the fudge'}
                      className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* Character List */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-zinc-500 font-bold uppercase">Custom Characters</span>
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
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                      >
                        <FileText size={10} /> .txt
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={config.charList}
                      onChange={e => update({ charList: e.target.value })}
                      placeholder="a, e, i, o, u, ng (comma or new line)"
                      className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                    />
                  </div>

                  {/* Character Pairs */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-zinc-500 font-bold uppercase">Character Pairs</span>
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
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                      >
                        <FileText size={10} /> .txt
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={config.charPairs}
                      onChange={e => update({ charPairs: e.target.value })}
                      placeholder={'a => 4\ne => 3'}
                      className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                    />
                  </div>
                </>
              )}

              {/* Whitelist */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-zinc-500 font-bold uppercase">Whitelist / Exceptions</span>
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
                    className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300 flex items-center gap-1"
                  >
                    <FileText size={10} /> .txt
                  </button>
                </div>
                <textarea
                  rows={1}
                  value={config.whitelist}
                  onChange={e => update({ whitelist: e.target.value })}
                  placeholder="Words/phrases to never censor"
                  className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 resize-y"
                />
              </div>

              {/* Match Options */}
              <div className="flex flex-wrap gap-3 text-xs text-zinc-300">
                {!isCharMode && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.wholeWordOnly}
                      onChange={e => update({ wholeWordOnly: e.target.checked })}
                      className="accent-purple-500"
                    />
                    Whole Word Only
                  </label>
                )}
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.caseSensitive}
                    onChange={e => update({ caseSensitive: e.target.checked })}
                    className="accent-purple-500"
                  />
                  Case Sensitive
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Replacement Sound Card */}
        <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <VolumeX size={12} className="text-orange-400" />
              Replacement Sound (Censor SFX)
            </span>
            {config.soundMode === 'multi' && (
              <button
                type="button"
                onClick={() => update({ randomSeed: (config.randomSeed || 1) + 1 })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-300"
                title="Reshuffle random sound assignment across word blocks"
              >
                <Shuffle size={10} /> Reshuffle (#{config.randomSeed})
              </button>
            )}
          </div>

          {/* Single vs Multi-Sound (Random) */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-white/10">
            <button
              type="button"
              onClick={() => update({ soundMode: 'single' })}
              className={`py-1 rounded-md text-xs font-medium transition-colors ${
                config.soundMode === 'single' ? 'bg-orange-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Single Sound
            </button>
            <button
              type="button"
              onClick={() => update({ soundMode: 'multi' })}
              className={`py-1 rounded-md text-xs font-medium transition-colors ${
                config.soundMode === 'multi' ? 'bg-orange-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Multi-Sound (Random)
            </button>
          </div>

          {/* Built-in Sounds Grid */}
          <div className="grid grid-cols-2 gap-1.5">
            {BUILTIN_CENSOR_SOUNDS.map(snd => {
              const isSelected =
                config.soundMode === 'single'
                  ? config.singleSound === snd.id
                  : config.multiSoundPool.includes(snd.id);
              return (
                <div
                  key={snd.id}
                  className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border transition-all ${
                    isSelected
                      ? 'bg-orange-500/20 border-orange-500/60 text-white'
                      : 'bg-zinc-900/70 border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (config.soundMode === 'single') {
                        update({ singleSound: snd.id });
                      } else {
                        toggleMultiSoundPool(snd.id);
                      }
                    }}
                    title={snd.description}
                    className="flex-1 min-w-0 text-left flex items-center gap-1.5"
                  >
                    {config.soundMode === 'multi' && (
                      <span
                        className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                          isSelected ? 'bg-orange-500 border-orange-400 text-white' : 'border-zinc-600'
                        }`}
                      >
                        {isSelected && <Check size={9} />}
                      </span>
                    )}
                    <span className="text-[11px] font-medium truncate">{snd.label}</span>
                  </button>
                  {snd.id !== 'mute' && snd.id !== 'duck' && (
                    <button
                      type="button"
                      onClick={() => void auditionCensorSound(snd.id, customSounds, config)}
                      className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white shrink-0"
                      title={`Preview ${snd.label}`}
                    >
                      <Play size={10} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Custom Sounds Upload & Pool */}
          <div className="space-y-1.5 pt-2 border-t border-white/5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-zinc-500 font-bold uppercase">
                Custom Sound Effects ({customSounds.length})
              </span>
              <input
                ref={customSoundInputRef}
                type="file"
                multiple
                accept="audio/*"
                onChange={e => void handleUploadCustomSounds(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => customSoundInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[10px] text-zinc-200"
              >
                <Upload size={10} /> Add Audio(s)
              </button>
            </div>

            {customSounds.length === 0 ? (
              <button
                type="button"
                onClick={() => customSoundInputRef.current?.click()}
                className="w-full py-2 px-3 rounded-lg border border-dashed border-white/15 hover:border-orange-500/50 bg-zinc-900/50 text-[11px] text-zinc-400 hover:text-orange-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Upload size={12} /> Upload Custom Censor Sound(s) (.mp3, .wav, .ogg)
              </button>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto custom-scrollbar pr-0.5">
                {customSounds.map(cs => {
                  const sid: AudioCensorSoundId = `custom:${cs.id}`;
                  const isSelected =
                    config.soundMode === 'single'
                      ? config.singleSound === sid
                      : config.multiSoundPool.includes(sid);
                  return (
                    <div
                      key={cs.id}
                      className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs ${
                        isSelected
                          ? 'bg-orange-500/20 border-orange-500/60 text-white'
                          : 'bg-zinc-900/80 border-white/10 text-zinc-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (config.soundMode === 'single') update({ singleSound: sid });
                          else toggleMultiSoundPool(sid);
                        }}
                        className="flex-1 min-w-0 text-left flex items-center gap-1.5"
                      >
                        {config.soundMode === 'multi' && (
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                              isSelected ? 'bg-orange-500 border-orange-400 text-white' : 'border-zinc-600'
                            }`}
                          >
                            {isSelected && <Check size={9} />}
                          </span>
                        )}
                        <span className="truncate text-[11px] font-medium">{cs.name}</span>
                        <span className="text-[10px] text-zinc-500 font-mono shrink-0">
                          {cs.duration.toFixed(1)}s
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void auditionCensorSound(sid, customSounds, config)}
                        className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white shrink-0"
                        title="Preview custom sound"
                      >
                        <Play size={10} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomSound(cs.id)}
                        className="p-1 rounded hover:bg-red-500/20 text-zinc-500 hover:text-red-300 shrink-0"
                        title="Remove custom sound"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {customSounds.length > 0 && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[10px] text-zinc-400">Custom Sound Fit:</span>
                <div className="inline-flex gap-1 bg-zinc-900 p-0.5 rounded-md border border-white/10">
                  {(
                    [
                      { id: 'trim', label: 'Trim' },
                      { id: 'loop', label: 'Loop' },
                      { id: 'full', label: 'Play Full' },
                    ] as ReadonlyArray<{ id: CustomSoundFitMode; label: string }>
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => update({ customSoundFitMode: opt.id })}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                        config.customSoundFitMode === opt.id
                          ? 'bg-orange-600 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Fine-tuning Sliders */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2 border-t border-white/5 text-[10px]">
            <div>
              <div className="flex justify-between text-zinc-400 mb-0.5">
                <span>SFX Volume</span>
                <span className="font-mono text-zinc-300">{Math.round(config.sfxVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={config.sfxVolume}
                onChange={e => update({ sfxVolume: parseFloat(e.target.value) })}
                className="w-full accent-orange-500 h-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400 mb-0.5">
                <span>Original Bleed</span>
                <span className="font-mono text-zinc-300">{Math.round(config.originalDuckLevel * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.02}
                value={config.originalDuckLevel}
                onChange={e => update({ originalDuckLevel: parseFloat(e.target.value) })}
                className="w-full accent-orange-500 h-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400 mb-0.5">
                <span>Word Padding</span>
                <span className="font-mono text-zinc-300">±{config.paddingMs}ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                step={5}
                value={config.paddingMs}
                onChange={e => update({ paddingMs: parseInt(e.target.value, 10) })}
                className="w-full accent-purple-500 h-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-400 mb-0.5">
                <span>Crossfade</span>
                <span className="font-mono text-zinc-300">{config.fadeMs}ms</span>
              </div>
              <input
                type="range"
                min={2}
                max={50}
                step={2}
                value={config.fadeMs}
                onChange={e => update({ fadeMs: parseInt(e.target.value, 10) })}
                className="w-full accent-purple-500 h-1"
              />
            </div>

            {showBeepFreq && (
              <div className="col-span-2">
                <div className="flex justify-between text-zinc-400 mb-0.5">
                  <span>Beep Frequency</span>
                  <span className="font-mono text-zinc-300">{config.beepFrequency} Hz</span>
                </div>
                <input
                  type="range"
                  min={400}
                  max={2200}
                  step={50}
                  value={config.beepFrequency}
                  onChange={e => update({ beepFrequency: parseInt(e.target.value, 10) })}
                  className="w-full accent-orange-500 h-1"
                />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: Interactive Word-Block Preview + Audio Player */}
      <div className="flex flex-col gap-3 min-w-0 h-full">
        <section className="bg-zinc-950/70 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3 flex-1 min-h-[420px]">
          {/* Compact Stats Bar (mirrors transcribe Stats Bar — fixed single-row feel) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[11px] text-zinc-400">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              <span>
                Censored: <b className="text-rose-300 tabular-nums">{stats.censoredCount}</b>
              </span>
              <span>
                Regions: <b className="text-zinc-100 tabular-nums">{regions.length}</b>
              </span>
              <span>
                Manual: <b className="text-amber-300 tabular-nums">+{stats.manualCount}</b>
              </span>
              <span>
                Excluded: <b className="text-zinc-300 tabular-nums">-{stats.excludedCount}</b>
              </span>
            </div>
            <span className="text-[10.5px] text-zinc-400 truncate max-w-[200px]">
              {renderStatus ? (
                <span className="inline-flex items-center gap-1 text-purple-300">
                  <Loader2 size={10} className="animate-spin shrink-0" />
                  {renderStatus}
                </span>
              ) : isPreviewStale ? (
                <span className="text-amber-300">Preview outdated — click Update</span>
              ) : censoredUrl ? (
                <span className="text-emerald-300">Preview up to date</span>
              ) : (
                <span>Click words to toggle censor</span>
              )}
            </span>
          </div>

          {/* Audio Preview Player + Original/Censored Switch (fixed height, no remount jump) */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-h-[36px]">
            <div className="inline-flex p-0.5 rounded-lg bg-zinc-900 border border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewMode('original')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  previewMode === 'original' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Original
              </button>
              <button
                type="button"
                disabled={!censoredUrl}
                onClick={() => setPreviewMode('censored')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-40 ${
                  previewMode === 'censored' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Censored
              </button>
            </div>

            {activePreviewUrl ? (
              <audio
                ref={audioRef}
                src={activePreviewUrl}
                controls
                preload="metadata"
                className="flex-1 h-8 min-w-0 opacity-90"
              />
            ) : (
              <div className="flex-1 h-8 flex items-center px-3 rounded-lg bg-zinc-900/60 border border-white/5 text-[11px] text-zinc-500 truncate">
                Load an audio file to preview &amp; export censored audio.
              </div>
            )}

            <button
              type="button"
              disabled={!selectedAudioFile || isRenderingPreview || isExporting}
              onClick={() => void handleRenderPreview()}
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs font-medium text-zinc-100 disabled:opacity-40 transition-colors shrink-0"
            >
              {isRenderingPreview ? (
                <Loader2 size={12} className="animate-spin text-purple-400" />
              ) : (
                <RefreshCw size={12} className="text-purple-400" />
              )}
              {censoredUrl ? 'Update Preview' : 'Render Preview'}
            </button>
          </div>

          {/* Preview Toolbar (single row on wide screens) */}
          <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenImportModal && (
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] font-medium text-zinc-200 whitespace-nowrap shrink-0"
                  title="Import LRC, ELRC, SRT, VTT, ASS, TTML, XML, or Raw ASR JSON"
                >
                  <FileCode size={11} /> Import
                </button>
              )}
              <button
                type="button"
                disabled={activeLyrics.length === 0}
                onClick={handleApplyCensorHotFix}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-semibold text-amber-200 disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                title="Hot Fix: tidy whitespace, remove empty words, trim line overlaps, and fill word timestamp gaps monotonically"
              >
                <Sparkles size={11} /> Hot Fix
              </button>
              <button
                type="button"
                disabled={!isHotfixActive}
                onClick={handleRestoreCensorOriginalTs}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] font-medium text-zinc-300 disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                title="Restore original timestamps before Hot Fix"
              >
                <RotateCcw size={11} /> Orig TS
              </button>
              <button
                type="button"
                disabled={config.manualIncludeIds.length === 0 && config.manualExcludeIds.length === 0}
                onClick={() => update({ manualIncludeIds: [], manualExcludeIds: [] })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-[11px] text-zinc-300 disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
                title="Clear all manual word clicks"
              >
                <RotateCcw size={10} /> Clear
              </button>
            </div>

            <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5">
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
              {onChangeAutoScroll && (
                <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={autoScroll}
                    onChange={e => onChangeAutoScroll(e.target.checked)}
                    className="accent-purple-500"
                  />
                  Auto-scroll
                </label>
              )}
              {onChangeShowLineTs && (
                <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={showLineTs}
                    onChange={e => onChangeShowLineTs(e.target.checked)}
                    className="accent-purple-500"
                  />
                  Line ts
                </label>
              )}
              {onChangeShowWordTs && (
                <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={showWordTs}
                    onChange={e => onChangeShowWordTs(e.target.checked)}
                    className="accent-purple-500"
                  />
                  Word ts
                </label>
              )}
            </div>
          </div>

          {/* Word Lines List (mirrors transcribe Output Area height & scroll) */}
          <div
            ref={previewBoxRef}
            className="flex-1 min-h-[260px] max-h-[460px] overflow-y-auto custom-scrollbar rounded-lg bg-zinc-900/90 border border-white/10 p-2.5 space-y-1"
          >
            {lineBlocks.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center text-zinc-500 text-xs px-6 gap-2">
                <p>No timed lyrics or subtitle available yet.</p>
                <p className="text-[11px] text-zinc-600 max-w-sm">
                  Click <b className="text-zinc-400">Import Sub / JSON</b> to load a <code className="font-mono">.lrc/.srt/.vtt/.ass/.json</code> file, or run a transcription in the provider tabs first.
                </p>
              </div>
            ) : (
              lineBlocks.map(line => {
                if (filterLower && !line.text.toLowerCase().includes(filterLower)) {
                  return null;
                }
                const isLineActive =
                  previewTime >= line.startTime && previewTime <= line.endTime + 0.05;
                const allCensored = line.words.length > 0 && line.words.every(w => w.isCensored);
                const someCensored = line.words.some(w => w.isCensored);

                return (
                  <div
                    key={line.lineIndex}
                    data-censor-active={isLineActive ? 'true' : undefined}
                    className={`flex items-start gap-2 px-2 py-1.5 rounded-md border transition-colors ${
                      isLineActive
                        ? 'bg-purple-500/15 border-purple-500/30'
                        : 'hover:bg-white/5 border-transparent'
                    }`}
                  >
                    <span className="text-[10px] font-mono text-zinc-600 w-5 text-right shrink-0 pt-0.5">
                      {line.lineIndex + 1}
                    </span>

                    {/* Timestamp seek button */}
                    {showLineTs && (
                      <button
                        type="button"
                        onClick={() => seekAudioTo(line.startTime)}
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-purple-600 text-zinc-400 hover:text-white shrink-0 transition-colors"
                        title={`Play from ${fmtClock(line.startTime)}`}
                      >
                        {fmtClock(line.startTime)}
                      </button>
                    )}

                    {/* Clickable word chips (width-invariant so clicking never causes line reflow) */}
                    <div className="flex-1 flex flex-wrap gap-1 items-center min-w-0">
                      {line.words.map(w => {
                        const isWordActive =
                          previewTime >= w.startTime && previewTime <= w.endTime;
                        const isFilterMatch = Boolean(filterLower && w.text.toLowerCase().includes(filterLower));
                        const assignedSnd = w.isCensored
                          ? findAssignedSoundForTime(w.startTime, w.endTime)
                          : null;
                        const soundLabel = assignedSnd
                          ? getAudioCensorSoundLabel(assignedSnd, customSounds)
                          : null;

                        let chipStyle =
                          'bg-zinc-800/80 border-transparent text-zinc-200 hover:bg-zinc-700';
                        if (w.status === 'rule') {
                          chipStyle =
                            'bg-rose-500/25 border-rose-400/70 text-rose-100 hover:bg-rose-500/35';
                        } else if (w.status === 'manual') {
                          chipStyle =
                            'bg-amber-500/25 border-amber-400/70 text-amber-100 hover:bg-amber-500/35';
                        } else if (w.status === 'excluded') {
                          chipStyle =
                            'bg-zinc-900/80 border-dashed border-zinc-500 text-zinc-400 line-through hover:border-zinc-300';
                        }

                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => toggleWordBlock(w.id, w.ruleMatched)}
                            title={`${w.text} (${w.startTime.toFixed(2)}s – ${w.endTime.toFixed(2)}s)${
                              soundLabel ? ` · Censor: ${soundLabel}` : ' · Click to censor'
                            }`}
                            className={`inline-flex flex-col items-start px-1.5 py-0.5 rounded border text-xs transition-colors cursor-pointer ${chipStyle} ${
                              isWordActive ? 'ring-1 ring-orange-400' : isFilterMatch ? 'ring-1 ring-amber-400' : ''
                            }`}
                          >
                            <span>{w.text}</span>
                            {showWordTs && (
                              <span className="text-[9px] font-mono opacity-65 leading-none mt-0.5">
                                {w.startTime.toFixed(2)}s
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Line-level quick toggle (fixed width so it never shifts) */}
                    <button
                      type="button"
                      onClick={() => toggleEntireLine(line.lineIndex, !allCensored)}
                      className={`w-10 text-center py-0.5 rounded text-[9.5px] border shrink-0 transition-colors ${
                        someCensored
                          ? 'bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25'
                          : 'bg-zinc-900 border-white/10 text-zinc-500 hover:text-zinc-200'
                      }`}
                      title={allCensored ? 'Un-censor entire line' : 'Censor entire line'}
                    >
                      {allCensored ? 'Clear' : 'All'}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <p className="text-[10.5px] text-zinc-500 flex items-start gap-1.5">
            <Info size={12} className="shrink-0 mt-0.5 text-purple-400" />
            <span>
              Enable <b className="text-zinc-300">Custom Audio (Censor)</b> in <b className="text-zinc-300">Render Settings</b> to automatically apply this censored audio during video export.
            </span>
          </p>
        </section>
      </div>
    </div>

    {/* Consistent Modal Footer (matches Transcription tabs footer height & layout) */}
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-white/10 bg-zinc-950/60 shrink-0">
      <div className="text-[11px] text-zinc-500">
        {selectedAudioFile
          ? `${stats.censoredCount} censored word${stats.censoredCount === 1 ? '' : 's'} (${regions.length} audio region${regions.length === 1 ? '' : 's'}) ready.`
          : 'Load an audio file to export censored audio.'}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            const def = createDefaultAudioCensorConfig();
            setConfig(def);
            toast.info('Audio Censor settings reset to defaults.');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs text-zinc-300"
        >
          <RotateCcw size={13} /> Reset Defaults
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5"
          >
            Close
          </button>
        )}
        {(onLoadAudioAndLyrics || onLoadAudioOnly) && (
          <button
            type="button"
            disabled={!selectedAudioFile || isExporting || isRenderingPreview}
            onClick={() => void handleLoadCensoredIntoPlayer()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed"
            title={
              activeLyrics.length > 0
                ? 'Load censored audio together with the active lyrics/subtitle into the player'
                : 'Replace the current player audio with the censored WAV'
            }
          >
            <Music size={12} /> {activeLyrics.length > 0 ? 'Load Audio + Lyrics' : 'Load to Player'}
          </button>
        )}
        <button
          type="button"
          disabled={!selectedAudioFile || isExporting || isRenderingPreview}
          onClick={() => void handleExportWav()}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isExporting ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
          Export Audio (.wav)
        </button>
      </div>
    </div>
    </>
  );
};
