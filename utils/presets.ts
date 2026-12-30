import { RenderConfig, VideoPreset } from "../types";
import { PRESET_DEFINITIONS, SPECIAL_PRESET_OPTIONS } from "./presetDefinitions";

export { PRESET_DEFINITIONS };

export const videoPresetGroups: { label: string; options: { label: string; value: VideoPreset }[] }[] = [
    {
        label: "Basic",
        options: [
            { label: "Default", value: "default" },
            { label: "Custom", value: "custom" }
        ]
    },
    {
        label: "Special Visual Presets",
        options: SPECIAL_PRESET_OPTIONS
    },
    {
        label: "Typography",
        options: [
            { label: "Large Text", value: "large" },
            { label: "Large Uppercase", value: "large_upper" },
            { label: "Big Center", value: "big_center" },
            { label: "Classic Serif", value: "classic" },
            { label: "Monospace", value: "monospace" }
        ]
    },
    {
        label: "Thematic",
        options: [
            { label: "Heavy Metal", value: "metal" },
            { label: "Kids Fun", value: "kids" },
            { label: "Melancholy", value: "sad" },
            { label: "Romantic", value: "romantic" },
            { label: "Tech / Sci-Fi", value: "tech" },
            { label: "Gothic", value: "gothic" }
        ]
    },
    {
        label: "Layout & Minimal",
        options: [
            { label: "Slideshow (Small)", value: "slideshow" },
            { label: "Subtitle Mode", value: "subtitle" },
            { label: "Video Only", value: "just_video" }
        ]
    },
    {
        label: "Debug",
        options: [
            { label: "Testing", value: "testing" },
            { label: "Testing Up", value: "testing_up" }
        ]
    }
];

// Flattened list for cycling logic
export const PRESET_CYCLE_LIST: VideoPreset[] = videoPresetGroups.flatMap(g => g.options.map(o => o.value));

/**
 * Settings that a preset forces on entry (e.g. Subtitle -> lyricDisplayMode 'active-only')
 * must be undone when leaving that preset, otherwise they leak into the next preset.
 * Returns the config patch to apply (before the new preset's own overrides).
 */
export const getPresetLeaveReset = (prev: VideoPreset, next: VideoPreset): Partial<RenderConfig> => {
    if (prev === 'subtitle' && next !== 'subtitle') {
        return { lyricDisplayMode: 'all' };
    }
    return {};
};
