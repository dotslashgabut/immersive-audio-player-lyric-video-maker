import { LyricLine, LyricWord, RenderConfig } from '../types';
import { getOrAnalyzeTrackAudio } from '../specialPresets/audioAnalysis';

export type TimestampPredictScope = 'unsynced-only' | 'unsynced-and-words' | 'force-all';
export type TimestampPredictProfile = 'auto' | 'music' | 'speech';
export type TimestampPredictGranularity = 'word' | 'line';

export interface TimestampPredictOptions {
  scope?: TimestampPredictScope;
  profile?: TimestampPredictProfile;
  granularity?: TimestampPredictGranularity;
  sensitivity?: number; // 0.1 to 1.0 (default 0.5)
  leadOffset?: number; // -1.0 to +1.0 sec (default -0.05)
  respectStructure?: boolean; // default true
}

export interface TimestampPredictionMeta {
  status: 'idle' | 'analyzing' | 'ready' | 'skipped-synced' | 'error';
  mode: 'predicted-full' | 'upgraded-words' | 'passthrough-synced' | 'none';
  effectiveProfile?: 'music' | 'speech';
  confidence: number; // 0..100
  lineCount: number;
  wordCount: number;
  introSec: number;
  outroStartSec: number;
  durationSec: number;
  vocalRegionCount: number;
  vocalCoveragePct: number;
  computeTimeMs: number;
  note?: string;
}

export interface TimestampPredictionResult {
  lyrics: LyricLine[];
  meta: TimestampPredictionMeta;
}

export interface AcousticFeatureTrack {
  duration: number;
  hopSec: number;
  numFrames: number;
  isStereo: boolean;
  detectedProfile: 'music' | 'speech';
  logVocEnergy: Float32Array;
  vocalBandRatio: Float32Array;
  tonality: Float32Array;
  flux: Float32Array;
  centerRatio: Float32Array;
  modulation: Float32Array;
  energyGate: Float32Array;
}

const MAX_FEATURE_CACHE = 8;
const featureCache = new Map<string, Promise<AcousticFeatureTrack | null>>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundMs(sec: number): number {
  return Math.round(Math.max(0, sec) * 1000) / 1000;
}

/**
 * Extract TimestampPredictOptions cleanly from RenderConfig.
 */
export function getTimestampPredictOptionsFromConfig(
  config?: RenderConfig | null
): TimestampPredictOptions {
  return {
    scope: config?.timestampPredictScope || 'unsynced-only',
    profile: config?.timestampPredictProfile || 'auto',
    granularity: config?.timestampPredictGranularity || 'word',
    sensitivity:
      config?.timestampPredictSensitivity !== undefined && Number.isFinite(config.timestampPredictSensitivity)
        ? clamp(config.timestampPredictSensitivity, 0.1, 1.0)
        : 0.5,
    leadOffset:
      config?.timestampPredictLeadOffset !== undefined && Number.isFinite(config.timestampPredictLeadOffset)
        ? clamp(config.timestampPredictLeadOffset, -1.0, 1.0)
        : -0.05,
    respectStructure: config?.timestampPredictRespectStructure !== false,
  };
}

/**
 * Checks whether a parsed lyric list has no real timestamps (all lines sit at 0).
 */
export function isLyricsUnsynced(lyrics: LyricLine[]): boolean {
  if (!lyrics || lyrics.length === 0) return false;
  const contentLines = lyrics.filter(l => l.text.trim().length > 0);
  if (contentLines.length === 0) return false;

  return contentLines.every(line => {
    const lineZero =
      line.time === 0 && (line.endTime === undefined || line.endTime === 0);
    if (!lineZero) return false;
    if (line.words && line.words.length > 0) {
      return line.words.every(w => w.startTime === 0 && w.endTime === 0);
    }
    return true;
  });
}

/**
 * Checks whether any content line already carries real word-level timings.
 */
export function hasWordLevelTiming(lyrics: LyricLine[]): boolean {
  if (!lyrics || lyrics.length === 0) return false;
  return lyrics.some(
    l =>
      l.text.trim().length > 0 &&
      Array.isArray(l.words) &&
      l.words.length > 1 &&
      l.words.some(w => w.endTime > w.startTime + 0.01)
  );
}

/**
 * Determines whether prediction should run on these lyrics given the configured scope.
 */
export function shouldPredictLyrics(
  lyrics: LyricLine[],
  scope: TimestampPredictScope = 'unsynced-only'
): 'full' | 'words-only' | 'skip' {
  if (!lyrics || !lyrics.some(l => l.text.trim().length > 0)) return 'skip';
  const unsynced = isLyricsUnsynced(lyrics);
  if (scope === 'force-all') return 'full';
  if (unsynced) return 'full';
  if (scope === 'unsynced-and-words' && !hasWordLevelTiming(lyrics)) {
    return 'words-only';
  }
  return 'skip';
}

// ============================================================================
// 1. FAST IN-PLACE RADIX-2 COOLEY-TUKEY FFT
// ============================================================================

const fftTableCache = new Map<
  number,
  {
    bitRev: Uint32Array;
    cosTable: Float32Array;
    sinTable: Float32Array;
    hann: Float32Array;
  }
>();

function getFftTables(n: number) {
  let cached = fftTableCache.get(n);
  if (cached) return cached;

  const bits = Math.round(Math.log2(n));
  const bitRev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const half = n >> 1;
  const cosTable = new Float32Array(half);
  const sinTable = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    const angle = (-2 * Math.PI * i) / n;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }

  const hann = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }

  cached = { bitRev, cosTable, sinTable, hann };
  fftTableCache.set(n, cached);
  return cached;
}

function runFftInPlace(
  re: Float32Array,
  im: Float32Array,
  bitRev: Uint32Array,
  cosTable: Float32Array,
  sinTable: Float32Array
): void {
  const n = re.length;
  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const tableStep = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < halfSize; j++, k += tableStep) {
        const idx1 = i + j;
        const idx2 = idx1 + halfSize;
        const cos = cosTable[k];
        const sin = sinTable[k];
        const tRe = re[idx2] * cos - im[idx2] * sin;
        const tIm = re[idx2] * sin + im[idx2] * cos;
        re[idx2] = re[idx1] - tRe;
        im[idx2] = im[idx1] - tIm;
        re[idx1] += tRe;
        im[idx1] += tIm;
      }
    }
  }
}

// ============================================================================
// 2. ACOUSTIC FEATURE EXTRACTION (Vocal Formants, Harmonicity, Modulation, M/S)
// ============================================================================

function computePercentile(arr: Float32Array, q: number): number {
  if (arr.length === 0) return 0;
  // Subsample if large for O(1) percentile estimation
  const maxSamples = 4096;
  const step = Math.max(1, Math.floor(arr.length / maxSamples));
  const sample: number[] = [];
  for (let i = 0; i < arr.length; i += step) {
    sample.push(arr[i]);
  }
  sample.sort((a, b) => a - b);
  const idx = clamp(Math.floor(q * (sample.length - 1)), 0, sample.length - 1);
  return sample[idx];
}

function normalizeByPercentiles(
  src: Float32Array,
  lowQ = 0.12,
  highQ = 0.92
): Float32Array {
  const n = src.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  const pLow = computePercentile(src, lowQ);
  const pHigh = computePercentile(src, highQ);
  const span = pHigh - pLow;
  if (span <= 1e-7) {
    out.fill(0.5);
    return out;
  }
  for (let i = 0; i < n; i++) {
    out[i] = clamp((src[i] - pLow) / span, 0, 1);
  }
  return out;
}

function smoothCurve(src: Float32Array, radius: number): Float32Array {
  const n = src.length;
  const out = new Float32Array(n);
  if (n === 0 || radius <= 0) {
    out.set(src);
    return out;
  }
  // Triangular kernel smoothing
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let wSum = 0;
    const jStart = Math.max(0, i - radius);
    const jEnd = Math.min(n - 1, i + radius);
    for (let j = jStart; j <= jEnd; j++) {
      const w = radius + 1 - Math.abs(j - i);
      sum += src[j] * w;
      wSum += w;
    }
    out[i] = wSum > 0 ? sum / wSum : src[i];
  }
  return out;
}

function downsampleChannel(
  ch0: Float32Array,
  ch1: Float32Array | null,
  srcRate: number,
  targetRate: number
): { mono: Float32Array; side: Float32Array | null } {
  const ratio = srcRate / targetRate;
  const targetLen = Math.max(1, Math.floor(ch0.length / ratio));
  const mono = new Float32Array(targetLen);
  const side = ch1 ? new Float32Array(targetLen) : null;

  if (ratio <= 1.01) {
    for (let i = 0; i < targetLen; i++) {
      const idx = Math.min(ch0.length - 1, Math.floor(i * ratio));
      if (ch1 && side) {
        mono[i] = (ch0[idx] + ch1[idx]) * 0.5;
        side[i] = (ch0[idx] - ch1[idx]) * 0.5;
      } else {
        mono[i] = ch0[idx];
      }
    }
    return { mono, side };
  }

  // Box-averaged decimation acts as fast anti-alias low-pass filter
  for (let i = 0; i < targetLen; i++) {
    const s0 = Math.floor(i * ratio);
    const s1 = Math.min(ch0.length, Math.max(s0 + 1, Math.floor((i + 1) * ratio)));
    let mSum = 0;
    let sSum = 0;
    const count = s1 - s0;
    if (ch1 && side) {
      for (let j = s0; j < s1; j++) {
        mSum += (ch0[j] + ch1[j]) * 0.5;
        sSum += (ch0[j] - ch1[j]) * 0.5;
      }
      mono[i] = mSum / count;
      side[i] = sSum / count;
    } else {
      for (let j = s0; j < s1; j++) {
        mSum += ch0[j];
      }
      mono[i] = mSum / count;
    }
  }
  return { mono, side };
}

/**
 * Extracts compact 20ms/40ms acoustic features from a decoded AudioBuffer (or raw PCM arrays for tests).
 */
export async function extractAcousticFeaturesFromPCM(
  ch0: Float32Array,
  ch1: Float32Array | null,
  sampleRate: number,
  duration: number,
  signal?: AbortSignal
): Promise<AcousticFeatureTrack> {
  const targetSr = duration > 900 ? 8000 : 16000;
  const fftSize = targetSr === 16000 ? 512 : 256;
  const hopSize = 320; // 20ms @ 16kHz, 40ms @ 8kHz
  const hopSec = hopSize / targetSr;

  const { mono, side } = downsampleChannel(ch0, ch1, sampleRate, targetSr);
  const isStereo = Boolean(side);

  // 1st-order high-pass filter (~200 Hz) for mid/side center ratio so centered kick/sub-bass doesn't masquerade as vocals
  let monoHp: Float32Array | null = null;
  let sideHp: Float32Array | null = null;
  if (side) {
    monoHp = new Float32Array(mono.length);
    sideHp = new Float32Array(side.length);
    const alpha = targetSr === 16000 ? 0.92 : 0.85;
    let prevInM = 0;
    let prevOutM = 0;
    let prevInS = 0;
    let prevOutS = 0;
    for (let i = 0; i < mono.length; i++) {
      const ym = alpha * (prevOutM + mono[i] - prevInM);
      prevInM = mono[i];
      prevOutM = ym;
      monoHp[i] = ym;

      const ys = alpha * (prevOutS + side[i] - prevInS);
      prevInS = side[i];
      prevOutS = ys;
      sideHp[i] = ys;
    }
  }

  const numFrames = Math.max(1, Math.floor((mono.length - fftSize) / hopSize) + 1);
  const logVocEnergy = new Float32Array(numFrames);
  const logTotalEnergy = new Float32Array(numFrames);
  const vocalBandRatio = new Float32Array(numFrames);
  const tonality = new Float32Array(numFrames);
  const flux = new Float32Array(numFrames);
  const centerRatio = new Float32Array(numFrames);
  const bassRatioArr = new Float32Array(numFrames);

  const { bitRev, cosTable, sinTable, hann } = getFftTables(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const halfBins = fftSize >> 1;
  const df = targetSr / fftSize; // 31.25 Hz for both 16k/512 and 8k/256

  const binLowStart = Math.max(1, Math.round(60 / df));
  const binLowEnd = Math.min(halfBins, Math.round(200 / df));
  const binVocLowStart = Math.max(binLowEnd + 1, Math.round(220 / df));
  const binVocLowEnd = Math.min(halfBins, Math.round(1000 / df));
  const binVocMidStart = Math.min(halfBins, binVocLowEnd + 1);
  const binVocMidEnd = Math.min(halfBins, Math.round(3400 / df));
  const binHighStart = Math.min(halfBins, binVocMidEnd + 1);
  const binHighEnd = Math.min(halfBins, Math.round(Math.min(7500, targetSr * 0.48) / df));
  const vocBinCount = Math.max(1, binVocMidEnd - binVocLowStart + 1);

  const prevLogMag = new Float32Array(vocBinCount);

  for (let f = 0; f < numFrames; f++) {
    if (f > 0 && f % 2000 === 0) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }

    const offset = f * hopSize;
    for (let k = 0; k < fftSize; k++) {
      const idx = offset + k;
      re[k] = idx < mono.length ? mono[idx] * hann[k] : 0;
      im[k] = 0;
    }

    runFftInPlace(re, im, bitRev, cosTable, sinTable);

    let eLow = 0;
    let eVocLow = 0;
    let eVocMid = 0;
    let eHigh = 0;
    let logPowerSum = 0;
    let powerSum = 0;
    let fluxSum = 0;

    for (let k = binLowStart; k <= binLowEnd; k++) {
      eLow += re[k] * re[k] + im[k] * im[k];
    }

    for (let k = binVocLowStart; k <= binVocMidEnd; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (k <= binVocLowEnd) {
        eVocLow += p;
      } else {
        eVocMid += p;
      }
      const safeP = p + 1e-12;
      logPowerSum += Math.log(safeP);
      powerSum += safeP;

      const logMag = Math.log1p(Math.sqrt(p) * 10);
      const localIdx = k - binVocLowStart;
      const diff = logMag - prevLogMag[localIdx];
      if (diff > 0) fluxSum += diff;
      prevLogMag[localIdx] = logMag;
    }

    for (let k = binHighStart; k <= binHighEnd; k++) {
      eHigh += re[k] * re[k] + im[k] * im[k];
    }

    const eVoc = eVocLow + 1.35 * eVocMid;
    const eTotal = eLow + eVocLow + eVocMid + eHigh + 1e-12;

    // Normalize by fftSize so log energy stays scale-consistent
    const vocRms = Math.sqrt(eVoc) / fftSize;
    const totRms = Math.sqrt(eTotal) / fftSize;
    logVocEnergy[f] = Math.log1p(vocRms * 120);
    logTotalEnergy[f] = Math.log1p(totRms * 120);
    vocalBandRatio[f] = clamp(eVoc / eTotal, 0, 1);
    bassRatioArr[f] = clamp(eLow / (eLow + eVoc + 1e-12), 0, 1);

    const geoMean = Math.exp(logPowerSum / vocBinCount);
    const arithMean = powerSum / vocBinCount;
    const sfm = arithMean > 1e-12 ? clamp(geoMean / arithMean, 0, 1) : 1;
    tonality[f] = clamp(1 - sfm, 0, 1);
    flux[f] = fluxSum / vocBinCount;

    if (monoHp && sideHp) {
      let midP = 0;
      let sideP = 0;
      const lim = Math.min(monoHp.length, offset + fftSize);
      for (let idx = offset; idx < lim; idx++) {
        midP += monoHp[idx] * monoHp[idx];
        sideP += sideHp[idx] * sideHp[idx];
      }
      centerRatio[f] = midP / (midP + sideP + 1e-12);
    } else {
      centerRatio[f] = 0.5;
    }
  }

  // Syllabic amplitude modulation (~0.44s window variance of logVocEnergy)
  const modRadius = Math.max(2, Math.round(0.22 / hopSec));
  const modulation = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const a = Math.max(0, f - modRadius);
    const b = Math.min(numFrames - 1, f + modRadius);
    const cnt = b - a + 1;
    let mean = 0;
    for (let j = a; j <= b; j++) mean += logVocEnergy[j];
    mean /= cnt;
    let varSum = 0;
    for (let j = a; j <= b; j++) {
      const d = logVocEnergy[j] - mean;
      varSum += d * d;
    }
    modulation[f] = Math.sqrt(varSum / cnt);
  }

  // Soft energy gate to suppress digital silence / room-tone artifacts
  const p92Energy = computePercentile(logVocEnergy, 0.92);
  const p15Total = computePercentile(logTotalEnergy, 0.15);
  const p85Total = computePercentile(logTotalEnergy, 0.85);
  const energyGate = new Float32Array(numFrames);
  const gateFloor = Math.max(0.015, p92Energy * 0.12);
  const gateCeil = Math.max(gateFloor + 0.02, p92Energy * 0.34);
  for (let f = 0; f < numFrames; f++) {
    energyGate[f] = clamp((logVocEnergy[f] - gateFloor) / (gateCeil - gateFloor), 0, 1);
  }

  // Auto-detect Music vs Speech profile:
  // Speech/acapella has a deep silence floor between words/phrases and lower sub-bass ratio.
  const floorRatio = p85Total > 1e-5 ? p15Total / p85Total : 0;
  let bassSum = 0;
  let activeCount = 0;
  for (let f = 0; f < numFrames; f++) {
    if (energyGate[f] > 0.3) {
      bassSum += bassRatioArr[f];
      activeCount++;
    }
  }
  const meanBassRatio = activeCount > 0 ? bassSum / activeCount : 0;
  const detectedProfile: 'music' | 'speech' =
    floorRatio < 0.18 && meanBassRatio < 0.28 ? 'speech' : 'music';

  return {
    duration,
    hopSec,
    numFrames,
    isStereo,
    detectedProfile,
    logVocEnergy,
    vocalBandRatio,
    tonality,
    flux,
    centerRatio,
    modulation,
    energyGate,
  };
}

export async function extractAcousticFeatures(
  audioBuffer: AudioBuffer,
  signal?: AbortSignal
): Promise<AcousticFeatureTrack> {
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
  return extractAcousticFeaturesFromPCM(
    ch0,
    ch1,
    audioBuffer.sampleRate,
    audioBuffer.duration,
    signal
  );
}

/**
 * Decodes (reusing SpecialPreset's audio cache) and extracts acoustic features with LRU caching.
 */
export function getOrExtractAcousticFeatures(
  cacheKey: string,
  source: File | Blob | string | null | undefined,
  signal?: AbortSignal
): Promise<AcousticFeatureTrack | null> {
  if (!cacheKey || !source) return Promise.resolve(null);
  const existing = featureCache.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<AcousticFeatureTrack | null> => {
    try {
      const analyzed = await getOrAnalyzeTrackAudio(cacheKey, source);
      if (!analyzed?.audioBuffer) return null;
      return await extractAcousticFeatures(analyzed.audioBuffer, signal);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        featureCache.delete(cacheKey);
        return null;
      }
      console.warn('[TimestampPredictor] Acoustic feature extraction failed:', err);
      featureCache.delete(cacheKey);
      return null;
    }
  })();

  if (featureCache.size >= MAX_FEATURE_CACHE) {
    const oldestKey = featureCache.keys().next().value;
    if (oldestKey) featureCache.delete(oldestKey);
  }
  featureCache.set(cacheKey, task);
  return task;
}

// ============================================================================
// 3. VOCAL ACTIVITY PROBABILITY & ONSET/OFFSET CURVES
// ============================================================================

interface VocalActivityCurves {
  effectiveProfile: 'music' | 'speech';
  pVocal: Float32Array;
  onset: Float32Array;
  offset: Float32Array;
  firstVocalSec: number;
  lastVocalSec: number;
  vocalRegionCount: number;
  vocalCoverageRatio: number;
}

function buildVocalActivityCurves(
  features: AcousticFeatureTrack,
  profile: TimestampPredictProfile,
  sensitivity: number
): VocalActivityCurves {
  const { numFrames, hopSec, duration, isStereo, energyGate } = features;
  const effectiveProfile: 'music' | 'speech' =
    profile === 'auto' ? features.detectedProfile : profile;

  const normVocE = normalizeByPercentiles(features.logVocEnergy, 0.10, 0.92);
  const normVBR = normalizeByPercentiles(features.vocalBandRatio, 0.12, 0.92);
  const normTon = normalizeByPercentiles(features.tonality, 0.12, 0.92);
  const normMod = normalizeByPercentiles(features.modulation, 0.12, 0.92);
  const normCenter = isStereo
    ? normalizeByPercentiles(features.centerRatio, 0.15, 0.90)
    : null;
  const normFlux = normalizeByPercentiles(features.flux, 0.15, 0.95);

  const rawScore = new Float32Array(numFrames);
  if (effectiveProfile === 'speech') {
    for (let f = 0; f < numFrames; f++) {
      const s =
        0.58 * normVocE[f] +
        0.18 * normVBR[f] +
        0.12 * normMod[f] +
        0.12 * normTon[f];
      rawScore[f] = s * energyGate[f];
    }
  } else {
    // Music profile: relies heavily on vocal formant ratio, harmonicity, syllabic modulation & center channel
    for (let f = 0; f < numFrames; f++) {
      const s = normCenter
        ? 0.34 * normVocE[f] +
          0.24 * normVBR[f] +
          0.15 * normTon[f] +
          0.16 * normMod[f] +
          0.11 * normCenter[f]
        : 0.39 * normVocE[f] +
          0.28 * normVBR[f] +
          0.16 * normTon[f] +
          0.17 * normMod[f];
      rawScore[f] = s * energyGate[f];
    }
  }

  const smoothRadius = Math.max(2, Math.round((effectiveProfile === 'speech' ? 0.08 : 0.16) / hopSec));
  const smoothScore = smoothCurve(rawScore, smoothRadius);

  // Calibrate adaptive sigmoid threshold from score distribution + user sensitivity
  const p20 = computePercentile(smoothScore, 0.20);
  const p78 = computePercentile(smoothScore, 0.78);
  const basePivot = p20 + (p78 - p20) * (effectiveProfile === 'speech' ? 0.30 : 0.44);
  const sensOffset = (0.5 - clamp(sensitivity, 0.1, 1.0)) * 0.36;
  const threshold = clamp(basePivot + sensOffset, 0.06, 0.85);
  const slope = effectiveProfile === 'speech' ? 11.0 : 8.5;

  const pVocal = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const prob = 1 / (1 + Math.exp(-slope * (smoothScore[f] - threshold)));
    pVocal[f] = prob * energyGate[f];
  }

  // Onset & Offset strength curves for crisp phrase & word boundary snapping
  const onset = new Float32Array(numFrames);
  const offset = new Float32Array(numFrames);
  const lookFrames = Math.max(1, Math.round(0.08 / hopSec));

  for (let f = 0; f < numFrames; f++) {
    const prevIdx = Math.max(0, f - lookFrames);
    const nextIdx = Math.min(numFrames - 1, f + lookFrames);
    const rise = Math.max(0, pVocal[nextIdx] - pVocal[prevIdx]);
    const fall = Math.max(0, pVocal[prevIdx] - pVocal[nextIdx]);
    const vocalPresent = Math.max(pVocal[f], pVocal[nextIdx]);
    onset[f] = clamp(0.62 * rise + 0.38 * normFlux[f] * vocalPresent, 0, 1);
    offset[f] = clamp(fall, 0, 1);
  }

  // Detect contiguous vocal regions (with short gap bridging & blip rejection)
  const islandThresh = 0.46;
  const minGapFrames = Math.max(1, Math.round(0.35 / hopSec));
  const minIslandFrames = Math.max(2, Math.round(0.22 / hopSec));

  const rawIslands: { start: number; end: number }[] = [];
  let inIsland = false;
  let islandStart = 0;
  for (let f = 0; f < numFrames; f++) {
    if (!inIsland && pVocal[f] >= islandThresh) {
      inIsland = true;
      islandStart = f;
    } else if (inIsland && pVocal[f] < islandThresh) {
      inIsland = false;
      rawIslands.push({ start: islandStart, end: f });
    }
  }
  if (inIsland) {
    rawIslands.push({ start: islandStart, end: numFrames });
  }

  // Merge small micro-gaps
  const mergedIslands: { start: number; end: number }[] = [];
  for (const isl of rawIslands) {
    if (mergedIslands.length > 0 && isl.start - mergedIslands[mergedIslands.length - 1].end <= minGapFrames) {
      mergedIslands[mergedIslands.length - 1].end = isl.end;
    } else {
      mergedIslands.push({ ...isl });
    }
  }

  const validIslands = mergedIslands.filter(isl => isl.end - isl.start >= minIslandFrames);
  let activeFrames = 0;
  for (const isl of validIslands) {
    activeFrames += isl.end - isl.start;
  }

  const vocalCoverageRatio = numFrames > 0 ? activeFrames / numFrames : 0;
  const firstVocalSec =
    validIslands.length > 0 ? Math.max(0, validIslands[0].start * hopSec) : duration * 0.02;
  const lastVocalSec =
    validIslands.length > 0
      ? Math.min(duration, validIslands[validIslands.length - 1].end * hopSec)
      : duration * 0.98;

  return {
    effectiveProfile,
    pVocal,
    onset,
    offset,
    firstVocalSec,
    lastVocalSec,
    vocalRegionCount: validIslands.length,
    vocalCoverageRatio,
  };
}

// ============================================================================
// 4. MULTILINGUAL LINGUISTIC / PHONETIC DURATION MODEL
// ============================================================================

const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/;
const KANA_CHAR_RE = /[\u3040-\u30FF]/;
const LATIN_VOWEL_GROUP_RE = /[aeiouyà-öø-ÿāēīōūăĕĭŏŭ]+/gi;
const ELONGATED_VOWEL_RE = /([aeiouy])\1{2,}/gi;
const SOFT_PUNCT_RE = /[,;:，、；：]/;
const STRONG_PUNCT_RE = /[.!?…。！？—–]/;
const INSTRUMENTAL_PART_RE = /\b(instrumental|solo|interlude|break|intro|drop|music)\b/i;

/**
 * Estimates relative spoken/sung duration weight (in syllable-equivalents) of a single token.
 */
export function estimateTokenPhoneticWeight(token: string): {
  speechWeight: number;
  trailingPauseWeight: number;
} {
  const trimmed = token.trim();
  if (!trimmed) return { speechWeight: 0.2, trailingPauseWeight: 0 };

  let trailingPauseWeight = 0;
  if (STRONG_PUNCT_RE.test(trimmed.slice(-2))) {
    trailingPauseWeight = 0.85;
  } else if (SOFT_PUNCT_RE.test(trimmed.slice(-2))) {
    trailingPauseWeight = 0.45;
  }

  // Strip surrounding punctuation for core phonetic measurement
  const core = trimmed.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!core) {
    return { speechWeight: 0.35, trailingPauseWeight };
  }

  let syllables = 0;
  let latinBuf = '';
  let otherAlphaCount = 0;

  for (const ch of Array.from(core)) {
    if (CJK_CHAR_RE.test(ch)) {
      syllables += KANA_CHAR_RE.test(ch) ? 0.9 : 1.15;
    } else if (/[a-zA-ZÀ-ÿ]/.test(ch)) {
      latinBuf += ch;
    } else if (/\p{N}/u.test(ch)) {
      syllables += 1.05;
    } else if (/\p{L}/u.test(ch)) {
      otherAlphaCount++;
    }
  }

  if (latinBuf.length > 0) {
    const vowelGroups = latinBuf.match(LATIN_VOWEL_GROUP_RE);
    let latinSyl = vowelGroups ? vowelGroups.length : Math.max(1, Math.ceil(latinBuf.length / 3.2));
    // Silent trailing 'e' heuristic for English words >= 4 chars (e.g. "love", "time", "make")
    if (
      latinSyl > 1 &&
      latinBuf.length >= 4 &&
      /[bcdfghjklmnpqrstvwxz]e$/i.test(latinBuf) &&
      !/le$/i.test(latinBuf)
    ) {
      latinSyl -= 0.55;
    }
    // Elongated singing vowels (e.g., "yeaaaah", "oooooh")
    const elongMatches = latinBuf.match(ELONGATED_VOWEL_RE);
    if (elongMatches) {
      for (const m of elongMatches) {
        latinSyl += Math.min(2.5, (m.length - 2) * 0.45);
      }
    }
    // Slight consonant-cluster articulation bonus
    const consonantBonus = Math.max(0, latinBuf.length - latinSyl * 2.5) * 0.08;
    syllables += Math.max(0.75, latinSyl + consonantBonus);
  }

  if (otherAlphaCount > 0) {
    // Arabic, Cyrillic, Devanagari, Thai, etc.
    syllables += Math.max(0.8, otherAlphaCount / 2.4);
  }

  return {
    speechWeight: Math.max(0.55, syllables),
    trailingPauseWeight,
  };
}

/**
 * Tokenizes a lyric line into display-ready word tokens (preserving trailing spaces for Latin,
 * splitting CJK characters individually even in mixed CJK+Latin code-switched lines).
 */
export function tokenizeLineForAlignment(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const tokens: string[] = [];
  const parts = clean.split(/(\s+)/);

  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      if (tokens.length > 0) tokens[tokens.length - 1] += ' ';
      continue;
    }
    if (!part) continue;

    if (!CJK_CHAR_RE.test(part)) {
      tokens.push(part);
      continue;
    }

    // Mixed or pure CJK chunk: split CJK characters individually while keeping contiguous Latin/number runs together
    const chars = Array.from(part);
    let nonCjkRun = '';
    const flushRun = () => {
      if (nonCjkRun) {
        tokens.push(nonCjkRun);
        nonCjkRun = '';
      }
    };

    for (const ch of chars) {
      if (CJK_CHAR_RE.test(ch)) {
        flushRun();
        tokens.push(ch);
      } else if (/^[^\p{L}\p{N}]$/u.test(ch)) {
        // Attach punctuation onto current Latin run or preceding CJK token
        if (nonCjkRun) {
          nonCjkRun += ch;
        } else if (tokens.length > 0) {
          tokens[tokens.length - 1] += ch;
        } else {
          nonCjkRun += ch;
        }
      } else {
        nonCjkRun += ch;
      }
    }
    flushRun();
  }

  return tokens;
}

interface ContentLineSpec {
  originalIndex: number;
  line: LyricLine;
  tokens: string[];
  weight: number;
  hadBlankBefore: boolean;
  hasPartHeader: boolean;
  hasInstrumentalHintBefore: boolean;
  isParenthetical: boolean;
}

function buildContentLineSpecs(lyrics: LyricLine[]): ContentLineSpec[] {
  const specs: ContentLineSpec[] = [];
  let sawBlank = false;
  let sawInstrumentalHint = false;

  for (let i = 0; i < lyrics.length; i++) {
    const line = lyrics[i];
    const trimmed = line.text.trim();
    if (!trimmed) {
      sawBlank = true;
      continue;
    }

    const tokens = tokenizeLineForAlignment(trimmed);
    let speechTotal = 0;
    let pauseTotal = 0;
    for (let t = 0; t < tokens.length; t++) {
      const est = estimateTokenPhoneticWeight(tokens[t]);
      speechTotal += est.speechWeight;
      if (t < tokens.length - 1) {
        pauseTotal += est.trailingPauseWeight;
      }
    }

    const isParenthetical = Boolean(
      line.isBg || (/^\(.*\)$/.test(trimmed) && trimmed.length < 40)
    );
    const baseWeight = Math.max(1.0, speechTotal + pauseTotal * 0.7);
    const weight = isParenthetical ? baseWeight * 0.85 : baseWeight;

    const partStr = (line.part || '').trim();
    const hasPartHeader = Boolean(partStr);
    const hasInstrumentalHintBefore =
      sawInstrumentalHint || (hasPartHeader && INSTRUMENTAL_PART_RE.test(partStr));

    specs.push({
      originalIndex: i,
      line,
      tokens,
      weight,
      hadBlankBefore: specs.length > 0 && sawBlank,
      hasPartHeader: specs.length > 0 && hasPartHeader,
      hasInstrumentalHintBefore: specs.length > 0 && hasInstrumentalHintBefore,
      isParenthetical,
    });

    sawBlank = false;
    sawInstrumentalHint = false;
  }

  return specs;
}

// ============================================================================
// 5. VITERBI MONOTONIC SEGMENTAL FORCED ALIGNER (Coarse DP + Fine 20ms Snap)
// ============================================================================

interface AlignedSpan {
  start: number;
  end: number;
}

function alignLinesViterbi(
  specs: ContentLineSpec[],
  curves: VocalActivityCurves,
  duration: number,
  hopSec: number,
  respectStructure: boolean
): { spans: AlignedSpan[]; confidence: number; note?: string } {
  const L = specs.length;
  if (L === 0 || duration <= 0.1) {
    return { spans: [], confidence: 0 };
  }

  const { pVocal, onset, offset, firstVocalSec, lastVocalSec, vocalCoverageRatio } = curves;
  const numFrames = pVocal.length;

  // Coarse DP grid (100ms for typical tracks, capped at ~2800 states for hour-long audio)
  const dt = Math.max(0.10, duration / 2800);
  const T = Math.max(L * 3, Math.ceil(duration / dt));

  const pVocalG = new Float32Array(T);
  const onsetG = new Float32Array(T);
  const offsetG = new Float32Array(T);

  for (let g = 0; g < T; g++) {
    const t0 = g * dt;
    const t1 = (g + 1) * dt;
    const f0 = clamp(Math.floor(t0 / hopSec), 0, numFrames - 1);
    const f1 = clamp(Math.ceil(t1 / hopSec), f0 + 1, numFrames);
    let vSum = 0;
    let onMax = 0;
    let offMax = 0;
    for (let f = f0; f < f1; f++) {
      vSum += pVocal[f];
      if (onset[f] > onMax) onMax = onset[f];
      if (offset[f] > offMax) offMax = offset[f];
    }
    pVocalG[g] = vSum / (f1 - f0);
    onsetG[g] = onMax;
    offsetG[g] = offMax;
  }

  // Prefix sums for O(1) interval queries
  const cumHardVoc = new Float32Array(T + 1);
  const cumSmoothMass = new Float32Array(T + 1);
  for (let g = 0; g < T; g++) {
    cumHardVoc[g + 1] = cumHardVoc[g] + pVocalG[g];
    // Small epsilon keeps quantile mapping strictly monotonic across instrumental breaks
    cumSmoothMass[g + 1] = cumSmoothMass[g] + pVocalG[g] + 0.025;
  }

  // Determine effective vocal span with graceful fallback if vocal energy is too sparse
  let startIdx = clamp(Math.floor(firstVocalSec / dt), 0, Math.max(0, T - L * 2));
  let endIdx = clamp(Math.ceil(lastVocalSec / dt), Math.min(T, startIdx + L * 2), T);
  let lowContrastFallback = false;

  const spanSec = (endIdx - startIdx) * dt;
  const activeVocInSpanSec = (cumHardVoc[endIdx] - cumHardVoc[startIdx]) * dt;
  if (vocalCoverageRatio < 0.08 || spanSec < Math.min(duration * 0.22, L * 0.45)) {
    lowContrastFallback = true;
    startIdx = Math.floor(T * 0.02);
    endIdx = Math.max(startIdx + L * 2, Math.ceil(T * 0.98));
  }

  // Linguistic cumulative weights (include structural pause weight for stanza breaks in prior)
  const totalSpeechWeight = specs.reduce((acc, s) => acc + s.weight, 0);
  const breakBonusWeight = respectStructure
    ? Math.max(0.4, (totalSpeechWeight / Math.max(1, L)) * 0.25)
    : 0;

  const cumWeightStart = new Float32Array(L);
  const cumWeightEnd = new Float32Array(L);
  let wCursor = 0;
  for (let i = 0; i < L; i++) {
    if (i > 0 && respectStructure && (specs[i].hadBlankBefore || specs[i].hasPartHeader)) {
      wCursor += specs[i].hasInstrumentalHintBefore ? breakBonusWeight * 2.0 : breakBonusWeight;
    }
    cumWeightStart[i] = wCursor;
    wCursor += specs[i].weight;
    cumWeightEnd[i] = wCursor;
  }
  const totalPriorWeight = Math.max(1e-6, wCursor);

  // Invert cumulative vocal mass inside [startIdx, endIdx] to get monotonic prior anchor per line
  const massStart = cumSmoothMass[startIdx];
  const massSpan = Math.max(1e-6, cumSmoothMass[endIdx] - massStart);

  const invertMass = (q: number): number => {
    const target = massStart + clamp(q, 0, 1) * massSpan;
    let lo = startIdx;
    let hi = endIdx;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumSmoothMass[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return clamp(lo, startIdx, endIdx);
  };

  const priorStart = new Int32Array(L);
  const priorEnd = new Int32Array(L);
  for (let i = 0; i < L; i++) {
    priorStart[i] = invertMass(cumWeightStart[i] / totalPriorWeight);
    priorEnd[i] = invertMass(cumWeightEnd[i] / totalPriorWeight);
    if (priorEnd[i] <= priorStart[i]) {
      priorEnd[i] = Math.min(T, priorStart[i] + 2);
    }
  }

  // Expected duration per line (in grid steps) derived from track's active vocal duration
  const effectiveVocalSec = Math.max(
    activeVocInSpanSec,
    Math.min(spanSec * 0.72, Math.max(L * 0.65, spanSec * 0.45))
  );
  const expLen = new Int32Array(L);
  const minLen = new Int32Array(L);
  const maxLen = new Int32Array(L);

  for (let i = 0; i < L; i++) {
    const rawSec = (specs[i].weight / Math.max(1e-6, totalSpeechWeight)) * effectiveVocalSec;
    const clampedSec = clamp(rawSec, 0.45, Math.min(14.0, duration * 0.45));
    const el = Math.max(2, Math.round(clampedSec / dt));
    expLen[i] = el;
    minLen[i] = Math.max(2, Math.round(el * 0.38));
    maxLen[i] = Math.max(
      minLen[i] + 3,
      Math.min(Math.round(el * 2.55), Math.round(20.0 / dt))
    );
  }

  // Corridor window around prior anchors (wide enough to jump across unannotated solos/breaks)
  const halfBand = Math.min(220, Math.max(65, Math.round(T * 0.16)));
  const sMin = new Int32Array(L);
  const sMax = new Int32Array(L);
  const eMin = new Int32Array(L);
  const eMax = new Int32Array(L);

  for (let i = 0; i < L; i++) {
    const minNeededAfter = (L - 1 - i) * 2;
    const minNeededBefore = i * 2;
    sMin[i] = clamp(priorStart[i] - halfBand, minNeededBefore, Math.max(minNeededBefore, T - 2 - minNeededAfter));
    sMax[i] = clamp(priorStart[i] + halfBand, sMin[i], Math.max(sMin[i], T - 2 - minNeededAfter));
    eMin[i] = clamp(priorEnd[i] - halfBand, sMin[i] + 2, Math.max(sMin[i] + 2, T - minNeededAfter));
    eMax[i] = clamp(priorEnd[i] + halfBand, eMin[i], Math.max(eMin[i], T - minNeededAfter));
  }

  // Allocate banded DP tables
  const dpStart: Float32Array[] = new Array(L);
  const dpEnd: Float32Array[] = new Array(L);
  const bpStart: Int32Array[] = new Array(L);
  const bpEnd: Int32Array[] = new Array(L);

  const INF = 1e18;
  const maxNormalGap = Math.max(10, Math.round(9.0 / dt));
  const maxBreakGap = Math.max(maxNormalGap, Math.round(50.0 / dt));

  for (let i = 0; i < L; i++) {
    const sCount = sMax[i] - sMin[i] + 1;
    const eCount = eMax[i] - eMin[i] + 1;
    const curDpStart = new Float32Array(sCount);
    const curDpEnd = new Float32Array(eCount);
    const curBpStart = new Int32Array(sCount);
    const curBpEnd = new Int32Array(eCount);
    curDpStart.fill(INF);
    curDpEnd.fill(INF);
    curBpStart.fill(-1);
    curBpEnd.fill(-1);

    // --- Step A: Transition from previous line end (or track start) -> start of line i ---
    if (i === 0) {
      for (let s = sMin[0]; s <= sMax[0]; s++) {
        // Intro cost: instrumental intro (low pVocal) is free; skipping real singing is penalized
        const introSkippedVoc = cumHardVoc[s];
        const drift = (s - priorStart[0]) / halfBand;
        const onsetBonus = -1.35 * onsetG[Math.min(T - 1, s)];
        curDpStart[s - sMin[0]] = 2.1 * introSkippedVoc + onsetBonus + 0.18 * drift * drift;
        curBpStart[s - sMin[0]] = 0;
      }
    } else {
      const prevDpEnd = dpEnd[i - 1];
      const pEMin = eMin[i - 1];
      const pEMax = eMax[i - 1];
      const isBreak =
        respectStructure && (specs[i].hadBlankBefore || specs[i].hasPartHeader);
      const isInstrumentalGap = respectStructure && specs[i].hasInstrumentalHintBefore;
      const maxGap = isBreak ? maxBreakGap : maxNormalGap;
      const skipWeight = isBreak ? 1.45 : 2.55;

      for (let s = sMin[i]; s <= sMax[i]; s++) {
        const candMin = Math.max(pEMin, s - maxGap);
        const candMax = Math.min(pEMax, s);
        if (candMin > candMax) continue;

        let bestCost = INF;
        let bestPrevE = -1;
        const denseStart = Math.max(candMin, s - 60);

        // Coarse search across long instrumental gaps (> 6s)
        for (let prevE = candMin; prevE < denseStart; prevE += 3) {
          const prevC = prevDpEnd[prevE - pEMin];
          if (prevC >= INF * 0.5) continue;
          const gapLen = s - prevE;
          const vocSkipped = cumHardVoc[s] - cumHardVoc[prevE];
          const nonVocGap = gapLen - vocSkipped;
          const vocFrac = vocSkipped / Math.max(1, gapLen);

          let gapCost = skipWeight * vocSkipped;
          if (isBreak && vocFrac < 0.38) {
            gapCost -= (isInstrumentalGap ? 0.48 : 0.30) * Math.min(nonVocGap, 100);
          } else if (!isBreak) {
            gapCost += 0.14 * Math.max(0, gapLen - 15);
          }
          const total = prevC + gapCost;
          if (total < bestCost) {
            bestCost = total;
            bestPrevE = prevE;
          }
        }

        // Dense search for short-to-medium gaps (<= 6s)
        for (let prevE = denseStart; prevE <= candMax; prevE++) {
          const prevC = prevDpEnd[prevE - pEMin];
          if (prevC >= INF * 0.5) continue;
          const gapLen = s - prevE;
          const vocSkipped = cumHardVoc[s] - cumHardVoc[prevE];
          const nonVocGap = gapLen - vocSkipped;
          const vocFrac = gapLen > 0 ? vocSkipped / gapLen : 0;

          let gapCost = skipWeight * vocSkipped;
          if (isBreak) {
            if (gapLen >= 5 && vocFrac < 0.38) {
              gapCost -= (isInstrumentalGap ? 0.48 : 0.30) * Math.min(nonVocGap, 100);
            } else if (gapLen < 3) {
              gapCost += 0.25; // slight nudge to leave at least a small pause on stanza break
            }
          } else {
            // Normal line transition: slight preference for brief breath gap (0.1..0.6s)
            if (gapLen > 12) {
              gapCost += 0.10 * (gapLen - 12);
            }
          }
          const total = prevC + gapCost;
          if (total < bestCost) {
            bestCost = total;
            bestPrevE = prevE;
          }
        }

        if (bestPrevE !== -1) {
          const onsetBonus = -1.35 * onsetG[Math.min(T - 1, s)];
          const drift = (s - priorStart[i]) / halfBand;
          curDpStart[s - sMin[i]] = bestCost + onsetBonus + 0.16 * drift * drift;
          curBpStart[s - sMin[i]] = bestPrevE;
        }
      }
    }

    // --- Step B: Transition from start of line i -> end of line i ---
    const targetLen = expLen[i];
    const minL = minLen[i];
    const maxL = maxLen[i];

    for (let e = eMin[i]; e <= eMax[i]; e++) {
      const sCandMin = Math.max(sMin[i], e - maxL);
      const sCandMax = Math.min(sMax[i], e - minL);
      if (sCandMin > sCandMax) continue;

      let bestCost = INF;
      let bestS = -1;

      for (let s = sCandMin; s <= sCandMax; s++) {
        const startC = curDpStart[s - sMin[i]];
        if (startC >= INF * 0.5) continue;

        const len = e - s;
        const vocInside = cumHardVoc[e] - cumHardVoc[s];
        const nonVocInside = len - vocInside;

        // Log-ratio elasticity penalty keeps line durations realistic while allowing singing sustain
        const logRatio = Math.log(len / targetLen);
        const durPenalty = 3.1 * logRatio * logRatio;
        const coverageCost = 1.55 * nonVocInside - 0.85 * vocInside;

        const total = startC + coverageCost + durPenalty;
        if (total < bestCost) {
          bestCost = total;
          bestS = s;
        }
      }

      if (bestS !== -1) {
        const offsetBonus = -1.05 * offsetG[Math.min(T - 1, e)];
        const drift = (e - priorEnd[i]) / halfBand;
        curDpEnd[e - eMin[i]] = bestCost + offsetBonus + 0.18 * drift * drift;
        curBpEnd[e - eMin[i]] = bestS;
      }
    }

    dpStart[i] = curDpStart;
    dpEnd[i] = curDpEnd;
    bpStart[i] = curBpStart;
    bpEnd[i] = curBpEnd;
  }

  // Pick optimal final line end (allowing instrumental outro after final line)
  const lastIdxLine = L - 1;
  let bestFinalCost = INF;
  let bestFinalE = -1;
  for (let e = eMin[lastIdxLine]; e <= eMax[lastIdxLine]; e++) {
    const c = dpEnd[lastIdxLine][e - eMin[lastIdxLine]];
    if (c >= INF * 0.5) continue;
    const outroSkippedVoc = cumHardVoc[T] - cumHardVoc[e];
    const total = c + 1.9 * outroSkippedVoc;
    if (total < bestFinalCost) {
      bestFinalCost = total;
      bestFinalE = e;
    }
  }

  // Backtrack optimal path (or safe quantile fallback if corridor broke on extreme text/audio mismatch)
  const gridSpans: { s: number; e: number }[] = new Array(L);
  let usedFallback = false;

  if (bestFinalE === -1) {
    usedFallback = true;
    for (let i = 0; i < L; i++) {
      gridSpans[i] = { s: priorStart[i], e: priorEnd[i] };
    }
  } else {
    let curE = bestFinalE;
    for (let i = L - 1; i >= 0; i--) {
      const s = bpEnd[i][curE - eMin[i]];
      if (s < 0) {
        usedFallback = true;
        break;
      }
      gridSpans[i] = { s, e: curE };
      if (i > 0) {
        curE = bpStart[i][s - sMin[i]];
        if (curE < 0) {
          usedFallback = true;
          break;
        }
      }
    }
    if (usedFallback) {
      for (let i = 0; i < L; i++) {
        gridSpans[i] = { s: priorStart[i], e: priorEnd[i] };
      }
    }
  }

  // --- Pass 2: Fine 20ms boundary snapping onto vocal onsets & offsets ---
  const refineRadSec = 0.24;
  const refineRadFrames = Math.max(1, Math.round(refineRadSec / hopSec));
  const rawSpans: AlignedSpan[] = gridSpans.map(gs => ({
    start: clamp(gs.s * dt, 0, duration),
    end: clamp(gs.e * dt, 0, duration),
  }));

  const refined: AlignedSpan[] = [];
  for (let i = 0; i < L; i++) {
    const prevEndBound = i > 0 ? refined[i - 1].end : 0;
    const nextStartBound = i < L - 1 ? rawSpans[i + 1].start : duration;

    // Refine start on high-res onset curve
    const baseStartFrame = clamp(Math.round(rawSpans[i].start / hopSec), 0, numFrames - 1);
    const minStartFrame = clamp(Math.ceil(prevEndBound / hopSec), 0, numFrames - 1);
    const maxStartFrame = clamp(
      Math.floor((rawSpans[i].end - 0.25) / hopSec),
      minStartFrame,
      numFrames - 1
    );
    const sSearchLo = Math.max(minStartFrame, baseStartFrame - refineRadFrames);
    const sSearchHi = Math.min(maxStartFrame, baseStartFrame + refineRadFrames);

    let bestStartFrame = clamp(baseStartFrame, sSearchLo, sSearchHi);
    let bestStartScore = -1e9;
    for (let f = sSearchLo; f <= sSearchHi; f++) {
      const distNorm = Math.abs(f - baseStartFrame) / Math.max(1, refineRadFrames);
      const score = onset[f] * 1.2 + pVocal[f] * 0.25 - distNorm * 0.28;
      if (score > bestStartScore) {
        bestStartScore = score;
        bestStartFrame = f;
      }
    }
    const startSec = clamp(bestStartFrame * hopSec, prevEndBound, Math.max(prevEndBound, duration - 0.1));

    // Refine end on high-res offset curve
    const baseEndFrame = clamp(Math.round(rawSpans[i].end / hopSec), 0, numFrames - 1);
    const minEndFrame = clamp(Math.ceil((startSec + 0.25) / hopSec), 0, numFrames - 1);
    const maxEndFrame = clamp(Math.floor(nextStartBound / hopSec), minEndFrame, numFrames - 1);
    const eSearchLo = Math.max(minEndFrame, baseEndFrame - refineRadFrames);
    const eSearchHi = Math.min(maxEndFrame, baseEndFrame + refineRadFrames);

    let bestEndFrame = clamp(baseEndFrame, eSearchLo, eSearchHi);
    let bestEndScore = -1e9;
    for (let f = eSearchLo; f <= eSearchHi; f++) {
      const distNorm = Math.abs(f - baseEndFrame) / Math.max(1, refineRadFrames);
      const score = offset[f] * 1.1 - pVocal[Math.min(numFrames - 1, f + 1)] * 0.15 - distNorm * 0.26;
      if (score > bestEndScore) {
        bestEndScore = score;
        bestEndFrame = f;
      }
    }
    const endSec = clamp(bestEndFrame * hopSec, startSec + 0.12, duration);
    refined.push({ start: startSec, end: endSec });
  }

  // --- Confidence Estimation (0..100) ---
  let insideVocalSum = 0;
  let insideFrameCount = 0;
  let outsideVocalSum = 0;
  let outsideFrameCount = 0;
  let onsetHitSum = 0;
  let pacingErrSum = 0;

  const isInside = new Uint8Array(numFrames);
  for (let i = 0; i < L; i++) {
    const f0 = clamp(Math.floor(refined[i].start / hopSec), 0, numFrames - 1);
    const f1 = clamp(Math.ceil(refined[i].end / hopSec), f0 + 1, numFrames);
    for (let f = f0; f < f1; f++) isInside[f] = 1;

    // Peak onset within ±100ms of line start
    const oLo = Math.max(0, f0 - 3);
    const oHi = Math.min(numFrames - 1, f0 + 3);
    let peakOn = 0;
    for (let f = oLo; f <= oHi; f++) {
      if (onset[f] > peakOn) peakOn = onset[f];
    }
    onsetHitSum += peakOn;

    const actualDur = Math.max(0.1, refined[i].end - refined[i].start);
    const expectedDur = Math.max(0.2, expLen[i] * dt);
    pacingErrSum += Math.min(1.5, Math.abs(Math.log(actualDur / expectedDur)));
  }

  for (let f = 0; f < numFrames; f++) {
    if (isInside[f]) {
      insideVocalSum += pVocal[f];
      insideFrameCount++;
    } else {
      outsideVocalSum += pVocal[f];
      outsideFrameCount++;
    }
  }

  const meanInside = insideFrameCount > 0 ? insideVocalSum / insideFrameCount : 0;
  const meanOutside = outsideFrameCount > 0 ? outsideVocalSum / outsideFrameCount : 0;
  const separation = clamp(meanInside - meanOutside * 0.65, 0, 1);
  const meanOnset = onsetHitSum / Math.max(1, L);
  const pacingConsistency = clamp(1 - pacingErrSum / (Math.max(1, L) * 1.15), 0, 1);

  let confidence = Math.round(
    clamp(
      (0.42 * meanInside + 0.23 * separation + 0.15 * meanOnset + 0.20 * pacingConsistency) * 100,
      15,
      96
    )
  );
  if (lowContrastFallback) {
    confidence = Math.min(confidence, 48);
  }
  if (usedFallback) {
    confidence = Math.min(confidence, 55);
  }

  let note: string | undefined;
  if (lowContrastFallback) {
    note = 'Low vocal/instrumental contrast detected — blended with linguistic syllable pacing.';
  } else if (usedFallback) {
    note = 'High text-to-audio ratio mismatch — used vocal-mass quantile pacing.';
  }

  return { spans: refined, confidence, note };
}

// ============================================================================
// 6. ACOUSTIC-GUIDED WORD-LEVEL KARAOKE ALIGNMENT
// ============================================================================

/**
 * Aligns words inside an aligned line span [lineStart, lineEnd] using:
 * - Phonetic/syllable duration weights + punctuation micro-pauses
 * - Local vocal energy mass + spectral flux onset peaks (20ms resolution)
 */
function alignWordsInWindow(
  tokens: string[],
  lineStart: number,
  lineEnd: number,
  curves: VocalActivityCurves | null,
  hopSec: number,
  isBg?: boolean
): LyricWord[] {
  if (tokens.length === 0) return [];
  const safeStart = Math.max(0, lineStart);
  const safeEnd = Math.max(safeStart + 0.08, lineEnd);

  if (tokens.length === 1) {
    return [
      {
        text: tokens[0],
        startTime: roundMs(safeStart),
        endTime: roundMs(safeEnd),
        ...(isBg ? { isBg: true } : {}),
      },
    ];
  }

  const K = tokens.length;
  const weights = tokens.map((tok, idx) => {
    const est = estimateTokenPhoneticWeight(tok);
    return {
      speech: est.speechWeight,
      pause: idx < K - 1 ? est.trailingPauseWeight * 0.55 : 0,
    };
  });

  const totalWeight = weights.reduce((acc, w) => acc + w.speech + w.pause, 0);

  // Compute cumulative acoustic weight inside [safeStart, safeEnd]
  const fStart = curves ? clamp(Math.floor(safeStart / hopSec), 0, curves.pVocal.length - 1) : 0;
  const fEnd = curves
    ? clamp(Math.ceil(safeEnd / hopSec), fStart + 1, curves.pVocal.length)
    : 0;
  const localFrames = curves ? Math.max(1, fEnd - fStart) : 0;

  let cumAcoustic: Float32Array | null = null;
  if (curves && localFrames >= 4) {
    cumAcoustic = new Float32Array(localFrames + 1);
    for (let m = 0; m < localFrames; m++) {
      // Floor of 0.42 ensures unvoiced consonants / micro-breaths don't collapse a word to 0ms
      const w = 0.42 + 0.58 * curves.pVocal[fStart + m];
      cumAcoustic[m + 1] = cumAcoustic[m] + w;
    }
  }

  const mapFractionToTime = (frac: number): number => {
    const fClamped = clamp(frac, 0, 1);
    if (!cumAcoustic || cumAcoustic[localFrames] <= 1e-6) {
      return safeStart + fClamped * (safeEnd - safeStart);
    }
    const target = fClamped * cumAcoustic[localFrames];
    let lo = 0;
    let hi = localFrames;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumAcoustic[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const localSec = (lo / localFrames) * (safeEnd - safeStart);
    return safeStart + localSec;
  };

  // Compute initial boundaries + onset snapping for internal word starts
  const boundaries: number[] = new Array(K + 1);
  boundaries[0] = safeStart;
  boundaries[K] = safeEnd;

  let cumW = 0;
  for (let k = 0; k < K - 1; k++) {
    cumW += weights[k].speech + weights[k].pause;
    boundaries[k + 1] = mapFractionToTime(cumW / Math.max(1e-6, totalWeight));
  }

  // Nudge internal boundaries toward crisp vocal onset peaks within ±30% of local word span
  if (curves && localFrames >= K * 2) {
    for (let k = 1; k < K; k++) {
      const prevDur = boundaries[k] - boundaries[k - 1];
      const nextDur = boundaries[k + 1] - boundaries[k];
      const maxShiftLeft = Math.min(0.14, prevDur * 0.30);
      const maxShiftRight = Math.min(0.14, nextDur * 0.30);
      const loT = Math.max(boundaries[k - 1] + 0.04, boundaries[k] - maxShiftLeft);
      const hiT = Math.min(boundaries[k + 1] - 0.04, boundaries[k] + maxShiftRight);
      if (hiT <= loT) continue;

      const fLo = clamp(Math.floor(loT / hopSec), 0, curves.onset.length - 1);
      const fHi = clamp(Math.ceil(hiT / hopSec), fLo, curves.onset.length - 1);
      let bestT = boundaries[k];
      let bestScore = -1e9;
      for (let f = fLo; f <= fHi; f++) {
        const t = clamp(f * hopSec, loT, hiT);
        const distPen = Math.abs(t - boundaries[k]) / Math.max(0.05, maxShiftLeft + maxShiftRight);
        const score = curves.onset[f] - distPen * 0.45;
        if (score > bestScore) {
          bestScore = score;
          bestT = t;
        }
      }
      boundaries[k] = bestT;
    }
  }

  // Build final LyricWord[] (trim trailing punctuation pause from word endTime when space allows)
  const words: LyricWord[] = [];
  for (let k = 0; k < K; k++) {
    const wStart = boundaries[k];
    const nextStart = boundaries[k + 1];
    let wEnd = nextStart;
    if (weights[k].pause > 0 && nextStart - wStart > 0.16) {
      const pauseRatio = weights[k].pause / (weights[k].speech + weights[k].pause);
      wEnd = Math.max(wStart + 0.06, nextStart - (nextStart - wStart) * pauseRatio * 0.65);
    }
    words.push({
      text: tokens[k],
      startTime: roundMs(wStart),
      endTime: roundMs(Math.max(wStart + 0.04, wEnd)),
      ...(isBg ? { isBg: true } : {}),
    });
  }

  return words;
}

// ============================================================================
// 7. MAIN ENTRY POINTS (Synchronously from Cached Features or Async from Source)
// ============================================================================

/**
 * Predicts timestamps using pre-extracted acoustic features (fast: ~5–25ms).
 */
export function predictLyricsFromFeatures(
  rawLyrics: LyricLine[],
  features: AcousticFeatureTrack,
  options: TimestampPredictOptions = {}
): TimestampPredictionResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const scope = options.scope || 'unsynced-only';
  const profile = options.profile || 'auto';
  const granularity = options.granularity || 'word';
  const sensitivity = clamp(options.sensitivity ?? 0.5, 0.1, 1.0);
  const leadOffset = clamp(options.leadOffset ?? -0.05, -1.0, 1.0);
  const respectStructure = options.respectStructure !== false;

  const action = shouldPredictLyrics(rawLyrics, scope);
  if (action === 'skip') {
    const contentLines = rawLyrics.filter(l => l.text.trim().length > 0);
    return {
      lyrics: rawLyrics,
      meta: {
        status: contentLines.length > 0 ? 'skipped-synced' : 'idle',
        mode: contentLines.length > 0 ? 'passthrough-synced' : 'none',
        effectiveProfile: features.detectedProfile,
        confidence: 100,
        lineCount: contentLines.length,
        wordCount: contentLines.reduce((acc, l) => acc + (l.words?.length || 0), 0),
        introSec: contentLines[0]?.time || 0,
        outroStartSec:
          contentLines.length > 0
            ? contentLines[contentLines.length - 1].endTime || contentLines[contentLines.length - 1].time
            : 0,
        durationSec: features.duration,
        vocalRegionCount: 0,
        vocalCoveragePct: 0,
        computeTimeMs: 0,
        note: contentLines.length > 0 ? 'Lyrics already contain timestamps (Skipped in Unsynced Only mode).' : undefined,
      },
    };
  }

  const curves = buildVocalActivityCurves(features, profile, sensitivity);

  // Mode B: Upgrade existing synced line-only lyrics with acoustic word-level karaoke timing
  if (action === 'words-only') {
    if (granularity === 'line') {
      const contentLines = rawLyrics.filter(l => l.text.trim().length > 0);
      return {
        lyrics: rawLyrics,
        meta: {
          status: 'skipped-synced',
          mode: 'passthrough-synced',
          effectiveProfile: curves.effectiveProfile,
          confidence: 100,
          lineCount: contentLines.length,
          wordCount: 0,
          introSec: contentLines[0]?.time || 0,
          outroStartSec: contentLines[contentLines.length - 1]?.endTime || contentLines[contentLines.length - 1]?.time || 0,
          durationSec: features.duration,
          vocalRegionCount: curves.vocalRegionCount,
          vocalCoveragePct: Math.round(curves.vocalCoverageRatio * 100),
          computeTimeMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
          note: 'Switch Granularity to Word (Karaoke) to generate word timings for synced lines.',
        },
      };
    }

    let totalWords = 0;
    let totalLines = 0;
    const upgraded: LyricLine[] = rawLyrics.map((line, idx) => {
      const trimmed = line.text.trim();
      if (!trimmed) return line;
      totalLines++;
      if (line.words && line.words.length > 1) {
        totalWords += line.words.length;
        return line;
      }

      let nextTime: number | undefined;
      for (let j = idx + 1; j < rawLyrics.length; j++) {
        if (rawLyrics[j].text.trim().length > 0 && rawLyrics[j].time > line.time + 0.05) {
          nextTime = rawLyrics[j].time;
          break;
        }
      }
      const lineStart = Math.max(0, line.time);
      const fallbackEnd = nextTime !== undefined
        ? Math.min(nextTime, lineStart + 7.5)
        : Math.min(features.duration, lineStart + 4.5);
      const lineEnd =
        line.endTime !== undefined && line.endTime > lineStart + 0.08
          ? line.endTime
          : Math.max(lineStart + 0.25, fallbackEnd);

      const tokens = tokenizeLineForAlignment(trimmed);
      const words = alignWordsInWindow(tokens, lineStart, lineEnd, curves, features.hopSec, line.isBg);
      totalWords += words.length;
      return {
        ...line,
        endTime: roundMs(lineEnd),
        words,
      };
    });

    const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return {
      lyrics: upgraded,
      meta: {
        status: 'ready',
        mode: 'upgraded-words',
        effectiveProfile: curves.effectiveProfile,
        confidence: 88,
        lineCount: totalLines,
        wordCount: totalWords,
        introSec: upgraded.find(l => l.text.trim())?.time || 0,
        outroStartSec: upgraded[upgraded.length - 1]?.endTime || features.duration,
        durationSec: features.duration,
        vocalRegionCount: curves.vocalRegionCount,
        vocalCoveragePct: Math.round(curves.vocalCoverageRatio * 100),
        computeTimeMs: elapsed,
        note: 'Kept synced line cues and aligned word-level karaoke timings acoustically.',
      },
    };
  }

  // Mode A: Full Forced Alignment (Lines + Optional Word-Level Karaoke)
  const specs = buildContentLineSpecs(rawLyrics);
  if (specs.length === 0) {
    return {
      lyrics: rawLyrics,
      meta: {
        status: 'idle',
        mode: 'none',
        confidence: 0,
        lineCount: 0,
        wordCount: 0,
        introSec: 0,
        outroStartSec: 0,
        durationSec: features.duration,
        vocalRegionCount: curves.vocalRegionCount,
        vocalCoveragePct: Math.round(curves.vocalCoverageRatio * 100),
        computeTimeMs: 0,
      },
    };
  }

  const { spans, confidence, note } = alignLinesViterbi(
    specs,
    curves,
    features.duration,
    features.hopSec,
    respectStructure
  );

  // Apply leadOffset cleanly while preserving monotonic order within [0, duration]
  const adjustedSpans: AlignedSpan[] = spans.map(sp => ({
    start: clamp(sp.start + leadOffset, 0, Math.max(0, features.duration - 0.1)),
    end: clamp(sp.end + leadOffset, 0.1, features.duration),
  }));
  for (let i = 0; i < adjustedSpans.length; i++) {
    if (i > 0 && adjustedSpans[i].start < adjustedSpans[i - 1].end) {
      adjustedSpans[i].start = adjustedSpans[i - 1].end;
    }
    if (adjustedSpans[i].end < adjustedSpans[i].start + 0.1) {
      adjustedSpans[i].end = Math.min(features.duration, adjustedSpans[i].start + 0.1);
    }
  }

  // Map aligned spans back onto original rawLyrics (preserving blank stanza lines & metadata!)
  const specByOriginalIdx = new Map<number, { spec: ContentLineSpec; span: AlignedSpan }>();
  for (let i = 0; i < specs.length; i++) {
    specByOriginalIdx.set(specs[i].originalIndex, {
      spec: specs[i],
      span: adjustedSpans[i],
    });
  }

  let totalWordCount = 0;
  let lastAssignedEnd = 0;
  const output: LyricLine[] = [];

  for (let origIdx = 0; origIdx < rawLyrics.length; origIdx++) {
    const orig = rawLyrics[origIdx];
    const matched = specByOriginalIdx.get(origIdx);

    if (!matched) {
      // Blank stanza separator: place cleanly at previous line's endTime so Auto Visibility & Static modes work smoothly
      if (output.length > 0 && lastAssignedEnd > 0) {
        output.push({
          time: roundMs(lastAssignedEnd),
          text: '',
        });
      }
      continue;
    }

    const { spec, span } = matched;
    const startMs = roundMs(span.start);
    const endMs = roundMs(Math.max(span.start + 0.1, span.end));
    lastAssignedEnd = endMs;

    let words: LyricWord[] | undefined;
    if (granularity === 'word') {
      words = alignWordsInWindow(
        spec.tokens,
        startMs,
        endMs,
        curves,
        features.hopSec,
        orig.isBg
      );
      totalWordCount += words.length;
    }

    const lineObj: LyricLine = {
      ...orig,
      time: startMs,
      endTime: endMs,
      words,
    };
    // Clear stale bgLines timestamps if re-aligning from scratch
    if (lineObj.bgLines) {
      delete lineObj.bgLines;
    }
    output.push(lineObj);
  }

  const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
  const firstAligned = adjustedSpans[0];
  const lastAligned = adjustedSpans[adjustedSpans.length - 1];

  return {
    lyrics: output,
    meta: {
      status: 'ready',
      mode: 'predicted-full',
      effectiveProfile: curves.effectiveProfile,
      confidence,
      lineCount: specs.length,
      wordCount: totalWordCount,
      introSec: roundMs(firstAligned.start),
      outroStartSec: roundMs(lastAligned.end),
      durationSec: features.duration,
      vocalRegionCount: curves.vocalRegionCount,
      vocalCoveragePct: Math.round(curves.vocalCoverageRatio * 100),
      computeTimeMs: elapsed,
      note,
    },
  };
}

/**
 * Full async helper for Live Preview & Video Renderers (current track or playlist tracks).
 */
export async function predictLyricTimestampsForTrack(
  cacheKey: string,
  audioSource: File | Blob | string | null | undefined,
  rawLyrics: LyricLine[],
  configOrOptions?: RenderConfig | TimestampPredictOptions | null,
  signal?: AbortSignal
): Promise<TimestampPredictionResult> {
  const options: TimestampPredictOptions =
    configOrOptions && 'backgroundSource' in configOrOptions
      ? getTimestampPredictOptionsFromConfig(configOrOptions as RenderConfig)
      : ((configOrOptions as TimestampPredictOptions | null | undefined) || {});

  const action = shouldPredictLyrics(rawLyrics, options.scope || 'unsynced-only');
  if (action === 'skip') {
    const contentCount = rawLyrics.filter(l => l.text.trim().length > 0).length;
    return {
      lyrics: rawLyrics,
      meta: {
        status: contentCount > 0 ? 'skipped-synced' : 'idle',
        mode: contentCount > 0 ? 'passthrough-synced' : 'none',
        confidence: contentCount > 0 ? 100 : 0,
        lineCount: contentCount,
        wordCount: rawLyrics.reduce((acc, l) => acc + (l.words?.length || 0), 0),
        introSec: rawLyrics.find(l => l.text.trim())?.time || 0,
        outroStartSec: 0,
        durationSec: 0,
        vocalRegionCount: 0,
        vocalCoveragePct: 0,
        computeTimeMs: 0,
        note: contentCount > 0 ? 'Lyrics already have timestamps.' : undefined,
      },
    };
  }

  const features = await getOrExtractAcousticFeatures(cacheKey, audioSource, signal);
  if (!features) {
    return {
      lyrics: rawLyrics,
      meta: {
        status: 'error',
        mode: 'none',
        confidence: 0,
        lineCount: rawLyrics.filter(l => l.text.trim().length > 0).length,
        wordCount: 0,
        introSec: 0,
        outroStartSec: 0,
        durationSec: 0,
        vocalRegionCount: 0,
        vocalCoveragePct: 0,
        computeTimeMs: 0,
        note: 'Could not decode audio track for acoustic alignment.',
      },
    };
  }

  return predictLyricsFromFeatures(rawLyrics, features, options);
}

// ============================================================================
// 8. LRC / ENHANCED LRC SERIALIZER (For 1-Click Export from RenderSettings)
// ============================================================================

function formatLrcTag(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function serializePredictedLyricsToLrc(
  lyrics: LyricLine[],
  metadata?: { title?: string; artist?: string }
): string {
  const out: string[] = [];
  if (metadata?.title && metadata.title !== 'No Audio Loaded') {
    out.push(`[ti:${metadata.title}]`);
  }
  if (metadata?.artist && metadata.artist !== 'Select a file') {
    out.push(`[ar:${metadata.artist}]`);
  }
  out.push('[re:Immersive Audio Player Acoustic Aligner]');
  out.push('');

  for (const line of lyrics) {
    if (!line.text.trim()) {
      out.push(`[${formatLrcTag(line.time)}]`);
      continue;
    }
    if (line.part) {
      out.push(`[song-part:${line.part}]`);
    }
    if (line.words && line.words.length > 0) {
      const wordStr = line.words
        .map(w => `<${formatLrcTag(w.startTime)}>${w.text}`)
        .join('');
      const lastEnd = line.endTime ?? line.words[line.words.length - 1].endTime;
      out.push(`[${formatLrcTag(line.time)}]${wordStr}<${formatLrcTag(lastEnd)}>`);
    } else {
      out.push(`[${formatLrcTag(line.time)}]${line.text}`);
    }
  }

  return out.join('\n') + '\n';
}
