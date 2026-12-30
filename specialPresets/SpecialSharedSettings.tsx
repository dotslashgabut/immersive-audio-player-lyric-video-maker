import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  Palette,
  Type,
  Upload,
  RotateCcw,
  Trash2,
  Shuffle,
  ChevronLeft,
  ListOrdered,
  Hash,
  Plus,
  Minus,
} from '../components/Icons';
import { applyFontSizeScaleChange } from '../utils/renderConfigOptions';
import type { RenderConfig } from '../types';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_SPECIAL_COMMON_CONFIG,
  type SpecialCommonConfig,
  type SpecialFontPreset,
  type SpecialThemeId,
} from './types';
import {
  normalizeHex6,
  SPECIAL_SEED_MIN,
  SPECIAL_SEED_MAX,
  sanitizeSpecialSeed,
  stepSpecialSeedSequential,
  generateRandomSpecialSeed,
} from './shared';

interface SpecialSharedSettingsProps {
  config: RenderConfig;
  setConfig: (config: RenderConfig) => void;
  customFontName: string | null;
  onFontUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearCustomFont: () => void;
  hasVideoTrack?: boolean;
  showAlignment?: boolean;
}

export const SPECIAL_SLIDER_CLASS =
  'w-full h-1 bg-zinc-600 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full hover:[&::-webkit-slider-thumb]:bg-purple-400 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:rounded-full hover:[&::-moz-range-thumb]:bg-purple-400 transition-all';

export const SpecialToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full text-left bg-zinc-800/30 border border-white/5 rounded-lg p-2.5 flex items-center justify-between cursor-pointer hover:bg-zinc-800/50 transition-colors"
  >
    <div className="flex flex-col pr-2 min-w-0">
      <span className="text-xs text-zinc-300 font-medium">{label}</span>
      {description && <span className="text-[10px] text-zinc-500">{description}</span>}
    </div>
    <div
      className={`w-8 h-4 rounded-full p-0.5 transition-colors shrink-0 ${
        checked ? 'bg-purple-600' : 'bg-zinc-700'
      }`}
    >
      <div
        className={`w-3 h-3 bg-white rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </div>
  </button>
);

export const SpecialSeedControl: React.FC<{
  label: string;
  seed: number;
  defaultSeed?: number;
  onChange: (nextSeed: number) => void;
}> = ({ label, seed, defaultSeed = SPECIAL_SEED_MIN, onChange }) => {
  const safeSeed = sanitizeSpecialSeed(seed, defaultSeed);
  const [mode, setMode] = useState<'sequential' | 'random'>('sequential');
  const [draft, setDraft] = useState<string>(String(safeSeed));
  const [isEditing, setIsEditing] = useState(false);
  const prevSeedRef = useRef<number>(safeSeed);

  useEffect(() => {
    if (!isEditing) {
      setDraft(String(safeSeed));
    }
    const prev = prevSeedRef.current;
    if (prev !== safeSeed) {
      const isAdjacentStep =
        Math.abs(safeSeed - prev) === 1 ||
        (prev === SPECIAL_SEED_MAX && safeSeed === SPECIAL_SEED_MIN) ||
        (prev === SPECIAL_SEED_MIN && safeSeed === SPECIAL_SEED_MAX);
      if (!isAdjacentStep && !isEditing) {
        setMode('random');
      }
      prevSeedRef.current = safeSeed;
    }
  }, [safeSeed, isEditing]);

  const applySeed = (next: number) => {
    const normalized = sanitizeSpecialSeed(next, defaultSeed);
    setDraft(String(normalized));
    onChange(normalized);
  };

  const handleSequentialStep = (delta: 1 | -1) => {
    setMode('sequential');
    applySeed(stepSpecialSeedSequential(safeSeed, delta));
  };

  const handleRandomRoll = () => {
    setMode('random');
    applySeed(generateRandomSpecialSeed(safeSeed));
  };

  const handleManualInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D+/g, '').slice(0, 5);
    setDraft(digitsOnly);
    if (digitsOnly.length > 0) {
      const parsed = parseInt(digitsOnly, 10);
      if (Number.isFinite(parsed) && parsed >= SPECIAL_SEED_MIN) {
        onChange(sanitizeSpecialSeed(parsed, safeSeed));
      }
    }
  };

  const commitDraft = () => {
    setIsEditing(false);
    if (!draft.trim()) {
      setDraft(String(safeSeed));
      return;
    }
    const parsed = parseInt(draft, 10);
    if (!Number.isFinite(parsed) || parsed < SPECIAL_SEED_MIN) {
      applySeed(SPECIAL_SEED_MIN);
      return;
    }
    applySeed(parsed);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1 flex items-center gap-1 min-w-0">
          <Hash size={11} className="text-purple-400 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-mono text-purple-300 font-semibold">#{safeSeed}</span>
          {safeSeed !== defaultSeed && (
            <button
              type="button"
              onClick={() => {
                setMode('sequential');
                applySeed(defaultSeed);
              }}
              className="text-[10px] text-zinc-400 hover:text-purple-300 flex items-center gap-0.5 transition-colors"
              title={`Reset seed to #${defaultSeed}`}
            >
              <RotateCcw size={10} /> Reset
            </button>
          )}
        </div>
      </div>

      <div className="rounded-lg bg-zinc-800/40 border border-white/10 p-2 space-y-2">
        {/* Sequential vs Random Trigger Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          <div
            className={`flex items-stretch rounded-lg border overflow-hidden transition-all ${
              mode === 'sequential'
                ? 'border-purple-500/60 bg-purple-600/20 text-white'
                : 'border-white/10 bg-zinc-800 hover:border-white/20 text-zinc-200'
            }`}
          >
            <button
              type="button"
              onClick={() => handleSequentialStep(-1)}
              className="px-1.5 hover:bg-white/10 text-zinc-300 hover:text-white border-r border-white/10 flex items-center justify-center transition-colors shrink-0"
              title="Previous sequential seed (-1)"
              aria-label="Previous sequential seed"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              onClick={() => handleSequentialStep(1)}
              className="flex-1 py-1.5 px-1.5 hover:bg-white/10 flex items-center justify-center gap-1 text-[11px] font-medium transition-colors min-w-0"
              title="Next seed in sequential order (+1)"
            >
              <ListOrdered size={12} className="shrink-0" />
              <span className="truncate">Sequential</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleRandomRoll}
            className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-all ${
              mode === 'random'
                ? 'border-purple-500/60 bg-purple-600/25 text-white shadow-[0_0_10px_rgba(147,51,234,0.2)]'
                : 'border-white/10 bg-zinc-800 hover:bg-zinc-700 hover:border-white/20 text-zinc-200'
            }`}
            title={`Generate random seed (${SPECIAL_SEED_MIN}–${SPECIAL_SEED_MAX}) — Shortcut: ,`}
          >
            <Shuffle size={12} className="shrink-0" />
            <span className="truncate">Random</span>
            <kbd className="px-1 py-0.5 rounded bg-black/30 border border-white/10 text-[9px] font-mono text-zinc-400 leading-none shrink-0">
              ,
            </kbd>
          </button>
        </div>

        {/* Manual Seed Input + Stepper */}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-zinc-400 font-medium whitespace-nowrap pl-0.5">
            Manual
          </span>
          <div className="flex-1 min-w-0 flex items-center bg-zinc-900/90 border border-white/10 focus-within:border-purple-500 focus-within:ring-1 focus-within:ring-purple-500/40 rounded-md px-2 py-1 transition-all">
            <span className="text-xs font-mono text-zinc-500 select-none mr-1">#</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={5}
              aria-label={`${label} Manual Number`}
              placeholder={`${SPECIAL_SEED_MIN}-${SPECIAL_SEED_MAX}`}
              value={draft}
              onFocus={() => setIsEditing(true)}
              onChange={handleManualInputChange}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  handleSequentialStep(1);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  handleSequentialStep(-1);
                }
              }}
              className="w-full min-w-0 bg-transparent text-xs font-mono text-zinc-100 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => handleSequentialStep(-1)}
            className="w-6 h-7 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            title="Decrease seed (-1)"
            aria-label="Decrease seed"
          >
            <Minus size={11} />
          </button>
          <button
            type="button"
            onClick={() => handleSequentialStep(1)}
            className="w-6 h-7 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            title="Increase seed (+1)"
            aria-label="Increase seed"
          >
            <Plus size={11} />
          </button>
        </div>
      </div>
    </div>
  );
};

const THEME_OPTIONS: Array<{
  id: SpecialThemeId;
  label: string;
  accent: string;
  bg: string;
}> = [
  { id: 'amber', label: 'Amber Glow', accent: '#E8A33D', bg: '#131215' },
  { id: 'midnight', label: 'Midnight Blue', accent: '#4D8FE8', bg: '#0d1220' },
  { id: 'mono', label: 'Mono Noir', accent: '#D8D8D8', bg: '#141414' },
  { id: 'sunset', label: 'Sunset Punch', accent: '#FF6B5F', bg: '#1c1013' },
  { id: 'neon', label: 'Neon Pulse', accent: '#39FF88', bg: '#08120d' },
  { id: 'custom', label: 'Custom', accent: '#E8A33D', bg: '#14121A' },
];

const FONT_PRESET_OPTIONS: Array<{
  id: SpecialFontPreset;
  label: string;
  family: string;
}> = [
  { id: 'space', label: 'Space Grotesk', family: "'Space Grotesk', sans-serif" },
  { id: 'inter', label: 'Inter', family: "'Inter', sans-serif" },
  { id: 'mono', label: 'JetBrains Mono', family: "'JetBrains Mono', monospace" },
  { id: 'serif', label: 'Serif Editorial', family: "'Gelasio', 'Playfair Display', Georgia, serif" },
  { id: 'app', label: 'App / Custom Font', family: 'inherit' },
];

export const SpecialSharedSettings: React.FC<SpecialSharedSettingsProps> = ({
  config,
  setConfig,
  customFontName,
  onFontUpload,
  onClearCustomFont,
  hasVideoTrack,
  showAlignment = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const fontInputRef = useRef<HTMLInputElement>(null);
  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const common: SpecialCommonConfig = {
    ...DEFAULT_SPECIAL_COMMON_CONFIG,
    ...(sp.common || {}),
  };

  const updateCommon = (patch: Partial<SpecialCommonConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        common: {
          ...common,
          ...patch,
        },
      },
    });
  };

  const currentScale = config.fontSizeScale || 1.0;
  const activeSizeChip =
    Math.abs(currentScale - 0.85) < 0.06
      ? 'sm'
      : Math.abs(currentScale - 1.2) < 0.06
      ? 'lg'
      : Math.abs(currentScale - 1.0) < 0.06
      ? 'md'
      : null;

  return (
    <div className="space-y-4 pt-3 border-t border-white/10">
      {/* Theme Palette */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1 flex items-center gap-1.5">
          <Palette size={12} /> Theme &amp; Colors
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {THEME_OPTIONS.map((t) => {
            const acc = t.id === 'custom' ? normalizeHex6(common.customAccent, '#E8A33D') : t.accent;
            const bg = t.id === 'custom' ? normalizeHex6(common.customBg, '#14121A') : t.bg;
            const isSelected = common.themeId === t.id;
            const gradId = `theme-sw-${uid}-${t.id}`;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => updateCommon({ themeId: t.id })}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium transition-all text-left ${
                  isSelected
                    ? 'bg-purple-600/40 border-purple-500 text-white shadow-[0_0_10px_rgba(147,51,234,0.25)]'
                    : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                }`}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  className="shrink-0 block"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor={bg} />
                      <stop offset="49%" stopColor={bg} />
                      <stop offset="51%" stopColor={acc} />
                      <stop offset="100%" stopColor={acc} />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="10"
                    cy="10"
                    r="9.5"
                    fill={`url(#${gradId})`}
                    stroke="rgba(255, 255, 255, 0.22)"
                    strokeWidth="1"
                  />
                </svg>
                <span className="truncate flex-1">{t.label}</span>
                {isSelected && <Check size={12} className="text-purple-200 shrink-0" />}
              </button>
            );
          })}
        </div>

        {common.themeId === 'custom' && (
          <div className="space-y-2.5 p-2.5 rounded-lg bg-zinc-800/30 border border-white/5 animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400 font-bold uppercase">Accent</span>
                <div className="flex items-center gap-2 bg-zinc-800 p-1.5 rounded-lg border border-white/10">
                  <input
                    type="color"
                    aria-label="Custom Accent Color"
                    value={normalizeHex6(common.customAccent, '#E8A33D').toLowerCase()}
                    onChange={(e) => updateCommon({ customAccent: e.target.value.toUpperCase() })}
                    className="w-7 h-6 rounded cursor-pointer bg-transparent border-none shrink-0"
                  />
                  <input
                    type="text"
                    aria-label="Custom Accent Hex"
                    maxLength={7}
                    value={common.customAccent}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^#?[0-9a-fA-F]{6}$/.test(v.trim())) {
                        updateCommon({ customAccent: normalizeHex6(v, common.customAccent) });
                      } else {
                        updateCommon({ customAccent: v.toUpperCase() });
                      }
                    }}
                    onBlur={() =>
                      updateCommon({
                        customAccent: normalizeHex6(common.customAccent, '#E8A33D'),
                      })
                    }
                    className="bg-transparent border-none text-[10px] text-zinc-200 font-mono w-full focus:outline-none uppercase"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400 font-bold uppercase">Background</span>
                <div className="flex items-center gap-2 bg-zinc-800 p-1.5 rounded-lg border border-white/10">
                  <input
                    type="color"
                    aria-label="Custom Background Color"
                    value={normalizeHex6(common.customBg, '#14121A').toLowerCase()}
                    onChange={(e) => updateCommon({ customBg: e.target.value.toUpperCase() })}
                    className="w-7 h-6 rounded cursor-pointer bg-transparent border-none shrink-0"
                  />
                  <input
                    type="text"
                    aria-label="Custom Background Hex"
                    maxLength={7}
                    value={common.customBg}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^#?[0-9a-fA-F]{6}$/.test(v.trim())) {
                        updateCommon({ customBg: normalizeHex6(v, common.customBg) });
                      } else {
                        updateCommon({ customBg: v.toUpperCase() });
                      }
                    }}
                    onBlur={() =>
                      updateCommon({
                        customBg: normalizeHex6(common.customBg, '#14121A'),
                      })
                    }
                    className="bg-transparent border-none text-[10px] text-zinc-200 font-mono w-full focus:outline-none uppercase"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updateCommon({ customAccent: '#E8A33D', customBg: '#14121A' })}
              className="w-full py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-white/5 text-[10px] font-medium text-zinc-300 flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw size={11} /> Reset Custom Theme Colors
            </button>
          </div>
        )}
      </div>

      {/* Backdrop Mode & Cover Blur */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Backdrop Mode</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateCommon({ backdropMode: 'theme' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              common.backdropMode === 'theme'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Theme + Blur
          </button>
          <button
            type="button"
            onClick={() => updateCommon({ backdropMode: 'app_background' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              common.backdropMode === 'app_background'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            App Background
          </button>
        </div>

        {common.backdropMode === 'theme' ? (
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
                Background Blur
              </span>
              <span className="text-[10px] text-zinc-400 font-mono">{common.bgBlur}%</span>
            </div>
            <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
              <input
                type="range"
                aria-label="Special Preset Background Blur"
                min={0}
                max={100}
                step={5}
                value={common.bgBlur}
                onChange={(e) => updateCommon({ bgBlur: Number(e.target.value) })}
                className={SPECIAL_SLIDER_CLASS}
              />
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-zinc-500 leading-relaxed px-1">
            Uses the Background Source below (Timeline, Custom Image/Video, or Three.js 3D scene) behind this layout.
          </p>
        )}
      </div>

      {/* Video as Cover toggle */}
      {hasVideoTrack && (
        <SpecialToggleRow
          label="Use Video as Cover"
          description="Play live video inside the cover slot"
          checked={common.videoCover}
          onChange={(val) => updateCommon({ videoCover: val })}
        />
      )}

      {/* Typography & Custom Font */}
      <div className="space-y-2">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1 flex items-center gap-1.5">
          <Type size={12} /> Typography &amp; Font
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {FONT_PRESET_OPTIONS.map((f) => {
            const isSelected = common.fontPreset === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => updateCommon({ fontPreset: f.id })}
                style={f.id !== 'app' ? { fontFamily: f.family } : undefined}
                className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg border text-xs transition-all text-left ${
                  f.id === 'app' ? 'col-span-2' : ''
                } ${
                  isSelected
                    ? 'bg-purple-600/40 border-purple-500 text-white font-semibold shadow-[0_0_10px_rgba(147,51,234,0.25)]'
                    : 'bg-zinc-800/50 border-white/5 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                }`}
              >
                <span className="truncate">
                  {f.id === 'app' && customFontName ? `Custom: ${customFontName}` : f.label}
                </span>
                {isSelected && <Check size={12} className="text-purple-200 shrink-0" />}
              </button>
            );
          })}
        </div>

        <input
          ref={fontInputRef}
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          onChange={(e) => {
            onFontUpload(e);
            updateCommon({ fontPreset: 'app' });
          }}
          className="hidden"
        />
        {customFontName ? (
          <div className="flex items-center gap-2 bg-zinc-800/50 border border-purple-500/30 rounded-lg px-3 py-2">
            <Type size={14} className="text-purple-400 shrink-0" />
            <span className="text-xs text-purple-300 font-medium truncate flex-1">{customFontName}</span>
            <button
              type="button"
              onClick={() => fontInputRef.current?.click()}
              className="text-[10px] px-2 py-1 rounded bg-zinc-700 text-zinc-300 hover:bg-zinc-600 transition-colors"
            >
              Change
            </button>
            <button
              type="button"
              onClick={() => {
                onClearCustomFont();
                if (common.fontPreset === 'app') updateCommon({ fontPreset: 'space' });
              }}
              className="p-1 text-zinc-500 hover:text-red-400 transition-colors"
              title="Remove custom font"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fontInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 bg-zinc-800/50 border border-dashed border-white/10 hover:border-purple-500/50 rounded-lg px-3 py-2.5 text-zinc-400 hover:text-purple-300 transition-colors"
          >
            <Upload size={14} />
            <span className="text-xs">Upload Custom Font (.ttf, .otf, .woff2)</span>
          </button>
        )}
      </div>

      {/* Text Size */}
      <div className="space-y-2">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Text Size</span>
          <span className="text-[10px] text-zinc-400 font-mono">{Math.round(currentScale * 100)}%</span>
        </div>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          {[
            { id: 'sm', label: 'Small', scale: 0.85 },
            { id: 'md', label: 'Normal', scale: 1.0 },
            { id: 'lg', label: 'Large', scale: 1.2 },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setConfig(applyFontSizeScaleChange(config, s.scale))}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeSizeChip === s.id
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-zinc-800 border border-white/10 rounded-lg px-2 py-1.5">
          <span className="text-zinc-500">
            <Type size={12} />
          </span>
          <input
            type="range"
            aria-label="Special Preset Font Scale"
            min={0.5}
            max={2.0}
            step={0.05}
            value={currentScale}
            onChange={(e) => setConfig(applyFontSizeScaleChange(config, parseFloat(e.target.value)))}
            className={SPECIAL_SLIDER_CLASS}
          />
          <span className="text-zinc-300">
            <Type size={16} />
          </span>
        </div>
      </div>

      {showAlignment && (
        <div className="space-y-1.5">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Alignment</span>
          <div className="flex bg-zinc-800 rounded-lg p-1 border border-white/5 gap-1">
            {(['left', 'center', 'right'] as const).map((al) => (
              <button
                key={al}
                type="button"
                onClick={() => setConfig({ ...config, textAlign: al })}
                className={`flex-1 py-1.5 rounded-md text-[10px] font-bold uppercase transition-all ${
                  config.textAlign === al
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                }`}
              >
                {al}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
