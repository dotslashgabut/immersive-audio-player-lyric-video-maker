// ── Format Parsers & Exporters ──

function minOf(arr, fallback = 0) {
  let m = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const v = Number(arr[i]);
    if (Number.isFinite(v) && v < m) m = v;
  }
  return m === Infinity ? fallback : m;
}

function maxOf(arr, fallback = 0) {
  let m = -Infinity;
  for (let i = 0; i < arr.length; i++) {
    const v = Number(arr[i]);
    if (Number.isFinite(v) && v > m) m = v;
  }
  return m === -Infinity ? fallback : m;
}

function escapeYAML(str) {
  return String(str == null ? '' : str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function sanitizeLrcHeaderVal(str) {
  return String(str == null ? '' : str).replace(/[\r\n\]]+/g, ' ').trim();
}

function escapeVTTText(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/-->/g, '--&gt;');
}

function hasXmlParseError(xml) {
  if (!xml || !xml.documentElement) return true;
  if ((xml.documentElement.localName || xml.documentElement.tagName || '').toLowerCase() === 'parsererror') return true;
  const errs = xml.getElementsByTagName('parsererror');
  return !!(errs && errs.length > 0);
}

function getXmlByLocalName(root, localName) {
  const target = String(localName || '').toLowerCase();
  const out = [];
  if (!root || !root.getElementsByTagName) return out;
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const ln = (el.localName || (el.tagName || '').split(':').pop() || '').toLowerCase();
    if (ln === target) out.push(el);
  }
  return out;
}

const ALLOWED_METADATA_KEYS = new Set([
  'title', 'artist', 'album', 'language', 'xmlLang', 'by', 'author', 'copyright',
  'offset', 'lyricOffset', 'leadingSilence', 'lyricist', 'itunesTiming', 'appleTiming',
  'audioRole', 'durationMs', 'duration', 'agents', 'songwriters', 'appleSongwriters',
  'ttmlTitle', 'translations', 'transliterations', 'enableBackgroundExport'
]);

function safeMetadataMerge(target, src) {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return target;
  for (const key of Object.keys(src)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (!ALLOWED_METADATA_KEYS.has(key)) continue;
    target[key] = src[key];
  }
  return target;
}

function detectFormat(filename, content) {
  const t = String(content == null ? '' : content).replace(/^\uFEFF/, '').trim();
  const fn = (filename || '').toLowerCase();
  if (t.startsWith('{') && isAppleJSONContent(t)) return 'applejson';
  if (isLyricsJSONContent(t)) return 'json';
  if (t.startsWith('WEBVTT')) return 'vtt';
  if (/^\s*\[Script Info\]/im.test(t) || (/^\s*\[V4\+?\s*Styles\]/im.test(t) && /^\s*\[Events\]/im.test(t)) || /^\s*Dialogue:\s*\d+,/im.test(t)) return 'ass';
  if (/<(\w+:)?tt[\s>]/.test(t) && /xmlns(:\w+)?\s*=\s*["']http:\/\/www\.w3\.org\/ns\/ttml["']/.test(t)) return 'ttml';
  if (t.includes('<transcript')) return 'srv1';
  if (t.includes('<timedtext') && /format\s*=\s*["']3["']/.test(t)) return 'srv3';
  if (t.includes('<timedtext')) return 'srv2';
  if ((/^version:/m.test(t) || t.includes('lyricsfile')) && /^lines:\s*$/m.test(t)) return 'lyricsfile';
  if (fn.endsWith('.ass') || fn.endsWith('.ssa')) return 'ass';
  if (fn.endsWith('.srt')) return 'srt';
  if (fn.endsWith('.vtt')) return 'vtt';
  if (fn.endsWith('.applejson') || fn.endsWith('.applejson.json')) return 'applejson';
  if (fn.endsWith('.json')) {
    if (isAppleJSONContent(t)) return 'applejson';
    return 'json';
  }
  if (fn.endsWith('.ttml')) return 'ttml';
  if (fn.endsWith('.lyricsfile') || fn.endsWith('.lyricsfile.yaml') || fn.endsWith('.lyricsfile.yml') || ((fn.endsWith('.yaml') || fn.endsWith('.yml')) && /^lines:\s*$/m.test(t))) return 'lyricsfile';
  if (fn.endsWith('.srv1')) return 'srv1';
  if (fn.endsWith('.srv2')) return 'srv2';
  if (fn.endsWith('.srv3')) return 'srv3';
  if (fn.endsWith('.xml')) {
    if (t.includes('<transcript')) return 'srv1';
    if (/<(\w+:)?tt[\s>]/i.test(t)) return 'ttml';
    if (t.includes('<timedtext') && /format\s*=\s*["']3["']/.test(t)) return 'srv3';
    return 'srv2';
  }
  if (fn.endsWith('.txt')) {
    if (t.includes('\t') && /^\d+\.\d+/.test(t)) return 'audacity';
    return 'txt';
  }
  if (fn.endsWith('.lrc')) return 'lrc';
  if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(t)) return 'lrc';
  if (t.includes('\t') && /^\d+\.\d+/.test(t)) return 'audacity';
  if (/^lines:\s*$/m.test(t) && (t.includes('start_ms') || t.includes('words:'))) return 'lyricsfile';
  return 'srt';
}

function detectSegments(content, format) {
    const clean = String(content == null ? '' : content).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (format === 'vtt') {
        const parts = clean.split(/^(?=WEBVTT)/m);
        return parts.filter(p => p.trim()).map(p => p.trim());
    }
    if (format === 'srt') {
        const blocks = clean.trim().split(/\n\n+/);
        if (blocks.length <= 1) return [clean];

        const segments = [];
        let currentSegment = [];
        let lastId = -1;
        
        blocks.forEach(block => {
            const idMatch = block.trim().match(/^(\d+)\n/);
            if (idMatch) {
                const id = parseInt(idMatch[1], 10);
                // Only split if ID strictly decreases (restarts)
                if (Number.isFinite(id) && id < lastId && currentSegment.length > 0) {
                    segments.push(currentSegment.join('\n\n'));
                    currentSegment = [];
                }
                if (Number.isFinite(id)) lastId = id;
            }
            currentSegment.push(block);
        });
        if (currentSegment.length > 0) segments.push(currentSegment.join('\n\n'));
        return segments;
    }
    if (format === 'audacity') {
        const lines = clean.trim().split('\n');
        const segments = [];
        let currentSegment = [];
        let lastStart = -1;
        lines.forEach(line => {
            const parts = line.split('\t');
            if (parts.length >= 2) {
                const start = parseFloat(parts[0]);
                if (Number.isFinite(start)) {
                    if (lastStart >= 0 && start < lastStart - 1 && currentSegment.length > 0) {
                        segments.push(currentSegment.join('\n'));
                        currentSegment = [];
                    }
                    lastStart = start;
                }
            }
            currentSegment.push(line);
        });
        if (currentSegment.length > 0) segments.push(currentSegment.join('\n'));
        return segments;
    }
    return [clean];
}

function timeToMs(str) {
  if (str === undefined || str === null) return 0;
  let s = String(str).trim();
  if (!s) return 0;
  const neg = s.startsWith('-');
  if (neg || s.startsWith('+')) s = s.slice(1).trim();

  // TTML offset-time units (e.g. 1500ms, 12.5s, 2m, 1h)
  const unitMatch = /^(\d+(?:[.,]\d+)?)(ms|h|m|s)$/i.exec(s);
  if (unitMatch) {
    const val = parseFloat(unitMatch[1].replace(',', '.'));
    if (!Number.isFinite(val)) return 0;
    const unit = unitMatch[2].toLowerCase();
    const mult = unit === 'ms' ? 1 : unit === 's' ? 1000 : unit === 'm' ? 60000 : 3600000;
    return Math.round((neg ? -val : val) * mult);
  }

  const parts = s.split(':');
  let ms = 0;
  if (parts.length === 4) {
    // SMPTE HH:MM:SS:FF (fallback 30fps)
    const h = parseInt(parts[0], 10), m = parseInt(parts[1], 10), sec = parseInt(parts[2], 10), ff = parseFloat(parts[3].replace(',', '.'));
    if ([h, m, sec, ff].some(v => !Number.isFinite(v))) return 0;
    ms = (h * 3600 + m * 60 + sec) * 1000 + (ff / 30) * 1000;
  } else if (parts.length === 3) {
    const h = parseInt(parts[0], 10), m = parseInt(parts[1], 10), sec = parseFloat(parts[2].replace(',', '.'));
    if ([h, m, sec].some(v => !Number.isFinite(v))) return 0;
    ms = (h * 3600 + m * 60 + sec) * 1000;
  } else if (parts.length === 2) {
    const m = parseInt(parts[0], 10), sec = parseFloat(parts[1].replace(',', '.'));
    if ([m, sec].some(v => !Number.isFinite(v))) return 0;
    ms = (m * 60 + sec) * 1000;
  } else {
    const v = parseFloat(s.replace(',', '.'));
    ms = Number.isFinite(v) ? v * 1000 : 0;
  }
  return Math.round(neg ? -ms : ms);
}

function lrcTimeToMs(str) {
  if (!str) return 0;
  const norm = String(str).trim().replace(/^(\d{1,3}:\d{2}):(\d{1,3})$/, '$1.$2');
  return timeToMs(norm);
}

function isEntirelyParenthesized(str) {
  if (!str) return false;
  const s = String(str).trim();
  if (s.length < 2 || s[0] !== '(' || s[s.length - 1] !== ')') return false;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth === 0 && i < s.length - 1) return false;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function stripOuterParentheses(str) {
  if (!str) return '';
  let s = String(str).trim();
  while (isEntirelyParenthesized(s)) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function msToLrc(ms) {
  const safe = Number(ms);
  ms = Math.max(0, Math.round(Number.isFinite(safe) ? safe : 0));
  const m = Math.floor(ms/60000), s = Math.floor((ms%60000)/1000), ml = ms%1000;
  return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}.${String(ml).padStart(3,'0')}`;
}

function msToSrt(ms) {
  const safe = Number(ms);
  ms = Math.max(0, Math.round(Number.isFinite(safe) ? safe : 0));
  const h = Math.floor(ms/3600000), m = Math.floor((ms%3600000)/60000), s = Math.floor((ms%60000)/1000), ml = ms%1000;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(ml).padStart(3,'0')}`;
}

function msToVtt(ms) { return msToSrt(ms).replace(',','.'); }

function msToAss(ms) {
  const totalCs = Math.max(0, Math.round((Number(ms) || 0) / 10));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function assTimeToMs(str) {
  if (!str) return 0;
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(String(str));
  if (!m) return timeToMs(str);
  const h = parseInt(m[1], 10) || 0;
  const mi = parseInt(m[2], 10) || 0;
  const sc = parseInt(m[3], 10) || 0;
  let fracMs = 0;
  if (m[4]) {
    if (m[4].length === 1) fracMs = parseInt(m[4], 10) * 100;
    else if (m[4].length === 2) fracMs = parseInt(m[4], 10) * 10;
    else fracMs = parseInt(m[4].slice(0, 3), 10);
  }
  return ((h * 3600 + mi * 60 + sc) * 1000) + fracMs;
}

function detectSongPartHeader(line) {
  if (!line) return null;
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Bracketed match: [Verse], [Bridge], [Chorus 1], [Verse: John], etc.
  const bracketMatch = trimmed.match(/^\[([a-zA-Z0-9\s\-_:,'\.\(\)]+)\]$/);
  if (bracketMatch) {
    const inner = bracketMatch[1].trim();
    // Exclude timestamp tags like [01:23.45] or metadata tags like [ti:Title]
    if (/^\d{1,3}:\d{2}/.test(inner)) return null;
    if (/^(ti|ar|al|by|au|la|offset|re|length|ve):/i.test(inner)) return null;
    if (/^(?:v\d+|bg|ch)(?::|\b)/i.test(inner)) return null;
    return inner;
  }

  // Colon match: Verse 1:, Chorus:, Bridge:, Intro:, Outro:, Pre-Chorus:, etc.
  const colonMatch = trimmed.match(/^(Verse(?:\s+\d+)?|Chorus(?:\s+\d+)?|Bridge(?:\s+\d+)?|Intro|Outro|Pre-Chorus|Post-Chorus|Hook|Solo|Interlude|Instrumental|Refrain|Break)\s*:$/i);
  if (colonMatch) {
    return colonMatch[1].trim();
  }

  return null;
}

function parseLRC(content) {
  const lines = String(content == null ? '' : content).replace(/^\uFEFF/, '').split(/\r\n|\r|\n|\u2028|\u2029/), cues = [];
  const re = /^\s*((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)([\s\S]*)$/;
  const tre = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g;
  const wre = /<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/g;
  let id = 1, wid = 1;
  let currentSongPart = null;

  lines.forEach((line, li) => {
    let ts = '';
    let raw = line;
    let tms = [];

    const m = line.match(re);
    if (m) {
      ts = m[1];
      raw = m[2];
      tre.lastIndex = 0;
      let tm;
      while ((tm = tre.exec(ts))) tms.push(lrcTimeToMs(tm[1]));
    } else if (line.includes('<') && line.includes('>')) {
      // Inline timestamped line (e.g. [bg:<01:56.442>...] [01:57.845]v1:...)
      const lineTsMatches = [...line.matchAll(/\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g)];
      if (lineTsMatches.length > 0) {
        tms = lineTsMatches.map(tm => lrcTimeToMs(tm[1]));
      } else {
        const firstW = line.match(/<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/);
        if (firstW) tms.push(lrcTimeToMs(firstW[1]));
      }
      raw = line;
    } else {
      const detectedPart = detectSongPartHeader(line);
      if (detectedPart) {
        currentSongPart = detectedPart;
      }
      return;
    }

    // Check if raw line starts with [Verse] or [Chorus] (do not swallow [bg:...], [v1:...], [ch:...])
    let linePart = currentSongPart;
    const partMatch = raw.match(/^\s*\[([a-zA-Z0-9\s\-_:,'\.\(\)]+)\]\s*(.*)$/);
    if (partMatch) {
      const tagInside = partMatch[1].trim();
      if (!/^\d{1,3}:\d{2}/.test(tagInside) && !/^(ti|ar|al|by|au|la|offset|re|length|ve):/i.test(tagInside) && !/^(?:v\d+|bg|ch)(?::|\b)/i.test(tagInside)) {
        currentSongPart = tagInside;
        linePart = currentSongPart;
        raw = partMatch[2];
      }
    }

    let lineAgent = null;
    let lineIsBg = false;

    // Detect line-level agent / bg prefix (must have [tag] or tag:)
    const lineAgentMatch = raw.match(/^\s*(?:\[\s*(v\d+|bg|ch)\s*:?\s*\]|\[\s*(v\d+|bg|ch)\s*:|(v\d+|bg|ch)\s*:)\s*(.*)$/i);
    if (lineAgentMatch && !raw.includes('<')) {
      const tag = (lineAgentMatch[1] || lineAgentMatch[2] || lineAgentMatch[3]).toLowerCase();
      if (tag === 'bg') lineIsBg = true;
      else lineAgent = tag;
      raw = lineAgentMatch[4];
    }

    const hasBgTag = s => /\[\s*bg\b|(?:^|[\s\[])bg\s*:/i.test(s);
    const matchVTag = s => s.match(/\[\s*v(\d+)\b|(?:^|[\s\[])v(\d+)\s*:/i);
    const hasChTag = s => /\[\s*ch\b|(?:^|[\s\[])ch\s*:/i.test(s);
    const stripVocalTags = s => s
      .replace(/\[\s*(?:v\d+|bg|ch)\s*:?\s*\]?/gi, '')
      .replace(/(^|[\s\[\]])(?:v\d+|bg|ch)\s*:/gi, '$1');

    let words = [];
    if (raw.includes('<') && raw.includes('>')) {
      wre.lastIndex = 0;
      const wordMatches = [...raw.matchAll(wre)];
      
      let activeIsBg = lineIsBg;
      let activeAgent = lineAgent || 'v1';

      // Check text before first tag (flags + optional leading word inheriting line timestamp)
      if (wordMatches.length > 0 && wordMatches[0].index > 0) {
        const preText = raw.substring(0, wordMatches[0].index).trim();
        const vm = matchVTag(preText);
        const preOpensBg = hasBgTag(preText) || /^\s*\(/.test(preText);
        const preOpensMain = vm || hasChTag(preText);
        if (preOpensBg) {
          activeIsBg = true;
        } else if (vm) {
          activeAgent = 'v' + (vm[1] || vm[2]);
          activeIsBg = false;
        } else if (hasChTag(preText)) {
          activeAgent = 'ch';
          activeIsBg = false;
        }
        const preWordText = stripVocalTags(
          preText.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
        )
          .replace(/[\[\]\(\)]/g, '')
          .trim();
        if (preWordText) {
          words.push({
            id: wid++,
            text: preWordText,
            startMs: tms.length > 0 ? tms[0] : 0,
            endMs: 0,
            isBackground: activeIsBg,
            role: activeIsBg ? 'x-bg' : null,
            agent: activeIsBg ? null : activeAgent
          });
        }
        const preClosesBg = (preText.includes(']') && (!hasBgTag(preText) || preText.indexOf(']') > preText.search(/\[\s*bg\s*:/i))) ||
          (preText.includes(')') && (!preText.includes('(') || preText.lastIndexOf(')') > preText.lastIndexOf('(')));
        if (preClosesBg && !preOpensMain) {
          activeIsBg = false;
        }
      }

      wordMatches.forEach((wm, i) => {
        const startMs = lrcTimeToMs(wm[1]);
        const startIdx = wm.index + wm[0].length;
        const endIdx = (i < wordMatches.length - 1) ? wordMatches[i+1].index : raw.length;
        const wordRaw = raw.substring(startIdx, endIdx);

        // Apply leading vocal/BG opener before creating this word
        const vmOpen = matchVTag(wordRaw);
        const opensBgHere = hasBgTag(wordRaw) || /^\s*\(/.test(wordRaw);
        const opensMainHere = vmOpen || hasChTag(wordRaw);
        if (opensBgHere) {
          activeIsBg = true;
        } else if (vmOpen) {
          activeAgent = 'v' + (vmOpen[1] || vmOpen[2]);
          activeIsBg = false;
        } else if (hasChTag(wordRaw)) {
          activeAgent = 'ch';
          activeIsBg = false;
        }
        const wordIsBg = activeIsBg;
        const wordAgent = wordIsBg ? null : activeAgent;

        // Clean word text by stripping tags like [bg:, v1:, ch:, ], (, ) and line timestamps [01:57.845]
        let wordText = stripVocalTags(
          wordRaw.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
        )
          .replace(/[\[\]\(\)]/g, '')
          .trim();

        if (wordText === "") {
          // Trailing timestamp marker (e.g. <02:00.057>] or <02:00.057>)
          if (words.length > 0 && words[words.length - 1].endMs <= words[words.length - 1].startMs) {
            words[words.length - 1].endMs = startMs;
          }
        } else {
          words.push({
            id: wid++,
            text: wordText,
            startMs: startMs,
            endMs: 0,
            isBackground: wordIsBg,
            role: wordIsBg ? 'x-bg' : null,
            agent: wordAgent
          });
        }

        // Update active state based on trailing closers/openers in wordRaw for subsequent words
        const closesBgHere = (wordRaw.includes(']') && (!hasBgTag(wordRaw) || wordRaw.indexOf(']') > wordRaw.search(/\[\s*bg\s*:/i))) ||
          (wordRaw.includes(')') && (!wordRaw.includes('(') || wordRaw.lastIndexOf(')') > wordRaw.lastIndexOf('(')));
        if (closesBgHere && !opensMainHere) {
          activeIsBg = false;
        }
      });
      
      if (words.length) {
        for (let i = 0; i < words.length - 1; i++) {
          if (words[i].endMs <= words[i].startMs) words[i].endMs = words[i+1].startMs;
        }
      }
    }
    
    // Clean up line text for display: remove tags and collapse extra spaces
    let cleanText = stripVocalTags(
      raw.replace(/<[^>]+>/g, '')
        .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
    )
      .replace(/[\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const isBgLine = lineIsBg || isEntirelyParenthesized(cleanText);

    if (words && words.length > 0) {
      const allWordsBg = isBgLine || words.every(w => w.isBackground || w.role === 'x-bg');
      if (allWordsBg) {
        words.forEach(w => { w.isBackground = true; w.role = 'x-bg'; });
      } else {
        const mainW = words.filter(w => !w.isBackground && w.role !== 'x-bg').sort((a, b) => a.startMs - b.startMs);
        const bgW = words.filter(w => w.isBackground || w.role === 'x-bg').sort((a, b) => a.startMs - b.startMs);
        if (mainW.length > 0 && bgW.length > 0) {
          const { startBg, endBg } = partitionBgWords(bgW, mainW);
          words = [...startBg, ...mainW, ...endBg];
        }
      }
      cleanText = formatLineDisplayText(words, isBgLine);
      if (!lineAgent) {
        const firstMain = words.find(w => !w.isBackground && w.agent);
        if (firstMain) lineAgent = firstMain.agent;
      }
    } else if (isBgLine && !cleanText.startsWith('(')) {
      cleanText = ensureParentheses(cleanText);
    }

    const baseStart = tms.length > 0 ? tms[0] : 0;
    tms.forEach((start, tIdx) => {
      const shiftDelta = (tms.length > 1 && tIdx > 0) ? (start - baseStart) : 0;
      const cueWords = words.length
        ? words.map(w => ({
            ...w,
            id: wid++,
            startMs: Math.max(0, w.startMs + shiftDelta),
            endMs: w.endMs > 0 ? Math.max(0, w.endMs + shiftDelta) : 0,
            ...(isBgLine ? { isBackground: true, role: 'x-bg' } : {})
          }))
        : null;

      let cueStart = start;
      let cueEnd = start + 3000;
      if (cueWords && cueWords.length > 0) {
        cueStart = Math.min(cueStart, minOf(cueWords.map(w => w.startMs), cueStart));
        const maxEnd = maxOf(cueWords.map(w => w.endMs), cueStart);
        if (maxEnd > cueStart) cueEnd = maxEnd;
      }

      cues.push({ 
        id: id++, 
        startMs: cueStart, 
        endMs: cueEnd, 
        text: cleanText, 
        words: cueWords,
        isBackground: isBgLine,
        role: isBgLine ? 'x-bg' : null,
        agent: lineAgent || null,
        ...(linePart ? { songPart: linePart } : {})
      });
    });
  });
  
  cues.sort((a,b) => a.startMs - b.startMs);
  cues.forEach((c, idx) => { c.id = idx + 1; });
  for (let i = 0; i < cues.length - 1; i++) {
    // Do not collapse simultaneous duet/BG lines sharing the same startMs
    if (cues[i+1].startMs > cues[i].startMs) {
      cues[i].endMs = cues[i+1].startMs;
    }
  }
  
  if (cues.length > 0) {
    const last = cues[cues.length - 1];
    if (last.endMs <= last.startMs) {
      last.endMs = last.startMs + 3000;
    }
  }

  // Ensure line duration covers all words and last words end at line end
  cues.forEach((c, idx) => {
    if (c.words && c.words.length) {
      const lastW = c.words[c.words.length-1];
      
      if (idx === cues.length - 1) {
        // Very last line in the file: give the last word 3s from ITS start time if missing
        if (lastW.endMs <= lastW.startMs) {
          lastW.endMs = lastW.startMs + 3000;
        }
        // Ensure the line covers this extended word
        c.endMs = Math.max(c.endMs, lastW.endMs);
        lastW.endMs = c.endMs; // Seal perfectly to line end
      } else {
        // Other lines: sync last word to the line boundary
        // CRITICAL: We prioritize the next line's start time as the absolute deadline.
        if (lastW.endMs <= lastW.startMs || lastW.endMs > c.endMs) {
          lastW.endMs = c.endMs;
        }
        
        // Ensure all words fit within the line boundary
        c.words.forEach(w => {
            if (w.startMs > c.endMs) w.startMs = Math.max(c.startMs, c.endMs - 50);
            if (w.endMs > c.endMs) w.endMs = c.endMs;
        });
      }
    }
  });

  return cues;
}

function parseSRT(content) {
  const chunks = String(content == null ? '' : content).replace(/^\uFEFF/, '').trim().replace(/\r\n/g,'\n').replace(/\r/g,'\n').split(/\n\n+/), cues = [];
  let id = 1;
  chunks.forEach(chunk => {
    const ls = chunk.trim().split('\n').map(l => l.trim());
    if (ls.length < 1) return;
    let ti = 0;
    if (ls[0].match(/^\d+$/)) ti = 1;
    if (!ls[ti]) return;
    const times = ls[ti].split('-->');
    if (times.length !== 2) return;
    cues.push({ id: id++, startMs: timeToMs(times[0]), endMs: timeToMs(times[1]), text: ls.slice(ti+1).join('\n'), words: null });
  });
  return cues;
}

function parseVTT(content) {
  const ls = String(content == null ? '' : content).replace(/^\uFEFF/, '').trim().replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n'), cues = [];
  let cur = null, buf = [], id = 1, wid = 1, skippingBlock = false;
  let i = (ls[0] && ls[0].startsWith('WEBVTT')) ? 1 : 0;
  
  for (; i < ls.length; i++) {
    const l = ls[i].trim();
    if (skippingBlock) {
      if (l === '') skippingBlock = false;
      continue;
    }
    if (!cur && /^(NOTE|STYLE|REGION)(?:\s|$)/.test(l)) {
      skippingBlock = true;
      continue;
    }
    if (l.includes('-->')) {
      if (cur) {
        processCue(cur, buf.join('\n'));
        cues.push(cur);
        buf = [];
      }
      const t = l.split('-->');
      const endToken = t[1].trim().split(/\s+/)[0];
      cur = { id: id++, startMs: timeToMs(t[0]), endMs: timeToMs(endToken), text: '', words: null };
    } else if (l === '' && cur) {
      processCue(cur, buf.join('\n'));
      cues.push(cur);
      cur = null;
      buf = [];
    } else if (cur) {
      buf.push(l);
    }
  }
  if (cur) {
    processCue(cur, buf.join('\n'));
    cues.push(cur);
  }

  function processCue(cue, rawText) {
    const wre = /<(\d{1,3}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)>/g;
    if (rawText.includes('<') && rawText.includes('>')) {
      cue.text = rawText.replace(/<[^>]+>/g, '').trim();
      const matches = [...rawText.matchAll(wre)];
      const words = [];
      if (matches.length > 0) {
        if (matches[0].index > 0) {
          const lead = rawText.slice(0, matches[0].index).replace(/<[^>]+>/g, '').trim();
          if (lead) words.push({ id: wid++, text: lead, startMs: cue.startMs, endMs: 0 });
        }
        matches.forEach((wm, idx) => {
          const segStart = wm.index + wm[0].length;
          const segEnd = idx < matches.length - 1 ? matches[idx + 1].index : rawText.length;
          const txt = rawText.slice(segStart, segEnd).replace(/<[^>]+>/g, '').trim();
          if (txt) words.push({ id: wid++, text: txt, startMs: timeToMs(wm[1]), endMs: 0 });
        });
      }
      if (words.length) {
        for (let j = 0; j < words.length - 1; j++) words[j].endMs = words[j+1].startMs;
        words[words.length-1].endMs = cue.endMs;
        cue.words = words;
      }
    } else {
      cue.text = rawText.trim();
    }
  }
  
  return cues;
}

function parseASS(content) {
  const rawLines = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const bgStyleNames = new Set(['bg', 'background', 'backing', 'x-bg', 'backingvocal', 'bgvocal']);
  let section = '';
  let styleFormat = null;
  let eventFormat = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];

  const rawEvents = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line || line.startsWith(';')) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      continue;
    }

    if (section === 'v4+ styles' || section === 'v4 styles') {
      if (/^Format\s*:/i.test(line)) {
        styleFormat = line.replace(/^Format\s*:/i, '').split(',').map(s => s.trim().toLowerCase());
      } else if (/^Style\s*:/i.test(line)) {
        const vals = line.replace(/^Style\s*:/i, '').split(',');
        const nameIdx = styleFormat ? styleFormat.indexOf('name') : 0;
        const sName = (vals[nameIdx >= 0 ? nameIdx : 0] || '').trim();
        if (sName && /^(bg|background|backing|x-bg)/i.test(sName)) {
          bgStyleNames.add(sName.toLowerCase());
        }
      }
      continue;
    }

    if (section === 'events' || (!section && /^Dialogue\s*:/i.test(line))) {
      if (/^Format\s*:/i.test(line)) {
        const cols = line.replace(/^Format\s*:/i, '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        if (cols.length >= 4) eventFormat = cols;
        continue;
      }
      if (!/^Dialogue\s*:/i.test(line)) continue;

      const body = line.replace(/^Dialogue\s*:\s*/i, '');
      const numCols = eventFormat.length;
      const parts = [];
      let searchFrom = 0;
      for (let c = 0; c < numCols - 1; c++) {
        const commaIdx = body.indexOf(',', searchFrom);
        if (commaIdx === -1) break;
        parts.push(body.slice(searchFrom, commaIdx));
        searchFrom = commaIdx + 1;
      }
      parts.push(body.slice(searchFrom));

      const getCol = (name, fallbackIdx) => {
        const idx = eventFormat.indexOf(name);
        const useIdx = idx >= 0 ? idx : fallbackIdx;
        return (useIdx >= 0 && useIdx < parts.length) ? parts[useIdx] : '';
      };

      const startStr = getCol('start', 1).trim();
      const endStr = getCol('end', 2).trim();
      const styleStr = getCol('style', 3).trim();
      const actorStr = (getCol('name', 4) || getCol('actor', 4)).trim();
      const effectStr = getCol('effect', 8).trim();
      const layerNum = parseInt(getCol('layer', 0).trim(), 10) || 0;
      const rawText = parts[parts.length - 1] || '';

      // Skip vector drawing lines ({\p1}...{\p0})
      if (/\{[^}]*\\p[1-9]\d*/i.test(rawText)) {
        const strippedDraw = rawText.replace(/\{[^}]*\\p[1-9]\d*[^}]*\}.*?(?:\{[^}]*\\p0[^}]*\}|$)/gi, '').replace(/\{[^}]*\}/g, '').trim();
        if (!strippedDraw) continue;
      }

      const startMs = assTimeToMs(startStr);
      const endMs = Math.max(startMs, assTimeToMs(endStr));
      rawEvents.push({ layerNum, startMs, endMs, styleStr, actorStr, effectStr, rawText });
    }
  }

  const isCjkOnly = s => /^[\u3000-\u303F\u3040-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]+$/.test(s);
  const knownPartRe = /^(Verse(?:\s+\d+)?|Chorus(?:\s+\d+)?|Bridge(?:\s+\d+)?|Intro|Outro|Pre-Chorus|Post-Chorus|Hook|Solo|Interlude|Instrumental|Refrain|Break)$/i;

  let cueId = 1;
  let wordId = 1;
  const mainCues = [];
  const attachedBgEvents = [];

  for (const ev of rawEvents) {
    const styleLower = ev.styleStr.toLowerCase();
    const actorLower = ev.actorStr.toLowerCase();
    const effectLower = ev.effectStr.toLowerCase();

    const isAttachedBgStart = effectLower === 'x-bg-start' || effectLower.startsWith('x-bg-start;');
    const isAttachedBgEnd = effectLower === 'x-bg-end' || effectLower.startsWith('x-bg-end;');
    const isLineBg = isAttachedBgStart || isAttachedBgEnd || bgStyleNames.has(styleLower) || actorLower === 'bg' || actorLower === 'background';

    let lineAgent = null;
    if (/^(v\d+|ch)$/i.test(ev.actorStr)) {
      lineAgent = ev.actorStr.toLowerCase();
    }

    let songPart = null;
    if (!isAttachedBgStart && !isAttachedBgEnd && ev.effectStr) {
      const partTag = ev.effectStr.match(/^part\s*:\s*(.+)$/i);
      if (partTag) songPart = partTag[1].trim();
      else if (knownPartRe.test(ev.effectStr)) songPart = ev.effectStr;
    }

    const hasKaraoke = /\{[^}]*\\(?:k[fo]?|K|kt)\s*-?\d/.test(ev.rawText);
    let words = null;
    let displayText = '';

    if (hasKaraoke) {
      const segRe = /(\{[^}]*\})|([^{]+)/g;
      let m;
      let cursorMs = ev.startMs;
      let pendingDurMs = null;
      let inlineStyleBg = isLineBg;
      let inParenBg = false;
      const rawSyls = [];

      while ((m = segRe.exec(ev.rawText)) !== null) {
        if (m[1]) {
          const tagBlock = m[1].slice(1, -1);
          const rMatches = [...tagBlock.matchAll(/\\r([A-Za-z0-9_\- ]*)/g)];
          if (rMatches.length > 0) {
            const targetStyle = (rMatches[rMatches.length - 1][1] || '').trim().toLowerCase();
            inlineStyleBg = targetStyle ? bgStyleNames.has(targetStyle) : isLineBg;
          }
          const ktMatch = tagBlock.match(/\\kt\s*(-?\d+(?:\.\d+)?)/);
          if (ktMatch) {
            cursorMs = ev.startMs + Math.round(parseFloat(ktMatch[1]) * 10);
          }
          const kMatches = [...tagBlock.matchAll(/\\(?:k[fo]?|K)\s*(\d+(?:\.\d+)?)/g)];
          if (kMatches.length > 0) {
            if (pendingDurMs !== null) {
              cursorMs += pendingDurMs;
            }
            const sumCs = kMatches.reduce((acc, km) => acc + parseFloat(km[1]), 0);
            pendingDurMs = Math.round(sumCs * 10);
          }
        } else if (m[2] !== undefined) {
          const normText = m[2].replace(/\\[Nn]/g, ' ').replace(/\\h/g, ' ');
          const durMs = pendingDurMs !== null ? pendingDurMs : 0;
          pendingDurMs = null;
          const segStart = cursorMs;
          const segEnd = cursorMs + durMs;
          cursorMs = segEnd;

          if (!normText.trim()) {
            if (rawSyls.length > 0) rawSyls[rawSyls.length - 1].endedWithSpace = true;
            continue;
          }

          const leadSpace = /^\s/.test(normText);
          const trailSpace = /\s$/.test(normText);
          const subTokens = normText.trim().split(/\s+/).filter(Boolean);
          const totalChars = subTokens.reduce((s, t) => s + Math.max(1, t.length), 0);
          let accChars = 0;

          subTokens.forEach((tok, idx) => {
            const tStart = Math.round(segStart + (durMs * accChars / totalChars));
            accChars += Math.max(1, tok.length);
            const tEnd = idx === subTokens.length - 1 ? segEnd : Math.round(segStart + (durMs * accChars / totalChars));

            let cleanTok = tok;
            let opens = 0, closes = 0;
            while (cleanTok.startsWith('(')) { opens++; cleanTok = cleanTok.slice(1); }
            while (cleanTok.endsWith(')')) { closes++; cleanTok = cleanTok.slice(0, -1); }
            if (opens > 0) inParenBg = true;
            const tokBg = isLineBg || inlineStyleBg || inParenBg;
            if (closes > 0) inParenBg = false;

            if (cleanTok) {
              rawSyls.push({
                text: cleanTok,
                startMs: tStart,
                endMs: Math.max(tStart, tEnd),
                isBg: tokBg,
                startedWithSpace: idx === 0 ? leadSpace : true,
                endedWithSpace: idx === subTokens.length - 1 ? trailSpace : true
              });
            }
          });
        }
      }

      const mergedWords = [];
      for (const syl of rawSyls) {
        const prev = mergedWords[mergedWords.length - 1];
        const canJoinSyllable = prev &&
          !prev.endedWithSpace &&
          !syl.startedWithSpace &&
          prev.isBackground === syl.isBg &&
          (syl.startMs - prev.endMs <= 15) &&
          !isCjkOnly(prev.text) &&
          !isCjkOnly(syl.text);

        if (canJoinSyllable) {
          prev.text += syl.text;
          prev.endMs = Math.max(prev.endMs, syl.endMs);
          prev.endedWithSpace = syl.endedWithSpace;
        } else {
          mergedWords.push({
            id: wordId++,
            text: syl.text,
            startMs: syl.startMs,
            endMs: Math.max(syl.startMs + 20, syl.endMs),
            isBackground: syl.isBg,
            role: syl.isBg ? 'x-bg' : null,
            ...(lineAgent && !syl.isBg ? { agent: lineAgent } : {}),
            endedWithSpace: syl.endedWithSpace
          });
        }
      }

      words = mergedWords.map(({ endedWithSpace, ...rest }) => rest);
      if (words.length > 0) {
        displayText = formatLineDisplayText(words, isLineBg && !isAttachedBgStart && !isAttachedBgEnd);
      }
    }

    if (!words || words.length === 0) {
      let plain = ev.rawText
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\[Nn]/g, ' ')
        .replace(/\\h/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!plain) continue;
      const parenWrapped = isEntirelyParenthesized(plain);
      const finalIsBg = isLineBg || parenWrapped;
      if (finalIsBg && !isAttachedBgStart && !isAttachedBgEnd) {
        plain = ensureParentheses(stripOuterParentheses(plain));
      }
      displayText = plain;
      if (isAttachedBgStart || isAttachedBgEnd) {
        const toks = stripOuterParentheses(plain).split(/\s+/).filter(Boolean);
        words = toks.map(t => ({
          id: wordId++,
          text: t,
          startMs: ev.startMs,
          endMs: Math.max(ev.startMs + 20, ev.endMs),
          isBackground: true,
          role: 'x-bg'
        }));
        if (words.length > 0) timeWordsByLetters(words, ev.startMs, Math.max(ev.startMs + 20, ev.endMs));
      }
    }

    if (isAttachedBgStart || isAttachedBgEnd) {
      if (words && words.length > 0) {
        const bgPos = isAttachedBgStart ? 'start' : 'end';
        words.forEach(w => { w.isBackground = true; w.role = 'x-bg'; w.bgPos = bgPos; });
        attachedBgEvents.push({ bgPos, startMs: ev.startMs, endMs: ev.endMs, words });
      }
      continue;
    }

    const cueIsBg = isLineBg || (isEntirelyParenthesized(displayText) && (!words || words.every(w => w.isBackground)));
    if (cueIsBg && words) {
      words.forEach(w => { w.isBackground = true; w.role = 'x-bg'; });
    }

    mainCues.push({
      id: cueId++,
      startMs: words && words.length ? Math.min(ev.startMs, minOf(words.map(w => w.startMs), ev.startMs)) : ev.startMs,
      endMs: words && words.length ? Math.max(ev.endMs, maxOf(words.map(w => w.endMs), ev.endMs)) : ev.endMs,
      text: displayText,
      words: words && words.length ? words : null,
      ...(cueIsBg ? { isBackground: true, role: 'x-bg' } : {}),
      ...(lineAgent ? { agent: lineAgent } : {}),
      ...(songPart ? { songPart } : {})
    });
  }

  for (const bgEv of attachedBgEvents) {
    let bestCue = null;
    let bestOverlap = -Infinity;
    for (const mc of mainCues) {
      if (mc.isBackground) continue;
      const overlap = Math.min(mc.endMs, bgEv.endMs) - Math.max(mc.startMs, bgEv.startMs);
      if (overlap > bestOverlap && overlap >= -1500) {
        bestOverlap = overlap;
        bestCue = mc;
      }
    }
    if (bestCue) {
      if (!bestCue.words || !bestCue.words.length) {
        const mToks = (bestCue.text || '').trim().split(/\s+/).filter(Boolean);
        bestCue.words = mToks.map(t => ({
          id: wordId++,
          text: t,
          startMs: bestCue.startMs,
          endMs: Math.max(bestCue.startMs + 20, bestCue.endMs),
          isBackground: false,
          role: null
        }));
        if (bestCue.words.length > 0) timeWordsByLetters(bestCue.words, bestCue.startMs, Math.max(bestCue.startMs + 20, bestCue.endMs));
      }
      if (bgEv.bgPos === 'start') {
        const existingStart = bestCue.words.filter(w => w.isBackground && w.bgPos === 'start');
        const rest = bestCue.words.filter(w => !(w.isBackground && w.bgPos === 'start'));
        bestCue.words = [...existingStart, ...bgEv.words, ...rest];
      } else {
        bestCue.words = [...bestCue.words, ...bgEv.words];
      }
      bestCue.startMs = Math.min(bestCue.startMs, minOf(bgEv.words.map(w => w.startMs), bestCue.startMs));
      bestCue.endMs = Math.max(bestCue.endMs, maxOf(bgEv.words.map(w => w.endMs), bestCue.endMs));
      bestCue.text = formatLineDisplayText(bestCue.words, false);
    } else {
      mainCues.push({
        id: cueId++,
        startMs: bgEv.startMs,
        endMs: bgEv.endMs,
        text: formatLineDisplayText(bgEv.words, true),
        words: bgEv.words,
        isBackground: true,
        role: 'x-bg'
      });
    }
  }

  mainCues.sort((a, b) => a.startMs - b.startMs);
  mainCues.forEach((c, idx) => { c.id = idx + 1; });
  return mainCues;
}

function parseTXT(content) {
  // Normalize line endings and split
  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const cues = [];
  let currentSongPart = null;
  let lineIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const detectedPart = detectSongPartHeader(trimmed);
    if (detectedPart) {
      currentSongPart = detectedPart;
      continue;
    }

    const isBgLine = isEntirelyParenthesized(trimmed);
    lineIdx++;
    cues.push({
      id: lineIdx,
      startMs: (lineIdx - 1) * 2000,
      endMs: lineIdx * 2000,
      text: trimmed,
      words: null,
      ...(currentSongPart ? { songPart: currentSongPart } : {}),
      ...(isBgLine ? { isBackground: true, role: 'x-bg' } : {})
    });
  }

  return cues;
}

function unwrapTranscriptionJSON(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // WhisperX v2 polling envelope: { status: "completed", result: { segments: [...] } }
  if (raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result) &&
      (Array.isArray(raw.result.segments) || Array.isArray(raw.result.words) || Array.isArray(raw.result.tokens))) {
    return raw.result;
  }
  return raw;
}

function isTranscriptionJSON(raw) {
  const p = unwrapTranscriptionJSON(raw);
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  if (Array.isArray(p.cues) || Array.isArray(p.events)) return false;

  // WhisperX / speech.cpp segments array (v1 verbose_json, diarized_json, v2 result, or CLI json)
  if (Array.isArray(p.segments) && p.segments.length > 0) {
    const s0 = p.segments[0];
    if (s0 && typeof s0 === 'object' && s0.start !== undefined &&
        (s0.text !== undefined || Array.isArray(s0.words))) {
      return true;
    }
  }

  // Cohere Transcribe 2 / OpenAI / speech.cpp verbose_json flat words array (seconds, w.word)
  if (Array.isArray(p.words) && p.words.length > 0) {
    const w0 = p.words[0];
    if (w0 && typeof w0 === 'object' &&
        ('word' in w0 || (typeof w0.start === 'number' && !('startMs' in w0)))) {
      return true;
    }
  }

  // speech.cpp CLI / worker tokens array ({ start, end, text })
  if (Array.isArray(p.tokens) && p.tokens.length > 0) {
    const t0 = p.tokens[0];
    if (t0 && typeof t0 === 'object' && typeof t0.start === 'number' && typeof t0.text === 'string' && !('startMs' in t0)) {
      return true;
    }
  }

  // Plain Cohere / WhisperX / speech.cpp JSON with text only (distinguished from arbitrary objects by metadata keys)
  if (typeof p.text === 'string' && p.text.trim() &&
      (p.model || p.mode === 'transcribe' || p.mode === 'align' || p.status === 'success' ||
       p.task === 'transcribe' || p.task === 'translate' || p.source_file ||
       typeof p.stop === 'string' || Array.isArray(p.languages) || typeof p.untimed === 'string' ||
       (p.usage && typeof p.usage === 'object' && p.usage.type === 'duration'))) {
    return true;
  }

  return false;
}

function isLyricsJSONContent(str) {
  if (!str) return false;
  const t = typeof str === 'string' ? str.replace(/^\uFEFF/, '').trim() : '';
  if (!t) return false;
  const isObj = t.startsWith('{') && t.endsWith('}');
  const isArr = t.startsWith('[') && t.endsWith(']');
  if (!isObj && !isArr) return false;
  if (isArr && !/^\[\s*\{/.test(t)) return false;
  try {
    const p = JSON.parse(t);
    if (Array.isArray(p)) {
      if (p.length === 0) return false;
      const first = p[0];
      return !!(first && typeof first === 'object' &&
        ('startMs' in first || 'start' in first || 'time' in first || 'startTime' in first || 'text' in first || 'words' in first));
    }
    if (p && typeof p === 'object') {
      if (Array.isArray(p.events) || Array.isArray(p.cues)) return true;
      if (isTranscriptionJSON(p)) return true;
    }
  } catch (e) {}
  return false;
}

function getSavedLineBreakOptsForParser() {
  const defaults = { pauseGap: 0.6, maxWords: 10, breakDot: false, breakComma: false };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = JSON.parse(localStorage.getItem('lyricseditor_linebreak_opts') || '{}');
    const gap = parseFloat(raw.pauseGap);
    const maxw = parseInt(raw.maxWords, 10);
    return {
      pauseGap: Number.isFinite(gap) ? Math.min(2.0, Math.max(0.2, gap)) : defaults.pauseGap,
      maxWords: Number.isFinite(maxw) ? Math.min(40, Math.max(2, maxw)) : defaults.maxWords,
      breakDot: Boolean(raw.breakDot),
      breakComma: Boolean(raw.breakComma),
    };
  } catch (_) {
    return defaults;
  }
}

const SPEECH_CPP_UNSPACED_RE = /[\u2E80-\u2FDF\u3000-\u30FF\u31F0-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u{1AFF0}-\u{1B16F}\u{20000}-\u{323AF}]/u;

function speechCppSpeakerLabel(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  let x = Math.floor(n);
  let out = '';
  while (x >= 0) {
    out = String.fromCharCode(65 + (x % 26)) + out;
    x = Math.floor(x / 26) - 1;
  }
  return out;
}

function speechCppTokensToWords(tokens) {
  if (!Array.isArray(tokens) || !tokens.length) return [];
  const groups = [];
  let prevLast = '';
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok || typeof tok !== 'object') continue;
    const raw = typeof tok.text === 'string' ? tok.text : (typeof tok.word === 'string' ? tok.word : '');
    if (!raw) continue;
    const chars = Array.from(raw);
    const first = chars[0] || '';
    const s = Number.isFinite(Number(tok.start)) ? Number(tok.start) : 0;
    const e = Number.isFinite(Number(tok.end)) ? Math.max(s, Number(tok.end)) : s;
    const starts = !groups.length ||
      /^\s/u.test(first) ||
      SPEECH_CPP_UNSPACED_RE.test(first) ||
      Boolean(prevLast && SPEECH_CPP_UNSPACED_RE.test(prevLast));
    if (starts) {
      groups.push({ start: s, end: e, text: raw });
    } else {
      groups[groups.length - 1].end = Math.max(groups[groups.length - 1].end, e);
      groups[groups.length - 1].text += raw;
    }
    prevLast = chars[chars.length - 1] || '';
  }
  return groups
    .map((g) => ({ word: g.text.replace(/^\s+/u, '').trim(), start: g.start, end: g.end }))
    .filter((w) => w.word.length > 0);
}

function parseTranscriptionJSON(raw) {
  const p = unwrapTranscriptionJSON(raw);
  if (!p) return [];

  const TR_DOT_RE = /[.!?…。！？]["'”’)\]]*$/;
  const TR_COMMA_RE = /[,;:，、；：]["'”’)\]]*$/;
  const isAlignMode = p.mode === 'align';
  const rawFlatWords = (Array.isArray(p.words) && p.words.length)
    ? p.words
    : ((Array.isArray(p.tokens) && p.tokens.length) ? speechCppTokensToWords(p.tokens) : []);

  // Case 1: WhisperX / speech.cpp segments array (preferred when present)
  if (Array.isArray(p.segments) && p.segments.length > 0) {
    let nextWid = 1;
    const cues = [];
    // Pre-sort flat words once to assign boundary words cleanly in O(n + m)
    const flatSortedWords = rawFlatWords.length
      ? rawFlatWords.filter(w => w && typeof w === 'object' && Number.isFinite(Number(w.start)))
          .slice()
          .sort((a, b) => Number(a.start) - Number(b.start))
      : [];
    let flatCursor = 0;

    // Map numeric speaker indices (speech.cpp CLI/worker) in order of first appearance -> A, B, ...
    const speakerNumMap = new Map();
    p.segments.forEach((seg) => {
      if (seg && typeof seg === 'object' && typeof seg.speaker === 'number' && Number.isFinite(seg.speaker) && seg.speaker >= 0) {
        if (!speakerNumMap.has(seg.speaker)) {
          speakerNumMap.set(seg.speaker, speechCppSpeakerLabel(speakerNumMap.size));
        }
      }
    });

    p.segments.forEach((seg, idx) => {
      if (!seg || typeof seg !== 'object') return;
      const segStartMs = Math.max(0, Math.round((Number(seg.start) || 0) * 1000));
      const segEndMs = Math.max(segStartMs + 20, Math.round((Number(seg.end) || Number(seg.start) || 0) * 1000));
      let speaker = '';
      if (typeof seg.speaker === 'string') {
        speaker = seg.speaker.trim();
      } else if (typeof seg.speaker === 'number' && speakerNumMap.has(seg.speaker)) {
        speaker = speakerNumMap.get(seg.speaker);
      } else if (typeof seg.speaker_id === 'string') {
        speaker = seg.speaker_id.trim();
      }
      let segWords = Array.isArray(seg.words) ? seg.words : [];

      if (!segWords.length && flatSortedWords.length) {
        const eSec = Number(seg.end) || (Number(seg.start) || 0);
        const nextSeg = p.segments[idx + 1];
        const nextStartSec = (nextSeg && nextSeg.start !== undefined && Number.isFinite(Number(nextSeg.start))) ? Number(nextSeg.start) : Infinity;
        const upperSec = idx === p.segments.length - 1 ? Infinity : Math.min(eSec, nextStartSec);
        const assigned = [];
        while (flatCursor < flatSortedWords.length) {
          const at = Number(flatSortedWords[flatCursor].start);
          if (at < upperSec || (idx === p.segments.length - 1 && at <= eSec + 0.001)) {
            assigned.push(flatSortedWords[flatCursor++]);
          } else {
            break;
          }
        }
        segWords = assigned;
      }

      const normWords = [];
      segWords.forEach((w) => {
        if (!w || typeof w !== 'object') return;
        const wt = String(w.word !== undefined ? w.word : (w.text || '')).trim();
        if (!wt) return;
        const wsMs = (w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start)))
          ? Math.max(0, Math.round(Number(w.start) * 1000))
          : segStartMs;
        const weMs = (w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end)))
          ? Math.max(wsMs + 20, Math.round(Number(w.end) * 1000))
          : Math.max(wsMs + 20, segEndMs);
        const wObj = { id: nextWid++, text: wt, startMs: wsMs, endMs: weMs };
        const hasScore = w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean' && Number.isFinite(Number(w.score));
        const hasConf = w.confidence !== undefined && w.confidence !== null && w.confidence !== '' && typeof w.confidence !== 'boolean' && Number.isFinite(Number(w.confidence));
        if (hasScore) {
          wObj.score = Number(w.score);
          wObj.confidence = Math.round(Number(w.score) * 100);
        } else if (hasConf) {
          wObj.confidence = Number(w.confidence);
        }
        normWords.push(wObj);
      });

      const rawText = String(seg.text || '').trim();
      const bodyText = normWords.length ? normWords.map((w) => w.text).join(' ') : rawText;
      if (!bodyText && !normWords.length) return;
      const lineText = speaker && !bodyText.startsWith(speaker + ':') ? `${speaker}: ${bodyText}` : bodyText;

      const startMs = normWords.length ? minOf(normWords.map((w) => w.startMs), segStartMs) : segStartMs;
      const endMs = normWords.length ? Math.max(startMs + 20, maxOf(normWords.map((w) => w.endMs), segEndMs)) : segEndMs;
      cues.push({
        id: cues.length + 1,
        startMs,
        endMs,
        text: lineText,
        words: normWords.length ? normWords : null,
      });
    });
    return cues;
  }

  // Case 2: Flat words / tokens array (Cohere Transcribe 2 / Forced Align / OpenAI verbose_json / speech.cpp / audio.cpp)
  if (rawFlatWords.length > 0) {
    const audioCppSampleRate = Number.isFinite(Number(p.sample_rate)) && Number(p.sample_rate) > 0
      ? Number(p.sample_rate)
      : 16000;
    const isAudioCppSamples = rawFlatWords.some(
      (w) => w && typeof w === 'object' && ('start_sample' in w || 'end_sample' in w)
    );
    // audio.cpp emits confidence: 0 on all words when the model does not report confidence
    const hasMeaningfulConf = !isAudioCppSamples || rawFlatWords.some((w) => {
      if (!w || typeof w !== 'object') return false;
      const c = (w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean' && Number.isFinite(Number(w.score)))
        ? Number(w.score)
        : ((w.confidence !== undefined && w.confidence !== null && w.confidence !== '' && typeof w.confidence !== 'boolean' && Number.isFinite(Number(w.confidence)))
            ? Number(w.confidence)
            : 0);
      return c > 0;
    });

    const flatWords = rawFlatWords.map((w) => {
      if (!w || typeof w !== 'object') return null;
      const wt = String(w.word !== undefined ? w.word : (w.text || '')).trim();
      if (!wt) return null;
      const wSr = Number.isFinite(Number(w.sample_rate)) && Number(w.sample_rate) > 0
        ? Number(w.sample_rate)
        : audioCppSampleRate;
      let s = 0;
      let e = 0;
      if (w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start))) {
        s = Number(w.start);
      } else if (w.start_sample !== undefined && w.start_sample !== null && typeof w.start_sample !== 'boolean' && Number.isFinite(Number(w.start_sample))) {
        s = Number(w.start_sample) / wSr;
      } else if (w.start_ms !== undefined && w.start_ms !== null && typeof w.start_ms !== 'boolean' && Number.isFinite(Number(w.start_ms))) {
        s = Number(w.start_ms) / 1000;
      }
      if (w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end))) {
        e = Math.max(s, Number(w.end));
      } else if (w.end_sample !== undefined && w.end_sample !== null && typeof w.end_sample !== 'boolean' && Number.isFinite(Number(w.end_sample))) {
        e = Math.max(s, Number(w.end_sample) / wSr);
      } else if (w.end_ms !== undefined && w.end_ms !== null && typeof w.end_ms !== 'boolean' && Number.isFinite(Number(w.end_ms))) {
        e = Math.max(s, Number(w.end_ms) / 1000);
      } else {
        e = s;
      }
      const out = { word: wt, start: s, end: e };
      if (hasMeaningfulConf) {
        const hasScore = w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean' && Number.isFinite(Number(w.score));
        const hasConf = w.confidence !== undefined && w.confidence !== null && w.confidence !== '' && typeof w.confidence !== 'boolean' && Number.isFinite(Number(w.confidence));
        if (hasScore) {
          out.score = Number(w.score);
          out.confidence = Math.round(Number(w.score) * 100);
        } else if (hasConf) {
          out.confidence = Number(w.confidence);
        }
      }
      return out;
    }).filter(Boolean);

    if (!flatWords.length) return [];

    let groups = [];
    // Preserve manual line breaks from Cohere Forced Alignment or audio.cpp `\n`-delimited text
    if ((isAlignMode || isAudioCppSamples) && typeof p.text === 'string' && p.text.includes('\n')) {
      const rawLines = p.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let cursor = 0;
      rawLines.forEach((rawLine) => {
        const count = rawLine.split(/\s+/).filter(Boolean).length;
        const slice = flatWords.slice(cursor, cursor + count);
        if (slice.length) groups.push(slice);
        cursor += count;
      });
      if (cursor < flatWords.length) {
        groups.push(flatWords.slice(cursor));
      }
    } else {
      const opts = getSavedLineBreakOptsForParser();
      let cur = [];
      flatWords.forEach((w) => {
        const prev = cur[cur.length - 1];
        if (prev) {
          const gap = w.start - prev.end;
          const prevTxt = prev.word;
          const punctBreak =
            (opts.breakDot && TR_DOT_RE.test(prevTxt)) ||
            (opts.breakComma && TR_COMMA_RE.test(prevTxt));
          if (gap > opts.pauseGap || cur.length >= opts.maxWords || punctBreak) {
            groups.push(cur);
            cur = [];
          }
        }
        cur.push(w);
      });
      if (cur.length) groups.push(cur);
    }

    let nextWid = 1;
    return groups.map((grp, i) => {
      const normWords = grp.map((w) => {
        const startMs = Math.max(0, Math.round(w.start * 1000));
        const endMs = Math.max(startMs + 20, Math.round(w.end * 1000));
        const obj = { id: nextWid++, text: w.word, startMs, endMs };
        if (w.score !== undefined) obj.score = w.score;
        if (w.confidence !== undefined) obj.confidence = w.confidence;
        return obj;
      });
      const startMs = minOf(normWords.map((w) => w.startMs), 0);
      const endMs = Math.max(startMs + 20, maxOf(normWords.map((w) => w.endMs), startMs + 20));
      return {
        id: i + 1,
        startMs,
        endMs,
        text: normWords.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim(),
        words: normWords,
      };
    });
  }

  // Case 3: Text-only Cohere / WhisperX / speech.cpp JSON
  if (typeof p.text === 'string' && p.text.trim()) {
    const rawLines = p.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const durSec = Number.isFinite(Number(p.duration)) && Number(p.duration) > 0
      ? Number(p.duration)
      : (p.usage && typeof p.usage === 'object' && Number.isFinite(Number(p.usage.seconds)) && Number(p.usage.seconds) > 0
        ? Number(p.usage.seconds)
        : 0);
    if (durSec > 0 && rawLines.length > 0) {
      const totalMs = Math.round(durSec * 1000);
      const weights = rawLines.map((l) => Math.max(1, Array.from(l.replace(/\s+/g, '')).length));
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
      let accMs = 0;
      return rawLines.map((txt, i) => {
        const startMs = accMs;
        const sliceMs = Math.round((weights[i] / totalWeight) * totalMs);
        accMs = i === rawLines.length - 1 ? totalMs : startMs + sliceMs;
        return {
          id: i + 1,
          startMs,
          endMs: Math.max(startMs + 20, accMs),
          text: txt,
          words: null,
        };
      });
    }
    return rawLines.map((txt, i) => ({
      id: i + 1,
      startMs: i * 3000,
      endMs: (i + 1) * 3000,
      text: txt,
      words: null,
    }));
  }

  return [];
}

function parseJSON_(content) {
  try {
    const clean = typeof content === 'string' ? content.replace(/^\uFEFF/, '') : content;
    if (isAppleJSONContent(clean)) {
      return parseAppleJSON(clean);
    }
    const p = JSON.parse(clean);
    if (Array.isArray(p.events)) {
      return p.events.filter(e => e && (e.segs || e.utf8)).map((e, i) => {
        const s = Math.round(Number(e.tStartMs) || 0);
        const rawDur = (e.dDurationMs !== undefined && e.dDurationMs !== null) ? Number(e.dDurationMs) : 2000;
        const d = Math.max(0, Math.round(Number.isFinite(rawDur) ? rawDur : 2000));
        const words = [];
        let text = '';
        const hasMultiSegs = Array.isArray(e.segs) && e.segs.filter(seg => seg && seg.utf8 && seg.utf8.trim()).length > 1;
        if (Array.isArray(e.segs)) e.segs.forEach((seg,j) => {
          if (!seg) return;
          if (hasMultiSegs && seg.utf8 && seg.utf8.trim()) words.push({ id: j+1, text: seg.utf8.trim(), startMs: Math.round(s+(Number(seg.tOffsetMs)||0)), endMs: 0 });
          text += seg.utf8||'';
        }); else text = e.utf8||'';
        for (let w=0;w<words.length-1;w++) words[w].endMs = words[w+1].startMs;
        if (words.length) words[words.length-1].endMs = s+d;
        return { id: i+1, startMs: s, endMs: s+d, text: text.trim(), words: words.length?words:null };
      });
    }
    if (isTranscriptionJSON(p)) {
      return parseTranscriptionJSON(p);
    }
    const toMsFromSec = (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.round(n * 1000)) : 0;
    };
    const arr = (Array.isArray(p) ? p : (Array.isArray(p.cues) ? p.cues : [])).filter(c => c && typeof c === 'object');
    return arr.map((c,i) => {
      const hasLineStart = (c.start !== undefined && c.start !== null) ||
        (c.startMs !== undefined && c.startMs !== null) ||
        (c.time !== undefined && c.time !== null) ||
        (c.startTime !== undefined && c.startTime !== null);
      const hasLineEnd = (c.end !== undefined && c.end !== null) ||
        (c.endMs !== undefined && c.endMs !== null) ||
        (c.endTime !== undefined && c.endTime !== null);

      let lineStartMs = (c.startMs !== undefined && c.startMs !== null) ? Math.round(Number(c.startMs) || 0)
        : (c.start !== undefined && c.start !== null) ? Math.round(Number(c.start) || 0)
        : (c.time !== undefined && c.time !== null) ? toMsFromSec(c.time)
        : (c.startTime !== undefined && c.startTime !== null) ? toMsFromSec(c.startTime)
        : 0;
      let lineEndMs = (c.endMs !== undefined && c.endMs !== null) ? Math.round(Number(c.endMs) || 0)
        : (c.end !== undefined && c.end !== null) ? Math.round(Number(c.end) || 0)
        : (c.endTime !== undefined && c.endTime !== null) ? toMsFromSec(c.endTime)
        : 0;

      let words = Array.isArray(c.words) ? c.words.filter(w => w && typeof w === 'object').map((w, idx) => {
        const wStartMs = (w.startMs !== undefined && w.startMs !== null) ? Math.round(Number(w.startMs) || 0)
          : (w.start !== undefined && w.start !== null) ? Math.round(Number(w.start) || 0)
          : (w.startTime !== undefined && w.startTime !== null) ? toMsFromSec(w.startTime)
          : (w.time !== undefined && w.time !== null) ? toMsFromSec(w.time)
          : 0;
        const hasWordEnd = (w.endMs !== undefined && w.endMs !== null) ||
          (w.end !== undefined && w.end !== null) ||
          (w.endTime !== undefined && w.endTime !== null);
        const wEndMs = (w.endMs !== undefined && w.endMs !== null) ? Math.round(Number(w.endMs) || 0)
          : (w.end !== undefined && w.end !== null) ? Math.round(Number(w.end) || 0)
          : (w.endTime !== undefined && w.endTime !== null) ? toMsFromSec(w.endTime)
          : 0;
        const hasScore = w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean' && Number.isFinite(Number(w.score));
        const hasConf = w.confidence !== undefined && w.confidence !== null && w.confidence !== '' && typeof w.confidence !== 'boolean' && Number.isFinite(Number(w.confidence));
        return {
          id: w.id || idx + 1,
          text: w.text || '',
          startMs: wStartMs,
          endMs: wEndMs,
          _missingEnd: !hasWordEnd,
          ...(hasScore ? { score: Number(w.score) } : {}),
          confidence: hasConf ? Number(w.confidence) : (hasScore ? Math.round(Number(w.score) * 100) : undefined),
          isBackground: !!(w.isBackground || w.role === 'x-bg'),
          role: w.role || (w.isBackground ? 'x-bg' : null),
          agent: w.agent || null
        };
      }) : null;

      if (words && words.length > 0) {
        for (let wi = 0; wi < words.length; wi++) {
          if (words[wi]._missingEnd) {
            words[wi].endMs = (wi < words.length - 1)
              ? words[wi + 1].startMs
              : (hasLineEnd ? lineEndMs : words[wi].startMs);
          }
          delete words[wi]._missingEnd;
        }
        if (!hasLineStart) lineStartMs = minOf(words.map(w => w.startMs), 0);
        if (!hasLineEnd) lineEndMs = Math.max(lineStartMs, maxOf(words.map(w => w.endMs), lineStartMs));
      }

      const isCueBg = !!(c.isBackground || c.role === 'x-bg');

      if (words && words.length > 0) {
        const pIsBgLine = isCueBg || words.every(w => w.isBackground || w.role === 'x-bg');
        if (pIsBgLine) {
          words.sort((a, b) => a.startMs - b.startMs);
          words.forEach(w => { w.isBackground = true; w.role = 'x-bg'; });
        } else {
          const mainW = words.filter(w => !w.isBackground && w.role !== 'x-bg').sort((a, b) => a.startMs - b.startMs);
          const bgW = words.filter(w => w.isBackground || w.role === 'x-bg').sort((a, b) => a.startMs - b.startMs);
          if (mainW.length === 0) {
            words = bgW;
          } else if (bgW.length === 0) {
            words = mainW;
          } else {
            const { startBg, endBg } = partitionBgWords(bgW, mainW);
            words = [...startBg, ...mainW, ...endBg];
          }
        }
      }

      let text = c.text || '';
      if (words && words.length > 0) {
        text = formatLineDisplayText(words, isCueBg);
      } else if (!text && isCueBg) {
        text = '()';
      }

      return { 
        id: i+1, 
        startMs: lineStartMs, 
        endMs: lineEndMs, 
        text: text, 
        words: words && words.length ? words : null,
        isBackground: isCueBg,
        role: c.role || (isCueBg ? 'x-bg' : null),
        agent: c.agent || null,
        songPart: c.songPart || null
      };
    });
  } catch(e) { return []; }
}

function ensureParentheses(text) {
  if (!text) return '';
  let t = text.trim();
  if (!t) return '';
  if (!t.startsWith('(')) t = '(' + t;
  if (!t.endsWith(')')) t = t + ')';
  return t;
}

function formatLineDisplayText(words, isLineBg) {
  if (!words || words.length === 0) return '';
  const validWords = words.filter(w => (w.text !== undefined && w.text !== null && w.text !== "" && w.text !== "\\"));
  if (validWords.length === 0) return '';

  const hasMainWords = validWords.some(w => !w.isBackground && w.role !== 'x-bg');
  const hasDistinctBgSections = !hasMainWords &&
    validWords.some(w => (w.isBackground || w.role === 'x-bg') && w.bgPos === 'start') &&
    validWords.some(w => (w.isBackground || w.role === 'x-bg') && w.bgPos === 'end');

  const allBg = !hasMainWords && !hasDistinctBgSections && (isLineBg || (validWords.length > 0 && validWords.every(w => w.isBackground || w.role === 'x-bg')));
  if (allBg) {
    const raw = validWords.map(w => w.text.trim().replace(/^\(+/, '').replace(/\)+$/, '')).filter(Boolean).join(' ');
    return ensureParentheses(raw);
  }

  const allMain = !isLineBg && validWords.every(w => !w.isBackground && w.role !== 'x-bg');
  if (allMain) {
    return validWords.map(w => w.text.trim()).filter(Boolean).join(' ');
  }

  // Mixed line: group into contiguous runs of bg and main words
  const runs = [];
  let currentRun = null;

  for (let i = 0; i < validWords.length; i++) {
    const w = validWords[i];
    const isBg = !!(w.isBackground || w.role === 'x-bg');
    const groupKey = isBg ? (w.bgPos || 'bg') : 'main';
    if (!currentRun || currentRun.groupKey !== groupKey) {
      currentRun = { isBg: isBg, groupKey: groupKey, words: [] };
      runs.push(currentRun);
    }
    currentRun.words.push(w);
  }

  const runTexts = runs.map(run => {
    if (run.isBg) {
      const text = run.words.map(w => w.text.trim().replace(/^\(+/, '').replace(/\)+$/, '')).filter(Boolean).join(' ');
      return ensureParentheses(text);
    } else {
      return run.words.map(w => w.text.trim()).filter(Boolean).join(' ');
    }
  });

  return runTexts.join(' ').replace(/\s+/g, ' ').trim();
}

function partitionBgWords(bgWords, mainWords) {
  if (!bgWords || bgWords.length === 0) return { startBg: [], endBg: [] };

  const explicitStart = [];
  const explicitEnd = [];
  const untagged = [];
  bgWords.forEach(w => {
    if (w.bgPos === 'start') explicitStart.push(w);
    else if (w.bgPos === 'end') explicitEnd.push(w);
    else untagged.push(w);
  });

  if (untagged.length === 0) {
    return { startBg: explicitStart, endBg: explicitEnd };
  }

  if (!mainWords || mainWords.length === 0) {
    return { startBg: [...explicitStart, ...untagged], endBg: explicitEnd };
  }

  const firstMain = mainWords[0];
  const lastMain = mainWords[mainWords.length - 1];
  const effectiveMainEnd = (lastMain.endMs && lastMain.endMs > lastMain.startMs) ? lastMain.endMs : lastMain.startMs + 1000;
  const mainMid = (firstMain.startMs + effectiveMainEnd) / 2;

  // Check if all untagged bgWords have tokenIdx
  const hasTokenIndices = untagged.every(w => w.tokenIdx !== undefined) && firstMain.tokenIdx !== undefined && lastMain.tokenIdx !== undefined;

  if (hasTokenIndices) {
    const startBg = [...explicitStart];
    const endBg = [...explicitEnd];
    untagged.forEach(w => {
      if (w.tokenIdx < firstMain.tokenIdx) startBg.push(w);
      else if (w.tokenIdx > lastMain.tokenIdx) endBg.push(w);
      else {
        const wMid = (w.startMs + (w.endMs && w.endMs > w.startMs ? w.endMs : w.startMs + 500)) / 2;
        if (wMid <= mainMid) startBg.push(w);
        else endBg.push(w);
      }
    });
    return { startBg, endBg };
  }

  const startBg = [...explicitStart];
  const endBg = [...explicitEnd];

  untagged.forEach(w => {
    const wMid = (w.startMs + (w.endMs && w.endMs > w.startMs ? w.endMs : w.startMs + 500)) / 2;
    if (w.startMs < firstMain.startMs || (wMid <= mainMid && w.startMs <= lastMain.startMs)) {
      startBg.push(w);
    } else {
      endBg.push(w);
    }
  });

  return { startBg, endBg };
}

function getRole(el){ if(!el || !el.getAttribute) return ''; return el.getAttribute('ttm:role') || el.getAttributeNS('http://www.w3.org/ns/ttml#metadata','role') || el.getAttribute('role') || ''; }
function getAgent(el){ if(!el || !el.getAttribute) return ''; return el.getAttribute('ttm:agent') || el.getAttributeNS('http://www.w3.org/ns/ttml#metadata','agent') || el.getAttribute('agent') || ''; }
// Reads the song part (Verse/Chorus/...) from any element, regardless of namespace prefix or spelling:
// itunes:song-part, itunes:songPart, itunes:song_part, songPart, song-part, ...
function getSongPartAttr(el){
  if(!el || !el.attributes) return '';
  for(let i = 0; i < el.attributes.length; i++){
    const a = el.attributes[i];
    const local = (a.localName || (a.name || '').split(':').pop() || '').toLowerCase().replace(/[-_]/g, '');
    if(local === 'songpart'){
      const v = (a.value || '').trim();
      if(v) return v;
    }
  }
  return '';
}
function resolveSongPart(el){
  // Closest ancestor-or-self (div, p, body, ...) that declares a song part
  let node = el;
  while(node && node.nodeType === 1){
    const sp = getSongPartAttr(node);
    if(sp) return sp;
    node = node.parentNode;
  }
  return null;
}
function isBackgroundRole(role){
  if(!role) return false;
  const r = role.toLowerCase();
  return r === 'x-bg' || r === 'x-background' || r === 'background' || r === 'x-bg-vocal' || /(^|[-_\s])bg([-_\s]|$)/.test(r);
}

function isIgnorableTtmlRole(role){
  if(!role) return false;
  const r = role.toLowerCase();
  return r === 'x-translation' || r === 'x-transliteration' || r === 'x-roman';
}

function extractTTMLMetadata(content) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(content, "text/xml");
  if (hasXmlParseError(xml)) return {};
  const meta = {};
  const tt = xml.documentElement;
  if (tt) {
    meta.itunesTiming = tt.getAttribute('itunes:timing') || tt.getAttributeNS('http://music.apple.com/lyric-ttml-internal','timing') || '';
    meta.language = tt.getAttribute('xml:lang') || tt.getAttribute('lang') || '';
  }
  const head = getXmlByLocalName(xml, 'head')[0];
  if (head) {
    const titleEl = getXmlByLocalName(head, 'title')[0];
    if (titleEl) meta.title = titleEl.textContent.trim();
    
    const copyrightEl = getXmlByLocalName(head, 'copyright')[0];
    if (copyrightEl) meta.copyright = copyrightEl.textContent.trim();

    const agents = [];
    const agentEls = getXmlByLocalName(head, 'agent');
    for (let i = 0; i < agentEls.length; i++) {
      const a = agentEls[i];
      agents.push({
        id: a.getAttribute('xml:id') || a.getAttribute('id') || `v${i+1}`,
        type: a.getAttribute('type') || 'person',
        name: a.textContent.trim() || ''
      });
    }
    if (agents.length) meta.agents = agents;

    const itunesMeta = getXmlByLocalName(head, 'iTunesMetadata')[0];
    if (itunesMeta) {
      const sw = [];
      const swEls = getXmlByLocalName(itunesMeta, 'songwriter');
      for (let i = 0; i < swEls.length; i++) {
        const t = swEls[i].textContent.trim();
        if (t) sw.push(t);
      }
      if (sw.length) meta.songwriters = sw;
      const leading = itunesMeta.getAttribute('leadingSilence');
      if (leading !== null && leading !== '') {
        const parsedLead = parseFloat(leading);
        if (Number.isFinite(parsedLead) && parsedLead >= 0) meta.leadingSilence = parsedLead;
      }
    }
  }
  return meta;
}

function parseLRCAndExtractMetadata(content) {
  const metadata = {};
  const lines = String(content == null ? '' : content).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  lines.forEach(line => {
    const m = line.match(/^\[(ti|ar|al|by|au|length|offset|re|ve|la):([^\]]*)\]/i);
    if (m) {
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === 'ti') metadata.title = val;
      else if (key === 'ar') metadata.artist = val;
      else if (key === 'al') metadata.album = val;
      else if (key === 'by') metadata.by = val;
      else if (key === 'au') metadata.author = val;
      else if (key === 'offset') metadata.offset = parseInt(val) || 0;
      else if (key === 'la') metadata.language = val;
      else if (key === 're') metadata.copyright = val;
    }
  });
  return metadata;
}

function unquoteYaml(str) {
  if (!str) return '';
  str = str.trim();
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    const quote = str[0];
    let body = str.slice(1, -1);
    if (quote === '"') {
      body = body.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
    } else {
      body = body.replace(/''/g, "'");
    }
    return body;
  }
  return str;
}

function parseMetadata(content, format) {
  const metadata = { durationMs: 0 };
  if (format === 'lyricsfile') {
    const match = content.match(/duration_ms:\s*(\d+)/);
    if (match) metadata.durationMs = parseInt(match[1], 10);
    const titleMatch = content.match(/title:\s*(.*)/);
    if (titleMatch) metadata.title = unquoteYaml(titleMatch[1]);
    const artistMatch = content.match(/artist:\s*(.*)/);
    if (artistMatch) metadata.artist = unquoteYaml(artistMatch[1]);
    const albumMatch = content.match(/album:\s*(.*)/);
    if (albumMatch) metadata.album = unquoteYaml(albumMatch[1]);
    const langMatch = content.match(/language:\s*(.*)/);
    if (langMatch) metadata.language = unquoteYaml(langMatch[1]);
    const byMatch = content.match(/by:\s*(.*)/);
    if (byMatch) metadata.by = unquoteYaml(byMatch[1]);
  } else if (format === 'lrc') {
    Object.assign(metadata, parseLRCAndExtractMetadata(content));
  } else if (format === 'ttml') {
    try {
      const m = extractTTMLMetadata(content);
      Object.assign(metadata, m);
    } catch(e) {}
  } else if (format === 'applejson') {
    try {
      const p = typeof content === 'string' ? JSON.parse(content) : content;
      if (p) {
        if (p.metadata && typeof p.metadata === 'object' && !Array.isArray(p.metadata)) {
          safeMetadataMerge(metadata, p.metadata);
          if (p.metadata.duration) {
            metadata.durationMs = p.metadata.duration;
          }
          if (p.metadata.songwriters) {
            metadata.songwriters = Array.isArray(p.metadata.songwriters) ? p.metadata.songwriters : [p.metadata.songwriters];
            metadata.appleSongwriters = [...metadata.songwriters];
          }
          if (p.metadata.lyricOffset !== undefined) {
            metadata.lyricOffset = p.metadata.lyricOffset;
            metadata.offset = Math.round(p.metadata.lyricOffset * 1000);
          }
          if (p.metadata.leadingSilence !== undefined) {
            metadata.leadingSilence = p.metadata.leadingSilence;
          }
          if (p.metadata.audioRole) {
            metadata.audioRole = p.metadata.audioRole;
          }
          if (p.metadata.agents) {
            metadata.agents = p.metadata.agents;
          }
        }
        if (p.type) {
          metadata.itunesTiming = p.type === 'Line' ? 'Line' : 'Word';
          metadata.appleTiming = metadata.itunesTiming;
        }
        if (p.ttmlContent && (!metadata.title || !metadata.artist)) {
          try {
            const ttmlMeta = extractTTMLMetadata(p.ttmlContent);
            if (ttmlMeta.title && !metadata.title) metadata.title = ttmlMeta.title;
            if (ttmlMeta.artist && !metadata.artist) metadata.artist = ttmlMeta.artist;
            if (ttmlMeta.album && !metadata.album) metadata.album = ttmlMeta.album;
          } catch(e) {}
        }
      }
    } catch(e) {}
  } else if (format === 'ass') {
    const lines = String(content || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    let inScriptInfo = false;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^\[.*\]$/.test(trimmed)) {
        inScriptInfo = /^\[Script Info\]$/i.test(trimmed);
        continue;
      }
      if (!inScriptInfo && !trimmed.startsWith(';')) continue;
      const commentKv = trimmed.match(/^;\s*(Artist|Album|Language|Lyricist|Author|Created By)\s*:\s*(.+)$/i);
      if (commentKv) {
        const k = commentKv[1].toLowerCase();
        const v = commentKv[2].trim();
        if (k === 'artist' && !metadata.artist) metadata.artist = v;
        else if (k === 'album' && !metadata.album) metadata.album = v;
        else if (k === 'language' && !metadata.language) metadata.language = v;
        else if (k === 'lyricist' && !metadata.lyricist) metadata.lyricist = v;
        else if (k === 'author' && !metadata.author) metadata.author = v;
        else if (k === 'created by' && !metadata.by) metadata.by = v;
        continue;
      }
      if (inScriptInfo && !trimmed.startsWith(';')) {
        const kv = trimmed.match(/^([^:]+):\s*(.*)$/);
        if (kv) {
          const k = kv[1].trim().toLowerCase();
          const v = kv[2].trim();
          if (!v) continue;
          if (k === 'title' && !/^(default aegisub file|untitled)$/i.test(v)) metadata.title = v;
          else if (k === 'original script' && !metadata.author) { metadata.author = v; if (!metadata.by) metadata.by = v; }
          else if (k === 'script updated by' && !metadata.by) metadata.by = v;
        }
      }
    }
  } else if (format === 'json') {
    try {
      const clean = typeof content === 'string' ? content.replace(/^\uFEFF/, '') : content;
      if (isAppleJSONContent(clean)) {
        return parseMetadata(clean, 'applejson');
      }
      const p = JSON.parse(clean);
      if (p && p.metadata && typeof p.metadata === 'object' && !Array.isArray(p.metadata)) {
        safeMetadataMerge(metadata, p.metadata);
        if (p.metadata.duration_ms) {
          metadata.durationMs = p.metadata.duration_ms;
        }
      } else if (isTranscriptionJSON(p)) {
        const t = unwrapTranscriptionJSON(p);
        const rawLang = t.output_language || t.source_language || t.language || (Array.isArray(t.languages) && t.languages[0]);
        const lang = rawLang ? String(rawLang).split(',')[0].trim() : '';
        if (lang && lang !== 'auto' && lang !== 'unknown') metadata.language = lang;
        const durSec = Number.isFinite(t.duration) && t.duration > 0
          ? t.duration
          : (t.usage && typeof t.usage === 'object' && Number.isFinite(t.usage.seconds) && t.usage.seconds > 0 ? t.usage.seconds : 0);
        if (durSec > 0) metadata.durationMs = Math.round(durSec * 1000);
        const srcName = t.filename || t.source_file;
        if (srcName) metadata.title = String(srcName).replace(/\.[^/.]+$/, '');
        if (t.model) metadata.by = String(t.model).split('/').pop();
      }
    } catch(e) {}
  }
  return metadata;
}
if (typeof window !== 'undefined') window.parseMetadata = parseMetadata;


function decodeHTMLEntities(text) {
  if (!text) return text;
  const map = { '&#39;': "'", '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>' };
  return String(text).replace(/&(?:#39|quot|amp|lt|gt);/g, m => map[m] || m);
}

function fillGapsWithGhostWords(cues) {
  let nextGhostId = cues.reduce((m, c) => (c.words || []).reduce((mm, w) => Math.max(mm, Number(w.id) || 0), m), 0) + 1;
  cues.forEach(c => {
    if (!c.words || c.words.length === 0) return;

    const startMs = c.startMs;
    const endMs = c.endMs;
    const pIsBg = !!(c.isBackground || c.role === 'x-bg');
    const pAgent = c.agent || null;

    const hasBg = c.words.some(w => w.isBackground || w.role === 'x-bg');

    // If the line contains background vocals, do NOT add ghost words for main or bg channels,
    // and strip any existing blank ghost words so the timeline display is clean.
    if (hasBg || pIsBg) {
      c.words = c.words.filter(w => {
        const t = (w.text || "").trim();
        return t !== "" && t !== "\\";
      });
      return;
    }

    c.words.sort((a, b) => a.startMs - b.startMs);

    function fillChannelGaps(chWords, isBg) {
      if (chWords.length === 0) return [];
      const filled = [];

      // Lead-in gap from line startMs
      if (!isBg && chWords[0].startMs > startMs + 20) {
        filled.push({
          id: nextGhostId++,
          text: "",
          startMs: startMs,
          endMs: chWords[0].startMs,
          isBackground: false,
          role: null,
          agent: pAgent
        });
      }

      for (let k = 0; k < chWords.length; k++) {
        filled.push(chWords[k]);
        if (k < chWords.length - 1) {
          const gap = chWords[k+1].startMs - chWords[k].endMs;
          if (gap > 5) {
            filled.push({
              id: nextGhostId++,
              text: "",
              startMs: chWords[k].endMs,
              endMs: chWords[k+1].startMs,
              isBackground: isBg,
              role: isBg ? 'x-bg' : null,
              agent: chWords[k].agent || pAgent
            });
          }
        }
      }

      // Tail gap to line endMs
      const lastW = filled[filled.length - 1];
      if (!isBg && lastW && lastW.endMs < endMs - 20) {
        filled.push({
          id: nextGhostId++,
          text: "",
          startMs: lastW.endMs,
          endMs: endMs,
          isBackground: false,
          role: null,
          agent: pAgent
        });
      }

      return filled;
    }

    c.words = fillChannelGaps(c.words, false);
  });
}

function parseContent(content, format) {
  let cues = [];
  switch(format) {
    case 'lrc': cues = parseLRC(content); break;
    case 'srt': cues = parseSRT(content); break;
    case 'vtt': cues = parseVTT(content); break;
    case 'ass': cues = parseASS(content); break;
    case 'json': cues = parseJSON_(content); break;
    case 'applejson': cues = parseAppleJSON(content); break;
    case 'lyricsfile': cues = parseLyricsFile(content); break;
    case 'ttml': cues = parseTTML(content); break;
    case 'srv1': cues = parseSRV1(content); break;
    case 'srv2': cues = parseSRV2(content); break;
    case 'srv3': cues = parseSRV23(content); break;
    case 'txt': cues = parseTXT(content); break;
    case 'audacity': cues = parseAudacity(content); break;
    default: cues = parseSRT(content);
  }

  // Only decode HTML entities for formats that can carry raw HTML-escaped text (XML already decoded by DOMParser)
  if (format === 'srt' || format === 'vtt') {
    cues.forEach(c => {
      c.text = decodeHTMLEntities(c.text);
      if (c.words) {
        c.words.forEach(w => w.text = decodeHTMLEntities(w.text));
      }
    });
  }

  // Automatically fill any gaps between timestamps with ghost word-blocks so words stay connected
  fillGapsWithGhostWords(cues);

  // Ensure word IDs are globally unique across all parsed cues (some format parsers reset IDs per cue)
  const seenWordIds = new Set();
  const dupWords = [];
  let maxWordId = 0;
  cues.forEach(c => {
    if (!c.words) return;
    c.words.forEach(w => {
      const numId = Number(w.id);
      if (Number.isFinite(numId) && numId > maxWordId) maxWordId = numId;
      const key = String(w.id);
      if (w.id === undefined || w.id === null || w.id === '' || seenWordIds.has(key)) {
        dupWords.push(w);
      } else {
        seenWordIds.add(key);
      }
    });
  });
  if (dupWords.length > 0) {
    let nextWid = Math.floor(maxWordId) + 1;
    dupWords.forEach(w => {
      while (seenWordIds.has(String(nextWid))) nextWid++;
      w.id = nextWid;
      seenWordIds.add(String(nextWid));
      nextWid++;
    });
  }

  // Safety pass: ensure the very last cue has a duration if missing
  if (cues.length > 0) {
    const last = cues[cues.length - 1];
    if (last.endMs <= last.startMs) last.endMs = last.startMs + 3000;
    
    // Ensure all other cues have at least some minimal duration to prevent UI bugs
    cues.forEach(c => {
      if (c.endMs <= c.startMs) c.endMs = c.startMs + 100;
    });
  }
  return cues;
}

function parseTTML(content) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(content, "text/xml");
  if (hasXmlParseError(xml)) return [];
  const ps = getXmlByLocalName(xml, 'p');
  const cues = [];
  let globalMeta = {};
  try {
    globalMeta = extractTTMLMetadata(content);
  } catch(e) {}
  
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const beginAttr = p.getAttribute('begin');
    const endAttr = p.getAttribute('end');
    const durAttr = p.getAttribute('dur');
    let startMs = beginAttr ? timeToMs(beginAttr) : 0;
    let endMs = 0;
    if (endAttr) endMs = timeToMs(endAttr);
    else if (durAttr) endMs = startMs + timeToMs(durAttr);
    else endMs = startMs + 2000;

    const pRole = getRole(p);
    const pAgent = getAgent(p);
    const pIsBg = isBackgroundRole(pRole);
    
    const songPart = resolveSongPart(p);
    const words = [];
    let wordId = 1;

    function pushWord(text, sMs, eMs, isBg, agent, role) {
      if (!text) return;
      const clean = text.replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const isUntimed = (sMs === undefined || sMs === null) && (eMs === undefined || eMs === null);
      if (isUntimed) {
        const srcText = isBg ? stripOuterParentheses(clean) : clean;
        const toks = srcText.split(/\s+/).filter(Boolean);
        toks.forEach(tok => {
          words.push({
            id: wordId++,
            text: isBg ? (tok.replace(/^\(+/, '').replace(/\)+$/, '') || tok) : tok,
            startMs: startMs,
            endMs: endMs,
            isBackground: !!isBg,
            agent: agent || pAgent || null,
            role: isBg ? 'x-bg' : (role || null),
            _untimed: true
          });
        });
        return;
      }
      words.push({
        id: wordId++,
        text: clean,
        startMs: (sMs !== undefined && sMs !== null) ? sMs : startMs,
        endMs: (eMs !== undefined && eMs !== null) ? eMs : endMs,
        isBackground: !!isBg,
        agent: agent || pAgent || null,
        role: isBg ? 'x-bg' : (role || null)
      });
    }

    function hasTimedChildSpans(node) {
      return Array.from(node.childNodes).some(n => 
        n.nodeType === 1 && 
        n.localName === 'span' && 
        (n.hasAttribute('begin') || n.hasAttribute('end') || n.hasAttribute('dur') || hasTimedChildSpans(n))
      );
    }

    function traverse(node, inheritedBg, inheritedAgent) {
      if (!node) return;
      if (node.nodeType === 3) {
        const txt = node.textContent.trim();
        if (txt) {
          pushWord(txt, null, null, inheritedBg, inheritedAgent, inheritedBg ? 'x-bg' : null);
        }
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = (node.localName || node.tagName || '').toLowerCase();
      if (tag === 'br') return;

      const role = getRole(node);
      if (isIgnorableTtmlRole(role)) return;
      const agent = getAgent(node);
      const curBg = inheritedBg || isBackgroundRole(role);
      const curAgent = agent || inheritedAgent;

      if (tag === 'span') {
        const hasBegin = node.hasAttribute('begin');
        const hasEnd = node.hasAttribute('end');
        const hasDur = node.hasAttribute('dur');
        const hasTiming = hasBegin || hasEnd || hasDur;
        const timedChildren = hasTimedChildSpans(node);

        if (!hasTiming && timedChildren) {
          for (let child of node.childNodes) {
            traverse(child, curBg, curAgent);
          }
        } else if (hasTiming) {
          if (timedChildren) {
            for (let child of node.childNodes) {
              traverse(child, curBg, curAgent);
            }
          } else {
            let sMs = hasBegin ? timeToMs(node.getAttribute('begin')) : startMs;
            let eMs = 0;
            if (hasEnd) eMs = timeToMs(node.getAttribute('end'));
            else if (hasDur) eMs = sMs + timeToMs(node.getAttribute('dur'));
            else eMs = endMs;
            const txt = node.textContent.trim();
            if (txt) {
              pushWord(txt, sMs, eMs, curBg, curAgent, role);
            }
          }
        } else {
          if (node.childElementCount > 0) {
            for (let child of node.childNodes) {
              traverse(child, curBg, curAgent);
            }
          } else {
            const txt = node.textContent.trim();
            if (txt) {
              pushWord(txt, null, null, curBg, curAgent, role);
            }
          }
        }
      } else {
        for (let child of node.childNodes) {
          traverse(child, inheritedBg, inheritedAgent);
        }
      }
    }

    for (let child of p.childNodes) {
      traverse(child, pIsBg, pAgent);
    }

    let pWords = words;
    if (pWords.length > 0 && pWords.every(w => w._untimed)) {
      const targetE = Math.max(startMs + 20, endMs);
      const untimedMain = pWords.filter(w => !w.isBackground && w.role !== 'x-bg');
      const untimedBg = pWords.filter(w => w.isBackground || w.role === 'x-bg');
      if (untimedMain.length > 0) timeWordsByLetters(untimedMain, startMs, targetE);
      if (untimedBg.length > 0) timeWordsByLetters(untimedBg, startMs, targetE);
    }
    pWords.forEach(w => { delete w._untimed; });
    if (pWords.length > 0) {
      const pIsBgLine = pIsBg || pWords.every(w => w.isBackground || w.role === 'x-bg');
      if (pIsBgLine) {
        pWords.sort((a, b) => a.startMs - b.startMs);
        pWords.forEach(w => { w.isBackground = true; w.role = 'x-bg'; });
      } else {
        const mainW = pWords.filter(w => !w.isBackground && w.role !== 'x-bg').sort((a, b) => a.startMs - b.startMs);
        const bgW = pWords.filter(w => w.isBackground || w.role === 'x-bg').sort((a, b) => a.startMs - b.startMs);
        if (mainW.length === 0) {
          pWords = bgW;
        } else if (bgW.length === 0) {
          pWords = mainW;
        } else {
          const { startBg, endBg } = partitionBgWords(bgW, mainW);
          pWords = [...startBg, ...mainW, ...endBg];
        }
      }
    }

    if (pWords.length > 0) {
      if (!beginAttr) startMs = minOf(pWords.map(w => w.startMs), startMs);
      if (!endAttr && !durAttr) endMs = maxOf(pWords.map(w => w.endMs), endMs);
    }
    if (endMs <= startMs) endMs = startMs + 2000;

    let text = '';
    if (pWords.length > 0) {
      text = formatLineDisplayText(pWords, pIsBg);
    } else {
      text = (p.textContent || '').replace(/\s+/g, ' ').trim();
      if (pIsBg && text && !text.startsWith('(')) text = ensureParentheses(text);
    }

    const pKey = p.getAttribute('itunes:key') || p.getAttributeNS('http://music.apple.com/lyric-ttml-internal', 'key') || p.getAttribute('key');

    cues.push({
      id: i + 1,
      startMs,
      endMs,
      text,
      words: pWords.length ? pWords : null,
      role: pRole || null,
      agent: pAgent || null,
      isBackground: pIsBg,
      songPart: songPart || null,
      key: pKey || null
    });
  }
  try {
    if (typeof window !== 'undefined') window.__lastTTMLMetadata = globalMeta;
  } catch(e) {}
  return cues;
}

function parseSRV1(content) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(content, "text/xml");
  if (hasXmlParseError(xml)) return [];
  const ts = xml.getElementsByTagName('text');
  const cues = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const sVal = parseFloat(t.getAttribute('start'));
    const dVal = parseFloat(t.getAttribute('dur'));
    const startMs = Number.isFinite(sVal) ? Math.max(0, Math.round(sVal * 1000)) : 0;
    const durMs = Number.isFinite(dVal) ? Math.max(0, Math.round(dVal * 1000)) : 0;
    cues.push({ id: i + 1, startMs, endMs: startMs + durMs, text: t.textContent.trim(), words: null });
  }
  return cues;
}

function parseSRV2(content) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(content, "text/xml");
  if (hasXmlParseError(xml)) return [];
  const texts = xml.getElementsByTagName('text');
  
  const ps = xml.getElementsByTagName('p');
  if (ps.length > 0 && texts.length === 0) {
    return parseSRV23(content); // Fallback to old behavior
  }

  const cues = [];
  let currentWords = [];
  
  function flushLine() {
    if (currentWords.length > 0) {
      const lineText = currentWords.map(w => w.text).join('').trim();
      cues.push({
        id: cues.length + 1,
        startMs: currentWords[0].startMs,
        endMs: currentWords[currentWords.length - 1].endMs,
        text: lineText,
        words: currentWords.map((w, widx) => ({
          id: widx + 1,
          text: w.text.trim(),
          startMs: w.startMs,
          endMs: w.endMs
        }))
      });
      currentWords = [];
    }
  }

  for (let i = 0; i < texts.length; i++) {
    const node = texts[i];
    const textContent = node.textContent.replace(/\r/g, '');
    const tAttr = node.getAttribute('t');
    const dAttr = node.getAttribute('d');
    
    const startMs = Number.isFinite(parseFloat(tAttr)) ? Math.max(0, Math.round(parseFloat(tAttr))) : 0;
    const durMs = Number.isFinite(parseFloat(dAttr)) ? Math.max(0, Math.round(parseFloat(dAttr))) : 0;
    
    let endMs = startMs + durMs;
    if (i + 1 < texts.length) {
       const nextT = texts[i+1].getAttribute('t');
       const nextVal = parseFloat(nextT);
       if (nextT !== null && Number.isFinite(nextVal)) endMs = Math.max(startMs, Math.round(nextVal));
    }
    
    if (textContent === '\n') {
      flushLine();
      continue;
    }
    
    if (textContent.includes('\n')) {
      const parts = textContent.split('\n');
      for (let j = 0; j < parts.length; j++) {
         if (parts[j] !== '') {
            currentWords.push({
               text: parts[j],
               startMs: startMs,
               endMs: endMs
            });
         }
         if (j < parts.length - 1) {
            flushLine();
         }
      }
      continue;
    }

    currentWords.push({
      text: textContent,
      startMs: startMs,
      endMs: endMs
    });
  }
  
  flushLine();

  return cues;
}

function parseSRV23(content) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(content, "text/xml");
  if (hasXmlParseError(xml)) return [];
  const ps = xml.getElementsByTagName('p');
  const cues = [];
  let wid = 1;

  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const tAttr = p.getAttribute('t');
    const dAttr = p.getAttribute('d');
    const append = p.getAttribute('append') === '1' || p.getAttribute('a') === '1';
    
    const startMs = Number.isFinite(parseFloat(tAttr)) ? Math.max(0, Math.round(parseFloat(tAttr))) : 0;
    const durMs = Number.isFinite(parseFloat(dAttr)) ? Math.max(0, Math.round(parseFloat(dAttr))) : 0;
    const endMs = startMs + durMs;
    const pText = p.textContent;

    if (append && cues.length > 0) {
      const last = cues[cues.length - 1];
      const prevText = last.text;
      last.endMs = Math.max(last.endMs, endMs);
      last.text += pText;
      
      if (!last.words) {
        // Convert previous plain text to a word using captured prevText (not String.replace)
        last.words = [{ id: wid++, text: prevText.trim(), startMs: last.startMs, endMs: Math.max(last.startMs, startMs) }];
      }
      
      const ss = p.getElementsByTagName('s');
      if (ss.length > 0) {
        for (let j = 0; j < ss.length; j++) {
          const s = ss[j];
          const tOffset = Math.round(parseFloat(s.getAttribute('t')) || 0);
          const ws = startMs + tOffset;
          last.words.push({ id: wid++, text: s.textContent.trim(), startMs: ws, endMs: endMs });
        }
      } else {
        last.words.push({
          id: wid++,
          text: pText.trim(),
          startMs: startMs,
          endMs: endMs
        });
      }
      
      // Clean up the main text after merging
      last.text = last.words.map(w => w.text).filter(Boolean).join(' ');
    } else {
      const words = [];
      const ss = p.getElementsByTagName('s'); // Word tags in some SRV3
      if (ss.length > 0) {
        for (let j = 0; j < ss.length; j++) {
          const s = ss[j];
          const tOffset = Math.round(parseFloat(s.getAttribute('t')) || 0);
          words.push({
            id: wid++,
            text: s.textContent.trim(),
            startMs: startMs + tOffset,
            endMs: 0
          });
        }
        for (let j = 0; j < words.length - 1; j++) words[j].endMs = words[j+1].startMs;
        if (words.length) words[words.length-1].endMs = Math.max(words[words.length-1].startMs, endMs);
      } else {
        const nextIsAppend = (i + 1 < ps.length) && (ps[i + 1].getAttribute('append') === '1' || ps[i + 1].getAttribute('a') === '1');
        if (nextIsAppend && pText.trim()) {
          words.push({ id: wid++, text: pText.trim(), startMs, endMs });
        }
      }
      
      cues.push({ 
        id: cues.length + 1, 
        startMs, 
        endMs, 
        text: pText.trim(), 
        words: words.length ? words : null 
      });
    }
  }
  return cues;
}

function parseLyricsFile(content) {
  const clean = String(content == null ? '' : content).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const cues = [];
  const linesMatch = /^lines:\s*$/m.exec(clean);
  if (!linesMatch) return [];

  let linesPart = clean.substring(linesMatch.index + linesMatch[0].length);
  const plainMatch = /^plain:\s*/m.exec(linesPart);
  if (plainMatch) linesPart = linesPart.substring(0, plainMatch.index);

  const rawLines = linesPart.split('\n');
  
  let currentLine = null;
  let currentWord = null;
  let inWords = false;
  let lineIndent = -1;
  let wordsIndent = -1;
  let lineIdx = 0;
  let wordIdx = 0;

  function finalizeWord(w) {
    return {
      id: ++wordIdx,
      text: w.text || '',
      startMs: (w.startMs !== null && w.startMs !== undefined) ? w.startMs : 0,
      endMs: (w.endMs !== null && w.endMs !== undefined) ? w.endMs : 0,
      ...(w.confidence !== undefined ? { confidence: w.confidence } : {}),
      ...(w.isBackground ? { isBackground: true, role: 'x-bg' } : {}),
      ...(w.agent ? { agent: w.agent } : {})
    };
  }

  function finalizeLine(l) {
    let startMs = (l.startMs !== null && l.startMs !== undefined) ? l.startMs : 0;
    let endMs = (l.endMs !== null && l.endMs !== undefined) ? l.endMs : 0;

    const words = (l.words && l.words.length) ? l.words : null;
    if (words) {
      if (startMs === 0 && words[0].startMs > 0) startMs = words[0].startMs;
      
      // Interpolate missing endMs for words
      for (let j = 0; j < words.length - 1; j++) {
        if (!words[j].endMs || words[j].endMs <= words[j].startMs) {
          words[j].endMs = words[j+1].startMs;
        }
      }
      const lastW = words[words.length - 1];
      if (endMs > 0 && (!lastW.endMs || lastW.endMs <= lastW.startMs)) {
        lastW.endMs = endMs;
      } else if (!lastW.endMs || lastW.endMs <= lastW.startMs) {
        lastW.endMs = lastW.startMs + 500;
      }
      if (endMs <= startMs) {
        endMs = Math.max(lastW.endMs, startMs + 3000);
      }
      lastW.endMs = Math.min(lastW.endMs, endMs);
    } else {
      if (endMs <= startMs) endMs = startMs + 3000;
    }

    return {
      id: ++lineIdx,
      text: l.text || '',
      startMs,
      endMs,
      words,
      ...(l.isBackground ? { isBackground: true, role: 'x-bg' } : {}),
      ...(l.agent ? { agent: l.agent } : {}),
      ...(l.songPart ? { songPart: l.songPart } : {})
    };
  }

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = raw.search(/\S/);

    if (lineIndent === -1 && /^\s*-\s+text:/.test(raw)) {
      lineIndent = indent;
    }

    const isLineItem = /^\s*-\s+text:\s*(.*)/.test(raw) && (indent === lineIndent || (lineIndent !== -1 && indent <= lineIndent));

    if (isLineItem) {
      if (currentWord && currentLine) {
        currentLine.words.push(finalizeWord(currentWord));
        currentWord = null;
      }
      if (currentLine) {
        cues.push(finalizeLine(currentLine));
      }
      const match = raw.match(/^\s*-\s+text:\s*(.*)/);
      currentLine = {
        text: unquoteYaml(match[1]),
        startMs: null,
        endMs: null,
        words: [],
        isBackground: false,
        agent: null,
        songPart: null
      };
      currentWord = null;
      inWords = false;
      wordsIndent = -1;
      continue;
    }

    if (!currentLine) continue;

    const wordsKeyMatch = raw.match(/^\s*words:\s*(.*)/);
    if (wordsKeyMatch) {
      if (currentWord) {
        currentLine.words.push(finalizeWord(currentWord));
        currentWord = null;
      }
      const val = wordsKeyMatch[1].trim();
      if (val === '[]' || val === 'null' || val === '~') {
        inWords = false;
      } else {
        inWords = true;
      }
      wordsIndent = indent;
      continue;
    }

    if (inWords && wordsIndent !== -1 && indent <= wordsIndent) {
      inWords = false;
      if (currentWord) {
        currentLine.words.push(finalizeWord(currentWord));
        currentWord = null;
      }
    }

    if (inWords && /^\s*-\s+text:\s*(.*)/.test(raw)) {
      if (currentWord) {
        currentLine.words.push(finalizeWord(currentWord));
      }
      const match = raw.match(/^\s*-\s+text:\s*(.*)/);
      currentWord = {
        text: unquoteYaml(match[1]),
        startMs: null,
        endMs: null,
        confidence: undefined,
        isBackground: false,
        agent: null
      };
      continue;
    }

    if (inWords && currentWord) {
      let m;
      if ((m = /^\s*start_ms:\s*(\d+)/.exec(raw))) {
        currentWord.startMs = parseInt(m[1], 10);
      } else if ((m = /^\s*end_ms:\s*(\d+)/.exec(raw))) {
        currentWord.endMs = parseInt(m[1], 10);
      } else if ((m = /^\s*confidence:\s*([0-9.eE+-]+)/i.exec(raw))) {
        let conf = parseFloat(m[1]);
        if (Number.isFinite(conf)) {
          if (conf > 1 && conf <= 100) conf = conf / 100;
          currentWord.confidence = Math.round(conf * 10000) / 10000;
        }
      } else if ((m = /^\s*score:\s*([0-9.eE+-]+)/i.exec(raw))) {
        let conf = parseFloat(m[1]);
        if (Number.isFinite(conf)) {
          if (conf > 1 && conf <= 100) conf = conf / 100;
          currentWord.confidence = Math.round(conf * 10000) / 10000;
        }
      } else if ((m = /^\s*isBackground:\s*(true|false)\b/i.exec(raw))) {
        currentWord.isBackground = m[1].toLowerCase() === 'true';
      } else if ((m = /^\s*agent:\s*(.*)/i.exec(raw))) {
        currentWord.agent = unquoteYaml(m[1]);
      }
      continue;
    }

    if (!inWords) {
      let m;
      if ((m = /^\s*start_ms:\s*(\d+)/.exec(raw))) {
        currentLine.startMs = parseInt(m[1], 10);
      } else if ((m = /^\s*end_ms:\s*(\d+)/.exec(raw))) {
        currentLine.endMs = parseInt(m[1], 10);
      } else if ((m = /^\s*isBackground:\s*(true|false)\b/i.exec(raw))) {
        currentLine.isBackground = m[1].toLowerCase() === 'true';
      } else if ((m = /^\s*agent:\s*(.*)/i.exec(raw))) {
        currentLine.agent = unquoteYaml(m[1]);
      } else if ((m = /^\s*songPart:\s*(.*)/i.exec(raw))) {
        currentLine.songPart = unquoteYaml(m[1]);
      } else if ((m = /^\s*song_part:\s*(.*)/i.exec(raw))) {
        currentLine.songPart = unquoteYaml(m[1]);
      } else if ((m = /^\s*part:\s*(.*)/i.exec(raw))) {
        currentLine.songPart = unquoteYaml(m[1]);
      }
    }
  }

  if (currentWord && currentLine) {
    currentLine.words.push(finalizeWord(currentWord));
  }
  if (currentLine) {
    cues.push(finalizeLine(currentLine));
  }

  return cues;
}

function letterWeight(text) {
  const t = String(text == null ? '' : text).trim();
  let n;
  try { n = (t.match(/[\p{L}\p{N}]/gu) || []).length; } catch (e) { n = t.replace(/[\s\W_]/g, '').length; }
  return Math.max(1, n);
}

function timeWordsByLetters(words, start, end) {
  if (!words || !words.length) return;
  const total = words.reduce((a, w) => a + letterWeight(w.text), 0);
  const span = end - start;
  let acc = 0;
  words.forEach((w, i) => {
    const s = start + span * acc / total;
    acc += letterWeight(w.text);
    w.startMs = Math.round(s);
    w.endMs = i === words.length - 1 ? Math.round(end) : Math.round(start + span * acc / total);
  });
}

function autoFillWords(cues) {
  let nextWid = cues.reduce((m, c) => (c.words || []).reduce((mm, w) => Math.max(mm, Number(w.id) || 0), m), 0) + 1;
  cues.forEach(c => {
    if (!c.words || !c.words.length) {
      const isCueBg = !!(c.isBackground || c.role === 'x-bg');
      const trimmed = (c.text || '').trim();
      const rawText = (!trimmed || trimmed === '[Empty]') ? '' : (isCueBg ? stripOuterParentheses(trimmed) : trimmed);
      const ws = rawText.split(/\s+/).filter(w => w);
      if (ws.length === 0) {
        // Line is empty - create one blank word covering the whole duration
        // This preserves the timing of empty lines during Smart Merge
        c.words = [{ id: nextWid++, text: "", startMs: c.startMs, endMs: c.endMs }];
      } else {
        const targetEnd = Math.max(c.startMs + 100, c.endMs);
        c.words = ws.map(w => ({
          id: nextWid++,
          text: isCueBg ? (w.replace(/^\(+/, '').replace(/\)+$/, '') || w) : w,
          startMs: c.startMs,
          endMs: targetEnd,
          ...(isCueBg ? { isBackground: true, role: 'x-bg' } : {}),
          ...(c.agent ? { agent: c.agent } : {})
        }));
        timeWordsByLetters(c.words, c.startMs, targetEnd);
      }
      if (c.words.length) {
        c.words[0].startMs = c.startMs;
        for (let i = 0; i < c.words.length - 1; i++) {
          c.words[i].startMs = Math.min(c.words[i].startMs, c.endMs);
          c.words[i + 1].startMs = Math.min(Math.max(c.words[i + 1].startMs, c.words[i].startMs), c.endMs);
          c.words[i].endMs = c.words[i + 1].startMs;
        }
        c.words[c.words.length - 1].endMs = Math.max(c.words[c.words.length - 1].startMs, c.endMs);
      }
    }
  });
}

function escapeXML(str) {
  return String(str == null ? '' : str)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function msToTTMLTime(ms){ return msToVtt(ms); }

function stringifyTTML(cues, karaoke, durationMs, options = {}) {
  const autoEmpty = options.autoEmptyLines !== false;
  const autoBlankWords = !!options.autoBlankWords;
  const metadata = options.metadata || {};
  const title = metadata.title || metadata.ttmlTitle || "Lyrics";
  const lang = metadata.language || "en";
  let head = `  <head>\n    <metadata>\n      <ttm:title>${escapeXML(title)}</ttm:title>\n`;
  if (metadata.copyright) head += `      <ttm:copyright>${escapeXML(metadata.copyright)}</ttm:copyright>\n`;
  head += `    </metadata>\n    <styling>\n      <style xml:id="s1" tts:textAlign="center" tts:fontFamily="Arial" tts:fontSize="100%"/>\n    </styling>\n    <layout>\n      <region xml:id="bottom" tts:displayAlign="after" tts:extent="80% 40%" tts:origin="10% 50%"/>\n    </layout>\n  </head>`;
  let bodyLines = [];
  
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const pAttrs = [];
    pAttrs.push(`begin="${msToTTMLTime(cue.startMs)}"`);
    pAttrs.push(`end="${msToTTMLTime(cue.endMs)}"`);
    if (cue.agent) pAttrs.push(`ttm:agent="${escapeXML(cue.agent)}"`);
    if (cue.isBackground || cue.role === 'x-bg') pAttrs.push(`ttm:role="x-bg"`);
    pAttrs.push(`region="bottom"`);
    pAttrs.push(`style="s1"`);
    let content = '';
    if (karaoke && cue.words && cue.words.length > 0) {
      const wordsToExport = autoBlankWords
        ? cue.words
        : (() => {
            const validWords = cue.words.filter(w => !isGhostWord(w));
            return validWords.length > 0 ? validWords : cue.words;
          })();

      const isCueBg = !!(cue.isBackground || cue.role === 'x-bg');
      const mainWords = isCueBg ? [] : wordsToExport.filter(w => !w.isBackground && w.role !== 'x-bg');
      const bgWords = isCueBg ? wordsToExport : wordsToExport.filter(w => w.isBackground || w.role === 'x-bg');

      function renderWordSpan(w, indent = '        ') {
        const ws = w.startMs !== undefined ? w.startMs : cue.startMs;
        const we = w.endMs !== undefined ? w.endMs : cue.endMs;
        let extra = '';
        if (w.agent && w.agent !== cue.agent) extra += ` ttm:agent="${escapeXML(w.agent)}"`;
        return `${indent}<span begin="${msToTTMLTime(ws)}" end="${msToTTMLTime(we)}"${extra}>${escapeXML(isGhostWord(w) ? '' : w.text)}</span>`;
      }

      function renderBgGroup(words) {
        if (!words || words.length === 0) return '';
        const firstRealIdx = words.findIndex(w => !isGhostWord(w));
        let lastRealIdx = -1;
        for (let k = words.length - 1; k >= 0; k--) {
          if (!isGhostWord(words[k])) { lastRealIdx = k; break; }
        }
        const inner = words.map((w, idx) => {
          let text = isGhostWord(w) ? '' : (w.text || "").trim();
          if (idx === firstRealIdx && !text.startsWith('(')) text = '(' + text;
          if (idx === lastRealIdx && !text.endsWith(')')) text = text + ')';
          const ws = w.startMs !== undefined ? w.startMs : cue.startMs;
          const we = w.endMs !== undefined ? w.endMs : cue.endMs;
          let extra = '';
          if (w.agent && w.agent !== cue.agent) extra += ` ttm:agent="${escapeXML(w.agent)}"`;
          return `          <span begin="${msToTTMLTime(ws)}" end="${msToTTMLTime(we)}"${extra}>${escapeXML(text)}</span>`;
        }).join('\n');
        return `        <span ttm:role="x-bg">\n${inner}\n        </span>`;
      }

      let innerSpans = [];

      if (mainWords.length === 0) {
        const { startBg, endBg } = partitionBgWords(bgWords, mainWords);
        if (startBg.length > 0 && endBg.length > 0) {
          innerSpans.push(renderBgGroup(startBg));
          innerSpans.push(renderBgGroup(endBg));
        } else {
          innerSpans.push(renderBgGroup(bgWords));
        }
      } else if (bgWords.length === 0) {
        mainWords.forEach(w => innerSpans.push(renderWordSpan(w)));
      } else {
        const { startBg, endBg } = partitionBgWords(bgWords, mainWords);

        if (startBg.length > 0) innerSpans.push(renderBgGroup(startBg));
        mainWords.forEach(w => innerSpans.push(renderWordSpan(w)));
        if (endBg.length > 0) innerSpans.push(renderBgGroup(endBg));
      }
      content = '\n' + innerSpans.join('\n') + '\n      ';
    } else {
      content = String(cue.text || "").split('\n').map(escapeXML).join('<br/>');
    }
    bodyLines.push(`      <p ${pAttrs.join(' ')}>${content}</p>`);
    
    const nextStart = (i < cues.length - 1) ? cues[i + 1].startMs : null;
    if (autoEmpty && nextStart && cue.endMs < nextStart - 10) {
      bodyLines.push(`      <p begin="${msToVtt(cue.endMs)}" end="${msToVtt(nextStart)}" region="bottom" style="s1"></p>`);
    }
  }

  const body = bodyLines.join('\n');
  const bodyAttr = durationMs ? ` dur="${msToTTMLTime(durationMs)}"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:timeBase="media" xml:lang="${escapeXML(lang)}">\n${head}\n  <body${bodyAttr}>\n    <div>\n${body}\n    </div>\n  </body>\n</tt>`;
}

function stringifyAppleTTML(cues, karaoke, durationMs, options = {}) {
  const autoEmpty = options.autoEmptyLines !== false;
  const autoBlankWords = !!options.autoBlankWords;
  const metadata = options.metadata || {};
  const lang = metadata.language || metadata.xmlLang || "en";
  const timing = metadata.itunesTiming || metadata.appleTiming || (karaoke ? "Word" : "Line");
  const agents = (Array.isArray(metadata.agents) && metadata.agents.length) ? metadata.agents : [{id:"v1", type:"person"}];
  let songwriters = metadata.songwriters || metadata.appleSongwriters || [];
  if (typeof songwriters === 'string') songwriters = songwriters.split('\n').map(s=>s.trim()).filter(Boolean);
  if (!Array.isArray(songwriters)) songwriters = [];
  const rawLeading = Number(metadata.leadingSilence);
  const leadingSilence = Number.isFinite(rawLeading) && rawLeading >= 0 ? rawLeading : 0;
  const title = metadata.title || metadata.ttmlTitle || "Lyrics";

  let head = `  <head>\n    <metadata>\n`;
  agents.forEach((a, idx)=>{
    const id = escapeXML((a && a.id) ? a.id : `v${idx + 1}`);
    const type = escapeXML((a && a.type) ? a.type : 'person');
    head += `      <ttm:agent type="${type}" xml:id="${id}"/>\n`;
  });
  if (title) head += `      <ttm:title>${escapeXML(title)}</ttm:title>\n`;
  head += `      <iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal" leadingSilence="${escapeXML(String(leadingSilence))}">\n        <translations/>\n        <songwriters>\n`;
  if (songwriters.length===0) {
    head += `          <songwriter></songwriter>\n`;
  } else {
    songwriters.forEach(sw=>{
      head += `          <songwriter>${escapeXML(sw)}</songwriter>\n`;
    });
  }
  head += `        </songwriters>\n      </iTunesMetadata>\n    </metadata>\n    <styling>\n      <style xml:id="s1" tts:textAlign="center" tts:fontFamily="Arial" tts:fontSize="100%"/>\n    </styling>\n    <layout>\n      <region xml:id="bottom" tts:displayAlign="after" tts:extent="80% 40%" tts:origin="10% 50%"/>\n    </layout>\n  </head>`;

  // Group cues by consecutive songPart values
  const divs = [];
  let currentDiv = null;
  cues.forEach(cue => {
    const part = cue.songPart || "";
    if (!currentDiv || currentDiv.part !== part) {
      currentDiv = { part: part, cues: [] };
      divs.push(currentDiv);
    }
    currentDiv.cues.push(cue);
  });

  let bodyLines = [];
  divs.forEach(d => {
    if (d.cues.length === 0) return;
    const divStart = d.cues[0].startMs;
    const divEnd = d.cues[d.cues.length - 1].endMs;
    let divAttrs = [];
    divAttrs.push(`begin="${msToTTMLTime(divStart)}"`);
    divAttrs.push(`end="${msToTTMLTime(divEnd)}"`);
    if (d.part) {
      divAttrs.push(`itunes:songPart="${escapeXML(d.part)}"`);
    }
    
    let pLines = [];
    d.cues.forEach((cue, i) => {
      let pAttrs = [];
      pAttrs.push(`begin="${msToTTMLTime(cue.startMs)}"`);
      pAttrs.push(`end="${msToTTMLTime(cue.endMs)}"`);
      if (cue.agent) pAttrs.push(`ttm:agent="${escapeXML(cue.agent)}"`);
      if (cue.isBackground || cue.role === 'x-bg') pAttrs.push(`ttm:role="x-bg"`);
      pAttrs.push(`region="bottom"`);
      pAttrs.push(`style="s1"`);
      let content = '';

      if (karaoke && cue.words && cue.words.length > 0) {
        const wordsToExport = autoBlankWords
          ? cue.words
          : (() => {
              const validWords = cue.words.filter(w => !isGhostWord(w));
              return validWords.length > 0 ? validWords : cue.words;
            })();

        const isCueBg = !!(cue.isBackground || cue.role === 'x-bg');
        const mainWords = isCueBg ? [] : wordsToExport.filter(w => !w.isBackground && w.role !== 'x-bg');
        const bgWords = isCueBg ? wordsToExport : wordsToExport.filter(w => w.isBackground || w.role === 'x-bg');

        function renderWordSpan(w, indent = '        ') {
          const ws = w.startMs !== undefined ? w.startMs : cue.startMs;
          const we = w.endMs !== undefined ? w.endMs : cue.endMs;
          let extra = '';
          if (w.agent && w.agent !== cue.agent) extra += ` ttm:agent="${escapeXML(w.agent)}"`;
          return `${indent}<span begin="${msToTTMLTime(ws)}" end="${msToTTMLTime(we)}"${extra}>${escapeXML(isGhostWord(w) ? '' : w.text)}</span>`;
        }

        function renderBgGroup(words) {
          if (!words || words.length === 0) return '';
          const firstRealIdx = words.findIndex(w => !isGhostWord(w));
          let lastRealIdx = -1;
          for (let k = words.length - 1; k >= 0; k--) {
            if (!isGhostWord(words[k])) { lastRealIdx = k; break; }
          }
          const inner = words.map((w, idx) => {
            let text = isGhostWord(w) ? '' : (w.text || "").trim();
            if (idx === firstRealIdx && !text.startsWith('(')) text = '(' + text;
            if (idx === lastRealIdx && !text.endsWith(')')) text = text + ')';
            const ws = w.startMs !== undefined ? w.startMs : cue.startMs;
            const we = w.endMs !== undefined ? w.endMs : cue.endMs;
            let extra = '';
            if (w.agent && w.agent !== cue.agent) extra += ` ttm:agent="${escapeXML(w.agent)}"`;
            return `          <span begin="${msToTTMLTime(ws)}" end="${msToTTMLTime(we)}"${extra}>${escapeXML(text)}</span>`;
          }).join('\n');
          return `        <span ttm:role="x-bg">\n${inner}\n        </span>`;
        }

        let innerSpans = [];

        if (mainWords.length === 0) {
          const { startBg, endBg } = partitionBgWords(bgWords, mainWords);
          if (startBg.length > 0 && endBg.length > 0) {
            innerSpans.push(renderBgGroup(startBg));
            innerSpans.push(renderBgGroup(endBg));
          } else {
            innerSpans.push(renderBgGroup(bgWords));
          }
        } else if (bgWords.length === 0) {
          mainWords.forEach(w => innerSpans.push(renderWordSpan(w)));
        } else {
          const { startBg, endBg } = partitionBgWords(bgWords, mainWords);

          if (startBg.length > 0) innerSpans.push(renderBgGroup(startBg));
          mainWords.forEach(w => innerSpans.push(renderWordSpan(w)));
          if (endBg.length > 0) innerSpans.push(renderBgGroup(endBg));
        }
        content = '\n' + innerSpans.join('\n') + '\n      ';
      } else {
        content = String(cue.text || '').split('\n').map(escapeXML).join('<br/>');
      }
      pLines.push(`      <p ${pAttrs.join(' ')}>${content}</p>`);
      
      const nextStart = (i < d.cues.length - 1) ? d.cues[i + 1].startMs : null;
      if (autoEmpty && nextStart && cue.endMs < nextStart - 10) {
        pLines.push(`      <p begin="${msToTTMLTime(cue.endMs)}" end="${msToTTMLTime(nextStart)}" region="bottom" style="s1"></p>`);
      }
    });

    bodyLines.push(`    <div ${divAttrs.join(' ')}>\n${pLines.join('\n')}\n    </div>`);
  });

  const body = bodyLines.join('\n');
  const bodyAttr = durationMs ? ` dur="${msToTTMLTime(durationMs)}"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" itunes:timing="${escapeXML(timing)}" xml:lang="${escapeXML(lang)}">\n${head}\n  <body${bodyAttr}>\n${body}\n  </body>\n</tt>`;
}

function stringifySRV1(cues) {
  let xml = `<?xml version="1.0" encoding="utf-8" ?>\n<transcript>\n`;
  for(const cue of cues) {
    const s = Math.max(0, Number(cue.startMs) || 0);
    const d = Math.max(0, (Number(cue.endMs) || 0) - s);
    const text = escapeXML(cue.text).replace(/\n/g, '&#10;');
    xml += `  <text start="${(s/1000).toFixed(3)}" dur="${(d/1000).toFixed(3)}">${text}</text>\n`;
  }
  return xml + `</transcript>`;
}

function stringifySRV2(cues) {
  let xml = `<?xml version="1.0" encoding="utf-8" ?>\n<timedtext format="2">\n  <body>\n`;
  for(const cue of cues) {
    const s = Math.max(0, Math.round(Number(cue.startMs) || 0));
    const d = Math.max(0, Math.round((Number(cue.endMs) || 0) - s));
    const text = escapeXML(cue.text).replace(/\n/g, '&#10;');
    xml += `    <p t="${s}" d="${d}">${text}</p>\n`;
  }
  return xml + `  </body>\n</timedtext>`;
}

function stringifySRV3Karaoke(cues) {
  let xml = `<?xml version="1.0" encoding="utf-8" ?>\n<timedtext format="3">\n  <body>\n`;
  for (const cue of cues) {
     if (cue.words && cue.words.length > 0) {
         for (let i = 0; i < cue.words.length; i++) {
             const w = cue.words[i];
             const startMs = Math.max(0, Math.round(w.startMs !== undefined ? w.startMs : cue.startMs));
             const endMs = Math.round(w.endMs !== undefined ? w.endMs : cue.endMs);
             const durMs = Math.max(0, endMs - startMs);
             let content = escapeXML(w.text).trim();
             
             if (i > 0) {
                 xml += `    <p t="${startMs}" d="${durMs}" append="1"> ${content}</p>\n`;
             } else {
                 xml += `    <p t="${startMs}" d="${durMs}">${content}</p>\n`;
             }
         }
     } else {
         const s = Math.max(0, Math.round(Number(cue.startMs) || 0));
         const durMs = Math.max(0, Math.round((Number(cue.endMs) || 0) - s));
         xml += `    <p t="${s}" d="${durMs}">${escapeXML(cue.text).trim()}</p>\n`;
     }
  }
  xml += `  </body>\n</timedtext>`;
  return xml;
}

function stringifySRV3(cues) {
  let xml = `<?xml version="1.0" encoding="utf-8" ?>\n<timedtext format="3">\n  <body>\n`;
  for(const cue of cues) {
    const s = Math.max(0, Math.round(Number(cue.startMs) || 0));
    const durMs = Math.max(0, Math.round((Number(cue.endMs) || 0) - s));
    let content = '';
    
    if (cue.words && cue.words.length > 0) {
       content = cue.words.map((w, i) => {
           const offset = Math.max(0, Math.round((w.startMs !== undefined ? (w.startMs - s) : 0)));
           const space = i > 0 ? ' ' : '';
           return `${space}<s t="${offset}">${escapeXML((w.text || '').trim())}</s>`;
       }).join('');
    } else {
       content = escapeXML(cue.text);
    }
    
    xml += `    <p t="${s}" d="${durMs}">${content}</p>\n`;
  }
  xml += `  </body>\n</timedtext>`;
  return xml;
}

function stringifyJSON3(cues) {
  const events = cues.map(cue => {
      const s = Math.max(0, Math.round(Number(cue.startMs) || 0));
      const d = Math.max(0, Math.round((Number(cue.endMs) || 0) - s));
      let segs;
      if (cue.words && cue.words.length) {
          segs = cue.words.map((w, i) => {
              let wText = w.text;
              if (i < cue.words.length - 1 && !wText.endsWith(' ')) wText += ' ';
              return { utf8: wText, tOffsetMs: Math.max(0, Math.round((w.startMs || 0) - s)) };
          });
      } else {
          segs = [{ utf8: cue.text, tOffsetMs: 0 }];
      }
      return { tStartMs: s, dDurationMs: d, segs };
  });
  return JSON.stringify({ events }, null, 2);
}

function stringifyTXT(cues, options = {}) {
  let result = '';
  const STANZA_BREAK_THRESHOLD = 2000;
  const includeSongParts = options.includeSongParts !== false;
  let lastSongPart = null;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const text = (cue.text || "").trim();
    const currentPart = (cue.songPart || "").trim();

    if (includeSongParts) {
      if (currentPart && currentPart !== lastSongPart) {
        if (result.length > 0) {
          result = result.trimEnd() + '\n\n';
        }
        result += `[${currentPart}]\n`;
        lastSongPart = currentPart;
      } else if (!currentPart && lastSongPart !== null) {
        lastSongPart = null;
      }
    }

    if (text) {
      result += text + '\n';
    }
    
    if (i < cues.length - 1) {
      const nextCue = cues[i + 1];
      const nextPart = (nextCue.songPart || "").trim();
      if (!includeSongParts || !nextPart || nextPart === currentPart) {
        const currentEnd = cue.endMs;
        const nextStart = nextCue.startMs;
        const gap = nextStart - currentEnd;

        if (gap >= STANZA_BREAK_THRESHOLD) {
          result += '\n';
        }
      }
    }
  }
  return result.trim() + '\n';
}

function buildLrcMetadataHeaders(metadata, durationMs) {
  const out = [];
  if (metadata.title) out.push(`[ti:${sanitizeLrcHeaderVal(metadata.title)}]`);
  if (metadata.artist) out.push(`[ar:${sanitizeLrcHeaderVal(metadata.artist)}]`);
  if (metadata.album) out.push(`[al:${sanitizeLrcHeaderVal(metadata.album)}]`);
  if (metadata.author || metadata.by) out.push(`[by:${sanitizeLrcHeaderVal(metadata.author || metadata.by)}]`);
  if (metadata.lyricist) out.push(`[au:${sanitizeLrcHeaderVal(metadata.lyricist)}]`);
  if (metadata.language) out.push(`[la:${sanitizeLrcHeaderVal(metadata.language)}]`);
  if (metadata.offset) out.push(`[offset:${sanitizeLrcHeaderVal(metadata.offset)}]`);
  if (metadata.copyright) out.push(`[re:${sanitizeLrcHeaderVal(metadata.copyright)}]`);
  if (durationMs) {
    const totalSecs = Math.round(durationMs / 1000);
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    out.push(`[length:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}]`);
  }
  return out;
}

function stringifyLRC(cues, enhanced, durationMs, options = {}) {
  const autoEmpty = options.autoEmptyLines !== false;
  const autoBlankWords = !!options.autoBlankWords;
  const metadata = options.metadata || {};
  let output = buildLrcMetadataHeaders(metadata, durationMs);

  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    let line = `[${msToLrc(c.startMs)}]`;
    if (enhanced && c.words && c.words.length > 0) {
      const validWords = autoBlankWords ? c.words : c.words.filter(w => !isGhostWord(w));
      if (validWords.length > 0) {
        const runs = [];
        let curRun = null;
        for (let w of validWords) {
          const isBg = !!(w.isBackground || w.role === 'x-bg');
          if (!curRun || curRun.isBg !== isBg) {
            curRun = { isBg, words: [] };
            runs.push(curRun);
          }
          curRun.words.push(w);
        }

        const runStrs = runs.map(run => {
          if (run.isBg) {
            const inner = run.words.map(w => {
              if (isGhostWord(w)) return `<${msToLrc(w.startMs)}>`;
              const clean = (w.text || "").replace(/^\(/, '').replace(/\)$/, '');
              return `<${msToLrc(w.startMs)}>${clean}`;
            }).join(' ');
            return `(${inner})`;
          } else {
            return run.words.map(w => isGhostWord(w) ? `<${msToLrc(w.startMs)}>` : `<${msToLrc(w.startMs)}>${w.text}`).join(' ');
          }
        });
        line += " " + runStrs.join(' ');
      } else if (c.text && c.text.trim()) {
        line += " " + c.text;
      }
    } else if (c.text && c.text.trim()) {
      let txt = c.text;
      if (c.isBackground && !txt.startsWith('(')) txt = ensureParentheses(txt);
      line += " " + txt;
    }
    output.push(line);

    // Add a blank line to clear the screen if there's a gap to the next cue or at the end
    const nextStart = (i < cues.length - 1) ? cues[i + 1].startMs : (durationMs || (c.endMs + 1000));
    if (autoEmpty && c.endMs < nextStart - 10) { // Small threshold to avoid redundant clears
      output.push(`[${msToLrc(c.endMs)}]`);
    }
  }
  return output.join('\n');
}

function stringifyLRCMulti(cues, durationMs, options = {}) {
  const autoEmpty = options.autoEmptyLines !== false;
  const metadata = options.metadata || {};
  const output = buildLrcMetadataHeaders(metadata, durationMs);

  const sorted = cues.slice().sort((a, b) => a.startMs - b.startMs);
  const entries = [];

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    let txt = (c.text || '').replace(/\s+/g, ' ').trim();
    if (txt && (c.isBackground || c.role === 'x-bg') && !txt.startsWith('(')) {
      txt = ensureParentheses(txt);
    }
    entries.push({ startMs: c.startMs, text: txt, agent: c.agent || '', songPart: c.songPart || '' });

    if (autoEmpty && txt !== '') {
      const nextCue = i < sorted.length - 1 ? sorted[i + 1] : null;
      const nextStart = nextCue ? nextCue.startMs : (durationMs || (c.endMs + 1000));
      const nextIsBlankAtEnd = nextCue && !(nextCue.text || '').trim() && Math.abs(nextCue.startMs - c.endMs) <= 15;
      if (!nextIsBlankAtEnd && c.endMs < nextStart - 10) {
        entries.push({ startMs: c.endMs, text: '', agent: '', songPart: '' });
      }
    }
  }

  const groupsByText = new Map();
  const orderedGroups = [];

  for (const entry of entries) {
    const key = entry.text === '' ? '' : `${entry.agent}\u0000${entry.songPart}\u0000${entry.text}`;
    let grp = groupsByText.get(key);
    if (!grp) {
      grp = { text: entry.text, times: [] };
      groupsByText.set(key, grp);
      orderedGroups.push(grp);
    }
    grp.times.push(entry.startMs);
  }

  for (const grp of orderedGroups) {
    grp.times.sort((a, b) => a - b);
    const seenTags = new Set();
    const tags = [];
    for (const ms of grp.times) {
      const tag = `[${msToLrc(ms)}]`;
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        tags.push(tag);
      }
    }
    output.push(grp.text ? `${tags.join('')} ${grp.text}` : tags.join(''));
  }

  return output.join('\n');
}

function stringifyLRCTesting(cues, enhanced, durationMs, options = {}) {
  const autoEmpty = options.autoEmptyLines !== false;
  const autoBlankWords = !!options.autoBlankWords;
  const metadata = options.metadata || {};
  let output = buildLrcMetadataHeaders(metadata, durationMs);

  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    let line = `[${msToLrc(c.startMs)}]`;
    const defaultAgent = (c.agent && c.agent.trim()) ? c.agent.trim() : 'v1';

    if (enhanced && c.words && c.words.length > 0) {
      const validWords = autoBlankWords ? c.words : c.words.filter(w => !isGhostWord(w));
      if (validWords.length > 0) {
        const runs = [];
        let curRun = null;
        for (let w of validWords) {
          const isBg = !!(w.isBackground || w.role === 'x-bg' || c.isBackground || c.role === 'x-bg');
          const agent = (w.agent && w.agent.trim()) ? w.agent.trim() : defaultAgent;
          const key = isBg ? 'bg' : agent;
          if (!curRun || curRun.key !== key) {
            curRun = { isBg, agent, key, words: [] };
            runs.push(curRun);
          }
          curRun.words.push(w);
        }

        const runStrs = runs.map(run => {
          if (run.isBg) {
            const inner = run.words.map(w => {
              if (isGhostWord(w)) return `<${msToLrc(w.startMs)}>`;
              const clean = (w.text || "").replace(/^\[?bg(?::|\])\s*/i, '').replace(/^\(/, '').replace(/\)$/, '').replace(/[\[\]]/g, '').trim();
              return `<${msToLrc(w.startMs)}>${clean}`;
            }).filter(Boolean).join(' ');
            const lastWord = run.words[run.words.length - 1];
            const endTag = (lastWord && !isGhostWord(lastWord) && lastWord.endMs && lastWord.endMs > lastWord.startMs) ? ` <${msToLrc(lastWord.endMs)}>` : '';
            return `[bg:${inner}${endTag}]`;
          } else {
            const inner = run.words.map(w => {
              if (isGhostWord(w)) return `<${msToLrc(w.startMs)}>`;
              const clean = (w.text || "").replace(/^\[?(v\d+|ch)(?::|\])\s*/i, '').replace(/[\[\]]/g, '').trim();
              return `<${msToLrc(w.startMs)}>${clean}`;
            }).filter(Boolean).join(' ');
            const lastWord = run.words[run.words.length - 1];
            const endTag = (lastWord && !isGhostWord(lastWord) && lastWord.endMs && lastWord.endMs > lastWord.startMs) ? ` <${msToLrc(lastWord.endMs)}>` : '';
            return `${run.agent}:${inner}${endTag}`;
          }
        });
        line += " " + runStrs.join(' ');
      } else if (c.text && c.text.trim()) {
        const isBg = !!(c.isBackground || c.role === 'x-bg');
        if (isBg) {
          const clean = c.text.replace(/^\(/, '').replace(/\)$/, '').trim();
          line += ` [bg:${clean}]`;
        } else {
          line += ` ${defaultAgent}:${c.text.trim()}`;
        }
      }
    } else if (c.text && c.text.trim()) {
      const isBg = !!(c.isBackground || c.role === 'x-bg');
      if (isBg) {
        const clean = c.text.replace(/^\(/, '').replace(/\)$/, '').trim();
        line += ` [bg:${clean}]`;
      } else {
        line += ` ${defaultAgent}:${c.text.trim()}`;
      }
    }
    output.push(line);

    // Add a blank line to clear the screen if there's a gap to the next cue or at the end
    const nextStart = (i < cues.length - 1) ? cues[i + 1].startMs : (durationMs || (c.endMs + 1000));
    if (autoEmpty && c.endMs < nextStart - 10) {
      output.push(`[${msToLrc(c.endMs)}]`);
    }
  }
  return output.join('\n');
}

function stringifySRT(cues, options = {}) {
  // SRT does not support WebVTT NOTE headers; omit metadata header for spec compliance
  return cues.map((c, i) => {
    const cleanText = String(c.text || '').replace(/-->/g, '->');
    return `${i + 1}\n${msToSrt(c.startMs)} --> ${msToSrt(c.endMs)}\n${cleanText}\n`;
  }).join('\n') + '\n';
}

function stringifyVTT(cues, karaoke, options = {}) {
  const metadata = options.metadata || {};
  const cleanNote = s => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').replace(/-->/g, '->').trim();
  const notes = [];
  if (metadata.title) notes.push(`NOTE Title: ${cleanNote(metadata.title)}`);
  if (metadata.artist) notes.push(`NOTE Artist: ${cleanNote(metadata.artist)}`);
  if (metadata.language) notes.push(`NOTE Language: ${cleanNote(metadata.language)}`);
  if (options.durationMs) notes.push(`NOTE Duration: ${msToVtt(options.durationMs)}`);
  let header = 'WEBVTT\n\n';
  if (notes.length > 0) header += notes.join('\n') + '\n\n';
  return header + cues.map(c => {
    let text = escapeVTTText(c.text || "");
    if (karaoke && c.words && c.words.length > 0) {
       text = c.words.map(w => `<${msToVtt(w.startMs)}>${escapeVTTText(w.text || '')}`).join(' ');
    }
    if (c.isBackground) text = `(${text})`;
    return `${msToVtt(c.startMs)} --> ${msToVtt(c.endMs)}\n${text}\n`;
  }).join('\n') + '\n';
}

function stringifyASS(cues, karaoke, durationMs, options = {}) {
  const metadata = options.metadata || {};
  const cleanHeaderVal = s => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim();
  const escapeAssText = s => String(s == null ? '' : s)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\{/g, '｛')
    .replace(/\}/g, '｝')
    .replace(/\n/g, '\\N');

  const lines = [
    '[Script Info]',
    '; Generated by LyricsEditor',
    `Title: ${cleanHeaderVal(metadata.title) || 'Lyrics'}`
  ];
  if (metadata.artist) lines.push(`; Artist: ${cleanHeaderVal(metadata.artist)}`);
  if (metadata.album) lines.push(`; Album: ${cleanHeaderVal(metadata.album)}`);
  if (metadata.language) lines.push(`; Language: ${cleanHeaderVal(metadata.language)}`);
  if (metadata.lyricist) lines.push(`; Lyricist: ${cleanHeaderVal(metadata.lyricist)}`);
  if (metadata.author || metadata.by) lines.push(`Original Script: ${cleanHeaderVal(metadata.author || metadata.by)}`);
  lines.push(
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    'PlayResX: 1920',
    'PlayResY: 1080',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,64,&H00FFFFFF,&H78FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2.5,1.2,2,60,60,54,1',
    'Style: BG,Arial,46,&H00F5E6FF,&H88D8C8E8,&H00000000,&H80000000,0,-1,0,0,100,100,0,0,1,2,1,2,60,60,36,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  );

  function buildKaraokeRun(words, baseStartMs, wrapParens) {
    const baseCs = Math.round(baseStartMs / 10);
    let cursorCs = 0;
    let out = '';

    words.forEach((w, idx) => {
      const wStartCs = Math.max(cursorCs, Math.round(w.startMs / 10) - baseCs);
      const wEndCs = Math.max(wStartCs + 1, Math.round(w.endMs / 10) - baseCs);
      if (wStartCs > cursorCs) {
        out += `{\\k${wStartCs - cursorCs}}`;
      }
      const durCs = wEndCs - wStartCs;
      let tok = (w.text || '').trim();
      if (wrapParens) {
        tok = tok.replace(/^\(/, '').replace(/\)$/, '');
        if (idx === 0) tok = '(' + tok;
        if (idx === words.length - 1) tok = tok + ')';
      }
      const suffix = idx < words.length - 1 ? ' ' : '';
      out += `{\\kf${durCs}}${escapeAssText(tok)}${suffix}`;
      cursorCs = wEndCs;
    });
    return out;
  }

  // Split a BG group into contiguous phrases if there are large gaps (> 15ms) so each BG phrase only displays during its own active window
  function splitBgPhrases(bgWords) {
    if (!bgWords || !bgWords.length) return [];
    const sorted = bgWords.slice().sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    const groups = [[sorted[0]]];
    let curEnd = sorted[0].endMs;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].startMs - curEnd > 15) {
        groups.push([sorted[i]]);
        curEnd = sorted[i].endMs;
      } else {
        groups[groups.length - 1].push(sorted[i]);
        if (sorted[i].endMs > curEnd) curEnd = sorted[i].endMs;
      }
    }
    return groups;
  }

  const sanitizeCol = s => String(s == null ? '' : s).replace(/[,;\r\n]+/g, ' ').trim();

  for (const c of cues) {
    const isCueBg = !!(c.isBackground || c.role === 'x-bg');
    const actor = sanitizeCol(c.agent || '');
    const effect = sanitizeCol(c.songPart || '');
    const validWords = (c.words || []).filter(w => {
      const t = (w.text || '').trim();
      return t.length > 0 && t !== '\\' && t !== '[Empty]';
    });

    if (!karaoke || validWords.length === 0) {
      let txt = (c.text || '').trim();
      if (!txt && validWords.length === 0) continue;
      if (isCueBg && txt && !txt.startsWith('(')) txt = ensureParentheses(txt);
      const style = isCueBg ? 'BG' : 'Default';
      lines.push(`Dialogue: 0,${msToAss(c.startMs)},${msToAss(c.endMs)},${style},${actor},0,0,0,${effect},${escapeAssText(txt)}`);
      continue;
    }

    if (isCueBg) {
      const sortedBg = validWords.slice().sort((a, b) => a.startMs - b.startMs);
      const sMs = Math.min(c.startMs, sortedBg[0].startMs);
      const eMs = Math.max(c.endMs, maxOf(sortedBg.map(w => w.endMs), c.endMs));
      lines.push(`Dialogue: 0,${msToAss(sMs)},${msToAss(eMs)},BG,${actor},0,0,0,${effect},${buildKaraokeRun(sortedBg, sMs, true)}`);
      continue;
    }

    const mainWords = validWords.filter(w => !w.isBackground && w.role !== 'x-bg').sort((a, b) => a.startMs - b.startMs);
    const bgWords = validWords.filter(w => w.isBackground || w.role === 'x-bg');

    if (bgWords.length === 0) {
      const sMs = Math.min(c.startMs, mainWords[0].startMs);
      const eMs = Math.max(c.endMs, maxOf(mainWords.map(w => w.endMs), c.endMs));
      lines.push(`Dialogue: 0,${msToAss(sMs)},${msToAss(eMs)},Default,${actor},0,0,0,${effect},${buildKaraokeRun(mainWords, sMs, false)}`);
      continue;
    }

    if (mainWords.length === 0) {
      const { startBg, endBg } = partitionBgWords(bgWords, []);
      const groups = (startBg.length && endBg.length) ? [startBg, endBg] : [bgWords];
      for (const grp of groups) {
        const sortedG = grp.slice().sort((a, b) => a.startMs - b.startMs);
        const sMs = sortedG[0].startMs;
        const eMs = maxOf(sortedG.map(w => w.endMs), sMs);
        lines.push(`Dialogue: 0,${msToAss(sMs)},${msToAss(eMs)},BG,${actor},0,0,0,${effect},${buildKaraokeRun(sortedG, sMs, true)}`);
      }
      continue;
    }

    // Mixed Main + Background Vocal line: emit Main on Layer 0 (Default) and BG phrases on Layer 1 (BG)
    const mStart = mainWords[0].startMs;
    const mEnd = maxOf(mainWords.map(w => w.endMs), mStart);
    lines.push(`Dialogue: 0,${msToAss(mStart)},${msToAss(mEnd)},Default,${actor},0,0,0,${effect},${buildKaraokeRun(mainWords, mStart, false)}`);

    const { startBg, endBg } = partitionBgWords(bgWords, mainWords);
    for (const phrase of splitBgPhrases(startBg)) {
      const pS = phrase[0].startMs, pE = maxOf(phrase.map(w => w.endMs), pS);
      lines.push(`Dialogue: 1,${msToAss(pS)},${msToAss(pE)},BG,${actor},0,0,0,x-bg-start,${buildKaraokeRun(phrase, pS, true)}`);
    }
    for (const phrase of splitBgPhrases(endBg)) {
      const pS = phrase[0].startMs, pE = maxOf(phrase.map(w => w.endMs), pS);
      lines.push(`Dialogue: 1,${msToAss(pS)},${msToAss(pE)},BG,${actor},0,0,0,x-bg-end,${buildKaraokeRun(phrase, pS, true)}`);
    }
  }

  return lines.join('\n') + '\n';
}

function isGhostWord(w) {
  const t = (w && w.text != null ? String(w.text) : "").trim();
  return !t || t === "\\" || t === "[Empty]";
}

function fillExportBlankWords(cues) {
  const GAP_THRESHOLD = 10;
  cues.forEach(c => {
    if (!Array.isArray(c.words) || c.words.length === 0) return;

    const lineStart = c.startMs;
    const lineEnd = c.endMs;
    const pIsBg = !!(c.isBackground || c.role === 'x-bg');
    const pAgent = c.agent || null;

    function fillChannel(chWords, isBg, fillEdges) {
      if (chWords.length === 0) return [];
      const sorted = chWords.slice().sort((a, b) => a.startMs - b.startMs);
      const out = [];

      if (fillEdges && sorted[0].startMs > lineStart + GAP_THRESHOLD) {
        out.push({
          text: "",
          startMs: lineStart,
          endMs: sorted[0].startMs,
          isBackground: isBg,
          role: isBg ? 'x-bg' : null,
          agent: pAgent
        });
      }

      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i];
        out.push(cur);
        if (i < sorted.length - 1) {
          const curEnd = (cur.endMs !== undefined && cur.endMs !== null) ? cur.endMs : cur.startMs;
          const nextStart = sorted[i + 1].startMs;
          if (nextStart - curEnd > GAP_THRESHOLD) {
            out.push({
              text: "",
              startMs: curEnd,
              endMs: nextStart,
              isBackground: isBg,
              role: isBg ? 'x-bg' : null,
              agent: cur.agent || pAgent
            });
          }
        }
      }

      const lastW = out[out.length - 1];
      const lastEnd = (lastW.endMs !== undefined && lastW.endMs !== null) ? lastW.endMs : lastW.startMs;
      if (fillEdges && lastEnd < lineEnd - GAP_THRESHOLD) {
        out.push({
          text: "",
          startMs: lastEnd,
          endMs: lineEnd,
          isBackground: isBg,
          role: isBg ? 'x-bg' : null,
          agent: pAgent
        });
      }

      return out;
    }

    if (pIsBg) {
      c.words = fillChannel(c.words, true, true);
    } else {
      const mainWords = c.words.filter(w => !w.isBackground && w.role !== 'x-bg');
      const bgWords = c.words.filter(w => w.isBackground || w.role === 'x-bg');
      if (bgWords.length === 0) {
        c.words = fillChannel(mainWords, false, true);
      } else if (mainWords.length === 0) {
        c.words = fillChannel(bgWords, true, true);
      } else {
        const filledMain = fillChannel(mainWords, false, true);
        const filledBg = fillChannel(bgWords, true, false);
        c.words = [...filledMain, ...filledBg].sort((a, b) => a.startMs - b.startMs);
      }
    }
  });
}

// ── Exporters ──
function exportAs(cues, format, durationMs, options = {}) {
  // Deep copy all cues
  const exportCues = JSON.parse(JSON.stringify(cues));
  const autoBlankWords = !!options.autoBlankWords;

  // Clean text: preserve newlines for subtitle formats that support multi-line cues
  const preserveNewlines = new Set(['srt', 'vtt', 'vtt_karaoke', 'ttml', 'ttml_karaoke', 'apple_ttml', 'apple_ttml_karaoke', 'ttml_apple', 'ttml_apple_karaoke', 'ass', 'ass_karaoke', 'srv1', 'srv2', 'srv3', 'srv3_karaoke']).has(format);
  exportCues.forEach(c => {
    const rawText = String(c.text || '');
    c.text = preserveNewlines
      ? rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').trim()
      : rawText.replace(/\s+/g, ' ').trim();
    if (c.words) {
      c.words.forEach(w => {
        w.text = isGhostWord(w) ? "" : (w.text || "").trim();
      });
      if (!autoBlankWords) {
        c.words = c.words.filter(w => !isGhostWord(w));
      }
    }
  });

  if (autoBlankWords) {
    fillExportBlankWords(exportCues);
  }

  const metadata = options.metadata || {};

  switch(format) {
    case 'lrc': return stringifyLRC(exportCues, false, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'lrc_multi': return stringifyLRCMulti(exportCues, durationMs, {autoEmptyLines: options.autoEmptyLines, metadata});
    case 'lrc_enhanced': return stringifyLRC(exportCues, true, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'lrc_enhanced_testing': return stringifyLRCTesting(exportCues, true, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'srt': return stringifySRT(exportCues, {metadata});
    case 'vtt': return stringifyVTT(exportCues, false, {metadata, durationMs});
    case 'vtt_karaoke': return stringifyVTT(exportCues, true, {metadata, durationMs});
    case 'ass': return stringifyASS(exportCues, false, durationMs, {metadata});
    case 'ass_karaoke': return stringifyASS(exportCues, true, durationMs, {metadata});
    case 'ttml': return stringifyTTML(exportCues, false, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'ttml_karaoke': return stringifyTTML(exportCues, true, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'apple_ttml': return stringifyAppleTTML(exportCues, false, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'apple_ttml_karaoke': return stringifyAppleTTML(exportCues, true, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'applejson': return stringifyAppleJSON(exportCues, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'ttml_apple': return stringifyAppleTTML(exportCues, false, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'ttml_apple_karaoke': return stringifyAppleTTML(exportCues, true, durationMs, {autoEmptyLines: options.autoEmptyLines, autoBlankWords, metadata});
    case 'srv1': return stringifySRV1(exportCues);
    case 'srv2': return stringifySRV2(exportCues);
    case 'srv3': return stringifySRV3(exportCues);
    case 'srv3_karaoke': return stringifySRV3Karaoke(exportCues);
    case 'audacity_karaoke': return stringifyAudacity(exportCues, true);
    case 'json': return JSON.stringify({ 
      metadata: { title: metadata.title, artist: metadata.artist, album: metadata.album, language: metadata.language, duration_ms: durationMs, ...metadata },
      cues: exportCues.map(c => ({
        ...(c.id !== undefined ? { id: c.id } : {}),
        startMs: c.startMs,
        endMs: c.endMs,
        text: c.text,
        words: c.words ? c.words.map(w => ({
          ...(w.id !== undefined ? { id: w.id } : {}),
          text: w.text,
          startMs: w.startMs,
          endMs: w.endMs,
          ...(w.score !== undefined ? { score: w.score } : {}),
          ...(w.confidence !== undefined ? { confidence: w.confidence } : (w.score !== undefined ? { confidence: w.score } : {})),
          isBackground: !!(w.isBackground || w.role === 'x-bg'),
          role: w.role || null,
          agent: w.agent || null,
          ...(w.bgPos ? { bgPos: w.bgPos } : {}),
          ...(w.part ? { part: true } : {})
        })) : null,
        isBackground: !!(c.isBackground || c.role === 'x-bg'),
        role: c.role || null,
        agent: c.agent || null,
        songPart: c.songPart || null,
        ...(c.key ? { key: c.key } : {}),
        ...(c.oppositeTurn ? { oppositeTurn: true } : {})
      }))
    }, null, 2);
    case 'json3': return stringifyJSON3(exportCues);
    case 'lyricsfile': return stringifyLyricsFile(exportCues, durationMs, {metadata, autoBlankWords});
    case 'lyricsfile_yaml': return stringifyLyricsFile(exportCues, durationMs, {metadata, autoBlankWords});
    case 'yaml': return stringifyLyricsFile(exportCues, durationMs, {metadata, autoBlankWords});
    case 'txt_parts': return stringifyTXT(exportCues, { ...options, metadata, includeSongParts: true });
    case 'txt_plain': return stringifyTXT(exportCues, { ...options, metadata, includeSongParts: false });
    case 'txt': return stringifyTXT(exportCues, { ...options, metadata, includeSongParts: options.includeSongParts !== undefined ? options.includeSongParts : false });
    case 'audacity': return stringifyAudacity(exportCues, false);
    default: return '';
  }
}

function stringifyLyricsFile(cues, durationMs, options = {}) {
  const metadata = options.metadata || {};
  const autoBlankWords = !!options.autoBlankWords;
  let yaml = `version: "1.0"\nmetadata:\n`;
  yaml += `  title: "${escapeYAML(metadata.title || "")}"\n`;
  yaml += `  artist: "${escapeYAML(metadata.artist || "")}"\n`;
  yaml += `  album: "${escapeYAML(metadata.album || "")}"\n`;
  yaml += `  language: "${escapeYAML(metadata.language || "en")}"\n`;
  yaml += `  duration_ms: ${Math.round(Number(durationMs) || 0)}\n`;
  if (metadata.by) yaml += `  by: "${escapeYAML(metadata.by)}"\n`;
  yaml += `lines:\n`;
  cues.forEach(c => {
    const cleanText = String(c.text || '').replace(/\s+/g, ' ').trim();
    yaml += `  - text: "${escapeYAML(cleanText)}"\n`;
    yaml += `    words:\n`;
    if (c.words && c.words.length) {
      const validWords = autoBlankWords ? c.words : c.words.filter(w => !isGhostWord(w));
      if (validWords.length > 0) {
        validWords.forEach((w, i) => {
          let txt = isGhostWord(w) ? "" : String(w.text || '');
          if (txt && i < validWords.length - 1 && !txt.endsWith(' ')) txt += ' ';
          yaml += `      - text: "${escapeYAML(txt)}"\n`;
          yaml += `        start_ms: ${Math.round(Number(w.startMs) || 0)}\n`;
          if (w.endMs !== undefined && w.endMs !== null && w.endMs > w.startMs) {
            yaml += `        end_ms: ${Math.round(Number(w.endMs) || 0)}\n`;
          }
          const conf = (w.confidence !== undefined && w.confidence !== null) ? w.confidence : w.score;
          if (conf !== undefined && conf !== null && Number.isFinite(Number(conf))) {
            yaml += `        confidence: ${Number(conf)}\n`;
          }
          if (w.isBackground || w.role === 'x-bg') yaml += `        isBackground: true\n`;
          if (w.agent) yaml += `        agent: "${escapeYAML(w.agent)}"\n`;
        });
      } else {
        yaml += `      []\n`;
      }
    } else {
      yaml += `      []\n`;
    }
    yaml += `    start_ms: ${Math.round(Number(c.startMs) || 0)}\n`;
    yaml += `    end_ms: ${Math.round(Number(c.endMs) || 0)}\n`;
    if (c.isBackground || c.role === 'x-bg') yaml += `    isBackground: true\n`;
    if (c.agent) yaml += `    agent: "${escapeYAML(c.agent)}"\n`;
    if (c.songPart) yaml += `    songPart: "${escapeYAML(c.songPart)}"\n`;
  });
  yaml += `plain: |-\n`;
  cues.forEach(c => {
    const cleanText = String(c.text || '').replace(/\s+/g, ' ').trim();
    yaml += `    ${cleanText}\n`;
  });
  return yaml;
}

function stringifyAudacity(cues, karaoke) {
    let lines = [];
    const cleanLabel = s => String(s || "").replace(/[\t\r\n]+/g, ' ');
    cues.forEach(c => {
        if (karaoke && c.words && c.words.length > 0) {
            c.words.forEach(w => {
                const s = (Math.max(0, Number(w.startMs) || 0) / 1000).toFixed(6);
                const e = (Math.max(0, Number(w.endMs) || 0) / 1000).toFixed(6);
                lines.push(`${s}\t${e}\t${cleanLabel(w.text)}`);
            });
        } else {
            const s = (Math.max(0, Number(c.startMs) || 0) / 1000).toFixed(6);
            const e = (Math.max(0, Number(c.endMs) || 0) / 1000).toFixed(6);
            lines.push(`${s}\t${e}\t${cleanLabel(c.text)}`);
        }
    });
    return lines.join('\n') + '\n';
}

function parseAudacity(content) {
    const lines = String(content == null ? '' : content).replace(/^\uFEFF/, '').trim().replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const cues = [];
    lines.forEach(l => {
        const parts = l.split('\t');
        if (parts.length < 2) return;
        const s = parseFloat(parts[0]);
        const e = parseFloat(parts[1]);
        if (!Number.isFinite(s) || !Number.isFinite(e)) return;
        const text = parts.slice(2).join('\t').trim();
        cues.push({ id: cues.length + 1, startMs: Math.max(0, Math.round(s * 1000)), endMs: Math.max(0, Math.round(e * 1000)), text, words: null });
    });
    return cues;
}

function downloadFile(content, filename) {
  const b = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const u = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = u;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

function isAppleJSONContent(str) {
  if (!str) return false;
  try {
    const p = typeof str === 'string' ? JSON.parse(str.replace(/^\uFEFF/, '')) : str;
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      if ((p.type === 'Syllable' || p.type === 'Line') && (Array.isArray(p.content) || typeof p.ttmlContent === 'string' || (p.metadata && typeof p.metadata === 'object'))) return true;
      if (p.ttmlContent && typeof p.ttmlContent === 'string' && p.ttmlContent.includes('<tt')) return true;
      if (Array.isArray(p.content)) {
        if (p.content.length === 0) return !!(p.metadata && (p.metadata.songwriters || p.metadata.audioRole));
        const first = p.content[0];
        if (first && first.timestamp !== undefined && (first.structure !== undefined || first.sectionBegin !== undefined || first.backgroundText !== undefined || first.oppositeTurn !== undefined || first.key !== undefined)) {
          return true;
        }
        if (first && Array.isArray(first.text) && first.text.length > 0 && first.text[0] && first.text[0].timestamp !== undefined) {
          return true;
        }
      }
    }
  } catch(e) {}
  return false;
}

function msToAppleTTMLTime(ms) {
  const safe = Number(ms);
  ms = Math.max(0, Math.round(Number.isFinite(safe) ? safe : 0));
  if (ms < 60000) {
    return (ms / 1000).toFixed(3);
  }
  const m = Math.floor(ms / 60000);
  const s = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  if (m < 60) {
    return `${m}:${s}`;
  }
  const h = Math.floor(m / 60);
  const remM = String(m % 60).padStart(2, '0');
  return `${h}:${remM}:${s}`;
}

function parseAppleJSON(content) {
  let data;
  try {
    data = typeof content === 'string' ? JSON.parse(content.replace(/^\uFEFF/, '')) : content;
  } catch(e) {
    return [];
  }
  if (!data) return [];

  // Fallback to embedded ttmlContent or elrc/lrc if content array is missing or empty
  if (!Array.isArray(data.content) || data.content.length === 0) {
    if (data.ttmlContent) return parseTTML(data.ttmlContent);
    if (data.elrc) return parseLRC(data.elrc);
    if (data.lrc) return parseLRC(data.lrc);
  }

  const cues = [];
  const linesList = Array.isArray(data.content) ? data.content : [];
  let wid = 1;

  linesList.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const itemTs = Number(item.timestamp);
    const itemEnd = Number(item.endtime);
    const itemDur = Number(item.duration);
    const startMs = Math.round(Number.isFinite(itemTs) ? itemTs : 0);
    const endMs = Math.round(Number.isFinite(itemEnd) ? itemEnd : (Number.isFinite(itemTs) && Number.isFinite(itemDur) ? itemTs + itemDur : startMs + 2000));
    const songPart = item.structure || null;
    const agent = item.agent || 'v1';
    const oppositeTurn = !!item.oppositeTurn;

    const words = [];
    const hasMainText = Array.isArray(item.text) && item.text.length > 0;
    const hasBgText = Array.isArray(item.backgroundText) && item.backgroundText.length > 0;
    const isBgLine = !!item.background && !hasMainText;
    const forceBgMain = !!item.background && hasMainText && !hasBgText;

    if (hasMainText) {
      item.text.forEach(w => {
        if (!w || typeof w !== 'object') return;
        const wt = Number(w.timestamp), we = Number(w.endtime), wd = Number(w.duration);
        const wStart = Math.round(Number.isFinite(wt) ? wt : startMs);
        const wEnd = Math.round(Number.isFinite(we) ? we : (Number.isFinite(wd) ? wStart + wd : endMs));
        words.push({
          id: wid++,
          text: (w.text || "").trim(),
          startMs: wStart,
          endMs: wEnd,
          isBackground: forceBgMain,
          role: forceBgMain ? 'x-bg' : null,
          agent: agent,
          part: !!w.part
        });
      });
    }

    if (hasBgText) {
      item.backgroundText.forEach(w => {
        if (!w || typeof w !== 'object') return;
        const wt = Number(w.timestamp), we = Number(w.endtime), wd = Number(w.duration);
        const wStart = Math.round(Number.isFinite(wt) ? wt : startMs);
        const wEnd = Math.round(Number.isFinite(we) ? we : (Number.isFinite(wd) ? wStart + wd : endMs));
        words.push({
          id: wid++,
          text: (w.text || "").trim(),
          startMs: wStart,
          endMs: wEnd,
          isBackground: true,
          role: 'x-bg',
          agent: agent,
          part: !!w.part
        });
      });
    }

    let text = '';
    if (words.length > 0) {
      const mainWords = words.filter(w => !w.isBackground);
      const bgWords = words.filter(w => w.isBackground);

      function wordsToText(wList) {
        let str = '';
        for (let i = 0; i < wList.length; i++) {
          str += wList[i].text;
          if (!wList[i].part && i < wList.length - 1) {
            str += ' ';
          }
        }
        return str.trim();
      }

      const mainText = wordsToText(mainWords);
      const bgText = wordsToText(bgWords);

      if (mainText && bgText) {
        text = `${mainText} (${bgText.replace(/^\(/, '').replace(/\)$/, '')})`;
      } else if (bgText) {
        text = ensureParentheses(bgText);
      } else {
        text = mainText;
      }
    } else if (typeof item.text === 'string') {
      text = item.text.trim();
      if (isBgLine) text = ensureParentheses(text);
    }

    cues.push({
      id: index + 1,
      startMs,
      endMs,
      text,
      words: words.length > 0 ? words : null,
      isBackground: isBgLine || forceBgMain,
      role: (isBgLine || forceBgMain) ? 'x-bg' : null,
      agent: agent,
      songPart: songPart,
      oppositeTurn: oppositeTurn,
      key: item.key || `L${index + 1}`
    });
  });

  return cues;
}

function stringifyAppleJSON(cues, durationMs, options = {}) {
  const metadata = options.metadata || {};
  const autoBlankWords = !!options.autoBlankWords;
  let songwriters = metadata.songwriters || metadata.appleSongwriters || [];
  if (typeof songwriters === 'string') {
    songwriters = songwriters.split('\n').map(s=>s.trim()).filter(Boolean);
  }
  if (!Array.isArray(songwriters)) songwriters = [];
  
  let agents = (Array.isArray(metadata.agents) && metadata.agents.length) ? metadata.agents.map((a, idx) => ({
    id: (a && a.id) ? a.id : `v${idx + 1}`,
    type: (a && a.type) ? a.type : 'person'
  })) : [{ id: 'v1', type: 'person' }];

  const totalDur = Math.round(Number(durationMs) || (cues.length ? cues[cues.length - 1].endMs : 0));
  const hasWords = cues.some(c => c.words && c.words.length > 0);
  const rawLead = Number(metadata.leadingSilence);
  const safeLead = (Number.isFinite(rawLead) && rawLead >= 0) ? rawLead : 0;
  const rawOffset = metadata.lyricOffset !== undefined ? Number(metadata.lyricOffset) : (metadata.offset ? Number(metadata.offset) / 1000 : 0);
  const safeOffset = Number.isFinite(rawOffset) ? rawOffset : 0;

  const metaObj = {
    songwriters: songwriters,
    language: metadata.language || metadata.xmlLang || "en",
    leadingSilence: safeLead,
    lyricOffset: safeOffset,
    audioRole: metadata.audioRole || "spatial",
    duration: totalDur,
    agents: agents,
    translations: Array.isArray(metadata.translations) ? metadata.translations : [],
    transliterations: Array.isArray(metadata.transliterations) ? metadata.transliterations : []
  };

  const sections = [];
  let curSec = null;
  cues.forEach(c => {
    const part = c.songPart || "";
    if (!curSec || curSec.part !== part) {
      curSec = { part, cues: [] };
      sections.push(curSec);
    }
    curSec.cues.push(c);
  });

  const cueSectionMap = new Map();
  sections.forEach(sec => {
    if (sec.cues.length === 0) return;
    const sectionBegin = sec.cues[0].startMs;
    const sectionEnd = sec.cues[sec.cues.length - 1].endMs;
    sec.cues.forEach(c => {
      cueSectionMap.set(c, { sectionBegin, sectionEnd, part: sec.part });
    });
  });

  const content = cues.map((c, idx) => {
    const secInfo = cueSectionMap.get(c) || { sectionBegin: c.startMs, sectionEnd: c.endMs, part: c.songPart || "" };
    const lineAgent = c.agent || (agents[0] && agents[0].id) || 'v1';
    const isCueBg = !!(c.isBackground || c.role === 'x-bg');

    let mainWords = [];
    let bgWords = [];

    if (c.words && c.words.length > 0) {
      const wordsToExport = autoBlankWords
        ? c.words
        : (() => {
            const validWords = c.words.filter(w => !isGhostWord(w));
            return validWords.length > 0 ? validWords : c.words;
          })();

      if (isCueBg) {
        bgWords = wordsToExport;
      } else {
        mainWords = wordsToExport.filter(w => !w.isBackground && w.role !== 'x-bg');
        bgWords = wordsToExport.filter(w => w.isBackground || w.role === 'x-bg');
      }
    } else if (c.text && c.text.trim()) {
      if (isCueBg) {
        bgWords = [{
          text: c.text.trim().replace(/^\(/, '').replace(/\)$/, ''),
          startMs: c.startMs,
          endMs: c.endMs,
          part: false
        }];
      } else {
        mainWords = [{
          text: c.text.trim(),
          startMs: c.startMs,
          endMs: c.endMs,
          part: false
        }];
      }
    }

    function mapWordList(wList, refLineText) {
      let cursor = 0;
      return wList.map((w, wIdx) => {
        let clean = (w.text || "").trim().replace(/^\(/, '').replace(/\)$/, '');
        const ws = w.startMs !== undefined ? Math.round(w.startMs) : c.startMs;
        const we = w.endMs !== undefined ? Math.round(w.endMs) : c.endMs;
        const dur = Math.max(0, we - ws);
        
        let isPart = false;
        if (w.part !== undefined) {
          isPart = !!w.part;
        } else if (clean && refLineText && wIdx < wList.length - 1) {
          const foundIdx = refLineText.indexOf(clean, cursor);
          if (foundIdx !== -1) {
            const afterIdx = foundIdx + clean.length;
            if (afterIdx < refLineText.length && refLineText[afterIdx] !== ' ' && refLineText[afterIdx] !== '\t') {
              isPart = true;
            }
            cursor = afterIdx;
          }
        }

        return {
          text: clean,
          timestamp: ws,
          endtime: we,
          duration: dur,
          part: isPart
        };
      });
    }

    const textArr = mapWordList(mainWords, c.text);
    const bgTextArr = mapWordList(bgWords, c.text);
    const hasBg = bgTextArr.length > 0 || isCueBg;

    return {
      timestamp: c.startMs,
      endtime: c.endMs,
      duration: Math.max(0, c.endMs - c.startMs),
      structure: c.songPart || secInfo.part || "Verse",
      text: textArr,
      background: hasBg,
      backgroundText: bgTextArr,
      oppositeTurn: !!c.oppositeTurn,
      agent: lineAgent,
      key: c.key || `L${idx + 1}`,
      sectionBegin: secInfo.sectionBegin,
      sectionEnd: secInfo.sectionEnd
    };
  });

  // Generate LRC
  const lrcLines = [];
  if (metadata.by) lrcLines.push(`[by:${metadata.by}]`);
  cues.forEach(c => {
    lrcLines.push(`[${msToLrc(c.startMs)}]${c.text}`);
  });
  const lrcStr = lrcLines.join('\n');

  // Helper for word span strings in eLRC
  function renderELRCWords(words) {
    let str = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      str += `<${msToLrc(w.timestamp)}>${w.text}`;
      if (!w.part && i < words.length - 1) {
        str += ' ';
      }
    }
    const lastW = words[words.length - 1];
    if (lastW && lastW.text !== '' && lastW.endtime) {
      str += `<${msToLrc(lastW.endtime)}>`;
    }
    return str;
  }

  // Generate eLRC & eLRC Multi Person
  const elrcLines = [];
  const elrcMultiLines = [];
  if (metadata.by) {
    const cleanBy = sanitizeLrcHeaderVal(metadata.by);
    elrcLines.push(`[by:${cleanBy}]`);
    elrcMultiLines.push(`[by:${cleanBy}]`);
  }

  content.forEach(item => {
    const hasMain = item.text.length > 0;
    const hasBg = item.backgroundText.length > 0;

    if (hasMain) {
      const wordStr = renderELRCWords(item.text);
      elrcLines.push(`[${msToLrc(item.timestamp)}]${wordStr}`);
      elrcMultiLines.push(`[${msToLrc(item.timestamp)}]${item.agent}: ${wordStr}`);
    }
    if (hasBg) {
      const bgWordStr = renderELRCWords(item.backgroundText);
      const bgTs = item.backgroundText[0].timestamp !== undefined ? item.backgroundText[0].timestamp : item.timestamp;
      elrcLines.push(`[${msToLrc(bgTs)}][bg: ${bgWordStr}]`);
      elrcMultiLines.push(`[${msToLrc(bgTs)}][bg: ${bgWordStr}]`);
    }
    if (!hasMain && !hasBg) {
      elrcLines.push(`[${msToLrc(item.timestamp)}]`);
      elrcMultiLines.push(`[${msToLrc(item.timestamp)}]${item.agent}: `);
    }
  });

  const elrcStr = elrcLines.join('\n');
  const elrcMultiStr = elrcMultiLines.join('\n');

  // Generate Plain lyrics with song parts
  const plainSections = [];
  sections.forEach(sec => {
    const sLines = sec.cues.map(c => c.text).filter(Boolean);
    if (sLines.length > 0) {
      const head = sec.part ? `[${sec.part}]\n` : '';
      plainSections.push(head + sLines.join('\n'));
    }
  });
  const plainStr = plainSections.join('\n\n');

  // O(1) lookup map from cue reference to content item
  const cueToItem = new Map();
  cues.forEach((cue, idx) => { cueToItem.set(cue, content[idx]); });

  // Generate Apple TTML
  let ttml = `<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="${hasWords ? 'Word' : 'Line'}" xml:lang="${escapeXML(metaObj.language)}"><head><metadata>`;
  agents.forEach(a => {
    ttml += `<ttm:agent type="${escapeXML(a.type || 'person')}" xml:id="${escapeXML(a.id || 'v1')}"/>`;
  });
  ttml += `<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal" leadingSilence="${metaObj.leadingSilence.toFixed(3)}"><translations/><songwriters>`;
  songwriters.forEach(sw => {
    ttml += `<songwriter>${escapeXML(sw)}</songwriter>`;
  });
  ttml += `</songwriters><audio lyricOffset="${metaObj.lyricOffset.toFixed(3)}" role="${escapeXML(metaObj.audioRole)}"/></iTunesMetadata></metadata></head><body dur="${msToAppleTTMLTime(totalDur)}">`;

  sections.forEach(sec => {
    if (sec.cues.length === 0) return;
    const secBegin = sec.cues[0].startMs;
    const secEnd = sec.cues[sec.cues.length - 1].endMs;
    const partAttr = sec.part ? ` itunes:songPart="${escapeXML(sec.part)}"` : '';
    ttml += `<div begin="${msToAppleTTMLTime(secBegin)}" end="${msToAppleTTMLTime(secEnd)}"${partAttr}>`;

    sec.cues.forEach(cue => {
      const item = cueToItem.get(cue);
      const keyAttr = ` itunes:key="${escapeXML(item.key)}"`;
      const agentAttr = ` ttm:agent="${escapeXML(item.agent)}"`;
      ttml += `<p begin="${msToAppleTTMLTime(cue.startMs)}" end="${msToAppleTTMLTime(cue.endMs)}"${keyAttr}${agentAttr}>`;

      if (item.text.length > 0) {
        item.text.forEach((w, wIdx) => {
          ttml += `<span begin="${msToAppleTTMLTime(w.timestamp)}" end="${msToAppleTTMLTime(w.endtime)}">${escapeXML(w.text)}</span>`;
          if (!w.part && wIdx < item.text.length - 1) {
            ttml += ' ';
          }
        });
      }

      if (item.backgroundText.length > 0) {
        if (item.text.length > 0) ttml += ' ';
        ttml += `<span ttm:role="x-bg">`;
        const firstRealIdx = item.backgroundText.findIndex(bw => bw.text !== '');
        let lastRealIdx = -1;
        for (let k = item.backgroundText.length - 1; k >= 0; k--) {
          if (item.backgroundText[k].text !== '') { lastRealIdx = k; break; }
        }
        item.backgroundText.forEach((w, wIdx) => {
          let text = w.text;
          if (wIdx === firstRealIdx && !text.startsWith('(')) text = '(' + text;
          if (wIdx === lastRealIdx && !text.endsWith(')')) text = text + ')';
          ttml += `<span begin="${msToAppleTTMLTime(w.timestamp)}" end="${msToAppleTTMLTime(w.endtime)}">${escapeXML(text)}</span>`;
          if (!w.part && wIdx < item.backgroundText.length - 1) {
            ttml += ' ';
          }
        });
        ttml += `</span>`;
      }

      if (item.text.length === 0 && item.backgroundText.length === 0 && cue.text) {
        ttml += escapeXML(cue.text);
      }

      ttml += `</p>`;
    });

    ttml += `</div>`;
  });

  ttml += `</body></tt>`;

  const result = {
    type: hasWords ? "Syllable" : "Line",
    metadata: metaObj,
    content: content,
    lrc: lrcStr,
    elrc: elrcStr,
    elrcMultiPerson: elrcMultiStr,
    plain: plainStr,
    ttmlContent: ttml
  };

  return JSON.stringify(result, null, 2);
}
