// Database (IndexedDB) for True Persistence
const DB_NAME = 'LyricsEditorDB', DB_STORE = 'files';
let _dbPromise = null;
function openDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
        req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = () => { try { db.close(); } catch(e) {} _dbPromise = null; };
            resolve(db);
        };
        req.onerror = () => { _dbPromise = null; reject(req.error); };
    });
    return _dbPromise;
}
async function saveFileToDB(key, file) {
    try {
        const db = await openDB();
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(file, key);
        await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; tx.onabort = rej; });
    } catch(e) { console.error("DB Save Failed", e); }
}
async function getFileFromDB(key) {
    try {
        const db = await openDB();
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(key);
        return await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = rej; });
    } catch(e) { return null; }
}
async function clearDB() {
    try {
        const db = await openDB();
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).clear();
        await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; tx.onabort = rej; });
    } catch(e) {
        console.error("DB Clear Failed", e);
        throw e;
    }
}
async function deleteFileFromDB(key) {
    try {
        const db = await openDB();
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(key);
        await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; tx.onabort = rej; });
    } catch(e) { console.error("DB Delete Failed", e); }
}

// Global State
let audio = new Audio(), lines = [], linesVersion = 0;
let isRestoringAudio = false;
const activeDragPointers = new Set();
let currentTime = 0, duration = 0, rafId = null, activeLineId = null, lockedWord = null;
let isPlaying = false, isRepeat = false, isWordRepeat = false, isSongRepeat = false;
let isWaveformEnabled = true, isWordHighlightEnabled = true;
let focusLineId = null; // the line the user explicitly picked (word click, play button, jump...). Wins when lines overlap at the playhead.
let allowLineOverlap = false; // Overlap mode: lines may be dragged / edited past the previous or next line
let timelineWidthScale = 1; // 1 | 1.5 | 2 | 3 | 4 — expand width multiplier for lyrics editor area
let lastAutoHScrollKey = null; // `${lineId}:${wordId}` of last active word auto-scrolled horizontally
let lastAutoHScrollTarget = null; // last auto-scroll horizontal target in px
let isTimelineHBarDragging = false;
let manualHScrollUntil = 0; // pause horizontal auto-follow briefly after manual horizontal scroll
let audioFullname = '', lyricsFullname = '';
let audioKey = ''; // Unique identifier for the currently loaded audio file ('' when none)
let audioLoadSeq = 0; // Monotonic token to ignore stale async audio reads/decodes
const audioFileCache = new Map(); // audioKey -> File/Blob for fast undo/redo switching
const HISTORY_AUDIO_PREFIX = 'historyAudio:';
let lastAudioFile = null, lastLyricsFile = null;
let history = [{lines:[], audioFN:'', lyricsFN:'', audioFull:'', lyricsFull:'', origFN:'lyrics', audioKey:'', importFmt:'lrc', metadata:null, duration:0}], histIdx = 0;
let lastImportFormat = 'lrc', audioFilename = '', lyricsFilename = '', originalFilename = 'lyrics', editingLine = null;
let audioBuffer = null, waveformCache = new Map(), waveformObserver = null;
let smartToolMode = 'merge'; // 'merge', 'replace', or 'combined'
let trackEls = {}; // lineId -> {tr, pi, wordEls} cache, rebuilt each render
let lastRenderedActiveId = null, lastRenderedPlaying = false;

const $ = id => document.getElementById(id);
const playBtn=$('btn-play-pause'), stopBtn=$('btn-stop'), repeatBtn=$('btn-repeat');
const timeDisp=$('time-display'), progFill=$('progress-fill'), volSlider=$('volume-slider');
const container=$('timeline-container'), statL=$('stat-lines'), statW=$('stat-words');

// ── Utilities ──
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function nextLineId(arr) {
  let maxId = 0;
  for (let i = 0; i < arr.length; i++) {
    const n = Number(arr[i] && arr[i].id);
    if (Number.isFinite(n) && n > maxId) maxId = n;
  }
  return Math.floor(maxId) + 1;
}

// Toast notifications (non-blocking replacement for alert())
const TOAST_ICONS = { info: 'fa-info-circle', success: 'fa-check-circle', warning: 'fa-exclamation-triangle', error: 'fa-times-circle' };
function showToast(msg, type = 'info', duration = 2800) {
  let box = $('toast-container');
  if (!box) { alert(msg); return; }
  const safeType = Object.prototype.hasOwnProperty.call(TOAST_ICONS, type) ? type : 'info';
  const t = document.createElement('div');
  t.className = `toast toast-${safeType}`;
  t.innerHTML = `<i class="fas ${TOAST_ICONS[safeType]}"></i><span>${escapeHtml(msg)}</span>`;
  box.appendChild(t);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => {
    t.classList.add('toast-out');
    setTimeout(() => t.remove(), 260);
  }, duration);
}
window.showToast = showToast;

// Small persisted preferences (separate from session/history)
const PREFS_KEY = 'lyricseditor_prefs';
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch(e) { return {}; }
}
function savePrefs(patch) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch })); } catch(e) {}
}
allowLineOverlap = !!loadPrefs().allowLineOverlap;
{
  const savedScale = Number(loadPrefs().timelineWidthScale);
  if ([1, 1.5, 2, 3, 4].includes(savedScale)) timelineWidthScale = savedScale;
}

// Modal helpers
function closeAllModals() {
  document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
  editingLine = null;
  if (typeof attrEditingLine !== 'undefined') attrEditingLine = null;
  if (typeof pendingFile !== 'undefined') pendingFile = null;
  if (typeof pendingSegments !== 'undefined') pendingSegments = [];
  if (typeof editSyncInterval !== 'undefined' && editSyncInterval) { clearInterval(editSyncInterval); editSyncInterval = null; }
  if (typeof clearFindHighlights === 'function') clearFindHighlights();
}

function fmt(s) {
  if(!Number.isFinite(s)||s<0)return'00:00.000';
  const totalMs = Math.round(s * 1000);
  const m = Math.floor(totalMs / 60000), sc = Math.floor((totalMs % 60000) / 1000), ms = totalMs % 1000;
  return`${String(m).padStart(2,'0')}:${String(sc).padStart(2,'0')}.${String(ms).padStart(3,'0')}`;
}

// Audio identity & lifecycle helpers
function getAudioKeyForFile(f) {
  if (!f) return '';
  if (f.__audioKey) return f.__audioKey;
  const name = f.name || 'audio';
  const size = Number.isFinite(f.size) ? f.size : 0;
  const mod = Number.isFinite(f.lastModified) ? f.lastModified : 0;
  const key = `${name}|${size}|${mod}`;
  try { f.__audioKey = key; } catch (_) {}
  return key;
}

function revokeAudioObjectUrl() {
  const src = audio.getAttribute('src') || '';
  if (src && src.startsWith('blob:')) {
    try { URL.revokeObjectURL(src); } catch (_) {}
  }
}

function getFallbackDurationFromLines() {
  if (!lines.length) return 0;
  let maxEnd = 0;
  for (let i = 0; i < lines.length; i++) {
    const end = Number(lines[i].endMs) || 0;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd > 0 ? maxEnd + 2000 : 0;
}

function clearAudioSource({ resetDuration = true } = {}) {
  audioLoadSeq++; // Cancel any in-flight FileReader / AIFF convert / decodeAudioData
  stopPlay();
  revokeAudioObjectUrl();
  audio.removeAttribute('src');
  audio.load();
  audioKey = '';
  audioBuffer = null;
  waveformCache.clear();
  if (resetDuration) {
    duration = getFallbackDurationFromLines();
  }
}

async function pruneHistoryAudioDB() {
  try {
    const keep = new Set();
    history.forEach(s => { if (s && s.audioKey) keep.add(s.audioKey); });
    if (audioKey) keep.add(audioKey);

    for (const k of audioFileCache.keys()) {
      if (!keep.has(k)) audioFileCache.delete(k);
    }

    const db = await openDB();
    const tx = db.transaction(DB_STORE, 'readwrite');
    const store = tx.objectStore(DB_STORE);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      const keys = req.result || [];
      keys.forEach(k => {
        if (typeof k === 'string' && k.startsWith(HISTORY_AUDIO_PREFIX)) {
          const ak = k.slice(HISTORY_AUDIO_PREFIX.length);
          if (!keep.has(ak)) store.delete(k);
        }
      });
    };
  } catch (e) { console.error("DB Prune Failed", e); }
}

function cloneAppMetadata() {
  try {
    return window.appMetadata ? JSON.parse(JSON.stringify(window.appMetadata)) : null;
  } catch (e) {
    return null;
  }
}

// History
function pushHistory() {
  cancelNudgeHistory();
  linesVersion++;
  const snap = {
    lines: JSON.parse(JSON.stringify(lines)),
    audioFN: audioFilename,
    lyricsFN: lyricsFilename,
    audioFull: audioFullname,
    lyricsFull: lyricsFullname,
    origFN: originalFilename,
    audioKey: audioKey,
    importFmt: lastImportFormat || 'lrc',
    metadata: cloneAppMetadata(),
    duration: duration
  };
  
  // Don't push if it's the same as the current head (to avoid redundant undo steps)
  const current = history[histIdx];
  // More robust check for changes (including audio identity, format, and metadata)
  if (current && JSON.stringify(current.lines) === JSON.stringify(snap.lines)) {
      const sameAudioKey = (current.audioKey || '') === (snap.audioKey || '');
      const sameFmt = current.importFmt === undefined || current.importFmt === snap.importFmt;
      const sameMeta = current.metadata === undefined || JSON.stringify(current.metadata) === JSON.stringify(snap.metadata);
      if (current.audioFN === snap.audioFN && current.audioFull === snap.audioFull && sameAudioKey && current.lyricsFN === snap.lyricsFN && current.lyricsFull === snap.lyricsFull && sameFmt && sameMeta) {
        return;
      }
  }

  const droppedBranch = histIdx < history.length - 1;
  history = history.slice(0, histIdx + 1);
  history.push(snap);
  let shifted = false;
  if (history.length > 50) { history.shift(); shifted = true; }
  histIdx = history.length - 1;
  saveSession();
  updateUndoRedoUI();
  if (droppedBranch || shifted) pruneHistoryAudioDB();
}
window.onMetadataChanged = () => { pushHistory(); renderTimeline(); };

function updateUndoRedoUI() {
  const u = $('btn-undo'), r = $('btn-redo');
  if (u) u.disabled = histIdx <= 0;
  if (r) r.disabled = histIdx >= history.length - 1;
}

function saveSession() {
    const session = {
        lines: lines,
        audioFN: audioFilename,
        lyricsFN: lyricsFilename,
        audioFull: audioFullname,
        lyricsFull: lyricsFullname,
        origFN: originalFilename,
        audioKey: audioKey,
        duration: duration,
        lastImportFormat: lastImportFormat,
        isWaveformEnabled: isWaveformEnabled
    };
    try {
        localStorage.setItem('lyricseditor_session', JSON.stringify(session));
    } catch(e) {
        console.error("Auto-save session failed", e);
        showToast("Auto-save failed: browser storage is full.", 'warning', 4000);
        return;
    }

    // Persist history stack safely; trim older snapshots on QuotaExceededError so session & history never desync
    let savedHist = false;
    let tryStart = 0;
    while (!savedHist && tryStart <= histIdx) {
        try {
            const slice = tryStart > 0 ? history.slice(tryStart) : history;
            const adjustedIdx = Math.max(0, Math.min(slice.length - 1, histIdx - tryStart));
            localStorage.setItem('lyricseditor_history', JSON.stringify({ history: slice, histIdx: adjustedIdx }));
            savedHist = true;
            if (tryStart > 0) {
                console.warn(`Trimmed ${tryStart} older history snapshot(s) to fit storage quota.`);
            }
        } catch(e) {
            if (tryStart === histIdx) {
                try { localStorage.removeItem('lyricseditor_history'); } catch(_) {}
                console.error("History auto-save failed (quota exceeded)", e);
                break;
            }
            tryStart = Math.min(histIdx, tryStart + Math.max(1, Math.ceil((histIdx - tryStart) / 2)));
        }
    }
}

function ensureUniqueWordIds(targetLines) {
  if (!Array.isArray(targetLines) || !targetLines.length) return false;
  const seen = new Set();
  const dupes = [];
  let maxId = 0;
  for (const l of targetLines) {
    if (!l || !Array.isArray(l.words)) continue;
    for (const w of l.words) {
      if (!w) continue;
      const numId = Number(w.id);
      if (Number.isFinite(numId) && numId > maxId) maxId = numId;
      const key = String(w.id);
      if (w.id === undefined || w.id === null || w.id === '' || seen.has(key)) {
        dupes.push(w);
      } else {
        seen.add(key);
      }
    }
  }
  if (!dupes.length) return false;
  let nextId = Math.floor(maxId) + 1;
  for (const w of dupes) {
    while (seen.has(String(nextId))) nextId++;
    w.id = nextId;
    seen.add(String(nextId));
    nextId++;
  }
  return true;
}

function loadSession() {
    const data = localStorage.getItem('lyricseditor_session');
    if (!data) return false;
    try {
        const snap = JSON.parse(data);
        if (!snap || typeof snap !== 'object') return false;
        lines = Array.isArray(snap.lines) ? snap.lines.filter(l => l && typeof l === 'object') : [];
        ensureUniqueWordIds(lines);
        linesVersion++;
        audioFilename = typeof snap.audioFN === 'string' ? snap.audioFN : '';
        lyricsFilename = typeof snap.lyricsFN === 'string' ? snap.lyricsFN : '';
        audioFullname = typeof snap.audioFull === 'string' ? snap.audioFull : '';
        lyricsFullname = typeof snap.lyricsFull === 'string' ? snap.lyricsFull : '';
        originalFilename = typeof snap.origFN === 'string' ? snap.origFN : 'lyrics';
        audioKey = typeof snap.audioKey === 'string' ? snap.audioKey : '';
        duration = Number.isFinite(Number(snap.duration)) ? Number(snap.duration) : 0;
        lastImportFormat = typeof snap.lastImportFormat === 'string' ? snap.lastImportFormat : 'lrc';
        if (snap.isWaveformEnabled !== undefined) {
            isWaveformEnabled = !!snap.isWaveformEnabled;
            const btn = $('btn-toggle-waveform');
            if (btn) btn.style.color = isWaveformEnabled ? 'var(--accent-text)' : 'var(--text-muted)';
        }
        
        // Restore history stack and clamp index safely
        const histData = localStorage.getItem('lyricseditor_history');
        if (histData) {
            try {
                const parsedHist = JSON.parse(histData);
                const validHist = (parsedHist && Array.isArray(parsedHist.history))
                    ? parsedHist.history.filter(h => h && typeof h === 'object' && Array.isArray(h.lines))
                    : [];
                if (validHist.length > 0) {
                    history = validHist;
                    const rawIdx = Number(parsedHist.histIdx);
                    histIdx = Number.isFinite(rawIdx) ? Math.max(0, Math.min(history.length - 1, Math.trunc(rawIdx))) : history.length - 1;
                } else {
                    initializeFallbackHistory();
                }
            } catch(e) {
                initializeFallbackHistory();
            }
        } else {
            initializeFallbackHistory();
        }

        function initializeFallbackHistory() {
            history = [{
                lines: JSON.parse(JSON.stringify(lines)),
                audioFN: audioFilename,
                lyricsFN: lyricsFilename,
                audioFull: audioFullname,
                lyricsFull: lyricsFullname,
                origFN: originalFilename,
                audioKey: audioKey,
                importFmt: lastImportFormat || 'lrc',
                metadata: cloneAppMetadata(),
                duration: duration
            }];
            histIdx = 0;
        }
        
        updateFileUI();
        updateUndoRedoUI();
        renderTimeline();
        return true;
    } catch(e) {
        console.error("Session load failed", e);
        return false;
    }
}

// Modal History (Local to Edit Modal)
let modalHistory = [];
let modalHistIdx = -1;
let lastActiveEditInput = null;

function getModalState() {
  return {
    lineStart: $('edit-time-start') ? $('edit-time-start').value : '',
    lineEnd: $('edit-time-end') ? $('edit-time-end').value : '',
    startBg: $('edit-bg-start-input') ? $('edit-bg-start-input').value : '',
    startBgStart: $('edit-bg-start-time-start') ? $('edit-bg-start-time-start').value : '',
    startBgEnd: $('edit-bg-start-time-end') ? $('edit-bg-start-time-end').value : '',
    main: $('edit-text-input') ? $('edit-text-input').value : '',
    endBg: $('edit-bg-end-input') ? $('edit-bg-end-input').value : '',
    endBgStart: $('edit-bg-end-time-start') ? $('edit-bg-end-time-start').value : '',
    endBgEnd: $('edit-bg-end-time-end') ? $('edit-bg-end-time-end').value : '',
    showStart: $('edit-bg-start-section') ? $('edit-bg-start-section').style.display !== 'none' : false,
    showEnd: $('edit-bg-end-section') ? $('edit-bg-end-section').style.display !== 'none' : false
  };
}

function setModalState(state) {
  if (!state) return;
  if ($('edit-time-start') && state.lineStart !== undefined) $('edit-time-start').value = state.lineStart;
  if ($('edit-time-end') && state.lineEnd !== undefined) $('edit-time-end').value = state.lineEnd;
  if ($('edit-bg-start-input')) $('edit-bg-start-input').value = state.startBg || '';
  if ($('edit-bg-start-time-start') && state.startBgStart !== undefined) $('edit-bg-start-time-start').value = state.startBgStart;
  if ($('edit-bg-start-time-end') && state.startBgEnd !== undefined) $('edit-bg-start-time-end').value = state.startBgEnd;
  if ($('edit-text-input')) $('edit-text-input').value = state.main || '';
  if ($('edit-bg-end-input')) $('edit-bg-end-input').value = state.endBg || '';
  if ($('edit-bg-end-time-start') && state.endBgStart !== undefined) $('edit-bg-end-time-start').value = state.endBgStart;
  if ($('edit-bg-end-time-end') && state.endBgEnd !== undefined) $('edit-bg-end-time-end').value = state.endBgEnd;

  if ($('edit-bg-start-section')) $('edit-bg-start-section').style.display = state.showStart ? 'block' : 'none';
  if ($('btn-add-bg-start')) $('btn-add-bg-start').style.display = state.showStart ? 'none' : 'flex';

  if ($('edit-bg-end-section')) $('edit-bg-end-section').style.display = state.showEnd ? 'block' : 'none';
  if ($('btn-add-bg-end')) $('btn-add-bg-end').style.display = state.showEnd ? 'none' : 'flex';

  updateEditHighlighters();
  if (typeof refreshEditTiming === 'function') refreshEditTiming();
}

function pushModalHistory() {
  const current = getModalState();
  if (modalHistIdx >= 0) {
    const prev = modalHistory[modalHistIdx];
    if (prev &&
        prev.lineStart === current.lineStart &&
        prev.lineEnd === current.lineEnd &&
        prev.startBg === current.startBg &&
        prev.startBgStart === current.startBgStart &&
        prev.startBgEnd === current.startBgEnd &&
        prev.main === current.main &&
        prev.endBg === current.endBg &&
        prev.endBgStart === current.endBgStart &&
        prev.endBgEnd === current.endBgEnd &&
        prev.showStart === current.showStart &&
        prev.showEnd === current.showEnd) {
      return;
    }
  }
  modalHistory = modalHistory.slice(0, modalHistIdx + 1);
  modalHistory.push(current);
  if (modalHistory.length > 100) modalHistory.shift();
  modalHistIdx = modalHistory.length - 1;
}

function modalUndo() {
  if (modalHistIdx > 0) {
    modalHistIdx--;
    setModalState(modalHistory[modalHistIdx]);
  }
}

function modalRedo() {
  if (modalHistIdx < modalHistory.length - 1) {
    modalHistIdx++;
    setModalState(modalHistory[modalHistIdx]);
  }
}

async function restoreAudioForSnapshot(snap, expectedSeq) {
  const targetKey = snap.audioKey || '';
  const targetFull = snap.audioFull || '';

  if (!targetFull) {
    updateFileUI();
    renderTimeline();
    updateDisplay();
    return;
  }

  // Try in-memory cache first
  let file = targetKey ? audioFileCache.get(targetKey) : null;

  // Try IndexedDB history store next
  if (!file && targetKey) {
    file = await getFileFromDB(HISTORY_AUDIO_PREFIX + targetKey);
    if (expectedSeq !== audioLoadSeq) return;
  }

  // Fallbacks for legacy snapshots without audioKey or matching lastAudio
  if (!file && lastAudioFile) {
    const lastKey = getAudioKeyForFile(lastAudioFile);
    if ((targetKey && lastKey === targetKey) || (!targetKey && lastAudioFile.name === targetFull)) {
      file = lastAudioFile;
    }
  }
  if (!file) {
    const storedLast = await getFileFromDB('lastAudio');
    if (expectedSeq !== audioLoadSeq) return;
    if (storedLast) {
      const storedKey = getAudioKeyForFile(storedLast);
      if ((targetKey && storedKey === targetKey) || (!targetKey && storedLast.name === targetFull)) {
        file = storedLast;
      }
    }
  }

  if (expectedSeq !== audioLoadSeq) return;

  if (file) {
    handleAudioFile(file, true, true);
  } else {
    // Do not leave the wrong audio playing or a stale filename badge when the snapshot's audio is unavailable
    clearAudioSource({ resetDuration: true });
    audioFilename = "";
    audioFullname = "";
    updateFileUI();
    renderTimeline();
    updateDisplay();
    saveSession();
    showToast(`Previous audio "${targetFull}" is no longer available — please reload it.`, 'warning', 4500);
  }
}

function applySnapshot(snap) {
  if (!snap) return;
  const prevAudioKey = audioKey;
  const prevAudioFull = audioFullname;
  const nextAudioKey = snap.audioKey || '';
  const nextAudioFull = snap.audioFull || '';
  // Legacy snapshots (without audioKey) matching the same loaded filename are treated as unchanged
  const isLegacySameAudio = !nextAudioKey && nextAudioFull && nextAudioFull === prevAudioFull;
  const audioChanged = !isLegacySameAudio && (
    (nextAudioKey || prevAudioKey)
      ? (nextAudioKey !== prevAudioKey || nextAudioFull !== prevAudioFull)
      : (nextAudioFull !== prevAudioFull)
  );

  lines = JSON.parse(JSON.stringify(snap.lines));
  ensureUniqueWordIds(lines);
  linesVersion++;
  focusLineId = null;
  lockedWord = null;
  currentFlaggedWordId = null;
  editingLine = null;
  audioFilename = snap.audioFN;
  lyricsFilename = snap.lyricsFN;
  audioFullname = snap.audioFull;
  lyricsFullname = snap.lyricsFull;
  originalFilename = snap.origFN;
  if (snap.importFmt !== undefined && snap.importFmt !== null && snap.importFmt !== '') {
    lastImportFormat = snap.importFmt;
  }
  if (snap.metadata !== undefined && window.appMetadata) {
    if (snap.metadata === null) {
      window.appMetadata = { title:'', artist:'', album:'', language:'en', by:'', author:'', lyricist:'', copyright:'', offset:0, ttmlTitle:'', itunesTiming:'Word', appleTiming:'Word', leadingSilence:0, agents:[{id:'v1',type:'person',name:'Lead'}], songwriters:[], appleSongwriters:[], lyricOffset:0, audioRole:'spatial', translations:[], transliterations:[], enableBackgroundExport:true };
    } else {
      window.appMetadata = JSON.parse(JSON.stringify(snap.metadata));
    }
    if (typeof window.saveAppMetadata === 'function') window.saveAppMetadata();
  }
  
  // Clear waveform cache to ensure correct redrawing on undo/redo
  waveformCache.clear();

  if (audioChanged) {
    // Stop and eject mismatched audio immediately before any async lookup
    clearAudioSource({ resetDuration: true });
    if (!nextAudioFull) {
      duration = lines.length ? ((Number.isFinite(snap.duration) && snap.duration > 0) ? snap.duration : getFallbackDurationFromLines()) : 0;
    }
    const expectedSeq = audioLoadSeq;
    audioKey = nextAudioKey;
    updateFileUI();
    renderTimeline();
    updateDisplay();
    saveSession(); // Keep localStorage in sync with undo/redo
    updateUndoRedoUI();
    if (nextAudioFull) {
      restoreAudioForSnapshot(snap, expectedSeq);
    }
    return;
  }

  // Keep project duration in sync with undone/redone lyrics when no audio is loaded
  if (!audio.src) {
    duration = lines.length ? ((Number.isFinite(snap.duration) && snap.duration > 0) ? snap.duration : getFallbackDurationFromLines()) : 0;
  }
  
  updateFileUI();
  renderTimeline();
  updateDisplay();
  saveSession(); // Keep localStorage in sync with undo/redo
  updateUndoRedoUI();
}

function undo() { cancelNudgeHistory(); if(histIdx>0){histIdx--; applySnapshot(history[histIdx]);} }
function redo() { cancelNudgeHistory(); if(histIdx<history.length-1){histIdx++; applySnapshot(history[histIdx]);} }

function updateFileUI() {
    const adisp = $('audio-filename-display'), areload = $('audio-reload-display');
    if (audioFullname) {
        adisp.style.display = 'inline-flex';
        adisp.querySelector('.fname').textContent = audioFullname;
        adisp.title = `Audio: ${audioFullname}`;
        areload.style.display = 'none';
    } else {
        adisp.style.display = 'none';
        // Always show reload/load icon if slot is empty
        areload.style.display = 'inline-flex';
        areload.title = lastAudioFile ? "Reload Last Audio" : "Load Audio";
    }

    const ldisp = $('lyrics-filename-display'), lreload = $('lyrics-reload-display');
    if (lyricsFullname) {
        ldisp.style.display = 'inline-flex';
        ldisp.querySelector('.fname').textContent = lyricsFullname;
        ldisp.title = `Lyrics: ${lyricsFullname}`;
        lreload.style.display = 'none';
    } else {
        ldisp.style.display = 'none';
        // Always show reload/load icon if slot is empty
        lreload.style.display = 'inline-flex';
        lreload.title = lastLyricsFile ? "Reload Last Lyrics" : "Load Lyrics";
    }
}

// Render
function renderTimeline() {
  normalizeLines(lines);
  const oldScroll = container.scrollTop;
  const oldScrollLeft = container.scrollLeft;
  // Capture currently selected IDs before clearing
  const previouslySelected = new Set();
  document.querySelectorAll('.line-checkbox:checked').forEach(cb => {
    const tr = cb.closest('.timeline-track');
    if (tr) previouslySelected.add(Number(tr.id.replace('tc-', '')));
  });

  container.innerHTML = '';
  trackEls = {};
  if (waveformObserver && (!lines.length || !audioBuffer || !isWaveformEnabled)) {
    waveformObserver.disconnect();
  }
  if(!lines.length){
    container.classList.remove('timeline-expanded');
    if ($('timeline-hbar')) $('timeline-hbar').style.display = 'none';
    if ($('confidence-flag-controls')) $('confidence-flag-controls').style.display = 'none';
    if ($('confidence-flag-text')) $('confidence-flag-text').textContent = '0 Flagged';
    currentFlaggedWordId = null;
    container.innerHTML=`
      <div class="placeholder-text">
        <i class="fas fa-cloud-upload-alt" style="font-size: 36px; margin-bottom: 14px; opacity: 0.5;"></i><br>
        <span style="font-size:17px; font-weight:500; color:var(--text-main); opacity:0.85;">Load audio/video and lyrics/subtitle or transcribe to start editing</span><br>
        <span style="font-size:12.5px; opacity:0.7;">or Drag &amp; Drop files anywhere</span>
        <div class="tips-grid">
            <span class="tip-chip"><i class="fas fa-hand-pointer"></i> Drag words or boundaries to adjust timings</span>
            <span class="tip-chip"><i class="fas fa-keyboard"></i> Press <kbd>K</kbd> for keyboard shortcuts</span>
            <span class="tip-chip"><i class="fas fa-bolt"></i> <kbd>[</kbd> <kbd>]</kbd> nudge all timings</span>
            <span class="tip-chip"><i class="fas fa-file-audio"></i> WAV / FLAC give sample-accurate sync</span>
        </div>
        <div style="margin-top: 28px; font-size: 11px;">
            <a href="https://github.com/dotslashgabut/lyricseditor" target="_blank" rel="noopener noreferrer" class="github-link">
                <i class="fab fa-github" style="font-size: 16px;"></i> github.com/dotslashgabut/lyricseditor
            </a><br>
            v0.1.8
        </div>
      </div>`;
    statL.textContent=0;statW.textContent=0;
    updateSelectionCount();
    return;
  }
  let tw=0;
  
  container.appendChild(createAddLineBtn(0));
  
  lines.forEach((line,idx) => {
    if(!line.words)line.words=[];
    tw += line.words.length;
    const ld = Math.max(0.05, (line.endMs - line.startMs)/1000);
    const tr = document.createElement('div');
    const hasBgWords = line.words && line.words.some(w => w.isBackground || w.role === 'x-bg');
    // Check if any words overlap in timing
    function checkOverlap(words) {
      if (!words || words.length <= 1) return false;
      const sorted = [...words].sort((a,b) => a.startMs - b.startMs);
      for (let i = 0; i < sorted.length - 1; i++) {
        if (sorted[i+1].startMs < sorted[i].endMs - 1) return true;
      }
      return false;
    }
    const hasMainWords = line.words && line.words.some(w => !w.isBackground && w.role !== 'x-bg');
    const hasOverlaps = hasBgWords && (checkOverlap(line.words) || hasMainWords);
    const isBgLine = line.isBackground || line.role === 'x-bg' || hasBgWords;
    const safeAgent = line.agent ? String(line.agent).replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const safeLineId = escapeHtml(line.id);
    const safeStartMs = Number.isFinite(Number(line.startMs)) ? Number(line.startMs) : 0;
    const safeEndMs = Number.isFinite(Number(line.endMs)) ? Number(line.endMs) : 0;
    tr.className = 'timeline-track' + (isBgLine ? ' bg-line' : '') + (hasOverlaps ? ' has-overlapping-words' : '') + (safeAgent ? ` agent-${safeAgent}` : '');
    tr.id = `tc-${line.id}`;
    const isChecked = previouslySelected.has(line.id);
    let badgesHtml = '';
    if (line.agent || line.songPart) {
      badgesHtml += `<div class="track-badges" style="margin-top:3px; display:flex; gap:3px; flex-wrap:wrap; width:100%;">`;
      if (line.agent) {
        badgesHtml += `<span class="agent-badge badge-${safeAgent}" style="margin-left:0;" title="Vocal Agent: ${escapeHtml(line.agent)}">${escapeHtml(line.agent)}</span>`;
      }
      if (line.songPart) {
        const curPart = String(line.songPart).trim().toLowerCase();
        const prevPart = idx > 0 ? String(lines[idx - 1].songPart || '').trim().toLowerCase() : '';
        const isContinuedPart = curPart !== '' && curPart === prevPart;
        badgesHtml += `<span class="part-badge${isContinuedPart ? ' part-badge-cont' : ''}" style="margin-left:0;" title="Song Part: ${escapeHtml(line.songPart)}">${escapeHtml(line.songPart)}</span>`;
      }
      badgesHtml += `</div>`;
    }
    let rightBadgeHtml = '';
    if (isBgLine) {
      rightBadgeHtml = `<div class="bg-indicator-badge" title="Contains Background Vocals" style="margin-top:3px; font-size:9px; font-weight:700; padding:1px 3px; border-radius:3px; background:rgba(138, 96, 255, 0.15); color:#a78bfa; text-transform:uppercase; border:1px solid rgba(138, 96, 255, 0.35); text-align:center; max-width:fit-content; line-height:1;">BG</div>`;
    }
    tr.innerHTML=`<div class="track-controls"><input type="checkbox" class="line-checkbox" data-id="${safeLineId}" ${isChecked ? 'checked' : ''} style="cursor:pointer; margin-right:4px;" title="Select this line (C)"><span style="color:var(--text-muted);font-size:11px;width:14px">${idx+1}</span><button type="button" class="track-play-btn" aria-label="Play line ${idx+1}" data-start="${safeStartMs}" data-end="${safeEndMs}"><i class="fas fa-play" style="font-size:9px;margin-left:1px"></i></button><div class="track-info" style="display:flex; flex-direction:column; align-items:flex-start; line-height:1.2;"><div>${fmt(safeStartMs/1000)}</div>${badgesHtml}</div></div><div class="track-content" id="trk-${safeLineId}"><div class="playback-indicator" id="pi-${safeLineId}"></div></div><div class="track-end-time" style="display:flex; flex-direction:column; align-items:flex-start; line-height:1.2; justify-content:flex-start; min-width:48px;"><div>${fmt(safeEndMs/1000)}</div>${rightBadgeHtml}</div><button type="button" class="icon-btn track-tag-btn" aria-label="Edit line attributes" title="Edit Line Attributes"><i class="fas fa-tag"></i></button><button type="button" class="icon-btn track-edit-btn" aria-label="Edit line text" title="Edit Line Text"><i class="fas fa-edit"></i></button><button type="button" class="icon-btn track-delete-btn" aria-label="Delete line" title="Delete Line"><i class="fas fa-trash"></i></button>`;
    
    // Observer for lazy-loading waveforms
    const tc = tr.querySelector('.track-content');
    tc.dataset.lineId = line.id;

    const ws = (line.words && line.words.length > 0) ? line.words : [{ id: `pl-${line.id}`, text: (line.text || "").trim() || "[Empty]", startMs: line.startMs, endMs: line.endMs, isPl: true }];
    const lineWordElMap = new Map();
    const wordEls = Object.create(null);
    ws.forEach(w => {
      const el = document.createElement('div');
      const isBgWord = w.isBackground || w.role === 'x-bg';
      el.className = 'word-block' + (isBgWord ? ' bg-word' : '');
      el.id = `w-${w.id}`;
      if(w.isPl) el.style.opacity = '0.7';
      const wText = (w.text || "").trim();
      const isActuallyBlank = !wText || wText === "\\" || wText === "[Empty]";
      if(isActuallyBlank) el.classList.add('blank-word');
      
      let confBadgeHtml = '';
      const confVal = getWordConfidence(w);
      if (confVal !== null) {
        if (confVal < 75) {
          el.classList.add('low-confidence');
          if (confVal < 50) el.classList.add('very-low-confidence');
        }
        confBadgeHtml = `<div class="word-confidence" title="Confidence: ${confVal}%">${confVal}%</div>`;
      }

      el.innerHTML=`<div class="resize-handle left"></div><div class="word-text">${escapeHtml(w.text || "")}</div>${confBadgeHtml}<div class="word-duration">${((w.endMs-w.startMs)/1000).toFixed(3)}s</div><div class="resize-handle right"></div>`;
      tc.appendChild(el);
      lineWordElMap.set(w, el);
      if (!w.isPl) wordEls[w.id] = el;
      posWord(el, w, line);
      bindDrag(el, w, line, tc, w.isPl, lineWordElMap);
    });
    tr._wordEls = wordEls;
    
    container.appendChild(tr);
    
    tr.querySelector('.track-play-btn').onclick = () => {
      if (activeLineId === line.id && isPlaying) {
        stopPlay();
      } else {
        seekMs(line.startMs, line.id);
        if(!isPlaying) togglePlay();
      }
    };
    tr.querySelector('.track-delete-btn').onclick = () => { lines=lines.filter(l=>l.id!==line.id); pushHistory(); renderTimeline(); };
    tr.querySelector('.track-tag-btn').onclick = () => { openLineAttrModal(line); };
    tr.querySelector('.track-edit-btn').onclick = () => {
      openEditTextModal(line);
    };
    
    container.appendChild(createAddLineBtn(idx+1));
  });

  // Cache track elements for fast per-frame updates
  lines.forEach(line => {
    const tr = $(`tc-${line.id}`);
    if (!tr) return;
    trackEls[line.id] = { tr, tc: $(`trk-${line.id}`), pi: $(`pi-${line.id}`), wordEls: tr._wordEls || {} };
    delete tr._wordEls;
  });

  // Lazy load waveforms
  if (audioBuffer && isWaveformEnabled) {
    observeWaveforms();
  }

  statL.textContent=lines.length; statW.textContent=tw;

  let flaggedCount = 0;
  lines.forEach(l => {
    if (l.words) {
      l.words.forEach(w => {
        const confVal = getWordConfidence(w);
        if (confVal !== null && confVal < 75) flaggedCount++;
      });
    }
  });
  const flagControls = $('confidence-flag-controls');
  const flagCountEl = $('confidence-flag-text');
  if (flagControls && flagCountEl) {
    if (flaggedCount > 0) {
      flagControls.style.display = 'inline-flex';
      flagCountEl.textContent = `${flaggedCount} Flagged`;
    } else {
      flagControls.style.display = 'none';
    }
  }

  applySearchFilter();
  updateTimelineExpandedLayout(false);
  updateDisplay(false);
  updateSelectionCount();
  const prevBehavior = container.style.scrollBehavior;
  container.style.scrollBehavior = 'auto';
  container.scrollTop = oldScroll;
  container.scrollLeft = timelineWidthScale > 1 ? oldScrollLeft : 0;
  container.style.scrollBehavior = prevBehavior;
  syncTimelineHBar();
}

function getWordConfidence(w) {
  if (!w) return null;
  // Prefer raw 0..1 `score` when present so score=0.01 (confidence=1) displays 1% instead of 100%
  const hasScore = w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean';
  if (hasScore) {
    const sNum = Number(w.score);
    if (Number.isFinite(sNum)) {
      const pct = sNum <= 1 ? Math.round(sNum * 100) : Math.round(sNum);
      return Math.max(0, Math.min(100, pct));
    }
  }
  const c = w.confidence;
  if (c === undefined || c === null || c === '' || typeof c === 'boolean') return null;
  const num = Number(c);
  if (!Number.isFinite(num)) return null;
  // Legacy files stored 0..1 fractions in `confidence` (while integer 1..100 is a percent)
  const pct = (num >= 0 && num < 1) ? Math.round(num * 100) : Math.round(num);
  return Math.max(0, Math.min(100, pct));
}

let currentFlaggedWordId = null;

function jumpFlaggedWord(direction = 1) {
  const flagged = [];
  lines.forEach(l => {
    (l.words || []).forEach(w => {
      const confVal = getWordConfidence(w);
      if (confVal !== null && confVal < 75) {
        flagged.push({ line: l, word: w, confVal });
      }
    });
  });

  if (flagged.length === 0) {
    showToast("No low-confidence words found in project.", "info");
    return;
  }

  // Sort by startMs, then by id for deterministic ordering
  flagged.sort((a, b) => a.word.startMs - b.word.startMs || String(a.word.id).localeCompare(String(b.word.id)));

  let targetIdx = -1;

  // 1. If we are currently tracking an active flagged word in the list
  const currentIdx = flagged.findIndex(f => f.word.id === currentFlaggedWordId);

  if (currentIdx !== -1) {
    const currentWord = flagged[currentIdx].word;
    // If playhead is near the current flagged word (within 3.5s window), step to the next/prev index cleanly
    if (Math.abs(currentTime - currentWord.startMs) < 3500) {
      targetIdx = (currentIdx + direction + flagged.length) % flagged.length;
    }
  }

  // 2. If no word tracked or user scrubbed far away to a different part of the song
  if (targetIdx === -1) {
    if (direction > 0) {
      targetIdx = flagged.findIndex(f => f.word.startMs > currentTime + 30);
      if (targetIdx === -1) targetIdx = 0; // Wrap to first
    } else {
      for (let i = flagged.length - 1; i >= 0; i--) {
        if (flagged[i].word.startMs < currentTime - 30) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) targetIdx = flagged.length - 1; // Wrap to last
    }
  }

  const target = flagged[targetIdx];
  currentFlaggedWordId = target.word.id;
  seekMs(target.word.startMs, target.line.id, target.word);

  const tr = $(`tc-${target.line.id}`);
  const we = $(`w-${target.word.id}`);
  scrollTimelineTo({
    top: tr ? getVerticalScrollTarget(tr, 'center') : null,
    left: we ? getHorizontalScrollTarget(we, trackEls[target.line.id] || null, target.line) : null,
    behavior: 'smooth'
  });
  if (we) {
    we.classList.add('pulse-focus');
    setTimeout(() => we.classList.remove('pulse-focus'), 1400);
  }

  showToast(`Flagged Word (${targetIdx + 1}/${flagged.length}): "${target.word.text.trim()}" (${target.confVal}% conf)`, 'warning', 2000);
}

function observeWaveforms() {
  if (waveformObserver) waveformObserver.disconnect();
  waveformObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const tc = entry.target;
        const lineId = Number(tc.dataset.lineId);
        const line = lines.find(l => l.id === lineId);
        if (line && audioBuffer && isWaveformEnabled) {
          const success = drawWaveformForLine(tc, line);
          if (success) {
            // Only stop observing if the drawing succeeded (i.e. size was > 0)
            waveformObserver.unobserve(tc);
          }
        }
      }
    });
  }, { 
    root: $('timeline-container'), 
    rootMargin: '200px' // Pre-load waveforms 200px before they enter view
  });

  document.querySelectorAll('.track-content').forEach(tc => {
    waveformObserver.observe(tc);
  });
}

// Global click listener for timeline tracks
container.onclick = (e) => {
    if (e.target.classList.contains('line-checkbox')) {
        updateSelectionCount();
    }
};

function createAddLineBtn(idx) {
  const wr = document.createElement('div');
  wr.className = 'add-line-wrapper';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'add-line-btn';
  addBtn.title = 'Add new line here';
  addBtn.setAttribute('aria-label', 'Add new line here');
  addBtn.innerHTML = '<i class="fas fa-plus"></i>';
  addBtn.onclick = () => insertBlankLine(idx);
  wr.appendChild(addBtn);

  if (idx > 0 && idx < lines.length) {
    const prevLineId = lines[idx - 1].id;
    const nextLineId = lines[idx].id;
    const mergeBtn = document.createElement('button');
    mergeBtn.type = 'button';
    mergeBtn.className = 'add-line-btn merge-line-btn';
    mergeBtn.title = `Merge lines ${idx} and ${idx + 1}`;
    mergeBtn.setAttribute('aria-label', `Merge lines ${idx} and ${idx + 1}`);
    mergeBtn.innerHTML = '<i class="fas fa-object-group"></i>';
    mergeBtn.onclick = () => mergeLinesByIds([prevLineId, nextLineId]);
    wr.appendChild(mergeBtn);
  }

  return wr;
}

function insertBlankLine(idx) {
  let start = 0, end = 2000;
  if (idx === 0) {
    if (lines.length > 0) {
      end = lines[0].startMs;
      start = Math.max(0, end - 2000);
      if (end <= start) {
        return showToast("No space before the first line. Use Shift Time or adjust timestamps to create a gap first.", 'warning');
      }
    }
  } else if (idx >= lines.length) {
    start = lines[lines.length-1].endMs;
    end = start + 2000;
    if (duration > 0 && end > duration) end = duration;
    if (end <= start) end = start + 2000;
  } else {
    start = lines[idx-1].endMs;
    end = lines[idx].startMs;
    if (end <= start) {
        return showToast("No space between these lines. Use Shift Time or adjust timestamps to create a gap first.", 'warning');
    }
  }
  const maxId = lines.reduce((max, l) => Math.max(max, l.id || 0), 0);
  const newLine = {
    id: maxId + 1,
    startMs: start,
    endMs: end,
    text: "",
    words: []
  };
  lines.splice(idx, 0, newLine);
  pushHistory();
  renderTimeline();
}

function posWord(el, w, line) {
  if (!el) return;
  const ld = Math.max(1, line.endMs - line.startMs);
  const leftPercent = Math.max(0, (w.startMs - line.startMs) / ld * 100);
  const widthPercent = Math.max(1, Math.min(100 - leftPercent, (w.endMs - w.startMs) / ld * 100));
  
  el.style.left = leftPercent + '%';
  el.style.width = widthPercent + '%';
  
  const d = el.querySelector('.word-duration');
  if(d) d.textContent = ((w.endMs - w.startMs) / 1000).toFixed(3) + 's';
}

// Drag Logic
function bindDrag(el, word, line, tc, isPl = false, wordElMap = null) {
  const lh=el.querySelector('.resize-handle.left'), rh=el.querySelector('.resize-handle.right');
  let mode=null, sx=0, snap={}, hasDragged=false;
  const MIN=20; // 20ms min

  const isBg = !!(word.isBackground || word.role === 'x-bg');
  function getSiblings() {
    if (isPl) return [];
    return line.words
      .filter(w => !w.isPl && (!!(w.isBackground || w.role === 'x-bg') === isBg))
      .sort((a, b) => a.startMs - b.startMs);
  }
  function getIdx(siblings){
    const idx = siblings.indexOf(word);
    return idx !== -1 ? idx : siblings.findIndex(w=>w.id===word.id);
  }
  function capture(){
    if (isPl) {
      snap = { i: -1, s: line.startMs, e: line.endMs, lineStartMs: line.startMs, lineEndMs: line.endMs };
      return;
    }
    const siblings = getSiblings();
    const i=getIdx(siblings);
    snap={i, s:word.startMs, e:word.endMs,
      lineStartMs: line.startMs, lineEndMs: line.endMs,
      ps:i>0?siblings[i-1].startMs:null, pe:i>0?siblings[i-1].endMs:null,
      ns:i<siblings.length-1?siblings[i+1].startMs:null, ne:i<siblings.length-1?siblings[i+1].endMs:null};
  }

  // Gesture-scoped listeners with pointercancel / lostpointercapture / blur cleanup and primary-button guard
  function startGesture(e, m) {
    if (e.button !== 0 || e.isPrimary === false || mode !== null) return;
    mode=m; sx=e.clientX; hasDragged=false; capture();
    try { el.setPointerCapture(e.pointerId); } catch(err) {}
    const tr=el.closest('.timeline-track'); if(tr)tr.classList.add('is-dragging');
    activeDragPointers.add(el);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    el.addEventListener('lostpointercapture', onUp);
    window.addEventListener('blur', onUp);
  }

  lh.onpointerdown=e=>{e.stopPropagation();startGesture(e,'rl');};
  rh.onpointerdown=e=>{e.stopPropagation();startGesture(e,'rr');};
  el.onpointerdown=e=>{if(e.target.classList.contains('resize-handle'))return;el.classList.add('dragging');startGesture(e,'drag');};

  let wfRafPending = false;
  function scheduleWaveformRedraw() {
    if (wfRafPending) return;
    wfRafPending = true;
    requestAnimationFrame(() => {
      wfRafPending = false;
      const tr = document.getElementById(`tc-${line.id}`);
      if (tr) drawWaveformForLine(tr.querySelector('.track-content'), line);
    });
  }

  function onMove(e){
    if(!mode)return;
    if(Math.abs(e.clientX - sx) > 2) hasDragged = true;
    const tw=tc.getBoundingClientRect().width;
    if(!tw)return;
    const ld=snap.lineEndMs-snap.lineStartMs;
    let dt=Math.round((e.clientX-sx)/tw*ld);
    
    const siblings = getSiblings();
    const i=getIdx(siblings);
    const prev=i>0?siblings[i-1]:null;
    const next=i<siblings.length-1?siblings[i+1]:null;

    const lineIdx = lines.indexOf(line);
    const prevLine = lineIdx > 0 ? lines[lineIdx - 1] : null;
    const nextLine = (lineIdx >= 0 && lineIdx < lines.length - 1) ? lines[lineIdx + 1] : null;

    // Snapping: Find snap target times from the opposite channel words in the same line
    const oppositeWords = line.words.filter(w => !w.isPl && (!!(w.isBackground || w.role === 'x-bg') !== isBg));
    const snapTargets = [];
    oppositeWords.forEach(w => {
      snapTargets.push(w.startMs);
      snapTargets.push(w.endMs);
    });

    const sameBgGroup = (a, b) => !isBg || !a.bgPos || !b.bgPos || a.bgPos === b.bgPos;
    const isPrevAdjacent = prev && Math.abs(snap.s - snap.pe) <= 1 && sameBgGroup(prev, word);
    const isNextAdjacent = next && Math.abs(snap.ns - snap.e) <= 1 && sameBgGroup(word, next);

    if(mode==='drag'){
      let mxL = prev ? (isPrevAdjacent ? -((snap.pe - snap.ps) - MIN) : Math.min(0, -(snap.s - snap.pe))) : Math.min(0, -(snap.s - (prevLine && !allowLineOverlap ? prevLine.endMs : 0)));
      let mxR = next ? (isNextAdjacent ? (snap.ne - snap.ns) - MIN : Math.max(0, snap.ns - snap.e)) : Math.max(0, nextLine && !allowLineOverlap ? nextLine.startMs - snap.e : (duration > 0 ? duration - snap.e : 9999999));
      dt=Math.max(mxL,Math.min(mxR,dt));

      let tempStart = snap.s + dt;
      let snapped = false;
      for (let target of snapTargets) {
        if (Math.abs(tempStart - target) < 30) {
          dt = target - snap.s;
          snapped = true;
          break;
        }
      }
      if (!snapped) {
        let tempEnd = snap.e + dt;
        for (let target of snapTargets) {
          if (Math.abs(tempEnd - target) < 30) {
            dt = target - snap.e;
            break;
          }
        }
      }
      dt=Math.max(mxL,Math.min(mxR,dt));

      word.startMs=snap.s+dt; word.endMs=snap.e+dt;
      if(prev && isPrevAdjacent){prev.endMs=snap.pe+dt;}
      if(next && isNextAdjacent){next.startMs=snap.ns+dt;}
    } else if(mode==='rr'){
      let mxL = -((snap.e - snap.s) - MIN);
      let mxR = next ? (isNextAdjacent ? (snap.ne - snap.ns) - MIN : Math.max(0, snap.ns - snap.e)) : Math.max(0, nextLine && !allowLineOverlap ? nextLine.startMs - snap.e : (duration > 0 ? duration - snap.e : 9999999));
      dt=Math.max(mxL,Math.min(mxR,dt));

      let tempEnd = snap.e + dt;
      for (let target of snapTargets) {
        if (Math.abs(tempEnd - target) < 30) {
          dt = target - snap.e;
          break;
        }
      }
      dt=Math.max(mxL,Math.min(mxR,dt));

      word.endMs=snap.e+dt;
      if(next && isNextAdjacent){next.startMs=snap.ns+dt;}
    } else if(mode==='rl'){
      let mxL = prev ? (isPrevAdjacent ? -((snap.pe - snap.ps) - MIN) : Math.min(0, -(snap.s - snap.pe))) : Math.min(0, -(snap.s - (prevLine && !allowLineOverlap ? prevLine.endMs : 0)));
      let mxR = (snap.e - snap.s) - MIN;
      dt=Math.max(mxL,Math.min(mxR,dt));

      let tempStart = snap.s + dt;
      for (let target of snapTargets) {
        if (Math.abs(tempStart - target) < 30) {
          dt = target - snap.s;
          break;
        }
      }
      dt=Math.max(mxL,Math.min(mxR,dt));

      word.startMs=snap.s+dt;
      if(prev && isPrevAdjacent){prev.endMs=snap.pe+dt;}
    }

    if(!isPl) {
      const allStarts = line.words.map(w => w.startMs);
      const allEnds = line.words.map(w => w.endMs);
      if (allStarts.length > 0) line.startMs = Math.min(...allStarts);
      if (allEnds.length > 0) line.endMs = Math.max(...allEnds);
      line.words.forEach(w => posWord((wordElMap && wordElMap.get(w)) || document.getElementById(`w-${w.id}`), w, line));
    } else {
      line.startMs = word.startMs;
      line.endMs = word.endMs;
      posWord(el, word, line);
    }
    
    // Live update waveform if it's a boundary change (rAF-throttled)
    if (audioBuffer && (!prev || !next)) {
        scheduleWaveformRedraw();
    }

    const tr = document.getElementById(`tc-${line.id}`);
    if (tr) {
      const timeStartDiv = tr.querySelector('.track-info > div:first-child');
      if (timeStartDiv) timeStartDiv.textContent = fmt(line.startMs/1000);
      else {
        const infoEl = tr.querySelector('.track-info');
        if (infoEl) infoEl.textContent = fmt(line.startMs/1000);
      }

      const timeEndDiv = tr.querySelector('.track-end-time > div:first-child');
      if (timeEndDiv) timeEndDiv.textContent = fmt(line.endMs/1000);
      else {
        const endTimeEl = tr.querySelector('.track-end-time');
        if (endTimeEl) endTimeEl.textContent = fmt(line.endMs/1000);
      }
    }
  }

  function onUp(){
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    el.removeEventListener('lostpointercapture', onUp);
    window.removeEventListener('blur', onUp);
    activeDragPointers.delete(el);
    if(mode){
      const endedMode = mode;
      mode=null;
      el.classList.remove('dragging');
      const tr = el.closest('.timeline-track');
      if (tr) tr.classList.remove('is-dragging');
      if(hasDragged){
        pushHistory();
      }else if(endedMode){
        seekMs(word.startMs, line.id, word);
        if(!isPlaying)togglePlay();
      }
    }
  }
}

// Playback
function togglePlay(){
  if(audio.src){audio.paused?audio.play():audio.pause();}
  else{isPlaying=!isPlaying;playBtn.innerHTML=isPlaying?'<i class="fas fa-pause"></i>':'<i class="fas fa-play"></i>';if(isPlaying){startTick();centerActiveLine();}else cancelAnimationFrame(rafId);}
}

// ── Overlapping lines: which line is "the current line"? ──
// Lines can overlap in time (Overlap mode, duets, background-vocal lines). Taking the first match made only the first line
// light up, and made "loop current line" jump to that first line even when the user had clicked a word of the other one.
// The picked line wins; otherwise the most recently started line at the playhead.
function pickLineAt(t) {
  let newest = null, picked = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (t >= l.startMs && t < l.endMs) {
      if (l.id === focusLineId) picked = l;
      if (!newest || l.startMs >= newest.startMs) newest = l;
    }
  }
  return picked || newest;
}

function pickWordAt(line, t) {
  if (!line || !line.words || !line.words.length) return null;
  let newest = null;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i];
    if (t >= w.startMs && t < w.endMs) {
      if (!newest || w.startMs >= newest.startMs) newest = w;
    }
  }
  return newest;
}

function resetAutoHScroll(clearManualPause = false) {
  lastAutoHScrollKey = null;
  lastAutoHScrollTarget = null;
  if (clearManualPause) manualHScrollUntil = 0;
}

// Line / word loop. Returns the time to jump back to, or null. The loop stays bound to the picked line while it plays.
function repeatJumpTarget(t) {
  if (isWordRepeat) {
    if (!lockedWord || t < lockedWord.startMs || t > lockedWord.endMs + 50) {
      const l = pickLineAt(t);
      lockedWord = (l && l.words) ? (l.words.find(w => t >= w.startMs && t < w.endMs) || null) : null;
    }
    if (lockedWord) {
      const dur = lockedWord.endMs - lockedWord.startMs;
      const la = Math.min(15, Math.max(1, dur * 0.25));
      if (dur > 5 && t >= lockedWord.endMs - la) return lockedWord.startMs;
    }
    return null;
  }
  if (isRepeat) {
    let l = focusLineId != null ? lines.find(x => x.id === focusLineId) : null;
    if (!l) { l = pickLineAt(t); focusLineId = l ? l.id : null; }
    if (l) {
      const dur = l.endMs - l.startMs;
      const la = Math.min(15, Math.max(1, dur * 0.25));
      if (dur > 5 && t >= l.endMs - la) return l.startMs;
    }
  }
  return null;
}

let lastT=0;
function startTick(){cancelAnimationFrame(rafId);lastT=performance.now();rafId=requestAnimationFrame(tick);}
function tick(now){
  if(!isPlaying)return;
  currentTime+=(now-lastT); lastT=now;
  // Repeat logic (line / word loop)
  const jumpTo = repeatJumpTarget(currentTime);
  if (jumpTo !== null) currentTime = jumpTo;
  
  if (duration > 0 && currentTime >= duration) {
    if (isSongRepeat) {
      currentTime = 0;
    } else {
      isPlaying = false;
      currentTime = 0;
      playBtn.innerHTML = '<i class="fas fa-play"></i>';
      updateDisplay();
      return;
    }
  }
  updateDisplay();rafId=requestAnimationFrame(tick);
}

function stopPlay(){
  if(audio.src){audio.pause();audio.currentTime=0;}
  isPlaying=false;currentTime=0;cancelAnimationFrame(rafId);
  playBtn.innerHTML='<i class="fas fa-play"></i>';updateDisplay();
}

// lineId / word: pass them when the user picked a specific line or word, so overlapping lines resolve to that one.
function seekMs(ms, lineId = null, word = null){
  const n = Number(ms);
  if (!Number.isFinite(n)) return;
  const clamped = Math.max(0, duration > 0 ? Math.min(duration, n) : n);
  if(audio.src)audio.currentTime=clamped/1000;
  currentTime=clamped;lastT=performance.now();
  focusLineId = lineId;  // null = resolve the line from the time
  lockedWord = word;     // null = lock onto whatever word is at the playhead
  resetAutoHScroll(true);
  updateDisplay();
}

// Display Update
function updateDisplay(allowAutoScroll = true){
  const cs=currentTime/1000, ds=duration/1000;
  timeDisp.textContent=`${fmt(cs)} / ${fmt(ds)}`;
  const pct = duration>0 ? (currentTime/duration*100) : 0;
  progFill.style.width=pct+'%';
  const knob = $('progress-knob');
  if (knob) knob.style.left = pct+'%';

  // Every line under the playhead is active (several when lines overlap); the primary one drives scrolling and the play button
  const primaryLine = pickLineAt(currentTime);
  const newActiveLineId = primaryLine ? primaryLine.id : null;
  const prevActiveLineId = activeLineId;
  let pendingScrollTop = null;
  let pendingScrollLeft = null;
  let activeWordEl = null;
  let activeWordObj = null;
  let activeRefs = null;

  // Update tracks via cached elements (no per-frame getElementById storm)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const refs = trackEls[line.id];
    if (!refs) continue;
    const isActive = currentTime >= line.startMs && currentTime < line.endMs;

    if (isActive) {
      if (!refs.tr.classList.contains('active')) {
        refs.tr.classList.add('active');
        if (allowAutoScroll && isPlaying && line.id === newActiveLineId) {
          pendingScrollTop = getVerticalScrollTarget(refs.tr, 'nearest');
        }
      }
      if (line.id === newActiveLineId) {
        activeRefs = refs;
      }
      if (refs.pi) {
        refs.pi.style.display='block';
        refs.pi.style.left=((currentTime-line.startMs)/(line.endMs-line.startMs)*100)+'%';
      }
      if (line.words) {
        for (const w of line.words) {
          const we = refs.wordEls[w.id];
          if (!we) continue;
          const isWordAtTime = currentTime>=w.startMs&&currentTime<w.endMs;
          const on = isWordHighlightEnabled && isWordAtTime;
          if (on) we.classList.add('active'); else we.classList.remove('active');
          if (line.id === newActiveLineId && isWordAtTime && (!activeWordObj || w.startMs >= activeWordObj.startMs)) {
            activeWordObj = w;
            activeWordEl = we;
          }
        }
      }
    } else if (refs.tr.classList.contains('active') || refs._wasActive) {
      refs.tr.classList.remove('active');
      if (refs.pi) refs.pi.style.display='none';
      for (const wid in refs.wordEls) refs.wordEls[wid].classList.remove('active');
    }
    refs._wasActive = isActive;
  }

  activeLineId = newActiveLineId;

  // Keep expanded timeline scrolled horizontally to follow active word-blocks / playhead during playback
  if (
    allowAutoScroll &&
    isPlaying &&
    timelineWidthScale > 1 &&
    primaryLine &&
    activeRefs &&
    container &&
    !isTimelineHBarDragging &&
    activeDragPointers.size === 0 &&
    performance.now() >= manualHScrollUntil
  ) {
    const viewW = container.clientWidth || container.getBoundingClientRect().width;
    const maxScrollLeft = Math.max(0, container.scrollWidth - viewW);
    if (viewW > 0 && maxScrollLeft > 0) {
      const lineChanged = newActiveLineId !== prevActiveLineId;
      const wordKey = activeWordObj ? `${newActiveLineId}:${activeWordObj.id}` : null;
      const wordChanged = wordKey !== lastAutoHScrollKey;
      const isWideWord = activeWordEl ? (activeWordEl.getBoundingClientRect().width > viewW * 0.5) : false;

      if (wordKey && !isWideWord && isWordHighlightEnabled) {
        if (lineChanged || wordChanged) {
          const targetLeft = getHorizontalScrollTarget(activeWordEl, activeRefs, primaryLine);
          lastAutoHScrollKey = wordKey;
          if (targetLeft !== null) {
            const isEdgeTarget = targetLeft === 0 || targetLeft === maxScrollLeft;
            const targetMovedEnough =
              lastAutoHScrollTarget === null ||
              Math.abs(targetLeft - lastAutoHScrollTarget) >= 16 ||
              (isEdgeTarget && lastAutoHScrollTarget !== targetLeft);
            const curDiff = Math.abs(targetLeft - container.scrollLeft);
            if ((targetMovedEnough && curDiff > 6) || (wordChanged && curDiff > 24)) {
              pendingScrollLeft = targetLeft;
              lastAutoHScrollTarget = targetLeft;
            }
          }
        }
      } else {
        // Fallback for wide words, disabled word highlight, placeholder lines, or gaps between words
        const playheadX = getPlayheadRelLeft(activeRefs, primaryLine);
        if (playheadX !== null) {
          const leftEdge = container.scrollLeft;
          const rightEdge = leftEdge + viewW;
          const comfortPad = viewW * 0.15;
          if (lineChanged || playheadX < leftEdge + comfortPad || playheadX > rightEdge - comfortPad) {
            const targetLeft = Math.max(0, Math.min(maxScrollLeft, Math.round(playheadX - viewW / 2)));
            const threshold = lineChanged ? 6 : 60;
            const isEdgeTarget = targetLeft === 0 || targetLeft === maxScrollLeft;
            const curDiff = Math.abs(targetLeft - container.scrollLeft);
            const targetDiff = lastAutoHScrollTarget === null ? Infinity : Math.abs(targetLeft - lastAutoHScrollTarget);
            if (curDiff > threshold && (targetDiff >= threshold || (isEdgeTarget && lastAutoHScrollTarget !== targetLeft))) {
              pendingScrollLeft = targetLeft;
              lastAutoHScrollTarget = targetLeft;
              lastAutoHScrollKey = wordKey;
            }
          }
        }
      }
    }
  } else if (allowAutoScroll && isPlaying && timelineWidthScale > 1 && !primaryLine) {
    lastAutoHScrollKey = null;
    lastAutoHScrollTarget = null;
  }

  // Combine vertical and horizontal smooth scroll into a single call so neither cancels the other
  if (pendingScrollTop !== null || pendingScrollLeft !== null) {
    scrollTimelineTo({ top: pendingScrollTop, left: pendingScrollLeft, behavior: 'smooth' });
  }

  // Update track play buttons via cached trackEls only when state actually changed
  if (activeLineId !== lastRenderedActiveId || isPlaying !== lastRenderedPlaying) {
    for (const idKey in trackEls) {
      const refs = trackEls[idKey];
      const btn = refs && refs.tr ? refs.tr.querySelector('.track-play-btn') : null;
      const icon = btn ? btn.querySelector('i') : null;
      if (!icon) continue;
      const isRowActive = String(idKey) === String(activeLineId) && isPlaying;
      icon.className = isRowActive ? 'fas fa-stop' : 'fas fa-play';
      icon.style.fontSize = '9px';
      icon.style.marginLeft = isRowActive ? '0' : '1px';
    }
    lastRenderedActiveId = activeLineId;
    lastRenderedPlaying = isPlaying;
  }
}

// Audio Events
audio.addEventListener('timeupdate',()=>{currentTime=audio.currentTime*1000;updateDisplay();});
audio.addEventListener('play',()=>{isPlaying=true;playBtn.innerHTML='<i class="fas fa-pause"></i>';playBtn.setAttribute('aria-label','Pause');startAudioTick();centerActiveLine();});
audio.addEventListener('pause',()=>{isPlaying=false;playBtn.innerHTML='<i class="fas fa-play"></i>';playBtn.setAttribute('aria-label','Play');cancelAnimationFrame(rafId);});
audio.addEventListener('loadedmetadata',()=>{duration=(Number.isFinite(audio.duration)&&audio.duration>0)?audio.duration*1000:0;updateDisplay();});
audio.addEventListener('durationchange',()=>{if(Number.isFinite(audio.duration)&&audio.duration>0){duration=audio.duration*1000;updateDisplay();}});
audio.addEventListener('ended',()=>{
    if(isSongRepeat){
        audio.currentTime=0;
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
    }else{
        isPlaying=false;
        playBtn.innerHTML='<i class="fas fa-play"></i>';
        playBtn.setAttribute('aria-label','Play');
        updateDisplay();
    }
});

// High-precision ticker for audio (for smooth indicator)
function startAudioTick(){
  const loop=()=>{
    if(!audio.paused){
      currentTime=audio.currentTime*1000;
      // Repeat logic with real audio (line / word loop)
      const jumpTo = repeatJumpTarget(currentTime);
      if (jumpTo !== null) audio.currentTime = jumpTo / 1000;
      updateDisplay();
      rafId=requestAnimationFrame(loop);
    }
  };
  cancelAnimationFrame(rafId);
  rafId=requestAnimationFrame(loop);
}

let lastVolume = 1;
volSlider.oninput=e=>{audio.volume=e.target.value; updateVolumeIcon();};

function updateVolumeIcon() {
    const icon = document.querySelector('.volume-control i');
    if (audio.volume === 0) icon.className = 'fas fa-volume-mute';
    else if (audio.volume < 0.5) icon.className = 'fas fa-volume-down';
    else icon.className = 'fas fa-volume-up';
}

function setVolume(v) {
    audio.volume = Math.max(0, Math.min(1, v));
    volSlider.value = audio.volume;
    updateVolumeIcon();
}

function toggleMute() {
    if (audio.volume > 0) {
        lastVolume = audio.volume;
        setVolume(0);
    } else {
        setVolume(lastVolume || 1);
    }
}

document.querySelector('.volume-control i').onclick = toggleMute;

function toggleRepeat() {
    isRepeat = !isRepeat;
    if(isRepeat) {
        isWordRepeat = false; isSongRepeat = false;
        const l = pickLineAt(currentTime);
        focusLineId = l ? l.id : null; // bind the loop to this line (stays put even when another line overlaps it)
    }
    updateRepeatUI();
}
function toggleRepeatWord() {
    isWordRepeat = !isWordRepeat;
    if(isWordRepeat) { 
        isRepeat = false; 
        isSongRepeat = false; 
        lockedWord = null; // Reset to lock onto current position
    }
    updateRepeatUI();
}
function toggleRepeatSong() {
    isSongRepeat = !isSongRepeat;
    if(isSongRepeat) { isRepeat = false; isWordRepeat = false; }
    updateRepeatUI();
}
function updateRepeatUI() {
    $('btn-repeat').style.color = isRepeat ? 'var(--accent-text)' : '';
    $('btn-repeat-word').style.color = isWordRepeat ? 'var(--accent-text)' : '';
    $('btn-repeat-song').style.color = isSongRepeat ? 'var(--accent-text)' : '';
}

playBtn.onclick=togglePlay;
stopBtn.onclick=stopPlay;
$('btn-repeat').onclick=toggleRepeat;
$('btn-repeat-word').onclick=toggleRepeatWord;
$('btn-repeat-song').onclick=toggleRepeatSong;

// Progress bar: click + drag to seek, hover shows time tooltip
(function initProgressBar() {
  const bar = $('progress-bar'), box = $('progress-container'), tip = $('progress-tooltip');
  if (!bar || !box) return;
  let seeking = false;

  function seekAt(clientX) {
    if (!duration) return;
    const r = bar.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    seekMs(ratio * duration);
  }
  function updateTip(clientX) {
    if (!tip) return;
    const r = bar.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    tip.textContent = fmt(ratio * (duration || 0) / 1000);
    const boxR = box.getBoundingClientRect();
    tip.style.left = Math.max(24, Math.min(boxR.width - 24, clientX - boxR.left)) + 'px';
  }

  // Bind to the whole container for a generous hit area; ratio uses the bar rect
  box.addEventListener('pointerdown', e => {
    if (!duration) return;
    seeking = true;
    box.classList.add('seeking');
    try { box.setPointerCapture(e.pointerId); } catch(err) {}
    seekAt(e.clientX);
    e.preventDefault();
  });
  box.addEventListener('pointermove', e => {
    updateTip(e.clientX);
    if (seeking) seekAt(e.clientX);
  });
  box.addEventListener('pointerup', e => {
    if (seeking) { seekAt(e.clientX); seeking = false; box.classList.remove('seeking'); }
  });
  box.addEventListener('pointercancel', () => { seeking = false; box.classList.remove('seeking'); });
})();

// File Loading
$('btn-load-audio').onclick=()=>$('input-audio').click();

// Direct AIFF-to-WAV converter: parses the AIFF binary format manually
// and re-encodes as a WAV blob. No browser audio API needed.
function convertAiffToWav(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 12) throw new Error('Not a valid AIFF file (too short)');
  const dv = new DataView(arrayBuffer);
  const textDec = (offset, len) => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(dv.getUint8(offset + i));
    return s;
  };

  if (textDec(0, 4) !== 'FORM') throw new Error('Not a valid AIFF file (missing FORM header)');
  const formType = textDec(8, 4);
  if (formType !== 'AIFF' && formType !== 'AIFC') throw new Error('Not a valid AIFF file (expected AIFF or AIFC, got ' + formType + ')');

  let numChannels = 0, numFrames = 0, bitsPerSample = 0, sampleRate = 0, compType = 'NONE';
  let ssndOffset = -1, ssndDataOffset = 0;

  let pos = 12;
  while (pos + 8 <= arrayBuffer.byteLength) {
    const chunkId = textDec(pos, 4);
    const chunkSize = dv.getUint32(pos + 4, false);
    const chunkDataStart = pos + 8;
    if (chunkDataStart + chunkSize > arrayBuffer.byteLength) break;

    if (chunkId === 'COMM') {
      if (chunkSize < 18) throw new Error('Corrupt AIFF COMM chunk');
      numChannels = dv.getInt16(chunkDataStart, false);
      numFrames = dv.getUint32(chunkDataStart + 2, false);
      bitsPerSample = dv.getInt16(chunkDataStart + 6, false);
      sampleRate = parseIeee754Extended(dv, chunkDataStart + 8);
      if (formType === 'AIFC' && chunkSize >= 22) compType = textDec(chunkDataStart + 18, 4);
    } else if (chunkId === 'SSND') {
      if (chunkSize < 8) throw new Error('Corrupt AIFF SSND chunk');
      ssndDataOffset = dv.getUint32(chunkDataStart, false);
      ssndOffset = chunkDataStart + 8 + ssndDataOffset;
    }

    pos = chunkDataStart + chunkSize + (chunkSize & 1);
  }

  if (formType === 'AIFC' && compType !== 'NONE') {
    throw new Error('Compressed AIFC format (' + compType + ') is not supported — please convert to WAV or MP3.');
  }
  if (numChannels <= 0 || numChannels > 32 || !Number.isFinite(sampleRate) || sampleRate <= 0 || sampleRate > 768000 || ssndOffset < 0) {
    throw new Error('AIFF file has invalid or missing COMM/SSND metadata');
  }
  if (![8, 16, 24, 32].includes(bitsPerSample)) {
    throw new Error('Unsupported AIFF bit depth: ' + bitsPerSample);
  }

  const outBitsPerSample = 16;
  const bytesPerOutSample = outBitsPerSample / 8;
  const srcBytesPerSample = bitsPerSample / 8;
  const totalSamples = numFrames * numChannels;
  const wavDataSize = totalSamples * bytesPerOutSample;
  const MAX_WAV_BYTES = 512 * 1024 * 1024;
  if (!Number.isSafeInteger(totalSamples) || wavDataSize < 0 || wavDataSize > MAX_WAV_BYTES || wavDataSize > 0xFFFFFFFF - 36) {
    throw new Error('AIFF decoded size exceeds safe browser memory limits');
  }
  if (ssndOffset + totalSamples * srcBytesPerSample > arrayBuffer.byteLength) {
    throw new Error('AIFF SSND audio data is truncated');
  }
  const wavBuf = new ArrayBuffer(44 + wavDataSize);
  const wv = new DataView(wavBuf);

  const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) wv.setUint8(off + i, str.charCodeAt(i)); };

  // RIFF header
  writeStr(0, 'RIFF');
  wv.setUint32(4, 36 + wavDataSize, true);
  writeStr(8, 'WAVE');
  // fmt
  writeStr(12, 'fmt ');
  wv.setUint32(16, 16, true);
  wv.setUint16(20, 1, true); // PCM
  wv.setUint16(22, numChannels, true);
  wv.setUint32(24, sampleRate, true);
  wv.setUint32(28, sampleRate * numChannels * bytesPerOutSample, true);
  wv.setUint16(32, numChannels * bytesPerOutSample, true);
  wv.setUint16(34, outBitsPerSample, true);
  // data
  writeStr(36, 'data');
  wv.setUint32(40, wavDataSize, true);

  // Convert samples: AIFF is big-endian, WAV is little-endian
  let writePos = 44;

  for (let i = 0; i < totalSamples; i++) {
    const srcPos = ssndOffset + i * srcBytesPerSample;
    let sample;

    if (bitsPerSample === 16) {
      sample = dv.getInt16(srcPos, false); // big-endian
    } else if (bitsPerSample === 24) {
      // Read 24-bit big-endian, convert to 16-bit
      const b0 = dv.getUint8(srcPos);
      const b1 = dv.getUint8(srcPos + 1);
      const b2 = dv.getUint8(srcPos + 2);
      let val = (b0 << 16) | (b1 << 8) | b2;
      if (val & 0x800000) val |= ~0xFFFFFF; // sign extend
      sample = val >> 8; // truncate to 16-bit
    } else if (bitsPerSample === 32) {
      // Read 32-bit big-endian, convert to 16-bit
      sample = dv.getInt32(srcPos, false) >> 16;
    } else if (bitsPerSample === 8) {
      // 8-bit AIFF is signed, scale to 16-bit
      sample = dv.getInt8(srcPos) << 8;
    } else {
      throw new Error('Unsupported AIFF bit depth: ' + bitsPerSample);
    }

    wv.setInt16(writePos, sample, true); // little-endian
    writePos += 2;
  }

  return new Blob([wavBuf], { type: 'audio/wav' });
}

// Parse 80-bit IEEE 754 extended precision float (used for AIFF sample rate)
function parseIeee754Extended(dv, offset) {
  const exponent = ((dv.getUint8(offset) & 0x7F) << 8) | dv.getUint8(offset + 1);
  const sign = dv.getUint8(offset) & 0x80 ? -1 : 1;
  let mantissa = 0;
  for (let i = 0; i < 8; i++) {
    mantissa = mantissa * 256 + dv.getUint8(offset + 2 + i);
  }
  if (exponent === 0 && mantissa === 0) return 0;
  if (exponent === 0x7FFF) return sign * Infinity;
  const f = sign * Math.pow(2, exponent - 16383 - 63) * mantissa;
  return Math.round(f);
}


function handleAudioFile(f, isRestore = false, persistLastAudio = false) {
  if(f){
    const key = getAudioKeyForFile(f);
    const wasCached = audioFileCache.has(key);
    lastAudioFile = f;
    audioFileCache.set(key, f);
    if (!isRestore || persistLastAudio) saveFileToDB('lastAudio', f);
    if (!isRestore || !wasCached) saveFileToDB(HISTORY_AUDIO_PREFIX + key, f);

    clearAudioSource({ resetDuration: true });
    const seq = audioLoadSeq;
    audioKey = key;
    
    if (!isRestore) {
        audioFilename = f.name.replace(/\.[^/.]+$/, "");
        originalFilename = audioFilename; // Audio always takes priority for naming
        audioFullname = f.name;
    } else if (!audioFilename) {
        // Safety for restore if session string data was lost but DB file exists
        audioFilename = f.name.replace(/\.[^/.]+$/, "");
        originalFilename = audioFilename;
        audioFullname = f.name;
    } else if (history[histIdx] && !history[histIdx].audioKey && history[histIdx].audioFull === audioFullname) {
        // Backfill legacy snapshot key so subsequent lyric-only undos do not reload audio
        history[histIdx].audioKey = key;
        saveSession();
    }

    updateFileUI();

    const reader = new FileReader();
    reader.onload = async (event) => {
      if (seq !== audioLoadSeq) return;
      const arrayBuffer = event.target.result;
      // Clear cache and buffer immediately
      waveformCache.clear();
      audioBuffer = null;

      const ext = f.name.split('.').pop().toLowerCase();
      const isAiff = (ext === 'aif' || ext === 'aiff');

      if (isAiff) {
        // AIFF is not natively playable/decodable in most browsers.
        // We parse the binary format directly and convert to WAV.
        try {
          const wavBlob = convertAiffToWav(arrayBuffer);
          if (seq !== audioLoadSeq) return;
          if (isPlaying) stopPlay();
          revokeAudioObjectUrl();
          const url = URL.createObjectURL(wavBlob);
          audio.src = url;
          audio.load();
          updateFileUI();

          // Decode the converted WAV for waveform display
          const wavBuffer = await wavBlob.arrayBuffer();
          if (seq !== audioLoadSeq) return;
          decodeAudioForWaveform(wavBuffer, seq);
        } catch (e) {
          if (seq !== audioLoadSeq) return;
          console.error("AIFF convert failed:", e);
          showToast("Failed to convert AIFF file: " + e.message + " — please convert the audio to MP3 or WAV.", 'error', 5000);
          clearAudioSource({ resetDuration: true });
          audioFilename = "";
          audioFullname = "";
          updateFileUI();
          renderTimeline();
        }
      } else {
        // Standard path for natively supported formats
        if (isPlaying) stopPlay();
        revokeAudioObjectUrl();
        const blob = new Blob([arrayBuffer], { type: f.type || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        isRestoringAudio = !!isRestore;
        audio.src = url;
        audio.load();
        updateFileUI();

        // Decode audio for waveform
        decodeAudioForWaveform(arrayBuffer, seq);
      }
      if (!isRestore) pushHistory();
    };
    reader.onerror = () => {
      if (seq !== audioLoadSeq) return;
      console.error("Error reading audio file");
      showToast("Failed to read audio file.", 'error', 4500);
      clearAudioSource({ resetDuration: true });
      audioFilename = "";
      audioFullname = "";
      updateFileUI();
    };
    reader.readAsArrayBuffer(f);
  }
}
$('input-audio').onchange=e=>{
  handleAudioFile(e.target.files[0]);
  e.target.value = ""; 
};

// Handle audio errors (Chromium PTS issues, corrupt FLAC, etc.)
audio.onerror = () => {
  if (!audio.src || audio.src === "" || audio.src === window.location.href) return; // Ignore intentional ejects
  const err = audio.error;
  let msg = "Audio error occurred";
  let details = "";
  if (err) {
    if (isRestoringAudio && audio.src.startsWith('blob:') && (err.code === 4 || err.code === 2)) {
        console.warn("Restored audio Blob URL expired or invalid. Ignoring error.");
        return;
    }

    switch (err.code) {
      case 1: msg = "Audio fetching process aborted."; break;
      case 2: msg = "Network error while loading audio."; break;
      case 3: 
        msg = "Audio error occurred: PipelineStatus::DEMUXER_ERROR_COULD_NOT_PARSE: FFmpegDemuxer: PTS is not defined (Corrupt FLAC/Audio file)."; 
        break;
      case 4: msg = "Audio format not supported by this browser."; break;
    }
    details = err.message ? `\nBrowser Details: ${err.message}` : "";
    console.error("Audio Error Code:", err.code, "Message:", err.message);
  } else {
      return; 
  }
  
  showToast(`${msg} — please convert the audio to a standard MP3/WAV, or try Firefox.`, 'error', 6000);
  console.warn('Audio error details:', details);

  // Revert UI since audio failed
  clearAudioSource({ resetDuration: true });
  audioFilename = "";
  audioFullname = "";
  updateFileUI();
  renderTimeline(); // clears stale waveforms or restores empty-state placeholder
};
$('btn-load-lyrics').onclick=()=>$('input-lyrics').click();
function handleLyricsFile(f) {
  if(!f) return;
  stopPlay();

  const r=new FileReader();
  r.onload=ev=>{
    const content = ev.target.result;
    const fmt=detectFormat(f.name, content);
    lastImportFormat = fmt;
    
    const segments = detectSegments(content, fmt);
    if (segments.length > 1) {
        showImportSegmentsModal(segments, fmt, f);
        return;
    }
    
    processImportedContent(content, fmt, f);
  };
  r.readAsText(f);
}

let pendingSegments = [];
let pendingFormat = '';
let pendingFile = null;

function showImportSegmentsModal(segments, format, file) {
    pendingSegments = segments;
    pendingFormat = format;
    pendingFile = file;
    const list = $('import-segments-list');
    list.innerHTML = '';
    
    // Auto-select logic for initial state
    let maxLines = -1, primaryIdx = 0;
    let minLines = Infinity, refIdx = -1;
    const parsed = segments.map(seg => parseContent(seg, format));

    parsed.forEach((cues, i) => {
        if (cues.length > maxLines) { maxLines = cues.length; primaryIdx = i; }
    });
    parsed.forEach((cues, i) => {
        if (i !== primaryIdx && cues.length < minLines && cues.length > 0) { minLines = cues.length; refIdx = i; }
    });

    segments.forEach((seg, i) => {
        const cues = parsed[i];
        const div = document.createElement('div');
        div.className = 'segment-item';
        div.style = 'display:grid; grid-template-columns: 1fr 60px 60px 70px; gap:10px; align-items:center; padding:10px 12px; background:var(--bg-dark); border:1px solid var(--border); border-radius:8px;';
        
        div.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:2px; cursor:pointer; flex:1;" onclick="applyImportSegment(${i})">
                <span style="font-weight:600; font-size:13px; color:var(--text-main);">Segment ${i+1}</span>
                <span style="font-size:11px; color:var(--text-muted);">${cues.length} lines detected</span>
            </div>
            <div style="text-align:center;"><input type="radio" name="seg-primary" value="${i}" ${i===primaryIdx?'checked':''}></div>
            <div style="text-align:center;"><input type="radio" name="seg-ref" value="${i}" ${i===refIdx?'checked':''}></div>
            <div style="text-align:center; padding-left:10px;">
                <button class="btn btn-sm" style="padding: 4px 8px; font-size:10px;" onclick="applyImportSegment(${i})" title="Quick Load this segment only">Load</button>
            </div>
        `;
        list.appendChild(div);
    });
    
    $('import-segments-modal').style.display = 'flex';
}

function applyImportSegment(index) {
    const content = index === -1 ? pendingSegments.join('\n\n') : pendingSegments[index];
    processImportedContent(content, pendingFormat, pendingFile);
    $('import-segments-modal').style.display = 'none';
    pendingFile = null;
}

function processImportedContent(content, fmt, fileObj = null) {
    if (fileObj) {
        lastLyricsFile = fileObj;
        saveFileToDB('lastLyrics', fileObj);
        lyricsFullname = fileObj.name;
        lyricsFilename = fileObj.name.replace(/\.(applejson|lyricsfile)\.(json|yaml|yml)$/i, '').replace(/\.[^/.]+$/, "");
        
        // Update name if no audio is present or if we are using the default "lyrics" name
        if (!audioFilename || originalFilename === 'lyrics') {
            originalFilename = lyricsFilename;
        }
        updateFileUI();
    }

    lines=parseContent(content,fmt);
    const meta = parseMetadata(content, fmt);
    if (window.appMetadata) {
        const fields = ['title', 'artist', 'album', 'language', 'author', 'by', 'lyricist', 'offset', 'copyright', 'itunesTiming', 'leadingSilence', 'agents', 'songwriters', 'lyricOffset', 'audioRole', 'translations', 'transliterations'];
        fields.forEach(f => {
            if (meta[f] !== undefined && meta[f] !== null && meta[f] !== '') {
                window.appMetadata[f] = meta[f];
            }
        });
        if (typeof window.saveAppMetadata === 'function') {
            window.saveAppMetadata();
        }
    }
    autoFillWords(lines);
    normalizeLines(lines);
    let wid=1; lines.forEach(l=>{if(l.words)l.words.forEach(w=>w.id=wid++);});
    
    // Always calculate a reasonable project duration if no audio is loaded
    if(!audio.src){
      if(meta.durationMs > 0) duration = meta.durationMs;
      else if(lines.length) duration = lines[lines.length-1].endMs + 2000;
    }
    
    pushHistory();
    renderTimeline();
    updateDisplay();
}

$('import-segments-all').onclick = () => applyImportSegment(-1);
$('import-segments-close-top').onclick = () => {
    $('import-segments-modal').style.display = 'none';
    pendingFile = null;
};

$('import-segments-smart').onclick = () => {
    const pRadio = document.querySelector('input[name="seg-primary"]:checked');
    const rRadio = document.querySelector('input[name="seg-ref"]:checked');
    
    if (!pRadio || !rRadio) return showToast("Select both a Primary and a Reference segment.", 'warning');
    
    const pIdx = parseInt(pRadio.value);
    const rIdx = parseInt(rRadio.value);
    
    if (pIdx === rIdx) return showToast("Primary and Reference segments must be different.", 'warning');
    
    const primaryCues = parseContent(pendingSegments[pIdx], pendingFormat);
    const refCues = parseContent(pendingSegments[rIdx], pendingFormat);
    
    if (primaryCues.length <= refCues.length) {
        return showToast(`Primary segment (${primaryCues.length} lines) should have more lines than Reference (${refCues.length} lines) to merge correctly.`, 'warning', 4500);
    }

    // Similarity Check
    const getWords = (cs) => cs.map(c => c.text).join(' ').toLowerCase().split(/\s+/).filter(w => w.length > 3);
    const pWords = new Set(getWords(primaryCues));
    const rWords = getWords(refCues);
    if (pWords.size > 0 && rWords.length > 0) {
        const matches = rWords.filter(w => pWords.has(w)).length;
        const ratio = matches / rWords.length;
        if (ratio < 0.2) {
            if (!confirm(`Warning: Selected segments have very low text similarity (${Math.round(ratio*100)}%). They might be different languages or unrelated tracks. Continue anyway?`)) return;
        }
    }

    if (!audio.src) {
        duration = getFallbackDurationFromLines();
    }
    const prevLinesBackup = lines;
    const prevFull = lyricsFullname, prevFn = lyricsFilename, prevOrig = originalFilename, prevFmt = lastImportFormat;
    lines = primaryCues;
    autoFillWords(lines);
    ensureUniqueWordIds(lines);
    if (smartToolMode === 'merge') {
        applySmartMergeFromCues(refCues, pendingFormat);
    } else if (smartToolMode === 'replace') {
        applySmartReplaceTextFromCues(refCues, pendingFormat);
    } else if (smartToolMode === 'combined') {
        applyCombinedSmartMergeFromCues(refCues, pendingFormat);
    }
    if (lines === prevLinesBackup) {
        lyricsFullname = prevFull; lyricsFilename = prevFn; originalFilename = prevOrig; lastImportFormat = prevFmt;
    }

    $('import-segments-modal').style.display = 'none';
    pendingFile = null;
};

$('input-lyrics').onchange=e=>{
  handleLyricsFile(e.target.files[0]);
  e.target.value = "";
};

// ── Load Embedded Lyrics from Audio File (MP3 ID3v2/Lyrics3, FLAC, M4A/MP4, OGG/Opus, WAV, AIFF) ──
function removeId3Unsync(u8) {
  let count = 0;
  for (let i = 0; i < u8.length - 1; i++) {
    if (u8[i] === 0xFF && u8[i + 1] === 0x00) count++;
  }
  if (count === 0) return u8;
  const out = new Uint8Array(u8.length - count);
  let w = 0;
  for (let i = 0; i < u8.length; i++) {
    out[w++] = u8[i];
    if (u8[i] === 0xFF && i + 1 < u8.length && u8[i + 1] === 0x00) i++;
  }
  return out;
}

function decodeId3Bytes(bytes, enc, fallbackEndian = 'le') {
  if (!bytes || bytes.length === 0) return '';
  if (enc === 3) {
    return new TextDecoder('utf-8').decode(bytes);
  }
  if (enc === 2) {
    const evenLen = bytes.length - (bytes.length % 2);
    return new TextDecoder('utf-16be').decode(bytes.subarray(0, evenLen));
  }
  if (enc === 1) {
    let sub = bytes;
    let endian = fallbackEndian;
    if (sub.length >= 2) {
      if (sub[0] === 0xFE && sub[1] === 0xFF) {
        endian = 'be';
        sub = sub.subarray(2);
      } else if (sub[0] === 0xFF && sub[1] === 0xFE) {
        endian = 'le';
        sub = sub.subarray(2);
      }
    }
    const evenLen = sub.length - (sub.length % 2);
    return new TextDecoder(endian === 'be' ? 'utf-16be' : 'utf-16le').decode(sub.subarray(0, evenLen));
  }
  // enc === 0 (ISO-8859-1, with UTF-8 auto-detection for non-compliant taggers)
  let hasHigh = false;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) { hasHigh = true; break; }
  }
  if (hasHigh) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {}
  }
  return new TextDecoder('latin1').decode(bytes);
}

function readId3NullTerminated(u8, startOffset, enc, fallbackEndian = 'le') {
  if (enc === 1 || enc === 2) {
    let endian = enc === 2 ? 'be' : fallbackEndian;
    if (enc === 1 && startOffset + 1 < u8.length) {
      if (u8[startOffset] === 0xFE && u8[startOffset + 1] === 0xFF) endian = 'be';
      else if (u8[startOffset] === 0xFF && u8[startOffset + 1] === 0xFE) endian = 'le';
    }
    let p = startOffset;
    while (p + 1 < u8.length) {
      if (u8[p] === 0 && u8[p + 1] === 0) {
        return {
          text: decodeId3Bytes(u8.subarray(startOffset, p), enc, endian),
          nextPos: p + 2,
          endian
        };
      }
      p += 2;
    }
    return {
      text: decodeId3Bytes(u8.subarray(startOffset), enc, endian),
      nextPos: u8.length,
      endian
    };
  }
  let p = startOffset;
  while (p < u8.length && u8[p] !== 0) p++;
  return {
    text: decodeId3Bytes(u8.subarray(startOffset, p), enc, fallbackEndian),
    nextPos: Math.min(u8.length, p + 1),
    endian: fallbackEndian
  };
}

function syltEntriesToLrc(entries) {
  const cleaned = entries.filter(e => e && typeof e.timeMs === 'number' && isFinite(e.timeMs) && e.timeMs >= 0);
  if (!cleaned.length) return '';

  // Detect whether SYLT entries represent word/syllable tokens separated by '\n' or full lines
  const withNewline = cleaned.filter(e => /\r|\n/.test(e.text)).length;
  const isWordLevel = cleaned.length > 2 && withNewline > 0 && withNewline < cleaned.length * 0.85;

  if (!isWordLevel) {
    return cleaned
      .map(e => ({ text: e.text.replace(/[\r\n]+/g, ' ').trim(), timeMs: e.timeMs }))
      .filter(e => e.text.length > 0 || cleaned.length > 1)
      .map(e => `[${msToLrc(e.timeMs)}]${e.text}`)
      .join('\n');
  }

  // Group word/syllable tokens into lines whenever a token begins with (or contains) a newline
  const lrcLines = [];
  let currentTokens = [];
  const flushLine = () => {
    const valid = currentTokens.filter(t => t.text.trim().length > 0);
    if (valid.length > 0) {
      const lineStart = valid[0].timeMs;
      const body = valid.map(t => `<${msToLrc(t.timeMs)}>${t.text.trim()}`).join(' ');
      lrcLines.push(`[${msToLrc(lineStart)}]${body}`);
    }
    currentTokens = [];
  };

  cleaned.forEach(entry => {
    const raw = entry.text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const parts = raw.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) flushLine();
      if (part.trim().length > 0) {
        currentTokens.push({ text: part, timeMs: entry.timeMs });
      }
    });
  });
  flushLine();
  return lrcLines.join('\n');
}

function scoreEmbeddedLyricsCandidate(rawText, tagName = '') {
  const cleaned = String(rawText == null ? '' : rawText)
    .replace(/\uFEFF/g, '')
    .replace(/\0+/g, '')
    .trim();
  if (!cleaned) return null;

  const upperTag = tagName.toUpperCase();
  let score = 20;
  if (/<(\w+:)?tt[\s>]/i.test(cleaned) || (cleaned.startsWith('{') && typeof isAppleJSONContent === 'function' && isAppleJSONContent(cleaned))) {
    score = 55;
  } else if (/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(cleaned) || ((cleaned.includes('version:') || cleaned.includes('lyricsfile')) && cleaned.includes('words:'))) {
    score = 52;
  } else if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(cleaned) || /^WEBVTT\b/i.test(cleaned) || /\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(cleaned)) {
    score = 44;
  }
  if (upperTag.includes('SYLT') || upperTag.includes('SYNCED') || upperTag.includes('ELRC') || upperTag.includes('TTML')) score += 4;
  else if (upperTag.includes('USLT') || upperTag === 'LYRICS' || upperTag.includes('©LYR')) score += 2;

  return { text: cleaned, tagName, score };
}

function extractLyricsCandidatesFromID3v2(u8) {
  const candidates = [];
  if (!u8 || u8.length < 10) return candidates;
  if (u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) return candidates; // "ID3"

  const ver = u8[3];
  const flags = u8[5];
  if (ver < 2 || ver > 4) return candidates;

  const tagSize = ((u8[6] & 0x7F) << 21) | ((u8[7] & 0x7F) << 14) | ((u8[8] & 0x7F) << 7) | (u8[9] & 0x7F);
  let body = u8.subarray(10, Math.min(u8.length, 10 + tagSize));
  if ((flags & 0x80) && ver <= 3) {
    body = removeId3Unsync(body);
  }

  let pos = 0;
  if (flags & 0x40) {
    if (body.length < 4) return candidates;
    if (ver === 4) {
      const extSz = ((body[0] & 0x7F) << 21) | ((body[1] & 0x7F) << 14) | ((body[2] & 0x7F) << 7) | (body[3] & 0x7F);
      pos += Math.max(4, extSz);
    } else if (ver === 3) {
      const extSz = ((body[0] << 24) >>> 0) + (body[1] << 16) + (body[2] << 8) + body[3];
      pos += 4 + extSz;
    }
  }

  const hdrLen = ver === 2 ? 6 : 10;
  const allowedTxxx = new Set(['LYRICS', 'SYNCEDLYRICS', 'SYNCED_LYRICS', 'SYNCED LYRICS', 'UNSYNCEDLYRICS', 'UNSYNCED_LYRICS', 'UNSYNCED LYRICS', 'LRC', 'ELRC', 'TTML']);

  while (pos + hdrLen <= body.length) {
    if (body[pos] === 0) break;
    let frameId = '';
    let frameSize = 0;
    let f2 = 0;

    if (ver === 2) {
      frameId = String.fromCharCode(body[pos], body[pos + 1], body[pos + 2]);
      frameSize = (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5];
      pos += 6;
    } else {
      frameId = String.fromCharCode(body[pos], body[pos + 1], body[pos + 2], body[pos + 3]);
      const b4 = body[pos + 4], b5 = body[pos + 5], b6 = body[pos + 6], b7 = body[pos + 7];
      if (ver === 4 && !((b4 | b5 | b6 | b7) & 0x80)) {
        frameSize = (b4 << 21) | (b5 << 14) | (b6 << 7) | b7;
      } else {
        frameSize = ((b4 << 24) >>> 0) + (b5 << 16) + (b6 << 8) + b7;
      }
      f2 = body[pos + 9];
      pos += 10;
    }

    if (!/^[A-Z0-9]{3,4}$/.test(frameId) || frameSize <= 0) break;
    const endPos = Math.min(body.length, pos + frameSize);
    let fData = body.subarray(pos, endPos);
    pos = endPos;

    if (ver === 3) {
      if (f2 & 0xC0) continue; // compressed/encrypted
      if ((f2 & 0x20) && fData.length > 1) fData = fData.subarray(1);
    } else if (ver === 4) {
      if (f2 & 0x0C) continue; // compressed/encrypted
      if ((f2 & 0x40) && fData.length > 1) fData = fData.subarray(1);
      if ((f2 & 0x01) && fData.length > 4) fData = fData.subarray(4);
      if ((f2 & 0x02) || (flags & 0x80)) fData = removeId3Unsync(fData);
    }

    if (frameId === 'USLT' || frameId === 'ULT') {
      if (fData.length < 5) continue;
      const enc = fData[0];
      const descInfo = readId3NullTerminated(fData, 4, enc, 'le');
      const lyricsText = decodeId3Bytes(fData.subarray(descInfo.nextPos), enc, descInfo.endian);
      const cand = scoreEmbeddedLyricsCandidate(lyricsText, 'ID3 USLT');
      if (cand) candidates.push(cand);
    } else if (frameId === 'SYLT' || frameId === 'SLT') {
      if (fData.length < 7) continue;
      const enc = fData[0];
      const timeFmt = fData[4];
      if (timeFmt !== 2) continue; // 2 = milliseconds
      const descInfo = readId3NullTerminated(fData, 6, enc, 'le');
      let p = descInfo.nextPos;
      const entries = [];
      const dv = new DataView(fData.buffer, fData.byteOffset, fData.byteLength);
      while (p < fData.length) {
        const tok = readId3NullTerminated(fData, p, enc, descInfo.endian);
        p = tok.nextPos;
        if (p + 4 > fData.length) break;
        const timeMs = dv.getUint32(p, false);
        p += 4;
        entries.push({ text: tok.text, timeMs });
      }
      const lrcStr = syltEntriesToLrc(entries);
      const cand = scoreEmbeddedLyricsCandidate(lrcStr, 'ID3 SYLT');
      if (cand) candidates.push(cand);
    } else if (frameId === 'TXXX' || frameId === 'TXX') {
      if (fData.length < 3) continue;
      const enc = fData[0];
      const descInfo = readId3NullTerminated(fData, 1, enc, 'le');
      const key = descInfo.text.replace(/\0+/g, '').trim().toUpperCase();
      if (allowedTxxx.has(key)) {
        const val = decodeId3Bytes(fData.subarray(descInfo.nextPos), enc, descInfo.endian);
        const cand = scoreEmbeddedLyricsCandidate(val, `ID3 TXXX:${key}`);
        if (cand) candidates.push(cand);
      }
    }
  }
  return candidates;
}

function extractLyricsCandidatesFromVorbisComments(u8, offset = 0) {
  const candidates = [];
  if (!u8 || offset + 8 > u8.length) return candidates;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let pos = offset;
  const vendorLen = dv.getUint32(pos, true);
  pos += 4 + vendorLen;
  if (pos + 4 > u8.length) return candidates;
  const numComments = dv.getUint32(pos, true);
  pos += 4;

  const utf8 = new TextDecoder('utf-8');
  const allowedKeys = new Set(['SYNCEDLYRICS', 'SYNCED_LYRICS', 'SYNCED LYRICS', 'LYRICS', 'ELRC', 'LRC', 'TTML', 'UNSYNCEDLYRICS', 'UNSYNCED_LYRICS', 'UNSYNCED LYRICS']);

  for (let i = 0; i < numComments && pos + 4 <= u8.length; i++) {
    const len = dv.getUint32(pos, true);
    pos += 4;
    if (len <= 0 || pos + len > u8.length) {
      pos += Math.max(0, len);
      continue;
    }
    const str = utf8.decode(u8.subarray(pos, pos + len));
    pos += len;
    const eq = str.indexOf('=');
    if (eq > 0) {
      const key = str.slice(0, eq).trim().toUpperCase();
      if (allowedKeys.has(key)) {
        const val = str.slice(eq + 1);
        const cand = scoreEmbeddedLyricsCandidate(val, key);
        if (cand) candidates.push(cand);
      }
    }
  }
  return candidates;
}

function extractLyricsCandidatesFromOgg(u8) {
  const candidates = [];
  const packets = [];
  let currentParts = [];
  let totalPartsLen = 0;
  let pos = 0;

  while (pos + 27 <= u8.length && packets.length < 12) {
    if (u8[pos] !== 0x4F || u8[pos + 1] !== 0x67 || u8[pos + 2] !== 0x67 || u8[pos + 3] !== 0x53) break; // "OggS"
    const numSegs = u8[pos + 26];
    if (pos + 27 + numSegs > u8.length) break;
    let dataPos = pos + 27 + numSegs;

    for (let i = 0; i < numSegs; i++) {
      const segLen = u8[pos + 27 + i];
      if (dataPos + segLen > u8.length) return candidates;
      if (segLen > 0) {
        currentParts.push(u8.subarray(dataPos, dataPos + segLen));
        totalPartsLen += segLen;
        dataPos += segLen;
      }
      if (segLen < 255) {
        const pkt = new Uint8Array(totalPartsLen);
        let off = 0;
        for (const p of currentParts) { pkt.set(p, off); off += p.length; }
        packets.push(pkt);
        currentParts = [];
        totalPartsLen = 0;
        if (packets.length >= 12) break;
      }
    }
    pos = dataPos;
  }

  for (const pkt of packets) {
    // Vorbis comment header: 0x03 + "vorbis"
    if (pkt.length > 15 && pkt[0] === 0x03 &&
        pkt[1] === 0x76 && pkt[2] === 0x6F && pkt[3] === 0x72 && pkt[4] === 0x62 && pkt[5] === 0x69 && pkt[6] === 0x73) {
      candidates.push(...extractLyricsCandidatesFromVorbisComments(pkt, 7));
    }
    // Opus comment header: "OpusTags"
    if (pkt.length > 16 &&
        pkt[0] === 0x4F && pkt[1] === 0x70 && pkt[2] === 0x75 && pkt[3] === 0x73 &&
        pkt[4] === 0x54 && pkt[5] === 0x61 && pkt[6] === 0x67 && pkt[7] === 0x73) {
      candidates.push(...extractLyricsCandidatesFromVorbisComments(pkt, 8));
    }
  }
  return candidates;
}

function extractLyricsCandidatesFromMP4Box(u8, start = 0, end = u8.length) {
  const candidates = [];
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const readFourCC = (off) => String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  const allowedFreeform = new Set(['LYRICS', 'SYNCEDLYRICS', 'SYNCED_LYRICS', 'SYNCED LYRICS', 'UNSYNCEDLYRICS', 'UNSYNCED_LYRICS', 'UNSYNCED LYRICS', 'LRC', 'ELRC', 'TTML']);

  function decodeMp4DataAtom(boxStart, boxEnd) {
    let p = boxStart;
    while (p + 8 <= boxEnd) {
      let sz = dv.getUint32(p, false);
      const tp = readFourCC(p + 4);
      let hdr = 8;
      if (sz === 1 && p + 16 <= boxEnd) {
        sz = dv.getUint32(p + 8, false) * 4294967296 + dv.getUint32(p + 12, false);
        hdr = 16;
      } else if (sz === 0) {
        sz = boxEnd - p;
      }
      if (sz < hdr || p + sz > boxEnd) break;
      if (tp === 'data' && sz > hdr + 8) {
        const typeInd = dv.getUint32(p + hdr, false);
        const payload = u8.subarray(p + hdr + 8, p + sz);
        if (typeInd === 2 || (payload.length >= 2 && payload[0] === 0xFE && payload[1] === 0xFF)) {
          const sub = (payload[0] === 0xFE && payload[1] === 0xFF) ? payload.subarray(2) : payload;
          return new TextDecoder('utf-16be').decode(sub.subarray(0, sub.length - (sub.length % 2)));
        }
        if (payload.length >= 2 && payload[0] === 0xFF && payload[1] === 0xFE) {
          const sub = payload.subarray(2);
          return new TextDecoder('utf-16le').decode(sub.subarray(0, sub.length - (sub.length % 2)));
        }
        return new TextDecoder('utf-8').decode(payload);
      }
      p += sz;
    }
    return '';
  }

  function walk(s, e, parentType, depth) {
    if (depth > 16) return;
    let p = s;
    while (p + 8 <= e) {
      let sz = dv.getUint32(p, false);
      const tp = readFourCC(p + 4);
      let hdr = 8;
      if (sz === 1 && p + 16 <= e) {
        sz = dv.getUint32(p + 8, false) * 4294967296 + dv.getUint32(p + 12, false);
        hdr = 16;
      } else if (sz === 0) {
        sz = e - p;
      }
      if (sz < hdr || p + sz > e) break;
      const childEnd = p + sz;

      if (parentType === 'ilst') {
        if (tp === '\xA9lyr' || tp === 'lyr ' || tp === 'lrc ') {
          const txt = decodeMp4DataAtom(p + hdr, childEnd);
          const cand = scoreEmbeddedLyricsCandidate(txt, 'MP4 ©lyr');
          if (cand) candidates.push(cand);
        } else if (tp === '----') {
          let nameStr = '';
          let q = p + hdr;
          while (q + 8 <= childEnd) {
            const csz = dv.getUint32(q, false);
            const ctp = readFourCC(q + 4);
            if (csz < 8 || q + csz > childEnd) break;
            if (ctp === 'name' && csz > 12) {
              nameStr = new TextDecoder('utf-8').decode(u8.subarray(q + 12, q + csz)).replace(/\0+/g, '').trim().toUpperCase();
            }
            q += csz;
          }
          if (allowedFreeform.has(nameStr)) {
            const txt = decodeMp4DataAtom(p + hdr, childEnd);
            const cand = scoreEmbeddedLyricsCandidate(txt, `MP4 ----:${nameStr}`);
            if (cand) candidates.push(cand);
          }
        }
      } else if (
        (tp === 'moov' && parentType === '') ||
        (tp === 'udta' && parentType === 'moov') ||
        (tp === 'ilst' && (parentType === 'meta' || parentType === 'udta'))
      ) {
        walk(p + hdr, childEnd, tp, depth + 1);
      } else if (tp === 'meta' && (parentType === 'udta' || parentType === 'moov')) {
        const innerStart = (p + hdr + 4 <= childEnd && dv.getUint32(p + hdr, false) === 0) ? (p + hdr + 4) : (p + hdr);
        walk(innerStart, childEnd, 'meta', depth + 1);
      }
      p += sz;
    }
  }

  walk(start, end, '', 0);
  return candidates;
}

async function extractEmbeddedLyricsFromAudio(file) {
  if (!file || typeof file.slice !== 'function') return null;
  const fileSize = file.size || 0;
  if (fileSize < 12) return null;

  const candidates = [];
  const headBuf = await file.slice(0, Math.min(fileSize, 64)).arrayBuffer();
  const headU8 = new Uint8Array(headBuf);
  const headDv = new DataView(headBuf);
  const ascii = (off, len) => {
    let s = '';
    for (let i = 0; i < len && off + i < headU8.length; i++) s += String.fromCharCode(headU8[off + i]);
    return s;
  };

  let postId3Offset = 0;

  // 1. Check leading ID3v2 header (MP3, or ID3-prefixed FLAC/AAC)
  if (ascii(0, 3) === 'ID3' && headU8.length >= 10) {
    const id3Flags = headU8[5];
    const id3Size = ((headU8[6] & 0x7F) << 21) | ((headU8[7] & 0x7F) << 14) | ((headU8[8] & 0x7F) << 7) | (headU8[9] & 0x7F);
    const totalId3 = Math.min(fileSize, 32 * 1024 * 1024, 10 + id3Size + ((id3Flags & 0x10) ? 10 : 0));
    const id3Buf = await file.slice(0, totalId3).arrayBuffer();
    candidates.push(...extractLyricsCandidatesFromID3v2(new Uint8Array(id3Buf)));
    postId3Offset = totalId3;
  }

  // Re-read magic after optional leading ID3v2
  let postMagic = ascii(0, 4);
  if (postId3Offset > 0 && postId3Offset + 12 <= fileSize) {
    const pBuf = await file.slice(postId3Offset, postId3Offset + 12).arrayBuffer();
    const pU8 = new Uint8Array(pBuf);
    postMagic = String.fromCharCode(pU8[0], pU8[1], pU8[2], pU8[3]);
  }

  // 2. FLAC ("fLaC") metadata blocks
  if (postMagic === 'fLaC') {
    let pos = postId3Offset + 4;
    let guard = 0;
    while (pos + 4 <= fileSize && guard++ < 64) {
      const hdrBuf = await file.slice(pos, pos + 4).arrayBuffer();
      const hdrU8 = new Uint8Array(hdrBuf);
      const isLast = (hdrU8[0] & 0x80) !== 0;
      const blockType = hdrU8[0] & 0x7F;
      const blockLen = (hdrU8[1] << 16) | (hdrU8[2] << 8) | hdrU8[3];
      pos += 4;
      if (blockType > 126 || pos + blockLen > fileSize) break;
      if (blockType === 4 && blockLen > 0 && blockLen <= 16 * 1024 * 1024) {
        const vcBuf = await file.slice(pos, pos + blockLen).arrayBuffer();
        candidates.push(...extractLyricsCandidatesFromVorbisComments(new Uint8Array(vcBuf), 0));
      }
      pos += blockLen;
      if (isLast) break;
    }
  }

  // 3. OGG Vorbis / OGG Opus ("OggS")
  if (ascii(0, 4) === 'OggS') {
    const oggBuf = await file.slice(0, Math.min(fileSize, 2 * 1024 * 1024)).arrayBuffer();
    candidates.push(...extractLyricsCandidatesFromOgg(new Uint8Array(oggBuf)));
  }

  // 4. RIFF WAVE / FORM AIFF chunks (skips huge PCM audio chunks in O(1) via file.slice)
  const topMagic = ascii(0, 4);
  const subType = ascii(8, 4);
  if ((topMagic === 'RIFF' && subType === 'WAVE') || (topMagic === 'FORM' && (subType === 'AIFF' || subType === 'AIFC'))) {
    const littleEndian = topMagic === 'RIFF';
    let pos = 12;
    let guard = 0;
    while (pos + 8 <= fileSize && guard++ < 128) {
      const chHdr = await file.slice(pos, pos + 12).arrayBuffer();
      const chU8 = new Uint8Array(chHdr);
      const chDv = new DataView(chHdr);
      const chId = String.fromCharCode(chU8[0], chU8[1], chU8[2], chU8[3]);
      const chSize = chDv.getUint32(4, littleEndian);
      const dataStart = pos + 8;
      if (dataStart + chSize > fileSize) break;

      if ((chId.toUpperCase() === 'ID3 ' || chId.toUpperCase() === 'ID3\0') && chSize >= 10 && chSize <= 16 * 1024 * 1024) {
        const id3Buf = await file.slice(dataStart, dataStart + chSize).arrayBuffer();
        candidates.push(...extractLyricsCandidatesFromID3v2(new Uint8Array(id3Buf)));
      } else if (littleEndian && chId === 'LIST' && chSize >= 12 && chSize <= 4 * 1024 * 1024) {
        const listType = chU8.length >= 12 ? String.fromCharCode(chU8[8], chU8[9], chU8[10], chU8[11]) : '';
        if (listType === 'INFO') {
          const infoBuf = await file.slice(dataStart + 4, dataStart + chSize).arrayBuffer();
          const infoU8 = new Uint8Array(infoBuf);
          const infoDv = new DataView(infoBuf);
          let ip = 0;
          while (ip + 8 <= infoU8.length) {
            const sid = String.fromCharCode(infoU8[ip], infoU8[ip + 1], infoU8[ip + 2], infoU8[ip + 3]);
            const ssz = infoDv.getUint32(ip + 4, true);
            if (ip + 8 + ssz > infoU8.length) break;
            if (sid === 'ILYC' || sid === 'LYRI') {
              const txt = new TextDecoder('utf-8').decode(infoU8.subarray(ip + 8, ip + 8 + ssz));
              const cand = scoreEmbeddedLyricsCandidate(txt, `RIFF INFO:${sid}`);
              if (cand) candidates.push(cand);
            }
            ip += 8 + ssz + (ssz % 2);
          }
        }
      }
      pos = dataStart + chSize + (chSize % 2);
    }
  }

  // 5. MP4 / M4A ISO BMFF boxes (ftyp / moov / meta — skips mdat without loading audio payload)
  const secondFourCC = headU8.length >= 8 ? ascii(4, 4) : '';
  if (secondFourCC === 'ftyp' || secondFourCC === 'moov' || secondFourCC === 'mdat' || secondFourCC === 'free' || secondFourCC === 'wide') {
    let pos = 0;
    let guard = 0;
    while (pos + 8 <= fileSize && guard++ < 128) {
      const bHdr = await file.slice(pos, Math.min(fileSize, pos + 16)).arrayBuffer();
      const bU8 = new Uint8Array(bHdr);
      const bDv = new DataView(bHdr);
      let sz = bDv.getUint32(0, false);
      const tp = String.fromCharCode(bU8[4], bU8[5], bU8[6], bU8[7]);
      let hdr = 8;
      if (sz === 1 && bHdr.byteLength >= 16) {
        sz = bDv.getUint32(8, false) * 4294967296 + bDv.getUint32(12, false);
        hdr = 16;
      } else if (sz === 0) {
        sz = fileSize - pos;
      }
      if (sz < hdr || pos + sz > fileSize) break;
      if ((tp === 'moov' || tp === 'meta') && sz <= 32 * 1024 * 1024) {
        const moovBuf = await file.slice(pos, pos + sz).arrayBuffer();
        candidates.push(...extractLyricsCandidatesFromMP4Box(new Uint8Array(moovBuf), 0, moovBuf.byteLength));
      }
      pos += sz;
    }
  }

  // 6. Fallback tail check for MP3 Lyrics3v2 / trailing ID3v2.4
  if (candidates.length === 0 && fileSize > 32) {
    const tailLen = Math.min(fileSize, 128 * 1024);
    const tailBuf = await file.slice(fileSize - tailLen, fileSize).arrayBuffer();
    const tailStr = new TextDecoder('latin1').decode(new Uint8Array(tailBuf));
    const lyrBegin = tailStr.indexOf('LYRICSBEGIN');
    const lyrEnd = tailStr.indexOf('LYRICS200', lyrBegin + 11);
    if (lyrBegin !== -1 && lyrEnd !== -1) {
      let p = lyrBegin + 11;
      while (p + 8 <= lyrEnd) {
        const fid = tailStr.slice(p, p + 3);
        const flen = parseInt(tailStr.slice(p + 3, p + 8), 10);
        if (isNaN(flen) || flen < 0 || p + 8 + flen > lyrEnd) break;
        if (fid === 'LYR') {
          const rawBytes = new Uint8Array(tailBuf, p + 8, flen);
          let txt;
          try { txt = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes); }
          catch (e) { txt = new TextDecoder('latin1').decode(rawBytes); }
          const cand = scoreEmbeddedLyricsCandidate(txt, 'Lyrics3v2');
          if (cand) candidates.push(cand);
        }
        p += 8 + flen;
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

function detectEmbeddedLyricsFormat(content) {
  const t = String(content || '').trim();
  if (t.startsWith('{') && typeof isAppleJSONContent === 'function' && isAppleJSONContent(t)) return 'applejson';
  if (/^WEBVTT\b/i.test(t)) return 'vtt';
  if (/^\s*\[Script Info\]/im.test(t) || (/^\s*\[V4\+?\s*Styles\]/im.test(t) && /^\s*\[Events\]/im.test(t)) || /^\s*Dialogue:\s*\d+,/im.test(t)) return 'ass';
  if (/<(\w+:)?tt[\s>]/i.test(t)) return 'ttml';
  if (t.includes('<transcript')) return 'srv1';
  if (t.includes('<timedtext') && t.includes('format="3"')) return 'srv3';
  if (t.includes('<timedtext')) return 'srv2';
  if ((t.includes('version:') || t.includes('lyricsfile')) && t.includes('lines:')) return 'lyricsfile';
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const p = JSON.parse(t);
      if (Array.isArray(p) || (p && (Array.isArray(p.cues) || Array.isArray(p.events) || (typeof isTranscriptionJSON === 'function' && isTranscriptionJSON(p))))) return 'json';
    } catch (e) {}
  }
  if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(t) || /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(t)) return 'lrc';
  if (/^\d+\s*\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/m.test(t)) return 'srt';
  if (/^\d+(?:\.\d+)?\t\d+(?:\.\d+)?\t/m.test(t)) return 'audacity';
  return 'txt';
}

function getEmbeddedFormatLabel(fmt, content, tagName) {
  if (fmt === 'lrc') {
    if (tagName === 'ID3 SYLT') return /<\d{1,3}:\d{2}/.test(content) ? 'ID3 SYLT (Word-Synced)' : 'ID3 SYLT (Synced)';
    return /<\d{1,3}:\d{2}/.test(content) ? 'Enhanced LRC' : 'Synced LRC';
  }
  const labels = {
    ttml: 'TTML',
    vtt: 'WebVTT',
    srt: 'SRT',
    ass: 'ASS Subtitle',
    applejson: 'Apple JSON',
    lyricsfile: 'LyricsFile YAML',
    json: 'JSON',
    srv1: 'YouTube SRV1',
    srv2: 'YouTube SRV2',
    srv3: 'YouTube SRV3',
    audacity: 'Audacity Labels',
    txt: 'Plain Text'
  };
  return labels[fmt] || fmt.toUpperCase();
}

async function loadEmbeddedLyricsFromFile(sourceAudioFile) {
  if (!sourceAudioFile) {
    showToast('No audio file is currently loaded.', 'warning');
    return false;
  }

  let extracted;
  try {
    extracted = await extractEmbeddedLyricsFromAudio(sourceAudioFile);
  } catch (err) {
    console.error('Failed to read embedded lyrics:', err);
    showToast('Failed to read embedded lyrics from "' + sourceAudioFile.name + '".', 'error', 4500);
    return false;
  }

  if (!extracted || !extracted.text) {
    showToast('No embedded lyrics found in "' + sourceAudioFile.name + '".', 'warning', 4500);
    return false;
  }

  let content = extracted.text;
  const fmt = detectEmbeddedLyricsFormat(content);
  if (fmt === 'lrc') {
    // Normalize [mm:ss:xx] timestamps (colon before centiseconds/milliseconds) to [mm:ss.xx]
    content = content
      .replace(/\[(\d{1,3}:\d{2}):(\d{2,3})\]/g, '[$1.$2]')
      .replace(/<(\d{1,3}:\d{2}):(\d{2,3})>/g, '<$1.$2>');
  }

  const previewCues = parseContent(content, fmt);
  if (!previewCues || previewCues.length === 0) {
    showToast('Embedded lyrics tag was found in "' + sourceAudioFile.name + '", but no lyric lines could be parsed.', 'warning', 4500);
    return false;
  }

  const fmtLabel = getEmbeddedFormatLabel(fmt, content, extracted.tagName);
  const lineCountLabel = `${previewCues.length} line${previewCues.length === 1 ? '' : 's'}`;
  const hasCurrentLyrics = Boolean(lyricsFullname) || (lines && lines.length > 0);
  const currentDesc = lyricsFullname
    ? ` ("${lyricsFullname}")`
    : (lines && lines.length > 0 ? ` (${lines.length} line${lines.length === 1 ? '' : 's'} in timeline)` : '');

  const confirmMsg = hasCurrentLyrics
    ? `Embedded lyrics found in "${sourceAudioFile.name}" (${fmtLabel}, ${lineCountLabel}).\n\nReplace the currently loaded lyrics${currentDesc} with these embedded lyrics?`
    : `Embedded lyrics found in "${sourceAudioFile.name}" (${fmtLabel}, ${lineCountLabel}).\n\nLoad these embedded lyrics into the editor?`;

  if (!confirm(confirmMsg)) {
    return false;
  }

  stopPlay();
  lastImportFormat = fmt;

  const extMap = {
    lrc: 'lrc', ttml: 'ttml', vtt: 'vtt', srt: 'srt', ass: 'ass',
    applejson: 'applejson.json', lyricsfile: 'lyricsfile', json: 'json',
    srv1: 'srv1', srv2: 'srv2', srv3: 'srv3', audacity: 'txt', txt: 'txt'
  };
  const ext = extMap[fmt] || 'lrc';
  const baseName = sourceAudioFile.name.replace(/\.[^/.]+$/, '');
  const virtualName = `${baseName} (Embedded).${ext}`;
  let virtualFile = null;
  try {
    virtualFile = new File([content], virtualName, { type: 'text/plain;charset=utf-8' });
  } catch (e) {
    virtualFile = new Blob([content], { type: 'text/plain;charset=utf-8' });
    virtualFile.name = virtualName;
  }

  const segments = detectSegments(content, fmt);
  if (segments.length > 1) {
    showImportSegmentsModal(segments, fmt, virtualFile);
    return true;
  }

  processImportedContent(content, fmt, virtualFile);
  showToast(`Loaded embedded lyrics (${fmtLabel}, ${lines.length} lines) from "${sourceAudioFile.name}"`, 'success', 4000);
  return true;
}

if ($('tool-load-embedded-lyrics')) {
  $('tool-load-embedded-lyrics').onclick = async (e) => {
    if (e) e.stopPropagation();
    if ($('tools-menu')) $('tools-menu').classList.remove('open');

    let targetAudio = getActiveAudioFile();
    if (!targetAudio && audioFullname) {
      const stored = audioKey ? await getFileFromDB(HISTORY_AUDIO_PREFIX + audioKey) : null;
      const fallback = stored || await getFileFromDB('lastAudio');
      if (fallback && (!audioKey || getAudioKeyForFile(fallback) === audioKey)) {
        targetAudio = fallback;
        lastAudioFile = fallback;
      }
    }

    if (targetAudio) {
      await loadEmbeddedLyricsFromFile(targetAudio);
    } else if ($('input-embedded-lyrics')) {
      showToast('No audio loaded — select an audio file to extract embedded lyrics.', 'info', 3500);
      $('input-embedded-lyrics').click();
    } else {
      showToast('No audio file is currently loaded. Load an audio file first.', 'warning', 4000);
    }
  };
}

if ($('input-embedded-lyrics')) {
  $('input-embedded-lyrics').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) {
      await loadEmbeddedLyricsFromFile(f);
    }
  };
}

// Dropdown Menus
function setupDropdown(btnId, menuId){
  const btn=$(btnId), menu=$(menuId);
  btn.onclick=e=>{e.stopPropagation();document.querySelectorAll('.dropdown-menu.open').forEach(m=>{if(m!==menu)m.classList.remove('open');});menu.classList.toggle('open');};
}
setupDropdown('btn-tools','tools-menu');
setupDropdown('btn-export','export-menu');
document.addEventListener('click',()=>document.querySelectorAll('.dropdown-menu.open').forEach(m=>m.classList.remove('open')));

// Export
function performExport(f, isQuick = false) {
  if(!f) return;
  if(!lines.length) { showToast('Nothing to export — load or create lyrics first.', 'warning'); return; }
  
  // Prioritize word-level (karaoke) formats for Quick Export
  let targetFormat = f;
  if (isQuick) {
    if (f === 'lrc') targetFormat = 'lrc_enhanced';
    else if (f === 'vtt') targetFormat = 'vtt_karaoke';
    else if (f === 'ass') targetFormat = 'ass_karaoke';
    else if (f === 'ttml') targetFormat = 'ttml_karaoke';
    else if (['srv1', 'srv2', 'srv3'].includes(f)) targetFormat = 'srv3_karaoke';
    else if (f === 'json') targetFormat = 'json3';
    else if (f === 'applejson') targetFormat = 'applejson';
    else if (f === 'txt') targetFormat = 'ttml_karaoke'; // Save work as TTML Karaoke if starting from TXT
  }

  // Only use autoEmpty if it's a manual export and the toggle is checked.
  // For Quick Export, we want it to match exactly what's in the editor.
  const autoEmpty = isQuick ? false : ($('toggle-auto-empty-lines') ? $('toggle-auto-empty-lines').checked : false);
  const autoBlankWords = isQuick ? false : ($('toggle-auto-blank-words') ? $('toggle-auto-blank-words').checked : false);
  const ext={lrc:'lrc',lrc_multi:'lrc',lrc_enhanced:'lrc',lrc_enhanced_testing:'lrc',srt:'srt',vtt:'vtt',vtt_karaoke:'vtt',ass:'ass',ass_karaoke:'ass',ttml:'ttml',ttml_karaoke:'ttml',apple_ttml:'ttml',apple_ttml_karaoke:'ttml',applejson:'applejson.json',srv1:'srv1',srv2:'srv2',srv3:'srv3',srv3_karaoke:'srv3',json:'json',json3:'json',lyricsfile:'lyricsfile',lyricsfile_yaml:'lyricsfile.yaml',yaml:'yaml',txt:'txt',txt_parts:'txt',txt_plain:'txt',audacity:'txt',audacity_karaoke:'txt'}[targetFormat]||'txt';
  
  let finalBaseName = originalFilename;
  if (audioFilename && lyricsFilename && audioFilename !== lyricsFilename) {
      finalBaseName = `${audioFilename} - ${lyricsFilename}`;
  } else {
      finalBaseName = audioFilename || lyricsFilename || "lyrics";
  }

  let name = `${finalBaseName} - lyricseditor.${ext}`;
  if (targetFormat === 'audacity') {
      name = `${finalBaseName} - Audacity Label.txt`;
  } else if (targetFormat === 'audacity_karaoke') {
      name = `${finalBaseName} - Audacity Label (Words).txt`;
  }
  downloadFile(exportAs(lines.map(l=>({
    startMs: l.startMs,
    endMs: l.endMs,
    text: l.text,
    words: l.words,
    isBackground: !!(l.isBackground || l.role === 'x-bg'),
    role: l.role || null,
    agent: l.agent || null,
    songPart: l.songPart || null,
    oppositeTurn: !!l.oppositeTurn,
    key: l.key || null
  })), targetFormat, duration, { autoEmptyLines: autoEmpty, autoBlankWords, metadata: window.appMetadata }), name);
  showToast(`Exported ${name}`, 'success');
}

$('export-menu').onclick=e=>{
  e.stopPropagation(); // Prevent closing when clicking non-item areas (like the toggle)
  const item=e.target.closest('.dropdown-item');if(!item)return;
  performExport(item.dataset.format, false); // Manual export: respect chosen format
  $('export-menu').classList.remove('open');
};

// Tools
$('tool-shift-time').onclick=()=>{$('tools-menu').classList.remove('open');$('shift-modal').style.display='flex';$('shift-amount').value=0;$('shift-amount').focus();};
$('tool-find-replace').onclick=()=>{$('tools-menu').classList.remove('open');openFindReplaceModal();};
$('tool-sort-rows').onclick=()=>{lines.sort((a,b)=>a.startMs-b.startMs);pushHistory();renderTimeline();$('tools-menu').classList.remove('open');};
$('tool-remove-empty-lines').onclick=()=>{lines=lines.filter(l=>{const hasRealWords=l.words&&l.words.some(w=>{const t=(w.text||'').trim();return t!==''&&t!=='\\'&&t!=='[Empty]';});const lt=(l.text||'').trim();return hasRealWords||(lt!==''&&lt!=='[Empty]');});pushHistory();renderTimeline();$('tools-menu').classList.remove('open');};
// Gap Filling Logic
function fillGapToStart() {
  if (lines.length === 0) return false;
  const ordered = lines.slice().sort((a,b) => a.startMs - b.startMs);
  if (ordered[0].startMs > 10) {
    lines = ordered;
    lines.unshift({
      id: nextLineId(lines),
      startMs: 0,
      endMs: lines[0].startMs,
      text: "",
      words: []
    });
    return true;
  }
  return false;
}

function fillGapsBetweenLines() {
  if(lines.length < 1) return false;
  const ordered = lines.slice().sort((a,b)=>a.startMs-b.startMs);
  let changed = false;
  const newLines = [];
  let nid = nextLineId(ordered);
  let maxEndSoFar = ordered[0].startMs;
  for(let i=0; i<ordered.length; i++){
    newLines.push(ordered[i]);
    if (ordered[i].endMs > maxEndSoFar) maxEndSoFar = ordered[i].endMs;
    if(i < ordered.length - 1){
      const nextStart = ordered[i+1].startMs;
      if(nextStart - maxEndSoFar > 10){
        newLines.push({
          id: nid++,
          startMs: maxEndSoFar,
          endMs: nextStart,
          text: "",
          words: []
        });
        changed = true;
      }
    }
  }
  if (changed) lines = newLines;
  return changed;
}

function fillGapToEnd() {
  if(!duration || duration <= 0) return false;
  const ordered = lines.slice().sort((a,b) => a.startMs - b.startMs);
  let lastEnd = 0;
  for (let i = 0; i < ordered.length; i++) if (ordered[i].endMs > lastEnd) lastEnd = ordered[i].endMs;
  if(duration - lastEnd > 10){
    lines = ordered;
    lines.push({
      id: nextLineId(lines),
      startMs: lastEnd,
      endMs: duration,
      text: "",
      words: []
    });
    return true;
  }
  return false;
}

$('tool-fill-gap-to-start').onclick=()=>{
  if (fillGapToStart()) { pushHistory(); renderTimeline(); }
  $('tools-menu').classList.remove('open');
};
$('tool-fill-gaps-with-lines').onclick=()=>{
  if (fillGapsBetweenLines()) { pushHistory(); renderTimeline(); }
  $('tools-menu').classList.remove('open');
};
$('tool-fill-gap-to-end').onclick=()=>{
  if (fillGapToEnd()) { pushHistory(); renderTimeline(); }
  $('tools-menu').classList.remove('open');
};
$('tool-fill-all-gaps').onclick=()=>{
  let c1 = fillGapToStart();
  let c2 = fillGapsBetweenLines();
  let c3 = fillGapToEnd();
  if (c1 || c2 || c3) { pushHistory(); renderTimeline(); }
  $('tools-menu').classList.remove('open');
};
$('tool-clear-all').onclick=()=>{
    if(confirm("Are you sure you want to clear all lines? This will reset the timeline.")) {
        lines = [];
        pushHistory();
        renderTimeline();
    }
    $('tools-menu').classList.remove('open');
};

$('tool-clear-session').onclick=()=>{
    if(confirm("Clear saved session and reset editor? This will refresh the page.")) {
        localStorage.removeItem('lyricseditor_session');
        localStorage.removeItem('lyricseditor_history');
        localStorage.removeItem('lyricseditor_metadata');
        clearDB()
            .then(() => location.reload())
            .catch(() => { showToast('Cleared local session, but failed to clear IndexedDB storage.', 'warning', 4000); location.reload(); });
    }
};

function mergeLinesByIds(ids) {
  const idSet = new Set(ids);
  const selected = lines.filter(l => idSet.has(l.id));
  if (selected.length < 2) return false;

  const first = selected[0];
  const mergedEndMs = Math.max(...selected.map(l => l.endMs));
  const mergedText = selected.map(l => (l.text || "").trim()).filter(t => t && t !== '[Empty]').join(' ');

  const allocWordId = wordIdAllocator();
  const allWords = [];
  selected.forEach(l => {
    if (l.words && l.words.length > 0) {
      l.words.forEach(w => {
        const newWord = { ...w };
        if (allWords.length > 0 && !(newWord.isBackground || newWord.role === 'x-bg')) {
          const prevWord = allWords[allWords.length - 1];
          if (!(prevWord.isBackground || prevWord.role === 'x-bg') && prevWord.endMs < newWord.startMs) {
            prevWord.endMs = newWord.startMs;
          }
        }
        allWords.push(newWord);
      });
    } else {
      const lIsBg = !!(l.isBackground || l.role === 'x-bg');
      const trimmed = (l.text || '').trim();
      const wordText = trimmed && trimmed !== '[Empty]'
        ? (lIsBg ? stripOuterParentheses(trimmed) : trimmed)
        : '';
      if (allWords.length > 0 && !lIsBg) {
        const prevWord = allWords[allWords.length - 1];
        if (!(prevWord.isBackground || prevWord.role === 'x-bg') && prevWord.endMs < l.startMs) prevWord.endMs = l.startMs;
      }
      allWords.push({
        id: allocWordId(),
        text: wordText,
        startMs: l.startMs,
        endMs: l.endMs,
        isBackground: lIsBg,
        role: lIsBg ? 'x-bg' : null,
        agent: l.agent || null
      });
    }
  });
  first.endMs = mergedEndMs;
  first.text = mergedText;
  first.words = allWords;
  const hasMainW = first.words.some(w => !w.isBackground && w.role !== 'x-bg');
  const hasBgW = first.words.some(w => w.isBackground || w.role === 'x-bg');
  const allPureBg = !hasMainW && hasBgW;
  first.isBackground = allPureBg;
  first.role = allPureBg ? 'x-bg' : null;
  if (!(hasMainW && hasBgW)) {
    autoFillWords([first]);
  }
  // If the merged result is purely blank, revert to empty line placeholder
  normalizeLines([first]);
  if (first.words && first.words.length > 0) {
    first.text = formatLineDisplayText(first.words, isLinePureBackground(first));
  }

  lines = lines.filter(l => l.id === first.id || !idSet.has(l.id));
  pushHistory();
  renderTimeline();
  return true;
}

function mergeSelectedLines() {
  const checks = Array.from(document.querySelectorAll('.line-checkbox:checked')).map(c => Number(c.dataset.id));
  if (checks.length > 1) {
    mergeLinesByIds(checks);
  } else {
    showToast("Please select at least two lines to merge.", 'warning');
  }
}

function setSmartToolMode(mode) {
  const validMode = (mode === 'replace' || mode === 'combined') ? mode : 'merge';
  smartToolMode = validMode;
  const modal = $('smart-merge-modal');
  if (!modal) return;
  const title = $('smart-tools-title') || modal.querySelector('h3');

  modal.querySelectorAll('.smart-tool-tab').forEach(tab => {
    const isActive = tab.dataset.mode === validMode;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  });

  modal.querySelectorAll('.smart-tool-panel').forEach(panel => {
    const isActive = panel.dataset.mode === validMode;
    panel.classList.toggle('active', isActive);
    panel.setAttribute('aria-hidden', String(!isActive));
  });

  if (title) {
    if (validMode === 'merge') {
      title.innerHTML = '<i class="fas fa-wand-magic-sparkles" style="color:var(--accent-text); margin-right:6px;"></i>Smart Merge Lines';
    } else if (validMode === 'replace') {
      title.innerHTML = '<i class="fas fa-language" style="color:var(--accent-text); margin-right:6px;"></i>Smart Replace Text';
    } else {
      title.innerHTML = '<i class="fas fa-layer-group" style="color:var(--accent-text); margin-right:6px;"></i>Smart Merge + Replace Text';
    }
  }
}

function openSmartMergeModal(mode) {
  setSmartToolMode(mode || smartToolMode);
  const modal = $('smart-merge-modal');
  if (modal) modal.style.display = 'flex';
}

function applySmartMerge(refContent, refFormat) {
  const refCues = parseContent(refContent, refFormat);
  if (smartToolMode === 'merge') {
      applySmartMergeFromCues(refCues, refFormat);
  } else if (smartToolMode === 'replace') {
      applySmartReplaceTextFromCues(refCues, refFormat);
  } else if (smartToolMode === 'combined') {
      applyCombinedSmartMergeFromCues(refCues, refFormat);
  }
}

function alignWordsWithReference(allWords, refWords) {
  function cleanStr(s) {
      try {
          return (s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      } catch (e) {
          return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      }
  }

  function levenshtein(a, b) {
      const matrix = [];
      for (let i = 0; i <= b.length; i++) matrix[i] = [i];
      for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
      for (let i = 1; i <= b.length; i++) {
          for (let j = 1; j <= a.length; j++) {
              if (b.charAt(i - 1) === a.charAt(j - 1)) {
                  matrix[i][j] = matrix[i - 1][j - 1];
              } else {
                  matrix[i][j] = Math.min(
                      matrix[i - 1][j - 1] + 1,
                      matrix[i][j - 1] + 1,
                      matrix[i - 1][j] + 1
                  );
              }
          }
      }
      return matrix[b.length][a.length];
  }

  function getSimilarity(a, b) {
      const ca = cleanStr(a), cb = cleanStr(b);
      if (!ca && !cb) return 1;
      if (!ca || !cb) return 0;
      if (ca === cb) return 1;
      const maxLen = Math.max(ca.length, cb.length);
      return 1 - (levenshtein(ca, cb) / maxLen);
  }

  function allocateTimes(wSlice, rSlice) {
      const I = wSlice.length, J = rSlice.length;
      const result = [];
      if (J === I) {
          for (let k = 0; k < J; k++) {
              result.push({
                  startMs: wSlice[k].startMs,
                  endMs: wSlice[k].endMs,
                  text: rSlice[k].text,
                  refLineIdx: rSlice[k].refLineIdx,
                  origLineId: wSlice[k].origLineId
              });
          }
      } else if (J > I) {
          // Splitting: distribute J reference words evenly across the combined timing of I word-blocks
          const start = wSlice[0].startMs;
          const end = wSlice[I-1].endMs;
          const totalDur = end - start;
          const durPerWord = totalDur / J;
          for (let k = 0; k < J; k++) {
              result.push({
                  startMs: Math.round(start + durPerWord * k),
                  endMs: Math.round(start + durPerWord * (k + 1)),
                  text: rSlice[k].text,
                  refLineIdx: rSlice[k].refLineIdx,
                  origLineId: wSlice[0].origLineId
              });
          }
      } else { // J < I
          // Joining: Group I word-blocks into J chunks.
          for (let k = 0; k < J - 1; k++) {
              result.push({
                  startMs: wSlice[k].startMs,
                  endMs: wSlice[k].endMs,
                  text: rSlice[k].text,
                  refLineIdx: rSlice[k].refLineIdx,
                  origLineId: wSlice[k].origLineId
              });
          }
          const lastStart = wSlice[J-1].startMs;
          const lastEnd = wSlice[I-1].endMs;
          result.push({
              startMs: lastStart,
              endMs: lastEnd,
              text: rSlice[J-1].text,
              refLineIdx: rSlice[J-1].refLineIdx,
              origLineId: wSlice[J-1].origLineId
          });
      }
      return result;
  }

  const aligned = [];
  let allIdx = 0;
  let refIdx = 0;

  while (allIdx < allWords.length && refIdx < refWords.length) {
      const w = allWords[allIdx];
      const wText = (w.text || "").trim();
      const isTag = wText.startsWith('[') && wText.endsWith(']');
      
      if (isTag) {
          // Keep editor tag as a separate block with empty text, keeping its original timing
          aligned.push({
              startMs: w.startMs,
              endMs: w.endMs,
              text: "", // Becomes empty line in editor
              refLineIdx: refWords[refIdx].refLineIdx,
              origLineId: w.origLineId
          });
          allIdx++;
          continue;
      }

      let bestI = 1, bestJ = 1, bestScore = -1;

      // Lookahead window size up to 4 word-blocks and 4 reference words
      const maxLook = 4;
      for (let i = 1; i <= maxLook && allIdx + i <= allWords.length; i++) {
          for (let j = 1; j <= maxLook && refIdx + j <= refWords.length; j++) {
              const sliceAll = allWords.slice(allIdx, allIdx + i);
              const textAll = sliceAll.map(w => w.text).join("");
              const textRef = refWords.slice(refIdx, refIdx + j).map(w => w.text).join(" ");
              
              let score = getSimilarity(textAll, textRef);
              
              // Give priority to exact matches
              if (cleanStr(textAll) === cleanStr(refWords.slice(refIdx, refIdx + j).map(w => w.text).join(""))) {
                  score = 1.0;
              }
              
              if (score > bestScore) {
                  bestScore = score;
                  bestI = i;
                  bestJ = j;
              }
          }
      }

      // If we found a reasonable match (score > 0.4), consume it.
      // Otherwise, default to a 1-to-1 mapping.
      if (bestScore < 0.4) {
          bestI = 1;
          bestJ = 1;
      }

      const matchedAll = allWords.slice(allIdx, allIdx + bestI);
      const matchedRefSlice = refWords.slice(refIdx, refIdx + bestJ);

      const allocated = allocateTimes(matchedAll, matchedRefSlice);
      aligned.push(...allocated);

      allIdx += bestI;
      refIdx += bestJ;
  }

  // Consume any remaining word-blocks in allWords
  while (allIdx < allWords.length) {
      const w = allWords[allIdx];
      const wText = (w.text || "").trim();
      const isTag = wText.startsWith('[') && wText.endsWith(']');
      aligned.push({
          startMs: w.startMs,
          endMs: w.endMs,
          text: isTag ? "" : w.text,
          refLineIdx: refWords.length > 0 ? refWords[refWords.length - 1].refLineIdx : 0,
          origLineId: w.origLineId
      });
      allIdx++;
  }

  // If there are leftover reference words, split the last aligned word block evenly to fit all of them
  if (refIdx < refWords.length && aligned.length > 0) {
      const lastWord = aligned[aligned.length - 1];
      const remainingWords = refWords.slice(refIdx);
      const allRems = [lastWord, ...remainingWords];
      const start = lastWord.startMs;
      const end = lastWord.endMs;
      const totalDur = end - start;
      const durPerWord = totalDur / allRems.length;
      
      aligned.pop();
      allRems.forEach((rw, k) => {
          aligned.push({
              startMs: Math.round(start + durPerWord * k),
              endMs: Math.round(start + durPerWord * (k + 1)),
              text: rw.text,
              refLineIdx: rw.refLineIdx,
              origLineId: lastWord.origLineId
          });
      });
  }

  return aligned;
}

function applySmartReplaceTextFromCues(refCues, refFormat) {
  if (!lines.length) return;
  autoFillWords(lines);
  
  // Flatten all words and tag with original line ID, merging punctuation-only blocks into previous words
  const allWords = [];
  lines.forEach(l => {
      if (l.words) {
          l.words.forEach(w => {
              const text = (w.text || "").trim();
              const isPunctOnly = text !== "" && /^[\.,]+$/.test(text);
              if (isPunctOnly && allWords.length > 0) {
                  const prev = allWords[allWords.length - 1];
                  prev.text = (prev.text || "") + w.text;
                  prev.endMs = Math.max(prev.endMs, w.endMs);
              } else {
                  allWords.push({ ...w, origLineId: l.id });
              }
          });
      }
  });
  if (!allWords.length) return showToast("No words found to replace.", 'warning');

  if (!refCues.length) return showToast("No lines found in reference.", 'warning');

  // Flatten reference words while ignoring tags like [Verse 1], (verse), etc. and tracking refLineIdx
  const refWords = [];
  refCues.forEach((rc, lineIdx) => {
      const text = rc.text.trim();
      if (text.startsWith('[') && text.endsWith(']')) return;
      if (text.startsWith('(') && text.endsWith(')')) return;
      
      const words = text.split(/\s+/).filter(w => w);
      words.forEach(w => {
          const cleanW = w.trim();
          if (cleanW.startsWith('[') && cleanW.endsWith(']')) return;
          if (cleanW.startsWith('(') && cleanW.endsWith(')')) return;
          refWords.push({
              text: cleanW,
              refLineIdx: lineIdx
          });
      });
  });
  if (!refWords.length) return showToast("No words found in reference text.", 'warning');

  // Run the alignment
  const aligned = alignWordsWithReference(allWords, refWords);

  // Group back strictly into original line structures
  const lineMap = new Map();
  lines.forEach(l => {
      lineMap.set(l.id, {
          id: l.id,
          startMs: l.startMs,
          endMs: l.endMs,
          text: "",
          words: []
      });
  });

  let nextWordId = Math.max(0, ...allWords.map(w => Number(w.id) || 0)) + 1;
  aligned.forEach(aw => {
      const lineGroup = lineMap.get(aw.origLineId);
      if (lineGroup) {
          lineGroup.words.push({
              id: nextWordId++,
              startMs: aw.startMs,
              endMs: aw.endMs,
              text: aw.text
          });
      }
  });

  const newLines = [];
  lines.forEach(l => {
      const group = lineMap.get(l.id);
      if (group) {
          group.words.sort((a, b) => a.startMs - b.startMs);
          group.text = group.words.map(w => w.text).join(' ').trim();
          newLines.push({
              id: l.id,
              startMs: l.startMs,
              endMs: l.endMs,
              text: group.text,
              words: group.words.length > 0 ? group.words : null
          });
      }
  });

  resolveTimingOverlaps(newLines);
  autoFillWords(newLines);
  normalizeLines(newLines);
  lines = newLines;
  pushHistory();
  renderTimeline();
  updateDisplay();
}

function applyCombinedSmartMergeFromCues(refCues, refFormat) {
  if (!lines.length) return;
  autoFillWords(lines);
  
  // Flatten all words and tag with original line ID, merging punctuation-only blocks into previous words
  const allWords = [];
  lines.forEach(l => {
      if (l.words) {
          l.words.forEach(w => {
              const text = (w.text || "").trim();
              const isPunctOnly = text !== "" && /^[\.,]+$/.test(text);
              if (isPunctOnly && allWords.length > 0) {
                  const prev = allWords[allWords.length - 1];
                  prev.text = (prev.text || "") + w.text;
                  prev.endMs = Math.max(prev.endMs, w.endMs);
              } else {
                  allWords.push({ ...w, origLineId: l.id });
              }
          });
      }
  });
  if (!allWords.length) return showToast("No words found to merge.", 'warning');

  if (!refCues.length) return showToast("No lines found in reference.", 'warning');

  // Flatten reference words while ignoring tags like [Verse 1], (verse), etc. and tracking refLineIdx
  const refWords = [];
  refCues.forEach((rc, lineIdx) => {
      const text = rc.text.trim();
      if (text.startsWith('[') && text.endsWith(']')) return;
      if (text.startsWith('(') && text.endsWith(')')) return;
      
      const words = text.split(/\s+/).filter(w => w);
      words.forEach(w => {
          const cleanW = w.trim();
          if (cleanW.startsWith('[') && cleanW.endsWith(']')) return;
          if (cleanW.startsWith('(') && cleanW.endsWith(')')) return;
          refWords.push({
              text: cleanW,
              refLineIdx: lineIdx
          });
      });
  });
  if (!refWords.length) return showToast("No words found in reference text.", 'warning');

  // Run the alignment
  const aligned = alignWordsWithReference(allWords, refWords);

  // Re-group aligned words matching the reference cues exactly (Smart Merge style)
  let nextLineId = Math.max(0, ...lines.map(l => Number(l.id) || 0)) + 1;
  let nextWordId = Math.max(0, ...allWords.map(w => Number(w.id) || 0)) + 1;

  function getTagLength(startIdx) {
      if (startIdx >= aligned.length) return 0;
      const wText = aligned[startIdx].text.trim();
      if (!wText.startsWith('[') && !wText.startsWith('(')) return 0;
      const closeChar = wText.startsWith('[') ? ']' : ')';
      if (wText.endsWith(closeChar)) return 1;
      
      let tempIdx = startIdx + 1;
      while (tempIdx < aligned.length && tempIdx < startIdx + 5) {
          const tText = aligned[tempIdx].text.trim();
          if (tText.endsWith(closeChar)) return (tempIdx - startIdx) + 1;
          if (tText.startsWith('[') || tText.startsWith('(')) return 0;
          tempIdx++;
      }
      return 0;
  }

  const newLines = [];
  let wordIdx = 0;
  const isTimestampBased = refFormat !== 'txt';

  refCues.forEach((refCue, idx) => {
    while (wordIdx < aligned.length) {
        const tagLen = getTagLength(wordIdx);
        if (tagLen > 0) {
            const tagWords = aligned.slice(wordIdx, wordIdx + tagLen);
            newLines.push({
                id: nextLineId++,
                startMs: tagWords[0].startMs,
                endMs: tagWords[tagWords.length - 1].endMs,
                text: tagWords.map(tw => tw.text).join(' '),
                words: tagWords.map((tw) => ({ ...tw, id: nextWordId++ }))
            });
            wordIdx += tagLen;
        } else {
            break;
        }
    }

    let refText = refCue.text.trim();
    if (/^\[[^\[\]]*\]$/.test(refText)) {
        refText = "";
    }
    
    let lineWords = [];

    const refWordsInCue = refText.split(/\s+/).filter(w => w);
    const refWordsCount = refWordsInCue.length;
    const refSignificantWordsCount = refWordsInCue.filter(w => w.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"").length > 1).length;
    
    let mode = (isTimestampBased && refCue.text.trim() === "") ? 'time' : 'text';
    
    if (mode === 'text' && isTimestampBased && refWordsCount > 0) {
        const poolWord = aligned[wordIdx] ? aligned[wordIdx].text.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"") : null;
        const firstRefWord = refWordsInCue[0].toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
        
        if (poolWord && poolWord !== firstRefWord) {
            mode = 'time';
        }
    }

    if (mode === 'time') {
      const nextStart = (idx < refCues.length - 1) ? refCues[idx + 1].startMs : Infinity;
      while (wordIdx < aligned.length && aligned[wordIdx].startMs < nextStart) {
        if (getTagLength(wordIdx) > 0) break;
        lineWords.push(aligned[wordIdx]);
        wordIdx++;
      }
    } else {
      let addedNonEmpty = 0;
      let addedSignificant = 0;
      
      let targetBreakIdx = -1; 
      let nextRefFirstWord = null;
      if (refWordsCount > 0) {
          for (let k = idx + 1; k < refCues.length; k++) {
              let nextRefText = refCues[k].text.trim();
              if (/^\[[^\[\]]*\]$/.test(nextRefText)) continue;
              
              const nextRefWords = nextRefText.split(/\s+/).filter(w => w);
              if (nextRefWords.length > 0) {
                  nextRefFirstWord = nextRefWords[0].toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
                  break;
              }
          }

          if (nextRefFirstWord) {
              let tempAdded = 0;
              let tempIdx = wordIdx;
              let matches = [];
              
              let maxWindow = Math.max(refWordsCount + 5, refWordsCount * 3);
              while (tempIdx < aligned.length && tempAdded <= maxWindow) {
                  if (getTagLength(tempIdx) > 0) break;
                  const w = aligned[tempIdx];
                  if (w.text && w.text.trim()) {
                      const clean = w.text.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
                      const lowerBound = Math.max(1, Math.floor(refWordsCount / 2) - 1);
                      
                      let isMatch = clean === nextRefFirstWord;
                      if (!isMatch && clean.length >= 3 && nextRefFirstWord.length >= 3) {
                          if (clean.startsWith(nextRefFirstWord) || nextRefFirstWord.startsWith(clean) ||
                              clean.endsWith(nextRefFirstWord) || nextRefFirstWord.endsWith(clean)) {
                              isMatch = true;
                          }
                      }
                      
                      if (isMatch && tempAdded >= lowerBound) {
                          matches.push({ idx: tempIdx, added: tempAdded });
                      }
                      tempAdded++;
                  }
                  tempIdx++;
              }
              
              if (matches.length > 0) {
                  matches.sort((a, b) => {
                      const distA = Math.abs(a.added - refWordsCount);
                      const distB = Math.abs(b.added - refWordsCount);
                      if (distA === distB) return b.added - a.added;
                      return distA - distB;
                  });
                  targetBreakIdx = matches[0].idx;
              }
          }
      }

      while (wordIdx < aligned.length) {
        if (refWordsCount === 0) break;
        if (getTagLength(wordIdx) > 0) break;
        const w = aligned[wordIdx];
        const wIsNonEmpty = w.text && w.text.trim();
        
        if (targetBreakIdx !== -1) {
            if (wordIdx === targetBreakIdx) {
                break;
            }
        } else {
            if (idx < refCues.length - 1) {
                if (wIsNonEmpty && addedSignificant >= refSignificantWordsCount && addedNonEmpty >= refWordsCount) {
                    break;
                }
            }
        }
        
        lineWords.push(w);
        if (wIsNonEmpty) {
          addedNonEmpty++;
          if (w.text.trim().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"").length > 1) {
              addedSignificant++;
          }
        }
        wordIdx++;
      }
      
      const nextRefStart = (idx < refCues.length - 1) ? refCues[idx + 1].startMs : Infinity;
      while (wordIdx < aligned.length && (!aligned[wordIdx].text || !aligned[wordIdx].text.trim())) {
        if (getTagLength(wordIdx) > 0) break;
        if (aligned[wordIdx].startMs >= nextRefStart) break; 
        lineWords.push(aligned[wordIdx]);
        wordIdx++;
      }
    }

    let shouldPreserveEmpty = false;

    if (lineWords.length > 0 || shouldPreserveEmpty) {
      const start = lineWords.length > 0 ? lineWords[0].startMs : (newLines.length > 0 ? Math.max(newLines[newLines.length - 1].endMs, refCue.startMs) : refCue.startMs);
      let end = lineWords.length > 0 ? lineWords[lineWords.length - 1].endMs : (isTimestampBased ? refCue.endMs : start + 500);
      
      if (lineWords.length === 0 && isTimestampBased && wordIdx < aligned.length) {
          end = Math.min(end, aligned[wordIdx].startMs);
      }

      newLines.push({
        id: nextLineId++,
        startMs: start,
        endMs: Math.max(start, end),
        text: lineWords.map(w => w.text).join(' '),
        words: lineWords.length > 0 ? lineWords.map(w => ({ ...w, id: nextWordId++ })) : null,
        ...(refCue.songPart ? { songPart: refCue.songPart } : {}),
        ...(refCue.isBackground ? { isBackground: true, role: 'x-bg' } : {}),
        ...(refCue.agent ? { agent: refCue.agent } : {})
      });
    }
  });

  while (wordIdx < aligned.length) {
      const tagLen = getTagLength(wordIdx);
      if (tagLen > 0) {
          const tagWords = aligned.slice(wordIdx, wordIdx + tagLen);
          newLines.push({
              id: nextLineId++,
              startMs: tagWords[0].startMs,
              endMs: tagWords[tagWords.length - 1].endMs,
              text: tagWords.map(tw => tw.text).join(' '),
              words: tagWords.map((tw) => ({ ...tw, id: nextWordId++ }))
          });
          wordIdx += tagLen;
      } else {
          let tempIdx = wordIdx;
          while (tempIdx < aligned.length && getTagLength(tempIdx) === 0) {
              tempIdx++;
          }
          const rem = aligned.slice(wordIdx, tempIdx);
          newLines.push({
              id: nextLineId++,
              startMs: rem[0].startMs,
              endMs: rem[rem.length - 1].endMs,
              text: rem.map(w => w.text).join(' '),
              words: rem.map((w) => ({ ...w, id: nextWordId++ }))
          });
          wordIdx = tempIdx;
      }
  }
  
  resolveTimingOverlaps(newLines);
  autoFillWords(newLines);
  normalizeLines(newLines);
  lines = newLines;
  pushHistory();
  renderTimeline();
  updateDisplay();
}

function applySmartMergeFromCues(refCues, refFormat) {
  if (!lines.length) return;
  autoFillWords(lines);
  const allWords = [];
  lines.forEach(l => {
      if (l.words) {
          l.words.forEach(w => {
              const text = (w.text || "").trim();
              const isPunctOnly = text !== "" && /^[\.,]+$/.test(text);
              if (isPunctOnly && allWords.length > 0) {
                  const prev = allWords[allWords.length - 1];
                  prev.text = (prev.text || "") + w.text;
                  prev.endMs = Math.max(prev.endMs, w.endMs);
              } else {
                  allWords.push({ ...w, origLineId: l.id });
              }
          });
      }
  });
  if (!allWords.length) return showToast("No words found to merge.", 'warning');

  if (!refCues.length) return showToast("No lines found in reference.", 'warning');

  let nextLineId = Math.max(0, ...lines.map(l => Number(l.id) || 0)) + 1;
  let nextWordId = Math.max(0, ...allWords.map(w => Number(w.id) || 0)) + 1;

  function getTagLength(startIdx) {
      if (startIdx >= allWords.length) return 0;
      const wText = allWords[startIdx].text.trim();
      if (!wText.startsWith('[') && !wText.startsWith('(')) return 0;
      const closeChar = wText.startsWith('[') ? ']' : ')';
      if (wText.endsWith(closeChar)) return 1;
      
      let tempIdx = startIdx + 1;
      while (tempIdx < allWords.length && tempIdx < startIdx + 5) {
          const tText = allWords[tempIdx].text.trim();
          if (tText.endsWith(closeChar)) return (tempIdx - startIdx) + 1;
          if (tText.startsWith('[') || tText.startsWith('(')) return 0;
          tempIdx++;
      }
      return 0;
  }

  const newLines = [];
  let wordIdx = 0;
  const isTimestampBased = refFormat !== 'txt';

  refCues.forEach((refCue, idx) => {
    while (wordIdx < allWords.length) {
        const tagLen = getTagLength(wordIdx);
        if (tagLen > 0) {
            const tagWords = allWords.slice(wordIdx, wordIdx + tagLen);
            newLines.push({
                id: nextLineId++,
                startMs: tagWords[0].startMs,
                endMs: tagWords[tagWords.length - 1].endMs,
                text: tagWords.map(tw => tw.text).join(' '),
                words: tagWords.map((tw) => ({ ...tw, id: nextWordId++ }))
            });
            wordIdx += tagLen;
        } else {
            break;
        }
    }

    let refText = refCue.text.trim();
    if (/^\[[^\[\]]*\]$/.test(refText)) {
        refText = "";
    }
    
    let lineWords = [];

    // Smart logic: prioritize text phrasing if the reference cue has text.
    // This avoids loose line-level timestamps from "sucking in" words from the next phrase.
    const refWords = refText.split(/\s+/).filter(w => w);
    const refWordsCount = refWords.length;
    const refSignificantWordsCount = refWords.filter(w => w.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"").length > 1).length;
    
    let mode = (isTimestampBased && refCue.text.trim() === "") ? 'time' : 'text';
    
    // If we have timestamps but the text also exists, check if the text matches the pool.
    // If it doesn't match, we assume it's a translation/different track and use temporal logic.
    if (mode === 'text' && isTimestampBased && refWordsCount > 0) {
        const poolWord = allWords[wordIdx] ? allWords[wordIdx].text.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"") : null;
        const firstRefWord = refWords[0].toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
        
        // If the first word doesn't match, fall back to time-based grouping.
        if (poolWord && poolWord !== firstRefWord) {
            mode = 'time';
        }
    }

    if (mode === 'time') {
      const nextStart = (idx < refCues.length - 1) ? refCues[idx + 1].startMs : Infinity;
      while (wordIdx < allWords.length && allWords[wordIdx].startMs < nextStart) {
        if (getTagLength(wordIdx) > 0) break;
        lineWords.push(allWords[wordIdx]);
        wordIdx++;
      }
    } else {
      let addedNonEmpty = 0;
      let addedSignificant = 0;
      
      let targetBreakIdx = -1; 
      let nextRefFirstWord = null;
      if (refWordsCount > 0) {
          for (let k = idx + 1; k < refCues.length; k++) {
              let nextRefText = refCues[k].text.trim();
              if (/^\[[^\[\]]*\]$/.test(nextRefText)) continue;
              
              const nextRefWords = nextRefText.split(/\s+/).filter(w => w);
              if (nextRefWords.length > 0) {
                  nextRefFirstWord = nextRefWords[0].toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
                  break;
              }
          }

          if (nextRefFirstWord) {
              let tempAdded = 0;
              let tempIdx = wordIdx;
              let matches = [];
              
              let maxWindow = Math.max(refWordsCount + 5, refWordsCount * 3);
              while (tempIdx < allWords.length && tempAdded <= maxWindow) {
                  if (getTagLength(tempIdx) > 0) break;
                  const w = allWords[tempIdx];
                  if (w.text && w.text.trim()) {
                      const clean = w.text.trim().toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"");
                      const lowerBound = Math.max(1, Math.floor(refWordsCount / 2) - 1);
                      
                      let isMatch = clean === nextRefFirstWord;
                      if (!isMatch && clean.length >= 3 && nextRefFirstWord.length >= 3) {
                          if (clean.startsWith(nextRefFirstWord) || nextRefFirstWord.startsWith(clean) ||
                              clean.endsWith(nextRefFirstWord) || nextRefFirstWord.endsWith(clean)) {
                              isMatch = true;
                          }
                      }
                      
                      if (isMatch && tempAdded >= lowerBound) {
                          matches.push({ idx: tempIdx, added: tempAdded });
                      }
                      tempAdded++;
                  }
                  tempIdx++;
              }
              
              if (matches.length > 0) {
                  matches.sort((a, b) => {
                      const distA = Math.abs(a.added - refWordsCount);
                      const distB = Math.abs(b.added - refWordsCount);
                      if (distA === distB) return b.added - a.added;
                      return distA - distB;
                  });
                  targetBreakIdx = matches[0].idx;
              }
          }
      }

      while (wordIdx < allWords.length) {
        if (refWordsCount === 0) break;
        if (getTagLength(wordIdx) > 0) break;
        const w = allWords[wordIdx];
        const wIsNonEmpty = w.text && w.text.trim();
        
        if (targetBreakIdx !== -1) {
            if (wordIdx === targetBreakIdx) {
                break;
            }
        } else {
            if (idx < refCues.length - 1) {
                if (wIsNonEmpty && addedSignificant >= refSignificantWordsCount && addedNonEmpty >= refWordsCount) {
                    break;
                }
            }
        }
        
        lineWords.push(w);
        if (wIsNonEmpty) {
          addedNonEmpty++;
          if (w.text.trim().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g,"").length > 1) {
              addedSignificant++;
          }
        }
        wordIdx++;
      }
      // Peek ahead: if there are trailing blank words before the next non-empty word, 
      // include them in the current line to preserve the silence/timing gap.
      // CRITICAL: We stop if we hit the start of the next reference cue to avoid stealing words from it.
      const nextRefStart = (idx < refCues.length - 1) ? refCues[idx + 1].startMs : Infinity;
      while (wordIdx < allWords.length && (!allWords[wordIdx].text || !allWords[wordIdx].text.trim())) {
        if (getTagLength(wordIdx) > 0) break;
        if (allWords[wordIdx].startMs >= nextRefStart) break; 
        lineWords.push(allWords[wordIdx]);
        wordIdx++;
      }
    }

    let shouldPreserveEmpty = false;

    // Preserve the line if it has words OR if it's a valid empty line
    if (lineWords.length > 0 || shouldPreserveEmpty) {
      const start = lineWords.length > 0 ? lineWords[0].startMs : (newLines.length > 0 ? Math.max(newLines[newLines.length - 1].endMs, refCue.startMs) : refCue.startMs);
      let end = lineWords.length > 0 ? lineWords[lineWords.length - 1].endMs : (isTimestampBased ? refCue.endMs : start + 500);
      
      // For timestamp based empty lines, ensure they don't overlap with the next word's start
      if (lineWords.length === 0 && isTimestampBased && wordIdx < allWords.length) {
          end = Math.min(end, allWords[wordIdx].startMs);
      }

      newLines.push({
        id: nextLineId++,
        startMs: start,
        endMs: Math.max(start, end),
        text: lineWords.map(w => w.text).join(' '),
        words: lineWords.length > 0 ? lineWords.map(w => ({ ...w, id: nextWordId++ })) : null,
        ...(refCue.songPart ? { songPart: refCue.songPart } : {}),
        ...(refCue.isBackground ? { isBackground: true, role: 'x-bg' } : {}),
        ...(refCue.agent ? { agent: refCue.agent } : {})
      });
    }
  });

  while (wordIdx < allWords.length) {
      const tagLen = getTagLength(wordIdx);
      if (tagLen > 0) {
          const tagWords = allWords.slice(wordIdx, wordIdx + tagLen);
          newLines.push({
              id: nextLineId++,
              startMs: tagWords[0].startMs,
              endMs: tagWords[tagWords.length - 1].endMs,
              text: tagWords.map(tw => tw.text).join(' '),
              words: tagWords.map((tw) => ({ ...tw, id: nextWordId++ }))
          });
          wordIdx += tagLen;
      } else {
          let tempIdx = wordIdx;
          while (tempIdx < allWords.length && getTagLength(tempIdx) === 0) {
              tempIdx++;
          }
          const rem = allWords.slice(wordIdx, tempIdx);
          newLines.push({
              id: nextLineId++,
              startMs: rem[0].startMs,
              endMs: rem[rem.length - 1].endMs,
              text: rem.map(w => w.text).join(' '),
              words: rem.map((w) => ({ ...w, id: nextWordId++ }))
          });
          wordIdx = tempIdx;
      }
  }
  
  resolveTimingOverlaps(newLines);
  autoFillWords(newLines);
  normalizeLines(newLines);
  lines = newLines;
  pushHistory();
  renderTimeline();
  updateDisplay();
}

$('tool-remove-overlaps').onclick=()=>{
    const minD = 20;
    lines.sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < lines.length - 1; i++) {
        if (lines[i].endMs > lines[i + 1].startMs) {
            lines[i].endMs = Math.max(lines[i].startMs, lines[i + 1].startMs);
            const hasBg = lines[i].words && lines[i].words.some(w => w.isBackground || w.role === 'x-bg');
            if (lines[i].words && lines[i].words.length > 0) {
                if (!hasBg) lines[i].words.sort((a, b) => a.startMs - b.startMs);
                lines[i].words.forEach(w => {
                    if (w.startMs > lines[i].endMs) w.startMs = Math.max(lines[i].startMs, lines[i].endMs - minD);
                    if (w.endMs > lines[i].endMs) w.endMs = Math.max(w.startMs, lines[i].endMs);
                });
                if (!hasBg) {
                    for (let j = 0; j < lines[i].words.length - 1; j++) {
                        if (lines[i].words[j].endMs > lines[i].words[j + 1].startMs) {
                            lines[i].words[j + 1].startMs = lines[i].words[j].endMs;
                            if (lines[i].words[j + 1].endMs < lines[i].words[j + 1].startMs + minD) {
                                lines[i].words[j + 1].endMs = Math.min(lines[i].endMs, lines[i].words[j + 1].startMs + minD);
                            }
                            if (lines[i].words[j + 1].endMs < lines[i].words[j + 1].startMs) {
                                lines[i].words[j + 1].endMs = lines[i].words[j + 1].startMs;
                            }
                        }
                    }
                }
            }
        }
    }
    pushHistory(); renderTimeline(); $('tools-menu').classList.remove('open');
};

// ── Fix Overlaps (Shrink, Keep BG Vocals) ──
// Like "Fix Overlaps (Shrink)", but every word keeps its own timestamp: only the word-block sitting on a line's EDGE is cut,
// even when that block is a background (x-bg) word. Blocks in the middle of a line are never touched, so main and background
// words inside one line may overlap each other as before.
//  • For two overlapping lines, the earlier line's last block(s) are cut back to the later line's start (like Shrink).
//  • If that would squash whole words to the minimum length while cutting the later line's FIRST block instead would not
//    (e.g. a short background line starting under the last word of a main line), the later line's start is cut instead.
//  • Works across line types: main vs main, main vs standalone background line, background vs background, lines with x-bg words.
//  • A line that sits completely inside another one (or has no room left for 20 ms blocks) cannot be fixed by cutting an
//    edge. It is left untouched and reported as "left".
// Returns { fixed, skipped } where skipped = overlaps that are still there afterwards.
function fixOverlapsKeepBg(targetLines, minD = 20) {
  const isBgWord = w => !!(w && (w.isBackground || w.role === 'x-bg'));
  const hasWords = l => !!(l.words && l.words.length);

  // Cut word-blocks back to `limit` (a line's END edge). Channels (main / x-bg) are handled separately so that
  // blocks of one channel never stack on top of each other. Only blocks that reach past the limit change.
  function cutEnd(line, limit, apply) {
    if (!hasWords(line)) return { ok: limit - line.startMs >= minD, collapsed: 0 };
    let collapsed = 0;
    const plan = [];
    for (const ch of [line.words.filter(w => !isBgWord(w)), line.words.filter(isBgWord)]) {
      if (!ch.length) continue;
      const ws = ch.slice().sort((a, b) => a.startMs - b.startMs);
      if (!ws.some(w => w.endMs > limit)) continue;
      if (limit - ws[0].startMs < minD * ws.length) return { ok: false, collapsed: Infinity };
      collapsed += ws.filter(w => w.startMs > limit - minD).length;
      plan.push(ws);
    }
    if (apply) {
      plan.forEach(ws => {
        let nextMoved = false;
        for (let i = ws.length - 1; i >= 0; i--) {
          const maxEnd = Math.min(limit, nextMoved ? ws[i + 1].startMs : Infinity);
          let moved = false;
          if (ws[i].endMs > maxEnd) {
            ws[i].endMs = maxEnd;
            if (ws[i].startMs > maxEnd - minD) { ws[i].startMs = maxEnd - minD; moved = true; }
          }
          nextMoved = moved;
        }
      });
    }
    return { ok: true, collapsed };
  }

  // Cut word-blocks forward to `from` (a line's START edge)
  function cutStart(line, from, apply) {
    if (!hasWords(line)) return { ok: line.endMs - from >= minD, collapsed: 0 };
    let collapsed = 0;
    const plan = [];
    for (const ch of [line.words.filter(w => !isBgWord(w)), line.words.filter(isBgWord)]) {
      if (!ch.length) continue;
      const ws = ch.slice().sort((a, b) => a.startMs - b.startMs);
      if (!ws.some(w => w.startMs < from)) continue;
      if (Math.max(...ws.map(w => w.endMs)) - from < minD * ws.length) return { ok: false, collapsed: Infinity };
      collapsed += ws.filter(w => w.endMs < from + minD).length;
      plan.push(ws);
    }
    if (apply) {
      plan.forEach(ws => {
        let prevMoved = false;
        for (let i = 0; i < ws.length; i++) {
          const minStart = Math.max(from, prevMoved ? ws[i - 1].endMs : -Infinity);
          let moved = false;
          if (ws[i].startMs < minStart) {
            ws[i].startMs = minStart;
            if (ws[i].endMs < minStart + minD) { ws[i].endMs = minStart + minD; moved = true; }
          }
          prevMoved = moved;
        }
      });
    }
    return { ok: true, collapsed };
  }

  const ordered = () => targetLines.slice().sort((a, b) => a.startMs - b.startMs);
  let fixed = 0;

  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    const order = ordered();
    for (let i = 0; i < order.length; i++) {
      const A = order[i];
      for (let j = i + 1; j < order.length; j++) {
        const B = order[j];
        if (B.startMs >= A.endMs) break;       // sorted by start: nothing further can overlap A
        if (B.endMs <= A.endMs) continue;       // B sits inside A: an edge cut cannot fix this
        // Partial overlap: A.start <= B.start < A.end < B.end
        const o1 = cutEnd(A, B.startMs, false);   // option 1: cut A's last block(s)
        const o2 = cutStart(B, A.endMs, false);   // option 2: cut B's first block(s)
        if (!o1.ok && !o2.ok) continue;
        if (o1.ok && (!o2.ok || o1.collapsed <= o2.collapsed)) {
          cutEnd(A, B.startMs, true);
          A.endMs = B.startMs;
        } else {
          cutStart(B, A.endMs, true);
          B.startMs = A.endMs;
        }
        fixed++; changed = true;
      }
    }
    if (!changed) break;
  }

  // Whatever still overlaps could not be fixed by cutting an edge
  let skipped = 0;
  const left = ordered();
  for (let i = 0; i < left.length; i++) {
    for (let j = i + 1; j < left.length && left[j].startMs < left[i].endMs; j++) skipped++;
  }
  return { fixed, skipped };
}
// END fixOverlapsKeepBg

$('tool-remove-overlaps-bg').onclick = () => {
  const { fixed, skipped } = fixOverlapsKeepBg(lines);
  const leftNote = skipped ? ` ${skipped} overlap${skipped > 1 ? 's' : ''} left: one line sits inside another or there is no room to cut an edge.` : '';
  if (fixed > 0) {
    pushHistory(); renderTimeline();
    showToast(`Fixed ${fixed} overlap${fixed > 1 ? 's' : ''}: every word keeps its timestamp, only the block at the line edge was cut.${leftNote}`, 'success', skipped ? 5600 : undefined);
  } else if (skipped) {
    showToast(`Nothing could be cut.${leftNote}`, 'info', 5600);
  } else {
    showToast('No overlaps found', 'info');
  }
  $('tools-menu').classList.remove('open');
};

$('tool-sequentialize-cascade').onclick = () => {
    lines.sort((a, b) => a.startMs - b.startMs);
    let changed = false;
    for (let i = 0; i < lines.length - 1; i++) {
        if (lines[i].endMs > lines[i + 1].startMs) {
            const diff = lines[i].endMs - lines[i + 1].startMs;
            // Push this line and all subsequent lines forward
            for (let k = i + 1; k < lines.length; k++) {
                lines[k].startMs += diff;
                lines[k].endMs += diff;
                if (lines[k].words) {
                    lines[k].words.forEach(w => {
                        w.startMs += diff;
                        w.endMs += diff;
                    });
                }
            }
            changed = true;
        }
    }
    if (changed) {
        pushHistory();
        renderTimeline();
    }
    $('tools-menu').classList.remove('open');
};
$('tool-merge-lines').onclick = () => { mergeSelectedLines(); $('tools-menu').classList.remove('open'); };
$('btn-merge-header').onclick = mergeSelectedLines;

if ($('btn-smart-tools-header')) $('btn-smart-tools-header').onclick = () => openSmartMergeModal(smartToolMode);
$('tool-smart-merge').onclick = () => { $('tools-menu').classList.remove('open'); openSmartMergeModal('merge'); };
$('tool-smart-replace').onclick = () => { $('tools-menu').classList.remove('open'); openSmartMergeModal('replace'); };
$('tool-smart-combined').onclick = () => { $('tools-menu').classList.remove('open'); openSmartMergeModal('combined'); };
document.querySelectorAll('#smart-merge-modal .smart-tool-tab').forEach(tab => {
  tab.onclick = () => setSmartToolMode(tab.dataset.mode);
});

$('smart-merge-cancel').onclick = () => $('smart-merge-modal').style.display = 'none';
$('smart-merge-close-top').onclick = () => $('smart-merge-modal').style.display = 'none';
$('smart-merge-select-file').onclick = () => {
    $('smart-merge-modal').style.display = 'none';
    $('input-smart-merge').click();
};

$('input-smart-merge').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = ev => {
    const content = ev.target.result;
    applySmartMerge(content, detectFormat(f.name, content));
  };
  r.readAsText(f);
  e.target.value = '';
};

let linesToSplit = [];
function openSplitModal() {
  const checks=Array.from(document.querySelectorAll('.line-checkbox:checked')).map(c=>Number(c.dataset.id));
  if(checks.length === 0) return showToast("Please select at least one line to split.", 'warning');
  linesToSplit = lines.filter(l=>checks.includes(l.id));
  
  if (linesToSplit.length === 1) {
    const l = linesToSplit[0];
    const maxW = (l.words && l.words.length > 0) ? l.words.length - 1 : ((l.text || '').trim().split(/\s+/).filter(Boolean).length - 1);
    if(maxW < 1) return showToast("Line only has 1 word — cannot split.", 'warning');
    $('split-word-container').style.opacity = '1';
    $('split-method-word').disabled = false;
    $('split-word-index').max = maxW;
    $('split-word-index').value = Math.max(1, Math.floor((maxW+1)/2));
    updateSplitPreview();
  } else {
    $('split-method-word').disabled = true;
    $('split-word-container').style.opacity = '0.5';
    document.querySelector('input[name="split-method"][value="auto"]').checked = true;
    $('split-word-index').disabled = true;
    $('split-word-preview').textContent = "Auto only for multiple lines";
  }
  $('split-line-modal').style.display='flex';
}

$('btn-split-header').onclick = openSplitModal;
$('tool-split-lines').onclick = () => {
  $('tools-menu').classList.remove('open');
  openSplitModal();
};

$('split-cancel').onclick = () => $('split-line-modal').style.display='none';
function updateSplitPreview() {
    if (linesToSplit.length !== 1) return;
    const idx = parseInt($('split-word-index').value);
    const l = linesToSplit[0];
    const ws = (l.words && l.words.length > 0) ? l.words.map(w=>w.text) : (l.text || '').trim().split(/\s+/).filter(Boolean);
    if(idx > 0 && idx < ws.length) $('split-word-preview').textContent = `... ${ws[idx-1]} | ${ws[idx]} ...`;
    else $('split-word-preview').textContent = "";
}
$('split-word-index').oninput = updateSplitPreview;
document.querySelectorAll('input[name="split-method"]').forEach(r => {
    r.onchange = () => {
        if(r.value === 'word') { $('split-word-index').disabled = false; updateSplitPreview(); }
        else { $('split-word-index').disabled = true; $('split-word-preview').textContent = ""; }
    };
});

$('split-apply').onclick=()=>{
  const checkedMethod = document.querySelector('input[name="split-method"]:checked');
  const method = checkedMethod ? checkedMethod.value : 'gap';
  const rawIdx = parseInt($('split-word-index').value, 10);
  const splitWordIdx = Number.isFinite(rawIdx) ? rawIdx : 1;
  const newLines=[];
  let maxId = nextLineId(lines) - 1;
  const checks = linesToSplit.map(l=>l.id);
  
  lines.forEach(l=>{
    if(checks.includes(l.id)){
      let splitIdx=0;
      if (method === 'word' && linesToSplit.length === 1) splitIdx = splitWordIdx;
      else {
          if(l.words&&l.words.length>1){
              const sortedW = l.words.slice().sort((a,b) => a.startMs - b.startMs);
              let maxGap=-Infinity;for(let i=0;i<sortedW.length-1;i++){let gap=sortedW[i+1].startMs-sortedW[i].endMs;if(gap>maxGap){maxGap=gap;splitIdx=i+1;}}
              l.words = sortedW;
          }else{
              const ws=(l.text||'').trim().split(/\s+/).filter(Boolean);if(ws.length>1)splitIdx=Math.floor(ws.length/2);
          }
      }
      const totalTokens = (l.words && l.words.length > 0) ? l.words.length : (l.text || '').trim().split(/\s+/).filter(Boolean).length;
      if(splitIdx>0 && splitIdx < totalTokens){
          let words1=(l.words && l.words.length > 0)?l.words.slice(0,splitIdx):[];
          let words2=(l.words && l.words.length > 0)?l.words.slice(splitIdx):[];
          const plainParts = (l.text||'').trim().split(/\s+/).filter(Boolean);
          const isBg1 = words1.length ? isLinePureBackground({ isBackground: l.isBackground, role: l.role, words: words1 }) : !!(l.isBackground || l.role === 'x-bg');
          const isBg2 = words2.length ? isLinePureBackground({ isBackground: l.isBackground, role: l.role, words: words2 }) : !!(l.isBackground || l.role === 'x-bg');
          let text1=words1.length?formatLineDisplayText(words1,isBg1):plainParts.slice(0,splitIdx).join(' ');
          let text2=words2.length?formatLineDisplayText(words2,isBg2):plainParts.slice(splitIdx).join(' ');
          let end1=words1.length?Math.max(...words1.map(w=>w.endMs)):l.startMs+(l.endMs-l.startMs)/2;
          let start2=words2.length?Math.min(...words2.map(w=>w.startMs)):end1;
          newLines.push({...l,id:l.id,startMs:l.startMs,endMs:Math.max(l.startMs,end1),text:text1,words:words1,isBackground:isBg1,role:isBg1?'x-bg':null});
          maxId++;
          newLines.push({...l,id:maxId,startMs:start2,endMs:Math.max(start2,l.endMs),text:text2,words:words2,isBackground:isBg2,role:isBg2?'x-bg':null});
      }else newLines.push(l);
    }else newLines.push(l);
  });
  lines=newLines;
  pushHistory();renderTimeline();
  $('split-line-modal').style.display='none';
};

$('tool-sync-line-words').onclick=()=>{lines.forEach(l=>{if(l.words&&l.words.length){l.startMs=Math.min(...l.words.map(w=>w.startMs));l.endMs=Math.max(l.startMs,...l.words.map(w=>w.endMs));}});pushHistory();renderTimeline();$('tools-menu').classList.remove('open');};

$('tool-format-text').onclick=()=>{$('tools-menu').classList.remove('open');$('format-text-modal').style.display='flex';};
$('format-cancel').onclick=()=>$('format-text-modal').style.display='none';
const applyFormat=(type)=>{
  const fmtStr=(s)=>{
    if(!s)return s;
    if(type==='upper')return s.toUpperCase();
    if(type==='lower')return s.toLowerCase();
    if(type==='title')return s.split(' ').map(w=>{
      if(!w)return '';
      const m=w.match(/^(\(+)?(.*)$/);
      const prefix=m[1]||'';
      const rest=m[2]||'';
      return prefix+(rest?rest[0].toUpperCase()+rest.slice(1).toLowerCase():'');
    }).join(' ');
    if(type==='sentence'){
      const idx=s.search(/[^\s(]/);
      if(idx===-1)return s;
      return s.slice(0,idx)+s[idx].toUpperCase()+s.slice(idx+1).toLowerCase();
    }
    return s;
  };
  const checks=document.querySelectorAll('.line-checkbox:checked');
  const sIds=Array.from(checks).map(c=>parseInt(c.dataset.id));
  const tgts=sIds.length?lines.filter(l=>sIds.includes(l.id)):lines;
  tgts.forEach(l=>{
    if(l.words&&l.words.length>0){
      let didFirstSentence=false;
      l.words.forEach(w=>{
        const wt=(w.text||'').trim();
        if(!wt||wt==='\\')return;
        if(type==='sentence'){
          if(!didFirstSentence){w.text=fmtStr(w.text);didFirstSentence=true;}
          else{w.text=w.text.toLowerCase();}
        }else{
          w.text=fmtStr(w.text);
        }
      });
      l.text=formatLineDisplayText(l.words,isLinePureBackground(l));
    }else{
      l.text=fmtStr(l.text||'');
    }
  });
  pushHistory();renderTimeline();$('format-text-modal').style.display='none';
};
$('format-title-case').onclick=()=>applyFormat('title');$('format-sentence-case').onclick=()=>applyFormat('sentence');$('format-uppercase').onclick=()=>applyFormat('upper');$('format-lowercase').onclick=()=>applyFormat('lower');

$('tool-remove-punct').onclick=()=>{
  const punctRe=/[.,\/#!$%\^&\*;:{}=\-_`~()\u266A]/g;
  lines.forEach(l=>{
    if(l.words&&l.words.length>0){
      l.words.forEach(w=>w.text=(w.text||'').replace(punctRe,""));
      l.text=formatLineDisplayText(l.words,isLinePureBackground(l));
    }else{
      const isBg=!!(l.isBackground||l.role==='x-bg');
      const cleaned=(l.text||'').replace(punctRe,"");
      l.text=isBg&&cleaned.trim()?ensureParentheses(cleaned.trim()):cleaned;
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};
$('tool-clear-words').onclick=()=>{lines.forEach(l=>l.words=[]);pushHistory();renderTimeline();$('tools-menu').classList.remove('open');};
$('tool-distribute-words').onclick=()=>{
  const tgts=getToolTargetLines();
  const distChan=(ws,s,e)=>{
    if(!ws.length)return;
    const p=(e-s)/ws.length;
    ws.forEach((w,i)=>{w.startMs=Math.round(s+p*i);w.endMs=Math.round(s+p*(i+1));});
  };
  tgts.forEach(l=>{
    if(!l.words||!l.words.length)return;
    const mainWs=l.words.filter(w=>!isBgWordObj(w)).sort((a,b)=>a.startMs-b.startMs);
    const bgWs=l.words.filter(isBgWordObj).sort((a,b)=>a.startMs-b.startMs);
    if(mainWs.length&&bgWs.length){
      distChan(mainWs,Math.min(...mainWs.map(w=>w.startMs)),Math.max(...mainWs.map(w=>w.endMs)));
      const {startBg,endBg}=partitionBgWords(bgWs,mainWs);
      const groups=(startBg.length&&endBg.length)?[startBg,endBg]:[bgWs];
      groups.forEach(g=>distChan(g,Math.min(...g.map(w=>w.startMs)),Math.max(...g.map(w=>w.endMs))));
    }else{
      distChan(l.words,l.startMs,l.endMs);
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};
$('tool-merge-words-in-lines').onclick=()=>{
  const tgts=getToolTargetLines();
  const allocWordId=wordIdAllocator();
  tgts.forEach(l=>{
    if(!l.words || l.words.length === 0) return;
    const mainWs=l.words.filter(w=>!isBgWordObj(w));
    const bgWs=l.words.filter(isBgWordObj);
    if(mainWs.length && bgWs.length){
      const merged=[];
      const mStart=Math.min(...mainWs.map(w=>w.startMs)), mEnd=Math.max(...mainWs.map(w=>w.endMs));
      const mText=mainWs.map(w=>(w.text||'').trim()).filter(t=>t&&t!=='\\').join(' ');
      if(mText) merged.push({id:allocWordId(),text:mText,startMs:mStart,endMs:mEnd,isBackground:false,role:null,agent:l.agent||null});
      const bStart=Math.min(...bgWs.map(w=>w.startMs)), bEnd=Math.max(...bgWs.map(w=>w.endMs));
      const bText=stripOuterParentheses(bgWs.map(w=>(w.text||'').trim().replace(/^\(+|\)+$/g,'')).filter(Boolean).join(' '));
      if(bText) merged.push({id:allocWordId(),text:bText,startMs:bStart,endMs:bEnd,isBackground:true,role:'x-bg',agent:bgWs[0].agent||l.agent||null});
      if(merged.length){ l.words=merged; l.text=formatLineDisplayText(l.words,false); }
    }else{
      const startMs = Math.min(...l.words.map(w => w.startMs));
      const endMs = Math.max(...l.words.map(w => w.endMs));
      const isBg = isLinePureBackground(l);
      const formatted = formatLineDisplayText(l.words, isBg);
      const mergedText = isBg ? stripOuterParentheses(formatted) : formatted;
      l.isBackground = isBg;
      l.role = isBg ? 'x-bg' : null;
      l.words = [{
        id: allocWordId(),
        text: mergedText,
        startMs,
        endMs,
        isBackground: isBg,
        role: isBg ? 'x-bg' : null,
        agent: l.agent || null
      }];
      l.text = formatLineDisplayText(l.words, isBg);
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};

$('tool-join-words').onclick=()=>{
  const tgts=getToolTargetLines();
  const allocWordId=wordIdAllocator();
  tgts.forEach(l=>{
    if(l.words && l.words.length > 0){
      const mainWs=l.words.filter(w=>!isBgWordObj(w));
      const bgWs=l.words.filter(isBgWordObj);
      if(mainWs.length && bgWs.length){
        const joined=[];
        const mStart=Math.min(...mainWs.map(w=>w.startMs)), mEnd=Math.max(...mainWs.map(w=>w.endMs));
        const mText=mainWs.map(w=>(w.text||'').trim()).filter(t=>t&&t!=='\\').join('');
        if(mText) joined.push({id:allocWordId(),text:mText,startMs:mStart,endMs:mEnd,isBackground:false,role:null,agent:l.agent||null});
        const bStart=Math.min(...bgWs.map(w=>w.startMs)), bEnd=Math.max(...bgWs.map(w=>w.endMs));
        const bText=bgWs.map(w=>(w.text||'').trim().replace(/^\(+|\)+$/g,'')).filter(Boolean).join('');
        if(bText) joined.push({id:allocWordId(),text:bText,startMs:bStart,endMs:bEnd,isBackground:true,role:'x-bg',agent:bgWs[0].agent||l.agent||null});
        if(joined.length){ l.words=joined; l.text=formatLineDisplayText(l.words,false); }
      }else{
        const startMs = Math.min(...l.words.map(w => w.startMs));
        const endMs = Math.max(...l.words.map(w => w.endMs));
        const isBg = isLinePureBackground(l);
        const rawJoined = l.words.map(w => {
          const t = (w.text || '').trim();
          return isBg ? t.replace(/^\(+|\)+$/g, '') : t;
        }).filter(t => t && t !== '\\').join('');
        l.isBackground = isBg;
        l.role = isBg ? 'x-bg' : null;
        l.words = [{
          id: allocWordId(),
          text: rawJoined,
          startMs,
          endMs,
          isBackground: isBg,
          role: isBg ? 'x-bg' : null,
          agent: l.agent || null
        }];
        l.text = formatLineDisplayText(l.words, isBg);
      }
    } else {
      l.text = (l.text || '').replace(/\s+/g, '');
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};

// ── Word blocks by letter count ──
// Same idea as the estimated word timing of the Full Lyrics Preview: a word's share of the time is proportional to its letters.
function getToolTargetLines() {
  const ids = Array.from(document.querySelectorAll('.line-checkbox:checked')).map(c => Number(c.dataset.id));
  return ids.length ? lines.filter(l => ids.includes(l.id)) : lines;
}
function wordIdAllocator() {
  let n = lines.reduce((m, l) => (l.words || []).reduce((mm, w) => Math.max(mm, Number(w.id) || 0), m), 0) + 1;
  return () => n++;
}
const isBgWordObj = w => !!(w && (w.isBackground || w.role === 'x-bg'));
const isBlankWordObj = w => { const t = (w.text || '').trim(); return !t || t === '\\' || t === '[Empty]'; };
// Note: letterWeight & timeWordsByLetters are defined canonically in parser.js (loaded before script.js).
// Re-time the word blocks of one line by letters. Background words keep their own range; blank (ghost) blocks stay where they are.
function distributeLineByLetters(line) {
  const ws = line.words;
  if (!ws || !ws.length) return false;
  const sig = () => ws.map(w => w.startMs + ':' + w.endMs).join('|');
  const before = sig();
  const byStart = (a, b) => a.startMs - b.startMs;
  const main = ws.filter(w => !isBgWordObj(w)).sort(byStart), bg = ws.filter(isBgWordObj).sort(byStart);
  const retime = (chan, s, e) => {
    if (!chan.length) return;
    if (!chan.some(isBlankWordObj)) { if (e > s) timeWordsByLetters(chan, s, e); return; }
    let group = [];
    const flush = () => {
      if (group.length) { const gs = group[0].startMs, ge = group[group.length - 1].endMs; if (ge > gs) timeWordsByLetters(group, gs, ge); group = []; }
    };
    chan.forEach(w => { if (isBlankWordObj(w)) flush(); else group.push(w); });
    flush();
  };
  if (!bg.length) retime(main, line.startMs, line.endMs);
  else {
    const { startBg, endBg } = partitionBgWords(bg, main);
    const bgGroups = (startBg.length && endBg.length) ? [startBg, endBg] : [bg];
    [main, ...bgGroups].forEach(ch => {
      if (ch.length) retime(ch, Math.min(...ch.map(w => w.startMs)), Math.max(...ch.map(w => w.endMs)));
    });
  }
  return sig() !== before;
}
// Split word blocks that hold several words into one block per word. A line without word blocks gets them built from its text.
// Returns how many word blocks were added.
function splitWordsInLine(line, newId) {
  if (!line.words || !line.words.length) {
    const rawText = (line.text || '').trim();
    if (!rawText || rawText === '[Empty]' || !(line.endMs > line.startMs)) return 0;
    const isBg = !!(line.isBackground || line.role === 'x-bg');
    const srcText = isBg ? stripOuterParentheses(rawText) : rawText;
    const toks = srcText.split(/\s+/).filter(Boolean);
    if (!toks.length) return 0;
    line.words = toks.map(t => ({ id: newId(), text: t, startMs: 0, endMs: 0, ...(isBg ? { isBackground: true, role: 'x-bg' } : {}), ...(line.agent ? { agent: line.agent } : {}) }));
    timeWordsByLetters(line.words, line.startMs, line.endMs);
    return toks.length;
  }
  const out = [];
  let added = 0;
  line.words.forEach(w => {
    const text = (w.text || '').trim();
    const toks = (!text || text === '\\' || text === '[Empty]') ? [] : text.split(/\s+/).filter(Boolean);
    if (toks.length < 2) { out.push(w); return; }
    const parts = toks.map((t, i) => ({ ...w, id: i === 0 ? w.id : newId(), text: t })); // keeps agent / x-bg flags
    timeWordsByLetters(parts, w.startMs, w.endMs);
    out.push(...parts);
    added += toks.length - 1;
  });
  if (added) line.words = out;
  return added;
}

$('tool-auto-karaoke').onclick = () => {
  const tgts = getToolTargetLines();
  const newId = wordIdAllocator();
  let made = 0, had = 0;
  tgts.forEach(l => {
    if (l.words && l.words.length) { had++; return; }
    if (splitWordsInLine(l, newId)) made++;
  });
  const hint = had ? ` ${had} line${had > 1 ? 's' : ''} already ${had > 1 ? 'have' : 'has'} word blocks and ${had > 1 ? 'were' : 'was'} left as is (use "Distribute Words by Letters" to re-time them).` : '';
  if (made) {
    pushHistory(); renderTimeline();
    showToast(`Generated word timings for ${made} line${made > 1 ? 's' : ''}, weighted by letter count.${hint}`, 'success', had ? 5600 : undefined);
  } else if (had) {
    showToast(`Nothing to generate: all ${had} line${had > 1 ? 's' : ''} already ${had > 1 ? 'have' : 'has'} word blocks. Use "Distribute Words by Letters" to re-time them, or "Clear All Word Timings" first to rebuild them from the text.`, 'info', 6500);
  } else {
    showToast('Nothing to generate: no lines with text', 'info');
  }
  $('tools-menu').classList.remove('open');
};
$('tool-split-words-in-lines').onclick = () => {
  const tgts = getToolTargetLines();
  const newId = wordIdAllocator();
  let blocks = 0, touched = 0;
  tgts.forEach(l => { const n = splitWordsInLine(l, newId); if (n) { blocks += n; touched++; } });
  if (touched) {
    pushHistory(); renderTimeline();
    showToast(`Split words in ${touched} line${touched > 1 ? 's' : ''}: ${blocks} word block${blocks > 1 ? 's' : ''} added, timed by letter count`, 'success');
  } else {
    showToast('Nothing to split: every word block already holds a single word', 'info');
  }
  $('tools-menu').classList.remove('open');
};
$('tool-distribute-words-letters').onclick = () => {
  const tgts = getToolTargetLines();
  let n = 0;
  tgts.forEach(l => { if (distributeLineByLetters(l)) n++; });
  if (n) {
    pushHistory(); renderTimeline();
    showToast(`Re-timed the word blocks of ${n} line${n > 1 ? 's' : ''} by letter count`, 'success');
  } else {
    showToast('Nothing to re-time: no word blocks, or they already match', 'info');
  }
  $('tools-menu').classList.remove('open');
};
// END word blocks by letter count

$('tool-fill-gaps').onclick=()=>{
  lines.forEach(c=>{
    if(!c.words||!c.words.length)return;
    const mainWs=c.words.filter(w=>!isBgWordObj(w)).sort((a,b)=>a.startMs-b.startMs);
    const bgWs=c.words.filter(isBgWordObj).sort((a,b)=>a.startMs-b.startMs);
    const fillChan=(ch,startBound,endBound)=>{
      if(!ch.length)return;
      if(startBound!==null)ch[0].startMs=Math.min(startBound,endBound!==null?endBound:startBound);
      for(let i=0;i<ch.length-1;i++){
        ch[i+1].startMs=Math.max(ch[i].startMs,ch[i+1].startMs);
        ch[i].endMs=ch[i+1].startMs;
      }
      if(endBound!==null)ch[ch.length-1].endMs=Math.max(ch[ch.length-1].startMs,endBound);
    };
    if(mainWs.length&&bgWs.length){
      fillChan(mainWs,c.startMs,c.endMs);
      const {startBg,endBg}=partitionBgWords(bgWs,mainWs);
      const bgGroups=(startBg.length&&endBg.length)?[startBg,endBg]:[bgWs];
      bgGroups.forEach(g=>fillChan(g,null,null));
    }else{
      c.words.sort((a,b)=>a.startMs-b.startMs);
      fillChan(c.words,c.startMs,c.endMs);
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};

function convertEmptyLinesToGhostWords() {
  if (lines.length === 0) return;
  const origOrder = lines;
  lines = lines.slice().sort((a, b) => a.startMs - b.startMs);

  function isLineBlankEmpty(l) {
    const hasRealWords = l.words && l.words.some(w => {
      const t = (w.text || "").trim();
      return t !== "" && t !== "\\" && t !== "[Empty]";
    });
    if (hasRealWords) return false;
    const lineText = (l.text || "").trim();
    return !lineText || lineText === "[Empty]";
  }

  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = Array.from(checks).map(c => Number(c.dataset.id));
  const hasSelection = sIds.length > 0;

  let convertedCount = 0;
  const newLines = [];
  let prevLyricLine = null;
  const allocWordId = wordIdAllocator();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const isSelected = !hasSelection || sIds.includes(l.id);

    if (isLineBlankEmpty(l) && isSelected) {
      // Do not convert if there is no preceding lyric line above it
      if (!prevLyricLine) {
        newLines.push(l);
      } else {
        const ghostStart = l.startMs;
        const ghostEnd = Math.max(l.endMs, ghostStart + 100);

        if (!prevLyricLine.words || prevLyricLine.words.length === 0) {
          const prevIsBg = !!(prevLyricLine.isBackground || prevLyricLine.role === 'x-bg');
          const prevRaw = (prevLyricLine.text || "").trim();
          prevLyricLine.words = [{
            id: allocWordId(),
            text: prevIsBg ? stripOuterParentheses(prevRaw) : prevRaw,
            startMs: prevLyricLine.startMs,
            endMs: prevLyricLine.endMs,
            isBackground: prevIsBg,
            role: prevLyricLine.role || null,
            agent: prevLyricLine.agent || null
          }];
        }

        const lastWordEnd = prevLyricLine.words.reduce((m, w) => Math.max(m, w.endMs), prevLyricLine.startMs);
        if (ghostStart > lastWordEnd + 10) {
          prevLyricLine.words.push({
            id: allocWordId(),
            text: "",
            startMs: lastWordEnd,
            endMs: ghostStart,
            isBackground: !!(prevLyricLine.isBackground || prevLyricLine.role === 'x-bg'),
            role: prevLyricLine.role || null,
            agent: prevLyricLine.agent || null
          });
        }

        prevLyricLine.words.push({
          id: allocWordId(),
          text: "",
          startMs: ghostStart,
          endMs: ghostEnd,
          isBackground: !!(prevLyricLine.isBackground || prevLyricLine.role === 'x-bg'),
          role: prevLyricLine.role || null,
          agent: prevLyricLine.agent || null
        });

        prevLyricLine.endMs = Math.max(prevLyricLine.endMs, ghostEnd);
        convertedCount++;
      }
    } else {
      newLines.push(l);
      if (!isLineBlankEmpty(l)) {
        prevLyricLine = l;
      }
    }
  }

  if (convertedCount > 0) {
    lines = newLines;
    pushHistory();
    renderTimeline();
    showToast(`Converted ${convertedCount} empty line(s) to ghost word-blocks.`, 'success');
  } else {
    lines = origOrder;
    showToast("No convertible empty lines found.", 'info');
  }
}

function partitionGhostLineSegments(l, minDurationMs = 0) {
  if (!l.words || l.words.length === 0) return null;

  function isWordBlankGhost(w) {
    const t = (w.text || "").trim();
    return !t || t === "\\" || t === "[Empty]";
  }

  if (!l.words.some(isWordBlankGhost)) return null;

  // Partition words into consecutive segments of 'real' and 'ghost' words
  const orderedWords = l.words.slice().sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const rawSegments = [];
  let curSegment = null;

  orderedWords.forEach(w => {
    const segType = isWordBlankGhost(w) ? 'ghost' : 'real';
    if (!curSegment || curSegment.type !== segType) {
      curSegment = { type: segType, words: [w] };
      rawSegments.push(curSegment);
    } else {
      curSegment.words.push(w);
    }
  });

  // Extract ghost segments meeting minDurationMs; merge adjacent kept segments back together
  const segments = [];
  let hasExtractable = false;
  let ghostWordCount = 0;
  let emptyLineCount = 0;

  rawSegments.forEach(seg => {
    const segStart = Math.min(...seg.words.map(w => w.startMs));
    const segEnd = Math.max(...seg.words.map(w => w.endMs));
    const segDur = segEnd - segStart;
    const shouldExtract = seg.type === 'ghost' && (minDurationMs <= 0 || segDur >= minDurationMs);
    const outType = shouldExtract ? 'extract' : 'keep';
    if (shouldExtract) {
      hasExtractable = true;
      ghostWordCount += seg.words.length;
      emptyLineCount++;
    }

    const prev = segments[segments.length - 1];
    if (!prev || prev.type !== outType) {
      segments.push({ type: outType, words: seg.words.slice() });
    } else {
      prev.words.push(...seg.words);
    }
  });

  if (!hasExtractable) return null;
  return { segments, ghostWordCount, emptyLineCount, isWordBlankGhost };
}

function formatGhostDurationLabel(minDurationMs) {
  if (minDurationMs <= 0) return '';
  return minDurationMs % 1000 === 0
    ? ` (≥ ${minDurationMs / 1000}s)`
    : ` (≥ ${minDurationMs} ms)`;
}

function convertGhostWordsToEmptyLines(minDurationMs = 0) {
  if (lines.length === 0) return;
  const ordered = lines.slice().sort((a, b) => a.startMs - b.startMs);

  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = sIds.size > 0;

  let convertedCount = 0;
  const newLines = [];
  let maxId = ordered.reduce((m, l) => Math.max(m, Number(l.id) || 0), 0);
  const linesRefBackup = lines;
  lines = ordered;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const isSelected = !hasSelection || sIds.includes(l.id);

    if (!isSelected) {
      newLines.push(l);
      continue;
    }

    const parsed = partitionGhostLineSegments(l, minDurationMs);
    if (!parsed) {
      newLines.push(l);
      continue;
    }

    const { segments, isWordBlankGhost } = parsed;
    segments.forEach(seg => {
      const segStart = Math.min(...seg.words.map(w => w.startMs));
      const segEnd = Math.max(...seg.words.map(w => w.endMs));
      if (seg.type === 'extract') {
        newLines.push({
          id: ++maxId,
          startMs: segStart,
          endMs: Math.max(segEnd, segStart + 100),
          text: "",
          words: []
        });
        convertedCount += seg.words.length;
      } else {
        const segIsBg = isLinePureBackground({ isBackground: l.isBackground, role: l.role, words: seg.words });
        const segText = formatLineDisplayText(seg.words, segIsBg);
        newLines.push({
          id: ++maxId,
          startMs: segStart,
          endMs: segEnd,
          text: segText,
          words: seg.words,
          isBackground: segIsBg,
          role: segIsBg ? 'x-bg' : null,
          agent: l.agent || null,
          songPart: l.songPart || null
        });
      }
    });
  }

  const durLabel = formatGhostDurationLabel(minDurationMs);
  if (convertedCount > 0) {
    lines = newLines;
    pushHistory();
    renderTimeline();
    showToast(`Converted ${convertedCount} ghost word-block(s)${durLabel} to empty lines.`, 'success');
  } else {
    lines = linesRefBackup;
    showToast(`No ghost word-blocks${durLabel} found to convert.`, 'info');
  }
}

function updateGhostCustomPreview() {
  const preview = $('ghost-custom-preview');
  const input = $('ghost-min-ms');
  if (!preview || !input) return;

  const raw = input.value.trim();
  const ms = Number(raw);
  if (raw === '' || !Number.isFinite(ms) || ms < 0) {
    preview.textContent = 'Enter a valid duration (0 ms or greater).';
    preview.style.color = '#ff7875';
    return;
  }

  const minMs = Math.round(ms);
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = sIds.size > 0;
  const scope = hasSelection ? `in ${sIds.size} selected line(s)` : 'across all lines';

  let ghostBlocks = 0;
  let emptyLines = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (hasSelection && !sIds.has(l.id)) continue;
    const parsed = partitionGhostLineSegments(l, minMs);
    if (!parsed) continue;
    ghostBlocks += parsed.ghostWordCount;
    emptyLines += parsed.emptyLineCount;
  }

  preview.style.color = 'var(--text-muted)';
  const secStr = `${(minMs / 1000).toFixed(minMs % 1000 === 0 ? 1 : 2)} s`;
  if (ghostBlocks > 0) {
    preview.textContent = `Threshold: ≥ ${minMs} ms (${secStr}) — will convert ${ghostBlocks} ghost word-block(s) into ${emptyLines} empty line(s) ${scope}.`;
  } else {
    preview.textContent = `Threshold: ≥ ${minMs} ms (${secStr}) — no matching ghost word-blocks ${scope}.`;
  }
}

if ($('tool-empty-lines-to-ghost-words')) {
  $('tool-empty-lines-to-ghost-words').onclick = () => {
    convertEmptyLinesToGhostWords();
    $('tools-menu').classList.remove('open');
  };
}

if ($('tool-ghost-words-to-empty-lines')) {
  $('tool-ghost-words-to-empty-lines').onclick = () => {
    convertGhostWordsToEmptyLines();
    $('tools-menu').classList.remove('open');
  };
}

if ($('tool-ghost-words-to-empty-lines-1s')) {
  $('tool-ghost-words-to-empty-lines-1s').onclick = () => {
    convertGhostWordsToEmptyLines(1000);
    $('tools-menu').classList.remove('open');
  };
}

if ($('tool-ghost-words-to-empty-lines-custom')) {
  $('tool-ghost-words-to-empty-lines-custom').onclick = () => {
    $('tools-menu').classList.remove('open');
    if (!lines.length) {
      showToast('No lines loaded.', 'info');
      return;
    }
    const modal = $('ghost-custom-modal');
    const input = $('ghost-min-ms');
    modal.style.display = 'flex';
    updateGhostCustomPreview();
    input.focus();
    input.select();
  };
}

if ($('ghost-custom-cancel')) {
  $('ghost-custom-cancel').onclick = () => {
    $('ghost-custom-modal').style.display = 'none';
  };
}

if ($('ghost-custom-apply')) {
  $('ghost-custom-apply').onclick = () => {
    const input = $('ghost-min-ms');
    const raw = input.value.trim();
    const ms = Number(raw);
    if (raw === '' || !Number.isFinite(ms) || ms < 0) {
      showToast('Please enter a valid duration (0 ms or greater).', 'warning');
      input.focus();
      input.select();
      return;
    }
    $('ghost-custom-modal').style.display = 'none';
    convertGhostWordsToEmptyLines(Math.round(ms));
  };
}

if ($('ghost-min-ms')) {
  $('ghost-min-ms').addEventListener('input', updateGhostCustomPreview);
  $('ghost-min-ms').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('ghost-custom-apply').click();
  });
}

document.querySelectorAll('.ghost-preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = $('ghost-min-ms');
    if (!input) return;
    input.value = btn.dataset.ms;
    updateGhostCustomPreview();
    input.focus();
  });
});

function removeBackgroundVocals() {
  if (!lines.length) {
    showToast('No lines loaded.', 'info');
    return;
  }
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = sIds.size > 0;

  let removedLinesCount = 0;
  let cleanedLinesCount = 0;
  const newLines = [];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (hasSelection && !sIds.has(l.id)) {
      newLines.push(l);
      continue;
    }

    const realWords = (l.words || []).filter(w => !isBlankWordObj(w));
    const isPureBg = !!(l.isBackground || l.role === 'x-bg') || (realWords.length > 0 && realWords.every(isBgWordObj));

    if (isPureBg) {
      removedLinesCount++;
      continue;
    }

    if (l.words && l.words.some(isBgWordObj)) {
      const remaining = l.words.filter(w => !isBgWordObj(w));
      l.words = remaining;
      l.isBackground = false;
      l.role = null;
      l.text = formatLineDisplayText(remaining, false);
      if (remaining.length > 0) {
        l.startMs = Math.min(...remaining.map(w => w.startMs));
        l.endMs = Math.max(l.startMs + 20, Math.max(...remaining.map(w => w.endMs)));
      }
      cleanedLinesCount++;
    }
    newLines.push(l);
  }

  if (removedLinesCount > 0 || cleanedLinesCount > 0) {
    lines = newLines;
    pushHistory();
    renderTimeline();
    const parts = [];
    if (removedLinesCount > 0) parts.push(`${removedLinesCount} BG line${removedLinesCount > 1 ? 's' : ''} removed`);
    if (cleanedLinesCount > 0) parts.push(`${cleanedLinesCount} mixed line${cleanedLinesCount > 1 ? 's' : ''} cleaned`);
    showToast(`Removed background vocals (${parts.join(', ')}).`, 'success');
  } else {
    showToast('No background vocals found to remove.', 'info');
  }
}

function convertBgVocalsToMainLines() {
  if (!lines.length) {
    showToast('No lines loaded.', 'info');
    return;
  }
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = sIds.size > 0;

  let maxLineId = lines.reduce((m, l) => Math.max(m, Number(l.id) || 0), 0);
  const allocWordId = wordIdAllocator();
  let convertedCount = 0;
  let extractedLinesAdded = 0;
  const newLines = [];

  function buildMainLineFromBgWords(bgWordList, templateLine, reuseLineId = null) {
    const cleanedWords = bgWordList
      .filter(w => !isBlankWordObj(w))
      .sort((a, b) => a.startMs - b.startMs)
      .map(w => {
        const rawT = (w.text || '').trim();
        const cleanT = rawT.replace(/^\(+/, '').replace(/\)+$/, '') || rawT;
        const nextW = {
          ...w,
          id: reuseLineId !== null ? w.id : allocWordId(),
          text: cleanT,
          isBackground: false,
          role: null,
          agent: w.agent || templateLine.agent || null
        };
        delete nextW.bgPos;
        delete nextW.tokenIdx;
        return nextW;
      })
      .filter(w => w.text.length > 0);

    if (cleanedWords.length === 0) return null;
    const sMs = Math.min(...cleanedWords.map(w => w.startMs));
    const eMs = Math.max(sMs + 20, Math.max(...cleanedWords.map(w => w.endMs)));
    return {
      id: reuseLineId !== null ? reuseLineId : (++maxLineId),
      startMs: sMs,
      endMs: eMs,
      text: formatLineDisplayText(cleanedWords, false),
      words: cleanedWords,
      isBackground: false,
      role: null,
      agent: templateLine.agent || null,
      ...(templateLine.songPart ? { songPart: templateLine.songPart } : {})
    };
  }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (hasSelection && !sIds.has(l.id)) {
      newLines.push(l);
      continue;
    }

    if (!l.words || l.words.length === 0) {
      if (l.isBackground || l.role === 'x-bg') {
        l.isBackground = false;
        l.role = null;
        l.text = stripOuterParentheses(l.text || '');
        convertedCount++;
      }
      newLines.push(l);
      continue;
    }

    const realWords = l.words.filter(w => !isBlankWordObj(w));
    const lineFlagBg = !!(l.isBackground || l.role === 'x-bg');
    const hasBgWords = realWords.some(isBgWordObj);

    if (!lineFlagBg && !hasBgWords) {
      newLines.push(l);
      continue;
    }

    const mainWords = lineFlagBg ? [] : l.words.filter(w => !isBgWordObj(w));
    const realMainWords = mainWords.filter(w => !isBlankWordObj(w));
    const bgWords = lineFlagBg ? realWords : realWords.filter(isBgWordObj);

    if (realMainWords.length === 0) {
      const hasBothStartAndEnd = bgWords.some(w => w.bgPos === 'start') && bgWords.some(w => w.bgPos === 'end');
      if (hasBothStartAndEnd) {
        const { startBg, endBg } = partitionBgWords(bgWords, []);
        const lStart = buildMainLineFromBgWords(startBg, l, l.id);
        const lEnd = buildMainLineFromBgWords(endBg, l, null);
        if (lStart) { newLines.push(lStart); convertedCount++; }
        if (lEnd) { newLines.push(lEnd); convertedCount++; extractedLinesAdded++; }
      } else {
        const convertedLine = buildMainLineFromBgWords(bgWords, l, l.id);
        if (convertedLine) {
          newLines.push(convertedLine);
          convertedCount++;
        } else {
          l.isBackground = false;
          l.role = null;
          l.text = stripOuterParentheses(l.text || '');
          newLines.push(l);
          convertedCount++;
        }
      }
    } else {
      const { startBg, endBg } = partitionBgWords(bgWords, realMainWords);
      l.words = mainWords;
      l.isBackground = false;
      l.role = null;
      l.startMs = Math.min(...mainWords.map(w => w.startMs));
      l.endMs = Math.max(l.startMs + 20, Math.max(...mainWords.map(w => w.endMs)));
      l.text = formatLineDisplayText(mainWords, false);

      const emitted = [l];
      if (startBg.length > 0) {
        const sLine = buildMainLineFromBgWords(startBg, l, null);
        if (sLine) { emitted.push(sLine); convertedCount++; extractedLinesAdded++; }
      }
      if (endBg.length > 0) {
        const eLine = buildMainLineFromBgWords(endBg, l, null);
        if (eLine) { emitted.push(eLine); convertedCount++; extractedLinesAdded++; }
      }
      emitted.sort((a, b) => a.startMs - b.startMs);
      newLines.push(...emitted);
    }
  }

  if (convertedCount > 0) {
    if (extractedLinesAdded > 0) {
      newLines.sort((a, b) => a.startMs - b.startMs);
    }
    lines = newLines;
    pushHistory();
    renderTimeline();
    showToast(`Converted ${convertedCount} background vocal group(s) into main lyrics line(s).`, 'success');
  } else {
    showToast('No background vocals found to convert.', 'info');
  }
}

function convertWordBlocksToLines() {
  if (!lines.length) {
    showToast('No lines loaded.', 'info');
    return;
  }
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const sIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = sIds.size > 0;

  let maxLineId = lines.reduce((m, l) => Math.max(m, Number(l.id) || 0), 0);
  const allocWordId = wordIdAllocator();
  let touchedLines = 0;
  let lyricLinesOut = 0;
  let emptyLinesOut = 0;
  const newLines = [];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (hasSelection && !sIds.has(l.id)) {
      newLines.push(l);
      continue;
    }

    let ws = (l.words && l.words.length > 0) ? l.words.slice() : null;
    if (!ws) {
      const trimmed = (l.text || '').trim();
      if (!trimmed || trimmed === '[Empty]') {
        newLines.push(l);
        continue;
      }
      const isLineBg = !!(l.isBackground || l.role === 'x-bg');
      const sourceTxt = isLineBg ? stripOuterParentheses(trimmed) : trimmed;
      const toks = sourceTxt.split(/\s+/).filter(Boolean);
      if (toks.length <= 1) {
        newLines.push(l);
        continue;
      }
      ws = toks.map(t => ({
        id: allocWordId(),
        text: t,
        startMs: l.startMs,
        endMs: Math.max(l.startMs + 20, l.endMs),
        isBackground: isLineBg,
        role: isLineBg ? 'x-bg' : null,
        agent: l.agent || null
      }));
      timeWordsByLetters(ws, l.startMs, Math.max(l.startMs + 20, l.endMs));
    }

    if (ws.length === 1 && !isBlankWordObj(ws[0])) {
      newLines.push(l);
      continue;
    }

    ws.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    ws.forEach(w => {
      if (isBlankWordObj(w)) {
        newLines.push({
          id: ++maxLineId,
          startMs: w.startMs,
          endMs: Math.max(w.endMs, w.startMs + 20),
          text: "",
          words: []
        });
        emptyLinesOut++;
      } else {
        const wIsBg = !!(l.isBackground || l.role === 'x-bg' || w.isBackground || w.role === 'x-bg');
        const rawTxt = (w.text || '').trim();
        const wordTxt = wIsBg ? (rawTxt.replace(/^\(+/, '').replace(/\)+$/, '') || rawTxt) : rawTxt;
        const singleW = {
          ...w,
          id: allocWordId(),
          text: wordTxt,
          startMs: w.startMs,
          endMs: Math.max(w.endMs, w.startMs + 20),
          isBackground: wIsBg,
          role: wIsBg ? 'x-bg' : null,
          agent: w.agent || l.agent || null
        };
        delete singleW.bgPos;
        delete singleW.tokenIdx;

        newLines.push({
          id: ++maxLineId,
          startMs: singleW.startMs,
          endMs: singleW.endMs,
          text: wIsBg ? ensureParentheses(wordTxt) : wordTxt,
          words: [singleW],
          isBackground: wIsBg,
          role: wIsBg ? 'x-bg' : null,
          agent: singleW.agent || null,
          ...(l.songPart ? { songPart: l.songPart } : {})
        });
        lyricLinesOut++;
      }
    });
    touchedLines++;
  }

  if (touchedLines > 0) {
    lines = newLines;
    pushHistory();
    renderTimeline();
    const extra = emptyLinesOut > 0 ? ` (${lyricLinesOut} lyric line${lyricLinesOut !== 1 ? 's' : ''}, ${emptyLinesOut} empty line${emptyLinesOut !== 1 ? 's' : ''})` : ` (${lyricLinesOut} lyric line${lyricLinesOut !== 1 ? 's' : ''})`;
    showToast(`Converted word-blocks from ${touchedLines} line${touchedLines > 1 ? 's' : ''} into lines${extra}.`, 'success');
  } else {
    showToast('Nothing to split: target lines already have at most 1 word block and no ghost blocks.', 'info');
  }
}

if ($('tool-remove-bg-vocals')) {
  $('tool-remove-bg-vocals').onclick = () => {
    removeBackgroundVocals();
    $('tools-menu').classList.remove('open');
  };
}
if ($('tool-bg-to-main')) {
  $('tool-bg-to-main').onclick = () => {
    convertBgVocalsToMainLines();
    $('tools-menu').classList.remove('open');
  };
}
if ($('tool-words-to-lines')) {
  $('tool-words-to-lines').onclick = () => {
    convertWordBlocksToLines();
    $('tools-menu').classList.remove('open');
  };
}

$('tool-remove-word-overlaps').onclick=()=>{
  lines.forEach(l=>{
    if(l.words && l.words.length > 0){
      const minD = 20;
      const fixChan = (ws) => {
        if (!ws.length) return;
        ws.sort((a, b) => a.startMs - b.startMs);
        // First pass: ensure all words have min duration
        ws.forEach(w => {
          if(w.endMs < w.startMs + minD) w.endMs = w.startMs + minD;
        });
        // Second pass: resolve overlaps sequentially
        for(let i=0; i<ws.length-1; i++){
          if(ws[i].endMs > ws[i+1].startMs){
            ws[i+1].startMs = ws[i].endMs;
            if(ws[i+1].endMs < ws[i+1].startMs + minD){
              ws[i+1].endMs = ws[i+1].startMs + minD;
            }
          }
        }
        // Final check: clamp to line end if possible, but respect min duration
        if(ws[ws.length-1].endMs > l.endMs && ws[0].startMs >= l.startMs) {
          ws[ws.length-1].endMs = Math.max(ws[ws.length-1].startMs + minD, l.endMs);
        }
      };
      const mainWs = l.words.filter(w => !isBgWordObj(w));
      const bgWs = l.words.filter(isBgWordObj);
      if (mainWs.length && bgWs.length) {
        fixChan(mainWs);
        fixChan(bgWs);
      } else {
        l.words.sort((a, b) => a.startMs - b.startMs);
        fixChan(l.words);
      }
    }
  });
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};
function mergeEmptyWordsInLine(l) {
  if(!l.words || !l.words.length) return;
  
  // 1. Sort and remove truly invalid blank blocks (zero duration or zero timestamps)
  l.words.sort((a, b) => a.startMs - b.startMs);
  l.words = l.words.filter(w => {
      const t = (w.text || "").trim();
      if (t && t !== "\\" && t !== "[Empty]") return true; // Keep real words
      if (w.endMs <= w.startMs) return false;
      if (w.startMs === 0 && w.endMs === 0) return false;
      return true;
  });

  if(l.words.length < 2) {
    l.text = formatLineDisplayText(l.words, isLinePureBackground(l));
    return;
  }

  function mergeChannelBlanks(ws) {
    if (ws.length < 2) return ws;
    const pass1 = [];
    ws.forEach(w => {
      const t = (w.text || "").trim();
      const isBlank = !t || t === "\\";
      if (!isBlank) {
        pass1.push({ ...w });
      } else if (pass1.length > 0) {
        pass1[pass1.length - 1].endMs = Math.max(pass1[pass1.length - 1].endMs, w.endMs);
      } else {
        pass1.push({ ...w, text: "" });
      }
    });
    const firstRealIdx = pass1.findIndex(w => (w.text || "").trim());
    if (firstRealIdx > 0) {
      const startMs = pass1[0].startMs;
      const sliced = pass1.slice(firstRealIdx);
      sliced[0].startMs = Math.min(sliced[0].startMs, startMs);
      return sliced;
    }
    return pass1;
  }

  const mainWs = l.words.filter(w => !w.isBackground && w.role !== 'x-bg');
  const bgWs = l.words.filter(w => w.isBackground || w.role === 'x-bg');
  if (mainWs.length > 0 && bgWs.length > 0) {
    const startBg = bgWs.filter(w => w.bgPos === 'start');
    const endBg = bgWs.filter(w => w.bgPos === 'end');
    const otherBg = bgWs.filter(w => w.bgPos !== 'start' && w.bgPos !== 'end');
    l.words = [
      ...mergeChannelBlanks(startBg),
      ...mergeChannelBlanks(mainWs),
      ...mergeChannelBlanks(endBg),
      ...mergeChannelBlanks(otherBg)
    ];
  } else {
    l.words = mergeChannelBlanks(l.words);
  }
  // Sync the line text to the remaining words while preserving BG parentheses
  l.text = formatLineDisplayText(l.words, isLinePureBackground(l));
}

$('tool-remove-empty').onclick=()=>{
  lines.forEach(l=>mergeEmptyWordsInLine(l));
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};
$('tool-compact-ws').onclick=()=>{
  lines.forEach(l=>{l.text=(l.text||'').replace(/\s+/g,' ').trim();if(l.words)l.words.forEach(w=>w.text=(w.text||'').trim());});
  pushHistory();renderTimeline();$('tools-menu').classList.remove('open');
};

// Hot Fix (one-click combo; applies to selected lines, or all lines if none are selected)
function performHotFix() {
  if (!lines.length) return;

  const checks = document.querySelectorAll('.line-checkbox:checked');
  const selectedIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const hasSelection = selectedIds.size > 0;
  const targetLines = hasSelection ? lines.filter(l => selectedIds.has(l.id)) : lines;
  if (!targetLines.length) return;

  function hasLineBg(l) {
    return !!(l.isBackground || l.role === 'x-bg' || (l.words && l.words.some(w => w.isBackground || w.role === 'x-bg')));
  }

  const beforeSig = JSON.stringify(lines);
  const orderedLines = hasSelection
    ? [...lines].sort((a, b) => a.startMs - b.startMs)
    : (lines.sort((a, b) => a.startMs - b.startMs), lines);

  // 1. Text & Basic cleanup
  targetLines.forEach(l => {
    l.text = (l.text || "").replace(/\s+/g,' ').trim();
    if(l.words) {
      l.words.forEach(w => w.text = (w.text || "").trim());
      if (!hasLineBg(l)) {
        mergeEmptyWordsInLine(l);
      }
    }
  });
  
  // 2. Resolve Line-Level Overlaps & Word Jumps (only shrink non-BG words inside line bounds)
  const minD = 20;
  for (let i = 0; i < orderedLines.length - 1; i++) {
    const curr = orderedLines[i];
    const next = orderedLines[i + 1];
    if (hasSelection && !selectedIds.has(curr.id)) continue;
    if (curr.endMs > next.startMs) {
      curr.endMs = Math.max(curr.startMs, next.startMs);
      if (curr.words && curr.words.length > 0 && !hasLineBg(curr)) {
        curr.words.sort((a, b) => a.startMs - b.startMs);
        curr.words.forEach(w => {
          if (w.startMs > curr.endMs) w.startMs = Math.max(curr.startMs, curr.endMs - minD);
          if (w.endMs > curr.endMs) w.endMs = Math.max(w.startMs, curr.endMs);
        });
        for (let j = 0; j < curr.words.length - 1; j++) {
          if (curr.words[j].endMs > curr.words[j + 1].startMs) {
            curr.words[j + 1].startMs = curr.words[j].endMs;
            curr.words[j + 1].endMs = Math.max(
              curr.words[j + 1].startMs,
              Math.min(curr.endMs, Math.max(curr.words[j + 1].endMs, curr.words[j + 1].startMs + minD))
            );
          }
        }
      }
    }
  }

  // 3. Final monotonic gap fill within lines (ONLY for lines without background vocals)
  targetLines.forEach(l => {
    if (!hasLineBg(l) && l.words && l.words.length > 0) {
      l.words.sort((a, b) => a.startMs - b.startMs);
      l.words[0].startMs = Math.min(l.startMs, l.endMs);
      for (let i = 0; i < l.words.length - 1; i++) {
        l.words[i + 1].startMs = Math.max(l.words[i].startMs, Math.min(l.endMs, l.words[i + 1].startMs));
        l.words[i].endMs = l.words[i + 1].startMs;
      }
      l.words[l.words.length - 1].endMs = Math.max(l.words[l.words.length - 1].startMs, l.endMs);
    }
  });
  
  if (JSON.stringify(lines) !== beforeSig) {
    waveformCache.clear();
    pushHistory();
    renderTimeline();
  }
}

$('btn-hotfix').onclick = performHotFix;
$('tool-hotfix').onclick = () => { performHotFix(); $('tools-menu').classList.remove('open'); };

let copyPlainTextResetTimer = null;
async function copyPlainTextToClipboard() {
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const selectedIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const targetLines = selectedIds.size ? lines.filter(l => selectedIds.has(l.id)) : lines;
  const plainLines = targetLines.map(l => String(l.text || '').trim()).filter(Boolean);
  if (!plainLines.length) {
    showToast('No lyrics text to copy.', 'warning');
    return;
  }
  const text = plainLines.join('\n');
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (_) {
    ok = false;
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (_) {
      ok = false;
    }
  }
  if (!ok) {
    showToast('Could not copy to clipboard.', 'error');
    return;
  }
  const btn = $('btn-copy-plain-text');
  if (btn) {
    btn.classList.add('is-copied');
    const icon = btn.querySelector('i');
    if (icon) icon.className = 'fas fa-check';
    clearTimeout(copyPlainTextResetTimer);
    copyPlainTextResetTimer = setTimeout(() => {
      btn.classList.remove('is-copied');
      if (icon) icon.className = 'fas fa-copy';
    }, 1500);
  }
  const scopeLabel = selectedIds.size ? ' selected' : '';
  showToast(`Copied ${plainLines.length}${scopeLabel} line(s) as plain text.`, 'success');
}
if ($('btn-copy-plain-text')) {
  $('btn-copy-plain-text').onclick = copyPlainTextToClipboard;
}

// Shift Time Modal
$('shift-minus-500').onclick=()=>$('shift-amount').value=parseInt($('shift-amount').value||0)-500;
$('shift-minus-100').onclick=()=>$('shift-amount').value=parseInt($('shift-amount').value||0)-100;
$('shift-plus-100').onclick=()=>$('shift-amount').value=parseInt($('shift-amount').value||0)+100;
$('shift-plus-500').onclick=()=>$('shift-amount').value=parseInt($('shift-amount').value||0)+500;
$('shift-cancel').onclick=()=>$('shift-modal').style.display='none';
$('shift-apply').onclick=()=>{
  const ms=parseInt($('shift-amount').value, 10)||0;
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const selectedIds = new Set(Array.from(checks).map(c => Number(c.dataset.id)));
  const targetLines = selectedIds.size ? lines.filter(l => selectedIds.has(l.id)) : lines;
  if (ms < 0) {
    targetLines.forEach(l => {
      const minStart = l.words && l.words.length ? Math.min(l.startMs, ...l.words.map(w => w.startMs)) : l.startMs;
      const eff = Math.max(ms, -Math.max(0, minStart));
      l.startMs += eff; l.endMs += eff;
      if (l.words) l.words.forEach(w => { w.startMs += eff; w.endMs += eff; });
    });
  } else {
    targetLines.forEach(l => {
      l.startMs += ms; l.endMs += ms;
      if (l.words) l.words.forEach(w => { w.startMs += ms; w.endMs += ms; });
    });
  }
  pushHistory();renderTimeline();$('shift-modal').style.display='none';
};

// Selection Logic
$('check-all-lines').onclick = (e) => {
    const cbs = document.querySelectorAll('.line-checkbox');
    const checkedCount = document.querySelectorAll('.line-checkbox:checked').length;
    
    // If some or all lines are selected, the next state should be "none" (unchecked).
    // If no lines are selected, the next state should be "all" (checked).
    const nextState = checkedCount === 0;
    
    cbs.forEach(cb => cb.checked = nextState);
    updateSelectionCount();
};

function updateSelectionCount() {
    const cbs = document.querySelectorAll('.line-checkbox');
    const checked = document.querySelectorAll('.line-checkbox:checked');
    const master = $('check-all-lines');
    const label = $('check-all-label');
    const delLabel = $('delete-selected-label');

    // Reflect selection on track cards
    cbs.forEach(cb => {
        const tr = cb.closest('.timeline-track');
        if (tr) tr.classList.toggle('selected', cb.checked);
    });

    if (label) {
        label.textContent = checked.length === 0 ? "Select" : `Selected (${checked.length})`;
    }
    if (delLabel) {
        delLabel.textContent = checked.length === 0 ? "Delete Selected" : `Delete Selected (${checked.length})`;
    }

    if (checked.length === 0) {
        master.checked = false;
        master.indeterminate = false;
    } else if (checked.length === cbs.length) {
        master.checked = true;
        master.indeterminate = false;
    } else {
        master.checked = false;
        master.indeterminate = true;
    }
}

function toggleCheckActiveLine() {
    if (!lines.length) return;
    const primary = activeLineId != null ? $(`tc-${activeLineId}`) : null;
    let track = (primary && primary.classList.contains('active'))
        ? primary
        : document.querySelector('.timeline-track.active');
    if (!track) {
        const picked = pickLineAt(currentTime);
        if (picked) track = $(`tc-${picked.id}`);
    }
    if (!track) {
        showToast('No active line to check/uncheck', 'info', 1800);
        return;
    }
    const cb = track.querySelector('.line-checkbox');
    if (!cb) return;
    cb.checked = !cb.checked;
    updateSelectionCount();
}

// Find & Replace Modal
let frMatches = [];
let frCurrentIdx = -1;

function frEscapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getFrTargetLines() {
  const checks = document.querySelectorAll('.line-checkbox:checked');
  const selectedIds = Array.from(checks).map(c => Number(c.dataset.id));
  return {
    targetLines: selectedIds.length ? lines.filter(l => selectedIds.includes(l.id)) : lines,
    hasSelection: selectedIds.length > 0
  };
}

function clearFindHighlights() {
  document.querySelectorAll('.word-block.fr-match, .word-block.fr-current').forEach(el => {
    el.classList.remove('fr-match', 'fr-current');
  });
  document.querySelectorAll('.timeline-track.fr-line-match, .timeline-track.fr-line-current').forEach(el => {
    el.classList.remove('fr-line-match', 'fr-line-current');
  });
}

function collectFindMatches(query, caseSensitive, targetLines) {
  const found = [];
  if (!query) return found;
  const flags = caseSensitive ? 'g' : 'gi';
  const re = new RegExp(frEscapeRegExp(query), flags);

  for (const l of targetLines) {
    let lineMatchedInWords = false;
    if (l.words && l.words.length > 0) {
      for (const w of l.words) {
        const text = w.text || '';
        if (!text) continue;
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text)) !== null) {
          found.push({ lineId: l.id, wordId: w.id, startIdx: m.index, endIdx: m.index + m[0].length, isWord: true });
          lineMatchedInWords = true;
          if (m[0].length === 0) break;
        }
      }
    }
    if (!lineMatchedInWords) {
      const text = l.text || '';
      if (!text) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        found.push({ lineId: l.id, wordId: null, startIdx: m.index, endIdx: m.index + m[0].length, isWord: false });
        if (m[0].length === 0) break;
      }
    }
  }
  return found;
}

function updateFindHighlights(shouldScroll = false) {
  clearFindHighlights();
  const query = $('find-text') ? $('find-text').value : '';
  const statusEl = $('fr-status');
  const prevBtn = $('fr-prev');
  const nextBtn = $('fr-next');
  const repOneBtn = $('fr-replace-one');
  const { hasSelection } = getFrTargetLines();

  if (!query) {
    if (statusEl) {
      statusEl.textContent = hasSelection ? 'Type to find (selected lines)' : 'Type to find';
      statusEl.classList.remove('fr-status-empty');
    }
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    if (repOneBtn) repOneBtn.disabled = true;
    return;
  }

  const scopeSuffix = hasSelection ? ' (selected)' : '';
  if (frMatches.length === 0) {
    if (statusEl) {
      statusEl.textContent = `No matches${scopeSuffix}`;
      statusEl.classList.add('fr-status-empty');
    }
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    if (repOneBtn) repOneBtn.disabled = true;
    return;
  }

  if (statusEl) {
    statusEl.textContent = `${frCurrentIdx + 1} of ${frMatches.length}${scopeSuffix}`;
    statusEl.classList.remove('fr-status-empty');
  }
  if (prevBtn) prevBtn.disabled = false;
  if (nextBtn) nextBtn.disabled = false;
  if (repOneBtn) repOneBtn.disabled = false;

  frMatches.forEach((m, idx) => {
    const refs = trackEls[m.lineId];
    const tr = (refs && refs.tr) || $(`tc-${m.lineId}`);
    const we = m.isWord ? ((refs && refs.wordEls && refs.wordEls[m.wordId]) || $(`w-${m.wordId}`)) : null;
    if (we) {
      we.classList.add('fr-match');
      if (idx === frCurrentIdx) we.classList.add('fr-current');
    } else if (tr) {
      tr.classList.add('fr-line-match');
      if (idx === frCurrentIdx) tr.classList.add('fr-line-current');
    }
  });

  if (shouldScroll && frCurrentIdx >= 0 && frCurrentIdx < frMatches.length) {
    const cur = frMatches[frCurrentIdx];
    const line = lines.find(l => l.id === cur.lineId);
    const refs = trackEls[cur.lineId];
    const tr = (refs && refs.tr) || $(`tc-${cur.lineId}`);
    const we = cur.isWord ? ((refs && refs.wordEls && refs.wordEls[cur.wordId]) || $(`w-${cur.wordId}`)) : null;
    if (tr) {
      scrollTimelineTo({
        top: getVerticalScrollTarget(tr, 'center'),
        left: (we && line) ? getHorizontalScrollTarget(we, refs || null, line) : null,
        behavior: 'smooth'
      });
    }
    if (we) {
      we.classList.add('pulse-focus');
      setTimeout(() => we.classList.remove('pulse-focus'), 900);
    }
  }
}

function refreshFindMatches(resetIdx = true, shouldScroll = false) {
  const query = $('find-text') ? $('find-text').value : '';
  const caseSensitive = !!($('fr-case-sensitive') && $('fr-case-sensitive').checked);
  const { targetLines } = getFrTargetLines();
  frMatches = collectFindMatches(query, caseSensitive, targetLines);
  if (frMatches.length === 0) {
    frCurrentIdx = -1;
  } else if (resetIdx || frCurrentIdx < 0 || frCurrentIdx >= frMatches.length) {
    frCurrentIdx = 0;
  }
  updateFindHighlights(shouldScroll);
}

function stepFindMatch(dir) {
  const query = $('find-text') ? $('find-text').value : '';
  if (!query) {
    if ($('find-text')) $('find-text').focus();
    return;
  }
  if (frMatches.length === 0) {
    refreshFindMatches(true, true);
    return;
  }
  frCurrentIdx = (frCurrentIdx + dir + frMatches.length) % frMatches.length;
  updateFindHighlights(true);
}

function openFindReplaceModal() {
  const modal = $('find-replace-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  refreshFindMatches(true, false);
  const input = $('find-text');
  if (input) {
    input.focus();
    input.select();
  }
}

function closeFindReplaceModal() {
  const modal = $('find-replace-modal');
  if (modal) modal.style.display = 'none';
  clearFindHighlights();
}

function replaceTextSpanInWordBlocks(line, startIdx, endIdx, replacement, allocWordId) {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return false;
  const isPureBg = isLinePureBackground(line);
  // Build character offsets matching the non-blank words in timeline order
  const indexed = line.words
    .map((w, arrIdx) => ({ w, arrIdx, text: (w.text || '').trim() }))
    .filter(item => item.text && item.text !== '\\' && item.text !== '[Empty]');
  if (!indexed.length) return false;

  const segs = [];
  let cursor = 0;
  for (let i = 0; i < indexed.length; i++) {
    if (i > 0) cursor += 1; // single space separator
    const t = isPureBg ? indexed[i].text.replace(/^\(+/, '').replace(/\)+$/, '') : indexed[i].text;
    segs.push({ ...indexed[i], cleanText: t, start: cursor, end: cursor + t.length });
    cursor += t.length;
  }
  const joined = segs.map(s => s.cleanText).join(' ');
  const lineText = line.text || '';

  // Map match range from line.text into joined (accounting for outer parens offset on pure BG lines)
  let adjStart = startIdx;
  let adjEnd = endIdx;
  if (joined !== lineText) {
    let leadShift = 0;
    if (isPureBg && lineText.startsWith('(')) {
      const innerStart = lineText.indexOf(joined);
      if (innerStart !== -1) leadShift = innerStart;
      else {
        const mLead = /^\(+/.exec(lineText);
        if (mLead) leadShift = mLead[0].length;
      }
    }
    adjStart = Math.max(0, startIdx - leadShift);
    adjEnd = Math.min(joined.length, Math.max(adjStart, endIdx - leadShift));
    if (adjEnd <= adjStart) return false;
  }

  const touched = segs.filter(s => s.end > adjStart && s.start < adjEnd);
  if (!touched.length) return false;

  const firstSeg = touched[0];
  const lastSeg = touched[touched.length - 1];
  const chanKey = w => (w.isBackground || w.role === 'x-bg') ? `bg:${w.bgPos || ''}` : 'main';
  const baseChan = chanKey(firstSeg.w);
  if (!touched.every(s => chanKey(s.w) === baseChan)) return false;

  const minArrIdx = Math.min(...touched.map(s => s.arrIdx));
  const maxArrIdx = Math.max(...touched.map(s => s.arrIdx));
  const spanSlice = line.words.slice(minArrIdx, maxArrIdx + 1);
  // Don't merge across unrelated channels sitting between minArrIdx and maxArrIdx
  if (!spanSlice.every(w => isBlankWordObj(w) || chanKey(w) === baseChan)) return false;

  const prefix = firstSeg.cleanText.slice(0, Math.max(0, adjStart - firstSeg.start));
  const suffix = lastSeg.cleanText.slice(Math.max(0, adjEnd - lastSeg.start));
  const cleanRepl = isPureBg ? stripOuterParentheses(replacement) : replacement;
  const combined = prefix + cleanRepl + suffix;
  const newToks = combined.trim().split(/\s+/).filter(Boolean);

  const template = firstSeg.w;
  const isBg = !!(template.isBackground || template.role === 'x-bg');
  const spanStart = Math.min(...spanSlice.map(w => w.startMs));
  const spanEnd = Math.max(spanStart, ...spanSlice.map(w => w.endMs));

  let replacementWords;
  if (newToks.length === 0) {
    replacementWords = [{
      ...template,
      id: template.id,
      text: '',
      startMs: spanStart,
      endMs: spanEnd,
      isBackground: isBg,
      role: isBg ? 'x-bg' : null
    }];
  } else if (newToks.length === touched.length) {
    replacementWords = touched.map((seg, i) => ({
      ...seg.w,
      text: newToks[i],
      isBackground: isBg,
      role: isBg ? 'x-bg' : null
    }));
  } else {
    replacementWords = newToks.map((tok, i) => {
      const reused = i < touched.length ? touched[i].w : null;
      const wObj = {
        ...(reused || template),
        id: reused ? reused.id : allocWordId(),
        text: tok,
        startMs: spanStart,
        endMs: spanEnd,
        isBackground: isBg,
        role: isBg ? 'x-bg' : null,
        agent: reused ? reused.agent : (template.agent || line.agent || null)
      };
      if (!reused) delete wObj.confidence;
      if (!reused) delete wObj.score;
      return wObj;
    });
    if (spanEnd > spanStart) {
      timeWordsByLetters(replacementWords, spanStart, spanEnd);
    }
  }

  line.words.splice(minArrIdx, maxArrIdx - minArrIdx + 1, ...replacementWords);
  line.text = formatLineDisplayText(line.words, isLinePureBackground(line));
  return true;
}

function buildReplacedWordBlocks(word, nextText, lineAgent, allocWordId) {
  const isBg = !!(word.isBackground || word.role === 'x-bg');
  const raw = isBg ? stripOuterParentheses(nextText) : nextText;
  const toks = raw.trim().split(/\s+/).filter(Boolean)
    .map(t => isBg ? (t.replace(/^\(+/, '').replace(/\)+$/, '') || t) : t);
  if (toks.length === 0) {
    return [{ ...word, text: '' }];
  }
  if (toks.length === 1) {
    return [{ ...word, text: toks[0] }];
  }
  const s = word.startMs;
  const e = Math.max(s, word.endMs);
  const parts = toks.map((tok, i) => {
    const obj = {
      ...word,
      id: i === 0 ? word.id : allocWordId(),
      text: tok,
      startMs: s,
      endMs: e,
      isBackground: isBg,
      role: isBg ? 'x-bg' : null,
      agent: word.agent || lineAgent || null
    };
    if (i > 0) {
      delete obj.confidence;
      delete obj.score;
    }
    return obj;
  });
  if (e > s) timeWordsByLetters(parts, s, e);
  return parts;
}

function replaceCurrentMatch() {
  const query = $('find-text') ? $('find-text').value : '';
  const r = $('replace-text') ? $('replace-text').value : '';
  if (!query) return;
  if (frMatches.length === 0 || frCurrentIdx < 0) {
    refreshFindMatches(true, true);
    return;
  }

  const prevLen = frMatches.length;
  const prevIdx = frCurrentIdx;
  const match = frMatches[prevIdx];
  const line = lines.find(l => l.id === match.lineId);
  if (!line) {
    refreshFindMatches(false, true);
    return;
  }

  if (match.isWord) {
    const wIdx = (line.words || []).findIndex(item => item.id === match.wordId);
    if (wIdx === -1) {
      refreshFindMatches(false, true);
      return;
    }
    const w = line.words[wIdx];
    const text = w.text || '';
    const nextText = text.slice(0, match.startIdx) + r + text.slice(match.endIdx);
    const replacementBlocks = buildReplacedWordBlocks(w, nextText, line.agent, wordIdAllocator());
    line.words.splice(wIdx, 1, ...replacementBlocks);
    line.text = formatLineDisplayText(line.words, isLinePureBackground(line));
  } else if (!line.words || line.words.length === 0) {
    const text = line.text || '';
    line.text = text.slice(0, match.startIdx) + r + text.slice(match.endIdx);
  } else if (!replaceTextSpanInWordBlocks(line, match.startIdx, match.endIdx, r, wordIdAllocator())) {
    showToast('Match crosses main/background vocal blocks — edit this line directly to replace it.', 'info', 3000);
    stepFindMatch(1);
    return;
  }

  pushHistory();
  renderTimeline();

  const caseSensitive = !!($('fr-case-sensitive') && $('fr-case-sensitive').checked);
  const { targetLines } = getFrTargetLines();
  frMatches = collectFindMatches(query, caseSensitive, targetLines);
  if (frMatches.length === 0) {
    frCurrentIdx = -1;
  } else {
    frCurrentIdx = frMatches.length >= prevLen
      ? (prevIdx + 1) % frMatches.length
      : prevIdx % frMatches.length;
  }
  updateFindHighlights(true);
}

$('fr-cancel').onclick = closeFindReplaceModal;
if ($('fr-close-top')) $('fr-close-top').onclick = closeFindReplaceModal;
if ($('fr-prev')) $('fr-prev').onclick = () => stepFindMatch(-1);
if ($('fr-next')) $('fr-next').onclick = () => stepFindMatch(1);
if ($('fr-replace-one')) $('fr-replace-one').onclick = replaceCurrentMatch;
if ($('find-text')) {
  $('find-text').addEventListener('input', () => refreshFindMatches(true, true));
  $('find-text').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      stepFindMatch(e.shiftKey ? -1 : 1);
    }
  });
}
if ($('replace-text')) {
  $('replace-text').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceCurrentMatch();
    }
  });
}
if ($('fr-case-sensitive')) {
  $('fr-case-sensitive').addEventListener('change', () => refreshFindMatches(true, true));
}
$('fr-apply').onclick = () => {
  const f = $('find-text').value;
  const r = $('replace-text').value;
  if (!f) return;
  const caseSensitive = !!($('fr-case-sensitive') && $('fr-case-sensitive').checked);
  const re = new RegExp(frEscapeRegExp(f), caseSensitive ? 'g' : 'gi');
  const { targetLines } = getFrTargetLines();
  const allocWordId = wordIdAllocator();
  let replacedCount = 0;
  let skippedMultiWord = 0;

  targetLines.forEach(l => {
    if (l.words && l.words.length > 0) {
      let lineReplaced = 0;
      const nextWords = [];
      l.words.forEach(w => {
        const text = w.text || '';
        let wReplaced = 0;
        const nextText = text.replace(re, () => { wReplaced++; return r; });
        if (wReplaced > 0) {
          lineReplaced += wReplaced;
          nextWords.push(...buildReplacedWordBlocks(w, nextText, l.agent, allocWordId));
        } else {
          nextWords.push(w);
        }
      });
      if (lineReplaced > 0) {
        l.words = nextWords;
        replacedCount += lineReplaced;
        l.text = formatLineDisplayText(l.words, isLinePureBackground(l));
      } else {
        re.lastIndex = 0;
        let safety = 0;
        let searchFrom = 0;
        let m;
        while (safety++ < 200) {
          re.lastIndex = searchFrom;
          const curText = l.text || '';
          m = re.exec(curText);
          if (!m) break;
          if (m[0] === r && caseSensitive) {
            searchFrom = m.index + Math.max(1, m[0].length);
            continue;
          }
          if (!replaceTextSpanInWordBlocks(l, m.index, m.index + m[0].length, r, allocWordId)) {
            skippedMultiWord++;
            searchFrom = m.index + Math.max(1, m[0].length);
            continue;
          }
          replacedCount++;
          searchFrom = m.index + Math.max(1, r.length);
          if (searchFrom >= (l.text || '').length) break;
        }
      }
      re.lastIndex = 0;
    } else {
      const text = l.text || '';
      l.text = text.replace(re, () => { replacedCount++; return r; });
    }
  });

  if (replacedCount > 0) {
    pushHistory();
    renderTimeline();
    const skipHint = skippedMultiWord > 0 ? ` (${skippedMultiWord} multi-word line${skippedMultiWord > 1 ? 's' : ''} skipped)` : '';
    showToast(`Replaced ${replacedCount} match${replacedCount > 1 ? 'es' : ''}${skipHint}.`, 'success');
    if (skippedMultiWord > 0) refreshFindMatches(true, false);
    else closeFindReplaceModal();
  } else if (skippedMultiWord > 0) {
    showToast(`${skippedMultiWord} match${skippedMultiWord > 1 ? 'es span' : ' spans'} multiple word blocks — edit those lines directly to replace.`, 'info', 3600);
    refreshFindMatches(true, true);
  } else {
    showToast('No matches found to replace.', 'info');
    refreshFindMatches(true, false);
  }
};

// Edit Text Modal
$('et-cancel').onclick = () => {
  $('edit-text-modal').style.display = 'none';
  editingLine = null;
};

function highlightBackdropContent(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, (m, offset, str) => {
      const prev = str[offset - 1];
      const next = str[offset + 1];
      const isStandalone = (!prev || /\s/.test(prev)) && (!next || /\s/.test(next));
      return isStandalone ? `<span class="marker-highlight">\\</span>` : '\\';
    });
}

function updateEditHighlighters() {
  const inputs = [
    { input: $('edit-bg-start-input'), backdrop: $('edit-bg-start-backdrop') },
    { input: $('edit-text-input'), backdrop: $('edit-text-backdrop') },
    { input: $('edit-bg-end-input'), backdrop: $('edit-bg-end-backdrop') }
  ];

  inputs.forEach(({ input, backdrop }) => {
    if (input && backdrop) {
      const text = input.value || '';
      backdrop.innerHTML = highlightBackdropContent(text) + (text.endsWith('\n') ? ' ' : '');
    }
  });
}

let editSyncInterval = null;
function startEditSync() {
  // Scroll events already sync backdrops smoothly without 32ms polling
  if (editSyncInterval) { clearInterval(editSyncInterval); editSyncInterval = null; }
  [
    { input: $('edit-bg-start-input'), backdrop: $('edit-bg-start-backdrop') },
    { input: $('edit-text-input'), backdrop: $('edit-text-backdrop') },
    { input: $('edit-bg-end-input'), backdrop: $('edit-bg-end-backdrop') }
  ].forEach(({ input, backdrop }) => {
    if (input && backdrop) {
      backdrop.scrollTop = input.scrollTop;
      backdrop.scrollLeft = input.scrollLeft;
    }
  });
}

// Track active input in modal & attach input listeners
const editModalInputIds = ['edit-bg-start-input', 'edit-text-input', 'edit-bg-end-input'];
editModalInputIds.forEach(id => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('focus', () => {
    lastActiveEditInput = el;
  });
  el.addEventListener('input', () => {
    updateEditHighlighters();
    pushModalHistory();
  });
  el.addEventListener('scroll', () => {
    const backdropId = id === 'edit-text-input' ? 'edit-text-backdrop' : (id === 'edit-bg-start-input' ? 'edit-bg-start-backdrop' : 'edit-bg-end-backdrop');
    const bdp = $(backdropId);
    if (bdp) {
      bdp.scrollTop = el.scrollTop;
      bdp.scrollLeft = el.scrollLeft;
    }
  });
  el.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = (e.key || '').toLowerCase();
    if (mod && k === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      modalUndo();
    } else if (mod && (k === 'y' || (e.shiftKey && k === 'z'))) {
      e.preventDefault();
      e.stopPropagation();
      modalRedo();
    }
  });
  if (id === 'edit-bg-start-input' || id === 'edit-bg-end-input') {
    el.addEventListener('blur', () => {
      const val = el.value.trim();
      if (val && (!val.startsWith('(') || !val.endsWith(')'))) {
        el.value = ensureParentheses(val);
        updateEditHighlighters();
        pushModalHistory();
      }
    });
  }
  ['change', 'blur'].forEach(evt => {
    el.addEventListener(evt, () => {
      setTimeout(updateEditHighlighters, 10);
    });
  });
});

// Add / Remove Background Vocal Section Buttons
if ($('btn-add-bg-start')) {
  $('btn-add-bg-start').onclick = () => {
    $('edit-bg-start-section').style.display = 'block';
    $('btn-add-bg-start').style.display = 'none';
    const def = computeDefaultBgStartRange();
    editBgStartTimingOrig = { s: null, e: null };
    if ($('edit-bg-start-time-start')) $('edit-bg-start-time-start').value = formatTimeHMS(def.s);
    if ($('edit-bg-start-time-end')) $('edit-bg-start-time-end').value = formatTimeHMS(def.e);
    refreshEditTiming();
    $('edit-bg-start-input').focus();
    lastActiveEditInput = $('edit-bg-start-input');
    updateEditHighlighters();
    pushModalHistory();
  };
}

if ($('btn-remove-bg-start')) {
  $('btn-remove-bg-start').onclick = () => {
    $('edit-bg-start-input').value = '';
    if ($('edit-bg-start-time-start')) { $('edit-bg-start-time-start').value = ''; $('edit-bg-start-time-start').classList.remove('invalid'); }
    if ($('edit-bg-start-time-end')) { $('edit-bg-start-time-end').value = ''; $('edit-bg-start-time-end').classList.remove('invalid'); }
    $('edit-bg-start-section').style.display = 'none';
    $('btn-add-bg-start').style.display = 'flex';
    refreshEditTiming();
    updateEditHighlighters();
    pushModalHistory();
    $('edit-text-input').focus();
    lastActiveEditInput = $('edit-text-input');
  };
}

if ($('btn-add-bg-end')) {
  $('btn-add-bg-end').onclick = () => {
    $('edit-bg-end-section').style.display = 'block';
    $('btn-add-bg-end').style.display = 'none';
    const def = computeDefaultBgEndRange();
    editBgEndTimingOrig = { s: null, e: null };
    if ($('edit-bg-end-time-start')) $('edit-bg-end-time-start').value = formatTimeHMS(def.s);
    if ($('edit-bg-end-time-end')) $('edit-bg-end-time-end').value = formatTimeHMS(def.e);
    refreshEditTiming();
    $('edit-bg-end-input').focus();
    lastActiveEditInput = $('edit-bg-end-input');
    updateEditHighlighters();
    pushModalHistory();
  };
}

if ($('btn-remove-bg-end')) {
  $('btn-remove-bg-end').onclick = () => {
    $('edit-bg-end-input').value = '';
    if ($('edit-bg-end-time-start')) { $('edit-bg-end-time-start').value = ''; $('edit-bg-end-time-start').classList.remove('invalid'); }
    if ($('edit-bg-end-time-end')) { $('edit-bg-end-time-end').value = ''; $('edit-bg-end-time-end').classList.remove('invalid'); }
    $('edit-bg-end-section').style.display = 'none';
    $('btn-add-bg-end').style.display = 'flex';
    refreshEditTiming();
    updateEditHighlighters();
    pushModalHistory();
    $('edit-text-input').focus();
    lastActiveEditInput = $('edit-text-input');
  };
}

// Mouse-based text drag-and-drop for edit textarea
(function() {
    const dropCursor = $('edit-drop-cursor');
    let drag = null;
    let mirrorEl = null;

    function ensureMirror(input) {
        const cs = getComputedStyle(input);
        if (!mirrorEl) {
            mirrorEl = document.createElement('div');
            mirrorEl.style.position = 'fixed';
            mirrorEl.style.left = '-9999px';
            mirrorEl.style.top = '0';
            mirrorEl.style.visibility = 'hidden';
            mirrorEl.style.height = 'auto';
            mirrorEl.style.padding = '0';
            mirrorEl.style.border = 'none';
            mirrorEl.style.pointerEvents = 'none';
            document.body.appendChild(mirrorEl);
        }
        ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing',
         'wordSpacing','whiteSpace','wordWrap','overflowWrap','boxSizing'].forEach(p => mirrorEl.style[p] = cs[p]);
        const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
        mirrorEl.style.width = Math.max(10, input.clientWidth - padL - padR) + 'px';
        return { cs, padL, padT: parseFloat(cs.paddingTop) || 0, bdrL: parseFloat(cs.borderLeftWidth) || 0, bdrT: parseFloat(cs.borderTopWidth) || 0 };
    }

    function charPosAt(input, cx, cy) {
        const text = input.value;
        if (!text) return { idx: 0, x: 0, y: 0 };
        const { padL, padT, bdrL, bdrT } = ensureMirror(input);
        const rect = input.getBoundingClientRect();
        const relX = cx - rect.left - padL - bdrL + input.scrollLeft;
        const relY = cy - rect.top - padT - bdrT + input.scrollTop;

        // Reuse single mirror element with Range API (O(log N) instead of O(N^2) DOM churn)
        const tn = document.createTextNode(text + '\u200b');
        mirrorEl.textContent = '';
        mirrorEl.appendChild(tn);
        const mr = mirrorEl.getBoundingClientRect();
        const range = document.createRange();

        const measureAt = (idx) => {
            const safe = Math.max(0, Math.min(text.length, idx));
            range.setStart(tn, safe);
            range.setEnd(tn, safe + 1);
            const r = range.getBoundingClientRect();
            return { x: r.left - mr.left, y: r.top - mr.top };
        };

        let lo = 0, hi = text.length;
        let best = 0, bestD = Infinity, bestX = 0, bestY = 0;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const pos = measureAt(mid);
            const dy = pos.y - relY;
            const dx = pos.x - relX;
            const d = Math.abs(dy) * 10000 + Math.abs(dx);
            if (d < bestD) { bestD = d; best = mid; bestX = pos.x; bestY = pos.y; }
            if (dy < -8 || (Math.abs(dy) <= 8 && dx < 0)) lo = mid + 1;
            else hi = mid - 1;
        }
        return { idx: best, x: padL + bdrL + bestX - input.scrollLeft, y: padT + bdrT + bestY - input.scrollTop };
    }

    function showDropCursor(x, y, targetInput) {
        if (!dropCursor) return;
        const parent = targetInput && targetInput.parentElement;
        if (parent && dropCursor.parentElement !== parent) parent.appendChild(dropCursor);
        dropCursor.style.display = 'block';
        dropCursor.style.left = x + 'px';
        dropCursor.style.top = y + 'px';
    }

    function hideDropCursor() {
        if (!dropCursor) return;
        dropCursor.style.display = 'none';
    }

    editModalInputIds.forEach(id => {
        const input = $(id);
        if (!input) return;

        input.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const s = input.selectionStart, ed = input.selectionEnd;
            if (s === ed) return;
            const { idx } = charPosAt(input, e.clientX, e.clientY);
            if (idx >= s && idx <= ed) {
                e.preventDefault();
                drag = { input, text: input.value.substring(s, ed), start: s, end: ed,
                         sx: e.clientX, sy: e.clientY, active: false };
            }
        });
    });

    document.addEventListener('mousemove', (e) => {
        if (!drag) return;
        if (!drag.active && (Math.abs(e.clientX - drag.sx) > 3 || Math.abs(e.clientY - drag.sy) > 3)) {
            drag.active = true;
            drag.input.style.cursor = 'grabbing';
        }
        if (drag.active) {
            const { idx, x, y } = charPosAt(drag.input, e.clientX, e.clientY);
            if (idx < drag.start || idx > drag.end) {
                showDropCursor(x, y);
            } else {
                hideDropCursor();
            }
        }
    });

    document.addEventListener('mouseup', (e) => {
        if (!drag) return;
        drag.input.style.cursor = '';
        hideDropCursor();
        if (drag.active) {
            const { idx: dropPos } = charPosAt(drag.input, e.clientX, e.clientY);
            const { input, text: dragged, start: os, end: oe } = drag;
            if (dropPos < os || dropPos > oe) {
                const val = input.value;
                let nv, cur;
                if (dropPos < os) {
                    nv = val.substring(0, dropPos) + dragged + val.substring(dropPos, os) + val.substring(oe);
                    cur = dropPos + dragged.length;
                } else {
                    nv = val.substring(0, os) + val.substring(oe, dropPos) + dragged + val.substring(dropPos);
                    cur = dropPos - (oe - os) + dragged.length;
                }
                input.value = nv;
                input.setSelectionRange(cur - dragged.length, cur);
                updateEditHighlighters();
                pushModalHistory();
            }
        } else {
            const { idx } = charPosAt(drag.input, e.clientX, e.clientY);
            drag.input.setSelectionRange(idx, idx);
        }
        drag = null;
    });
})();

$('btn-edit-undo').onclick = modalUndo;
$('btn-edit-redo').onclick = modalRedo;

function getTargetEditInput() {
  return lastActiveEditInput || $('edit-text-input');
}

$('btn-insert-blank').onclick = () => {
    const input = getTargetEditInput();
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const text = input.value;
    const insert = " \\ ";
    input.value = text.substring(0, start) + insert + text.substring(end);
    updateEditHighlighters();
    pushModalHistory();
    input.focus();
    input.selectionStart = input.selectionEnd = start + insert.length;
};

$('btn-remove-blank').onclick = () => {
    const input = getTargetEditInput();
    if (!input) return;
    input.value = input.value.replace(/\s*\\\s*/g, ' ').replace(/\s+/g, ' ').trim();
    updateEditHighlighters();
    pushModalHistory();
    input.focus();
};

$('btn-join-words').onclick = () => {
    const input = getTargetEditInput();
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    
    if (start !== end) {
        const selectedText = input.value.substring(start, end);
        const joined = selectedText.replace(/\s+/g, '');
        input.value = input.value.substring(0, start) + joined + input.value.substring(end);
        input.setSelectionRange(start, start + joined.length);
    } else {
        input.value = input.value.replace(/\s+/g, '');
    }
    
    updateEditHighlighters();
    pushModalHistory();
    input.focus();
};


$('sw-inc').onclick = () => {
    const el = $('split-word-index');
    if (el.disabled) return;
    const val = parseInt(el.value) || 1;
    const max = parseInt(el.max) || 999;
    if (val < max) {
        el.value = val + 1;
        updateSplitPreview();
    }
};
$('sw-dec').onclick = () => {
    const el = $('split-word-index');
    if (el.disabled) return;
    const val = parseInt(el.value) || 1;
    if (val > 1) {
        el.value = val - 1;
        updateSplitPreview();
    }
};

// Note: isEntirelyParenthesized, stripOuterParentheses, ensureParentheses,
// formatLineDisplayText, and partitionBgWords are defined canonically in parser.js.

function isLinePureBackground(line) {
  if (!line) return false;
  if (!line.words || line.words.length === 0) {
    return !!(line.isBackground || line.role === 'x-bg');
  }
  const isLineBg = !!(line.isBackground || line.role === 'x-bg');
  const validWords = line.words.filter(w => w.text !== undefined && w.text !== null && w.text !== "" && w.text !== "\\");
  const hasMainWords = validWords.some(w => !w.isBackground && w.role !== 'x-bg');
  const hasExplicitBgPos = validWords.some(w => (w.isBackground || w.role === 'x-bg') && (w.bgPos === 'start' || w.bgPos === 'end'));
  return !hasMainWords && !hasExplicitBgPos && (isLineBg || (validWords.length > 0 && validWords.every(w => w.isBackground || w.role === 'x-bg')));
}

function setLineBackgroundState(line, isBg) {
  if (!line) return;
  const flag = !!isBg;
  line.isBackground = flag;
  line.role = flag ? 'x-bg' : null;
  if (line.words && line.words.length > 0) {
    line.words.forEach(w => {
      w.isBackground = flag;
      w.role = flag ? 'x-bg' : null;
      delete w.bgPos;
      if (flag) {
        const wt = (w.text || '').trim();
        if (wt && wt !== '\\' && wt !== '[Empty]') {
          const stripped = wt.replace(/^\(+/, '').replace(/\)+$/, '').trim();
          if (stripped) w.text = stripped;
        }
      }
    });
    line.words.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    line.text = formatLineDisplayText(line.words, flag);
  } else {
    const trimmed = (line.text || '').trim();
    if (trimmed && trimmed !== '[Empty]') {
      line.text = flag ? ensureParentheses(stripOuterParentheses(trimmed)) : stripOuterParentheses(trimmed);
    }
  }
}

function separateLineWordsForEdit(line) {
  if (!line.words || line.words.length === 0) {
    const txt = (line.text || "").trim();
    if (line.isBackground || line.role === 'x-bg') {
      return { startBg: '', main: txt ? ensureParentheses(stripOuterParentheses(txt)) : '', endBg: '', isPureBg: true, startBgRange: null, endBgRange: null };
    }
    return { startBg: '', main: txt, endBg: '', isPureBg: false, startBgRange: null, endBgRange: null };
  }

  const validWords = line.words.filter(w => (w.text !== undefined && w.text !== null && w.text !== "" && w.text !== "\\"));
  const hasExplicitBgPos = validWords.some(w => (w.isBackground || w.role === 'x-bg') && (w.bgPos === 'start' || w.bgPos === 'end'));

  const allBg = isLinePureBackground(line);

  function formatMainWordList(arr) {
    return arr.map(w => {
      return (w.text !== undefined && w.text !== null && w.text !== "") ? w.text : "\\";
    }).join(' ');
  }

  function formatBgWordList(arr) {
    if (!arr || arr.length === 0) return '';
    const text = arr.map(w => {
      let t = (w.text !== undefined && w.text !== null && w.text !== "") ? w.text : "\\";
      return t.replace(/^\(+/, '').replace(/\)+$/, '');
    }).filter(Boolean).join(' ').trim();
    return text ? ensureParentheses(text) : '';
  }

  function getWordsRange(arr) {
    if (!arr || arr.length === 0) return null;
    return {
      s: Math.round(Math.min(...arr.map(w => w.startMs))),
      e: Math.round(Math.max(...arr.map(w => w.endMs)))
    };
  }

  if (allBg) {
    return { startBg: '', main: formatBgWordList(line.words), endBg: '', isPureBg: true, startBgRange: null, endBgRange: null };
  }

  const mainWords = line.words.filter(w => !w.isBackground && w.role !== 'x-bg');
  const bgWords = line.words.filter(w => w.isBackground || w.role === 'x-bg');

  if (bgWords.length === 0) {
    return { startBg: '', main: formatMainWordList(mainWords), endBg: '', isPureBg: false, startBgRange: null, endBgRange: null };
  }

  if (mainWords.length === 0 && !hasExplicitBgPos) {
    return { startBg: '', main: formatBgWordList(bgWords), endBg: '', isPureBg: true, startBgRange: null, endBgRange: null };
  }

  const { startBg: startWords, endBg: endWords } = partitionBgWords(bgWords, mainWords);

  return {
    startBg: formatBgWordList(startWords),
    main: formatMainWordList(mainWords),
    endBg: formatBgWordList(endWords),
    isPureBg: false,
    startBgRange: getWordsRange(startWords),
    endBgRange: getWordsRange(endWords)
  };
}

// ── Line & Background Vocal timing in the Edit Line modal (HH:MM:SS.xxx) ──
const LINE_MIN_MS = 20;
let editTimingOrig = { s: 0, e: 0 };
let editBgStartTimingOrig = { s: null, e: null };
let editBgEndTimingOrig = { s: null, e: null };

function formatTimeHMS(ms) {
  ms = Math.max(0, Math.round(Number(ms) || 0));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sc = Math.floor(ms / 1000) % 60, x = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}.${String(x).padStart(3, '0')}`;
}

// Accepts HH:MM:SS.xxx, MM:SS.xxx, SS.xxx (also "," as the decimal mark and plain seconds). Returns ms or null.
function parseTimeInput(str) {
  const t = String(str == null ? '' : str).trim().replace(',', '.');
  if (!t) return null;
  const m = /^(?:(?:(\d+):)?(\d+):)?(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const hasH = m[1] !== undefined, hasM = m[2] !== undefined;
  const h = hasH ? parseInt(m[1], 10) : 0, mi = hasM ? parseInt(m[2], 10) : 0, sc = parseInt(m[3], 10);
  if (hasM && sc >= 60) return null;
  if (hasH && mi >= 60) return null;
  const frac = m[4] ? Math.round(parseFloat('0.' + m[4]) * 1000) : 0;
  return ((h * 60 + mi) * 60 + sc) * 1000 + frac;
}

function getCurrentModalLineBounds() {
  const sParsed = $('edit-time-start') ? parseTimeInput($('edit-time-start').value) : null;
  const eParsed = $('edit-time-end') ? parseTimeInput($('edit-time-end').value) : null;
  const s = sParsed !== null ? sParsed : (editingLine ? Math.round(editingLine.startMs) : 0);
  const rawE = eParsed !== null ? eParsed : (editingLine ? Math.round(editingLine.endMs) : s + 2000);
  const e = Math.max(s + LINE_MIN_MS * 2, rawE);
  return { s, e };
}

function computeDefaultBgStartRange() {
  const { s: lineS, e: lineE } = getCurrentModalLineBounds();
  const lineDur = Math.max(LINE_MIN_MS * 2, lineE - lineS);
  const mainWords = (editingLine && editingLine.words ? editingLine.words : [])
    .filter(w => !w.isBackground && w.role !== 'x-bg')
    .sort((a, b) => a.startMs - b.startMs);

  const s = lineS;
  let e;
  if (mainWords.length > 0 && mainWords[0].startMs > lineS + 60) {
    e = Math.min(lineE, mainWords[0].startMs);
  } else {
    const dur = Math.min(1000, Math.max(LINE_MIN_MS, Math.round(lineDur * 0.35)));
    e = Math.min(lineE, lineS + dur);
  }

  const endSecVisible = $('edit-bg-end-section') && $('edit-bg-end-section').style.display !== 'none';
  if (endSecVisible && $('edit-bg-end-time-start')) {
    const otherS = parseTimeInput($('edit-bg-end-time-start').value);
    if (otherS !== null && otherS > s + LINE_MIN_MS * 2 && e >= otherS) {
      const gap = Math.max(LINE_MIN_MS, Math.min(100, Math.floor((otherS - s) * 0.2)));
      e = Math.max(s + LINE_MIN_MS, otherS - gap);
    }
  }
  return { s: Math.round(s), e: Math.round(Math.max(s + LINE_MIN_MS, e)) };
}

function computeDefaultBgEndRange() {
  const { s: lineS, e: lineE } = getCurrentModalLineBounds();
  const lineDur = Math.max(LINE_MIN_MS * 2, lineE - lineS);
  const mainWords = (editingLine && editingLine.words ? editingLine.words : [])
    .filter(w => !w.isBackground && w.role !== 'x-bg')
    .sort((a, b) => a.startMs - b.startMs);

  const e = lineE;
  let s;
  if (mainWords.length > 0 && lineE > mainWords[mainWords.length - 1].endMs + 60) {
    s = Math.max(lineS, mainWords[mainWords.length - 1].endMs);
  } else {
    const dur = Math.min(1000, Math.max(LINE_MIN_MS, Math.round(lineDur * 0.35)));
    s = Math.max(lineS, lineE - dur);
  }

  const startSecVisible = $('edit-bg-start-section') && $('edit-bg-start-section').style.display !== 'none';
  if (startSecVisible && $('edit-bg-start-time-end')) {
    const otherE = parseTimeInput($('edit-bg-start-time-end').value);
    if (otherE !== null && otherE < e - LINE_MIN_MS * 2 && s <= otherE) {
      const gap = Math.max(LINE_MIN_MS, Math.min(100, Math.floor((e - otherE) * 0.2)));
      s = Math.min(e - LINE_MIN_MS, otherE + gap);
    }
  }
  return { s: Math.round(Math.min(e - LINE_MIN_MS, s)), e: Math.round(e) };
}

// Moves the line's edges. A side passed as null is left alone.
//  • extending an edge stretches the word(s) sitting on that edge
//  • shrinking an edge compresses all words proportionally, so word blocks keep their relative layout
function setLineTiming(line, newStart, newEnd) {
  const ws = (line.words && line.words.length) ? line.words : null;
  if (!ws) {
    if (newStart != null) line.startMs = Math.max(0, Math.round(newStart));
    if (newEnd != null) line.endMs = Math.round(newEnd);
    return;
  }
  const extent = () => ({ s: Math.min(...ws.map(w => w.startMs)), e: Math.max(...ws.map(w => w.endMs)) });
  const remap = (a0, a1, b0, b1) => {
    const k = a1 > a0 ? (b1 - b0) / (a1 - a0) : 1;
    ws.forEach(w => { w.startMs = Math.round(b0 + (w.startMs - a0) * k); w.endMs = Math.round(b0 + (w.endMs - a0) * k); });
  };
  let { s, e } = extent();
  if (newStart != null) {
    const ns = Math.max(0, Math.round(newStart));
    if (ns < s) ws.forEach(w => { if (w.startMs === s) w.startMs = ns; });
    else if (ns > s) remap(s, e, ns, e);
  }
  ({ s, e } = extent());
  if (newEnd != null) {
    const ne = Math.round(newEnd);
    if (ne > e) ws.forEach(w => { if (w.endMs === e) w.endMs = ne; });
    else if (ne < e) remap(s, e, s, ne);
  }
  ws.forEach(w => { if (w.endMs - w.startMs < LINE_MIN_MS) w.endMs = w.startMs + LINE_MIN_MS; });
  const ex = extent();
  if (newStart != null) line.startMs = ex.s;
  if (newEnd != null || ex.e > line.endMs) line.endMs = ex.e;
}

function applyChannelTimeRange(words, targetS, targetE, forceRemap) {
  if (!words || words.length === 0 || targetS == null || targetE == null) return words;
  const s0 = Math.max(0, Math.round(targetS));
  const span = Math.max(LINE_MIN_MS, Math.round(targetE) - s0);
  const e0 = s0 + span;
  const curS = Math.min(...words.map(w => w.startMs));
  const curE = Math.max(...words.map(w => w.endMs));
  const curSpan = curE - curS;
  if (!forceRemap && curS === s0 && curE === e0) return words;

  if (curSpan <= 0 || words.length === 1) {
    timeWordsByLetters(words, s0, e0);
    return words;
  }

  const k = span / curSpan;
  words.forEach(w => {
    w.startMs = Math.round(s0 + (w.startMs - curS) * k);
    w.endMs = Math.round(s0 + (w.endMs - curS) * k);
  });
  for (let i = 1; i < words.length; i++) {
    if (words[i].startMs < words[i - 1].endMs) {
      const mid = Math.round((words[i].startMs + words[i - 1].endMs) / 2);
      words[i - 1].endMs = mid;
      words[i].startMs = mid;
    }
  }
  words[0].startMs = s0;
  words[words.length - 1].endMs = e0;
  words.forEach(w => {
    if (w.endMs <= w.startMs) w.endMs = Math.min(e0, w.startMs + 1);
  });
  return words;
}

// Pure validation (no DOM). opts: { allowOverlap, duration }. Only the sides the user actually changed are checked.
function validateLineTiming(line, allLines, startStr, endStr, orig, opts, labelPrefix = '') {
  const pfx = labelPrefix ? (labelPrefix + ' ') : '';
  const res = { ok: false, startMs: null, endMs: null, startChanged: false, endChanged: false, errors: [], warnings: [], badStart: false, badEnd: false };
  const s = parseTimeInput(startStr), e = parseTimeInput(endStr);
  if (s === null) { res.errors.push(`${pfx}Start time is not valid. Use HH:MM:SS.xxx`); res.badStart = true; }
  if (e === null) { res.errors.push(`${pfx}End time is not valid. Use HH:MM:SS.xxx`); res.badEnd = true; }
  if (res.errors.length) return res;

  const idx = allLines.indexOf(line);
  const prev = idx > 0 ? allLines[idx - 1] : null;
  const next = (idx >= 0 && idx < allLines.length - 1) ? allLines[idx + 1] : null;
  res.startChanged = orig.s === null || s !== orig.s;
  res.endChanged = orig.e === null || e !== orig.e;
  let ns = s, ne = e;

  if (!opts.allowOverlap) {
    if (res.startChanged && prev && ns < prev.endMs) {
      res.warnings.push(`${pfx}Start overlaps the previous line (it ends at ${formatTimeHMS(prev.endMs)}) and will be limited to that time. Turn on Overlap mode to allow it.`);
      ns = prev.endMs;
    }
    if (res.endChanged && next && ne > next.startMs) {
      res.warnings.push(`${pfx}End overlaps the next line (it starts at ${formatTimeHMS(next.startMs)}) and will be limited to that time. Turn on Overlap mode to allow it.`);
      ne = next.startMs;
    }
  }
  if (opts.duration > 0 && res.endChanged && ne > opts.duration) {
    res.warnings.push(`${pfx}End is beyond the audio length (${formatTimeHMS(opts.duration)}) and will be limited to it.`);
    ne = opts.duration;
  }
  if (ne - ns < LINE_MIN_MS) {
    res.errors.push(`${pfx}End must be at least ${LINE_MIN_MS} ms after Start.`);
    res.badEnd = true;
    return res;
  }
  res.startMs = ns; res.endMs = ne; res.ok = true;
  return res;
}

function refreshEditTiming() {
  const sIn = $('edit-time-start'), eIn = $('edit-time-end');
  if (!sIn || !eIn || !editingLine) return null;
  const opts = { allowOverlap: allowLineOverlap, duration };
  const res = validateLineTiming(editingLine, lines, sIn.value, eIn.value, editTimingOrig, opts);
  sIn.classList.toggle('invalid', res.badStart);
  eIn.classList.toggle('invalid', res.badEnd);

  const allErrors = [...res.errors];
  const allWarnings = [...res.warnings];

  let bgStartRes = null;
  const showStart = $('edit-bg-start-section') && $('edit-bg-start-section').style.display !== 'none';
  const bssIn = $('edit-bg-start-time-start'), bseIn = $('edit-bg-start-time-end');
  if (bssIn && bseIn) {
    if (showStart) {
      bgStartRes = validateLineTiming(editingLine, lines, bssIn.value, bseIn.value, editBgStartTimingOrig, opts, 'BG (Start)');
      bssIn.classList.toggle('invalid', bgStartRes.badStart);
      bseIn.classList.toggle('invalid', bgStartRes.badEnd);
      bgStartRes.errors.forEach(t => { if (!allErrors.includes(t)) allErrors.push(t); });
      bgStartRes.warnings.forEach(t => { if (!allWarnings.includes(t)) allWarnings.push(t); });
    } else {
      bssIn.classList.remove('invalid');
      bseIn.classList.remove('invalid');
    }
  }

  let bgEndRes = null;
  const showEnd = $('edit-bg-end-section') && $('edit-bg-end-section').style.display !== 'none';
  const besIn = $('edit-bg-end-time-start'), beeIn = $('edit-bg-end-time-end');
  if (besIn && beeIn) {
    if (showEnd) {
      bgEndRes = validateLineTiming(editingLine, lines, besIn.value, beeIn.value, editBgEndTimingOrig, opts, 'BG (End)');
      besIn.classList.toggle('invalid', bgEndRes.badStart);
      beeIn.classList.toggle('invalid', bgEndRes.badEnd);
      bgEndRes.errors.forEach(t => { if (!allErrors.includes(t)) allErrors.push(t); });
      bgEndRes.warnings.forEach(t => { if (!allWarnings.includes(t)) allWarnings.push(t); });
    } else {
      besIn.classList.remove('invalid');
      beeIn.classList.remove('invalid');
    }
  }

  // Warn if both BG sections are open and their Start–End windows overlap or touch
  if (bgStartRes && bgStartRes.ok && bgEndRes && bgEndRes.ok && bgStartRes.endMs > bgEndRes.startMs) {
    allWarnings.push('BG (Start) and BG (End) time ranges overlap.');
  }

  const st = $('edit-overlap-state');
  if (st) st.textContent = allowLineOverlap ? 'ON' : 'OFF';
  const durEl = $('edit-time-dur');
  if (durEl) {
    const a = res.ok ? res.startMs : parseTimeInput(sIn.value), b = res.ok ? res.endMs : parseTimeInput(eIn.value);
    durEl.textContent = (a !== null && b !== null && b >= a) ? ((b - a) / 1000).toFixed(3) + 's' : '–';
  }
  const msg = $('edit-time-msg');
  if (msg) {
    msg.innerHTML = allErrors.map(t => `<div class="msg-error"><i class="fas fa-exclamation-circle"></i> ${escapeHtml(t)}</div>`).join('')
      + allWarnings.map(t => `<div class="msg-warn"><i class="fas fa-exclamation-triangle"></i> ${escapeHtml(t)}</div>`).join('');
  }
  res.bgStart = bgStartRes;
  res.bgEnd = bgEndRes;
  res.allWarnings = allWarnings;
  return res;
}

function getTimeStepMs(e) {
  if (e && e.altKey) return 10;
  if (e && e.shiftKey) return 1000;
  if (e && (e.ctrlKey || e.metaKey)) return 500;
  return 100;
}

function stepTimeInput(el, dir, e, recordHistory = true) {
  if (!el) return;
  let cur = parseTimeInput(el.value);
  if (cur === null) {
    cur = editingLine ? Math.round(editingLine.startMs) : 0;
  }
  const step = getTimeStepMs(e);
  const next = Math.max(0, cur + dir * step);
  el.value = formatTimeHMS(next);
  refreshEditTiming();
  if (recordHistory) pushModalHistory();
}

const allEditTimeInputIds = [
  'edit-time-start',
  'edit-time-end',
  'edit-bg-start-time-start',
  'edit-bg-start-time-end',
  'edit-bg-end-time-start',
  'edit-bg-end-time-end'
];

allEditTimeInputIds.forEach(id => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('input', () => refreshEditTiming());
  el.addEventListener('blur', () => {
    const ms = parseTimeInput(el.value);
    if (ms !== null) {
      el.value = formatTimeHMS(ms);
      refreshEditTiming();
      pushModalHistory();
    }
  });
  el.addEventListener('wheel', e => {
    if (!editingLine) return;
    e.preventDefault();
    e.stopPropagation();
    const dir = e.deltaY < 0 ? 1 : (e.deltaY > 0 ? -1 : 0);
    if (dir !== 0) stepTimeInput(el, dir, e, true);
  }, { passive: false });
  el.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepTimeInput(el, 1, e, true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepTimeInput(el, -1, e, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      $('et-apply').click();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      modalUndo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      e.stopPropagation();
      modalRedo();
    }
  });
});

// Up/Down spinner buttons for time boxes (with press-and-hold auto-repeat)
document.querySelectorAll('#edit-text-modal .time-spin-btn').forEach(btn => {
  let holdDelay = null;
  let holdTimer = null;
  const stopHold = (commitHist) => {
    if (holdDelay) { clearTimeout(holdDelay); holdDelay = null; }
    if (holdTimer) { clearInterval(holdTimer); holdTimer = null; }
    if (commitHist) pushModalHistory();
  };
  btn.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = $(btn.dataset.target);
    if (!target) return;
    const dir = btn.classList.contains('time-spin-up') ? 1 : -1;
    let lastMods = { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey };
    stepTimeInput(target, dir, lastMods, false);
    stopHold(false);
    holdDelay = setTimeout(() => {
      holdTimer = setInterval(() => {
        stepTimeInput(target, dir, lastMods, false);
      }, 65);
    }, 360);
  });
  ['pointerup', 'pointercancel'].forEach(ev => btn.addEventListener(ev, () => stopHold(true)));
  btn.addEventListener('pointerleave', () => {
    if (holdDelay || holdTimer) stopHold(true);
  });
});

function openEditTextModal(line) {
  editingLine = line;
  editTimingOrig = { s: Math.round(line.startMs), e: Math.round(line.endMs) };
  $('edit-time-start').value = formatTimeHMS(line.startMs);
  $('edit-time-end').value = formatTimeHMS(line.endMs);
  const splitData = separateLineWordsForEdit(line);

  if ($('edit-bg-start-input')) $('edit-bg-start-input').value = splitData.startBg;
  if ($('edit-text-input')) $('edit-text-input').value = splitData.main;
  if ($('edit-bg-end-input')) $('edit-bg-end-input').value = splitData.endBg;

  const showStart = splitData.startBg.length > 0;
  if ($('edit-bg-start-section')) $('edit-bg-start-section').style.display = showStart ? 'block' : 'none';
  if ($('btn-add-bg-start')) $('btn-add-bg-start').style.display = showStart ? 'none' : 'flex';

  const showEnd = splitData.endBg.length > 0;
  if ($('edit-bg-end-section')) $('edit-bg-end-section').style.display = showEnd ? 'block' : 'none';
  if ($('btn-add-bg-end')) $('btn-add-bg-end').style.display = showEnd ? 'none' : 'flex';

  if (showStart) {
    const r = splitData.startBgRange || computeDefaultBgStartRange();
    editBgStartTimingOrig = splitData.startBgRange ? { s: r.s, e: r.e } : { s: null, e: null };
    if ($('edit-bg-start-time-start')) $('edit-bg-start-time-start').value = formatTimeHMS(r.s);
    if ($('edit-bg-start-time-end')) $('edit-bg-start-time-end').value = formatTimeHMS(r.e);
  } else {
    editBgStartTimingOrig = { s: null, e: null };
    if ($('edit-bg-start-time-start')) $('edit-bg-start-time-start').value = '';
    if ($('edit-bg-start-time-end')) $('edit-bg-start-time-end').value = '';
  }

  if (showEnd) {
    const r = splitData.endBgRange || computeDefaultBgEndRange();
    editBgEndTimingOrig = splitData.endBgRange ? { s: r.s, e: r.e } : { s: null, e: null };
    if ($('edit-bg-end-time-start')) $('edit-bg-end-time-start').value = formatTimeHMS(r.s);
    if ($('edit-bg-end-time-end')) $('edit-bg-end-time-end').value = formatTimeHMS(r.e);
  } else {
    editBgEndTimingOrig = { s: null, e: null };
    if ($('edit-bg-end-time-start')) $('edit-bg-end-time-start').value = '';
    if ($('edit-bg-end-time-end')) $('edit-bg-end-time-end').value = '';
  }

  refreshEditTiming();

  $('edit-keep-structure').checked = false;
  if ($('edit-distribute-letters')) $('edit-distribute-letters').checked = false;
  lastActiveEditInput = $('edit-text-input');

  updateEditHighlighters();

  modalHistory = [];
  modalHistIdx = -1;
  pushModalHistory();

  $('edit-text-modal').style.display = 'flex';
  $('edit-text-input').focus();

  startEditSync();
}

function parseMainBoxTokens(inputVal) {
  if (!inputVal) return [];
  const rawParts = inputVal.replace(/([\\])/g, ' $1 ').split(/\s+/).filter(Boolean);
  return rawParts.map(t => ({
    text: (t === '\\') ? '' : t,
    rawText: t,
    isBackground: false
  }));
}

function parseBgBoxTokens(inputVal) {
  if (!inputVal) return [];
  const inner = stripOuterParentheses(inputVal);
  if (!inner) return [];
  const rawParts = inner.replace(/([\\])/g, ' $1 ').split(/\s+/).filter(Boolean);
  return rawParts.map(t => {
    const cleaned = (t === '\\') ? '\\' : (t.replace(/^\(+/, '').replace(/\)+$/, '') || t);
    return {
      text: (cleaned === '\\') ? '' : cleaned,
      rawText: cleaned,
      isBackground: true
    };
  });
}

$('et-apply').onclick = () => {
  if (!editingLine) {
    $('edit-text-modal').style.display = 'none';
    return;
  }

  const showStart = $('edit-bg-start-section') && $('edit-bg-start-section').style.display !== 'none';
  const showEnd = $('edit-bg-end-section') && $('edit-bg-end-section').style.display !== 'none';

  let startVal = showStart && $('edit-bg-start-input') ? $('edit-bg-start-input').value.trim() : '';
  const mainVal = $('edit-text-input') ? $('edit-text-input').value.trim() : '';
  let endVal = showEnd && $('edit-bg-end-input') ? $('edit-bg-end-input').value.trim() : '';

  // Validate line & active BG section timings first
  const tv = refreshEditTiming();
  if (!tv || !tv.ok) {
    const bad = (tv && tv.badStart) ? $('edit-time-start') : $('edit-time-end');
    if (bad) bad.focus();
    return;
  }
  if (showStart && startVal && (!tv.bgStart || !tv.bgStart.ok)) {
    const bad = (tv.bgStart && tv.bgStart.badStart) ? $('edit-bg-start-time-start') : $('edit-bg-start-time-end');
    if (bad) bad.focus();
    return;
  }
  if (showEnd && endVal && (!tv.bgEnd || !tv.bgEnd.ok)) {
    const bad = (tv.bgEnd && tv.bgEnd.badStart) ? $('edit-bg-end-time-start') : $('edit-bg-end-time-end');
    if (bad) bad.focus();
    return;
  }

  const targetLineS = tv.startMs;
  const targetLineE = tv.endMs;
  if (tv.startChanged || tv.endChanged) {
    setLineTiming(editingLine, tv.startChanged ? tv.startMs : null, tv.endChanged ? tv.endMs : null);
  }
  const hasOverlapLimitWarn = (tv.allWarnings || tv.warnings || []).some(w => w.includes('overlaps the') || w.includes('beyond the audio length'));
  if (hasOverlapLimitWarn) {
    showToast('Timing was limited to avoid overlapping neighbouring lines (turn on Overlap mode to allow it)', 'info', 4200);
  }

  if (startVal) {
    startVal = ensureParentheses(stripOuterParentheses(startVal));
    if ($('edit-bg-start-input')) $('edit-bg-start-input').value = startVal;
  }
  if (endVal) {
    endVal = ensureParentheses(stripOuterParentheses(endVal));
    if ($('edit-bg-end-input')) $('edit-bg-end-input').value = endVal;
  }

  const allocWordId = wordIdAllocator();
  const wasLineBg = isLinePureBackground(editingLine);
  const hasDedicatedBgSection = (showStart && startVal.length > 0) || (showEnd && endVal.length > 0);
  const mainIsPureBg = wasLineBg && !hasDedicatedBgSection && isEntirelyParenthesized(mainVal);
  const effectiveMainVal = (wasLineBg && hasDedicatedBgSection && isEntirelyParenthesized(mainVal))
    ? stripOuterParentheses(mainVal)
    : mainVal;

  const startTokens = parseBgBoxTokens(startVal);
  const mainTokens = mainIsPureBg ? parseBgBoxTokens(mainVal) : parseMainBoxTokens(effectiveMainVal);
  const endTokens = parseBgBoxTokens(endVal);

  const newTokens = [];
  startTokens.forEach(t => { t.tokenIdx = newTokens.length; t.bgPos = 'start'; newTokens.push({ ...t, isStartBg: true }); });
  mainTokens.forEach(t => { t.tokenIdx = newTokens.length; newTokens.push({ ...t, isMain: true }); });
  endTokens.forEach(t => { t.tokenIdx = newTokens.length; t.bgPos = 'end'; newTokens.push({ ...t, isEndBg: true }); });

  if (newTokens.length === 0) {
    editingLine.words = [];
    editingLine.text = "";
    editingLine.isBackground = false;
    editingLine.role = null;
    pushHistory(); renderTimeline();
    $('edit-text-modal').style.display = 'none';
    editingLine = null;
    return;
  }

  let oldWords = [];
  if (editingLine.words && editingLine.words.length > 0) {
    oldWords = editingLine.words;
  } else {
    const fallbackSrc = wasLineBg ? stripOuterParentheses(editingLine.text || '') : (editingLine.text || '').trim();
    const fallbackToks = fallbackSrc.split(/\s+/).filter(Boolean);
    oldWords = fallbackToks.map(t => ({
      id: allocWordId(),
      text: t,
      startMs: editingLine.startMs,
      endMs: Math.max(editingLine.startMs + 20, editingLine.endMs),
      isBackground: wasLineBg,
      role: wasLineBg ? 'x-bg' : null
    }));
    if (oldWords.length > 0) timeWordsByLetters(oldWords, editingLine.startMs, Math.max(editingLine.startMs + 20, editingLine.endMs));
  }

  // Classify old words into 3 independent channels: Start BG, Main, End BG
  const oldMainWords = [];
  const oldBgWords = [];
  if (wasLineBg && hasDedicatedBgSection && oldWords.every(w => w.isBackground || w.role === 'x-bg') && !oldWords.some(w => w.bgPos === 'start' || w.bgPos === 'end')) {
    // Line was previously a pure BG line (e.g. parenthesized main lyric) and user just added a dedicated Start/End BG channel:
    // treat the pre-existing words as the old Main channel so their word timings stay mapped to Main Lyrics!
    oldWords.forEach(w => oldMainWords.push({ ...w, isBackground: false, role: null }));
  } else {
    oldWords.forEach(w => {
      if (w.isBackground || w.role === 'x-bg') {
        oldBgWords.push(w);
      } else {
        oldMainWords.push(w);
      }
    });
  }
  const { startBg: oldStartBgWords, endBg: oldEndBgWords } = mainIsPureBg
    ? { startBg: [], endBg: [] }
    : partitionBgWords(oldBgWords, oldMainWords);

  const bgStartRangeChanged = !!(tv.bgStart && (tv.bgStart.startChanged || tv.bgStart.endChanged));
  const bgEndRangeChanged = !!(tv.bgEnd && (tv.bgEnd.startChanged || tv.bgEnd.endChanged));

  const keepStructure = $('edit-keep-structure').checked;
  const distributeByLetters = !!($('edit-distribute-letters') && $('edit-distribute-letters').checked);

  // 1-to-1 bypass only when every channel's word count matches and BG timing ranges were not changed
  if (keepStructure && !distributeByLetters && !bgStartRangeChanged && !bgEndRangeChanged &&
      newTokens.length === oldWords.length &&
      startTokens.length === oldStartBgWords.length &&
      mainTokens.length === (mainIsPureBg ? oldWords.length : oldMainWords.length) &&
      endTokens.length === oldEndBgWords.length) {
    const orderedOld = mainIsPureBg ? [...oldWords] : [...oldStartBgWords, ...oldMainWords, ...oldEndBgWords];
    if (orderedOld.length === newTokens.length) {
      const resultWords = orderedOld.map((w, i) => {
        const tok = newTokens[i];
        const isBg = tok.isBackground;
        const nextW = {
          ...w,
          text: (tok.text === '\\') ? "" : tok.text,
          isBackground: isBg,
          role: isBg ? 'x-bg' : null,
          tokenIdx: i
        };
        if (tok.isStartBg) nextW.bgPos = 'start';
        else if (tok.isEndBg) nextW.bgPos = 'end';
        else delete nextW.bgPos;
        return nextW;
      });

      editingLine.isBackground = mainIsPureBg;
      editingLine.role = mainIsPureBg ? 'x-bg' : null;
      editingLine.words = resultWords;
      editingLine.text = formatLineDisplayText(resultWords, mainIsPureBg);
      pushHistory(); renderTimeline();
      $('edit-text-modal').style.display = 'none';
      editingLine = null;
      return;
    }
  }

  // Build separate token lists for Start BG, Main, and End BG
  const targetStartBgTokens = [];
  const targetEndBgTokens = [];
  const targetMainTokens = [];

  const bgStartWindow = (tv.bgStart && tv.bgStart.ok) ? { s: tv.bgStart.startMs, e: tv.bgStart.endMs } : computeDefaultBgStartRange();
  const bgEndWindow = (tv.bgEnd && tv.bgEnd.ok) ? { s: tv.bgEnd.startMs, e: tv.bgEnd.endMs } : computeDefaultBgEndRange();
  const mainP = (targetLineE - targetLineS) / Math.max(1, mainTokens.length);

  startTokens.forEach((t, idx) => {
    const p = (bgStartWindow.e - bgStartWindow.s) / Math.max(1, startTokens.length);
    targetStartBgTokens.push({
      text: t.text,
      rawText: t.rawText,
      isBackground: true,
      bgPos: 'start',
      tokenIdx: t.tokenIdx,
      defaultStartMs: Math.round(bgStartWindow.s + p * idx),
      defaultEndMs: Math.round(bgStartWindow.s + p * (idx + 1))
    });
  });

  mainTokens.forEach((t, idx) => {
    targetMainTokens.push({
      text: t.text,
      rawText: t.rawText,
      isBackground: mainIsPureBg,
      tokenIdx: t.tokenIdx,
      defaultStartMs: Math.round(targetLineS + mainP * idx),
      defaultEndMs: Math.round(targetLineS + mainP * (idx + 1))
    });
  });

  endTokens.forEach((t, idx) => {
    const p = (bgEndWindow.e - bgEndWindow.s) / Math.max(1, endTokens.length);
    targetEndBgTokens.push({
      text: t.text,
      rawText: t.rawText,
      isBackground: true,
      bgPos: 'end',
      tokenIdx: t.tokenIdx,
      defaultStartMs: Math.round(bgEndWindow.s + p * idx),
      defaultEndMs: Math.round(bgEndWindow.s + p * (idx + 1))
    });
  });

  // Clean text helper for matching words within a channel
  function cleanTextForMatch(txt) {
    return (txt || "").replace(/[\(\)]/g, '').toLowerCase().trim();
  }

  function alignChannel(tokens, rawChannelOldWords, isBgChannel) {
    if (tokens.length === 0) return [];
    let channelOldWords = rawChannelOldWords.slice().sort((a, b) => a.startMs - b.startMs);
    if (channelOldWords.length === 0) {
      const created = tokens.map(tObj => ({
        id: allocWordId(),
        text: (tObj.text === '\\') ? "" : tObj.text,
        startMs: tObj.defaultStartMs,
        endMs: tObj.defaultEndMs,
        isBackground: isBgChannel,
        role: isBgChannel ? 'x-bg' : null,
        agent: editingLine.agent,
        tokenIdx: tObj.tokenIdx
      }));
      const s0 = tokens[0].defaultStartMs;
      const e0 = tokens[tokens.length - 1].defaultEndMs;
      if (e0 > s0) timeWordsByLetters(created, s0, e0);
      return created;
    }

    // If lengths match
    if (tokens.length === channelOldWords.length) {
      if (keepStructure) {
        return channelOldWords.map((w, i) => {
          return {
            ...w,
            text: (tokens[i].text === '\\') ? "" : tokens[i].text,
            isBackground: isBgChannel,
            role: isBgChannel ? 'x-bg' : null,
            tokenIdx: tokens[i].tokenIdx
          };
        });
      } else {
        const usedOld = new Set();
        const matched = new Array(tokens.length).fill(null);

        tokens.forEach((tObj, i) => {
          const text = (tObj.text === '\\') ? "" : tObj.text;
          const matchIdx = channelOldWords.findIndex((ow, idx) =>
            !usedOld.has(idx) && (ow.text || '').toLowerCase() === text.toLowerCase()
          );
          if (matchIdx !== -1) {
            matched[i] = {
              text: text,
              duration: Math.max(0, channelOldWords[matchIdx].endMs - channelOldWords[matchIdx].startMs),
              id: channelOldWords[matchIdx].id,
              agent: channelOldWords[matchIdx].agent,
              confidence: channelOldWords[matchIdx].confidence !== undefined ? channelOldWords[matchIdx].confidence : channelOldWords[matchIdx].score,
              tokenIdx: tObj.tokenIdx
            };
            usedOld.add(matchIdx);
          }
        });

        const remainingOld = channelOldWords.filter((_, idx) => !usedOld.has(idx));
        let remIdx = 0;
        tokens.forEach((tObj, i) => {
          if (!matched[i]) {
            const text = (tObj.text === '\\') ? "" : tObj.text;
            if (remIdx < remainingOld.length) {
              matched[i] = {
                text: text,
                duration: Math.max(0, remainingOld[remIdx].endMs - remainingOld[remIdx].startMs),
                id: remainingOld[remIdx].id,
                agent: remainingOld[remIdx].agent,
                confidence: remainingOld[remIdx].confidence !== undefined ? remainingOld[remIdx].confidence : remainingOld[remIdx].score,
                tokenIdx: tObj.tokenIdx
              };
              remIdx++;
            } else {
              matched[i] = {
                text: text,
                duration: 50,
                id: allocWordId(),
                agent: editingLine.agent,
                tokenIdx: tObj.tokenIdx
              };
            }
          }
        });

        // Calculate original gaps in this channel
        const gaps = [];
        for (let k = 0; k < channelOldWords.length - 1; k++) {
          gaps.push(Math.max(0, channelOldWords[k+1].startMs - channelOldWords[k].endMs));
        }

        // Place matched words sequentially within this channel's span, preserving original gaps
        const channelStart = channelOldWords[0].startMs;
        const channelEnd = Math.max(channelStart, ...channelOldWords.map(w => w.endMs));
        const totalSpan = channelEnd - channelStart;
        const totalDur = matched.reduce((sum, m) => sum + m.duration, 0);
        const totalGaps = gaps.reduce((sum, g) => sum + g, 0);

        let cursor = channelStart;
        const resultWords = matched.map((m, i) => {
          const scale = (totalSpan - totalGaps > 0 && totalDur > 0) ? (totalSpan - totalGaps) / totalDur : 1;
          const dur = m.duration * scale;
          const word = {
            id: m.id,
            text: m.text,
            startMs: Math.round(cursor),
            endMs: Math.round(cursor + dur),
            isBackground: isBgChannel,
            role: isBgChannel ? 'x-bg' : null,
            agent: m.agent,
            ...(m.confidence !== undefined ? { confidence: m.confidence } : {}),
            tokenIdx: m.tokenIdx
          };
          cursor = word.endMs;
          if (i < gaps.length) {
            cursor += gaps[i];
          }
          return word;
        });
        resultWords[resultWords.length - 1].endMs = channelEnd;
        return resultWords;
      }
    }

    // If keepStructure is true but lengths differ
    if (keepStructure) {
      const resultWords = [];
      const chanEnd = Math.max(editingLine.endMs, ...channelOldWords.map(w => w.endMs));
      if (tokens.length > channelOldWords.length) {
        const keepCount = Math.max(0, channelOldWords.length - 1);
        for (let i = 0; i < keepCount; i++) {
          resultWords.push({
            ...channelOldWords[i],
            text: (tokens[i].text === '\\') ? "" : tokens[i].text,
            isBackground: isBgChannel,
            role: isBgChannel ? 'x-bg' : null,
            tokenIdx: tokens[i].tokenIdx
          });
        }
        const lastOld = channelOldWords[channelOldWords.length - 1];
        const extraStart = lastOld ? lastOld.startMs : editingLine.startMs;
        const extraEnd = Math.max(extraStart, chanEnd);
        const extras = tokens.slice(keepCount).map((tObj, j) => ({
          id: j === 0 && lastOld ? lastOld.id : allocWordId(),
          text: (tObj.text === '\\') ? "" : tObj.text,
          startMs: extraStart,
          endMs: extraEnd,
          isBackground: isBgChannel,
          role: isBgChannel ? 'x-bg' : null,
          agent: (j === 0 && lastOld) ? lastOld.agent : editingLine.agent,
          ...(j === 0 && lastOld && lastOld.confidence !== undefined ? { confidence: lastOld.confidence } : {}),
          tokenIdx: tObj.tokenIdx
        }));
        if (extras.length > 0 && extraEnd > extraStart) {
          timeWordsByLetters(extras, extraStart, extraEnd);
        }
        resultWords.push(...extras);
        return resultWords;
      }
      tokens.forEach((tObj, i) => {
        const text = (tObj.text === '\\') ? "" : tObj.text;
        resultWords.push({
          ...channelOldWords[i],
          text: text,
          isBackground: isBgChannel,
          role: isBgChannel ? 'x-bg' : null,
          tokenIdx: tObj.tokenIdx
        });
      });
      for (let i = tokens.length; i < channelOldWords.length; i++) {
        resultWords.push({
          ...channelOldWords[i],
          text: "",
          isBackground: isBgChannel,
          role: isBgChannel ? 'x-bg' : null,
          tokenIdx: tokens[tokens.length - 1] ? tokens[tokens.length - 1].tokenIdx + 0.1 * (i - tokens.length + 1) : i
        });
      }
      return resultWords;
    }

    // Expand multi-word old blocks proportionally before LCS so unchanged words inside
    // a multi-word block keep their timing anchor when replacing fewer or more words
    const expandedOld = [];
    channelOldWords.forEach(w => {
      const rawTxt = (w.text || '').trim();
      const parts = (!rawTxt || rawTxt === '\\' || rawTxt === '[Empty]') ? [] : rawTxt.split(/\s+/).filter(Boolean);
      if (parts.length < 2) {
        expandedOld.push({ ...w });
        return;
      }
      const sub = parts.map((p, i) => ({
        ...w,
        id: i === 0 ? w.id : allocWordId(),
        text: p,
        startMs: w.startMs,
        endMs: w.endMs
      }));
      if (w.endMs > w.startMs) timeWordsByLetters(sub, w.startMs, w.endMs);
      expandedOld.push(...sub);
    });
    channelOldWords = expandedOld;

    // Smart Alignment (LCS)
    function getLCS(arr1, arr2) {
      const n = arr1.length, m = arr2.length;
      const dp = Array.from({length: n+1}, () => Array(m+1).fill(0));
      for (let i=1; i<=n; i++) {
        for (let j=1; j<=m; j++) {
          const w1 = cleanTextForMatch(arr1[i-1].text);
          const w2 = cleanTextForMatch(arr2[j-1].text);
          const isMatch = (w1 === w2) || (w1 === "" && (w2 === "" || w2 === "\\"));
          if (isMatch) dp[i][j] = dp[i-1][j-1] + 1;
          else dp[i][j] = Math.max(dp[i-1][j], dp[i][j-1]);
        }
      }
      const res = []; let i=n, j=m;
      while (i>0 && j>0) {
        const w1 = cleanTextForMatch(arr1[i-1].text);
        const w2 = cleanTextForMatch(arr2[j-1].text);
        const isMatch = (w1 === w2) || (w1 === "" && (w2 === "" || w2 === "\\"));
        if (isMatch) {
          res.unshift({oldIdx: i-1, newIdx: j-1}); i--; j--;
        } else if (dp[i-1][j] > dp[i][j-1]) i--; else j--;
      }
      return res;
    }

    const anchors = getLCS(channelOldWords, tokens);
    const resultWords = [];

    const channelStart = channelOldWords[0].startMs;
    const channelEnd = channelOldWords[channelOldWords.length - 1].endMs;

    const fullAnchors = [
      {oldIdx: -1, newIdx: -1, endMs: channelStart},
      ...anchors.map(a => ({...a, startMs: channelOldWords[a.oldIdx].startMs, endMs: channelOldWords[a.oldIdx].endMs})),
      {oldIdx: channelOldWords.length, newIdx: tokens.length, startMs: channelEnd}
    ];

    for (let i = 0; i < fullAnchors.length - 1; i++) {
      const curr = fullAnchors[i], next = fullAnchors[i+1];

      if (curr.oldIdx !== -1) {
        resultWords.push({
          ...channelOldWords[curr.oldIdx],
          text: (tokens[curr.newIdx].text === "\\") ? "" : tokens[curr.newIdx].text,
          isBackground: isBgChannel,
          role: isBgChannel ? 'x-bg' : null,
          tokenIdx: tokens[curr.newIdx].tokenIdx
        });
      }

      const oldGapStart = curr.oldIdx === -1 ? curr.endMs : channelOldWords[curr.oldIdx].endMs;
      const oldGapEnd = next.oldIdx === channelOldWords.length ? next.startMs : channelOldWords[next.oldIdx].startMs;

      const oldInGap = channelOldWords.slice(curr.oldIdx + 1, next.oldIdx);
      const newInGap = tokens.slice(curr.newIdx + 1, next.newIdx);

      if (newInGap.length > 0) {
        if (oldInGap.length > 0) {
          const spanStart = oldInGap[0].startMs;
          const spanEnd = oldInGap[oldInGap.length - 1].endMs;
          const gapBuilt = newInGap.map((tObj, idx) => {
            const isBlank = (tObj.text === "\\");
            return {
              id: oldInGap[idx] ? oldInGap[idx].id : allocWordId(),
              text: isBlank ? "" : tObj.text,
              startMs: spanStart,
              endMs: spanEnd,
              isBackground: isBgChannel,
              role: isBgChannel ? 'x-bg' : null,
              agent: oldInGap[idx] ? oldInGap[idx].agent : editingLine.agent,
              confidence: oldInGap[idx] ? (oldInGap[idx].confidence !== undefined ? oldInGap[idx].confidence : oldInGap[idx].score) : undefined,
              tokenIdx: tObj.tokenIdx
            };
          });
          if (spanEnd > spanStart) timeWordsByLetters(gapBuilt, spanStart, spanEnd);
          resultWords.push(...gapBuilt);
        } else {
          const newWordMin = 50;
          const existingWordMin = 20;

          const minNeeded = newWordMin * newInGap.length;
          let insertStart = oldGapStart;
          let insertEnd = oldGapEnd;
          let available = insertEnd - insertStart;

          if (available < minNeeded) {
            const toSteal = minNeeded - available;
            const prevWord = resultWords.length > 0 ? resultWords[resultWords.length - 1] : null;
            const nWord = next.oldIdx < channelOldWords.length ? channelOldWords[next.oldIdx] : null;

            const prevCap = prevWord ? Math.max(0, (prevWord.endMs - prevWord.startMs) - existingWordMin) : 0;
            const nextCap = nWord ? Math.max(0, (nWord.endMs - nWord.startMs) - existingWordMin) : 0;
            const totalCap = prevCap + nextCap;

            if (totalCap > 0) {
              const actualSteal = Math.min(toSteal, totalCap);
              const prevSteal = Math.round((prevCap / totalCap) * actualSteal);
              const nextSteal = Math.round(actualSteal - prevSteal);

              if (prevWord) {
                prevWord.endMs = Math.round(prevWord.endMs - prevSteal);
                insertStart = prevWord.endMs;
              }
              if (nWord) {
                nWord.startMs = Math.round(nWord.startMs + nextSteal);
                insertEnd = nWord.startMs;
                fullAnchors[i+1].startMs = nWord.startMs;
              }
            }
          }

          const finalInsertEnd = insertEnd > insertStart ? insertEnd : insertStart + newInGap.length;
          available = finalInsertEnd - insertStart;
          const insertedWords = newInGap.map(tObj => {
            const isBlank = (tObj.text === "\\");
            return {
              id: allocWordId(),
              text: isBlank ? "" : tObj.text,
              startMs: Math.round(insertStart),
              endMs: Math.round(finalInsertEnd),
              isBackground: isBgChannel,
              role: isBgChannel ? 'x-bg' : null,
              agent: editingLine.agent,
              tokenIdx: tObj.tokenIdx
            };
          });
          timeWordsByLetters(insertedWords, insertStart, finalInsertEnd);
          resultWords.push(...insertedWords);
        }
      } else if (oldInGap.length > 0) {
        const lastWord = resultWords.length > 0 ? resultWords[resultWords.length - 1] : null;
        if (lastWord) {
          lastWord.endMs = oldInGap[oldInGap.length - 1].endMs;
        } else if (next.oldIdx < channelOldWords.length) {
          channelOldWords[next.oldIdx].startMs = oldGapStart;
          fullAnchors[i+1].startMs = oldGapStart;
        }
      }
    }

    return resultWords;
  }

  const alignedMain = alignChannel(targetMainTokens, mainIsPureBg ? oldWords : oldMainWords, mainIsPureBg);
  if (!mainIsPureBg) alignedMain.forEach(w => { delete w.bgPos; w.isBackground = false; w.role = null; });

  const alignedStartBg = alignChannel(targetStartBgTokens, oldStartBgWords, true);
  if (alignedStartBg.length > 0) {
    if (oldStartBgWords.length === 0) {
      timeWordsByLetters(alignedStartBg, bgStartWindow.s, bgStartWindow.e);
    } else if (bgStartRangeChanged) {
      applyChannelTimeRange(alignedStartBg, bgStartWindow.s, bgStartWindow.e, true);
    }
    alignedStartBg.forEach(w => { w.bgPos = 'start'; w.isBackground = true; w.role = 'x-bg'; });
  }

  const alignedEndBg = alignChannel(targetEndBgTokens, oldEndBgWords, true);
  if (alignedEndBg.length > 0) {
    if (oldEndBgWords.length === 0) {
      timeWordsByLetters(alignedEndBg, bgEndWindow.s, bgEndWindow.e);
    } else if (bgEndRangeChanged) {
      applyChannelTimeRange(alignedEndBg, bgEndWindow.s, bgEndWindow.e, true);
    }
    alignedEndBg.forEach(w => { w.bgPos = 'end'; w.isBackground = true; w.role = 'x-bg'; });
  }

  let resultWords;
  if (alignedMain.length === 0) {
    resultWords = [...alignedStartBg, ...alignedEndBg];
  } else if (alignedStartBg.length === 0 && alignedEndBg.length === 0) {
    resultWords = [...alignedMain].sort((a, b) => a.startMs - b.startMs);
  } else {
    resultWords = [...alignedStartBg, ...alignedMain, ...alignedEndBg];
  }

  if (resultWords.length > 0) {
    const allStarts = resultWords.map(w => w.startMs);
    const allEnds = resultWords.map(w => w.endMs);
    editingLine.startMs = Math.min(...allStarts);
    editingLine.endMs = Math.max(...allEnds);
  }

  editingLine.isBackground = mainIsPureBg;
  editingLine.role = mainIsPureBg ? 'x-bg' : null;
  editingLine.words = resultWords;
  editingLine.text = formatLineDisplayText(resultWords, mainIsPureBg);
  if (distributeByLetters) {
    distributeLineByLetters(editingLine);
  }
  pushHistory(); renderTimeline();
  $('edit-text-modal').style.display = 'none';
  editingLine = null;
};

if ($('edit-distribute-letters') && $('edit-keep-structure')) {
  $('edit-distribute-letters').addEventListener('change', () => {
    if ($('edit-distribute-letters').checked) $('edit-keep-structure').checked = false;
  });
  $('edit-keep-structure').addEventListener('change', () => {
    if ($('edit-keep-structure').checked) $('edit-distribute-letters').checked = false;
  });
}

// Undo/Redo Buttons
$('btn-undo').onclick=undo;
$('btn-redo').onclick=redo;

// View Mode Toggle
function setViewMode(mode) {
    const editorContainer = document.querySelector('.editor-container');
    const btn = $('btn-toggle-view');
    const isCompact = mode === 'compact';
    if (editorContainer) editorContainer.classList.toggle('compact-mode', isCompact);
    if (btn) {
        btn.classList.toggle('active', isCompact);
        btn.setAttribute('aria-pressed', String(isCompact));
        btn.setAttribute('aria-label', isCompact ? 'Compact View (switch to Default View)' : 'Default View (switch to Compact View)');
        btn.title = isCompact
            ? 'Compact View — click or press D for Default View'
            : 'Default View — click or press D for Compact View';
        const icon = btn.querySelector('i');
        if (icon) icon.className = isCompact ? 'fas fa-align-justify' : 'fas fa-list';
    }
    savePrefs({ viewMode: isCompact ? 'compact' : 'default' });
}

function toggleViewMode() {
    const editorContainer = document.querySelector('.editor-container');
    const isCompact = editorContainer && editorContainer.classList.contains('compact-mode');
    setViewMode(isCompact ? 'default' : 'compact');
}

if ($('btn-toggle-view')) {
    $('btn-toggle-view').onclick = toggleViewMode;
}

// Highlight Toggle
$('btn-toggle-waveform').onclick = () => {
    isWaveformEnabled = !isWaveformEnabled;
    const btn = $('btn-toggle-waveform');
    btn.style.color = isWaveformEnabled ? 'var(--accent-text)' : 'var(--text-muted)';
    waveformCache.clear(); // Clear cache to force redraw or hide
    renderTimeline();
    saveSession();
};

function syncOverlapToggle() {
    const b = $('btn-allow-overlap');
    if (!b) return;
    b.setAttribute('aria-pressed', String(allowLineOverlap));
    b.title = allowLineOverlap
        ? 'Overlap mode: ON. Lines can be dragged or edited past the previous/next line. Click to turn off.'
        : 'Overlap mode: OFF. Lines stay within the previous/next line. Click to allow overlapping lines.';
}
$('btn-allow-overlap').onclick = () => {
    allowLineOverlap = !allowLineOverlap;
    savePrefs({ allowLineOverlap });
    syncOverlapToggle();
    if ($('edit-text-modal').style.display !== 'none') refreshEditTiming();
    showToast(allowLineOverlap
        ? 'Overlap mode ON: lines can overlap the previous/next line when editing'
        : 'Overlap mode OFF: lines are limited by the previous/next line', 'info');
};
syncOverlapToggle();

$('btn-toggle-highlight').onclick = () => {
    isWordHighlightEnabled = !isWordHighlightEnabled;
    $('btn-toggle-highlight').style.color = isWordHighlightEnabled ? 'var(--accent-text)' : 'var(--text-muted)';
    savePrefs({ wordHighlight: isWordHighlightEnabled });
    updateDisplay();
};

// Prev/Next Line & Timeline Width Expander
function getVerticalScrollTarget(tr, block = 'nearest') {
    if (!tr || !container) return null;
    const cRect = container.getBoundingClientRect();
    const tRect = tr.getBoundingClientRect();
    if (!cRect.height) return null;
    const relTop = tRect.top - cRect.top + container.scrollTop;
    const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
    if (block === 'center') {
        return Math.max(0, Math.min(maxScrollTop, relTop - (cRect.height - tRect.height) / 2));
    }
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + cRect.height;
    const itemTop = relTop;
    const itemBottom = relTop + tRect.height;
    if (itemTop < viewTop) return Math.max(0, itemTop - 8);
    if (itemBottom > viewBottom) return Math.max(0, Math.min(maxScrollTop, itemBottom - cRect.height + 8));
    return null;
}

function getPlayheadRelLeft(refs, line) {
    if (!container || !refs || !refs.tc || !line || !(line.endMs > line.startMs)) return null;
    const cRect = container.getBoundingClientRect();
    const tcRect = refs.tc.getBoundingClientRect();
    if (!cRect.width || !tcRect.width) return null;
    const ratio = Math.max(0, Math.min(1, (currentTime - line.startMs) / (line.endMs - line.startMs)));
    return (tcRect.left - cRect.left + container.scrollLeft) + ratio * tcRect.width;
}

function getHorizontalScrollTarget(wordEl, refs = null, line = null) {
    if (!container || timelineWidthScale <= 1) return null;
    const cRect = container.getBoundingClientRect();
    const viewW = container.clientWidth || cRect.width;
    if (!viewW || !cRect.width) return null;
    const maxScrollLeft = Math.max(0, container.scrollWidth - viewW);
    if (maxScrollLeft <= 0) return 0;

    let focusCenter = null;
    const usePlayhead = (
        (!wordEl && refs && refs.tc && line && line.endMs > line.startMs) ||
        (wordEl && wordEl.getBoundingClientRect().width > viewW * 0.5 && refs && refs.tc && line && line.endMs > line.startMs)
    );

    if (usePlayhead) {
        focusCenter = getPlayheadRelLeft(refs, line);
    }
    if (focusCenter === null && wordEl) {
        const wRect = wordEl.getBoundingClientRect();
        focusCenter = (wRect.left - cRect.left + container.scrollLeft) + wRect.width / 2;
    }
    if (focusCenter === null) return null;
    return Math.max(0, Math.min(maxScrollLeft, Math.round(focusCenter - viewW / 2)));
}

function scrollTimelineTo({ top = null, left = null, behavior = 'smooth' } = {}) {
    if (!container) return;
    const opts = {};
    if (top !== null && !Number.isNaN(top)) opts.top = top;
    if (left !== null && !Number.isNaN(left)) opts.left = left;
    if (opts.top === undefined && opts.left === undefined) return;
    const effectiveBehavior = (
        behavior === 'smooth' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) ? 'auto' : behavior;
    if (effectiveBehavior === 'auto') {
        const prevBehavior = container.style.scrollBehavior;
        container.style.scrollBehavior = 'auto';
        if (opts.top !== undefined) container.scrollTop = opts.top;
        if (opts.left !== undefined) container.scrollLeft = opts.left;
        container.style.scrollBehavior = prevBehavior;
    } else {
        opts.behavior = effectiveBehavior;
        container.scrollTo(opts);
    }
}

function scrollTrackIntoViewVertical(tr, block = 'nearest') {
    const targetTop = getVerticalScrollTarget(tr, block);
    if (targetTop !== null) scrollTimelineTo({ top: targetTop, behavior: 'smooth' });
}

function scrollWordIntoHorizontalView(wordEl) {
    const targetLeft = getHorizontalScrollTarget(wordEl);
    if (targetLeft !== null) scrollTimelineTo({ left: targetLeft, behavior: 'smooth' });
}

const TIMELINE_WIDTH_STEPS = [1, 1.5, 2, 3, 4];

function syncTimelineWidthButtons() {
    const btn = $('btn-expand-width');
    const lbl = $('expand-width-label');
    if (lbl) lbl.textContent = `${timelineWidthScale}x`;
    if (!btn) return;
    const isExpanded = timelineWidthScale > 1;
    const idx = TIMELINE_WIDTH_STEPS.indexOf(timelineWidthScale);
    const nextStep = TIMELINE_WIDTH_STEPS[(idx >= 0 ? idx + 1 : 1) % TIMELINE_WIDTH_STEPS.length];
    btn.classList.toggle('active', isExpanded);
    btn.setAttribute('aria-pressed', String(isExpanded));
    btn.title = `Expand timeline width: ${timelineWidthScale}x (Click or press A for ${nextStep}x)`;
}

function syncTimelineHBar() {
    const hbar = $('timeline-hbar');
    const track = $('timeline-hbar-track');
    const thumb = $('timeline-hbar-thumb');
    if (!hbar || !track || !thumb || !container) return;

    const show = timelineWidthScale > 1 && lines.length > 0;
    if (!show) {
        if (hbar.style.display !== 'none') hbar.style.display = 'none';
        return;
    }
    if (hbar.style.display === 'none') hbar.style.display = 'block';

    const scrollW = container.scrollWidth;
    const clientW = container.clientWidth;
    const maxScroll = Math.max(0, scrollW - clientW);
    const trackW = track.clientWidth;
    if (trackW <= 0 || scrollW <= 0) return;

    const ratio = Math.min(1, clientW / scrollW);
    const thumbW = Math.max(36, Math.min(trackW, Math.round(trackW * ratio)));
    const maxThumbLeft = Math.max(0, trackW - thumbW);
    const progress = maxScroll > 0 ? Math.max(0, Math.min(1, container.scrollLeft / maxScroll)) : 0;
    const thumbLeft = Math.round(progress * maxThumbLeft);

    thumb.style.width = thumbW + 'px';
    thumb.style.transform = `translateX(${thumbLeft}px)`;
    hbar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
}

function updateTimelineExpandedLayout(redrawWaveforms = true) {
    if (!container) return;
    syncTimelineWidthButtons();
    if (timelineWidthScale <= 1 || !lines.length) {
        container.classList.remove('timeline-expanded');
        container.style.removeProperty('--timeline-scale');
        container.style.removeProperty('--timeline-track-width');
        container.scrollLeft = 0;
        syncTimelineHBar();
        if (redrawWaveforms && audioBuffer && isWaveformEnabled) observeWaveforms();
        return;
    }

    const screenW = Math.max(
        window.innerWidth || 0,
        document.documentElement ? (document.documentElement.clientWidth || 0) : 0,
        container.clientWidth || 0
    );
    const expandedPx = Math.max(Math.round(screenW * timelineWidthScale), Math.round((container.clientWidth || 0) * timelineWidthScale));
    container.classList.add('timeline-expanded');
    container.style.setProperty('--timeline-scale', String(timelineWidthScale));
    if (expandedPx > 0) {
        container.style.setProperty('--timeline-track-width', expandedPx + 'px');
    }
    syncTimelineHBar();
    if (redrawWaveforms && audioBuffer && isWaveformEnabled) {
        observeWaveforms();
    }
}

function setTimelineWidthScale(nextScale) {
    const scale = Number(nextScale);
    if (![1, 1.5, 2, 3, 4].includes(scale) || !container) return;

    const viewW = container.clientWidth || 0;
    const oldScrollW = container.scrollWidth || 0;
    const centerRatio = (timelineWidthScale > 1 && oldScrollW > 0)
        ? (container.scrollLeft + viewW / 2) / oldScrollW
        : 0;
    const wasExpanded = timelineWidthScale > 1;

    timelineWidthScale = scale;
    savePrefs({ timelineWidthScale: scale });
    updateTimelineExpandedLayout(true);
    resetAutoHScroll(true);

    const prevBehavior = container.style.scrollBehavior;
    container.style.scrollBehavior = 'auto';
    if (scale <= 1) {
        container.scrollLeft = 0;
    } else if (isPlaying) {
        const primaryLine = pickLineAt(currentTime);
        const refs = primaryLine ? trackEls[primaryLine.id] : null;
        const activeWord = primaryLine ? pickWordAt(primaryLine, currentTime) : null;
        const activeWordEl = (activeWord && refs && refs.wordEls[activeWord.id]) ? refs.wordEls[activeWord.id] : null;
        const targetLeft = primaryLine ? getHorizontalScrollTarget(activeWordEl, refs, primaryLine) : null;
        if (targetLeft !== null) {
            container.scrollLeft = targetLeft;
            lastAutoHScrollTarget = targetLeft;
            lastAutoHScrollKey = activeWord ? `${primaryLine.id}:${activeWord.id}` : null;
        } else if (wasExpanded && centerRatio > 0) {
            const newScrollW = container.scrollWidth || 0;
            container.scrollLeft = Math.max(0, Math.round(centerRatio * newScrollW - viewW / 2));
        }
    } else if (wasExpanded && centerRatio > 0) {
        const newScrollW = container.scrollWidth || 0;
        container.scrollLeft = Math.max(0, Math.round(centerRatio * newScrollW - viewW / 2));
    }
    container.style.scrollBehavior = prevBehavior;
    syncTimelineHBar();
}

(function initTimelineWidthAndHBar() {
    const toggleBtn = $('btn-expand-width');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            const idx = TIMELINE_WIDTH_STEPS.indexOf(timelineWidthScale);
            const nextScale = TIMELINE_WIDTH_STEPS[(idx >= 0 ? idx + 1 : 1) % TIMELINE_WIDTH_STEPS.length];
            setTimelineWidthScale(nextScale);
        });
    }

    if (container) {
        container.addEventListener('scroll', syncTimelineHBar, { passive: true });
        container.addEventListener('wheel', e => {
            if (timelineWidthScale <= 1) return;
            if (Math.abs(e.deltaX) > 2 || (e.shiftKey && Math.abs(e.deltaY) > 0)) {
                manualHScrollUntil = performance.now() + 2000;
            }
        }, { passive: true });
        let touchStartX = null;
        let touchStartY = null;
        container.addEventListener('touchstart', e => {
            if (timelineWidthScale <= 1 || e.touches.length !== 1) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });
        container.addEventListener('touchmove', e => {
            if (timelineWidthScale <= 1 || touchStartX === null || e.touches.length !== 1) return;
            if (window.__dragListeners > 0) return;
            const dx = Math.abs(e.touches[0].clientX - touchStartX);
            const dy = Math.abs(e.touches[0].clientY - touchStartY);
            if (dx > 8 && dx > dy) {
                manualHScrollUntil = performance.now() + 2000;
            }
        }, { passive: true });
    }

    const hbar = $('timeline-hbar');
    const track = $('timeline-hbar-track');
    const thumb = $('timeline-hbar-thumb');
    if (hbar && track && thumb && container) {
        let dragging = false;
        let startX = 0;
        let startScrollLeft = 0;

        const onPointerMove = e => {
            if (!dragging) return;
            manualHScrollUntil = performance.now() + 2000;
            const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
            const maxThumbLeft = Math.max(1, track.clientWidth - thumb.offsetWidth);
            const dx = e.clientX - startX;
            container.scrollLeft = Math.max(0, Math.min(maxScroll, startScrollLeft + (dx / maxThumbLeft) * maxScroll));
            syncTimelineHBar();
        };

        const endDrag = () => {
            if (!dragging) return;
            dragging = false;
            isTimelineHBarDragging = false;
            manualHScrollUntil = performance.now() + 2000;
            hbar.classList.remove('dragging');
            container.style.scrollBehavior = '';
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', endDrag);
            document.removeEventListener('pointercancel', endDrag);
        };

        track.addEventListener('pointerdown', e => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
            if (maxScroll <= 0) return;

            manualHScrollUntil = performance.now() + 2000;
            container.style.scrollBehavior = 'auto';
            if (e.target !== thumb) {
                const rect = track.getBoundingClientRect();
                const thumbW = thumb.offsetWidth;
                const maxThumbLeft = Math.max(1, rect.width - thumbW);
                const targetThumbLeft = Math.max(0, Math.min(maxThumbLeft, (e.clientX - rect.left) - thumbW / 2));
                container.scrollLeft = (targetThumbLeft / maxThumbLeft) * maxScroll;
                syncTimelineHBar();
            }

            dragging = true;
            isTimelineHBarDragging = true;
            startX = e.clientX;
            startScrollLeft = container.scrollLeft;
            hbar.classList.add('dragging');
            try { track.setPointerCapture(e.pointerId); } catch (_) {}
            document.addEventListener('pointermove', onPointerMove);
            document.addEventListener('pointerup', endDrag);
            document.addEventListener('pointercancel', endDrag);
        });

        hbar.addEventListener('wheel', e => {
            if (timelineWidthScale <= 1) return;
            const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            if (delta !== 0) {
                e.preventDefault();
                manualHScrollUntil = performance.now() + 2000;
                const prev = container.style.scrollBehavior;
                container.style.scrollBehavior = 'auto';
                container.scrollLeft += delta;
                container.style.scrollBehavior = prev;
                syncTimelineHBar();
            }
        }, { passive: false });
    }

    let resizeTimer = null;
    let pendingResizeAfterPreview = false;
    let lastViewportW = window.innerWidth || 0;
    const isLyricsPreviewVisible = () => {
        const lp = $('lp-overlay');
        return !!(lp && !lp.hidden);
    };
    const onViewportResize = () => {
        if (isLyricsPreviewVisible()) {
            pendingResizeAfterPreview = true;
            return;
        }
        const curW = window.innerWidth || 0;
        const widthChanged = Math.abs(curW - lastViewportW) >= 1;
        lastViewportW = curW;
        pendingResizeAfterPreview = false;
        if (!widthChanged && timelineWidthScale <= 1) return;
        updateTimelineExpandedLayout(false);
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (!isLyricsPreviewVisible()) updateTimelineExpandedLayout(true);
        }, 120);
    };
    window.flushPendingTimelineResize = () => {
        if (!pendingResizeAfterPreview || isLyricsPreviewVisible()) return;
        pendingResizeAfterPreview = false;
        const curW = window.innerWidth || 0;
        const widthChanged = Math.abs(curW - lastViewportW) >= 1;
        lastViewportW = curW;
        if (widthChanged || timelineWidthScale > 1) {
            updateTimelineExpandedLayout(true);
        }
    };
    window.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onViewportResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportResize);
    syncTimelineWidthButtons();
})();

function centerActiveLine(targetWordEl = null) {
    const primary = activeLineId != null ? $(`tc-${activeLineId}`) : null;
    const active = (primary && primary.classList.contains('active')) ? primary : document.querySelector('.timeline-track.active');
    if (!active) return;

    resetAutoHScroll(true);
    const targetTop = getVerticalScrollTarget(active, 'center');
    let targetLeft = null;
    if (timelineWidthScale > 1) {
        const lineId = Number(active.id.replace('tc-', ''));
        const line = lines.find(l => l.id === lineId) || null;
        const refs = line ? trackEls[line.id] : null;
        const wordObj = (!targetWordEl && line) ? pickWordAt(line, currentTime) : null;
        const wordEl = targetWordEl || ((wordObj && refs && refs.wordEls[wordObj.id]) ? refs.wordEls[wordObj.id] : null);
        targetLeft = getHorizontalScrollTarget(wordEl, refs, line);
        if (targetLeft !== null) {
            lastAutoHScrollTarget = targetLeft;
            lastAutoHScrollKey = (line && wordObj) ? `${line.id}:${wordObj.id}` : null;
        }
    }
    scrollTimelineTo({ top: targetTop, left: targetLeft, behavior: 'smooth' });
}

$('btn-prev-line').onclick=()=> jumpLines(-1);
$('btn-next-line').onclick=()=> jumpLines(1);
if ($('btn-prev-flagged')) $('btn-prev-flagged').onclick = (e) => { e.stopPropagation(); jumpFlaggedWord(-1); };
if ($('btn-next-flagged')) $('btn-next-flagged').onclick = (e) => { e.stopPropagation(); jumpFlaggedWord(1); };
if ($('confidence-flag-controls')) {
  $('confidence-flag-controls').style.cursor = 'pointer';
  $('confidence-flag-controls').onclick = (e) => {
    if (e.target.closest('#btn-prev-flagged')) return;
    if (e.target.closest('#btn-next-flagged')) return;
    jumpFlaggedWord(1);
  };
}

function jumpLines(delta) {
    if(!lines.length) return;
    let activeIdx = -1;
    for(let i=0; i<lines.length; i++) {
        if(lines[i].startMs <= currentTime + 50) activeIdx = i;
        else break;
    }
    let targetIdx = activeIdx + delta;
    if(targetIdx < 0) targetIdx = 0;
    if(targetIdx >= lines.length) targetIdx = lines.length - 1;
    
    // For single line jumps from a state where no line is "active" yet (currentTime < first line)
    // and we press "Next", it should go to index 0.
    if (activeIdx === -1 && delta > 0) targetIdx = Math.min(lines.length - 1, delta - 1);

    seekMs(lines[targetIdx].startMs, lines[targetIdx].id);
    setTimeout(centerActiveLine, 50);
}

// Keyboard Shortcuts
window.addEventListener('keydown', e => {
  const isMod = e.ctrlKey || e.metaKey;

  if (e.key === 'Escape') {
    closeAllModals();
    document.querySelectorAll('.dropdown-menu.open').forEach(m => m.classList.remove('open'));
    if (document.activeElement === $('search-input')) {
      $('search-input').blur();
    }
    return;
  }

  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable) return;

  // Do not fire editor shortcuts behind open modals or Full Lyrics Preview
  const lpOv = $('lp-overlay');
  if (lpOv && !lpOv.hidden) return;
  const anyModalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display && m.style.display !== 'none');
  if (anyModalOpen) return;

  // Handle Alt key combinations (e.g. Alt+N / Alt+P for flagged low-confidence words)
  if (e.altKey && !isMod) {
    const key = (e.key || '').toLowerCase();
    if (key === 'n' || e.code === 'KeyN') { e.preventDefault(); jumpFlaggedWord(1); return; }
    if (key === 'p' || e.code === 'KeyP') { e.preventDefault(); jumpFlaggedWord(-1); return; }
  }

  // Multi-select loader: "~" or "`" (Backquote key left of "1", with/without Shift, or AltGr+~ on intl layouts)
  if (!e.repeat && (e.key === '~' || (!isMod && !e.altKey && (e.key === '`' || e.code === 'Backquote')))) {
    e.preventDefault();
    const multiInput = $('input-multi-load');
    if (multiInput) multiInput.click();
    return;
  }

  // 1. Handle specific Mod-key combinations first
  if (isMod) {
    // History
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); return; }
    
    // Volume
    if (e.key === 'ArrowUp') { e.preventDefault(); setVolume(audio.volume + 0.1); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setVolume(audio.volume - 0.1); return; }

    // Nudge Time (Ctrl + [ / ])
    if (e.key === '[' || e.key === '{') { e.preventDefault(); nudgeTime(-500); return; }
    if (e.key === ']' || e.key === '}') { e.preventDefault(); nudgeTime(500); return; }

    // IF NOT HANDLED ABOVE, EXIT AND LET BROWSER HANDLE IT (e.g. Ctrl+1, Ctrl+T, Ctrl+S)
    return;
  }

  // 2. Single-key shortcuts (No Mod/Alt keys pressed)
  if (!e.shiftKey && !e.altKey) {
    // Playback
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.key === 'x' || e.key === 'X') { e.preventDefault(); stopPlay(); }
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); toggleRepeat(); }
    if (e.key === 'l' || e.key === 'L') { e.preventDefault(); toggleRepeatWord(); }
    if (e.key === 'o' || e.key === 'O') { e.preventDefault(); toggleRepeatSong(); }
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); $('btn-fullscreen').click(); }
    if (e.key === 'm' || e.key === 'M') { e.preventDefault(); toggleMute(); }
    if (e.key === '1') { $('btn-load-audio').click(); }
    if (e.key === '2') { $('btn-load-lyrics').click(); }
    if (e.key === 'e' || e.key === 'E') { e.preventDefault(); performExport(lastImportFormat, true); }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); $('search-input').focus(); }
    if (e.key === 'h' || e.key === 'H') { e.preventDefault(); $('tool-find-replace').click(); }
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); $('tool-shift-time').click(); }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); $('btn-hotfix').click(); }
    if ((e.key === 'b' || e.key === 'B') && !e.altKey && !e.repeat) {
        e.preventDefault();
        const qtBtn = $('btn-quick-transcribe');
        if (qtBtn) qtBtn.click();
    }
    if (e.key === 'g' || e.key === 'G') { 
        e.preventDefault(); 
        $('jump-line-input').value = '';
        if (lines.length > 0) {
            $('jl-info').textContent = `RANGE: 1 - ${lines.length}`;
            $('jump-line-input').placeholder = `1-${lines.length}`;
        }
        $('jump-line-modal').style.display = 'flex'; 
        $('jump-line-input').focus(); 
    }
    if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        $('jump-word-input').value = '';
        let tw = 0; lines.forEach(l => tw += (l.words ? l.words.length : 0));
        if (tw > 0) {
            $('jw-info').textContent = `RANGE: 1 - ${tw}`;
            $('jump-word-input').placeholder = `1-${tw}`;
        }
        $('jump-word-modal').style.display = 'flex';
        $('jump-word-input').focus();
    }
    if (e.key === 'd' || e.key === 'D') { e.preventDefault(); toggleViewMode(); }
    if (e.key === 'c' || e.key === 'C') { e.preventDefault(); if (!e.repeat) toggleCheckActiveLine(); }
    if (e.key === 'a' || e.key === 'A') { e.preventDefault(); const ewBtn = $('btn-expand-width'); if (ewBtn) ewBtn.click(); }
    if (e.key === 'k' || e.key === 'K') { e.preventDefault(); $('btn-shortcuts').click(); }
    if (e.key === 'v' || e.key === 'V') { e.preventDefault(); const lpBtn = $('btn-lyrics-preview'); if (lpBtn) lpBtn.click(); }
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); insertBlankLine(lines.length); }
    if (e.key === 'Delete') { e.preventDefault(); $('btn-delete-selected').click(); }

    // Navigation & Seeking
    if (e.key === 'ArrowUp') { e.preventDefault(); jumpLines(-1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); jumpLines(1); }
    if (e.key === 'Home') { e.preventDefault(); jumpLines(-lines.length); }
    if (e.key === 'End') { e.preventDefault(); jumpLines(lines.length); }
    if (e.key === 'PageUp') { e.preventDefault(); jumpLines(-5); }
    if (e.key === 'PageDown') { e.preventDefault(); jumpLines(5); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); seekMs(Math.max(0, currentTime - 2000)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); seekMs(duration > 0 ? Math.min(duration, currentTime + 2000) : currentTime + 2000); }
    
    // Nudge Time (Single key [ / ])
    if (e.key === '[' || e.key === '{') { e.preventDefault(); nudgeTime(-100); }
    if (e.key === ']' || e.key === '}') { e.preventDefault(); nudgeTime(100); }
  }
});

$('btn-nudge-back').onclick = () => {
    const amt = parseInt($('nudge-amount').value) || 100;
    nudgeTime(-amt);
};
$('btn-nudge-forward').onclick = () => {
    const amt = parseInt($('nudge-amount').value) || 100;
    nudgeTime(amt);
};


let nudgeHistTimer = null;
function cancelNudgeHistory() {
    if (nudgeHistTimer) { clearTimeout(nudgeHistTimer); nudgeHistTimer = null; }
}

function nudgeTime(ms) {
    if (!lines.length) return;

    // Check if there are any selected lines
    const selectedIds = new Set();
    document.querySelectorAll('.line-checkbox:checked').forEach(cb => {
        const tr = cb.closest('.timeline-track');
        if (tr) selectedIds.add(Number(cb.dataset.id || tr.id.replace('tc-', '')));
    });

    const targetLines = selectedIds.size > 0
        ? lines.filter(l => selectedIds.has(l.id))
        : lines;

    targetLines.forEach(l => {
        const minStart = l.words && l.words.length ? Math.min(l.startMs, ...l.words.map(w => w.startMs)) : l.startMs;
        const eff = ms < 0 ? Math.max(ms, -Math.max(0, minStart)) : ms;
        l.startMs += eff;
        l.endMs += eff;
        if (l.words) l.words.forEach(w => {
            w.startMs += eff;
            w.endMs += eff;
        });
    });

    linesVersion++;
    renderTimeline();
    // Coalesce rapid consecutive nudges into a single undo step
    cancelNudgeHistory();
    nudgeHistTimer = setTimeout(() => { nudgeHistTimer = null; pushHistory(); }, 550);
}

// Search
function applySearchFilter() {
  const input = $('search-input');
  const q = (input ? input.value : '').toLowerCase().trim();
  $('search-clear').style.display = q ? 'block' : 'none';
  if (q) container.classList.add('searching');
  else container.classList.remove('searching');

  let matches = 0;
  document.querySelectorAll('.timeline-track').forEach(t => { t.style.display=''; });
  if (q) {
    lines.forEach(l => {
      const el = $(`tc-${l.id}`);
      if (el) {
        const text = (l.text || "").toLowerCase();
        const wordMatch = l.words ? l.words.some(w => (w.text || "").toLowerCase().includes(q)) : false;
        if (!text.includes(q) && !wordMatch) el.style.display='none';
        else matches++;
      }
    });
  }
  const countEl = $('search-count');
  if (countEl) {
    countEl.style.display = q ? 'block' : 'none';
    countEl.textContent = q ? `${matches}/${lines.length}` : '';
    countEl.style.color = matches === 0 && q ? '#ff4d4f' : 'var(--accent-text)';
  }
}

$('search-input').oninput = applySearchFilter;

$('search-clear').onclick = () => {
    $('search-input').value = '';
    applySearchFilter();
    $('search-input').focus();
};

// Fullscreen
$('btn-fullscreen').onclick = () => {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
        $('btn-fullscreen').innerHTML = '<i class="fas fa-compress"></i>';
    } else {
        document.exitFullscreen();
        $('btn-fullscreen').innerHTML = '<i class="fas fa-expand"></i>';
    }
};

// Shortcuts Modal
$('btn-shortcuts').onclick = () => $('shortcuts-modal').style.display = 'flex';
$('shortcuts-close').onclick = () => $('shortcuts-modal').style.display = 'none';
$('shortcuts-close-top').onclick = () => $('shortcuts-modal').style.display = 'none';

$('btn-remove-audio').onclick = (e) => {
    e.stopPropagation();
    if (confirm("Remove current audio source?")) {
        clearAudioSource({ resetDuration: true });
        audioFilename = "";
        audioFullname = "";
        // Keep lastAudioFile in memory and DB so the reload button works
        originalFilename = lyricsFilename || "lyrics";
        $('input-audio').value = "";
        updateFileUI();
        pushHistory();
        renderTimeline();
        updateDisplay();
    }
};

$('audio-reload-display').onclick = () => {
    if (lastAudioFile) handleAudioFile(lastAudioFile);
    else $('input-audio').click();
};
$('lyrics-reload-display').onclick = () => {
    if (lastLyricsFile) handleLyricsFile(lastLyricsFile);
    else $('input-lyrics').click();
};

$('btn-remove-lyrics').onclick = (e) => {
    e.stopPropagation();
    if (confirm("Clear all lyrics and reset editor?")) {
        lines = [];
        lyricsFilename = "";
        lyricsFullname = "";
        // Keep lastLyricsFile in memory and DB so the reload button works
        originalFilename = audioFilename || "lyrics";
        if (!audio.src) duration = 0;
        $('input-lyrics').value = "";
        updateFileUI();
        pushHistory();
        renderTimeline();
        updateDisplay();
    }
};

$('btn-add-line-header').onclick = () => {
    insertBlankLine(lines.length);
};

$('btn-clear-all-header').onclick = () => {
    if(confirm("Are you sure you want to clear all lines?")) {
        lines = [];
        pushHistory();
        renderTimeline();
    }
};

$('btn-reset-session-header').onclick = () => {
    if(confirm("Clear saved session and reset editor? This will refresh the page.")) {
        localStorage.removeItem('lyricseditor_session');
        localStorage.removeItem('lyricseditor_history');
        localStorage.removeItem('lyricseditor_metadata');
        clearDB()
            .then(() => location.reload())
            .catch(() => { showToast('Cleared local session, but failed to clear IndexedDB storage.', 'warning', 4000); location.reload(); });
    }
};

$('btn-delete-selected').onclick = () => {
    const checks = document.querySelectorAll('.line-checkbox:checked');
    if (!checks.length) return;
    if (confirm(`Are you sure you want to delete ${checks.length} selected lines?`)) {
        const selectedIds = Array.from(checks).map(c => Number(c.dataset.id));
        lines = lines.filter(l => !selectedIds.includes(l.id));
        pushHistory();
        renderTimeline();
    }
};

// Jump to Line
$('jl-cancel').onclick = () => $('jump-line-modal').style.display = 'none';
$('jl-dec').onclick = () => {
    const input = $('jump-line-input');
    const val = parseInt(input.value) || 1;
    if (val > 1) input.value = val - 1;
};
$('jl-inc').onclick = () => {
    const input = $('jump-line-input');
    const val = parseInt(input.value) || 0;
    if (val < lines.length) input.value = val + 1;
};
$('jl-apply').onclick = () => {
    const val = parseInt($('jump-line-input').value);
    if (!isNaN(val) && val > 0 && val <= lines.length) {
        seekMs(lines[val - 1].startMs, lines[val - 1].id);
        setTimeout(centerActiveLine, 50);
        $('jump-line-modal').style.display = 'none';
        $('jump-line-input').value = '';
    } else if ($('jump-line-input').value === '') {
        $('jump-line-modal').style.display = 'none';
    } else {
        showToast(`Invalid line number — enter 1 to ${lines.length}.`, 'warning');
    }
};
$('jump-line-input').onkeydown = (e) => {
    if (e.key === 'Enter') $('jl-apply').click();
};

// Click on any modal backdrop closes it (consistent across all modals)
document.addEventListener('mousedown', (e) => {
    if (e.target.classList && e.target.classList.contains('modal-overlay')) {
        const id = e.target.id;
        e.target.style.display = 'none';
        if (id === 'find-replace-modal' && typeof clearFindHighlights === 'function') clearFindHighlights();
        if (id === 'edit-text-modal') {
            editingLine = null;
            if (editSyncInterval) { clearInterval(editSyncInterval); editSyncInterval = null; }
        }
        if (id === 'line-attr-modal' && typeof attrEditingLine !== 'undefined') attrEditingLine = null;
    }
});

// Jump to Word
$('jw-cancel').onclick = () => $('jump-word-modal').style.display = 'none';
$('jw-dec').onclick = () => {
    const input = $('jump-word-input');
    const val = parseInt(input.value) || 1;
    if (val > 1) input.value = val - 1;
};
$('jw-inc').onclick = () => {
    const input = $('jump-word-input');
    const val = parseInt(input.value) || 0;
    let tw = 0; lines.forEach(l => tw += (l.words ? l.words.length : 0));
    if (val < tw) input.value = val + 1;
};
$('jw-apply').onclick = () => {
    const val = parseInt($('jump-word-input').value);
    if (!isNaN(val) && val > 0) {
        let count = 0;
        let found = false;
        for (const line of lines) {
            const wordCount = line.words ? line.words.length : 0;
            if (count + wordCount >= val) {
                const wordIdx = val - count - 1;
                const word = line.words[wordIdx];
                if (word) {
                    seekMs(word.startMs, line.id, word);
                    setTimeout(() => {
                        const we = $(`w-${word.id}`);
                        centerActiveLine(we);
                    }, 50);
                    $('jump-word-modal').style.display = 'none';
                    $('jump-word-input').value = '';
                    found = true;
                }
                break;
            }
            count += wordCount;
        }
        if (!found) showToast("Word index out of range", 'warning');
    } else if ($('jump-word-input').value === '') {
        $('jump-word-modal').style.display = 'none';
    }
};
$('jump-word-input').onkeydown = (e) => {
    if (e.key === 'Enter') $('jw-apply').click();
};

// Handle Esc key or other fullscreen exits
document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === $('lp-stage')) return;
    if (!document.fullscreenElement) {
        $('btn-fullscreen').innerHTML = '<i class="fas fa-expand"></i>';
    } else {
        $('btn-fullscreen').innerHTML = '<i class="fas fa-compress"></i>';
    }
});

// Drag & Drop
let dragDepth = 0;
function setDropOverlay(on) {
    document.body.classList.toggle('show-drop-overlay', on);
    if (!lines.length) container.classList.toggle('drag-over', on);
}
document.addEventListener('dragenter', e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        dragDepth++;
        setDropOverlay(true);
    }
});
document.addEventListener('dragover', e => {
    e.preventDefault();
});
document.addEventListener('dragleave', e => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDropOverlay(false);
});
function handleMultiFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    let audioToLoad = null, audioCount = 0;
    let lyricsToLoad = null, lyricsCount = 0;

    const audioExts = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'webm', 'mp4', 'aif', 'aiff'];
    const lyricsExts = ['lrc', 'srt', 'vtt', 'ass', 'ssa', 'txt', 'json', 'xml', 'ttml', 'lyricsfile', 'yaml', 'yml', 'srv1', 'srv2', 'srv3', 'applejson'];

    for (const f of files) {
        const ext = f.name.split('.').pop().toLowerCase();
        if (f.type.startsWith('audio/') || f.type.startsWith('video/') || audioExts.includes(ext)) {
            audioCount++; audioToLoad = f;
        } else if (lyricsExts.includes(ext)) {
            lyricsCount++; lyricsToLoad = f;
        }
    }

    if (audioCount > 1 || lyricsCount > 1) {
        showToast("Too many files — select/drop only 1 audio and/or 1 lyrics file at a time.", 'warning');
        return;
    }

    if (audioToLoad) {
        if (audioFullname && !confirm(`An audio file (${audioFullname}) is already loaded. Replace it?`)) {
            // User cancelled
        } else {
            handleAudioFile(audioToLoad);
        }
    }

    if (lyricsToLoad) {
        if (lyricsFullname && !confirm(`A lyrics file (${lyricsFullname}) is already loaded. Replace it?`)) {
            // User cancelled
        } else {
            handleLyricsFile(lyricsToLoad);
        }
    }
}

if ($('input-multi-load')) {
    $('input-multi-load').onchange = e => {
        handleMultiFiles(e.target.files);
        e.target.value = '';
    };
}

document.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    setDropOverlay(false);
    handleMultiFiles(e.dataTransfer.files);
});

// Init
(async function init() {
    loadSession(); // Load text/metadata (very fast)
    if (history.length === 1 && (history[0].metadata === null || history[0].metadata === undefined) && window.appMetadata) {
        history[0].metadata = cloneAppMetadata();
    }
    updateFileUI();
    renderTimeline();
    updateDisplay();
    
    // Sync initial waveform button state
    const wfBtn = $('btn-toggle-waveform');
    if (wfBtn) wfBtn.style.color = isWaveformEnabled ? 'var(--accent-text)' : 'var(--text-muted)';

    // Load file references from DB to keep the Reload button functional
    getFileFromDB('lastLyrics').then(file => {
        if (file) {
            lastLyricsFile = file;
            updateFileUI();
        }
    }).catch(e => console.warn('Failed to restore lastLyrics handle', e));

    const initAudioSeq = audioLoadSeq;
    (async () => {
        try {
            let restoreFile = null;
            if (audioFullname && audioKey) {
                restoreFile = await getFileFromDB(HISTORY_AUDIO_PREFIX + audioKey);
            }
            const lastFile = await getFileFromDB('lastAudio');
            if (lastFile) lastAudioFile = lastFile;
            if (!restoreFile && audioFullname && lastFile) {
                const lastKey = getAudioKeyForFile(lastFile);
                if ((!audioKey && lastFile.name === audioFullname) || (audioKey && lastKey === audioKey)) {
                    restoreFile = lastFile;
                }
            }
            if (audioLoadSeq !== initAudioSeq) return;
            if (audioFullname && restoreFile) {
                setTimeout(() => {
                    if (audioLoadSeq !== initAudioSeq) return;
                    handleAudioFile(restoreFile, true, false);
                }, 100);
            } else {
                updateFileUI();
            }
        } catch(e) {
            console.warn('Audio restore failed during init', e);
        }
    })();
})();

function normalizeLines(tgts) {
    if (!tgts) return;
    tgts.forEach(l => {
        if (l.words && l.words.length > 0) {
            const hasRealText = l.words.some(w => {
                const t = (w.text || "").trim();
                return t !== "" && t !== "\\" && t !== "\"";
            });
            if (!hasRealText) {
                l.words = null;
                l.text = "";
            }
        }
    });
}

function resolveTimingOverlaps(newLines) {
  if (!newLines || newLines.length === 0) return;

  function resolveWordsInChannel(channelWords) {
    if (!channelWords || channelWords.length <= 1) return channelWords;
    channelWords.sort((a, b) => a.startMs - b.startMs);
    for (let k = 0; k < channelWords.length - 1; k++) {
      const curr = channelWords[k];
      const next = channelWords[k+1];
      if (curr.endMs > next.startMs) {
        const mid = Math.round((curr.startMs + next.endMs) / 2);
        if (mid > curr.startMs && mid < next.endMs) {
          curr.endMs = mid;
          next.startMs = mid;
        } else {
          curr.endMs = Math.max(curr.startMs, next.startMs);
        }
      }
      // Only expand up to next.startMs so min-duration clamping never re-creates an overlap
      if (curr.endMs - curr.startMs < 50) {
        curr.endMs = Math.max(curr.endMs, Math.min(curr.startMs + 50, next.startMs));
      }
    }
    const lastW = channelWords[channelWords.length - 1];
    if (lastW && lastW.endMs - lastW.startMs < 50) {
      lastW.endMs = lastW.startMs + 50;
    }
    return channelWords;
  }

  // 1. Resolve word-level overlaps within each line
  newLines.forEach(l => {
    if (l.words && l.words.length > 0) {
      const isLineBg = !!(l.isBackground || l.role === 'x-bg');
      const mainWords = l.words.filter(w => !w.isBackground && w.role !== 'x-bg');
      const bgWords = l.words.filter(w => w.isBackground || w.role === 'x-bg');

      const resolvedMain = resolveWordsInChannel(mainWords);
      const resolvedBg = resolveWordsInChannel(bgWords);

      if (resolvedMain.length === 0) {
        l.words = resolvedBg;
      } else if (resolvedBg.length === 0) {
        l.words = resolvedMain;
      } else {
        const { startBg, endBg } = partitionBgWords(resolvedBg, resolvedMain);
        l.words = [...startBg, ...resolvedMain, ...endBg];
      }

      const allStarts = l.words.map(w => w.startMs);
      const allEnds = l.words.map(w => w.endMs);
      if (allStarts.length) l.startMs = Math.min(...allStarts);
      if (allEnds.length) l.endMs = Math.max(...allEnds);
    }
  });

  // 2. Resolve line-level overlaps chronologically
  for (let i = 0; i < newLines.length - 1; i++) {
      const currLine = newLines[i];
      const nextLine = newLines[i+1];
      
      if (currLine.endMs > nextLine.startMs) {
          if (currLine.words && currLine.words.length > 0 && nextLine.words && nextLine.words.length > 0) {
              const lastWordEnd = currLine.words[currLine.words.length - 1].endMs;
              const firstWordStart = nextLine.words[0].startMs;
              
              if (lastWordEnd > firstWordStart) {
                  const midWord = Math.round((lastWordEnd + firstWordStart) / 2);
                  currLine.words[currLine.words.length - 1].endMs = midWord;
                  nextLine.words[0].startMs = midWord;
                  
                  // Cascade adjustments backwards inside current line
                  for (let k = currLine.words.length - 1; k > 0; k--) {
                      if (currLine.words[k].startMs < currLine.words[k-1].endMs) {
                          currLine.words[k-1].endMs = currLine.words[k].startMs;
                      }
                  }
                  // Cascade adjustments forwards inside next line
                  for (let k = 0; k < nextLine.words.length - 1; k++) {
                      if (nextLine.words[k].endMs > nextLine.words[k+1].startMs) {
                          nextLine.words[k+1].startMs = nextLine.words[k].endMs;
                      }
                  }
                  
                  currLine.endMs = midWord;
                  nextLine.startMs = midWord;
              } else {
                  currLine.endMs = lastWordEnd;
                  nextLine.startMs = firstWordStart;
              }
          } else {
              currLine.endMs = nextLine.startMs;
          }
      }
      if (currLine.endMs - currLine.startMs < 100) {
          currLine.endMs = currLine.startMs + 100;
      }
  }
}

async function decodeAudioForWaveform(arrayBuffer, seq = audioLoadSeq) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    try {
        // We use a copy of the buffer because decodeAudioData detaches the original buffer
        const bufferCopy = arrayBuffer.slice(0);
        const decoded = await ctx.decodeAudioData(bufferCopy);
        if (seq !== audioLoadSeq) return;
        audioBuffer = decoded;
        if ((!Number.isFinite(duration) || duration <= 0) && Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
            duration = audioBuffer.duration * 1000;
            updateDisplay();
        }
        waveformCache.clear();
        renderTimeline();
    } catch (e) {
        if (seq === audioLoadSeq) console.error("Waveform decoding failed", e);
    } finally {
        ctx.close();
    }
}

function drawWaveformForLine(container, line) {
    if (!audioBuffer || !isWaveformEnabled) {
        container.style.backgroundImage = 'none';
        return false;
    }
    
    const width = Math.min(4096, container.clientWidth);
    const height = container.clientHeight;
    
    if (width <= 0 || height <= 0) return false;
    
    // Check cache to avoid re-rendering same segments
    const cacheKey = `${line.id}-${line.startMs}-${line.endMs}-${width}-${height}`;
    if (waveformCache.has(cacheKey)) {
        container.style.backgroundImage = `url(${waveformCache.get(cacheKey)})`;
        container.style.backgroundSize = '100% 100%';
        container.style.backgroundRepeat = 'no-repeat';
        container.style.backgroundPosition = '0 0';
        return true;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    
    const ctx = canvas.getContext('2d');
    const data = audioBuffer.getChannelData(0);
    const startIdx = Math.max(0, Math.floor((line.startMs / 1000) * audioBuffer.sampleRate));
    const endIdx = Math.min(data.length, Math.floor((line.endMs / 1000) * audioBuffer.sampleRate));
    const sampleDuration = endIdx - startIdx;
    
    if (sampleDuration <= 0) {
        container.style.backgroundImage = 'none';
        return false;
    }
    
    const amp = height / 2;
    
    // Find local max for normalization within this line
    let localMax = 0.01;
    for (let i = 0; i < width; i++) {
        const idx = startIdx + Math.floor(i * (sampleDuration / width));
        if (idx >= data.length) break;
        const v = Math.abs(data[idx]);
        if (v > localMax) localMax = v;
    }

    // Modern Waveform Style
    ctx.fillStyle = 'rgba(255, 107, 0, 0.45)';
    
    const step = sampleDuration / width;
    for (let i = 0; i < width; i += 2) {
        let min = 1.0, max = -1.0;
        const bucketStart = startIdx + Math.floor(i * step);
        const bucketEnd = startIdx + Math.floor((i + 2) * step);
        
        for (let j = bucketStart; j < bucketEnd; j++) {
            if (j >= data.length) break;
            const datum = data[j];
            if (datum < min) min = datum;
            if (datum > max) max = datum;
        }
        
        const peak = Math.max(Math.abs(min), Math.abs(max));
        const normPeak = peak / localMax;
        const h = Math.max(2, normPeak * height);
        const y = (height - h) / 2;
        ctx.fillRect(i, y, 2, h);
    }
    
    // Add a subtle center line
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(0, amp, width, 1);
    
    const dataUrl = canvas.toDataURL();
    if (waveformCache.size >= 250) {
        const oldestKey = waveformCache.keys().next().value;
        waveformCache.delete(oldestKey);
    }
    waveformCache.set(cacheKey, dataUrl);
    container.style.backgroundImage = `url(${dataUrl})`;
    container.style.backgroundSize = '100% 100%';
    container.style.backgroundRepeat = 'no-repeat';
    container.style.backgroundPosition = '0 0';
    return true;
}

// Global getters for Metadata Editor access
function getActiveAudioFile() {
    if (!audioFullname || !lastAudioFile) return null;
    if (audioKey && getAudioKeyForFile(lastAudioFile) !== audioKey) return null;
    return lastAudioFile;
}
function getActiveLyricsFile() {
    if (!lyricsFullname || !lastLyricsFile) return null;
    if (lastLyricsFile.name !== lyricsFullname) return null;
    return lastLyricsFile;
}
window.getLastAudioFile = () => getActiveAudioFile();
window.getLastLyricsFile = () => getActiveLyricsFile();

// Live state bridge for the Full Lyrics Preview (lyrics-preview.js) — read-only snapshot, no copies of the lyrics
window.getLyricsPreviewContext = () => ({ lines, linesVersion, currentTime, duration, isPlaying, audio, audioBuffer, audioFilename, lyricsFilename, lastAudioFile: getActiveAudioFile() });

// Line Attributes Modal Controller
let attrEditingLine = null;
const STANDARD_SONG_PARTS = ['Verse', 'Chorus', 'Bridge', 'Intro', 'Outro', 'Pre-Chorus', 'Hook', 'Solo'];

function populateAgentSelect(selectEl, extraAgentIds = [], emptyLabel = 'None') {
  selectEl.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = emptyLabel;
  selectEl.appendChild(noneOpt);

  const seen = new Set();
  const metaAgents = (window.appMetadata && window.appMetadata.agents) ? window.appMetadata.agents : [];
  metaAgents.forEach(a => {
    if (!a || !a.id || seen.has(a.id)) return;
    seen.add(a.id);
    const opt = document.createElement('option');
    opt.value = a.id;
    opt.textContent = `${a.id} (${a.name || 'Vocalist'})`;
    selectEl.appendChild(opt);
  });

  extraAgentIds.forEach(id => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    selectEl.appendChild(opt);
  });
}

function setSongPartInputs(selectEl, customWrapper, customInput, partVal) {
  const val = partVal || '';
  if (val === '') {
    selectEl.value = '';
    customWrapper.style.display = 'none';
    customInput.value = '';
  } else if (STANDARD_SONG_PARTS.includes(val)) {
    selectEl.value = val;
    customWrapper.style.display = 'none';
    customInput.value = '';
  } else {
    selectEl.value = 'custom';
    customInput.value = val;
    customWrapper.style.display = 'flex';
  }
}

function openLineAttrModal(line) {
  attrEditingLine = line;
  setSongPartInputs($('line-attr-song-part'), $('line-attr-custom-part-wrapper'), $('line-attr-custom-part'), line.songPart || '');
  
  const selectAgent = $('line-attr-agent');
  populateAgentSelect(selectAgent, line.agent ? [line.agent] : [], 'None');
  selectAgent.value = line.agent || '';
  
  $('line-attr-bg').checked = !!(line.isBackground || line.role === 'x-bg');
  if ($('line-attr-apply-subsequent')) $('line-attr-apply-subsequent').checked = false;
  
  $('line-attr-modal').style.display = 'flex';
}

$('line-attr-song-part').onchange = (e) => {
  $('line-attr-custom-part-wrapper').style.display = e.target.value === 'custom' ? 'flex' : 'none';
};

$('line-attr-cancel').onclick = () => {
  $('line-attr-modal').style.display = 'none';
};
$('line-attr-close-top').onclick = () => {
  $('line-attr-modal').style.display = 'none';
};
$('line-attr-modal').onclick = (e) => {
  if (e.target.id === 'line-attr-modal') $('line-attr-modal').style.display = 'none';
};

$('line-attr-save').onclick = () => {
  if (!attrEditingLine) return;
  
  const partSelect = $('line-attr-song-part').value;
  const partValue = partSelect === 'custom' ? $('line-attr-custom-part').value.trim() : partSelect;
  attrEditingLine.songPart = partValue;
  
  if ($('line-attr-apply-subsequent') && $('line-attr-apply-subsequent').checked) {
    const idx = lines.findIndex(l => l.id === attrEditingLine.id);
    if (idx !== -1) {
      for (let j = idx + 1; j < lines.length; j++) {
        // Stop if we hit a line with a different, non-empty song part
        if (lines[j].songPart && lines[j].songPart !== partValue) {
          break;
        }
        lines[j].songPart = partValue;
      }
    }
  }
  
  attrEditingLine.agent = $('line-attr-agent').value || null;
  if (attrEditingLine.words) {
    attrEditingLine.words.forEach(w => {
      w.agent = attrEditingLine.agent;
    });
  }

  const isBg = $('line-attr-bg').checked;
  setLineBackgroundState(attrEditingLine, isBg);
  
  $('line-attr-modal').style.display = 'none';
  pushHistory();
  renderTimeline();
};

// ── Individual Line Attribute Tools (Selected Lines) ──
function getSelectedLinesForAttr() {
  const checkedIds = Array.from(document.querySelectorAll('.line-checkbox:checked')).map(c => Number(c.dataset.id));
  if (!checkedIds.length) {
    showToast('Please select at least one line first.', 'warning');
    return null;
  }
  const selectedSet = new Set(checkedIds);
  return lines.filter(l => selectedSet.has(l.id));
}

function formatLineCountText(count) {
  return `${count} selected line${count === 1 ? '' : 's'}`;
}

// 1. Set Song Part (Selected Lines)
if ($('tool-set-song-part')) {
  $('tool-set-song-part').onclick = () => {
    $('tools-menu').classList.remove('open');
    const selected = getSelectedLinesForAttr();
    if (!selected) return;

    $('set-song-part-info').textContent = `Applying to ${formatLineCountText(selected.length)}.`;
    const firstPart = selected[0].songPart || '';
    const allSame = selected.every(l => (l.songPart || '') === firstPart);
    setSongPartInputs($('bulk-song-part'), $('bulk-custom-part-wrapper'), $('bulk-custom-part'), allSame ? firstPart : '');
    if ($('bulk-part-apply-subsequent')) $('bulk-part-apply-subsequent').checked = false;

    $('set-song-part-modal').style.display = 'flex';
    $('bulk-song-part').focus();
  };
}
if ($('bulk-song-part')) {
  $('bulk-song-part').onchange = (e) => {
    const showCustom = e.target.value === 'custom';
    $('bulk-custom-part-wrapper').style.display = showCustom ? 'flex' : 'none';
    if (showCustom) $('bulk-custom-part').focus();
  };
}
if ($('bulk-custom-part')) {
  $('bulk-custom-part').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('set-song-part-save').click();
    }
  };
}
['set-song-part-cancel', 'set-song-part-close-top'].forEach(id => {
  if ($(id)) $(id).onclick = () => { $('set-song-part-modal').style.display = 'none'; };
});
if ($('set-song-part-save')) {
  $('set-song-part-save').onclick = () => {
    const selected = getSelectedLinesForAttr();
    if (!selected) { $('set-song-part-modal').style.display = 'none'; return; }

    const partSelect = $('bulk-song-part').value;
    const partValue = partSelect === 'custom' ? $('bulk-custom-part').value.trim() : partSelect;
    selected.forEach(l => { l.songPart = partValue; });

    if ($('bulk-part-apply-subsequent') && $('bulk-part-apply-subsequent').checked) {
      const lastLine = selected[selected.length - 1];
      const idx = lines.findIndex(l => l.id === lastLine.id);
      if (idx !== -1) {
        for (let j = idx + 1; j < lines.length; j++) {
          if (lines[j].songPart && lines[j].songPart !== partValue) break;
          lines[j].songPart = partValue;
        }
      }
    }

    $('set-song-part-modal').style.display = 'none';
    pushHistory();
    renderTimeline();
    showToast(
      partValue
        ? `Set Song Part to "${partValue}" on ${formatLineCountText(selected.length)}.`
        : `Cleared Song Part on ${formatLineCountText(selected.length)}.`,
      'success'
    );
  };
}

// 2. Set Vocal Agent (Selected Lines)
if ($('tool-set-vocal-agent')) {
  $('tool-set-vocal-agent').onclick = () => {
    $('tools-menu').classList.remove('open');
    const selected = getSelectedLinesForAttr();
    if (!selected) return;

    $('set-agent-info').textContent = `Applying to ${formatLineCountText(selected.length)}.`;
    populateAgentSelect($('bulk-agent'), selected.map(l => l.agent), 'None (Clear)');
    const firstAgent = selected[0].agent || '';
    const allSame = selected.every(l => (l.agent || '') === firstAgent);
    $('bulk-agent').value = allSame ? firstAgent : '';

    $('set-agent-modal').style.display = 'flex';
    $('bulk-agent').focus();
  };
}
['set-agent-cancel', 'set-agent-close-top'].forEach(id => {
  if ($(id)) $(id).onclick = () => { $('set-agent-modal').style.display = 'none'; };
});
if ($('set-agent-save')) {
  $('set-agent-save').onclick = () => {
    const selected = getSelectedLinesForAttr();
    if (!selected) { $('set-agent-modal').style.display = 'none'; return; }

    const agentValue = $('bulk-agent').value || null;
    selected.forEach(l => {
      l.agent = agentValue;
      if (l.words) {
        l.words.forEach(w => { w.agent = agentValue; });
      }
    });

    $('set-agent-modal').style.display = 'none';
    pushHistory();
    renderTimeline();
    showToast(
      agentValue
        ? `Set Vocal Agent to "${agentValue}" on ${formatLineCountText(selected.length)}.`
        : `Cleared Vocal Agent on ${formatLineCountText(selected.length)}.`,
      'success'
    );
  };
}

// 3. Set Background Voice (Selected Lines)
function applyBulkBgVoice(mode) {
  const selected = getSelectedLinesForAttr();
  if (!selected) { $('set-bg-voice-modal').style.display = 'none'; return; }

  selected.forEach(l => {
    const isBg = mode === 'toggle' ? !isLinePureBackground(l) : (mode === 'bg');
    setLineBackgroundState(l, isBg);
  });

  $('set-bg-voice-modal').style.display = 'none';
  pushHistory();
  renderTimeline();
  const msg = mode === 'bg'
    ? `Set ${formatLineCountText(selected.length)} as Background Vocal.`
    : mode === 'main'
      ? `Set ${formatLineCountText(selected.length)} as Main Vocal.`
      : `Toggled Background Voice on ${formatLineCountText(selected.length)}.`;
  showToast(msg, 'success');
}

if ($('tool-set-bg-voice')) {
  $('tool-set-bg-voice').onclick = () => {
    $('tools-menu').classList.remove('open');
    const selected = getSelectedLinesForAttr();
    if (!selected) return;

    $('set-bg-voice-info').textContent = `Applying to ${formatLineCountText(selected.length)}.`;
    $('set-bg-voice-modal').style.display = 'flex';
  };
}
['set-bg-voice-cancel', 'set-bg-voice-close-top'].forEach(id => {
  if ($(id)) $(id).onclick = () => { $('set-bg-voice-modal').style.display = 'none'; };
});
if ($('bulk-bg-set')) $('bulk-bg-set').onclick = () => applyBulkBgVoice('bg');
if ($('bulk-bg-clear')) $('bulk-bg-clear').onclick = () => applyBulkBgVoice('main');
if ($('bulk-bg-toggle')) $('bulk-bg-toggle').onclick = () => applyBulkBgVoice('toggle');

// ── Quick Split Line & Insert Blank Word (Hover Bubbles Between Word Blocks) ──
(function initQuickSplitLine() {
  const MIN_BLANK_MS = 20;

  const guide = document.createElement('div');
  guide.className = 'quick-split-guide';
  guide.setAttribute('aria-hidden', 'true');

  const actions = document.createElement('div');
  actions.className = 'quick-split-actions';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'quick-split-btn';
  btn.setAttribute('aria-label', 'Split line here');
  btn.innerHTML = '<i class="fas fa-scissors"></i>';

  const blankBtn = document.createElement('button');
  blankBtn.type = 'button';
  blankBtn.className = 'quick-split-btn quick-blank-btn';
  blankBtn.setAttribute('aria-label', 'Add blank word here');
  blankBtn.innerHTML = '<i class="fas fa-ghost"></i>';

  actions.appendChild(btn);
  actions.appendChild(blankBtn);

  document.body.appendChild(guide);
  document.body.appendChild(actions);

  let activePlan = null; // { lineId, leftWordId, rightWordId, splitMs, splitIdx, isMixed, canInsertBlank, blankUnavailableReason, gapMs }
  let activeHitRect = null; // { left, right, top, bottom } for seamless upward hover toward bubbles
  let isHoveringActions = false;

  function hideQuickSplit() {
    activePlan = null;
    activeHitRect = null;
    isHoveringActions = false;
    guide.classList.remove('visible', 'armed', 'armed-blank');
    actions.classList.remove('visible');
  }

  function showQuickSplit(plan, x, tcRect, containerRect, leftLabel, rightLabel) {
    activePlan = plan;
    const isCompact = !!(document.querySelector('.editor-container.compact-mode'));
    const btnSize = isCompact ? 20 : 22;
    const gap = 4;
    const halfActionsW = btnSize + gap / 2;
    actions.classList.toggle('compact', isCompact);
    btn.classList.toggle('compact', isCompact);
    blankBtn.classList.toggle('compact', isCompact);

    // Position the bubble group cleanly above the word-block boundary;
    // clamp inside the timeline viewport if the top track is flush with the header.
    let btnTop = tcRect.top - btnSize - 3;
    if (btnTop < containerRect.top + 2) {
      btnTop = Math.max(containerRect.top + 2, tcRect.top + 2);
    }

    const clampedX = Math.max(containerRect.left + halfActionsW, Math.min(containerRect.right - halfActionsW, x));
    activeHitRect = {
      left: Math.min(clampedX - halfActionsW, x) - 10,
      right: Math.max(clampedX + halfActionsW, x) + 10,
      top: btnTop - 4,
      bottom: tcRect.bottom
    };

    guide.style.left = `${x}px`;
    guide.style.top = `${tcRect.top}px`;
    guide.style.height = `${tcRect.height}px`;
    guide.classList.add('visible');

    actions.style.left = `${clampedX}px`;
    actions.style.top = `${btnTop}px`;
    const shortL = (leftLabel || '...').trim().slice(0, 18) || 'blank';
    const shortR = (rightLabel || '...').trim().slice(0, 18) || 'blank';
    btn.title = `Split line: "${shortL}" | "${shortR}"`;
    btn.setAttribute('aria-label', `Split line between ${shortL} and ${shortR}`);

    if (!plan.canInsertBlank) {
      blankBtn.classList.add('unavailable');
      blankBtn.setAttribute('aria-disabled', 'true');
      const reason = plan.blankUnavailableReason || 'Not enough space between these blocks to add a blank word.';
      blankBtn.title = reason;
      blankBtn.setAttribute('aria-label', reason);
    } else {
      blankBtn.classList.remove('unavailable');
      blankBtn.removeAttribute('aria-disabled');
      const gapInfo = plan.gapMs >= MIN_BLANK_MS ? ` (fill ${plan.gapMs}ms gap)` : '';
      blankBtn.title = `Add blank word${gapInfo}: "${shortL}" | "${shortR}"`;
      blankBtn.setAttribute('aria-label', `Add blank word${gapInfo} between ${shortL} and ${shortR}`);
    }

    actions.classList.add('visible');
  }

  function isUiBlocked() {
    if (document.querySelector('.timeline-track.is-dragging, .word-block.dragging')) return true;
    const modals = document.querySelectorAll('.modal-overlay');
    for (let i = 0; i < modals.length; i++) {
      if (modals[i].style.display && modals[i].style.display !== 'none') return true;
    }
    if (document.querySelector('.dropdown-menu.open')) return true;
    return false;
  }

  function sortWordsChrono(words) {
    return words
      .map((w, idx) => ({ w, idx }))
      .sort((a, b) => (a.w.startMs - b.w.startMs) || (a.w.endMs - b.w.endMs) || (a.idx - b.idx))
      .map(x => x.w);
  }

  function getSplitCandidates(line) {
    if (!line || !line.words || line.words.length < 2) return null;
    const realWords = line.words.filter(w => !w.isPl);
    if (realWords.length < 2) return null;

    const mainWords = sortWordsChrono(realWords.filter(w => !w.isBackground && w.role !== 'x-bg'));
    const bgWords = sortWordsChrono(realWords.filter(w => w.isBackground || w.role === 'x-bg'));

    // Check if main & bg actually overlap in time
    let hasChannelOverlap = false;
    if (mainWords.length > 0 && bgWords.length > 0) {
      for (let i = 0; i < mainWords.length && !hasChannelOverlap; i++) {
        for (let j = 0; j < bgWords.length; j++) {
          if (mainWords[i].startMs < bgWords[j].endMs - 1 && bgWords[j].startMs < mainWords[i].endMs - 1) {
            hasChannelOverlap = true;
            break;
          }
        }
      }
    }

    if (hasChannelOverlap) {
      // Split along main word boundaries if there are at least 2 main words; otherwise bg words.
      const seq = mainWords.length >= 2 ? mainWords : bgWords;
      return { seq, isMixed: true };
    }
    return { seq: sortWordsChrono(realWords), isMixed: false };
  }

  function msToTrackX(innerLeft, innerWidth, line, ms) {
    const ld = Math.max(1, line.endMs - line.startMs);
    const pct = Math.max(0, Math.min(1, (ms - line.startMs) / ld));
    return innerLeft + pct * innerWidth;
  }

  function getInsertBlankInfo(leftW, rightW) {
    const leftStart = Number(leftW.startMs);
    const leftEnd = Number(leftW.endMs);
    const rightStart = Number(rightW.startMs);
    const rightEnd = Number(rightW.endMs);
    if (![leftStart, leftEnd, rightStart, rightEnd].every(Number.isFinite)) {
      return { canInsertBlank: false, gapMs: 0, reason: 'Cannot add blank word: adjacent blocks have invalid timestamps.' };
    }
    const rawGap = rightStart - leftEnd;
    if (rawGap < -1) {
      return { canInsertBlank: false, gapMs: 0, reason: 'Cannot add blank word: adjacent blocks overlap.' };
    }
    if (rawGap >= MIN_BLANK_MS) {
      return { canInsertBlank: true, gapMs: Math.round(rawGap), reason: '' };
    }
    const leftAvail = Math.max(0, (leftEnd - leftStart) - MIN_BLANK_MS);
    const rightAvail = Math.max(0, (rightEnd - rightStart) - MIN_BLANK_MS);
    if (rawGap + leftAvail + rightAvail < MIN_BLANK_MS) {
      return { canInsertBlank: false, gapMs: Math.max(0, Math.round(rawGap)), reason: 'Not enough space between these blocks to add a blank word.' };
    }
    return { canInsertBlank: true, gapMs: Math.max(0, Math.round(rawGap)), reason: '' };
  }

  function findBestBoundary(tc, line, clientX) {
    const data = getSplitCandidates(line);
    if (!data || data.seq.length < 2) return null;

    const { seq, isMixed } = data;
    const tcRect = tc.getBoundingClientRect();
    const innerLeft = tcRect.left + (tc.clientLeft || 0);
    const innerWidth = tc.clientWidth || tcRect.width;
    let best = null;

    const trackRef = trackEls[line.id];
    for (let i = 0; i < seq.length - 1; i++) {
      const leftW = seq[i];
      const rightW = seq[i + 1];
      const leftEl = (trackRef && trackRef.wordEls && trackRef.wordEls[leftW.id]) || document.getElementById(`w-${leftW.id}`);
      const rightEl = (trackRef && trackRef.wordEls && trackRef.wordEls[rightW.id]) || document.getElementById(`w-${rightW.id}`);
      if (!leftEl || !rightEl) continue;

      const lRect = leftEl.getBoundingClientRect();
      const rRect = rightEl.getBoundingClientRect();

      // Use real timestamps (matching posWord%) instead of DOM rect edges, because
      // CSS min-width (e.g. 24px on blank-word blocks) and posWord's 1% floor stretch
      // short/zero-duration blocks and would place the cut line in the middle of them.
      const leftStartNum = Number(leftW.startMs);
      const leftEndNum = Number(leftW.endMs);
      const rightStartNum = Number(rightW.startMs);
      const rightEndNum = Number(rightW.endMs);

      const leftStartX = Number.isFinite(leftStartNum) ? msToTrackX(innerLeft, innerWidth, line, leftStartNum) : lRect.left;
      const leftEndX = Number.isFinite(leftEndNum) ? msToTrackX(innerLeft, innerWidth, line, leftEndNum) : lRect.right;
      const rightStartX = Number.isFinite(rightStartNum) ? msToTrackX(innerLeft, innerWidth, line, rightStartNum) : rRect.left;
      const rightEndX = Number.isFinite(rightEndNum) ? msToTrackX(innerLeft, innerWidth, line, rightEndNum) : rRect.right;

      const hasGap = rightStartX > leftEndX + 0.5;
      const minW = Math.min(Math.max(0, leftEndX - leftStartX), Math.max(0, rightEndX - rightStartX));
      const pad = Math.max(5, Math.min(18, minW * 0.4));

      // When there is an empty gap between two blocks, snap the guide line to the
      // nearer block edge (left block's end-time or right block's start-time) instead
      // of floating in the middle of the gap.
      const midX = (leftEndX + rightStartX) / 2;
      const cutX = hasGap
        ? (clientX <= midX ? leftEndX : rightStartX)
        : midX;

      const zoneLeft = (hasGap ? leftEndX : cutX) - pad;
      const zoneRight = (hasGap ? rightStartX : cutX) + pad;

      if (clientX < zoneLeft || clientX > zoneRight) continue;

      const dist = Math.abs(clientX - cutX);

      if (!best || dist < best.dist) {
        const blankInfo = getInsertBlankInfo(leftW, rightW);
        best = {
          dist,
          x: Math.max(tcRect.left + 1, Math.min(tcRect.right - 1, cutX)),
          tcRect,
          leftLabel: leftW.text,
          rightLabel: rightW.text,
          plan: {
            lineId: line.id,
            leftWordId: leftW.id,
            rightWordId: rightW.id,
            splitMs: Math.round(((Number.isFinite(leftEndNum) ? leftEndNum : 0) + (Number.isFinite(rightStartNum) ? rightStartNum : 0)) / 2),
            splitIdx: i + 1,
            isMixed,
            canInsertBlank: blankInfo.canInsertBlank,
            blankUnavailableReason: blankInfo.reason,
            gapMs: blankInfo.gapMs
          }
        };
      }
    }

    return best;
  }

  function performQuickSplit(plan) {
    if (!plan) return;
    const lineIdx = lines.findIndex(l => l.id === plan.lineId);
    if (lineIdx === -1) return;
    const l = lines[lineIdx];
    const data = getSplitCandidates(l);
    if (!data || data.seq.length < 2) return;

    let words1 = [];
    let words2 = [];

    if (data.isMixed) {
      const splitIdx = data.seq.findIndex(w => w.id === plan.rightWordId);
      if (splitIdx <= 0) return;
      const cutStartMs = data.seq[splitIdx].startMs;
      const leftSeqIds = new Set(data.seq.slice(0, splitIdx).map(w => w.id));
      const rightSeqIds = new Set(data.seq.slice(splitIdx).map(w => w.id));
      const allSorted = sortWordsChrono(l.words.filter(w => !w.isPl));

      allSorted.forEach(w => {
        if (leftSeqIds.has(w.id)) words1.push(w);
        else if (rightSeqIds.has(w.id)) words2.push(w);
        else if (w.startMs < cutStartMs) words1.push(w);
        else words2.push(w);
      });
    } else {
      const splitIdx = data.seq.findIndex(w => w.id === plan.rightWordId);
      if (splitIdx <= 0 || splitIdx >= data.seq.length) return;
      words1 = data.seq.slice(0, splitIdx);
      words2 = data.seq.slice(splitIdx);
    }

    if (words1.length === 0 || words2.length === 0) return;

    const isBg1 = words1.every(w => !!(w.isBackground || w.role === 'x-bg'));
    const isBg2 = words2.every(w => !!(w.isBackground || w.role === 'x-bg'));
    const text1 = typeof formatLineDisplayText === 'function'
      ? formatLineDisplayText(words1, isBg1)
      : words1.map(w => w.text).join(' ').replace(/\s+/g, ' ').trim();
    const text2 = typeof formatLineDisplayText === 'function'
      ? formatLineDisplayText(words2, isBg2)
      : words2.map(w => w.text).join(' ').replace(/\s+/g, ' ').trim();

    const start1 = Math.min(l.startMs, ...words1.map(w => w.startMs));
    const end1 = Math.max(...words1.map(w => w.endMs));
    const start2 = Math.min(...words2.map(w => w.startMs));
    const end2 = Math.max(l.endMs, ...words2.map(w => w.endMs));

    const maxId = Math.floor(lines.reduce((m, item) => {
      const idNum = Number(item.id);
      return isNaN(idNum) ? m : Math.max(m, idNum);
    }, 0));

    const line1 = {
      ...l,
      id: l.id,
      startMs: start1,
      endMs: Math.max(start1, end1),
      text: text1,
      words: words1,
      isBackground: isBg1,
      role: isBg1 ? 'x-bg' : null
    };

    const line2 = {
      ...l,
      id: maxId + 1,
      startMs: start2,
      endMs: Math.max(start2, end2),
      text: text2,
      words: words2,
      isBackground: isBg2,
      role: isBg2 ? 'x-bg' : null
    };

    lines.splice(lineIdx, 1, line1, line2);
    hideQuickSplit();
    pushHistory();
    renderTimeline();

    const splitAfterLabel = (words1[words1.length - 1].text || '').trim();
    showToast(splitAfterLabel ? `Split line after "${splitAfterLabel}"` : 'Line split', 'success', 1800);
  }

  function performInsertBlankWord(plan) {
    if (!plan) return;
    const l = lines.find(item => item.id === plan.lineId);
    if (!l || !Array.isArray(l.words)) return;

    const leftW = l.words.find(w => w.id === plan.leftWordId);
    const rightW = l.words.find(w => w.id === plan.rightWordId);
    if (!leftW || !rightW) return;

    const leftStart = Number(leftW.startMs);
    const leftEnd = Number(leftW.endMs);
    const rightStart = Number(rightW.startMs);
    const rightEnd = Number(rightW.endMs);
    if (![leftStart, leftEnd, rightStart, rightEnd].every(Number.isFinite)) {
      return showToast('Cannot add blank word: adjacent blocks have invalid timestamps.', 'warning');
    }

    const rawGap = rightStart - leftEnd;
    if (rawGap < -1) {
      return showToast('Cannot add blank word: adjacent blocks overlap.', 'warning');
    }

    let ghostStart;
    let ghostEnd;

    if (rawGap >= MIN_BLANK_MS) {
      ghostStart = leftEnd;
      ghostEnd = rightStart;
    } else {
      const leftDur = Math.max(0, leftEnd - leftStart);
      const rightDur = Math.max(0, rightEnd - rightStart);
      const leftAvail = Math.max(0, leftDur - MIN_BLANK_MS);
      const rightAvail = Math.max(0, rightDur - MIN_BLANK_MS);
      const totalPossible = rawGap + leftAvail + rightAvail;
      if (totalPossible < MIN_BLANK_MS) {
        return showToast('Not enough space between these blocks to add a blank word.', 'warning');
      }

      const targetDur = Math.min(totalPossible, Math.max(MIN_BLANK_MS, Math.min(200, Math.round(Math.min(leftDur, rightDur) * 0.4))));
      const need = Math.max(0, targetDur - rawGap);

      let takeLeft = Math.min(leftAvail, Math.floor(need / 2));
      let takeRight = Math.min(rightAvail, need - takeLeft);
      const rem = need - takeLeft - takeRight;
      if (rem > 0) {
        if (leftAvail - takeLeft >= rem) takeLeft += rem;
        else takeRight += Math.min(rightAvail - takeRight, rem);
      }

      leftW.endMs = leftEnd - takeLeft;
      rightW.startMs = rightStart + takeRight;
      ghostStart = leftW.endMs;
      ghostEnd = rightW.startMs;
    }

    const leftIsBg = !!(leftW.isBackground || leftW.role === 'x-bg');
    const rightIsBg = !!(rightW.isBackground || rightW.role === 'x-bg');
    const isGhostBg = leftIsBg && rightIsBg;
    const allocWordId = wordIdAllocator();

    const ghostWord = {
      id: allocWordId(),
      text: '',
      startMs: ghostStart,
      endMs: ghostEnd,
      isBackground: isGhostBg,
      role: isGhostBg ? 'x-bg' : null,
      agent: (leftW.agent && leftW.agent === rightW.agent) ? leftW.agent : (l.agent || null)
    };
    if (isGhostBg && leftW.bgPos && leftW.bgPos === rightW.bgPos) {
      ghostWord.bgPos = leftW.bgPos;
    }

    const leftIdx = l.words.indexOf(leftW);
    const rightIdx = l.words.indexOf(rightW);
    if (leftIdx !== -1 && rightIdx !== -1 && leftIdx < rightIdx) {
      l.words.splice(rightIdx, 0, ghostWord);
    } else if (leftIdx !== -1) {
      l.words.splice(leftIdx + 1, 0, ghostWord);
    } else {
      l.words.push(ghostWord);
    }

    l.startMs = Math.min(l.startMs, ghostStart);
    l.endMs = Math.max(l.endMs, ghostEnd);

    hideQuickSplit();
    pushHistory();
    renderTimeline();

    const leftLabel = (leftW.text || '').trim();
    const rightLabel = (rightW.text || '').trim();
    const betweenMsg = (leftLabel || rightLabel)
      ? `Added blank word (${ghostEnd - ghostStart}ms) between "${leftLabel || 'blank'}" and "${rightLabel || 'blank'}"`
      : `Added blank word (${ghostEnd - ghostStart}ms)`;
    showToast(betweenMsg, 'success', 1800);
  }

  actions.addEventListener('pointerenter', () => {
    isHoveringActions = true;
  });

  actions.addEventListener('pointerleave', () => {
    isHoveringActions = false;
    guide.classList.remove('armed', 'armed-blank');
  });

  btn.addEventListener('pointerenter', () => {
    guide.classList.remove('armed-blank');
    guide.classList.add('armed');
  });

  btn.addEventListener('pointerleave', () => {
    guide.classList.remove('armed');
  });

  blankBtn.addEventListener('pointerenter', () => {
    guide.classList.remove('armed');
    if (!blankBtn.classList.contains('unavailable')) {
      guide.classList.add('armed-blank');
    }
  });

  blankBtn.addEventListener('pointerleave', () => {
    guide.classList.remove('armed-blank');
  });

  actions.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  actions.addEventListener('mousedown', (e) => {
    e.stopPropagation();
  });

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (activePlan) performQuickSplit(activePlan);
  });

  blankBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (activePlan) performInsertBlankWord(activePlan);
  });

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    if (isHoveringActions || e.target === actions || actions.contains(e.target)) return;

    if (isUiBlocked() || !container) {
      hideQuickSplit();
      return;
    }

    const tc = e.target.closest ? e.target.closest('.track-content') : null;
    if (!tc || !container.contains(tc)) {
      if (activeHitRect &&
          e.clientX >= activeHitRect.left && e.clientX <= activeHitRect.right &&
          e.clientY >= activeHitRect.top && e.clientY <= activeHitRect.bottom) {
        return;
      }
      hideQuickSplit();
      return;
    }

    const containerRect = container.getBoundingClientRect();
    if (e.clientY < containerRect.top || e.clientY > containerRect.bottom ||
        e.clientX < containerRect.left || e.clientX > containerRect.right) {
      hideQuickSplit();
      return;
    }

    const lineId = Number(tc.dataset.lineId);
    const line = lines.find(l => l.id === lineId);
    const best = findBestBoundary(tc, line, e.clientX);
    if (!best) {
      hideQuickSplit();
      return;
    }

    if (best.x < containerRect.left + 4 || best.x > containerRect.right - 4) {
      hideQuickSplit();
      return;
    }

    showQuickSplit(best.plan, best.x, best.tcRect, containerRect, best.leftLabel, best.rightLabel);
  }, { passive: true });

  container.addEventListener('scroll', hideQuickSplit, { passive: true });
  container.addEventListener('pointerdown', (e) => {
    if (e.target !== actions && !actions.contains(e.target)) hideQuickSplit();
  }, { passive: true });
  window.addEventListener('resize', hideQuickSplit, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideQuickSplit();
  });
})();
