import { RenderConfig } from '../types';
import { fontGroups } from './fonts';
import { PRESET_DEFINITIONS } from './presetDefinitions';

export const textEffectGroups = [
    {
        label: "Basic",
        options: [
            { label: "Use Preset Default", value: "preset" },
            { label: "None", value: "none" },
            { label: "Drop Shadow", value: "shadow" },
            { label: "Outline", value: "outline" }
        ]
    },
    {
        label: "Glow Effects",
        options: [
            { label: "Soft Glow", value: "glow" },
            { label: "Neon Glow", value: "neon" },
            { label: "Multi-Color Neon", value: "neon-multi" }
        ]
    },
    {
        label: "3D & Pop",
        options: [
            { label: "3D Pop", value: "3d" },
            { label: "Embossed", value: "emboss" },
            { label: "Chrome Metallic", value: "chrome" },
            { label: "Gold Foil", value: "gold" }
        ]
    },
    {
        label: "Artistic",
        options: [
            { label: "Glassmorphism", value: "glass" },
            { label: "Gradient Fill", value: "gradient" },
            { label: "Fire", value: "fire" },
            { label: "Frozen Ice", value: "frozen" },
            { label: "Rainbow", value: "rainbow" },
            { label: "Reflection", value: "mirror" }
        ]
    },
    {
        label: "Retro & Stylized",
        options: [
            { label: "VHS Glitch", value: "vhs" },
            { label: "Retro 80s", value: "retro" },
            { label: "Cyberpunk", value: "cyberpunk" },
            { label: "Hologram", value: "hologram" },
            { label: "Comic Book", value: "comic" },
            { label: "Digital Glitch", value: "glitch-text" }
        ]
    }
];

export const textAnimationGroups = [
    {
        label: "Static",
        options: [
            { label: "None (Static)", value: "none" }
        ]
    },
    {
        label: "Subtle",
        options: [
            { label: "Pulse", value: "pulse" },
            { label: "Breathe", value: "breathe" },
            { label: "Float", value: "float" },
            { label: "Sway", value: "sway" },
            { label: "Flicker", value: "flicker" }
        ]
    },
    {
        label: "Energetic",
        options: [
            { label: "Bounce", value: "bounce" },
            { label: "Shake", value: "shake" },
            { label: "Wave", value: "wave" },
            { label: "Wobble", value: "wobble" },
            { label: "Jello", value: "jello" },
            { label: "Rubber Band", value: "rubberband" }
        ]
    },
    {
        label: "Attention",
        options: [
            { label: "Heartbeat", value: "heartbeat" },
            { label: "Flash", value: "flash" },
            { label: "Tada!", value: "tada" },
            { label: "Swing", value: "swing" }
        ]
    },
    {
        label: "Rotation",
        options: [
            { label: "Gentle Rotate", value: "rotate" },
            { label: "Spin", value: "spin" }
        ]
    },
    {
        label: "Special",
        options: [
            { label: "Glitch", value: "glitch" },
            { label: "Typewriter", value: "typewriter" }
        ]
    }
];

export const transitionGroups = [
    {
        label: "Basic",
        options: [
            { label: "Instant", value: "none" },
            { label: "Smooth Fade", value: "fade" }
        ]
    },
    {
        label: "Slide & Move",
        options: [
            { label: "Slide In", value: "slide" },
            { label: "Float Up", value: "float" },
            { label: "Drop In", value: "drop" },
            { label: "Lightspeed", value: "lightspeed" },
            { label: "Roll In", value: "roll" }
        ]
    },
    {
        label: "Scale & Transform",
        options: [
            { label: "Zoom In", value: "zoom" },
            { label: "Bounce In", value: "bounce" },
            { label: "Elastic Pop", value: "elastic" },
            { label: "Scale + Rotate", value: "scale-rotate" }
        ]
    },
    {
        label: "Rotation",
        options: [
            { label: "Flip In", value: "flip" },
            { label: "Rotate In", value: "rotate-in" },
            { label: "Spiral In", value: "spiral" },
            { label: "Swing In", value: "swing" }
        ]
    },
    {
        label: "Special",
        options: [
            { label: "Motion Blur", value: "blur" },
            { label: "Shatter In", value: "shatter" },
            { label: "Typewriter", value: "typewriter" }
        ]
    }
];

export const highlightEffectGroups = [
    {
        label: "Basic",
        options: [
            { label: "None", value: "none" },
            { label: "Simple Color", value: "color" },
            { label: "Scale Up", value: "scale" },
            { label: "Intense Glow", value: "glow" },
            { label: "Background Box", value: "background" }
        ]
    },
    {
        label: "Karaoke Standard",
        options: [
            { label: "Default (Line/Fill)", value: "karaoke" },
            { label: "Smooth Transition", value: "karaoke-smooth" },
            { label: "Smooth Transition White", value: "karaoke-smooth-white" },
            { label: "Smooth Transition Plus", value: "karaoke-smooth-plus" },
            { label: "Fill Background", value: "karaoke-fill" },
            { label: "Outline Only", value: "karaoke-outline" },
            { label: "Underline", value: "karaoke-underline" },
            { label: "Shadow", value: "karaoke-shadow" },
            { label: "Gradient", value: "karaoke-gradient" }
        ]
    },
    {
        label: "Animations",
        options: [
            { label: "Bounce", value: "karaoke-bounce" },
            { label: "Wave", value: "karaoke-wave" },
            { label: "Zoom In", value: "karaoke-scale" }
        ]
    },
    {
        label: "Neon & Glow",
        options: [
            { label: "Neon White", value: "karaoke-neon" },
            { label: "Glow Blue", value: "karaoke-glow-blue" },
            { label: "Glow Pink", value: "karaoke-glow-pink" },
            { label: "Multi-Color Neon", value: "karaoke-neon-multi" },
            { label: "Soft Glow", value: "karaoke-soft-glow" }
        ]
    },
    {
        label: "3D & Artistic",
        options: [
            { label: "3D Pop", value: "karaoke-3d" },
            { label: "Embossed", value: "karaoke-emboss" },
            { label: "Chrome Metallic", value: "karaoke-chrome" },
            { label: "Gold Foil", value: "karaoke-gold" },
            { label: "Glassmorphism", value: "karaoke-glass" },
            { label: "Gradient Fill", value: "karaoke-gradient-fill" },
            { label: "Fire", value: "karaoke-fire" },
            { label: "Frozen Ice", value: "karaoke-frozen" },
            { label: "Rainbow", value: "karaoke-rainbow" },
            { label: "Reflection", value: "karaoke-mirror" }
        ]
    },
    {
        label: "Retro & Stylized",
        options: [
            { label: "VHS Glitch", value: "karaoke-vhs" },
            { label: "Retro 80s", value: "karaoke-retro" },
            { label: "Cyberpunk", value: "karaoke-cyberpunk" },
            { label: "Hologram", value: "karaoke-hologram" },
            { label: "Comic Book", value: "karaoke-comic" },
            { label: "Digital Glitch", value: "karaoke-glitch-text" }
        ]
    },
    {
        label: "Detailed Animations",
        options: [
            { label: "Pulse", value: "karaoke-pulse" },
            { label: "Breathe", value: "karaoke-breathe" },
            { label: "Float", value: "karaoke-float" },
            { label: "Sway", value: "karaoke-sway" },
            { label: "Flicker", value: "karaoke-flicker" },
            { label: "Shake", value: "karaoke-shake" },
            { label: "Wobble", value: "karaoke-wobble" },
            { label: "Jello", value: "karaoke-jello" },
            { label: "Rubber Band", value: "karaoke-rubberband" },
            { label: "Heartbeat", value: "karaoke-heartbeat" },
            { label: "Flash", value: "karaoke-flash" },
            { label: "Tada!", value: "karaoke-tada" },
            { label: "Swing", value: "karaoke-swing" },
            { label: "Gentle Rotate", value: "karaoke-rotate" },
            { label: "Spin", value: "karaoke-spin" },
            { label: "Glitch Anim", value: "karaoke-glitch" },
            { label: "Typewriter", value: "karaoke-typewriter" }
        ]
    },
    {
        label: "Motion & Transitions",
        options: [
            { label: "Smooth Fade", value: "karaoke-fade" },
            { label: "Slide In", value: "karaoke-slide" },
            { label: "Drop In", value: "karaoke-drop" },
            { label: "Lightspeed", value: "karaoke-lightspeed" },
            { label: "Roll In", value: "karaoke-roll" },
            { label: "Zoom In", value: "karaoke-zoom" },
            { label: "Elastic Pop", value: "karaoke-elastic" },
            { label: "Scale + Rotate", value: "karaoke-scale-rotate" },
            { label: "Flip In", value: "karaoke-flip" },
            { label: "Rotate In", value: "karaoke-rotate-in" },
            { label: "Spiral In", value: "karaoke-spiral" },
            { label: "Motion Blur", value: "karaoke-blur" },
            { label: "Shatter", value: "karaoke-shatter" }
        ]
    },
    {
        label: "Solid Colors",
        options: [
            { label: "Blue", value: "karaoke-blue" },
            { label: "Purple", value: "karaoke-purple" },
            { label: "Green", value: "karaoke-green" },
            { label: "Pink", value: "karaoke-pink" },
            { label: "Cyan", value: "karaoke-cyan" }
        ]
    },
    {
        label: "Shapes",
        options: [
            { label: "Pill Shape", value: "karaoke-pill" },
            { label: "Square Box", value: "karaoke-box" },
            { label: "Rounded Box", value: "karaoke-rounded" }
        ]
    }
];

export const deriveHighlightColors = (effect: string): { color: string, bg: string } | null => {
    let color = '';
    let bg = '';

    if (effect.includes('blue') || effect.includes('cyan')) {
        color = effect.includes('cyan') ? '#06b6d4' : '#3b82f6';
        bg = color;
    } else if (effect.includes('purple')) {
        color = '#a855f7';
        bg = color;
    } else if (effect.includes('green')) {
        color = '#22c55e';
        bg = color;
    } else if (effect.includes('pink')) {
        color = '#ec4899';
        bg = color;
    } else if (effect === 'karaoke-pill' || effect === 'karaoke-box' || effect === 'karaoke-rounded') {
        color = '#fb923c';
        bg = '#fb923c';
    }

    if (color) {
        return { color, bg };
    }
    return null;
};

export const applyFontSizeScaleChange = (config: RenderConfig, nextFontSizeScale: number): RenderConfig => {
    const clampedCurrent = Math.min(3.0, Math.max(0.1, Math.round(nextFontSizeScale * 10) / 10));
    if (!config.autoSecondaryFontSize) {
        return {
            ...config,
            fontSizeScale: clampedCurrent,
        };
    }
    const baseCurrent = config.fontSizeScale || 1.0;
    const ratio = config.secondaryFontSizeRatio ?? ((config.secondaryFontSizeScale ?? 1.0) / baseCurrent);
    const nextSecondary = Math.min(3.0, Math.max(0.1, Math.round(clampedCurrent * ratio * 10) / 10));
    return {
        ...config,
        fontSizeScale: clampedCurrent,
        secondaryFontSizeScale: nextSecondary,
        secondaryFontSizeRatio: ratio,
    };
};

export const threejsSceneGroups = [
    {
        label: "Classic",
        options: [
            { label: "✦ Stars", value: "stars" },
            { label: "◇ Rotating Cubes", value: "cubes" },
            { label: "≈ Wireframe Waves", value: "waves" },
            { label: "● Particle Flow", value: "particles" }
        ]
    },
    {
        label: "Cosmic",
        options: [
            { label: "🌀 Spiral Galaxy", value: "galaxy" },
            { label: "☁ Cosmic Nebula", value: "nebula" },
            { label: "🌌 Aurora Borealis", value: "aurora" },
            { label: "🚀 Warp Speed", value: "warp" },
            { label: "🌪 Particle Vortex", value: "vortex" }
        ]
    },
    {
        label: "Sci-Fi",
        options: [
            { label: "🧬 DNA Helix", value: "dna" },
            { label: "▓ Matrix Rain", value: "matrix" },
            { label: "◎ Saturn Rings", value: "rings" },
            { label: "🚇 Infinity Tunnel", value: "tunnel" },
            { label: "🌐 Cyber Grid", value: "cybergrid" },
            { label: "💎 Geometric Crystals", value: "crystals" }
        ]
    }
];

export const lyricDisplayGroups = [
    {
        label: "Display Modes",
        options: [
            { label: "Show All (Default)", value: "all" },
            { label: "Prev & Next (Centered)", value: "previous-next" },
            { label: "Current & Next", value: "next-only" },
            { label: "Current Line Only", value: "active-only" },
            { label: "Current Word Only", value: "word-only" }
        ]
    },
    {
        label: "Unsynchronized / Static",
        options: [
            { label: "Static Full Text", value: "static-all" },
            { label: "Static Full Text (2 Columns)", value: "static-all-2col" },
            { label: "Static Full Text (3 Columns)", value: "static-all-3col" },
            { label: "Compact ( / line, // verse )", value: "static-compact" },
            { label: "Compact ( , line, . verse + newline )", value: "static-compact-comma" },
            { label: "Compact ( . line, . verse + newline )", value: "static-compact-dot" },
            { label: "Compact ( no symbol, . verse + newline )", value: "static-compact-clean" }
        ]
    }
];

export const textCaseOptions = ['none', 'upper', 'lower', 'title', 'sentence', 'invert'];

export const infoStyleGroups = [
    {
        label: "Layout Styles",
        options: [
            { label: "Classic (Detailed)", value: "classic" },
            { label: "Modern + Cover", value: "modern_art" },
            { label: "Circle Cover", value: "circle_art" },
            { label: "Modern (Text Only)", value: "modern" },
            { label: "Boxed Cover", value: "box" },
            { label: "Minimal (Text Only)", value: "minimal" }
        ]
    }
];

export const channelInfoStyleGroups = [
    {
        label: "Layout Styles",
        options: [
            { label: "Classic (Row)", value: "classic" },
            { label: "Modern (Col)", value: "modern" },
            { label: "Minimal (Text Only)", value: "minimal" },
            { label: "Circle (Avatar)", value: "circle" },
            { label: "Logo Only", value: "logo" },
            { label: "Boxed", value: "box" }
        ]
    }
];

const presetFontOptions = Object.values(PRESET_DEFINITIONS)
    .filter(p => p && p.fontFamily)
    .reduce((acc, p) => {
        if (!acc.find(x => x.value === p!.fontFamily)) {
            let label = p!.fontFamily!.split(',')[0].replace(/['"]/g, '');
            if (label.includes('ui-serif')) label = "Classic Serif";
            else if (label.includes('ui-monospace')) label = "Monospace";
            else if (label === 'sans-serif') label = "Default Sans";

            acc.push({ label: `${label} (Preset)`, value: p!.fontFamily! });
        }
        return acc;
    }, [] as { label: string; value: string }[]);

export const fullFontGroups = [
    { label: "Visual Presets", options: presetFontOptions },
    ...fontGroups
];
