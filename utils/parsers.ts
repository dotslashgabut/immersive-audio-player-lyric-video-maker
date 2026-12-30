import { LyricLine, LyricWord } from '../types';
import { LAST_WORD_MAX_DURATION_SEC } from './lyricVisibility';
import { detectAndNormalizeRawJson, normalizedResultToLyricLines } from '../services/localTranscribeService';
import { loadTranscriptionConfig } from '../services/transcriptionConfig';

const fixCJKSpacing = (text: string): string => {
  const cjkRegex = /([\u4E00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uFF00-\uFFEF])\s+([\u4E00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uFF00-\uFFEF])/g;
  return text.replace(cjkRegex, '$1$2');
};

const decodeHTMLEntities = (text: string): string => {
  if (!text) return text;
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
};

export const parseTimestamp = (timeStr: string): number => {
  if (!timeStr) return 0;

  const clean = timeStr.replace(',', '.').trim();
  const parts = clean.split(':');

  let seconds = 0;

  if (parts.length === 3) {
    // HH:MM:SS.mmm
    seconds += parseInt(parts[0], 10) * 3600;
    seconds += parseInt(parts[1], 10) * 60;
    seconds += parseFloat(parts[2]);
  } else if (parts.length === 2) {
    // MM:SS.mmm
    seconds += parseInt(parts[0], 10) * 60;
    seconds += parseFloat(parts[1]);
  } else if (parts.length === 1) {
    seconds += parseFloat(parts[0]);
  }

  return isNaN(seconds) ? 0 : seconds;
};

/** Extend inferred last-word durations (Enhanced LRC) up to 3s or next line start. */
export function normalizeLyricWordEndTimes(lyrics: LyricLine[]): LyricLine[] {
  if (lyrics.length === 0) return lyrics;

  return lyrics.map((line, idx) => {
    const normalizedBgLines = line.bgLines && line.bgLines.length > 0
      ? normalizeLyricWordEndTimes(line.bgLines)
      : line.bgLines;

    if (!line.words || line.words.length === 0) {
      return normalizedBgLines !== line.bgLines ? { ...line, bgLines: normalizedBgLines } : line;
    }

    let nextContentTime: number | undefined;
    for (let j = idx + 1; j < lyrics.length; j++) {
      if (lyrics[j].text.trim() !== '' && lyrics[j].time > line.time + 0.02) {
        nextContentTime = lyrics[j].time;
        break;
      }
    }

    const words = line.words.map((word, wi) => {
      if (wi < line.words!.length - 1) return word;

      const inferredShort = word.endTime - word.startTime <= 0.51;
      if (!inferredShort) return word;

      let endTime = word.startTime + LAST_WORD_MAX_DURATION_SEC;
      if (line.endTime !== undefined && line.endTime > word.startTime) {
        endTime = Math.min(endTime, line.endTime);
      } else if (nextContentTime !== undefined) {
        endTime = Math.min(endTime, nextContentTime);
      }
      endTime = Math.max(endTime, word.startTime + 0.05);
      return { ...word, endTime };
    });

    const maxWordEnd = Math.max(...words.map(w => w.endTime));
    const effectiveEndTime = line.endTime !== undefined
      ? Math.max(line.endTime, maxWordEnd)
      : (nextContentTime !== undefined && maxWordEnd > nextContentTime ? maxWordEnd : line.endTime);

    return {
      ...line,
      words,
      ...(effectiveEndTime !== undefined ? { endTime: effectiveEndTime } : {}),
      ...(normalizedBgLines ? { bgLines: normalizedBgLines } : {}),
    };
  });
}

export const formatTime = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const SONG_PART_TAG_RE = /\[\s*(?:lrc\s*:\s*)?song[-_ ]?part\s*:\s*([^\]]*?)\s*\]/i;
const LRC_META_KEY_RE = /^(ti|ar|al|by|au|la|offset|re|ve|length|id|tool|kana|qq|total)\s*:/i;

const prettySongPart = (v: string): string =>
  String(v || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

export function detectSongPartHeader(line: string): string | null {
  if (!line) return null;
  const trimmed = line.trim();
  if (!trimmed) return null;

  const explicitMatch = SONG_PART_TAG_RE.exec(trimmed);
  if (explicitMatch && trimmed.replace(SONG_PART_TAG_RE, '').trim() === '') {
    return prettySongPart(explicitMatch[1]);
  }

  // Bracketed section header: [Verse], [Verse 1], [Chorus], [Bridge], [Pre-Chorus], etc.
  const bracketMatch = trimmed.match(/^\[([a-zA-Z0-9\s\-_:,'\.()&/]+)\]$/);
  if (bracketMatch) {
    const inner = bracketMatch[1].trim();
    if (!inner) return null;
    if (/^\d{1,3}:\d{2}/.test(inner)) return null;
    if (LRC_META_KEY_RE.test(inner)) return null;
    if (/^(?:x-)?bg\b/i.test(inner) || /^(?:v\d+|ch)\s*:/i.test(inner)) return null;
    if (/^song[-_ ]?part\s*:/i.test(inner)) {
      return prettySongPart(inner.replace(/^song[-_ ]?part\s*:/i, ''));
    }
    return prettySongPart(inner);
  }

  // Colon header: Verse 1:, Chorus:, Bridge:, Intro:, Outro:, Pre-Chorus:, etc.
  const colonMatch = trimmed.match(
    /^(Verse(?:\s+\d+)?|Chorus(?:\s+\d+)?|Bridge(?:\s+\d+)?|Intro|Outro|Pre[- ]?Chorus(?:\s+\d+)?|Post[- ]?Chorus(?:\s+\d+)?|Hook(?:\s+\d+)?|Solo|Interlude|Instrumental|Refrain|Break|Coda)\s*:$/i
  );
  if (colonMatch) {
    return prettySongPart(colonMatch[1]);
  }

  return null;
}

function ensureBgLineFormatting(line: LyricLine): LyricLine {
  let text = line.text.trim();
  if (!text) return { ...line, isBg: true };

  const stripOuterParens = (s: string) => s.replace(/^\(+/, '').replace(/\)+$/, '').trim();
  const inner = stripOuterParens(text);
  const formattedText = inner ? `(${inner})` : text;

  let words = line.words ? line.words.map(w => ({ ...w, isBg: true })) : undefined;
  if (words && words.length > 0) {
    const nonNewlineIndices = words
      .map((w, idx) => (w.text !== '\n' && w.text.trim().length > 0 ? idx : -1))
      .filter(idx => idx !== -1);
    if (nonNewlineIndices.length > 0) {
      const firstIdx = nonNewlineIndices[0];
      const lastIdx = nonNewlineIndices[nonNewlineIndices.length - 1];
      words = words.map((w, idx) => {
        if (idx !== firstIdx && idx !== lastIdx) return w;
        let wt = w.text;
        if (idx === firstIdx && !wt.trimStart().startsWith('(')) {
          wt = '(' + wt.trimStart();
        }
        if (idx === lastIdx) {
          const trailingSpace = /\s+$/.exec(wt)?.[0] || '';
          const core = wt.trimEnd();
          if (!core.endsWith(')')) {
            wt = core + ')' + trailingSpace;
          }
        }
        return { ...w, text: wt, isBg: true };
      });
    }
  }

  return {
    ...line,
    text: formattedText,
    words,
    isBg: true,
  };
}

function getLineMaxEnd(line: LyricLine): number {
  let end = line.endTime ?? (line.time + 2.5);
  if (line.words && line.words.length > 0) {
    const wordEnd = Math.max(...line.words.map(w => w.endTime));
    if (wordEnd > end) end = wordEnd;
  }
  if (line.bgLines && line.bgLines.length > 0) {
    for (const bg of line.bgLines) {
      const bgEnd = getLineMaxEnd(bg);
      if (bgEnd > end) end = bgEnd;
    }
  }
  return end;
}

/** Attach standalone background vocal lines (`isBg`) to overlapping main lines when appropriate. */
function attachStandaloneBgLines(lines: LyricLine[]): LyricLine[] {
  if (lines.length === 0) return lines;

  const sorted = [...lines].sort((a, b) => {
    const dt = a.time - b.time;
    if (Math.abs(dt) > 0.001) return dt;
    return (a.isBg ? 1 : 0) - (b.isBg ? 1 : 0);
  });

  // Pre-attach lead-in bg lines that start shortly before and overlap into the next main line
  const consumed = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (!cur.isBg || cur.text.trim() === '') continue;

    let prevMainIdx = -1;
    for (let p = i - 1; p >= 0; p--) {
      if (!sorted[p].isBg && sorted[p].text.trim() !== '') {
        prevMainIdx = p;
        break;
      }
    }
    let nextMainIdx = -1;
    for (let n = i + 1; n < sorted.length; n++) {
      if (!sorted[n].isBg && sorted[n].text.trim() !== '') {
        nextMainIdx = n;
        break;
      }
    }
    const curEnd = getLineMaxEnd(cur);
    if (prevMainIdx !== -1) {
      const prevMain = sorted[prevMainIdx];
      const prevEnd = getLineMaxEnd(prevMain);
      const nextMain = nextMainIdx !== -1 ? sorted[nextMainIdx] : undefined;
      const overlapsPrev = cur.time <= prevEnd + 0.35 && curEnd >= prevMain.time - 0.1;
      const isLeadInToNext = Boolean(
        nextMain &&
        cur.time >= nextMain.time - 1.2 &&
        curEnd > nextMain.time + 0.15 &&
        cur.time > prevEnd + 0.1
      );
      const followsPrevClosely =
        !isLeadInToNext &&
        cur.time > prevEnd + 0.35 &&
        cur.time <= prevEnd + 2.5 &&
        (!nextMain || cur.time < nextMain.time - 0.05);

      if (overlapsPrev || followsPrevClosely) {
        prevMain.bgLines = [...(prevMain.bgLines || []), ensureBgLineFormatting(cur)];
        consumed.add(i);
        continue;
      }
    }

    // Otherwise check if cur is a lead-in bg vocal right before nextMain
    if (nextMainIdx !== -1) {
      const nextMain = sorted[nextMainIdx];
      if (cur.time >= nextMain.time - 1.2 && curEnd >= nextMain.time - 0.1) {
        nextMain.bgLines = [...(nextMain.bgLines || []), ensureBgLineFormatting(cur)];
        consumed.add(i);
      }
    }
  }

  return sorted
    .filter((_, idx) => !consumed.has(idx))
    .map(l => (l.isBg ? ensureBgLineFormatting(l) : l));
}

function deduplicateConsecutiveSongParts(lines: LyricLine[]): LyricLine[] {
  let lastPart = '';
  return lines.map(line => {
    if (line.isBg || line.text.trim() === '') return line;
    if (line.part) {
      const norm = line.part.trim();
      if (norm.toLowerCase() === lastPart.toLowerCase()) {
        const clone = { ...line };
        delete clone.part;
        return clone;
      }
      lastPart = norm;
    }
    return line;
  });
}

function parseLrcTimeToken(minStr: string, secStr: string, fracStr?: string): number {
  const minutes = parseInt(minStr, 10) || 0;
  const seconds = parseInt(secStr, 10) || 0;
  let time = minutes * 60 + seconds;
  if (fracStr) {
    const denom = Math.pow(10, fracStr.length);
    time += parseInt(fracStr, 10) / denom;
  }
  return time;
}

export const parseLRC = (lrcContent: string): LyricLine[] => {
  const rawLines = lrcContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lyrics: LyricLine[] = [];
  const lineTimeRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTimeRegex = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
  const standaloneBgLineRegex = /^\s*\[\s*(?:x-)?bg\s*:\s*([\s\S]*?)\]\s*$/i;

  let pendingPart = '';

  const buildChannelWords = (
    rawWords: { text: string; startTime: number; explicitEnd?: number; isBg?: boolean }[]
  ): { words: LyricWord[]; explicitLastEnd?: number } => {
    const out: LyricWord[] = [];
    for (let i = 0; i < rawWords.length; i++) {
      const rw = rawWords[i];
      const parts = rw.text.split('\n');
      parts.forEach((p, pIdx) => {
        if (p) {
          out.push({
            text: p,
            startTime: rw.startTime,
            endTime: rw.explicitEnd && pIdx === parts.length - 1 ? rw.explicitEnd : 0,
            ...(rw.isBg ? { isBg: true } : {}),
          });
        }
        if (pIdx < parts.length - 1) {
          out.push({
            text: '\n',
            startTime: rw.startTime,
            endTime: rw.startTime,
            ...(rw.isBg ? { isBg: true } : {}),
          });
        }
      });
    }

    let explicitLastEnd: number | undefined;
    for (let i = 0; i < out.length; i++) {
      if (out[i].endTime > out[i].startTime) {
        if (i === out.length - 1) explicitLastEnd = out[i].endTime;
        continue;
      }
      // Find next non-newline word start
      let nextStart: number | undefined;
      for (let k = i + 1; k < out.length; k++) {
        if (out[k].text !== '\n') {
          nextStart = out[k].startTime;
          break;
        }
      }
      if (nextStart !== undefined && nextStart > out[i].startTime) {
        out[i].endTime = nextStart;
      } else {
        out[i].endTime = out[i].startTime + 0.5;
      }
    }

    return { words: out, explicitLastEnd };
  };

  rawLines.forEach(rawLine => {
    let line = rawLine;

    const partMatch = SONG_PART_TAG_RE.exec(line);
    if (partMatch) {
      pendingPart = prettySongPart(partMatch[1]);
      line = line.replace(SONG_PART_TAG_RE, '');
      if (!line.trim()) return;
    }

    // Check standalone [bg: <00:10.00>Ooh ...] line without [mm:ss.xx] prefix
    const standaloneBgMatch = standaloneBgLineRegex.exec(line);
    let forcedLineBg = false;
    let timeMatches = [...line.matchAll(lineTimeRegex)];

    if (standaloneBgMatch && timeMatches.length === 0) {
      forcedLineBg = true;
      line = standaloneBgMatch[1];
      timeMatches = [...line.matchAll(lineTimeRegex)];
    }

    if (timeMatches.length === 0 && !(line.includes('<') && wordTimeRegex.test(line))) {
      wordTimeRegex.lastIndex = 0;
      const headerPart = detectSongPartHeader(line);
      if (headerPart) {
        pendingPart = headerPart;
      }
      return;
    }
    wordTimeRegex.lastIndex = 0;

    let rawContent = line.replace(lineTimeRegex, '').trim();
    rawContent = rawContent.replace(/\\n/g, '\n');

    // Check inline [Verse] / [Chorus] prefix right after line timestamp
    const inlineSectionMatch = rawContent.match(/^\[\s*([a-zA-Z][a-zA-Z0-9\s\-_,'\.()&/]*)\s*\]\s*([\s\S]*)$/);
    if (inlineSectionMatch) {
      const candidate = inlineSectionMatch[1].trim();
      if (
        !LRC_META_KEY_RE.test(candidate) &&
        !/^(?:x-)?bg\b/i.test(candidate) &&
        !/^(?:v\d+|ch)\b/i.test(candidate)
      ) {
        pendingPart = prettySongPart(candidate);
        rawContent = inlineSectionMatch[2].trim();
      }
    }

    // Check line-level bg or vocal agent prefix (e.g. [bg: ...], bg: ..., x-bg: ..., v1: ..., v2: ...)
    let lineIsBg = forcedLineBg;
    let lineAgent: string | undefined;

    const wrappedBgMatch = rawContent.match(/^\[\s*(?:x-)?bg\s*:\s*([\s\S]*?)\]\s*$/i);
    if (wrappedBgMatch) {
      lineIsBg = true;
      rawContent = wrappedBgMatch[1].trim();
    } else {
      const agentPrefixMatch = rawContent.match(/^\s*\[?\s*((?:x-)?bg|v\d+|ch)\s*:\s*\]?\s*([\s\S]*)$/i);
      if (agentPrefixMatch && !rawContent.startsWith('[')) {
        const tag = agentPrefixMatch[1].toLowerCase();
        if (tag === 'bg' || tag === 'x-bg') {
          lineIsBg = true;
        } else {
          lineAgent = tag;
        }
        rawContent = agentPrefixMatch[2].trim();
      } else if (/^\[\s*(?:x-)?bg\s*\]/i.test(rawContent)) {
        lineIsBg = true;
        rawContent = rawContent.replace(/^\[\s*(?:x-)?bg\s*\]\s*/i, '').trim();
      }
    }

    const wordMatches = [...rawContent.matchAll(wordTimeRegex)];
    const timestamps: number[] = timeMatches.map(m => parseLrcTimeToken(m[1], m[2], m[3]));
    if (timestamps.length === 0 && wordMatches.length > 0) {
      const fm = wordMatches[0];
      timestamps.push(parseLrcTimeToken(fm[1], fm[2], fm[3]));
    }
    if (timestamps.length === 0) return;

    if (wordMatches.length > 0) {
      const mainRaw: { text: string; startTime: number; explicitEnd?: number; isBg?: boolean }[] = [];
      const bgRaw: { text: string; startTime: number; explicitEnd?: number; isBg?: boolean }[] = [];

      let activeIsBg = lineIsBg;
      if (wordMatches[0].index !== undefined && wordMatches[0].index > 0) {
        const pre = rawContent.substring(0, wordMatches[0].index).trim();
        if (/\[?\s*(?:x-)?bg\s*:/i.test(pre) || pre.startsWith('(')) {
          activeIsBg = true;
        } else if (/\[?\s*(?:v\d+|ch)\s*:/i.test(pre)) {
          const am = pre.match(/(v\d+|ch)/i);
          if (am) lineAgent = am[1].toLowerCase();
          activeIsBg = false;
        }
      }

      for (let i = 0; i < wordMatches.length; i++) {
        const wm = wordMatches[i];
        const wStart = parseLrcTimeToken(wm[1], wm[2], wm[3]);
        const segStart = (wm.index || 0) + wm[0].length;
        const segEnd = i < wordMatches.length - 1 ? wordMatches[i + 1].index! : rawContent.length;
        const segRaw = rawContent.substring(segStart, segEnd);

        // Strip embedded control markers from word display text
        let cleanedSeg = segRaw
          .replace(lineTimeRegex, '')
          .replace(/\[\s*(?:x-)?bg\s*:/gi, '')
          .replace(/(?:^|\s)(?:x-)?bg\s*:/gi, ' ')
          .replace(/\[?\s*(?:v\d+|ch)\s*:\s*\]?/gi, '')
          .replace(/[\[\]]/g, '');

        const targetBucket = activeIsBg ? bgRaw : mainRaw;

        if (!cleanedSeg.replace(/[()]/g, '').trim()) {
          // Trailing end-timestamp marker (e.g. <00:14.50> or <00:14.50>] or <00:14.50>))
          if (targetBucket.length > 0) {
            const prevW = targetBucket[targetBucket.length - 1];
            if (!prevW.explicitEnd && wStart > prevW.startTime) {
              prevW.explicitEnd = wStart;
            }
          }
        } else {
          if (activeIsBg) {
            cleanedSeg = cleanedSeg.replace(/^\s*\(+/, '').replace(/\)+(\s*)$/, '$1');
          }
          if (cleanedSeg.trim() || cleanedSeg.includes('\n')) {
            targetBucket.push({
              text: cleanedSeg,
              startTime: wStart,
              isBg: activeIsBg,
            });
          }
        }

        // Update channel state for subsequent words based on markers in segRaw
        if (!lineIsBg) {
          if (/\[\s*(?:x-)?bg\s*:/i.test(segRaw) || /(?:^|\s)(?:x-)?bg\s*:/i.test(segRaw) || segRaw.includes('(')) {
            activeIsBg = true;
          }
          if (/\[?\s*(?:v\d+|ch)\s*:/i.test(segRaw)) {
            const am = segRaw.match(/(v\d+|ch)/i);
            if (am && !lineAgent) lineAgent = am[1].toLowerCase();
            activeIsBg = false;
          }
          if ((segRaw.includes(']') || segRaw.includes(')')) && !/\[\s*(?:x-)?bg\s*:/i.test(segRaw)) {
            activeIsBg = false;
          }
        }
      }

      const builtMain = mainRaw.length > 0 ? buildChannelWords(mainRaw) : null;
      const builtBg = bgRaw.length > 0 ? buildChannelWords(bgRaw) : null;

      timestamps.forEach((ts, matchIdx) => {
        const partForLine = matchIdx === 0 && pendingPart && !lineIsBg ? pendingPart : undefined;
        if (matchIdx === 0 && pendingPart && (!lineIsBg || !builtMain)) {
          if (!lineIsBg) pendingPart = '';
        }

        if (builtMain && builtMain.words.length > 0) {
          const mainText = builtMain.words
            .map(w => w.text)
            .join('')
            .replace(/[ \t]+/g, ' ')
            .trim();
          const lineStart = Math.min(ts, builtMain.words[0].startTime);
          const lineObj: LyricLine = {
            time: lineStart,
            text: mainText,
            words: builtMain.words.map(w => ({ ...w })),
            ...(builtMain.explicitLastEnd ? { endTime: builtMain.explicitLastEnd } : {}),
            ...(partForLine ? { part: partForLine } : {}),
            ...(lineAgent ? { agent: lineAgent } : {}),
          };

          if (builtBg && builtBg.words.length > 0) {
            const bgText = builtBg.words
              .map(w => w.text)
              .join('')
              .replace(/[ \t]+/g, ' ')
              .trim();
            const bgStart = builtBg.words[0].startTime;
            const bgEnd = builtBg.explicitLastEnd ?? builtBg.words[builtBg.words.length - 1].endTime;
            lineObj.bgLines = [
              ensureBgLineFormatting({
                time: bgStart,
                endTime: bgEnd,
                text: bgText,
                words: builtBg.words.map(w => ({ ...w, isBg: true })),
                isBg: true,
              }),
            ];
          }

          lyrics.push(lineObj);
        } else if (builtBg && builtBg.words.length > 0) {
          const bgText = builtBg.words
            .map(w => w.text)
            .join('')
            .replace(/[ \t]+/g, ' ')
            .trim();
          const bgStart = Math.min(ts, builtBg.words[0].startTime);
          const bgEnd = builtBg.explicitLastEnd ?? builtBg.words[builtBg.words.length - 1].endTime;
          lyrics.push(
            ensureBgLineFormatting({
              time: bgStart,
              endTime: bgEnd,
              text: bgText,
              words: builtBg.words.map(w => ({ ...w, isBg: true })),
              isBg: true,
            })
          );
        }
      });
    } else {
      // Line-timed LRC (no <mm:ss.xx> word tags)
      // Check inline [bg: ...] suffix on plain LRC line: e.g. "[00:10.00]Main vocal [bg: Ooh yeah]"
      let inlineBgText = '';
      const inlineBgMatch = rawContent.match(/\[\s*(?:x-)?bg\s*:\s*([^\]]+)\]/i);
      if (inlineBgMatch && !lineIsBg) {
        inlineBgText = inlineBgMatch[1].trim();
        rawContent = rawContent.replace(inlineBgMatch[0], '').trim();
      }

      const cleanText = rawContent.replace(/  +/g, ' ').trim();

      timestamps.forEach((time, matchIdx) => {
        const partForLine = matchIdx === 0 && pendingPart && !lineIsBg && cleanText !== '' ? pendingPart : undefined;
        if (partForLine) pendingPart = '';

        const entry: LyricLine = {
          time,
          text: cleanText,
          ...(partForLine ? { part: partForLine } : {}),
          ...(lineAgent ? { agent: lineAgent } : {}),
          ...(lineIsBg ? { isBg: true } : {}),
        };

        if (inlineBgText) {
          entry.bgLines = [
            ensureBgLineFormatting({
              time,
              text: inlineBgText,
              isBg: true,
            }),
          ];
        }

        lyrics.push(lineIsBg && cleanText ? ensureBgLineFormatting(entry) : entry);
      });
    }
  });

  const attached = attachStandaloneBgLines(lyrics);
  const deduped = deduplicateConsecutiveSongParts(attached);
  return normalizeLyricWordEndTimes(deduped);
};

export const parseSRT = (srtContent: string): LyricLine[] => {
  const content = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!content) return [];
  const blocks = content.split(/\n\n+/);
  const lyrics: LyricLine[] = [];

  const timeRegex = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

  const parseTime = (timeStr: string): number | null => {
    const match = timeStr.trim().match(timeRegex);
    if (match) {
      const hrs = parseInt(match[1], 10);
      const mins = parseInt(match[2], 10);
      const secs = parseInt(match[3], 10);
      const msStr = match[4].padEnd(3, '0').slice(0, 3);
      const ms = parseInt(msStr, 10);
      return hrs * 3600 + mins * 60 + secs + ms / 1000;
    }
    return null;
  };

  blocks.forEach(block => {
    const lines = block.split('\n').map(l => l.trim()).filter((_, i, arr) => i > 0 || arr.length > 0);
    if (lines.length < 2) return;

    // Support both numbered SRT blocks and indexless SRT blocks
    let timeLineIdx = -1;
    for (let i = 0; i < Math.min(3, lines.length); i++) {
      if (lines[i].includes('-->')) {
        timeLineIdx = i;
        break;
      }
    }
    if (timeLineIdx === -1) return;

    const timeLine = lines[timeLineIdx];
    const textLines = lines.slice(timeLineIdx + 1);
    const rawText = decodeHTMLEntities(
      textLines
        .join('\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\{\\[^}]*\}/g, '')
        .trim()
    );
    const text = fixCJKSpacing(rawText);

    const times = timeLine.split('-->');
    if (times.length >= 2) {
      const startTime = parseTime(times[0]);
      const endTime = parseTime(times[1]);

      if (startTime !== null && text) {
        lyrics.push({
          time: startTime,
          text,
          endTime: endTime !== null && endTime > startTime ? endTime : undefined,
        });
      }
    }
  });

  return lyrics.sort((a, b) => a.time - b.time);
};

export const parseTTML = (ttmlContent: string): LyricLine[] => {
  const lyrics: LyricLine[] = [];
  try {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(ttmlContent, 'text/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      return [];
    }

    const ttEl = xmlDoc.documentElement;
    const getAttr = (el: Element, name: string): string | null => {
      if (el.hasAttribute(name)) return el.getAttribute(name);
      const targetLower = name.toLowerCase();
      for (let i = 0; i < el.attributes.length; i++) {
        const attr = el.attributes[i];
        const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
        if (local === targetLower) return attr.value;
      }
      return null;
    };

    const getRole = (el: Element): string => {
      return (
        el.getAttribute('ttm:role') ||
        el.getAttributeNS?.('http://www.w3.org/ns/ttml#metadata', 'role') ||
        getAttr(el, 'role') ||
        ''
      );
    };

    const getAgent = (el: Element): string => {
      return (
        el.getAttribute('ttm:agent') ||
        el.getAttributeNS?.('http://www.w3.org/ns/ttml#metadata', 'agent') ||
        getAttr(el, 'agent') ||
        ''
      );
    };

    const isBackgroundRole = (role: string, localName?: string): boolean => {
      if (localName === 'bg') return true;
      if (!role) return false;
      const r = role.trim().toLowerCase();
      return r === 'x-bg' || r === 'bg' || r === 'x-background' || r === 'background' || r === 'x-bg-vocal' || /\bx-bg\b/.test(r);
    };

    const frameRate = parseFloat(getAttr(ttEl, 'frameRate') || '30') || 30;
    const tickRate = parseFloat(getAttr(ttEl, 'tickRate') || '10000000') || 10000000;

    const getTime = (t: string | null): number | undefined => {
      if (!t) return undefined;
      const val = t.trim();
      const offMatch = /^([+-]?\d+(?:\.\d+)?)(h|m|s|ms|f|t)$/.exec(val);
      if (offMatch) {
        const num = parseFloat(offMatch[1]);
        const unit = offMatch[2];
        if (unit === 'h') return num * 3600;
        if (unit === 'm') return num * 60;
        if (unit === 's') return num;
        if (unit === 'ms') return num / 1000;
        if (unit === 'f') return num / frameRate;
        if (unit === 't') return num / tickRate;
      }
      return parseTimestamp(val);
    };

    const findSongPartHolder = (el: Element): { holder: Element; part: string } | null => {
      let cur: Node | null = el;
      while (cur && cur.nodeType === 1) {
        const elem = cur as Element;
        for (let i = 0; i < elem.attributes.length; i++) {
          const attr = elem.attributes[i];
          const localNorm = (attr.localName || attr.name.split(':').pop() || '')
            .replace(/[^a-z]/gi, '')
            .toLowerCase();
          if ((localNorm === 'songpart' || attr.name.replace(/[^a-z]/gi, '').toLowerCase().endsWith('songpart')) && attr.value.trim()) {
            return { holder: elem, part: prettySongPart(attr.value) };
          }
        }
        cur = elem.parentNode;
      }
      return null;
    };

    const allElements = Array.from(xmlDoc.getElementsByTagName('*'));
    const ps = allElements.filter(el => (el.localName || el.tagName.split(':').pop() || '').toLowerCase() === 'p');
    let lastPartHolder: Element | null = null;
    let lastPPartName = '';

    interface RawTok {
      text: string;
      start?: number;
      end?: number;
      timed: boolean;
    }

    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      let pStart = getTime(getAttr(p, 'begin'));
      let pEnd = getTime(getAttr(p, 'end'));
      const pDur = getTime(getAttr(p, 'dur'));
      if (pStart !== undefined && pEnd === undefined && pDur !== undefined) {
        pEnd = pStart + pDur;
      }

      const pRole = getRole(p);
      const pAgent = getAgent(p) || undefined;
      const pLocal = (p.localName || p.tagName.split(':').pop() || '').toLowerCase();
      const pIsBg = isBackgroundRole(pRole, pLocal);

      const mainSegments: RawTok[][] = [[]];
      const bgSegments: RawTok[][] = [[]];
      let currentBgBucket: RawTok[][] | null = null;

      const walk = (
        node: Node,
        inhStart: number | undefined,
        inhEnd: number | undefined,
        isTimedSpan: boolean,
        inBg: boolean
      ) => {
        const children = Array.from(node.childNodes);
        for (const child of children) {
          if (child.nodeType === 3) {
            const target = inBg ? (currentBgBucket || bgSegments) : mainSegments;
            const raw = decodeHTMLEntities((child.nodeValue || '').replace(/[\r\n\t]+/g, ' '));
            if (!raw) continue;
            if (isTimedSpan) {
              target[target.length - 1].push({
                text: raw,
                start: inhStart,
                end: inhEnd,
                timed: inhStart !== undefined,
              });
            } else {
              const pieces = raw.split(/(\s+)/);
              for (const piece of pieces) {
                if (!piece) continue;
                if (/^\s+$/.test(piece)) {
                  const curSeg = target[target.length - 1];
                  if (curSeg.length > 0 && !curSeg[curSeg.length - 1].text.endsWith(' ')) {
                    curSeg[curSeg.length - 1].text += ' ';
                  }
                } else {
                  target[target.length - 1].push({
                    text: piece,
                    start: inhStart,
                    end: inhEnd,
                    timed: false,
                  });
                }
              }
            }
          } else if (child.nodeType === 1) {
            const elem = child as Element;
            const lname = (elem.localName || elem.tagName.split(':').pop() || '').toLowerCase();
            if (lname === 'br') {
              const target = inBg ? (currentBgBucket || bgSegments) : mainSegments;
              target.push([]);
              continue;
            }
            if (lname === 'metadata' || lname === 'rt' || lname === 'rp') continue;
            const role = getRole(elem);
            const roleLower = role.trim().toLowerCase();
            if (roleLower === 'x-translation' || roleLower === 'x-roman' || roleLower === 'x-transliteration') continue;

            const isBgTag = isBackgroundRole(role, lname);
            const childIsBg = inBg || isBgTag;
            const prevBucket = currentBgBucket;
            if (isBgTag && !inBg) {
              if (bgSegments[bgSegments.length - 1].length > 0) {
                bgSegments.push([]);
              }
              currentBgBucket = bgSegments;
            }

            const sBegin = getTime(getAttr(elem, 'begin'));
            const sEnd = getTime(getAttr(elem, 'end'));
            const sDur = getTime(getAttr(elem, 'dur'));
            const effStart = sBegin !== undefined ? sBegin : inhStart;
            const effEnd = sEnd !== undefined
              ? sEnd
              : (sBegin !== undefined && sDur !== undefined ? sBegin + sDur : inhEnd);

            walk(elem, effStart, effEnd, sBegin !== undefined || isTimedSpan, childIsBg);

            if (isBgTag && !inBg) {
              currentBgBucket = prevBucket;
              if (bgSegments[bgSegments.length - 1].length > 0) {
                bgSegments.push([]);
              }
            }
          }
        }
      };

      walk(p, pStart, pEnd, false, pIsBg);

      const finalize = (segList: RawTok[][], isBgBlock: boolean): LyricLine[] => {
        const built: LyricLine[] = [];
        for (const segTokens of segList) {
          const cleanTokens: RawTok[] = [];
          for (const tok of segTokens) {
            if (!tok.text.trim()) {
              if (cleanTokens.length > 0 && !cleanTokens[cleanTokens.length - 1].text.endsWith(' ')) {
                cleanTokens[cleanTokens.length - 1].text += ' ';
              }
              continue;
            }
            cleanTokens.push({
              ...tok,
              text: tok.text.replace(/\s+/g, ' '),
            });
          }
          if (cleanTokens.length === 0) continue;

          cleanTokens[0].text = cleanTokens[0].text.replace(/^\s+/, '');
          cleanTokens[cleanTokens.length - 1].text = cleanTokens[cleanTokens.length - 1].text.replace(/\s+$/, '');

          const firstTimed = cleanTokens.find(w => w.start !== undefined);
          const lastTimed = [...cleanTokens].reverse().find(w => w.end !== undefined || w.start !== undefined);
          const lineStart = firstTimed?.start ?? pStart;
          if (lineStart === undefined) continue;
          let lineEnd = lastTimed
            ? (lastTimed.end !== undefined ? lastTimed.end : lastTimed.start! + 0.5)
            : pEnd;
          if (lineEnd !== undefined && lineEnd <= lineStart) lineEnd = lineStart + 2.5;

          const hasTimedWords = cleanTokens.some(w => w.timed && w.start !== undefined);
          let words: LyricWord[] | undefined;

          if (hasTimedWords) {
            const effEnd = lineEnd ?? (lineStart + 2.5);
            words = [];
            for (let k = 0; k < cleanTokens.length; k++) {
              const w = cleanTokens[k];
              const prevEnd = k > 0 ? words[k - 1].endTime : lineStart;
              const nextStart = cleanTokens.slice(k + 1).find(x => x.start !== undefined)?.start ?? effEnd;
              const startTime = w.start !== undefined ? w.start : prevEnd;
              const endTime = w.end !== undefined && w.end > startTime
                ? w.end
                : Math.max(startTime + 0.06, nextStart);
              words.push({
                text: w.text,
                startTime,
                endTime,
                ...(isBgBlock ? { isBg: true } : {}),
              });
            }
          }

          const joinedText = fixCJKSpacing(cleanTokens.map(w => w.text).join('').replace(/\s+/g, ' ').trim());
          if (!joinedText) continue;

          const finalStart = words && words.length > 0 ? Math.min(lineStart, words[0].startTime) : lineStart;
          const finalEnd = words && words.length > 0
            ? Math.max(lineEnd ?? 0, ...words.map(w => w.endTime))
            : lineEnd;

          const lineItem: LyricLine = {
            time: finalStart,
            text: joinedText,
            endTime: finalEnd,
            words,
            ...(pAgent ? { agent: pAgent } : {}),
            ...(isBgBlock ? { isBg: true } : {}),
          };

          built.push(isBgBlock ? ensureBgLineFormatting(lineItem) : lineItem);
        }
        return built;
      };

      const builtMain = finalize(mainSegments, false);
      const partInfo = findSongPartHolder(p);
      if (builtMain.length > 0) {
        if (partInfo) {
          const holderLocal = (partInfo.holder.localName || partInfo.holder.tagName.split(':').pop() || '').toLowerCase();
          if (holderLocal === 'p') {
            if (partInfo.part.toLowerCase() !== lastPPartName.toLowerCase()) {
              builtMain[0].part = partInfo.part;
              lastPPartName = partInfo.part;
            }
          } else if (partInfo.holder !== lastPartHolder) {
            builtMain[0].part = partInfo.part;
            lastPartHolder = partInfo.holder;
            lastPPartName = partInfo.part;
          }
        } else {
          lastPartHolder = null;
          lastPPartName = '';
        }
      }

      const builtBg = finalize(bgSegments, true);
      if (builtMain.length > 0) {
        if (builtBg.length > 0) {
          const parentLine = builtMain[builtMain.length - 1];
          parentLine.bgLines = [...(parentLine.bgLines || []), ...builtBg];
        }
        lyrics.push(...builtMain);
      } else if (builtBg.length > 0) {
        lyrics.push(...builtBg);
      }
    }

    return attachStandaloneBgLines(lyrics);
  } catch (e) {
    console.error('Failed to parse TTML', e);
  }
  return lyrics.sort((a, b) => a.time - b.time);
};

export function isAppleJSONContent(str: string): boolean {
  if (!str) return false;
  try {
    const p = typeof str === 'string' ? JSON.parse(str) : str;
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      if (p.type === 'Syllable' || p.type === 'Line') return true;
      if (typeof p.ttmlContent === 'string' && p.ttmlContent.includes('<tt')) return true;
      if (Array.isArray(p.content)) {
        if (p.content.length === 0) {
          return Boolean(p.metadata && (p.metadata.songwriters || p.metadata.audioRole));
        }
        const first = p.content[0];
        if (
          first &&
          first.timestamp !== undefined &&
          (first.structure !== undefined ||
            first.sectionBegin !== undefined ||
            first.backgroundText !== undefined ||
            first.oppositeTurn !== undefined ||
            first.key !== undefined)
        ) {
          return true;
        }
        if (first && Array.isArray(first.text) && first.text.length > 0 && first.text[0].timestamp !== undefined) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

export const parseAppleJSON = (rawContent: string): LyricLine[] => {
  try {
    const data = JSON.parse(rawContent);
    if (!data || typeof data !== 'object') return [];

    if (!Array.isArray(data.content) || data.content.length === 0) {
      if (typeof data.ttmlContent === 'string' && data.ttmlContent.trim()) return parseTTML(data.ttmlContent);
      if (typeof data.elrc === 'string' && data.elrc.trim()) return parseLRC(data.elrc);
      if (typeof data.lrc === 'string' && data.lrc.trim()) return parseLRC(data.lrc);
      return [];
    }

    const buildAppleWordList = (items: any[], defaultStartSec: number, defaultEndSec: number, isBg: boolean): { words: LyricWord[]; text: string } => {
      const words: LyricWord[] = [];
      let text = '';
      for (let i = 0; i < items.length; i++) {
        const w = items[i];
        const rawTxt = decodeHTMLEntities(String(w?.text ?? '').trim());
        if (!rawTxt) continue;
        const startSec = w.timestamp !== undefined ? Number(w.timestamp) / 1000 : defaultStartSec;
        const endSec = w.endtime !== undefined
          ? Number(w.endtime) / 1000
          : (w.duration !== undefined ? startSec + Number(w.duration) / 1000 : defaultEndSec);
        const addTrailingSpace = !w.part && i < items.length - 1;
        const wordText = rawTxt + (addTrailingSpace ? ' ' : '');
        text += wordText;
        words.push({
          text: wordText,
          startTime: startSec,
          endTime: Math.max(startSec + 0.04, endSec),
          ...(isBg ? { isBg: true } : {}),
        });
      }
      return { words, text: text.trim() };
    };

    const lyrics: LyricLine[] = [];
    for (let idx = 0; idx < data.content.length; idx++) {
      const item = data.content[idx];
      if (!item) continue;
      const startSec = item.timestamp !== undefined ? Number(item.timestamp) / 1000 : 0;
      const endSec = item.endtime !== undefined
        ? Number(item.endtime) / 1000
        : (item.duration !== undefined ? startSec + Number(item.duration) / 1000 : startSec + 2.5);
      const part = item.structure ? prettySongPart(String(item.structure)) : undefined;
      const agent = item.agent ? String(item.agent) : undefined;

      const hasMainArr = Array.isArray(item.text) && item.text.length > 0;
      const hasBgArr = Array.isArray(item.backgroundText) && item.backgroundText.length > 0;
      const forceMainAsBg = Boolean(item.background) && hasMainArr && !hasBgArr;
      const isPureBg = Boolean(item.background) && !hasMainArr;

      if (hasMainArr && !forceMainAsBg) {
        const mainBuilt = buildAppleWordList(item.text, startSec, endSec, false);
        if (!mainBuilt.text) continue;
        const lineObj: LyricLine = {
          time: mainBuilt.words.length > 0 ? Math.min(startSec, mainBuilt.words[0].startTime) : startSec,
          endTime: mainBuilt.words.length > 0 ? Math.max(endSec, ...mainBuilt.words.map(w => w.endTime)) : endSec,
          text: fixCJKSpacing(mainBuilt.text),
          words: mainBuilt.words.length > 0 ? mainBuilt.words : undefined,
          ...(part ? { part } : {}),
          ...(agent ? { agent } : {}),
        };

        if (hasBgArr) {
          const bgBuilt = buildAppleWordList(item.backgroundText, startSec, endSec, true);
          if (bgBuilt.text) {
            const bgStart = bgBuilt.words.length > 0 ? bgBuilt.words[0].startTime : startSec;
            const bgEnd = bgBuilt.words.length > 0 ? Math.max(...bgBuilt.words.map(w => w.endTime)) : endSec;
            lineObj.bgLines = [
              ensureBgLineFormatting({
                time: bgStart,
                endTime: bgEnd,
                text: fixCJKSpacing(bgBuilt.text),
                words: bgBuilt.words.length > 0 ? bgBuilt.words : undefined,
                isBg: true,
              }),
            ];
          }
        }
        lyrics.push(lineObj);
      } else if (forceMainAsBg || hasBgArr) {
        const srcArr = forceMainAsBg ? item.text : item.backgroundText;
        const bgBuilt = buildAppleWordList(srcArr, startSec, endSec, true);
        if (bgBuilt.text) {
          const bgStart = bgBuilt.words.length > 0 ? Math.min(startSec, bgBuilt.words[0].startTime) : startSec;
          const bgEnd = bgBuilt.words.length > 0 ? Math.max(endSec, ...bgBuilt.words.map(w => w.endTime)) : endSec;
          lyrics.push(
            ensureBgLineFormatting({
              time: bgStart,
              endTime: bgEnd,
              text: fixCJKSpacing(bgBuilt.text),
              words: bgBuilt.words.length > 0 ? bgBuilt.words : undefined,
              isBg: true,
            })
          );
        }
      } else if (typeof item.text === 'string' && item.text.trim()) {
        const lineObj: LyricLine = {
          time: startSec,
          endTime: endSec,
          text: fixCJKSpacing(decodeHTMLEntities(item.text.trim())),
          ...(part && !isPureBg ? { part } : {}),
          ...(agent ? { agent } : {}),
          ...(isPureBg ? { isBg: true } : {}),
        };
        lyrics.push(isPureBg ? ensureBgLineFormatting(lineObj) : lineObj);
      }
    }

    const attached = attachStandaloneBgLines(lyrics);
    return deduplicateConsecutiveSongParts(attached);
  } catch (e) {
    console.warn('Failed to parse Apple JSON lyrics', e);
    return [];
  }
};

export const parseJSON = (jsonContent: string): LyricLine[] => {
  try {
    if (isAppleJSONContent(jsonContent)) {
      return parseAppleJSON(jsonContent);
    }

    const parsed = JSON.parse(jsonContent);

    // 1. YouTube JSON3 format: { events: [{ tStartMs, dDurationMs, segs: [{ utf8, tOffsetMs }], utf8 }] }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.events)) {
      const lyrics: LyricLine[] = [];
      for (const ev of parsed.events) {
        if (!ev || (!ev.segs && !ev.utf8)) continue;
        const startSec = Number(ev.tStartMs || 0) / 1000;
        const durSec = Number(ev.dDurationMs || 2000) / 1000;
        const endSec = startSec + Math.max(0.1, durSec);
        const words: LyricWord[] = [];
        let fullText = '';

        if (Array.isArray(ev.segs)) {
          for (const seg of ev.segs) {
            const raw = decodeHTMLEntities(String(seg?.utf8 ?? ''));
            fullText += raw;
            if (raw.trim()) {
              const wStart = startSec + Number(seg?.tOffsetMs || 0) / 1000;
              words.push({
                text: raw.replace(/\r/g, ''),
                startTime: wStart,
                endTime: 0,
              });
            }
          }
          for (let i = 0; i < words.length; i++) {
            words[i].endTime = i < words.length - 1 ? Math.max(words[i].startTime + 0.04, words[i + 1].startTime) : Math.max(words[i].startTime + 0.05, endSec);
          }
        } else {
          fullText = decodeHTMLEntities(String(ev.utf8 || ''));
        }

        const cleanText = fixCJKSpacing(fullText.replace(/[ \t]+/g, ' ').trim());
        if (!cleanText) continue;
        lyrics.push({
          time: startSec,
          endTime: endSec,
          text: cleanText,
          words: words.length > 1 ? words : undefined,
        });
      }
      return normalizeLyricWordEndTimes(lyrics.sort((a, b) => a.time - b.time));
    }

    // 2. Standard LyricLine[] array
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(item => item && typeof item.time === 'number' && typeof item.text === 'string')) {
      return normalizeLyricWordEndTimes(parsed as LyricLine[]);
    }

    // 3. LyricsEditor JSON cues format: { metadata, cues: [...] } or array with startMs/endMs or start/end
    const cuesArr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.cues) ? parsed.cues : null);
    if (cuesArr && cuesArr.length > 0) {
      const toSec = (valMs: any, valSec: any): number | undefined => {
        if (valMs !== undefined && valMs !== null) return Number(valMs) / 1000;
        if (valSec !== undefined && valSec !== null) {
          const n = Number(valSec);
          // Heuristic: LyricsEditor uses milliseconds in start/end when large, or seconds when fractional
          return n > 1000 && Number.isInteger(n) ? n / 1000 : n;
        }
        return undefined;
      };

      const lyrics: LyricLine[] = [];
      for (const c of cuesArr) {
        if (!c || typeof c !== 'object') continue;
        const startSec = toSec(c.startMs, c.start ?? c.time) ?? 0;
        const endSec = toSec(c.endMs, c.end ?? c.endTime);
        const isLineBg = Boolean(c.isBackground || c.isBg || c.role === 'x-bg');
        const part = c.songPart || c.part ? prettySongPart(String(c.songPart || c.part)) : undefined;
        const agent = c.agent ? String(c.agent) : undefined;

        if (Array.isArray(c.words) && c.words.length > 0) {
          const mappedWords = c.words
            .map((w: any) => {
              const wt = decodeHTMLEntities(String(w?.text ?? '')).trim();
              if (!wt || wt === '\\') return null;
              const ws = toSec(w.startMs, w.startTime ?? w.start) ?? startSec;
              const we = toSec(w.endMs, w.endTime ?? w.end) ?? (endSec ?? ws + 0.4);
              const wBg = isLineBg || Boolean(w.isBackground || w.isBg || w.role === 'x-bg');
              return {
                text: wt,
                startTime: ws,
                endTime: Math.max(ws + 0.04, we),
                isBg: wBg,
              };
            })
            .filter(Boolean) as LyricWord[];

          const mainW = mappedWords.filter(w => !w.isBg);
          const bgW = mappedWords
            .filter(w => w.isBg)
            .map(w => ({ ...w, text: w.text.replace(/^\(+/, '').replace(/\)+$/, '').trim() }))
            .filter(w => w.text.length > 0);

          if (mainW.length > 0) {
            const lineObj: LyricLine = {
              time: Math.min(startSec, mainW[0].startTime),
              endTime: Math.max(endSec ?? 0, ...mainW.map(w => w.endTime)),
              text: fixCJKSpacing(mainW.map(w => w.text).join(' ').trim()),
              words: mainW,
              ...(part ? { part } : {}),
              ...(agent ? { agent } : {}),
            };
            if (bgW.length > 0) {
              lineObj.bgLines = [
                ensureBgLineFormatting({
                  time: Math.min(...bgW.map(w => w.startTime)),
                  endTime: Math.max(...bgW.map(w => w.endTime)),
                  text: fixCJKSpacing(bgW.map(w => w.text).join(' ').trim()),
                  words: bgW,
                  isBg: true,
                }),
              ];
            }
            lyrics.push(lineObj);
          } else if (bgW.length > 0) {
            lyrics.push(
              ensureBgLineFormatting({
                time: Math.min(startSec, ...bgW.map(w => w.startTime)),
                endTime: Math.max(endSec ?? 0, ...bgW.map(w => w.endTime)),
                text: fixCJKSpacing(bgW.map(w => w.text).join(' ').trim()),
                words: bgW,
                isBg: true,
              })
            );
          }
        } else if (typeof c.text === 'string' && c.text.trim()) {
          const lineObj: LyricLine = {
            time: startSec,
            endTime: endSec && endSec > startSec ? endSec : undefined,
            text: fixCJKSpacing(decodeHTMLEntities(c.text.trim())),
            ...(part && !isLineBg ? { part } : {}),
            ...(agent ? { agent } : {}),
            ...(isLineBg ? { isBg: true } : {}),
          };
          lyrics.push(isLineBg ? ensureBgLineFormatting(lineObj) : lineObj);
        }
      }

      const attached = attachStandaloneBgLines(lyrics);
      return normalizeLyricWordEndTimes(deduplicateConsecutiveSongParts(attached));
    }

    // 4. Raw transcription JSON (Cohere Transcribe 2, WhisperX v1/v2, speech.cpp, audio.cpp, or Gemini)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const target = parsed.result && typeof parsed.result === 'object' && !Array.isArray(parsed.result)
        ? parsed.result
        : parsed;
      const looksLikeTranscript =
        (Array.isArray(target.segments) && target.segments.length > 0) ||
        (Array.isArray(target.words) && target.words.length > 0) ||
        (Array.isArray(target.tokens) && target.tokens.length > 0) ||
        (typeof target.text === 'string' && target.text.trim().length > 0);
      if (looksLikeTranscript) {
        const cfg = loadTranscriptionConfig();
        const normalized = detectAndNormalizeRawJson(parsed, '', cfg.provider);
        const isGemini = normalized.raw?.provider === 'gemini' ||
          (Array.isArray(target.segments) && target.segments[0]?.startTime !== undefined && target.segments[0]?.start === undefined);
        const converted = isGemini
          ? normalized.segments.map(s => ({
              time: s.start,
              endTime: s.end > s.start ? s.end : s.start + 0.5,
              text: s.text,
              words: s.words.length > 0
                ? s.words.map(w => ({ text: w.word, startTime: w.start, endTime: Math.max(w.start + 0.02, w.end) }))
                : undefined,
            })).sort((a, b) => a.time - b.time)
          : normalizedResultToLyricLines(
              normalized,
              cfg.lineBreak,
              (normalized.provider === 'whisperx' && cfg.whisperx.keepSegments) ||
                (normalized.provider === 'speechcpp' && cfg.speechcpp.keepSegments) ||
                (normalized.provider === 'audiocpp' && cfg.audiocpp.keepSegments)
            );
        if (converted.length > 0) {
          return normalizeLyricWordEndTimes(converted);
        }
      }
    }
  } catch (e) {
    console.warn('Failed to parse JSON lyrics', e);
  }
  return [];
};

const unquoteYaml = (str: string): string => {
  if (!str) return '';
  const trimmed = str.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    const quote = trimmed[0];
    const body = trimmed.slice(1, -1);
    if (quote === '"') {
      return body.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
    }
    return body.replace(/''/g, "'");
  }
  return trimmed;
};

export const parseLyricsFile = (yamlContent: string): LyricLine[] => {
  const linesStart = yamlContent.indexOf('lines:');
  if (linesStart === -1) return [];

  let linesPart = yamlContent.substring(linesStart + 6);
  const plainStart = linesPart.search(/\n[a-zA-Z_]+\s*:/);
  if (plainStart !== -1) {
    linesPart = linesPart.substring(0, plainStart);
  }

  const rawLines = linesPart.split(/\r?\n/);

  interface RawYamlWord {
    text: string;
    startMs: number | null;
    endMs: number | null;
    isBackground: boolean;
  }
  interface RawYamlLine {
    text: string;
    startMs: number | null;
    endMs: number | null;
    words: RawYamlWord[];
    isBackground: boolean;
    agent: string | null;
    songPart: string | null;
  }

  const parsedLines: LyricLine[] = [];
  let currentLine: RawYamlLine | null = null;
  let currentWord: RawYamlWord | null = null;
  let inWords = false;
  let lineIndent = -1;
  let wordsIndent = -1;

  const flushLine = (l: RawYamlLine) => {
    let startSec = l.startMs !== null ? l.startMs / 1000 : 0;
    let endSec = l.endMs !== null ? l.endMs / 1000 : 0;

    const validRawWords = l.words.filter(w => w.text.trim().length > 0 && w.text.trim() !== '\\');
    if (validRawWords.length > 0) {
      if (startSec === 0 && validRawWords[0].startMs && validRawWords[0].startMs > 0) {
        startSec = validRawWords[0].startMs / 1000;
      }
      const mappedWords: LyricWord[] = validRawWords.map(w => ({
        text: decodeHTMLEntities(w.text),
        startTime: (w.startMs ?? Math.round(startSec * 1000)) / 1000,
        endTime: w.endMs !== null ? w.endMs / 1000 : 0,
        isBg: l.isBackground || w.isBackground,
      }));

      for (let i = 0; i < mappedWords.length; i++) {
        if (mappedWords[i].endTime <= mappedWords[i].startTime) {
          const nextW = mappedWords[i + 1];
          mappedWords[i].endTime = nextW
            ? Math.max(mappedWords[i].startTime + 0.04, nextW.startTime)
            : (endSec > mappedWords[i].startTime ? endSec : mappedWords[i].startTime + 0.5);
        }
      }

      const mainW = mappedWords.filter(w => !w.isBg);
      const bgW = mappedWords
        .filter(w => w.isBg)
        .map(w => ({ ...w, text: w.text.replace(/^\(+/, '').replace(/\)+$/, '').trim() }))
        .filter(w => w.text.length > 0);

      if (mainW.length > 0) {
        const finalEnd = Math.max(endSec, ...mainW.map(w => w.endTime));
        const lineObj: LyricLine = {
          time: Math.min(startSec, mainW[0].startTime),
          endTime: finalEnd > startSec ? finalEnd : undefined,
          text: fixCJKSpacing(mainW.map(w => w.text.trim()).join(' ').trim()),
          words: mainW,
          ...(l.songPart ? { part: prettySongPart(l.songPart) } : {}),
          ...(l.agent ? { agent: l.agent } : {}),
        };
        if (bgW.length > 0) {
          lineObj.bgLines = [
            ensureBgLineFormatting({
              time: Math.min(...bgW.map(w => w.startTime)),
              endTime: Math.max(...bgW.map(w => w.endTime)),
              text: fixCJKSpacing(bgW.map(w => w.text).join(' ').trim()),
              words: bgW,
              isBg: true,
            }),
          ];
        }
        parsedLines.push(lineObj);
        return;
      } else if (bgW.length > 0) {
        parsedLines.push(
          ensureBgLineFormatting({
            time: Math.min(startSec, ...bgW.map(w => w.startTime)),
            endTime: Math.max(endSec, ...bgW.map(w => w.endTime)),
            text: fixCJKSpacing(bgW.map(w => w.text).join(' ').trim()),
            words: bgW,
            isBg: true,
          })
        );
        return;
      }
    }

    if (l.text.trim()) {
      const lineObj: LyricLine = {
        time: startSec,
        endTime: endSec > startSec ? endSec : undefined,
        text: fixCJKSpacing(decodeHTMLEntities(l.text.trim())),
        ...(l.songPart && !l.isBackground ? { part: prettySongPart(l.songPart) } : {}),
        ...(l.agent ? { agent: l.agent } : {}),
        ...(l.isBackground ? { isBg: true } : {}),
      };
      parsedLines.push(l.isBackground ? ensureBgLineFormatting(lineObj) : lineObj);
    }
  };

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = raw.search(/\S/);

    if (lineIndent === -1 && /^\s*-\s+text:/.test(raw)) {
      lineIndent = indent;
    }

    const isLineItem = /^\s*-\s+text:\s*(.*)/.test(raw) && (indent === lineIndent || (lineIndent !== -1 && indent <= lineIndent));
    if (isLineItem) {
      if (currentWord && currentLine) {
        currentLine.words.push(currentWord);
        currentWord = null;
      }
      if (currentLine) {
        flushLine(currentLine);
      }
      const m = raw.match(/^\s*-\s+text:\s*(.*)/)!;
      currentLine = {
        text: unquoteYaml(m[1]),
        startMs: null,
        endMs: null,
        words: [],
        isBackground: false,
        agent: null,
        songPart: null,
      };
      inWords = false;
      wordsIndent = -1;
      continue;
    }

    if (!currentLine) continue;

    const wordsKeyMatch = raw.match(/^\s*words:\s*(.*)/);
    if (wordsKeyMatch) {
      if (currentWord) {
        currentLine.words.push(currentWord);
        currentWord = null;
      }
      const val = wordsKeyMatch[1].trim();
      inWords = !(val === '[]' || val === 'null' || val === '~');
      wordsIndent = indent;
      continue;
    }

    if (inWords && wordsIndent !== -1 && indent <= wordsIndent) {
      inWords = false;
      if (currentWord) {
        currentLine.words.push(currentWord);
        currentWord = null;
      }
    }

    if (inWords && /^\s*-\s+text:\s*(.*)/.test(raw)) {
      if (currentWord) {
        currentLine.words.push(currentWord);
      }
      const m = raw.match(/^\s*-\s+text:\s*(.*)/)!;
      currentWord = {
        text: unquoteYaml(m[1]),
        startMs: null,
        endMs: null,
        isBackground: false,
      };
      continue;
    }

    if (inWords && currentWord) {
      const sMatch = raw.match(/start_ms:\s*(\d+)/);
      const eMatch = raw.match(/end_ms:\s*(\d+)/);
      if (sMatch) currentWord.startMs = parseInt(sMatch[1], 10);
      else if (eMatch) currentWord.endMs = parseInt(eMatch[1], 10);
      else if (/isBackground:\s*(true|false)/i.test(raw)) currentWord.isBackground = /true/i.test(raw);
      continue;
    }

    if (!inWords) {
      const sMatch = raw.match(/^\s*start_ms:\s*(\d+)/);
      const eMatch = raw.match(/^\s*end_ms:\s*(\d+)/);
      const agentMatch = raw.match(/^\s*agent:\s*(.*)/i);
      const spMatch = raw.match(/^\s*(?:songPart|song_part|part):\s*(.*)/i);
      if (sMatch) currentLine.startMs = parseInt(sMatch[1], 10);
      else if (eMatch) currentLine.endMs = parseInt(eMatch[1], 10);
      else if (/^\s*isBackground:\s*(true|false)/i.test(raw)) currentLine.isBackground = /true/i.test(raw);
      else if (agentMatch) currentLine.agent = unquoteYaml(agentMatch[1]);
      else if (spMatch) currentLine.songPart = unquoteYaml(spMatch[1]);
    }
  }

  if (currentWord && currentLine) currentLine.words.push(currentWord);
  if (currentLine) flushLine(currentLine);

  const attached = attachStandaloneBgLines(parsedLines);
  return normalizeLyricWordEndTimes(deduplicateConsecutiveSongParts(attached));
};

export const parseSRV1 = (xmlContent: string): LyricLine[] => {
  try {
    const xml = new DOMParser().parseFromString(xmlContent, 'text/xml');
    if (xml.getElementsByTagName('parsererror').length > 0) return [];
    const texts = Array.from(xml.getElementsByTagName('text'));
    const lyrics: LyricLine[] = [];
    for (const t of texts) {
      const startAttr = t.getAttribute('start');
      if (startAttr === null) continue;
      const startSec = parseFloat(startAttr) || 0;
      const durSec = parseFloat(t.getAttribute('dur') || '2') || 2;
      const text = fixCJKSpacing(decodeHTMLEntities((t.textContent || '').trim()));
      if (text) {
        lyrics.push({
          time: startSec,
          endTime: startSec + Math.max(0.1, durSec),
          text,
        });
      }
    }
    return lyrics.sort((a, b) => a.time - b.time);
  } catch {
    return [];
  }
};

export const parseSRV3 = (xmlContent: string): LyricLine[] => {
  try {
    const xml = new DOMParser().parseFromString(xmlContent, 'text/xml');
    if (xml.getElementsByTagName('parsererror').length > 0) return [];
    const ps = Array.from(xml.getElementsByTagName('p'));
    const cues: { startSec: number; endSec: number; text: string; words?: LyricWord[] }[] = [];

    for (const p of ps) {
      const tAttr = p.getAttribute('t');
      if (tAttr === null && !p.hasAttribute('d')) continue;
      const startSec = (parseFloat(tAttr || '0') || 0) / 1000;
      const durSec = (parseFloat(p.getAttribute('d') || '2000') || 2000) / 1000;
      const endSec = startSec + Math.max(0.05, durSec);
      const append = p.getAttribute('append') === '1';
      const pText = decodeHTMLEntities(p.textContent || '');

      if (append && cues.length > 0) {
        const last = cues[cues.length - 1];
        if (!last.words) {
          const prevTxt = last.text.trim();
          last.words = prevTxt ? [{ text: prevTxt, startTime: last.startSec, endTime: Math.max(last.startSec + 0.04, startSec) }] : [];
        }
        const trimmed = pText.trim();
        if (trimmed) {
          last.words.push({ text: trimmed, startTime: startSec, endTime: endSec });
          last.endSec = Math.max(last.endSec, endSec);
          last.text = last.words.map(w => w.text).join(' ');
        }
      } else {
        const sEls = Array.from(p.getElementsByTagName('s'));
        let words: LyricWord[] | undefined;
        if (sEls.length > 0) {
          words = [];
          for (const s of sEls) {
            const wText = decodeHTMLEntities((s.textContent || '').trim());
            if (!wText) continue;
            const offsetSec = (parseFloat(s.getAttribute('t') || '0') || 0) / 1000;
            words.push({
              text: wText,
              startTime: startSec + offsetSec,
              endTime: 0,
            });
          }
          for (let j = 0; j < words.length; j++) {
            words[j].endTime = j < words.length - 1
              ? Math.max(words[j].startTime + 0.04, words[j + 1].startTime)
              : Math.max(words[j].startTime + 0.05, endSec);
          }
        }
        const cleanText = fixCJKSpacing(
          (words && words.length > 0 ? words.map(w => w.text).join(' ') : pText).replace(/\s+/g, ' ').trim()
        );
        if (cleanText) {
          cues.push({
            startSec,
            endSec,
            text: cleanText,
            words: words && words.length > 0 ? words : undefined,
          });
        }
      }
    }

    return normalizeLyricWordEndTimes(
      cues.map(c => ({
        time: c.startSec,
        endTime: c.endSec,
        text: c.text,
        words: c.words,
      }))
    );
  } catch {
    return [];
  }
};

export const parseSRV2 = (xmlContent: string): LyricLine[] => {
  try {
    const xml = new DOMParser().parseFromString(xmlContent, 'text/xml');
    if (xml.getElementsByTagName('parsererror').length > 0) return [];
    const texts = Array.from(xml.getElementsByTagName('text'));
    const ps = Array.from(xml.getElementsByTagName('p'));
    if (ps.length > 0 && texts.length === 0) {
      return parseSRV3(xmlContent);
    }

    const lyrics: LyricLine[] = [];
    let currentWords: LyricWord[] = [];

    const flushLine = () => {
      const valid = currentWords.filter(w => w.text.trim().length > 0);
      if (valid.length > 0) {
        const lineText = fixCJKSpacing(currentWords.map(w => w.text).join('').replace(/\s+/g, ' ').trim());
        if (lineText) {
          lyrics.push({
            time: valid[0].startTime,
            endTime: valid[valid.length - 1].endTime,
            text: lineText,
            words: valid.length > 1 ? valid.map(w => ({ ...w, text: w.text.trim() })) : undefined,
          });
        }
      }
      currentWords = [];
    };

    for (let i = 0; i < texts.length; i++) {
      const node = texts[i];
      const raw = decodeHTMLEntities((node.textContent || '').replace(/\r/g, ''));
      const tAttr = node.getAttribute('t');
      if (tAttr === null && node.hasAttribute('start')) {
        return parseSRV1(xmlContent);
      }
      const startSec = (parseFloat(tAttr || '0') || 0) / 1000;
      const durSec = (parseFloat(node.getAttribute('d') || '1500') || 1500) / 1000;
      let endSec = startSec + durSec;
      if (i + 1 < texts.length) {
        const nextT = texts[i + 1].getAttribute('t');
        if (nextT !== null) endSec = Math.max(startSec + 0.04, parseFloat(nextT) / 1000);
      }

      if (raw === '\n') {
        flushLine();
        continue;
      }
      if (raw.includes('\n')) {
        const parts = raw.split('\n');
        for (let j = 0; j < parts.length; j++) {
          if (parts[j] !== '') {
            currentWords.push({ text: parts[j], startTime: startSec, endTime: endSec });
          }
          if (j < parts.length - 1) flushLine();
        }
        continue;
      }
      currentWords.push({ text: raw, startTime: startSec, endTime: endSec });
    }
    flushLine();
    return normalizeLyricWordEndTimes(lyrics);
  } catch {
    return [];
  }
};

export const parseAudacity = (rawContent: string): LyricLine[] => {
  const lines = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lyrics: LyricLine[] = [];
  for (const rawLine of lines) {
    if (!rawLine.includes('\t')) continue;
    const parts = rawLine.split('\t');
    if (parts.length < 2) continue;
    const s = parseFloat(parts[0].trim());
    const e = parseFloat(parts[1].trim());
    if (isNaN(s) || isNaN(e) || s < 0) continue;
    const text = fixCJKSpacing(parts.slice(2).join(' ').trim());
    if (!text) continue;
    lyrics.push({
      time: s,
      endTime: e > s ? e : undefined,
      text,
    });
  }
  return lyrics.sort((a, b) => a.time - b.time);
};

export const parseSAMI = (samiContent: string): LyricLine[] => {
  const content = samiContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!/<sami/i.test(content) && !/<sync\s+start=/i.test(content)) return [];

  const syncRegex = /<sync\s+start\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)(?=<sync\s+start\s*=|<\/body|<\/sami|$)/gi;
  const rawEntries: { time: number; text: string }[] = [];
  let match: RegExpExecArray | null;

  while ((match = syncRegex.exec(content)) !== null) {
    const startSec = parseInt(match[1], 10) / 1000;
    const bodyHtml = match[2]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    const decoded = decodeHTMLEntities(bodyHtml).replace(/[ \t]+/g, ' ').trim();
    rawEntries.push({ time: startSec, text: fixCJKSpacing(decoded) });
  }

  const lyrics: LyricLine[] = [];
  for (let i = 0; i < rawEntries.length; i++) {
    const cur = rawEntries[i];
    if (!cur.text) continue;
    const next = rawEntries[i + 1];
    lyrics.push({
      time: cur.time,
      endTime: next && next.time > cur.time ? next.time : undefined,
      text: cur.text,
    });
  }
  return lyrics;
};

export const parseVTT = (vttContent: string): LyricLine[] => {
  const content = vttContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = content.split('\n');
  const lyrics: LyricLine[] = [];

  const timeRegex = /(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{1,3})/;

  const parseTime = (timeStr: string): number | null => {
    const match = timeStr.match(timeRegex);
    if (match) {
      const hrs = match[1] ? parseInt(match[1].replace(':', ''), 10) : 0;
      const mins = parseInt(match[2], 10);
      const secs = parseInt(match[3], 10);
      const ms = parseInt(match[4].padEnd(3, '0').slice(0, 3), 10);
      return hrs * 3600 + mins * 60 + secs + ms / 1000;
    }
    return null;
  };

  let i = 0;
  if (lines[0] && lines[0].startsWith('WEBVTT')) {
    i = 1;
  }

  while (i < lines.length) {
    const line = lines[i].trim();

    if (line.includes('-->')) {
      const parts = line.split('-->');
      if (parts.length >= 2) {
        const startStr = parts[0].trim();
        const endStr = parts[1].trim().split(/\s+/)[0];

        const startTime = parseTime(startStr);
        const endTime = parseTime(endStr);

        if (startTime !== null) {
          i++;
          const textLines: string[] = [];
          while (i < lines.length) {
            const nextLine = lines[i].trim();
            if (nextLine === '' || nextLine.includes('-->') || nextLine.startsWith('WEBVTT')) {
              break;
            }
            textLines.push(lines[i]);
            i++;
          }

          if (textLines.length > 0) {
            const rawText = decodeHTMLEntities(
              textLines
                .join(' ')
                .replace(/<\/?c(?:\.[^>]*)?>/gi, '')
                .replace(/<\/?[biu]>/gi, '')
                .trim()
            );

            const wordTimeRegex = /<(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{1,3})>/g;
            let words: LyricWord[] | undefined;
            const matches = [...rawText.matchAll(wordTimeRegex)];

            if (matches.length > 0) {
              words = [];
              matches.forEach((m, idx) => {
                const hrs = m[1] ? parseInt(m[1].replace(':', ''), 10) : 0;
                const mins = parseInt(m[2], 10);
                const secs = parseInt(m[3], 10);
                const ms = parseInt(m[4].padEnd(3, '0').slice(0, 3), 10);
                const wStartTime = hrs * 3600 + mins * 60 + secs + ms / 1000;

                const tagEndIndex = (m.index || 0) + m[0].length;
                const nextMatchIndex = idx + 1 < matches.length ? matches[idx + 1].index || rawText.length : rawText.length;
                const wordText = rawText.substring(tagEndIndex, nextMatchIndex).replace(/<[^>]+>/g, '');

                if (idx === 0 && (m.index || 0) > 0) {
                  const preText = rawText.substring(0, m.index).replace(/<[^>]+>/g, '');
                  if (preText.trim()) {
                    words!.push({
                      text: preText.trim(),
                      startTime,
                      endTime: Math.max(startTime + 0.04, wStartTime),
                    });
                  }
                }

                if (wordText.trim()) {
                  words!.push({
                    text: wordText,
                    startTime: wStartTime,
                    endTime: 0,
                  });
                }
              });

              for (let j = 0; j < words.length; j++) {
                if (j < words.length - 1) {
                  words[j].endTime = Math.max(words[j].startTime + 0.04, words[j + 1].startTime);
                } else {
                  words[j].endTime = endTime !== null && endTime > words[j].startTime ? endTime : words[j].startTime + 0.5;
                }
              }
            }

            const cleanText = rawText.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            const text = fixCJKSpacing(cleanText);

            if (text) {
              lyrics.push({
                time: startTime,
                text,
                endTime: endTime !== null && endTime > startTime ? endTime : undefined,
                words: words && words.length > 0 ? words : undefined,
              });
            }
          }
          continue;
        }
      }
    }
    i++;
  }

  return normalizeLyricWordEndTimes(lyrics);
};

export const LYRIC_FILE_EXTENSIONS = [
  'lrc',
  'elrc',
  'lrcx',
  'srt',
  'vtt',
  'ttml',
  'dfxp',
  'xml',
  'sub',
  'sbv',
  'ass',
  'ssa',
  'smi',
  'sami',
  'txt',
  'json',
  'json3',
  'applejson',
  'lyricsfile',
  'yaml',
  'yml',
  'srv1',
  'srv2',
  'srv3',
  'audacity',
  'labels',
] as const;

export const LYRIC_FILE_ACCEPT = LYRIC_FILE_EXTENSIONS.map(ext => `.${ext}`).join(',');

export const parsePlainTextLyrics = (rawContent: string): LyricLine[] => {
  const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) return [];

  const lines = normalized.split('\n').map(l => l.trim());
  const entries: LyricLine[] = [];
  let pendingPart = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') {
      if (entries.length > 0 && entries[entries.length - 1].text !== '') {
        entries.push({ time: 0, text: '' });
      }
      continue;
    }

    const detectedPart = detectSongPartHeader(line);
    if (detectedPart) {
      pendingPart = detectedPart;
      if (entries.length > 0 && entries[entries.length - 1].text !== '') {
        entries.push({ time: 0, text: '' });
      }
      continue;
    }

    entries.push({
      time: 0,
      text: line,
      ...(pendingPart ? { part: pendingPart } : {}),
    });
    pendingPart = '';
  }

  while (entries.length > 0 && entries[entries.length - 1].text === '') {
    entries.pop();
  }
  return deduplicateConsecutiveSongParts(entries);
};

export const parseSUB = (subContent: string): LyricLine[] => {
  const content = subContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = content.split('\n');
  const lyrics: LyricLine[] = [];

  // 1. MicroDVD format: {startFrame}{endFrame}Text
  const microDvdRegex = /^\{(\d+)\}\{(\d+)\}(.*)$/;
  const microDvdMatches = lines.map(l => l.trim().match(microDvdRegex)).filter(Boolean) as RegExpMatchArray[];
  if (microDvdMatches.length > 0) {
    let fps = 25;
    let startIndex = 0;
    const firstText = microDvdMatches[0][3].trim();
    const possibleFps = parseFloat(firstText);
    if (
      !isNaN(possibleFps) &&
      possibleFps > 10 &&
      possibleFps < 120 &&
      /^\d+(\.\d+)?$/.test(firstText)
    ) {
      fps = possibleFps;
      startIndex = 1;
    }

    for (let i = startIndex; i < microDvdMatches.length; i++) {
      const m = microDvdMatches[i];
      const startFrame = parseInt(m[1], 10);
      const endFrame = parseInt(m[2], 10);
      const rawText = m[3]
        .replace(/\{[^}]*\}/g, '')
        .replace(/\|/g, '\n')
        .trim();
      const text = fixCJKSpacing(rawText);
      if (text) {
        lyrics.push({
          time: startFrame / fps,
          endTime: endFrame > startFrame ? endFrame / fps : undefined,
          text,
        });
      }
    }
    if (lyrics.length > 0) return lyrics;
  }

  // 2. SubViewer (.sub) & YouTube SubViewer (.sbv): HH:MM:SS.cc,HH:MM:SS.cc followed by text lines
  const subViewerTimeRegex = /^(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*,\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})$/;
  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx].trim();
    const m = line.match(subViewerTimeRegex);
    if (m) {
      const startTime = parseTimestamp(m[1]);
      const endTime = parseTimestamp(m[2]);
      idx++;
      const textLines: string[] = [];
      while (idx < lines.length && lines[idx].trim() !== '' && !subViewerTimeRegex.test(lines[idx].trim())) {
        textLines.push(lines[idx].trim().replace(/\[br\]/gi, '\n'));
        idx++;
      }
      const text = fixCJKSpacing(textLines.join('\n').trim());
      if (text) {
        lyrics.push({
          time: startTime,
          endTime: endTime > startTime ? endTime : undefined,
          text,
        });
      }
      continue;
    }
    idx++;
  }

  return lyrics;
};

export const parseASS = (assContent: string): LyricLine[] => {
  const content = assContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = content.split('\n');
  const lyrics: LyricLine[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!/^Dialogue:/i.test(line)) continue;
    const rest = line.replace(/^Dialogue:\s*/i, '');
    // Format has 9 commas before Text: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
    const parts = rest.split(',');
    if (parts.length < 10) continue;

    const startTime = parseTimestamp(parts[1]);
    const endTime = parseTimestamp(parts[2]);
    const styleName = (parts[3] || '').trim().toLowerCase();
    const actorName = (parts[4] || '').trim().toLowerCase();
    const isBg = /\b(x-bg|bg|backing)\b/.test(styleName) || /\b(x-bg|bg|backing)\b/.test(actorName);

    const rawAssText = parts.slice(9).join(',');

    // Extract ASS karaoke tags (\k, \kf, \ko, \K) in centiseconds if present
    let words: LyricWord[] | undefined;
    if (/\{[^}]*\\[kK][fo]?\d+/i.test(rawAssText)) {
      const kTokens: LyricWord[] = [];
      let cursor = startTime;
      const tagSplitRe = /(\{[^}]*\})/g;
      const chunks = rawAssText.split(tagSplitRe);
      let pendingDurSec = 0;
      let hasK = false;

      for (const chunk of chunks) {
        if (!chunk) continue;
        if (chunk.startsWith('{') && chunk.endsWith('}')) {
          const kMatches = [...chunk.matchAll(/\\[kK][fo]?(\d+)/g)];
          if (kMatches.length > 0) {
            hasK = true;
            const cs = kMatches.reduce((sum, km) => sum + parseInt(km[1], 10), 0);
            pendingDurSec += cs / 100;
          }
        } else {
          const cleanChunk = chunk.replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ');
          if (cleanChunk.trim() || cleanChunk.includes('\n')) {
            const dur = Math.max(0.04, pendingDurSec || 0.25);
            kTokens.push({
              text: cleanChunk,
              startTime: cursor,
              endTime: cursor + dur,
              ...(isBg ? { isBg: true } : {}),
            });
            cursor += pendingDurSec;
            pendingDurSec = 0;
          } else if (pendingDurSec > 0) {
            cursor += pendingDurSec;
            pendingDurSec = 0;
          }
        }
      }
      if (hasK && kTokens.length > 0) {
        words = kTokens;
      }
    }

    const rawText = rawAssText
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ')
      .trim();
    const text = fixCJKSpacing(rawText);
    if (text) {
      const entry: LyricLine = {
        time: startTime,
        endTime: endTime > startTime ? endTime : undefined,
        text,
        words,
        ...(isBg ? { isBg: true } : {}),
      };
      lyrics.push(isBg ? ensureBgLineFormatting(entry) : entry);
    }
  }

  return attachStandaloneBgLines(lyrics);
};

export const parseLyricFileContent = (rawContent: string, fileName?: string): LyricLine[] => {
  const content = rawContent.replace(/^\uFEFF/, '');
  const trimmed = content.trim();
  if (!trimmed) return [];

  const lowerName = (fileName || '').toLowerCase();
  const ext = lowerName.split('.').pop() || '';

  // Content-first auto-detection for unmistakable structured formats
  if (trimmed.startsWith('{') && isAppleJSONContent(trimmed)) {
    const apple = parseAppleJSON(content);
    if (apple.length > 0) return apple;
  }

  // Auto-detect raw transcription JSON (Cohere / WhisperX / Gemini) even in .txt files
  if (trimmed.startsWith('{') && ext !== 'json') {
    const fromJson = parseJSON(content);
    if (fromJson.length > 0) return fromJson;
  }

  if (/<(\w+:)?tt[\s>]/i.test(trimmed)) {
    const ttml = parseTTML(content);
    if (ttml.length > 0) return ttml;
  }

  if (/<transcript[\s>]/i.test(trimmed)) {
    const srv1 = parseSRV1(content);
    if (srv1.length > 0) return srv1;
  }

  if (/<timedtext[\s>]/i.test(trimmed)) {
    const srv = /format\s*=\s*["']3["']/i.test(trimmed) ? parseSRV3(content) : parseSRV2(content);
    if (srv.length > 0) return srv;
  }

  if (/<sami[\s>]/i.test(trimmed) || ext === 'smi' || ext === 'sami') {
    const sami = parseSAMI(content);
    if (sami.length > 0) return sami;
  }

  if (
    ext === 'lyricsfile' ||
    lowerName.endsWith('.lyricsfile.yaml') ||
    lowerName.endsWith('.lyricsfile.yml') ||
    ((ext === 'yaml' || ext === 'yml') && /\blines\s*:/.test(content))
  ) {
    const lf = parseLyricsFile(content);
    if (lf.length > 0) return lf;
  }

  if (ext === 'applejson' || lowerName.endsWith('.applejson.json')) {
    const apple = parseAppleJSON(content);
    if (apple.length > 0) return apple;
  }

  if (ext === 'srv1') {
    const parsed = parseSRV1(content);
    if (parsed.length > 0) return parsed;
  }
  if (ext === 'srv2') {
    const parsed = parseSRV2(content);
    if (parsed.length > 0) return parsed;
  }
  if (ext === 'srv3') {
    const parsed = parseSRV3(content);
    if (parsed.length > 0) return parsed;
  }

  if (ext === 'ttml' || ext === 'dfxp' || ext === 'xml') {
    const ttml = parseTTML(content);
    if (ttml.length > 0) return ttml;
    const srv2 = parseSRV2(content);
    if (srv2.length > 0) return srv2;
    const srv1 = parseSRV1(content);
    if (srv1.length > 0) return srv1;
    return [];
  }

  if (ext === 'json' || ext === 'json3') {
    const parsed = parseJSON(content);
    if (parsed.length > 0) return parsed;
  }

  if (ext === 'audacity' || ext === 'labels') {
    const aud = parseAudacity(content);
    if (aud.length > 0) return aud;
  }

  if (ext === 'lrc' || ext === 'elrc' || ext === 'lrcx') {
    const parsed = parseLRC(content);
    if (parsed.length > 0) return parsed;
    const strippedMeta = content.replace(/^\s*\[[a-zA-Z]+:[^\]]*\]\s*$/gm, '');
    return parsePlainTextLyrics(strippedMeta);
  }

  if (ext === 'srt') {
    const parsed = parseSRT(content);
    if (parsed.length > 0) return parsed;
    if (content.includes('-->')) return parseVTT(content);
    return parsePlainTextLyrics(content);
  }

  if (ext === 'vtt') {
    const parsed = parseVTT(content);
    if (parsed.length > 0) return parsed;
    return parseSRT(content);
  }

  if (ext === 'sub' || ext === 'sbv') {
    const subParsed = parseSUB(content);
    if (subParsed.length > 0) return subParsed;
    if (content.includes('-->')) {
      const srtParsed = parseSRT(content);
      if (srtParsed.length > 0) return srtParsed;
      const vttParsed = parseVTT(content);
      if (vttParsed.length > 0) return vttParsed;
    }
    const lrcParsed = parseLRC(content);
    if (lrcParsed.length > 0) return lrcParsed;
    return parsePlainTextLyrics(content);
  }

  if (ext === 'ass' || ext === 'ssa') {
    const assParsed = parseASS(content);
    if (assParsed.length > 0) return assParsed;
    return parsePlainTextLyrics(content);
  }

  // Default / .txt / embedded: auto-detect structured formats first, otherwise plain text lyrics
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const jsonParsed = parseJSON(content);
    if (jsonParsed.length > 0) return jsonParsed;
  }

  if (/\blines\s*:/.test(content) && (/\bstart_ms\s*:/.test(content) || /\bwords\s*:/.test(content))) {
    const lfParsed = parseLyricsFile(content);
    if (lfParsed.length > 0) return lfParsed;
  }

  if (content.includes('\t') && /^\d+(?:\.\d+)?\t\d+(?:\.\d+)?/m.test(content)) {
    const audParsed = parseAudacity(content);
    if (audParsed.length > 0) return audParsed;
  }

  if (trimmed.startsWith('WEBVTT')) {
    const vttParsed = parseVTT(content);
    if (vttParsed.length > 0) return vttParsed;
  }

  const lrcParsed = parseLRC(content);
  if (lrcParsed.length > 0) return lrcParsed;

  if (content.includes('-->')) {
    const srtParsed = parseSRT(content);
    if (srtParsed.length > 0) return srtParsed;
    const vttParsed = parseVTT(content);
    if (vttParsed.length > 0) return vttParsed;
  }

  if (/^Dialogue:/im.test(content)) {
    const assParsed = parseASS(content);
    if (assParsed.length > 0) return assParsed;
  }

  const subParsed = parseSUB(content);
  if (subParsed.length > 0) return subParsed;

  return parsePlainTextLyrics(content);
};

/**
 * Pairs audio/video files with lyric/subtitle/txt files:
 * 1. Exact basename match (relative path basename first, then filename basename, case-insensitive)
 * 2. Prefix boundary match (e.g. "song.mp3" + "song.id.srt" or "song (official).mp3" + "song.lrc")
 * 3. Positional fallback pairing for remaining unpaired media & lyric files (supports different filenames)
 */
export function pairMediaAndLyricFiles(
  mediaFiles: File[],
  lyricFiles: File[]
): { pairs: { media: File; lyric?: File }[]; unmatchedLyrics: File[] } {
  const pairs: { media: File; lyric?: File }[] = mediaFiles.map(media => ({ media }));
  const pairedMedia = new Set<number>();
  const usedLyrics = new Set<number>();

  const stripExt = (s: string) =>
    s
      .replace(/\.(applejson|lyricsfile)\.(json|yaml|yml)$/i, '')
      .replace(/\.[^/.]+$/, '')
      .trim()
      .toLowerCase();
  const getRelBase = (f: File) => {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
    return stripExt(rel || f.name);
  };
  const getNameBase = (f: File) => stripExt(f.name);

  // Pass 1a: Exact relative-path basename match (important when uploading nested folders)
  for (let m = 0; m < mediaFiles.length; m++) {
    const mRel = getRelBase(mediaFiles[m]);
    for (let l = 0; l < lyricFiles.length; l++) {
      if (usedLyrics.has(l)) continue;
      if (getRelBase(lyricFiles[l]) === mRel) {
        pairs[m].lyric = lyricFiles[l];
        pairedMedia.add(m);
        usedLyrics.add(l);
        break;
      }
    }
  }

  // Pass 1b: Exact filename basename match (case-insensitive)
  for (let m = 0; m < mediaFiles.length; m++) {
    if (pairedMedia.has(m)) continue;
    const mName = getNameBase(mediaFiles[m]);
    for (let l = 0; l < lyricFiles.length; l++) {
      if (usedLyrics.has(l)) continue;
      if (getNameBase(lyricFiles[l]) === mName) {
        pairs[m].lyric = lyricFiles[l];
        pairedMedia.add(m);
        usedLyrics.add(l);
        break;
      }
    }
  }

  // Pass 2: Prefix boundary match (e.g. "track.mp3" + "track.en.srt" or "track (audio).mp3" + "track.lrc")
  const prefixCandidates: { m: number; l: number; matchLen: number }[] = [];
  const boundaryRegex = /^[.\s_\-(\[]/;

  for (let m = 0; m < mediaFiles.length; m++) {
    if (pairedMedia.has(m)) continue;
    const mName = getNameBase(mediaFiles[m]);
    if (!mName) continue;

    for (let l = 0; l < lyricFiles.length; l++) {
      if (usedLyrics.has(l)) continue;
      const lName = getNameBase(lyricFiles[l]);
      if (!lName) continue;

      if (lName.length > mName.length && lName.startsWith(mName) && boundaryRegex.test(lName.slice(mName.length))) {
        prefixCandidates.push({ m, l, matchLen: mName.length });
      } else if (mName.length > lName.length && mName.startsWith(lName) && boundaryRegex.test(mName.slice(lName.length))) {
        prefixCandidates.push({ m, l, matchLen: lName.length });
      }
    }
  }

  prefixCandidates.sort((a, b) => b.matchLen - a.matchLen);
  for (const cand of prefixCandidates) {
    if (pairedMedia.has(cand.m) || usedLyrics.has(cand.l)) continue;
    pairs[cand.m].lyric = lyricFiles[cand.l];
    pairedMedia.add(cand.m);
    usedLyrics.add(cand.l);
  }

  // Pass 3: Fallback positional pairing for remaining unpaired media & lyric files (different names)
  const remainingMediaIndices: number[] = [];
  for (let m = 0; m < mediaFiles.length; m++) {
    if (!pairedMedia.has(m)) remainingMediaIndices.push(m);
  }
  const remainingLyricIndices: number[] = [];
  for (let l = 0; l < lyricFiles.length; l++) {
    if (!usedLyrics.has(l)) remainingLyricIndices.push(l);
  }

  const pairCount = Math.min(remainingMediaIndices.length, remainingLyricIndices.length);
  for (let k = 0; k < pairCount; k++) {
    const m = remainingMediaIndices[k];
    const l = remainingLyricIndices[k];
    pairs[m].lyric = lyricFiles[l];
    pairedMedia.add(m);
    usedLyrics.add(l);
  }

  const unmatchedLyrics = lyricFiles.filter((_, idx) => !usedLyrics.has(idx));
  return { pairs, unmatchedLyrics };
}
