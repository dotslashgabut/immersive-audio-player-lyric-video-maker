
import type { SpecialPresetId, SpecialPresetsConfig } from './specialPresets/types';

export interface LyricWord {
  text: string;
  startTime: number;
  endTime: number;
  isBg?: boolean;
}

export interface LyricLine {
  time: number; // in seconds
  text: string;
  endTime?: number; // Optional end time in seconds
  words?: LyricWord[];
  part?: string; // Optional song section label (e.g. Verse, Chorus)
  isBg?: boolean; // Optional standalone background vocal flag
  bgLines?: LyricLine[]; // Optional attached background vocal sub-lines
  agent?: string; // Optional vocal agent (e.g. v1, v2, ch)
  /** Internal: audio cache key these timestamps were auto-predicted against */
  predictedForAudioKey?: string;
}

export interface TranscriptionSegment {
  startTime: string; // HH:MM:SS.mmm
  endTime: string;   // HH:MM:SS.mmm
  text: string;
  words?: {
    text: string;
    startTime: string;
    endTime: string;
  }[];
}

export interface VisualSlide {
  id: string;
  type: 'image' | 'video' | 'audio';
  url: string; // Object URL for blob
  startTime: number; // in seconds
  endTime: number; // in seconds
  name: string;
  mediaDuration?: number; // Duration of the video media itself
  mediaStartOffset?: number; // Offset in seconds where media playback should start
  isMuted?: boolean;
  volume?: number; // 0 to 1
  layer?: number; // 0 or 1
  playbackRate?: number; // 0.1 to 4, default 1
}

export interface AudioMetadata {
  title: string;
  artist: string;
  album?: string;
  coverUrl: string | null;
  backgroundType?: 'image' | 'video';
}

export enum TabView {
  PLAYER = 'PLAYER',
  EDITOR = 'EDITOR',
}

export type VideoPreset =
  | 'default'
  | 'large'
  | 'classic'
  | 'large_upper'
  | 'monospace'
  | 'big_center'
  | 'metal'
  | 'kids'
  | 'sad'
  | 'romantic'
  | 'tech'
  | 'gothic'
  | 'testing'
  | 'testing_up'
  | 'one_line'
  | 'one_line_up'
  | 'slideshow'
  | 'just_video'
  | 'subtitle'
  | 'none'
  | 'custom'
  | SpecialPresetId;

export interface PlaylistItem {
  id: string;
  audioFile: File;
  lyricFile?: File; // Optional
  parsedLyrics?: LyricLine[]; // Parsed content for persistence
  metadata: AudioMetadata; // Extracted or fallback
  duration?: number; // In seconds, might be unknown until loaded
}

export interface RenderConfig {
  backgroundSource: 'timeline' | 'custom' | 'color' | 'gradient' | 'smart-gradient' | 'image' | 'video' | 'threejs';
  backgroundColor: string;
  backgroundGradient: string;
  backgroundImage?: string;
  threejsScene?: 'stars' | 'cubes' | 'waves' | 'particles' | 'galaxy' | 'dna' | 'aurora' | 'matrix' | 'nebula' | 'rings' | 'tunnel' | 'warp' | 'cybergrid' | 'vortex' | 'crystals';
  threejsSpeed?: number;
  threejsColor?: string;
  threejsBgColor?: string;
  threejsCameraMovement?: boolean;
  backgroundVideo?: string; // Data URL or Blob URL for video background
  renderMode: 'current' | 'playlist';
  textAlign: 'left' | 'center' | 'right';
  contentPosition: 'top' | 'center' | 'bottom';
  fontFamily: string;
  fontSizeScale: number;
  secondaryFontSizeScale?: number;
  autoSecondaryFontSize?: boolean;
  secondaryFontSizeRatio?: number;
  fontColor: string;
  textEffect: 'preset' | 'none' | 'glow' | 'shadow' | 'outline' | 'neon' | '3d' | 'vhs' | 'glass' | 'gradient' | 'fire' | 'emboss' | 'mirror' | 'retro' | 'cyberpunk' | 'hologram' | 'chrome' | 'neon-multi' | 'frozen' | 'gold' | 'comic' | 'glitch-text' | 'rainbow';
  textAnimation: 'none' | 'bounce' | 'pulse' | 'wave' | 'glitch' | 'shake' | 'typewriter' | 'wobble' | 'breathe' | 'rotate' | 'sway' | 'flicker' | 'jello' | 'heartbeat' | 'float' | 'swing' | 'rubberband' | 'flash' | 'tada' | 'spin';
  transitionEffect: 'none' | 'fade' | 'slide' | 'zoom' | 'blur' | 'float' | 'drop' | 'flip' | 'bounce' | 'spiral' | 'shatter' | 'elastic' | 'swing' | 'roll' | 'lightspeed' | 'rotate-in' | 'scale-rotate' | 'typewriter';
  lyricDisplayMode: 'all' | 'previous-next' | 'next-only' | 'active-only' | 'word-only' | 'static-all' | 'static-all-2col' | 'static-all-3col' | 'static-compact' | 'static-compact-comma' | 'static-compact-dot' | 'static-compact-clean';
  showSongPart?: boolean;
  bgVocalMode?: 'auto' | 'always-show' | 'always-hide';
  lyricVisibilityMode?: 'default' | 'auto';
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  lyricStyleTarget: 'active-only' | 'all';
  textDecoration: 'none' | 'underline' | 'line-through';
  showTitle: boolean;
  showArtist: boolean;
  showCover: boolean;
  showIntro: boolean;
  showLyrics: boolean;
  infoPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center' | 'left-middle' | 'center-middle' | 'right-middle';
  infoStyle?: 'classic' | 'modern' | 'box' | 'minimal' | 'modern_art' | 'circle_art';
  infoMarginScale?: number;
  infoSizeScale?: number;
  backgroundBlurStrength: number; // 0 = sharp, >0 = blur px (default 0 or 12)
  introMode: 'auto' | 'manual';
  introText: string;
  textCase: 'none' | 'upper' | 'lower' | 'title' | 'sentence' | 'invert';
  layerVisibility?: {
    visual: Record<number, boolean>;
    audio: Record<number, boolean>;
  };
  highlightEffect?: 'none' | 'karaoke' | 'scale' | 'color' | 'glow' | 'background' | 'karaoke-neon' | 'karaoke-scale' | 'karaoke-underline' | 'karaoke-bounce' | 'karaoke-fill' | 'karaoke-outline' | 'karaoke-shadow' | 'karaoke-gradient' | 'karaoke-wave' | 'karaoke-blue' | 'karaoke-purple' | 'karaoke-green' | 'karaoke-pink' | 'karaoke-cyan' | 'karaoke-pill' | 'karaoke-box' | 'karaoke-rounded' | 'karaoke-glow-blue' | 'karaoke-glow-pink' | 'karaoke-glass' | 'karaoke-neon-multi' | 'karaoke-soft-glow' | 'karaoke-3d' | 'karaoke-emboss' | 'karaoke-chrome' | 'karaoke-gold' | 'karaoke-fire' | 'karaoke-frozen' | 'karaoke-rainbow' | 'karaoke-mirror' | 'karaoke-vhs' | 'karaoke-retro' | 'karaoke-cyberpunk' | 'karaoke-hologram' | 'karaoke-comic' | 'karaoke-glitch-text' | 'karaoke-pulse' | 'karaoke-breathe' | 'karaoke-float' | 'karaoke-sway' | 'karaoke-flicker' | 'karaoke-shake' | 'karaoke-wobble' | 'karaoke-jello' | 'karaoke-rubberband' | 'karaoke-heartbeat' | 'karaoke-flash' | 'karaoke-tada' | 'karaoke-swing' | 'karaoke-rotate' | 'karaoke-spin' | 'karaoke-glitch' | 'karaoke-typewriter' | 'karaoke-fade' | 'karaoke-shatter' | 'karaoke-blur' | 'karaoke-slide' | 'karaoke-smooth' | 'karaoke-smooth-white' | 'karaoke-smooth-plus';
  highlightColor?: string;
  highlightBackground?: string;
  useCustomHighlightColors?: boolean;

  // Channel Info / Watermark
  showChannelInfo?: boolean;
  channelInfoImage?: string; // DataURL or Object URL
  channelInfoText?: string;
  channelInfoPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center' | 'left-middle' | 'center-middle' | 'right-middle';
  channelInfoStyle?: 'classic' | 'modern' | 'minimal' | 'logo' | 'box' | 'circle';
  channelInfoSizeScale?: number;
  channelInfoMarginScale?: number;
  channelInfoFontFamily?: string;
  channelInfoFontColor?: string;
  channelInfoFontWeight?: 'normal' | 'bold';
  channelInfoFontStyle?: 'normal' | 'italic';

  // Floating Notes / Media
  showFloatingNotes?: boolean;
  floatingNotesLayout?: 'text-only' | 'media-only' | 'media-left-text' | 'media-right-text' | 'media-top-text' | 'media-bottom-text';
  floatingNotesMedia?: string;
  floatingNotesMediaType?: 'image' | 'video';
  floatingNotesText?: string;
  floatingNotesPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center' | 'left-middle' | 'center-middle' | 'right-middle';
  floatingNotesShape?: 'none' | 'sharp' | 'rounded';
  floatingNotesFillColor?: string;
  floatingNotesOutlineColor?: string;
  floatingNotesOutlineSize?: number;
  floatingNotesOpacity?: number;
  floatingNotesMarginScale?: number;
  floatingNotesWidth?: number;
  floatingNotesHeight?: number;
  floatingNotesMediaSizeScale?: number;
  floatingNotesFontSizeScale?: number;
  floatingNotesFontFamily?: string;
  floatingNotesFontStyle?: 'normal' | 'italic';
  floatingNotesFontWeight?: 'normal' | 'bold';
  floatingNotesFontColor?: string;
  floatingNotesTextAlign?: 'left' | 'center' | 'right';
  floatingNotesVisibilityMode?: 'all' | 'follow-lyrics' | 'from-start' | 'from-end' | 'from-start-and-end' | 'specific';
  floatingNotesFromStartDuration?: number;
  floatingNotesFromEndDuration?: number;
  floatingNotesSpecificStart?: string;
  floatingNotesSpecificEnd?: string;

  // Song Info specific overrides
  infoFontFamily?: string;
  infoFontColor?: string;
  infoFontWeight?: 'normal' | 'bold';
  infoFontStyle?: 'normal' | 'italic';

  lyricLineHeight?: number;
  lyricLineSpacing?: number;
  marginTopScale?: number;
  marginBottomScale?: number;
  visualTransitionType?: 'none' | 'crossfade' | 'fade-to-black';
  visualTransitionDuration?: number; // Seconds (default 1.0)
  enableGradientOverlay?: boolean;
  useRealColorMedia?: boolean;

  // Audio Visualization (Web View Only)
  showVisualization?: boolean;
  visualizationType?: 'bars' | 'wave' | 'circular' | 'particles' | 'mirror-bars' | 'pulse-ring' | 'waveform' | 'spectrogram' | 'spectrum' | 'stereo-field';
  visualizationColorMode?: 'accent' | 'gradient' | 'custom' | 'rainbow';
  visualizationColor1?: string;
  visualizationColor2?: string;
  visualizationOpacity?: number; // 0.0 to 1.0
  visualizationPosition?: 'bottom' | 'top' | 'full' | 'center';
  visualizationSensitivity?: number; // 0.5 to 3.0
  visualizationBarCount?: number; // 16 to 128

  // Randomizer settings
  randomizeBackgroundSource?: boolean;
  randomizeBackgroundEffects?: boolean;
  randomizeAudioVisualizer?: boolean;
  randomizeLyricDisplayMode?: boolean;
  randomizeHighlightEffect?: boolean;
  randomizeVisibleElements?: boolean;
  randomizeIntroSettings?: boolean;
  randomizeTypographyStyle?: boolean;
  randomizeTextEffect?: boolean;
  randomizeTextAnimation?: boolean;
  randomizeTransitionEffect?: boolean;
  randomizeVisualTransition?: boolean;
  randomizeChannelInfo?: boolean;
  randomizeFloatingNotes?: boolean;
  randomizeSongInfoDesign?: boolean;

  // Render Time Range (A - B)
  renderRangeEnabled?: boolean;
  renderRangeStart?: number; // Start time (Point A) in seconds
  renderRangeEnd?: number;   // End time (Point B) in seconds (undefined = full track duration)

  // Auto Timestamp Prediction (Acoustic Forced Alignment for Unsynced Lyrics / Subtitles)
  autoPredictTimestamps?: boolean;
  timestampPredictScope?: 'unsynced-only' | 'unsynced-and-words' | 'force-all';
  timestampPredictProfile?: 'auto' | 'music' | 'speech';
  timestampPredictGranularity?: 'word' | 'line';
  timestampPredictSensitivity?: number; // 0.1 to 1.0 (default 0.5)
  timestampPredictLeadOffset?: number;  // -1.0 to +1.0 sec (default -0.05)
  timestampPredictRespectStructure?: boolean;

  // Custom Censor Audio override for video export (configured in TranscriptionSettingsModal -> Audio Censor tab)
  useCustomCensorAudio?: boolean;
  // Also reflect Audio Censor manual word-block selections/exclusions in contextual visual presets
  includeAudioCensorManualWords?: boolean;
  audioCensorManualIncludeIds?: string[];
  audioCensorManualExcludeIds?: string[];

  // Special Visual Presets (modular layout/style presets in specialPresets/)
  specialPresets?: SpecialPresetsConfig;
}

// Render Engine: MediaRecorder (realtime) vs FFmpeg (frame-by-frame)
export type RenderEngine = 'mediarecorder' | 'ffmpeg' | 'webcodecs';

// FFmpeg-specific codec options
export type FFmpegCodec = 'h264' | 'h265';