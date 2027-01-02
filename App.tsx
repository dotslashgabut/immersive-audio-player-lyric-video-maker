import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Volume2, VolumeX,
  Maximize, Minimize, Upload, Music, FileText, Settings, ImageIcon,
  Repeat, Repeat1, Square, Eye, EyeOff, Video, Download, Film, Type, X, ListMusic, Rewind, FastForward,
  ChevronUp, ChevronDown, Keyboard, Camera, Loader2, Mic
} from './components/Icons';
import { AudioMetadata, LyricLine, TabView, VisualSlide, VideoPreset, PlaylistItem, RenderConfig, RenderEngine, FFmpegCodec } from './types';
import {
  formatTime,
  LYRIC_FILE_ACCEPT,
  LYRIC_FILE_EXTENSIONS,
  pairMediaAndLyricFiles,
  parseLyricFileContent,
} from './utils/parsers';
import VisualEditor from './components/VisualEditor';
import PlaylistEditor from './components/PlaylistEditor';
import TranscriptionSettingsModal from './components/TranscriptionSettingsModal';
import RenderSettings, { highlightEffectGroups, deriveHighlightColors, applyFontSizeScaleChange, lyricDisplayGroups, textCaseOptions } from './components/RenderSettings';
import AudioVisualizer, { disconnectVisualizerAudio } from './components/AudioVisualizer';
import { getSharedAudioContext, getOrCreateMediaElementSource } from './utils/audioContext';
import ThreeBackground from './components/ThreeBackground';
import { drawCanvasFrame } from './utils/canvasRenderer';
import { computeFrequencyDataAtTime } from './utils/visualizationRenderer';
import { isFloatingNotesVisible } from './utils/floatingNotesVisibility';
import {
    getFloatingNotesFontSizeScale,
    getFloatingNotesMediaFlexStyle,
    getFloatingNotesMediaContainerClass,
    getFloatingNotesMediaObjectPosition,
    getFloatingNotesMediaSizeScale,
    getFloatingNotesOutlineSize,
} from './utils/floatingNotesLayout';
import {
  expandLyricsToWordLines,
  getActiveWordFromLine,
  resolveAutoLyricVisibility,
  getContentIndexAtOffset,
  isEmptyLyricLine,
  findActiveLyricIndices,
  findActiveLyricIndex,
  isSingleActiveLineConfig,
  isStaticLyricDisplayMode,
  getBgVocalState,
  isStandaloneBgHidden,
  packBgSubLineSlots,
  splitStaticLyricsIntoTwoColumns,
  splitStaticLyricsIntoThreeColumns,
} from './utils/lyricVisibility';
import { loadGoogleFonts, preloadFontsForRender } from './utils/fonts';
import {
  detectScriptPresence,
  ensureRtlFontFallback,
  getTokenDirection,
  hasArabicChars,
  hasRtlChars,
  isLyricsPredominantlyRtl,
  isRtlText,
  splitGraphemesSafe,
} from './utils/rtl';
import { PRESET_CYCLE_LIST, PRESET_DEFINITIONS, videoPresetGroups, getPresetLeaveReset } from './utils/presets';
import { useUI } from './contexts/UIContext';
import { renderWithFFmpeg, renderPlaylistWithFFmpeg, isFFmpegAvailable, getFFmpegCodecs } from './utils/ffmpegRenderer';
import { renderWithWebCodecs, renderPlaylistWithWebCodecs, isWebCodecsSupported } from './utils/webCodecsRenderer';
import {
  loadAudioCensorConfig,
  saveAudioCensorConfig,
  renderCensoredAudioWav,
  type AudioCensorConfig,
  type CustomCensorSound,
} from './utils/audioCensor';
import { extractAudioMetadataAndCover, AUDIO_VIDEO_EXTENSIONS, AUDIO_VIDEO_ACCEPT } from './utils/embeddedCover';
import { generateRandomRenderConfigWithAnalysis, hasAnyRandomizeToggleEnabled } from './utils/randomConfig';
import {
  formatFlexibleTimecode,
  formatRangeForFilename,
  resolveRenderRange,
} from './utils/timeRange';
import {
  computeWindowBarsFromAudioBuffer,
  createDefaultSpecialPresetsConfig,
  getSpecialPreset,
  isSpecialPreset,
  preloadSpecialPresetAssets,
  randomizeActiveSpecialPresetSeed,
  shiftLyricsWithWords,
  SPECIAL_PRESET_SHORT_OPTIONS,
  SPECIAL_VIDEO_BUCKETS,
} from './specialPresets';
import { getOrAnalyzeTrackAudio, resolveTrackAudioCacheKey, type AnalyzedTrackAudio } from './specialPresets/audioAnalysis';
import SpecialPresetPreview from './specialPresets/SpecialPresetPreview';
import {
  getPredictedLyricsOriginKey,
  isLyricsUnsynced,
  predictLyricTimestampsForTrack,
  serializePredictedLyricsToLrc,
  shouldPredictLyrics,
  stampPredictedLyricsOrigin,
  stripLyricsToUnsyncedText,
  type TimestampPredictionMeta,
} from './utils/lyricTimestampPredictor';

interface PlayerDropdownOption<T extends string = string> {
  label: string;
  value: T;
  itemClassName?: string;
}

interface PlayerDropdownGroup<T extends string = string> {
  label?: string;
  labelClassName?: string;
  options: PlayerDropdownOption<T>[];
}

function PlayerDropdown<T extends string>({
  id,
  ariaLabel,
  title,
  value,
  onChange,
  groups,
  disabled = false,
  isOpen,
  onOpenChange,
  buttonWidthClass = 'w-24',
  menuWidthClass = 'w-52',
  menuAlign = 'left',
}: {
  id: string;
  ariaLabel: string;
  title: string;
  value: T;
  onChange: (val: T) => void;
  groups: PlayerDropdownGroup<T>[];
  disabled?: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  buttonWidthClass?: string;
  menuWidthClass?: string;
  menuAlign?: 'left' | 'right';
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [hoveredValue, setHoveredValue] = useState<T | null>(null);

  const flatOptions = useMemo(() => groups.flatMap(g => g.options), [groups]);

  const currentLabel = useMemo(() => {
    const found = flatOptions.find(o => o.value === value);
    return found ? found.label : value;
  }, [flatOptions, value]);

  // Keep latest onOpenChange in a ref so the effect below only re-runs when isOpen changes.
  // (The parent passes an inline arrow, which changes every render — during playback that is
  // ~30x/sec, and re-running the effect would call scrollIntoView and reset the menu's scroll.)
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!isOpen) {
      setHoveredValue(null);
      return;
    }
    const selectedEl = menuRef.current?.querySelector('[data-selected="true"]') as HTMLElement | null;
    selectedEl?.scrollIntoView({ block: 'nearest' });

    const handlePointerDownOutside = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        onOpenChangeRef.current(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, [isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onOpenChange(false);
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (flatOptions.length === 0) return;
      const activeVal = hoveredValue ?? value;
      const idx = flatOptions.findIndex(o => o.value === activeVal);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = idx === -1 ? 0 : (idx + delta + flatOptions.length) % flatOptions.length;
      const nextVal = flatOptions[nextIdx].value;
      setHoveredValue(nextVal);
      const nextEl = menuRef.current?.querySelector(`[data-option-value="${CSS.escape(nextVal)}"]`) as HTMLElement | null;
      nextEl?.scrollIntoView({ block: 'nearest' });
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      const targetVal = hoveredValue ?? value;
      onChange(targetVal);
      onOpenChange(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative" onKeyDown={handleKeyDown}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        title={title}
        disabled={disabled}
        onClick={() => !disabled && onOpenChange(!isOpen)}
        className={`bg-zinc-800/50 hover:bg-zinc-700/50 border ${
          isOpen ? 'border-purple-500 ring-1 ring-purple-500/30 text-white' : 'border-white/5 text-zinc-300'
        } text-xs rounded-lg px-2.5 pr-6 h-9 ${buttonWidthClass} flex items-center justify-between focus:outline-none focus:border-purple-500 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          size={13}
          className={`pointer-events-none absolute right-1.5 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-purple-400' : 'text-zinc-500'
          }`}
        />
      </button>

      {isOpen && !disabled && (
        <div
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel}
          onMouseLeave={() => setHoveredValue(null)}
          className={`absolute bottom-full ${
            menuAlign === 'right' ? 'right-0' : 'left-0'
          } mb-2 ${menuWidthClass} max-h-[min(20rem,50vh)] overflow-y-auto custom-scrollbar bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-lg shadow-2xl shadow-black/70 z-50 divide-y divide-white/5`}
        >
          {groups.map((group, gIdx) => (
            <div key={group.label ?? gIdx} className="px-1.5 py-1.5">
              {group.label && (
                <div className={`text-[10px] font-bold uppercase mb-1 px-2 ${group.labelClassName || 'text-zinc-500'}`}>
                  {group.label}
                </div>
              )}
              <div className="grid grid-cols-1 gap-0.5">
                {group.options.map((opt) => {
                  const isSelected = value === opt.value;
                  const isHovered = hoveredValue === opt.value;
                  const isHighlighted = isHovered || (hoveredValue === null && isSelected);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-selected={isSelected ? 'true' : undefined}
                      data-option-value={opt.value}
                      onMouseEnter={() => setHoveredValue(opt.value)}
                      onClick={() => {
                        onChange(opt.value);
                        onOpenChange(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors truncate ${
                        isHighlighted
                          ? 'bg-purple-600/50 text-white'
                          : isSelected
                            ? 'bg-purple-500/15 text-purple-300'
                            : (opt.itemClassName || 'text-zinc-300')
                      } ${opt.value === 'custom' ? 'font-bold' : ''}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const PLAYER_PRESET_DROPDOWN_GROUPS: PlayerDropdownGroup<VideoPreset>[] = [
  {
    options: [
      { value: 'custom', label: 'Custom ✨', itemClassName: 'text-purple-400' },
      { value: 'default', label: 'Default' },
    ],
  },
  {
    label: 'Special Presets',
    labelClassName: 'text-amber-300/90',
    options: SPECIAL_PRESET_SHORT_OPTIONS.map(opt => ({
      value: opt.value,
      label: `✦ ${opt.label}`,
      itemClassName: 'text-zinc-100',
    })),
  },
  {
    label: 'Standard Presets',
    labelClassName: 'text-zinc-500',
    options: [
      { value: 'large', label: 'Big Text' },
      { value: 'large_upper', label: 'Big Text (UP)' },
      { value: 'big_center', label: 'Big Center' },
      { value: 'metal', label: 'Metal' },
      { value: 'kids', label: 'Kids' },
      { value: 'sad', label: 'Sad' },
      { value: 'romantic', label: 'Romantic' },
      { value: 'tech', label: 'Tech' },
      { value: 'gothic', label: 'Gothic' },
      { value: 'classic', label: 'Classic Serif' },
      { value: 'monospace', label: 'Monospace' },
      { value: 'testing_up', label: 'Testing (UP)' },
      { value: 'testing', label: 'Testing' },
      { value: 'one_line_up', label: 'One Line (UP)' },
      { value: 'one_line', label: 'One Line' },
      { value: 'slideshow', label: 'Slideshow' },
      { value: 'just_video', label: 'Just Video' },
      { value: 'subtitle', label: 'Subtitle' },
      { value: 'none', label: 'None' },
    ],
  },
];

const PLAYER_ENGINE_DROPDOWN_GROUPS: PlayerDropdownGroup<RenderEngine>[] = [
  {
    options: [
      { value: 'mediarecorder', label: 'Realtime' },
      { value: 'webcodecs', label: 'WebCodecs' },
      { value: 'ffmpeg', label: 'FFMPEG' },
    ],
  },
];

interface PlayerSeekBarProps {
  currentTime: number;
  duration: number;
  isRendering: boolean;
  repeatMode: 'off' | 'one' | 'all' | 'all_repeat' | 'ab';
  abPointA: number | null;
  abPointB: number | null;
  abLoopBounds: { start: number; end: number } | null;
  onSeek: (time: number) => void;
  onSeekInput: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const PlayerSeekBar = React.memo<PlayerSeekBarProps>(({
  currentTime,
  duration,
  isRendering,
  repeatMode,
  abPointA,
  abPointB,
  abLoopBounds,
  onSeek,
  onSeekInput,
}) => {
  const barRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const ghostFillRef = useRef<HTMLDivElement>(null);
  const hoverDotRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const tooltipTextRef = useRef<HTMLSpanElement>(null);

  const rectRef = useRef<DOMRect | null>(null);
  const previewTimeRef = useRef(0);
  const previewXRef = useRef(0);
  const previewRatioRef = useRef(0);
  const pendingClientXRef = useRef<number | null>(null);
  const pendingSeekRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const formatTooltip = useCallback((seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return duration >= 3600 ? '00:00:00.000' : '00:00.000';
    return formatFlexibleTimecode(seconds, duration);
  }, [duration]);

  const applyHoverDom = useCallback(() => {
    const rect = rectRef.current;
    const barWidth = rect?.width ?? 0;
    const x = previewXRef.current;
    const ratio = previewRatioRef.current;
    const formatted = formatTooltip(previewTimeRef.current);

    if (ghostFillRef.current) {
      ghostFillRef.current.style.opacity = '1';
      ghostFillRef.current.style.transform = `scaleX(${ratio})`;
    }
    if (hoverDotRef.current) {
      hoverDotRef.current.style.opacity = '1';
      hoverDotRef.current.style.transform = `translate3d(${x}px, -50%, 0)`;
    }
    if (tooltipRef.current) {
      const clampedTooltipX = barWidth > 64 ? Math.max(32, Math.min(barWidth - 32, x)) : x;
      tooltipRef.current.style.opacity = '1';
      tooltipRef.current.style.transform = `translate3d(${clampedTooltipX}px, 0, 0) translateX(-50%)`;
    }
    if (tooltipTextRef.current && tooltipTextRef.current.textContent !== formatted) {
      tooltipTextRef.current.textContent = formatted;
    }
  }, [formatTooltip]);

  const hideHover = useCallback(() => {
    pendingClientXRef.current = null;
    pendingSeekRef.current = false;
    rectRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (ghostFillRef.current) ghostFillRef.current.style.opacity = '0';
    if (hoverDotRef.current) hoverDotRef.current.style.opacity = '0';
    if (tooltipRef.current) tooltipRef.current.style.opacity = '0';
  }, []);

  const flushPointerFrame = useCallback(() => {
    rafRef.current = null;
    const clientX = pendingClientXRef.current;
    pendingClientXRef.current = null;
    const shouldSeek = pendingSeekRef.current;
    pendingSeekRef.current = false;

    if (clientX === null || !barRef.current || isRendering || !duration || duration <= 0) {
      if (isRendering || !duration || duration <= 0) hideHover();
      return;
    }
    const rect = rectRef.current ?? barRef.current.getBoundingClientRect();
    rectRef.current = rect;
    if (rect.width <= 0) return;

    const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const ratio = x / rect.width;
    const nextTime = ratio * duration;
    previewXRef.current = x;
    previewRatioRef.current = ratio;
    previewTimeRef.current = nextTime;
    applyHoverDom();

    if (shouldSeek) {
      onSeek(nextTime);
    }
  }, [isRendering, duration, applyHoverDom, hideHover, onSeek]);

  const queuePointerUpdate = useCallback((clientX: number, seek: boolean) => {
    if (!barRef.current || isRendering || !duration || duration <= 0) {
      hideHover();
      return;
    }
    pendingClientXRef.current = clientX;
    if (seek) {
      pendingSeekRef.current = true;
    }
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(flushPointerFrame);
    }
  }, [isRendering, duration, hideHover, flushPointerFrame]);

  useLayoutEffect(() => {
    if (progressFillRef.current) {
      const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      progressFillRef.current.style.transform = `scaleX(${progressRatio})`;
    }
  }, [currentTime, duration]);

  useEffect(() => {
    if (isRendering || duration <= 0) {
      hideHover();
    }
  }, [isRendering, duration, hideHover]);

  useEffect(() => {
    const invalidateRect = () => {
      rectRef.current = null;
    };
    window.addEventListener('resize', invalidateRect, { passive: true });
    return () => {
      window.removeEventListener('resize', invalidateRect);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div
      ref={barRef}
      className="flex-1 h-1 hover:h-2 bg-zinc-700/50 rounded-full relative cursor-pointer transition-[height] duration-150 touch-none before:content-[''] before:absolute before:-inset-y-2.5 before:inset-x-0"
      onPointerEnter={(e) => {
        rectRef.current = e.currentTarget.getBoundingClientRect();
        queuePointerUpdate(e.clientX, false);
      }}
      onPointerDown={(e) => {
        rectRef.current = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        if (!isRendering && duration > 0 && rectRef.current.width > 0) {
          const x = Math.max(0, Math.min(e.clientX - rectRef.current.left, rectRef.current.width));
          const ratio = x / rectRef.current.width;
          previewXRef.current = x;
          previewRatioRef.current = ratio;
          previewTimeRef.current = ratio * duration;
          applyHoverDom();
          onSeek(previewTimeRef.current);
        }
      }}
      onPointerMove={(e) => {
        const shouldSeek = (e.buttons === 1 || e.pointerType === 'touch')
          && (e.buttons === 1 || e.currentTarget.hasPointerCapture(e.pointerId));
        queuePointerUpdate(e.clientX, shouldSeek);
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        if (e.pointerType !== 'mouse') {
          hideHover();
        } else if (barRef.current) {
          const rect = rectRef.current ?? barRef.current.getBoundingClientRect();
          rectRef.current = rect;
          const insideX = e.clientX >= rect.left && e.clientX <= rect.right;
          const insideY = e.clientY >= rect.top - 12 && e.clientY <= rect.bottom + 12;
          if (insideX && insideY) {
            queuePointerUpdate(e.clientX, false);
          } else {
            hideHover();
          }
        }
      }}
      onPointerCancel={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        hideHover();
      }}
      onPointerLeave={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
          hideHover();
        }
      }}
      onLostPointerCapture={(e) => {
        if (e.pointerType !== 'mouse') {
          hideHover();
        }
      }}
    >
      {/* A-B Range Segment Highlight */}
      {abLoopBounds && duration > 0 && (
        <div
          className={`absolute top-0 h-full rounded-full pointer-events-none ${
            repeatMode === 'ab' ? 'bg-emerald-400/55' : 'bg-emerald-400/30'
          }`}
          style={{
            left: `${(abLoopBounds.start / duration) * 100}%`,
            width: `${((abLoopBounds.end - abLoopBounds.start) / duration) * 100}%`,
          }}
        />
      )}
      {/* Hover Ghost Fill */}
      <div
        ref={ghostFillRef}
        className="opacity-0 absolute top-0 left-0 w-full h-full bg-white/20 rounded-full pointer-events-none origin-left will-change-transform"
      />
      {/* Playback Progress Fill */}
      <div
        ref={progressFillRef}
        className="absolute top-0 left-0 w-full h-full bg-purple-500 rounded-full pointer-events-none origin-left will-change-transform"
      />
      {/* Point A & B Marker Ticks */}
      {abPointA !== null && duration > 0 && (
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-0.5 h-3 rounded-sm bg-emerald-400 pointer-events-none z-10"
          style={{ left: `${Math.min(100, Math.max(0, (abPointA / duration) * 100))}%` }}
        />
      )}
      {abPointB !== null && duration > 0 && (
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-0.5 h-3 rounded-sm bg-amber-400 pointer-events-none z-10"
          style={{ left: `${Math.min(100, Math.max(0, (abPointB / duration) * 100))}%` }}
        />
      )}
      {/* Hover Position Dot */}
      <div
        ref={hoverDotRef}
        className="opacity-0 absolute top-1/2 left-0 -ml-1 w-2 h-2 rounded-full bg-white pointer-events-none will-change-transform"
      />
      {/* Time Tooltip */}
      <div
        ref={tooltipRef}
        role="tooltip"
        className="opacity-0 absolute bottom-full left-0 mb-3 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 text-[11px] font-mono leading-tight whitespace-nowrap pointer-events-none z-50 will-change-transform"
      >
        <span ref={tooltipTextRef}>00:00.000</span>
      </div>
      <input
        type="range"
        name="progress"
        id="progress-bar"
        aria-label="Seek Progress"
        min="0"
        max={duration || 0}
        value={currentTime}
        onChange={onSeekInput}
        disabled={isRendering}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-wait pointer-events-none"
      />
    </div>
  );
});

function App() {
  const { toast, confirm } = useUI();
  // Refs
  const audioRef = useRef<HTMLAudioElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const abortRenderRef = useRef<{ aborted: boolean }>({ aborted: false });
  const exportVideoRef = useRef<() => void>(() => { });
  const captureImageRef = useRef<() => void>(() => { });

  // Load fonts
  useEffect(() => {
    loadGoogleFonts();
  }, []);

  // State: Media & Data
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [currentAudioFile, setCurrentAudioFile] = useState<File | null>(null);
  const [audioElementKey, setAudioElementKey] = useState(0);
  const [metadata, setMetadata] = useState<AudioMetadata>({
    title: 'No Audio Loaded',
    artist: 'Select a file',
    coverUrl: null,
  });
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [visualSlides, setVisualSlides] = useState<VisualSlide[]>([]);
  const [lyricOffset, setLyricOffset] = useState(0);

  // State: Playback
  const [isPlaying, setIsPlaying] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'one' | 'all' | 'all_repeat' | 'ab'>('off');
  const [abPointA, setAbPointA] = useState<number | null>(null);
  const [abPointB, setAbPointB] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);

  // State: UI
  const [activeTab, setActiveTab] = useState<TabView>(TabView.PLAYER);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMouseIdle, setIsMouseIdle] = useState(false);
  const [bypassAutoHide, setBypassAutoHide] = useState(false);
  const [isBgVideoReady, setIsBgVideoReady] = useState(false);


  // State: Video Export
  const [isRendering, setIsRendering] = useState(false);
  const [isCapturingImage, setIsCapturingImage] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '3:4' | '1:1' | '1:2' | '2:1' | '2:3' | '3:2' | '20:9' | '21:9' | '4:5' | '4:3'>('16:9');
  const [resolution, setResolution] = useState<'720p' | '1080p'>('1080p');
  const [preset, setPreset] = useState<VideoPreset>('default');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [customChannelFontName, setCustomChannelFontName] = useState<string | null>(null);
  const [customInfoFontName, setCustomInfoFontName] = useState<string | null>(null);
  // const [fontSizeScale, setFontSizeScale] = useState(1); // Migrated to renderConfig
  const [renderCodec, setRenderCodec] = useState<string>('auto');
  const [renderFps, setRenderFps] = useState<number>(30);
  const [renderQuality, setRenderQuality] = useState<'low' | 'med' | 'high'>('med');

  // FFmpeg WASM render engine options
  const [renderEngine, setRenderEngine] = useState<RenderEngine>('webcodecs');
  const [ffmpegCodec, setFfmpegCodec] = useState<FFmpegCodec>('h264');
  const [ffmpegRenderStage, setFfmpegRenderStage] = useState<string>('');

  const [showRenderSettings, setShowRenderSettings] = useState(false);
  const [showShortcutInfo, setShowShortcutInfo] = useState(false);
  const [showTranscribeSettings, setShowTranscribeSettings] = useState(false);
  const [transcribeModalInitialTab, setTranscribeModalInitialTab] = useState<'transcribe' | 'audio-censor'>('transcribe');
  const [audioCensorConfig, setAudioCensorConfig] = useState<AudioCensorConfig>(() => loadAudioCensorConfig());
  const [customCensorSounds, setCustomCensorSounds] = useState<CustomCensorSound[]>([]);
  const [openBottomDropdown, setOpenBottomDropdown] = useState<'preset' | 'engine' | null>(null);

  useEffect(() => {
    saveAudioCensorConfig(audioCensorConfig);
  }, [audioCensorConfig]);
  const [uiScale, setUiScale] = useState(1.0);

  // State: Drag and Drop
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);
  const activeTrackIdRef = useRef<string | null>(null);
  const [renderConfig, setRenderConfig] = useState<RenderConfig>({
    backgroundSource: 'custom',
    backgroundColor: '#581c87',
    backgroundGradient: 'linear-gradient(to bottom right, #312e81, #581c87, #000000)',
    renderMode: 'current',
    textAlign: 'center',
    contentPosition: 'center',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
    fontSizeScale: 1.0,
    secondaryFontSizeScale: 1.0,
    autoSecondaryFontSize: false,
    secondaryFontSizeRatio: 1.0,
    fontColor: '#ffffff',
    textEffect: 'preset',
    textAnimation: 'none',
    transitionEffect: 'none',
    lyricDisplayMode: 'all',
    showSongPart: true,
    bgVocalMode: 'auto',
    lyricVisibilityMode: 'default',
    fontWeight: 'bold',
    fontStyle: 'normal',
    lyricStyleTarget: 'active-only',
    textDecoration: 'none',
    showTitle: true,
    showArtist: true,
    showCover: true,
    showIntro: true,
    showLyrics: true,
    infoPosition: 'top-left',
    infoStyle: 'classic',
    infoMarginScale: 1.0,
    backgroundBlurStrength: 0,
    introMode: 'auto',
    introText: '',
    textCase: 'none',
    highlightEffect: 'karaoke',
    lyricLineHeight: 1.3,
    lyricLineSpacing: 1.0,
    useRealColorMedia: false,
    channelInfoFontWeight: 'bold',
    channelInfoFontStyle: 'normal',
    infoFontWeight: 'bold',
    infoFontStyle: 'normal',
    showFloatingNotes: false,
    floatingNotesLayout: 'text-only',
    floatingNotesMedia: undefined,
    floatingNotesMediaType: 'image',
    floatingNotesText: 'Floating Notes',
    floatingNotesPosition: 'bottom-left',
    floatingNotesShape: 'rounded',
    floatingNotesFillColor: '#000000',
    floatingNotesOutlineColor: '#ffffff',
    floatingNotesOutlineSize: 1,
    floatingNotesOpacity: 0.8,
    floatingNotesMarginScale: 1.0,
    floatingNotesWidth: 300,
    floatingNotesHeight: 150,
    floatingNotesMediaSizeScale: 0.4,
    floatingNotesFontSizeScale: 1.0,
    floatingNotesFontFamily: 'ui-sans-serif, system-ui, sans-serif',
    floatingNotesFontStyle: 'normal',
    floatingNotesFontWeight: 'normal',
    floatingNotesFontColor: '#ffffff',
    floatingNotesTextAlign: 'left',
    floatingNotesVisibilityMode: 'all',
    floatingNotesFromStartDuration: 10,
    floatingNotesFromEndDuration: 10,
    floatingNotesSpecificStart: '0:00',
    floatingNotesSpecificEnd: '0:30',
    randomizeBackgroundSource: true,
    randomizeBackgroundEffects: true,
    randomizeAudioVisualizer: true,
    randomizeLyricDisplayMode: true,
    randomizeHighlightEffect: true,
    randomizeVisibleElements: true,
    randomizeIntroSettings: true,
    randomizeTypographyStyle: true,
    randomizeTextEffect: true,
    randomizeTextAnimation: true,
    randomizeTransitionEffect: true,
    randomizeVisualTransition: true,
    randomizeChannelInfo: true,
    randomizeFloatingNotes: true,
    randomizeSongInfoDesign: true,
    renderRangeEnabled: false,
    renderRangeStart: 0,
    renderRangeEnd: undefined,
    autoPredictTimestamps: false,
    timestampPredictScope: 'unsynced-only',
    timestampPredictProfile: 'auto',
    timestampPredictGranularity: 'word',
    timestampPredictSensitivity: 0.5,
    timestampPredictLeadOffset: -0.05,
    timestampPredictRespectStructure: true,
    specialPresets: createDefaultSpecialPresetsConfig(),
  });

  // Ref to access latest config in event handlers without triggering re-renders
  const renderConfigRef = useRef(renderConfig);
  useEffect(() => {
    renderConfigRef.current = renderConfig;
  }, [renderConfig]);

  // Verify active local bundled fonts & auto-fallback to Google Fonts CDN if any .woff2 slice is missing/deleted
  useEffect(() => {
    void preloadFontsForRender({
      preset,
      renderConfig,
      lyrics,
      metadata,
    });
  }, [
    preset,
    renderConfig.fontFamily,
    renderConfig.infoFontFamily,
    renderConfig.channelInfoFontFamily,
    renderConfig.floatingNotesFontFamily,
    renderConfig.textEffect,
    renderConfig.highlightEffect,
    renderConfig.introText,
    renderConfig.channelInfoText,
    renderConfig.floatingNotesText,
    lyrics,
    metadata.title,
    metadata.artist,
  ]);

  useEffect(() => {
    if (!renderConfig.includeAudioCensorManualWords) return;
    setRenderConfig(prev => {
      if (
        prev.audioCensorManualIncludeIds === audioCensorConfig.manualIncludeIds &&
        prev.audioCensorManualExcludeIds === audioCensorConfig.manualExcludeIds
      ) {
        return prev;
      }
      return {
        ...prev,
        audioCensorManualIncludeIds: audioCensorConfig.manualIncludeIds,
        audioCensorManualExcludeIds: audioCensorConfig.manualExcludeIds,
      };
    });
  }, [
    renderConfig.includeAudioCensorManualWords,
    audioCensorConfig.manualIncludeIds,
    audioCensorConfig.manualExcludeIds,
  ]);

  const volumeBarRef = useRef<HTMLDivElement>(null);

  const isBlurEnabled = renderConfig.backgroundBlurStrength > 0;

  const supportedCodecs = useMemo(() => {
    const candidates = [
      { label: 'VP9 (WebM)', value: 'video/webm; codecs=vp9,opus' },
      { label: 'H.264 (MP4)', value: 'video/mp4; codecs="avc1.4D401E, mp4a.40.2"' },
      { label: 'AV1 (MP4)', value: 'video/mp4; codecs="av01.0.05M.08"' },
      { label: 'AV1 (WebM)', value: 'video/webm; codecs=av1' },
      { label: 'H.264 High (MP4)', value: 'video/mp4; codecs="avc1.64001E, mp4a.40.2"' },
    ];
    return candidates.filter(c => MediaRecorder.isTypeSupported(c.value));
  }, []);

  const [playlist, setPlaylist] = useState<PlaylistItem[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1);
  const [isPlaylistMode, setIsPlaylistMode] = useState(false);

  // Derived dimensions
  const getCanvasDimensions = () => {
    const is1080p = resolution === '1080p';

    switch (aspectRatio) {
      case '9:16':
        return is1080p ? { w: 1080, h: 1920 } : { w: 720, h: 1280 };
      case '3:4':
        return is1080p ? { w: 1080, h: 1440 } : { w: 720, h: 960 };
      case '4:3':
        return is1080p ? { w: 1440, h: 1080 } : { w: 960, h: 720 };
      case '1:1':
        return is1080p ? { w: 1080, h: 1080 } : { w: 720, h: 720 };
      case '1:2':
        return is1080p ? { w: 1080, h: 2160 } : { w: 720, h: 1440 };
      case '2:1':
        return is1080p ? { w: 2160, h: 1080 } : { w: 1440, h: 720 };
      case '2:3':
        return is1080p ? { w: 1080, h: 1620 } : { w: 720, h: 1080 };
      case '3:2':
        return is1080p ? { w: 1620, h: 1080 } : { w: 1080, h: 720 };
      case '4:5':
        return is1080p ? { w: 1080, h: 1350 } : { w: 720, h: 900 };
      case '20:9':
        return is1080p ? { w: 2400, h: 1080 } : { w: 1600, h: 720 };
      case '21:9':
        return is1080p ? { w: 2560, h: 1080 } : { w: 1720, h: 720 };
      case '16:9':
      default:
        return is1080p ? { w: 1920, h: 1080 } : { w: 1280, h: 720 };
    }
  };


  const { w: canvasWidth, h: canvasHeight } = getCanvasDimensions();

  // Visibility Toggles (Shortcuts)
  const [showInfo, setShowInfo] = useState(true);
  const [showPlayer, setShowPlayer] = useState(true);
  const [isMinimalMode, setIsMinimalMode] = useState(false);

  // Derived State
  const activeVisualSlides = useMemo(() => {
    // Transition Logic:
    const transitionType = renderConfig.visualTransitionType || 'none';
    const transitionDuration = renderConfig.visualTransitionDuration || 1.0;
    const isTransitionActive = transitionType !== 'none';

    const slides = visualSlides.filter(s => {
      if (s.type === 'audio') return false;
      const isActive = currentTime >= s.startTime && currentTime < s.endTime;
      if (isActive) return true;

      // Include tails for transitions (only for crossfade)
      if (transitionType === 'crossfade') {
        if (currentTime >= s.endTime && currentTime < s.endTime + transitionDuration) return true;
      }
      return false;
    });

    // Sort by layer (0 first, then 1) so 1 draws on top, then by startTime to handle crossfades properly
    return slides.sort((a, b) => {
      const layerDiff = (a.layer || 0) - (b.layer || 0);
      if (layerDiff !== 0) return layerDiff;
      return a.startTime - b.startTime;
    });
  }, [visualSlides, currentTime, renderConfig.visualTransitionType, renderConfig.visualTransitionDuration]);

  const activeAudioSlides = visualSlides.filter(
    s => s.type === 'audio' && currentTime >= s.startTime && currentTime < s.endTime
  );

  // Auto Timestamp Prediction (Acoustic Forced Alignment for Unsynced Lyrics / Subtitles)
  const [predictedLyricsState, setPredictedLyricsState] = useState<{
    sourceLyrics: LyricLine[];
    sourceKey: string;
    lyrics: LyricLine[];
  } | null>(null);
  const [timestampPredictionMeta, setTimestampPredictionMeta] = useState<TimestampPredictionMeta | null>(null);
  const [predictionRunNonce, setPredictionRunNonce] = useState(0);
  const lastPredictedNonceRef = useRef(0);

  // Derive active audio File from playlist first so replacing/switching tracks never leaves a stale currentAudioFile
  const activeAudioFile = useMemo(() => {
    if (playlist.length > 0 && currentTrackIndex >= 0 && playlist[currentTrackIndex]?.audioFile) {
      return playlist[currentTrackIndex].audioFile;
    }
    return currentAudioFile;
  }, [playlist, currentTrackIndex, currentAudioFile]);

  const currentAudioCacheKey = useMemo(
    () => resolveTrackAudioCacheKey(activeAudioFile || audioSrc, audioSrc),
    [activeAudioFile, audioSrc]
  );

  const isRawLyricsUnsynced = useMemo(() => isLyricsUnsynced(lyrics), [lyrics]);

  useEffect(() => {
    if (!renderConfig.autoPredictTimestamps) {
      setPredictedLyricsState(null);
      setTimestampPredictionMeta(null);
      return;
    }

    const audioSource = activeAudioFile || audioSrc;
    const hasContent = lyrics.some(l => l.text.trim().length > 0);
    if (!audioSource || !currentAudioCacheKey || !hasContent) {
      setPredictedLyricsState(null);
      setTimestampPredictionMeta(null);
      return;
    }

    const forceRefresh = predictionRunNonce !== lastPredictedNonceRef.current;
    lastPredictedNonceRef.current = predictionRunNonce;

    const scope = renderConfig.timestampPredictScope || 'unsynced-only';
    const originKey = getPredictedLyricsOriginKey(lyrics);
    const action = shouldPredictLyrics(lyrics, scope, currentAudioCacheKey);
    // Allow manual Re-Run button to force a fresh alignment on previously auto-predicted lyrics
    const effectiveAction = forceRefresh && action === 'skip' && originKey ? 'full' : action;

    if (effectiveAction === 'skip') {
      setPredictedLyricsState(null);
      const contentLines = lyrics.filter(l => l.text.trim().length > 0);
      const wasPredicted = Boolean(originKey);
      setTimestampPredictionMeta({
        status: 'skipped-synced',
        mode: 'passthrough-synced',
        confidence: 100,
        lineCount: contentLines.length,
        wordCount: contentLines.reduce((acc, l) => acc + (l.words?.length || 0), 0),
        introSec: contentLines[0]?.time || 0,
        outroStartSec:
          contentLines[contentLines.length - 1]?.endTime ||
          contentLines[contentLines.length - 1]?.time ||
          0,
        durationSec: duration || 0,
        vocalRegionCount: 0,
        vocalCoveragePct: 0,
        computeTimeMs: 0,
        isPreviouslyPredicted: wasPredicted,
        note: wasPredicted
          ? 'Predicted timestamps are already applied to this track (Click Re-Align to re-predict).'
          : 'Lyrics already contain timestamps (Skipped in Unsynced Only mode).',
      });
      return;
    }

    const ctrl = new AbortController();
    let cancelled = false;

    // Immediately drop previous track's predicted timestamps while the new audio is being analyzed
    setPredictedLyricsState(prev =>
      prev && prev.sourceKey === currentAudioCacheKey && prev.sourceLyrics === lyrics ? prev : null
    );

    setTimestampPredictionMeta(prev => {
      const sameTrack = prev && predictedLyricsState?.sourceKey === currentAudioCacheKey;
      return {
        status: 'analyzing',
        mode: sameTrack ? prev.mode : 'none',
        effectiveProfile: sameTrack ? prev.effectiveProfile : undefined,
        confidence: sameTrack ? prev.confidence : 0,
        lineCount: lyrics.filter(l => l.text.trim().length > 0).length,
        wordCount: sameTrack ? prev.wordCount : 0,
        introSec: sameTrack ? prev.introSec : 0,
        outroStartSec: sameTrack ? prev.outroStartSec : 0,
        durationSec: duration || 0,
        vocalRegionCount: sameTrack ? prev.vocalRegionCount : 0,
        vocalCoveragePct: sameTrack ? prev.vocalCoveragePct : 0,
        computeTimeMs: 0,
      };
    });

    // When re-aligning previously applied predictions to a new audio file (or manual re-run),
    // feed stripped unsynced text so stale timestamps never leak into words-only or fallback paths.
    const inputLyrics =
      originKey && (originKey !== currentAudioCacheKey || forceRefresh)
        ? stripLyricsToUnsyncedText(lyrics)
        : lyrics;

    const run = async () => {
      try {
        const result = await predictLyricTimestampsForTrack(
          currentAudioCacheKey,
          audioSource,
          inputLyrics,
          renderConfig,
          ctrl.signal,
          forceRefresh
        );
        if (cancelled || ctrl.signal.aborted) return;
        setTimestampPredictionMeta(result.meta);
        if (result.meta.status === 'ready') {
          setPredictedLyricsState({
            sourceLyrics: lyrics,
            sourceKey: currentAudioCacheKey,
            lyrics: stampPredictedLyricsOrigin(result.lyrics, currentAudioCacheKey),
          });
        } else {
          setPredictedLyricsState(null);
        }
      } catch (err: any) {
        if (cancelled || ctrl.signal.aborted || err?.name === 'AbortError') return;
        console.error('[TimestampPredictor] Prediction failed:', err);
        setPredictedLyricsState(null);
        setTimestampPredictionMeta({
          status: 'error',
          mode: 'none',
          confidence: 0,
          lineCount: lyrics.filter(l => l.text.trim().length > 0).length,
          wordCount: 0,
          introSec: 0,
          outroStartSec: 0,
          durationSec: duration || 0,
          vocalRegionCount: 0,
          vocalCoveragePct: 0,
          computeTimeMs: 0,
          note: err?.message || 'Failed to predict timestamps.',
        });
      }
    };

    void run();

    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [
    renderConfig.autoPredictTimestamps,
    renderConfig.timestampPredictScope,
    renderConfig.timestampPredictProfile,
    renderConfig.timestampPredictGranularity,
    renderConfig.timestampPredictSensitivity,
    renderConfig.timestampPredictLeadOffset,
    renderConfig.timestampPredictRespectStructure,
    lyrics,
    activeAudioFile,
    audioSrc,
    currentAudioCacheKey,
    predictionRunNonce,
  ]);

  const effectiveLyrics = useMemo(() => {
    if (
      renderConfig.autoPredictTimestamps &&
      predictedLyricsState &&
      predictedLyricsState.sourceLyrics === lyrics &&
      predictedLyricsState.sourceKey === currentAudioCacheKey
    ) {
      return predictedLyricsState.lyrics;
    }
    // If `lyrics` came from an earlier Apply on a DIFFERENT audio file and the user replaced
    // the audio, hold back the old track's timestamps until the new audio finishes aligning.
    if (renderConfig.autoPredictTimestamps && currentAudioCacheKey) {
      const originKey = getPredictedLyricsOriginKey(lyrics);
      if (originKey && originKey !== currentAudioCacheKey) {
        return stripLyricsToUnsyncedText(lyrics);
      }
    }
    return lyrics;
  }, [renderConfig.autoPredictTimestamps, predictedLyricsState, lyrics, currentAudioCacheKey]);

  const handleApplyPredictedLyrics = useCallback(() => {
    if (
      !predictedLyricsState ||
      predictedLyricsState.sourceLyrics !== lyrics ||
      predictedLyricsState.sourceKey !== currentAudioCacheKey
    ) {
      toast.info('No predicted timestamps ready to apply yet.');
      return;
    }
    const applied = stampPredictedLyricsOrigin(predictedLyricsState.lyrics, currentAudioCacheKey);
    setLyrics(applied);
    if (applied.some(l => l.words && l.words.length > 0)) {
      setRenderConfig(prev => ({ ...prev, highlightEffect: prev.highlightEffect === 'none' ? 'karaoke' : prev.highlightEffect }));
    }
    const baseName = (metadata.title && metadata.title !== 'No Audio Loaded' ? metadata.title : 'lyrics')
      .replace(/[<>:"/\\|?*]+/g, '_')
      .trim();
    const lrcContent = serializePredictedLyricsToLrc(applied, metadata);
    const virtualFile = new File([lrcContent], `${baseName}_predicted.lrc`, { type: 'text/plain' });

    setPlaylist(prev => {
      if (prev.length === 0) return prev;
      return prev.map((item, idx) => {
        const isMatch =
          (activeTrackIdRef.current && item.id === activeTrackIdRef.current) ||
          (currentTrackIndex >= 0 && idx === currentTrackIndex);
        if (!isMatch) return item;
        return {
          ...item,
          parsedLyrics: applied,
          lyricFile: virtualFile,
        };
      });
    });
    toast.success(`Applied predicted timestamps (${applied.filter(l => l.text.trim()).length} lines) to track!`);
  }, [predictedLyricsState, lyrics, currentAudioCacheKey, metadata, currentTrackIndex, toast]);

  const handleExportPredictedLrc = useCallback(() => {
    if (
      !predictedLyricsState ||
      predictedLyricsState.sourceLyrics !== lyrics ||
      predictedLyricsState.sourceKey !== currentAudioCacheKey
    ) {
      toast.info('No predicted timestamps ready to export.');
      return;
    }
    const lrcContent = serializePredictedLyricsToLrc(predictedLyricsState.lyrics, metadata);
    const baseName = (metadata.title && metadata.title !== 'No Audio Loaded' ? metadata.title : 'lyrics')
      .replace(/[<>:"/\\|?*]+/g, '_')
      .trim();
    const blob = new Blob([lrcContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}_predicted.lrc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${baseName}_predicted.lrc`);
  }, [predictedLyricsState, lyrics, currentAudioCacheKey, metadata, toast]);

  const resolveExportTrackLyrics = useCallback(
    async (
      audioSource: File | Blob | string | null | undefined,
      trackLyrics: LyricLine[],
      cacheKey: string
    ): Promise<LyricLine[]> => {
      const effectiveKey = resolveTrackAudioCacheKey(audioSource, cacheKey);
      if (!renderConfig.autoPredictTimestamps || !audioSource || !effectiveKey) {
        return trackLyrics;
      }
      const scope = renderConfig.timestampPredictScope || 'unsynced-only';
      const originKey = getPredictedLyricsOriginKey(trackLyrics);
      if (shouldPredictLyrics(trackLyrics, scope, effectiveKey) === 'skip') {
        return trackLyrics;
      }
      const inputLyrics =
        originKey && originKey !== effectiveKey
          ? stripLyricsToUnsyncedText(trackLyrics)
          : trackLyrics;
      try {
        const res = await predictLyricTimestampsForTrack(effectiveKey, audioSource, inputLyrics, renderConfig);
        return res.meta.status === 'ready' ? res.lyrics : trackLyrics;
      } catch (err) {
        console.warn('[TimestampPredictor] Export track prediction fallback:', err);
        return trackLyrics;
      }
    },
    [renderConfig]
  );

  // Adjusted lyrics based on offset (shifts line time, endTime, words, and bgLines)
  const shiftedLyrics = useMemo(() => {
    return shiftLyricsWithWords(effectiveLyrics, lyricOffset);
  }, [effectiveLyrics, lyricOffset]);

  const adjustedLyrics = useMemo(() => {
    if (renderConfig.lyricDisplayMode === 'word-only' && !isSpecialPreset(preset)) {
      return expandLyricsToWordLines(shiftedLyrics, duration);
    }
    return shiftedLyrics;
  }, [shiftedLyrics, renderConfig.lyricDisplayMode, preset, duration]);

  // Detect unsynced lyrics (all timestamps are 0 — e.g. embedded USLT without timing)
  const isUnsyncedLyrics = useMemo(() => {
    if (adjustedLyrics.length === 0) return false;
    return adjustedLyrics.every(l => l.time === 0 && (l.endTime === undefined || l.endTime === 0));
  }, [adjustedLyrics]);

  const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
  const isSingleActiveLineMode = useMemo(
    () => isSingleActiveLineConfig(renderConfig.lyricDisplayMode, preset),
    [renderConfig.lyricDisplayMode, preset]
  );

  const rawActiveLyricIndices = useMemo(() => {
    if (isUnsyncedLyrics) return [];
    return findActiveLyricIndices(adjustedLyrics, currentTime, bgVocalMode, isSingleActiveLineMode);
  }, [isUnsyncedLyrics, adjustedLyrics, currentTime, bgVocalMode, isSingleActiveLineMode]);

  const currentLyricIndex = useMemo(() => {
    if (isUnsyncedLyrics) return -1;
    if (rawActiveLyricIndices.length > 0) {
      return rawActiveLyricIndices[rawActiveLyricIndices.length - 1];
    }
    return findActiveLyricIndex(adjustedLyrics, currentTime, bgVocalMode, isSingleActiveLineMode);
  }, [isUnsyncedLyrics, rawActiveLyricIndices, adjustedLyrics, currentTime, bgVocalMode, isSingleActiveLineMode]);

  const isStaticLyricMode = isStaticLyricDisplayMode(renderConfig.lyricDisplayMode);

  const scriptPresence = useMemo(
    () => detectScriptPresence(adjustedLyrics, metadata, renderConfig),
    [adjustedLyrics, metadata, renderConfig]
  );

  const isPredominantlyRtlLyrics = useMemo(
    () => isLyricsPredominantlyRtl(adjustedLyrics),
    [adjustedLyrics]
  );

  const resolvedLyricFontFamily = useMemo(() => {
    const base = renderConfig.fontFamily === 'CustomFont' ? 'CustomFont, sans-serif' : renderConfig.fontFamily;
    return ensureRtlFontFallback(base, scriptPresence.hasArabic, scriptPresence.hasHebrew);
  }, [renderConfig.fontFamily, scriptPresence.hasArabic, scriptPresence.hasHebrew]);

  const autoLyricVisibility = useMemo(() => {
    if (
      renderConfig.lyricVisibilityMode !== 'auto' ||
      isUnsyncedLyrics ||
      adjustedLyrics.length === 0 ||
      isStaticLyricMode
    ) {
      return null;
    }
    return resolveAutoLyricVisibility(adjustedLyrics, currentTime, duration, bgVocalMode, isSingleActiveLineMode);
  }, [renderConfig.lyricVisibilityMode, isUnsyncedLyrics, adjustedLyrics, currentTime, duration, isStaticLyricMode, bgVocalMode, isSingleActiveLineMode]);

  const autoHideLyricsPreview = autoLyricVisibility?.autoHideLyrics ?? false;
  const effectiveActiveLyricIndices = useMemo(() => {
    if (autoHideLyricsPreview || isStaticLyricMode || isUnsyncedLyrics) return [];
    if (autoLyricVisibility !== null) return autoLyricVisibility.activeIndices;
    return rawActiveLyricIndices;
  }, [autoHideLyricsPreview, isStaticLyricMode, isUnsyncedLyrics, autoLyricVisibility, rawActiveLyricIndices]);

  const activeLyricIndexSet = useMemo(() => new Set(effectiveActiveLyricIndices), [effectiveActiveLyricIndices]);
  const activeLyricScrollKey = effectiveActiveLyricIndices.join(',');

  const displayLyricIndex = autoHideLyricsPreview
    ? -1
    : (autoLyricVisibility?.displayIdx ?? (effectiveActiveLyricIndices.length > 0 ? effectiveActiveLyricIndices[effectiveActiveLyricIndices.length - 1] : currentLyricIndex));
  const virtualLyricIndex = autoLyricVisibility?.virtualActiveIdx
    ?? (displayLyricIndex >= 0 ? displayLyricIndex : 0);

  const showFloatingNotesPreview = useMemo(() => {
    return isFloatingNotesVisible(currentTime, duration, renderConfig, adjustedLyrics, {
      isFirstSongInPlaylist: currentTrackIndex <= 0,
    });
  }, [currentTime, duration, renderConfig, adjustedLyrics, currentTrackIndex]);

  const floatingNotesLayout = renderConfig.floatingNotesLayout || 'text-only';
  const floatingNotesMediaSizeScale = getFloatingNotesMediaSizeScale(renderConfig);
  const floatingNotesFontSizeScale = getFloatingNotesFontSizeScale(renderConfig);
  const floatingNotesOutlineSize = getFloatingNotesOutlineSize(renderConfig);

  const isLyricLineVisible = useCallback((idx: number) => {
    const line = adjustedLyrics[idx];
    if (isEmptyLyricLine(line)) return false;

    const mode = renderConfig.lyricDisplayMode;
    const isStaticFullMode = mode === 'static-all' || mode === 'static-all-2col' || mode === 'static-all-3col';
    if (line.isBg) {
      if (bgVocalMode === 'always-hide') return false;
      if (bgVocalMode === 'auto' && !isStaticFullMode) {
        if (!getBgVocalState(line, currentTime, 'auto').visible) return false;
      }
    }

    if (mode === 'all') return true;
    if (isStaticFullMode) return line.text.trim() !== '';

    const activeGroup = effectiveActiveLyricIndices.length > 0
      ? effectiveActiveLyricIndices
      : (displayLyricIndex >= 0 && !isEmptyLyricLine(adjustedLyrics[displayLyricIndex]) ? [displayLyricIndex] : []);

    if (activeGroup.length === 0) return false;
    if (activeGroup.includes(idx)) return true;

    const firstAnchor = activeGroup[0];
    const lastAnchor = activeGroup[activeGroup.length - 1];

    if (mode === 'active-only' || mode === 'word-only') {
      return false;
    }

    if (mode === 'next-only') {
      const next = getContentIndexAtOffset(adjustedLyrics, lastAnchor, 1, bgVocalMode, currentTime);
      if (next !== -1 && idx === next) return true;
      if (line.isBg && next !== -1 && idx > firstAnchor && idx < next) return true;
      return false;
    }

    if (mode === 'previous-next') {
      const prev = getContentIndexAtOffset(adjustedLyrics, firstAnchor, -1, bgVocalMode, currentTime);
      const next = getContentIndexAtOffset(adjustedLyrics, lastAnchor, 1, bgVocalMode, currentTime);
      if ((prev !== -1 && idx === prev) || (next !== -1 && idx === next)) return true;
      if (
        line.isBg &&
        ((prev !== -1 && idx > prev && idx < firstAnchor) ||
          (next !== -1 && idx > lastAnchor && idx < next))
      ) {
        return true;
      }
      return false;
    }

    return true;
  }, [adjustedLyrics, displayLyricIndex, effectiveActiveLyricIndices, renderConfig.lyricDisplayMode, bgVocalMode, currentTime]);

  // --- Handlers ---

  const loadAudioFile = async (
    file: File,
    lyricFile?: File,
    activateInPlayer: boolean = true,
    keepExistingLyricsWhenAlone: boolean = false
  ) => {
    const newItemId = Math.random().toString(36).substr(2, 9);
    const shouldKeepLyrics = Boolean(
      keepExistingLyricsWhenAlone && !lyricFile && activateInPlayer && lyrics.length > 0
    );
    const preservedLyrics: LyricLine[] = shouldKeepLyrics ? lyrics : [];
    const preservedLyricFile: File | undefined = shouldKeepLyrics
      ? (currentTrackIndex >= 0 ? playlist[currentTrackIndex]?.lyricFile : undefined)
      : undefined;

    let url = '';
    if (activateInPlayer) {
      // Claim active track identity BEFORE updating state so in-flight callbacks / playlist sync
      // effects from the previous track cannot overwrite the new audio's state during async parsing.
      activeTrackIdRef.current = newItemId;

      // Cleanup old source
      if (audioSrc && audioSrc.startsWith('blob:')) {
        URL.revokeObjectURL(audioSrc);
      }

      url = URL.createObjectURL(file);
      setAudioSrc(url);
      setCurrentAudioFile(file);
      setDuration(0);
    }

    // Initial Fallback Metadata
    const fallbackMeta: AudioMetadata = {
      title: file.name.replace(/\.[^/.]+$/, ""),
      artist: 'Unknown Artist',
      coverUrl: file.type.startsWith('video/') && url ? url : null,
      ...(file.type.startsWith('video/') ? { backgroundType: 'video' as const } : {}),
    };
    if (activateInPlayer) {
      setMetadata(fallbackMeta);
    }

    let parsedLyrics: LyricLine[] = preservedLyrics;
    if (lyricFile) {
      try {
        const text = await lyricFile.text();
        const ext = lyricFile.name.split('.').pop()?.toLowerCase();
        parsedLyrics = parseLyricFileContent(text, lyricFile.name);
        if (activateInPlayer && parsedLyrics.some(l => l.words && l.words.length > 0)) {
          setRenderConfig(prev => ({ ...prev, highlightEffect: 'karaoke' }));
          toast.success(`${ext?.toUpperCase()} loaded with word-level timing! Karaoke mode enabled.`);
        }
      } catch (err) {
        console.error("Failed to parse lyrics in loadAudioFile:", err);
      }
    }

    const hasExplicitExternalLyrics = Boolean(lyricFile && parsedLyrics.length > 0);

    const newItem: PlaylistItem = {
      id: newItemId,
      audioFile: file,
      lyricFile: lyricFile ?? preservedLyricFile,
      parsedLyrics: parsedLyrics,
      metadata: fallbackMeta,
      duration: 0
    };

    // Helper: apply embedded lyrics text to state (only if no external lyric file was supplied;
    // embedded lyrics on the newly loaded audio take precedence over carried-over standalone lyrics)
    const applyEmbeddedLyrics = (lyricsText: string) => {
      if (hasExplicitExternalLyrics) return;
      const parsed = parseLyricFileContent(lyricsText, 'embedded.lrc');
      if (parsed.length === 0) return;

      const embeddedFile = new File([lyricsText], 'embedded.lrc', { type: 'text/plain' });

      setPlaylist(prev => prev.map(item => {
        if (item.id !== newItemId) return item;
        if (!shouldKeepLyrics && item.parsedLyrics && item.parsedLyrics.length > 0) return item;
        return { ...item, parsedLyrics: parsed, lyricFile: embeddedFile };
      }));

      if (activeTrackIdRef.current === newItemId) {
        setLyrics(curr => (!shouldKeepLyrics && curr && curr.length > 0 ? curr : parsed));
      }
    };

    // Extract metadata, embedded cover art, and embedded lyrics across all audio formats (MP3, WAV, AIFF, FLAC, OGG/Opus, M4A, WMA, etc.)
    if (!file.type.startsWith('video/')) {
      extractAudioMetadataAndCover(file, fallbackMeta.title, fallbackMeta.artist, hasExplicitExternalLyrics)
        .then(({ metadata: extractedMeta, embeddedLyrics }) => {
          if (activeTrackIdRef.current === newItemId) {
            setMetadata(prev => ({
              ...prev,
              title: extractedMeta.title,
              artist: extractedMeta.artist,
              album: extractedMeta.album ?? prev.album,
              coverUrl: prev.coverUrl || extractedMeta.coverUrl,
            }));
          }
          setPlaylist(prev => prev.map(item =>
            item.id === newItemId
              ? {
                  ...item,
                  metadata: {
                    ...item.metadata,
                    title: extractedMeta.title,
                    artist: extractedMeta.artist,
                    album: extractedMeta.album ?? item.metadata.album,
                    coverUrl: item.metadata.coverUrl || extractedMeta.coverUrl,
                  },
                }
              : item
          ));
          if (!hasExplicitExternalLyrics && embeddedLyrics) {
            applyEmbeddedLyrics(embeddedLyrics);
          }
        })
        .catch(e => console.warn('[EmbeddedCover] Metadata/cover extraction failed:', e));
    } else if (file.type.startsWith('video/') && activateInPlayer) {
      // If video, use it as background
      setIsBgVideoReady(false);
      const newMetadata: AudioMetadata = {
        ...fallbackMeta,
        coverUrl: url,
        backgroundType: 'video'
      };
      setMetadata(newMetadata);
      setPlaylist(prev => prev.map(item =>
        item.id === newItemId ? { ...item, metadata: newMetadata } : item
      ));
    }

    if (activateInPlayer) {
      // Reset play state & adapt A-B render range to the newly loaded media
      setLyrics(parsedLyrics);
      setLyricOffset(0);
      setIsPlaying(false);
      setCurrentTime(0);
      setAbPointA(null);
      setAbPointB(null);
      setRepeatMode(prev => (prev === 'ab' ? 'off' : prev));
      setRenderConfig(prev => ({
        ...prev,
        renderRangeStart: 0,
        renderRangeEnd: undefined,
      }));

      const targetIndex = playlist.length;
      setPlaylist(prev => [...prev, newItem]);
      setCurrentTrackIndex(targetIndex);
      setAudioElementKey(prev => prev + 1); // Fresh start for manually loaded audio too
      if (lyricsContainerRef.current) {
        lyricsContainerRef.current.scrollTop = 0;
      }
      if (audioRef.current) {
        audioRef.current.load();
      }
    } else {
      setPlaylist(prev => [...prev, newItem]);
    }
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Single audio replacement via button (1): keep currently loaded unsynced/predicted lyrics
      // if the user already loaded lyrics first (or is swapping audio versions for the same text),
      // unless the new audio file has no existing lyrics to keep.
      const keepLoadedLyrics =
        lyrics.length > 0 &&
        (isLyricsUnsynced(lyrics) || Boolean(getPredictedLyricsOriginKey(lyrics)));
      void loadAudioFile(file, undefined, true, keepLoadedLyrics);
    }
    // Allow re-upload
    e.target.value = '';
  };

  const handleMetadataUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      const isVideo = file.type.startsWith('video/');
      // Reset video ready state when changing background
      if (isVideo) setIsBgVideoReady(false);
      setMetadata(prev => ({ ...prev, coverUrl: url, backgroundType: isVideo ? 'video' : 'image' }));
    }
    // Allow re-upload
    e.target.value = '';
  };

  const loadLyricsFile = async (file: File) => {
    try {
      const text = await file.text();
      const ext = file.name.split('.').pop()?.toLowerCase();
      const parsedLyrics = parseLyricFileContent(text, file.name);

      // Auto-enable karaoke highlight if word-level data is detected
      if (parsedLyrics.some(l => l.words && l.words.length > 0)) {
        setRenderConfig(prev => ({ ...prev, highlightEffect: 'karaoke' }));
        toast.success(`${ext?.toUpperCase()} loaded with word-level timing! Karaoke mode enabled.`);
      }
      setLyrics(parsedLyrics);

      const targetId = activeTrackIdRef.current;
      setPlaylist(prev => prev.map((item, idx) =>
        (targetId ? item.id === targetId : idx === currentTrackIndex)
          ? { ...item, parsedLyrics, lyricFile: file }
          : item
      ));
    } catch (err) {
      console.error("Failed to parse lyrics:", err);
      toast.error("Failed to parse lyric file.");
    }
  };

  const handleLyricsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await loadLyricsFile(file);
    }
    // Allow re-upload
    e.target.value = '';
  };

  // Sync lyrics from playlist changes (e.g. loaded/deleted in Editor) — guarded by activeTrackIdRef
  // so mid-transition track loads never revert `lyrics` back to the previous playlist entry.
  useEffect(() => {
    if (currentTrackIndex !== -1 && playlist[currentTrackIndex]) {
      const track = playlist[currentTrackIndex];
      if (activeTrackIdRef.current && track.id !== activeTrackIdRef.current) {
        return;
      }
      // We prioritize parsedLyrics if available, otherwise clear
      // This ensures if user clears lyrics in editor, it reflects here immediately
      setLyrics(track.parsedLyrics || []);
    }
  }, [playlist, currentTrackIndex]);

  const loadFontFile = async (file: File) => {
    if (!window.FontFace || !document.fonts) {
      toast.error("Custom fonts are not supported in this browser.");
      return;
    }
    try {
      const url = URL.createObjectURL(file);

      // Use filename as a proxy for font name (no dependency needed)
      // Internal ID remains 'CustomFont' for consistent CSS usage
      const fontLabel = file.name.replace(/\.[^/.]+$/, "");
      const fontId = 'CustomFont';

      const font = new FontFace(fontId, `url(${url})`);
      await font.load();
      document.fonts.add(font);

      setCustomFontName(fontLabel);

      // Automatically activate the font in settings
      setRenderConfig(prev => ({ ...prev, fontFamily: fontId }));
      // setPreset('custom'); // Disabled to allow customized base presets

      toast.success(`Loaded font: ${fontLabel}`);
    } catch (err) {
      console.error("Failed to load font:", err);
      toast.error("Failed to load font file.");
    }
  };

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await loadFontFile(file);
    }
    // Allow re-upload
    e.target.value = '';
  };

  // Drag and Drop Event Handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPlaylistMode) return;
    dragCounter.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPlaylistMode) return;
    dragCounter.current--;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
      dragCounter.current = 0;
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const processIncomingFiles = async (files: File[]) => {
    if (files.length === 0) return;

    const mediaFiles: File[] = [];
    const lyricFiles: File[] = [];
    const fontFiles: File[] = [];
    const unsupportedFiles: File[] = [];

    const audioVideoExts: readonly string[] = AUDIO_VIDEO_EXTENSIONS;
    const lyricsExts: readonly string[] = LYRIC_FILE_EXTENSIONS;
    const fontExts = ['ttf', 'otf', 'woff', 'woff2'];

    files.forEach(file => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const mime = file.type || '';

      if (lyricsExts.includes(ext) || ext === 'json') {
        lyricFiles.push(file);
      } else if (fontExts.includes(ext)) {
        fontFiles.push(file);
      } else if (audioVideoExts.includes(ext) || mime.startsWith('audio/') || mime.startsWith('video/')) {
        mediaFiles.push(file);
      } else {
        unsupportedFiles.push(file);
      }
    });

    // Process fonts first
    if (fontFiles.length > 0) {
      for (const file of fontFiles) {
        await loadFontFile(file);
      }
    }

    // Pair audio/video files with lyric/sub/txt files (same-name prioritized, different-name supported)
    if (mediaFiles.length > 0) {
      const { pairs } = pairMediaAndLyricFiles(mediaFiles, lyricFiles);
      const keepLoadedLyricsOnSingleDrop =
        pairs.length === 1 &&
        !pairs[0].lyric &&
        lyrics.length > 0 &&
        (isLyricsUnsynced(lyrics) || Boolean(getPredictedLyricsOriginKey(lyrics)));
      for (let i = 0; i < pairs.length; i++) {
        await loadAudioFile(
          pairs[i].media,
          pairs[i].lyric,
          i === 0,
          i === 0 && keepLoadedLyricsOnSingleDrop
        );
      }
    } else if (lyricFiles.length > 0) {
      await loadLyricsFile(lyricFiles[lyricFiles.length - 1]);
    }

    if (unsupportedFiles.length > 0) {
      unsupportedFiles.forEach(file => {
        toast.error(`Unsupported file type: ${file.name}`);
      });
    }
  };

  const handleMediaAndLyricsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) as File[] : [];
    await processIncomingFiles(files);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPlaylistMode) return;
    setIsDragging(false);
    dragCounter.current = 0;

    const files = Array.from(e.dataTransfer.files) as File[];
    await processIncomingFiles(files);
  };

  // Reset drag and drop state when playlist mode is opened or closed
  useEffect(() => {
    setIsDragging(false);
    dragCounter.current = 0;
  }, [isPlaylistMode]);

  const handleChannelFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!window.FontFace || !document.fonts) {
        toast.error("Custom fonts are not supported in this browser.");
        return;
      }
      try {
        const url = URL.createObjectURL(file);
        const fontLabel = file.name.replace(/\.[^/.]+$/, "");
        const fontId = 'ChannelFont'; // Unique ID

        const font = new FontFace(fontId, `url(${url})`);
        await font.load();
        document.fonts.add(font);

        setCustomChannelFontName(fontLabel);
        setRenderConfig(prev => ({ ...prev, channelInfoFontFamily: fontId }));
        toast.success(`Loaded Channel font: ${fontLabel}`);
      } catch (err) {
        console.error("Failed to load font:", err);
        toast.error("Failed to load channel font file.");
      }
    }
    e.target.value = '';
  };

  const handleInfoFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!window.FontFace || !document.fonts) {
        toast.error("Custom fonts are not supported in this browser.");
        return;
      }
      try {
        const url = URL.createObjectURL(file);
        const fontLabel = file.name.replace(/\.[^/.]+$/, "");
        const fontId = 'InfoFont'; // Unique ID

        const font = new FontFace(fontId, `url(${url})`);
        await font.load();
        document.fonts.add(font);

        setCustomInfoFontName(fontLabel);
        setRenderConfig(prev => ({ ...prev, infoFontFamily: fontId }));
        toast.success(`Loaded Info font: ${fontLabel}`);
      } catch (err) {
        console.error("Failed to load font:", err);
        toast.error("Failed to load info font file.");
      }
    }
    e.target.value = '';
  };

  const playTrack = useCallback(async (index: number, autoPlay: boolean = true, playlistOverride?: PlaylistItem[]) => {
    const currentList = playlistOverride || playlist;
    if (index < 0 || index >= currentList.length) return;
    const track = currentList[index];
    activeTrackIdRef.current = track.id;

    // Cleanup old source if it's a blob URL
    if (audioSrc && audioSrc.startsWith('blob:')) {
      URL.revokeObjectURL(audioSrc);
    }

    // Stop current state to prevent animation loop issues during switch
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(track.duration || 0);
    setAudioElementKey(prev => prev + 1); // Force audio element remount for fresh state

    // Load Audio
    const url = URL.createObjectURL(track.audioFile);
    setAudioSrc(url);
    setCurrentAudioFile(track.audioFile);

    const isVideo = track.audioFile.type.startsWith('video/') || track.metadata.backgroundType === 'video';
    if (isVideo) {
      setIsBgVideoReady(false);
    }

    // Metadata - use cover art from track if available
    setMetadata({
      title: track.metadata.title,
      artist: track.metadata.artist,
      album: track.metadata.album,
      coverUrl: isVideo ? url : (track.metadata.coverUrl || null),
      backgroundType: isVideo ? 'video' : 'image'
    });

    // Reset Lyrics
    setLyrics([]);

    // Load Lyrics
    if (track.parsedLyrics && track.parsedLyrics.length > 0) {
      setLyrics(track.parsedLyrics);
      // Removed auto-set highlightEffect to prevent resetting user preference

    } else if (track.lyricFile) {
      try {
        const text = await track.lyricFile.text();
        if (activeTrackIdRef.current !== track.id) return;
        const parsed = parseLyricFileContent(text, track.lyricFile.name);
        setLyrics(parsed);
        setPlaylist(prev =>
          prev.map(item => (item.id === track.id ? { ...item, parsedLyrics: parsed } : item))
        );
      } catch (e) {
        console.error("Failed to load lyrics", e);
      }
    }

    setLyricOffset(0);
    setCurrentTrackIndex(index);
    setAbPointA(null);
    setAbPointB(null);
    setRepeatMode(prev => (prev === 'ab' ? 'off' : prev));
    setRenderConfig(prev => ({
      ...prev,
      renderRangeStart: 0,
      renderRangeEnd: undefined,
    }));
    // Reset Scroll Position
    if (lyricsContainerRef.current) {
      lyricsContainerRef.current.scrollTop = 0;
    }

    // Auto-play logic
    if (autoPlay) {
      // Small delay to allow audio element remount and src attachment
      setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.play().catch(e => console.log("Autoplay failed", e));
          setIsPlaying(true);
        }
      }, 150);
    } else {
      setIsPlaying(false);
      // Ensure we don't hold onto previous playing state
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
    }
  }, [playlist, audioSrc]);

  const playNextSong = useCallback(() => {
    if (playlist.length === 0) return;
    const nextIndex = (currentTrackIndex + 1) % playlist.length;
    playTrack(nextIndex);
  }, [playlist, currentTrackIndex, playTrack]);

  const playPreviousSong = useCallback(() => {
    if (playlist.length === 0) return;
    const prevIndex = (currentTrackIndex - 1 + playlist.length) % playlist.length;
    playTrack(prevIndex);
  }, [playlist, currentTrackIndex, playTrack]);

  const abLoopBounds = useMemo(() => {
    if (abPointA === null && abPointB === null) return null;
    if (abPointA !== null && abPointB !== null) {
      const start = Math.min(abPointA, abPointB);
      const end = Math.max(abPointA, abPointB);
      return end > start ? { start, end } : null;
    }
    if (abPointA !== null) {
      return duration > abPointA ? { start: abPointA, end: duration } : null;
    }
    return abPointB! > 0 ? { start: 0, end: abPointB! } : null;
  }, [abPointA, abPointB, duration]);

  const abLoopBoundsRef = useRef(abLoopBounds);
  abLoopBoundsRef.current = abLoopBounds;
  const repeatModeRef = useRef(repeatMode);
  repeatModeRef.current = repeatMode;

  const togglePlay = () => {
    if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        // If no audio source is loaded, start the first track if available; otherwise do nothing
        if (!audioSrc) {
          if (playlist.length > 0) {
            playTrack(0);
          }
          return;
        }
        if (repeatModeRef.current === 'ab' && abLoopBoundsRef.current) {
          const bounds = abLoopBoundsRef.current;
          const cur = audioRef.current.currentTime;
          if (cur < bounds.start || cur >= bounds.end) {
            audioRef.current.currentTime = bounds.start;
            setCurrentTime(bounds.start);
          }
        }
        audioRef.current.play().catch(console.error);
        setIsPlaying(true);
      }
    }
  };

  const stopPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      const targetTime =
        repeatModeRef.current === 'ab' && abLoopBoundsRef.current
          ? abLoopBoundsRef.current.start
          : 0;
      audioRef.current.currentTime = targetTime;
      setIsPlaying(false);
      setCurrentTime(targetTime);
    }
  }, []);

  const unloadCurrentAudio = useCallback(() => {
    stopPlayback();
    activeTrackIdRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (audioSrc && audioSrc.startsWith('blob:')) {
      URL.revokeObjectURL(audioSrc);
    }
    setIsPlaying(false);
    setAudioSrc(null);
    setCurrentAudioFile(null);
    setAudioElementKey(prev => prev + 1);
    setCurrentTime(0);
    setDuration(0);
    setLyrics([]);
    setCurrentTrackIndex(-1);
    setMetadata({ title: 'No Audio Loaded', artist: 'Select a file', coverUrl: null, backgroundType: 'image' });
  }, [stopPlayback, audioSrc]);

  // Jump immediately to Point A when Loop A-B is activated (or A/B bounds change) while playhead is outside [A, B)
  useEffect(() => {
    if (repeatMode !== 'ab' || isRendering || !abLoopBounds || !audioRef.current) return;
    const cur = audioRef.current.currentTime;
    if (cur < abLoopBounds.start || cur >= abLoopBounds.end) {
      audioRef.current.currentTime = abLoopBounds.start;
      setCurrentTime(abLoopBounds.start);
    }
  }, [repeatMode, abLoopBounds, isRendering]);

  useEffect(() => {
    if (!isPlaying || repeatMode !== 'ab' || isRendering || !abLoopBounds) return;
    let rafId = 0;
    const checkAbLoop = () => {
      const audio = audioRef.current;
      if (audio && !audio.paused && !audio.seeking && audio.currentTime >= abLoopBounds.end) {
        audio.currentTime = abLoopBounds.start;
        setCurrentTime(abLoopBounds.start);
      }
      rafId = requestAnimationFrame(checkAbLoop);
    };
    rafId = requestAnimationFrame(checkAbLoop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, repeatMode, isRendering, abLoopBounds]);

  const handleSetAbPoint = useCallback((point: 'A' | 'B', rawTime: number) => {
    if (isRendering || !duration || duration <= 0) return;
    const minGap = Math.min(0.05, duration);
    const t = Math.round(Math.max(0, Math.min(duration, rawTime)) * 1000) / 1000;

    if (point === 'A') {
      if (abPointB !== null && t >= abPointB) {
        if (Math.abs(t - abPointB) < minGap) {
          const clampedA = Math.round(Math.max(0, abPointB - minGap) * 1000) / 1000;
          setAbPointA(clampedA);
          toast.success(`Point A: ${formatFlexibleTimecode(clampedA, duration)}`, { id: 'ab-point' });
        } else {
          setAbPointA(abPointB);
          setAbPointB(t);
          toast.success(
            `A-B swapped: ${formatFlexibleTimecode(abPointB, duration)} → ${formatFlexibleTimecode(t, duration)}`,
            { id: 'ab-point' }
          );
        }
      } else {
        setAbPointA(t);
        toast.success(`Point A: ${formatFlexibleTimecode(t, duration)}`, { id: 'ab-point' });
      }
    } else {
      if (abPointA !== null && t <= abPointA) {
        if (Math.abs(t - abPointA) < minGap) {
          const clampedB = Math.round(Math.min(duration, abPointA + minGap) * 1000) / 1000;
          setAbPointB(clampedB);
          toast.success(`Point B: ${formatFlexibleTimecode(clampedB, duration)}`, { id: 'ab-point' });
        } else {
          setAbPointB(abPointA);
          setAbPointA(t);
          toast.success(
            `A-B swapped: ${formatFlexibleTimecode(t, duration)} → ${formatFlexibleTimecode(abPointA, duration)}`,
            { id: 'ab-point' }
          );
        }
      } else {
        setAbPointB(t);
        toast.success(`Point B: ${formatFlexibleTimecode(t, duration)}`, { id: 'ab-point' });
      }
    }
  }, [isRendering, duration, abPointA, abPointB, toast]);

  const handleClearAbPoints = useCallback(() => {
    setAbPointA(null);
    setAbPointB(null);
    setRepeatMode(prev => (prev === 'ab' ? 'off' : prev));
    toast.info('A-B points cleared', { id: 'ab-point' });
  }, [toast]);

  const toggleRepeat = () => {
    setRepeatMode(prev => {
      if (prev === 'off') return 'one';        // 1. Loop One
      if (prev === 'one') return 'ab';         // 2. Loop A-B
      if (prev === 'ab') return 'all';         // 3. Play All (Stop at End)
      if (prev === 'all') return 'all_repeat'; // 4. Play All (Loop Playlist)
      return 'off';                            // 5. Off
    });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  // Keep state in sync when fullscreen is toggled via Esc / browser UI too
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleDisplayDoubleClick = (e?: React.MouseEvent | React.TouchEvent | Event) => {
    if (isRendering) return;
    if (e && (e.target as HTMLElement).closest('.no-minimal-mode-toggle')) {
      return;
    }
    const newVal = !isMinimalMode;
    setIsMinimalMode(newVal);
    if (newVal) {
      setBypassAutoHide(true);
    }
    toast.success(`Minimal Mode: ${newVal ? 'On' : 'Off'}`, { id: 'minimal-mode' });
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      const t = audioRef.current.currentTime;
      if (repeatMode === 'ab' && !isRendering && abLoopBounds && t >= abLoopBounds.end) {
        audioRef.current.currentTime = abLoopBounds.start;
        setCurrentTime(abLoopBounds.start);
        return;
      }
      setCurrentTime(t);
    }
  };

  const seekPlayerToTime = useCallback((time: number) => {
    if (isRendering || !audioRef.current) return;
    const clamped = Math.max(0, duration > 0 ? Math.min(duration, time) : time);
    audioRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  }, [isRendering, duration]);

  const jumpToRelativeLyricLine = useCallback((direction: -1 | 1) => {
    if (isRendering || !audioRef.current) return;

    const navigableLines = shiftedLyrics
      .filter(l => !isEmptyLyricLine(l) && !(l.isBg && bgVocalMode === 'always-hide'))
      .slice()
      .sort((a, b) => a.time - b.time);

    if (navigableLines.length === 0) {
      toast.info('No lyrics loaded', { id: 'lyric-nav' });
      return;
    }

    const allZeroTimestamps = navigableLines.every(
      l => l.time === 0 && (l.endTime === undefined || l.endTime === 0)
    );
    if (allZeroTimestamps && navigableLines.length > 1) {
      toast.info('Lyrics have no timestamps', { id: 'lyric-nav' });
      return;
    }

    const liveTime = audioRef.current.currentTime;
    const eps = 0.02;

    let activeNavIdx = -1;
    for (let i = 0; i < navigableLines.length; i++) {
      if (navigableLines[i].time <= liveTime + eps) {
        activeNavIdx = i;
      } else {
        break;
      }
    }

    let targetLine: LyricLine | null = null;
    if (direction === 1) {
      if (activeNavIdx === -1) {
        targetLine = navigableLines[0];
      } else {
        const anchorTime = navigableLines[activeNavIdx].time;
        for (let i = activeNavIdx + 1; i < navigableLines.length; i++) {
          if (navigableLines[i].time > anchorTime + eps) {
            targetLine = navigableLines[i];
            break;
          }
        }
        if (!targetLine) {
          toast.info('Already at last lyric line', { id: 'lyric-nav' });
          return;
        }
      }
    } else {
      if (activeNavIdx <= 0) {
        const firstTime = Math.max(0, navigableLines[0].time);
        if (activeNavIdx === 0 && liveTime > firstTime + 0.5) {
          targetLine = navigableLines[0];
        } else {
          if (activeNavIdx === 0) {
            audioRef.current.currentTime = firstTime;
            setCurrentTime(firstTime);
          }
          toast.info('Already at first lyric line', { id: 'lyric-nav' });
          return;
        }
      } else {
        const anchorTime = navigableLines[activeNavIdx].time;
        for (let i = activeNavIdx - 1; i >= 0; i--) {
          if (navigableLines[i].time < anchorTime - eps) {
            targetLine = navigableLines[i];
            break;
          }
        }
        if (!targetLine) {
          targetLine = navigableLines[0];
        }
      }
    }

    const clampedTime = Math.max(0, duration > 0 ? Math.min(duration, targetLine.time) : targetLine.time);
    audioRef.current.currentTime = clampedTime;
    setCurrentTime(clampedTime);
    const preview = targetLine.text.trim();
    const shortText = preview.length > 44 ? `${preview.slice(0, 44)}…` : preview;
    toast.success(`${direction === -1 ? '↑' : '↓'} ${shortText || formatTime(clampedTime)}`, { id: 'lyric-nav' });
  }, [isRendering, shiftedLyrics, bgVocalMode, duration, toast]);

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  }, []);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVol = parseFloat(e.target.value);
    setVolume(newVol);
    if (audioRef.current) {
      audioRef.current.volume = newVol;
    }
    setIsMuted(newVol === 0);
  };

  const setVolumeToPosition = (clientX: number) => {
    if (!volumeBarRef.current) return;
    const rect = volumeBarRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const newVol = x / rect.width;

    setVolume(newVol);
    if (audioRef.current) {
      audioRef.current.volume = newVol;
    }
    setIsMuted(newVol === 0);
  };

  // --- Video Export Logic ---

  const handleExportVideo = async () => {
    if (!audioRef.current || !canvasRef.current) return;

    // Determine Render Scope
    const isPlaylistRender = renderConfig.renderMode === 'playlist' && playlist.length > 0;
    console.log(`[Render] Starting Export. Mode: ${renderConfig.renderMode}, Playlist Items: ${playlist.length}, IsPlaylistRender: ${isPlaylistRender}`);

    if (isPlaylistRender) {
      toast.success(`Starting Playlist Render (${playlist.length} songs)...`);
    } else {
      toast.success(`Starting Single Track Render...`);
    }
    const queue: {
      audioSrc: string;
      audioFile?: File | null;
      lyrics: LyricLine[];
      metadata: AudioMetadata;
      duration?: number;
      isFileSource?: boolean;
    }[] = [];

    if (isPlaylistRender) {
      // Build Queue from Playlist
      for (const item of playlist) {
        // Prepare lyrics
        let trackLyrics: LyricLine[] = [];
        if (item.parsedLyrics && item.parsedLyrics.length > 0) {
          trackLyrics = item.parsedLyrics;
        } else if (item.lyricFile) {
          try {
            const text = await item.lyricFile.text();
            trackLyrics = parseLyricFileContent(text, item.lyricFile.name);
          } catch (e) {
            console.error("Failed to parse lyrics for playlist item", e);
          }
        }

        // Apply automatic timestamp prediction for unsynced playlist tracks when enabled
        if (renderConfig.autoPredictTimestamps && trackLyrics.length > 0) {
          const itemKey = `${item.audioFile.name}:${item.audioFile.size}:${item.audioFile.lastModified}`;
          trackLyrics = await resolveExportTrackLyrics(item.audioFile, trackLyrics, itemKey);
        }

        // Apply custom censor audio if enabled in Render Settings
        let trackAudioFile: File | Blob = item.audioFile;
        if (renderConfig.useCustomCensorAudio && trackLyrics.length > 0) {
          try {
            const censored = await renderCensoredAudioWav(
              item.audioFile,
              trackLyrics,
              audioCensorConfig,
              customCensorSounds,
              item.metadata.title || item.audioFile.name
            );
            if (censored.regionsCount > 0) {
              trackAudioFile = censored.file;
            }
          } catch (e) {
            console.error('Failed to apply custom censor audio for playlist item:', e);
          }
        }

        // Prepare Audio URL
        const url = URL.createObjectURL(trackAudioFile);

        queue.push({
          audioSrc: url,
          audioFile: trackAudioFile instanceof File ? trackAudioFile : item.audioFile,
          lyrics: trackLyrics,
          metadata: item.metadata,
          isFileSource: true // Mark to revoke later
        });
      }
    } else {
      // Single Track (Current)
      if (!audioSrc) return;
      const singleBaseLyrics =
        renderConfig.autoPredictTimestamps && effectiveLyrics === lyrics
          ? await resolveExportTrackLyrics(currentAudioFile || audioSrc, lyrics, currentAudioCacheKey)
          : effectiveLyrics;
      const singleShifted = shiftLyricsWithWords(singleBaseLyrics, lyricOffset);
      const singleLyrics =
        renderConfig.lyricDisplayMode === 'word-only' && !isSpecialPreset(preset)
          ? expandLyricsToWordLines(singleShifted, duration)
          : singleShifted;

      let singleAudioSrc = audioSrc;
      let singleAudioFile = currentAudioFile;
      let singleIsFileSource = false;
      if (renderConfig.useCustomCensorAudio && singleShifted.length > 0) {
        try {
          const baseBlob: Blob | null = currentAudioFile || (await fetch(audioSrc).then(r => r.blob()));
          if (baseBlob) {
            const censored = await renderCensoredAudioWav(
              baseBlob,
              singleShifted,
              audioCensorConfig,
              customCensorSounds,
              metadata.title || currentAudioFile?.name || 'audio'
            );
            if (censored.regionsCount > 0) {
              singleAudioSrc = URL.createObjectURL(censored.blob);
              singleAudioFile = censored.file;
              singleIsFileSource = true;
            }
          }
        } catch (e) {
          console.error('Failed to apply custom censor audio:', e);
          toast.error('Custom Censor Audio failed; falling back to original audio.');
        }
      }

      queue.push({
        audioSrc: singleAudioSrc,
        audioFile: singleAudioFile,
        lyrics: isSpecialPreset(preset) && lyricOffset !== 0 ? singleShifted : singleLyrics,
        metadata: metadata,
        isFileSource: singleIsFileSource
      });
    }

    if (queue.length === 0) return;

    const previewRange = !isPlaylistRender ? resolveRenderRange(renderConfig, duration) : null;
    const rangeNotice = previewRange?.enabled
      ? `\nTime Range (A - B): ${formatFlexibleTimecode(previewRange.startTime, duration)} → ${formatFlexibleTimecode(previewRange.endTime, duration)} (${formatFlexibleTimecode(previewRange.clipDuration, duration)})`
      : '';

    // Confirm
    const confirmMsg = isPlaylistRender
      ? `Start rendering ALL ${queue.length} songs from the playlist? This will result in one continuous video.`
      : `Start rendering ${aspectRatio} (${resolution}) video? ${previewRange?.enabled ? 'This will record the selected A - B range in realtime.' : 'This will play the song from start to finish.'}${rangeNotice}`;

    const isConfirmed = await confirm(`${confirmMsg}\n\nPlease do not switch tabs during rendering.`, "Start Rendering?");
    if (!isConfirmed) {
      // Cleanup generated URLs if aborted immediately
      if (isPlaylistRender) queue.forEach(q => q.isFileSource && URL.revokeObjectURL(q.audioSrc));
      return;
    }

    setShowRenderSettings(false);
    setIsRendering(true);
    setRenderProgress(0);

    // Create new abort signal for this render session
    const currentAbortSignal = { aborted: false };
    abortRenderRef.current = currentAbortSignal;

    // Stop and Reset
    stopPlayback();
    setRepeatMode('off');

    // Stop auto-hide immediately and bypass it during render
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    setIsMouseIdle(false);
    setBypassAutoHide(true);

    // Pause background video in web view to prevent interference with render
    if (bgVideoRef.current) {
      bgVideoRef.current.pause();
    }

    const audioEl = audioRef.current;

    // Capture current preset to use inside the loop based on initial state
    const currentPreset = preset;

    // 1. Preload Images & Videos (Global Resources)
    const imageMap = new Map<string, HTMLImageElement>();
    const videoMap = new Map<string, HTMLVideoElement>();
    const audioMap = new Map<string, HTMLAudioElement>();
    const loadPromises: Promise<void>[] = [];

    // Helper Loaders
    const loadImg = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => { imageMap.set(id, img); resolve(); };
        img.onerror = () => resolve();
        img.src = url;
      });
    };

    const loadVid = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const vid = document.createElement('video');
        vid.crossOrigin = "anonymous";
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        let resolved = false;
        const safeResolve = () => { if (!resolved) { resolved = true; videoMap.set(id, vid); resolve(); } };
        vid.oncanplay = () => { if (!resolved) { vid.currentTime = 0.001; } };
        vid.onseeked = () => safeResolve();
        vid.onerror = () => { console.warn("Failed to load video:", url); safeResolve(); };
        setTimeout(() => safeResolve(), 5000);
        vid.src = url;
        vid.load();
      });
    };

    const loadAudio = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const aud = document.createElement('audio');
        aud.crossOrigin = "anonymous";
        aud.onloadedmetadata = () => { audioMap.set(id, aud); resolve(); };
        aud.onerror = () => resolve();
        aud.src = url;
      });
    };

    // Preload Visual Slides (Global)
    visualSlides.forEach(s => {
      if (s.type === 'video') loadPromises.push(loadVid(s.id, s.url));
      else if (s.type === 'audio') loadPromises.push(loadAudio(s.id, s.url));
      else loadPromises.push(loadImg(s.id, s.url));
    });

    // Load Channel Info Image
    if (renderConfig.showChannelInfo) {
      if (renderConfig.channelInfoImage) {
        loadPromises.push(loadImg('__channel_info__', renderConfig.channelInfoImage));
      }
      // Load SVG Text if applicable
      if (renderConfig.channelInfoText) {
        const txt = renderConfig.channelInfoText.trim();
        // Check if it contains SVG tag
        if (/<svg[\s\S]*?>/i.test(txt)) {
          try {
            // Measure the content to generate correct SVG dimensions
            const measureEl = document.createElement('div');
            measureEl.style.position = 'absolute';
            measureEl.style.visibility = 'hidden';
            measureEl.style.whiteSpace = 'nowrap';
            measureEl.style.fontFamily = 'sans-serif';
            measureEl.style.fontWeight = 'bold';
            measureEl.style.fontSize = '100px'; // High res for quality
            measureEl.style.display = 'inline-flex';
            measureEl.style.alignItems = 'center';
            measureEl.style.gap = '0.25em';
            measureEl.innerHTML = txt;

            // Adjust SVG children styling for measurement matching App.tsx
            const svgs = measureEl.getElementsByTagName('svg');
            for (let i = 0; i < svgs.length; i++) {
              svgs[i].style.width = 'auto';
              svgs[i].style.height = '1.5em';
            }

            document.body.appendChild(measureEl);
            const { width, height } = measureEl.getBoundingClientRect();
            document.body.removeChild(measureEl);

            // Construct SVG with foreignObject
            const svgString = `
              <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
                <foreignObject width="100%" height="100%">
                  <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: sans-serif; font-weight: bold; font-size: 100px; color: white; display: inline-flex; align-items: center; gap: 0.25em; white-space: nowrap;">
                    <style>svg { width: auto; height: 1.5em; }</style>
                    ${txt}
                  </div>
                </foreignObject>
              </svg>
            `;

            // Encode
            const encoded = window.btoa(encodeURIComponent(svgString).replace(/%([0-9A-F]{2})/g,
              function toSolidBytes(_match, p1) {
                return String.fromCharCode(parseInt(p1, 16));
              }));
            const dataUrl = `data:image/svg+xml;base64,${encoded}`;
            loadPromises.push(loadImg('__channel_info_text_svg__', dataUrl));
          } catch (e) { console.warn("Failed to process SVG channel info", e); }
        }
      }
    }
    // Load Custom Background Image
    if (renderConfig.backgroundSource === 'image' && renderConfig.backgroundImage) {
      loadPromises.push(loadImg('__custom_bg__', renderConfig.backgroundImage));
    }
    // Load Custom Background Video
    if (renderConfig.backgroundSource === 'video' && renderConfig.backgroundVideo) {
      loadPromises.push(loadVid('__custom_bg_video__', renderConfig.backgroundVideo));
    }

    // Load Floating Notes Media
    if (renderConfig.showFloatingNotes && renderConfig.floatingNotesMedia) {
      if (renderConfig.floatingNotesMediaType === 'video') {
        loadPromises.push(loadVid('__floating_notes_media__', renderConfig.floatingNotesMedia));
      } else {
        loadPromises.push(loadImg('__floating_notes_media__', renderConfig.floatingNotesMedia));
      }
    }

    loadPromises.push(preloadSpecialPresetAssets(currentPreset, renderConfig));
    loadPromises.push(
      preloadFontsForRender({
        preset: currentPreset,
        renderConfig,
        extraTracks: queue,
      })
    );

    await Promise.all(loadPromises);

    if (currentAbortSignal.aborted) {
      setIsRendering(false);
      if (isPlaylistRender) queue.forEach(q => q.isFileSource && URL.revokeObjectURL(q.audioSrc));
      return;
    }

    // 3. Setup Audio Mixing & Recording
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(renderFps); // Use selected FPS for capture stream

    let audioStream: MediaStream | null = null;
    try {
      // @ts-ignore
      if (audioEl.captureStream) audioStream = audioEl.captureStream();
      // @ts-ignore
      else if (audioEl.mozCaptureStream) audioStream = audioEl.mozCaptureStream();
      else throw new Error("Audio capture not supported");
    } catch (e) {
      toast.error("Your browser does not support audio capture for recording.");
      setIsRendering(false);
      return;
    }

    // Disconnect visualizer audio before creating export AudioContext
    disconnectVisualizerAudio();

    const audioContext = getSharedAudioContext();
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    const mixerDest = audioContext.createMediaStreamDestination();

    // Connect Source to Mixer
    const source = getOrCreateMediaElementSource(audioEl, audioContext);
    source.disconnect(); // Disconnect anything previous to guarantee clean slate
    source.connect(mixerDest);

    // Create analyser for visualization in export (tap the source → analyser → destination)
    let exportAnalyser: AnalyserNode | null = null;
    let exportFreqBuf: Uint8Array | null = null;
    let exportWaveBuf: Uint8Array | null = null;
    if (renderConfig.showVisualization || isSpecialPreset(currentPreset)) {
      exportAnalyser = audioContext.createAnalyser();
      exportAnalyser.fftSize = 512;
      exportAnalyser.smoothingTimeConstant = 0.8;
      source.connect(exportAnalyser);
      exportFreqBuf = new Uint8Array(exportAnalyser.frequencyBinCount);
      exportWaveBuf = new Uint8Array(exportAnalyser.frequencyBinCount);
    }

    // Connect Preloads
    videoMap.forEach((vidElement) => {
      vidElement.muted = true;
      const src = getOrCreateMediaElementSource(vidElement, audioContext);
      src.disconnect();
      src.connect(mixerDest);
    });
    const audioGainMap = new Map<string, GainNode>();
    audioMap.forEach((audElement, id) => {
      // Keep unmuted — Web Audio graph controls audibility via gain (muted attr blocks source output)
      audElement.muted = false;
      const src = getOrCreateMediaElementSource(audElement, audioContext);
      src.disconnect();
      const gain = audioContext.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(mixerDest);
      audioGainMap.set(id, gain);
    });

    if (mixerDest.stream.getAudioTracks().length > 0) {
      stream.addTrack(mixerDest.stream.getAudioTracks()[0]);
    } else if (audioStream) {
      stream.addTrack(audioStream.getAudioTracks()[0]);
    }

    // Setup MediaRecorder
    const getPreferredMimeType = () => {
      if (renderCodec !== 'auto' && MediaRecorder.isTypeSupported(renderCodec)) return renderCodec;
      const types = [
        'video/webm; codecs=vp9,opus', 'video/webm; codecs=vp9', 'video/webm; codecs=av1',
        'video/mp4; codecs="av01.0.05M.08"', 'video/mp4; codecs="avc1.4D401E, mp4a.40.2"',
        'video/mp4; codecs="avc1.64001E, mp4a.40.2"', 'video/mp4', 'video/webm'
      ];
      for (const t of types) { if (MediaRecorder.isTypeSupported(t)) return t; }
      return 'video/webm';
    };

    const mimeType = getPreferredMimeType();
    const baseBitrate = resolution === '1080p' ? 8000000 : 4000000;
    const fpsMultiplier = renderFps > 30 ? 1.5 : 1.0;
    const qualityMultiplier = renderQuality === 'high' ? 2.0 : renderQuality === 'low' ? 0.5 : 1.0;
    const presetBitrateMult = getSpecialPreset(currentPreset)?.bitrateMultiplier ?? 1.0;
    const bitrate = Math.round(baseBitrate * fpsMultiplier * qualityMultiplier * presetBitrateMult);

    const mediaRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
    mediaRecorderRef.current = mediaRecorder;

    const chunks: Blob[] = [];
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      if (!currentAbortSignal.aborted) {
        const blob = new Blob(chunks, { type: mimeType });
        const downloadBlob = (blobToDownload: Blob) => {
          const url = URL.createObjectURL(blobToDownload);
          const a = document.createElement('a');
          a.href = url;
          const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
          const rangeSuffix = currentTrackRange.enabled
            ? `_${formatRangeForFilename(currentTrackRange.startTime, currentTrackRange.endTime, currentRenderDuration)}`
            : '';
          const filename = isPlaylistRender
            ? `Playlist_${queue.length}_Songs_${aspectRatio.replace(':', '-')}.${ext}`
            : `${queue[0].metadata.title || 'video'}${rangeSuffix}_${aspectRatio.replace(':', '-')}.${ext}`;

          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        };

        if (mimeType.includes('webm')) {
          downloadBlob(blob);
        } else {
          downloadBlob(blob);
        }
      } else {
        console.log("Render aborted");
      }

      // Cleanup
      audioContext.close();
      setIsRendering(false);
      setAudioElementKey(prev => prev + 1);
      if (isPlaylistRender) queue.forEach(q => q.isFileSource && URL.revokeObjectURL(q.audioSrc));
    };

    // --- RENDER ORCHESTRATION ---

    let queueIndex = 0;
    // Mutable Rendering State
    let currentRenderLyrics: LyricLine[] = [];
    let currentRenderMetadata: AudioMetadata = metadata;
    let currentRenderDuration = 0;
    let currentTrackRange = { enabled: false, startTime: 0, endTime: 0, clipDuration: 0 };
    let currentSpecialAnalyzedAudio: AnalyzedTrackAudio | null = null;
    const specialSmoothBars = new Float32Array(SPECIAL_VIDEO_BUCKETS);

    // Render Loop (Frame Drawer)
    let lastRenderTime = 0;
    const renderInterval = 1000 / renderFps; // Will be 1000/60 approx 16.6ms if 60FPS selected

    const renderFrameLoop = (now: number) => {
      if (currentAbortSignal.aborted) return;

      if (mediaRecorder.state === 'recording' || mediaRecorder.state === 'paused') {
        requestAnimationFrame(renderFrameLoop);
      }

      const elapsed = now - lastRenderTime;
      if (elapsed < renderInterval) return;
      lastRenderTime = now - (elapsed % renderInterval);

      const t = audioEl.currentTime;

      // Current Song Progress for UI (Overall for Playlist or A-B Range)
      if (currentRenderDuration > 0) {
        const songProgress = currentTrackRange.enabled
          ? Math.max(0, Math.min(1, (t - currentTrackRange.startTime) / Math.max(0.001, currentTrackRange.clipDuration)))
          : t / currentRenderDuration;
        if (isPlaylistRender) {
          const overallProgress = ((queueIndex + songProgress) / queue.length) * 100;
          setRenderProgress(overallProgress);
        } else {
          setRenderProgress(songProgress * 100);
        }
      }

      // Sync Backgrounds/Videos
      videoMap.forEach((v, id) => {
        if (id === 'background' || id === '__custom_bg_video__' || id === '__floating_notes_media__') {
          const vidDuration = v.duration || 1;
          const targetTime = t % vidDuration;
          // Handle Loop Wrap-around and Drift
          let drift = Math.abs(v.currentTime - targetTime);
          if (targetTime < v.currentTime && (v.currentTime - targetTime) > vidDuration / 2) {
            v.currentTime = targetTime;
          } else if (drift > 0.5) { // Increased tolerance
            v.currentTime = targetTime;
          }
          if (v.paused) v.play().catch(() => { });
        } else {
          const s = visualSlides.find(sl => sl.id === id);
          if (s) {
            if (t >= s.startTime && t < s.endTime) {
              const speed = s.playbackRate || 1;
              let rel = ((t - s.startTime) * speed) + (s.mediaStartOffset || 0);

              // Auto-Loop Logic: If render time exceeds source duration, wrap it
              const sourceDuration = s.mediaDuration || v.duration;
              if (sourceDuration && sourceDuration > 0 && rel >= sourceDuration) {
                rel = rel % sourceDuration;
              }

              if (Math.abs(v.playbackRate - speed) > 0.01) v.playbackRate = speed;

              if (Math.abs(v.currentTime - rel) > 0.5) v.currentTime = rel;
              const shouldMute = s.isMuted !== false;
              if (v.muted !== shouldMute) v.muted = shouldMute;
              if (v.paused) v.play().catch(() => { });
            } else {
              if (!v.paused) v.pause();
              if (!v.muted) v.muted = true;
            }
          }
        }
      });

      // Sync Audio Slides
      audioMap.forEach((a, id) => {
        const s = visualSlides.find(sl => sl.id === id);
        const gain = audioGainMap.get(id);
        if (s && gain) {
          const layer = s.layer || 0;
          const isLayerVisible = renderConfig.layerVisibility?.audio?.[layer] !== false;

          if (isLayerVisible && t >= s.startTime && t < s.endTime && s.isMuted !== true) {
            const speed = s.playbackRate || 1;
            const rel = ((t - s.startTime) * speed) + (s.mediaStartOffset || 0);

            if (Math.abs(a.playbackRate - speed) > 0.01) a.playbackRate = speed;

            if (Math.abs(a.currentTime - rel) > 0.5) a.currentTime = rel;
            const targetVol = s.volume !== undefined ? s.volume : 1;
            if (Math.abs(gain.gain.value - targetVol) > 0.01) gain.gain.value = targetVol;
            if (a.paused) a.play().catch(() => { });
          } else {
            if (!a.paused) a.pause();
            if (gain.gain.value !== 0) gain.gain.value = 0;
          }
        }
      });

      if (ctx) {
        // Read visualization data if enabled
        if (exportAnalyser && exportFreqBuf && exportWaveBuf) {
          exportAnalyser.getByteFrequencyData(exportFreqBuf as any);
          exportAnalyser.getByteTimeDomainData(exportWaveBuf as any);
        }

        const specialAudioData = isSpecialPreset(currentPreset)
          ? {
              staticPeaks: currentSpecialAnalyzedAudio?.staticPeaks ?? null,
              liveBars: currentSpecialAnalyzedAudio?.audioBuffer
                ? computeWindowBarsFromAudioBuffer(
                    currentSpecialAnalyzedAudio.audioBuffer,
                    t,
                    SPECIAL_VIDEO_BUCKETS,
                    specialSmoothBars
                  )
                : null,
              audioInfoLine: currentSpecialAnalyzedAudio?.audioInfoLine ?? '',
            }
          : undefined;

        drawCanvasFrame(
          ctx,
          canvas.width,
          canvas.height,
          t,
          currentRenderLyrics,
          currentRenderMetadata,
          visualSlides,
          imageMap, // Must contain cover!
          videoMap,
          currentPreset,
          customFontName,
          renderConfig.fontSizeScale,
          renderConfig.backgroundBlurStrength > 0, // Should be isBlurEnabled
          currentRenderDuration,
          renderConfig,
          renderConfig.renderMode === 'current' || (queueIndex === queue.length - 1),
          renderConfig.renderMode === 'current' || (queueIndex === 0),
          exportFreqBuf as any,
          exportWaveBuf as any,
          specialAudioData
        );
      }
    };


    const processNextTrack = async () => {
      if (currentAbortSignal.aborted) {
        mediaRecorder.stop();
        return;
      }

      if (queueIndex >= queue.length) {
        // Add a small tail of silence/freeze for full-song renders; stop right at Point B for A-B trims
        if (!currentTrackRange.enabled) {
          await new Promise(r => setTimeout(r, 500));
        }
        mediaRecorder.stop();
        return;
      }

      const track = queue[queueIndex];

      // Pause recording while loading assets/buffering to avoid black frames/gaps
      if (mediaRecorder.state === 'recording') {
        mediaRecorder.pause();
      }

      // 1. Update State
      currentRenderLyrics = track.lyrics;
      currentRenderMetadata = track.metadata; // Update local ref
      currentRenderDuration = 0;

      // Update global index for UI consistency if needed
      if (isPlaylistRender) {
        setCurrentTrackIndex(queueIndex);
      }

      // Update Metadata in Background if possible to show progress in UI?
      // Setting state might be risky if unmounted, but we are in App.
      // setMetadata(track.metadata); 

      // 2. Load Cover Art into imageMap
      if (track.metadata.coverUrl) {
        if (track.metadata.backgroundType === 'video') {
          // Ensure background video is loaded in videoMap
          // Note: if queue has different videos, we might overwrite 'background' key.
          // This is fine as we process sequentially.
          await loadVid('background', track.metadata.coverUrl);
        } else {
          await loadImg('cover', track.metadata.coverUrl);
        }
      }

      if (isSpecialPreset(currentPreset)) {
        const cacheKey = track.audioFile
          ? `${track.audioFile.name}:${track.audioFile.size}:${track.audioFile.lastModified}`
          : track.audioSrc;
        currentSpecialAnalyzedAudio = await getOrAnalyzeTrackAudio(
          cacheKey,
          track.audioFile || track.audioSrc
        );
        specialSmoothBars.fill(0);
      } else {
        currentSpecialAnalyzedAudio = null;
      }

      // 3. Load Audio
      // We pause first to be safe
      audioEl.pause();
      audioEl.src = track.audioSrc;
      audioEl.load();

      // Wait for ready
      await new Promise<void>((resolve) => {
        const onCanPlay = () => {
          audioEl.removeEventListener('canplay', onCanPlay);
          resolve();
        };
        audioEl.addEventListener('canplay', onCanPlay);
        // Fallback if cached
        if (audioEl.readyState >= 3) onCanPlay();
      });

      currentRenderDuration = audioEl.duration;
      currentTrackRange = !isPlaylistRender
        ? resolveRenderRange(renderConfig, currentRenderDuration)
        : { enabled: false, startTime: 0, endTime: currentRenderDuration, clipDuration: currentRenderDuration };

      if (currentTrackRange.enabled && currentTrackRange.startTime > 0) {
        await new Promise<void>((resolve) => {
          let resolved = false;
          const finish = () => {
            if (resolved) return;
            resolved = true;
            audioEl.removeEventListener('seeked', finish);
            resolve();
          };
          audioEl.addEventListener('seeked', finish);
          audioEl.currentTime = currentTrackRange.startTime;
          setTimeout(finish, 1000);
        });
      }

      // 4. Play and Record
      if (mediaRecorder.state === 'inactive') {
        if (audioContext.state === 'suspended') await audioContext.resume();
        mediaRecorder.start();
        requestAnimationFrame(renderFrameLoop);
      } else if (mediaRecorder.state === 'paused') {
        mediaRecorder.resume();
      }
      await audioEl.play();

      // Wait for end (or Point B cutoff when A-B range is active)
      await new Promise<void>((resolve) => {
        let finished = false;
        let rafId = 0;
        const cleanupAndResolve = () => {
          if (finished) return;
          finished = true;
          audioEl.removeEventListener('ended', onEnded);
          audioEl.removeEventListener('timeupdate', onCheckCutoff);
          if (rafId) cancelAnimationFrame(rafId);
          resolve();
        };
        const onEnded = () => cleanupAndResolve();
        const onCheckCutoff = () => {
          if (currentAbortSignal.aborted) {
            cleanupAndResolve();
            return;
          }
          if (currentTrackRange.enabled && audioEl.currentTime >= currentTrackRange.endTime) {
            audioEl.pause();
            cleanupAndResolve();
          }
        };
        const pollCutoff = () => {
          if (finished) return;
          onCheckCutoff();
          if (!finished) {
            rafId = requestAnimationFrame(pollCutoff);
          }
        };
        audioEl.addEventListener('ended', onEnded);
        if (currentTrackRange.enabled) {
          audioEl.addEventListener('timeupdate', onCheckCutoff);
          rafId = requestAnimationFrame(pollCutoff);
        }
      });

      // 5. Next
      queueIndex++;
      await processNextTrack();
    };


    // Start Processing Queue
    console.log(`[Render] Queue prepared with ${queue.length} items.`);
    if (queue.length === 0) {
      toast.error("Render queue is empty!");
      setIsRendering(false);
      return;
    }

    // Explicitly start from index 0
    queueIndex = 0;
    await processNextTrack();

  };

  // --- FFmpeg WASM Video Export Logic ---
  const handleExportVideoFFmpeg = async () => {
    if (!canvasRef.current) return;

    // Determine Render Scope  
    const isPlaylistRender = renderConfig.renderMode === 'playlist' && playlist.length > 0;
    console.log(`[FFmpeg Render] Mode: ${renderConfig.renderMode}, Playlist: ${playlist.length}, IsPlaylist: ${isPlaylistRender}`);

    // Get audio file - need the actual File object for FFmpeg
    let audioFile: File | Blob | null = null;
    let lyricsToRender =
      isSpecialPreset(preset) && lyricOffset !== 0
        ? shiftLyricsWithWords(effectiveLyrics, lyricOffset)
        : adjustedLyrics;
    let metadataToRender = metadata;

    if (isPlaylistRender && playlist.length > 0) {
      // For playlist, we'll render the first track (full playlist support can be added later)
      audioFile = playlist[0].audioFile;
      lyricsToRender = playlist[0].parsedLyrics || [];
      metadataToRender = playlist[0].metadata;
    } else if (playlist.length > 0 && currentTrackIndex >= 0) {
      audioFile = playlist[currentTrackIndex].audioFile;
    } else if (currentAudioFile) {
      audioFile = currentAudioFile;
    } else if (audioSrc) {
      try {
        const res = await fetch(audioSrc);
        audioFile = await res.blob();
      } catch (e) {
        console.error("FFmpeg: Failed to fetch audio blob", e);
        toast.error('Failed to load audio source for rendering.');
        return;
      }
    } else {
      toast.error('Please load an audio file first.');
      return;
    }

    if (!audioFile) {
      toast.error('No audio file available for FFmpeg export.');
      return;
    }

    // Check FFmpeg availability
    if (!isFFmpegAvailable()) {
      toast.error('FFmpeg requires SharedArrayBuffer. Please ensure proper server headers (COOP/COEP) or use MediaRecorder instead.');
      return;
    }

    // Confirm
    const ffmpegRange = !isPlaylistRender ? resolveRenderRange(renderConfig, duration) : null;
    const ffmpegRangeNotice = ffmpegRange?.enabled
      ? `\nTime Range (A - B): ${formatFlexibleTimecode(ffmpegRange.startTime, duration)} → ${formatFlexibleTimecode(ffmpegRange.endTime, duration)} (${formatFlexibleTimecode(ffmpegRange.clipDuration, duration)})`
      : '';
    const confirmMsg = `Start FFmpeg rendering at ${resolution} (${aspectRatio})?${ffmpegRangeNotice}\n\nThis uses frame-by-frame capture for higher quality. Rendering may take several minutes.`;
    const isConfirmed = await confirm(confirmMsg, "Start FFmpeg Rendering?");
    if (!isConfirmed) return;

    setShowRenderSettings(false);
    setIsRendering(true);
    setRenderProgress(0);
    setFfmpegRenderStage('Initializing...');

    // Create new abort signal
    const currentAbortSignal = { aborted: false };
    abortRenderRef.current = currentAbortSignal;

    // Stop playback
    stopPlayback();

    // Prepare canvas dimensions
    const canvas = canvasRef.current;
    const { w, h } = getCanvasDimensions();
    canvas.width = w;
    canvas.height = h;

    // Preload resources (images/videos used in visual slides)
    const imageMap = new Map<string, HTMLImageElement>();
    const videoMap = new Map<string, HTMLVideoElement>();

    // Load visual slides
    const loadPromises: Promise<void>[] = [];

    const loadImg = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => { imageMap.set(id, img); resolve(); };
        img.onerror = () => resolve();
        img.src = url;
      });
    };

    const loadVid = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const vid = document.createElement('video');
        vid.crossOrigin = "anonymous";
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        let resolved = false;
        const safeResolve = () => { if (!resolved) { resolved = true; videoMap.set(id, vid); resolve(); } };
        vid.oncanplay = () => { if (!resolved) { vid.currentTime = 0.001; } };
        vid.onseeked = () => safeResolve();
        vid.onerror = () => { console.warn("Failed to load video:", url); safeResolve(); };
        setTimeout(() => safeResolve(), 5000);
        vid.src = url;
        vid.load();
      });
    };

    // Preload visual slides
    visualSlides.forEach(s => {
      if (s.type === 'video') loadPromises.push(loadVid(s.id, s.url));
      else if (s.type !== 'audio') loadPromises.push(loadImg(s.id, s.url));
    });

    // Load cover art
    if (metadataToRender.coverUrl) {
      if (metadataToRender.backgroundType === 'video') {
        loadPromises.push(loadVid('background', metadataToRender.coverUrl));
      } else {
        loadPromises.push(loadImg('cover', metadataToRender.coverUrl));
      }
    }

    // Load custom background
    if (renderConfig.backgroundSource === 'image' && renderConfig.backgroundImage) {
      loadPromises.push(loadImg('__custom_bg__', renderConfig.backgroundImage));
    }
    if (renderConfig.backgroundSource === 'video' && renderConfig.backgroundVideo) {
      // Optimization: use existing video ref if available and matching
      if (bgVideoRef.current && bgVideoRef.current.currentSrc && !bgVideoRef.current.error) {
        // Use the existing element directly
        videoMap.set('__custom_bg_video__', bgVideoRef.current);
        console.log("WebCodecs: Re-using existing background video element");
      } else {
        loadPromises.push(loadVid('__custom_bg_video__', renderConfig.backgroundVideo));
      }
    }
    if (renderConfig.backgroundSource === 'video' && renderConfig.backgroundVideo) {
      // Optimization: use existing video ref if available and matching
      if (bgVideoRef.current && bgVideoRef.current.currentSrc && !bgVideoRef.current.error) {
        // Use the existing element directly
        videoMap.set('__custom_bg_video__', bgVideoRef.current);
        console.log("FFmpeg: Re-using existing background video element");
      } else {
        loadPromises.push(loadVid('__custom_bg_video__', renderConfig.backgroundVideo));
      }
    }

    // Load channel info
    if (renderConfig.showChannelInfo && renderConfig.channelInfoImage) {
      loadPromises.push(loadImg('__channel_info__', renderConfig.channelInfoImage));
    }

    // Load Floating Notes Media
    if (renderConfig.showFloatingNotes && renderConfig.floatingNotesMedia) {
      if (renderConfig.floatingNotesMediaType === 'video') {
        loadPromises.push(loadVid('__floating_notes_media__', renderConfig.floatingNotesMedia));
      } else {
        loadPromises.push(loadImg('__floating_notes_media__', renderConfig.floatingNotesMedia));
      }
    }

    loadPromises.push(preloadSpecialPresetAssets(preset, renderConfig));

    await Promise.all(loadPromises);

    if (currentAbortSignal.aborted) {
      setIsRendering(false);
      return;
    }

    try {
      if (isPlaylistRender) {
        // Build tracks for playlist renderer
        const tracks = [];
        for (let tIdx = 0; tIdx < playlist.length; tIdx++) {
          const item = playlist[tIdx];
          let trackLyrics: LyricLine[] = [];
          if (item.parsedLyrics && item.parsedLyrics.length > 0) {
            trackLyrics = item.parsedLyrics;
          } else if (item.lyricFile) {
            try {
              const text = await item.lyricFile.text();
              trackLyrics = parseLyricFileContent(text, item.lyricFile.name);
            } catch (e) {
              console.error("FFmpeg: Failed to parse lyrics for playlist item", e);
            }
          }
          if (renderConfig.autoPredictTimestamps && trackLyrics.length > 0) {
            setFfmpegRenderStage(`Predicting timestamps (${tIdx + 1}/${playlist.length})...`);
            const itemKey = `${item.audioFile.name}:${item.audioFile.size}:${item.audioFile.lastModified}`;
            trackLyrics = await resolveExportTrackLyrics(item.audioFile, trackLyrics, itemKey);
          }
          let trackAudioFile: File | Blob = item.audioFile;
          if (renderConfig.useCustomCensorAudio && trackLyrics.length > 0) {
            setFfmpegRenderStage(`Applying custom censor audio (${tIdx + 1}/${playlist.length})...`);
            const censored = await renderCensoredAudioWav(
              item.audioFile,
              trackLyrics,
              audioCensorConfig,
              customCensorSounds,
              item.metadata.title || item.audioFile.name
            );
            if (censored.regionsCount > 0) {
              trackAudioFile = censored.file;
            }
          }
          tracks.push({
            audioFile: trackAudioFile,
            lyrics: trackLyrics,
            metadata: item.metadata
          });
        }

        const result = await renderPlaylistWithFFmpeg(
          tracks,
          {
            canvas,
            visualSlides,
            imageMap,
            videoMap,
            preset,
            customFontName,
            renderConfig,
            resolution,
            aspectRatio,
            fps: renderFps,
            quality: renderQuality,
            codec: ffmpegCodec,
            onProgress: (progress, stage) => {
              // This is handled by renderPlaylistWithFFmpeg's onTrackProgress callback
            },
            onLog: (msg) => console.log(msg),
            abortSignal: currentAbortSignal,
          },
          (trackIndex, totalTracks, progress, stage) => {
            const overallProgress = ((trackIndex + (progress / 100)) / totalTracks) * 100;
            setRenderProgress(overallProgress);
            setFfmpegRenderStage(`Song ${trackIndex + 1}/${totalTracks}: ${stage}`);
          }
        );

        // Download the result
        const filename = `Playlist_${tracks.length}_Songs_${aspectRatio.replace(':', '-')}_ffmpeg.${result.format}`;
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        toast.success(`Playlist exported successfully! (${result.format.toUpperCase()}, ${Math.round(result.duration)}s)`);

      } else {
        if (renderConfig.autoPredictTimestamps && effectiveLyrics === lyrics && lyrics.length > 0) {
          setFfmpegRenderStage('Predicting unsynced lyric timestamps...');
          const resolvedSingle = await resolveExportTrackLyrics(audioFile, lyrics, currentAudioCacheKey || 'single-ffmpeg');
          const resolvedShifted = shiftLyricsWithWords(resolvedSingle, lyricOffset);
          lyricsToRender =
            renderConfig.lyricDisplayMode === 'word-only' && !isSpecialPreset(preset)
              ? expandLyricsToWordLines(resolvedShifted, duration)
              : resolvedShifted;
        }
        let exportAudioFile: File | Blob = audioFile;
        if (renderConfig.useCustomCensorAudio && lyricsToRender.length > 0) {
          setFfmpegRenderStage('Applying custom censor audio...');
          const censored = await renderCensoredAudioWav(
            audioFile,
            lyricsToRender,
            audioCensorConfig,
            customCensorSounds,
            metadataToRender.title || 'audio',
            msg => setFfmpegRenderStage(`Censor Audio: ${msg}`)
          );
          if (censored.regionsCount > 0) {
            exportAudioFile = censored.file;
          }
        }
        const result = await renderWithFFmpeg({
          canvas,
          audioFile: exportAudioFile,
          lyrics: lyricsToRender,
          metadata: metadataToRender,
          visualSlides,
          imageMap,
          videoMap,
          preset,
          customFontName,
          renderConfig,
          resolution,
          aspectRatio,
          fps: renderFps,
          quality: renderQuality,
          codec: ffmpegCodec,
          onProgress: (progress, stage) => {
            setRenderProgress(progress);
            setFfmpegRenderStage(stage);
          },
          onLog: (msg) => console.log(msg),
          abortSignal: currentAbortSignal,
          isFirstSong: true,
          isLastSong: true
        });

        // Download the result
        const ffmpegRangeTag = ffmpegRange?.enabled
          ? `_${formatRangeForFilename(ffmpegRange.startTime, ffmpegRange.endTime, duration)}`
          : '';
        const filename = `${metadataToRender.title || 'video'}${ffmpegRangeTag}_${aspectRatio.replace(':', '-')}_ffmpeg.${result.format}`;
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        toast.success(`Video exported successfully! (${result.format.toUpperCase()}, ${Math.round(result.duration)}s)`);
      }
    } catch (error: any) {
      if (error.message !== 'Render aborted') {
        console.error('FFmpeg render failed:', error);
        toast.error(`FFmpeg render failed: ${error.message}`);
      }
    } finally {
      setIsRendering(false);
      setFfmpegRenderStage('');
    }
  };

  // --- WebCodecs Video Export Logic ---
  const handleExportVideoWebCodecs = async () => {
    if (!canvasRef.current) return;

    // Determine Render Scope  
    const isPlaylistRender = renderConfig.renderMode === 'playlist' && playlist.length > 0;

    // Get audio file
    let audioFile: File | Blob | null = null;
    let lyricsToRender =
      isSpecialPreset(preset) && lyricOffset !== 0
        ? shiftLyricsWithWords(effectiveLyrics, lyricOffset)
        : adjustedLyrics;
    let metadataToRender = metadata;

    if (isPlaylistRender && playlist.length > 0) {
      audioFile = playlist[0].audioFile;
      lyricsToRender = playlist[0].parsedLyrics || [];
      metadataToRender = playlist[0].metadata;
    } else if (playlist.length > 0 && currentTrackIndex >= 0) {
      audioFile = playlist[currentTrackIndex].audioFile;
    } else if (currentAudioFile) {
      audioFile = currentAudioFile;
    } else if (audioSrc) {
      try {
        const res = await fetch(audioSrc);
        audioFile = await res.blob();
      } catch (e) {
        console.error("WebCodecs: Failed to fetch audio blob", e);
        toast.error('Failed to load audio source for rendering.');
        return;
      }
    } else {
      toast.error('Please load an audio file first.');
      return;
    }

    if (!audioFile) {
      toast.error('No audio file available for export.');
      return;
    }

    if (!isWebCodecsSupported()) {
      toast.error('WebCodecs is not supported in this browser.');
      return;
    }

    const { w, h } = getCanvasDimensions();
    const webCodecsRange = !isPlaylistRender ? resolveRenderRange(renderConfig, duration) : null;
    const webCodecsRangeNotice = webCodecsRange?.enabled
      ? `\nTime Range (A - B): ${formatFlexibleTimecode(webCodecsRange.startTime, duration)} → ${formatFlexibleTimecode(webCodecsRange.endTime, duration)} (${formatFlexibleTimecode(webCodecsRange.clipDuration, duration)})`
      : '';
    const confirmMsg = `Start WebCodecs rendering at ${resolution} @ ${renderFps}fps?\nResolution: ${w}x${h}${webCodecsRangeNotice}\n\nThis uses hardware acceleration and is very fast.`;
    const isConfirmed = await confirm(confirmMsg, "Start WebCodecs Rendering?");
    if (!isConfirmed) return;

    setShowRenderSettings(false);
    setIsRendering(true);
    setRenderProgress(0);
    setFfmpegRenderStage('Initializing WebCodecs...');

    const currentAbortSignal = { aborted: false };
    abortRenderRef.current = currentAbortSignal;

    stopPlayback();

    const canvas = canvasRef.current;
    canvas.width = w;
    canvas.height = h;

    // Preload resources
    const imageMap = new Map<string, HTMLImageElement>();
    const videoMap = new Map<string, HTMLVideoElement>();
    const loadPromises: Promise<void>[] = [];

    const loadImg = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => { imageMap.set(id, img); resolve(); };
        img.onerror = () => resolve();
        img.src = url;
      });
    };

    const loadVid = (id: string, url: string) => {
      return new Promise<void>((resolve) => {
        const vid = document.createElement('video');
        vid.crossOrigin = "anonymous";
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        let resolved = false;
        const safeResolve = () => { if (!resolved) { resolved = true; videoMap.set(id, vid); resolve(); } };
        vid.oncanplay = () => { if (!resolved) { vid.currentTime = 0.001; } };
        vid.onseeked = () => safeResolve();
        vid.onerror = () => { console.warn("Failed to load video:", url); safeResolve(); };
        setTimeout(() => safeResolve(), 5000);
        vid.src = url;
        vid.load();
      });
    };

    visualSlides.forEach(s => {
      if (s.type === 'video') loadPromises.push(loadVid(s.id, s.url));
      else if (s.type !== 'audio') loadPromises.push(loadImg(s.id, s.url));
    });

    if (metadataToRender.coverUrl) {
      if (metadataToRender.backgroundType === 'video') {
        loadPromises.push(loadVid('background', metadataToRender.coverUrl));
      } else {
        loadPromises.push(loadImg('cover', metadataToRender.coverUrl));
      }
    }

    if (renderConfig.backgroundSource === 'image' && renderConfig.backgroundImage) {
      loadPromises.push(loadImg('__custom_bg__', renderConfig.backgroundImage));
    }

    if (renderConfig.backgroundSource === 'video' && renderConfig.backgroundVideo) {
      // Optimization: use existing video ref if available and matching
      if (bgVideoRef.current && bgVideoRef.current.currentSrc && !bgVideoRef.current.error) {
        // Use the existing element directly
        videoMap.set('__custom_bg_video__', bgVideoRef.current);
        console.log("WebCodecs: Re-using existing background video element");
      } else {
        loadPromises.push(loadVid('__custom_bg_video__', renderConfig.backgroundVideo));
      }
    }

    if (renderConfig.showChannelInfo && renderConfig.channelInfoImage) {
      loadPromises.push(loadImg('__channel_info__', renderConfig.channelInfoImage));
    }

    // Load Floating Notes Media
    if (renderConfig.showFloatingNotes && renderConfig.floatingNotesMedia) {
      if (renderConfig.floatingNotesMediaType === 'video') {
        loadPromises.push(loadVid('__floating_notes_media__', renderConfig.floatingNotesMedia));
      } else {
        loadPromises.push(loadImg('__floating_notes_media__', renderConfig.floatingNotesMedia));
      }
    }

    loadPromises.push(preloadSpecialPresetAssets(preset, renderConfig));

    await Promise.all(loadPromises);

    if (currentAbortSignal.aborted) {
      setIsRendering(false);
      return;
    }

    try {
      if (isPlaylistRender) {
        // Build tracks for processing
        const tracks = [];
        for (let tIdx = 0; tIdx < playlist.length; tIdx++) {
          const item = playlist[tIdx];
          let trackLyrics: LyricLine[] = [];
          if (item.parsedLyrics && item.parsedLyrics.length > 0) {
            trackLyrics = item.parsedLyrics;
          } else if (item.lyricFile) {
            try {
              const text = await item.lyricFile.text();
              trackLyrics = parseLyricFileContent(text, item.lyricFile.name);
            } catch (e) {
              console.error("WebCodecs: Failed to parse lyrics for playlist item", e);
            }
          }
          if (renderConfig.autoPredictTimestamps && trackLyrics.length > 0) {
            setFfmpegRenderStage(`Predicting timestamps (${tIdx + 1}/${playlist.length})...`);
            const itemKey = `${item.audioFile.name}:${item.audioFile.size}:${item.audioFile.lastModified}`;
            trackLyrics = await resolveExportTrackLyrics(item.audioFile, trackLyrics, itemKey);
          }
          let trackAudioFile: File | Blob = item.audioFile;
          if (renderConfig.useCustomCensorAudio && trackLyrics.length > 0) {
            setFfmpegRenderStage(`Applying custom censor audio (${tIdx + 1}/${playlist.length})...`);
            const censored = await renderCensoredAudioWav(
              item.audioFile,
              trackLyrics,
              audioCensorConfig,
              customCensorSounds,
              item.metadata.title || item.audioFile.name
            );
            if (censored.regionsCount > 0) {
              trackAudioFile = censored.file;
            }
          }
          tracks.push({
            audioFile: trackAudioFile,
            lyrics: trackLyrics,
            metadata: item.metadata
          });
        }

        const result = await renderPlaylistWithWebCodecs(
          tracks,
          {
            canvas,
            visualSlides,
            imageMap,
            videoMap,
            preset,
            customFontName,
            renderConfig,
            resolution,
            aspectRatio,
            fps: renderFps,
            quality: renderQuality,
            onProgress: (progress, stage) => {
              setRenderProgress(progress);
              setFfmpegRenderStage(stage);
            },
            onLog: (msg) => console.log(msg),
            abortSignal: currentAbortSignal,
          }
        );

        const filename = `Playlist_${tracks.length}_Songs_${aspectRatio.replace(':', '-')}_webcodecs.${result.format}`;
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        toast.success(`Playlist exported successfully! (${result.format.toUpperCase()}, ${Math.round(result.duration)}s)`);

      } else {
        if (renderConfig.autoPredictTimestamps && effectiveLyrics === lyrics && lyrics.length > 0) {
          setFfmpegRenderStage('Predicting unsynced lyric timestamps...');
          const resolvedSingle = await resolveExportTrackLyrics(audioFile, lyrics, currentAudioCacheKey || 'single-webcodecs');
          const resolvedShifted = shiftLyricsWithWords(resolvedSingle, lyricOffset);
          lyricsToRender =
            renderConfig.lyricDisplayMode === 'word-only' && !isSpecialPreset(preset)
              ? expandLyricsToWordLines(resolvedShifted, duration)
              : resolvedShifted;
        }
        let exportAudioFile: File | Blob = audioFile;
        if (renderConfig.useCustomCensorAudio && lyricsToRender.length > 0) {
          setFfmpegRenderStage('Applying custom censor audio...');
          const censored = await renderCensoredAudioWav(
            audioFile,
            lyricsToRender,
            audioCensorConfig,
            customCensorSounds,
            metadataToRender.title || 'audio',
            msg => setFfmpegRenderStage(`Censor Audio: ${msg}`)
          );
          if (censored.regionsCount > 0) {
            exportAudioFile = censored.file;
          }
        }
        const result = await renderWithWebCodecs({
          canvas,
          audioFile: exportAudioFile,
          lyrics: lyricsToRender,
          metadata: metadataToRender,
          visualSlides,
          imageMap,
          videoMap,
          preset,
          customFontName,
          renderConfig,
          resolution,
          aspectRatio,
          fps: renderFps,
          quality: renderQuality,
          onProgress: (progress, stage) => {
            setRenderProgress(progress);
            setFfmpegRenderStage(stage);
          },
          abortSignal: currentAbortSignal,
          isFirstSong: true,
          isLastSong: true
        });

        const webCodecsRangeTag = webCodecsRange?.enabled
          ? `_${formatRangeForFilename(webCodecsRange.startTime, webCodecsRange.endTime, duration)}`
          : '';
        const filename = `${metadataToRender.title || 'video'}${webCodecsRangeTag}_${aspectRatio.replace(':', '-')}_webcodecs.${result.format}`;
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        toast.success(`Video exported successfully! (${Math.round(result.duration)}s)`);
      }
    } catch (error: any) {
      if (error.message !== 'Render aborted') {
        console.error('WebCodecs render failed:', error);
        toast.error(`Render failed: ${error.message}`);
      }
    } finally {
      setIsRendering(false);
      setFfmpegRenderStage('');
    }
  };

  // Dispatch to correct export handler based on render engine
  const handleExportVideoDispatch = async () => {
    if (renderEngine === 'ffmpeg') {
      await handleExportVideoFFmpeg();
    } else if (renderEngine === 'webcodecs') {
      await handleExportVideoWebCodecs();
    } else {
      await handleExportVideo();
    }
  };

  // Keep export function ref up to date for shortcuts
  useEffect(() => {
    exportVideoRef.current = handleExportVideoDispatch;
  });

  // --- Capture Single Frame Image from Canvas Render at Current Seekbar Time ---
  const handleCaptureImage = async () => {
    if (isRendering || isCapturingImage) return;

    const captureTime = audioSrc && audioRef.current ? audioRef.current.currentTime : currentTime;
    const captureDuration =
      duration ||
      (audioSrc && audioRef.current && Number.isFinite(audioRef.current.duration)
        ? audioRef.current.duration
        : 0);
    const { w, h } = getCanvasDimensions();
    const currentPreset = preset;
    const configSnapshot = renderConfig;
    const metadataSnapshot = metadata;
    const slidesSnapshot = visualSlides;
    const lyricsToRender =
      isSpecialPreset(currentPreset) && lyricOffset !== 0
        ? shiftLyricsWithWords(effectiveLyrics, lyricOffset)
        : adjustedLyrics;
    const isLastSong =
      playlist.length === 0 || currentTrackIndex < 0 || currentTrackIndex === playlist.length - 1;
    const isFirstSong = currentTrackIndex <= 0;

    setIsCapturingImage(true);

    const imageMap = new Map<string, HTMLImageElement>();
    const videoMap = new Map<string, HTMLVideoElement>();
    const createdVideos: HTMLVideoElement[] = [];

    const loadImg = (id: string, url: string) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          imageMap.set(id, img);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = url;
      });

    const loadVidAtTime = (
      id: string,
      url: string,
      resolveTargetTime: (vid: HTMLVideoElement) => number
    ) =>
      new Promise<void>((resolve) => {
        const vid = document.createElement('video');
        createdVideos.push(vid);
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';

        let resolved = false;
        const safeResolve = () => {
          if (!resolved) {
            resolved = true;
            videoMap.set(id, vid);
            resolve();
          }
        };

        vid.onloadeddata = () => {
          if (resolved) return;
          const rawTarget = resolveTargetTime(vid);
          const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
          const clampedTarget =
            maxDur > 0 ? Math.min(Math.max(0, rawTarget), Math.max(0, maxDur - 0.001)) : Math.max(0, rawTarget);
          const seekTarget = clampedTarget === 0 ? 0.001 : clampedTarget;
          try {
            vid.currentTime = maxDur > 0 ? Math.min(seekTarget, maxDur) : seekTarget;
          } catch {
            safeResolve();
          }
        };

        vid.onseeked = () => safeResolve();
        vid.onerror = () => {
          console.warn('Capture: Failed to load video:', url);
          safeResolve();
        };
        setTimeout(() => safeResolve(), 5000);

        vid.src = url;
        vid.load();
      });

    try {
      const loadPromises: Promise<unknown>[] = [];

      // 1. Preload active (and crossfading) visual slides at captureTime
      const transitionType = configSnapshot.visualTransitionType || 'none';
      const transitionDuration = configSnapshot.visualTransitionDuration || 1.0;
      const relevantSlides = slidesSnapshot.filter((s) => {
        if (s.type === 'audio') return false;
        if (captureTime >= s.startTime && captureTime < s.endTime) return true;
        if (
          transitionType === 'crossfade' &&
          captureTime >= s.endTime &&
          captureTime < s.endTime + transitionDuration
        ) {
          return true;
        }
        return false;
      });

      relevantSlides.forEach((s) => {
        if (s.type === 'video') {
          loadPromises.push(
            loadVidAtTime(s.id, s.url, (vid) => {
              const speed = s.playbackRate || 1;
              let rel = (captureTime - s.startTime) * speed + (s.mediaStartOffset || 0);
              const sourceDuration = s.mediaDuration || vid.duration;
              if (sourceDuration && sourceDuration > 0 && rel >= sourceDuration) {
                rel = rel % sourceDuration;
              }
              return Math.max(0, rel);
            })
          );
        } else {
          loadPromises.push(loadImg(s.id, s.url));
        }
      });

      // 2. Cover art or background video from metadata
      if (metadataSnapshot.coverUrl) {
        if (metadataSnapshot.backgroundType === 'video') {
          loadPromises.push(
            loadVidAtTime('background', metadataSnapshot.coverUrl, (vid) => {
              const dur = vid.duration || 1;
              return dur > 0 ? captureTime % dur : 0;
            })
          );
        } else {
          loadPromises.push(loadImg('cover', metadataSnapshot.coverUrl));
        }
      }

      // 3. Custom background image or video
      if (configSnapshot.backgroundSource === 'image' && configSnapshot.backgroundImage) {
        loadPromises.push(loadImg('__custom_bg__', configSnapshot.backgroundImage));
      }
      if (configSnapshot.backgroundSource === 'video' && configSnapshot.backgroundVideo) {
        loadPromises.push(
          loadVidAtTime('__custom_bg_video__', configSnapshot.backgroundVideo, (vid) => {
            const dur = vid.duration || 1;
            return dur > 0 ? captureTime % dur : 0;
          })
        );
      }

      // 4. Channel info image & SVG text
      if (configSnapshot.showChannelInfo) {
        if (configSnapshot.channelInfoImage) {
          loadPromises.push(loadImg('__channel_info__', configSnapshot.channelInfoImage));
        }
        if (configSnapshot.channelInfoText) {
          const txt = configSnapshot.channelInfoText.trim();
          if (/<svg[\s\S]*?>/i.test(txt)) {
            try {
              const measureEl = document.createElement('div');
              measureEl.style.position = 'absolute';
              measureEl.style.visibility = 'hidden';
              measureEl.style.whiteSpace = 'nowrap';
              measureEl.style.fontFamily = 'sans-serif';
              measureEl.style.fontWeight = 'bold';
              measureEl.style.fontSize = '100px';
              measureEl.style.display = 'inline-flex';
              measureEl.style.alignItems = 'center';
              measureEl.style.gap = '0.25em';
              measureEl.innerHTML = txt;

              const svgs = measureEl.getElementsByTagName('svg');
              for (let i = 0; i < svgs.length; i++) {
                svgs[i].style.width = 'auto';
                svgs[i].style.height = '1.5em';
              }

              document.body.appendChild(measureEl);
              const { width: svgW, height: svgH } = measureEl.getBoundingClientRect();
              document.body.removeChild(measureEl);

              const svgString = `
                <svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}">
                  <foreignObject width="100%" height="100%">
                    <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: sans-serif; font-weight: bold; font-size: 100px; color: white; display: inline-flex; align-items: center; gap: 0.25em; white-space: nowrap;">
                      <style>svg { width: auto; height: 1.5em; }</style>
                      ${txt}
                    </div>
                  </foreignObject>
                </svg>
              `;
              const encoded = window.btoa(
                encodeURIComponent(svgString).replace(/%([0-9A-F]{2})/g, (_match, p1) =>
                  String.fromCharCode(parseInt(p1, 16))
                )
              );
              loadPromises.push(loadImg('__channel_info_text_svg__', `data:image/svg+xml;base64,${encoded}`));
            } catch (e) {
              console.warn('Capture: Failed to process SVG channel info', e);
            }
          }
        }
      }

      // 5. Floating notes media
      if (configSnapshot.showFloatingNotes && configSnapshot.floatingNotesMedia) {
        if (configSnapshot.floatingNotesMediaType === 'video') {
          loadPromises.push(
            loadVidAtTime('__floating_notes_media__', configSnapshot.floatingNotesMedia, (vid) => {
              const dur = vid.duration || 1;
              return dur > 0 ? captureTime % dur : 0;
            })
          );
        } else {
          loadPromises.push(loadImg('__floating_notes_media__', configSnapshot.floatingNotesMedia));
        }
      }

      // 6. Special preset assets & fonts
      loadPromises.push(preloadSpecialPresetAssets(currentPreset, configSnapshot));
      loadPromises.push(
        preloadFontsForRender({
          preset: currentPreset,
          renderConfig: configSnapshot,
          lyrics: lyricsToRender,
          metadata: metadataSnapshot,
        })
      );

      // 7. Audio analysis for visualizer / special presets at captureTime
      let analyzedAudio: AnalyzedTrackAudio | null = null;
      const activeAudioFile =
        (playlist.length > 0 && currentTrackIndex >= 0
          ? playlist[currentTrackIndex]?.audioFile
          : null) || currentAudioFile;
      const audioSource = activeAudioFile || audioSrc;
      if ((configSnapshot.showVisualization || isSpecialPreset(currentPreset)) && audioSource) {
        const cacheKey = activeAudioFile
          ? `${activeAudioFile.name}:${activeAudioFile.size}:${activeAudioFile.lastModified}`
          : String(audioSrc);
        loadPromises.push(
          getOrAnalyzeTrackAudio(cacheKey, audioSource).then((res) => {
            analyzedAudio = res;
          })
        );
      }

      await Promise.all(loadPromises);

      let vizFreqData: Uint8Array | null = null;
      let vizWaveData: Uint8Array | null = null;
      const resolvedAudio = analyzedAudio as AnalyzedTrackAudio | null;
      if (resolvedAudio?.audioBuffer && configSnapshot.showVisualization) {
        const viz = computeFrequencyDataAtTime(
          resolvedAudio.audioBuffer.getChannelData(0),
          resolvedAudio.audioBuffer.sampleRate,
          captureTime,
          512
        );
        vizFreqData = viz.frequencyData;
        vizWaveData = viz.waveformData;
      }

      const specialAudioData = isSpecialPreset(currentPreset)
        ? {
            staticPeaks: resolvedAudio?.staticPeaks ?? null,
            liveBars: resolvedAudio?.audioBuffer
              ? computeWindowBarsFromAudioBuffer(
                  resolvedAudio.audioBuffer,
                  captureTime,
                  SPECIAL_VIDEO_BUCKETS
                )
              : null,
            audioInfoLine: resolvedAudio?.audioInfoLine ?? '',
          }
        : undefined;

      const captureCanvas = document.createElement('canvas');
      captureCanvas.width = w;
      captureCanvas.height = h;
      const ctx = captureCanvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to create 2D canvas context');
      }

      drawCanvasFrame(
        ctx,
        w,
        h,
        captureTime,
        lyricsToRender,
        metadataSnapshot,
        slidesSnapshot,
        imageMap,
        videoMap,
        currentPreset,
        customFontName,
        configSnapshot.fontSizeScale,
        configSnapshot.backgroundBlurStrength > 0,
        captureDuration,
        configSnapshot,
        isLastSong,
        isFirstSong,
        vizFreqData,
        vizWaveData,
        specialAudioData
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        captureCanvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) {
        throw new Error('Failed to encode captured canvas to PNG');
      }

      const baseTitle =
        metadataSnapshot.title && metadataSnapshot.title !== 'No Audio Loaded'
          ? metadataSnapshot.title
          : 'capture';
      const timeTag = formatFlexibleTimecode(captureTime, captureDuration).replace(/:/g, '-');
      const filename = `${baseTitle}_[${timeTag}]_${aspectRatio.replace(':', '-')}_${resolution}.png`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success(
        `Image captured at ${formatFlexibleTimecode(captureTime, captureDuration)} (${w}×${h})`
      );
    } catch (error: any) {
      console.error('Failed to capture image:', error);
      toast.error(`Failed to capture image: ${error?.message || 'Unknown error'}`);
    } finally {
      createdVideos.forEach((vid) => {
        try {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
        } catch {
          // ignore cleanup errors
        }
      });
      setIsCapturingImage(false);
    }
  };

  // Keep capture image function ref up to date for shortcuts
  useEffect(() => {
    captureImageRef.current = handleCaptureImage;
  });



  const handleAbortRender = useCallback(() => {
    if (abortRenderRef.current) {
      abortRenderRef.current.aborted = true;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      setIsRendering(false);
    }
    stopPlayback();
  }, [stopPlayback]);

  // Scroll active lyric(s) into view (centers the entire active group when lines overlap)
  const scrollToActiveLyric = useCallback(() => {
    if (renderConfig.lyricDisplayMode?.startsWith('static-')) return;
    if (preset === 'subtitle' && renderConfig.lyricDisplayMode !== 'all') return;
    if (lyricsContainerRef.current) {
      const t = audioRef.current?.currentTime || 0;
      if (!activeLyricScrollKey && currentLyricIndex === -1 && t < 2) {
        lyricsContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (activeLyricScrollKey || currentLyricIndex !== -1) {
        const container = lyricsContainerRef.current;
        const activeEls = (Array.from(
          container.querySelectorAll('[data-lyric-active="true"]')
        ) as HTMLElement[]).filter(el => el.offsetHeight > 0);

        if (activeEls.length > 0) {
          const firstEl = activeEls[0];
          const lastEl = activeEls[activeEls.length - 1];
          const groupTop = firstEl.offsetTop;
          const groupBottom = lastEl.offsetTop + lastEl.offsetHeight;
          const groupHeight = groupBottom - groupTop;
          const containerHeight = container.clientHeight;

          // Target: Position based on contentPosition preference
          let positionRatio = 0.5; // Center default
          if (renderConfig.contentPosition === 'top') positionRatio = 0.25;
          if (renderConfig.contentPosition === 'bottom') positionRatio = 0.75;

          const targetScrollTop = groupTop - (containerHeight * positionRatio) + (groupHeight / 2);

          container.scrollTo({
            top: targetScrollTop,
            behavior: 'smooth'
          });
        }
      }
    }
  }, [activeLyricScrollKey, currentLyricIndex, preset, renderConfig.contentPosition, renderConfig.marginTopScale, renderConfig.marginBottomScale, renderConfig.lyricDisplayMode, renderConfig.fontSizeScale, renderConfig.secondaryFontSizeScale, renderConfig.lyricLineHeight, renderConfig.lyricLineSpacing]);

  // Trigger scroll on lyric change
  useEffect(() => {
    scrollToActiveLyric();
  }, [scrollToActiveLyric]);

  // Re-scroll after visibility changes (wait for CSS transition to complete)
  useEffect(() => {
    const timer = setTimeout(() => {
      scrollToActiveLyric();
    }, 550); // Wait for 500ms CSS transition + buffer
    return () => clearTimeout(timer);
  }, [isMouseIdle, bypassAutoHide, showInfo, showPlayer, activeTab, isPlaylistMode, scrollToActiveLyric]);

  const controlsTimeoutRef = useRef<number | null>(null);

  // ... (keep existing state)

  // Helper to reset idle timer
  // Helper to reset idle timer
  const resetIdleTimer = useCallback(() => {
    setIsMouseIdle(false);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }

    // Auto-hide after 3s of inactivity (only if not rendering)
    if (!isRendering) {
      const timeout = window.setTimeout(() => {
        // Only set idle if we aren't bypassing it
        // Note: We check the ref/state inside the timeout or rely on the component state updates
        // Since bypassAutoHide overrides the EFFECT of isMouseIdle in the render, we can just set isMouseIdle(true)
        setIsMouseIdle(true);
      }, 3000);

      controlsTimeoutRef.current = timeout;
    }
  }, [isRendering]);

  // Handle idle mouse to hide controls
  const handleMouseMove = () => {
    resetIdleTimer();
  };

  const lastTapRef = useRef(0);
  const handleTouchStart = (e: React.TouchEvent) => {
    resetIdleTimer();

    // Manual Double Tap Detection
    const now = Date.now();
    const DOUBLE_TAP_DELAY = 300;
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
      if ((e.target as HTMLElement).closest('.no-minimal-mode-toggle')) {
        return;
      }
      handleDisplayDoubleClick(e);
    }
    lastTapRef.current = now;
  };

  // Keyboard Shortcuts
  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Check if the key shoud trigger UI wake-up
      const key = e.key.toLowerCase();
      const ignoredKeysForIdle = [' ', 'a', 's', 'v', 'n', 'b', 't', 'p', 'l', ',', '.', 'r', 'f', 'h', 'g', 'm', 'j', 'd', 'e', 'c', 'x', 'z', 'q', 'u', 'escape', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'meta', 'control', 'shift', 'alt', 'printscreen', 'fn', '+', '-', '=', '4', '5', '6', '7', '8', '9', '0'];

      if (!ignoredKeysForIdle.includes(key)) {
        resetIdleTimer();
      }

      // Ignore if typing in an input, textarea, or select
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) return;

      // Allow U / Shift+U to toggle or switch tab while Transcription Settings modal is open
      if (showTranscribeSettings) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && key === 'u') {
          e.preventDefault();
          if (e.shiftKey && transcribeModalInitialTab !== 'audio-censor') {
            setTranscribeModalInitialTab('audio-censor');
          } else {
            setShowTranscribeSettings(false);
            setTranscribeModalInitialTab('transcribe');
          }
        }
        return;
      }

      // If a modifier key is pressed (Ctrl/Meta/Alt), ignore all simple shortcuts.
      // Allowed modifier shortcuts:
      // - Ctrl/Cmd + Shift + E (Export Video)
      // - Ctrl/Cmd + ArrowUp / ArrowDown (Previous / Next Lyric Line)
      // - Ctrl/Cmd + ArrowLeft / ArrowRight (Rewind / Forward 1s)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const isExportShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey && key === 'e';
        const isCtrlArrowShortcut =
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.shiftKey &&
          (key === 'arrowup' || key === 'arrowdown' || key === 'arrowleft' || key === 'arrowright');
        if (!isExportShortcut && !isCtrlArrowShortcut) {
          return;
        }
      }

      if (isRendering) {
        if (key === 'escape') {
          handleAbortRender();
        }
        return; // Block other shortcuts during render
      }

      // Escape: close open panels in priority order (highest priority first)
      if (key === 'escape') {
        e.preventDefault();
        if (openBottomDropdown) {
          setOpenBottomDropdown(null);
        } else if (showTranscribeSettings) {
          setShowTranscribeSettings(false);
        } else if (showShortcutInfo) {
          setShowShortcutInfo(false);
        } else if (showRenderSettings) {
          setShowRenderSettings(false);
        } else if (isPlaylistMode) {
          setIsPlaylistMode(false);
        } else if (activeTab === TabView.EDITOR) {
          setActiveTab(TabView.PLAYER);
        }
        return;
      }

      const setPresetCustom = () => setPreset('custom');

      switch (e.key.toLowerCase()) {
        case ' ':
          e.preventDefault();
          togglePlay();
          toast.success(isPlaying ? "Paused" : "Playing", { id: 'play-pause' });
          break;
        case 'a': // Set Point A
          e.preventDefault();
          if (audioRef.current && duration > 0) {
            handleSetAbPoint('A', audioRef.current.currentTime);
          }
          break;
        case 's': // Set Point B
          e.preventDefault();
          if (audioRef.current && duration > 0) {
            handleSetAbPoint('B', audioRef.current.currentTime);
          }
          break;
        case '.': // Clear A-B Points
          if (e.shiftKey) break;
          e.preventDefault();
          if (abPointA !== null || abPointB !== null) {
            handleClearAbPoints();
          } else {
            toast.info('No A-B points set', { id: 'ab-point' });
          }
          break;
        case 'v': // Stop
          e.preventDefault();
          stopPlayback();
          toast.success("Stopped", { id: 'stop' });
          break;
        case 'n':
          e.preventDefault();
          playNextSong();
          toast.success("Next Song", { id: 'next-song' });
          break;
        case 'o':
          e.preventDefault();
          const newVal = !isMinimalMode;
          setIsMinimalMode(newVal);
          if (newVal) {
            setBypassAutoHide(true);
          }
          toast.success(`Minimal Mode: ${newVal ? 'On' : 'Off'}`, { id: 'minimal-mode' });
          break;
        case 'b':
          e.preventDefault();
          playPreviousSong();
          toast.success("Previous Song", { id: 'prev-song' });
          break;
        case 'r': // Loop (Repeat)
          e.preventDefault();
          toggleRepeat();
          // We calculate the next mode based on current state to show correct toast
          const nextRepMode = repeatMode === 'off' ? 'one' : repeatMode === 'one' ? 'ab' : repeatMode === 'ab' ? 'all' : repeatMode === 'all' ? 'all_repeat' : 'off';
          const repLabels: Record<string, string> = { off: 'Repeat Off', one: 'Loop One', ab: 'Loop A-B', all: 'Play All (Stop)', all_repeat: 'Loop Playlist' };
          toast.success(`Repeat: ${repLabels[nextRepMode]}`, { id: 'repeat' });
          break;
        case 'p': // List (Playlist)
          e.preventDefault();
          const newMode = !isPlaylistMode;
          setIsPlaylistMode(newMode);
          if (newMode) setActiveTab(TabView.PLAYER);
          break;
        case 'h':
          e.preventDefault();
          const nextBypass = !bypassAutoHide;
          setBypassAutoHide(nextBypass);
          toast.success(nextBypass ? "HUD: Always Visible" : "HUD: Auto-Hide", { id: 'hud-mode' });
          break;
        case 'k': // Keyboard Shortcuts
          e.preventDefault();
          setShowShortcutInfo(prev => !prev);
          break;
        case 'g': // Cycle Lyric Display Mode
          e.preventDefault();
          {
            const modeOptions = lyricDisplayGroups.flatMap(g => g.options);
            const modes = modeOptions.map(o => o.value);
            const currentMode = renderConfigRef.current.lyricDisplayMode;
            const currentIndex = modes.indexOf(currentMode);
            const nextIndex = (currentIndex + 1) % modes.length;
            const nextMode = modes[nextIndex] as RenderConfig['lyricDisplayMode'];
            const nextLabel = modeOptions[nextIndex]?.label || nextMode.replace(/-/g, ' ');

            setRenderConfig(prev => ({ ...prev, lyricDisplayMode: nextMode }));
            // setPresetCustom(); // Disabled to allow customized base presets
            toast.success(`Lyric Mode: ${nextLabel}`, { id: 'lyric-mode' });
          }
          break;
        case 'c': // Cycle Text Case
          e.preventDefault();
          const cases = textCaseOptions;
          const currentCase = renderConfigRef.current.textCase;
          const currentCaseIndex = cases.indexOf(currentCase);
          const nextCaseIndex = (currentCaseIndex + 1) % cases.length;
          const nextCase = cases[nextCaseIndex] as any;

          setRenderConfig(prev => ({ ...prev, textCase: nextCase }));
          // setPresetCustom(); // Disabled to allow customized base presets
          toast.success(`Text Case: ${nextCase}`, { id: 'text-case' });
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'i': // Toggle Info (Top)
          setShowInfo(prev => !prev);
          break;
        case 'y': // Toggle Player (Bottom)
          setShowPlayer(prev => !prev);
          break;
        case 'l': // Random Settings
          e.preventDefault();
          {
            if (!hasAnyRandomizeToggleEnabled(renderConfigRef.current)) {
              toast.info('Enable at least one Random checkbox in Render Settings first.', { id: 'random-settings' });
              break;
            }
            const result = generateRandomRenderConfigWithAnalysis(renderConfigRef.current);
            setRenderConfig(result.config);
            setPreset('custom');
            toast.success(
              `🎲 Randomized! Aesthetic: ${result.analysis.overall}/100 (${result.analysis.grade} · ${result.analysis.verdict})`,
              { id: 'random-settings' },
            );
          }
          break;
        case ',': // Random Special Preset Seed
          if (e.shiftKey) break;
          e.preventDefault();
          {
            const seeded = randomizeActiveSpecialPresetSeed(preset, renderConfigRef.current);
            if (!seeded) {
              toast.info(
                'Random Seed (,) applies to seeded Special Presets (Kinetik, Verso, Verse Motion, Tetris Text, Lyric Poster, Mochi Lyrics, Kinetic Stage & Vector Stage).',
                { id: 'special-random-seed' },
              );
              break;
            }
            setRenderConfig(seeded.nextConfig);
            toast.success(
              `🎲 ${seeded.presetLabel} Seed: #${seeded.nextSeed}`,
              { id: 'special-random-seed' },
            );
          }
          break;
        case 'd': // Toggle Render Settings
          e.preventDefault();
          setShowRenderSettings(prev => !prev);
          break;
        case 'u': // Open Config & Transcription (Shift+U: Audio Censor tab)
          e.preventDefault();
          setTranscribeModalInitialTab(e.shiftKey ? 'audio-censor' : 'transcribe');
          setShowTranscribeSettings(true);
          break;
        case 't': // Toggle Timeline (Editor)
          if (isPlaylistMode) {
            setIsPlaylistMode(false);
            setActiveTab(TabView.EDITOR);
          } else {
            setActiveTab(prev => prev === TabView.PLAYER ? TabView.EDITOR : TabView.PLAYER);
          }
          break;
        case 'm': // Mute
          e.preventDefault();
          const nextMute = !isMuted;
          setIsMuted(nextMute);
          toast.success(nextMute ? "Muted" : "Unmuted", { id: 'mute' });
          break;
        case 'x': // Toggle Highlight Effect
          e.preventDefault();
          const isTurningOn = renderConfigRef.current.highlightEffect === 'none';
          setRenderConfig(prev => ({
            ...prev,
            highlightEffect: prev.highlightEffect === 'none' ? 'karaoke' : 'none'
          }));
          // setPresetCustom(); // Disabled as per user request
          toast.success(`Highlight: ${isTurningOn ? 'On (Karaoke)' : 'Off'}`, { id: 'highlight-toggle' });
          break;
        case 'z': // Cycle Highlight Effect
          e.preventDefault();
          const highlightEffects = highlightEffectGroups.flatMap(g => g.options.map(o => o.value));

          const currentEffect = renderConfigRef.current.highlightEffect || 'none';
          const idx = highlightEffects.indexOf(currentEffect as string);
          const safeIdx = idx === -1 ? 0 : idx;
          const nextIdxZ = (safeIdx + 1) % highlightEffects.length;
          const nextEffectZ = highlightEffects[nextIdxZ] as string;

          const derived = deriveHighlightColors(nextEffectZ);

          setRenderConfig(prev => {
            const newConfig = { ...prev, highlightEffect: nextEffectZ as any };

            // Keep custom colors (and the toggle) on effect switch; only sync defaults when custom is off
            if (derived && !prev.useCustomHighlightColors) {
              newConfig.highlightColor = derived.color;
              newConfig.highlightBackground = derived.bg;
            }
            return newConfig;
          });
          // setPresetCustom(); // Disabled as per user request

          toast.success(`Effect: ${nextEffectZ.replace(/-/g, ' ')}`, { id: 'highlight-effect' });
          break;
        case 'j': // Cycle Preset (Shift+J for previous)
          e.preventDefault();
          const pIdx = PRESET_CYCLE_LIST.indexOf(preset);
          const safePIdx = pIdx === -1 ? 0 : pIdx;
          const nextPIdx = e.shiftKey
            ? (safePIdx - 1 + PRESET_CYCLE_LIST.length) % PRESET_CYCLE_LIST.length
            : (safePIdx + 1) % PRESET_CYCLE_LIST.length;
          const nextP = PRESET_CYCLE_LIST[nextPIdx];

          setPreset(nextP);
          {
            const spDef = getSpecialPreset(nextP);
            if (spDef?.recommendedFps && renderFps < spDef.recommendedFps) {
              setRenderFps(spDef.recommendedFps);
            }
          }

          // Sync Config
          // Sync Config
          const pConfig = PRESET_DEFINITIONS[nextP];
          if (pConfig) {
            // Reset to Base Style Default first, then apply Preset overrides.
            // This ensures "custom" styles (like highlight effects from previous preset) are cleared
            // unless the new preset explicitly defines them or they are global defaults.
            // We want to reset "Visual" styles but maybe verify if we should keep "Data" settings?
            // Usually switching presets resets the Look.
            // We'll use a partial reset of visual keys.

            // List of visual style keys to reset
            const visualReset: Partial<RenderConfig> = {
              fontFamily: 'ui-sans-serif, system-ui, sans-serif',
              fontSizeScale: 1.0,
              fontColor: '#ffffff',
              fontWeight: 'bold',
              fontStyle: 'normal',
              textCase: 'none',
              textAlign: 'center',
              contentPosition: 'center',
              textDecoration: 'none',
              textEffect: 'preset',
              textAnimation: 'none',
              highlightEffect: 'karaoke', // Default to karaoke if not specified? Or 'none'? Use DEFAULT_CONFIG values.
              highlightColor: '#fb923c',
              highlightBackground: '#fb923c',
              useCustomHighlightColors: false,
              lyricStyleTarget: 'active-only',
              transitionEffect: 'none',
              // Keep background source/image? Usually yes, user might have set a background.
              // Keep info display toggles? Yes.
            };

            setRenderConfig(curr => {
              const nextCurrentScale = pConfig.fontSizeScale ?? 1.0;
              const ratio = curr.secondaryFontSizeRatio ?? ((curr.secondaryFontSizeScale ?? 1.0) / (curr.fontSizeScale || 1.0));
              const nextSecondaryScale = curr.autoSecondaryFontSize
                ? Math.min(3.0, Math.max(0.1, Math.round(nextCurrentScale * ratio * 10) / 10))
                : 1.0;
              return {
                ...curr,
                ...visualReset,
                ...getPresetLeaveReset(preset, nextP),
                secondaryFontSizeScale: nextSecondaryScale,
                secondaryFontSizeRatio: curr.autoSecondaryFontSize ? ratio : 1.0,
                ...pConfig
              };
            });
          }

          // Notification
          let pLabel: string = nextP;
          for (const g of videoPresetGroups) {
            const found = g.options.find(o => o.value === nextP);
            if (found) {
              pLabel = found.label;
              break;
            }
          }
          toast.success(`Preset: ${pLabel}`, { id: 'preset' });
          break;
        case 'arrowleft':
          e.preventDefault();
          if (audioRef.current) {
            const step = e.ctrlKey || e.metaKey ? 1 : 5;
            const newTime = Math.max(0, audioRef.current.currentTime - step);
            audioRef.current.currentTime = newTime;
            setCurrentTime(newTime);
          }
          break;
        case 'arrowright':
          e.preventDefault();
          if (audioRef.current) {
            const step = e.ctrlKey || e.metaKey ? 1 : 5;
            const newTime = Math.min(duration, audioRef.current.currentTime + step);
            audioRef.current.currentTime = newTime;
            setCurrentTime(newTime);
          }
          break;
        case 'arrowup':
          e.preventDefault();
          if (e.ctrlKey || e.metaKey) {
            jumpToRelativeLyricLine(-1);
          } else if (lyricsContainerRef.current) {
            lyricsContainerRef.current.scrollBy({ top: -100, behavior: 'smooth' });
          }
          break;
        case 'arrowdown':
          e.preventDefault();
          if (e.ctrlKey || e.metaKey) {
            jumpToRelativeLyricLine(1);
          } else if (lyricsContainerRef.current) {
            lyricsContainerRef.current.scrollBy({ top: 100, behavior: 'smooth' });
          }
          break;
        case '+':
        case '=': // For keyboards where + is Shift+=
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          const currentScaleUp = renderConfigRef.current.fontSizeScale;
          const newValUp = Math.min(Math.round((currentScaleUp + 0.1) * 10) / 10, 3.0);
          setRenderConfig(prev => applyFontSizeScaleChange(prev, newValUp));
          toast.success(`Font Size: ${(newValUp * 100).toFixed(0)}%`, { id: 'font-size' });
          // setPresetCustom(); // Disabled to allow customized base presets
          break;
        case '-':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          const currentScaleDown = renderConfigRef.current.fontSizeScale;
          const newValDown = Math.max(Math.round((currentScaleDown - 0.1) * 10) / 10, 0.1);
          setRenderConfig(prev => applyFontSizeScaleChange(prev, newValDown));
          toast.success(`Font Size: ${(newValDown * 100).toFixed(0)}%`, { id: 'font-size' });
          // setPresetCustom(); // Disabled to allow customized base presets
          break;
        case 'e':
          if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
            e.preventDefault();
            exportVideoRef.current();
          } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
            e.preventDefault();
            if (!e.repeat) {
              captureImageRef.current();
            }
          }
          break;
        case '`':
        case '~':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          document.getElementById('media-and-lyrics-file')?.click();
          break;
        case '1':
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          document.getElementById('audio-file')?.click();
          break;
        case '2':
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          document.getElementById('lyrics-file')?.click();
          break;
        case '3':
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          document.getElementById('font-file')?.click();
          break;
        case '4': // Decrease Lyric Line Spacing
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          {
            const currSpacing = renderConfigRef.current.lyricLineSpacing ?? 1.0;
            const nextSpacing = Math.max(0.0, Math.round((currSpacing - 0.1) * 10) / 10);
            setRenderConfig(prev => ({ ...prev, lyricLineSpacing: nextSpacing }));
            toast.success(`Line Spacing: ${nextSpacing.toFixed(1)}x`, { id: 'lyric-line-spacing' });
          }
          break;
        case '5': // Increase Lyric Line Spacing
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          {
            const currSpacing = renderConfigRef.current.lyricLineSpacing ?? 1.0;
            const nextSpacing = Math.min(5.0, Math.round((currSpacing + 0.1) * 10) / 10);
            setRenderConfig(prev => ({ ...prev, lyricLineSpacing: nextSpacing }));
            toast.success(`Line Spacing: ${nextSpacing.toFixed(1)}x`, { id: 'lyric-line-spacing' });
          }
          break;
        case '6': // Decrease Prev/Next Font Size
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          {
            const currSecondary = renderConfigRef.current.secondaryFontSizeScale ?? 1.0;
            const nextSecondary = Math.max(0.1, Math.round((currSecondary - 0.1) * 10) / 10);
            setRenderConfig(prev => ({
              ...prev,
              secondaryFontSizeScale: nextSecondary,
              secondaryFontSizeRatio: nextSecondary / (prev.fontSizeScale || 1.0),
            }));
            toast.success(`Prev/Next Font Size: ${(nextSecondary * 100).toFixed(0)}%`, { id: 'secondary-font-size' });
          }
          break;
        case '7': // Increase Prev/Next Font Size
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          {
            const currSecondary = renderConfigRef.current.secondaryFontSizeScale ?? 1.0;
            const nextSecondary = Math.min(3.0, Math.round((currSecondary + 0.1) * 10) / 10);
            setRenderConfig(prev => ({
              ...prev,
              secondaryFontSizeScale: nextSecondary,
              secondaryFontSizeRatio: nextSecondary / (prev.fontSizeScale || 1.0),
            }));
            toast.success(`Prev/Next Font Size: ${(nextSecondary * 100).toFixed(0)}%`, { id: 'secondary-font-size' });
          }
          break;
        case '8': // Decrease UI Scale
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          setUiScale(prev => {
            const next = Math.max(0.5, Math.round((prev - 0.05) * 100) / 100);
            toast.success(`UI Scale: ${Math.round(next * 100)}%`, { id: 'ui-scale' });
            return next;
          });
          break;
        case '9': // Increase UI Scale
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          setUiScale(prev => {
            const next = Math.min(2.0, Math.round((prev + 0.05) * 100) / 100);
            toast.success(`UI Scale: ${Math.round(next * 100)}%`, { id: 'ui-scale' });
            return next;
          });
          break;
        case '0': // Reset UI Scale
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) break;
          e.preventDefault();
          setUiScale(1.0);
          toast.success("UI Scale: 100%", { id: 'ui-scale' });
          break;
        case 'q': // Toggle Lyric Visibility Mode (Default / Auto)
          e.preventDefault();
          setRenderConfig(prev => {
            const next = (prev.lyricVisibilityMode ?? 'default') === 'auto' ? 'default' : 'auto';
            toast.success(`Lyric Visibility: ${next === 'auto' ? 'Auto' : 'Default'}`, { id: 'lyric-visibility-mode' });
            return { ...prev, lyricVisibilityMode: next };
          });
          break;

      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, repeatMode, duration, abPointA, abPointB, handleSetAbPoint, handleClearAbPoints, jumpToRelativeLyricLine, activeTab, isRendering, resetIdleTimer, handleAbortRender, isPlaylistMode, playNextSong, playPreviousSong, toast, isMinimalMode, preset, bypassAutoHide, isMuted, showRenderSettings, showShortcutInfo, showTranscribeSettings, transcribeModalInitialTab, openBottomDropdown]);

  // Smooth Playback Animation Loop (Throttled to ~30fps)
  useEffect(() => {
    let animationFrameId: number;
    let lastFrameTime = 0;
    const fpsInterval = 1000 / 30;

    const animate = (now: number) => {
      if (audioRef.current && !audioRef.current.paused && isPlaying) {
        animationFrameId = requestAnimationFrame(animate);

        const elapsed = now - lastFrameTime;

        if (elapsed > fpsInterval) {
          lastFrameTime = now - (elapsed % fpsInterval);
          setCurrentTime(audioRef.current.currentTime);
        }
      }
    };

    if (isPlaying && !isRendering) {
      animationFrameId = requestAnimationFrame(animate);
    }

    return () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [isPlaying, isRendering]);

  // --- Render Helpers ---

  // Combine manual visibility with mouse idle state
  // BypassAutoHide overrides mouse idle.
  const isHeaderVisible = showInfo && (!isMouseIdle || bypassAutoHide) && !isRendering;
  const isFooterVisible = showPlayer && (!isMouseIdle || bypassAutoHide || openBottomDropdown !== null) && !isRendering && !isMinimalMode;

  useEffect(() => {
    if (isRendering || !showPlayer || isMinimalMode) {
      setOpenBottomDropdown(null);
    }
  }, [isRendering, showPlayer, isMinimalMode]);

  const activeSlide = activeVisualSlides.length > 0 ? activeVisualSlides[0] : null;

  const backgroundStyle = activeSlide
    ? { backgroundImage: `url(${activeSlide.url})` }
    : metadata.coverUrl
      ? { backgroundImage: `url(${metadata.coverUrl})` }
      : undefined;

  // Video Sync Logic
  const bgVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    // 1. Active Visual Slides Sync
    activeVisualSlides.forEach(slide => {
      // Check visibility
      const layer = slide.layer || 0;
      if (renderConfig.layerVisibility?.visual?.[layer] === false) return;

      if (slide.type === 'video') {
        const vid = document.getElementById(`video-preview-${slide.id}`) as HTMLVideoElement;
        if (vid) {
          if (isRendering) {
            if (!vid.paused) vid.pause();
          } else {
            const speed = slide.playbackRate || 1;
            let relTime = ((currentTime - slide.startTime) * speed) + (slide.mediaStartOffset || 0);

            // Auto-Loop Logic
            const sourceDuration = slide.mediaDuration || vid.duration;
            if (sourceDuration && sourceDuration > 0 && relTime >= sourceDuration) {
              relTime = relTime % sourceDuration;
            }

            // Sync Playback Rate
            if (Math.abs(vid.playbackRate - speed) > 0.01) vid.playbackRate = speed;

            // Check if we need to sync timestamps (fix drift/seeks)
            if (Math.abs(vid.currentTime - relTime) > 0.2) {
              vid.currentTime = relTime;
            }

            // Sync Muted State & Volume
            const shouldMute = slide.isMuted !== false; // Default true (muted)
            if (vid.muted !== shouldMute) vid.muted = shouldMute;

            const targetVolume = slide.volume !== undefined ? slide.volume : 1;
            if (Math.abs(vid.volume - targetVolume) > 0.01) vid.volume = targetVolume;

            if (isPlaying && vid.paused) {
              vid.play().catch(() => { }); // catch interrupt errors
            } else if (!isPlaying && !vid.paused) {
              vid.pause();
            }
          }
        }
      }
    });

    // 2. Background Video (Metadata OR Custom)
    // Only play if no active slide covers it, OR if we want it to run behind.
    // Let's run it always but maybe pause if not visible?
    // For now, simple sync:
    if ((metadata.backgroundType === 'video' || renderConfig.backgroundSource === 'video') && bgVideoRef.current) {
      const vid = bgVideoRef.current;

      if (isRendering) {
        if (!vid.paused) vid.pause();
      } else {
        // Sync with modulo for Looping
        const vidDuration = vid.duration || 1;
        const targetTime = currentTime % vidDuration;

        // Sync if drifted > 0.1s (Smoother scrubbing)
        if (Math.abs(vid.currentTime - targetTime) > 0.1) {
          vid.currentTime = targetTime;
        }

        if (isPlaying && vid.paused) {
          vid.play().catch(() => { });
        } else if (!isPlaying && !vid.paused) {
          vid.pause();
        }
      }
    }


    // 3. Audio Slides Sync (Preview)
    // We iterate over ALL audio slides that SHOULD be playing (activeAudioSlides)
    activeAudioSlides.forEach(s => {
      const aud = document.getElementById(`audio-preview-${s.id}`) as HTMLAudioElement;
      if (aud) {
        const speed = s.playbackRate || 1;
        const relTime = ((currentTime - s.startTime) * speed) + (s.mediaStartOffset || 0);

        // Sync Playback Rate
        if (Math.abs(aud.playbackRate - speed) > 0.01) aud.playbackRate = speed;

        if (Math.abs(aud.currentTime - relTime) > 0.2) aud.currentTime = relTime;

        const shouldMute = s.isMuted === true;
        if (aud.muted !== shouldMute) aud.muted = shouldMute;

        const targetVol = s.volume !== undefined ? s.volume : 1;
        if (Math.abs(aud.volume - targetVol) > 0.01) aud.volume = targetVol;

        if (isPlaying && aud.paused) aud.play().catch(() => { });
        else if (!isPlaying && !aud.paused) aud.pause();
      }
    });

  }, [currentTime, isPlaying, activeVisualSlides, metadata, activeAudioSlides, renderConfig.layerVisibility]);

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onTouchStart={handleTouchStart}
      onDoubleClick={handleDisplayDoubleClick}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`relative bg-black overflow-hidden flex font-sans select-none ${isMouseIdle && !bypassAutoHide ? 'cursor-none' : ''}`}
      style={{
        width: `${100 / uiScale}vw`,
        height: `${100 / uiScale}dvh`,
        transform: `scale(${uiScale})`,
        transformOrigin: 'top left',
      }}
    >
      {/* Drag and Drop Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-8 transition-all duration-300 pointer-events-none">
          <div className="border-2 border-dashed border-purple-500/50 bg-zinc-950/40 backdrop-blur-xl rounded-3xl p-10 max-w-2xl w-full flex flex-col items-center text-center space-y-8 animate-pulse shadow-[0_0_50px_rgba(168,85,247,0.15)] pointer-events-none">
            <div className="p-5 bg-purple-500/10 rounded-full text-purple-400 ring-4 ring-purple-500/5 animate-bounce">
              <Upload size={48} />
            </div>
            
            <div className="space-y-3">
              <h2 className="text-3xl font-extrabold text-white tracking-tight">Drop files to load</h2>
              <p className="text-zinc-400 max-w-md text-sm leading-relaxed">
                Release your files anywhere to instantly import them into the player and maker workspace.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-6 w-full pt-4 border-t border-white/5">
              <div className="flex flex-col items-center space-y-2 p-4 bg-white/5 rounded-2xl border border-white/5">
                <div className="text-purple-400 bg-purple-500/10 p-3 rounded-xl">
                  <Music size={24} />
                </div>
                <span className="text-xs font-bold text-zinc-200">Audio / Video</span>
                <span className="text-[10px] text-zinc-500">MP3, WAV, FLAC, MP4...</span>
              </div>

              <div className="flex flex-col items-center space-y-2 p-4 bg-white/5 rounded-2xl border border-white/5">
                <div className="text-emerald-400 bg-emerald-500/10 p-3 rounded-xl">
                  <FileText size={24} />
                </div>
                <span className="text-xs font-bold text-zinc-200">Lyrics / Subtitles</span>
                <span className="text-[10px] text-zinc-500">LRC, eLRC, TTML, SRT, VTT, ASS, JSON, TXT...</span>
              </div>

              <div className="flex flex-col items-center space-y-2 p-4 bg-white/5 rounded-2xl border border-white/5">
                <div className="text-pink-400 bg-pink-500/10 p-3 rounded-xl">
                  <Type size={24} />
                </div>
                <span className="text-xs font-bold text-zinc-200">Custom Font</span>
                <span className="text-[10px] text-zinc-500">TTF, OTF, WOFF, WOFF2...</span>
              </div>
            </div>
          </div>
        </div>
      )}
      <audio
        key={audioElementKey}
        ref={audioRef}
        src={audioSrc || undefined}
        loop={repeatMode === 'one'}
        muted={isMuted}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => {
          if (isRendering) return;

          // Global Queue Handling (Active regardless of Playist UI visibility)
          const hasQueue = playlist.length > 0;

          if (repeatMode === 'one') {
            // Handled by loop attribute, but purely for backup:
            // if (!audioRef.current?.loop) audioRef.current?.play();
          } else if (repeatMode === 'ab') {
            if (abLoopBounds && audioRef.current) {
              audioRef.current.currentTime = abLoopBounds.start;
              setCurrentTime(abLoopBounds.start);
              audioRef.current.play().catch(() => setIsPlaying(false));
            } else {
              setIsPlaying(false);
            }
          } else if (repeatMode === 'all_repeat') {
            // Loop All: Always go next (loops around)
            if (hasQueue) {
              playNextSong();
            } else {
              // Single file loop equivalent
              audioRef.current?.play();
            }
          } else if (repeatMode === 'all') {
            // Play All (No Repeat): Stop at end
            if (hasQueue) {
              if (currentTrackIndex < playlist.length - 1) {
                playNextSong();
              } else {
                setIsPlaying(false);
              }
            } else {
              setIsPlaying(false);
            }
          } else {
            // Off: Stop
            setIsPlaying(false);
          }
        }}
        crossOrigin="anonymous"
      />

      {/* Audio Preview Elements */}
      {activeAudioSlides.map(s => (
        <audio
          key={s.id}
          id={`audio-preview-${s.id}`}
          src={s.url}
          className="hidden"
          playsInline
        />
      ))}

      {/* Hidden Rendering Canvas */}
      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
        className="absolute top-0 left-0 hidden pointer-events-none opacity-0"
      />

      {/* --- Visual Layer --- */}
      <div className="absolute inset-0 bg-black overflow-hidden pointer-events-none">
        {/* 1. Base Background */}
        {(renderConfig.backgroundSource === 'color' || renderConfig.backgroundSource === 'threejs') && (
          <div className="absolute inset-0" style={{ backgroundColor: renderConfig.backgroundSource === 'threejs' ? (renderConfig.threejsBgColor || '#000000') : renderConfig.backgroundColor }} />
        )}
        {renderConfig.backgroundSource === 'gradient' && (
          <div className="absolute inset-0" style={{ background: renderConfig.backgroundGradient }} />
        )}
        {renderConfig.backgroundSource === 'image' && renderConfig.backgroundImage && (
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${renderConfig.backgroundImage})` }} />
        )}
        {renderConfig.backgroundSource === 'video' && renderConfig.backgroundVideo && (
          <video
            ref={bgVideoRef} // Re-use ref for sync logic
            src={renderConfig.backgroundVideo}
            className="absolute inset-0 w-full h-full object-cover"
            muted
            loop
            playsInline
          />
        )}
        {renderConfig.backgroundSource === 'smart-gradient' && (
          <div className="absolute inset-0"
            style={{
              background: (() => {
                const hex = renderConfig.backgroundColor || '#312e81';
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                const color = `${r},${g},${b}`;
                const darker = `${Math.floor(r * 0.6)},${Math.floor(g * 0.6)},${Math.floor(b * 0.6)}`;
                return `linear-gradient(to bottom right, rgb(${color}), rgb(${darker}) 50%, #000000)`;
              })()
            }}
          />
        )}
        {((renderConfig.backgroundSource === 'timeline' && visualSlides.length === 0) || renderConfig.backgroundSource === 'custom') && metadata.coverUrl && (
          metadata.backgroundType === 'video' ? (
            <video
              ref={bgVideoRef}
              src={metadata.coverUrl}
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${isBgVideoReady ? 'opacity-60' : 'opacity-0'}`}
              muted
              loop={!isRendering}
              playsInline
              preload="auto"
              onLoadedData={() => setIsBgVideoReady(true)}
            />
          ) : (
            <div
              className={`absolute inset-0 bg-cover bg-center transition-all duration-700 ease-in-out ${renderConfig.backgroundSource === 'custom' || activeVisualSlides.length === 0 ? 'opacity-60' : 'opacity-0'}`}
              style={{ backgroundImage: `url(${metadata.coverUrl})` }}
            />
          )
        )}

        {/* Solid Color / Gradient / Smart Gradient Background */}
        {(renderConfig.backgroundSource === 'color' || renderConfig.backgroundSource === 'threejs') && (
          <div className="absolute inset-0 transition-all duration-500" style={{ backgroundColor: renderConfig.backgroundSource === 'threejs' ? (renderConfig.threejsBgColor || '#000000') : renderConfig.backgroundColor }}></div>
        )}
        {renderConfig.backgroundSource === 'gradient' && (
          <div className="absolute inset-0 transition-all duration-500" style={{ background: renderConfig.backgroundGradient }}></div>
        )}
        {renderConfig.backgroundSource === 'smart-gradient' && (
          <div className="absolute inset-0 transition-all duration-500"
            style={{
              background: (() => {
                const hex = renderConfig.backgroundColor || '#312e81';
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                const color = `${r},${g},${b}`;
                // Darker: 60%
                const darker = `${Math.floor(r * 0.6)},${Math.floor(g * 0.6)},${Math.floor(b * 0.6)}`;
                return `linear-gradient(to bottom right, rgb(${color}), rgb(${darker}) 50%, #000000)`;
              })()
            }}
          ></div>
        )}

        {/* Default Gradient if nothing */}
        {!metadata.coverUrl && ((renderConfig.backgroundSource === 'timeline' && visualSlides.length === 0) || renderConfig.backgroundSource === 'custom') && (
          <div className="absolute inset-0 bg-gradient-to-br from-indigo-900 via-purple-900 to-black opacity-80"></div>
        )}

        {/* ThreeJS Background */}
        {renderConfig.backgroundSource === 'threejs' && !isRendering && (
          <ThreeBackground
            isPlaying={isPlaying}
            currentTime={currentTime}
            config={renderConfig}
          />
        )}

        {/* 2. Slide Overlay */}
        <div className={`absolute inset-0 pointer-events-none ${renderConfig.backgroundSource === 'timeline' ? 'opacity-100' : 'opacity-0'}`}>
          {renderConfig.backgroundSource === 'timeline' && activeVisualSlides.map(slide => {
            // Check visibility
            const layer = slide.layer || 0;
            if (renderConfig.layerVisibility?.visual?.[layer] === false) return null;

            // Calculate Opacity for Transitions
            const transitionType = renderConfig.visualTransitionType || 'none';
            const transitionDuration = renderConfig.visualTransitionDuration || 1.0;
            let opacity = 1.0;

            if (transitionType !== 'none') {
              // Fade In (Start)
              if (currentTime < slide.startTime + transitionDuration) {
                const prog = (currentTime - slide.startTime) / transitionDuration;
                opacity = Math.max(0, Math.min(1, prog));
              }

              // Fade Out (End/Tail)
              if (currentTime >= slide.endTime) {
                // Check if there is a subsequent clip on the same layer starting immediately (gap < 0.1s)
                // If so, we HOLD opacity at 1.0 (or current max) to let the next clip fade in ON TOP.

                // Optimize: only scan if we are in crossfade mode
                let isCovered = false;
                if (transitionType === 'crossfade') {
                  // We need to access all visualSlides to find neighbors
                  // Note: using visualSlides from closure.
                  isCovered = visualSlides.some(other =>
                    other.id !== slide.id &&
                    (other.layer || 0) === (slide.layer || 0) &&
                    // Check if other starts substantially close to this end
                    other.startTime >= slide.endTime - 0.1 &&
                    other.startTime < slide.endTime + 0.2 // Tolerance
                  );
                }

                if (isCovered) {
                  // Hold opacity to allow dissolved incoming clip
                  // But we should NOT hold if we are detected as "fading in" above? 
                  // No, "Fading In" logic clamps opacity min(1).
                  // Here we clamp max.
                  // If we are covered, we don't reduce opacity.
                } else {
                  const past = currentTime - slide.endTime;
                  const prog = 1 - (past / transitionDuration);
                  opacity = Math.min(opacity, Math.max(0, Math.min(1, prog)));
                }
              } else if (transitionType === 'fade-to-black') {
                // Fade to black logic implies dipping to black between clips.
                // We fade out at the end of the clip *before* the join,
                // and fade in at the start of the next clip (handled above).
                if (currentTime > slide.endTime - transitionDuration) {
                  const prog = (slide.endTime - currentTime) / transitionDuration;
                  opacity = Math.min(opacity, Math.max(0, Math.min(1, prog)));
                }
              }
            }

            return (
              <div key={slide.id} className="absolute inset-0 flex items-center justify-center overflow-hidden" style={{ opacity }}>
                {slide.type === 'video' ? (
                  <video
                    id={`video-preview-${slide.id}`}
                    src={slide.url}
                    className="w-full h-full object-cover"
                    muted={slide.isMuted !== false}
                    playsInline
                  />
                ) : (
                  <div
                    className="w-full h-full bg-cover bg-center"
                    style={{ backgroundImage: `url(${slide.url})` }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Blur / Dim Overlay */}
        {/* Blur / Dim Overlay */}
        <div
          className="absolute inset-0 bg-black/30 transition-all duration-700"
          style={{
            backdropFilter: (renderConfig.backgroundBlurStrength > 0) ? `blur(${renderConfig.backgroundBlurStrength}px)` : (isBlurEnabled ? 'blur(12px)' : 'none'),
            backgroundColor: renderConfig.useRealColorMedia ? 'transparent' : ((renderConfig.backgroundBlurStrength > 0 || isBlurEnabled) ? 'rgba(0,0,0,0.4)' : undefined)
          }}
        ></div>

        {/* Gradient Overlay (Black Bottom-to-Top) */}
        {renderConfig.enableGradientOverlay && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-none z-0" />
        )}

        {/* Audio Visualizer (Web View Only - NOT rendered in export) */}
        {!isRendering && (
          <AudioVisualizer
            audioElement={audioRef.current}
            config={renderConfig}
            isPlaying={isPlaying}
          />
        )}
      </div>

      {/* --- Main Content Area --- */}
      <div className="relative z-10 flex-1 flex flex-col transition-all duration-500 min-w-0">

        {/* Preview Zone Wrapper: constrains absolute overlays (Channel Info, Floating Notes, Song Info) to the preview area only */}
        <div className="relative flex-1 min-h-0 overflow-hidden flex flex-col">

        {/* Special Visual Preset Canvas Live Preview */}
        {isSpecialPreset(preset) && !isRendering && (
          <div className="absolute inset-0 z-[5] pointer-events-none">
            <SpecialPresetPreview
              preset={preset}
              audioRef={audioRef}
              currentAudioFile={currentAudioFile}
              audioSrc={audioSrc}
              currentTime={currentTime}
              duration={duration}
              isPlaying={isPlaying}
              lyrics={effectiveLyrics}
              lyricOffset={lyricOffset}
              metadata={metadata}
              renderConfig={renderConfig}
              customFontName={customFontName}
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              isFullscreen={isFullscreen}
            />
          </div>
        )}

        {/* Channel Info Overlay */}
        {renderConfig.showChannelInfo && isMinimalMode && (
          <div
            className={`absolute z-[60] flex gap-2 p-6 pointer-events-none transition-all duration-500
              ${renderConfig.channelInfoStyle === 'modern' ? 'flex-col items-center' : 'flex-row items-center'}
              ${renderConfig.channelInfoStyle === 'box' ? 'bg-black/40 backdrop-blur-md rounded-xl border border-white/10' : ''}
              ${renderConfig.channelInfoPosition === 'top-left' ? 'top-0 left-0 items-start text-left' :
                renderConfig.channelInfoPosition === 'top-right' ? 'top-0 right-0 items-end text-right' :
                  renderConfig.channelInfoPosition === 'top-center' ? 'top-0 left-1/2 items-center text-center' :
                    renderConfig.channelInfoPosition === 'left-middle' ? 'top-1/2 left-0 items-start text-left' :
                      renderConfig.channelInfoPosition === 'center-middle' ? 'top-1/2 left-1/2 items-center text-center' :
                        renderConfig.channelInfoPosition === 'right-middle' ? 'top-1/2 right-0 items-end text-right' :
                          renderConfig.channelInfoPosition === 'bottom-left' ? 'bottom-0 left-0 items-start text-left' :
                            renderConfig.channelInfoPosition === 'bottom-center' ? 'bottom-0 left-1/2 items-center text-center' :
                              'bottom-0 right-0 items-end text-right'}
            `}
            style={{
              transform: `${renderConfig.channelInfoPosition?.includes('center') ? 'translateX(-50%)' : ''} ${renderConfig.channelInfoPosition?.includes('middle') ? 'translateY(-50%)' : ''} scale(${renderConfig.channelInfoSizeScale ?? 1})`,
              transformOrigin: renderConfig.channelInfoPosition?.includes('top')
                ? (renderConfig.channelInfoPosition?.includes('center') ? 'top center' : renderConfig.channelInfoPosition?.includes('left') ? 'top left' : 'top right')
                : renderConfig.channelInfoPosition?.includes('middle')
                  ? (renderConfig.channelInfoPosition?.includes('center') ? 'center center' : renderConfig.channelInfoPosition?.includes('left') ? 'center left' : 'center right')
                  : (renderConfig.channelInfoPosition?.includes('center') ? 'bottom center' : renderConfig.channelInfoPosition?.includes('left') ? 'bottom left' : 'bottom right'),
              // Smart Margin: If center (future proof), only vertical. If corner, all sides.
              ...(renderConfig.channelInfoPosition?.includes('middle')
                ? (renderConfig.channelInfoPosition?.includes('left') ? { marginLeft: `${(renderConfig.channelInfoMarginScale ?? 1) * 1.5}rem` } : renderConfig.channelInfoPosition?.includes('right') ? { marginRight: `${(renderConfig.channelInfoMarginScale ?? 1) * 1.5}rem` } : {})
                : renderConfig.channelInfoPosition?.includes('center')
                  ? (renderConfig.channelInfoPosition?.includes('top') ? { marginTop: `${(renderConfig.channelInfoMarginScale ?? 1) * 1.5}rem` } : { marginBottom: `${(renderConfig.channelInfoMarginScale ?? 1) * 1.5}rem` })
                  : { margin: `${(renderConfig.channelInfoMarginScale ?? 1) * 1.5}rem` })
            }}
          >
            {renderConfig.channelInfoImage && renderConfig.channelInfoStyle !== 'minimal' && (
              <img
                src={renderConfig.channelInfoImage}
                alt="Channel"
                className={`w-20 h-20 object-contain drop-shadow-lg ${renderConfig.channelInfoStyle === 'circle' ? 'rounded-full' : ''}`}
              />
            )}
            {renderConfig.channelInfoText && renderConfig.channelInfoStyle !== 'logo' && (
              (() => {
                const text = renderConfig.channelInfoText.trim();
                // Relaxed detection: checks for <svg tag presence
                const isSvg = /<svg[\s\S]*?>/i.test(text);

                if (isSvg) {
                  return (
                    <div
                      className={`font-bold drop-shadow-md text-lg inline-flex items-center gap-1
                        ${(renderConfig.channelInfoStyle === 'minimal' || renderConfig.channelInfoStyle === 'box') ? '' : 'px-2 py-1 bg-black/20 rounded-lg backdrop-blur-sm'}
                        [&>svg]:w-auto [&>svg]:h-[1.5em]`}
                      style={{
                        fontFamily: renderConfig.channelInfoFontFamily,
                        color: renderConfig.channelInfoFontColor || 'white',
                        fontWeight: renderConfig.channelInfoFontWeight || 'bold',
                        fontStyle: renderConfig.channelInfoFontStyle || 'normal'
                      }}
                      dangerouslySetInnerHTML={{ __html: text }}
                    />
                  );
                }

                return (
                  <p
                    dir="auto"
                    className={`font-bold drop-shadow-md text-lg 
                    ${(renderConfig.channelInfoStyle === 'minimal' || renderConfig.channelInfoStyle === 'box') ? '' : 'px-2 py-1 bg-black/20 rounded-lg backdrop-blur-sm'}`}
                    style={{
                      fontFamily: renderConfig.channelInfoFontFamily
                        ? ensureRtlFontFallback(renderConfig.channelInfoFontFamily, scriptPresence.hasArabic, scriptPresence.hasHebrew)
                        : undefined,
                      color: renderConfig.channelInfoFontColor || 'white',
                      fontWeight: renderConfig.channelInfoFontWeight || 'bold',
                      fontStyle: renderConfig.channelInfoFontStyle || 'normal'
                    }}>
                    {renderConfig.channelInfoText}
                  </p>
                );
              })()
            )}
          </div>
        )}

        {/* Floating Notes Overlay */}
        {renderConfig.showFloatingNotes && showFloatingNotesPreview && isMinimalMode && (
          <div
            className={`absolute z-[55] flex p-4 pointer-events-none transition-all duration-500 overflow-hidden
              ${floatingNotesLayout === 'media-left-text' ? 'flex-row items-stretch gap-3' :
                floatingNotesLayout === 'media-right-text' ? 'flex-row-reverse items-stretch gap-3' :
                  floatingNotesLayout === 'media-top-text' ? 'flex-col items-stretch gap-3' :
                    floatingNotesLayout === 'media-bottom-text' ? 'flex-col-reverse items-stretch gap-3' :
                      `flex-col justify-center ${
                        renderConfig.floatingNotesTextAlign === 'center' ? 'items-center' :
                        renderConfig.floatingNotesTextAlign === 'right' ? 'items-end' : 'items-start'
                      }`}
              ${renderConfig.floatingNotesPosition === 'top-left' ? 'top-0 left-0 text-left' :
                renderConfig.floatingNotesPosition === 'top-right' ? 'top-0 right-0 text-right' :
                  renderConfig.floatingNotesPosition === 'top-center' ? 'top-0 left-1/2 text-center' :
                    renderConfig.floatingNotesPosition === 'left-middle' ? 'top-1/2 left-0 text-left' :
                      renderConfig.floatingNotesPosition === 'center-middle' ? 'top-1/2 left-1/2 text-center' :
                        renderConfig.floatingNotesPosition === 'right-middle' ? 'top-1/2 right-0 text-right' :
                          renderConfig.floatingNotesPosition === 'bottom-left' ? 'bottom-0 left-0 text-left' :
                            renderConfig.floatingNotesPosition === 'bottom-center' ? 'bottom-0 left-1/2 text-center' :
                              'bottom-0 right-0 text-right'}
            `}
            style={{
              width: `${renderConfig.floatingNotesWidth || 300}px`,
              height: `${renderConfig.floatingNotesHeight || 150}px`,
              backgroundColor: renderConfig.floatingNotesShape !== 'none' ? (renderConfig.floatingNotesFillColor || '#000000') : 'transparent',
              opacity: renderConfig.floatingNotesOpacity ?? 0.8,
              border: renderConfig.floatingNotesShape !== 'none' && floatingNotesOutlineSize > 0
                ? `${floatingNotesOutlineSize}px solid ${renderConfig.floatingNotesOutlineColor || '#ffffff'}`
                : 'none',
              borderRadius: renderConfig.floatingNotesShape === 'rounded' ? '12px' : '0px',
              transform: `${renderConfig.floatingNotesPosition?.includes('center') ? 'translateX(-50%)' : ''} ${renderConfig.floatingNotesPosition?.includes('middle') ? 'translateY(-50%)' : ''}`,
              transformOrigin: renderConfig.floatingNotesPosition?.includes('top')
                ? (renderConfig.floatingNotesPosition?.includes('center') ? 'top center' : renderConfig.floatingNotesPosition?.includes('left') ? 'top left' : 'top right')
                : renderConfig.floatingNotesPosition?.includes('middle')
                  ? (renderConfig.floatingNotesPosition?.includes('center') ? 'center center' : renderConfig.floatingNotesPosition?.includes('left') ? 'center left' : 'center right')
                  : (renderConfig.floatingNotesPosition?.includes('center') ? 'bottom center' : renderConfig.floatingNotesPosition?.includes('left') ? 'bottom left' : 'bottom right'),
              ...(renderConfig.floatingNotesPosition?.includes('middle')
                ? (renderConfig.floatingNotesPosition?.includes('left') ? { marginLeft: `${(renderConfig.floatingNotesMarginScale ?? 1) * 1.5}rem` } : renderConfig.floatingNotesPosition?.includes('right') ? { marginRight: `${(renderConfig.floatingNotesMarginScale ?? 1) * 1.5}rem` } : {})
                : renderConfig.floatingNotesPosition?.includes('center')
                  ? (renderConfig.floatingNotesPosition?.includes('top') ? { marginTop: `${(renderConfig.floatingNotesMarginScale ?? 1) * 1.5}rem` } : { marginBottom: `${(renderConfig.floatingNotesMarginScale ?? 1) * 1.5}rem` })
                  : { margin: `${(renderConfig.floatingNotesMarginScale ?? 1) * 1.5}rem` })
            }}
          >
            {/* Media rendering */}
            {floatingNotesLayout !== 'text-only' && renderConfig.floatingNotesMedia && (
              <div
                className={getFloatingNotesMediaContainerClass(floatingNotesLayout)}
                style={getFloatingNotesMediaFlexStyle(floatingNotesLayout, floatingNotesMediaSizeScale)}
              >
                {renderConfig.floatingNotesMediaType === 'video' ? (
                  <video
                    key={renderConfig.floatingNotesMedia}
                    src={renderConfig.floatingNotesMedia}
                    className="max-w-full max-h-full object-contain"
                    style={{ objectPosition: getFloatingNotesMediaObjectPosition(floatingNotesLayout) }}
                    muted
                    loop
                    autoPlay
                    playsInline
                  />
                ) : (
                  <img
                    key={renderConfig.floatingNotesMedia}
                    src={renderConfig.floatingNotesMedia}
                    alt="Notes media"
                    className="max-w-full max-h-full object-contain"
                    style={{ objectPosition: getFloatingNotesMediaObjectPosition(floatingNotesLayout) }}
                  />
                )}
              </div>
            )}
            {/* Text rendering */}
            {floatingNotesLayout !== 'media-only' && renderConfig.floatingNotesText && (
              <div
                dir="auto"
                className="flex-1 min-w-0 min-h-0 overflow-y-auto whitespace-pre-wrap"
                style={{
                  fontFamily: renderConfig.floatingNotesFontFamily
                    ? ensureRtlFontFallback(renderConfig.floatingNotesFontFamily, scriptPresence.hasArabic, scriptPresence.hasHebrew)
                    : undefined,
                  color: renderConfig.floatingNotesFontColor || 'white',
                  fontWeight: renderConfig.floatingNotesFontWeight || 'normal',
                  fontStyle: renderConfig.floatingNotesFontStyle || 'normal',
                  textAlign: renderConfig.floatingNotesTextAlign || 'left',
                  fontSize: `${12 * floatingNotesFontSizeScale}px`,
                }}
              >
                {renderConfig.floatingNotesText}
              </div>
            )}
          </div>
        )}

        {/* Minimal Mode Song Info Overlay */}
        {isMinimalMode && !isSpecialPreset(preset) && (
          <div
            className={`absolute z-20 flex flex-col gap-2 p-6 transition-all duration-500 pointer-events-none
              ${isHeaderVisible ? 'opacity-100' : 'opacity-0'}
              ${renderConfig.infoPosition === 'top-left' ? 'top-0 left-0 items-start text-left' :
                renderConfig.infoPosition === 'top-right' ? 'top-0 right-0 items-end text-right' :
                  renderConfig.infoPosition === 'top-center' ? 'top-0 left-1/2 items-center text-center' :
                    renderConfig.infoPosition === 'left-middle' ? 'top-1/2 left-0 items-start text-left' :
                      renderConfig.infoPosition === 'center-middle' ? 'top-1/2 left-1/2 items-center text-center' :
                        renderConfig.infoPosition === 'right-middle' ? 'top-1/2 right-0 items-end text-right' :
                          renderConfig.infoPosition === 'bottom-left' ? 'bottom-0 left-0 items-start text-left' :
                            renderConfig.infoPosition === 'bottom-right' ? 'bottom-0 right-0 items-end text-right' :
                              renderConfig.infoPosition === 'bottom-center' ? 'bottom-0 left-1/2 items-center text-center' :
                                'top-0 left-0 items-start text-left'}
            `}
            style={{
              transform: `${renderConfig.infoPosition?.includes('center') ? 'translateX(-50%)' : ''} ${renderConfig.infoPosition?.includes('middle') ? 'translateY(-50%)' : ''} scale(${renderConfig.infoSizeScale ?? 1})`,
              transformOrigin: renderConfig.infoPosition?.includes('top')
                ? (renderConfig.infoPosition?.includes('center') ? 'top center' : renderConfig.infoPosition?.includes('right') ? 'top right' : 'top left')
                : renderConfig.infoPosition?.includes('middle')
                  ? (renderConfig.infoPosition?.includes('center') ? 'center center' : renderConfig.infoPosition?.includes('right') ? 'center right' : 'center left')
                  : (renderConfig.infoPosition?.includes('center') ? 'bottom center' : renderConfig.infoPosition?.includes('right') ? 'bottom right' : 'bottom left'),
              // Smart Margin for Minimal Mode:
              // For Center positions, we only want to push from the top/bottom edge, not shift horizontally (which standard margin does if not careful)
              // For Corner positions, margin on all sides acts as inset padding nicely.
              ...(renderConfig.infoPosition?.includes('middle')
                ? (renderConfig.infoPosition?.includes('left') ? { marginLeft: `${(renderConfig.infoMarginScale ?? 1) * 1.5}rem` } : renderConfig.infoPosition?.includes('right') ? { marginRight: `${(renderConfig.infoMarginScale ?? 1) * 1.5}rem` } : {})
                : renderConfig.infoPosition?.includes('center')
                  ? (renderConfig.infoPosition?.includes('top') ? { marginTop: `${(renderConfig.infoMarginScale ?? 1) * 1.5}rem` } : { marginBottom: `${(renderConfig.infoMarginScale ?? 1) * 1.5}rem` })
                  : { margin: `${(renderConfig.infoMarginScale ?? 1) * 1.5}rem` })
            }}
          >
            {/* Inner Content Wrapper to handle layout styles */}
            <div className={`
              flex items-center gap-4 ${isHeaderVisible ? 'pointer-events-auto' : 'pointer-events-none'}
              ${renderConfig.infoPosition?.includes('center') ? 'flex-col justify-center' : ''}
              ${renderConfig.infoPosition?.includes('right') ? 'flex-row-reverse' : 'flex-row'}
              ${renderConfig.infoStyle === 'box' ? 'bg-black/40 backdrop-blur-md p-4 rounded-xl border border-white/10' : ''}
              ${(renderConfig.infoStyle === 'modern' || renderConfig.infoStyle === 'minimal') ? '' : ''}
            `}>

              {/* Cover Art */}
              <div className={`relative group shrink-0 transition-opacity duration-300 
                ${!renderConfig.showCover || renderConfig.infoStyle === 'minimal' || renderConfig.infoStyle === 'modern' ? 'hidden' : 'block'}
                ${renderConfig.infoStyle === 'circle_art' ? 'rounded-full' : 'rounded-md'}
                overflow-hidden bg-zinc-800 shadow-lg border border-white/10
                w-12 h-12 md:w-16 md:h-16
              `}>
                {metadata.coverUrl ? (
                  metadata.backgroundType === 'video' ? (
                    <video src={metadata.coverUrl} className="w-full h-full object-cover" muted loop onMouseOver={e => e.currentTarget.play()} onMouseOut={e => e.currentTarget.pause()} />
                  ) : (
                    <img src={metadata.coverUrl} alt="Cover" className="w-full h-full object-cover" />
                  )
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-500">
                    <Music size={24} />
                  </div>
                )}
                <label className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity">
                  <Upload size={20} className="text-white" />
                  <input type="file" accept="image/*,video/*" className="hidden" onChange={handleMetadataUpload} />
                </label>
              </div>

              {/* Text Info */}
              <div className={`flex flex-col justify-center ${renderConfig.infoPosition?.includes('right') ? 'items-end' : renderConfig.infoPosition?.includes('center') ? 'items-center' : 'items-start'}`}>
                {/* Title */}
                <h1
                  dir="auto"
                  className={`font-bold drop-shadow-md line-clamp-1 transition-opacity duration-300 
                  ${!renderConfig.showTitle ? 'opacity-0 h-0 w-0' : 'opacity-100'}
                  ${renderConfig.infoStyle === 'minimal' ? 'text-sm' : renderConfig.infoStyle === 'modern' || renderConfig.infoStyle === 'modern_art' ? 'text-xl' : 'text-lg'}
                `}
                  style={{
                    fontFamily: renderConfig.infoFontFamily
                      ? ensureRtlFontFallback(renderConfig.infoFontFamily, scriptPresence.hasArabic, scriptPresence.hasHebrew)
                      : undefined,
                    color: renderConfig.infoFontColor || 'white',
                    fontWeight: renderConfig.infoFontWeight || 'bold',
                    fontStyle: renderConfig.infoFontStyle || 'normal'
                  }}
                >{metadata.title}</h1>

                {/* Artist */}
                <div className={`flex items-center gap-2 transition-opacity duration-300 
                  ${!renderConfig.showArtist ? 'opacity-0 h-0 w-0' : 'opacity-100'}
                `}>
                  <p
                    dir="auto"
                    className={`drop-shadow-md
                    ${renderConfig.infoStyle === 'minimal' ? 'text-[10px]' : (renderConfig.infoStyle === 'modern' || renderConfig.infoStyle === 'modern_art') ? 'text-sm font-medium' : 'text-xs'}
                  `}
                    style={{
                      fontFamily: renderConfig.infoFontFamily
                        ? ensureRtlFontFallback(renderConfig.infoFontFamily, scriptPresence.hasArabic, scriptPresence.hasHebrew)
                        : undefined,
                      color: renderConfig.infoFontColor || (renderConfig.infoStyle === 'minimal' ? '#a1a1aa' : '#d4d4d8'),
                      fontWeight: renderConfig.infoFontWeight || 'bold',
                      fontStyle: renderConfig.infoFontStyle || 'normal'
                    }}
                  >{metadata.artist}</p>

                </div>
              </div>
            </div>
          </div>
        )}

        {/* Top Bar (Song Info) */}
        <div className={`relative z-20 transition-all duration-500 ease-in-out overflow-hidden ${(isHeaderVisible && !isMinimalMode) ? 'max-h-80 md:max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
          <div className="p-4 md:p-6 flex flex-col md:flex-row justify-between items-start gap-4 md:gap-0">
            <div className="flex gap-4">
              <div className="flex gap-4 items-center">
                <div className={`relative group w-16 h-16 rounded-md overflow-hidden bg-zinc-800 shadow-lg border border-white/10 shrink-0 transition-opacity duration-300 ${!renderConfig.showCover ? 'opacity-0 scale-75 pointer-events-none w-0 h-0 -ml-4' : 'opacity-100 scale-100'}`}>
                  {metadata.coverUrl ? (
                    metadata.backgroundType === 'video' ? (
                      <video src={metadata.coverUrl} className="w-full h-full object-cover" muted loop onMouseOver={e => e.currentTarget.play()} onMouseOut={e => e.currentTarget.pause()} />
                    ) : (
                      <img src={metadata.coverUrl} alt="Cover" className="w-full h-full object-cover" />
                    )
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-500">
                      <Music size={24} />
                    </div>
                  )}
                  <label className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity">
                    <Upload size={20} className="text-white" />
                    <input type="file" accept="image/*,video/*" className="hidden" onChange={handleMetadataUpload} />
                  </label>
                </div>
                <div>
                  <h1 dir="auto" className={`text-xl font-bold text-white drop-shadow-md line-clamp-1 transition-opacity duration-300 ${!renderConfig.showTitle ? 'opacity-0' : 'opacity-100'}`}>{metadata.title}</h1>
                  <div className={`flex items-center gap-2 transition-opacity duration-300 ${!renderConfig.showArtist ? 'opacity-0' : 'opacity-100'}`}>
                    <p dir="auto" className="text-zinc-300 text-sm drop-shadow-md">{metadata.artist}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className={`flex gap-2 flex-wrap ${isMinimalMode ? 'hidden' : ''}`}>
              <a
                href="https://github.com/dotslashgabut/immersive-audio-player-lyric-video-maker"
                target="_blank"
                rel="noopener noreferrer"
                title="Immersive Audio Player & Lyric Video Maker | GitHub"
                className="px-3 py-2 rounded-full transition-colors bg-black/30 text-zinc-300 hover:bg-white/10 text-xs font-bold flex items-center"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="#eee" className="bi bi-github"
                  viewBox="0 0 16 16">
                  <path
                    d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
                </svg>
              </a>
              <a
                href="https://dotslashgabut.github.io/lyricseditor/"
                target="_blank"
                rel="noopener noreferrer"
                title="Premium Lyrics Editor - LRC, SRT, VTT, TTML & Subtitle Sync Tool"
                className="px-3 py-2 rounded-full transition-colors bg-black/30 text-zinc-300 hover:bg-white/10 text-xs font-bold flex items-center"
              >
                LyricsEditor
              </a>
              <a
                href="https://dotslashgabut.github.io/clipmaker/"
                target="_blank"
                rel="noopener noreferrer"
                title="ClipMaker - Turn a song into a shareable video clip."
                className="px-3 py-2 rounded-full transition-colors bg-black/30 text-zinc-300 hover:bg-white/10 text-xs font-bold flex items-center"
              >
                ClipMaker
              </a>
              <button
                onClick={() => setBypassAutoHide(!bypassAutoHide)}
                className={`p-2 rounded-full transition-colors ${bypassAutoHide ? 'bg-purple-600/50 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Bypass Auto-hide (H)"
              >
                {bypassAutoHide ? <Eye size={20} /> : <EyeOff size={20} />}
              </button>
              <div className="flex items-center gap-1 bg-black/30 text-zinc-300 rounded-full px-2 py-1 text-xs font-bold border border-white/5 h-9">
                <button
                  onClick={() => setUiScale(prev => Math.max(0.5, Math.round((prev - 0.05) * 100) / 100))}
                  className="w-5 h-5 rounded-full hover:bg-white/10 hover:text-white transition-colors flex items-center justify-center font-bold text-sm"
                  title="Decrease UI Scale (8)"
                >
                  -
                </button>
                <button
                  onClick={() => setUiScale(1.0)}
                  className="px-1 font-bold text-[10px] hover:text-white select-none transition-colors text-center min-w-[28px]"
                  title="Reset UI Scale to 100% (Click)"
                >
                  {Math.round(uiScale * 100)}%
                </button>
                <button
                  onClick={() => setUiScale(prev => Math.min(2.0, Math.round((prev + 0.05) * 100) / 100))}
                  className="w-5 h-5 rounded-full hover:bg-white/10 hover:text-white transition-colors flex items-center justify-center font-bold text-sm"
                  title="Increase UI Scale (9)"
                >
                  +
                </button>
              </div>
              <button
                onClick={() => setIsMinimalMode(!isMinimalMode)}
                className={`p-2 rounded-full transition-colors ${isMinimalMode ? 'bg-purple-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Minimal Mode (O)"
              >
                {isMinimalMode ? <Maximize size={20} /> : <Minimize size={20} />}
              </button>
              <button
                onClick={() => {
                  const newMode = !isPlaylistMode;
                  setIsPlaylistMode(newMode);
                  if (newMode) setActiveTab(TabView.PLAYER);
                }}
                className={`p-2 rounded-full transition-colors ${isPlaylistMode ? 'bg-orange-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Toggle Playlist (P)"
              >
                <ListMusic size={20} />
              </button>
              <button
                onClick={() => {
                  if (isPlaylistMode) setIsPlaylistMode(false);
                  setActiveTab(activeTab === TabView.PLAYER ? TabView.EDITOR : TabView.PLAYER);
                }}
                className={`p-2 rounded-full transition-colors ${activeTab === TabView.EDITOR && !isPlaylistMode ? 'bg-purple-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Toggle Timeline (T)"
              >
                <Film size={20} />
              </button>
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setShowTranscribeSettings(!showTranscribeSettings);
                }}
                className={`p-2 rounded-full transition-colors ${showTranscribeSettings ? 'bg-orange-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Config & Transcription (U) · Audio Censor (Shift+U)"
                aria-label="Config and Transcription Settings"
              >
                <Mic size={20} />
              </button>
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setShowRenderSettings(!showRenderSettings);
                }}
                className={`p-2 rounded-full transition-colors ${showRenderSettings ? 'bg-purple-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Render Settings (D)"
              >
                <Settings size={20} />
              </button>
              <button
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setShowShortcutInfo(!showShortcutInfo);
                }}
                className={`p-2 rounded-full transition-colors ${showShortcutInfo ? 'bg-purple-600 text-white' : 'bg-black/30 text-zinc-300 hover:bg-white/10'}`}
                title="Keyboard Shortcuts (K)"
              >
                <Keyboard size={20} />
              </button>
              <button
                onClick={toggleFullscreen}
                className="p-2 rounded-full bg-black/30 text-zinc-300 hover:bg-white/10 transition-colors"
                title="Fullscreen (F)"
              >
                {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>
            </div>
          </div>
        </div>

        {/* Center Stage: Lyrics */}
        {isSpecialPreset(preset) ? (
          <div className="flex-1 flex items-center justify-center relative pointer-events-none">
            {!activeSlide && !audioSrc && lyrics.length === 0 && playlist.length === 0 && (
              <div className="z-10 bg-black/55 backdrop-blur-md border border-white/10 rounded-2xl px-6 py-4 text-center text-zinc-300/80 shadow-xl">
                <p className="text-sm font-medium">Drag &amp; drop audio + lyrics to preview {getSpecialPreset(preset)?.shortLabel}</p>
                <p className="text-[11px] text-zinc-400 mt-1">Shortcuts: 1 (Audio/Video), 2 (Lyrics), D (Preset Settings)</p>
              </div>
            )}
          </div>
        ) : (
        <div
          className={`flex-1 flex justify-center overflow-hidden relative ${renderConfig.contentPosition === 'top' ? 'items-start' : renderConfig.contentPosition === 'bottom' ? 'items-end' : 'items-center'}`}
          style={{
            paddingTop: renderConfig.contentPosition === 'top' ? `${(renderConfig.marginTopScale ?? 1.0) * 10}vh` : undefined,
            paddingBottom: renderConfig.contentPosition === 'bottom' ? `${(renderConfig.marginBottomScale ?? 1.0) * 10}vh` : undefined,
          }}
        >
          {lyrics.length > 0 ? (
            (() => {
              const isEditor = activeTab === TabView.EDITOR || isPlaylistMode;
              const isSubtitleOverlayMode = preset === 'subtitle' && !isStaticLyricMode && renderConfig.lyricDisplayMode !== 'all';
              let subtitleBottomClass = 'bottom-16';
              if (isEditor && isFooterVisible) {
                subtitleBottomClass = 'bottom-[560px]';
              } else if (isEditor) {
                subtitleBottomClass = 'bottom-[360px]';
              } else if (isFooterVisible) {
                subtitleBottomClass = 'bottom-[280px]';
              }

              return (
            <div
              ref={lyricsContainerRef}
              className={`${isSubtitleOverlayMode
                ? `fixed ${subtitleBottomClass} left-1/2 -translate-x-1/2 w-full px-8 ${openBottomDropdown ? 'z-30' : 'z-[100]'} pointer-events-none flex flex-col items-center gap-2`
                : `w-full ${renderConfig.lyricDisplayMode === 'static-all-3col' ? 'max-w-7xl' : renderConfig.lyricDisplayMode === 'static-all-2col' ? 'max-w-6xl' : 'max-w-5xl'} max-h-full overflow-y-auto no-scrollbar px-4 md:px-6`
              } ${isSubtitleOverlayMode ? 'transition-[bottom,opacity,transform]' : 'transition-all'} duration-500 lyrics-root ${renderConfig.textAlign === 'left' ? 'text-left' : renderConfig.textAlign === 'right' ? 'text-right' : 'text-center'
                } ${!renderConfig.showLyrics || autoHideLyricsPreview ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
              style={{
                maskImage: (isHeaderVisible || isFooterVisible) && preset !== 'subtitle'
                  ? 'linear-gradient(to bottom, transparent, black 10%, black 90%, transparent)'
                  : 'none',
                // @ts-ignore
                '--fs-scale': renderConfig.fontSizeScale || 1,
                '--l-height': renderConfig.lyricLineHeight || 1.2,
                '--lyric-gap-scale': renderConfig.lyricLineSpacing ?? 1
              }}
            >
              {!isSubtitleOverlayMode && (
                <div className={`transition-all duration-500 ${renderConfig.lyricDisplayMode === 'static-all-2col' || renderConfig.lyricDisplayMode === 'static-all-3col' ? 'h-6' : (renderConfig.contentPosition === 'center' ? ((activeTab === TabView.EDITOR || isPlaylistMode) ? 'h-[25vh]' : (!isHeaderVisible && !isFooterVisible) ? 'h-[50vh]' : 'h-[40vh]') : 'h-0')}`}></div>
              )}
              {preset !== 'none' && preset !== 'just_video' && ['static-compact', 'static-compact-comma', 'static-compact-dot', 'static-compact-clean'].includes(renderConfig.lyricDisplayMode) ? (
                (() => {
                  const mode = renderConfig.lyricDisplayMode;
                  let previewText = '';

                  // Group lyrics into paragraphs based on empty lines (verse breaks) or song-part changes
                  const paragraphs: { part?: string; lines: string[] }[] = [];
                  let currentPara: string[] = [];
                  let currentPart: string | undefined = undefined;
                  for (let li = 0; li < adjustedLyrics.length; li++) {
                    const item = adjustedLyrics[li];
                    if (isStandaloneBgHidden(item, bgVocalMode)) continue;
                    const lineText = item.text.trim();
                    if (lineText === '') {
                      if (currentPara.length > 0) {
                        paragraphs.push({ part: currentPart, lines: currentPara });
                        currentPara = [];
                        currentPart = undefined;
                      }
                    } else {
                      if ((renderConfig.showSongPart ?? true) && item.part && !item.isBg && currentPara.length > 0) {
                        paragraphs.push({ part: currentPart, lines: currentPara });
                        currentPara = [];
                        currentPart = item.part;
                      } else if ((renderConfig.showSongPart ?? true) && item.part && !item.isBg && currentPara.length === 0) {
                        currentPart = item.part;
                      }
                      let combined = lineText;
                      if (bgVocalMode === 'always-show' && item.bgLines && item.bgLines.length > 0) {
                        const bgTxt = item.bgLines.map(b => b.text.trim()).filter(Boolean).join(' ');
                        if (bgTxt) combined += ` ${bgTxt}`;
                      }
                      currentPara.push(combined);
                    }
                  }
                  if (currentPara.length > 0) {
                    paragraphs.push({ part: currentPart, lines: currentPara });
                  }

                  // Casing helper
                  const casing = renderConfig?.textCase || 'none';
                  const applyCasing = (txt: string) => {
                    if (!txt) return txt;
                    if (casing === 'upper') return txt.toUpperCase();
                    if (casing === 'lower') return txt.toLowerCase();
                    if (casing === 'title') return txt.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.substr(1).toLowerCase());
                    if (casing === 'sentence') {
                      const lower = txt.toLowerCase();
                      return lower.charAt(0).toUpperCase() + lower.slice(1);
                    }
                    if (casing === 'invert') return txt.replace(/\w\S*/g, (t) => txt.charAt(0).toLowerCase() + txt.slice(1).toUpperCase());
                    return txt;
                  };

                  if (mode === 'static-compact') {
                    const casedParas = paragraphs.map(p => (p.part ? `[${p.part}] ` : '') + applyCasing(p.lines.join(' / ')));
                    previewText = casedParas.join(' // ');
                  } else if (mode === 'static-compact-comma') {
                    const casedParas = paragraphs.map(p => (p.part ? `[${p.part}]\n` : '') + applyCasing(p.lines.join(', ')) + '.');
                    previewText = casedParas.join('\n');
                  } else if (mode === 'static-compact-dot') {
                    const casedParas = paragraphs.map(p => (p.part ? `[${p.part}]\n` : '') + p.lines.map(l => applyCasing(l.replace(/\.+$/, ''))).join('. ') + '.');
                    previewText = casedParas.join('\n');
                  } else {
                    const casedParas = paragraphs.map(p => (p.part ? `[${p.part}]\n` : '') + applyCasing(p.lines.join(' ')) + '.');
                    previewText = casedParas.join('\n');
                  }

                  const compactIsRtl = isRtlText(previewText, isPredominantlyRtlLyrics);
                  const compactHasArabic = hasArabicChars(previewText);

                  return (
                    <div 
                      dir={compactIsRtl ? 'rtl' : 'ltr'}
                      className="w-full text-white opacity-90 text-center select-none whitespace-pre-wrap leading-relaxed px-4 md:px-8"
                      style={{
                        fontSize: `calc(1.35rem * var(--fs-scale))`,
                        fontFamily: resolvedLyricFontFamily,
                        fontWeight: renderConfig.fontWeight || 'bold',
                        fontStyle: renderConfig.fontStyle || 'normal',
                        textAlign: renderConfig.textAlign || 'center',
                        ...(compactHasArabic ? { letterSpacing: 'normal' } : {}),
                      }}
                    >
                      {previewText}
                    </div>
                  );
                })()
              ) : (() => {
                const isStaticFullTextMode = renderConfig.lyricDisplayMode === 'static-all' || renderConfig.lyricDisplayMode === 'static-all-2col' || renderConfig.lyricDisplayMode === 'static-all-3col';
                const renderLyricLineItem = (line: LyricLine, idx: number) => {
                  const isActive = isStaticFullTextMode
                    ? false
                    : activeLyricIndexSet.has(idx);
                  const isPortraitPreview = ['9:16', '3:4', '1:1', '1:2', '2:3'].includes(aspectRatio);
                  const lineIsRtl = isRtlText(line.text, isPredominantlyRtlLyrics);
                  const lineHasArabic = hasArabicChars(line.text);

                  const isBigLayout = ['large', 'large_upper', 'big_center', 'metal', 'kids', 'sad', 'romantic', 'tech', 'gothic', 'testing', 'testing_up', 'one_line', 'one_line_up', 'custom'].includes(preset);

                  // --- Render Config Display Mode Filter ---
                  // 'none' / 'just_video' never show lyrics, regardless of lyricDisplayMode
                  // (the mode persists across presets, e.g. 'active-only' set by Subtitle).
                  if (preset === 'none' || preset === 'just_video') return <div key={idx} className="hidden" />;
                  if (renderConfig.lyricDisplayMode !== 'all') {
                    if (effectiveActiveLyricIndices.length === 0 && displayLyricIndex === -1 && ['active-only', 'word-only', 'next-only', 'previous-next'].includes(renderConfig.lyricDisplayMode)) {
                      return <div key={idx} className="hidden" />;
                    }
                    if (isStaticFullTextMode && line.text.trim() === '') return <div key={idx} className="hidden" />;
                    if (!isLyricLineVisible(idx)) return <div key={idx} className="hidden" />;
                  } else {
                    if (!isLyricLineVisible(idx)) return <div key={idx} className="hidden" />;
                  }

                // --- Dynamic Styling based on Preset ---
                let activeClass = '';
                let inactiveClass = '';
                // [FIX] Use specific transitions instead of transition-all to prevent font-size/height animation
                // animating dimensions causes layout shifts during scroll calculation, leading to "jumps".
                // We exclude font-size, line-height, margin, padding, width, height.
                const transEffect = renderConfig.transitionEffect;
                let containerClass = 'transition-[color,background-color,border-color,text-decoration-color,fill,stroke,opacity,box-shadow,transform,filter,backdrop-filter,text-shadow] duration-500 cursor-pointer whitespace-pre-wrap break-words ';

                // Handle Transitions
                if (isActive) {
                  // Active State
                  if (transEffect === 'slide') containerClass += 'translate-y-0 opacity-100 ';
                  else if (transEffect === 'zoom') containerClass += 'scale-100 opacity-100 ';
                  else if (transEffect === 'float') containerClass += 'translate-y-0 opacity-100 ';
                  else if (transEffect === 'blur') containerClass += 'blur-0 opacity-100 ';
                  else if (transEffect === 'fade') containerClass += 'opacity-100 ';
                  else if (transEffect === 'drop') containerClass += 'trans-drop-enter opacity-100 ';
                  else if (transEffect === 'lightspeed') containerClass += 'trans-lightspeed-enter opacity-100 ';
                  else if (transEffect === 'roll') containerClass += 'trans-roll-enter opacity-100 ';
                  else if (transEffect === 'elastic') containerClass += 'trans-elastic-enter opacity-100 ';
                  else if (transEffect === 'flip') containerClass += 'trans-flip-enter opacity-100 ';
                  else if (transEffect === 'rotate-in') containerClass += 'trans-rotate-in-enter opacity-100 ';
                  else if (transEffect === 'spiral') containerClass += 'trans-spiral-enter opacity-100 ';
                  else if (transEffect === 'shatter') containerClass += 'trans-shatter-enter opacity-100 ';
                  else containerClass += 'opacity-100 ';
                } else {
                  // Inactive State
                  if (transEffect === 'slide') containerClass += 'translate-y-4 opacity-0 ';
                  else if (transEffect === 'zoom') containerClass += 'scale-75 opacity-0 ';
                  else if (transEffect === 'float') containerClass += 'translate-y-8 opacity-0 ';
                  else if (transEffect === 'blur') containerClass += 'blur-md opacity-0 ';
                  else if (transEffect === 'fade') containerClass += 'opacity-50 ';
                  else if (transEffect === 'drop') containerClass += 'trans-drop-exit opacity-0 ';
                  else if (transEffect === 'roll') containerClass += 'trans-roll-exit opacity-0 ';
                  else containerClass += 'opacity-0 '; // Default hide for other effects when not active

                  if (transEffect === 'none') containerClass = containerClass.replace('opacity-0', 'opacity-50');
                }

                if (preset === 'large' || preset === 'large_upper') {
                  // Large: Left aligned, huge text, bold
                  // Render Logic Equiv: Portrait=90, Landscape=120. (Approx 25% diff)

                  // Let's us 6xl(3.75) vs 8xl(6)
                  const portraitActive = isEditor ? 'text-4xl' : 'text-6xl';
                  const landscapeActive = isEditor ? 'text-6xl' : 'text-8xl';
                  const activeSize = isPortraitPreview ? portraitActive : landscapeActive;

                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  const largeEdgeClass = lineIsRtl ? 'text-right pr-4' : 'text-left pl-4';
                  activeClass = `${activeSize} font-black text-white ${preset === 'large_upper' ? 'uppercase' : ''} tracking-tight ${largeEdgeClass}`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 ${largeEdgeClass}`;
                } else if (preset === 'big_center') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} font-black text-white uppercase tracking-tight text-center`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 text-center`;
                } else if (preset === 'testing_up') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white uppercase tracking-tight text-center`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 text-center`;
                } else if (preset === 'testing') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white tracking-tight text-center`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 text-center`;
                } else if (preset === 'one_line_up') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white uppercase tracking-tight text-center`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 text-center`;
                } else if (preset === 'one_line') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white tracking-tight text-center`;
                  inactiveClass = `${inactiveSize} text-zinc-600/40 hover:text-zinc-400 text-center`;
                } else if (preset === 'metal') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white uppercase tracking-wide text-center drop-shadow-[0_4px_6px_rgba(255,0,0,0.5)]`;
                  inactiveClass = `${inactiveSize} text-zinc-600/60 hover:text-zinc-400 text-center`;
                } else if (preset === 'kids') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-white tracking-wide text-center drop-shadow-[3px_3px_0px_rgba(0,0,0,0.5)]`;
                  inactiveClass = `${inactiveSize} text-zinc-600/60 hover:text-zinc-400 text-center`;
                } else if (preset === 'sad') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl') // 48px / 60px
                    : (isEditor ? 'text-6xl' : 'text-7xl'); // 60px / 72px (Render 75px)
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-lg' : 'text-xl')
                    : (isEditor ? 'text-xl' : 'text-2xl');
                  activeClass = `${activeSize} text-zinc-200 tracking-wider text-center drop-shadow-md`;
                  inactiveClass = `${inactiveSize} text-zinc-600/60 hover:text-zinc-400 text-center`;
                } else if (preset === 'romantic') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-7xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-lg' : 'text-xl')
                    : (isEditor ? 'text-xl' : 'text-2xl');
                  activeClass = `${activeSize} text-pink-100 italic tracking-wide text-center drop-shadow-[0_0_10px_rgba(236,72,153,0.5)]`;
                  inactiveClass = `${inactiveSize} text-zinc-600/60 hover:text-zinc-400 text-center italic`;
                } else if (preset === 'tech') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-cyan-50 font-bold uppercase tracking-widest text-center drop-shadow-[0_0_10px_rgba(34,211,238,0.8)]`;
                  inactiveClass = `${inactiveSize} text-cyan-900/40 hover:text-cyan-800 text-center uppercase`;
                } else if (preset === 'gothic') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-7xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');
                  activeClass = `${activeSize} text-zinc-300 tracking-normal text-center drop-shadow-[0_4px_10px_rgba(0,0,0,0.9)]`;
                  inactiveClass = `${inactiveSize} text-zinc-700/60 hover:text-zinc-500 text-center`;
                } else if (preset === 'monospace') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-2xl' : 'text-3xl')
                    : (isEditor ? 'text-3xl' : 'text-5xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-lg' : 'text-xl')
                    : (isEditor ? 'text-xl' : 'text-2xl');
                  activeClass = `${activeSize} font-mono font-bold text-white scale-105 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]`;
                  inactiveClass = `${inactiveSize} font-mono text-zinc-500/60 hover:text-zinc-300 drop-shadow-sm`;
                } else if (preset === 'classic') {
                  // Classic: Serif, Italic
                  // Render: Portrait=55, Landscape=65
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-2xl' : 'text-3xl') // 30 / 36
                    : (isEditor ? 'text-3xl' : 'text-6xl'); // 36 / 60
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-lg' : 'text-xl')
                    : (isEditor ? 'text-xl' : 'text-2xl');
                  activeClass = `${activeSize} font-serif italic font-bold text-amber-100 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]`;
                  inactiveClass = `${inactiveSize} font-serif text-zinc-500/60 hover:text-zinc-300 italic`;
                } else if (preset === 'slideshow' || preset === 'just_video') {
                  // Slideshow: Small, centered
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-2xl' : 'text-3xl')
                    : (isEditor ? 'text-3xl' : 'text-4xl');
                  activeClass = `${activeSize} text-white tracking-wide text-center`;
                  inactiveClass = 'hidden';
                } else if (preset === 'subtitle') {
                  // Subtitle: Small, bottom-center (stacked via lyricsContainerRef in subtitle overlay mode)
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-2xl' : 'text-3xl')
                    : (isEditor ? 'text-3xl' : 'text-4xl');
                  activeClass = `${activeSize} text-white tracking-wide text-center whitespace-pre-wrap`;
                  inactiveClass = renderConfig.lyricDisplayMode === 'all'
                    ? `${isPortraitPreview ? 'text-lg' : 'text-xl'} text-zinc-400/60 text-center whitespace-pre-wrap`
                    : 'hidden';
                  if (isSubtitleOverlayMode) {
                    containerClass += 'w-full pointer-events-none ';
                  }
                } else if (preset === 'custom') {
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-4xl' : 'text-5xl')
                    : (isEditor ? 'text-6xl' : 'text-8xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-xl' : 'text-2xl')
                    : (isEditor ? 'text-2xl' : 'text-3xl');

                  const alignClass = renderConfig.textAlign === 'center' ? 'text-center' : renderConfig.textAlign === 'right' ? 'text-right' : 'text-left';

                  activeClass = `${activeSize} tracking-tight ${alignClass}`;
                  inactiveClass = `${inactiveSize} opacity-40 hover:opacity-100 ${alignClass}`;

                  // We'll apply color and effects via inline style for 'custom'
                } else {
                  // Default
                  const activeSize = isPortraitPreview
                    ? (isEditor ? 'text-2xl' : 'text-3xl') //
                    : (isEditor ? 'text-3xl' : 'text-5xl');
                  const inactiveSize = isPortraitPreview
                    ? (isEditor ? 'text-lg' : 'text-xl')
                    : (isEditor ? 'text-xl' : 'text-2xl');
                  activeClass = `${activeSize} font-bold text-white scale-105 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]`;
                  inactiveClass = `${inactiveSize} drop-shadow-sm`;
                }

                if (isStaticFullTextMode) {
                  const size = isPortraitPreview
                    ? (isEditor ? 'text-base' : 'text-lg')
                    : (isEditor ? 'text-lg' : 'text-xl');
                  const alignClass = renderConfig.textAlign === 'center' ? 'text-center' : renderConfig.textAlign === 'right' ? 'text-right' : 'text-left';
                  inactiveClass = `${size} font-semibold text-white/90 drop-shadow-sm ${alignClass}`;
                }

                // Dynamic Styles for Custom Preset options
                // Dynamic Styles for Custom Preset options
                const targetStyleMode = renderConfig.lyricStyleTarget || 'active-only';
                const useCustomStyle = (targetStyleMode === 'all' || isActive); // Allow customization for all presets

                let textEffectStyles: React.CSSProperties = {
                  color: renderConfig.fontColor,
                  fontWeight: useCustomStyle ? renderConfig.fontWeight : undefined,
                  fontStyle: useCustomStyle ? renderConfig.fontStyle : undefined,
                  textDecoration: useCustomStyle ? renderConfig.textDecoration : undefined,
                  fontFamily: resolvedLyricFontFamily,
                  ...(lineHasArabic ? { letterSpacing: 'normal' } : {}),
                };

                // Advanced Text Effects
                if ((preset === 'custom' || preset === 'default') && isActive && renderConfig.textEffect !== 'none') {
                  const textEf = renderConfig.textEffect;

                  if (textEf === 'glow') textEffectStyles.textShadow = `0 0 10px ${renderConfig.fontColor}, 0 0 20px ${renderConfig.fontColor}`;
                  else if (textEf === 'neon') textEffectStyles.textShadow = `0 0 5px #fff, 0 0 10px #fff, 0 0 20px ${renderConfig.fontColor}, 0 0 40px ${renderConfig.fontColor}, 0 0 80px ${renderConfig.fontColor}`;
                  else if (textEf === 'neon-multi') textEffectStyles.textShadow = `0 0 5px #fff, 0 0 10px #fff, 0 0 20px #ff00de, 0 0 35px #00ffff, 0 0 40px #ff00de, 0 0 50px #00ffff`;
                  else if (textEf === 'shadow') textEffectStyles.textShadow = '3px 3px 6px rgba(0,0,0,0.7)';
                  else if (textEf === 'outline') textEffectStyles.textShadow = '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
                  else if (textEf === '3d') textEffectStyles.textShadow = '1px 1px 0px #ccc, 2px 2px 0px #bbb, 3px 3px 0px #aaa, 4px 4px 0px rgba(0,0,0,0.5)';
                  else if (textEf === 'emboss') { textEffectStyles.color = '#ebebeb'; textEffectStyles.textShadow = '1px 2px 3px rgba(255,255,255,0.8), -1px -2px 3px rgba(0,0,0,0.8)'; }
                  else if (textEf === 'gold') {
                    textEffectStyles.background = 'linear-gradient(to bottom, #d4af37, #C5A028)';
                    (textEffectStyles as any).WebkitBackgroundClip = 'text';
                    textEffectStyles.color = 'transparent';
                  }
                  else if (textEf === 'chrome') {
                    textEffectStyles.background = 'linear-gradient(to bottom, #ebebeb 50%, #616161 50%, #ebebeb)';
                    (textEffectStyles as any).WebkitBackgroundClip = 'text';
                    textEffectStyles.color = 'transparent';
                  }
                  else if (textEf === 'fire') {
                    textEffectStyles.color = '#fff';
                    textEffectStyles.textShadow = '0 -5px 4px #FFC107, 2px -10px 6px #FF9800, -2px -15px 11px #FF5722, 2px -25px 18px #795548';
                  }
                  else if (textEf === 'frozen') {
                    textEffectStyles.color = '#fff';
                    textEffectStyles.textShadow = '0 0 5px rgba(255,255,255,0.8), 0 0 10px rgba(255,255,255,0.5), 0 0 20px #03A9F4, 0 0 30px #03A9F4, 0 0 40px #03A9F4';
                  }
                  else if (textEf === 'vhs') {
                    textEffectStyles.textShadow = '2px 0 0 rgba(255,0,0,0.7), -2px 0 0 rgba(0,0,255,0.7)';
                  }
                  else if (textEf === 'gradient') {
                    textEffectStyles.background = `linear-gradient(to right, ${renderConfig.fontColor}, #ffffff)`;
                    (textEffectStyles as any).WebkitBackgroundClip = 'text';
                    textEffectStyles.color = 'transparent';
                  }
                  else if (textEf === 'rainbow') {
                    textEffectStyles.background = 'linear-gradient(to left, violet, indigo, blue, green, yellow, orange, red)';
                    (textEffectStyles as any).WebkitBackgroundClip = 'text';
                    textEffectStyles.color = 'transparent';
                  }
                  else if (textEf === 'glass') {
                    textEffectStyles.backgroundColor = 'rgba(255, 255, 255, 0.1)';
                    textEffectStyles.backdropFilter = 'blur(8px)';
                    textEffectStyles.padding = '0.5rem 1rem';
                    textEffectStyles.borderRadius = '0.75rem';
                    textEffectStyles.border = '1px solid rgba(255, 255, 255, 0.2)';
                    textEffectStyles.display = 'inline-block';
                  }
                  else if (textEf === 'mirror') {
                    textEffectStyles.transform = 'scaleY(1.3) perspective(500px) rotateX(-10deg)';
                    textEffectStyles.textShadow = '0 15px 5px rgba(0,0,0,0.1), 0 -1px 3px rgba(0,0,0,0.3)';
                  }
                  else if (textEf === 'retro') {
                    textEffectStyles.fontFamily = ensureRtlFontFallback("'Press Start 2P', cursive", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                    textEffectStyles.color = '#ff00ff';
                    textEffectStyles.textShadow = '4px 4px 0px #00ffff';
                  }
                  else if (textEf === 'cyberpunk') {
                    textEffectStyles.color = '#fcee0a';
                    textEffectStyles.textShadow = '2px 2px 0px #000, -1px -1px 0 #05d9e8';
                    textEffectStyles.fontFamily = ensureRtlFontFallback("'Orbitron', sans-serif", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                    textEffectStyles.letterSpacing = lineHasArabic ? 'normal' : '1px';
                  }
                  else if (textEf === 'glitch-text') {
                    textEffectStyles.animation = 'anim-glitch 0.4s infinite linear';
                    textEffectStyles.position = 'relative';
                  }
                  else if (textEf === 'hologram') {
                    textEffectStyles.color = 'rgba(0, 255, 255, 0.7)';
                    textEffectStyles.textShadow = '0 0 5px rgba(0,255,255,0.5), 0 0 10px rgba(0,255,255,0.5)';
                    textEffectStyles.backgroundImage = 'repeating-linear-gradient(0deg, transparent, transparent 2px, #00ffff 3px)';
                    (textEffectStyles as any).WebkitBackgroundClip = 'text';
                  }
                  else if (textEf === 'comic') {
                    textEffectStyles.fontFamily = ensureRtlFontFallback("'Bangers', cursive", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                    textEffectStyles.color = '#ffcc00';
                    textEffectStyles.textShadow = '2px 2px 0px #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
                    textEffectStyles.letterSpacing = lineHasArabic ? 'normal' : '1px';
                  }
                }

                // Calculate text content with casing logic
                let textContent = line.text;
                const casing = renderConfig.textCase;

                if (casing === 'upper') {
                  textContent = textContent.toUpperCase();
                } else if (casing === 'lower') {
                  textContent = textContent.toLowerCase();
                } else if (casing === 'title') {
                  textContent = textContent.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
                } else if (casing === 'sentence') {
                  textContent = textContent.charAt(0).toUpperCase() + textContent.slice(1).toLowerCase();
                } else if (casing === 'invert') {
                  textContent = textContent.replace(/\w\S*/g, (txt) => txt.charAt(0).toLowerCase() + txt.slice(1).toUpperCase());
                }

                // Helper to format text casing consistently for main line & x-bg sub-lines
                const applyLineCasing = (rawTxt: string) => {
                  let out = rawTxt;
                  if (casing === 'upper') out = out.toUpperCase();
                  else if (casing === 'lower') out = out.toLowerCase();
                  else if (casing === 'title') out = out.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
                  else if (casing === 'sentence') out = out.charAt(0).toUpperCase() + out.slice(1).toLowerCase();
                  else if (casing === 'invert') out = out.replace(/\w\S*/g, (txt) => txt.charAt(0).toLowerCase() + txt.slice(1).toUpperCase());
                  return out.replace(/\s*([-‐‑‒–—―])\s*/g, '$1');
                };

                // Build word-level karaoke spans (shared by main lyric lines and active x-bg sub-lines)
                const buildKaraokeWordsNode = (wordsArr: NonNullable<LyricLine['words']>, parentIsRtl: boolean) => {
                  const hEffect = renderConfig.highlightEffect;
                  const filteredWords = wordsArr.filter(w => w.text === '\n' || w.text.trim().length > 0);
                  const hasAnyRtlInSeq = parentIsRtl || filteredWords.some(w => hasRtlChars(w.text));
                  return filteredWords
                    .map((w, wIdx, arr) => {
                      if (w.text === '\n') return <br key={wIdx} />;

                      let wText = w.text.trim();
                      if (casing === 'upper') wText = wText.toUpperCase();
                      else if (casing === 'lower') wText = wText.toLowerCase();
                      else if (casing === 'title') wText = wText.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
                      else if (casing === 'sentence') {
                        const lower = wText.toLowerCase();
                        wText = (wIdx === 0) ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
                      }
                      else if (casing === 'invert') wText = wText.replace(/\w\S*/g, (txt) => txt.charAt(0).toLowerCase() + txt.slice(1).toUpperCase());

                      const tokDir = getTokenDirection(wText);
                      const wordIsRtl = tokDir === 'rtl' || (tokDir === 'neutral' && parentIsRtl);
                      const wordHasArabic = hasArabicChars(wText);
                      const gradAngle = wordIsRtl ? '270deg' : '90deg';

                      // adjustedLyrics already has lyricOffset applied via shiftLyricsWithWords
                      const wStart = w.startTime;
                      const wEnd = w.endTime;
                      const isWordActive = currentTime >= wStart && currentTime < wEnd;
                      const isWordPast = currentTime >= wEnd;

                      const hyphenEndRegex = /[-‐‑‒–—―]$/;
                      const hyphenStartRegex = /^[-‐‑‒–—―]/;

                      let shouldAddSpace = !wText.endsWith(' ');
                      if (hyphenEndRegex.test(wText.trim())) shouldAddSpace = false;

                      const nextW = arr[wIdx + 1];
                      if (nextW && hyphenStartRegex.test(nextW.text.trim())) shouldAddSpace = false;
                      if (nextW && nextW.text === '\n') shouldAddSpace = false;
                      if (wIdx === arr.length - 1) shouldAddSpace = false;

                      let wordStyle: React.CSSProperties = {
                        display: 'inline-block',
                        ...(wordHasArabic ? { letterSpacing: 'normal' } : {}),
                      };

                      if (renderConfig.textDecoration && renderConfig.textDecoration !== 'none') {
                        wordStyle.textDecoration = renderConfig.textDecoration;
                      }

                      if (!isWordActive && !isWordPast) {
                        if (hEffect === 'karaoke-smooth-white') {
                          wordStyle.opacity = 1;
                          wordStyle.color = '#ffffff';
                        } else {
                          wordStyle.opacity = 0.5;
                        }
                        wordStyle.transform = 'scale(1)';
                      } else if (isWordPast) {
                        if (hEffect === 'karaoke-fill') {
                          const hBg = renderConfig.highlightBackground || '#fb923c';
                          wordStyle.backgroundColor = hBg;
                          wordStyle.color = '#000';
                          wordStyle.padding = '2px 6px';
                          wordStyle.borderRadius = '4px';
                          wordStyle.opacity = 1;
                        } else if (hEffect === 'karaoke-smooth' || hEffect === 'karaoke-smooth-white') {
                          wordStyle.color = renderConfig.highlightColor || '#fb923c';
                          wordStyle.opacity = 1;
                        } else {
                          if (preset === 'custom') {
                            wordStyle.color = renderConfig.fontColor;
                          }
                          wordStyle.opacity = 1;
                        }
                      }

                      if (isWordActive) {
                        const hColor = renderConfig.highlightColor || '#fb923c';
                        const hBg = renderConfig.highlightBackground || '#fb923c';

                        if (hEffect === 'karaoke-smooth' || hEffect === 'karaoke-smooth-white') {
                          const wDuration = Math.max(0.01, wEnd - wStart);
                          const elapsed = currentTime - wStart;
                          const progress = Math.min(100, Math.max(0, (elapsed / wDuration) * 100));

                          const targetColor = hEffect === 'karaoke-smooth-white' ? '#ffffff' : (renderConfig.fontColor || '#ffffff');
                          wordStyle.backgroundImage = `linear-gradient(${gradAngle}, ${hColor} ${progress}%, ${targetColor} ${progress}%)`;
                          wordStyle.backgroundClip = 'text';
                          wordStyle.WebkitBackgroundClip = 'text';
                          wordStyle.color = 'transparent';
                          wordStyle.WebkitTextFillColor = 'transparent';
                          wordStyle.textShadow = 'none';
                        } else if (hEffect === 'karaoke' || hEffect === 'color') {
                          wordStyle.color = hColor;
                          wordStyle.textShadow = `0 0 10px ${hColor}`;
                        } else if (hEffect === 'karaoke-neon') {
                          wordStyle.color = '#fff';
                          wordStyle.textShadow = `0 0 5px #fff, 0 0 10px #fff, 0 0 20px ${hColor}, 0 0 35px ${hColor}`;
                        } else if (hEffect === 'karaoke-scale') {
                          wordStyle.color = hColor;
                          wordStyle.transform = 'scale(1.3)';
                        } else if (hEffect === 'karaoke-underline') {
                          wordStyle.color = hColor;
                          wordStyle.textDecoration = (wordStyle.textDecoration || '') + ' underline';
                          wordStyle.textDecorationColor = hColor;
                          wordStyle.textUnderlineOffset = '4px';
                        } else if (hEffect === 'karaoke-bounce') {
                          wordStyle.color = hColor;
                          wordStyle.transform = 'translateY(-10px)';
                        } else if (hEffect === 'karaoke-fill') {
                          wordStyle.backgroundColor = hBg;
                          wordStyle.color = '#000';
                          wordStyle.padding = '2px 6px';
                          wordStyle.borderRadius = '4px';
                        } else if (hEffect === 'karaoke-outline') {
                          wordStyle.color = 'transparent';
                          wordStyle.WebkitTextStroke = `2px ${hColor}`;
                        } else if (hEffect === 'karaoke-shadow') {
                          wordStyle.color = hColor;
                          wordStyle.textShadow = '3px 3px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000';
                        } else if (hEffect === 'karaoke-gradient') {
                          wordStyle.background = `linear-gradient(${gradAngle}, ${hColor}, ${hBg})`;
                          wordStyle.WebkitBackgroundClip = 'text';
                          wordStyle.WebkitTextFillColor = 'transparent';
                        } else if (hEffect === 'karaoke-wave') {
                          wordStyle.color = hColor;
                          wordStyle.animation = 'bounce 0.3s ease infinite';
                        } else if (hEffect === 'karaoke-pill') {
                          wordStyle.backgroundColor = hBg;
                          wordStyle.color = '#000';
                          wordStyle.padding = '4px 16px';
                          wordStyle.borderRadius = '9999px';
                        } else if (hEffect === 'karaoke-box') {
                          wordStyle.backgroundColor = hBg;
                          wordStyle.color = '#000';
                          wordStyle.padding = '4px 8px';
                          wordStyle.borderRadius = '0';
                        } else if (hEffect === 'karaoke-rounded') {
                          wordStyle.backgroundColor = hBg;
                          wordStyle.color = '#000';
                          wordStyle.padding = '4px 12px';
                          wordStyle.borderRadius = '12px';
                        } else if (hEffect === 'karaoke-glass') {
                          wordStyle.backgroundColor = 'rgba(255, 255, 255, 0.1)';
                          wordStyle.color = '#fff';
                          wordStyle.padding = '4px 12px';
                          wordStyle.borderRadius = '8px';
                          wordStyle.backdropFilter = 'blur(4px)';
                          wordStyle.border = '1px solid rgba(255, 255, 255, 0.3)';
                          wordStyle.boxShadow = '0 4px 6px rgba(0, 0, 0, 0.1)';
                        } else if (hEffect === 'karaoke-neon-multi') {
                          wordStyle.color = '#fff';
                          wordStyle.textShadow = '0 0 5px #fff, 0 0 10px #fff, 0 0 20px #ff00de, 0 0 35px #00ffff, 0 0 40px #ff00de';
                        } else if (hEffect === 'karaoke-soft-glow') {
                          wordStyle.color = hColor;
                          wordStyle.textShadow = `0 0 5px ${hColor}, 0 0 15px ${hColor}, 0 0 30px ${hColor}`;
                        } else if (hEffect === 'karaoke-3d') {
                          wordStyle.textShadow = `1px 1px 0px #ccc, 2px 2px 0px #bbb, 3px 3px 0px #aaa, 4px 4px 0px rgba(0,0,0,0.5)`;
                        } else if (hEffect === 'karaoke-emboss') {
                          wordStyle.color = '#ebebeb';
                          wordStyle.textShadow = '1px 2px 3px rgba(255,255,255,0.8), -1px -2px 3px rgba(0,0,0,0.8)';
                        } else if (hEffect === 'karaoke-chrome') {
                          wordStyle.background = 'linear-gradient(to bottom, #ebebeb 50%, #616161 50%, #ebebeb)';
                          (wordStyle as any).WebkitBackgroundClip = 'text';
                          wordStyle.color = 'transparent';
                        } else if (hEffect === 'karaoke-gold') {
                          wordStyle.background = 'linear-gradient(to bottom, #d4af37, #C5A028)';
                          (wordStyle as any).WebkitBackgroundClip = 'text';
                          wordStyle.color = 'transparent';
                        } else if (hEffect === 'karaoke-fire') {
                          wordStyle.color = '#fff';
                          wordStyle.textShadow = '0 -5px 4px #FFC107, 2px -10px 6px #FF9800, -2px -15px 11px #FF5722, 2px -25px 18px #795548';
                        } else if (hEffect === 'karaoke-frozen') {
                          wordStyle.color = '#fff';
                          wordStyle.textShadow = '0 0 5px rgba(255,255,255,0.8), 0 0 10px rgba(255,255,255,0.5), 0 0 20px #03A9F4, 0 0 30px #03A9F4';
                        } else if (hEffect === 'karaoke-rainbow') {
                          wordStyle.background = 'linear-gradient(to left, violet, indigo, blue, green, yellow, orange, red)';
                          (wordStyle as any).WebkitBackgroundClip = 'text';
                          wordStyle.color = 'transparent';
                        } else if (hEffect === 'karaoke-mirror') {
                          wordStyle.transform = 'scaleY(1.3) perspective(500px) rotateX(-10deg)';
                          wordStyle.textShadow = '0 15px 5px rgba(0,0,0,0.1), 0 -1px 3px rgba(0,0,0,0.3)';
                        } else if (hEffect === 'karaoke-vhs') {
                          wordStyle.textShadow = '2px 0 0 rgba(255,0,0,0.7), -2px 0 0 rgba(0,0,255,0.7)';
                        } else if (hEffect === 'karaoke-retro') {
                          wordStyle.fontFamily = ensureRtlFontFallback("'Press Start 2P', cursive", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                          wordStyle.color = '#ff00ff';
                          wordStyle.textShadow = '4px 4px 0px #00ffff';
                        } else if (hEffect === 'karaoke-cyberpunk') {
                          wordStyle.color = '#fcee0a';
                          wordStyle.textShadow = '2px 2px 0px #000, -1px -1px 0 #05d9e8';
                          wordStyle.fontFamily = ensureRtlFontFallback("'Orbitron', sans-serif", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                        } else if (hEffect === 'karaoke-hologram') {
                          wordStyle.color = 'rgba(0, 255, 255, 0.7)';
                          wordStyle.textShadow = '0 0 5px rgba(0,255,255,0.5)';
                        } else if (hEffect === 'karaoke-comic') {
                          wordStyle.fontFamily = ensureRtlFontFallback("'Bangers', cursive", scriptPresence.hasArabic, scriptPresence.hasHebrew);
                          wordStyle.color = '#ffcc00';
                          wordStyle.textShadow = '2px 2px 0px #000, -1px -1px 0 #000';
                        } else if (hEffect === 'karaoke-glitch-text') {
                          wordStyle.animation = 'anim-glitch 0.4s infinite linear';
                        } else if (hEffect === 'karaoke-pulse') {
                          wordStyle.animation = 'anim-pulse 1s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-breathe') {
                          wordStyle.animation = 'anim-breathe 2s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-float') {
                          wordStyle.animation = 'anim-float 2s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-sway') {
                          wordStyle.animation = 'anim-sway 2s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-flicker') {
                          wordStyle.animation = 'anim-flicker 2s infinite linear';
                        } else if (hEffect === 'karaoke-shake') {
                          wordStyle.animation = 'anim-shake 0.2s infinite linear';
                        } else if (hEffect === 'karaoke-wobble') {
                          wordStyle.animation = 'anim-wobble 1s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-jello') {
                          wordStyle.animation = 'anim-jello 1s infinite';
                        } else if (hEffect === 'karaoke-rubberband') {
                          wordStyle.animation = 'anim-rubberband 1s infinite';
                        } else if (hEffect === 'karaoke-heartbeat') {
                          wordStyle.animation = 'anim-heartbeat 1.3s infinite ease-in-out';
                        } else if (hEffect === 'karaoke-flash') {
                          wordStyle.animation = 'anim-flash 1s infinite';
                        } else if (hEffect === 'karaoke-tada') {
                          wordStyle.animation = 'anim-tada 1s infinite';
                        } else if (hEffect === 'karaoke-swing') {
                          wordStyle.animation = 'anim-swing 2s infinite';
                        } else if (hEffect === 'karaoke-rotate') {
                          wordStyle.animation = 'anim-rotate 4s infinite linear';
                        } else if (hEffect === 'karaoke-spin') {
                          wordStyle.animation = 'anim-rotate 1s infinite linear';
                        } else if (hEffect === 'karaoke-glitch') {
                          wordStyle.animation = 'anim-glitch 0.3s infinite linear';
                        } else if (hEffect === 'karaoke-typewriter') {
                          if (wordIsRtl) {
                            wordStyle.animation = 'typewriter-reveal-rtl 0.5s steps(10, end) forwards';
                            wordStyle.whiteSpace = 'nowrap';
                            wordStyle.display = 'inline-block';
                          } else {
                            wordStyle.animation = 'typewriter-reveal 0.5s steps(10, end) forwards';
                            wordStyle.whiteSpace = 'nowrap';
                            wordStyle.overflow = 'hidden';
                            wordStyle.display = 'inline-block';
                            wordStyle.verticalAlign = 'bottom';
                          }
                        } else if (hEffect === 'karaoke-fade') {
                          wordStyle.animation = 'trans-fade-in 0.4s cubic-bezier(0.4, 0, 0.2, 1) forwards';
                        } else if (hEffect === 'karaoke-slide') {
                          wordStyle.animation = 'trans-slide-in 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards';
                        } else if (hEffect === 'karaoke-drop') {
                          wordStyle.animation = 'trans-drop-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards';
                        } else if (hEffect === 'karaoke-lightspeed') {
                          wordStyle.animation = 'trans-lightspeed-in 0.5s ease-out forwards';
                        } else if (hEffect === 'karaoke-roll') {
                          wordStyle.animation = 'trans-roll-in 0.5s ease-out forwards';
                        } else if (hEffect === 'karaoke-zoom') {
                          wordStyle.animation = 'trans-zoom-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) forwards';
                        } else if (hEffect === 'karaoke-elastic') {
                          wordStyle.animation = 'trans-elastic-in 0.7s ease-out forwards';
                        } else if (hEffect === 'karaoke-scale-rotate') {
                          wordStyle.animation = 'trans-scale-rotate-in 0.5s ease-out forwards';
                        } else if (hEffect === 'karaoke-flip') {
                          wordStyle.animation = 'trans-flip-in 0.5s ease-out forwards';
                        } else if (hEffect === 'karaoke-rotate-in') {
                          wordStyle.animation = 'trans-rotate-in 0.5s ease-out forwards';
                        } else if (hEffect === 'karaoke-spiral') {
                          wordStyle.animation = 'trans-spiral-in 0.6s ease-out forwards';
                        } else if (hEffect === 'karaoke-blur') {
                          wordStyle.animation = 'trans-blur-in 0.4s ease-out forwards';
                        } else if (hEffect === 'karaoke-shatter') {
                          wordStyle.animation = 'trans-shatter-in 0.5s ease-out forwards';
                        } else if (['karaoke-blue', 'karaoke-purple', 'karaoke-green', 'karaoke-pink', 'karaoke-cyan', 'karaoke-glow-blue', 'karaoke-glow-pink'].includes(hEffect || '')) {
                          wordStyle.color = hColor;
                          wordStyle.textShadow = `0 0 10px ${hColor}`;
                          if (hEffect?.includes('glow')) {
                            wordStyle.textShadow = `0 0 5px ${hColor}, 0 0 15px ${hColor}, 0 0 30px ${hColor}`;
                          }
                        }
                      }

                      // Atomic inline-block boxes behave as neutral U+FFFC in CSS Writing Modes §2.2;
                      // flanking strong directional marks preserve true UAX #9 bidi run ordering for mixed RTL/LTR lines.
                      const bidiMark = hasAnyRtlInSeq
                        ? (tokDir === 'rtl' ? '\u200F' : tokDir === 'ltr' ? '\u200E' : (parentIsRtl ? '\u200F' : '\u200E'))
                        : '';

                      const element = (
                        <span
                          key={wIdx}
                          dir={hasAnyRtlInSeq ? (wordIsRtl ? 'rtl' : 'ltr') : undefined}
                          className="inline-block"
                          style={wordStyle}
                        >
                          {wText}
                        </span>
                      );

                      if (!bidiMark) {
                        return shouldAddSpace ? <React.Fragment key={wIdx}>{element}{' '}</React.Fragment> : element;
                      }
                      return (
                        <React.Fragment key={wIdx}>
                          {bidiMark}{element}{bidiMark}{shouldAddSpace ? ' ' : ''}
                        </React.Fragment>
                      );
                    });
                };

                const applyLineHighlightStyles = (targetStyles: React.CSSProperties, targetIsRtl = lineIsRtl) => {
                  const hEffect = renderConfig.highlightEffect;
                  if (hEffect === 'karaoke' || hEffect?.startsWith('karaoke-')) {
                    const hColor = renderConfig.highlightColor || '#fb923c';
                    const hBg = renderConfig.highlightBackground || '#fb923c';
                    targetStyles.color = hColor;
                    if (hEffect === 'karaoke-neon') targetStyles.textShadow = `0 0 10px ${hColor}, 0 0 20px ${hColor}`;
                    if (hEffect === 'karaoke-scale') targetStyles.transform = (targetStyles.transform || '') + ' scale(1.1)';
                    if (hEffect === 'karaoke-underline') targetStyles.textDecoration = 'underline';
                    if (hEffect === 'karaoke-bounce') targetStyles.transform = (targetStyles.transform || '') + ' translateY(-5px)';
                    if (hEffect === 'karaoke-fill') { targetStyles.backgroundColor = hBg; targetStyles.color = '#000'; targetStyles.padding = '4px 12px'; targetStyles.borderRadius = '6px'; }
                    if (hEffect === 'karaoke-outline') { targetStyles.color = 'transparent'; (targetStyles as any).WebkitTextStroke = `2px ${hColor}`; }
                    if (hEffect === 'karaoke-shadow') targetStyles.textShadow = `3px 3px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000`;
                    if (hEffect === 'karaoke-gradient') { targetStyles.background = `linear-gradient(${targetIsRtl ? '270deg' : '90deg'}, ${hColor}, ${hBg})`; (targetStyles as any).WebkitBackgroundClip = 'text'; (targetStyles as any).WebkitTextFillColor = 'transparent'; }
                    if (['karaoke-pill', 'karaoke-box', 'karaoke-rounded'].includes(hEffect!)) {
                      targetStyles.backgroundColor = hBg;
                      targetStyles.color = '#000';
                      targetStyles.padding = '4px 16px';
                      targetStyles.borderRadius = hEffect === 'karaoke-pill' ? '9999px' : hEffect === 'karaoke-rounded' ? '12px' : '0';
                    }
                    if (hEffect?.includes('glow')) {
                      targetStyles.textShadow = `0 0 10px ${hColor}, 0 0 20px ${hColor}`;
                    }
                  } else if (hEffect === 'scale' || hEffect === 'color') {
                    targetStyles.color = renderConfig.highlightColor || '#fb923c';
                  } else if (hEffect === 'background') {
                    targetStyles.backgroundColor = (renderConfig.highlightBackground || '#fb923c') + '4D';
                    targetStyles.padding = '0 10px';
                    targetStyles.borderRadius = '8px';
                  } else if (hEffect === 'glow') {
                    const hColor = renderConfig.highlightColor || '#fb923c';
                    targetStyles.color = hColor;
                    targetStyles.textShadow = `0 0 10px ${hColor}, 0 0 20px ${hColor}`;
                  }
                };

                textContent = applyLineCasing(line.text);

                // Keep main lyric highlight steady throughout the active line window (never toggle off/on when x-bg shows/hides)
                const isMainHighlighted = isActive && currentTime >= line.time;

                if (isMainHighlighted && renderConfig.textAnimation === 'typewriter') {
                  const graphemes = splitGraphemesSafe(textContent);
                  textContent = graphemes.slice(0, Math.max(0, Math.floor((currentTime - line.time) * 35))).join('');
                }

                let contentRender: React.ReactNode = textContent;
                if (isActive && renderConfig.highlightEffect !== 'none') {
                  const hEffect = renderConfig.highlightEffect;
                  const hasWords = line.words && line.words.length > 0;
                  if ((hEffect === 'karaoke' || hEffect?.startsWith('karaoke-')) && hasWords) {
                    contentRender = buildKaraokeWordsNode(line.words!, lineIsRtl);
                  } else if (isMainHighlighted) {
                    applyLineHighlightStyles(textEffectStyles, lineIsRtl);
                  }
                }

                // Attached background vocal sub-lines (x-bg):
                // In 'auto' mode while the parent line is active, reserve stable non-overlapping slots
                // and animate only opacity so the main lyric text never jumps or blinks when x-bg fades in/out.
                const bgRenderSlots: { bg: LyricLine; state: ReturnType<typeof getBgVocalState> }[][] = (() => {
                  if (
                    bgVocalMode === 'always-hide' ||
                    renderConfig.lyricDisplayMode === 'word-only' ||
                    !line.bgLines ||
                    line.bgLines.length === 0
                  ) {
                    return [];
                  }
                  if (isStaticFullTextMode) {
                    if (bgVocalMode !== 'always-show') return [];
                    return line.bgLines.map(bg => [{
                      bg,
                      state: { visible: true, alpha: 0.72, isActive: false, start: bg.time, end: bg.endTime ?? bg.time },
                    }]);
                  }
                  if (bgVocalMode === 'always-show') {
                    return line.bgLines.map(bg => [{
                      bg,
                      state: getBgVocalState(bg, currentTime, 'always-show'),
                    }]);
                  }
                  // bgVocalMode === 'auto'
                  if (!isActive) {
                    return line.bgLines
                      .map(bg => ({ bg, state: getBgVocalState(bg, currentTime, 'auto') }))
                      .filter(item => item.state.visible)
                      .map(item => [item]);
                  }
                  return packBgSubLineSlots(line.bgLines).map(slot =>
                    slot.map(bg => ({
                      bg,
                      state: getBgVocalState(bg, currentTime, 'auto'),
                    }))
                  );
                })();

                const baseScale = (isStaticFullTextMode || isActive)
                  ? (renderConfig.fontSizeScale || 1)
                  : (renderConfig.secondaryFontSizeScale ?? 1);
                const lineFontScale = line.isBg ? baseScale * 0.72 : baseScale;
                const standaloneBgState = line.isBg && !isStaticFullTextMode
                  ? getBgVocalState(line, currentTime, bgVocalMode)
                  : null;

                return (
                  <div
                    key={idx}
                    dir={lineIsRtl ? 'rtl' : 'ltr'}
                    data-lyric-active={isActive ? "true" : "false"}
                    className={`lyric-line ${containerClass} ${isActive ? activeClass : inactiveClass}`}
                    style={{
                      // @ts-ignore
                      '--fs-scale': lineFontScale,
                      ...(lineHasArabic ? { letterSpacing: 'normal' } : {}),
                      ...(standaloneBgState && bgVocalMode === 'auto' ? { opacity: standaloneBgState.alpha } : {}),
                    }}
                    onClick={() => {
                      if (isActive) {
                        navigator.clipboard.writeText(line.text);
                        toast.success('Lyric copied to clipboard', 1500);
                      }
                      if (audioRef.current && !isRendering) {
                        audioRef.current.currentTime = line.time;
                        setCurrentTime(line.time);
                      }
                    }}
                  >
                    {(renderConfig.showSongPart ?? true) && line.part && !line.isBg && (
                      <div
                        dir="auto"
                        className="lyric-song-part font-bold uppercase tracking-[0.18em] mb-1.5 select-none pointer-events-none"
                        style={{
                          fontSize: isStaticFullTextMode ? '0.65em' : '0.36em',
                          lineHeight: 1.2,
                          color: renderConfig.highlightColor || '#fb923c',
                          opacity: isActive || isStaticFullTextMode ? 0.92 : 0.6,
                          fontFamily: resolvedLyricFontFamily,
                          ...(hasArabicChars(line.part) ? { letterSpacing: 'normal' } : {}),
                        }}
                      >
                        {line.part}
                      </div>
                    )}
                    <span className={`inline-block ${isMainHighlighted && renderConfig.textAnimation !== 'none' && renderConfig.textAnimation !== 'typewriter' ? `text-anim-${renderConfig.textAnimation}` : ''}`}>
                      <span style={textEffectStyles} className="inline-block">
                        {contentRender}
                      </span>
                    </span>
                    {bgRenderSlots.map((slot, slotIdx) => (
                      <div
                        key={slotIdx}
                        className="lyric-bg-line mt-1 grid items-center"
                        style={{
                          fontSize: '0.6em',
                          lineHeight: renderConfig.lyricLineHeight || 1.25,
                        }}
                      >
                        {slot.map(({ bg, state: bgSt }, bgIdx) => {
                          const displayBg = renderConfig.lyricDisplayMode === 'word-only'
                            ? getActiveWordFromLine(bg, currentTime)
                            : bg;
                          const bgCased = applyLineCasing(displayBg.text);
                          const bgIsRtl = isRtlText(displayBg.text, lineIsRtl);
                          const bgHasArabic = hasArabicChars(displayBg.text);
                          const bgStyles: React.CSSProperties = {
                            color: renderConfig.fontColor,
                            fontWeight: (targetStyleMode === 'all' || bgSt.isActive) ? renderConfig.fontWeight : 'normal',
                            fontStyle: (targetStyleMode === 'all' || bgSt.isActive) ? renderConfig.fontStyle : 'normal',
                            textDecoration: (targetStyleMode === 'all' || bgSt.isActive) ? renderConfig.textDecoration : undefined,
                            fontFamily: resolvedLyricFontFamily,
                            ...(bgHasArabic ? { letterSpacing: 'normal' } : {}),
                          };
                          let bgNode: React.ReactNode = bgCased;
                          if (bgSt.isActive && renderConfig.highlightEffect !== 'none') {
                            const hEffect = renderConfig.highlightEffect;
                            if ((hEffect === 'karaoke' || hEffect?.startsWith('karaoke-')) && displayBg.words && displayBg.words.length > 0) {
                              bgNode = buildKaraokeWordsNode(displayBg.words, bgIsRtl);
                            } else {
                              applyLineHighlightStyles(bgStyles, bgIsRtl);
                            }
                          }
                          const itemOpacity = bgVocalMode === 'auto'
                            ? (bgSt.visible ? bgSt.alpha * 0.95 : 0)
                            : (bgSt.isActive ? 0.95 : 0.65);
                          return (
                            <div
                              key={bgIdx}
                              dir={bgIsRtl ? 'rtl' : 'ltr'}
                              aria-hidden={itemOpacity <= 0.01}
                              style={{
                                gridArea: '1 / 1',
                                opacity: itemOpacity,
                                pointerEvents: itemOpacity <= 0.01 ? 'none' : undefined,
                              }}
                            >
                              <span style={bgStyles} className="inline-block">
                                {bgNode}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                );
                };

                if (renderConfig.lyricDisplayMode === 'static-all-2col') {
                  if (preset === 'none' || preset === 'just_video') return null;
                  const { left, right } = splitStaticLyricsIntoTwoColumns(adjustedLyrics, bgVocalMode);
                  return (
                    <div dir={isPredominantlyRtlLyrics ? 'rtl' : 'ltr'} className="grid grid-cols-2 gap-x-5 md:gap-x-12 items-start w-full">
                      <div className="lyrics-col min-w-0">
                        {left.map(({ line, originalIndex }) => renderLyricLineItem(line, originalIndex))}
                      </div>
                      <div className="lyrics-col min-w-0">
                        {right.map(({ line, originalIndex }) => renderLyricLineItem(line, originalIndex))}
                      </div>
                    </div>
                  );
                }

                if (renderConfig.lyricDisplayMode === 'static-all-3col') {
                  if (preset === 'none' || preset === 'just_video') return null;
                  const { left, center, right } = splitStaticLyricsIntoThreeColumns(adjustedLyrics, bgVocalMode);
                  return (
                    <div dir={isPredominantlyRtlLyrics ? 'rtl' : 'ltr'} className="grid grid-cols-3 gap-x-4 md:gap-x-8 items-start w-full">
                      <div className="lyrics-col min-w-0">
                        {left.map(({ line, originalIndex }) => renderLyricLineItem(line, originalIndex))}
                      </div>
                      <div className="lyrics-col min-w-0">
                        {center.map(({ line, originalIndex }) => renderLyricLineItem(line, originalIndex))}
                      </div>
                      <div className="lyrics-col min-w-0">
                        {right.map(({ line, originalIndex }) => renderLyricLineItem(line, originalIndex))}
                      </div>
                    </div>
                  );
                }

                return adjustedLyrics.map((line, idx) => renderLyricLineItem(line, idx));
              })()}
              {!isSubtitleOverlayMode && (
                <div className={`transition-all duration-500 ${renderConfig.lyricDisplayMode === 'static-all-2col' || renderConfig.lyricDisplayMode === 'static-all-3col' ? 'h-6' : (renderConfig.contentPosition === 'center' ? ((activeTab === TabView.EDITOR || isPlaylistMode) ? 'h-[25vh]' : (!isHeaderVisible && !isFooterVisible) ? 'h-[50vh]' : 'h-[40vh]') : 'h-0')}`}></div>
              )}
            </div>
              );
            })()
          ) : (
            <div className="text-center text-zinc-400/50 select-none pointer-events-none">
              {!activeSlide && !audioSrc && playlist.length === 0 && preset !== 'none' && (
                <div className="flex flex-col items-center gap-4 animate-pulse">
                  <Music size={64} className="opacity-20" />
                  <p>Drag & drop files or load audio & lyrics to start</p>
                  <p className="text-xs opacity-50">Shortcuts: 1 (Load Audio/Video), 2 (Load Lyrics), 3 (Load Font), Space (Play), V (Stop), A / S (Set A-B)</p>
                  <p className="text-xs opacity-50">D (Render Settings), O (Minimal Mode), P (Playlist), K (Keyboard Shortcuts)</p>
                  <p className="text-xs opacity-50">v2.4.7</p>
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* Bottom Controls (Player) */}
        <div className={`relative ${openBottomDropdown ? 'z-40' : 'z-20'} no-minimal-mode-toggle transition-[max-height,opacity,transform] duration-500 ease-in-out ${isFooterVisible ? 'max-h-60 opacity-100 translate-y-0 overflow-visible' : 'max-h-0 opacity-0 translate-y-4 overflow-hidden pointer-events-none'}`}>
          <div className="bg-gradient-to-t from-black/60 via-black/30 to-transparent p-4 pb-6 lg:p-6 lg:pb-8">
            <div className="max-w-7xl mx-auto space-y-4">
              {/* Progress Bar */}
              <div className="flex items-center gap-3">
                <span className="text-xs text-zinc-400 font-mono w-10 text-right">{formatTime(currentTime)}</span>
                <PlayerSeekBar
                  currentTime={currentTime}
                  duration={duration}
                  isRendering={isRendering}
                  repeatMode={repeatMode}
                  abPointA={abPointA}
                  abPointB={abPointB}
                  abLoopBounds={abLoopBounds}
                  onSeek={seekPlayerToTime}
                  onSeekInput={handleSeek}
                />
                <span className="text-xs text-zinc-400 font-mono w-10">{formatTime(duration)}</span>

                {/* A-B Point Controls (Left of Volume) */}
                <div className="flex items-center gap-0.5 bg-zinc-800/60 border border-white/10 rounded-md p-0.5 ml-1">
                  <button
                    type="button"
                    disabled={isRendering || duration <= 0}
                    onClick={() => handleSetAbPoint('A', audioRef.current?.currentTime ?? currentTime)}
                    title={
                      abPointA !== null
                        ? `Point A: ${formatFlexibleTimecode(abPointA, duration)} (Click or press A to update)`
                        : 'Set Point A at current playback time (A)'
                    }
                    aria-label="Set Point A"
                    className={`px-1.5 h-5 rounded text-[10px] font-mono font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      abPointA !== null
                        ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-inset ring-emerald-400/50 hover:bg-emerald-500/35'
                        : 'text-zinc-400 hover:text-emerald-300 hover:bg-emerald-500/15'
                    }`}
                  >
                    A
                  </button>
                  <button
                    type="button"
                    disabled={isRendering || duration <= 0}
                    onClick={() => handleSetAbPoint('B', audioRef.current?.currentTime ?? currentTime)}
                    title={
                      abPointB !== null
                        ? `Point B: ${formatFlexibleTimecode(abPointB, duration)} (Click or press S to update)`
                        : 'Set Point B at current playback time (S)'
                    }
                    aria-label="Set Point B"
                    className={`px-1.5 h-5 rounded text-[10px] font-mono font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      abPointB !== null
                        ? 'bg-amber-400/25 text-amber-300 ring-1 ring-inset ring-amber-400/50 hover:bg-amber-400/35'
                        : 'text-zinc-400 hover:text-amber-300 hover:bg-amber-400/15'
                    }`}
                  >
                    B
                  </button>
                  {(abPointA !== null || abPointB !== null) && (
                    <button
                      type="button"
                      disabled={isRendering}
                      onClick={handleClearAbPoints}
                      title="Clear A-B points (.)"
                      aria-label="Clear A-B points"
                      className="w-5 h-5 rounded flex items-center justify-center text-zinc-400 hover:text-red-300 hover:bg-red-500/15 transition-colors disabled:opacity-40"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                {/* Volume Control (Top Row) */}
                <div className="flex items-center gap-2 pl-1">
                  <button onClick={() => setIsMuted(!isMuted)} className="text-zinc-400 hover:text-white">
                    {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                  <div
                    ref={volumeBarRef}
                    className="w-16 h-1 bg-zinc-700/50 rounded-full relative overflow-hidden group/vol cursor-pointer touch-none"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setVolumeToPosition(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (e.buttons === 1) {
                        setVolumeToPosition(e.clientX);
                      }
                    }}
                  >
                    <div
                      className="absolute top-0 left-0 h-full bg-zinc-300 group-hover/vol:bg-purple-400 transition-colors pointer-events-none"
                      style={{ width: `${isMuted ? 0 : volume * 100}%` }}
                    ></div>
                    <input
                      type="range"
                      name="volume"
                      id="volume-control"
                      aria-label="Volume Control"
                      min="0"
                      max="1"
                      step="0.05"
                      value={isMuted ? 0 : volume}
                      onChange={handleVolumeChange}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer pointer-events-none"
                    />
                  </div>
                </div>
              </div>

              {/* Main Buttons */}
              <div className="flex flex-wrap lg:grid lg:grid-cols-[1fr_auto_1fr] items-center justify-center gap-4">
                <div className="flex gap-1 justify-center lg:justify-start flex-wrap order-2 lg:order-none w-auto lg:w-full">
                  <label className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer transition-colors" title="Load Audio or video (1)">
                    <Music size={18} />
                    <input type="file" name="audio-file" id="audio-file" accept={AUDIO_VIDEO_ACCEPT} className="hidden" onChange={handleAudioUpload} disabled={isRendering} />
                  </label>
                  <input
                    type="file"
                    name="media-and-lyrics-file"
                    id="media-and-lyrics-file"
                    accept={`${AUDIO_VIDEO_ACCEPT},${LYRIC_FILE_ACCEPT},.json,.txt`}
                    multiple
                    className="hidden"
                    onChange={handleMediaAndLyricsUpload}
                    disabled={isRendering}
                  />
                  <div className="flex items-center gap-1">
                    <label className={`p-2 rounded-lg hover:bg-white/10 cursor-pointer transition-colors ${lyrics.length > 0 ? 'text-purple-400' : 'text-zinc-400 hover:text-white'}`} title="Load Lyrics (.lrc, .elrc, .srt, .vtt, .ttml, .applejson, .lyricsfile, .srv1-3, .ass, .sub, .smi, .txt) (2)">
                      <FileText size={18} />
                      <input type="file" name="lyrics-file" id="lyrics-file" accept={LYRIC_FILE_ACCEPT} className="hidden" onChange={handleLyricsUpload} disabled={isRendering} />
                    </label>
                    {lyrics.length > 0 && (
                      <button
                        onClick={() => setLyrics([])}
                        className="p-1 rounded-full text-zinc-500 hover:text-red-400 hover:bg-white/5 transition-colors"
                        title="Clear Lyrics"
                        disabled={isRendering}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Lyric Offset Controls */}
                  <div className="flex items-center gap-1 bg-zinc-800/50 rounded-lg px-2 py-1 h-9">
                    <span className="text-xs text-zinc-300 w-12 text-center font-mono select-none border-r border-white/10 pr-2 mr-1">
                      {lyricOffset > 0 ? '+' : ''}{lyricOffset.toFixed(1)}s
                    </span>
                    <div className="flex flex-col -my-1 h-full justify-center">
                      <button
                        onClick={() => setLyricOffset(prev => parseFloat((prev + 0.1).toFixed(1)))}
                        className="text-zinc-400 hover:text-white flex items-center justify-center h-3.5 w-4 hover:bg-white/10 rounded-sm transition-colors"
                        title="Increase Lyric Offset (+0.1s)"
                        disabled={isRendering}
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        onClick={() => setLyricOffset(prev => parseFloat((prev - 0.1).toFixed(1)))}
                        className="text-zinc-400 hover:text-white flex items-center justify-center h-3.5 w-4 hover:bg-white/10 rounded-sm transition-colors"
                        title="Decrease Lyric Offset (-0.1s)"
                        disabled={isRendering}
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <label className={`p-2 rounded-lg hover:bg-white/10 cursor-pointer transition-colors ${customFontName ? 'text-purple-400' : 'text-zinc-400 hover:text-white'}`} title={customFontName ? `Custom Font: ${customFontName}` : "Load Custom Font (.ttf, .otf, .woff) (3)"}>
                      <Type size={18} />
                      <input type="file" name="font-file" id="font-file" accept=".ttf,.otf,.woff,.woff2" className="hidden" onChange={handleFontUpload} disabled={isRendering} />
                    </label>
                    {customFontName && (
                      <button
                        onClick={() => setCustomFontName(null)}
                        className="p-1 rounded-full text-zinc-500 hover:text-red-400 hover:bg-white/5 transition-colors"
                        title="Reset Default Font"
                        disabled={isRendering}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Font Size Control */}
                  <div className="flex items-center gap-1 bg-zinc-800/50 rounded-lg px-2 py-1 h-9">
                    <span className="text-xs text-zinc-300 w-10 text-center font-mono select-none border-r border-white/10 pr-2 mr-1">
                      {Math.round(renderConfig.fontSizeScale * 100)}%
                    </span>
                    <div className="flex flex-col -my-1 h-full justify-center">
                      <button
                        onClick={() => setRenderConfig(prev => applyFontSizeScaleChange(prev, prev.fontSizeScale + 0.1))}
                        className="text-zinc-400 hover:text-white flex items-center justify-center h-3.5 w-4 hover:bg-white/10 rounded-sm transition-colors"
                        title="Increase Font Size"
                        disabled={isRendering}
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        onClick={() => setRenderConfig(prev => applyFontSizeScaleChange(prev, prev.fontSizeScale - 0.1))}
                        className="text-zinc-400 hover:text-white flex items-center justify-center h-3.5 w-4 hover:bg-white/10 rounded-sm transition-colors"
                        title="Decrease Font Size"
                        disabled={isRendering}
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Preset Dropdown (Moved here) */}
                  <PlayerDropdown<VideoPreset>
                    id="preset-select"
                    ariaLabel="Visual Preset"
                    title="Select Visual Preset"
                    value={preset}
                    disabled={isRendering}
                    isOpen={openBottomDropdown === 'preset'}
                    onOpenChange={(open) => setOpenBottomDropdown(open ? 'preset' : null)}
                    groups={PLAYER_PRESET_DROPDOWN_GROUPS}
                    buttonWidthClass="w-24"
                    menuWidthClass="w-52"
                    menuAlign="left"
                    onChange={(nextP) => {
                      setPreset(nextP);
                      const spDef = getSpecialPreset(nextP);
                      if (spDef?.recommendedFps && renderFps < spDef.recommendedFps) {
                        setRenderFps(spDef.recommendedFps);
                      }

                      // Sync Config with Visual Reset (same as Shortcut 'j')
                      const pConfig = PRESET_DEFINITIONS[nextP];
                      if (pConfig) {
                        const visualReset: Partial<RenderConfig> = {
                          fontFamily: 'sans-serif',
                          fontSizeScale: 1.0,
                          fontColor: '#ffffff',
                          fontWeight: 'bold',
                          fontStyle: 'normal',
                          textCase: 'none',
                          textAlign: 'center',
                          contentPosition: 'center',
                          textDecoration: 'none',
                          textEffect: 'preset',
                          textAnimation: 'none',
                          highlightEffect: 'karaoke',
                          highlightColor: '#fb923c',
                          highlightBackground: '#fb923c',
                          useCustomHighlightColors: false,
                          lyricStyleTarget: 'active-only',
                          transitionEffect: 'none',
                        };

                        setRenderConfig(curr => {
                          const nextCurrentScale = pConfig.fontSizeScale ?? 1.0;
                          const ratio = curr.secondaryFontSizeRatio ?? ((curr.secondaryFontSizeScale ?? 1.0) / (curr.fontSizeScale || 1.0));
                          const nextSecondaryScale = curr.autoSecondaryFontSize
                            ? Math.min(3.0, Math.max(0.1, Math.round(nextCurrentScale * ratio * 10) / 10))
                            : 1.0;
                          return {
                            ...curr,
                            ...visualReset,
                            ...getPresetLeaveReset(preset, nextP),
                            secondaryFontSizeScale: nextSecondaryScale,
                            secondaryFontSizeRatio: curr.autoSecondaryFontSize ? ratio : 1.0,
                            ...pConfig
                          };
                        });
                      }
                    }}
                  />


                </div>

                <div className="flex items-center gap-4 lg:gap-6 justify-center order-1 lg:order-none w-full lg:w-auto mb-2 lg:mb-0">
                  <button
                    className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50"
                    onClick={stopPlayback}
                    title="Stop (V)"
                    disabled={isRendering}
                  >
                    <Square size={20} fill="currentColor" />
                  </button>
                  <button className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" disabled={isRendering || playlist.length === 0} onClick={playPreviousSong} title="Previous Song">
                    <SkipBack size={24} />
                  </button>
                  <button className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" disabled={isRendering} onClick={() => audioRef.current && (audioRef.current.currentTime -= 5)} title="Rewind 5s">
                    <Rewind size={20} />
                  </button>
                  <button
                    onClick={togglePlay}
                    disabled={isRendering}
                    className="w-14 h-14 flex items-center justify-center bg-white text-black rounded-full hover:scale-105 transition-transform shadow-lg shadow-purple-500/20 disabled:opacity-50 disabled:hover:scale-100"
                  >
                    {isPlaying ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" className="ml-1" />}
                  </button>
                  <button className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" disabled={isRendering} onClick={() => audioRef.current && (audioRef.current.currentTime += 5)} title="Fast Forward 5s">
                    <FastForward size={20} />
                  </button>
                  <button className="text-zinc-400 hover:text-white transition-colors disabled:opacity-50" disabled={isRendering || playlist.length === 0} onClick={playNextSong} title="Next Song">
                    <SkipForward size={24} />
                  </button>
                  <button
                    className={`transition-colors disabled:opacity-50 ${repeatMode !== 'off' ? 'text-green-400 hover:text-green-300' : 'text-zinc-400 hover:text-white'}`}
                    onClick={toggleRepeat}
                    title={`Repeat: ${
                      repeatMode === 'off'
                        ? 'Off'
                        : repeatMode === 'one'
                          ? 'One'
                          : repeatMode === 'ab'
                            ? abLoopBounds
                              ? `Loop A-B (${formatFlexibleTimecode(abLoopBounds.start, duration)} → ${formatFlexibleTimecode(abLoopBounds.end, duration)})`
                              : 'Loop A-B (Set A & B points first)'
                            : repeatMode === 'all'
                              ? 'Play All (No Repeat)'
                              : 'Loop All'
                    } (R)`}
                    disabled={isRendering}
                  >
                    {repeatMode === 'one' && <Repeat1 size={20} />}
                    {repeatMode === 'ab' && (
                      <span className="relative inline-flex items-center justify-center">
                        <Repeat size={20} />
                        <span className="absolute -bottom-1.5 -right-2 px-0.5 rounded bg-zinc-950/95 border border-emerald-400/60 text-[7px] font-mono font-extrabold leading-tight text-emerald-300">
                          A-B
                        </span>
                      </span>
                    )}
                    {repeatMode === 'all_repeat' && <Repeat size={20} />}
                    {repeatMode === 'all' && <ListMusic size={20} />}
                    {repeatMode === 'off' && <Repeat size={20} className="opacity-50" />}
                  </button>


                </div>

                <div className="flex items-center gap-1 justify-center lg:justify-end group flex-wrap order-3 lg:order-none w-auto lg:w-full">

                  <div className="flex items-center gap-1">
                    {/* Lyric Visibility Toggle */}
                    <button
                      onClick={() => setRenderConfig(prev => ({
                        ...prev,
                        lyricVisibilityMode: (prev.lyricVisibilityMode ?? 'default') === 'auto' ? 'default' : 'auto',
                      }))}
                      className={`bg-zinc-800/50 border border-white/5 text-[10px] font-mono rounded-lg px-2 h-9 transition-colors disabled:opacity-30 ${(renderConfig.lyricVisibilityMode ?? 'default') === 'auto' ? 'text-purple-400 border-purple-500/50' : 'text-zinc-300 hover:text-white'}`}
                      title={`Lyric Visibility: ${(renderConfig.lyricVisibilityMode ?? 'default') === 'auto' ? 'Auto' : 'Default'}`}
                      disabled={isRendering}
                    >
                      {(renderConfig.lyricVisibilityMode ?? 'default') === 'auto' ? 'AUTO' : 'DEFAULT'}
                    </button>
                    {/* Background Blur Toggle */}
                    <button
                      onClick={() => setRenderConfig(prev => ({ ...prev, backgroundBlurStrength: prev.backgroundBlurStrength > 0 ? 0 : 12 }))}
                      className={`bg-zinc-800/50 border border-white/5 text-[10px] font-mono rounded-lg px-2 h-9 transition-colors disabled:opacity-30 ${isBlurEnabled ? 'text-purple-400 border-purple-500/50' : 'text-zinc-300 hover:text-white'}`}
                      title={`Background Blur: ${isBlurEnabled ? 'On' : 'Off'}`}
                      disabled={isRendering}
                    >
                      {isBlurEnabled ? 'BLUR' : 'SHARP'}
                    </button>
                    {/* Highlight Toggle */}
                    <button
                      onClick={() => setRenderConfig(prev => ({ ...prev, highlightEffect: prev.highlightEffect === 'none' ? 'karaoke' : 'none' }))}
                      className={`p-2 rounded-full transition-all ${renderConfig.highlightEffect !== 'none' ? 'bg-orange-500 text-white shadow-[0_0_15px_rgba(249,115,22,0.5)]' : 'hover:bg-zinc-800 text-zinc-400'}`}
                      title="Toggle Lyric Highlight"
                    >
                      <Type size={20} />
                    </button>

                    {/* Resolution Toggle */}
                    <button
                      onClick={() => setResolution(prev => prev === '1080p' ? '720p' : '1080p')}
                      className="bg-zinc-800/50 border border-white/5 text-[10px] font-mono text-zinc-300 hover:text-white rounded-lg px-2 h-9 transition-colors disabled:opacity-30"
                      title="Toggle Resolution (720p / 1080p)"
                      disabled={isRendering}
                    >
                      {resolution}
                    </button>
                    {/* Aspect Ratio Toggle */}
                    <button
                      onClick={() => setAspectRatio(prev => {
                        if (prev === '16:9') return '9:16';
                        if (prev === '9:16') return '3:4';
                        if (prev === '3:4') return '1:1';
                        if (prev === '1:1') return '1:2';
                        if (prev === '1:2') return '2:1';
                        if (prev === '2:1') return '2:3';
                        if (prev === '2:3') return '3:2';
                        return '16:9';
                      })}
                      className="bg-zinc-800/50 border border-white/5 text-[10px] font-mono text-zinc-300 hover:text-white rounded-lg px-2 h-9 transition-colors disabled:opacity-30"
                      title="Toggle Aspect Ratio (16:9 / 9:16 / 3:4 / 1:1 / 1:2 / 2:1 / 2:3 / 3:2)"
                      disabled={isRendering}
                    >
                      {aspectRatio}
                    </button>
                  </div>
                  {/* Render Engine Selection */}
                  <PlayerDropdown<RenderEngine>
                    id="engine-select"
                    ariaLabel="Render Engine"
                    title="Select Render Engine"
                    value={renderEngine}
                    disabled={isRendering}
                    isOpen={openBottomDropdown === 'engine'}
                    onOpenChange={(open) => setOpenBottomDropdown(open ? 'engine' : null)}
                    groups={PLAYER_ENGINE_DROPDOWN_GROUPS}
                    buttonWidthClass="w-[6.5rem]"
                    menuWidthClass="min-w-[8.5rem]"
                    menuAlign="right"
                    onChange={(nextEngine) => setRenderEngine(nextEngine)}
                  />

                  {/* FPS Selection */}
                  {/* FPS Selection (Hidden) */}
                  {/* <div className="relative group">
                    <select
                      value={renderFps}
                      onChange={(e) => setRenderFps(parseInt(e.target.value))}
                      className="appearance-none bg-zinc-800/50 border border-white/5 text-zinc-300 text-xs rounded-lg px-3 pr-8 w-20 h-9 focus:outline-none focus:border-purple-500 cursor-pointer"
                      disabled={isRendering}
                      title="Select Frame Rate"
                    >
                      <option value="24" className="bg-zinc-900">24 FPS</option>
                      <option value="25" className="bg-zinc-900">25 FPS</option>
                      <option value="30" className="bg-zinc-900">30 FPS</option>
                      <option value="50" className="bg-zinc-900">50 FPS</option>
                      <option value="60" className="bg-zinc-900">60 FPS</option>
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1 text-zinc-500">
                      <svg className="fill-current h-3 w-3" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" /></svg>
                    </div>
                  </div> */}

                  {/* Export Button */}
                  <button
                    onClick={handleExportVideoDispatch}
                    disabled={isRendering || !audioSrc}
                    className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer transition-colors"
                    title={`Export as Video (${renderEngine === 'ffmpeg' ? 'FFmpeg' : 'MediaRecorder'})`}
                  >
                    <Video size={18} />
                  </button>

                  {/* Capture Image Button */}
                  <button
                    onClick={handleCaptureImage}
                    disabled={isRendering || isCapturingImage}
                    className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={`Capture Image at Current Seekbar Time (${aspectRatio} ${resolution}) (E)`}
                    aria-label="Capture Image"
                  >
                    {isCapturingImage ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                  </button>


                </div>
              </div>
            </div>
          </div>
        </div>
        </div>{/* end Preview Zone Wrapper */}

        {/* --- Bottom Timeline Editor or Playlist --- */}
        {isPlaylistMode ? (
          <div className="no-minimal-mode-toggle animate-slide-up border-t border-white/10 z-30 shrink-0 w-full max-w-full overflow-hidden">
            <PlaylistEditor
              playlist={playlist}
              setPlaylist={setPlaylist}
              currentTrackIndex={currentTrackIndex}
              setCurrentTrackIndex={setCurrentTrackIndex}
              onPlayTrack={playTrack}
              isPlaying={isPlaying}
              onTogglePlay={togglePlay}
              currentTime={currentTime}
              onSeek={(time) => {
                if (audioRef.current && !isRendering) {
                  audioRef.current.currentTime = time;
                  setCurrentTime(time);
                }
              }}
              onClearPlaylist={() => {
                // Stop playback and fully unload audio from the player
                unloadCurrentAudio();
              }}
              onRemoveTrack={(index) => {
                if (index === currentTrackIndex) {
                  unloadCurrentAudio();
                } else if (index < currentTrackIndex) {
                  setCurrentTrackIndex(prev => prev - 1);
                }
                setPlaylist(prev => {
                  const newList = [...prev];
                  newList.splice(index, 1);
                  return newList;
                });
              }}
              onClose={() => setIsPlaylistMode(false)}
            />
          </div>
        ) : (
          activeTab === TabView.EDITOR && (
            <div className="no-minimal-mode-toggle animate-slide-up border-t border-white/10 z-30 shrink-0 w-full max-w-full overflow-hidden min-w-0">
              <VisualEditor
                slides={visualSlides}
                setSlides={setVisualSlides}
                currentTime={currentTime}
                duration={duration || 60}
                lyrics={effectiveLyrics}
                onSeek={(time) => {
                  if (audioRef.current && !isRendering) {
                    audioRef.current.currentTime = time;
                    setCurrentTime(time);
                  }
                }}
                onClose={() => setActiveTab(TabView.PLAYER)}
                renderConfig={renderConfig}
                setRenderConfig={setRenderConfig}
              />
            </div>
          )
        )}

      </div>



      {/* Rendering Overlay */}
      {
        isRendering && (
          <div className="absolute inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className={renderEngine === 'ffmpeg' ? "animate-pulse" : "animate-bounce"}>
              <Video size={48} className={renderEngine === 'ffmpeg' ? "text-orange-500" : "text-purple-500"} />
            </div>
            <h2 className="text-2xl font-bold text-white">
              {renderEngine === 'ffmpeg' ? 'FFmpeg Rendering' : 'Rendering Video'} ({aspectRatio} {resolution})
            </h2>
            <p className="text-zinc-400 max-w-md">
              {renderEngine === 'ffmpeg' ? (
                <>
                  Frame-by-frame capture using FFmpeg WASM.<br />
                  <span className="text-orange-400 font-medium">{ffmpegRenderStage || 'Initializing...'}</span><br />
                  This is faster than realtime - no audio playback needed.
                </>
              ) : (
                <>
                  Rendering in real-time using Canvas 2D engine.<br />
                  The audio will play during capture.<br />
                  Please keep this tab active for best performance.
                </>
              )}
            </p>

            <div className="w-full max-w-md h-2 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ease-linear ${renderEngine === 'ffmpeg' ? 'bg-orange-500' : 'bg-purple-500'}`}
                style={{ width: `${renderProgress}%` }}
              ></div>
            </div>
            <p className="text-sm font-mono text-zinc-500">{Math.round(renderProgress)}%</p>

            <button
              onClick={handleAbortRender}
              className="mt-4 px-6 py-2 bg-red-500/20 text-red-400 hover:bg-red-500/30 hover:text-red-300 rounded-full transition-colors flex items-center gap-2 border border-red-500/50"
            >
              <Square size={16} fill="currentColor" />
              Abort Rendering
            </button>
          </div>
        )
      }

      {
        showRenderSettings && (
          <RenderSettings
            config={renderConfig}
            setConfig={setRenderConfig}
            preset={preset}
            setPreset={setPreset}
            onClose={() => setShowRenderSettings(false)}
            isPlaylistMode={isPlaylistMode}
            hasPlaylist={playlist.length > 0}
            onRender={handleExportVideoDispatch}
            customFontName={customFontName}
            onFontUpload={handleFontUpload}
            onClearCustomFont={() => {
              setCustomFontName(null);
              setRenderConfig(prev => ({ ...prev, fontFamily: 'ui-sans-serif, system-ui, sans-serif' }));
            }}
            customChannelFontName={customChannelFontName}
            onChannelFontUpload={handleChannelFontUpload}
            onClearChannelCustomFont={() => {
              setCustomChannelFontName(null);
              setRenderConfig(prev => ({ ...prev, channelInfoFontFamily: undefined }));
            }}
            customInfoFontName={customInfoFontName}
            onInfoFontUpload={handleInfoFontUpload}
            onClearInfoCustomFont={() => {
              setCustomInfoFontName(null);
              setRenderConfig(prev => ({ ...prev, infoFontFamily: undefined }));
            }}
            resolution={resolution}
            setResolution={setResolution}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            renderCodec={renderCodec}
            setRenderCodec={setRenderCodec}
            supportedCodecs={supportedCodecs}
            renderQuality={renderQuality}
            setRenderQuality={setRenderQuality}
            renderFps={renderFps}
            setRenderFps={setRenderFps}
            renderEngine={renderEngine}
            setRenderEngine={setRenderEngine}
            ffmpegCodec={ffmpegCodec}
            setFfmpegCodec={setFfmpegCodec}
            hasVideoTrack={metadata.backgroundType === 'video'}
            duration={duration}
            currentTime={currentTime}
            onSeek={seekPlayerToTime}
            playerAbStart={abPointA}
            playerAbEnd={abPointB}
            hasAudioLoaded={Boolean(currentAudioFile || audioSrc)}
            hasLyricsLoaded={lyrics.some(l => l.text.trim().length > 0)}
            isRawLyricsUnsynced={isRawLyricsUnsynced}
            timestampPredictionMeta={timestampPredictionMeta}
            onApplyPredictedLyrics={handleApplyPredictedLyrics}
            onExportPredictedLrc={handleExportPredictedLrc}
            onRerunTimestampPrediction={() => setPredictionRunNonce(n => n + 1)}
            onOpenTranscribeModal={() => {
              setShowRenderSettings(false);
              setTranscribeModalInitialTab('transcribe');
              setShowTranscribeSettings(true);
            }}
            onOpenAudioCensorModal={() => {
              setShowRenderSettings(false);
              setTranscribeModalInitialTab('audio-censor');
              setShowTranscribeSettings(true);
            }}
            audioCensorConfig={audioCensorConfig}
            setAudioCensorConfig={setAudioCensorConfig}
            customCensorSounds={customCensorSounds}
          />
        )
      }

      <TranscriptionSettingsModal
        isOpen={showTranscribeSettings}
        onClose={() => {
          setShowTranscribeSettings(false);
          setTranscribeModalInitialTab('transcribe');
        }}
        initialTab={transcribeModalInitialTab}
        currentAudioFile={currentAudioFile}
        currentLyrics={lyrics}
        currentTrackTitle={metadata.title !== 'No Audio Loaded' ? metadata.title : undefined}
        audioCensorConfig={audioCensorConfig}
        setAudioCensorConfig={setAudioCensorConfig}
        customCensorSounds={customCensorSounds}
        setCustomCensorSounds={setCustomCensorSounds}
        renderCustomContextConfig={renderConfig.specialPresets?.customContext}
        onSyncToRenderCustomContext={(rules) => {
          setRenderConfig(prev => {
            const sp = prev.specialPresets || createDefaultSpecialPresetsConfig();
            return {
              ...prev,
              specialPresets: {
                ...sp,
                customContext: {
                  ...sp.customContext,
                  ...rules,
                },
              },
            };
          });
        }}
        onApplyLyrics={(newLyrics, label, newDuration) => {
          setLyrics(newLyrics);
          if (newLyrics.some(l => l.words && l.words.length > 0)) {
            setRenderConfig(prev => ({ ...prev, highlightEffect: 'karaoke' }));
          }
          const jsonLabel = label.replace(/\.[^/.]+$/, '') + '.json';
          const virtualFile = new File([JSON.stringify(newLyrics, null, 2)], jsonLabel, { type: 'application/json' });
          setPlaylist(prev => {
            if (prev.length === 0) return prev;
            return prev.map((item, idx) => {
              const isMatch =
                (activeTrackIdRef.current && item.id === activeTrackIdRef.current) ||
                (currentTrackIndex >= 0 && idx === currentTrackIndex);
              if (!isMatch) return item;
              return {
                ...item,
                parsedLyrics: newLyrics,
                lyricFile: virtualFile,
                duration: newDuration && newDuration > 0 && !item.duration ? newDuration : item.duration,
              };
            });
          });
        }}
        onLoadAudioOnly={(file) => {
          void loadAudioFile(file, undefined, true);
        }}
        onLoadAudioAndLyrics={(file, newLyrics, label) => {
          const jsonLabel = label.replace(/\.[^/.]+$/, '') + '.json';
          const virtualFile = new File([JSON.stringify(newLyrics, null, 2)], jsonLabel, { type: 'application/json' });
          void loadAudioFile(file, virtualFile, true);
          if (newLyrics.some(l => l.words && l.words.length > 0)) {
            setRenderConfig(prev => ({ ...prev, highlightEffect: 'karaoke' }));
          }
        }}
      />

      {/* Shortcut Info Overlay */}
      {
        showShortcutInfo && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
            onClick={() => setShowShortcutInfo(false)}
          >
            <div
              className="no-minimal-mode-toggle bg-zinc-900 border border-white/10 rounded-2xl p-6 max-w-2xl w-full max-h-[80vh] overflow-y-auto custom-scrollbar shadow-2xl relative"
              onClick={e => e.stopPropagation()}
            >
              <button
                onClick={() => setShowShortcutInfo(false)}
                className="absolute top-4 right-4 p-2 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors"
              >
                <X size={20} />
              </button>
              <h2 className="text-2xl font-bold text-white mb-6 flex items-center gap-2">
                <Keyboard className="text-purple-500" />
                Keyboard Shortcuts
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-6">
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-zinc-500 uppercase tracking-wider">Playback</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Play / Pause</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Space</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Stop</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">V</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Previous Song</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">B</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Next Song</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">N</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Rewind 5s</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">←</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Forward 5s</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">→</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Rewind / Forward 1s</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Ctrl/Cmd + ← / →</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Prev / Next Lyric Line</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Ctrl/Cmd + ↑ / ↓</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Repeat Mode</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">R</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Set Point A / Point B</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">A / S</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Clear A-B Points</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">.</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Mute</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">M</span></div>
                  </div>

                  <h3 className="text-sm font-bold text-zinc-500 uppercase tracking-wider mt-6">File Loading</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Load Audio / Video</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">1</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Load Lyrics / Sub-file</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">2</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Load Audio/Video + Lyrics</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">` / ~</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Load Font File</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">3</span></div>
                  </div>

                  <h3 className="text-sm font-bold text-zinc-500 uppercase tracking-wider mt-6">Interface</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Fullscreen</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">F</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Minimal Mode</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">O</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Hold UI (No Auto-Hide)</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">H</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Header Info</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">I</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Shortcut Info</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">K</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Player</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Y</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Lyric Visibility: Default / Auto</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Q</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">UI Scale (Zoom / Reset)</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">8 / 9 / 0</span></div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-zinc-500 uppercase tracking-wider">Editor & Styles</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Timeline</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">T</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Playlist</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">P</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Render Settings</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">D</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Config &amp; Transcription / Audio Censor</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">U / Shift+U</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Random Settings</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">L</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Random Preset Seed</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">,</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Export Video</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Ctrl+Shift+E</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Capture Image</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">E</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Current Font Size</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">+ / -</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Prev / Next Font Size</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">6 / 7</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Line Spacing</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">4 / 5</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Cycle Visual Preset (Next / Prev)</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">J / Shift+J</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Cycle Highight Effect</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Z</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Highlight</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">X</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Cycle Text Case</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">C</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Cycle Lyric Mode</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">G</span></div>
                  </div>


                  <h3 className="text-sm font-bold text-zinc-500 uppercase tracking-wider mt-6">Mouse & Touch</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Preview Seekbar Time</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Hover / Touch Seekbar</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Toggle Minimal Mode</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Double Click / Tap</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Seek to Lyric</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Click Line</span></div>
                    <div className="flex justify-between text-sm"><span className="text-zinc-300">Copy Active Lyric</span> <span className="font-mono text-purple-400 bg-white/5 px-2 py-0.5 rounded">Click Active Line</span></div>
                  </div>
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-white/5 text-center">
                <p className="text-zinc-500 text-sm">
                  Shortcuts are disabled during video rendering.
                </p>
              </div>
            </div>
          </div>
        )
      }
    </div >
  );
}

export default App;