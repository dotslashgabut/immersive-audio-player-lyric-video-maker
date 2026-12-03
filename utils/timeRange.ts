import { RenderConfig } from '../types';

/**
 * Round seconds to millisecond precision (3 decimal places).
 */
export function roundToMs(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.round(seconds * 1000) / 1000;
}

/**
 * Returns the active timecode format hint based on loaded media duration.
 * - >= 1 hour (3600s): HH:MM:SS.mmm
 * - < 1 hour: MM:SS.mmm
 */
export function getFlexibleTimecodeFormatLabel(referenceDuration?: number): string {
  const ref = Number.isFinite(referenceDuration) && (referenceDuration ?? 0) > 0 ? referenceDuration! : 0;
  return ref >= 3600 ? 'HH:MM:SS.mmm' : 'MM:SS.mmm';
}

/**
 * Formats seconds into standard millisecond timecode, adapting flexibly to the loaded duration:
 * - Uses HH:MM:SS.mmm when referenceDuration (or seconds itself) is >= 1 hour (3600s)
 * - Uses MM:SS.mmm when under 1 hour
 */
export function formatFlexibleTimecode(seconds: number, referenceDuration?: number): string {
  const safeSec = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const refSec = Math.max(
    safeSec,
    Number.isFinite(referenceDuration) && (referenceDuration ?? 0) > 0 ? referenceDuration! : 0
  );

  const totalMs = Math.round(safeSec * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const secs = totalSec % 60;
  const mins = Math.floor((totalSec % 3600) / 60);
  const hrs = Math.floor(totalSec / 3600);

  const ssStr = String(secs).padStart(2, '0');
  const msStr = String(ms).padStart(3, '0');
  const mmStr = String(mins).padStart(2, '0');

  if (refSec >= 3600) {
    const hhStr = String(hrs).padStart(2, '0');
    return `${hhStr}:${mmStr}:${ssStr}.${msStr}`;
  }

  return `${mmStr}:${ssStr}.${msStr}`;
}

/**
 * Parses flexible timecode strings into seconds:
 * Supports HH:MM:SS.mmm, MM:SS.mmm, M:SS.mmm, SS.mmm (with '.' or ',' for milliseconds).
 * Returns null if empty or invalid.
 */
export function parseFlexibleTimecode(input: string): number | null {
  if (!input) return null;
  const clean = input.replace(',', '.').trim();
  if (!clean) return null;

  // Reject characters outside digits, colons, and dot
  if (!/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(clean)) {
    return null;
  }

  const parts = clean.split(':');
  let seconds = 0;

  if (parts.length === 3) {
    const hrs = parseInt(parts[0], 10);
    const mins = parseInt(parts[1], 10);
    const secs = parseFloat(parts[2]);
    if (isNaN(hrs) || isNaN(mins) || isNaN(secs)) return null;
    seconds = hrs * 3600 + mins * 60 + secs;
  } else if (parts.length === 2) {
    const mins = parseInt(parts[0], 10);
    const secs = parseFloat(parts[1]);
    if (isNaN(mins) || isNaN(secs)) return null;
    seconds = mins * 60 + secs;
  } else if (parts.length === 1) {
    const secs = parseFloat(parts[0]);
    if (isNaN(secs)) return null;
    seconds = secs;
  } else {
    return null;
  }

  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return roundToMs(seconds);
}

export interface ResolvedRenderRange {
  enabled: boolean;
  startTime: number;
  endTime: number;
  clipDuration: number;
}

/**
 * Resolves the effective A-B render range against a known track duration.
 * Only active in single-track ('current') render mode when renderRangeEnabled is true.
 */
export function resolveRenderRange(config: RenderConfig, trackDuration: number): ResolvedRenderRange {
  const safeDuration = Number.isFinite(trackDuration) && trackDuration > 0 ? roundToMs(trackDuration) : 0;
  const isApplicable = Boolean(config.renderRangeEnabled) && config.renderMode !== 'playlist';

  const rawStart = Number.isFinite(config.renderRangeStart) ? Math.max(0, config.renderRangeStart!) : 0;
  const hasExplicitEnd =
    config.renderRangeEnd !== undefined &&
    config.renderRangeEnd !== null &&
    Number.isFinite(config.renderRangeEnd) &&
    config.renderRangeEnd > 0;

  if (safeDuration <= 0) {
    const startTime = roundToMs(rawStart);
    const endTime = hasExplicitEnd ? roundToMs(Math.max(startTime, config.renderRangeEnd!)) : 0;
    return {
      enabled: isApplicable && endTime > startTime,
      startTime,
      endTime,
      clipDuration: roundToMs(Math.max(0, endTime - startTime)),
    };
  }

  const minGap = Math.min(0.05, safeDuration);
  const startTime = roundToMs(Math.min(rawStart, Math.max(0, safeDuration - minGap)));
  const rawEnd = hasExplicitEnd ? config.renderRangeEnd! : safeDuration;
  const endTime = roundToMs(Math.min(safeDuration, Math.max(startTime + minGap, rawEnd)));
  const clipDuration = roundToMs(Math.max(0, endTime - startTime));

  return {
    enabled: isApplicable && clipDuration > 0,
    startTime,
    endTime,
    clipDuration,
  };
}

/**
 * Slices an AudioBuffer to [startTime, endTime] in seconds with sample accuracy.
 */
export function sliceAudioBuffer(
  buffer: AudioBuffer,
  startTime: number,
  endTime: number
): AudioBuffer {
  const sampleRate = buffer.sampleRate;
  const startSample = Math.max(0, Math.min(buffer.length - 1, Math.floor(startTime * sampleRate)));
  const endSample = Math.max(startSample + 1, Math.min(buffer.length, Math.ceil(endTime * sampleRate)));
  const frameCount = endSample - startSample;

  if (startSample === 0 && endSample === buffer.length) {
    return buffer;
  }

  const tempCtx = new OfflineAudioContext(buffer.numberOfChannels, frameCount, sampleRate);
  const sliced = tempCtx.createBuffer(buffer.numberOfChannels, frameCount, sampleRate);

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = sliced.getChannelData(ch);
    dst.set(src.subarray(startSample, endSample));
  }

  return sliced;
}

/**
 * Formats an A-B time range into a filesystem-safe tag for exported video filenames.
 */
export function formatRangeForFilename(
  startTime: number,
  endTime: number,
  referenceDuration?: number
): string {
  const a = formatFlexibleTimecode(startTime, referenceDuration).replace(/:/g, '-');
  const b = formatFlexibleTimecode(endTime, referenceDuration).replace(/:/g, '-');
  return `[${a}_${b}]`;
}
