import type { LyricLine, LyricWord } from '../types';
import type { NormalizedTranscriptResult, NormalizedWord } from '../services/localTranscribeService';

function hasLineBg(line: LyricLine): boolean {
  return Boolean(
    line.isBg ||
      (line.bgLines && line.bgLines.length > 0) ||
      (line.words && line.words.some(w => w.isBg))
  );
}

function mergeEmptyWordsInLyricLine(words: LyricWord[]): LyricWord[] {
  if (words.length <= 1) return words.filter(w => (w.text || '').trim().length > 0);
  const out: LyricWord[] = [];
  let pendingStart: number | null = null;
  for (const raw of words) {
    const text = (raw.text || '').trim();
    if (!text) {
      if (out.length > 0) {
        out[out.length - 1] = {
          ...out[out.length - 1],
          endTime: Math.max(out[out.length - 1].endTime, raw.endTime),
        };
      } else if (pendingStart === null) {
        pendingStart = raw.startTime;
      }
      continue;
    }
    const startTime = pendingStart !== null ? Math.min(pendingStart, raw.startTime) : raw.startTime;
    pendingStart = null;
    out.push({ ...raw, text, startTime });
  }
  return out;
}

/**
 * One-click Hot Fix (ported from `sample-lyricsditor/script.js` `performHotFix`):
 * 1. Compact whitespace & merge empty word blocks (skipping background vocal lines)
 * 2. Resolve line-level overlaps & clamp word bounds monotonically (min 20ms)
 * 3. Fill inter-word gaps monotonically so word blocks span each line cleanly
 */
export function applyHotFixToLyricLines(input: LyricLine[]): { lines: LyricLine[]; changed: boolean } {
  if (!input || input.length === 0) return { lines: [], changed: false };
  const beforeSig = JSON.stringify(input);

  // Deep clone so original snapshot stays untouched
  const lines: LyricLine[] = input.map(l => ({
    ...l,
    words: l.words ? l.words.map(w => ({ ...w })) : undefined,
  }));

  lines.sort((a, b) => a.time - b.time);

  // 1. Text & basic cleanup
  for (const l of lines) {
    l.text = (l.text || '').replace(/\s+/g, ' ').trim();
    if (l.words && l.words.length > 0) {
      l.words = l.words.map(w => ({ ...w, text: (w.text || '').trim() }));
      if (!hasLineBg(l)) {
        l.words = mergeEmptyWordsInLyricLine(l.words);
      }
    }
  }

  // 2. Resolve line-level overlaps & word jumps
  const minD = 0.02; // 20ms
  for (let i = 0; i < lines.length - 1; i++) {
    const curr = lines[i];
    const next = lines[i + 1];
    const currEnd =
      curr.endTime !== undefined && Number.isFinite(curr.endTime)
        ? curr.endTime
        : curr.words && curr.words.length > 0
          ? curr.words[curr.words.length - 1].endTime
          : next.time;

    if (currEnd > next.time) {
      const clampedEnd = Math.max(curr.time, next.time);
      curr.endTime = clampedEnd;
      if (curr.words && curr.words.length > 0 && !hasLineBg(curr)) {
        curr.words.sort((a, b) => a.startTime - b.startTime);
        for (const w of curr.words) {
          if (w.startTime > clampedEnd) w.startTime = Math.max(curr.time, clampedEnd - minD);
          if (w.endTime > clampedEnd) w.endTime = Math.max(curr.time, clampedEnd);
        }
        for (let j = 0; j < curr.words.length - 1; j++) {
          if (curr.words[j].endTime > curr.words[j + 1].startTime) {
            curr.words[j + 1].startTime = curr.words[j].endTime;
            curr.words[j + 1].endTime = Math.max(
              curr.words[j + 1].startTime,
              Math.min(clampedEnd, Math.max(curr.words[j + 1].endTime, curr.words[j + 1].startTime + minD))
            );
          }
        }
      }
    }
  }

  // 3. Final monotonic gap fill within lines (skipping lines with background vocals)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!hasLineBg(l) && l.words && l.words.length > 0) {
      l.words.sort((a, b) => a.startTime - b.startTime);
      const nextStart = i < lines.length - 1 ? lines[i + 1].time : undefined;
      const lineEnd =
        l.endTime !== undefined && Number.isFinite(l.endTime)
          ? l.endTime
          : Math.max(
              l.words[l.words.length - 1].endTime,
              nextStart !== undefined ? Math.min(nextStart, l.time + 5) : l.time + 3
            );
      l.endTime = Math.max(l.time, lineEnd);
      l.words[0].startTime = Math.min(l.time, l.endTime);
      for (let j = 0; j < l.words.length - 1; j++) {
        l.words[j + 1].startTime = Math.max(
          l.words[j].startTime,
          Math.min(l.endTime, l.words[j + 1].startTime)
        );
        l.words[j].endTime = l.words[j + 1].startTime;
      }
      l.words[l.words.length - 1].endTime = Math.max(
        l.words[l.words.length - 1].startTime,
        l.endTime
      );
    }
  }

  return {
    lines,
    changed: JSON.stringify(lines) !== beforeSig,
  };
}

/**
 * Applies the same Hot Fix cleanup & monotonic gap-fill to a `NormalizedTranscriptResult`
 * (segments + words) for TranscriptionSettingsModal preview tabs.
 */
export function applyHotFixToNormalizedResult(
  result: NormalizedTranscriptResult
): { result: NormalizedTranscriptResult; changed: boolean } {
  const beforeSig = JSON.stringify({ segments: result.segments, words: result.words });
  const minD = 0.02;

  // Build segments if missing
  const segments =
    result.segments && result.segments.length > 0
      ? result.segments.map(s => ({
          ...s,
          text: (s.text || '').replace(/\s+/g, ' ').trim(),
          words: (s.words || [])
            .map(w => ({ ...w, word: (w.word || '').trim() }))
            .filter(w => w.word.length > 0),
        }))
      : [];

  if (segments.length > 0) {
    segments.sort((a, b) => a.start - b.start);

    // Resolve line-level overlaps
    for (let i = 0; i < segments.length - 1; i++) {
      const curr = segments[i];
      const next = segments[i + 1];
      if (curr.end > next.start) {
        curr.end = Math.max(curr.start, next.start);
        if (curr.words.length > 0) {
          curr.words.sort((a, b) => a.start - b.start);
          for (const w of curr.words) {
            if (w.start > curr.end) w.start = Math.max(curr.start, curr.end - minD);
            if (w.end > curr.end) w.end = Math.max(curr.start, curr.end);
          }
          for (let j = 0; j < curr.words.length - 1; j++) {
            if (curr.words[j].end > curr.words[j + 1].start) {
              curr.words[j + 1].start = curr.words[j].end;
              curr.words[j + 1].end = Math.max(
                curr.words[j + 1].start,
                Math.min(curr.end, Math.max(curr.words[j + 1].end, curr.words[j + 1].start + minD))
              );
            }
          }
        }
      }
    }

    // Monotonic gap fill within each segment
    for (const seg of segments) {
      if (seg.words.length > 0) {
        seg.words.sort((a, b) => a.start - b.start);
        seg.words[0].start = Math.min(seg.start, seg.end);
        for (let j = 0; j < seg.words.length - 1; j++) {
          seg.words[j + 1].start = Math.max(
            seg.words[j].start,
            Math.min(seg.end, seg.words[j + 1].start)
          );
          seg.words[j].end = seg.words[j + 1].start;
        }
        seg.words[seg.words.length - 1].end = Math.max(
          seg.words[seg.words.length - 1].start,
          seg.end
        );
        seg.text = seg.words.map(w => w.word).join(' ');
      }
    }
  }

  // Rebuild flat words list (or clean standalone words if segments were empty)
  let words: NormalizedWord[];
  if (segments.some(s => s.words.length > 0)) {
    words = segments.flatMap(s => s.words);
  } else {
    words = (result.words || [])
      .map(w => ({ ...w, word: (w.word || '').trim() }))
      .filter(w => w.word.length > 0)
      .sort((a, b) => a.start - b.start);
    for (let i = 0; i < words.length - 1; i++) {
      if (words[i].end > words[i + 1].start) {
        words[i].end = Math.max(words[i].start, words[i + 1].start);
      } else if (words[i + 1].start - words[i].end <= 0.35) {
        words[i].end = words[i + 1].start;
      }
    }
  }

  const next: NormalizedTranscriptResult = {
    ...result,
    segments,
    words,
    text: segments.length > 0 ? segments.map(s => s.text).join('\n') : result.text,
  };

  const afterSig = JSON.stringify({ segments: next.segments, words: next.words });
  return { result: next, changed: beforeSig !== afterSig };
}
