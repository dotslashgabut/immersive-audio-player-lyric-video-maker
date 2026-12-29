export const SPECIAL_VIDEO_BUCKETS = 56;

export interface AnalyzedTrackAudio {
  audioBuffer: AudioBuffer;
  staticPeaks: Float32Array;
  audioInfoLine: string;
}

const analysisCache = new Map<string, Promise<AnalyzedTrackAudio | null>>();
const MAX_CACHE_ENTRIES = 6;
const blobIdentityMap = new WeakMap<Blob, number>();
let nextBlobIdentity = 1;

/**
 * Produces a stable, collision-free cache key for any audio/video `File | Blob | string` source.
 * Uses a `WeakMap` identity tag for `File`/`Blob` instances so two distinct files that happen to
 * share the same filename/size/timestamp (or virtual recorded/converted `File` objects) never
 * collide in the decoded-audio or acoustic-feature caches.
 */
export function resolveTrackAudioCacheKey(
  source: File | Blob | string | null | undefined,
  fallbackKey?: string | null
): string {
  if (!source) return fallbackKey || '';
  if (typeof source === 'string') return source;
  let id = blobIdentityMap.get(source);
  if (!id) {
    id = nextBlobIdentity++;
    blobIdentityMap.set(source, id);
  }
  const name = 'name' in source && typeof source.name === 'string' ? source.name : 'blob';
  const lastMod = 'lastModified' in source && typeof source.lastModified === 'number' ? source.lastModified : 0;
  return `blob#${id}:${name}:${source.size}:${lastMod}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computePeaksFromAudioBuffer(
  audioBuffer: AudioBuffer,
  buckets: number = SPECIAL_VIDEO_BUCKETS
): Float32Array {
  const ch0 = audioBuffer.getChannelData(0);
  let data: Float32Array = ch0;
  if (audioBuffer.numberOfChannels > 1) {
    const ch1 = audioBuffer.getChannelData(1);
    const merged = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) {
      merged[i] = (ch0[i] + ch1[i]) * 0.5;
    }
    data = merged;
  }

  const blockSize = Math.max(1, Math.floor(data.length / buckets));
  const peaks = new Float32Array(buckets);
  let peakMax = 0;

  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const lim = Math.min(data.length, start + blockSize);
    let max = 0;
    for (let j = start; j < lim; j++) {
      const v = Math.abs(data[j]);
      if (v > max) max = v;
    }
    peaks[i] = max;
    if (max > peakMax) peakMax = max;
  }

  if (peakMax <= 0) peakMax = 1;
  for (let i = 0; i < buckets; i++) {
    peaks[i] = peaks[i] / peakMax;
  }
  return peaks;
}

export function computeWindowBarsFromAudioBuffer(
  audioBuffer: AudioBuffer,
  frameCenterSec: number,
  buckets: number = SPECIAL_VIDEO_BUCKETS,
  smoothOut?: Float32Array
): Float32Array {
  const out = smoothOut && smoothOut.length === buckets ? smoothOut : new Float32Array(buckets);
  const sr = audioBuffer.sampleRate;
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
  const windowSec = 0.04;
  const totalSamples = Math.max(buckets, Math.round(windowSec * sr));
  const maxSample = ch0.length;
  const startSample = clamp(
    Math.round(frameCenterSec * sr - totalSamples / 2),
    0,
    Math.max(0, maxSample - totalSamples)
  );
  const blockSize = Math.max(1, Math.floor(totalSamples / buckets));

  for (let i = 0; i < buckets; i++) {
    const s0 = startSample + i * blockSize;
    const s1 = Math.min(maxSample, s0 + blockSize);
    let max = 0;
    for (let j = s0; j < s1; j++) {
      const v = ch1 ? Math.abs((ch0[j] + ch1[j]) * 0.5) : Math.abs(ch0[j]);
      if (v > max) max = v;
    }
    const target = clamp(Math.pow(max * 2.1, 0.8), 0, 1);
    if (smoothOut) {
      out[i] += (target - out[i]) * 0.42;
    } else {
      out[i] = target;
    }
  }
  return out;
}

export function computeBarsFromByteData(
  frequencyData?: Uint8Array<ArrayBufferLike> | null,
  waveformData?: Uint8Array<ArrayBufferLike> | null,
  buckets: number = SPECIAL_VIDEO_BUCKETS
): Float32Array | null {
  if (waveformData && waveformData.length > 0) {
    const out = new Float32Array(buckets);
    const blockSize = Math.max(1, Math.floor(waveformData.length / buckets));
    for (let i = 0; i < buckets; i++) {
      const start = i * blockSize;
      const lim = Math.min(waveformData.length, start + blockSize);
      let max = 0;
      for (let j = start; j < lim; j++) {
        const v = Math.abs(waveformData[j] - 128) / 128;
        if (v > max) max = v;
      }
      out[i] = clamp(Math.pow(max * 2.1, 0.8), 0, 1);
    }
    return out;
  }

  if (frequencyData && frequencyData.length > 0) {
    const out = new Float32Array(buckets);
    const usableLen = Math.max(1, Math.floor(frequencyData.length * 0.75));
    for (let i = 0; i < buckets; i++) {
      const idx = Math.min(usableLen - 1, Math.floor((i / buckets) * usableLen));
      out[i] = clamp((frequencyData[idx] / 255) * 1.15, 0, 1);
    }
    return out;
  }

  return null;
}

function guessFormatLabel(file: File | Blob | null | undefined, fallbackName?: string): string {
  const name = (file && 'name' in file ? file.name : fallbackName) || '';
  const mime = file?.type || '';
  const extMatch = /\.([a-z0-9]+)$/i.exec(name);
  const ext = extMatch ? extMatch[1].toUpperCase() : '';
  const known: Record<string, string> = {
    MP3: 'MP3',
    WAV: 'WAV',
    WAVE: 'WAV',
    OGG: 'OGG',
    OGA: 'OGG',
    FLAC: 'FLAC',
    M4A: 'M4A',
    AAC: 'AAC',
    WEBM: 'WEBM',
    OPUS: 'OPUS',
    MP4: 'MP4',
    M4V: 'MP4',
    MOV: 'MOV',
    MKV: 'MKV',
    OGV: 'OGG',
    '3GP': '3GP',
  };
  const isVideo = mime.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|3gp|ogv)$/i.test(name);
  let base = known[ext];
  if (!base) {
    const sub = mime.split('/')[1];
    base = sub ? sub.replace('x-', '').toUpperCase() : isVideo ? '' : 'AUDIO';
  }
  return isVideo ? `${base ? base + ' ' : ''}video` : base;
}

export function formatAudioBufferSpec(
  file: File | Blob | null | undefined,
  audioBuffer: AudioBuffer,
  fallbackName?: string
): string {
  const formatLabel = guessFormatLabel(file, fallbackName);
  const parts = [formatLabel, `${Math.round(audioBuffer.sampleRate / 1000)} kHz`];
  const isVideo = (file?.type || '').startsWith('video/');
  if (!isVideo && file && file.size > 0 && audioBuffer.duration > 0) {
    const kbps = Math.max(1, Math.round((file.size * 8) / audioBuffer.duration / 1000));
    parts.push(`${kbps} kbps`);
  }
  parts.push(audioBuffer.numberOfChannels >= 2 ? 'Stereo' : 'Mono');
  return parts.filter(Boolean).join(', ');
}

export function createFallbackPeaks(buckets: number = SPECIAL_VIDEO_BUCKETS): Float32Array {
  const peaks = new Float32Array(buckets);
  for (let i = 0; i < buckets; i++) {
    const x = i / Math.max(1, buckets - 1);
    const env = Math.sin(x * Math.PI);
    const r = Math.abs(Math.sin(i * 1.73 + 0.5) * 0.55 + Math.cos(i * 0.89) * 0.35);
    peaks[i] = clamp(0.18 + env * 0.72 * clamp(r, 0.25, 1), 0.14, 0.96);
  }
  return peaks;
}

export function getOrAnalyzeTrackAudio(
  cacheKey: string,
  source: File | Blob | string | null | undefined
): Promise<AnalyzedTrackAudio | null> {
  if (!source) return Promise.resolve(null);
  const effectiveKey = resolveTrackAudioCacheKey(source, cacheKey);
  if (!effectiveKey) return Promise.resolve(null);

  const existing = analysisCache.get(effectiveKey);
  if (existing) {
    analysisCache.delete(effectiveKey);
    analysisCache.set(effectiveKey, existing);
    return existing;
  }

  const task = (async (): Promise<AnalyzedTrackAudio | null> => {
    let tempCtx: AudioContext | null = null;
    try {
      let arrayBuffer: ArrayBuffer;
      let blobRef: File | Blob | null = null;
      if (typeof source === 'string') {
        const res = await fetch(source);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        blobRef = await res.blob();
        arrayBuffer = await blobRef.arrayBuffer();
      } else {
        blobRef = source;
        arrayBuffer = await source.arrayBuffer();
      }

      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      tempCtx = new AC();
      const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
      const staticPeaks = computePeaksFromAudioBuffer(audioBuffer, SPECIAL_VIDEO_BUCKETS);
      const audioInfoLine = formatAudioBufferSpec(blobRef, audioBuffer);
      return { audioBuffer, staticPeaks, audioInfoLine };
    } catch (err) {
      console.warn('[SpecialPresets] Audio analysis fallback:', err);
      // Evict failed / transient rejections (e.g. revoked blob URL or busy decoder) so retries work
      if (analysisCache.get(effectiveKey) === task) {
        analysisCache.delete(effectiveKey);
      }
      return null;
    } finally {
      if (tempCtx) {
        try {
          await tempCtx.close();
        } catch {
          // ignore
        }
      }
    }
  })();

  while (analysisCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey === undefined) break;
    analysisCache.delete(oldestKey);
  }
  analysisCache.set(effectiveKey, task);
  return task;
}
