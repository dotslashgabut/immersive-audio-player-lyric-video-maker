import type React from 'react';
import type { AudioMetadata, LyricLine, RenderConfig } from '../types';

/**
 * Union of all registered Special Visual Preset IDs.
 * When adding a new special visual preset in `specialPresets/`, add its ID here
 * and register its `SpecialPresetDefinition` in `specialPresets/index.ts`.
 */
export type SpecialPresetId =
  | 'special_classic_card'
  | 'special_full_lyrics'
  | 'special_bubble_game'
  | 'special_kinetik'
  | 'special_verse_motion'
  | 'special_tetris_text'
  | 'special_verso'
  | 'special_lyric_poster'
  | 'special_mochi_lyrics'
  | 'special_kinetic_stage'
  | 'special_vector_stage'
  | 'special_slop_sans'
  | 'special_sopan_sans'
  | 'special_sawit_sans'
  | 'special_kasar_sans'
  | 'special_custom_context';

export type SpecialThemeId = 'amber' | 'midnight' | 'mono' | 'sunset' | 'neon' | 'custom';

export type SpecialFontPreset = 'space' | 'inter' | 'mono' | 'serif' | 'app';

export type SpecialBackdropMode = 'theme' | 'app_background';

export interface SpecialCommonConfig {
  themeId: SpecialThemeId;
  customAccent: string;
  customBg: string;
  bgBlur: number; // 0..100
  backdropMode: SpecialBackdropMode;
  fontPreset: SpecialFontPreset;
  videoCover: boolean;
}

export interface ClassicCardSpecialConfig {
  coverStyle: 'card' | 'full';
  showLyrics: boolean;
  wordHighlight: boolean;
  showInfoLine: boolean;
  showTimeLabel: boolean;
}

export interface FullLyricsSpecialConfig {
  edgeBlur: boolean;
  wordHighlight: boolean;
  songPartLabels: boolean;
  showTopHud: boolean;
  showBottomWaveform: boolean;
}

export interface BubbleGameCustomIcon {
  name: string;
  dataUrl: string;
}

export interface BubbleGameSpecialConfig {
  unit: 'word' | 'line';
  direction: 'rtl' | 'ltr' | 'ttb' | 'btt';
  iconSource: 'emoji' | 'image';
  emojis: string;
  customIcons: BubbleGameCustomIcon[];
  showHud: boolean;
}

export type KinetikStageTheme = 'obsidian' | 'paper' | 'shared';
export type KinetikLayoutMode = 'asymmetric' | 'stack' | 'horizon' | 'diagonal';
export type KinetikMotionPreset = 'all' | 'mask' | 'spring' | 'drift' | 'slot' | 'cascade';
export type KinetikFontMode = 'mix' | 'display' | 'serif' | 'mono' | 'shared';
export type KinetikAccentPalette = 'mix' | 'vermilion' | 'chartreuse' | 'bone' | 'shared';

export interface KinetikSpecialConfig {
  stageTheme: KinetikStageTheme;
  layout: KinetikLayoutMode;
  motionPreset: KinetikMotionPreset;
  chaos: number; // 0..100
  speed: number; // 0.5..1.8
  fontMode: KinetikFontMode;
  palette: KinetikAccentPalette;
  ghost: boolean;
  canvasFx: boolean;
  filmGrain: boolean;
  showNextCue: boolean;
  showHud: boolean;
  coverBackdrop: boolean;
  seed: number;
}

export type VerseMotionStageTheme = 'dark' | 'slate' | 'light' | 'shared';
export type VerseMotionAnimMode =
  | 'random'
  | 'rise'
  | 'pop'
  | 'blur'
  | 'slide'
  | 'spin'
  | 'float'
  | 'stretch'
  | 'glitch';
export type VerseMotionTypeMode = 'mix' | 'sans' | 'serif' | 'shared';
export type VerseMotionPalette = 'mix' | 'lime' | 'lavender' | 'cyan' | 'white' | 'shared';

export interface VerseMotionSpecialConfig {
  stageTheme: VerseMotionStageTheme;
  animMode: VerseMotionAnimMode;
  chaos: number; // 0..100
  wordDuration: number; // 0.25..1.8
  typeMode: VerseMotionTypeMode;
  palette: VerseMotionPalette;
  glow: boolean;
  bars: boolean;
  randomFont: boolean;
  showGrid: boolean;
  showContext: boolean;
  showEyebrow: boolean;
  showWordCounter: boolean;
  showHud: boolean;
  coverBackdrop: boolean;
  seed: number;
}

export type TetrisTextPalette = 'nes' | 'gameboy' | 'synth' | 'crt_green' | 'shared';
export type TetrisTextClearMode = 'tetris' | 'pair' | 'each' | 'pile';
export type TetrisTextGravity = 'stepped' | 'smooth';
export type TetrisTextGlyphStyle = 'arcade' | 'hollow' | 'echo';
export type TetrisTextFontMode = 'vt323' | 'pixel' | 'mono' | 'shared';

export interface TetrisTextSpecialConfig {
  palette: TetrisTextPalette;
  clearMode: TetrisTextClearMode;
  gravity: TetrisTextGravity;
  glyphStyle: TetrisTextGlyphStyle;
  fontMode: TetrisTextFontMode;
  dropTime: number; // 0.35..1.6s lead fall time
  showGhost: boolean;
  allowRotation: boolean;
  scanlines: boolean;
  glow: boolean;
  showGrid: boolean;
  showHud: boolean;
  screenShake: boolean;
  seed: number;
}

export type VersoStageTheme = 'dark' | 'light' | 'shared';
export type VersoLayoutMode = 'auto' | 'poster' | 'split' | 'cascade' | 'architectural';
export type VersoCanvasMode = 'threads' | 'compass' | 'curtain' | 'pulse';
export type VersoAccentId = 'bone' | 'vermilion' | 'brass' | 'sage' | 'shared';

export interface VersoSpecialConfig {
  stageTheme: VersoStageTheme;
  layoutMode: VersoLayoutMode;
  canvasMode: VersoCanvasMode;
  accentId: VersoAccentId;
  randomStyles: boolean;
  randomAnims: boolean;
  vizOn: boolean;
  filmGrain: boolean;
  showLineMeta: boolean;
  showBgVocals: boolean;
  showHud: boolean;
  coverBackdrop: boolean;
  motionSpeed: number; // 0.5..2.0
  reactivity: number; // 0..2.0
  seed: number;
}

export type LyricPosterMotion = 'random' | 'rise' | 'slam' | 'wipe' | 'flip' | 'focus' | 'slide';
export type LyricPosterPalette = 'auto' | 'cobalt' | 'plum' | 'paper' | 'pine' | 'tomato' | 'shared';

export interface LyricPosterSpecialConfig {
  motion: LyricPosterMotion;
  palette: LyricPosterPalette;
  showBars: boolean;
  showHud: boolean;
  bassPulse: boolean;
  allowOutline: boolean;
  coverBackdrop: boolean;
  reactivity: number; // 0..2.0
  seed: number;
}

export type MochiStageTheme = 'light' | 'dark' | 'shared';

export interface MochiLyricsSpecialConfig {
  stageTheme: MochiStageTheme;
  showMochi: boolean;
  showBars: boolean;
  showHud: boolean;
  mixedStyles: boolean;
  wordSyncHop: boolean;
  bounceIntensity: number; // 0..2.0
  coverBackdrop: boolean;
  seed: number;
}

export type KineticStageTheme = 'dark' | 'light' | 'shared';
export type KineticStageVizMode = 'bars' | 'grid' | 'rings' | 'wave' | 'off';
export type KineticStageAccent = 'lime' | 'white' | 'ember' | 'cyan' | 'shared';

export interface KineticStageSpecialConfig {
  stageTheme: KineticStageTheme;
  vizMode: KineticStageVizMode;
  accentId: KineticStageAccent;
  randomStyles: boolean;
  randomAnims: boolean;
  styleIndex: number; // 0..7 when randomStyles is false
  animIndex: number; // 0..5 when randomAnims is false
  intensity: number; // 0..2.2
  wordSpeed: number; // 0.5..2.0
  showBgVocals: boolean;
  filmGrain: boolean;
  vignette: boolean;
  showHud: boolean;
  coverBackdrop: boolean;
  seed: number;
}

export type VectorStageTheme = 'dark' | 'light' | 'shared';
export type VectorStageScene = 'auto' | 'slit' | 'spring' | 'ribbon' | 'poster' | 'elastic' | 'orbital' | 'glyphs';
export type VectorStageBackdrop = 'guides' | 'contour' | 'slices' | 'echo' | 'off';
export type VectorStageAccent = 'lime' | 'orange' | 'paper' | 'amber' | 'shared';

export interface VectorStageSpecialConfig {
  stageTheme: VectorStageTheme;
  sceneMode: VectorStageScene;
  backdropMode: VectorStageBackdrop;
  accentId: VectorStageAccent;
  fontMixer: boolean;
  stiffness: number; // 0.4..2.2
  reactivity: number; // 0..2.4
  speed: number; // 0.5..2.0
  showBgVocals: boolean;
  filmGrain: boolean;
  showHud: boolean;
  coverBackdrop: boolean;
  seed: number;
}

export type ContextSansStageTheme = 'light' | 'dark' | 'shared';
export type ContextSansAnimation = 'none' | 'fade' | 'slide' | 'typewriter' | 'word';
export type ContextSansMarkStyle =
  | 'none'
  | 'underline'
  | 'highlight'
  | 'censor'
  | 'strikethrough'
  | 'cross'
  | 'emoji'
  | 'image';
export type ContextSansUnderlineEffect = 'instant' | 'draw' | 'pulse';
export type ContextSansOriginalLabel = 'typed' | 'original' | 'custom' | 'none';

export interface ContextSansBaseConfig {
  stageTheme: ContextSansStageTheme;
  underlineColor: string;
  useCustomUnderlineColor: boolean;
  markStyle: ContextSansMarkStyle;
  markEmojis: string;
  markImage?: string;
  animationMode: ContextSansAnimation;
  underlineEffect: ContextSansUnderlineEffect;
  typewriterSpeed: number; // 0.5..2.0
  typewriterCursor: boolean;
  showOriginalText: boolean;
  showRawInHero: boolean;
  originalLabel: ContextSansOriginalLabel;
  customOriginalLabel: string;
  highlightOriginalWords: boolean;
  onlyWhenChanged: boolean;
  fixedFontSize: boolean;
  heroScale: number; // 0.6..1.6
  originalScale: number; // 0.6..1.6
  showHeader: boolean;
  showStatusBar: boolean;
  showProgressLine: boolean;
  showNeighborLines: boolean;
}

export type SlopSansSpecialConfig = ContextSansBaseConfig;

export type SawitSansSpecialConfig = ContextSansBaseConfig;

export type KasarSansMode = 'default' | 'stealth' | 'chaos' | 'puns' | 'flame';

export interface KasarSansSpecialConfig extends ContextSansBaseConfig {
  kasarMode: KasarSansMode;
  strikethroughOriginal: boolean;
}

export interface SopanSansSpecialConfig extends ContextSansBaseConfig {
  strikethroughOriginal: boolean;
}

export type CustomContextFontChoice = 'inter' | 'space' | 'serif' | 'mono' | 'custom';
export type CustomContextMatchMode = 'word' | 'character';

export interface CustomContextSpecialConfig extends ContextSansBaseConfig {
  matchMode: CustomContextMatchMode;
  wordlist: string;
  wordPairs: string;
  charList: string;
  charPairs: string;
  whitelist: string;
  contextTriggers: string;
  caseSensitive: boolean;
  wholeWordOnly: boolean;
  strikethroughOriginal: boolean;
  customTitle: string;
  fontChoice: CustomContextFontChoice;
}

export interface SpecialPresetsConfig {
  common: SpecialCommonConfig;
  classicCard: ClassicCardSpecialConfig;
  fullLyrics: FullLyricsSpecialConfig;
  bubbleGame: BubbleGameSpecialConfig;
  kinetik: KinetikSpecialConfig;
  verseMotion: VerseMotionSpecialConfig;
  tetrisText: TetrisTextSpecialConfig;
  verso: VersoSpecialConfig;
  lyricPoster: LyricPosterSpecialConfig;
  mochiLyrics: MochiLyricsSpecialConfig;
  kineticStage: KineticStageSpecialConfig;
  vectorStage: VectorStageSpecialConfig;
  slopSans: SlopSansSpecialConfig;
  sopanSans: SopanSansSpecialConfig;
  sawitSans: SawitSansSpecialConfig;
  kasarSans: KasarSansSpecialConfig;
  customContext: CustomContextSpecialConfig;
  [customPresetKey: string]: unknown;
}

export const DEFAULT_BUBBLE_GAME_EMOJIS = '🐱 🐰 🐻 🐼 🦊 🐸 🍓 🍭 ⭐ 🌈 🎵 🦄';

export const DEFAULT_SPECIAL_COMMON_CONFIG: SpecialCommonConfig = {
  themeId: 'amber',
  customAccent: '#E8A33D',
  customBg: '#14121A',
  bgBlur: 50,
  backdropMode: 'theme',
  fontPreset: 'space',
  videoCover: true,
};

export const DEFAULT_CLASSIC_CARD_CONFIG: ClassicCardSpecialConfig = {
  coverStyle: 'card',
  showLyrics: true,
  wordHighlight: true,
  showInfoLine: true,
  showTimeLabel: true,
};

export const DEFAULT_FULL_LYRICS_CONFIG: FullLyricsSpecialConfig = {
  edgeBlur: true,
  wordHighlight: true,
  songPartLabels: true,
  showTopHud: true,
  showBottomWaveform: true,
};

export const DEFAULT_BUBBLE_GAME_CONFIG: BubbleGameSpecialConfig = {
  unit: 'word',
  direction: 'rtl',
  iconSource: 'emoji',
  emojis: DEFAULT_BUBBLE_GAME_EMOJIS,
  customIcons: [],
  showHud: true,
};

export const DEFAULT_KINETIK_CONFIG: KinetikSpecialConfig = {
  stageTheme: 'obsidian',
  layout: 'asymmetric',
  motionPreset: 'all',
  chaos: 78,
  speed: 1.0,
  fontMode: 'mix',
  palette: 'mix',
  ghost: true,
  canvasFx: true,
  filmGrain: true,
  showNextCue: true,
  showHud: true,
  coverBackdrop: false,
  seed: 1,
};

export const DEFAULT_VERSE_MOTION_CONFIG: VerseMotionSpecialConfig = {
  stageTheme: 'dark',
  animMode: 'random',
  chaos: 72,
  wordDuration: 0.62,
  typeMode: 'mix',
  palette: 'mix',
  glow: true,
  bars: true,
  randomFont: true,
  showGrid: true,
  showContext: true,
  showEyebrow: true,
  showWordCounter: true,
  showHud: true,
  coverBackdrop: false,
  seed: 1,
};

export const DEFAULT_TETRIS_TEXT_CONFIG: TetrisTextSpecialConfig = {
  palette: 'nes',
  clearMode: 'tetris',
  gravity: 'stepped',
  glyphStyle: 'arcade',
  fontMode: 'vt323',
  dropTime: 0.75,
  showGhost: true,
  allowRotation: true,
  scanlines: true,
  glow: true,
  showGrid: true,
  showHud: true,
  screenShake: true,
  seed: 1,
};

export const DEFAULT_VERSO_CONFIG: VersoSpecialConfig = {
  stageTheme: 'dark',
  layoutMode: 'auto',
  canvasMode: 'threads',
  accentId: 'bone',
  randomStyles: true,
  randomAnims: true,
  vizOn: true,
  filmGrain: true,
  showLineMeta: true,
  showBgVocals: true,
  showHud: true,
  coverBackdrop: false,
  motionSpeed: 1.0,
  reactivity: 1.0,
  seed: 1,
};

export const DEFAULT_LYRIC_POSTER_CONFIG: LyricPosterSpecialConfig = {
  motion: 'random',
  palette: 'auto',
  showBars: true,
  showHud: false,
  bassPulse: true,
  allowOutline: true,
  coverBackdrop: false,
  reactivity: 1.0,
  seed: 7,
};

export const DEFAULT_MOCHI_LYRICS_CONFIG: MochiLyricsSpecialConfig = {
  stageTheme: 'light',
  showMochi: true,
  showBars: true,
  showHud: true,
  mixedStyles: true,
  wordSyncHop: true,
  bounceIntensity: 1.0,
  coverBackdrop: false,
  seed: 1,
};

export const DEFAULT_KINETIC_STAGE_CONFIG: KineticStageSpecialConfig = {
  stageTheme: 'dark',
  vizMode: 'bars',
  accentId: 'lime',
  randomStyles: true,
  randomAnims: true,
  styleIndex: 0,
  animIndex: 0,
  intensity: 1.0,
  wordSpeed: 1.0,
  showBgVocals: true,
  filmGrain: true,
  vignette: true,
  showHud: true,
  coverBackdrop: false,
  seed: 1,
};

export const DEFAULT_VECTOR_STAGE_CONFIG: VectorStageSpecialConfig = {
  stageTheme: 'dark',
  sceneMode: 'auto',
  backdropMode: 'guides',
  accentId: 'lime',
  fontMixer: true,
  stiffness: 1.0,
  reactivity: 1.0,
  speed: 1.0,
  showBgVocals: true,
  filmGrain: true,
  showHud: true,
  coverBackdrop: false,
  seed: 1,
};

export const DEFAULT_CONTEXT_MARK_EMOJIS = '🤬 🔥 💀 🚫';

export const DEFAULT_SLOP_SANS_CONFIG: SlopSansSpecialConfig = {
  stageTheme: 'light',
  underlineColor: '#fa2b40',
  useCustomUnderlineColor: false,
  markStyle: 'underline',
  markEmojis: DEFAULT_CONTEXT_MARK_EMOJIS,
  markImage: undefined,
  animationMode: 'typewriter',
  underlineEffect: 'draw',
  typewriterSpeed: 1.0,
  typewriterCursor: true,
  showOriginalText: true,
  showRawInHero: false,
  originalLabel: 'original',
  customOriginalLabel: '',
  highlightOriginalWords: true,
  onlyWhenChanged: false,
  fixedFontSize: false,
  heroScale: 1.0,
  originalScale: 1.0,
  showHeader: true,
  showStatusBar: true,
  showProgressLine: true,
  showNeighborLines: false,
};

export const DEFAULT_SOPAN_SANS_CONFIG: SopanSansSpecialConfig = {
  stageTheme: 'light',
  underlineColor: '#c9323a',
  useCustomUnderlineColor: false,
  markStyle: 'underline',
  markEmojis: DEFAULT_CONTEXT_MARK_EMOJIS,
  markImage: undefined,
  animationMode: 'typewriter',
  underlineEffect: 'draw',
  typewriterSpeed: 1.0,
  typewriterCursor: true,
  showOriginalText: true,
  showRawInHero: false,
  originalLabel: 'typed',
  customOriginalLabel: '',
  highlightOriginalWords: true,
  strikethroughOriginal: false,
  onlyWhenChanged: false,
  fixedFontSize: false,
  heroScale: 1.0,
  originalScale: 1.0,
  showHeader: true,
  showStatusBar: true,
  showProgressLine: true,
  showNeighborLines: false,
};

export const DEFAULT_SAWIT_SANS_CONFIG: SawitSansSpecialConfig = {
  stageTheme: 'light',
  underlineColor: '#e61a1a',
  useCustomUnderlineColor: false,
  markStyle: 'underline',
  markEmojis: DEFAULT_CONTEXT_MARK_EMOJIS,
  markImage: undefined,
  animationMode: 'typewriter',
  underlineEffect: 'draw',
  typewriterSpeed: 1.0,
  typewriterCursor: true,
  showOriginalText: true,
  showRawInHero: false,
  originalLabel: 'original',
  customOriginalLabel: '',
  highlightOriginalWords: true,
  onlyWhenChanged: false,
  fixedFontSize: false,
  heroScale: 1.0,
  originalScale: 1.0,
  showHeader: true,
  showStatusBar: true,
  showProgressLine: true,
  showNeighborLines: false,
};

export const DEFAULT_KASAR_SANS_CONFIG: KasarSansSpecialConfig = {
  stageTheme: 'light',
  underlineColor: '#d11a42',
  useCustomUnderlineColor: false,
  markStyle: 'underline',
  markEmojis: DEFAULT_CONTEXT_MARK_EMOJIS,
  markImage: undefined,
  animationMode: 'typewriter',
  underlineEffect: 'draw',
  typewriterSpeed: 1.0,
  typewriterCursor: true,
  showOriginalText: true,
  showRawInHero: false,
  originalLabel: 'typed',
  customOriginalLabel: '',
  highlightOriginalWords: true,
  strikethroughOriginal: false,
  kasarMode: 'default',
  onlyWhenChanged: false,
  fixedFontSize: false,
  heroScale: 1.0,
  originalScale: 1.0,
  showHeader: true,
  showStatusBar: true,
  showProgressLine: true,
  showNeighborLines: false,
};

export const DEFAULT_CUSTOM_CONTEXT_CONFIG: CustomContextSpecialConfig = {
  stageTheme: 'light',
  underlineColor: '#8b5cf6',
  useCustomUnderlineColor: false,
  markStyle: 'underline',
  markEmojis: DEFAULT_CONTEXT_MARK_EMOJIS,
  markImage: undefined,
  animationMode: 'typewriter',
  underlineEffect: 'draw',
  typewriterSpeed: 1.0,
  typewriterCursor: true,
  showOriginalText: true,
  showRawInHero: false,
  originalLabel: 'original',
  customOriginalLabel: '',
  highlightOriginalWords: true,
  strikethroughOriginal: false,
  onlyWhenChanged: false,
  fixedFontSize: false,
  heroScale: 1.0,
  originalScale: 1.0,
  showHeader: true,
  showStatusBar: true,
  showProgressLine: true,
  showNeighborLines: false,
  matchMode: 'word',
  wordlist: 'love, dream, night, heart',
  wordPairs: 'bad => good\nsad => happy',
  charList: 'a, e, i, o, u',
  charPairs: 'a => 4\ne => 3\ni => 1\no => 0',
  whitelist: '',
  contextTriggers: '',
  caseSensitive: false,
  wholeWordOnly: true,
  customTitle: 'Custom Context',
  fontChoice: 'inter',
};

export function createDefaultSpecialPresetsConfig(): SpecialPresetsConfig {
  return {
    common: { ...DEFAULT_SPECIAL_COMMON_CONFIG },
    classicCard: { ...DEFAULT_CLASSIC_CARD_CONFIG },
    fullLyrics: { ...DEFAULT_FULL_LYRICS_CONFIG },
    bubbleGame: { ...DEFAULT_BUBBLE_GAME_CONFIG, customIcons: [] },
    kinetik: { ...DEFAULT_KINETIK_CONFIG },
    verseMotion: { ...DEFAULT_VERSE_MOTION_CONFIG },
    tetrisText: { ...DEFAULT_TETRIS_TEXT_CONFIG },
    verso: { ...DEFAULT_VERSO_CONFIG },
    lyricPoster: { ...DEFAULT_LYRIC_POSTER_CONFIG },
    mochiLyrics: { ...DEFAULT_MOCHI_LYRICS_CONFIG },
    kineticStage: { ...DEFAULT_KINETIC_STAGE_CONFIG },
    vectorStage: { ...DEFAULT_VECTOR_STAGE_CONFIG },
    slopSans: { ...DEFAULT_SLOP_SANS_CONFIG },
    sopanSans: { ...DEFAULT_SOPAN_SANS_CONFIG },
    sawitSans: { ...DEFAULT_SAWIT_SANS_CONFIG },
    kasarSans: { ...DEFAULT_KASAR_SANS_CONFIG },
    customContext: { ...DEFAULT_CUSTOM_CONTEXT_CONFIG },
  };
}

export interface SpecialAudioRenderData {
  staticPeaks?: Float32Array | null;
  liveBars?: Float32Array | null;
  audioInfoLine?: string;
}

export interface SpecialPresetRenderContext {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  duration: number;
  lyrics: LyricLine[];
  metadata: AudioMetadata;
  renderConfig: RenderConfig;
  customFontName: string | null;
  coverImg: CanvasImageSource | null;
  coverImgWidth: number;
  coverImgHeight: number;
  coverCacheKey: string;
  coverVideo: HTMLVideoElement | null;
  staticPeaks: Float32Array | null;
  liveBars: Float32Array | null;
  audioInfoLine: string;
  hasCustomBackdropDrawn?: boolean;
}

export interface SpecialPresetSettingsProps {
  config: RenderConfig;
  setConfig: (config: RenderConfig) => void;
  aspectRatio: string;
  renderFps: number;
  setRenderFps: (fps: number) => void;
  customFontName: string | null;
  onFontUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearCustomFont: () => void;
  hasVideoTrack?: boolean;
  onSyncFromAudioCensor?: () => void;
  onSyncToAudioCensor?: () => void;
}

export interface SpecialPresetDefinition {
  id: SpecialPresetId;
  label: string;
  shortLabel: string;
  description: string;
  recommendedFps?: number;
  bitrateMultiplier?: number;
  defaultConfigPatch?: Partial<RenderConfig>;
  renderFrame: (rc: SpecialPresetRenderContext) => void;
  SettingsPanel: React.FC<SpecialPresetSettingsProps>;
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => Record<string, any>;
  preloadAssets?: (config: RenderConfig) => Promise<void>;
}
