import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { PlaylistItem, LyricLine } from '../types';
import { Plus, Trash2, Play, Pause, Volume2, FileText, ListMusic, Shuffle, User, Disc, Music, X, Sparkles, Loader2, FileJson, FileType, FileDown, Key, Upload, Square, Search, Folder, GripVertical, RotateCcw, FileCode, RefreshCw, Zap } from './Icons';
import { applyHotFixToLyricLines } from '../utils/lyricHotfix';
import {
    formatTime,
    LYRIC_FILE_ACCEPT,
    LYRIC_FILE_EXTENSIONS,
    pairMediaAndLyricFiles,
    parseJSON,
    parseLRC,
    parseLyricFileContent,
    parseSRT,
    parseTimestamp,
    parseTTML,
    parseVTT,
} from '../utils/parsers';
import { findActiveLyricIndex, findActiveLyricIndices } from '../utils/lyricVisibility';
import { useUI } from '../contexts/UIContext';
import { transcribeAudio as transcribeWithGemini, inferAudioMimeType, fetchGeminiModels } from '../services/geminiService';
import {
    AUDIOCPP_LANGUAGES,
    AudioCppMode,
    COHERE_LANGUAGES,
    COHERE_MODELS,
    SPEECHCPP_LANGUAGES,
    SpeechCppVadMode,
    TranscriptionProvider,
    WHISPERX_LANGUAGES,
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
    HealthCheckResult,
    abortLocalJob,
    buildAudioCppAlignBatches,
    checkAudioCppHealth,
    checkCohereHealth,
    checkSpeechCppHealth,
    checkWhisperXHealth,
    detectAndNormalizeRawJson,
    fileToBase64,
    normalizedResultToLyricLines,
    runAudioCppTranscription,
    runCohereTranscription,
    runSpeechCppTranscription,
    runWhisperXTranscription,
} from '../services/localTranscribeService';
import { extractEmbeddedLyrics } from '../utils/embeddedLyrics';
import { extractAudioMetadataAndCover, AUDIO_VIDEO_EXTENSIONS, AUDIO_VIDEO_ACCEPT } from '../utils/embeddedCover';
import { audioBufferToWav } from '../utils/timelineAudioMixer';

interface PlaylistEditorProps {
    playlist: PlaylistItem[];
    setPlaylist: React.Dispatch<React.SetStateAction<PlaylistItem[]>>;
    currentTrackIndex: number;
    setCurrentTrackIndex: React.Dispatch<React.SetStateAction<number>>;
    onPlayTrack: (index: number, autoPlay?: boolean, playlistOverride?: PlaylistItem[]) => void;
    isPlaying: boolean;
    onTogglePlay: () => void;
    onSeek: (time: number) => void;
    onClearPlaylist: () => void;
    onRemoveTrack?: (index: number) => void;

    currentTime: number;
    onClose: () => void;
}

const PlaylistEditor: React.FC<PlaylistEditorProps> = ({ playlist, setPlaylist, currentTrackIndex, setCurrentTrackIndex, onPlayTrack, isPlaying, onTogglePlay, onSeek, onClearPlaylist, onRemoveTrack, currentTime, onClose }) => {
    const { confirm, toast } = useUI();
    const [preHotfixMap, setPreHotfixMap] = useState<Record<string, LyricLine[]>>({});
    const containerRef = useRef<HTMLDivElement>(null);
    const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
    const localJobIdsRef = useRef<Map<string, { provider: 'cohere' | 'whisperx'; jobId: string }>>(new Map());
    const playbackStateRef = useRef({ isPlaying, currentTrackIndex, playlistLength: playlist.length });

    useEffect(() => {
        playbackStateRef.current = { isPlaying, currentTrackIndex, playlistLength: playlist.length };
    }, [isPlaying, currentTrackIndex, playlist.length]);

    const { config: transcribeCfg, updateConfig: updateTranscribeCfg, cachedModels, updateCachedModels } = useTranscriptionConfig();
    const geminiModelOptions = useMemo(
        () => getGeminiModelOptions(cachedModels.gemini, transcribeCfg.gemini.model),
        [cachedModels.gemini, transcribeCfg.gemini.model]
    );
    const whisperxModelOptions = useMemo(
        () => getWhisperXModelOptions(cachedModels.whisperx, transcribeCfg.whisperx.model),
        [cachedModels.whisperx, transcribeCfg.whisperx.model]
    );
    const speechCppModelOptions = useMemo(
        () =>
            getSpeechCppModelOptions(
                cachedModels.speechcpp,
                cachedModels.speechcppActiveId,
                transcribeCfg.speechcpp.model
            ),
        [cachedModels.speechcpp, cachedModels.speechcppActiveId, transcribeCfg.speechcpp.model]
    );
    const audioCppModelOptions = useMemo(
        () =>
            getAudioCppModelOptions(
                cachedModels.audiocpp,
                transcribeCfg.audiocpp.mode,
                transcribeCfg.audiocpp.model
            ),
        [cachedModels.audiocpp, transcribeCfg.audiocpp.mode, transcribeCfg.audiocpp.model]
    );

    // API online/offline status check state
    const [apiHealth, setApiHealth] = useState<HealthCheckResult | null>(null);
    const [checkingApi, setCheckingApi] = useState(false);
    const healthSeqRef = useRef(0);

    const checkApiStatus = useCallback(async (providerOverride?: TranscriptionProvider) => {
        const targetProvider = providerOverride || transcribeCfg.provider;
        const seq = ++healthSeqRef.current;
        setCheckingApi(true);
        setApiHealth({ ok: false, status: 'busy', label: 'Checking...', detail: `Checking ${getProviderLabel(targetProvider)}...` });

        try {
            if (targetProvider === 'gemini') {
                const key = resolveGeminiApiKey(transcribeCfg.gemini.apiKey);
                if (!key) {
                    if (seq !== healthSeqRef.current) return;
                    setApiHealth({ ok: false, status: 'err', label: 'No Key', detail: 'Gemini API key not configured.' });
                    return;
                }
                const models = await fetchGeminiModels(key);
                if (seq !== healthSeqRef.current) return;
                updateCachedModels({ gemini: models });
                setApiHealth({
                    ok: true,
                    status: 'ok',
                    label: 'Online',
                    detail: `Gemini API online · ${models.length} models available`,
                });
            } else if (targetProvider === 'cohere') {
                const res = await checkCohereHealth(transcribeCfg.cohere);
                if (seq !== healthSeqRef.current) return;
                setApiHealth(res);
                if (res.resolvedUrl && res.resolvedUrl !== transcribeCfg.cohere.url) {
                    updateTranscribeCfg(prev => ({ ...prev, cohere: { ...prev.cohere, url: res.resolvedUrl! } }));
                }
            } else if (targetProvider === 'speechcpp') {
                const res = await checkSpeechCppHealth(transcribeCfg.speechcpp);
                if (seq !== healthSeqRef.current) return;
                setApiHealth(res);
                if (res.speechCppModels) {
                    updateCachedModels({
                        speechcpp: res.speechCppModels,
                        speechcppActiveId: res.speechCppInfo?.recognition?.id || '',
                    });
                }
            } else if (targetProvider === 'audiocpp') {
                const res = await checkAudioCppHealth(transcribeCfg.audiocpp);
                if (seq !== healthSeqRef.current) return;
                setApiHealth(res);
                if (res.audioCppModels) {
                    updateCachedModels({ audiocpp: res.audioCppModels });
                }
            } else {
                const res = await checkWhisperXHealth(transcribeCfg.whisperx);
                if (seq !== healthSeqRef.current) return;
                setApiHealth(res);
                if (res.whisperxModels && res.whisperxModels.length > 0) {
                    updateCachedModels({ whisperx: res.whisperxModels });
                }
            }
        } catch (err: any) {
            if (seq !== healthSeqRef.current) return;
            setApiHealth({
                ok: false,
                status: 'err',
                label: 'Offline',
                detail: err?.message || `Cannot reach ${getProviderLabel(targetProvider)}`,
            });
        } finally {
            if (seq === healthSeqRef.current) {
                setCheckingApi(false);
            }
        }
    }, [transcribeCfg.provider, transcribeCfg.gemini.apiKey, transcribeCfg.cohere, transcribeCfg.whisperx, transcribeCfg.speechcpp, transcribeCfg.audiocpp, updateCachedModels, updateTranscribeCfg]);

    // Auto-check local API status on provider change (and reset badge on Gemini switch)
    useEffect(() => {
        if (
            transcribeCfg.provider === 'cohere' ||
            transcribeCfg.provider === 'whisperx' ||
            transcribeCfg.provider === 'speechcpp' ||
            transcribeCfg.provider === 'audiocpp'
        ) {
            void checkApiStatus(transcribeCfg.provider);
        } else {
            setApiHealth(null);
            setCheckingApi(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transcribeCfg.provider]);

    // Import Raw JSON modal state
    const [rawJsonTargetId, setRawJsonTargetId] = useState<string | null>(null);
    const [rawJsonText, setRawJsonText] = useState('');
    const [rawJsonFileName, setRawJsonFileName] = useState('');
    const [rawJsonKeepSegments, setRawJsonKeepSegments] = useState(false);
    const [rawJsonError, setRawJsonError] = useState('');
    const rawJsonFileInputRef = useRef<HTMLInputElement>(null);

    const detectPastedFormatLabel = (text: string, fileName?: string): { label: string; ext: string; mime: string } => {
        const lower = (fileName || '').toLowerCase();
        const fExt = lower.includes('.') ? lower.split('.').pop() || '' : '';
        if (fExt && ['lrc', 'elrc', 'srt', 'vtt', 'ttml', 'ass', 'ssa', 'sub', 'smi', 'sami', 'srv1', 'srv2', 'srv3', 'yaml', 'yml', 'lyricsfile', 'json', 'txt'].includes(fExt)) {
            const labelMap: Record<string, string> = {
                lrc: 'LRC', elrc: 'Enhanced LRC', srt: 'SRT', vtt: 'WebVTT', ttml: 'TTML',
                ass: 'ASS', ssa: 'SSA', sub: 'SUB', smi: 'SAMI', sami: 'SAMI',
                srv1: 'YouTube SRV1', srv2: 'YouTube SRV2', srv3: 'YouTube SRV3',
                yaml: 'YAML', yml: 'YAML', lyricsfile: 'LyricsFile', json: 'JSON', txt: 'Plain Text',
            };
            return { label: labelMap[fExt] || fExt.toUpperCase(), ext: fExt, mime: fExt === 'json' ? 'application/json' : 'text/plain' };
        }
        if (/<(\w+:)?tt[\s>]/i.test(text)) return { label: 'TTML', ext: 'ttml', mime: 'application/xml' };
        if (/<timedtext[\s>]/i.test(text)) return { label: /format\s*=\s*["']3["']/i.test(text) ? 'YouTube SRV3' : 'YouTube SRV2', ext: 'xml', mime: 'application/xml' };
        if (/<transcript[\s>]/i.test(text)) return { label: 'YouTube SRV1', ext: 'xml', mime: 'application/xml' };
        if (/<sami[\s>]/i.test(text)) return { label: 'SAMI', ext: 'smi', mime: 'text/plain' };
        if (/^WEBVTT/i.test(text)) return { label: 'WebVTT', ext: 'vtt', mime: 'text/vtt' };
        if (/\d{1,2}:\d{2}:\d{2},\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2},\d{3}/.test(text)) return { label: 'SRT', ext: 'srt', mime: 'text/plain' };
        if (/\[Events\]/i.test(text) && /Dialogue:/i.test(text)) return { label: 'ASS/SSA', ext: 'ass', mime: 'text/plain' };
        if (/^lines:\s*$/m.test(text)) return { label: 'LyricsFile YAML', ext: 'yaml', mime: 'text/yaml' };
        if (/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(text)) {
            return {
                label: /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/.test(text) ? 'Enhanced LRC' : 'LRC',
                ext: 'lrc',
                mime: 'text/plain',
            };
        }
        return { label: 'Plain Text', ext: 'txt', mime: 'text/plain' };
    };

    const rawJsonPreviewStats = useMemo(() => {
        const trimmed = rawJsonText.replace(/^\uFEFF/, '').trim();
        if (!trimmed) return null;

        // 1. JSON content (Cohere 2, WhisperX v1/v2, speech.cpp, Gemini, Apple JSON, YouTube JSON3, LyricLine[], cues)
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            let parseErrMsg = '';
            try {
                const parsed = JSON.parse(trimmed);
                try {
                    const norm = detectAndNormalizeRawJson(parsed, rawJsonFileName, transcribeCfg.provider);
                    const isGemini =
                        norm.raw?.provider === 'gemini' ||
                        (Array.isArray(parsed?.segments) && parsed.segments[0]?.startTime !== undefined && parsed.segments[0]?.start === undefined);
                    const hasSegmentToggle =
                        !isGemini &&
                        (norm.provider === 'whisperx' || norm.provider === 'speechcpp' || norm.provider === 'audiocpp');
                    const lines = isGemini
                        ? norm.segments.map(s => ({
                            time: s.start,
                            endTime: s.end > s.start ? s.end : s.start + 0.5,
                            text: s.text,
                            words: s.words.length > 0
                                ? s.words.map(w => ({ text: w.word, startTime: w.start, endTime: Math.max(w.start + 0.02, w.end) }))
                                : undefined,
                        }))
                        : normalizedResultToLyricLines(
                            norm,
                            transcribeCfg.lineBreak,
                            rawJsonKeepSegments && hasSegmentToggle
                        );
                    if (lines.length > 0) {
                        return {
                            providerLabel: isGemini
                                ? 'Gemini JSON'
                                : norm.provider === 'whisperx'
                                    ? 'WhisperX JSON'
                                    : norm.provider === 'speechcpp'
                                        ? 'speech.cpp JSON'
                                        : norm.provider === 'audiocpp'
                                            ? 'audio.cpp JSON'
                                            : 'Cohere 2 JSON',
                            hasSegmentToggle,
                            segmentProviderName:
                                norm.provider === 'speechcpp'
                                    ? 'speech.cpp'
                                    : norm.provider === 'audiocpp'
                                        ? 'audio.cpp'
                                        : 'WhisperX',
                            isTranscriptJson: true,
                            ext: 'json',
                            mime: 'application/json',
                            lineCount: lines.length,
                            wordCount: norm.words.length,
                            duration: norm.duration,
                            lines: lines.sort((a, b) => a.time - b.time),
                        };
                    }
                } catch (normErr: any) {
                    parseErrMsg = normErr?.message || '';
                }

                // Fallback to general JSON lyric parsers (Apple JSON, JSON3, LyricsEditor cues, LyricLine[])
                const fallbackLines = parseLyricFileContent(trimmed, rawJsonFileName || 'pasted.json');
                if (fallbackLines.length > 0) {
                    const wordCount = fallbackLines.reduce((acc, l) => acc + (l.words?.length || 0), 0);
                    return {
                        providerLabel: 'JSON Lyrics',
                        hasSegmentToggle: false,
                        segmentProviderName: '',
                        isTranscriptJson: false,
                        ext: 'json',
                        mime: 'application/json',
                        lineCount: fallbackLines.length,
                        wordCount,
                        duration: 0,
                        lines: fallbackLines,
                    };
                }
                return { error: parseErrMsg || 'JSON parsed successfully, but no lyric lines or segments were found.' };
            } catch (err: any) {
                return { error: err?.message || 'Invalid JSON' };
            }
        }

        // 2. Common lyrics/subtitle formats (LRC, eLRC, SRT, VTT, TTML, ASS, SRV1-3, YAML, TXT, etc.)
        try {
            const parsedLines = parseLyricFileContent(trimmed, rawJsonFileName || undefined);
            if (parsedLines.length > 0) {
                const info = detectPastedFormatLabel(trimmed, rawJsonFileName);
                const wordCount = parsedLines.reduce((acc, l) => acc + (l.words?.length || 0), 0);
                return {
                    providerLabel: info.label,
                    hasSegmentToggle: false,
                    segmentProviderName: '',
                    isTranscriptJson: false,
                    ext: info.ext,
                    mime: info.mime,
                    lineCount: parsedLines.length,
                    wordCount,
                    duration: 0,
                    lines: parsedLines,
                };
            }
            return { error: 'Could not parse lyrics or subtitle lines from the pasted content.' };
        } catch (err: any) {
            return { error: err?.message || 'Could not parse content.' };
        }
    }, [rawJsonText, rawJsonFileName, rawJsonKeepSegments, transcribeCfg.lineBreak, transcribeCfg.provider]);

    const handleApplyRawJson = () => {
        setRawJsonError('');
        if (!rawJsonTargetId) return;
        if (!rawJsonText.trim()) {
            setRawJsonError('Paste raw JSON / lyrics / subtitles or load a file first.');
            return;
        }
        if (!rawJsonPreviewStats || 'error' in rawJsonPreviewStats) {
            setRawJsonError(rawJsonPreviewStats && 'error' in rawJsonPreviewStats ? rawJsonPreviewStats.error : 'Could not parse content.');
            return;
        }
        if (rawJsonPreviewStats.lines.length === 0) {
            setRawJsonError('Parsed successfully, but produced 0 lyric lines.');
            return;
        }
        const baseName = (rawJsonFileName || rawJsonPreviewStats.providerLabel.toLowerCase().replace(/\s+/g, '-')).replace(/\.[^/.]+$/, '');
        const virtualName = `${baseName}.${rawJsonPreviewStats.ext}`;
        const virtualFile = new File([rawJsonText], virtualName, { type: rawJsonPreviewStats.mime });
        setPlaylist(prev => prev.map(p =>
            p.id === rawJsonTargetId ? {
                ...p,
                parsedLyrics: rawJsonPreviewStats.lines,
                lyricFile: virtualFile,
                duration: rawJsonPreviewStats.duration > 0 && !p.duration ? rawJsonPreviewStats.duration : p.duration,
            } : p
        ));
        setRawJsonTargetId(null);
        setRawJsonText('');
        setRawJsonFileName('');
        setRawJsonError('');
    };


    const formatLrcTimeDisplay = (sec: number) => {
        const mins = Math.floor(sec / 60).toString().padStart(2, '0');
        const secs = (sec % 60).toFixed(2).padStart(5, '0');
        return `[${mins}:${secs}]`;
    };
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [sortConfig, setSortConfig] = useState<{ key: string | null; direction: 'asc' | 'desc' }>({ key: null, direction: 'asc' });
    const [transcribingIds, setTranscribingIds] = useState<Set<string>>(new Set());
    const [searchingIds, setSearchingIds] = useState<Set<string>>(new Set());
    const [exportingWavIds, setExportingWavIds] = useState<Set<string>>(new Set());
    const [showApiKeyInput, setShowApiKeyInput] = useState(false);

    const lyricFileInputRef = useRef<HTMLInputElement>(null);
    const [manualLyricTargetId, setManualLyricTargetId] = useState<string | null>(null);


    const currentItem = currentTrackIndex >= 0 ? playlist[currentTrackIndex] : null;
    const currentLyrics = currentItem?.parsedLyrics || [];

    const activeLyricIndex = useMemo(() => {
        if (!currentItem) return -1;
        return findActiveLyricIndex(currentLyrics, currentTime, 'always-show');
    }, [currentTime, currentItem, currentLyrics]);

    useEffect(() => {
        if (activeLyricIndex !== -1) {
            const activeEl = document.getElementById(`lyric-active-${currentTrackIndex}`);
            if (activeEl) {
                activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
            }
        }
    }, [activeLyricIndex, currentTrackIndex]);

    const handleSort = (type: 'filename' | 'artist' | 'title' | 'album' | 'random') => {
        if (playlist.length === 0) return;

        // Keep track of current playing item to update index
        const currentItem = currentTrackIndex >= 0 ? playlist[currentTrackIndex] : null;

        const sorted = [...playlist];
        let direction: 'asc' | 'desc' = 'asc';

        if (type === 'random') {
            setSortConfig({ key: 'random', direction: 'asc' });
            for (let i = sorted.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
            }
        } else {
            // Toggle direction if clicking same key
            if (sortConfig.key === type && sortConfig.direction === 'asc') {
                direction = 'desc';
            }
            setSortConfig({ key: type, direction });

            const multiplier = direction === 'asc' ? 1 : -1;

            if (type === 'filename') {
                sorted.sort((a, b) => multiplier * a.audioFile.name.localeCompare(b.audioFile.name));
            } else if (type === 'artist') {
                sorted.sort((a, b) => multiplier * (a.metadata.artist || '').localeCompare(b.metadata.artist || ''));
            } else if (type === 'title') {
                sorted.sort((a, b) => multiplier * (a.metadata.title || '').localeCompare(b.metadata.title || ''));
            } else if (type === 'album') {
                sorted.sort((a, b) => multiplier * (a.metadata.album || '').localeCompare(b.metadata.album || ''));
            }
        }

        setPlaylist(sorted);

        // Restore index for the currently playing song
        if (currentItem) {
            const newIndex = sorted.findIndex(i => i.id === currentItem.id);
            // If track found, update index. If not found (shouldn't happen), do nothing or reset.
            if (newIndex !== -1) setCurrentTrackIndex(newIndex);
        }
    };



    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        const target = e.target as HTMLElement;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
            return;
        }

        // Ignore modifier keys to avoid conflicts with browser/OS combinations
        if (e.ctrlKey || e.metaKey || e.altKey) return;

        if (selectedIndex !== null && e.key === 'Delete') {
            e.preventDefault();
            e.stopPropagation();
            if (onRemoveTrack) {
                onRemoveTrack(selectedIndex);
            } else {
                setPlaylist(prev => {
                    const newList = [...prev];
                    newList.splice(selectedIndex, 1);
                    return newList;
                });
            }
            // Adjust selection after deletion
            if (selectedIndex >= playlist.length - 1) {
                setSelectedIndex(playlist.length > 1 ? playlist.length - 2 : null);
            }
        } else if (e.key === 'ArrowDown' && playlist.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            setSelectedIndex(prev => prev === null ? 0 : Math.min(prev + 1, playlist.length - 1));
        } else if (e.key === 'ArrowUp' && playlist.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            setSelectedIndex(prev => prev === null ? 0 : Math.max(prev - 1, 0));
        } else if (e.key === 'Enter' && selectedIndex !== null) {
            e.preventDefault();
            e.stopPropagation();
            onPlayTrack(selectedIndex);
        } else if (e.key === 'Escape') {
            if (selectedIndex !== null) {
                // First Esc: clear selection, stay open. Stop propagation so App-level Esc doesn't also close.
                e.preventDefault();
                e.stopPropagation();
                setSelectedIndex(null);
            }
            // If no selection: let propagation reach App's window listener to close the panel.
        }
    }, [selectedIndex, playlist.length, setPlaylist, onPlayTrack, onClose]);

    useEffect(() => {
        const container = containerRef.current;
        if (container) {
            container.addEventListener('keydown', handleKeyDown);
            return () => container.removeEventListener('keydown', handleKeyDown);
        }
    }, [handleKeyDown]);

    // Horizontal wheel scroll for lyric timeline blocks
    // Uses native listener with { passive: false } to allow preventDefault()
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const handleWheel = (e: WheelEvent) => {
            const timeline = (e.target as HTMLElement).closest('.lyric-timeline-scroll') as HTMLElement | null;
            if (timeline && timeline.scrollWidth > timeline.clientWidth && Math.abs(e.deltaY) > 0) {
                e.preventDefault();
                timeline.scrollLeft += e.deltaY;
            }
        };

        container.addEventListener('wheel', handleWheel, { passive: false });
        return () => container.removeEventListener('wheel', handleWheel);
    }, []);

    // Reset selection if playlist shrinks
    useEffect(() => {
        if (selectedIndex !== null && selectedIndex >= playlist.length) {
            setSelectedIndex(playlist.length > 0 ? playlist.length - 1 : null);
        }
    }, [playlist.length, selectedIndex]);

    const processFiles = async (files: File[]) => {
        const mediaFiles: File[] = [];
        const lyricFiles: File[] = [];
        const audioVideoExts: readonly string[] = AUDIO_VIDEO_EXTENSIONS;
        const lyricsExts: readonly string[] = LYRIC_FILE_EXTENSIONS;

        files.forEach(file => {
            const ext = file.name.split('.').pop()?.toLowerCase() || '';
            const mime = file.type || '';

            if (lyricsExts.includes(ext)) {
                lyricFiles.push(file);
            } else if (audioVideoExts.includes(ext) || mime.startsWith('audio/') || mime.startsWith('video/')) {
                mediaFiles.push(file);
            }
        });

        // If only lyric file(s) dropped in playlist view and there is an active/selected track, attach to it
        if (mediaFiles.length === 0 && lyricFiles.length > 0) {
            const targetIdx = selectedIndex !== null ? selectedIndex : currentTrackIndex;
            if (targetIdx >= 0 && targetIdx < playlist.length) {
                const lyricFile = lyricFiles[lyricFiles.length - 1];
                try {
                    const text = await lyricFile.text();
                    const parsed = parseLyricFileContent(text, lyricFile.name);
                    if (parsed.length > 0) {
                        setPlaylist(prev => prev.map((p, idx) =>
                            idx === targetIdx ? { ...p, lyricFile, parsedLyrics: parsed } : p
                        ));
                    }
                } catch (e) {
                    console.error("Failed to parse lyrics in playlist drop", e);
                }
            }
            return;
        }

        const { pairs } = pairMediaAndLyricFiles(mediaFiles, lyricFiles);
        const newItems: PlaylistItem[] = [];


        const extractMetadata = async (
            file: File,
            fallbackTitle: string,
            skipLyrics: boolean = false
        ): Promise<{ metadata: { title: string; artist: string; album?: string; coverUrl: string | null; backgroundType?: 'image' | 'video' }; embeddedLyrics?: string }> => {
            if (file.type.startsWith('video/')) {
                return {
                    metadata: {
                        title: fallbackTitle,
                        artist: 'Unknown Artist',
                        coverUrl: URL.createObjectURL(file),
                        backgroundType: 'video'
                    }
                };
            }
            return extractAudioMetadataAndCover(file, fallbackTitle, 'Unknown Artist', skipLyrics);
        };


        const parseLyrics = async (file: File): Promise<LyricLine[]> => {
            try {
                const text = await file.text();
                return parseLyricFileContent(text, file.name);
            } catch (e) {
                console.error("Failed to parse lyrics", e);
            }
            return [];
        };


        for (const pair of pairs) {
            const basename = pair.media.name.replace(/\.[^/.]+$/, "");
            const { metadata, embeddedLyrics } = await extractMetadata(pair.media, basename, Boolean(pair.lyric));
            const id = Math.random().toString(36).substr(2, 9);

            // Parse lyrics if available
            let itemParsedLyrics: LyricLine[] = [];
            let itemLyricFile = pair.lyric;

            if (pair.lyric) {
                itemParsedLyrics = await parseLyrics(pair.lyric);
            } else if (embeddedLyrics) {
                itemParsedLyrics = parseLyricFileContent(embeddedLyrics, 'embedded.lrc');
                itemLyricFile = new File([embeddedLyrics], `embedded.lrc`, { type: 'text/plain' });
            }

            newItems.push({
                id,
                audioFile: pair.media,
                lyricFile: itemLyricFile,
                parsedLyrics: itemParsedLyrics,
                metadata,
                duration: 0 // Will be known when played
            });
        }

        if (newItems.length > 0) {
            const {
                isPlaying: liveIsPlaying,
                currentTrackIndex: liveTrackIndex,
                playlistLength: livePlaylistLength,
            } = playbackStateRef.current;
            const shouldLoadFirstTrack = livePlaylistLength === 0 && !liveIsPlaying && liveTrackIndex < 0;

            setPlaylist(prev => [...prev, ...newItems]);
            playbackStateRef.current.playlistLength = livePlaylistLength + newItems.length;

            if (shouldLoadFirstTrack) {
                // Only load the first track when starting from an empty, idle playlist
                onPlayTrack(0, false, newItems);
            }
        }
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const files = Array.from(e.target.files) as File[];
            await processFiles(files);
            // Allow re-upload
            e.target.value = '';
        }
    };


    const [isDragging, setIsDragging] = useState(false);
    const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const [dragPosition, setDragPosition] = useState<'before' | 'after' | null>(null);

    const handleItemDragStart = (e: React.DragEvent, index: number) => {
        setDraggedItemIndex(index);
        e.dataTransfer.effectAllowed = "move";
        // Set transparent drag image or similar if needed, usually browser default is fine
    };

    const handleItemDragOver = (e: React.DragEvent, index: number) => {
        if (draggedItemIndex === null) return;

        e.preventDefault();
        e.stopPropagation();

        if (draggedItemIndex === index) return;

        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const position = e.clientY < midY ? 'before' : 'after';

        setDragOverIndex(index);
        setDragPosition(position);
    };

    const handleItemDrop = (e: React.DragEvent, dropIndex: number) => {
        if (draggedItemIndex === null) return;

        e.preventDefault();
        e.stopPropagation();

        const newPlaylist = [...playlist];
        const [movedItem] = newPlaylist.splice(draggedItemIndex, 1);

        let insertAt = dropIndex;
        if (dragPosition === 'after') insertAt++;
        // If we removed the item from a position before the insertion point, we need to adjust
        if (draggedItemIndex < insertAt) insertAt--;

        newPlaylist.splice(insertAt, 0, movedItem);

        setPlaylist(newPlaylist);

        // Update current track index logic
        // If dragging current track
        if (currentTrackIndex === draggedItemIndex) {
            setCurrentTrackIndex(insertAt);
        } else {
            // If current track was between old and new position, it shifts
            // Determine if current track index needs to shift up or down
            if (draggedItemIndex < currentTrackIndex && insertAt >= currentTrackIndex) {
                setCurrentTrackIndex(currentTrackIndex - 1);
            } else if (draggedItemIndex > currentTrackIndex && insertAt <= currentTrackIndex) {
                setCurrentTrackIndex(currentTrackIndex + 1);
            }
        }

        handleDragEnd();
    };

    const handleDragEnd = () => {
        setDraggedItemIndex(null);
        setDragOverIndex(null);
        setDragPosition(null);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();

        // If dragging a playlist item, do not show file upload overlay
        if (draggedItemIndex !== null) return;

        // Only show drop overlay when dragging external files
        const isFileDrag = Array.from(e.dataTransfer.types || []).includes('Files');
        if (!isFileDrag) return;

        e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const relatedTarget = e.relatedTarget as Node | null;
        if (relatedTarget && e.currentTarget.contains(relatedTarget)) {
            return;
        }
        setIsDragging(false);
    };

    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const files = Array.from(e.dataTransfer.files) as File[];
            await processFiles(files);
        }
    };

    const removeTrack = (index: number) => {
        if (onRemoveTrack) {
            onRemoveTrack(index);
        } else {
            setPlaylist(prev => {
                const newList = [...prev];
                newList.splice(index, 1);
                return newList;
            });
        }
    };

    const handleTranscribe = async (item: PlaylistItem) => {
        if (transcribingIds.has(item.id)) {
            const localJob = localJobIdsRef.current.get(item.id);
            const controller = abortControllersRef.current.get(item.id);
            if (localJob) {
                void abortLocalJob(
                    localJob.provider,
                    localJob.provider === 'cohere' ? transcribeCfg.cohere.url : transcribeCfg.whisperx.url,
                    localJob.jobId,
                    localJob.provider === 'cohere' ? transcribeCfg.cohere.apiKey : undefined,
                    transcribeCfg.whisperx.apiMode
                );
            }
            controller?.abort();
            return;
        }

        const provider = transcribeCfg.provider;

        if (provider === 'gemini') {
            if (!navigator.onLine) {
                alert("Unable to transcribe: No internet connection.");
                return;
            }
            const keyToUse = resolveGeminiApiKey(transcribeCfg.gemini.apiKey);
            if (!keyToUse) {
                alert("Please set your Gemini API Key first (Key icon or Header Config & Transcription Settings).");
                setShowApiKeyInput(true);
                return;
            }
            const MAX_SIZE_BYTES = 19.5 * 1024 * 1024;
            if (item.audioFile.size > MAX_SIZE_BYTES) {
                alert(`File is too large (${(item.audioFile.size / 1024 / 1024).toFixed(1)}MB). Gemini inline audio limit is ~20MB.\n\nPlease use a local API (Cohere 2 / WhisperX / speech.cpp / audio.cpp) or a smaller MP3/M4A file.`);
                return;
            }
        } else if (provider === 'cohere' && transcribeCfg.cohere.mode === 'align') {
            const refText = (item.parsedLyrics || []).map(l => l.text.trim()).filter(Boolean).join('\n');
            if (!refText) {
                alert("Cohere Forced Align requires existing lyrics on this track. Load lyrics first, switch mode to Transcribe, or use the Header Config & Transcription popup.");
                return;
            }
        } else if (provider === 'audiocpp' && transcribeCfg.audiocpp.mode === 'align') {
            if (!transcribeCfg.audiocpp.language || transcribeCfg.audiocpp.language === 'auto') {
                alert("Select a specific Language (not Auto-detect) for audio.cpp Forced Alignment.");
                return;
            }
            if (transcribeCfg.audiocpp.alignBatched) {
                const batchCount = buildAudioCppAlignBatches(item.parsedLyrics || [], { maxWindowMs: 90000 }).length;
                if (!batchCount) {
                    alert("audio.cpp batched Forced Align requires existing timed lyrics on this track (e.g. .lrc/.srt).");
                    return;
                }
            } else {
                const refText = (item.parsedLyrics || []).map(l => l.text.trim()).filter(Boolean).join('\n');
                if (!refText) {
                    alert("audio.cpp Forced Align requires existing lyrics on this track. Load lyrics first, switch mode to Transcribe, or use the Header Config & Transcription popup.");
                    return;
                }
            }
        }

        setTranscribingIds(prev => new Set(prev).add(item.id));
        const controller = new AbortController();
        abortControllersRef.current.set(item.id, controller);

        try {
            // Get duration to validate timestamps if not already known
            let duration = Number.isFinite(item.duration) && (item.duration || 0) > 0 ? (item.duration || 0) : 0;
            if (duration === 0) {
                try {
                    duration = await new Promise<number>((resolve) => {
                        let settled = false;
                        const objUrl = URL.createObjectURL(item.audioFile);
                        const audio = new Audio();
                        const finish = (val: number) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(timer);
                            audio.onloadedmetadata = null;
                            audio.onerror = null;
                            URL.revokeObjectURL(objUrl);
                            resolve(Number.isFinite(val) && val > 0 ? val : 0);
                        };
                        const timer = window.setTimeout(() => finish(0), 5000);
                        audio.onloadedmetadata = () => finish(audio.duration);
                        audio.onerror = () => finish(0);
                        audio.src = objUrl;
                    });
                } catch (e) {
                    console.warn("Could not determine duration for AI validation", e);
                }
            }

            let transcribedLyrics: LyricLine[] = [];

            if (provider === 'gemini') {
                const keyToUse = resolveGeminiApiKey(transcribeCfg.gemini.apiKey);
                const base64Data = await fileToBase64(item.audioFile);
                const mimeType = inferAudioMimeType(item.audioFile.name, item.audioFile.type);
                const segments = await transcribeWithGemini(
                    transcribeCfg.gemini.model,
                    base64Data,
                    mimeType,
                    keyToUse,
                    controller.signal,
                    transcribeCfg.gemini.granularity
                );

                transcribedLyrics = segments.map(s => ({
                    time: parseTimestamp(s.startTime),
                    text: s.text,
                    endTime: parseTimestamp(s.endTime),
                    words: s.words ? s.words.map(w => ({
                        text: w.text,
                        startTime: parseTimestamp(w.startTime),
                        endTime: parseTimestamp(w.endTime)
                    })) : undefined
                }));
            } else if (provider === 'cohere') {
                const alignText = transcribeCfg.cohere.mode === 'align'
                    ? (item.parsedLyrics || []).map(l => l.text.trim()).filter(Boolean).join('\n')
                    : undefined;
                const result = await runCohereTranscription(item.audioFile, transcribeCfg.cohere, {
                    alignText,
                    signal: controller.signal,
                    onJobId: (jobId) => {
                        localJobIdsRef.current.set(item.id, { provider: 'cohere', jobId });
                    },
                });
                if (!result) return;
                if (result.duration > 0 && duration === 0) duration = result.duration;
                transcribedLyrics = normalizedResultToLyricLines(result, transcribeCfg.lineBreak, false);
            } else if (provider === 'speechcpp') {
                const result = await runSpeechCppTranscription(item.audioFile, transcribeCfg.speechcpp, {
                    signal: controller.signal,
                });
                if (!result) return;
                if (result.duration > 0 && duration === 0) duration = result.duration;
                transcribedLyrics = normalizedResultToLyricLines(
                    result,
                    transcribeCfg.lineBreak,
                    transcribeCfg.speechcpp.keepSegments
                );
            } else if (provider === 'audiocpp') {
                const alignText = transcribeCfg.audiocpp.mode === 'align'
                    ? (item.parsedLyrics || []).map(l => l.text.trim()).filter(Boolean).join('\n')
                    : undefined;
                const result = await runAudioCppTranscription(item.audioFile, transcribeCfg.audiocpp, {
                    alignText,
                    timedLines: item.parsedLyrics || [],
                    signal: controller.signal,
                });
                if (!result) return;
                if (result.duration > 0 && duration === 0) duration = result.duration;
                transcribedLyrics = normalizedResultToLyricLines(
                    result,
                    transcribeCfg.lineBreak,
                    transcribeCfg.audiocpp.keepSegments
                );
            } else {
                const result = await runWhisperXTranscription(item.audioFile, transcribeCfg.whisperx, {
                    signal: controller.signal,
                    onJobId: (jobId) => {
                        localJobIdsRef.current.set(item.id, { provider: 'whisperx', jobId });
                    },
                });
                if (!result) return;
                if (result.duration > 0 && duration === 0) duration = result.duration;
                transcribedLyrics = normalizedResultToLyricLines(result, transcribeCfg.lineBreak, transcribeCfg.whisperx.keepSegments);
            }

            if (Number.isFinite(duration) && duration > 0) {
                transcribedLyrics = transcribedLyrics.filter(l => l.time <= duration + 0.5 && l.time >= 0);
            }

            setPlaylist(prev => prev.map(p =>
                p.id === item.id ? {
                    ...p,
                    parsedLyrics: transcribedLyrics.sort((a, b) => a.time - b.time),
                    duration: duration > 0 ? duration : p.duration
                } : p
            ));
            setPreHotfixMap(prev => {
                if (!prev[item.id]) return prev;
                const next = { ...prev };
                delete next[item.id];
                return next;
            });
        } catch (err: any) {
            if (err?.name === 'AbortError') {
                console.log("Transcription aborted via user action.");
            } else {
                console.error("Transcription failed:", err);
                const label = getProviderShortLabel(provider);
                alert(err?.message ? `${label} transcription failed:\n${err.message}` : `${label} transcription failed.`);
            }
        } finally {
            abortControllersRef.current.delete(item.id);
            localJobIdsRef.current.delete(item.id);
            setTranscribingIds(prev => {
                const next = new Set(prev);
                next.delete(item.id);
                return next;
            });
        }
    };

    const handleHotFixTrack = (item: PlaylistItem) => {
        const currentLyrics = item.parsedLyrics || [];
        if (currentLyrics.length === 0) return;
        const { lines: fixed, changed } = applyHotFixToLyricLines(currentLyrics);
        if (!changed) {
            toast.info('Timestamps & spacing are already clean.');
            return;
        }
        setPreHotfixMap(prev => (prev[item.id] ? prev : { ...prev, [item.id]: currentLyrics }));
        setPlaylist(prev => prev.map(p => (p.id === item.id ? { ...p, parsedLyrics: fixed } : p)));
        toast.success(`Hot Fix applied to "${item.metadata.title || item.audioFile.name}".`);
    };

    const handleRestoreOriginalTsTrack = (item: PlaylistItem) => {
        const orig = preHotfixMap[item.id];
        if (!orig) return;
        setPlaylist(prev => prev.map(p => (p.id === item.id ? { ...p, parsedLyrics: orig } : p)));
        setPreHotfixMap(prev => {
            const next = { ...prev };
            delete next[item.id];
            return next;
        });
        toast.info(`Restored original timestamps for "${item.metadata.title || item.audioFile.name}".`);
    };

    const handleSearchLyrics = async (item: PlaylistItem) => {
        if (!navigator.onLine) {
            alert("No internet connection.");
            return;
        }

        setSearchingIds(prev => new Set(prev).add(item.id));

        try {

            // @ts-ignore
            const module = await import('@stef-0012/synclyrics');

            let searchFn: (opts: any) => Promise<string | null>;
            const Mod = (module.default || module) as any;

            console.log("SyncLyrics Module:", module);

            const sourcesOption = ["musixmatch", "lrclib", "netease"];

            // Determine if it's a Class, Instance, or Function
            if (typeof Mod === 'function' && Mod.prototype && Mod.prototype.getLyrics) {
                // Class usage
                console.log("Detected Class usage");
                const instance = new Mod({ sources: sourcesOption });
                searchFn = (opts) => instance.getLyrics(opts);
            } else if (Mod.getLyrics && typeof Mod.getLyrics === 'function') {
                // Instance usage
                console.log("Detected Instance usage");
                // If Mod is already an instance, we might not be able to re-configure sources unless there's a setSources method.
                // But we can check if it takes options in getLyrics or if we can re-instantiate if it exposes the class.
                searchFn = (opts) => Mod.getLyrics(opts);
            } else if (Mod.SyncLyrics) {
                // Named export usage
                console.log("Detected Mod.SyncLyrics export");
                const SL = Mod.SyncLyrics;
                if (typeof SL === 'function' && SL.prototype && SL.prototype.getLyrics) {
                    console.log("Using SyncLyrics as Class");
                    const instance = new SL({ sources: sourcesOption });
                    searchFn = (opts) => instance.getLyrics(opts);
                } else if (typeof SL === 'function') {
                    console.log("Using SyncLyrics as Function");
                    searchFn = SL;
                } else {
                    throw new Error("Mod.SyncLyrics found but is not a function or class.");
                }
            } else if (typeof Mod === 'function') {
                // Direct function usage
                console.log("Detected Function usage");
                searchFn = Mod;
            } else {
                throw new Error(`Could not find suitable search function. Mod type: ${typeof Mod}. Keys: ${typeof Mod === 'object' ? JSON.stringify(Object.keys(Mod)) : 'N/A'}`);
            }

            const searchOptions = {
                track: item.metadata.title,
                artist: item.metadata.artist,
                album: item.metadata.album,
                // Some versions of synclyrics might take sources here too?
                // But normally it's constructor. 
                // We'll pass it here just in case the flexible API supports it.
                sources: sourcesOption
            };
            console.log("Searching lyrics with options:", searchOptions);

            const result = await searchFn(searchOptions);

            if (result && typeof result === 'string') {
                processResult(result, item);
            } else {
                console.warn("npm package returned no result. Attempting fallback to LrcLib.net API directly...");

                // Get duration for better matching
                let duration = item.duration || 0;
                if (duration === 0) {
                    try {
                        duration = await new Promise<number>((resolve) => {
                            const audio = new Audio(URL.createObjectURL(item.audioFile));
                            audio.onloadedmetadata = () => {
                                const d = audio.duration;
                                URL.revokeObjectURL(audio.src);
                                resolve(d);
                            };
                            audio.onerror = () => resolve(0);
                        });
                    } catch (e) {
                        console.warn("Could not determine duration for search", e);
                    }
                }

                const params = new URLSearchParams({
                    artist_name: item.metadata.artist,
                    track_name: item.metadata.title,
                    album_name: item.metadata.album || '',
                    duration: duration.toString()
                });

                const response = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
                if (!response.ok) {
                    // Try search endpoint if exact get fails
                    const searchResponse = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(item.metadata.title + ' ' + item.metadata.artist)}`);
                    if (searchResponse.ok) {
                        const searchData = await searchResponse.json();
                        // Find best match with duration if possible
                        if (Array.isArray(searchData) && searchData.length > 0) {

                            const best = searchData.find((t: any) => t.syncedLyrics);
                            if (best) {
                                processResult(best.syncedLyrics, item);
                                return;
                            } else if (searchData[0].plainLyrics) {
                                processResult(searchData[0].plainLyrics, item);
                                return;
                            }
                        }
                    }

                    throw new Error("No lyrics found in fallback source.");
                }

                const data = await response.json();
                if (data.syncedLyrics) {
                    processResult(data.syncedLyrics, item);
                } else if (data.plainLyrics) {
                    processResult(data.plainLyrics, item);
                } else {
                    alert("No lyrics found.");
                }
            }

        } catch (err: any) {
            console.error("Search failed:", err);
            if (err.message?.includes("CORS") || err.message?.includes("etwork") || err.message?.includes("Failed to fetch")) {
                alert("Network Error: Could not connect to lyric services. \n(Possible CORS blocking in browser).");
            } else {
                alert("Search failed: " + err.message);
            }
        } finally {
            setSearchingIds(prev => {
                const next = new Set(prev);
                next.delete(item.id);
                return next;
            });
        }
    };

    const processResult = (content: string, targetItem: PlaylistItem) => {
        let parsed = parseLRC(content);
        // If standard LRC empty, try SRT
        if (parsed.length === 0) parsed = parseSRT(content);

        if (parsed.length > 0) {
            // Check if we got word-level lyrics
            const hasWordLevel = parsed.some(l => l.words && l.words.length > 0);
            if (hasWordLevel) {
                console.log("Word-level (enhanced) lyrics found!");
            } else {
                console.log("Line-level lyrics found.");
            }

            setPlaylist(prev => prev.map(p =>
                p.id === targetItem.id ? {
                    ...p,
                    parsedLyrics: parsed,
                    lyricFile: new File([content], `synched-lyrics${hasWordLevel ? '.lrc-enhanced' : '.lrc'}`, { type: 'text/plain' })
                } : p
            ));
        } else {
            alert("Lyrics found but could not be parsed.");
        }
    };

    const downloadFile = (content: string, filename: string, mimeType: string) => {
        const blob = new Blob([content], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const exportLyrics = async (item: PlaylistItem, format: 'txt' | 'json' | 'srt' | 'lrc' | 'lrc-enhanced' | 'ttml' | 'vtt') => {
        const rawLyrics = item.parsedLyrics || [];
        if (rawLyrics.length === 0) return;

        let content = "";
        const ext = format === 'lrc-enhanced' ? 'lrc' : format;
        const filename = `${item.metadata.title || 'lyrics'}.${ext}`;

        // Get duration if missing
        let duration = item.duration || 0;
        if (duration === 0) {
            try {
                duration = await new Promise<number>((resolve) => {
                    const audio = new Audio(URL.createObjectURL(item.audioFile));
                    audio.onloadedmetadata = () => {
                        resolve(audio.duration);
                        URL.revokeObjectURL(audio.src);
                    };
                    audio.onerror = () => resolve(0);
                });
            } catch (e) {
                console.warn("Could not determine duration for export check", e);
            }
        }

        // --- Pre-process Timestamps (Infer missing end times) ---
        // Create a deep copy to avoid mutating the original playlist item state
        // AND FILTER out whitespace-only words early so they don't break the timestamp chain.
        // This ensures "Word A" connects directly to "Word B", ignoring "Space" in between.
        const processedLyrics = rawLyrics.map(l => ({
            ...l,
            words: l.words ? l.words.filter(w => w.text.trim().length > 0).map(w => ({ ...w })) : undefined
        }));

        for (let i = 0; i < processedLyrics.length; i++) {
            const line = processedLyrics[i];
            const nextLine = processedLyrics[i + 1];

            // Infer Line End Time if missing
            if (line.endTime === undefined) {
                if (nextLine) {
                    line.endTime = nextLine.time;
                } else {
                    // Last line: use audio duration
                    line.endTime = duration > 0 ? duration : line.time + 5;
                }
            }

            // Infer Word End Times if missing
            if (line.words && line.words.length > 0) {
                for (let j = 0; j < line.words.length; j++) {
                    const word = line.words[j];
                    const nextWord = line.words[j + 1];

                    // Check if end time is missing or invalid (<= start time)
                    // We assume that if parsed from simple LRC, word.endTime might be 0 or equal to startTime
                    // For TTML, we force closing gaps for smoother karaoke visual
                    if (format === 'ttml' || word.endTime === undefined || word.endTime <= word.startTime) {
                        if (nextWord) {
                            word.endTime = nextWord.startTime;
                        } else {
                            // Last word uses line end time
                            word.endTime = line.endTime;
                        }
                    }
                }
            }
        }

        if (format === 'txt') {
            content = processedLyrics.map(l => l.text).join("\n");
        } else if (format === 'json') {
            content = JSON.stringify(processedLyrics, null, 2);
        } else if (format === 'srt') {
            // SRT Format: HH:MM:SS,mmm
            const toSrtTime = (sec: number) => {
                const hrs = Math.floor(sec / 3600).toString().padStart(2, '0');
                const mins = Math.floor((sec % 3600) / 60).toString().padStart(2, '0');
                const secs = Math.floor(sec % 60).toString().padStart(2, '0');
                const ms = Math.floor((sec % 1) * 1000).toString().padStart(3, '0');
                return `${hrs}:${mins}:${secs},${ms}`;
            };

            content = processedLyrics.map((l, i) => {
                const start = toSrtTime(l.time);
                // Ensure end is > start
                const endVal = (l.endTime !== undefined && l.endTime > l.time) ? l.endTime : l.time + 2;
                const end = toSrtTime(endVal);
                return `${i + 1}\n${start} --> ${end}\n${l.text}\n`;
            }).join("\n");

        } else if (format === 'lrc') {
            // LRC: Standard export (keeps original blank line logic for compatibility)
            // We use rawLyrics or processedLyrics - processed has better endTime but LRC format is special.
            // We'll stick closely to the original logic for LRC to ensure existing behavior is preserved.
            const lrcLines: string[] = [];

            const formatLrcTime = (sec: number) => {
                const mins = Math.floor(sec / 60).toString().padStart(2, '0');
                const secs = (sec % 60).toFixed(2).padStart(5, '0');
                return `[${mins}:${secs}]`;
            };

            for (let i = 0; i < rawLyrics.length; i++) {
                const current = rawLyrics[i];
                const next = rawLyrics[i + 1];

                lrcLines.push(`${formatLrcTime(current.time)}${current.text.replace(/-\s+/g, '-').replace(/[ \t]+/g, ' ').trim().replace(/\n/g, '\\n')}`);

                const endTime = current.endTime ?? (current.time + 3);
                const blankTime = endTime + 4;
                const isWithinDuration = duration > 0 ? blankTime <= duration : true;

                if (isWithinDuration) {
                    if (next) {
                        if (next.time > blankTime) {
                            lrcLines.push(`${formatLrcTime(blankTime)}`);
                        }
                    } else {
                        lrcLines.push(`${formatLrcTime(blankTime)}`);
                    }
                }
            }

            content = lrcLines.join("\n");
        } else if (format === 'lrc-enhanced') {
            // Enhanced LRC
            const lrcLines: string[] = [];
            const formatLrcTime = (sec: number) => {
                const mins = Math.floor(sec / 60).toString().padStart(2, '0');
                const secs = (sec % 60).toFixed(2).padStart(5, '0');
                return `[${mins}:${secs}]`;
            };
            const formatWordTime = (sec: number) => {
                const mins = Math.floor(sec / 60).toString().padStart(2, '0');
                const secs = (sec % 60).toFixed(2).padStart(5, '0');
                return `<${mins}:${secs}>`;
            };

            for (let i = 0; i < rawLyrics.length; i++) {
                const current = rawLyrics[i];
                const next = rawLyrics[i + 1];

                let lineContent = "";
                if (current.words && current.words.length > 0) {
                    current.words.forEach((w, idx) => {
                        const cleanText = w.text.replace(/[ \t]+/g, ' ').trim().replace(/\n/g, '\\n');
                        lineContent += `${formatWordTime(w.startTime)}${cleanText}`;
                        if (idx < current.words!.length - 1 && !cleanText.endsWith('-')) {
                            lineContent += " ";
                        }
                    });
                } else {
                    lineContent = current.text.replace(/-\s+/g, '-').replace(/[ \t]+/g, ' ').trim().replace(/\n/g, '\\n');
                }

                lrcLines.push(`${formatLrcTime(current.time)}${lineContent}`);

                const endTime = current.endTime ?? (current.time + 3);
                const blankTime = endTime + 4;
                const isWithinDuration = duration > 0 ? blankTime <= duration : true;

                if (isWithinDuration) {
                    if (next) {
                        if (next.time > blankTime) {
                            lrcLines.push(`${formatLrcTime(blankTime)}`);
                        }
                    } else {
                        lrcLines.push(`${formatLrcTime(blankTime)}`);
                    }
                }
            }
            content = lrcLines.join("\n");

        } else if (format === 'ttml') {
            // TTML Format: HH:MM:SS.mmm
            const toTTMLTime = (sec: number) => {
                const hrs = Math.floor(sec / 3600).toString().padStart(2, '0');
                const mins = Math.floor((sec % 3600) / 60).toString().padStart(2, '0');
                const secs = Math.floor(sec % 60).toString().padStart(2, '0');
                const ms = Math.floor((sec % 1) * 1000).toString().padStart(3, '0');
                return `${hrs}:${mins}:${secs}.${ms}`;
            };

            content = `<?xml version="1.0" encoding="UTF-8"?>\n<tt xml:lang="en" xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling">\n  <body>\n    <div>`;

            processedLyrics.forEach(l => {
                const begin = toTTMLTime(l.time);
                // Pre-processing ensures line.endTime is set to nextLine.startTime or duration
                const endVal = (l.endTime !== undefined && l.endTime > l.time) ? l.endTime : l.time + 3;
                const end = toTTMLTime(endVal);

                content += `\n      <p begin="${begin}" end="${end}">`;

                if (l.words && l.words.length > 0) {
                    l.words.forEach((w) => {
                        if (!w.text.trim()) return;

                        const wBegin = toTTMLTime(w.startTime);
                        // Pre-processing ensures word.endTime is set to nextWord.startTime or line.endTime
                        let wEndVal = w.endTime;
                        if (wEndVal === undefined || wEndVal <= w.startTime) {
                            wEndVal = w.startTime + 0.5; // Last resort fallback
                        }
                        const wEnd = toTTMLTime(wEndVal);

                        let cleanText = w.text.replace(/[ \t]+/g, ' ').trim();
                        if (!cleanText.endsWith('-')) {
                            cleanText += ' ';
                        }

                        content += `\n        <span begin="${wBegin}" end="${wEnd}">${cleanText}</span>`;
                    });
                } else {
                    content += `\n        <span begin="${begin}" end="${end}">${l.text.replace(/-\s+/g, '-').replace(/[ \t]+/g, ' ').trim()}</span>`;
                }
                content += `\n      </p>`;
            });
            content += `\n    </div>\n  </body>\n</tt>`;
        } else if (format === 'vtt') {
            // WebVTT Format
            const toVTTTime = (sec: number) => {
                const hrs = Math.floor(sec / 3600).toString().padStart(2, '0');
                const mins = Math.floor((sec % 3600) / 60).toString().padStart(2, '0');
                const secs = Math.floor(sec % 60).toString().padStart(2, '0');
                const ms = Math.floor((sec % 1) * 1000).toString().padStart(3, '0');
                return `${hrs}:${mins}:${secs}.${ms}`;
            };

            content = "WEBVTT\n\n";

            processedLyrics.forEach((l) => {
                const start = toVTTTime(l.time);
                // SRT-style fallback for end time: if missing or invalid, use start + 2s (or based on duration from pre-processing)
                const endVal = (l.endTime !== undefined && l.endTime > l.time) ? l.endTime : l.time + 2;
                const end = toVTTTime(endVal);

                let lineText = l.text.trim();

                // If word-level data exists (Enhanced LRC), generate karaoke-style VTT tags
                if (l.words && l.words.length > 0) {
                    const wordLine = l.words.map(w => {
                        const wStart = toVTTTime(w.startTime);
                        return `<${wStart}>${w.text.trim()}`;
                    }).join(' ');

                    if (wordLine.length > 0) {
                        lineText = wordLine;
                    }
                }

                content += `${start} --> ${end}\n${lineText}\n\n`;
            });
        }

        downloadFile(content, filename, 'application/octet-stream');
    };

    const exportAudioWav = async (item: PlaylistItem) => {
        if (!item.audioFile || exportingWavIds.has(item.id)) return;

        const baseName = (item.metadata.title || item.audioFile.name.replace(/\.[^/.]+$/, '') || 'audio')
            .replace(/[\\/:*?"<>|]/g, '_')
            .trim() || 'audio';
        const filename = `${baseName}.wav`;

        const triggerDownload = (blob: Blob) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        };

        const isAlreadyWav =
            item.audioFile.type === 'audio/wav' ||
            item.audioFile.type === 'audio/x-wav' ||
            /\.wav$/i.test(item.audioFile.name);
        if (isAlreadyWav) {
            triggerDownload(item.audioFile);
            toast.success(`Exported ${filename}`);
            return;
        }

        setExportingWavIds(prev => new Set(prev).add(item.id));
        let audioCtx: AudioContext | null = null;
        try {
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            audioCtx = new AudioCtx();
            const arrayBuffer = await item.audioFile.arrayBuffer();
            const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
            const wavBuffer = audioBufferToWav(audioBuffer);
            const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
            triggerDownload(wavBlob);
            toast.success(`Exported ${filename}`);
        } catch (err: any) {
            console.error('Failed to export audio as WAV:', err);
            toast.error(`Failed to export WAV: ${err?.message || 'Unsupported audio format'}`);
        } finally {
            if (audioCtx) {
                audioCtx.close().catch(() => {});
            }
            setExportingWavIds(prev => {
                const next = new Set(prev);
                next.delete(item.id);
                return next;
            });
        }
    };

    const exportPlaylist = async () => {
        if (playlist.length === 0) return;

        // Show some loading indication if needed, though for small playlists it's fast.
        // We'll iterate and load duration if missing.

        const getDuration = async (file: File): Promise<number> => {
            return new Promise((resolve) => {
                const audio = new Audio(URL.createObjectURL(file));
                audio.onloadedmetadata = () => {
                    resolve(audio.duration);
                    URL.revokeObjectURL(audio.src);
                };
                audio.onerror = () => {
                    resolve(0);
                    URL.revokeObjectURL(audio.src);
                };
            });
        };

        let content = "#EXTM3U\n";

        for (const item of playlist) {
            let duration = item.duration || 0;
            if (duration === 0) {
                try {
                    duration = await getDuration(item.audioFile);
                } catch (e) {
                    console.error("Failed to get duration for export", e);
                }
            }

            const durationSec = Math.round(duration);
            const artist = (item.metadata.artist || 'Unknown Artist').replace(/[\r\n]/g, '');
            const title = (item.metadata.title || 'Unknown Title').replace(/[\r\n]/g, '');

            content += `#EXTINF:${durationSec},${artist} - ${title}\n`;
            // @ts-ignore
            const path = item.audioFile.webkitRelativePath || item.audioFile.name;
            content += `${path}\n`;
        }

        downloadFile(content, "playlist.m3u8", "application/octet-stream");
    };

    const handleClearLyrics = async (item: PlaylistItem) => {
        if (await confirm("Are you sure you want to clear the lyric timeline?", "Clear Lyrics")) {
            setPlaylist(prev => prev.map(p =>
                p.id === item.id ? {
                    ...p,
                    parsedLyrics: [],
                    lyricFile: undefined
                } : p
            ));
        }
    };

    const handleReloadEmbeddedLyrics = async (item: PlaylistItem) => {
        if (!item.audioFile) return;

        // Helper to apply found lyrics text to this playlist item
        const applyLyrics = (lyricsText: string) => {
            let parsed = parseLRC(lyricsText);
            if (parsed.length === 0 && lyricsText.trim()) {
                const lines = lyricsText.split('\n').map((l: string) => l.trim());
                const filteredLines: string[] = [];
                for (let i = 0; i < lines.length; i++) {
                    if (lines[i] === '') {
                        if (filteredLines.length > 0 && filteredLines[filteredLines.length - 1] !== '') {
                            filteredLines.push('');
                        }
                    } else {
                        filteredLines.push(lines[i]);
                    }
                }
                if (filteredLines.length > 0 && filteredLines[filteredLines.length - 1] === '') {
                    filteredLines.pop();
                }
                parsed = filteredLines.map((l: string) => ({ time: 0, text: l }));
            }

            if (parsed.length > 0) {
                setPlaylist(prev => prev.map(p =>
                    p.id === item.id ? {
                        ...p,
                        parsedLyrics: parsed,
                        lyricFile: new File([lyricsText], `embedded.lrc`, { type: 'text/plain' })
                    } : p
                ));
            } else {
                alert("No embedded lyrics found in this audio file.");
            }
        };

        // Helper: use custom binary extractor for formats jsmediatags can't handle
        const tryCustomExtractor = () => {
            extractEmbeddedLyrics(item.audioFile).then(result => {
                if (result.lyrics) {
                    applyLyrics(result.lyrics);
                } else {
                    alert("No embedded lyrics found in this audio file.");
                }
            }).catch(() => {
                alert("No embedded lyrics found or could not read tags.");
            });
        };

        // @ts-ignore
        import('jsmediatags/dist/jsmediatags.min.js').then((jsmediatags) => {
            jsmediatags.read(item.audioFile, {
                onSuccess: (tag: any) => {
                    const lyricsTag = tag.tags.lyrics || tag.tags.LYRICS || tag.tags.USLT || tag.tags.SYLT || tag.tags.unsyncedlyrics || tag.tags.SYNCEDLYRICS || tag.tags['©lyr'];
                    let embeddedLyrics: string | undefined;

                    if (lyricsTag) {
                        if (typeof lyricsTag === 'string') {
                            embeddedLyrics = lyricsTag;
                        } else if (Array.isArray(lyricsTag)) {
                            embeddedLyrics = lyricsTag.join('\n');
                        } else {
                            embeddedLyrics = lyricsTag.lyrics || lyricsTag.data || lyricsTag.text || undefined;
                        }
                    }

                    if (embeddedLyrics) {
                        applyLyrics(embeddedLyrics);
                    } else {
                        // jsmediatags succeeded but found no lyrics (e.g. FLAC skips LYRICS field)
                        tryCustomExtractor();
                    }
                },
                onError: () => {
                    // jsmediatags has no reader for OGG, OPUS, WAV, etc.
                    tryCustomExtractor();
                }
            });
        }).catch(() => {
            tryCustomExtractor();
        });
    };

    const handleManualLyricUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !manualLyricTargetId) return;

        try {
            const text = await file.text();
            const parsed = parseLyricFileContent(text, file.name);

            if (parsed.length > 0) {
                setPlaylist(prev => prev.map(p =>
                    p.id === manualLyricTargetId ? {
                        ...p,
                        lyricFile: file,
                        parsedLyrics: parsed
                    } : p
                ));
            } else {
                alert("Could not parse lyrics from the selected file.");
            }
        } catch (err) {
            console.error("Failed to load lyrics", err);
            alert("Failed to load lyrics file.");
        }

        // Reset
        setManualLyricTargetId(null);
        e.target.value = '';
    };

    return (
        <div
            className={`w-full max-w-full h-64 flex flex-col bg-zinc-900/95 backdrop-blur-md border-t border-white/10 z-20 shadow-xl overflow-hidden outline-none relative transition-colors ${isDragging ? 'bg-zinc-800 border-orange-500' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            {isDragging && (
                <div className="absolute inset-0 z-50 flex items-center justify-center bg-zinc-900/90 backdrop-blur-sm pointer-events-none">
                    <div className="flex flex-col items-center gap-4 text-orange-500 animate-pulse">
                        <Upload size={48} />
                        <h3 className="text-xl font-bold">Drop Audio & Lyrics Here</h3>
                        <p className="text-sm text-zinc-400">Supported formats: MP3, WAV, FLAC, Video (MP4/WebM), LRC, eLRC, SRT, VTT, TTML, AppleJSON, LyricsFile, SRV1-3, ASS, SUB, SMI, TXT</p>
                    </div>
                </div>
            )}
            <input
                type="file"
                name="manual-lyric-upload"
                id="manual-lyric-upload"
                ref={lyricFileInputRef}
                className="hidden"
                accept={LYRIC_FILE_ACCEPT}
                onChange={handleManualLyricUpload}
            />
            {/* Header */}
            <div className="p-2 border-b border-white/10 flex items-center justify-between bg-zinc-900 z-30 shrink-0 h-12">
                <div className="flex items-center gap-4 flex-1 min-w-0 overflow-x-auto no-scrollbar pr-4">
                    <h2 className="text-sm font-bold flex items-center gap-2 text-zinc-300 whitespace-nowrap">
                        <ListMusic size={16} className="text-orange-400" />
                        Playlist
                    </h2>
                    <div className="w-px h-4 bg-zinc-700"></div>
                    <div className="flex bg-orange-600 rounded overflow-hidden">
                        <label className="flex items-center gap-2 px-3 py-1 hover:bg-orange-500 cursor-pointer transition-colors text-white text-xs font-medium whitespace-nowrap border-r border-orange-700">
                            <Plus size={14} /> Add Files
                            <input type="file" name="add-files" id="add-files" className="hidden" accept={`${AUDIO_VIDEO_ACCEPT},${LYRIC_FILE_ACCEPT}`} multiple onChange={handleFileUpload} />
                        </label>
                        <label className="flex items-center gap-2 px-2 py-1 hover:bg-orange-500 cursor-pointer transition-colors text-white text-xs whitespace-nowrap" title="Add Folder">
                            <Folder size={14} />
                            <input type="file" name="add-folder" id="add-folder" className="hidden" multiple {...({ webkitdirectory: "" } as any)} onChange={handleFileUpload} />
                        </label>
                    </div>
                    <div className="w-px h-4 bg-zinc-700"></div>
                    {/* Sort Icons */}
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => handleSort('filename')}
                            className={`p-1 rounded transition-colors ${sortConfig.key === 'filename' ? 'bg-zinc-700 text-white' : 'hover:bg-zinc-700 text-zinc-400 hover:text-white'}`}
                            title={`Sort by Filename ${sortConfig.key === 'filename' ? (sortConfig.direction === 'asc' ? '(A-Z)' : '(Z-A)') : ''}`}
                        >
                            <FileText size={14} className={sortConfig.key === 'filename' && sortConfig.direction === 'desc' ? 'rotate-180 transition-transform' : 'transition-transform'} />
                        </button>
                        <button
                            onClick={() => handleSort('artist')}
                            className={`p-1 rounded transition-colors ${sortConfig.key === 'artist' ? 'bg-zinc-700 text-white' : 'hover:bg-zinc-700 text-zinc-400 hover:text-white'}`}
                            title={`Sort by Artist ${sortConfig.key === 'artist' ? (sortConfig.direction === 'asc' ? '(A-Z)' : '(Z-A)') : ''}`}
                        >
                            <User size={14} className={sortConfig.key === 'artist' && sortConfig.direction === 'desc' ? 'rotate-180 transition-transform' : 'transition-transform'} />
                        </button>
                        <button
                            onClick={() => handleSort('title')}
                            className={`p-1 rounded transition-colors ${sortConfig.key === 'title' ? 'bg-zinc-700 text-white' : 'hover:bg-zinc-700 text-zinc-400 hover:text-white'}`}
                            title={`Sort by Title ${sortConfig.key === 'title' ? (sortConfig.direction === 'asc' ? '(A-Z)' : '(Z-A)') : ''}`}
                        >
                            <Music size={14} className={sortConfig.key === 'title' && sortConfig.direction === 'desc' ? 'rotate-180 transition-transform' : 'transition-transform'} />
                        </button>
                        <button
                            onClick={() => handleSort('album')}
                            className={`p-1 rounded transition-colors ${sortConfig.key === 'album' ? 'bg-zinc-700 text-white' : 'hover:bg-zinc-700 text-zinc-400 hover:text-white'}`}
                            title={`Sort by Album ${sortConfig.key === 'album' ? (sortConfig.direction === 'asc' ? '(A-Z)' : '(Z-A)') : ''}`}
                        >
                            <Disc size={14} className={sortConfig.key === 'album' && sortConfig.direction === 'desc' ? 'rotate-180 transition-transform' : 'transition-transform'} />
                        </button>
                        <button
                            onClick={() => handleSort('random')}
                            className={`p-1 rounded transition-colors ${sortConfig.key === 'random' ? 'bg-zinc-700 text-white' : 'hover:bg-zinc-700 text-zinc-400 hover:text-white'}`}
                            title="Shuffle"
                        >
                            <Shuffle size={14} />
                        </button>
                    </div>
                </div>

                <div className="flex gap-2 shrink-0 items-center">
                    {/* API Key Form (kept for Gemini & optional Cohere / speech.cpp / audio.cpp keys) */}
                    {transcribeCfg.provider !== 'whisperx' && (
                        <div className="flex items-center gap-1 bg-zinc-800/50 rounded px-1">
                            <button
                                onClick={() => setShowApiKeyInput(!showApiKeyInput)}
                                className={`p-1 rounded transition-colors ${showApiKeyInput ? 'text-orange-400' : 'text-zinc-500 hover:text-zinc-300'}`}
                                title={
                                    transcribeCfg.provider === 'cohere'
                                        ? 'Cohere X-API-Key (optional)'
                                        : transcribeCfg.provider === 'speechcpp'
                                            ? 'speech.cpp Bearer API Key (optional)'
                                            : transcribeCfg.provider === 'audiocpp'
                                                ? 'audio.cpp Bearer API Key (optional)'
                                                : 'Gemini API Key'
                                }
                            >
                                <Key size={14} />
                            </button>
                            {showApiKeyInput && (
                                <input
                                    type="password"
                                    name="api-key"
                                    aria-label={
                                        transcribeCfg.provider === 'cohere'
                                            ? 'Cohere API Key'
                                            : transcribeCfg.provider === 'speechcpp'
                                                ? 'speech.cpp API Key'
                                                : transcribeCfg.provider === 'audiocpp'
                                                    ? 'audio.cpp API Key'
                                                    : 'Gemini API Key'
                                    }
                                    title="Kept in memory only (not saved to localStorage)"
                                    value={
                                        transcribeCfg.provider === 'cohere'
                                            ? transcribeCfg.cohere.apiKey
                                            : transcribeCfg.provider === 'speechcpp'
                                                ? transcribeCfg.speechcpp.apiKey
                                                : transcribeCfg.provider === 'audiocpp'
                                                    ? transcribeCfg.audiocpp.apiKey
                                                    : transcribeCfg.gemini.apiKey
                                    }
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        if (transcribeCfg.provider === 'cohere') {
                                            updateTranscribeCfg(prev => ({ ...prev, cohere: { ...prev.cohere, apiKey: val } }));
                                        } else if (transcribeCfg.provider === 'speechcpp') {
                                            updateTranscribeCfg(prev => ({ ...prev, speechcpp: { ...prev.speechcpp, apiKey: val } }));
                                        } else if (transcribeCfg.provider === 'audiocpp') {
                                            updateTranscribeCfg(prev => ({ ...prev, audiocpp: { ...prev.audiocpp, apiKey: val } }));
                                        } else {
                                            updateTranscribeCfg(prev => ({ ...prev, gemini: { ...prev.gemini, apiKey: val } }));
                                        }
                                    }}
                                    placeholder={
                                        transcribeCfg.provider === 'cohere'
                                            ? 'X-API-Key (opt)'
                                            : transcribeCfg.provider === 'speechcpp' || transcribeCfg.provider === 'audiocpp'
                                                ? 'Bearer (opt)'
                                                : 'Paste API Key'
                                    }
                                    className="bg-transparent border-none outline-none text-xs text-zinc-200 w-32 placeholder:text-zinc-600"
                                    autoFocus
                                    autoComplete="off"
                                    spellCheck={false}
                                />
                            )}
                        </div>
                    )}

                    {/* Provider Dropdown */}
                    <div className="relative group">
                        <select
                            value={transcribeCfg.provider}
                            onChange={(e) =>
                                updateTranscribeCfg(prev => ({
                                    ...prev,
                                    provider: e.target.value as TranscriptionProvider,
                                }))
                            }
                            className="bg-zinc-800 text-[10px] text-orange-300 font-medium border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700"
                            title="Select Transcription Provider"
                            name="transcribe-provider"
                            id="transcribe-provider"
                            aria-label="Transcription Provider"
                        >
                            <option value="gemini">Gemini</option>
                            <option value="cohere">Cohere 2</option>
                            <option value="whisperx">WhisperX</option>
                            <option value="speechcpp">speech.cpp</option>
                            <option value="audiocpp">audio.cpp</option>
                        </select>
                    </div>

                    {/* Model Dropdown (provider-specific supported models) */}
                    <div className="relative group">
                        {transcribeCfg.provider === 'gemini' && (
                            <select
                                value={transcribeCfg.gemini.model}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        gemini: { ...prev.gemini, model: e.target.value },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[140px]"
                                title="Select Gemini Model"
                                name="gemini-model"
                                id="gemini-model"
                                aria-label="Gemini Model"
                            >
                                {geminiModelOptions.map(m => (
                                    <option key={m.value} value={m.value}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        )}
                        {transcribeCfg.provider === 'cohere' && (
                            <select
                                value={transcribeCfg.cohere.model}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        cohere: { ...prev.cohere, model: e.target.value },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[140px]"
                                title="Select Cohere Transcribe 2 Model"
                                name="cohere-model"
                                id="cohere-model"
                                aria-label="Cohere Model"
                            >
                                {COHERE_MODELS.map(m => (
                                    <option key={m.value} value={m.value}>
                                        {m.value.split('/').pop()}
                                    </option>
                                ))}
                            </select>
                        )}
                        {transcribeCfg.provider === 'whisperx' && (
                            <select
                                value={transcribeCfg.whisperx.model}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        whisperx: { ...prev.whisperx, model: e.target.value },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[120px]"
                                title="Select WhisperX Model"
                                name="whisperx-model"
                                id="whisperx-model"
                                aria-label="WhisperX Model"
                            >
                                {whisperxModelOptions.map(m => (
                                    <option key={m.value} value={m.value}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        )}
                        {transcribeCfg.provider === 'speechcpp' && (
                            <select
                                value={transcribeCfg.speechcpp.model}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        speechcpp: { ...prev.speechcpp, model: e.target.value },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[140px]"
                                title="Select speech.cpp Recognition Model"
                                name="speechcpp-model"
                                id="speechcpp-model"
                                aria-label="speech.cpp Model"
                            >
                                {speechCppModelOptions.map(m => (
                                    <option key={m.value || '__auto__'} value={m.value}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        )}
                        {transcribeCfg.provider === 'audiocpp' && (
                            <select
                                value={transcribeCfg.audiocpp.model}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        audiocpp: { ...prev.audiocpp, model: e.target.value },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[140px]"
                                title="Select audio.cpp Model"
                                name="audiocpp-model"
                                id="audiocpp-model"
                                aria-label="audio.cpp Model"
                            >
                                {audioCppModelOptions.map(m => (
                                    <option key={m.value || '__auto__'} value={m.value}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {/* Mode Dropdown */}
                    <div className="relative group">
                        {transcribeCfg.provider === 'gemini' && (
                            <select
                                value={transcribeCfg.gemini.granularity}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        gemini: { ...prev.gemini, granularity: e.target.value as 'word' | 'line' },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 w-[60px]"
                                title="Transcription Mode (Line or Word Level)"
                                name="transcription-mode"
                                id="transcription-mode"
                                aria-label="Transcription Mode"
                            >
                                <option value="line">Line</option>
                                <option value="word">Word</option>
                            </select>
                        )}
                        {transcribeCfg.provider === 'cohere' && (
                            <select
                                value={transcribeCfg.cohere.mode}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        cohere: { ...prev.cohere, mode: e.target.value as 'transcribe' | 'align' },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 w-[76px]"
                                title="Cohere Mode (Transcribe or Forced Align)"
                                name="cohere-mode"
                                id="cohere-mode"
                                aria-label="Cohere Mode"
                            >
                                <option value="transcribe">Transcribe</option>
                                <option value="align">Align</option>
                            </select>
                        )}
                        {transcribeCfg.provider === 'whisperx' && (
                            <select
                                value={transcribeCfg.whisperx.task}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        whisperx: { ...prev.whisperx, task: e.target.value as 'transcribe' | 'translate' },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 w-[76px]"
                                title="WhisperX Task (Transcribe or Translate)"
                                name="whisperx-task"
                                id="whisperx-task"
                                aria-label="WhisperX Task"
                            >
                                <option value="transcribe">Transcribe</option>
                                <option value="translate">Translate</option>
                            </select>
                        )}
                        {transcribeCfg.provider === 'speechcpp' && (
                            <select
                                value={transcribeCfg.speechcpp.vadMode}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        speechcpp: { ...prev.speechcpp, vadMode: e.target.value as SpeechCppVadMode },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 w-[82px]"
                                title="speech.cpp VAD Chunking Mode"
                                name="speechcpp-vad"
                                id="speechcpp-vad"
                                aria-label="speech.cpp VAD Mode"
                            >
                                <option value="auto_detect">Auto VAD</option>
                                <option value="auto">server_vad</option>
                                <option value="server_vad">Custom VAD</option>
                                <option value="off">VAD Off</option>
                            </select>
                        )}
                        {transcribeCfg.provider === 'audiocpp' && (
                            <select
                                value={transcribeCfg.audiocpp.mode}
                                onChange={(e) =>
                                    updateTranscribeCfg(prev => ({
                                        ...prev,
                                        audiocpp: { ...prev.audiocpp, mode: e.target.value as AudioCppMode },
                                    }))
                                }
                                className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 w-[76px]"
                                title="audio.cpp Mode (Transcribe or Forced Align)"
                                name="audiocpp-mode"
                                id="audiocpp-mode"
                                aria-label="audio.cpp Mode"
                            >
                                <option value="transcribe">Transcribe</option>
                                <option value="align">Align</option>
                            </select>
                        )}
                    </div>

                    {/* Language Dropdown (Local Providers) */}
                    {transcribeCfg.provider !== 'gemini' && (
                        <div className="relative group">
                            {transcribeCfg.provider === 'cohere' && (
                                <select
                                    value={transcribeCfg.cohere.language}
                                    onChange={(e) =>
                                        updateTranscribeCfg(prev => ({
                                            ...prev,
                                            cohere: { ...prev.cohere, language: e.target.value },
                                        }))
                                    }
                                    className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[105px]"
                                    title="Cohere Transcription Language"
                                    name="cohere-language"
                                    id="cohere-language"
                                    aria-label="Cohere Language"
                                >
                                    {COHERE_LANGUAGES.map(l => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                            )}
                            {transcribeCfg.provider === 'whisperx' && (
                                <select
                                    value={transcribeCfg.whisperx.language}
                                    onChange={(e) =>
                                        updateTranscribeCfg(prev => ({
                                            ...prev,
                                            whisperx: { ...prev.whisperx, language: e.target.value },
                                        }))
                                    }
                                    className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[105px]"
                                    title="WhisperX Transcription Language"
                                    name="whisperx-language"
                                    id="whisperx-language"
                                    aria-label="WhisperX Language"
                                >
                                    {WHISPERX_LANGUAGES.map(l => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                            )}
                            {transcribeCfg.provider === 'speechcpp' && (
                                <select
                                    value={transcribeCfg.speechcpp.language}
                                    onChange={(e) =>
                                        updateTranscribeCfg(prev => ({
                                            ...prev,
                                            speechcpp: { ...prev.speechcpp, language: e.target.value },
                                        }))
                                    }
                                    className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[105px]"
                                    title="speech.cpp Transcription Language"
                                    name="speechcpp-language"
                                    id="speechcpp-language"
                                    aria-label="speech.cpp Language"
                                >
                                    {SPEECHCPP_LANGUAGES.map(l => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                            )}
                            {transcribeCfg.provider === 'audiocpp' && (
                                <select
                                    value={transcribeCfg.audiocpp.language}
                                    onChange={(e) =>
                                        updateTranscribeCfg(prev => ({
                                            ...prev,
                                            audiocpp: { ...prev.audiocpp, language: e.target.value },
                                        }))
                                    }
                                    className="bg-zinc-800 text-[10px] text-zinc-300 border border-zinc-700 rounded px-1 py-1 focus:outline-none focus:border-orange-500 cursor-pointer hover:bg-zinc-700 max-w-[105px]"
                                    title="audio.cpp Language (required for Forced Align)"
                                    name="audiocpp-language"
                                    id="audiocpp-language"
                                    aria-label="audio.cpp Language"
                                >
                                    {AUDIOCPP_LANGUAGES.map(l => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}

                    {/* API Status Check Button */}
                    <button
                        type="button"
                        onClick={() => void checkApiStatus()}
                        disabled={checkingApi}
                        className={`flex items-center justify-center gap-1.5 w-[26px] sm:w-[68px] px-0 sm:px-1.5 py-1 rounded border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 h-[24px] ${
                            apiHealth?.status === 'ok'
                                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                                : apiHealth?.status === 'err'
                                    ? 'bg-red-500/10 border-red-500/40 text-red-300 hover:bg-red-500/20'
                                    : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-white hover:bg-zinc-700'
                        }`}
                        title={
                            apiHealth
                                ? `${apiHealth.detail} (click to re-check ${getProviderShortLabel(transcribeCfg.provider)} status)`
                                : `Check ${getProviderShortLabel(transcribeCfg.provider)} API status (online/offline)`
                        }
                        aria-label="Check Transcription API Status"
                    >
                        <span className="w-[10px] h-[10px] flex items-center justify-center shrink-0">
                            {checkingApi ? (
                                <RefreshCw size={10} className="animate-spin text-amber-400" />
                            ) : (
                                <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                        apiHealth?.status === 'ok'
                                            ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                                            : apiHealth?.status === 'err'
                                                ? 'bg-red-400'
                                                : 'bg-zinc-500'
                                    }`}
                                />
                            )}
                        </span>
                        <span className="hidden sm:inline">
                            {checkingApi ? '...' : apiHealth?.status === 'ok' ? 'Online' : apiHealth?.status === 'err' ? 'Offline' : 'Status'}
                        </span>
                    </button>

                    <button
                        onClick={exportPlaylist}
                        className="p-1 hover:bg-zinc-700 text-zinc-500 hover:text-white rounded transition-colors"
                        title="Export Playlist (.m3u8)"
                    >
                        <FileDown size={14} />
                    </button>
                    <button
                        onClick={async () => {
                            if (playlist.length > 0 && await confirm("Clear entire playlist?", "Clear Playlist")) {
                                onClearPlaylist();
                                setPlaylist([]);
                            }
                        }}
                        className="p-1 hover:bg-red-900/50 text-zinc-500 hover:text-red-200 rounded transition-colors"
                        title="Clear Playlist"
                    >
                        <Trash2 size={14} />
                    </button>

                    <div className="w-px h-4 bg-zinc-700 mx-1 self-center"></div>
                    <button
                        onClick={onClose}
                        className="p-1 hover:bg-zinc-700 text-zinc-400 hover:text-white rounded transition-colors"
                        title="Close Playlist"
                    >
                        <X size={14} />
                    </button>
                </div>
            </div>

            {/* List Container */}
            <div ref={containerRef} tabIndex={0} onMouseEnter={() => containerRef.current?.focus()} className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar bg-zinc-950 p-1 space-y-1 focus:outline-none">
                {playlist.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-500 text-xs">
                        <ListMusic size={32} className="mb-2 opacity-50" />
                        <p>Playlist is empty</p>
                        <p className="opacity-50">Add audio files (matches .lrc/.srt/.ttml by name)</p>
                    </div>
                ) : (
                    playlist.map((item, idx) => {
                        const isCurrent = idx === currentTrackIndex;
                        const isSelected = idx === selectedIndex;
                        const lyrics = item.parsedLyrics || [];

                        // Detect if lyrics are unsynced (all timestamps are 0)
                        const isUnsynced = lyrics.length > 0 && lyrics.every(l => l.time === 0 && (l.endTime === undefined || l.endTime === 0));

                        // Determine active lyric indices if this is the current track
                        // Supports multiple overlapping active lines simultaneously
                        const activeLyricSet = (isCurrent && !isUnsynced)
                            ? new Set(findActiveLyricIndices(lyrics, currentTime, 'always-show'))
                            : new Set<number>();
                        const latestActiveIdx = (isCurrent && !isUnsynced)
                            ? findActiveLyricIndex(lyrics, currentTime, 'always-show')
                            : -1;

                        return (
                            <div
                                key={item.id}
                                draggable
                                onDragStart={(e) => handleItemDragStart(e, idx)}
                                onDragEnd={handleDragEnd}
                                onDragOver={(e) => handleItemDragOver(e, idx)}
                                onDrop={(e) => handleItemDrop(e, idx)}
                                onClick={() => setSelectedIndex(idx)}
                                className={`group relative flex gap-2 p-1.5 rounded-md border transition-all cursor-pointer
                            ${isCurrent ? 'bg-zinc-800 border-orange-500/50 shadow-lg' : 'bg-zinc-900/50 border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700'}
                            ${isSelected ? 'ring-2 ring-blue-500/70 ring-offset-1 ring-offset-zinc-950' : ''}
                            ${draggedItemIndex === idx ? 'opacity-50 border-dashed border-zinc-500' : ''}
                            ${dragOverIndex === idx && dragPosition === 'before' ? 'border-t-2 border-t-orange-500' : ''}
                            ${dragOverIndex === idx && dragPosition === 'after' ? 'border-b-2 border-b-orange-500' : ''}
                        `}
                            >
                                <div className="flex items-center justify-center px-1 cursor-grab active:cursor-grabbing text-zinc-600 hover:text-zinc-400 self-stretch" onMouseDown={(e) => e.stopPropagation()}>
                                    <GripVertical size={12} />
                                </div>
                                {/* Left Column: Play Button + Info */}
                                <div className="flex flex-col gap-1 shrink-0 w-48">
                                    {/* Audio Row */}
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (isCurrent) {
                                                    onTogglePlay();
                                                } else {
                                                    onPlayTrack(idx);
                                                }
                                            }}
                                            className={`p-1.5 rounded-full transition-colors flex-shrink-0
                                        ${isCurrent ? 'bg-orange-500 text-white' : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-white'}
                                    `}
                                        >
                                            {isCurrent ? (
                                                isPlaying ? <Pause size={14} /> : <Play size={14} />
                                            ) : (
                                                <Play size={14} />
                                            )}
                                        </button>

                                        <div className="flex-1 min-w-0">
                                            <div
                                                dir="auto"
                                                className={`text-xs font-medium truncate ${isCurrent ? 'text-orange-100' : 'text-zinc-300'}`}
                                                title={item.audioFile.name}
                                            >
                                                {item.metadata.title}
                                            </div>
                                            <div
                                                dir="auto"
                                                className="text-[9px] text-zinc-500 truncate"
                                                title={item.metadata.artist}
                                            >
                                                {item.metadata.artist}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Info Row: Size + Lyric File */}
                                    <div className="ml-8 flex items-center gap-2">
                                        <span className="text-[8px] text-zinc-600">
                                            {(item.audioFile.size / 1024 / 1024).toFixed(1)}MB
                                        </span>
                                        {item.lyricFile ? (
                                            <div
                                                className={`flex items-center gap-0.5 text-[8px] px-1 rounded ${item.lyricFile.name === 'embedded.lrc' ? 'bg-zinc-600/50 text-zinc-300' : 'bg-[#202022] text-zinc-200 border border-zinc-700/30'}`}
                                                title={item.lyricFile.name === 'embedded.lrc' ? 'Metadata Lyrics' : item.lyricFile.name}
                                            >
                                                <FileText size={7} />
                                                <span className="truncate max-w-[80px]">
                                                    {item.lyricFile.name === 'embedded.lrc' ? 'Embedded' : item.lyricFile.name}
                                                </span>
                                            </div>
                                        ) : (
                                            <span className="text-[8px] text-zinc-700 italic">No Lyrics</span>
                                        )}
                                    </div>
                                </div>

                                {/* Right Column: Lyric Timeline */}
                                <div
                                    className="lyric-timeline-scroll flex-1 min-w-0 h-12 bg-zinc-950/50 rounded border border-zinc-800/50 overflow-x-auto overflow-y-hidden custom-scrollbar"
                                >
                                    {lyrics.length > 0 ? (
                                        <div className="relative h-full min-w-max flex items-center px-1">
                                            {lyrics.map((line, lIdx) => {
                                                const isActive = activeLyricSet.has(lIdx);
                                                const isScrollAnchor = lIdx === latestActiveIdx;
                                                return (
                                                    <div
                                                        key={lIdx}
                                                        id={isScrollAnchor ? `lyric-active-${idx}` : undefined}
                                                        className={`flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[9px] transition-colors whitespace-nowrap cursor-pointer
                                                        ${isActive
                                                                ? 'bg-orange-600 text-white border border-orange-400 shadow-[0_0_10px_rgba(234,88,12,0.3)]'
                                                                : 'bg-zinc-800/50 hover:bg-blue-900/50 border border-zinc-700/30 hover:border-blue-500/50 text-zinc-400'}
                                                    `}
                                                        title={`${formatLrcTimeDisplay(line.time)} - ${line.text}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            // If this track is not the current one, play it first
                                                            if (idx !== currentTrackIndex) {
                                                                onPlayTrack(idx);
                                                                // Delay seek slightly to allow audio to load
                                                                setTimeout(() => onSeek(line.time), 150);
                                                            } else {
                                                                onSeek(line.time);
                                                            }
                                                        }}
                                                    >
                                                        {!isUnsynced && (
                                                            <span className={`font-mono text-[8px] ${isActive ? 'text-orange-200' : 'text-zinc-500'}`}>{formatLrcTimeDisplay(line.time)}</span>
                                                        )}
                                                        <span dir="auto" className={`truncate max-w-[120px] ${isActive ? 'text-white font-medium' : 'text-zinc-400'}`}>{line.text || '♪'}</span>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    ) : (
                                        <div className="h-full flex items-center justify-center text-zinc-700 text-[9px] italic">
                                            No lyric timeline
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0 px-1">
                                    {lyrics.length === 0 && (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleReloadEmbeddedLyrics(item); }}
                                            className="p-1.5 rounded bg-zinc-800/50 border border-zinc-700/50 text-zinc-400 hover:bg-zinc-700/50 transition-colors"
                                            title="Reload Embedded Lyrics"
                                        >
                                            <RotateCcw size={14} />
                                        </button>
                                    )}
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setManualLyricTargetId(item.id);
                                            if (lyricFileInputRef.current) lyricFileInputRef.current.value = '';
                                            lyricFileInputRef.current?.click();
                                        }}
                                        className="p-1.5 rounded bg-blue-900/30 border border-blue-500/30 text-blue-400 hover:bg-blue-800/50 transition-colors"
                                        title="Load Lyrics Manually (LRC, SRT, TTML, Raw JSON, etc.)"
                                    >
                                        <Upload size={14} />
                                    </button>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setRawJsonTargetId(item.id);
                                            setRawJsonError('');
                                            setRawJsonKeepSegments(
                                                transcribeCfg.provider === 'speechcpp'
                                                    ? transcribeCfg.speechcpp.keepSegments
                                                    : transcribeCfg.provider === 'audiocpp'
                                                        ? transcribeCfg.audiocpp.keepSegments
                                                        : transcribeCfg.whisperx.keepSegments
                                            );
                                        }}
                                        className="p-1.5 rounded bg-amber-900/30 border border-amber-500/30 text-amber-400 hover:bg-amber-800/50 transition-colors"
                                        title="Import / Paste Lyrics, Subtitles, or Raw Transcription JSON"
                                    >
                                        <FileCode size={14} />
                                    </button>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleSearchLyrics(item); }}
                                        className={`group/btn relative p-1.5 rounded bg-cyan-900/30 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-800/50 transition-colors ${searchingIds.has(item.id) ? 'animate-pulse' : ''}`}
                                        title="Search Lyrics (Online)"
                                        disabled={searchingIds.has(item.id)}
                                    >
                                        {searchingIds.has(item.id) ? (
                                            <Loader2 size={14} className="animate-spin" />
                                        ) : (
                                            <Search size={14} />
                                        )}
                                    </button>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleTranscribe(item); }}
                                        className={`group/btn relative p-1.5 rounded bg-purple-900/30 border border-purple-500/30 text-purple-400 hover:bg-purple-800/50 transition-colors ${transcribingIds.has(item.id) ? 'text-red-400 border-red-500/50 hover:bg-red-900/30' : ''}`}
                                        title={transcribingIds.has(item.id) ? "Stop Transcription" : "AI Sync Transcribe"}
                                    >
                                        {transcribingIds.has(item.id) ? (
                                            <>
                                                <Loader2 size={14} className="animate-spin group-hover/btn:hidden" />
                                                <Square size={14} className="hidden group-hover/btn:block fill-current" />
                                            </>
                                        ) : (
                                            <Sparkles size={14} />
                                        )}
                                    </button>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleHotFixTrack(item); }}
                                        disabled={lyrics.length === 0}
                                        className="p-1.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                                        title="Hot Fix: tidy whitespace, merge empty words, trim line overlaps & fill word gaps monotonically"
                                    >
                                        <Zap size={14} />
                                    </button>
                                    {preHotfixMap[item.id] && (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleRestoreOriginalTsTrack(item); }}
                                            className="p-1.5 rounded bg-zinc-800 border border-white/15 text-zinc-300 hover:text-white hover:bg-zinc-700 transition-colors"
                                            title="Restore original timestamps before Hot Fix"
                                        >
                                            <RotateCcw size={14} />
                                        </button>
                                    )}

                                    <div className="flex items-center gap-0.5 bg-zinc-800/50 rounded p-0.5 border border-zinc-700/50">
                                        {lyrics.length > 0 && (
                                            <>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'txt'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download TXT">TXT</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'lrc'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download LRC">LRC</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'lrc-enhanced'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download Enhanced LRC (Word Level)">eLRC</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'srt'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download SRT">SRT</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'vtt'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download VTT">VTT</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'ttml'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download TTML">TTML</button>
                                                <button onClick={(e) => { e.stopPropagation(); exportLyrics(item, 'json'); }} className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 font-bold" title="Download JSON">JSON</button>
                                            </>
                                        )}
                                        <button
                                            onClick={(e) => { e.stopPropagation(); void exportAudioWav(item); }}
                                            disabled={exportingWavIds.has(item.id)}
                                            className="p-1 hover:bg-white/10 rounded text-[8px] text-zinc-400 hover:text-emerald-300 font-bold disabled:opacity-50"
                                            title="Export Audio (WAV)"
                                        >
                                            {exportingWavIds.has(item.id) ? <Loader2 size={9} className="animate-spin inline" /> : 'WAV'}
                                        </button>
                                        {lyrics.length > 0 && (
                                            <>
                                                <div className="w-px h-3 bg-zinc-700 mx-0.5"></div>
                                                <button onClick={(e) => { e.stopPropagation(); handleClearLyrics(item); }} className="p-1 hover:bg-red-900/50 rounded text-[8px] text-red-500 hover:text-red-300 font-bold" title="Clear Lyrics">CLR</button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {/* Delete Button */}
                                <button
                                    onClick={(e) => { e.stopPropagation(); removeTrack(idx); }}
                                    className="p-1 text-zinc-600 hover:text-red-400 hover:bg-red-900/20 rounded self-start"
                                    title="Remove Track"
                                >
                                    <Trash2 size={12} />
                                </button>

                            </div>
                        );
                    })
                )}
            </div>

            {rawJsonTargetId && createPortal(
                <div
                    className="fixed inset-0 z-[140] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => setRawJsonTargetId(null)}
                >
                    <div
                        className="no-minimal-mode-toggle w-full max-w-2xl bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
                        onClick={e => e.stopPropagation()}
                        onKeyDown={e => {
                            if (e.key === 'Escape') {
                                e.stopPropagation();
                                setRawJsonTargetId(null);
                            }
                        }}
                    >
                        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-zinc-900/95">
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                                <FileCode size={16} className="text-amber-400" />
                                Import Lyrics / Raw Transcription JSON
                            </h3>
                            <button
                                onClick={() => setRawJsonTargetId(null)}
                                className="p-1 text-zinc-400 hover:text-white rounded"
                                title="Close"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="p-4 flex flex-col gap-3 overflow-y-auto">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-zinc-400">
                                    Paste or drop raw JSON (<b className="text-zinc-200">Cohere 2</b>, <b className="text-zinc-200">WhisperX</b>, <b className="text-zinc-200">speech.cpp</b>, <b className="text-zinc-200">audio.cpp</b>, <b className="text-zinc-200">Gemini</b>) or common lyrics/subtitle formats (<b className="text-zinc-200">LRC, eLRC, SRT, VTT, TTML, Apple JSON, YAML, ASS, SRV, TXT</b>).
                                </span>
                                <div>
                                    <input
                                        ref={rawJsonFileInputRef}
                                        type="file"
                                        accept={`${LYRIC_FILE_ACCEPT},.json,.txt,application/json,text/plain`}
                                        className="hidden"
                                        onChange={e => {
                                            const f = e.target.files?.[0];
                                            if (!f) return;
                                            setRawJsonFileName(f.name);
                                            const reader = new FileReader();
                                            reader.onload = () => setRawJsonText(String(reader.result || ''));
                                            reader.readAsText(f);
                                            e.target.value = '';
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => rawJsonFileInputRef.current?.click()}
                                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs text-zinc-200 whitespace-nowrap"
                                    >
                                        Load File
                                    </button>
                                </div>
                            </div>

                            <textarea
                                value={rawJsonText}
                                onChange={e => {
                                    setRawJsonText(e.target.value);
                                    setRawJsonError('');
                                }}
                                onDragOver={e => e.preventDefault()}
                                onDrop={e => {
                                    const f = e.dataTransfer.files?.[0];
                                    if (!f) return;
                                    e.preventDefault();
                                    setRawJsonFileName(f.name);
                                    const reader = new FileReader();
                                    reader.onload = () => setRawJsonText(String(reader.result || ''));
                                    reader.readAsText(f);
                                }}
                                rows={10}
                                spellCheck={false}
                                autoFocus
                                placeholder={'Paste LRC ([00:12.34]...), SRT (1\\n00:00:12,340 --> ...), VTT, TTML, TXT, or Raw JSON ({"words":[...]} / {"segments":[...]})'}
                                className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none focus:border-amber-500"
                            />

                            {rawJsonPreviewStats && !('error' in rawJsonPreviewStats) && (
                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                                    <span>
                                        Detected <b>{rawJsonPreviewStats.providerLabel}</b> · <b>{rawJsonPreviewStats.lineCount}</b> lines
                                        {rawJsonPreviewStats.wordCount > 0 ? <> · <b>{rawJsonPreviewStats.wordCount}</b> words</> : null}
                                    </span>
                                    {rawJsonPreviewStats.hasSegmentToggle && (
                                        <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-200 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={rawJsonKeepSegments}
                                                onChange={e => setRawJsonKeepSegments(e.target.checked)}
                                                className="accent-amber-500"
                                            />
                                            Keep {rawJsonPreviewStats.segmentProviderName} segments
                                        </label>
                                    )}
                                </div>
                            )}

                            {((rawJsonPreviewStats && 'error' in rawJsonPreviewStats) || rawJsonError) && (
                                <div className="px-3 py-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 text-xs">
                                    {rawJsonError || (rawJsonPreviewStats && 'error' in rawJsonPreviewStats ? rawJsonPreviewStats.error : '')}
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-white/10 bg-zinc-950/60">
                            <span className="text-[10.5px] text-zinc-500">
                                {rawJsonPreviewStats && !('error' in rawJsonPreviewStats) && rawJsonPreviewStats.isTranscriptJson
                                    ? 'Uses line formatting rules from Header Config & Transcription.'
                                    : 'Auto-detects JSON transcription & common lyric/subtitle formats.'}
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setRawJsonTargetId(null)}
                                    className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={handleApplyRawJson}
                                    disabled={!rawJsonPreviewStats || 'error' in rawJsonPreviewStats || rawJsonPreviewStats.lines.length === 0}
                                    className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    Import to Track
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default PlaylistEditor;
