import { LyricLine, LyricWord } from '../types';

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

const expandedWordLinesCache = new WeakMap<LyricLine[], Map<number, LyricLine[]>>();
const expandedWordLinesSet = new WeakSet<LyricLine[]>();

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
    const isExpandedWords = expandedWordLinesSet.has(lyrics);
    const line = lyrics[idx];
    if (line.isBg) {
        if (isExpandedWords) {
            const bgWordEnd = line.endTime !== undefined && line.endTime > line.time
                ? line.endTime
                : getBgLineEndTime(line);
            return {
                start: line.time,
                end: bgWordEnd,
                hasExplicitEnd: true,
            };
        }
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

    const nextDistinctTime = findNextDistinctTimestamp(
        lyrics,
        idx,
        bgVocalMode,
        !isExpandedWords && bgVocalMode === 'auto'
    );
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

export function isStaticLyricDisplayMode(mode?: string): boolean {
    return (
        mode === 'static-all' ||
        mode === 'static-all-2col' ||
        mode === 'static-all-3col' ||
        mode === 'static-compact' ||
        mode === 'static-compact-comma' ||
        mode === 'static-compact-dot' ||
        mode === 'static-compact-clean'
    );
}

export function isSingleActiveLineConfig(
    lyricDisplayMode?: string,
    preset?: string
): boolean {
    return (
        lyricDisplayMode === 'active-only' ||
        lyricDisplayMode === 'word-only' ||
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
    const isExpandedWords = expandedWordLinesSet.has(lyrics);
    const fromLine = lyrics[fromIdx];
    const baseTime = fromLine?.time ?? 0;
    for (let j = fromIdx + 1; j < lyrics.length; j++) {
        const candidate = lyrics[j];
        if (isEmptyLyricLine(candidate) || isStandaloneBgHidden(candidate, bgVocalMode)) continue;
        // In 'auto' bg mode (non-word-expanded), don't let a transient standalone x-bg line prematurely hide a main line
        if (!isExpandedWords && !fromLine?.isBg && candidate.isBg && bgVocalMode === 'auto') continue;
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

    const isExpandedWords = expandedWordLinesSet.has(lyrics);
    const bgFadeOut = !isExpandedWords && bgVocalMode === 'auto' ? BG_VOCAL_FADE_OUT_SEC : 0;

    for (let i = 0; i <= searchLimit; i++) {
        if (lyrics[i].isBg && bgVocalMode !== 'always-hide') {
            const bgEnd = getBgLineEndTime(lyrics[i]) + bgFadeOut;
            if (bgEnd > lastStandaloneBgEnd) lastStandaloneBgEnd = bgEnd;
        }
    }

    if (singleActiveLine) {
        // In single-line mode, stick to the most recently started line (never snap back to an earlier overlapping line)
        for (let i = searchLimit; i >= 0; i--) {
            if (!isTraversableContentLine(lyrics[i], undefined, bgVocalMode)) continue;
            if (lyrics[i].isBg && (bgVocalMode === 'auto' || isExpandedWords)) continue;
            stickyIdx = i;
            latestEnd = getLineEffectiveEndForGap(lyrics[i], bgVocalMode);
            break;
        }
    } else {
        for (let i = 0; i <= searchLimit; i++) {
            if (!isTraversableContentLine(lyrics[i], undefined, bgVocalMode)) continue;
            if (lyrics[i].isBg && (bgVocalMode === 'auto' || isExpandedWords)) continue;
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

export interface StaticColumnLyricItem {
    line: LyricLine;
    originalIndex: number;
    hasBreakBefore: boolean;
}

function collectStaticColumnData(
    lyrics: LyricLine[],
    bgVocalMode: BgVocalMode = 'auto'
): { items: StaticColumnLyricItem[]; weights: number[]; cumBefore: number[]; totalWeight: number } {
    const items: StaticColumnLyricItem[] = [];
    let sawEmptyBreak = false;

    for (let i = 0; i < lyrics.length; i++) {
        const line = lyrics[i];
        if (line.text.trim() === '') {
            sawEmptyBreak = true;
            continue;
        }
        if (isStandaloneBgHidden(line, bgVocalMode)) {
            continue;
        }
        const hasSectionHeader = Boolean(line.part && !line.isBg);
        items.push({
            line,
            originalIndex: i,
            hasBreakBefore: items.length > 0 && (sawEmptyBreak || hasSectionHeader),
        });
        sawEmptyBreak = false;
    }

    const weights = items.map(({ line }) => {
        let w = 1 + Math.floor(Math.max(0, line.text.trim().length - 1) / 40) * 0.65;
        if (line.part && !line.isBg) w += 0.6;
        if (bgVocalMode === 'always-show' && line.bgLines && line.bgLines.length > 0) {
            w += line.bgLines.length * 0.75;
        }
        return w;
    });

    const cumBefore: number[] = new Array(items.length).fill(0);
    let running = 0;
    for (let i = 0; i < items.length; i++) {
        cumBefore[i] = running;
        running += weights[i];
    }

    return { items, weights, cumBefore, totalWeight: running };
}

/**
 * Splits visible lyrics into Left & Right columns (newspaper / songbook top-to-bottom flow),
 * balancing visual height and preferring a natural verse/section break near the midpoint.
 */
export function splitStaticLyricsIntoTwoColumns(
    lyrics: LyricLine[],
    bgVocalMode: BgVocalMode = 'auto'
): { left: StaticColumnLyricItem[]; right: StaticColumnLyricItem[] } {
    const { items, cumBefore, totalWeight } = collectStaticColumnData(lyrics, bgVocalMode);

    if (items.length === 0) return { left: [], right: [] };
    if (items.length === 1) return { left: items, right: [] };

    const halfWeight = totalWeight / 2;

    let bestBalancedIdx = Math.ceil(items.length / 2);
    let bestBalancedDiff = Infinity;
    for (let k = 1; k < items.length; k++) {
        const diff = Math.abs(cumBefore[k] - halfWeight);
        if (diff < bestBalancedDiff - 0.001 || (Math.abs(diff - bestBalancedDiff) <= 0.001 && cumBefore[k] >= halfWeight && cumBefore[bestBalancedIdx] < halfWeight)) {
            bestBalancedDiff = diff;
            bestBalancedIdx = k;
        }
    }

    // Prefer a natural verse / song-part boundary when one falls within 38%..62% of total visual weight
    const minBreakWeight = totalWeight * 0.38;
    const maxBreakWeight = totalWeight * 0.62;
    let bestBreakIdx = -1;
    let bestBreakDiff = Infinity;
    for (let k = 1; k < items.length; k++) {
        if (!items[k].hasBreakBefore) continue;
        const wBefore = cumBefore[k];
        if (wBefore >= minBreakWeight && wBefore <= maxBreakWeight) {
            const diff = Math.abs(wBefore - halfWeight);
            if (diff < bestBreakDiff) {
                bestBreakDiff = diff;
                bestBreakIdx = k;
            }
        }
    }

    const splitIdx = bestBreakIdx !== -1 ? bestBreakIdx : bestBalancedIdx;
    return {
        left: items.slice(0, splitIdx),
        right: items.slice(splitIdx),
    };
}

/**
 * Splits visible lyrics into Left, Center & Right columns (top-to-bottom flow),
 * balancing visual height and preferring natural verse/section breaks near the thirds.
 */
export function splitStaticLyricsIntoThreeColumns(
    lyrics: LyricLine[],
    bgVocalMode: BgVocalMode = 'auto'
): { left: StaticColumnLyricItem[]; center: StaticColumnLyricItem[]; right: StaticColumnLyricItem[] } {
    const { items, cumBefore, totalWeight } = collectStaticColumnData(lyrics, bgVocalMode);

    if (items.length === 0) return { left: [], center: [], right: [] };
    if (items.length === 1) return { left: items, center: [], right: [] };
    if (items.length === 2) return { left: items.slice(0, 1), center: items.slice(1, 2), right: [] };

    const target = totalWeight / 3;
    const scoreTriple = (w1: number, w2: number, w3: number) =>
        (w1 - target) ** 2 + (w2 - target) ** 2 + (w3 - target) ** 2;

    // O(N) two-pointer search for the most balanced cut pair (i, j)
    let bestI = 1;
    let bestJ = 2;
    let bestMax = Infinity;
    let bestVar = Infinity;
    let jPtr = 2;
    for (let i = 1; i < items.length - 1; i++) {
        if (jPtr <= i) jPtr = i + 1;
        const w1 = cumBefore[i];
        const halfRest = w1 + (totalWeight - w1) / 2;
        while (jPtr + 1 < items.length && Math.abs(cumBefore[jPtr + 1] - halfRest) < Math.abs(cumBefore[jPtr] - halfRest)) {
            jPtr++;
        }
        const candidates = jPtr + 1 < items.length ? [jPtr, jPtr + 1] : [jPtr];
        for (const j of candidates) {
            const w2 = cumBefore[j] - w1;
            const w3 = totalWeight - cumBefore[j];
            const maxW = Math.max(w1, w2, w3);
            const variance = scoreTriple(w1, w2, w3);
            if (maxW < bestMax - 0.001 || (Math.abs(maxW - bestMax) <= 0.001 && variance < bestVar)) {
                bestMax = maxW;
                bestVar = variance;
                bestI = i;
                bestJ = j;
            }
        }
    }

    // Prefer natural verse / song-part boundaries when each column holds 21%..45% of total visual weight
    const minColWeight = totalWeight * 0.21;
    const maxColWeight = totalWeight * 0.45;
    const firstBreaks: number[] = [];
    const secondBreaks: number[] = [];
    for (let k = 1; k < items.length; k++) {
        if (!items[k].hasBreakBefore) continue;
        const wBefore = cumBefore[k];
        if (wBefore >= minColWeight && wBefore <= maxColWeight) firstBreaks.push(k);
        if (totalWeight - wBefore >= minColWeight && totalWeight - wBefore <= maxColWeight) secondBreaks.push(k);
    }

    let bestBreakI = -1;
    let bestBreakJ = -1;
    let bestBreakVar = Infinity;
    for (const i of firstBreaks) {
        const w1 = cumBefore[i];
        for (const j of secondBreaks) {
            if (j <= i) continue;
            const w2 = cumBefore[j] - w1;
            if (w2 < minColWeight || w2 > maxColWeight) continue;
            const w3 = totalWeight - cumBefore[j];
            const variance = scoreTriple(w1, w2, w3);
            if (variance < bestBreakVar) {
                bestBreakVar = variance;
                bestBreakI = i;
                bestBreakJ = j;
            }
        }
    }

    const splitI = bestBreakI !== -1 ? bestBreakI : bestI;
    const splitJ = bestBreakJ !== -1 ? bestBreakJ : bestJ;
    return {
        left: items.slice(0, splitI),
        center: items.slice(splitI, splitJ),
        right: items.slice(splitJ),
    };
}

const WORD_CJK_CHAR_RE = /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\uFF00-\uFFEF]/;
const WORD_HYPHEN_END_RE = /[-‐‑‒–—―]$/;
const WORD_HYPHEN_START_RE = /^[-‐‑‒–—―]/;

interface ExtractedWordBlock {
    text: string;
    startTime: number;
    endTime: number;
    words: LyricWord[];
}

function stripOuterParensOnce(text: string): string {
    return text.replace(/^\s*\(+/, '').replace(/\)+(\s*)$/, '$1');
}

function extractWordBlocksFromLine(
    line: LyricLine,
    fallbackLineEnd: number
): ExtractedWordBlock[] {
    const isBg = Boolean(line.isBg);
    const rawWords = (line.words || []).filter(w => w.text !== '\n' && w.text.trim().length > 0);

    if (rawWords.length > 0) {
        // Normalize outer parens added by ensureBgLineFormatting so individual bg words can each wrap cleanly as `(word)`
        const cleanedTokens = rawWords.map((w, idx) => {
            if (!isBg) return w;
            let t = w.text;
            if (idx === 0) t = t.replace(/^(\s*)\(+/, '$1');
            if (idx === rawWords.length - 1) t = t.replace(/\)+(\s*)$/, '$1');
            return { ...w, text: t };
        }).filter(w => w.text.trim().length > 0);

        if (cleanedTokens.length > 0) {
            const hasBoundarySpaces = cleanedTokens.some(w => /^\s|\s$/.test(w.text));

            interface RawWordGroup {
                tokens: LyricWord[];
                joinedByHyphenOnly: boolean;
            }

            const groups: RawWordGroup[] = [];

            for (let i = 0; i < cleanedTokens.length; i++) {
                const curr = cleanedTokens[i];
                if (groups.length === 0) {
                    groups.push({ tokens: [curr], joinedByHyphenOnly: true });
                    continue;
                }

                const prevGroup = groups[groups.length - 1];
                const prev = prevGroup.tokens[prevGroup.tokens.length - 1];
                const prevTrim = prev.text.trim();
                const currTrim = curr.text.trim();

                const isHyphenJoin =
                    (prevTrim.length > 1 && WORD_HYPHEN_END_RE.test(prevTrim)) ||
                    (currTrim.length > 1 && WORD_HYPHEN_START_RE.test(currTrim) && !/^\s/.test(curr.text) && !/\s$/.test(prev.text));

                const isUnspacedSyllableJoin =
                    !isHyphenJoin &&
                    hasBoundarySpaces &&
                    !/\s$/.test(prev.text) &&
                    !/^\s/.test(curr.text) &&
                    prevTrim.length > 0 &&
                    currTrim.length > 0 &&
                    !WORD_CJK_CHAR_RE.test(prevTrim[prevTrim.length - 1]) &&
                    !WORD_CJK_CHAR_RE.test(currTrim[0]);

                if (isHyphenJoin) {
                    prevGroup.tokens.push(curr);
                } else if (isUnspacedSyllableJoin) {
                    prevGroup.tokens.push(curr);
                    prevGroup.joinedByHyphenOnly = false;
                } else {
                    groups.push({ tokens: [curr], joinedByHyphenOnly: true });
                }
            }

            return groups.map(group => {
                const startTime = group.tokens[0].startTime;
                const lastTok = group.tokens[group.tokens.length - 1];
                const endTime = Math.max(startTime + 0.04, lastTok.endTime || (startTime + 0.35));

                let combinedCore = group.tokens.map(t => t.text.trim()).join('');
                if (!combinedCore) combinedCore = group.tokens[0].text.trim();
                const displayText = isBg ? `(${stripOuterParensOnce(combinedCore).trim()})` : combinedCore;

                let subWords: LyricWord[];
                if (group.tokens.length === 1 || !group.joinedByHyphenOnly) {
                    subWords = [{
                        text: displayText,
                        startTime,
                        endTime,
                        ...(isBg ? { isBg: true } : {}),
                    }];
                } else {
                    subWords = group.tokens.map((tok, tIdx) => {
                        let txt = tok.text.trim();
                        if (isBg) {
                            if (tIdx === 0 && !txt.startsWith('(')) txt = '(' + txt;
                            if (tIdx === group.tokens.length - 1 && !txt.endsWith(')')) txt = txt + ')';
                        }
                        return {
                            text: txt,
                            startTime: tok.startTime,
                            endTime: Math.max(tok.startTime + 0.04, tok.endTime || endTime),
                            ...(isBg ? { isBg: true } : {}),
                        };
                    });
                }

                return {
                    text: displayText,
                    startTime,
                    endTime,
                    words: subWords,
                };
            });
        }
    }

    // Fallback for line-only timed lyrics (plain LRC, SRT, VTT): split into word tokens and interpolate timing
    const rawText = isBg ? stripOuterParensOnce(line.text.trim()).trim() : line.text.trim();
    if (!rawText) return [];

    const normalized = rawText.replace(/\s+/g, ' ').trim();
    const hasSpaces = /\s/.test(normalized);
    const tokens = (!hasSpaces && WORD_CJK_CHAR_RE.test(normalized) && normalized.length > 1)
        ? Array.from(normalized)
        : normalized.split(/\s+/).filter(Boolean);

    if (tokens.length === 0) return [];

    const lineStart = line.time;
    const spanDur = Math.max(0.2, fallbackLineEnd - lineStart);
    const totalChars = tokens.reduce((acc, tok) => acc + Math.max(1, tok.length), 0);
    let cursor = lineStart;

    return tokens.map((tok, idx) => {
        const share = (Math.max(1, tok.length) / totalChars) * spanDur;
        const wStart = cursor;
        const wEnd = idx === tokens.length - 1
            ? Math.max(wStart + 0.04, lineStart + spanDur)
            : Math.max(wStart + 0.04, cursor + share);
        cursor += share;
        const displayText = isBg ? `(${tok})` : tok;
        return {
            text: displayText,
            startTime: wStart,
            endTime: wEnd,
            words: [{
                text: displayText,
                startTime: wStart,
                endTime: wEnd,
                ...(isBg ? { isBg: true } : {}),
            }],
        };
    });
}

interface TimeInterval {
    start: number;
    end: number;
}

/**
 * Converts each lyric line's word blocks into standalone `LyricLine` items for "Current Word Only" mode.
 *
 * Background vocal (`x-bg`) handling in "Current Word Only" mode:
 * - Main lyric text always takes priority: main word items never render stacked `bgLines` underneath.
 * - If an `x-bg` phrase (attached `bgLines` or standalone `isBg`) overlaps in time with any main lyric text,
 *   that `x-bg` is automatically hidden (omitted, equivalent to `always-hide`).
 * - If an `x-bg` phrase does NOT overlap with any main lyric text, it automatically displays word-by-word
 *   during its active timestamps (unless `bgVocalMode === 'always-hide'`).
 *
 * Cached by array reference & duration bucket, and idempotent if called on an already-expanded array.
 */
export function expandLyricsToWordLines(lyrics: LyricLine[], duration = 0): LyricLine[] {
    if (!lyrics || lyrics.length === 0) return lyrics;
    if (expandedWordLinesSet.has(lyrics)) return lyrics;

    // Unsynced plain text lyrics (all timestamps 0): keep as-is
    const isUnsynced = lyrics.every(l => l.time === 0 && (l.endTime === undefined || l.endTime === 0));
    if (isUnsynced) return lyrics;

    const durKey = Math.round((duration || 0) * 10);
    let byDur = expandedWordLinesCache.get(lyrics);
    if (byDur) {
        const hit = byDur.get(durKey);
        if (hit) return hit;
    } else {
        byDur = new Map<number, LyricLine[]>();
        expandedWordLinesCache.set(lyrics, byDur);
    }

    // 1. Collect all x-bg candidates (both attached `line.bgLines` and standalone `line.isBg`)
    const rawBgCandidates: LyricLine[] = [];
    for (let i = 0; i < lyrics.length; i++) {
        const line = lyrics[i];
        if (isEmptyLyricLine(line)) continue;
        if (line.isBg) {
            rawBgCandidates.push(line);
        } else if (line.bgLines && line.bgLines.length > 0) {
            for (const bg of line.bgLines) {
                if (!isEmptyLyricLine(bg)) {
                    rawBgCandidates.push(bg.isBg ? bg : { ...bg, isBg: true });
                }
            }
        }
    }

    // 2. Extract word blocks for all main lyric lines & compute merged active main-vocal time intervals
    interface PreparedMainEntry {
        lineIdx: number;
        line: LyricLine;
        blocks: ExtractedWordBlock[];
        hasExplicitWords: boolean;
        hasParentBgLines: boolean;
        nextMainLineTime: number | undefined;
    }

    const preparedMains: PreparedMainEntry[] = [];
    const rawMainIntervals: TimeInterval[] = [];

    for (let i = 0; i < lyrics.length; i++) {
        const line = lyrics[i];
        if (isEmptyLyricLine(line) || line.isBg) continue;

        const hasExplicitWords = Boolean(
            line.words && line.words.some(w => w.text !== '\n' && w.text.trim().length > 0)
        );
        const hasParentBgLines = Boolean(line.bgLines && line.bgLines.length > 0);
        const nextMainDistinct = findNextDistinctTimestamp(lyrics, i, 'always-show', true);

        // Compute fallback span end for line-only lyrics (without stretching across huge instrumental breaks
        // or sequential plain-LRC `[bg: ...]` response cues)
        let fallbackEnd: number;
        if (line.endTime !== undefined && line.endTime > line.time) {
            fallbackEnd = line.endTime;
        } else {
            let nextDistinct = nextMainDistinct;
            let earliestSeqBgStart: number | undefined;
            if (!hasExplicitWords && rawBgCandidates.length > 0) {
                const minMainVocalDur = Math.max(0.5, countLineWords(line.text) * 0.28);
                for (const bg of rawBgCandidates) {
                    if (
                        bg.time >= line.time + minMainVocalDur &&
                        (nextMainDistinct === undefined || bg.time < nextMainDistinct) &&
                        (earliestSeqBgStart === undefined || bg.time < earliestSeqBgStart)
                    ) {
                        earliestSeqBgStart = bg.time;
                    }
                }
                if (earliestSeqBgStart !== undefined) {
                    nextDistinct = nextDistinct !== undefined
                        ? Math.min(nextDistinct, earliestSeqBgStart)
                        : earliestSeqBgStart;
                }
            }

            const approxWords = Math.max(1, countLineWords(line.text));
            const naturalDur = Math.max(1.6, approxWords * AUTO_LRC_SEC_PER_WORD);
            if (nextDistinct !== undefined) {
                const gap = nextDistinct - line.time;
                if (gap <= Math.max(4.0, approxWords * 0.9)) {
                    fallbackEnd = nextDistinct;
                } else {
                    fallbackEnd = Math.min(nextDistinct, line.time + Math.max(naturalDur, Math.min(6.0, approxWords * 0.75)));
                }
            } else {
                const estEnd = line.time + Math.max(2.0, naturalDur);
                fallbackEnd = duration > line.time ? Math.min(duration, estEnd) : estEnd;
            }

            if (earliestSeqBgStart !== undefined && fallbackEnd > earliestSeqBgStart) {
                fallbackEnd = earliestSeqBgStart;
            }
        }

        const blocks = extractWordBlocksFromLine(line, fallbackEnd);
        preparedMains.push({
            lineIdx: i,
            line,
            blocks,
            hasExplicitWords,
            hasParentBgLines,
            nextMainLineTime: nextMainDistinct,
        });

        if (blocks.length === 0) continue;

        // Build continuous main-vocal intervals for this line (bridging <= 0.35s intra-line word micro-gaps,
        // while keeping genuine >= 0.36s mid-line call-and-response pauses open)
        let segStart = blocks[0].startTime;
        let segEnd = blocks[0].endTime;
        if (hasExplicitWords && line.endTime === undefined && blocks.length === 1) {
            // Un-ended eLRC last word had its endTime stretched up to +3s by normalizeLyricWordEndTimes
            segEnd = Math.max(segStart + 0.04, Math.min(segEnd, segStart + 0.5));
        }

        for (let bIdx = 1; bIdx < blocks.length; bIdx++) {
            const b = blocks[bIdx];
            const isLast = bIdx === blocks.length - 1;
            const effectiveBlockEnd = (hasExplicitWords && line.endTime === undefined && isLast)
                ? Math.max(b.startTime + 0.04, Math.min(b.endTime, b.startTime + 0.5))
                : b.endTime;

            if (b.startTime - segEnd <= 0.35) {
                segEnd = Math.max(segEnd, effectiveBlockEnd);
            } else {
                rawMainIntervals.push({ start: segStart, end: segEnd });
                segStart = b.startTime;
                segEnd = effectiveBlockEnd;
            }
        }
        if (!hasParentBgLines && line.endTime !== undefined && line.endTime > segEnd) {
            segEnd = line.endTime;
        }
        rawMainIntervals.push({ start: segStart, end: segEnd });
    }

    rawMainIntervals.sort((a, b) => a.start - b.start || a.end - b.end);
    const mainIntervals: TimeInterval[] = [];
    for (const iv of rawMainIntervals) {
        if (mainIntervals.length === 0) {
            mainIntervals.push({ ...iv });
        } else {
            const prev = mainIntervals[mainIntervals.length - 1];
            if (iv.start <= prev.end + 0.02) {
                prev.end = Math.max(prev.end, iv.end);
            } else {
                mainIntervals.push({ ...iv });
            }
        }
    }

    // 3. Filter x-bg candidates: hide any x-bg that overlaps main lyric text; keep non-overlapping x-bg
    interface KeptBgEntry {
        bg: LyricLine;
        blocks: ExtractedWordBlock[];
        startTime: number;
        endTime: number;
    }

    const keptBgEntries: KeptBgEntry[] = [];

    for (const bg of rawBgCandidates) {
        const hasBgWords = Boolean(
            bg.words && bg.words.some(w => w.text !== '\n' && w.text.trim().length > 0)
        );
        let nextMainStart: number | undefined;
        for (const m of mainIntervals) {
            if (m.start > bg.time + 0.02) {
                nextMainStart = m.start;
                break;
            }
        }

        let bgBlocks: ExtractedWordBlock[];
        if (hasBgWords) {
            bgBlocks = extractWordBlocksFromLine({ ...bg, isBg: true }, getBgLineEndTime(bg));
            if (bgBlocks.length === 0) continue;

            // Clamp eLRC default +0.5s tail fallback if the next main vocal enters right after this word (>= 0.3s)
            const lastIdx = bgBlocks.length - 1;
            const lastBlk = bgBlocks[lastIdx];
            const isDefaultHalfSecTail = Math.abs((lastBlk.endTime - lastBlk.startTime) - 0.5) < 0.015;
            if (
                isDefaultHalfSecTail &&
                nextMainStart !== undefined &&
                nextMainStart >= lastBlk.startTime + 0.3 &&
                nextMainStart < lastBlk.endTime
            ) {
                bgBlocks[lastIdx] = {
                    ...lastBlk,
                    endTime: nextMainStart,
                    words: lastBlk.words.map(w => ({
                        ...w,
                        endTime: Math.min(w.endTime, nextMainStart!),
                    })),
                };
            }
        } else {
            let effectiveBgEnd: number;
            if (bg.endTime !== undefined && bg.endTime > bg.time) {
                effectiveBgEnd = bg.endTime;
            } else {
                const minBgDur = Math.max(0.45, countLineWords(stripOuterParensOnce(bg.text)) * 0.25);
                if (nextMainStart !== undefined && nextMainStart >= bg.time + minBgDur) {
                    effectiveBgEnd = Math.min(bg.time + 2.5, nextMainStart);
                } else {
                    effectiveBgEnd = getBgLineEndTime(bg);
                }
            }
            bgBlocks = extractWordBlocksFromLine({ ...bg, isBg: true }, effectiveBgEnd);
            if (bgBlocks.length === 0) continue;
        }

        const bgStart = bgBlocks[0].startTime;
        const bgEnd = bgBlocks[bgBlocks.length - 1].endTime;

        const overlapsMain = mainIntervals.some(m => {
            const bgDur = Math.max(0.04, bgEnd - bgStart);
            const mDur = Math.max(0.04, m.end - m.start);
            const tol = Math.min(0.08, bgDur * 0.25, mDur * 0.25);
            return bgStart < m.end - tol && bgEnd > m.start + tol;
        });

        if (overlapsMain) {
            continue;
        }

        // Prioritize main lyric timing on any micro (<80ms) boundary touch
        const clampedBlocks = bgBlocks.map(b => ({
            ...b,
            words: b.words.map(w => ({ ...w })),
        }));
        for (const m of mainIntervals) {
            const first = clampedBlocks[0];
            if (m.start <= first.startTime && m.end > first.startTime && m.end < first.endTime) {
                first.startTime = m.end;
                first.words = first.words.map((w, idx) =>
                    idx === 0 ? { ...w, startTime: Math.max(w.startTime, m.end) } : w
                );
            }
            const last = clampedBlocks[clampedBlocks.length - 1];
            if (m.start > last.startTime && m.start < last.endTime && m.end >= last.endTime) {
                last.endTime = m.start;
                last.words = last.words.map((w, idx) =>
                    idx === last.words.length - 1 ? { ...w, endTime: Math.min(w.endTime, m.start) } : w
                );
            }
        }

        keptBgEntries.push({
            bg,
            blocks: clampedBlocks,
            startTime: clampedBlocks[0].startTime,
            endTime: clampedBlocks[clampedBlocks.length - 1].endTime,
        });
    }

    // 4. Emit chronologically ordered word lines (empty markers + main words + non-overlapping x-bg words)
    interface OrderedOutItem {
        line: LyricLine;
        seq: number;
    }
    const orderedOut: OrderedOutItem[] = [];
    let seqCounter = 0;
    let mainCursor = 0;

    for (let i = 0; i < lyrics.length; i++) {
        const line = lyrics[i];
        if (isEmptyLyricLine(line)) {
            orderedOut.push({ line: { ...line }, seq: seqCounter++ });
            continue;
        }
        if (line.isBg) {
            // Standalone bg lines are handled via keptBgEntries below
            continue;
        }

        const prepared = preparedMains[mainCursor++];
        if (!prepared || prepared.blocks.length === 0) {
            const clone = { ...line };
            delete clone.bgLines;
            orderedOut.push({ line: clone, seq: seqCounter++ });
            continue;
        }

        const { blocks, hasExplicitWords, hasParentBgLines, nextMainLineTime } = prepared;
        const lastMainStart = blocks[blocks.length - 1].startTime;

        // Find the earliest kept non-overlapping x-bg starting after this main line's last word (before next main line)
        let nextKeptBgStart: number | undefined;
        for (const kb of keptBgEntries) {
            if (
                kb.startTime > lastMainStart + 0.02 &&
                (nextMainLineTime === undefined || kb.startTime < nextMainLineTime) &&
                (nextKeptBgStart === undefined || kb.startTime < nextKeptBgStart)
            ) {
                nextKeptBgStart = kb.startTime;
            }
        }

        for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
            const block = blocks[bIdx];
            const isLastBlock = bIdx === blocks.length - 1;
            let wordLineEnd: number | undefined;

            if (!isLastBlock) {
                const nextStart = blocks[bIdx + 1].startTime;
                if (nextStart <= block.endTime) {
                    wordLineEnd = Math.max(block.startTime + 0.02, nextStart);
                } else if (nextStart - block.endTime <= 0.35) {
                    // Bridge tiny intra-line micro-gaps so consecutive words don't flicker blank for 1-2 frames
                    wordLineEnd = nextStart;
                } else {
                    wordLineEnd = block.endTime;
                }
            } else {
                if (line.endTime !== undefined && line.endTime > block.startTime) {
                    // Avoid stretching main word end across composite line.endTime that included bgLines
                    wordLineEnd = (hasExplicitWords && hasParentBgLines)
                        ? block.endTime
                        : Math.max(block.endTime, line.endTime);
                } else if (nextKeptBgStart !== undefined) {
                    // Ensure LRC/eLRC main line hands off cleanly to a following non-overlapping x-bg
                    if (nextKeptBgStart <= block.endTime) {
                        wordLineEnd = Math.max(block.startTime + 0.02, nextKeptBgStart);
                    } else if (nextKeptBgStart - block.endTime <= 0.35) {
                        wordLineEnd = nextKeptBgStart;
                    } else {
                        wordLineEnd = block.endTime;
                    }
                } else {
                    // Preserve undefined line endTime for LRC/eLRC so 'default' vs 'auto' visibility matches line mode
                    wordLineEnd = undefined;
                }
            }

            if (wordLineEnd !== undefined && nextKeptBgStart !== undefined && isLastBlock && wordLineEnd > nextKeptBgStart) {
                wordLineEnd = Math.max(block.startTime + 0.02, nextKeptBgStart);
            }

            orderedOut.push({
                line: {
                    time: block.startTime,
                    text: block.text,
                    ...(wordLineEnd !== undefined ? { endTime: wordLineEnd } : {}),
                    words: block.words,
                    ...(line.part ? { part: line.part } : {}),
                    ...(line.agent ? { agent: line.agent } : {}),
                },
                seq: seqCounter++,
            });
        }
    }

    // Append kept non-overlapping x-bg word blocks
    for (const kb of keptBgEntries) {
        const { bg, blocks } = kb;
        let nextMainAfterBg: number | undefined;
        for (const m of mainIntervals) {
            if (m.start >= blocks[blocks.length - 1].startTime + 0.02) {
                nextMainAfterBg = m.start;
                break;
            }
        }

        for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
            const block = blocks[bIdx];
            const isLastBlock = bIdx === blocks.length - 1;
            let bgWordEnd: number;

            if (!isLastBlock) {
                const nextStart = blocks[bIdx + 1].startTime;
                if (nextStart <= block.endTime) {
                    bgWordEnd = Math.max(block.startTime + 0.02, nextStart);
                } else if (nextStart - block.endTime <= 0.35) {
                    bgWordEnd = nextStart;
                } else {
                    bgWordEnd = block.endTime;
                }
            } else {
                bgWordEnd = block.endTime;
                if (bg.endTime !== undefined && bg.endTime > bgWordEnd) {
                    bgWordEnd = nextMainAfterBg !== undefined
                        ? Math.min(bg.endTime, nextMainAfterBg)
                        : bg.endTime;
                }
                if (nextMainAfterBg !== undefined && bgWordEnd > nextMainAfterBg) {
                    bgWordEnd = Math.max(block.startTime + 0.02, nextMainAfterBg);
                }
            }

            orderedOut.push({
                line: {
                    time: block.startTime,
                    endTime: Math.max(block.startTime + 0.02, bgWordEnd),
                    text: block.text,
                    words: block.words,
                    isBg: true,
                    ...(bg.agent ? { agent: bg.agent } : {}),
                },
                seq: seqCounter++,
            });
        }
    }

    orderedOut.sort((a, b) => {
        const dt = a.line.time - b.line.time;
        if (Math.abs(dt) > 1e-4) return dt;
        // At identical timestamps, keep empty markers/original sequence order and prioritize main words after bg
        const bgDiff = (a.line.isBg ? 0 : 1) - (b.line.isBg ? 0 : 1);
        if (bgDiff !== 0 && !isEmptyLyricLine(a.line) && !isEmptyLyricLine(b.line)) return bgDiff;
        return a.seq - b.seq;
    });

    const out = orderedOut.map(item => item.line);
    expandedWordLinesSet.add(out);
    byDur.set(durKey, out);
    return out;
}

/**
 * Resolves the single active word (as a `LyricLine`) from a background vocal sub-line at `time`,
 * so attached `x-bg` sub-lines also display word-by-word in "Current Word Only" mode.
 */
export function getActiveWordFromLine(line: LyricLine, time: number): LyricLine {
    const fallbackEnd = getBgLineEndTime(line);
    const blocks = extractWordBlocksFromLine(line, fallbackEnd);
    if (blocks.length <= 1) return line;

    let chosen = blocks[0];
    for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const nextStart = i < blocks.length - 1 ? blocks[i + 1].startTime : Infinity;
        if (time >= b.startTime && time < nextStart) {
            chosen = b;
            break;
        }
        if (time >= b.startTime) {
            chosen = b;
        }
    }

    return {
        ...line,
        time: chosen.startTime,
        endTime: chosen.endTime,
        text: chosen.text,
        words: chosen.words,
    };
}
