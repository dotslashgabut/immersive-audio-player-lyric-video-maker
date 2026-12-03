import { LyricLine } from '../types';

/** Empty LRC marker lines: hide sticky text after this gap duration */
export const AUTO_LYRIC_GAP_THRESHOLD_SEC = 2;
/** TTML/SRT: hide (don't sticky) when uncued gap between lines exceeds this */
export const AUTO_TTML_GAP_HIDE_THRESHOLD_SEC = 3;
/** LRC tail: apply end-of-track hide when remaining audio exceeds this */
export const AUTO_LRC_TAIL_THRESHOLD_SEC = 10;
/** Max time the final LRC line stays visible once tail-hide is active */
export const AUTO_LRC_LAST_LINE_MAX_DISPLAY_SEC = 10;
/** Hide final-line lyrics this many seconds before audio ends (caps long outros) */
export const AUTO_LRC_END_HIDE_BUFFER_SEC = 4.5;
/** Max display/highlight duration for last word in a line (Enhanced LRC) */
export const LAST_WORD_MAX_DURATION_SEC = 3;
/** Plain LRC: estimated seconds per word when inferring line display duration */
export const AUTO_LRC_SEC_PER_WORD = 0.55;
/** Plain LRC: minimum visible duration for any line */
export const AUTO_LRC_MIN_LINE_DISPLAY_SEC = 2;
/** Background vocal (x-bg) fade-in duration in 'auto' mode */
export const BG_VOCAL_FADE_IN_SEC = 0.25;
/** Background vocal (x-bg) fade-out duration in 'auto' mode */
export const BG_VOCAL_FADE_OUT_SEC = 0.3;

export type BgVocalMode = 'auto' | 'always-show' | 'always-hide';

export interface BgVocalVisibilityState {
    visible: boolean;
    alpha: number;
    isActive: boolean;
    start: number;
    end: number;
}

export interface AutoLyricVisibilityState {
    autoHideLyrics: boolean;
    displayIdx: number;
    virtualActiveIdx: number;
    activeIndices: number[];
}

export function isEmptyLyricLine(line: LyricLine | undefined | null): boolean {
    if (!line) return true;
    return line.text.trim() === '';
}

export function isStandaloneBgHidden(line: LyricLine | undefined | null, bgVocalMode: BgVocalMode = 'auto'): boolean {
    if (!line) return true;
    return Boolean(line.isBg && bgVocalMode === 'always-hide');
}

export function getBgLineEndTime(bgLine: LyricLine): number {
    let end = bgLine.endTime ?? 0;
    if (bgLine.words && bgLine.words.length > 0) {
        const maxW = Math.max(...bgLine.words.map(w => w.endTime));
        if (maxW > end) end = maxW;
    }
    if (end <= bgLine.time) {
        end = bgLine.time + 2.5;
    }
    return end;
}

export function getBgVocalState(
    bgLine: LyricLine,
    time: number,
    bgVocalMode: BgVocalMode = 'auto'
): BgVocalVisibilityState {
    const start = bgLine.time;
    const end = getBgLineEndTime(bgLine);

    if (bgVocalMode === 'always-hide') {
        return { visible: false, alpha: 0, isActive: false, start, end };
    }

    const isActive = time >= start && time < end;

    if (bgVocalMode === 'always-show') {
        return {
            visible: true,
            alpha: isActive ? 1 : 0.72,
            isActive,
            start,
            end,
        };
    }

    // 'auto' mode: smooth fade in right before start, smooth fade out right after end
    const fadeIn = BG_VOCAL_FADE_IN_SEC;
    const fadeOut = BG_VOCAL_FADE_OUT_SEC;
    if (time < start - fadeIn || time > end + fadeOut) {
        return { visible: false, alpha: 0, isActive: false, start, end };
    }

    let alpha = 1;
    if (time < start) {
        alpha = Math.max(0, Math.min(1, (time - (start - fadeIn)) / fadeIn));
    } else if (time > end) {
        alpha = Math.max(0, Math.min(1, 1 - (time - end) / fadeOut));
    }

    return {
        visible: alpha > 0.01,
        alpha,
        isActive,
        start,
        end,
    };
}

/**
 * Groups attached `bgLines` into minimal non-overlapping visual slots:
 * - Sequential (non-overlapping) `x-bg` sub-lines share a single slot so they fade in/out in place
 *   without changing the parent line's block height or shifting the main lyric text.
 * - Simultaneously overlapping `x-bg` sub-lines occupy separate slots so they don't draw over each other.
 */
export function packBgSubLineSlots(bgLines: LyricLine[] | undefined): LyricLine[][] {
    if (!bgLines || bgLines.length === 0) return [];
    if (bgLines.length === 1) return [[bgLines[0]]];

    const sorted = [...bgLines].sort((a, b) => a.time - b.time);
    const slots: LyricLine[][] = [];
    for (const bg of sorted) {
        let placed = false;
        for (const slot of slots) {
            const prev = slot[slot.length - 1];
            if (getBgLineEndTime(prev) <= bg.time + 0.05) {
                slot.push(bg);
                placed = true;
                break;
            }
        }
        if (!placed) {
            slots.push([bg]);
        }
    }
    return slots;
}

function findNextDistinctTimestamp(
    lyrics: LyricLine[],
    fromIdx: number,
    bgVocalMode: BgVocalMode = 'auto',
    skipStandaloneBg = false
): number | undefined {
    const baseTime = lyrics[fromIdx]?.time ?? 0;
    for (let j = fromIdx + 1; j < lyrics.length; j++) {
        if (isStandaloneBgHidden(lyrics[j], bgVocalMode)) continue;
        if (skipStandaloneBg && lyrics[j].isBg) continue;
        if (lyrics[j].time > baseTime + 0.02) {
            return lyrics[j].time;
        }
    }
    return undefined;
}

export interface CompositeLineBounds {
    start: number;
    end: number | undefined;
    hasExplicitEnd: boolean;
}

/**
 * Computes the continuous, unbroken active window `[start, end)` for a lyric line,
 * seamlessly bridging the main lyric text and all of its attached `x-bg` (`bgLines`)
 * so the main lyric text never hides/blinks while `x-bg` tags show or hide.
 */
export function getCompositeLineBounds(
    lyrics: LyricLine[],
    idx: number,
    bgVocalMode: BgVocalMode = 'auto'
): CompositeLineBounds {
    if (idx < 0 || idx >= lyrics.length) {
        return { start: 0, end: 0, hasExplicitEnd: false };
    }
    const line = lyrics[idx];
    if (line.isBg) {
        if (bgVocalMode === 'auto') {
            return {
                start: line.time - BG_VOCAL_FADE_IN_SEC,
                end: getBgLineEndTime(line) + BG_VOCAL_FADE_OUT_SEC,
                hasExplicitEnd: true,
            };
        }
        const bgEnd = line.endTime !== undefined && line.endTime > line.time
            ? line.endTime
            : (findNextDistinctTimestamp(lyrics, idx, bgVocalMode) ?? getBgLineEndTime(line));
        return {
            start: line.time,
            end: bgEnd,
            hasExplicitEnd: Boolean(line.endTime !== undefined && line.endTime > line.time),
        };
    }

    const maxWordEnd = line.words && line.words.length > 0
        ? Math.max(...line.words.map(w => w.endTime))
        : undefined;

    const nextDistinctTime = findNextDistinctTimestamp(lyrics, idx, bgVocalMode, bgVocalMode === 'auto');
    let mainEnd: number | undefined;
    let hasExplicitEnd = false;

    if (line.endTime !== undefined && line.endTime > line.time) {
        mainEnd = Math.max(line.endTime, maxWordEnd ?? 0);
        hasExplicitEnd = true;
    } else if (maxWordEnd !== undefined && nextDistinctTime !== undefined && maxWordEnd > nextDistinctTime) {
        mainEnd = maxWordEnd;
        hasExplicitEnd = true;
    } else {
        mainEnd = nextDistinctTime;
    }

    let start = line.time;
    let end = mainEnd;

    if (bgVocalMode !== 'always-hide' && line.bgLines && line.bgLines.length > 0) {
        const fadeIn = bgVocalMode === 'auto' ? BG_VOCAL_FADE_IN_SEC : 0;
        const fadeOut = bgVocalMode === 'auto' ? BG_VOCAL_FADE_OUT_SEC : 0;
        const minBgStart = Math.min(...line.bgLines.map(bg => bg.time - fadeIn));
        const maxBgEnd = Math.max(...line.bgLines.map(bg => getBgLineEndTime(bg) + fadeOut));
        start = Math.min(start, minBgStart);
        end = end !== undefined ? Math.max(end, maxBgEnd) : maxBgEnd;
        hasExplicitEnd = true;
    }

    return { start, end, hasExplicitEnd };
}

/** Check whether the main lyric line itself (excluding attached bgLines) is within its active timing window. */
export function isMainLyricLineActive(
    lyrics: LyricLine[],
    idx: number,
    time: number,
    bgVocalMode: BgVocalMode = 'auto'
): boolean {
    if (idx < 0 || idx >= lyrics.length) return false;
    const line = lyrics[idx];
    if (isEmptyLyricLine(line) || isStandaloneBgHidden(line, bgVocalMode)) return false;

    if (line.isBg) {
        if (bgVocalMode === 'auto') {
            return getBgVocalState(line, time, 'auto').visible;
        }
        const bgEnd = line.endTime !== undefined && line.endTime > line.time
            ? line.endTime
            : (findNextDistinctTimestamp(lyrics, idx, bgVocalMode) ?? getBgLineEndTime(line));
        return time >= line.time && time < bgEnd;
    }

    const maxWordEnd = line.words && line.words.length > 0
        ? Math.max(...line.words.map(w => w.endTime))
        : undefined;

    if (line.endTime !== undefined && line.endTime > line.time) {
        const end = Math.max(line.endTime, maxWordEnd ?? 0);
        return time >= line.time && time < end;
    }

    const nextDistinctTime = findNextDistinctTimestamp(lyrics, idx, bgVocalMode, bgVocalMode === 'auto');
    if (maxWordEnd !== undefined && nextDistinctTime !== undefined && maxWordEnd > nextDistinctTime) {
        return time >= line.time && time < maxWordEnd;
    }

    return time >= line.time && (nextDistinctTime === undefined || time < nextDistinctTime);
}

export function isSingleActiveLineConfig(
    lyricDisplayMode?: string,
    preset?: string
): boolean {
    return (
        lyricDisplayMode === 'active-only' ||
        preset === 'slideshow' ||
        preset === 'subtitle' ||
        preset === 'one_line' ||
        preset === 'one_line_up'
    );
}

function findNextContentStartTimestamp(
    lyrics: LyricLine[],
    fromIdx: number,
    bgVocalMode: BgVocalMode = 'auto'
): number | undefined {
    const fromLine = lyrics[fromIdx];
    const baseTime = fromLine?.time ?? 0;
    for (let j = fromIdx + 1; j < lyrics.length; j++) {
        const candidate = lyrics[j];
        if (isEmptyLyricLine(candidate) || isStandaloneBgHidden(candidate, bgVocalMode)) continue;
        // In 'auto' bg mode, don't let a transient standalone x-bg line prematurely hide a main line
        if (!fromLine?.isBg && candidate.isBg && bgVocalMode === 'auto') continue;
        const candidateBounds = getCompositeLineBounds(lyrics, j, bgVocalMode);
        if (candidateBounds.start > baseTime + 0.02) {
            return candidateBounds.start;
        }
    }
    return undefined;
}

/**
 * Returns ALL non-empty lyric line indices that are active at `time`.
 * Uses `getCompositeLineBounds` so a main line with `x-bg` sub-lines stays continuously active
 * across the entire main + `x-bg` window without dropping out or blinking in between.
 */
export function findActiveLyricIndices(
    lyrics: LyricLine[],
    time: number,
    bgVocalMode: BgVocalMode = 'auto',
    singleActiveLine = false
): number[] {
    const active: number[] = [];
    for (let i = 0; i < lyrics.length; i++) {
        const line = lyrics[i];
        if (isEmptyLyricLine(line) || isStandaloneBgHidden(line, bgVocalMode)) continue;

        if (singleActiveLine) {
            const nextContentTime = findNextContentStartTimestamp(lyrics, i, bgVocalMode);
            if (nextContentTime !== undefined && time >= nextContentTime) {
                continue;
            }
        }

        const bounds = getCompositeLineBounds(lyrics, i, bgVocalMode);
        if (time >= bounds.start && (bounds.end === undefined || time < bounds.end)) {
            active.push(i);
        }
    }

    if (singleActiveLine && active.length > 1) {
        // Prefer the active main line over a standalone x-bg if both are active simultaneously
        for (let k = active.length - 1; k >= 0; k--) {
            if (!lyrics[active[k]].isBg) {
                return [active[k]];
            }
        }
        return [active[active.length - 1]];
    }
    return active;
}

function findActiveEmptyMarkerIndex(lyrics: LyricLine[], time: number): number {
    for (let i = lyrics.length - 1; i >= 0; i--) {
        const line = lyrics[i];
        if (!isEmptyLyricLine(line)) continue;
        const end = line.endTime !== undefined && line.endTime > line.time
            ? line.endTime
            : findNextDistinctTimestamp(lyrics, i, 'always-show');
        if (time >= line.time && (end === undefined || time < end)) {
            return i;
        }
    }
    return -1;
}

export function findActiveLyricIndex(
    lyrics: LyricLine[],
    time: number,
    bgVocalMode: BgVocalMode = 'auto',
    singleActiveLine = false
): number {
    const active = findActiveLyricIndices(lyrics, time, bgVocalMode, singleActiveLine);
    if (active.length > 0) {
        return active[active.length - 1];
    }
    return findActiveEmptyMarkerIndex(lyrics, time);
}

export function lyricsHaveLineEndTimes(lyrics: LyricLine[]): boolean {
    return lyrics.some(l => !isEmptyLyricLine(l) && l.endTime !== undefined);
}

function isTraversableContentLine(
    line: LyricLine,
    time?: number,
    bgVocalMode: BgVocalMode = 'auto'
): boolean {
    if (isEmptyLyricLine(line)) return false;
    if (line.isBg) {
        if (bgVocalMode === 'always-hide') return false;
        if (bgVocalMode === 'auto' && time !== undefined) {
            return getBgVocalState(line, time, 'auto').visible;
        }
    }
    return true;
}

function findLastContentIndex(
    lyrics: LyricLine[],
    fromIdx: number,
    bgVocalMode: BgVocalMode = 'auto',
    time?: number
): number {
    for (let i = Math.min(fromIdx, lyrics.length - 1); i >= 0; i--) {
        if (isTraversableContentLine(lyrics[i], time, bgVocalMode)) return i;
    }
    return -1;
}

function findNextContentIndex(
    lyrics: LyricLine[],
    fromIdx: number,
    bgVocalMode: BgVocalMode = 'auto',
    time?: number
): number {
    for (let i = Math.max(0, fromIdx + 1); i < lyrics.length; i++) {
        if (isTraversableContentLine(lyrics[i], time, bgVocalMode)) return i;
    }
    return -1;
}

function findNextContentAfterTime(
    lyrics: LyricLine[],
    time: number,
    bgVocalMode: BgVocalMode = 'auto'
): number {
    return lyrics.findIndex(l => l.time > time && !isEmptyLyricLine(l) && !isStandaloneBgHidden(l, bgVocalMode));
}

function countLineWords(text: string): number {
    return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Estimated end of on-screen display for LRC / Enhanced LRC lines (no line endTime). */
export function getLrcLineDisplayEnd(
    lyrics: LyricLine[],
    lineIdx: number,
    bgVocalMode: BgVocalMode = 'auto'
): number {
    const line = lyrics[lineIdx];
    const nextTime = findNextDistinctTimestamp(lyrics, lineIdx, bgVocalMode);

    let maxBgEnd = 0;
    if (bgVocalMode !== 'always-hide' && line.bgLines && line.bgLines.length > 0) {
        maxBgEnd = Math.max(...line.bgLines.map(bg => getBgLineEndTime(bg)));
    }

    if (line.words && line.words.length > 0) {
        const lastWord = line.words[line.words.length - 1];
        let end = Math.max(lastWord.endTime, maxBgEnd);
        if (nextTime !== undefined && lastWord.endTime <= nextTime) {
            end = Math.min(end, nextTime);
        }
        return end;
    }

    const wordCount = countLineWords(line.text);
    const predicted =
        line.time +
        Math.max(AUTO_LRC_MIN_LINE_DISPLAY_SEC, wordCount * AUTO_LRC_SEC_PER_WORD);

    if (nextTime !== undefined) {
        const gap = nextTime - line.time;
        if (gap <= 10) {
            return Math.max(nextTime, maxBgEnd);
        } else {
            return Math.max(Math.min(Math.max(predicted, line.time + 10), nextTime), maxBgEnd);
        }
    }
    return Math.max(predicted, maxBgEnd);
}

function getLrcLastLineHideTime(lineStartTime: number, duration: number): number {
    return Math.min(
        lineStartTime + AUTO_LRC_LAST_LINE_MAX_DISPLAY_SEC,
        duration - AUTO_LRC_END_HIDE_BUFFER_SEC
    );
}

function hideUntilNext(
    nextContentIdx: number,
    fallbackIdx: number
): AutoLyricVisibilityState {
    return {
        autoHideLyrics: true,
        displayIdx: -1,
        virtualActiveIdx: nextContentIdx !== -1 ? nextContentIdx : fallbackIdx,
        activeIndices: [],
    };
}

function showLines(activeIndices: number[], primaryIdx?: number): AutoLyricVisibilityState {
    const idx = primaryIdx ?? (activeIndices.length > 0 ? activeIndices[activeIndices.length - 1] : -1);
    return {
        autoHideLyrics: false,
        displayIdx: idx,
        virtualActiveIdx: idx,
        activeIndices,
    };
}

/** Walk non-empty main lyric lines relative to a center index (skips empty LRC markers and transient standalone bg lines in 'auto' mode so neighbours don't blink). */
export function getContentIndexAtOffset(
    lyrics: LyricLine[],
    centerIdx: number,
    offset: number,
    bgVocalMode: BgVocalMode = 'auto',
    time?: number
): number {
    if (lyrics.length === 0) return -1;

    const isStableNeighbourLine = (line: LyricLine) => {
        if (isEmptyLyricLine(line)) return false;
        if (line.isBg) {
            // In 'auto' or 'always-hide' mode, standalone x-bg lines shouldn't displace prev/next main lines
            return bgVocalMode === 'always-show';
        }
        return true;
    };

    let anchorIdx = centerIdx;
    if (
        anchorIdx < 0 ||
        anchorIdx >= lyrics.length ||
        !isTraversableContentLine(lyrics[anchorIdx], time, bgVocalMode)
    ) {
        const prev = findLastContentIndex(lyrics, anchorIdx >= 0 ? anchorIdx - 1 : lyrics.length - 1, bgVocalMode, time);
        const next = findNextContentIndex(lyrics, anchorIdx >= 0 ? anchorIdx - 1 : -1, bgVocalMode, time);
        anchorIdx = prev !== -1 ? prev : next;
        if (anchorIdx === -1) return -1;
    }

    if (offset === 0) return anchorIdx;

    let idx = anchorIdx;
    let steps = Math.abs(offset);
    const forward = offset > 0;

    while (steps > 0) {
        if (forward) {
            let next = -1;
            for (let i = idx + 1; i < lyrics.length; i++) {
                if (isStableNeighbourLine(lyrics[i])) {
                    next = i;
                    break;
                }
            }
            if (next === -1) return -1;
            idx = next;
        } else {
            let prev = -1;
            for (let i = idx - 1; i >= 0; i--) {
                if (isStableNeighbourLine(lyrics[i])) {
                    prev = i;
                    break;
                }
            }
            if (prev === -1) return -1;
            idx = prev;
        }
        steps--;
    }

    return idx;
}

function getLineEffectiveEndForGap(line: LyricLine, bgVocalMode: BgVocalMode): number {
    let end = line.endTime ?? line.time;
    if (line.words && line.words.length > 0) {
        const wEnd = Math.max(...line.words.map(w => w.endTime));
        if (wEnd > end) end = wEnd;
    }
    if (bgVocalMode !== 'always-hide' && line.bgLines && line.bgLines.length > 0) {
        const fadeOut = bgVocalMode === 'auto' ? BG_VOCAL_FADE_OUT_SEC : 0;
        const bgEnd = Math.max(...line.bgLines.map(bg => getBgLineEndTime(bg) + fadeOut));
        if (bgEnd > end) end = bgEnd;
    }
    return end;
}

function resolveTimedAutoVisibility(
    lyrics: LyricLine[],
    time: number,
    activeIndices: number[],
    emptyMarkerIdx: number,
    bgVocalMode: BgVocalMode,
    singleActiveLine = false
): AutoLyricVisibilityState {
    if (activeIndices.length > 0) {
        return showLines(activeIndices);
    }

    if (emptyMarkerIdx !== -1) {
        const gapStart = lyrics[emptyMarkerIdx].time;
        const stickyIdx = findLastContentIndex(lyrics, emptyMarkerIdx - 1, bgVocalMode, time);
        if (stickyIdx === -1) {
            return hideUntilNext(findNextContentIndex(lyrics, emptyMarkerIdx, bgVocalMode), 0);
        }
        if (time - gapStart < AUTO_LYRIC_GAP_THRESHOLD_SEC) {
            return showLines([stickyIdx], stickyIdx);
        }
        return hideUntilNext(findNextContentIndex(lyrics, emptyMarkerIdx, bgVocalMode), stickyIdx);
    }

    const nextContentIdx = findNextContentAfterTime(lyrics, time, bgVocalMode);
    if (nextContentIdx === 0) {
        return hideUntilNext(0, 0);
    }

    const searchLimit = nextContentIdx > 0 ? nextContentIdx - 1 : lyrics.length - 1;
    let stickyIdx = -1;
    let latestEnd = -Infinity;
    let lastStandaloneBgEnd = -Infinity;

    for (let i = 0; i <= searchLimit; i++) {
        if (lyrics[i].isBg && bgVocalMode !== 'always-hide') {
            const bgEnd = getBgLineEndTime(lyrics[i]) + (bgVocalMode === 'auto' ? BG_VOCAL_FADE_OUT_SEC : 0);
            if (bgEnd > lastStandaloneBgEnd) lastStandaloneBgEnd = bgEnd;
        }
    }

    if (singleActiveLine) {
        // In single-line mode, stick to the most recently started line (never snap back to an earlier overlapping line)
        for (let i = searchLimit; i >= 0; i--) {
            if (!isTraversableContentLine(lyrics[i], undefined, bgVocalMode)) continue;
            if (lyrics[i].isBg && bgVocalMode === 'auto') continue;
            stickyIdx = i;
            latestEnd = getLineEffectiveEndForGap(lyrics[i], bgVocalMode);
            break;
        }
    } else {
        for (let i = 0; i <= searchLimit; i++) {
            if (!isTraversableContentLine(lyrics[i], undefined, bgVocalMode)) continue;
            if (lyrics[i].isBg && bgVocalMode === 'auto') continue;
            const end = getLineEffectiveEndForGap(lyrics[i], bgVocalMode);
            if (end >= latestEnd) {
                latestEnd = end;
                stickyIdx = i;
            }
        }
    }

    if (stickyIdx === -1) {
        return hideUntilNext(nextContentIdx !== -1 ? nextContentIdx : 0, 0);
    }

    // Do not revive a finished main line after a later standalone x-bg vocal has already played and faded out
    if (lastStandaloneBgEnd > latestEnd && time >= lastStandaloneBgEnd) {
        return hideUntilNext(nextContentIdx !== -1 ? nextContentIdx : -1, stickyIdx);
    }

    if (nextContentIdx === -1) {
        if (time >= latestEnd) {
            return hideUntilNext(-1, stickyIdx);
        }
        return showLines([stickyIdx], stickyIdx);
    }

    const nextLine = lyrics[nextContentIdx];
    const gapStart = latestEnd;
    const gapEnd = nextLine.time;
    const gapDuration = gapEnd - gapStart;

    if (time >= gapStart) {
        if (gapDuration > AUTO_TTML_GAP_HIDE_THRESHOLD_SEC) {
            return hideUntilNext(nextContentIdx, stickyIdx);
        }
        return showLines([stickyIdx], stickyIdx);
    }

    return showLines([stickyIdx], stickyIdx);
}

function resolveLrcAutoVisibility(
    lyrics: LyricLine[],
    time: number,
    duration: number,
    activeIndices: number[],
    emptyMarkerIdx: number,
    bgVocalMode: BgVocalMode
): AutoLyricVisibilityState {
    const lastContentIdx = findLastContentIndex(lyrics, lyrics.length - 1, bgVocalMode);

    if (activeIndices.length > 0) {
        const visibleActive = activeIndices.filter(idx => {
            const displayEnd = getLrcLineDisplayEnd(lyrics, idx, bgVocalMode);
            const nextContentIdx = findNextContentIndex(lyrics, idx, bgVocalMode);
            if (time >= displayEnd && nextContentIdx !== -1) {
                return false;
            }
            if (
                duration > 0 &&
                lastContentIdx !== -1 &&
                idx === lastContentIdx &&
                nextContentIdx === -1
            ) {
                const anchorTime = lyrics[lastContentIdx].time;
                const tailDuration = duration - anchorTime;
                if (tailDuration > AUTO_LRC_TAIL_THRESHOLD_SEC && time >= getLrcLastLineHideTime(anchorTime, duration)) {
                    return false;
                }
            }
            return true;
        });

        if (visibleActive.length > 0) {
            return showLines(visibleActive);
        }

        const primaryIdx = activeIndices[activeIndices.length - 1];
        const nextContentIdx = findNextContentIndex(lyrics, primaryIdx, bgVocalMode);
        return hideUntilNext(nextContentIdx, primaryIdx);
    }

    if (emptyMarkerIdx !== -1) {
        const gapStart = lyrics[emptyMarkerIdx].time;
        const stickyIdx = findLastContentIndex(lyrics, emptyMarkerIdx - 1, bgVocalMode, time);

        if (stickyIdx === -1) {
            const nxt = findNextContentIndex(lyrics, emptyMarkerIdx, bgVocalMode);
            return hideUntilNext(nxt !== -1 ? nxt : 0, 0);
        }

        if (time - gapStart < AUTO_LYRIC_GAP_THRESHOLD_SEC) {
            return showLines([stickyIdx], stickyIdx);
        }

        return hideUntilNext(findNextContentIndex(lyrics, emptyMarkerIdx, bgVocalMode), stickyIdx);
    }

    const firstContent = findNextContentIndex(lyrics, -1, bgVocalMode);
    return hideUntilNext(firstContent !== -1 ? firstContent : 0, 0);
}

export function resolveAutoLyricVisibility(
    lyrics: LyricLine[],
    time: number,
    duration = 0,
    bgVocalMode: BgVocalMode = 'auto',
    singleActiveLine = false
): AutoLyricVisibilityState {
    const activeIndices = findActiveLyricIndices(lyrics, time, bgVocalMode, singleActiveLine);
    const emptyMarkerIdx = activeIndices.length === 0 ? findActiveEmptyMarkerIndex(lyrics, time) : -1;

    if (lyricsHaveLineEndTimes(lyrics)) {
        return resolveTimedAutoVisibility(lyrics, time, activeIndices, emptyMarkerIdx, bgVocalMode, singleActiveLine);
    }

    return resolveLrcAutoVisibility(lyrics, time, duration, activeIndices, emptyMarkerIdx, bgVocalMode);
}
