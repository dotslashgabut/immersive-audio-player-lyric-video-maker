import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AudioMetadata, LyricLine, RenderConfig, VideoPreset } from '../types';
import { preloadFontsForRender } from '../utils/fonts';
import {
  computeWindowBarsFromAudioBuffer,
  getOrAnalyzeTrackAudio,
  SPECIAL_VIDEO_BUCKETS,
  type AnalyzedTrackAudio,
} from './audioAnalysis';
import { getSpecialPreset } from './index';
import { getCommonConfig, shiftLyricsWithWords } from './shared';

interface SpecialPresetPreviewProps {
  preset: VideoPreset;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  currentAudioFile: File | null;
  audioSrc: string | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  lyrics: LyricLine[];
  lyricOffset: number;
  metadata: AudioMetadata;
  renderConfig: RenderConfig;
  customFontName: string | null;
  canvasWidth: number;
  canvasHeight: number;
  isFullscreen: boolean;
}

export const SpecialPresetPreview: React.FC<SpecialPresetPreviewProps> = ({
  preset,
  audioRef,
  currentAudioFile,
  audioSrc,
  currentTime,
  duration,
  isPlaying,
  lyrics,
  lyricOffset,
  metadata,
  renderConfig,
  customFontName,
  canvasWidth,
  canvasHeight,
  isFullscreen,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });

  // Track the actual displayed size (CSS px); also reacts to F11 / browser fullscreen / zoom.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setBoxSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);
  const smoothBarsRef = useRef<Float32Array>(new Float32Array(SPECIAL_VIDEO_BUCKETS));

  const [coverImgState, setCoverImgState] = useState<{
    img: HTMLImageElement | null;
    w: number;
    h: number;
    key: string;
  }>({ img: null, w: 0, h: 0, key: '' });

  const coverVideoRef = useRef<HTMLVideoElement | null>(null);
  const [coverVideoReadyTick, setCoverVideoReadyTick] = useState(0);

  const [analyzedAudio, setAnalyzedAudio] = useState<AnalyzedTrackAudio | null>(null);
  const [assetsTick, setAssetsTick] = useState(0);

  const shiftedLyrics = useMemo(
    () => shiftLyricsWithWords(lyrics, lyricOffset),
    [lyrics, lyricOffset]
  );

  // Load still cover image or video cover
  useEffect(() => {
    const url = metadata.coverUrl;
    const isVideo = metadata.backgroundType === 'video';

    if (!url) {
      setCoverImgState({ img: null, w: 0, h: 0, key: '' });
      if (coverVideoRef.current) {
        try {
          coverVideoRef.current.pause();
          coverVideoRef.current.removeAttribute('src');
        } catch {
          // ignore
        }
        coverVideoRef.current = null;
      }
      return;
    }

    if (isVideo) {
      let cancelled = false;
      const vid = document.createElement('video');
      vid.crossOrigin = 'anonymous';
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      vid.loop = true;

      vid.onloadeddata = () => {
        if (cancelled) return;
        coverVideoRef.current = vid;
        setCoverImgState({ img: null, w: vid.videoWidth || 0, h: vid.videoHeight || 0, key: url });
        setCoverVideoReadyTick(n => n + 1);
      };
      vid.src = url;

      return () => {
        cancelled = true;
        try {
          vid.pause();
          vid.removeAttribute('src');
        } catch {
          // ignore
        }
        if (coverVideoRef.current === vid) coverVideoRef.current = null;
      };
    } else {
      if (coverVideoRef.current) {
        try {
          coverVideoRef.current.pause();
          coverVideoRef.current.removeAttribute('src');
        } catch {
          // ignore
        }
        coverVideoRef.current = null;
      }

      let cancelled = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        setCoverImgState({
          img,
          w: img.naturalWidth || img.width,
          h: img.naturalHeight || img.height,
          key: url,
        });
      };
      img.onerror = () => {
        if (cancelled) return;
        setCoverImgState({ img: null, w: 0, h: 0, key: '' });
      };
      img.src = url;

      return () => {
        cancelled = true;
      };
    }
  }, [metadata.coverUrl, metadata.backgroundType]);

  // Decode audio buffer once per track for waveform peaks & live bars
  useEffect(() => {
    let cancelled = false;
    const key = currentAudioFile
      ? `${currentAudioFile.name}:${currentAudioFile.size}:${currentAudioFile.lastModified}`
      : audioSrc || '';
    const source = currentAudioFile || audioSrc;

    if (!key || !source) {
      setAnalyzedAudio(null);
      return;
    }

    getOrAnalyzeTrackAudio(key, source).then(res => {
      if (!cancelled) {
        setAnalyzedAudio(res);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentAudioFile, audioSrc]);

  // Preload custom preset assets (e.g., Bubble Game PNG/SVG icons)
  useEffect(() => {
    let cancelled = false;
    const def = getSpecialPreset(preset);
    if (def?.preloadAssets) {
      def.preloadAssets(renderConfig).then(() => {
        if (!cancelled) setAssetsTick(n => n + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [preset, renderConfig.specialPresets]);

  // Sync video cover playback state
  useEffect(() => {
    const vid = coverVideoRef.current;
    if (!vid) return;
    const common = getCommonConfig(renderConfig);
    if (!common.videoCover) {
      if (!vid.paused) vid.pause();
      return;
    }
    const targetT = audioRef.current?.currentTime ?? currentTime;
    const vDur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    const syncedT = vDur > 0 ? targetT % vDur : targetT;
    if (Math.abs(vid.currentTime - syncedT) > 0.25) {
      try {
        vid.currentTime = syncedT;
      } catch {
        // ignore
      }
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [isPlaying, currentTime, renderConfig.specialPresets?.common?.videoCover, coverVideoReadyTick, audioRef]);

  // Preview resolution (keeps exact aspect ratio while staying lightweight for 60fps+)
  const { pw, ph } = useMemo(() => {
    // Match the real on-screen size in device pixels (works for the app's fullscreen button, browser F11,
    // zoom, and window resizing) so the canvas isn't upscaled/downscaled by CSS (the cause of the soft look).
    const dpr = Math.max(1, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    let maxEdge = Math.round((isFullscreen ? 1440 : 960) * Math.min(2, dpr));
    if (boxSize.w > 0 && boxSize.h > 0) {
      const fit = Math.min(boxSize.w / Math.max(1, canvasWidth), boxSize.h / Math.max(1, canvasHeight));
      const targetEdge = Math.round(fit * Math.max(canvasWidth, canvasHeight) * dpr);
      maxEdge = Math.min(2560, Math.max(480, targetEdge));
    }
    const scale = Math.min(1, maxEdge / Math.max(1, canvasWidth, canvasHeight));
    let w = Math.max(2, Math.round(canvasWidth * scale));
    let h = Math.max(2, Math.round(canvasHeight * scale));
    if (w % 2 !== 0) w -= 1;
    if (h % 2 !== 0) h -= 1;
    return { pw: w, ph: h };
  }, [canvasWidth, canvasHeight, isFullscreen, boxSize.w, boxSize.h]);

  // Latest state ref for 60fps animation loop without restarting rAF on every currentTime tick
  const latestRef = useRef({
    preset,
    currentTime,
    duration,
    shiftedLyrics,
    metadata,
    renderConfig,
    customFontName,
    coverImgState,
    analyzedAudio,
    pw,
    ph,
  });

  latestRef.current = {
    preset,
    currentTime,
    duration,
    shiftedLyrics,
    metadata,
    renderConfig,
    customFontName,
    coverImgState,
    analyzedAudio,
    pw,
    ph,
  };

  const drawSingleFrame = (tOverride?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const snap = latestRef.current;
    const presetDef = getSpecialPreset(snap.preset);
    if (!presetDef) return;

    if (canvas.width !== snap.pw || canvas.height !== snap.ph) {
      canvas.width = snap.pw;
      canvas.height = snap.ph;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const t = tOverride !== undefined ? tOverride : (audioRef.current?.currentTime ?? snap.currentTime);
    const effDuration =
      snap.duration > 0
        ? snap.duration
        : snap.analyzedAudio?.audioBuffer.duration || 0;

    let liveBars: Float32Array | null = null;
    if (snap.analyzedAudio?.audioBuffer) {
      liveBars = computeWindowBarsFromAudioBuffer(
        snap.analyzedAudio.audioBuffer,
        t,
        SPECIAL_VIDEO_BUCKETS,
        isPlaying ? smoothBarsRef.current : undefined
      );
    }

    const common = getCommonConfig(snap.renderConfig);
    const useAppBg = common.backdropMode === 'app_background';
    ctx.clearRect(0, 0, snap.pw, snap.ph);

    const vidCover = coverVideoRef.current;
    const coverImgSource: CanvasImageSource | null =
      snap.coverImgState.img || (vidCover && vidCover.videoWidth > 0 ? vidCover : null);
    const cw = snap.coverImgState.img
      ? snap.coverImgState.w
      : vidCover?.videoWidth || 0;
    const ch = snap.coverImgState.img
      ? snap.coverImgState.h
      : vidCover?.videoHeight || 0;

    presetDef.renderFrame({
      ctx,
      width: snap.pw,
      height: snap.ph,
      time: t,
      duration: effDuration,
      lyrics: snap.shiftedLyrics,
      metadata: snap.metadata,
      renderConfig: snap.renderConfig,
      customFontName: snap.customFontName,
      coverImg: coverImgSource,
      coverImgWidth: cw,
      coverImgHeight: ch,
      coverCacheKey: snap.coverImgState.key,
      coverVideo: vidCover,
      staticPeaks: snap.analyzedAudio?.staticPeaks || null,
      liveBars,
      audioInfoLine: snap.analyzedAudio?.audioInfoLine || '',
      hasCustomBackdropDrawn: useAppBg,
    });
  };

  // Native refresh-rate rAF loop while playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const loop = () => {
      drawSingleFrame(audioRef.current?.currentTime);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioRef]);

  // Immediate redraw on static changes (pause, seek, config, lyrics, cover, resize, font load)
  useEffect(() => {
    drawSingleFrame();
  }, [
    preset,
    currentTime,
    duration,
    isPlaying,
    shiftedLyrics,
    metadata,
    renderConfig,
    customFontName,
    coverImgState,
    analyzedAudio,
    pw,
    ph,
    assetsTick,
    coverVideoReadyTick,
  ]);

  // Preload local WOFF2 / custom web font subsets and redraw once ready
  useEffect(() => {
    let cancelled = false;
    preloadFontsForRender({
      preset,
      renderConfig,
      lyrics: shiftedLyrics,
      metadata,
    }).then(() => {
      if (!cancelled) drawSingleFrame();
    });
    return () => {
      cancelled = true;
    };
  }, [preset, customFontName, shiftedLyrics, metadata.title, metadata.artist, renderConfig.fontFamily, renderConfig.specialPresets?.common?.fontPreset]);

  const common = getCommonConfig(renderConfig);
  const useAppBg = common.backdropMode === 'app_background';

  return (
    <div
      ref={boxRef}
      className={`w-full h-full flex items-center justify-center overflow-hidden ${
        useAppBg ? 'bg-transparent' : 'bg-black/80'
      }`}
    >
      <canvas
        ref={canvasRef}
        width={pw}
        height={ph}
        className="w-full h-full object-contain pointer-events-none select-none shadow-2xl"
        style={{ fontFeatureSettings: '"calt" 1', fontVariantLigatures: 'contextual' }}
      />
    </div>
  );
};

export default SpecialPresetPreview;
