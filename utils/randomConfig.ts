import { RenderConfig, VideoPreset } from '../types';
import {
    textEffectGroups,
    textAnimationGroups,
    transitionGroups,
    highlightEffectGroups,
    deriveHighlightColors,
    lyricDisplayGroups,
    textCaseOptions,
    infoStyleGroups,
    channelInfoStyleGroups,
    fullFontGroups,
} from '../components/RenderSettings';
import { fontGroups, extractPrimaryFontName, singleWeightFonts } from './fonts';
import {
    analyzeAestheticScore,
    AestheticAnalysis,
    hslToHex,
} from './aestheticScore';

export type RandomizeQualityMode = 'aesthetic' | 'balanced' | 'chaos';

export interface RandomizeOptions {
    mode?: RandomizeQualityMode;
    preset?: VideoPreset;
    /** Optional minimum target score (used when rerolling to beat current score) */
    targetMinScore?: number;
    /** Override number of candidates evaluated in tournament */
    candidateCount?: number;
}

export interface RandomizedConfigResult {
    config: RenderConfig;
    analysis: AestheticAnalysis;
    candidatesEvaluated: number;
}

const RANDOMIZE_FLAG_KEYS: (keyof RenderConfig)[] = [
    'randomizeBackgroundSource',
    'randomizeBackgroundEffects',
    'randomizeAudioVisualizer',
    'randomizeLyricDisplayMode',
    'randomizeHighlightEffect',
    'randomizeVisibleElements',
    'randomizeIntroSettings',
    'randomizeTypographyStyle',
    'randomizeTextEffect',
    'randomizeTextAnimation',
    'randomizeTransitionEffect',
    'randomizeVisualTransition',
    'randomizeChannelInfo',
    'randomizeFloatingNotes',
    'randomizeSongInfoDesign',
];

export function hasAnyRandomizeToggleEnabled(config: RenderConfig): boolean {
    return RANDOMIZE_FLAG_KEYS.some((key) => config[key] !== false);
}

const SCRIPT_FONT_NAMES = new Set([
    'Dancing Script', 'Pacifico', 'Great Vibes', 'Satisfy', 'Shadows Into Light',
    'Caveat', 'Indie Flower', 'Kalam', 'Sacramento',
]);

interface HarmoniousPalette {
    bgPrimary: string;
    bgSecondary: string;
    bgDeep: string;
    gradientCss: string;
    lyricText: string;
    accentPrimary: string;
    accentSecondary: string;
    metaText: string;
    cardFill: string;
    cardBorder: string;
}

function generateHarmoniousPalette(pick: <T>(arr: T[]) => T, randFloat: (min: number, max: number) => number): HarmoniousPalette {
    const baseHue = Math.floor(Math.random() * 360);
    const scheme = pick(['analogous', 'complementary', 'split-complementary', 'monochrome-accent', 'triadic'] as const);

    let accentHue = baseHue;
    let secondHue = (baseHue + 32) % 360;

    switch (scheme) {
        case 'analogous':
            accentHue = (baseHue + pick([24, 36, -28, -40]) + 360) % 360;
            secondHue = (baseHue + pick([18, -22]) + 360) % 360;
            break;
        case 'complementary':
            accentHue = (baseHue + 180 + Math.floor(randFloat(-12, 12))) % 360;
            secondHue = (baseHue + 28) % 360;
            break;
        case 'split-complementary':
            accentHue = (baseHue + pick([150, 210])) % 360;
            secondHue = (baseHue + 35) % 360;
            break;
        case 'triadic':
            accentHue = (baseHue + 120) % 360;
            secondHue = (baseHue + 240) % 360;
            break;
        case 'monochrome-accent':
            accentHue = baseHue;
            secondHue = (baseHue + 15) % 360;
            break;
    }

    const bgPrimary = hslToHex(baseHue, randFloat(0.45, 0.78), randFloat(0.14, 0.26));
    const bgSecondary = hslToHex(secondHue, randFloat(0.40, 0.72), randFloat(0.09, 0.18));
    const bgDeep = hslToHex(baseHue, randFloat(0.25, 0.50), randFloat(0.03, 0.08));

    const directions = [
        'to bottom right',
        'to bottom',
        'to top right',
        'to bottom left',
        '135deg',
        '160deg',
    ];
    const gradientCss = `linear-gradient(${pick(directions)}, ${bgPrimary}, ${bgSecondary}, ${bgDeep})`;

    // Crisp near-white or subtle pastel-tinted lyric text for 7:1+ AAA contrast
    const usePureWhite = Math.random() > 0.35;
    const lyricText = usePureWhite
        ? '#ffffff'
        : hslToHex(baseHue, randFloat(0.08, 0.24), randFloat(0.92, 0.97));

    // Vibrant, readable highlight color (l >= 0.60 also ensures black text on pill/box shapes has >4.5:1 contrast!)
    const accentPrimary = hslToHex(accentHue, randFloat(0.78, 0.96), randFloat(0.60, 0.72));
    const accentSecondary = hslToHex(secondHue, randFloat(0.68, 0.90), randFloat(0.56, 0.68));
    const metaText = hslToHex(baseHue, randFloat(0.05, 0.18), randFloat(0.88, 0.96));
    const cardFill = hslToHex(baseHue, randFloat(0.25, 0.45), randFloat(0.06, 0.12));
    const cardBorder = hslToHex(accentHue, randFloat(0.40, 0.70), randFloat(0.55, 0.75));

    return {
        bgPrimary,
        bgSecondary,
        bgDeep,
        gradientCss,
        lyricText,
        accentPrimary,
        accentSecondary,
        metaText,
        cardFill,
        cardBorder,
    };
}

function generateWildCandidate(config: RenderConfig): RenderConfig {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const allValues = (groups: { options: { value: string }[] }[]): string[] =>
        groups.flatMap(g => g.options.map(o => o.value));
    const randFloat = (min: number, max: number, decimals = 2) =>
        Number((min + Math.random() * (max - min)).toFixed(decimals));
    const randColor = () => '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    const directions = ['to right', 'to left', 'to bottom', 'to top', 'to bottom right', 'to bottom left', 'to top right', 'to top left'];
    const randGradient = () => `linear-gradient(${pick(directions)}, ${randColor()}, ${randColor()}, ${randColor()})`;

    const textEffects = allValues(textEffectGroups).filter(v => v !== 'preset');
    const textAnimations = allValues(textAnimationGroups);
    const transitions = allValues(transitionGroups);
    const highlights = allValues(highlightEffectGroups);
    const bgSources = ['custom', 'color', 'gradient', 'smart-gradient'];
    const displayModes = allValues(lyricDisplayGroups).filter(v => !v.startsWith('static-'));
    const infoStyles = allValues(infoStyleGroups);
    const channelStyles = allValues(channelInfoStyleGroups);
    const textCases: string[] = [...textCaseOptions];
    const positions: NonNullable<RenderConfig['infoPosition']>[] = [
        'top-left', 'top-right', 'bottom-left', 'bottom-right',
        'top-center', 'bottom-center', 'left-middle', 'center-middle', 'right-middle',
    ];
    const contentPositions: ('top' | 'center' | 'bottom')[] = ['top', 'center', 'bottom'];
    const textAligns: ('left' | 'center' | 'right')[] = ['left', 'center', 'right'];
    const vizTypes = ['bars', 'wave', 'circular', 'particles', 'pulse-ring', 'waveform', 'spectrogram', 'spectrum', 'stereo-field'];
    const vizColorModes = ['accent', 'gradient', 'custom', 'rainbow'];
    const vizPositions = ['bottom', 'top', 'full', 'center'];

    const fontValues = fullFontGroups.flatMap(g => g.options.map(o => o.value));

    const randomHighlight = pick(highlights);
    const derivedColors = deriveHighlightColors(randomHighlight);
    const highlightColor = derivedColors?.color ?? randColor();
    const highlightBg = derivedColors?.bg ?? randColor();

    const randomBgSource = pick(bgSources);
    const randomBool = () => Math.random() > 0.5;

    const randomConfig: RenderConfig = { ...config };

    if (config.randomizeBackgroundSource !== false) {
        randomConfig.backgroundSource = randomBgSource as RenderConfig['backgroundSource'];
        randomConfig.backgroundColor = randColor();
        randomConfig.backgroundGradient = randGradient();
    }
    if (config.randomizeBackgroundEffects !== false) {
        randomConfig.backgroundBlurStrength = Math.random() > 0.6 ? Math.floor(Math.random() * 25) : 0;
        randomConfig.enableGradientOverlay = randomBool();
    }
    if (config.randomizeTypographyStyle !== false) {
        randomConfig.fontFamily = pick(fontValues);
        randomConfig.fontSizeScale = randFloat(0.6, 2.0);
        if (config.autoSecondaryFontSize) {
            const ratio = config.secondaryFontSizeRatio ?? ((config.secondaryFontSizeScale ?? 1.0) / (config.fontSizeScale || 1.0));
            randomConfig.secondaryFontSizeScale = Math.min(3.0, Math.max(0.1, Math.round(randomConfig.fontSizeScale * ratio * 10) / 10));
            randomConfig.secondaryFontSizeRatio = ratio;
        } else {
            randomConfig.secondaryFontSizeScale = randFloat(0.6, 1.8);
        }
        randomConfig.fontColor = randColor();
        randomConfig.fontWeight = pick(['normal', 'bold']) as 'normal' | 'bold';
        randomConfig.fontStyle = pick(['normal', 'italic']) as 'normal' | 'italic';
        randomConfig.textDecoration = pick(['none', 'none', 'none', 'underline', 'line-through']) as 'none' | 'underline' | 'line-through';
        randomConfig.textCase = pick(textCases) as RenderConfig['textCase'];
        randomConfig.lyricLineHeight = randFloat(1.0, 2.0);
        randomConfig.lyricLineSpacing = randFloat(0.5, 2.0);
        randomConfig.lyricStyleTarget = pick(['active-only', 'all']) as 'active-only' | 'all';
        randomConfig.textAlign = pick(textAligns);
        randomConfig.contentPosition = pick(contentPositions);
        randomConfig.marginTopScale = randFloat(0.5, 2.5);
        randomConfig.marginBottomScale = randFloat(0.5, 2.5);
    }
    if (config.randomizeLyricDisplayMode !== false) {
        randomConfig.lyricDisplayMode = pick(displayModes) as RenderConfig['lyricDisplayMode'];
    }
    if (config.randomizeTextEffect !== false) {
        randomConfig.textEffect = pick(textEffects) as RenderConfig['textEffect'];
    }
    if (config.randomizeTextAnimation !== false) {
        randomConfig.textAnimation = pick(textAnimations) as RenderConfig['textAnimation'];
    }
    if (config.randomizeTransitionEffect !== false) {
        randomConfig.transitionEffect = pick(transitions) as RenderConfig['transitionEffect'];
    }
    if (config.randomizeHighlightEffect !== false) {
        randomConfig.highlightEffect = randomHighlight as RenderConfig['highlightEffect'];
        randomConfig.highlightColor = highlightColor;
        randomConfig.highlightBackground = highlightBg;
        randomConfig.useCustomHighlightColors = false;
    }
    if (config.randomizeVisibleElements !== false) {
        randomConfig.showTitle = randomBool();
        randomConfig.showArtist = randomBool();
        randomConfig.showCover = randomBool();
        randomConfig.showIntro = randomBool();
        randomConfig.showLyrics = true;
    }
    if (config.randomizeIntroSettings !== false) {
        randomConfig.introMode = pick(['auto', 'manual']) as 'auto' | 'manual';
    }
    if (config.randomizeChannelInfo !== false) {
        randomConfig.showChannelInfo = Math.random() > 0.7;
        randomConfig.channelInfoPosition = pick(positions);
        randomConfig.channelInfoStyle = pick(channelStyles) as RenderConfig['channelInfoStyle'];
        randomConfig.channelInfoSizeScale = randFloat(0.6, 1.6);
        randomConfig.channelInfoMarginScale = randFloat(0.5, 2.0);
        randomConfig.channelInfoFontFamily = pick(fontValues);
        randomConfig.channelInfoFontWeight = pick(['normal', 'bold']) as 'normal' | 'bold';
        randomConfig.channelInfoFontStyle = pick(['normal', 'italic']) as 'normal' | 'italic';
        randomConfig.channelInfoFontColor = randColor();
    }
    if (config.randomizeFloatingNotes !== false) {
        randomConfig.showFloatingNotes = Math.random() > 0.7;
        randomConfig.floatingNotesLayout = pick(['text-only', 'media-only', 'media-left-text', 'media-right-text', 'media-top-text', 'media-bottom-text']) as RenderConfig['floatingNotesLayout'];
        randomConfig.floatingNotesPosition = pick(positions);
        randomConfig.floatingNotesShape = pick(['none', 'sharp', 'rounded']) as RenderConfig['floatingNotesShape'];
        randomConfig.floatingNotesFillColor = randColor();
        randomConfig.floatingNotesOutlineColor = randColor();
        randomConfig.floatingNotesOutlineSize = Math.floor(Math.random() * 5);
        randomConfig.floatingNotesOpacity = randFloat(0.3, 1.0);
        randomConfig.floatingNotesMarginScale = randFloat(0.5, 2.0);
        randomConfig.floatingNotesWidth = Math.floor(150 + Math.random() * 300);
        randomConfig.floatingNotesHeight = Math.floor(100 + Math.random() * 200);
        randomConfig.floatingNotesMediaSizeScale = randFloat(0.2, 0.7);
        randomConfig.floatingNotesFontSizeScale = randFloat(0.8, 1.8);
        randomConfig.floatingNotesFontFamily = pick(fontValues);
        randomConfig.floatingNotesFontStyle = pick(['normal', 'italic']) as RenderConfig['floatingNotesFontStyle'];
        randomConfig.floatingNotesFontWeight = pick(['normal', 'bold']) as RenderConfig['floatingNotesFontWeight'];
        randomConfig.floatingNotesFontColor = randColor();
        randomConfig.floatingNotesTextAlign = pick(['left', 'center', 'right']) as RenderConfig['floatingNotesTextAlign'];
    }
    if (config.randomizeSongInfoDesign !== false) {
        randomConfig.infoPosition = pick(positions);
        randomConfig.infoStyle = pick(infoStyles) as RenderConfig['infoStyle'];
        randomConfig.infoMarginScale = randFloat(0.5, 2.0);
        randomConfig.infoSizeScale = randFloat(0.6, 1.6);
        randomConfig.infoFontFamily = pick(fontValues);
        randomConfig.infoFontWeight = pick(['normal', 'bold']) as 'normal' | 'bold';
        randomConfig.infoFontStyle = pick(['normal', 'italic']) as 'normal' | 'italic';
        randomConfig.infoFontColor = randColor();
    }
    if (config.randomizeVisualTransition !== false) {
        randomConfig.visualTransitionType = pick(['none', 'crossfade', 'fade-to-black']) as RenderConfig['visualTransitionType'];
        randomConfig.visualTransitionDuration = randFloat(0.5, 2.0);
    }
    if (config.randomizeAudioVisualizer !== false) {
        randomConfig.showVisualization = Math.random() > 0.6;
        randomConfig.visualizationType = pick(vizTypes) as RenderConfig['visualizationType'];
        randomConfig.visualizationColorMode = pick(vizColorModes) as RenderConfig['visualizationColorMode'];
        randomConfig.visualizationColor1 = randColor();
        randomConfig.visualizationColor2 = randColor();
        randomConfig.visualizationOpacity = randFloat(0.3, 1.0);
        randomConfig.visualizationPosition = pick(vizPositions) as RenderConfig['visualizationPosition'];
        randomConfig.visualizationSensitivity = randFloat(0.5, 3.0);
        randomConfig.visualizationBarCount = Math.floor(16 + Math.random() * 112);
    }

    // Preserve render mode, A-B time range, and manual intro text
    randomConfig.renderMode = config.renderMode;
    randomConfig.renderRangeEnabled = config.renderRangeEnabled;
    randomConfig.renderRangeStart = config.renderRangeStart;
    randomConfig.renderRangeEnd = config.renderRangeEnd;
    randomConfig.introText = config.introText;
    if (config.randomizeIntroSettings === false) {
        randomConfig.introMode = config.introMode;
    }

    return randomConfig;
}

/**
 * Generates an aesthetic-guided candidate using harmonious color theory,
 * font pairing hierarchy, collision-free screen corners, and restrained FX budgets.
 */
function generateCuratedCandidate(config: RenderConfig, exploratory: boolean): RenderConfig {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const randFloat = (min: number, max: number, decimals = 2) =>
        Number((min + Math.random() * (max - min)).toFixed(decimals));

    const palette = generateHarmoniousPalette(pick, (min, max) => min + Math.random() * (max - min));
    const next: RenderConfig = { ...config };

    // 1. Background Source & Effects
    const bgSources: RenderConfig['backgroundSource'][] = ['smart-gradient', 'gradient', 'custom', 'color'];
    if (config.randomizeBackgroundSource !== false) {
        next.backgroundSource = pick(bgSources);
        next.backgroundColor = next.backgroundSource === 'smart-gradient'
            ? palette.accentSecondary
            : palette.bgPrimary;
        next.backgroundGradient = palette.gradientCss;
    }

    // 2. Lyric Display Mode (decide before typography scale so scale matches mode!)
    const displayModes: RenderConfig['lyricDisplayMode'][] = [
        'all', 'previous-next', 'next-only', 'active-only', 'word-only',
    ];
    if (config.randomizeLyricDisplayMode !== false) {
        next.lyricDisplayMode = pick(displayModes);
    }
    const activeDisplayMode = next.lyricDisplayMode || 'all';
    const isSingleLine = activeDisplayMode === 'active-only' || activeDisplayMode === 'word-only';

    // 3. Typography & Font Pairing
    // Exclude CJK-specific Noto fonts from primary pool unless exploratory, focusing on clean/expressive Latin families
    const curatedLyricFontGroups = fontGroups.filter(g =>
        exploratory
            ? g.label !== 'International & Multilingual'
            : ['Modern & Clean', 'Classic & Elegant', 'Display & Bold', 'Handwritten & Script', 'Tech & Futuristic'].includes(g.label),
    );
    const cleanSansOptions = fontGroups[0]?.options.map(o => o.value) || ['ui-sans-serif, system-ui, sans-serif'];
    const lyricFontPool = curatedLyricFontGroups.flatMap(g => g.options.map(o => o.value));

    const chosenLyricFont = config.randomizeTypographyStyle !== false
        ? pick(lyricFontPool.length > 0 ? lyricFontPool : cleanSansOptions)
        : (config.fontFamily || 'ui-sans-serif, system-ui, sans-serif');
    const primaryFontName = extractPrimaryFontName(chosenLyricFont) || '';
    const isScriptFont = SCRIPT_FONT_NAMES.has(primaryFontName);
    const isSingleWeight = singleWeightFonts.includes(primaryFontName);

    // Secondary UI font: either matches lyric font (if clean sans/serif) or pairs with a clean modern sans
    const pairedUiFont = Math.random() > 0.45 ? pick(cleanSansOptions) : chosenLyricFont;

    if (config.randomizeTypographyStyle !== false) {
        next.fontFamily = chosenLyricFont;
        const primaryScale = isSingleLine
            ? randFloat(1.05, 1.65)
            : randFloat(0.85, 1.35);
        next.fontSizeScale = primaryScale;

        if (config.autoSecondaryFontSize) {
            const ratio = config.secondaryFontSizeRatio ?? ((config.secondaryFontSizeScale ?? 1.0) / (config.fontSizeScale || 1.0));
            next.secondaryFontSizeScale = Math.min(3.0, Math.max(0.1, Math.round(primaryScale * ratio * 10) / 10));
            next.secondaryFontSizeRatio = ratio;
        } else {
            next.secondaryFontSizeScale = Number((primaryScale * randFloat(0.72, 0.94)).toFixed(2));
        }

        next.fontColor = palette.lyricText;
        next.fontWeight = isScriptFont ? 'normal' : pick(['bold', 'bold', 'normal']);
        next.fontStyle = (!isSingleWeight && Math.random() > 0.78) ? 'italic' : 'normal';
        next.textDecoration = 'none';

        const safeCases: RenderConfig['textCase'][] = isScriptFont
            ? ['none', 'title', 'sentence']
            : ['none', 'none', 'upper', 'title', 'sentence'];
        next.textCase = pick(safeCases);

        next.lyricLineHeight = randFloat(1.22, 1.58);
        next.lyricLineSpacing = randFloat(0.9, 1.45);
        next.lyricStyleTarget = pick(['active-only', 'active-only', 'all']);
        next.contentPosition = isSingleLine
            ? pick(['center', 'center', 'bottom'])
            : pick(['center', 'center', 'center', 'bottom', 'top']);
        next.textAlign = next.contentPosition === 'center'
            ? pick(['center', 'center', 'left'])
            : pick(['center', 'left', 'right']);
        next.marginTopScale = randFloat(0.85, 1.45);
        next.marginBottomScale = randFloat(0.85, 1.55);
    }

    // 4. Background Effects (coordinated with background source & lyric position)
    if (config.randomizeBackgroundEffects !== false) {
        const isMediaBg = next.backgroundSource === 'custom' || next.backgroundSource === 'timeline' || next.backgroundSource === 'image' || next.backgroundSource === 'video';
        next.backgroundBlurStrength = isMediaBg
            ? pick([0, 10, 14, 18, 22])
            : (Math.random() > 0.75 ? Math.floor(4 + Math.random() * 12) : 0);
        next.enableGradientOverlay = next.contentPosition === 'bottom' ? true : Math.random() > 0.45;
    }

    // 5. Restrained FX & Motion Budget
    const cleanTextEffects: RenderConfig['textEffect'][] = ['shadow', 'shadow', 'glow', 'outline', 'glass', '3d', 'neon', 'gradient'];
    const boldTextEffects: RenderConfig['textEffect'][] = ['chrome', 'gold', 'retro', 'mirror', 'frozen', 'neon-multi'];
    if (config.randomizeTextEffect !== false) {
        next.textEffect = exploratory && Math.random() > 0.65
            ? pick(boldTextEffects)
            : pick(cleanTextEffects);
    }

    const subtleAnimations: RenderConfig['textAnimation'][] = ['none', 'none', 'pulse', 'breathe', 'float', 'sway'];
    const livelyAnimations: RenderConfig['textAnimation'][] = ['wave', 'bounce', 'heartbeat', 'rotate'];
    if (config.randomizeTextAnimation !== false) {
        next.textAnimation = exploratory && Math.random() > 0.6
            ? pick(livelyAnimations)
            : pick(subtleAnimations);
    }

    const smoothTransitions: RenderConfig['transitionEffect'][] = ['fade', 'fade', 'slide', 'float', 'zoom', 'blur', 'none'];
    const dynamicTransitions: RenderConfig['transitionEffect'][] = ['bounce', 'elastic', 'drop', 'flip', 'rotate-in'];
    if (config.randomizeTransitionEffect !== false) {
        next.transitionEffect = exploratory && Math.random() > 0.6
            ? pick(dynamicTransitions)
            : pick(smoothTransitions);
    }

    const cleanHighlights: NonNullable<RenderConfig['highlightEffect']>[] = [
        'karaoke', 'karaoke-smooth', 'karaoke-smooth-plus', 'karaoke-soft-glow',
        'karaoke-neon', 'karaoke-underline', 'karaoke-pill', 'karaoke-rounded',
        'karaoke-glass', 'karaoke-gradient', 'karaoke-scale', 'color', 'glow',
    ];
    const boldHighlights: NonNullable<RenderConfig['highlightEffect']>[] = [
        'karaoke-3d', 'karaoke-gold', 'karaoke-chrome', 'karaoke-bounce',
        'karaoke-wave', 'karaoke-pulse', 'karaoke-fade', 'karaoke-slide',
    ];
    if (config.randomizeHighlightEffect !== false) {
        const chosenHl = exploratory && Math.random() > 0.55
            ? pick(boldHighlights)
            : pick(cleanHighlights);
        const derived = deriveHighlightColors(chosenHl);
        next.highlightEffect = chosenHl;
        next.highlightColor = derived?.color ?? palette.accentPrimary;
        next.highlightBackground = derived?.bg ?? palette.accentPrimary;
        next.useCustomHighlightColors = !derived;
    }

    // 6. Visible Elements & Intro
    if (config.randomizeVisibleElements !== false) {
        const showHeader = Math.random() > 0.2;
        next.showTitle = showHeader;
        next.showArtist = showHeader ? Math.random() > 0.15 : false;
        next.showCover = showHeader ? Math.random() > 0.3 : false;
        next.showIntro = Math.random() > 0.3;
        next.showLyrics = true;
    }
    if (config.randomizeIntroSettings !== false) {
        next.introMode = 'auto';
    }

    // 7. Collision-Free Corner Layout Assignment for Overlays
    const baseCorners: NonNullable<RenderConfig['infoPosition']>[] = [
        'top-left', 'top-right', 'bottom-left', 'bottom-right',
    ];
    const cornerPool = baseCorners.filter((corner) => {
        if (next.contentPosition === 'top' && corner.startsWith('top-')) return false;
        if (next.contentPosition === 'bottom' && corner.startsWith('bottom-')) return false;
        return true;
    });
    const availableCorners: NonNullable<RenderConfig['infoPosition']>[] = [
        ...(cornerPool.length >= 2 ? cornerPool : baseCorners),
    ];
    const takeCorner = (fallback: NonNullable<RenderConfig['infoPosition']>): NonNullable<RenderConfig['infoPosition']> => {
        if (availableCorners.length === 0) return fallback;
        const idx = Math.floor(Math.random() * availableCorners.length);
        return availableCorners.splice(idx, 1)[0];
    };

    const infoStyles = infoStyleGroups.flatMap(g => g.options.map(o => o.value)) as NonNullable<RenderConfig['infoStyle']>[];
    const channelStyles = channelInfoStyleGroups.flatMap(g => g.options.map(o => o.value)) as NonNullable<RenderConfig['channelInfoStyle']>[];

    if (config.randomizeSongInfoDesign !== false) {
        next.infoPosition = takeCorner('top-left');
        next.infoStyle = pick(infoStyles);
        next.infoMarginScale = randFloat(0.85, 1.35);
        next.infoSizeScale = randFloat(0.8, 1.18);
        next.infoFontFamily = pairedUiFont;
        next.infoFontWeight = pick(['bold', 'normal']);
        next.infoFontStyle = 'normal';
        next.infoFontColor = palette.metaText;
    } else if (next.showTitle || next.showArtist || next.showCover) {
        const usedIdx = availableCorners.indexOf(next.infoPosition || 'top-left');
        if (usedIdx >= 0) availableCorners.splice(usedIdx, 1);
    }

    if (config.randomizeChannelInfo !== false) {
        next.showChannelInfo = Math.random() > 0.72;
        next.channelInfoPosition = takeCorner('bottom-right');
        next.channelInfoStyle = pick(channelStyles);
        next.channelInfoSizeScale = randFloat(0.75, 1.1);
        next.channelInfoMarginScale = randFloat(0.85, 1.35);
        next.channelInfoFontFamily = pairedUiFont;
        next.channelInfoFontWeight = pick(['bold', 'normal']);
        next.channelInfoFontStyle = 'normal';
        next.channelInfoFontColor = palette.metaText;
    } else if (next.showChannelInfo) {
        const usedIdx = availableCorners.indexOf(next.channelInfoPosition || 'bottom-right');
        if (usedIdx >= 0) availableCorners.splice(usedIdx, 1);
    }

    if (config.randomizeFloatingNotes !== false) {
        next.showFloatingNotes = Math.random() > 0.78;
        next.floatingNotesLayout = next.floatingNotesMedia
            ? pick(['text-only', 'media-left-text', 'media-top-text'])
            : 'text-only';
        next.floatingNotesPosition = takeCorner('bottom-left');
        next.floatingNotesShape = pick(['rounded', 'rounded', 'none', 'sharp']);
        next.floatingNotesFillColor = palette.cardFill;
        next.floatingNotesOutlineColor = palette.cardBorder;
        next.floatingNotesOutlineSize = pick([0, 1, 1, 2]);
        next.floatingNotesOpacity = randFloat(0.65, 0.9);
        next.floatingNotesMarginScale = randFloat(0.85, 1.35);
        next.floatingNotesWidth = Math.floor(200 + Math.random() * 140);
        next.floatingNotesHeight = Math.floor(90 + Math.random() * 80);
        next.floatingNotesMediaSizeScale = randFloat(0.3, 0.5);
        next.floatingNotesFontSizeScale = randFloat(0.85, 1.15);
        next.floatingNotesFontFamily = pairedUiFont;
        next.floatingNotesFontStyle = 'normal';
        next.floatingNotesFontWeight = 'normal';
        next.floatingNotesFontColor = palette.metaText;
        next.floatingNotesTextAlign = 'left';
    }

    if (config.randomizeVisualTransition !== false) {
        next.visualTransitionType = pick(['none', 'crossfade', 'crossfade', 'fade-to-black']);
        next.visualTransitionDuration = randFloat(0.7, 1.5);
    }

    if (config.randomizeAudioVisualizer !== false) {
        next.showVisualization = Math.random() > 0.55;
        const cleanVizTypes: NonNullable<RenderConfig['visualizationType']>[] = [
            'bars', 'wave', 'waveform', 'spectrum', 'particles', 'circular', 'pulse-ring',
        ];
        next.visualizationType = pick(cleanVizTypes);
        next.visualizationColorMode = pick(['gradient', 'custom', 'accent']);
        next.visualizationColor1 = palette.accentPrimary;
        next.visualizationColor2 = palette.accentSecondary;
        const vizPosOptions: NonNullable<RenderConfig['visualizationPosition']>[] =
            next.contentPosition === 'center'
                ? ['bottom', 'bottom', 'top']
                : ['bottom', 'top', 'center'];
        next.visualizationPosition = pick(vizPosOptions);
        next.visualizationOpacity = randFloat(0.32, 0.58);
        next.visualizationSensitivity = randFloat(1.0, 2.0);
        next.visualizationBarCount = pick([32, 48, 64, 80, 96]);
    }

    // Preserve render mode, A-B time range, and manual intro text
    next.renderMode = config.renderMode;
    next.renderRangeEnabled = config.renderRangeEnabled;
    next.renderRangeStart = config.renderRangeStart;
    next.renderRangeEnd = config.renderRangeEnd;
    next.introText = config.introText;
    if (config.randomizeIntroSettings === false) {
        next.introMode = config.introMode;
    }

    return next;
}

/**
 * Generates a randomized RenderConfig evaluated by the Aesthetic Score engine,
 * returning the winning config, its AestheticAnalysis, and number of candidates evaluated.
 */
export function generateRandomRenderConfigWithAnalysis(
    config: RenderConfig,
    options: RandomizeOptions = {},
): RandomizedConfigResult {
    const mode: RandomizeQualityMode = options.mode ?? 'aesthetic';
    const evalPreset: VideoPreset = 'custom';

    if (!hasAnyRandomizeToggleEnabled(config)) {
        return {
            config: { ...config },
            analysis: analyzeAestheticScore(config, options.preset ?? 'custom'),
            candidatesEvaluated: 0,
        };
    }

    if (mode === 'chaos') {
        const wild = generateWildCandidate(config);
        return {
            config: wild,
            analysis: analyzeAestheticScore(wild, evalPreset),
            candidatesEvaluated: 1,
        };
    }

    const totalCandidates = options.candidateCount ?? (mode === 'aesthetic' ? 28 : 14);
    const candidates: { config: RenderConfig; analysis: AestheticAnalysis }[] = [];

    for (let i = 0; i < totalCandidates; i++) {
        let candidateConfig: RenderConfig;
        if (mode === 'aesthetic') {
            // 80% curated aesthetic + 20% exploratory curated for rich variety
            candidateConfig = generateCuratedCandidate(config, i % 5 === 4);
        } else {
            // Balanced: 55% exploratory curated + 45% wild uniform random
            candidateConfig = i % 2 === 0
                ? generateCuratedCandidate(config, true)
                : generateWildCandidate(config);
        }
        const analysis = analyzeAestheticScore(candidateConfig, evalPreset);
        candidates.push({ config: candidateConfig, analysis });
    }

    candidates.sort((a, b) => b.analysis.overall - a.analysis.overall);

    if (options.targetMinScore !== undefined) {
        const beating = candidates.filter(c => c.analysis.overall > options.targetMinScore!);
        if (beating.length > 0) {
            // Pick among top beating candidates for freshness
            const topPool = beating.slice(0, Math.min(3, beating.length));
            const chosen = topPool[Math.floor(Math.random() * topPool.length)];
            return {
                config: chosen.config,
                analysis: chosen.analysis,
                candidatesEvaluated: totalCandidates,
            };
        }
        return {
            config: candidates[0].config,
            analysis: candidates[0].analysis,
            candidatesEvaluated: totalCandidates,
        };
    }

    if (mode === 'aesthetic') {
        const bestScore = candidates[0].analysis.overall;
        // Pick among top candidates within 3 points of best so repeated clicks stay fresh & high-scoring
        const elitePool = candidates.filter(c => c.analysis.overall >= bestScore - 3).slice(0, 4);
        const chosen = elitePool[Math.floor(Math.random() * elitePool.length)];
        return {
            config: chosen.config,
            analysis: chosen.analysis,
            candidatesEvaluated: totalCandidates,
        };
    }

    // Balanced mode: pick from upper half (or >= 68) so it stays creative & readable
    const upperHalf = candidates.slice(0, Math.max(1, Math.ceil(candidates.length * 0.45)));
    const solidPool = upperHalf.filter(c => c.analysis.overall >= 68);
    const pool = solidPool.length > 0 ? solidPool : upperHalf;
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return {
        config: chosen.config,
        analysis: chosen.analysis,
        candidatesEvaluated: totalCandidates,
    };
}

/**
 * Generates a randomized RenderConfig based on the current config's randomize toggle flags.
 * Uses aesthetic score optimization by default. Returns a new config object.
 */
export function generateRandomRenderConfig(
    config: RenderConfig,
    options?: RandomizeOptions,
): RenderConfig {
    return generateRandomRenderConfigWithAnalysis(config, options).config;
}
