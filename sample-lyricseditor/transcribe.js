/* ── Local API Transcription (Cohere Transcribe 2, WhisperX, speech.cpp & audio.cpp) & Line Break Tools ── */
(() => {
    'use strict';

    const CFG_KEY = 'lyricseditor_transcribe_cfg';
    const LB_KEY = 'lyricseditor_linebreak_opts';
    const DOT_RE = /[.!?…。！？]["'”’)\]]*$/;
    const COMMA_RE = /[,;:，、；：]["'”’)\]]*$/;
    const SPEECH_UNSPACED_RE = /[\u2E80-\u2FDF\u3000-\u30FF\u31F0-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u{1AFF0}-\u{1B16F}\u{20000}-\u{323AF}]/u;

    const DEFAULT_COHERE_MODEL = 'CohereLabs/cohere-transcribe-2.0-nano';
    const DEFAULT_CFG = {
        provider: 'cohere', // 'cohere' | 'whisperx' | 'speechcpp' | 'audiocpp'
        cohere: {
            url: 'http://127.0.0.1:8000',
            apiKey: '',
            model: DEFAULT_COHERE_MODEL,
            mode: 'transcribe', // 'transcribe' | 'align'
            language: 'auto',
            resolution: '10ms',
            transcriptMode: 'verbatim',
            punctuation: true,
            wordTimestamps: true,
            maxTokens: 512,
            numBeams: 1,
            temperature: 0,
            repPenalty: 1.0,
        },
        whisperx: {
            url: 'http://127.0.0.1:8765',
            apiMode: 'v2', // 'v2' | 'v1'
            task: 'transcribe', // 'transcribe' | 'translate'
            model: 'small',
            device: 'auto',
            computeType: 'auto',
            language: 'auto',
            batchSize: 4,
            align: true,
            autoFallback: true,
            diarize: false,
            minSpeakers: 0,
            maxSpeakers: 0,
            keepSegments: false,
        },
        speechcpp: {
            url: 'http://127.0.0.1:8080',
            apiKey: '',
            model: '',
            language: 'auto',
            vadMode: 'auto_detect', // 'auto_detect' | 'auto' | 'server_vad' | 'off'
            vadThreshold: 0.5,
            vadPrefixPaddingMs: 300,
            vadSilenceDurationMs: 500,
            transcriptMode: '', // '' | 'verbatim' | 'clean' | 'intended'
            decoding: '', // '' | 'beam' | 'greedy'
            wordTimestamps: true,
            diarize: false,
            noiseReduction: '', // '' | 'near_field' | 'far_field'
            prompt: '',
            keywords: '',
            keepSegments: false,
        },
        audiocpp: {
            url: 'http://127.0.0.1:8080',
            apiKey: '',
            model: '',
            mode: 'transcribe', // 'transcribe' | 'align'
            language: 'auto',
            prompt: '',
            returnTimestamps: true,
            alignBatched: false,
            maxChunkSec: 0,
            optionsJson: '',
            keepSegments: false,
        },
        showWordTs: false,
        showLineTs: true,
        autoScroll: true,
    };

    const DEFAULT_LB = {
        pauseGap: 0.6,
        maxWords: 10,
        breakDot: false,
        breakComma: false,
        showPreview: true,
    };

    let cfg = loadCfg();
    let lbOpts = loadLbOpts();

    // Runtime state
    let customAudioFile = null;
    let customAudioSource = null; // 'file' | 'mic' | null
    let previewAudioUrl = null;
    let previewAudioFile = null;
    let activeEditorAudioFile = null;
    // Microphone recorder state
    let micRecorder = null;
    let micStream = null;
    let micChunks = [];
    let micTimer = null;
    let micStartedAt = 0;
    const lastResults = { cohere: null, whisperx: null, speechcpp: null, audiocpp: null }; // per-provider normalized results
    const getCurrentResult = () => lastResults[cfg.provider] || null;
    let audioCppServerInfo = {
        checked: false,
        baseUrl: '',
        version: '',
        models: [],
        asrModels: [],
        alignModels: [],
        modelsError: '',
    };
    let speechCppServerInfo = {
        checked: false,
        baseUrl: '',
        version: '',
        recognition: null,
        hasDetection: false,
        detectionId: '',
        hasDiarization: false,
        diarizationId: '',
        hasEnhancement: false,
        enhancementId: '',
        genericModels: [],
    };
    let abortCtrl = null;
    let activeJobId = null;
    let activeJobProvider = null;
    let activeJobUrl = '';
    let activeJobApiMode = 'v2';
    let micStarting = false;
    let micSeq = 0;
    let openSeq = 0;
    let abortRequested = false;
    let abortFallbackTimer = null;
    let pollTimer = null;
    let timerInterval = null;
    let isRunning = false;
    let autoLoadOnSuccess = false;
    let quickWidgetMode = false;
    let returnToQuickConfirm = false;
    let quickHideTimer = null;
    let healthSeq = 0;
    // Preview playback highlight state
    let pvWordSpans = [];
    let pvLineRows = [];
    let pvActiveWordIdx = -1;
    let pvActiveLineIdx = -1;
    let pvPastCount = 0;
    let pvRafId = 0;
    const MAX_RAW_JSON_BYTES = 20 * 1024 * 1024;
    const MAX_WAV_CONVERT_BYTES = 40 * 1024 * 1024;
    const MAX_SPEECHCPP_WAV_BYTES = 24 * 1000 * 1000; // speech.cpp 25 MB form limit with margin
    const MAX_SPEECHCPP_INPUT_BYTES = 250 * 1024 * 1024;
    const POLL_MAX_DURATION_MS = 60 * 60 * 1000;
    const POLL_MAX_ERRORS = 5;

    const el = (id) => document.getElementById(id);

    function isPlainObj(v) {
        return !!v && typeof v === 'object' && !Array.isArray(v);
    }

    function providerTag(p) {
        if (p === 'whisperx') return 'WhisperX';
        if (p === 'speechcpp') return 'speech.cpp';
        if (p === 'audiocpp') return 'audio.cpp';
        return 'Cohere';
    }

    function providerFullName(p) {
        if (p === 'whisperx') return 'WhisperX Local';
        if (p === 'speechcpp') return 'speech.cpp';
        if (p === 'audiocpp') return 'audio.cpp';
        return 'Cohere Transcribe 2';
    }

    function getKeepSegmentsForProvider(p) {
        if (p === 'whisperx') return Boolean(cfg.whisperx.keepSegments);
        if (p === 'speechcpp') return Boolean(cfg.speechcpp.keepSegments);
        if (p === 'audiocpp') return Boolean(cfg.audiocpp.keepSegments);
        return false;
    }

    function loadCfg() {
        try {
            const raw = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
            if (!isPlainObj(raw)) return JSON.parse(JSON.stringify(DEFAULT_CFG));
            const rawCohere = isPlainObj(raw.cohere) ? raw.cohere : {};
            const rawWx = isPlainObj(raw.whisperx) ? raw.whisperx : {};
            const rawSc = isPlainObj(raw.speechcpp) ? raw.speechcpp : {};
            const rawAc = isPlainObj(raw.audiocpp) ? raw.audiocpp : {};
            const cohere = { ...DEFAULT_CFG.cohere, ...rawCohere };
            const whisperx = { ...DEFAULT_CFG.whisperx, ...rawWx };
            const speechcpp = { ...DEFAULT_CFG.speechcpp, ...rawSc };
            const audiocpp = { ...DEFAULT_CFG.audiocpp, ...rawAc };
            // Never load/persist API keys from localStorage (matches HF token security policy)
            cohere.apiKey = '';
            speechcpp.apiKey = '';
            audiocpp.apiKey = '';
            cohere.maxTokens = Math.round(clampNum(Number(cohere.maxTokens), 32, 4096, DEFAULT_CFG.cohere.maxTokens));
            cohere.numBeams = Math.round(clampNum(Number(cohere.numBeams), 1, 8, DEFAULT_CFG.cohere.numBeams));
            cohere.temperature = clampNum(Number(cohere.temperature), 0, 1.5, DEFAULT_CFG.cohere.temperature);
            cohere.repPenalty = clampNum(Number(cohere.repPenalty), 0.8, 2.0, DEFAULT_CFG.cohere.repPenalty);
            whisperx.batchSize = Math.round(clampNum(Number(whisperx.batchSize), 1, 64, DEFAULT_CFG.whisperx.batchSize));
            whisperx.minSpeakers = Math.round(clampNum(Number(whisperx.minSpeakers), 0, 20, 0));
            whisperx.maxSpeakers = Math.round(clampNum(Number(whisperx.maxSpeakers), 0, 20, 0));
            if (whisperx.apiMode !== 'v1' && whisperx.apiMode !== 'v2') whisperx.apiMode = DEFAULT_CFG.whisperx.apiMode;
            speechcpp.url = typeof speechcpp.url === 'string' && speechcpp.url.trim() ? speechcpp.url.trim() : DEFAULT_CFG.speechcpp.url;
            speechcpp.model = typeof speechcpp.model === 'string' ? speechcpp.model : '';
            speechcpp.language = typeof speechcpp.language === 'string' && speechcpp.language ? speechcpp.language : 'auto';
            if (!['auto_detect', 'auto', 'server_vad', 'off'].includes(speechcpp.vadMode)) speechcpp.vadMode = 'auto_detect';
            speechcpp.vadThreshold = clampNum(Number(speechcpp.vadThreshold), 0.05, 0.95, DEFAULT_CFG.speechcpp.vadThreshold);
            speechcpp.vadPrefixPaddingMs = Math.round(clampNum(Number(speechcpp.vadPrefixPaddingMs), 0, 2000, DEFAULT_CFG.speechcpp.vadPrefixPaddingMs));
            speechcpp.vadSilenceDurationMs = Math.round(clampNum(Number(speechcpp.vadSilenceDurationMs), 100, 5000, DEFAULT_CFG.speechcpp.vadSilenceDurationMs));
            if (!['', 'verbatim', 'clean', 'intended'].includes(speechcpp.transcriptMode)) speechcpp.transcriptMode = '';
            if (!['', 'beam', 'greedy'].includes(speechcpp.decoding)) speechcpp.decoding = '';
            if (!['', 'near_field', 'far_field'].includes(speechcpp.noiseReduction)) speechcpp.noiseReduction = '';
            speechcpp.wordTimestamps = speechcpp.wordTimestamps !== undefined ? Boolean(speechcpp.wordTimestamps) : true;
            speechcpp.diarize = Boolean(speechcpp.diarize);
            speechcpp.keepSegments = Boolean(speechcpp.keepSegments);
            speechcpp.prompt = typeof speechcpp.prompt === 'string' ? speechcpp.prompt : '';
            speechcpp.keywords = typeof speechcpp.keywords === 'string' ? speechcpp.keywords : '';
            audiocpp.url = typeof audiocpp.url === 'string' && audiocpp.url.trim() ? audiocpp.url.trim() : DEFAULT_CFG.audiocpp.url;
            audiocpp.model = typeof audiocpp.model === 'string' ? audiocpp.model : '';
            if (audiocpp.mode !== 'transcribe' && audiocpp.mode !== 'align') audiocpp.mode = 'transcribe';
            audiocpp.language = typeof audiocpp.language === 'string' && audiocpp.language ? audiocpp.language : 'auto';
            audiocpp.prompt = typeof audiocpp.prompt === 'string' ? audiocpp.prompt : '';
            audiocpp.returnTimestamps = audiocpp.returnTimestamps !== undefined ? Boolean(audiocpp.returnTimestamps) : true;
            audiocpp.alignBatched = Boolean(audiocpp.alignBatched);
            audiocpp.maxChunkSec = [0, 25, 30, 60, 90, 120, 300].includes(Number(audiocpp.maxChunkSec)) ? Number(audiocpp.maxChunkSec) : 0;
            audiocpp.optionsJson = typeof audiocpp.optionsJson === 'string' ? audiocpp.optionsJson : '';
            audiocpp.keepSegments = Boolean(audiocpp.keepSegments);
            const provider = raw.provider === 'whisperx'
                ? 'whisperx'
                : (raw.provider === 'speechcpp' ? 'speechcpp' : (raw.provider === 'audiocpp' ? 'audiocpp' : 'cohere'));
            return {
                provider,
                cohere,
                whisperx,
                speechcpp,
                audiocpp,
                showWordTs: Boolean(raw.showWordTs),
                showLineTs: raw.showLineTs !== undefined ? Boolean(raw.showLineTs) : true,
                autoScroll: raw.autoScroll !== undefined ? Boolean(raw.autoScroll) : true,
            };
        } catch (_) {
            return JSON.parse(JSON.stringify(DEFAULT_CFG));
        }
    }

    function saveCfg() {
        try {
            // Strip plaintext apiKeys before persisting
            const safe = {
                ...cfg,
                cohere: { ...cfg.cohere, apiKey: '' },
                speechcpp: { ...cfg.speechcpp, apiKey: '' },
                audiocpp: { ...cfg.audiocpp, apiKey: '' },
            };
            localStorage.setItem(CFG_KEY, JSON.stringify(safe));
        } catch (_) {}
    }

    function loadLbOpts() {
        try {
            const raw = JSON.parse(localStorage.getItem(LB_KEY) || '{}');
            return {
                pauseGap: clampNum(parseFloat(raw.pauseGap), 0.2, 2.0, DEFAULT_LB.pauseGap),
                maxWords: Math.round(clampNum(parseInt(raw.maxWords, 10), 2, 40, DEFAULT_LB.maxWords)),
                breakDot: Boolean(raw.breakDot),
                breakComma: Boolean(raw.breakComma),
                showPreview: raw.showPreview !== undefined ? Boolean(raw.showPreview) : DEFAULT_LB.showPreview,
            };
        } catch (_) {
            return { ...DEFAULT_LB };
        }
    }

    function saveLbOpts() {
        try {
            localStorage.setItem(LB_KEY, JSON.stringify(lbOpts));
        } catch (_) {}
    }

    function clampNum(v, min, max, fallback) {
        if (!Number.isFinite(v)) return fallback;
        return Math.min(max, Math.max(min, v));
    }

    function isLocalOrPrivateHost(host) {
        const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
        if (h === 'localhost' || h === '::1') return true;
        if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
        if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
        if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
        const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
        if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
        return false;
    }

    function normalizeUrl(raw, fallback) {
        let u = String(raw || '').trim().replace(/\/+$/, '');
        if (!u) return fallback;
        if (!/^https?:\/\//i.test(u)) {
            const hostPart = u.split('/')[0].split('?')[0].split('#')[0].replace(/:\d+$/, '');
            u = (isLocalOrPrivateHost(hostPart) ? 'http://' : 'https://') + u;
        }
        try {
            const parsed = new URL(u);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
            parsed.username = '';
            parsed.password = '';
            parsed.search = '';
            parsed.hash = '';
            return parsed.toString().replace(/\/+$/, '');
        } catch (_) {
            return fallback;
        }
    }

    function extractApiError(payload, status) {
        if (payload && typeof payload === 'object') {
            if (typeof payload.detail === 'string' && payload.detail) return payload.detail;
            if (Array.isArray(payload.detail)) {
                const msgs = payload.detail.map(d => (d && typeof d === 'object' ? (d.msg || JSON.stringify(d)) : String(d))).filter(Boolean);
                if (msgs.length) return msgs.join('; ');
            }
            if (payload.error && typeof payload.error === 'object' && payload.error.message) return String(payload.error.message);
            if (typeof payload.error === 'string' && payload.error) return payload.error;
            if (typeof payload.message === 'string' && payload.message) return payload.message;
        }
        if (typeof payload === 'string' && payload.trim()) return payload.trim().slice(0, 300);
        return `HTTP ${status}`;
    }

    function cohereHeaders(extra = {}) {
        const k = String(cfg.cohere.apiKey || '').trim();
        return k ? { ...extra, 'X-API-Key': k } : { ...extra };
    }

    function normalizeSpeechCppUrl(raw) {
        return normalizeUrl(raw, 'http://127.0.0.1:8080').replace(/\/v1$/i, '');
    }

    function speechCppHeaders(extra = {}) {
        const k = String(cfg.speechcpp.apiKey || '').trim();
        if (!k) return { ...extra };
        return { ...extra, Authorization: /^Bearer\s+/i.test(k) ? k : `Bearer ${k}` };
    }

    function getSpeechCppServeCommand(modelsArg = 'cohere-transcribe-2.0-nano silero-vad') {
        return `speech serve ${modelsArg} --cors-origin "*"`;
    }

    function isHttpsToHttpMix(targetUrl) {
        try {
            const loc = typeof window !== 'undefined' ? window.location : null;
            return Boolean(loc && loc.protocol === 'https:' && /^http:\/\//i.test(String(targetUrl || '')));
        } catch (_) {
            return false;
        }
    }

    function buildSpeechCppConnectError(targetUrl) {
        const cmd = getSpeechCppServeCommand();
        if (isHttpsToHttpMix(targetUrl)) {
            return `Cannot reach speech.cpp or blocked by CORS / HTTPS rules. Run: ${cmd} — and allow browser "Local network" prompt (Chrome/Edge) or disable Brave Shields (Safari blocks HTTP on HTTPS).`;
        }
        return `Cannot reach speech.cpp or blocked by CORS. Start server with: ${cmd}`;
    }

    function syncSpeechCppCommandHint() {
        const cmdEl = el('tr-sc-cmd');
        if (cmdEl) cmdEl.textContent = getSpeechCppServeCommand();
        const noteEl = el('tr-sc-https-note');
        if (noteEl) {
            noteEl.classList.toggle('tr-https-active', isHttpsToHttpMix(normalizeSpeechCppUrl(cfg.speechcpp.url)));
        }
    }

    function normalizeAudioCppUrl(raw) {
        return normalizeUrl(raw, 'http://127.0.0.1:8080').replace(/\/v1$/i, '');
    }

    function audioCppHeaders(extra = {}) {
        const k = String(cfg.audiocpp.apiKey || '').trim();
        if (!k) return { ...extra };
        return { ...extra, Authorization: /^Bearer\s+/i.test(k) ? k : `Bearer ${k}` };
    }

    function getAudioCppServeCommand() {
        return 'audiocpp_server.exe --config server.json';
    }

    function buildAudioCppConnectError(targetUrl) {
        const cmd = getAudioCppServeCommand();
        if (isHttpsToHttpMix(targetUrl)) {
            return `Cannot reach audio.cpp or blocked by CORS / HTTPS rules. Set "cors_origins": "*" in server.json, run ${cmd}, and allow browser "Local network" prompt (Chrome/Edge) or disable Brave Shields (Safari blocks HTTP on HTTPS).`;
        }
        return `Cannot reach audio.cpp or blocked by CORS. Set "cors_origins": "*" in server.json and run: ${cmd}`;
    }

    function syncAudioCppCommandHint() {
        const cmdEl = el('tr-ac-cmd');
        if (cmdEl) cmdEl.textContent = getAudioCppServeCommand();
        const noteEl = el('tr-ac-https-note');
        if (noteEl) {
            noteEl.classList.toggle('tr-https-active', isHttpsToHttpMix(normalizeAudioCppUrl(cfg.audiocpp.url)));
        }
    }

    function formatBytes(bytes) {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return '0 B';
        const u = ['B', 'KB', 'MB', 'GB'];
        const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), 3);
        return `${(n / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`;
    }

    function fmtClock(sec) {
        if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
        const m = Math.floor(sec / 60);
        const s = (sec % 60).toFixed(1).padStart(4, '0');
        return `${String(m).padStart(2, '0')}:${s}`;
    }

    function esc(s) {
        if (typeof escapeHtml === 'function') return escapeHtml(s);
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function endsWithPunct(text, re) {
        return re.test(String(text || '').trim());
    }

    function notify(msg, type = 'info', durationMs = 3000) {
        if (typeof showToast === 'function') showToast(msg, type, durationMs);
        else alert(msg);
    }

    function genJobId() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
        }
        return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }

    async function copySafe(text, label = 'Copied.') {
        if (!text) return notify('Nothing to copy.', 'warning');
        try {
            await navigator.clipboard.writeText(text);
            notify(label, 'success', 2000);
        } catch (_) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            notify(label, 'success', 2000);
        }
    }

    // ── Shared Line-Break & Grouping Engine ──
    function groupWordsByRules(words, opts) {
        if (!Array.isArray(words) || !words.length) return [];
        const pauseGap = Number.isFinite(opts.pauseGap) ? opts.pauseGap : 0.6;
        const maxWords = Math.max(1, parseInt(opts.maxWords, 10) || 10);
        const brkDot = Boolean(opts.breakDot);
        const brkComma = Boolean(opts.breakComma);

        const out = [];
        let cur = [];

        for (const w of words) {
            const prev = cur[cur.length - 1];
            if (prev) {
                const gap = (Number(w.start) || 0) - (Number(prev.end) || Number(prev.start) || 0);
                const prevText = String(prev.word || '').trim();
                const punctBreak =
                    (brkDot && endsWithPunct(prevText, DOT_RE)) ||
                    (brkComma && endsWithPunct(prevText, COMMA_RE));
                if (gap > pauseGap || cur.length >= maxWords || punctBreak) {
                    out.push(cur);
                    cur = [];
                }
            }
            cur.push(w);
        }
        if (cur.length) out.push(cur);

        return out.map((grp) => ({
            start: Number(grp[0].start) || 0,
            end: Math.max(Number(grp[0].start) || 0, Number(grp[grp.length - 1].end) || Number(grp[0].start) || 0),
            text: grp.map((x) => x.word).join(' ').replace(/\s+/g, ' ').trim(),
            words: grp,
            speaker: grp[0].speaker || '',
        }));
    }

    function buildLinesFromAlignedText(text, words) {
        if (!text || !text.includes('\n') || !Array.isArray(words) || !words.length) {
            return null;
        }
        const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const result = [];
        let cursor = 0;
        for (const rawLine of rawLines) {
            const count = rawLine.split(/\s+/).filter(Boolean).length;
            const slice = words.slice(cursor, cursor + count);
            if (slice.length > 0) {
                result.push({
                    start: Number(slice[0].start) || 0,
                    end: Math.max(Number(slice[0].start) || 0, Number(slice[slice.length - 1].end) || 0),
                    text: slice.map((w) => w.word).join(' '),
                    words: slice,
                    speaker: '',
                });
            }
            cursor += count;
        }
        if (cursor < words.length) {
            const rest = words.slice(cursor);
            result.push({
                start: Number(rest[0].start) || 0,
                end: Math.max(Number(rest[0].start) || 0, Number(rest[rest.length - 1].end) || 0),
                text: rest.map((w) => w.word).join(' '),
                words: rest,
                speaker: '',
            });
        }
        return result.length ? result : null;
    }

    function splitUntimedTextByRules(text, opts, durationSec) {
        const rawLines = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        if (!rawLines.length) return [];

        const brkDot = Boolean(opts && opts.breakDot);
        const brkComma = Boolean(opts && opts.breakComma);
        const maxWords = Math.max(2, parseInt(opts && opts.maxWords, 10) || 10);

        let chunks = rawLines;
        if (brkDot || brkComma) {
            const punctRe = brkDot && brkComma
                ? /([.!?…。！？,;:，、；：]["'”’)\]]*)/g
                : (brkDot ? /([.!?…。！？]["'”’)\]]*)/g : /([,;:，、；：]["'”’)\]]*)/g);
            const next = [];
            for (const line of chunks) {
                const parts = line.split(punctRe);
                let cur = '';
                for (let i = 0; i < parts.length; i++) {
                    if (i % 2 === 0) {
                        cur += parts[i];
                    } else {
                        cur = (cur + parts[i]).trim();
                        if (cur) next.push(cur);
                        cur = '';
                    }
                }
                if (cur.trim()) next.push(cur.trim());
            }
            if (next.length) chunks = next;
        }

        const finalLines = [];
        for (const chunk of chunks) {
            const wsTokens = chunk.split(/\s+/).filter(Boolean);
            if (wsTokens.length > maxWords) {
                for (let i = 0; i < wsTokens.length; i += maxWords) {
                    finalLines.push(wsTokens.slice(i, i + maxWords).join(' '));
                }
            } else {
                finalLines.push(chunk);
            }
        }

        const hasDur = Number.isFinite(Number(durationSec)) && Number(durationSec) > 0;
        if (!hasDur) {
            return finalLines.map((txt, idx) => ({
                start: idx * 3,
                end: (idx + 1) * 3,
                text: txt,
                words: [],
                speaker: '',
            }));
        }

        const totalDur = Number(durationSec);
        const weights = finalLines.map((l) => Math.max(1, Array.from(l.replace(/\s+/g, '')).length));
        const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
        let acc = 0;
        return finalLines.map((txt, idx) => {
            const start = acc;
            const sliceDur = (weights[idx] / totalWeight) * totalDur;
            acc = idx === finalLines.length - 1 ? totalDur : start + sliceDur;
            return {
                start,
                end: Math.max(start + 0.05, acc),
                text: txt,
                words: [],
                speaker: '',
            };
        });
    }

    function buildPreviewLines(result, opts, keepSegments) {
        if (!result) return [];

        // Forced alignment preserves manual line breaks
        if (result.mode === 'align' && result.text && result.words && result.words.length) {
            const aligned = buildLinesFromAlignedText(result.text, result.words);
            if (aligned) return aligned;
        }

        // WhisperX / speech.cpp / audio.cpp keep original segment breaks
        if ((result.provider === 'whisperx' || result.provider === 'speechcpp' || result.provider === 'audiocpp') && keepSegments && Array.isArray(result.segments) && result.segments.length) {
            return result.segments.map((seg) => ({
                start: Number(seg.start) || 0,
                end: Math.max(Number(seg.start) || 0, Number(seg.end) || 0),
                text: String(seg.text || '').trim(),
                words: Array.isArray(seg.words) ? seg.words : [],
                speaker: seg.speaker || '',
            })).filter((l) => l.text || l.words.length);
        }

        // Standard word-based regrouping with Line Pause, Max Words, Break at ., Break at ,
        if (Array.isArray(result.words) && result.words.length) {
            return groupWordsByRules(result.words, opts);
        }

        // Fallback when server returned segment timestamps without word timestamps
        if (Array.isArray(result.segments) && result.segments.length) {
            return result.segments.map((seg) => ({
                start: Number(seg.start) || 0,
                end: Math.max(Number(seg.start) || 0, Number(seg.end) || 0),
                text: String(seg.text || '').trim(),
                words: [],
                speaker: seg.speaker || '',
            })).filter((l) => l.text);
        }

        // Plain text fallback (no timestamps, e.g. Qwen3-ASR in speech.cpp)
        if (result.text && result.text.trim()) {
            return splitUntimedTextByRules(result.text, opts, result.duration);
        }

        return [];
    }

    function previewLinesToEditorLines(previewLines) {
        let nextLineId = 1;
        let nextWordId = 1;
        const editorLines = previewLines.map((pl) => {
            const startMs = Math.max(0, Math.round((Number(pl.start) || 0) * 1000));
            const rawEndMs = Math.round((Number(pl.end) || 0) * 1000);
            const endMs = Math.max(startMs + 20, rawEndMs);

            const lineObj = {
                id: nextLineId++,
                startMs,
                endMs,
                text: pl.speaker ? `${pl.speaker}: ${pl.text}`.trim() : String(pl.text || '').trim(),
                words: [],
            };

            if (Array.isArray(pl.words) && pl.words.length) {
                lineObj.words = pl.words.map((w) => {
                    const wStart = Math.max(0, Math.round((Number(w.start) || 0) * 1000));
                    const wRawEnd = Math.round((Number(w.end) || 0) * 1000);
                    const wEnd = Math.max(wStart + 20, wRawEnd);
                    const wordText = String(w.word || '').trim();
                    const obj = {
                        id: nextWordId++,
                        text: wordText,
                        startMs: wStart,
                        endMs: wEnd,
                    };
                    if (Number.isFinite(w.confidence)) {
                        obj.confidence = w.confidence;
                    } else if (Number.isFinite(w.score)) {
                        obj.score = w.score;
                    }
                    return obj;
                }).filter((w) => w.text.length > 0);

                if (lineObj.words.length) {
                    lineObj.startMs = Math.min(...lineObj.words.map((w) => w.startMs));
                    lineObj.endMs = Math.max(...lineObj.words.map((w) => w.endMs));
                    lineObj.text = (pl.speaker ? `${pl.speaker}: ` : '') + lineObj.words.map((w) => w.text).join(' ');
                }
            } else if (lineObj.text) {
                // Keep words empty or auto-fill via editor helper? Keep proportional words for instant editing
                const tokens = lineObj.text.split(/\s+/).filter(Boolean);
                if (tokens.length > 0) {
                    const span = Math.max(20 * tokens.length, endMs - startMs);
                    const step = span / tokens.length;
                    lineObj.words = tokens.map((tok, i) => ({
                        id: nextWordId++,
                        text: tok,
                        startMs: Math.round(startMs + step * i),
                        endMs: Math.round(startMs + step * (i + 1)),
                    }));
                }
            }
            return lineObj;
        }).filter((l) => l.text.length > 0 || (l.words && l.words.length > 0));

        // Sort chronologically and fix tiny overlaps between adjacent lines
        editorLines.sort((a, b) => a.startMs - b.startMs);
        return editorLines;
    }

    // ── Load / Replace Lyrics into Editor ──
    function applyResultToEditor(result, opts = {}) {
        const keepSegments = getKeepSegmentsForProvider(result.provider || cfg.provider);
        const previewLines = buildPreviewLines(result, lbOpts, keepSegments);
        if (!previewLines.length) {
            notify('No transcript lines to load into the editor.', 'warning');
            return false;
        }

        const newLines = previewLinesToEditorLines(previewLines);
        if (!newLines.length) {
            notify('Generated lyrics are empty.', 'warning');
            return false;
        }

        if (typeof stopPlay === 'function') stopPlay();

        const hasWords = Array.isArray(result.words) && result.words.length > 0;
        const provLabel = providerTag(result.provider);
        const rawBase = String(result.filename || audioFilename || 'transcript')
            .split(/[\\/]/).pop()
            .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
            .replace(/\.[^/.]+$/, '')
            .trim();
        const baseName = rawBase || 'transcript';
        const ext = hasWords ? 'elrc' : 'lrc';
        const virtualName = `${baseName} (${provLabel}).${ext}`;

        // Update editor global state
        /* global lines, lyricsFullname, lyricsFilename, originalFilename, lastImportFormat, duration, audio, audioFilename */
        lines = newLines;
        lyricsFullname = virtualName;
        lyricsFilename = `${baseName} (${provLabel})`;
        lastImportFormat = hasWords ? 'lrc_enhanced' : 'lrc';
        if (!audioFilename || originalFilename === 'lyrics') {
            originalFilename = baseName;
        }

        // Update language metadata if detected and valid BCP-47-like code (speech.cpp may comma-join multiple tags like "ja,en")
        const cleanLang = String(result.language || '').split(',')[0].trim();
        if (window.appMetadata && cleanLang && cleanLang !== 'auto' && cleanLang !== 'unknown' && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(cleanLang)) {
            window.appMetadata.language = cleanLang;
            if (typeof window.saveAppMetadata === 'function') window.saveAppMetadata();
        }

        // Project duration fallback when no audio loaded
        if (typeof audio === 'undefined' || !audio || !audio.src) {
            if (Number.isFinite(result.duration) && result.duration > 0) {
                duration = Math.round(result.duration * 1000);
            } else if (lines.length) {
                let maxEnd = 0;
                for (let i = 0; i < lines.length; i++) if (lines[i].endMs > maxEnd) maxEnd = lines[i].endMs;
                duration = maxEnd + 2000;
            }
        }

        if (typeof normalizeLines === 'function') normalizeLines(lines);
        if (typeof updateFileUI === 'function') updateFileUI();
        if (typeof pushHistory === 'function') pushHistory();
        if (typeof renderTimeline === 'function') renderTimeline();
        if (typeof updateDisplay === 'function') updateDisplay();

        notify(
            `Loaded ${lines.length} lines from ${provLabel}${opts.replaced ? ' (previous lyrics replaced)' : ''}.`,
            'success',
            3800
        );
        return true;
    }

    // ── Editor Audio Resolution ──
    async function resolveEditorAudioFile() {
        if (typeof audioFullname !== 'undefined' && !audioFullname) {
            activeEditorAudioFile = null;
            return null;
        }
        if (typeof lastAudioFile !== 'undefined' && lastAudioFile) {
            activeEditorAudioFile = lastAudioFile;
            return lastAudioFile;
        }
        if (typeof audioFullname !== 'undefined' && audioFullname && typeof getFileFromDB === 'function') {
            try {
                const stored = await getFileFromDB('lastAudio');
                if (stored) {
                    lastAudioFile = stored;
                    activeEditorAudioFile = stored;
                    return stored;
                }
            } catch (_) {}
        }
        activeEditorAudioFile = null;
        return null;
    }

    function getSelectedAudioFile() {
        return customAudioFile || activeEditorAudioFile || null;
    }

    function setPreviewPlayerFile(file) {
        const player = el('tr-audio-player');
        if (!player) return;
        if (previewAudioUrl) {
            URL.revokeObjectURL(previewAudioUrl);
            previewAudioUrl = null;
        }
        previewAudioFile = file || null;
        if (file) {
            previewAudioUrl = URL.createObjectURL(file);
            player.src = previewAudioUrl;
            player.classList.remove('tr-hidden');
        } else {
            player.removeAttribute('src');
            player.load();
            player.classList.add('tr-hidden');
        }
    }

    function refreshAudioUI() {
        const f = getSelectedAudioFile();
        const activeBox = el('tr-audio-active');
        const nameEl = el('tr-audio-name');
        const subEl = el('tr-audio-sub');
        const clearBtn = el('tr-btn-clear-audio');
        const loadEdBtn = el('tr-btn-load-audio-editor');
        const dropEl = el('tr-dropzone');
        if (!activeBox) return;

        if (f) {
            activeBox.classList.remove('tr-hidden');
            nameEl.textContent = f.name || 'audio';
            const srcLabel = customAudioFile
                ? (customAudioSource === 'mic' ? 'Mic recording' : 'Custom file')
                : 'Editor audio';
            subEl.textContent = `${srcLabel} · ${formatBytes(f.size)}`;
            if (loadEdBtn) loadEdBtn.classList.toggle('tr-hidden', !customAudioFile);
            if (clearBtn) {
                clearBtn.textContent = activeEditorAudioFile ? 'Use Editor' : 'Clear';
                clearBtn.classList.toggle('tr-hidden', !customAudioFile);
            }
            if (dropEl) dropEl.querySelector('.tr-dropzone-main').textContent = 'Drop another file to override';
            if (previewAudioFile !== f || !previewAudioUrl) {
                setPreviewPlayerFile(f);
            }
        } else {
            activeBox.classList.add('tr-hidden');
            if (loadEdBtn) loadEdBtn.classList.add('tr-hidden');
            if (clearBtn) clearBtn.classList.add('tr-hidden');
            if (dropEl) dropEl.querySelector('.tr-dropzone-main').textContent = 'Drop audio/video file here or click to browse';
            setPreviewPlayerFile(null);
        }
        updateApplyButton();
    }

    function loadCustomAudioToEditor() {
        if (!customAudioFile) {
            notify('No custom audio or microphone recording selected.', 'info', 2500);
            return false;
        }
        if (typeof handleAudioFile !== 'function') {
            notify('Editor audio loader is unavailable.', 'error');
            return false;
        }
        const curName = (typeof audioFullname !== 'undefined' && audioFullname) ? audioFullname : '';
        const hasLoadedAudio = Boolean(curName) || Boolean(typeof audio !== 'undefined' && audio && audio.src);
        if (hasLoadedAudio) {
            const msg = curName
                ? `Replace the currently loaded audio ("${curName}") with "${customAudioFile.name}"?`
                : `Replace the currently loaded audio with "${customAudioFile.name}"?`;
            if (!confirm(msg)) return false;
        }
        const fileToLoad = customAudioFile;
        handleAudioFile(fileToLoad, false);
        activeEditorAudioFile = fileToLoad;
        customAudioFile = null;
        customAudioSource = null;
        if (el('tr-audio-input')) el('tr-audio-input').value = '';
        refreshAudioUI();
        notify(`Loaded "${fileToLoad.name}" into editor.`, 'success', 3200);
        return true;
    }

    // ── Microphone Recorder Helpers ──
    function fmtMicClock(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }

    function setMicStatus(msg, isError = false) {
        const statusEl = el('tr-mic-status');
        if (!statusEl) return;
        statusEl.textContent = msg || '';
        statusEl.classList.toggle('error', Boolean(isError));
    }

    function releaseMicStream() {
        if (micTimer) {
            clearInterval(micTimer);
            micTimer = null;
        }
        if (micStream) {
            micStream.getTracks().forEach((t) => t.stop());
            micStream = null;
        }
        if (el('tr-mic-btn')) el('tr-mic-btn').classList.remove('recording');
        if (el('tr-mic-label')) el('tr-mic-label').textContent = 'Record from Microphone';
        if (el('tr-mic-device')) el('tr-mic-device').disabled = false;
        if (el('tr-mic-refresh')) el('tr-mic-refresh').disabled = false;
    }

    function stopMicRecordingIfActive() {
        if (micRecorder && micRecorder.state === 'recording') {
            try { micRecorder.stop(); } catch (_) { releaseMicStream(); micRecorder = null; }
        }
    }

    async function refreshMicDevices(showFeedback = false) {
        const sel = el('tr-mic-device');
        if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
        try {
            const prev = sel.value;
            const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
            const options = [new Option('Default microphone', '')];
            devices.forEach((d, idx) => options.push(new Option(d.label || `Microphone ${idx + 1}`, d.deviceId)));
            sel.replaceChildren(...options);
            sel.value = devices.some((d) => d.deviceId === prev) ? prev : '';
            if (showFeedback) {
                setMicStatus(devices.length ? `${devices.length} microphone${devices.length === 1 ? '' : 's'} detected.` : 'No microphone devices detected.', !devices.length);
            }
        } catch (err) {
            if (showFeedback) setMicStatus(`Could not list microphones: ${err.message || err}`, true);
        }
    }

    function encodeMonoWav(audioBuffer) {
        const sampleRate = audioBuffer.sampleRate;
        const numSamples = audioBuffer.length;
        const numChannels = audioBuffer.numberOfChannels;

        // Mix down to mono Float32 for compact size and clean speech transcription
        const mono = new Float32Array(numSamples);
        for (let ch = 0; ch < numChannels; ch++) {
            const data = audioBuffer.getChannelData(ch);
            for (let i = 0; i < numSamples; i++) mono[i] += data[i];
        }
        if (numChannels > 1) {
            const inv = 1 / numChannels;
            for (let i = 0; i < numSamples; i++) mono[i] *= inv;
        }

        const dataBytes = numSamples * 2;
        const buffer = new ArrayBuffer(44 + dataBytes);
        const view = new DataView(buffer);
        const writeStr = (offset, str) => {
            for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
        };

        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataBytes, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);           // PCM chunk size
        view.setUint16(20, 1, true);            // PCM format
        view.setUint16(22, 1, true);            // 1 channel (mono)
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true); // byte rate
        view.setUint16(32, 2, true);            // block align
        view.setUint16(34, 16, true);           // bits per sample
        writeStr(36, 'data');
        view.setUint32(40, dataBytes, true);

        let offset = 44;
        for (let i = 0; i < numSamples; i++, offset += 2) {
            const s = Math.max(-1, Math.min(1, mono[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        }
        return new Blob([buffer], { type: 'audio/wav' });
    }

    async function blobToWavFile(blob, baseName) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        try {
            const arr = await blob.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(arr);
            const wavBlob = encodeMonoWav(audioBuf);
            return new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' });
        } catch (err) {
            console.warn('[mic] WAV conversion failed, using original blob:', err);
            return null;
        } finally {
            try { await ctx.close(); } catch (_) {}
        }
    }

    async function toggleMicRecording() {
        if (micStarting) return;
        if (micRecorder && micRecorder.state === 'recording') {
            if (el('tr-mic-label')) el('tr-mic-label').textContent = 'Finishing...';
            try { micRecorder.stop(); } catch (err) {
                setMicStatus(`Could not stop recording: ${err.message || err}`, true);
                releaseMicStream();
                micRecorder = null;
            }
            return;
        }

        if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            setMicStatus('Microphone requires HTTPS or http://localhost / http://127.0.0.1.', true);
            return;
        }
        if (typeof MediaRecorder === 'undefined') {
            setMicStatus('This browser does not support MediaRecorder.', true);
            return;
        }

        const myMicSeq = ++micSeq;
        micStarting = true;
        const deviceId = el('tr-mic-device') ? el('tr-mic-device').value : '';
        if (el('tr-mic-btn')) el('tr-mic-btn').disabled = true;
        if (el('tr-mic-device')) el('tr-mic-device').disabled = true;
        if (el('tr-mic-refresh')) el('tr-mic-refresh').disabled = true;
        setMicStatus('Requesting microphone access...');

        try {
            const audioConstraints = deviceId
                ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
            const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
            if (myMicSeq !== micSeq) {
                stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
                return;
            }
            micStream = stream;
            micStream.getTracks().forEach(track => {
                track.onended = () => {
                    if (micRecorder && micRecorder.state === 'recording') {
                        try { micRecorder.stop(); } catch (_) {}
                        setMicStatus('Microphone disconnected — recording stopped.', true);
                    }
                };
            });
            await refreshMicDevices(false);
            if (myMicSeq !== micSeq) {
                releaseMicStream();
                return;
            }
            if (el('tr-mic-device')) el('tr-mic-device').disabled = true;
            if (el('tr-mic-refresh')) el('tr-mic-refresh').disabled = true;

            const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
            const mimeType = preferred.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
            const rec = mimeType ? new MediaRecorder(micStream, { mimeType }) : new MediaRecorder(micStream);
            micRecorder = rec;
            micChunks = [];

            rec.ondataavailable = (evt) => {
                if (myMicSeq === micSeq && evt.data && evt.data.size > 0) micChunks.push(evt.data);
            };
            rec.onerror = (evt) => {
                setMicStatus(`Recording error: ${(evt.error && evt.error.message) || 'Unknown error'}`, true);
                micRecorder = null;
                micChunks = [];
                releaseMicStream();
            };
            rec.onstop = async () => {
                if (myMicSeq !== micSeq) { releaseMicStream(); return; }
                const actualMime = rec.mimeType || (micChunks[0] && micChunks[0].type) || 'audio/webm';
                const ext = actualMime.includes('ogg') ? 'ogg' : actualMime.includes('mp4') ? 'm4a' : actualMime.includes('wav') ? 'wav' : 'webm';
                const blob = new Blob(micChunks, { type: actualMime });
                micChunks = [];
                micRecorder = null;
                releaseMicStream();

                if (!blob.size) {
                    setMicStatus('Recording is empty. Check your microphone and retry.', true);
                    return;
                }
                const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                const baseName = `mic-recording-${stamp}`;
                setMicStatus('Finalizing recording...');

                // Skip heavy PCM WAV conversion for oversized clips to avoid ~400MB+ RAM spikes
                let recFile = blob.size <= MAX_WAV_CONVERT_BYTES ? await blobToWavFile(blob, baseName) : null;
                if (myMicSeq !== micSeq) return; // superseded by newer recording/clear
                if (!recFile) {
                    recFile = new File([blob], `${baseName}.${ext}`, { type: actualMime });
                }

                customAudioFile = recFile;
                customAudioSource = 'mic';
                if (el('tr-audio-input')) el('tr-audio-input').value = '';
                refreshAudioUI();
                setMicStatus(`Recording ready (${formatBytes(recFile.size)}). Click "To Editor" to replace editor audio.`);
            };

            rec.start(250);
            micStartedAt = Date.now();
            if (el('tr-mic-btn')) el('tr-mic-btn').classList.add('recording');
            if (el('tr-mic-label')) el('tr-mic-label').textContent = 'Stop Recording (00:00)';
            setMicStatus('Recording... click again to stop.');
            micTimer = setInterval(() => {
                const sec = (Date.now() - micStartedAt) / 1000;
                if (el('tr-mic-label')) el('tr-mic-label').textContent = `Stop Recording (${fmtMicClock(sec)})`;
            }, 250);
        } catch (err) {
            releaseMicStream();
            micRecorder = null;
            micChunks = [];
            const detail = err.name === 'NotAllowedError'
                ? 'Permission denied. Allow microphone access in browser settings.'
                : err.name === 'NotFoundError'
                    ? 'No microphone found. Connect a mic and retry.'
                    : err.name === 'NotReadableError'
                        ? 'Microphone is already in use by another app.'
                        : (err.message || err.name);
            setMicStatus(`Mic error: ${detail}`, true);
        } finally {
            micStarting = false;
            if (el('tr-mic-btn')) el('tr-mic-btn').disabled = false;
        }
    }

    // ── Timer & Status Helpers ──
    function startTimer() {
        const t0 = performance.now();
        if (el('tr-elapsed')) el('tr-elapsed').textContent = '0.0s';
        if (el('qt-prog-elapsed')) el('qt-prog-elapsed').textContent = '0.0s';
        clearInterval(timerInterval);
        timerInterval = setInterval(() => {
            const label = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
            if (el('tr-elapsed')) el('tr-elapsed').textContent = label;
            if (el('qt-prog-elapsed')) el('qt-prog-elapsed').textContent = label;
        }, 100);
        return t0;
    }

    function stopTimer() {
        clearInterval(timerInterval);
        timerInterval = null;
    }

    function setQuickWidgetVisible(show, state = 'busy', title = null) {
        const w = el('qt-progress-widget');
        if (!w) return;
        clearTimeout(quickHideTimer);
        w.classList.toggle('tr-hidden', !show);
        w.classList.remove('state-ok', 'state-warn', 'state-err');
        if (state === 'ok') w.classList.add('state-ok');
        else if (state === 'warn') w.classList.add('state-warn');
        else if (state === 'err') w.classList.add('state-err');

        const icon = el('qt-prog-icon');
        if (icon) {
            if (state === 'busy') icon.className = 'fas fa-spinner fa-spin qt-prog-icon';
            else if (state === 'ok') icon.className = 'fas fa-check-circle qt-prog-icon';
            else if (state === 'warn') icon.className = 'fas fa-triangle-exclamation qt-prog-icon';
            else if (state === 'err') icon.className = 'fas fa-times-circle qt-prog-icon';
        }
        if (title !== null && el('qt-prog-title')) {
            el('qt-prog-title').textContent = title;
        }
    }

    function scheduleQuickWidgetHide(delayMs = 2600) {
        clearTimeout(quickHideTimer);
        quickHideTimer = setTimeout(() => {
            if (!isRunning && el('qt-progress-widget')) {
                el('qt-progress-widget').classList.add('tr-hidden');
            }
        }, delayMs);
    }

    function setStatus(msg, state = 'idle') {
        const line = el('tr-status-line');
        const text = el('tr-status-text');
        if (text) text.textContent = msg;
        if (line) {
            line.className = 'tr-status-line' + (state === 'ok' ? ' ok' : state === 'warn' ? ' warn' : state === 'err' ? ' err' : '');
        }
        const qtText = el('qt-prog-status');
        if (qtText) {
            qtText.textContent = msg;
            qtText.title = msg;
        }
    }

    function setProgress(pct, indeterminate = false, visible = true) {
        const wrap = el('tr-progress-wrap');
        const bar = el('tr-progress-bar');
        if (wrap && bar) {
            wrap.classList.toggle('tr-hidden', !visible);
            bar.classList.toggle('indeterminate', indeterminate);
            bar.style.width = indeterminate ? '35%' : `${clampNum(pct, 0, 100, 0)}%`;
        }
        const qtBar = el('qt-prog-bar');
        if (qtBar) {
            qtBar.classList.toggle('indeterminate', indeterminate && visible);
            qtBar.style.width = !visible ? '100%' : (indeterminate ? '35%' : `${clampNum(pct, 0, 100, 0)}%`);
        }
    }

    function setRunningUI(running) {
        isRunning = running;
        const runBtn = el('tr-btn-run');
        const runTopBtn = el('tr-btn-run-top');
        const abortBtn = el('tr-btn-abort');
        const abortTopBtn = el('tr-btn-abort-top');
        const resetBtn = el('tr-btn-reset');
        const qtAbortBtn = el('qt-prog-abort');
        const quickBtn = el('btn-quick-transcribe');
        if (runBtn) runBtn.disabled = running;
        if (resetBtn) resetBtn.disabled = running;
        ['tr-prov-cohere', 'tr-prov-whisperx', 'tr-prov-speechcpp', 'tr-prov-audiocpp', 'tr-cohere-url', 'tr-cohere-switch', 'tr-wx-url', 'tr-wx-apimode', 'tr-sc-url', 'tr-sc-model', 'tr-sc-refresh', 'tr-ac-url', 'tr-ac-model', 'tr-ac-refresh'].forEach((id) => {
            if (el(id)) el(id).disabled = running;
        });
        if (runTopBtn) {
            runTopBtn.disabled = running;
            runTopBtn.classList.toggle('tr-hidden', running);
        }
        if (abortBtn) {
            abortBtn.disabled = !running;
            abortBtn.textContent = 'Abort';
        }
        if (abortTopBtn) {
            abortTopBtn.disabled = !running;
            abortTopBtn.classList.toggle('tr-hidden', !running);
            abortTopBtn.innerHTML = '<i class="fas fa-stop"></i> Abort';
        }
        if (qtAbortBtn) {
            qtAbortBtn.disabled = !running;
            qtAbortBtn.classList.toggle('tr-hidden', !running);
            qtAbortBtn.innerHTML = '<i class="fas fa-stop"></i> Abort';
        }
        if (quickBtn) {
            quickBtn.classList.toggle('is-busy', running);
            quickBtn.title = running
                ? 'Transcribing... click to view progress / abort'
                : 'Quick Transcribe (Local API: Cohere / WhisperX / speech.cpp / audio.cpp) (B)';
            quickBtn.innerHTML = running
                ? '<i class="fas fa-spinner fa-spin"></i> <span>Transcribe</span>'
                : '<i class="fas fa-microphone"></i> <span>Transcribe</span>';
        }
        updateRunButtonLabel();
    }

    function updateRunButtonLabel() {
        let label;
        if (cfg.provider === 'cohere') {
            label = cfg.cohere.mode === 'align' ? 'Run Forced Alignment' : 'Run Transcription';
        } else if (cfg.provider === 'whisperx') {
            label = cfg.whisperx.task === 'translate' ? 'Run Translation' : 'Run Transcription';
        } else if (cfg.provider === 'audiocpp') {
            label = cfg.audiocpp.mode === 'align' ? 'Run Forced Alignment' : 'Run Transcription';
        } else {
            label = 'Run Transcription';
        }
        const runBtn = el('tr-btn-run');
        if (runBtn) runBtn.textContent = label;
        const runTopLabel = el('tr-btn-run-top-label');
        if (runTopLabel) runTopLabel.textContent = label;
    }

    // ── Health Checks & speech.cpp Model Discovery ──
    function parseSpeechCppModelsPayload(mData, baseUrl) {
        const info = {
            checked: true,
            baseUrl,
            version: '',
            recognition: null,
            hasDetection: false,
            detectionId: '',
            hasDiarization: false,
            diarizationId: '',
            hasEnhancement: false,
            enhancementId: '',
            genericModels: [],
        };
        const items = isPlainObj(mData) && Array.isArray(mData.data) ? mData.data : [];
        for (const item of items) {
            if (!isPlainObj(item) || typeof item.id !== 'string' || !item.id.trim()) continue;
            const id = item.id.trim();
            if (!info.version && typeof item.version === 'string') info.version = item.version;
            const sp = isPlainObj(item.speech) ? item.speech : null;
            if (!sp || typeof sp.task !== 'string') {
                info.genericModels.push(id);
                continue;
            }
            if (sp.task === 'recognition') {
                const optionsMap = {};
                if (Array.isArray(sp.options)) {
                    for (const opt of sp.options) {
                        if (isPlainObj(opt) && typeof opt.name === 'string') optionsMap[opt.name] = opt;
                    }
                }
                info.recognition = {
                    id,
                    name: typeof sp.name === 'string' && sp.name ? sp.name : id,
                    architecture: typeof sp.architecture === 'string' ? sp.architecture : '',
                    weightType: typeof sp.weight_type === 'string' ? sp.weight_type : '',
                    device: typeof sp.device === 'string' ? sp.device : '',
                    sampleRate: Number.isFinite(Number(sp.sample_rate)) && Number(sp.sample_rate) > 0 ? Number(sp.sample_rate) : 16000,
                    languages: Array.isArray(sp.languages) ? sp.languages.filter((l) => typeof l === 'string') : [],
                    options: optionsMap,
                    defaults: isPlainObj(item.defaults) ? item.defaults : {},
                };
            } else if (sp.task === 'detection') {
                info.hasDetection = true;
                info.detectionId = id;
            } else if (sp.task === 'diarization') {
                info.hasDiarization = true;
                info.diarizationId = id;
            } else if (sp.task === 'enhancement') {
                info.hasEnhancement = true;
                info.enhancementId = id;
            }
        }
        return info;
    }

    function updateSpeechCppServerUI(info) {
        const sel = el('tr-sc-model');
        if (sel) {
            const prev = cfg.speechcpp.model || '';
            const autoLabel = info && info.recognition
                ? `Auto (${info.recognition.id})`
                : 'Auto (server active model)';
            const opts = [new Option(autoLabel, '')];
            const seen = new Set(['']);
            if (info && info.recognition && !seen.has(info.recognition.id)) {
                seen.add(info.recognition.id);
                opts.push(new Option(info.recognition.id, info.recognition.id));
            }
            if (info && Array.isArray(info.genericModels)) {
                for (const id of info.genericModels) {
                    if (!seen.has(id)) {
                        seen.add(id);
                        opts.push(new Option(id, id));
                    }
                }
            }
            if (prev && !seen.has(prev)) {
                opts.push(new Option(`${prev} (saved)`, prev));
            }
            sel.replaceChildren(...opts);
            sel.value = prev;
        }

        const box = el('tr-sc-server-info');
        if (!box) return;
        if (!info || !info.checked) {
            box.classList.add('tr-hidden');
            box.innerHTML = '';
            return;
        }

        box.classList.remove('tr-hidden');
        if (info.recognition) {
            const rec = info.recognition;
            const metaParts = [rec.weightType, rec.device].filter(Boolean).join(' · ');
            const hasTs = Boolean(rec.options.timestamps);
            const hasSpk = Boolean(info.hasDiarization || rec.options.speakers);
            const tags = [
                `<span class="tr-server-tag${hasTs ? '' : ' muted'}">${hasTs ? 'Timestamps ✓' : 'Untimed text'}</span>`,
                `<span class="tr-server-tag${info.hasDetection ? '' : ' muted'}">${info.hasDetection ? 'VAD ✓' : 'No VAD'}</span>`,
            ];
            if (hasSpk) tags.push('<span class="tr-server-tag">Diarize ✓</span>');
            if (info.hasEnhancement) tags.push('<span class="tr-server-tag">Enhance ✓</span>');
            box.innerHTML = `<span class="tr-mono" style="font-weight:600;">${esc(rec.id)}</span>` +
                (metaParts ? `<span style="color:var(--text-muted);">(${esc(metaParts)})</span>` : '') +
                tags.join('');
        } else if (info.genericModels.length) {
            box.innerHTML = `<span>${info.genericModels.length} OpenAI-compatible model${info.genericModels.length === 1 ? '' : 's'} listed.</span>`;
        } else {
            box.innerHTML = `<span style="color:#fde68a;">No recognition model loaded yet. Pass an ASR model to <code class="tr-code-inline">speech serve</code> or pick one at <code class="tr-code-inline">${esc(info.baseUrl)}/</code>.</span>`;
        }
    }

    async function probeSpeechCppServer(base, signal) {
        const headers = speechCppHeaders();
        const [mOutcome, hOutcome] = await Promise.allSettled([
            fetch(`${base}/v1/models`, { headers, signal, cache: 'no-store' }),
            fetch(`${base}/health`, { headers, signal, cache: 'no-store' }),
        ]);

        if (mOutcome.status === 'rejected' && hOutcome.status === 'rejected') {
            throw mOutcome.reason || hOutcome.reason;
        }

        let mRes = mOutcome.status === 'fulfilled' ? mOutcome.value : null;
        let hRes = hOutcome.status === 'fulfilled' ? hOutcome.value : null;
        let mData = null;

        if (mRes) {
            const mCt = mRes.headers.get('content-type') || '';
            const body = mCt.includes('json') ? await mRes.json().catch(() => null) : await mRes.text().catch(() => '');
            if (!mRes.ok) {
                throw new Error(extractApiError(body, mRes.status));
            }
            if (!isPlainObj(body)) {
                throw new Error(`Not speech.cpp /v1/models JSON (HTTP ${mRes.status})`);
            }
            mData = body;
        } else if (hRes) {
            const hCt = hRes.headers.get('content-type') || '';
            const hBody = hCt.includes('json') ? await hRes.json().catch(() => null) : await hRes.text().catch(() => '');
            if (!hRes.ok || !isPlainObj(hBody) || hBody.status !== 'ok') {
                throw new Error(extractApiError(hBody, hRes.status));
            }
            mData = { data: [] };
        }

        return parseSpeechCppModelsPayload(mData, base);
    }

    function parseAudioCppModelsPayload(mData, baseUrl, hData = null) {
        const info = {
            checked: true,
            baseUrl,
            version: isPlainObj(hData) && typeof hData.version === 'string' ? hData.version : '',
            models: [],
            asrModels: [],
            alignModels: [],
            modelsError: '',
        };
        const items = isPlainObj(mData) && Array.isArray(mData.data) ? mData.data : [];
        for (const item of items) {
            if (!isPlainObj(item) || typeof item.id !== 'string' || !item.id.trim()) continue;
            const id = item.id.trim();
            const task = typeof item.task === 'string' ? item.task.trim().toLowerCase() : '';
            const family = typeof item.family === 'string' ? item.family.trim() : '';
            const device = typeof item.device === 'string' ? item.device.trim() : (typeof item.backend === 'string' ? item.backend.trim() : '');
            const loaded = item.loaded !== undefined ? Boolean(item.loaded) : (item.status === 'loaded');
            const entry = { id, task, family, device, loaded };
            info.models.push(entry);
            const isAlign = task === 'align' || task === 'alignment' || task === 'forced_align' || task === 'forced_alignment' ||
                (!task && /align/i.test(`${id} ${family}`));
            const isAsr = !isAlign && (task === 'asr' || task === 'transcription' || task === 'transcribe' || task === 'stt' ||
                (!task && /asr|whisper|parakeet|nemotron|cohere|gigaam|sensevoice|moonshine|vibevoice/i.test(`${id} ${family}`)));
            if (isAlign) info.alignModels.push(entry);
            if (isAsr) info.asrModels.push(entry);
        }
        return info;
    }

    function getAudioCppModeModels(info) {
        if (!info) return [];
        const isAlign = cfg.audiocpp.mode === 'align';
        const specific = isAlign ? info.alignModels : info.asrModels;
        if (Array.isArray(specific) && specific.length) return specific;
        return Array.isArray(info.models) ? info.models : [];
    }

    function updateAudioCppServerUI(info) {
        const isAlign = cfg.audiocpp.mode === 'align';
        const lbl = el('tr-ac-model-label');
        if (lbl) lbl.innerHTML = `${isAlign ? 'Align Model' : 'ASR Model'} <span style="font-weight:400; opacity:0.7;">(GET /v1/models)</span>`;

        const sel = el('tr-ac-model');
        if (sel) {
            const prev = cfg.audiocpp.model || '';
            const primaryList = getAudioCppModeModels(info);
            const firstAuto = primaryList.length ? primaryList[0].id : '';
            const autoLabel = firstAuto
                ? `Auto (${firstAuto})`
                : (isAlign ? 'Auto (first align model)' : 'Auto (first ASR model)');
            const opts = [new Option(autoLabel, '')];
            const seen = new Set(['']);
            for (const m of primaryList) {
                if (seen.has(m.id)) continue;
                seen.add(m.id);
                const meta = [m.family || m.task, m.loaded ? 'loaded' : ''].filter(Boolean).join(' · ');
                opts.push(new Option(meta ? `${m.id} (${meta})` : m.id, m.id));
            }
            // Show remaining models at the bottom so custom task names stay selectable
            if (info && Array.isArray(info.models)) {
                for (const m of info.models) {
                    if (seen.has(m.id)) continue;
                    seen.add(m.id);
                    const tag = m.task || m.family || 'other';
                    opts.push(new Option(`${m.id} (${tag})`, m.id));
                }
            }
            if (prev && !seen.has(prev)) {
                opts.push(new Option(`${prev} (saved)`, prev));
            }
            sel.replaceChildren(...opts);
            sel.value = prev;
        }

        const box = el('tr-ac-server-info');
        if (!box) return;
        if (!info || !info.checked) {
            box.classList.add('tr-hidden');
            box.innerHTML = '';
            return;
        }
        box.classList.remove('tr-hidden');
        if (info.modelsError) {
            box.innerHTML = `<span style="color:#fde68a;">/v1/models error: ${esc(info.modelsError)}</span>`;
            return;
        }
        const specificList = isAlign ? (info.alignModels || []) : (info.asrModels || []);
        if (specificList.length) {
            const first = specificList.find((m) => m.id === cfg.audiocpp.model) || specificList[0];
            const metaParts = [first.family, first.device].filter(Boolean).join(' · ');
            const countLabel = isAlign ? `${specificList.length} Align` : `${specificList.length} ASR`;
            const tags = [
                `<span class="tr-server-tag">${countLabel}</span>`,
                `<span class="tr-server-tag${first.loaded ? '' : ' muted'}">${first.loaded ? 'Loaded' : 'Lazy'}</span>`,
            ];
            box.innerHTML = `<span class="tr-mono" style="font-weight:600;">${esc(first.id)}</span>` +
                (metaParts ? `<span style="color:var(--text-muted);">(${esc(metaParts)})</span>` : '') +
                tags.join('');
        } else if (info.models && info.models.length) {
            const wantedTask = isAlign ? 'align' : 'asr';
            box.innerHTML = `<span>${info.models.length} model${info.models.length === 1 ? '' : 's'} configured (none tagged <code class="tr-code-inline">task: "${wantedTask}"</code>).</span>`;
        } else {
            box.innerHTML = `<span style="color:#fde68a;">No models listed by <code class="tr-code-inline">${esc(info.baseUrl)}/v1/models</code>. Configure models in <code class="tr-code-inline">server.json</code>.</span>`;
        }
    }

    async function probeAudioCppServer(base, signal) {
        const headers = audioCppHeaders();
        const [mOutcome, hOutcome] = await Promise.allSettled([
            fetch(`${base}/v1/models`, { headers, signal, cache: 'no-store' }),
            fetch(`${base}/health`, { headers, signal, cache: 'no-store' }),
        ]);

        if (mOutcome.status === 'rejected' && hOutcome.status === 'rejected') {
            throw mOutcome.reason || hOutcome.reason;
        }

        const mRes = mOutcome.status === 'fulfilled' ? mOutcome.value : null;
        const hRes = hOutcome.status === 'fulfilled' ? hOutcome.value : null;
        let hData = null;
        if (hRes && hRes.ok) {
            const hCt = hRes.headers.get('content-type') || '';
            if (hCt.includes('json')) hData = await hRes.json().catch(() => null);
        }

        if (mRes) {
            const mCt = mRes.headers.get('content-type') || '';
            const body = mCt.includes('json') ? await mRes.json().catch(() => null) : await mRes.text().catch(() => '');
            if (!mRes.ok) {
                if (hRes && hRes.ok) {
                    const info = parseAudioCppModelsPayload({ data: [] }, base, hData);
                    info.modelsError = extractApiError(body, mRes.status);
                    return info;
                }
                throw new Error(extractApiError(body, mRes.status));
            }
            if (!isPlainObj(body)) {
                throw new Error(`Not audio.cpp /v1/models JSON (HTTP ${mRes.status})`);
            }
            return parseAudioCppModelsPayload(body, base, hData);
        }

        if (hRes && hRes.ok) {
            const info = parseAudioCppModelsPayload({ data: [] }, base, hData);
            info.modelsError = mOutcome.reason ? String(mOutcome.reason.message || mOutcome.reason) : 'Request failed';
            return info;
        }
        throw (mOutcome.reason || new Error('audio.cpp health check failed'));
    }

    async function fetchCohereHealth(base, signal) {
        const res = await fetch(`${base}/health`, { headers: cohereHeaders(), signal });
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('json')) throw new Error(`NOT_JSON:${res.status}`);
        return { res, data: await res.json() };
    }

    async function checkHealth(syncDropdown = false) {
        const seq = ++healthSeq;
        const pill = el('tr-health-pill');
        const dot = el('tr-health-dot');
        const label = el('tr-health-text');
        if (!pill || !dot || !label) return false;

        dot.className = 'tr-dot busy';
        pill.className = 'tr-health-pill';
        label.textContent = 'Checking API...';
        pill.title = 'Click to re-check API health';

        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 10000);

        try {
            if (cfg.provider === 'cohere') {
                const base = normalizeUrl(cfg.cohere.url, 'http://127.0.0.1:8000');
                let out;
                try {
                    out = await fetchCohereHealth(base, ctrl.signal);
                } catch (e) {
                    if (!/\/api$/.test(base) && String(e.message).startsWith('NOT_JSON')) {
                        out = await fetchCohereHealth(`${base}/api`, ctrl.signal);
                        if (seq !== healthSeq) return false;
                        cfg.cohere.url = `${base}/api`;
                        if (el('tr-cohere-url')) el('tr-cohere-url').value = cfg.cohere.url;
                        saveCfg();
                    } else {
                        throw e;
                    }
                }
                if (seq !== healthSeq) return false;
                const { res, data } = out;
                if (!res.ok) throw new Error(extractApiError(data, res.status));

                const isUp = data.status === 'ready' || data.status === 'ok';
                const activeModel = data.model || data.active_model;
                if (isUp && activeModel) {
                    const short = String(activeModel).split('/').pop();
                    dot.className = 'tr-dot ok';
                    pill.className = 'tr-health-pill ok';
                    label.textContent = `${data.offline ? 'Offline' : 'Online'} · ${short} (${data.device || '?'})`;
                    if (syncDropdown && el('tr-cohere-model')) {
                        const sel = el('tr-cohere-model');
                        if (Array.from(sel.options).some(o => o.value === activeModel)) {
                            sel.value = activeModel;
                            cfg.cohere.model = activeModel;
                            saveCfg();
                        }
                    }
                    return true;
                } else if (isUp) {
                    dot.className = 'tr-dot busy';
                    label.textContent = 'Connected · no model';
                    return true;
                } else if (data.status === 'loading') {
                    dot.className = 'tr-dot busy';
                    label.textContent = 'Loading model...';
                    return false;
                } else {
                    dot.className = 'tr-dot err';
                    pill.className = 'tr-health-pill err';
                    label.textContent = 'Model error';
                    pill.title = data.last_error || 'Cohere model error';
                    return false;
                }
            } else if (cfg.provider === 'whisperx') {
                const base = normalizeUrl(cfg.whisperx.url, 'http://127.0.0.1:8765');
                const [hRes, mRes] = await Promise.all([
                    fetch(`${base}/api/health`, { signal: ctrl.signal, cache: 'no-store' }),
                    fetch(`${base}/api/models`, { signal: ctrl.signal, cache: 'no-store' }).catch(() => null),
                ]);
                if (seq !== healthSeq) return false;
                const hCt = hRes.headers.get('content-type') || '';
                if (!hCt.includes('json')) throw new Error(`Not WhisperX API JSON (HTTP ${hRes.status})`);
                const health = await hRes.json();
                if (!hRes.ok || health.status !== 'ok') throw new Error(health.detail || 'Health check failed');

                if (mRes && mRes.ok) {
                    const mData = await mRes.json().catch(() => null);
                    if (mData && Array.isArray(mData.models) && mData.models.length && el('tr-wx-model')) {
                        const sel = el('tr-wx-model');
                        const prev = cfg.whisperx.model;
                        sel.replaceChildren(...mData.models.map((name) => {
                            const o = document.createElement('option');
                            o.value = name;
                            const cached = mData.cache && mData.cache[name] && mData.cache[name].downloaded;
                            o.textContent = cached ? `${name} (cached)` : name;
                            return o;
                        }));
                        sel.value = mData.models.includes(prev) ? prev : (mData.models.includes('small') ? 'small' : mData.models[0]);
                        cfg.whisperx.model = sel.value;
                        saveCfg();
                    }
                }

                const dev = health.cuda_available ? 'CUDA' : 'CPU';
                const ver = health.whisperx_version ? `v${health.whisperx_version}` : 'ready';
                dot.className = 'tr-dot ok';
                pill.className = 'tr-health-pill ok';
                label.textContent = `Online · WhisperX ${ver} (${dev})`;
                pill.title = `Python ${health.python || '?'} · PyTorch ${health.torch_version || '?'} · ${health.cuda_available ? (health.cuda_device || 'CUDA') : 'CPU'}`;
                return true;
            } else if (cfg.provider === 'speechcpp') {
                const base = normalizeSpeechCppUrl(cfg.speechcpp.url);
                const info = await probeSpeechCppServer(base, ctrl.signal);
                if (seq !== healthSeq) return false;
                speechCppServerInfo = info;
                updateSpeechCppServerUI(info);

                if (info.recognition) {
                    const rec = info.recognition;
                    const devPart = rec.device ? ` (${rec.device})` : '';
                    dot.className = 'tr-dot ok';
                    pill.className = 'tr-health-pill ok';
                    label.textContent = `Online · ${rec.id}${devPart}`;
                    const extras = [];
                    if (info.version) extras.push(`speech.cpp v${info.version}`);
                    if (rec.weightType) extras.push(rec.weightType);
                    if (info.hasDetection) extras.push(`VAD: ${info.detectionId}`);
                    if (info.hasDiarization) extras.push(`Diarizer: ${info.diarizationId}`);
                    if (info.hasEnhancement) extras.push(`Enhancer: ${info.enhancementId}`);
                    pill.title = extras.length ? extras.join(' · ') : `speech.cpp · ${rec.id}`;
                    return true;
                } else if (info.genericModels.length) {
                    dot.className = 'tr-dot ok';
                    pill.className = 'tr-health-pill ok';
                    label.textContent = `Online · ${info.genericModels[0]}`;
                    pill.title = `OpenAI-compatible endpoint (${info.genericModels.length} model(s))`;
                    return true;
                } else {
                    dot.className = 'tr-dot busy';
                    pill.className = 'tr-health-pill';
                    label.textContent = 'Connected · no ASR model';
                    pill.title = `speech.cpp is running without a recognition model. Run: ${getSpeechCppServeCommand()}`;
                    return false;
                }
            } else if (cfg.provider === 'audiocpp') {
                const base = normalizeAudioCppUrl(cfg.audiocpp.url);
                const info = await probeAudioCppServer(base, ctrl.signal);
                if (seq !== healthSeq) return false;
                audioCppServerInfo = info;
                updateAudioCppServerUI(info);

                if (info.modelsError) {
                    dot.className = 'tr-dot busy';
                    pill.className = 'tr-health-pill';
                    label.textContent = 'Connected · /v1/models error';
                    pill.title = info.modelsError;
                    return false;
                }
                const modeModels = getAudioCppModeModels(info);
                const picked = (modeModels.find((m) => m.id === cfg.audiocpp.model))
                    || (info.models && info.models.find((m) => m.id === cfg.audiocpp.model))
                    || modeModels[0]
                    || null;
                if (picked) {
                    dot.className = 'tr-dot ok';
                    pill.className = 'tr-health-pill ok';
                    const devPart = picked.device ? ` (${picked.device})` : '';
                    label.textContent = `Online · ${picked.id}${devPart}`;
                    const extras = ['audio.cpp'];
                    if (info.version) extras.push(`v${info.version}`);
                    if (picked.family) extras.push(picked.family);
                    extras.push(`${info.models.length} model(s)`);
                    pill.title = extras.join(' · ');
                    return true;
                } else {
                    dot.className = 'tr-dot busy';
                    pill.className = 'tr-health-pill';
                    label.textContent = 'Connected · no models';
                    pill.title = `audio.cpp is running with no models listed. Configure models in server.json and run: ${getAudioCppServeCommand()}`;
                    return false;
                }
            }
        } catch (e) {
            if (seq !== healthSeq) return false;
            dot.className = 'tr-dot err';
            pill.className = 'tr-health-pill err';
            label.textContent = 'API Offline (retry)';
            let msg;
            if (e && e.name === 'AbortError') {
                msg = 'Timed out after 10s. Is the local server running?';
            } else if (e instanceof TypeError) {
                msg = cfg.provider === 'speechcpp'
                    ? buildSpeechCppConnectError(normalizeSpeechCppUrl(cfg.speechcpp.url))
                    : (cfg.provider === 'audiocpp'
                        ? buildAudioCppConnectError(normalizeAudioCppUrl(cfg.audiocpp.url))
                        : 'Cannot reach server or blocked by CORS.');
            } else {
                msg = String(e.message || e);
            }
            pill.title = msg;
            return false;
        } finally {
            clearTimeout(timeout);
        }
    }

    async function switchCohereModel() {
        if (isRunning) {
            notify('Cannot switch models while a transcription job is running.', 'warning');
            return;
        }
        const targetModel = el('tr-cohere-model').value;
        const base = normalizeUrl(cfg.cohere.url, 'http://127.0.0.1:8000');
        const btn = el('tr-cohere-switch');
        btn.disabled = true;
        setStatus(`Switching model to ${targetModel.split('/').pop()}...`);
        setProgress(0, true, true);
        const t0 = startTimer();
        const swCtrl = new AbortController();
        const swTimer = setTimeout(() => swCtrl.abort(), 120000);
        try {
            const res = await fetch(`${base}/models/switch`, {
                method: 'POST',
                headers: cohereHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ model: targetModel }),
                signal: swCtrl.signal,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(extractApiError(data, res.status));
            const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
            if (data.fallback_used) {
                if (data.model && el('tr-cohere-model')) {
                    if (Array.from(el('tr-cohere-model').options).some(o => o.value === data.model)) {
                        el('tr-cohere-model').value = data.model;
                    }
                    cfg.cohere.model = data.model;
                    saveCfg();
                }
                setStatus(`Auto-fallback to ${(data.model || '').split('/').pop()} on ${data.device} (${elapsed}s).`, 'warn');
            } else {
                cfg.cohere.model = data.model || targetModel;
                saveCfg();
                setStatus(`Loaded ${(data.model || targetModel).split('/').pop()} on ${data.device} (${elapsed}s).`, 'ok');
            }
            checkHealth(true);
        } catch (err) {
            const msg = err && err.name === 'AbortError' ? 'Model switch timed out after 120s.' : err.message;
            setStatus(`Model switch error: ${msg}`, 'err');
            notify(msg, 'error', 4500);
        } finally {
            clearTimeout(swTimer);
            stopTimer();
            setProgress(0, false, false);
            btn.disabled = false;
        }
    }

    // ── Normalize API Payloads ──
    function normalizeCohereResult(data, file, fallbackMode) {
        const safeData = isPlainObj(data) ? data : {};
        const words = Array.isArray(safeData.words)
            ? safeData.words.filter(isPlainObj).map((w) => ({
                word: String(w.word || w.text || '').trim(),
                start: Number.isFinite(Number(w.start)) ? Number(w.start) : 0,
                end: Number.isFinite(Number(w.end)) ? Number(w.end) : (Number.isFinite(Number(w.start)) ? Number(w.start) : 0),
            })).filter((w) => w.word)
            : [];
        const warnings = [];
        if (safeData.model_fallback) {
            const fbModel = isPlainObj(safeData.model_fallback) ? (safeData.model_fallback.fallback_model || safeData.model) : safeData.model;
            const fbReason = isPlainObj(safeData.model_fallback) ? (safeData.model_fallback.reason || 'memory limit') : 'auto-fallback';
            warnings.push(`Model auto-fallback to ${fbModel} (${fbReason}).`);
        } else if (safeData.alignment_error) {
            warnings.push(`Alignment warning: ${safeData.alignment_error}`);
        }
        return {
            provider: 'cohere',
            mode: safeData.mode || fallbackMode || 'transcribe',
            model: safeData.model || cfg.cohere.model,
            device: safeData.device || '',
            filename: safeData.filename || (file && file.name) || 'audio',
            language: safeData.language || cfg.cohere.language || 'auto',
            duration: Number.isFinite(Number(safeData.duration)) ? Number(safeData.duration) : 0,
            text: typeof safeData.text === 'string' ? safeData.text : words.map((w) => w.word).join(' '),
            words,
            segments: [],
            warnings,
            raw: safeData,
        };
    }

    function normalizeWhisperXResult(res, file) {
        const safeRes = isPlainObj(res) ? res : {};
        const rawSegments = Array.isArray(safeRes.segments) ? safeRes.segments.filter(isPlainObj) : [];
        const flatSortedWords = Array.isArray(safeRes.words)
            ? safeRes.words.filter(w => isPlainObj(w) && Number.isFinite(Number(w.start))).slice().sort((a, b) => Number(a.start) - Number(b.start))
            : [];
        let flatCursor = 0;
        const flatWords = [];
        const pushNormWord = (w, fallbackStart, speaker) => {
            if (!isPlainObj(w)) return null;
            const txt = String(w.word || w.text || '').trim();
            if (!txt) return null;
            const hasStart = w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start));
            const hasEnd = w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end));
            const ws = hasStart ? Number(w.start) : fallbackStart;
            const we = hasEnd ? Number(w.end) : ws;
            const obj = { word: txt, start: ws, end: we, speaker: speaker || '' };
            const hasScore = w.score !== undefined && w.score !== null && w.score !== '' && typeof w.score !== 'boolean' && Number.isFinite(Number(w.score));
            if (hasScore) {
                obj.confidence = Math.round(Number(w.score) * 100);
                obj.score = Number(w.score);
            }
            return obj;
        };

        const normSegments = rawSegments.map((seg, idx) => {
            const segStart = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
            const segEnd = Number.isFinite(Number(seg.end)) ? Number(seg.end) : segStart;
            const speaker = seg.speaker || seg.speaker_id || '';
            let segWords = Array.isArray(seg.words) ? seg.words : [];

            // Assign each flat v1 word to at most one segment (prevents boundary duplication & gap loss)
            if (!segWords.length && flatSortedWords.length) {
                const nextSeg = rawSegments[idx + 1];
                const nextStart = nextSeg && Number.isFinite(Number(nextSeg.start)) ? Number(nextSeg.start) : Infinity;
                const upper = idx === rawSegments.length - 1 ? Infinity : Math.min(segEnd, nextStart);
                const assigned = [];
                while (flatCursor < flatSortedWords.length) {
                    const at = Number(flatSortedWords[flatCursor].start);
                    if (at < upper || (idx === rawSegments.length - 1 && at <= segEnd + 0.001)) {
                        assigned.push(flatSortedWords[flatCursor++]);
                    } else {
                        break;
                    }
                }
                segWords = assigned;
            }

            const normWords = [];
            for (const w of segWords) {
                const obj = pushNormWord(w, segStart, speaker);
                if (!obj) continue;
                normWords.push(obj);
                flatWords.push(obj);
            }

            return {
                start: segStart,
                end: segEnd,
                text: String(seg.text || '').trim(),
                words: normWords,
                speaker,
            };
        });

        // If no segments returned but flat words exist (preserving score/confidence)
        if (!flatWords.length && Array.isArray(safeRes.words)) {
            for (const w of safeRes.words) {
                const obj = pushNormWord(w, 0, '');
                if (obj) flatWords.push(obj);
            }
        }

        const warnings = Array.isArray(safeRes.warnings) ? safeRes.warnings.slice() : [];
        if (safeRes.fallback_used && safeRes.requested_model && safeRes.requested_model !== safeRes.model) {
            warnings.unshift(`Auto-fallback: ${safeRes.requested_model} → ${safeRes.model} (${safeRes.device || ''}).`);
        }

        return {
            provider: 'whisperx',
            mode: res.task || cfg.whisperx.task || 'transcribe',
            model: res.model || cfg.whisperx.model,
            device: res.device || '',
            filename: res.source_file || (file && file.name) || 'audio',
            language: res.output_language || res.source_language || res.language || 'auto',
            duration: Number(res.duration) || 0,
            text: res.text || normSegments.map((s) => s.text).join('\n'),
            words: flatWords,
            segments: normSegments,
            warnings,
            raw: res,
        };
    }

    // ── speech.cpp Payload & Audio Helpers ──
    function speakerIndexToLabel(n) {
        if (!Number.isFinite(n) || n < 0) return '';
        let x = Math.floor(n);
        let s = '';
        while (x >= 0) {
            s = String.fromCharCode(65 + (x % 26)) + s;
            x = Math.floor(x / 26) - 1;
        }
        return s;
    }

    function tokensToSpeechWords(tokens) {
        if (!Array.isArray(tokens) || !tokens.length) return [];
        const groups = [];
        let prevLastChar = '';
        for (const tok of tokens) {
            if (!isPlainObj(tok)) continue;
            const raw = typeof tok.text === 'string' ? tok.text : (typeof tok.word === 'string' ? tok.word : '');
            if (!raw) continue;
            const chars = Array.from(raw);
            const firstCh = chars[0] || '';
            const s = Number.isFinite(Number(tok.start)) ? Number(tok.start) : 0;
            const e = Number.isFinite(Number(tok.end)) ? Math.max(s, Number(tok.end)) : s;
            const startsWord = !groups.length ||
                /^\s/u.test(firstCh) ||
                SPEECH_UNSPACED_RE.test(firstCh) ||
                Boolean(prevLastChar && SPEECH_UNSPACED_RE.test(prevLastChar));
            if (startsWord) {
                groups.push({ start: s, end: e, text: raw });
            } else {
                groups[groups.length - 1].end = Math.max(groups[groups.length - 1].end, e);
                groups[groups.length - 1].text += raw;
            }
            prevLastChar = chars[chars.length - 1] || '';
        }
        return groups
            .map((g) => ({ word: g.text.replace(/^\s+/u, '').trim(), start: g.start, end: g.end }))
            .filter((w) => w.word.length > 0);
    }

    function joinSpeechText(a, b) {
        if (!a) return b || '';
        if (!b) return a;
        const aChars = Array.from(a);
        const bChars = Array.from(b);
        const lastA = aChars[aChars.length - 1] || '';
        const firstB = bChars[0] || '';
        if (/\s$/u.test(a) || /^\s/u.test(b) || SPEECH_UNSPACED_RE.test(lastA) || SPEECH_UNSPACED_RE.test(firstB)) {
            return a + b;
        }
        return `${a} ${b}`;
    }

    function inspectWavHeader(headerBuf, totalFileSize) {
        if (!headerBuf || headerBuf.byteLength < 44) return { valid: false };
        const view = new DataView(headerBuf);
        const tag = (at) => String.fromCharCode(
            view.getUint8(at),
            view.getUint8(at + 1),
            view.getUint8(at + 2),
            view.getUint8(at + 3)
        );
        if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return { valid: false };

        const totalBytes = Number.isFinite(totalFileSize) && totalFileSize > 0 ? totalFileSize : view.byteLength;
        const riffSize = view.getUint32(4, true);
        if (riffSize < 36 || 8 + riffSize !== totalBytes) return { valid: false };

        let fmt = null;
        for (let at = 12; at + 8 <= view.byteLength; ) {
            const id = tag(at);
            const size = view.getUint32(at + 4, true);
            const pad = size & 1;
            const step = 8 + size + pad;
            // Reject truncated/placeholder chunks (e.g. streamed TTS WAVs) so we re-encode cleanly
            if (step <= 0 || at + step > totalBytes) return { valid: false };

            if (id === 'fmt ' && size >= 16 && at + 24 <= view.byteLength) {
                const rawCode = view.getUint16(at + 8, true);
                const channels = view.getUint16(at + 10, true);
                const sampleRate = view.getUint32(at + 12, true);
                const bitsPerSample = view.getUint16(at + 22, true);
                let effCode = rawCode;
                if (rawCode === 0xFFFE && size >= 40 && at + 34 <= view.byteLength) {
                    effCode = view.getUint16(at + 32, true);
                }
                const supportedPcm = effCode === 1 && (bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32);
                const supportedFloat = effCode === 3 && bitsPerSample === 32;
                if ((!supportedPcm && !supportedFloat) || channels === 0 || sampleRate === 0) {
                    return { valid: false };
                }
                fmt = { channels, sampleRate, bitsPerSample };
            } else if (id === 'data') {
                if (!fmt || size === 0) return { valid: false };
                // Only pass raw WAV through when `data` ends cleanly at EOF (no uninspected trailing chunk)
                if (at + step !== totalBytes) return { valid: false };
                const bytesPerFrame = fmt.channels * (fmt.bitsPerSample / 8);
                if (bytesPerFrame <= 0 || size % bytesPerFrame !== 0) return { valid: false };
                const durationSec = size / (bytesPerFrame * fmt.sampleRate);
                return { valid: true, ...fmt, durationSec };
            }
            at += step;
        }
        return { valid: false };
    }

    function encodePcm16MonoWavBlob(samples, sampleRate) {
        const numSamples = samples.length;
        const dataBytes = numSamples * 2;
        const buffer = new ArrayBuffer(44 + dataBytes);
        const view = new DataView(buffer);
        const writeStr = (offset, str) => {
            for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataBytes, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, dataBytes, true);

        let offset = 44;
        for (let i = 0; i < numSamples; i++, offset += 2) {
            const s = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(offset, Math.round(s * 32767), true);
        }
        return new Blob([buffer], { type: 'audio/wav' });
    }

    function cutSpeechPieces(samples, sampleRate, maxWavBytes = MAX_SPEECHCPP_WAV_BYTES) {
        const maxSamples = Math.max(sampleRate, Math.floor((maxWavBytes - 44) / 2));
        if (samples.length <= maxSamples) {
            return [{ samples, startSec: 0 }];
        }
        const windowSamples = Math.min(Math.round(8 * sampleRate), maxSamples >> 1);
        const frameSamples = Math.max(1, Math.round(0.1 * sampleRate));
        const pieces = [];
        let cursor = 0;
        while (cursor < samples.length) {
            const rem = samples.length - cursor;
            if (rem <= maxSamples) {
                pieces.push({ samples: samples.subarray(cursor), startSec: cursor / sampleRate });
                break;
            }
            const endLimit = cursor + maxSamples;
            const searchFrom = Math.max(cursor + frameSamples, endLimit - windowSamples);
            let bestCut = endLimit;
            let quietest = Infinity;
            for (let from = searchFrom; from + frameSamples <= endLimit; from += frameSamples) {
                let energy = 0;
                for (let i = from; i < from + frameSamples; i++) {
                    const v = samples[i];
                    energy += v * v;
                }
                if (energy < quietest) {
                    quietest = energy;
                    bestCut = from + (frameSamples >> 1);
                }
            }
            if (bestCut <= cursor) bestCut = endLimit;
            pieces.push({ samples: samples.subarray(cursor, bestCut), startSec: cursor / sampleRate });
            cursor = bestCut;
        }
        return pieces;
    }

    async function decodeAudioToMonoSamples(file, targetRate, signal, providerLabel = 'speech.cpp') {
        const safeRate = Math.round(clampNum(Number(targetRate), 8000, 48000, 16000));
        if (file.size > MAX_SPEECHCPP_INPUT_BYTES) {
            throw new Error(`Audio file (${formatBytes(file.size)}) exceeds the 250 MB browser conversion limit. Convert it to 16 kHz mono WAV first (ffmpeg -i input -ac 1 -ar 16000 out.wav).`);
        }

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
            throw new Error('This browser does not support Web Audio decoding. Provide a 16-bit PCM WAV file under 24 MB.');
        }

        setStatus(`Converting audio to 16-bit mono WAV for ${providerLabel}...`);
        const arr = await file.arrayBuffer();
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const ctx = new AudioCtx();
        let audioBuf;
        try {
            audioBuf = await ctx.decodeAudioData(arr);
        } catch (decodeErr) {
            throw new Error(`Browser could not decode "${file.name || 'audio'}" (${decodeErr.message || 'unsupported codec'}). Convert to WAV first.`);
        } finally {
            try { await ctx.close(); } catch (_) {}
        }
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const totalDurationSec = audioBuf.duration || (audioBuf.length / (audioBuf.sampleRate || safeRate));
        let monoSamples = null;
        let outRate = safeRate;

        const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (OfflineCtx && audioBuf.sampleRate !== safeRate && totalDurationSec > 0) {
            try {
                const frameCount = Math.max(1, Math.ceil(totalDurationSec * safeRate));
                const offline = new OfflineCtx(1, frameCount, safeRate);
                const src = offline.createBufferSource();
                src.buffer = audioBuf;
                src.connect(offline.destination);
                src.start(0);
                const rendered = await offline.startRendering();
                monoSamples = rendered.getChannelData(0);
                outRate = rendered.sampleRate;
            } catch (_) {
                monoSamples = null;
            }
        }

        if (!monoSamples) {
            const numCh = audioBuf.numberOfChannels || 1;
            const len = audioBuf.length;
            const mixed = new Float32Array(len);
            for (let ch = 0; ch < numCh; ch++) {
                const chData = audioBuf.getChannelData(ch);
                for (let i = 0; i < len; i++) mixed[i] += chData[i];
            }
            if (numCh > 1) {
                const inv = 1 / numCh;
                for (let i = 0; i < len; i++) mixed[i] *= inv;
            }
            if (audioBuf.sampleRate === safeRate) {
                monoSamples = mixed;
                outRate = safeRate;
            } else {
                const ratio = audioBuf.sampleRate / safeRate;
                const outLen = Math.max(1, Math.round(len / ratio));
                const resampled = new Float32Array(outLen);
                for (let i = 0; i < outLen; i++) {
                    const pos = i * ratio;
                    const idx = Math.min(len - 1, Math.floor(pos));
                    const next = Math.min(len - 1, idx + 1);
                    const frac = pos - idx;
                    resampled[i] = mixed[idx] * (1 - frac) + mixed[next] * frac;
                }
                monoSamples = resampled;
                outRate = safeRate;
            }
        }

        if (signal && signal.aborted) throw new Error('__ABORTED__');
        return { samples: monoSamples, sampleRate: outRate, totalDurationSec };
    }

    async function prepareSpeechCppWavPieces(file, targetRate, signal, opts = {}) {
        const safeRate = Math.round(clampNum(Number(targetRate), 8000, 48000, 16000));
        const maxChunkSec = Number.isFinite(Number(opts.maxChunkSec)) && Number(opts.maxChunkSec) > 0 ? Number(opts.maxChunkSec) : 0;
        const maxChunkBytes = maxChunkSec > 0
            ? Math.min(MAX_SPEECHCPP_WAV_BYTES, 44 + Math.max(1, Math.round(maxChunkSec)) * safeRate * 2)
            : MAX_SPEECHCPP_WAV_BYTES;
        const providerLabel = typeof opts.providerLabel === 'string' && opts.providerLabel ? opts.providerLabel : 'speech.cpp';
        const rawBase = String((file && file.name) || 'audio').replace(/\.[^/.]+$/, '').trim() || 'audio';

        if (file.size <= MAX_SPEECHCPP_WAV_BYTES) {
            try {
                const head = await file.slice(0, 65536).arrayBuffer();
                const wavInfo = inspectWavHeader(head, file.size);
                if (wavInfo.valid && (!(maxChunkSec > 0) || wavInfo.durationSec <= maxChunkSec)) {
                    return [{
                        blob: file,
                        filename: /\.wav$/i.test(file.name || '') ? file.name : `${rawBase}.wav`,
                        startSec: 0,
                        durationSec: wavInfo.durationSec,
                        totalDurationSec: wavInfo.durationSec,
                    }];
                }
            } catch (_) {}
        }

        const decoded = await decodeAudioToMonoSamples(file, safeRate, signal, providerLabel);
        const rawPieces = cutSpeechPieces(decoded.samples, decoded.sampleRate, maxChunkBytes);
        return rawPieces.map((p, idx) => ({
            blob: encodePcm16MonoWavBlob(p.samples, decoded.sampleRate),
            filename: rawPieces.length > 1 ? `${rawBase}-part${idx + 1}.wav` : `${rawBase}.wav`,
            startSec: p.startSec,
            durationSec: p.samples.length / decoded.sampleRate,
            totalDurationSec: decoded.totalDurationSec,
        }));
    }

    function getSelectedOrAllEditorLines() {
        const allLines = typeof lines !== 'undefined' && Array.isArray(lines) ? lines : [];
        if (!allLines.length) return [];
        const checks = (typeof document !== 'undefined' && document.querySelectorAll)
            ? document.querySelectorAll('.line-checkbox:checked')
            : [];
        const selectedIds = new Set(Array.from(checks || []).map((c) => Number(c.dataset && c.dataset.id)));
        return selectedIds.size ? allLines.filter((l) => selectedIds.has(l.id)) : allLines;
    }

    function buildAudioCppAlignBatches(editorLines, opts = {}) {
        const maxWindowMs = Number(opts.maxWindowMs) > 0 ? Number(opts.maxWindowMs) : 90000;
        const padMs = Number(opts.padMs) >= 0 ? Number(opts.padMs) : 400;
        const totalDurationMs = Number(opts.totalDurationMs) > 0 ? Number(opts.totalDurationMs) : 0;

        const valid = (Array.isArray(editorLines) ? editorLines : [])
            .map((l) => {
                if (!l) return null;
                const text = String(l.text || '').trim();
                const startMs = Number(l.startMs);
                const endMs = Number(l.endMs);
                if (!text || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
                return { text, startMs: Math.max(0, startMs), endMs: Math.max(0, endMs) };
            })
            .filter(Boolean)
            .sort((a, b) => a.startMs - b.startMs);

        if (!valid.length) return [];

        const groups = [];
        for (const item of valid) {
            const cur = groups[groups.length - 1];
            if (!cur) {
                groups.push({ lines: [item], startMs: item.startMs, endMs: item.endMs });
                continue;
            }
            const newEnd = Math.max(cur.endMs, item.endMs);
            if (newEnd - cur.startMs <= maxWindowMs) {
                cur.lines.push(item);
                cur.endMs = newEnd;
            } else {
                groups.push({ lines: [item], startMs: item.startMs, endMs: item.endMs });
            }
        }

        return groups.map((g, idx) => {
            const prev = idx > 0 ? groups[idx - 1] : null;
            const next = idx < groups.length - 1 ? groups[idx + 1] : null;
            const prevPad = prev ? Math.max(0, Math.min(padMs, (g.startMs - prev.endMs) / 2)) : padMs;
            const nextPad = next ? Math.max(0, Math.min(padMs, (next.startMs - g.endMs) / 2)) : padMs;
            const sliceStartMs = Math.max(0, Math.floor(g.startMs - prevPad));
            const rawSliceEndMs = Math.ceil(g.endMs + nextPad);
            const sliceEndMs = totalDurationMs > 0 ? Math.min(totalDurationMs, rawSliceEndMs) : rawSliceEndMs;
            return {
                lines: g.lines,
                text: g.lines.map((l) => l.text).join('\n'),
                startMs: g.startMs,
                endMs: g.endMs,
                sliceStartMs,
                sliceEndMs: Math.max(sliceStartMs + 20, sliceEndMs),
            };
        });
    }

    function normalizeSpeechCppResult(data, file, extra = {}) {
        const safe = isPlainObj(data) ? data : {};
        const rawSegments = Array.isArray(safe.segments) ? safe.segments.filter(isPlainObj) : [];

        // Support both OpenAI verbose_json `words` and speech.cpp CLI/worker `tokens`
        let sourceWords = [];
        if (Array.isArray(safe.words) && safe.words.length) {
            sourceWords = safe.words.filter(isPlainObj);
        } else if (Array.isArray(safe.tokens) && safe.tokens.length) {
            sourceWords = tokensToSpeechWords(safe.tokens);
        }

        const flatSortedWords = sourceWords
            .filter((w) => Number.isFinite(Number(w.start)))
            .slice()
            .sort((a, b) => Number(a.start) - Number(b.start));

        // Map integer speaker indices (speech asr --format json) in order of first appearance -> A, B, ...
        const speakerIntMap = new Map();
        for (const seg of rawSegments) {
            if (typeof seg.speaker === 'number' && Number.isFinite(seg.speaker) && seg.speaker >= 0 && !speakerIntMap.has(seg.speaker)) {
                speakerIntMap.set(seg.speaker, speakerIndexToLabel(speakerIntMap.size));
            }
        }
        const resolveSpeaker = (spk) => {
            if (typeof spk === 'string') return spk.trim();
            if (typeof spk === 'number' && speakerIntMap.has(spk)) return speakerIntMap.get(spk);
            return '';
        };

        let flatCursor = 0;
        const flatWords = [];
        const makeWord = (w, fallbackStart, speaker) => {
            if (!isPlainObj(w)) return null;
            const txt = String(w.word !== undefined ? w.word : (w.text || '')).trim();
            if (!txt) return null;
            const hasStart = w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start));
            const hasEnd = w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end));
            const ws = hasStart ? Number(w.start) : fallbackStart;
            const we = hasEnd ? Math.max(ws, Number(w.end)) : ws;
            return { word: txt, start: ws, end: we, speaker: speaker || '' };
        };

        const normSegments = rawSegments.map((seg, idx) => {
            const segStart = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
            const segEnd = Number.isFinite(Number(seg.end)) ? Math.max(segStart, Number(seg.end)) : segStart;
            const speaker = resolveSpeaker(seg.speaker !== undefined ? seg.speaker : seg.speaker_id);
            let segWords = Array.isArray(seg.words) ? seg.words : [];

            if (!segWords.length && flatSortedWords.length) {
                const nextSeg = rawSegments[idx + 1];
                const nextStart = nextSeg && Number.isFinite(Number(nextSeg.start)) ? Number(nextSeg.start) : Infinity;
                const upper = idx === rawSegments.length - 1 ? Infinity : Math.min(segEnd, nextStart);
                const assigned = [];
                while (flatCursor < flatSortedWords.length) {
                    const at = Number(flatSortedWords[flatCursor].start);
                    if (at < upper || (idx === rawSegments.length - 1 && at <= segEnd + 0.001)) {
                        assigned.push(flatSortedWords[flatCursor++]);
                    } else {
                        break;
                    }
                }
                segWords = assigned;
            }

            const normWords = [];
            for (const w of segWords) {
                const obj = makeWord(w, segStart, speaker);
                if (!obj) continue;
                normWords.push(obj);
                flatWords.push(obj);
            }

            return {
                start: segStart,
                end: segEnd,
                text: String(seg.text || '').trim(),
                words: normWords,
                speaker,
            };
        });

        // Preserve any remaining unassigned or flat-only words
        while (flatCursor < flatSortedWords.length) {
            const obj = makeWord(flatSortedWords[flatCursor++], 0, '');
            if (obj) flatWords.push(obj);
        }
        if (!flatWords.length && sourceWords.length) {
            for (const w of sourceWords) {
                const obj = makeWord(w, 0, '');
                if (obj) flatWords.push(obj);
            }
        }

        const warnings = Array.isArray(extra.warnings) ? extra.warnings.slice() : [];
        if (typeof safe.untimed === 'string' && safe.untimed.trim()) {
            warnings.push(`Untimed output: ${safe.untimed.trim()}`);
        }
        if (safe.stop === 'model_limit' || extra.stop === 'model_limit') {
            warnings.push('Model reached its token limit (X-Speech-Stop: model_limit). Enable VAD chunking (silero-vad) for long audio.');
        }

        let lang = '';
        if (typeof safe.language === 'string' && safe.language.trim()) {
            lang = safe.language.trim();
        } else if (Array.isArray(safe.languages) && safe.languages.length) {
            lang = safe.languages.filter(Boolean).join(',');
        } else {
            lang = cfg.speechcpp.language || 'auto';
        }

        const dur = Number.isFinite(Number(safe.duration)) && Number(safe.duration) > 0
            ? Number(safe.duration)
            : (isPlainObj(safe.usage) && Number.isFinite(Number(safe.usage.seconds)) ? Number(safe.usage.seconds) : (Number(extra.duration) || 0));

        const activeRec = speechCppServerInfo && speechCppServerInfo.recognition;
        const resolvedModel = safe.model || extra.model || cfg.speechcpp.model || (activeRec && activeRec.id) || 'speech.cpp';
        const resolvedDevice = safe.device || extra.device || (activeRec && activeRec.device) || '';

        return {
            provider: 'speechcpp',
            mode: 'transcribe',
            model: resolvedModel,
            device: resolvedDevice,
            filename: safe.filename || (file && file.name) || 'audio',
            language: lang,
            duration: dur,
            text: typeof safe.text === 'string' ? safe.text : (normSegments.length ? normSegments.map((s) => s.text).join('\n') : flatWords.map((w) => w.word).join(' ')),
            words: flatWords,
            segments: normSegments,
            warnings,
            raw: safe,
        };
    }

    // ── audio.cpp Payload Helpers & Runner ──
    function audioCppSpanToSeconds(item, sampleRate) {
        const sr = Number(sampleRate) > 0 ? Number(sampleRate) : 16000;
        let s = NaN;
        let e = NaN;
        if (item.start !== undefined && Number.isFinite(Number(item.start))) {
            s = Number(item.start);
        } else if (item.start_sample !== undefined && Number.isFinite(Number(item.start_sample))) {
            s = Number(item.start_sample) / sr;
        } else if (item.start_ms !== undefined && Number.isFinite(Number(item.start_ms))) {
            s = Number(item.start_ms) / 1000;
        }
        if (item.end !== undefined && Number.isFinite(Number(item.end))) {
            e = Number(item.end);
        } else if (item.end_sample !== undefined && Number.isFinite(Number(item.end_sample))) {
            e = Number(item.end_sample) / sr;
        } else if (item.end_ms !== undefined && Number.isFinite(Number(item.end_ms))) {
            e = Number(item.end_ms) / 1000;
        }
        if (!Number.isFinite(s)) s = 0;
        if (!Number.isFinite(e)) e = s;
        return { start: Math.max(0, s), end: Math.max(Math.max(0, s), e) };
    }

    function normalizeAudioCppResult(data, file, extra = {}) {
        const safe = isPlainObj(data) ? data : {};
        const sr = Number.isFinite(Number(safe.sample_rate)) && Number(safe.sample_rate) > 0
            ? Number(safe.sample_rate)
            : 16000;
        const offsetSec = Number(extra.offsetSec) || 0;

        // Parse speaker_turns (used to attribute speaker labels to words/segments when available)
        const speakerTurns = Array.isArray(safe.speaker_turns)
            ? safe.speaker_turns.filter(isPlainObj).map((t) => {
                const span = audioCppSpanToSeconds(t, t.sample_rate || sr);
                return {
                    start: span.start + offsetSec,
                    end: span.end + offsetSec,
                    speaker: String(t.speaker_id || t.speaker || '').trim(),
                };
            }).filter((t) => t.speaker)
            : [];
        const findTurnSpeaker = (startSec, endSec) => {
            if (!speakerTurns.length) return '';
            const mid = (startSec + endSec) / 2;
            const hit = speakerTurns.find((t) => mid >= t.start && mid <= t.end);
            return hit ? hit.speaker : '';
        };

        const rawWords = Array.isArray(safe.words)
            ? safe.words.filter(isPlainObj)
            : (Array.isArray(safe.alignment)
                ? safe.alignment.filter(isPlainObj)
                : (Array.isArray(safe.alignments) ? safe.alignments.filter(isPlainObj) : []));
        // audio.cpp emits confidence: 0 as a placeholder when the model does not report word confidence
        const hasMeaningfulConf = rawWords.some((w) => {
            const c = typeof w.confidence === 'number' && Number.isFinite(w.confidence)
                ? w.confidence
                : (typeof w.score === 'number' && Number.isFinite(w.score) ? w.score : 0);
            return c > 0;
        });
        const flatWords = [];
        for (const w of rawWords) {
            const text = typeof w.word === 'string' ? w.word.trim() : (typeof w.text === 'string' ? w.text.trim() : '');
            if (!text) continue;
            const span = audioCppSpanToSeconds(w, w.sample_rate || sr);
            const start = span.start + offsetSec;
            const end = span.end + offsetSec;
            const rawScore = typeof w.confidence === 'number' && Number.isFinite(w.confidence)
                ? w.confidence
                : (typeof w.score === 'number' && Number.isFinite(w.score) ? w.score : null);
            const spk = String(w.speaker_id || w.speaker || '').trim() || findTurnSpeaker(start, end);
            const obj = { word: text, start, end };
            if (hasMeaningfulConf && rawScore !== null) obj.score = rawScore;
            if (spk) obj.speaker = spk;
            flatWords.push(obj);
        }

        const rawSegments = Array.isArray(safe.segments) ? safe.segments.filter(isPlainObj) : [];
        const normSegments = [];
        for (const seg of rawSegments) {
            const span = audioCppSpanToSeconds(seg, seg.sample_rate || sr);
            const start = span.start + offsetSec;
            const end = span.end + offsetSec;
            const segWords = Array.isArray(seg.words)
                ? seg.words.filter(isPlainObj).map((w) => {
                    const text = typeof w.word === 'string' ? w.word.trim() : (typeof w.text === 'string' ? w.text.trim() : '');
                    if (!text) return null;
                    const ws = audioCppSpanToSeconds(w, w.sample_rate || seg.sample_rate || sr);
                    const obj = { word: text, start: ws.start + offsetSec, end: ws.end + offsetSec };
                    const spk = String(w.speaker_id || w.speaker || '').trim() || findTurnSpeaker(obj.start, obj.end);
                    if (spk) obj.speaker = spk;
                    if (typeof w.confidence === 'number' && Number.isFinite(w.confidence)) obj.score = w.confidence;
                    return obj;
                }).filter(Boolean)
                : [];
            const text = typeof seg.text === 'string' ? seg.text.trim() : segWords.map((w) => w.word).join(' ');
            const spk = String(seg.speaker_id || seg.speaker || '').trim() || findTurnSpeaker(start, end);
            normSegments.push({ start, end, text, words: segWords, speaker: spk });
            if (!flatWords.length && segWords.length) {
                flatWords.push(...segWords);
            }
        }

        let dur = 0;
        if (Number.isFinite(Number(safe.duration)) && Number(safe.duration) > 0) {
            dur = Number(safe.duration);
        } else if (isPlainObj(safe.timing) && Number.isFinite(Number(safe.timing.audio_duration_ms)) && Number(safe.timing.audio_duration_ms) > 0) {
            dur = Number(safe.timing.audio_duration_ms) / 1000;
        } else if (Number.isFinite(Number(extra.duration)) && Number(extra.duration) > 0) {
            dur = Number(extra.duration);
        }

        const warnings = Array.isArray(extra.warnings) ? [...extra.warnings] : [];
        const lang = (typeof safe.language === 'string' && safe.language.trim())
            ? safe.language.trim()
            : (cfg.audiocpp.language || 'auto');
        const resolvedMode = extra.mode === 'align' ? 'align' : 'transcribe';
        const resolvedModel = safe.model || extra.model || cfg.audiocpp.model || 'audio.cpp';
        const resolvedDevice = safe.device || extra.device || '';
        const resolvedText = (resolvedMode === 'align' && typeof extra.text === 'string' && extra.text.trim())
            ? extra.text
            : (typeof safe.text === 'string'
                ? safe.text
                : (normSegments.length ? normSegments.map((s) => s.text).join('\n') : flatWords.map((w) => w.word).join(' ')));

        // When audio.cpp omits `segments` and encodes line/segment breaks with `\n` in `text`,
        // materialize segments so "Keep audio.cpp segments" and Raw JSON Import preserve them.
        if (!normSegments.length && flatWords.length && typeof resolvedText === 'string' && resolvedText.includes('\n')) {
            const built = buildLinesFromAlignedText(resolvedText, flatWords);
            if (built && built.length) normSegments.push(...built);
        }

        return {
            provider: 'audiocpp',
            mode: resolvedMode,
            model: resolvedModel,
            device: resolvedDevice,
            filename: safe.filename || (file && file.name) || 'audio',
            language: lang,
            duration: dur,
            text: resolvedText,
            words: flatWords,
            segments: normSegments,
            warnings,
            raw: safe,
        };
    }

    async function runAudioCpp(file, signal) {
        const base = activeJobUrl || normalizeAudioCppUrl(cfg.audiocpp.url);
        const ac = cfg.audiocpp;
        const isAlign = ac.mode === 'align';

        // Lightweight /v1/models probe if not yet checked for this base URL
        if (!audioCppServerInfo.checked || audioCppServerInfo.baseUrl !== base) {
            const probeCtrl = new AbortController();
            const probeTimer = setTimeout(() => probeCtrl.abort(), 4000);
            const onOuterAbort = () => probeCtrl.abort();
            if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });
            try {
                const info = await probeAudioCppServer(base, probeCtrl.signal);
                audioCppServerInfo = info;
                updateAudioCppServerUI(info);
            } catch (_) {
                // Continue even if /v1/models is unavailable on a custom proxy
            } finally {
                clearTimeout(probeTimer);
                if (signal) signal.removeEventListener('abort', onOuterAbort);
            }
        }
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const serverMatched = audioCppServerInfo.checked && audioCppServerInfo.baseUrl === base;
        const modeList = serverMatched ? getAudioCppModeModels(audioCppServerInfo) : [];
        const autoModel = modeList[0] || null;
        const explicitModel = String(ac.model || '').trim() || (autoModel ? autoModel.id : '');
        const resolvedDevice = (serverMatched && audioCppServerInfo.models)
            ? ((audioCppServerInfo.models.find((m) => m.id === explicitModel) || {}).device || '')
            : '';

        const maxChunkSec = !isAlign && Number(ac.maxChunkSec) > 0 ? Number(ac.maxChunkSec) : 0;
        const pieces = await prepareSpeechCppWavPieces(file, 16000, signal, {
            maxChunkSec,
            providerLabel: 'audio.cpp',
        });
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const warnings = [];
        const langTag = ac.language && ac.language !== 'auto' ? ac.language : '';
        let extraOptionsObj = null;
        const rawOptsJson = String(ac.optionsJson || '').trim();
        if (rawOptsJson) {
            let parsedOpts;
            try {
                parsedOpts = JSON.parse(rawOptsJson);
            } catch (err) {
                throw new Error(`Invalid audio.cpp Advanced options JSON: ${err.message}`);
            }
            if (!isPlainObj(parsedOpts)) {
                throw new Error('audio.cpp Advanced options JSON must be a JSON object (e.g. {"beam_size": 4}).');
            }
            extraOptionsObj = parsedOpts;
        }

        if (isAlign) {
            if (!langTag) {
                throw new Error('Select a specific Language (not Auto-detect) for audio.cpp Forced Alignment.');
            }

            const postAlignRequest = async (blob, filename, textToAlign) => {
                const fd = new FormData();
                fd.append('file', blob, filename);
                if (explicitModel) fd.append('model', explicitModel);
                fd.append('language', langTag);
                fd.append('text', textToAlign);
                if (extraOptionsObj && Object.keys(extraOptionsObj).length) {
                    fd.append('options', JSON.stringify(extraOptionsObj));
                }

                let res;
                try {
                    res = await fetch(`${base}/v1/audio/alignments`, {
                        method: 'POST',
                        headers: audioCppHeaders(),
                        body: fd,
                        signal,
                    });
                } catch (fetchErr) {
                    if (fetchErr && fetchErr.name === 'AbortError') throw fetchErr;
                    if (fetchErr instanceof TypeError) {
                        throw new Error(buildAudioCppConnectError(base));
                    }
                    throw fetchErr;
                }

                const ct = res.headers.get('content-type') || '';
                const payload = ct.includes('json')
                    ? await res.json().catch(() => null)
                    : await res.text().catch(() => '');
                if (!res.ok) {
                    const errMsg = extractApiError(payload, res.status);
                    if (/max_source_positions/i.test(errMsg)) {
                        throw new Error(`${errMsg} — Qwen3 in audio.cpp caps each clip at ~110s (1500 encoder positions). Enable "Align timed editor lines in ≤ 90s batches", trim the clip to ~90–100s, or use Cohere Transcribe 2 (Forced Align).`);
                    }
                    throw new Error(errMsg);
                }
                return isPlainObj(payload) ? payload : {};
            };

            if (ac.alignBatched) {
                const editorTargets = getSelectedOrAllEditorLines();
                const rawBatches = buildAudioCppAlignBatches(editorTargets, { maxWindowMs: 90000 });
                if (!rawBatches.length) {
                    throw new Error('No timed lyrics lines found in the editor for batched alignment. Load timed lyrics (.lrc/.srt) first or disable batch mode.');
                }

                const decoded = await decodeAudioToMonoSamples(file, 16000, signal, 'audio.cpp');
                const batches = buildAudioCppAlignBatches(editorTargets, {
                    maxWindowMs: 90000,
                    totalDurationMs: Math.round(decoded.totalDurationSec * 1000),
                });
                const rawBase = String((file && file.name) || 'audio').replace(/\.[^/.]+$/, '').trim() || 'audio';

                const mergedWords = [];
                const mergedSegments = [];
                const mergedTexts = [];
                let lastData = {};

                for (let i = 0; i < batches.length; i++) {
                    if (signal && signal.aborted) throw new Error('__ABORTED__');
                    const b = batches[i];
                    const startSample = Math.max(0, Math.min(decoded.samples.length - 1, Math.floor((b.sliceStartMs / 1000) * decoded.sampleRate)));
                    const endSample = Math.max(startSample + 1, Math.min(decoded.samples.length, Math.ceil((b.sliceEndMs / 1000) * decoded.sampleRate)));
                    const sliceSamples = decoded.samples.subarray(startSample, endSample);
                    const sliceStartSec = startSample / decoded.sampleRate;
                    const blob = encodePcm16MonoWavBlob(sliceSamples, decoded.sampleRate);
                    const fname = batches.length > 1 ? `${rawBase}-align${i + 1}.wav` : `${rawBase}.wav`;

                    const pct = Math.round((i / batches.length) * 100);
                    setProgress(pct, i === 0, true);
                    setStatus(`Aligning with audio.cpp (batch ${i + 1}/${batches.length} · ${fmtClock(b.sliceStartMs / 1000)}–${fmtClock(b.sliceEndMs / 1000)})...`);

                    const data = await postAlignRequest(blob, fname, b.text);
                    lastData = data;
                    const normBatch = normalizeAudioCppResult(data, file, {
                        mode: 'align',
                        text: b.text,
                        offsetSec: sliceStartSec,
                        duration: sliceSamples.length / decoded.sampleRate,
                        model: explicitModel,
                        device: resolvedDevice,
                    });
                    mergedTexts.push(b.text);
                    mergedWords.push(...normBatch.words);
                    mergedSegments.push(...normBatch.segments);
                }

                return {
                    provider: 'audiocpp',
                    mode: 'align',
                    model: explicitModel || 'audio.cpp',
                    device: resolvedDevice,
                    filename: (file && file.name) || 'audio',
                    language: langTag,
                    duration: decoded.totalDurationSec,
                    text: mergedTexts.join('\n'),
                    words: mergedWords,
                    segments: mergedSegments,
                    warnings,
                    raw: lastData,
                };
            }

            const alignText = el('tr-ac-align-text') ? el('tr-ac-align-text').value.trim() : '';
            if (!alignText) {
                throw new Error('Enter reference lyrics/transcript for Forced Alignment.');
            }
            if (pieces.length > 1) {
                throw new Error('Audio exceeds 24 MB after WAV conversion. Enable "Align timed editor lines in ≤ 90s batches" or trim the audio below 24 MB.');
            }

            setStatus(`Uploading & aligning with audio.cpp${explicitModel ? ` (${explicitModel})` : ''}...`);
            setProgress(0, true, true);

            const data = await postAlignRequest(pieces[0].blob, pieces[0].filename, alignText);
            return normalizeAudioCppResult(data, file, {
                mode: 'align',
                text: alignText,
                warnings,
                duration: pieces[0].totalDurationSec,
                model: explicitModel,
                device: resolvedDevice,
            });
        }

        const promptText = String(ac.prompt || '').trim();
        let useDetailsEndpoint = true;
        let sendReturnTs = Boolean(ac.returnTimestamps);

        const buildForm = (piece, includeOptions) => {
            const fd = new FormData();
            fd.append('file', piece.blob, piece.filename);
            if (explicitModel) fd.append('model', explicitModel);
            if (langTag) fd.append('language', langTag);
            if (promptText) fd.append('prompt', promptText);
            if (includeOptions) {
                const mergedOpts = extraOptionsObj ? { ...extraOptionsObj } : {};
                if (sendReturnTs && mergedOpts.return_timestamps === undefined) {
                    mergedOpts.return_timestamps = true;
                }
                if (Object.keys(mergedOpts).length) {
                    fd.append('options', JSON.stringify(mergedOpts));
                }
            }
            return fd;
        };

        const postPiece = async (piece, retryState = {}) => {
            const endpoint = useDetailsEndpoint
                ? `${base}/v1/audio/transcriptions/details`
                : `${base}/v1/audio/transcriptions`;
            let res;
            try {
                res = await fetch(endpoint, {
                    method: 'POST',
                    headers: audioCppHeaders(),
                    body: buildForm(piece, useDetailsEndpoint),
                    signal,
                });
            } catch (fetchErr) {
                if (fetchErr && fetchErr.name === 'AbortError') throw fetchErr;
                if (fetchErr instanceof TypeError) {
                    throw new Error(buildAudioCppConnectError(base));
                }
                throw fetchErr;
            }

            // Fallback to /v1/audio/transcriptions if server does not expose /details
            if ((res.status === 404 || res.status === 405) && useDetailsEndpoint && !retryState.retriedEndpoint) {
                useDetailsEndpoint = false;
                warnings.push('Server did not expose /v1/audio/transcriptions/details; fell back to /v1/audio/transcriptions (may omit word timestamps).');
                return postPiece(piece, { ...retryState, retriedEndpoint: true });
            }

            const ct = res.headers.get('content-type') || '';
            const payload = ct.includes('json')
                ? await res.json().catch(() => null)
                : await res.text().catch(() => '');

            if (!res.ok) {
                const errMsg = extractApiError(payload, res.status);
                if (res.status === 400 && useDetailsEndpoint && sendReturnTs && !retryState.retriedOpts &&
                    /return_timestamps|options/i.test(errMsg)) {
                    sendReturnTs = false;
                    warnings.push('Model rejected options={"return_timestamps":true}; retried without it.');
                    return postPiece(piece, { ...retryState, retriedOpts: true });
                }
                if (/max_source_positions/i.test(errMsg)) {
                    const tip = maxChunkSec > 0
                        ? `Try a smaller Chunk Length (e.g. 25s) in audio.cpp options.`
                        : `Set Chunk Length to 25s or 30s in audio.cpp options to auto-split long audio at quiet frames.`;
                    throw new Error(`${errMsg} — ${tip}`);
                }
                throw new Error(errMsg);
            }

            return isPlainObj(payload) ? payload : { text: String(payload || '') };
        };

        if (pieces.length === 1) {
            setStatus(`Uploading & transcribing with audio.cpp${explicitModel ? ` (${explicitModel})` : ''}...`);
            setProgress(0, true, true);
            const data = await postPiece(pieces[0]);
            return normalizeAudioCppResult(data, file, {
                warnings,
                duration: pieces[0].totalDurationSec,
                model: explicitModel,
                device: resolvedDevice,
            });
        }

        let mergedText = '';
        const mergedWords = [];
        const mergedSegments = [];
        const mergedLangs = [];
        let totalDur = 0;
        let lastData = {};

        for (let i = 0; i < pieces.length; i++) {
            if (signal && signal.aborted) throw new Error('__ABORTED__');
            const p = pieces[i];
            const pct = Math.round((i / pieces.length) * 100);
            setProgress(pct, i === 0, true);
            setStatus(`Transcribing with audio.cpp (part ${i + 1}/${pieces.length} · ${fmtClock(p.startSec)})...`);

            const data = await postPiece(p);
            lastData = data;
            const normPiece = normalizeAudioCppResult(data, file, {
                offsetSec: p.startSec,
                duration: p.durationSec,
                model: explicitModel,
                device: resolvedDevice,
            });
            mergedText = joinSpeechText(mergedText, normPiece.text || '');
            mergedWords.push(...normPiece.words);
            mergedSegments.push(...normPiece.segments);
            if (normPiece.language && normPiece.language !== 'auto' && mergedLangs[mergedLangs.length - 1] !== normPiece.language) {
                mergedLangs.push(normPiece.language);
            }
            totalDur = Math.max(totalDur, p.startSec + (normPiece.duration || p.durationSec || 0));
        }

        return {
            provider: 'audiocpp',
            mode: 'transcribe',
            model: explicitModel || 'audio.cpp',
            device: resolvedDevice,
            filename: (file && file.name) || 'audio',
            language: mergedLangs.length ? mergedLangs.join(',') : (cfg.audiocpp.language || 'auto'),
            duration: totalDur,
            text: mergedText,
            words: mergedWords,
            segments: mergedSegments,
            warnings,
            raw: lastData,
        };
    }

    // ── Execution ──
    async function runRequest(options = {}) {
        if (isRunning) return;
        const file = getSelectedAudioFile();
        if (!file) {
            notify('Select an audio file (or load one into the editor) first.', 'warning', 3500);
            return;
        }
        if (cfg.provider === 'cohere' && cfg.cohere.mode === 'align' && !el('tr-align-text').value.trim()) {
            notify('Enter reference lyrics/transcript for Forced Alignment.', 'warning');
            el('tr-align-text').focus();
            return;
        }
        if (cfg.provider === 'audiocpp' && cfg.audiocpp.mode === 'align') {
            if (cfg.audiocpp.alignBatched) {
                const batchCount = buildAudioCppAlignBatches(getSelectedOrAllEditorLines(), { maxWindowMs: 90000 }).length;
                if (!batchCount) {
                    notify('No timed lyrics lines found in editor for batched alignment. Load timed lyrics (.lrc/.srt) first.', 'warning');
                    return;
                }
            } else if (el('tr-ac-align-text') && !el('tr-ac-align-text').value.trim()) {
                notify('Enter reference lyrics/transcript for Forced Alignment.', 'warning');
                el('tr-ac-align-text').focus();
                return;
            }
            if (!cfg.audiocpp.language || cfg.audiocpp.language === 'auto') {
                notify('Select a specific Language (not Auto-detect) for audio.cpp Forced Alignment.', 'warning');
                if (el('tr-ac-lang')) el('tr-ac-lang').focus();
                return;
            }
        }
        if (cfg.provider === 'whisperx' && cfg.whisperx.diarize && !el('tr-wx-hftoken').value.trim()) {
            notify('Enter a Hugging Face read token to enable diarization.', 'warning');
            el('tr-wx-hftoken').focus();
            return;
        }

        autoLoadOnSuccess = Boolean(options.autoLoad);
        quickWidgetMode = Boolean(options.compactWidget);
        abortRequested = false;
        const jobProvider = cfg.provider;
        activeJobProvider = jobProvider;
        activeJobUrl = jobProvider === 'whisperx'
            ? normalizeUrl(cfg.whisperx.url, 'http://127.0.0.1:8765')
            : (jobProvider === 'speechcpp'
                ? normalizeSpeechCppUrl(cfg.speechcpp.url)
                : (jobProvider === 'audiocpp'
                    ? normalizeAudioCppUrl(cfg.audiocpp.url)
                    : normalizeUrl(cfg.cohere.url, 'http://127.0.0.1:8000')));
        activeJobApiMode = jobProvider === 'whisperx' ? cfg.whisperx.apiMode : 'v2';
        const initialLyricsSig = (typeof lines !== 'undefined' && Array.isArray(lines)) ? JSON.stringify(lines) : '[]';
        const initialAudioName = typeof audioFilename !== 'undefined' ? String(audioFilename || '') : '';
        abortCtrl = new AbortController();
        clearTimeout(pollTimer);
        clearTimeout(abortFallbackTimer);
        clearTimeout(quickHideTimer);

        const scModelLabel = cfg.speechcpp.model || (speechCppServerInfo.recognition && speechCppServerInfo.recognition.id) || 'auto';
        const acModeList = getAudioCppModeModels(audioCppServerInfo);
        const acModelLabel = cfg.audiocpp.model || (acModeList[0] && acModeList[0].id) || 'auto';
        const provShort = cfg.provider === 'whisperx'
            ? `WhisperX (${cfg.whisperx.model})`
            : (cfg.provider === 'speechcpp'
                ? `speech.cpp (${scModelLabel})`
                : (cfg.provider === 'audiocpp'
                    ? `audio.cpp (${acModelLabel})`
                    : `Cohere (${String(cfg.cohere.model).split('/').pop()})`));
        const actVerb = ((cfg.provider === 'cohere' && cfg.cohere.mode === 'align') || (cfg.provider === 'audiocpp' && cfg.audiocpp.mode === 'align'))
            ? 'Aligning'
            : 'Transcribing';
        if (el('qt-prog-title')) el('qt-prog-title').textContent = `${actVerb} · ${provShort}`;
        if (quickWidgetMode) {
            setQuickWidgetVisible(true, 'busy', `${actVerb} · ${provShort}`);
        }

        setRunningUI(true);
        const t0 = startTimer();
        setProgress(0, true, true);
        if (el('tr-warnings')) el('tr-warnings').innerHTML = '';

        try {
            let normalized;
            if (cfg.provider === 'cohere') {
                normalized = await runCohere(file, abortCtrl.signal);
            } else if (cfg.provider === 'whisperx') {
                normalized = await runWhisperX(file, abortCtrl.signal);
            } else if (cfg.provider === 'speechcpp') {
                normalized = await runSpeechCpp(file, abortCtrl.signal);
            } else {
                normalized = await runAudioCpp(file, abortCtrl.signal);
            }

            if (!normalized) {
                setStatus('Request aborted.', 'idle');
                if (quickWidgetMode) {
                    setQuickWidgetVisible(true, 'warn', 'Transcription Aborted');
                    scheduleQuickWidgetHide(2500);
                }
                notify('Transcription aborted.', 'info', 2200);
                return; // aborted cleanly
            }

            const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
            normalized.elapsed = elapsed;
            lastResults[jobProvider] = normalized;
            if (cfg.provider === jobProvider) {
                syncResultViewForProvider();
            }

            const warnState = normalized.warnings && normalized.warnings.length ? 'warn' : 'ok';
            const verb = normalized.mode === 'align' ? 'Aligned' : (normalized.mode === 'translate' ? 'Translated' : 'Transcribed');
            setStatus(`${verb} in ${elapsed}s · ${normalized.words.length} words.`, warnState);
            setProgress(100, false, false);

            if (autoLoadOnSuccess) {
                const curLyricsSig = (typeof lines !== 'undefined' && Array.isArray(lines)) ? JSON.stringify(lines) : '[]';
                const curAudioName = typeof audioFilename !== 'undefined' ? String(audioFilename || '') : '';
                const userChangedEditor = (curLyricsSig !== initialLyricsSig) || (curAudioName !== initialAudioName);
                const hadLyrics = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);
                if (userChangedEditor && !confirm('You edited lyrics or audio while transcription was running. Replace current lyrics with the transcription result?')) {
                    if (quickWidgetMode) {
                        setQuickWidgetVisible(true, 'info', `${verb} Done (click to review)`);
                        scheduleQuickWidgetHide(4500);
                    }
                    notify(`${verb} finished (${elapsed}s). Open Transcribe to review & load.`, 'info', 4500);
                } else {
                    const ok = applyResultToEditor(normalized, { replaced: hadLyrics });
                    if (quickWidgetMode) {
                        setQuickWidgetVisible(true, warnState, ok ? `${verb} & Loaded` : `${verb} (check warnings)`);
                        scheduleQuickWidgetHide(2800);
                    }
                    if (ok && !quickWidgetMode) {
                        closeTranscribeModal({ dismissQuickConfirm: true });
                    }
                }
            } else {
                if (quickWidgetMode) {
                    setQuickWidgetVisible(true, warnState, `${verb} Done`);
                    scheduleQuickWidgetHide(2800);
                }
                notify(`${verb} successfully (${elapsed}s). Review preview and click Load into Editor.`, 'success', 3500);
            }
        } catch (err) {
            if (err && (err.name === 'AbortError' || err.message === '__ABORTED__')) {
                setStatus('Request aborted.', 'idle');
                if (quickWidgetMode) {
                    setQuickWidgetVisible(true, 'warn', 'Transcription Aborted');
                    scheduleQuickWidgetHide(2500);
                }
                notify('Transcription aborted.', 'info', 2200);
            } else {
                setStatus(`Error: ${err.message || err}`, 'err');
                if (quickWidgetMode) {
                    setQuickWidgetVisible(true, 'err', 'Transcription Failed');
                    scheduleQuickWidgetHide(6000);
                }
                notify(`Transcription failed: ${err.message || err}`, 'error', 5000);
            }
            setProgress(0, false, false);
        } finally {
            stopTimer();
            clearTimeout(pollTimer);
            clearTimeout(abortFallbackTimer);
            abortCtrl = null;
            activeJobId = null;
            activeJobProvider = null;
            abortRequested = false;
            autoLoadOnSuccess = false;
            quickWidgetMode = false;
            setRunningUI(false);
        }
    }

    async function runCohere(file, signal) {
        const base = normalizeUrl(cfg.cohere.url, 'http://127.0.0.1:8000');
        const jobId = genJobId();
        activeJobId = jobId;

        const form = new FormData();
        form.append('file', file, file.name);
        form.append('job_id', jobId);
        form.append('model', cfg.cohere.model);
        form.append('language', cfg.cohere.language);
        form.append('resolution', cfg.cohere.resolution);

        let endpoint = '/v2/audio/transcriptions';
        if (cfg.cohere.mode === 'transcribe') {
            form.append('transcript_mode', cfg.cohere.transcriptMode);
            form.append('punctuation', cfg.cohere.punctuation);
            form.append('word_timestamps', cfg.cohere.wordTimestamps);
            form.append('response_format', 'verbose_json');
            form.append('max_new_tokens', String(cfg.cohere.maxTokens));
            form.append('num_beams', String(cfg.cohere.numBeams));
            form.append('temperature', String(cfg.cohere.temperature));
            form.append('repetition_penalty', String(cfg.cohere.repPenalty));
            setStatus('Uploading & transcribing with Cohere...');
        } else {
            endpoint = '/align';
            form.append('transcript', el('tr-align-text').value.trim());
            setStatus('Uploading & running forced alignment with Cohere...');
        }

        const res = await fetch(`${base}${endpoint}`, {
            method: 'POST',
            headers: cohereHeaders(),
            body: form,
            signal,
        });

        const ct = res.headers.get('content-type') || '';
        let data;
        if (ct.includes('json')) {
            data = await res.json().catch(() => null);
            if (res.status === 499 || (data && data.status === 'aborted')) return null;
            if (!res.ok) throw new Error(extractApiError(data, res.status));
            if (!isPlainObj(data)) throw new Error('Cohere returned an invalid JSON payload.');
        } else {
            const textBody = await res.text();
            if (res.status === 499) return null;
            if (!res.ok) throw new Error(textBody || `HTTP ${res.status}`);
            data = { text: textBody, words: [], filename: file.name, model: cfg.cohere.model, language: cfg.cohere.language };
        }

        const headerModel = res.headers.get('X-Model-Used');
        const headerFallback = res.headers.get('X-Model-Fallback') === '1';
        if (headerModel && (!data.model || headerFallback)) {
            data.model = headerModel;
        }
        const normalized = normalizeCohereResult(data, file, cfg.cohere.mode);
        if (headerFallback && !data.model_fallback) {
            normalized.warnings.unshift(`Model auto-fallback to ${headerModel || data.model}.`);
        }
        return normalized;
    }

    async function runWhisperX(file, signal) {
        const base = activeJobUrl || normalizeUrl(cfg.whisperx.url, 'http://127.0.0.1:8765');
        const wx = cfg.whisperx;
        const fd = new FormData();
        fd.append('file', file, file.name);
        fd.append('model', wx.model);
        fd.append('device', wx.device);
        fd.append('compute_type', wx.computeType);
        fd.append('language', wx.language);
        fd.append('batch_size', String(wx.batchSize));
        fd.append('task', wx.task);
        fd.append('align', wx.task === 'transcribe' && wx.align ? 'true' : 'false');
        fd.append('diarize', wx.diarize ? 'true' : 'false');
        // Security: only send Hugging Face token when diarization is actually enabled
        if (wx.diarize) {
            const hfVal = el('tr-wx-hftoken') ? el('tr-wx-hftoken').value.trim() : '';
            if (hfVal) fd.append('hf_token', hfVal);
        }
        fd.append('min_speakers', String(wx.minSpeakers || 0));
        fd.append('max_speakers', String(wx.maxSpeakers || 0));
        fd.append('auto_fallback', wx.autoFallback ? 'true' : 'false');

        if (wx.apiMode === 'v1') {
            fd.append('response_format', 'verbose_json');
            if (wx.task === 'transcribe' && wx.align) {
                fd.append('timestamp_granularities[]', 'word');
            }
            const path = wx.task === 'translate' ? '/v1/audio/translations' : '/v1/audio/transcriptions';
            setStatus(`Sending synchronous WhisperX v1 ${wx.task} request...`);
            const res = await fetch(`${base}${path}`, { method: 'POST', body: fd, signal });
            const ct = res.headers.get('content-type') || '';
            const payload = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
            if (!res.ok) {
                throw new Error(extractApiError(payload, res.status));
            }
            return normalizeWhisperXResult(payload, file);
        }

        // v2 async job with bounded polling, transient retry, and clean AbortSignal cleanup
        setStatus('Uploading media to WhisperX v2...');
        const createRes = await fetch(`${base}/v2/audio/transcriptions`, { method: 'POST', body: fd, signal });
        const createCt = createRes.headers.get('content-type') || '';
        const created = createCt.includes('json') ? await createRes.json().catch(() => null) : await createRes.text();
        if (!createRes.ok) {
            throw new Error(extractApiError(created, createRes.status));
        }
        const jobId = isPlainObj(created) ? (created.job_id || created.id) : null;
        if (!jobId) throw new Error('WhisperX did not return a job_id.');
        activeJobId = jobId;

        const pollStartedAt = Date.now();
        let consecutiveErrors = 0;

        while (true) {
            if (signal.aborted) throw new Error('__ABORTED__');
            if (Date.now() - pollStartedAt > POLL_MAX_DURATION_MS) {
                throw new Error('WhisperX job polling timed out after 60 minutes.');
            }
            let job = null;
            try {
                const pRes = await fetch(`${base}/v2/audio/transcriptions/${encodeURIComponent(jobId)}`, { signal, cache: 'no-store' });
                const pCt = pRes.headers.get('content-type') || '';
                const body = pCt.includes('json') ? await pRes.json().catch(() => null) : null;
                if (!pRes.ok) {
                    if (pRes.status >= 500 && ++consecutiveErrors < POLL_MAX_ERRORS) {
                        setStatus(`Transient HTTP ${pRes.status}, retrying (${consecutiveErrors}/${POLL_MAX_ERRORS})...`, 'warn');
                    } else {
                        throw new Error(extractApiError(body, pRes.status));
                    }
                } else if (!isPlainObj(body)) {
                    if (++consecutiveErrors >= POLL_MAX_ERRORS) {
                        throw new Error('WhisperX returned invalid JSON repeatedly during polling.');
                    }
                } else {
                    consecutiveErrors = 0;
                    job = body;
                }
            } catch (pollErr) {
                if (signal.aborted || (pollErr && (pollErr.name === 'AbortError' || pollErr.message === '__ABORTED__'))) {
                    throw new Error('__ABORTED__');
                }
                if (++consecutiveErrors >= POLL_MAX_ERRORS) throw pollErr;
            }

            if (job) {
                const pct = clampNum(Number(job.progress || 0), 0, 100, 0);
                setProgress(pct, pct === 0, true);
                setStatus(`${pct}% · ${job.message || job.status || 'Processing...'}`);

                if (job.status === 'completed') {
                    if (!job.result) throw new Error('WhisperX completed without result payload.');
                    return normalizeWhisperXResult(job.result, file);
                }
                if (job.status === 'cancelled') {
                    return null;
                }
                if (job.status === 'failed' || job.status === 'error') {
                    throw new Error(job.error || job.message || 'WhisperX job failed.');
                }
                if (job.status && !['queued', 'pending', 'running', 'processing', 'starting'].includes(String(job.status).toLowerCase())) {
                    throw new Error(`Unexpected WhisperX job status: ${job.status}`);
                }
            }

            await new Promise((resolve, reject) => {
                const onAbort = () => {
                    clearTimeout(pollTimer);
                    reject(new Error('__ABORTED__'));
                };
                pollTimer = setTimeout(() => {
                    signal.removeEventListener('abort', onAbort);
                    resolve();
                }, consecutiveErrors > 0 ? 2000 : 1000);
                signal.addEventListener('abort', onAbort, { once: true });
            });
        }
    }

    async function runSpeechCpp(file, signal) {
        const base = activeJobUrl || normalizeSpeechCppUrl(cfg.speechcpp.url);
        const sc = cfg.speechcpp;

        // Lightweight capability probe if not yet checked for this base URL
        if (!speechCppServerInfo.checked || speechCppServerInfo.baseUrl !== base) {
            const probeCtrl = new AbortController();
            const probeTimer = setTimeout(() => probeCtrl.abort(), 4000);
            const onOuterAbort = () => probeCtrl.abort();
            if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });
            try {
                const info = await probeSpeechCppServer(base, probeCtrl.signal);
                speechCppServerInfo = info;
                updateSpeechCppServerUI(info);
            } catch (_) {
                // Continue even if /v1/models is unavailable on a custom proxy
            } finally {
                clearTimeout(probeTimer);
                if (signal) signal.removeEventListener('abort', onOuterAbort);
            }
        }
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const serverMatched = speechCppServerInfo.checked && speechCppServerInfo.baseUrl === base;
        const rec = serverMatched ? speechCppServerInfo.recognition : null;
        const opts = rec ? rec.options : null;
        const targetRate = rec && rec.sampleRate ? rec.sampleRate : 16000;

        const pieces = await prepareSpeechCppWavPieces(file, targetRate, signal);
        if (signal && signal.aborted) throw new Error('__ABORTED__');

        const warnings = [];
        let keywordsList = String(sc.keywords || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        if (keywordsList.length && opts && !opts.keywords) {
            warnings.push(`Loaded model (${rec.id}) does not accept custom keywords[]; keywords were skipped.`);
            keywordsList = [];
        }

        const useDiarize = Boolean(sc.diarize);
        const modelHasOwnSpeakers = Boolean(opts && opts.speakers);
        const responseFormat = useDiarize ? 'diarized_json' : 'verbose_json';

        let sendGranularities = Boolean(sc.wordTimestamps && responseFormat === 'verbose_json' && !keywordsList.length);
        if (sendGranularities && opts && !opts.timestamps) {
            sendGranularities = false;
            warnings.push(`Loaded model (${rec.id}) does not output word/segment timestamps; lines were formatted from plain text.`);
        }

        let vadStrategy;
        if (useDiarize && modelHasOwnSpeakers) {
            vadStrategy = 'off';
        } else if (useDiarize) {
            vadStrategy = sc.vadMode === 'server_vad' ? 'server_vad' : 'auto';
        } else if (sc.vadMode === 'auto_detect') {
            vadStrategy = (serverMatched && speechCppServerInfo.hasDetection) ? 'auto' : 'off';
        } else {
            vadStrategy = sc.vadMode;
        }

        const estTotalDur = pieces.length ? (pieces[0].totalDurationSec || 0) : 0;
        if (vadStrategy === 'off' && rec && rec.architecture === 'fastconformer' && estTotalDur > 60) {
            warnings.push(`Tip: "${rec.id}" is more accurate on audio over 60s with VAD chunking. Start server with silero-vad (e.g. ${getSpeechCppServeCommand('<model> silero-vad')}).`);
        }

        let promptText = String(sc.prompt || '').trim();
        if (promptText && opts && !opts.prompt) {
            warnings.push(`Loaded model (${rec.id}) does not accept a prompt; prompt was skipped.`);
            promptText = '';
        }

        let tMode = sc.transcriptMode || '';
        if (tMode && opts) {
            if (!opts.transcript_mode) {
                warnings.push(`Loaded model (${rec.id}) does not accept transcript_mode; option was skipped.`);
                tMode = '';
            } else if (Array.isArray(opts.transcript_mode.choices) && !opts.transcript_mode.choices.includes(tMode)) {
                warnings.push(`Loaded model (${rec.id}) supports transcript_mode [${opts.transcript_mode.choices.join(', ')}]; "${tMode}" was skipped.`);
                tMode = '';
            }
        }

        let decMode = sc.decoding || '';
        if (decMode && opts && !opts.decoding) {
            warnings.push(`Loaded model (${rec.id}) does not accept decoding="${decMode}"; option was skipped.`);
            decMode = '';
        }

        let langTag = sc.language && sc.language !== 'auto' ? sc.language : '';
        if (langTag && rec && Array.isArray(rec.languages) && rec.languages.length) {
            const baseLang = langTag.split('-')[0].toLowerCase();
            const supported = rec.languages.some((l) => l.toLowerCase() === baseLang || l.toLowerCase() === langTag.toLowerCase());
            if (!supported) {
                const previewLangs = rec.languages.slice(0, 10).join(', ') + (rec.languages.length > 10 ? '…' : '');
                warnings.push(`Loaded model (${rec.id}) does not list "${langTag}" (${previewLangs}); switched to auto-detect.`);
                langTag = '';
            }
        }

        const noiseMode = sc.noiseReduction || '';
        const explicitModel = String(sc.model || '').trim();

        const buildPieceForm = (piece) => {
            const fd = new FormData();
            fd.append('file', piece.blob, piece.filename);
            if (explicitModel) fd.append('model', explicitModel);
            fd.append('response_format', responseFormat);
            if (sendGranularities) {
                fd.append('timestamp_granularities[]', 'segment');
                fd.append('timestamp_granularities[]', 'word');
            }
            if (langTag) fd.append('language', langTag);
            if (promptText) fd.append('prompt', promptText);
            if (tMode) fd.append('transcript_mode', tMode);
            if (decMode) fd.append('decoding', decMode);
            if (noiseMode) fd.append('noise_reduction', noiseMode);
            for (const kw of keywordsList) {
                fd.append('keywords[]', kw);
            }
            if (vadStrategy === 'auto') {
                fd.append('chunking_strategy', 'auto');
            } else if (vadStrategy === 'server_vad') {
                fd.append('chunking_strategy[type]', 'server_vad');
                fd.append('chunking_strategy[threshold]', String(sc.vadThreshold));
                fd.append('chunking_strategy[prefix_padding_ms]', String(sc.vadPrefixPaddingMs));
                fd.append('chunking_strategy[silence_duration_ms]', String(sc.vadSilenceDurationMs));
            }
            return fd;
        };

        const postPiece = async (piece, retryState = {}) => {
            let res;
            try {
                res = await fetch(`${base}/v1/audio/transcriptions`, {
                    method: 'POST',
                    headers: speechCppHeaders(),
                    body: buildPieceForm(piece),
                    signal,
                });
            } catch (fetchErr) {
                if (fetchErr && fetchErr.name === 'AbortError') throw fetchErr;
                if (fetchErr instanceof TypeError) {
                    throw new Error(buildSpeechCppConnectError(base));
                }
                throw fetchErr;
            }

            const ct = res.headers.get('content-type') || '';
            const payload = ct.includes('json')
                ? await res.json().catch(() => null)
                : await res.text().catch(() => '');

            if (!res.ok) {
                const errObj = isPlainObj(payload) && isPlainObj(payload.error) ? payload.error : null;
                const errParam = errObj && typeof errObj.param === 'string' ? errObj.param : '';
                const errMsg = errObj && typeof errObj.message === 'string' ? errObj.message : '';

                // Graceful fallback if an unprobed model does not support word/segment timestamps
                if (res.status === 400 && sendGranularities && !retryState.retriedTs &&
                    (errParam === 'timestamps' || errParam === 'timestamp_granularities[]' || /timestamp/i.test(errMsg))) {
                    sendGranularities = false;
                    warnings.push('Loaded model does not support word/segment timestamps; fell back to plain transcript.');
                    return postPiece(piece, { ...retryState, retriedTs: true });
                }
                // Graceful fallback if auto_detect VAD ran against a server without a detection model
                if (res.status === 400 && sc.vadMode === 'auto_detect' && vadStrategy !== 'off' && !useDiarize &&
                    !retryState.retriedVad && errParam.startsWith('chunking_strategy')) {
                    vadStrategy = 'off';
                    return postPiece(piece, { ...retryState, retriedVad: true });
                }
                throw new Error(extractApiError(payload, res.status));
            }

            const data = isPlainObj(payload) ? payload : { text: String(payload || '') };
            return {
                data,
                stop: res.headers.get('X-Speech-Stop') || data.stop || 'complete',
            };
        };

        if (pieces.length === 1) {
            setStatus(`Uploading & transcribing with speech.cpp${rec ? ` (${rec.id})` : ''}...`);
            setProgress(0, true, true);
            const { data, stop } = await postPiece(pieces[0]);
            return normalizeSpeechCppResult(data, file, {
                warnings,
                stop,
                duration: pieces[0].totalDurationSec,
                model: explicitModel || (rec && rec.id) || '',
                device: (rec && rec.device) || '',
            });
        }

        // Multi-piece transcription for >24 MB audio (joined cleanly with time offsets)
        let mergedText = '';
        const mergedSegments = [];
        const mergedWords = [];
        const mergedLangs = [];
        let overallStop = 'complete';
        let untimedReason = '';
        let totalDur = 0;

        for (let i = 0; i < pieces.length; i++) {
            if (signal && signal.aborted) throw new Error('__ABORTED__');
            const p = pieces[i];
            const pct = Math.round((i / pieces.length) * 100);
            setProgress(pct, i === 0, true);
            setStatus(`Transcribing with speech.cpp (part ${i + 1}/${pieces.length} · ${fmtClock(p.startSec)})...`);

            const { data, stop } = await postPiece(p);
            if (stop === 'model_limit') overallStop = 'model_limit';
            if (typeof data.untimed === 'string' && data.untimed && !untimedReason) {
                untimedReason = data.untimed;
            }
            mergedText = joinSpeechText(mergedText, typeof data.text === 'string' ? data.text : '');

            if (Array.isArray(data.segments)) {
                for (const seg of data.segments) {
                    if (!isPlainObj(seg)) continue;
                    mergedSegments.push({
                        ...seg,
                        start: (Number(seg.start) || 0) + p.startSec,
                        end: (Number(seg.end) || 0) + p.startSec,
                    });
                }
            }
            const pieceWords = Array.isArray(data.words)
                ? data.words
                : (Array.isArray(data.tokens) ? tokensToSpeechWords(data.tokens) : []);
            for (const w of pieceWords) {
                if (!isPlainObj(w)) continue;
                mergedWords.push({
                    ...w,
                    start: (Number(w.start) || 0) + p.startSec,
                    end: (Number(w.end) || 0) + p.startSec,
                });
            }
            const rawLang = typeof data.language === 'string'
                ? data.language.split(',')
                : (Array.isArray(data.languages) ? data.languages : []);
            for (const l of rawLang) {
                const clean = String(l || '').trim();
                if (clean && mergedLangs[mergedLangs.length - 1] !== clean) mergedLangs.push(clean);
            }
            const pieceDur = Number.isFinite(Number(data.duration)) && Number(data.duration) > 0
                ? Number(data.duration)
                : (p.durationSec || 0);
            totalDur = Math.max(totalDur, p.startSec + pieceDur);
        }

        const combinedRaw = {
            task: 'transcribe',
            ...(mergedLangs.length ? { language: mergedLangs.join(',') } : {}),
            duration: totalDur || estTotalDur,
            text: mergedText,
            ...(mergedSegments.length ? { segments: mergedSegments } : {}),
            ...(mergedWords.length ? { words: mergedWords } : {}),
            ...(untimedReason ? { untimed: untimedReason } : {}),
            pieces: pieces.length,
        };

        return normalizeSpeechCppResult(combinedRaw, file, {
            warnings,
            stop: overallStop,
            duration: totalDur || estTotalDur,
            model: explicitModel || (rec && rec.id) || '',
            device: (rec && rec.device) || '',
        });
    }

    async function abortActive() {
        if (!isRunning || abortRequested) return;
        abortRequested = true;
        ['tr-btn-abort', 'tr-btn-abort-top', 'qt-prog-abort'].forEach((id) => {
            if (el(id)) { el(id).disabled = true; el(id).textContent = 'Aborting...'; }
        });
        setStatus('Aborting active job...');

        if (activeJobId && activeJobProvider === 'cohere') {
            const base = activeJobUrl || normalizeUrl(cfg.cohere.url, 'http://127.0.0.1:8000');
            abortFallbackTimer = setTimeout(() => abortCtrl && abortCtrl.abort(), 3500);
            try {
                const res = await fetch(`${base}/abort`, {
                    method: 'POST',
                    headers: cohereHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ job_id: activeJobId }),
                });
                if (!res.ok && abortCtrl) abortCtrl.abort();
            } catch (_) {
                if (abortCtrl) abortCtrl.abort();
            }
        } else if (activeJobId && activeJobProvider === 'whisperx' && activeJobApiMode === 'v2') {
            const base = activeJobUrl || normalizeUrl(cfg.whisperx.url, 'http://127.0.0.1:8765');
            abortFallbackTimer = setTimeout(() => abortCtrl && abortCtrl.abort(), 6000);
            try {
                const res = await fetch(`${base}/v2/audio/transcriptions/${encodeURIComponent(activeJobId)}/abort`, { method: 'POST' });
                if (!res.ok && abortCtrl) abortCtrl.abort();
            } catch (_) {
                if (abortCtrl) abortCtrl.abort();
            }
        } else if (abortCtrl) {
            abortCtrl.abort();
        }
    }

    // ── Preview Rendering ──
    function renderWarnings(warnings) {
        const box = el('tr-warnings');
        if (!box) return;
        box.innerHTML = '';
        if (!Array.isArray(warnings) || !warnings.length) return;
        warnings.forEach((w) => {
            const div = document.createElement('div');
            div.className = 'tr-warn-box';
            div.textContent = w;
            box.appendChild(div);
        });
    }

    function updateStats(res, elapsedSec) {
        const bar = el('tr-stats');
        if (!bar) return;
        if (!res) {
            bar.classList.add('tr-hidden');
            return;
        }
        bar.classList.remove('tr-hidden');
        el('tr-st-provider').textContent = providerTag(res.provider);
        el('tr-st-model').textContent = String(res.model || '—').split('/').pop();
        el('tr-st-lang').textContent = res.language || '—';
        el('tr-st-words').textContent = String(res.words ? res.words.length : 0);
        if (elapsedSec !== undefined) {
            el('tr-st-time').textContent = elapsedSec === '—' ? '—' : `${elapsedSec}s`;
        }
    }

    function syncResultViewForProvider() {
        const cur = getCurrentResult();
        if (el('tr-json-out')) {
            el('tr-json-out').textContent = cur ? JSON.stringify(cur.raw, null, 2) : '{}';
        }
        renderWarnings(cur ? cur.warnings : []);
        updateStats(cur, cur ? (cur.elapsed ?? '—') : undefined);
        renderPreview();
        updateApplyButton();
        if (!isRunning) {
            if (cur) {
                const warnState = cur.warnings && cur.warnings.length ? 'warn' : 'ok';
                const provLabel = providerTag(cur.provider);
                const wLen = cur.words ? cur.words.length : 0;
                const timePart = cur.elapsed && cur.elapsed !== '—' ? ` in ${cur.elapsed}s` : '';
                const countPart = wLen > 0
                    ? `${wLen} words`
                    : (cur.segments && cur.segments.length ? `${cur.segments.length} segments` : 'text ready');
                setStatus(`${provLabel} result ready${timePart} · ${countPart}.`, warnState);
            } else {
                setStatus('Ready. Press Ctrl+Enter to run.', 'idle');
            }
        }
    }

    function renderLinesPreviewInto(container, previewLines, opts = {}) {
        container.innerHTML = '';
        if (!previewLines.length) {
            container.innerHTML = '<div class="tr-empty">No lines to preview yet.</div>';
            return;
        }
        const filterQ = String(opts.filter || '').trim().toLowerCase();
        const player = opts.seekPlayer || null;
        const trackHighlight = Boolean(opts.trackHighlight);
        if (trackHighlight) {
            pvWordSpans = [];
            pvLineRows = [];
            pvResetHighlight();
        }

        previewLines.forEach((line, idx) => {
            const row = document.createElement('div');
            row.className = 'tr-line-row';
            if (trackHighlight) {
                pvLineRows.push({
                    el: row,
                    start: Number(line.start) || 0,
                    end: Math.max(Number(line.start) || 0, Number(line.end) || 0),
                });
            }

            const num = document.createElement('span');
            num.className = 'tr-line-num';
            num.textContent = String(idx + 1);
            row.appendChild(num);

            const lts = document.createElement('span');
            lts.className = 'tr-line-ts';
            lts.textContent = fmtClock(line.start);
            lts.title = `Jump to ${fmtClock(line.start)}`;
            if (player) {
                lts.onclick = () => {
                    if (player.getAttribute('src')) {
                        player.currentTime = Math.max(0, Number(line.start) || 0);
                        player.play().catch(() => {});
                    }
                };
            }
            row.appendChild(lts);

            const body = document.createElement('div');
            body.className = 'tr-line-words';

            if (line.speaker) {
                const sp = document.createElement('span');
                sp.className = 'tr-speaker-tag';
                sp.textContent = line.speaker;
                body.appendChild(sp);
            }

            if (Array.isArray(line.words) && line.words.length) {
                line.words.forEach((w) => {
                    const chip = document.createElement('span');
                    chip.className = 'tr-word-chip';
                    const txt = String(w.word !== undefined ? w.word : (w.text || '')).trim();
                    if (filterQ && txt.toLowerCase().includes(filterQ)) chip.classList.add('match');
                    const wSpan = document.createElement('span');
                    wSpan.textContent = txt;
                    const ts = document.createElement('span');
                    ts.className = 'ts';
                    ts.textContent = `${fmtClock(w.start)}–${fmtClock(w.end)}`;
                    chip.appendChild(wSpan);
                    chip.appendChild(ts);
                    chip.title = `${(Number(w.start) || 0).toFixed(2)}s – ${(Number(w.end) || 0).toFixed(2)}s`;
                    if (player) {
                        chip.onclick = () => {
                            if (player.getAttribute('src')) {
                                player.currentTime = Math.max(0, Number(w.start) || 0);
                                player.play().catch(() => {});
                            }
                        };
                    }
                    body.appendChild(chip);
                    if (trackHighlight) {
                        pvWordSpans.push({
                            el: chip,
                            start: Number(w.start) || 0,
                            end: Math.max(Number(w.start) || 0, Number(w.end) || 0),
                            rowIdx: idx,
                        });
                    }
                });
            } else {
                const plain = document.createElement('span');
                plain.className = 'tr-line-plain';
                plain.textContent = line.text || '';
                body.appendChild(plain);
            }

            row.appendChild(body);
            container.appendChild(row);
        });
    }

    function pvResetHighlight() {
        pvActiveWordIdx = -1;
        pvActiveLineIdx = -1;
        pvPastCount = 0;
    }

    function pvLastStartedIdx(t) {
        let lo = 0, hi = pvWordSpans.length - 1, found = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (pvWordSpans[mid].start <= t) {
                found = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return found;
    }

    function pvSetPastCount(n) {
        if (n > pvPastCount) {
            for (let i = pvPastCount; i < n; i++) {
                if (pvWordSpans[i]) pvWordSpans[i].el.classList.add('past');
            }
        } else {
            for (let i = n; i < pvPastCount; i++) {
                if (pvWordSpans[i]) pvWordSpans[i].el.classList.remove('past');
            }
        }
        pvPastCount = n;
    }

    function syncPreviewHighlight(t, allowScroll) {
        const box = el('tr-preview-box');
        if (!box) return;

        let activeLineIdx = -1;

        if (pvWordSpans.length > 0) {
            const started = pvLastStartedIdx(t);
            let wIdx = -1;
            if (started >= 0) {
                const w = pvWordSpans[started];
                const endT = Math.max(w.start, w.end || w.start);
                if (t <= endT + 0.25) wIdx = started;
            }
            if (wIdx !== pvActiveWordIdx) {
                if (pvActiveWordIdx >= 0 && pvWordSpans[pvActiveWordIdx]) {
                    pvWordSpans[pvActiveWordIdx].el.classList.remove('active');
                }
                pvActiveWordIdx = wIdx;
                if (wIdx >= 0 && pvWordSpans[wIdx]) {
                    const activeEl = pvWordSpans[wIdx].el;
                    activeEl.classList.add('active');
                    if (allowScroll && cfg.autoScroll) {
                        const r = activeEl.getBoundingClientRect();
                        const b = box.getBoundingClientRect();
                        if (r.top < b.top + 10 || r.bottom > b.bottom - 10) {
                            box.scrollTo({
                                top: Math.max(0, box.scrollTop + (r.top - b.top) - box.clientHeight / 3),
                                behavior: 'smooth',
                            });
                        }
                    }
                }
            }
            pvSetPastCount(wIdx >= 0 ? wIdx : started + 1);
            if (wIdx >= 0 && pvWordSpans[wIdx]) activeLineIdx = pvWordSpans[wIdx].rowIdx;
        }

        // Fallback line match when no word is strictly active or when preview only has line timestamps
        if (activeLineIdx < 0 && pvLineRows.length > 0) {
            for (let i = 0; i < pvLineRows.length; i++) {
                const lr = pvLineRows[i];
                if (t >= lr.start && t <= lr.end + 0.1) {
                    activeLineIdx = i;
                    break;
                }
            }
        }

        if (activeLineIdx !== pvActiveLineIdx) {
            if (pvActiveLineIdx >= 0 && pvLineRows[pvActiveLineIdx]) {
                pvLineRows[pvActiveLineIdx].el.classList.remove('active-line');
            }
            pvActiveLineIdx = activeLineIdx;
            if (activeLineIdx >= 0 && pvLineRows[activeLineIdx]) {
                const rowEl = pvLineRows[activeLineIdx].el;
                rowEl.classList.add('active-line');
                if (allowScroll && cfg.autoScroll && pvWordSpans.length === 0) {
                    const r = rowEl.getBoundingClientRect();
                    const b = box.getBoundingClientRect();
                    if (r.top < b.top + 10 || r.bottom > b.bottom - 10) {
                        box.scrollTo({
                            top: Math.max(0, box.scrollTop + (r.top - b.top) - box.clientHeight / 3),
                            behavior: 'smooth',
                        });
                    }
                }
            }
        }
    }

    function pvHighlightTick() {
        const p = el('tr-audio-player');
        if (!p) return;
        syncPreviewHighlight(p.currentTime || 0, true);
        if (!p.paused && !p.ended) {
            pvRafId = requestAnimationFrame(pvHighlightTick);
        }
    }

    function renderPreview() {
        const box = el('tr-preview-box');
        const hint = el('tr-lb-hint');
        const stLines = el('tr-st-lines');
        if (!box) return;

        box.classList.toggle('show-word-ts', cfg.showWordTs);
        box.classList.toggle('show-line-ts', cfg.showLineTs);

        const cur = getCurrentResult();
        if (!cur) {
            pvWordSpans = [];
            pvLineRows = [];
            pvResetHighlight();
            const provName = providerFullName(cfg.provider);
            box.innerHTML = `<div class="tr-empty">No <b>${esc(provName)}</b> result yet.<br>Select audio and run transcription/alignment, or import Raw JSON.<br>Adjust <b>Line Pause</b>, <b>Max Words / Line</b>, <b>Break at "."</b>, and <b>Break at ","</b> to preview lines before loading into the editor.</div>`;
            if (hint) hint.textContent = '';
            if (stLines) stLines.textContent = '—';
            return;
        }

        const keepSegments = getKeepSegmentsForProvider(cfg.provider);
        const previewLines = buildPreviewLines(cur, lbOpts, keepSegments);
        const wCount = cur.words ? cur.words.length : 0;
        if (hint) hint.textContent = `${previewLines.length} lines · ${wCount} words`;
        if (stLines) stLines.textContent = String(previewLines.length);

        renderLinesPreviewInto(box, previewLines, {
            filter: el('tr-word-filter') ? el('tr-word-filter').value : '',
            seekPlayer: el('tr-audio-player'),
            trackHighlight: true,
        });

        const p = el('tr-audio-player');
        if (p && p.getAttribute('src') && (p.currentTime > 0 || !p.paused)) {
            syncPreviewHighlight(p.currentTime || 0, false);
        }
    }

    function updateApplyButton() {
        const btn = el('tr-btn-apply');
        const bothBtn = el('tr-btn-apply-both');
        const note = el('tr-replace-note');
        if (!btn || !note) return;

        const cur = getCurrentResult();
        const hasExisting = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);
        btn.disabled = !cur;

        if (bothBtn) {
            const hasCustomAudio = Boolean(customAudioFile);
            bothBtn.classList.toggle('tr-hidden', !hasCustomAudio);
            bothBtn.disabled = !(hasCustomAudio && cur);
            if (hasCustomAudio) {
                const isMic = customAudioSource === 'mic';
                const label = isMic ? 'Load Mic + Result' : 'Load Audio + Result';
                const icon = isMic ? 'fa-microphone' : 'fa-layer-group';
                bothBtn.innerHTML = `<i class="fas ${icon}"></i> ${label}`;
                bothBtn.title = `Load "${customAudioFile.name}" and the transcription result into the editor (replaces currently loaded audio & lyrics)`;
            }
        }

        if (hasExisting) {
            const count = typeof lines !== 'undefined' ? lines.length : 0;
            note.className = 'tr-replace-note warn';
            note.innerHTML = `<i class="fas fa-triangle-exclamation"></i> Loading will replace current lyrics (${count} line${count === 1 ? '' : 's'}). Undo (Ctrl+Z) stays available.`;
            btn.innerHTML = '<i class="fas fa-file-import"></i> Replace &amp; Load into Editor';
        } else {
            note.className = 'tr-replace-note';
            note.innerHTML = '<i class="fas fa-info-circle"></i> Preview lines first, then load into the timeline.';
            btn.innerHTML = '<i class="fas fa-file-import"></i> Load into Editor';
        }
    }

    function updateAlignStats() {
        const ta = el('tr-align-text');
        const out = el('tr-align-stats');
        if (!ta || !out) return;
        const v = ta.value;
        const l = v.split(/\r?\n/).filter((x) => x.trim().length > 0).length;
        const w = v.trim() ? v.trim().split(/\s+/).length : 0;
        out.textContent = `${l} lines · ${w} words`;
    }

    function updateAudioCppAlignStats() {
        const ta = el('tr-ac-align-text');
        const out = el('tr-ac-align-stats');
        if (!ta || !out) return;
        const v = ta.value;
        const l = v.split(/\r?\n/).filter((x) => x.trim().length > 0).length;
        const w = v.trim() ? v.trim().split(/\s+/).length : 0;
        out.textContent = `${l} lines · ${w} words`;
    }

    // ── Sync UI <-> Config ──
    function syncTranscribeFormFromState() {
        const isCohere = cfg.provider === 'cohere';
        const isWx = cfg.provider === 'whisperx';
        const isSc = cfg.provider === 'speechcpp';
        const isAc = cfg.provider === 'audiocpp';

        el('tr-prov-cohere').classList.toggle('active', isCohere);
        el('tr-prov-whisperx').classList.toggle('active', isWx);
        if (el('tr-prov-speechcpp')) el('tr-prov-speechcpp').classList.toggle('active', isSc);
        if (el('tr-prov-audiocpp')) el('tr-prov-audiocpp').classList.toggle('active', isAc);
        el('tr-prov-cohere').setAttribute('aria-selected', String(isCohere));
        el('tr-prov-whisperx').setAttribute('aria-selected', String(isWx));
        if (el('tr-prov-speechcpp')) el('tr-prov-speechcpp').setAttribute('aria-selected', String(isSc));
        if (el('tr-prov-audiocpp')) el('tr-prov-audiocpp').setAttribute('aria-selected', String(isAc));

        el('tr-conn-cohere').classList.toggle('tr-hidden', !isCohere);
        el('tr-conn-whisperx').classList.toggle('tr-hidden', !isWx);
        if (el('tr-conn-speechcpp')) el('tr-conn-speechcpp').classList.toggle('tr-hidden', !isSc);
        if (el('tr-conn-audiocpp')) el('tr-conn-audiocpp').classList.toggle('tr-hidden', !isAc);

        el('tr-params-cohere').classList.toggle('tr-hidden', !isCohere);
        el('tr-params-whisperx').classList.toggle('tr-hidden', !isWx);
        if (el('tr-params-speechcpp')) el('tr-params-speechcpp').classList.toggle('tr-hidden', !isSc);
        if (el('tr-params-audiocpp')) el('tr-params-audiocpp').classList.toggle('tr-hidden', !isAc);

        el('tr-wx-keep-seg-wrap').classList.toggle('tr-hidden', !isWx);
        if (el('tr-sc-keep-seg-wrap')) el('tr-sc-keep-seg-wrap').classList.toggle('tr-hidden', !isSc);
        if (el('tr-ac-keep-seg-wrap')) el('tr-ac-keep-seg-wrap').classList.toggle('tr-hidden', !isAc);

        // Cohere fields
        el('tr-cohere-url').value = cfg.cohere.url;
        el('tr-cohere-key').value = cfg.cohere.apiKey;
        el('tr-cohere-model').value = cfg.cohere.model;
        el('tr-cohere-lang').value = cfg.cohere.language;
        el('tr-cohere-res').value = cfg.cohere.resolution;
        el('tr-cohere-mode').value = cfg.cohere.transcriptMode;
        el('tr-cohere-punc').checked = cfg.cohere.punctuation;
        el('tr-cohere-words').checked = cfg.cohere.wordTimestamps;
        el('tr-cohere-maxtok').value = cfg.cohere.maxTokens;
        el('tr-cohere-beams').value = cfg.cohere.numBeams;
        el('tr-cohere-temp').value = cfg.cohere.temperature;
        el('tr-cohere-rep').value = cfg.cohere.repPenalty;
        const isAlign = cfg.cohere.mode === 'align';
        el('tr-tab-transcribe').classList.toggle('active', !isAlign);
        el('tr-tab-align').classList.toggle('active', isAlign);
        el('tr-tab-transcribe').setAttribute('aria-selected', String(!isAlign));
        el('tr-tab-align').setAttribute('aria-selected', String(isAlign));
        el('tr-cohere-trans-panel').classList.toggle('tr-hidden', isAlign);
        el('tr-cohere-align-panel').classList.toggle('tr-hidden', !isAlign);

        // WhisperX fields
        el('tr-wx-url').value = cfg.whisperx.url;
        el('tr-wx-apimode').value = cfg.whisperx.apiMode;
        el('tr-wx-task').value = cfg.whisperx.task;
        el('tr-wx-model').value = cfg.whisperx.model;
        el('tr-wx-device').value = cfg.whisperx.device;
        el('tr-wx-compute').value = cfg.whisperx.computeType;
        el('tr-wx-lang').value = cfg.whisperx.language;
        el('tr-wx-batch').value = cfg.whisperx.batchSize;
        el('tr-wx-batch-val').textContent = String(cfg.whisperx.batchSize);
        el('tr-wx-align').checked = cfg.whisperx.align;
        el('tr-wx-align').disabled = cfg.whisperx.task === 'translate';
        el('tr-wx-fallback').checked = cfg.whisperx.autoFallback;
        el('tr-wx-diarize').checked = cfg.whisperx.diarize;
        el('tr-wx-token-box').classList.toggle('tr-hidden', !cfg.whisperx.diarize);
        el('tr-wx-minspk').value = cfg.whisperx.minSpeakers;
        el('tr-wx-maxspk').value = cfg.whisperx.maxSpeakers;
        el('tr-wx-keep-seg').checked = cfg.whisperx.keepSegments;

        // speech.cpp fields
        if (el('tr-sc-url')) el('tr-sc-url').value = cfg.speechcpp.url;
        if (el('tr-sc-key')) el('tr-sc-key').value = cfg.speechcpp.apiKey;
        updateSpeechCppServerUI(speechCppServerInfo.checked ? speechCppServerInfo : null);
        if (el('tr-sc-lang')) el('tr-sc-lang').value = cfg.speechcpp.language;
        if (el('tr-sc-vad')) el('tr-sc-vad').value = cfg.speechcpp.vadMode;
        if (el('tr-sc-vad-box')) el('tr-sc-vad-box').classList.toggle('tr-hidden', cfg.speechcpp.vadMode !== 'server_vad');
        if (el('tr-sc-vad-thresh')) el('tr-sc-vad-thresh').value = cfg.speechcpp.vadThreshold;
        if (el('tr-sc-vad-pad')) el('tr-sc-vad-pad').value = cfg.speechcpp.vadPrefixPaddingMs;
        if (el('tr-sc-vad-sil')) el('tr-sc-vad-sil').value = cfg.speechcpp.vadSilenceDurationMs;
        if (el('tr-sc-tmode')) el('tr-sc-tmode').value = cfg.speechcpp.transcriptMode;
        if (el('tr-sc-decoding')) el('tr-sc-decoding').value = cfg.speechcpp.decoding;
        if (el('tr-sc-timestamps')) {
            el('tr-sc-timestamps').checked = cfg.speechcpp.wordTimestamps;
            el('tr-sc-timestamps').disabled = cfg.speechcpp.diarize;
        }
        if (el('tr-sc-diarize')) el('tr-sc-diarize').checked = cfg.speechcpp.diarize;
        if (el('tr-sc-prompt')) el('tr-sc-prompt').value = cfg.speechcpp.prompt;
        if (el('tr-sc-noise')) el('tr-sc-noise').value = cfg.speechcpp.noiseReduction;
        if (el('tr-sc-keywords')) el('tr-sc-keywords').value = cfg.speechcpp.keywords;
        if (el('tr-sc-keep-seg')) el('tr-sc-keep-seg').checked = cfg.speechcpp.keepSegments;
        syncSpeechCppCommandHint();

        // audio.cpp fields
        const isAcAlign = cfg.audiocpp.mode === 'align';
        if (el('tr-ac-tab-transcribe')) {
            el('tr-ac-tab-transcribe').classList.toggle('active', !isAcAlign);
            el('tr-ac-tab-transcribe').setAttribute('aria-selected', String(!isAcAlign));
        }
        if (el('tr-ac-tab-align')) {
            el('tr-ac-tab-align').classList.toggle('active', isAcAlign);
            el('tr-ac-tab-align').setAttribute('aria-selected', String(isAcAlign));
        }
        if (el('tr-ac-trans-panel')) el('tr-ac-trans-panel').classList.toggle('tr-hidden', isAcAlign);
        if (el('tr-ac-align-panel')) el('tr-ac-align-panel').classList.toggle('tr-hidden', !isAcAlign);
        if (el('tr-ac-lang-hint')) el('tr-ac-lang-hint').classList.toggle('tr-hidden', !isAcAlign);
        if (el('tr-ac-keep-seg-wrap')) el('tr-ac-keep-seg-wrap').classList.toggle('tr-hidden', !isAc || isAcAlign);
        if (el('tr-ac-url')) el('tr-ac-url').value = cfg.audiocpp.url;
        if (el('tr-ac-key')) el('tr-ac-key').value = cfg.audiocpp.apiKey;
        updateAudioCppServerUI(audioCppServerInfo.checked ? audioCppServerInfo : null);
        if (el('tr-ac-lang')) el('tr-ac-lang').value = cfg.audiocpp.language;
        if (el('tr-ac-align-batched')) el('tr-ac-align-batched').checked = Boolean(cfg.audiocpp.alignBatched);
        if (el('tr-ac-align-text')) el('tr-ac-align-text').disabled = Boolean(cfg.audiocpp.alignBatched);
        if (el('tr-ac-btn-fill-lyrics')) el('tr-ac-btn-fill-lyrics').disabled = Boolean(cfg.audiocpp.alignBatched);
        if (el('tr-ac-chunk-sec')) el('tr-ac-chunk-sec').value = String(cfg.audiocpp.maxChunkSec || 0);
        if (el('tr-ac-timestamps')) el('tr-ac-timestamps').checked = cfg.audiocpp.returnTimestamps;
        if (el('tr-ac-prompt')) el('tr-ac-prompt').value = cfg.audiocpp.prompt;
        if (el('tr-ac-options-json')) el('tr-ac-options-json').value = cfg.audiocpp.optionsJson;
        if (el('tr-ac-keep-seg')) el('tr-ac-keep-seg').checked = cfg.audiocpp.keepSegments;
        syncAudioCppCommandHint();
        updateAudioCppAlignStats();

        // Shared Line-Break controls in Transcribe modal
        syncLineBreakControls();

        // Preview display toggles
        if (el('tr-chk-autoscroll')) el('tr-chk-autoscroll').checked = cfg.autoScroll;
        el('tr-chk-word-ts').checked = cfg.showWordTs;
        el('tr-chk-line-ts').checked = cfg.showLineTs;

        updateRunButtonLabel();
        updateAlignStats();
        updateApplyButton();
    }

    function resetTranscribeSettings() {
        if (isRunning) return;
        if (!confirm('Reset Local API Transcribe settings to defaults? (Provider, connection URLs, API key, model, parameters, line formatting, and preview toggles will be reset. Loaded audio, lyrics, and results will be kept.)')) {
            return;
        }
        cfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
        lbOpts = { ...DEFAULT_LB, showPreview: lbOpts.showPreview };
        saveCfg();
        saveLbOpts();
        if (el('tr-word-filter')) el('tr-word-filter').value = '';
        syncTranscribeFormFromState();
        syncResultViewForProvider();
        checkHealth(false);
        notify('Local API Transcribe settings reset to defaults.', 'info', 2500);
    }

    function syncLineBreakControls() {
        const gapStr = lbOpts.pauseGap.toFixed(1);
        if (el('tr-lb-pause')) el('tr-lb-pause').value = gapStr;
        if (el('tr-lb-pause-val')) el('tr-lb-pause-val').textContent = `${gapStr}s`;
        if (el('tr-lb-maxw')) el('tr-lb-maxw').value = String(lbOpts.maxWords);
        if (el('tr-lb-dot')) el('tr-lb-dot').checked = lbOpts.breakDot;
        if (el('tr-lb-comma')) el('tr-lb-comma').checked = lbOpts.breakComma;

        if (el('lb-pause')) el('lb-pause').value = gapStr;
        if (el('lb-pause-val')) el('lb-pause-val').textContent = `${gapStr}s`;
        if (el('lb-maxw')) el('lb-maxw').value = String(lbOpts.maxWords);
        if (el('lb-dot')) el('lb-dot').checked = lbOpts.breakDot;
        if (el('lb-comma')) el('lb-comma').checked = lbOpts.breakComma;
        if (el('lb-show-preview')) el('lb-show-preview').checked = lbOpts.showPreview;

        if (el('tool-break-max-words-val')) el('tool-break-max-words-val').textContent = String(lbOpts.maxWords);
        if (el('tool-break-max-words')) {
            el('tool-break-max-words').title = `Split lines longer than a custom Max Words / Line value without changing existing line breaks (current: ${lbOpts.maxWords}; selected lines, or all if none are selected)`;
        }
    }

    function openTranscribeModal(opts = {}) {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        const modal = el('transcribe-modal');
        if (!modal) return;
        returnToQuickConfirm = Boolean(opts.fromQuickConfirm);
        const myOpenSeq = ++openSeq;
        modal.style.display = 'flex';
        syncTranscribeFormFromState();
        resolveEditorAudioFile().then(() => {
            if (myOpenSeq !== openSeq || modal.style.display !== 'flex') return;
            refreshAudioUI();
            if (opts.autoRun && getSelectedAudioFile()) {
                runRequest({ autoLoad: Boolean(opts.autoLoad) });
            } else if (opts.autoRun && !getSelectedAudioFile()) {
                setStatus('No audio file loaded yet. Drop or select an audio file to transcribe.', 'warn');
                notify('Load an audio file first or drop one into the popup.', 'warning', 3500);
            }
        });
        syncResultViewForProvider();
        refreshMicDevices(false);
        checkHealth(false);
    }

    function closeTranscribeModal(opts = {}) {
        if (micRecorder && micRecorder.state === 'recording') {
            if (!confirm('Microphone recording is active. Stop recording and close?')) return;
            micSeq++;
            try { micRecorder.stop(); } catch (_) {}
            micRecorder = null;
            micChunks = [];
            releaseMicStream();
        }
        openSeq++;
        cancelAnimationFrame(pvRafId);
        const modal = el('transcribe-modal');
        if (modal) modal.style.display = 'none';
        const player = el('tr-audio-player');
        if (player) player.pause();

        if (opts.dismissQuickConfirm) {
            returnToQuickConfirm = false;
            if (el('quick-transcribe-confirm-modal')) {
                el('quick-transcribe-confirm-modal').style.display = 'none';
            }
            return;
        }

        if (returnToQuickConfirm) {
            returnToQuickConfirm = false;
            renderQuickTranscribeConfirm();
            if (el('quick-transcribe-confirm-modal')) {
                el('quick-transcribe-confirm-modal').style.display = 'flex';
            }
        }
    }

    // ── Quick Transcribe Button (Confirm Dialog) ──
    function renderQuickTranscribeConfirm() {
        const scModel = cfg.speechcpp.model || (speechCppServerInfo.recognition && speechCppServerInfo.recognition.id) || 'auto';
        const acModeList = getAudioCppModeModels(audioCppServerInfo);
        const acModel = cfg.audiocpp.model || (acModeList[0] && acModeList[0].id) || 'auto';
        const provName = cfg.provider === 'whisperx'
            ? `WhisperX Local (${cfg.whisperx.model})`
            : (cfg.provider === 'speechcpp'
                ? `speech.cpp (${scModel})`
                : (cfg.provider === 'audiocpp'
                    ? `audio.cpp (${acModel})`
                    : `Cohere Transcribe 2 (${String(cfg.cohere.model).split('/').pop()})`));
        const urlStr = cfg.provider === 'whisperx'
            ? cfg.whisperx.url
            : (cfg.provider === 'speechcpp'
                ? cfg.speechcpp.url
                : (cfg.provider === 'audiocpp' ? cfg.audiocpp.url : cfg.cohere.url));
        const audioF = getSelectedAudioFile();
        const hasLyrics = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);

        if (el('qt-provider')) el('qt-provider').textContent = provName;
        if (el('qt-url')) el('qt-url').textContent = urlStr;
        if (el('qt-audio')) {
            el('qt-audio').textContent = audioF ? audioF.name : 'No audio loaded';
            el('qt-audio').style.color = audioF ? '' : '#f87171';
        }

        const warnEl = el('qt-warn');
        if (!warnEl) return;
        if (!audioF) {
            warnEl.innerHTML = '<i class="fas fa-triangle-exclamation"></i><span>No audio file is currently loaded. Clicking <b>Continue</b> will open the transcribe popup so you can pick an audio file.</span>';
            warnEl.classList.remove('tr-hidden');
        } else if (hasLyrics) {
            const cnt = typeof lines !== 'undefined' ? lines.length : 0;
            const curName = (typeof lyricsFullname !== 'undefined' && lyricsFullname) ? `"${lyricsFullname}"` : `${cnt} line(s)`;
            warnEl.innerHTML = `<i class="fas fa-triangle-exclamation"></i><span>Continuing will transcribe <b>${esc(audioF.name)}</b> and <b>replace</b> the currently loaded lyrics (${esc(curName)}). Undo (Ctrl+Z) will still be available.</span>`;
            warnEl.classList.remove('tr-hidden');
        } else {
            warnEl.classList.add('tr-hidden');
        }
    }

    async function openQuickTranscribeConfirm() {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        if (isRunning) {
            // Do not open full config popup; toggle compact progress & abort widget
            const w = el('qt-progress-widget');
            if (w) w.classList.toggle('tr-hidden');
            return;
        }
        await resolveEditorAudioFile();

        const modal = el('quick-transcribe-confirm-modal');
        if (!modal) return;

        renderQuickTranscribeConfirm();
        modal.style.display = 'flex';
    }

    // ── Standalone Line Break Formatter & Quick Break Tools ──
    function getTargetLinesInfo(scopeMode) {
        const checks = document.querySelectorAll('.line-checkbox:checked');
        const selIds = new Set(Array.from(checks).map((c) => Number(c.dataset.id)));
        const hasSel = selIds.size > 0;
        const useSelected = scopeMode === 'selected' && hasSel;
        return { selIds, hasSel, useSelected };
    }

    function splitTextProportionally(text, startMs, endMs) {
        const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
        if (!tokens.length) return [];
        const span = Math.max(20 * tokens.length, endMs - startMs);
        const step = span / tokens.length;
        return tokens.map((tok, i) => ({
            text: tok,
            startMs: Math.round(startMs + step * i),
            endMs: Math.round(startMs + step * (i + 1)),
        }));
    }

    function buildRegroupedLines(sourceLines, opts) {
        const pauseGapMs = (Number.isFinite(opts.pauseGap) ? opts.pauseGap : 0.6) * 1000;
        const maxWords = Math.max(1, parseInt(opts.maxWords, 10) || 10);
        const brkDot = Boolean(opts.breakDot);
        const brkComma = Boolean(opts.breakComma);

        // Flatten words from source lines, preserving metadata
        const tokens = [];
        for (const l of sourceLines) {
            const lineStart = Number.isFinite(Number(l.startMs)) ? Number(l.startMs) : 0;
            const lineEnd = Math.max(lineStart + 20, Number.isFinite(Number(l.endMs)) ? Number(l.endMs) : lineStart + 20);
            if (Array.isArray(l.words) && l.words.length > 0) {
                for (const w of l.words) {
                    const txt = String(w.text || '').trim();
                    if (!txt || isBlankGhostToken(txt)) continue;
                    const ws = Number.isFinite(Number(w.startMs)) ? Number(w.startMs) : lineStart;
                    const we = Math.max(ws, Number.isFinite(Number(w.endMs)) ? Number(w.endMs) : ws);
                    tokens.push({
                        text: txt,
                        startMs: ws,
                        endMs: we,
                        confidence: w.confidence,
                        score: w.score,
                        isBackground: w.isBackground || l.isBackground,
                        role: w.role || l.role,
                        agent: w.agent || l.agent,
                        songPart: l.songPart,
                    });
                }
            } else if (String(l.text || '').trim()) {
                const split = splitTextProportionally(l.text, lineStart, lineEnd);
                for (const s of split) {
                    tokens.push({
                        text: s.text,
                        startMs: s.startMs,
                        endMs: s.endMs,
                        isBackground: l.isBackground,
                        role: l.role,
                        agent: l.agent,
                        songPart: l.songPart,
                    });
                }
            }
        }

        if (!tokens.length) return [];

        const groups = [];
        let cur = [];
        for (const tok of tokens) {
            const prev = cur[cur.length - 1];
            if (prev) {
                const gapMs = tok.startMs - prev.endMs;
                const punctBreak =
                    (brkDot && endsWithPunct(prev.text, DOT_RE)) ||
                    (brkComma && endsWithPunct(prev.text, COMMA_RE));
                if (gapMs > pauseGapMs || cur.length >= maxWords || punctBreak) {
                    groups.push(cur);
                    cur = [];
                }
            }
            cur.push(tok);
        }
        if (cur.length) groups.push(cur);

        let nextWId = 1;
        return groups.map((grp, gi) => {
            let startMs = grp[0].startMs;
            let endMs = grp[0].endMs;
            for (let i = 1; i < grp.length; i++) {
                if (grp[i].startMs < startMs) startMs = grp[i].startMs;
                if (grp[i].endMs > endMs) endMs = grp[i].endMs;
            }
            endMs = Math.max(startMs + 20, endMs);
            const allBg = grp.every((w) => w.isBackground || w.role === 'x-bg');
            const obj = {
                id: gi + 1,
                startMs,
                endMs,
                text: grp.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim(),
                words: grp.map((w) => {
                    const wo = {
                        id: nextWId++,
                        text: w.text,
                        startMs: w.startMs,
                        endMs: Math.max(w.startMs + 20, w.endMs),
                    };
                    if (w.confidence !== undefined) wo.confidence = w.confidence;
                    if (w.score !== undefined) wo.score = w.score;
                    if (w.isBackground) wo.isBackground = true;
                    if (w.role) wo.role = w.role;
                    if (w.agent) wo.agent = w.agent;
                    return wo;
                }),
            };
            if (allBg) { obj.isBackground = true; obj.role = 'x-bg'; }
            if (grp[0].agent) obj.agent = grp[0].agent;
            if (grp[0].songPart) obj.songPart = grp[0].songPart;
            return obj;
        });
    }

    function computeLineBreakModalResult() {
        const scope = el('lb-scope') ? el('lb-scope').value : 'all';
        const { selIds, useSelected } = getTargetLinesInfo(scope);
        const allLines = typeof lines !== 'undefined' ? lines : [];

        if (!allLines.length) return { newAllLines: [], beforeCount: 0, afterCount: 0, changed: false };

        if (!useSelected) {
            const regrouped = buildRegroupedLines(allLines, lbOpts);
            regrouped.forEach((l, i) => { l.id = i + 1; });
            return {
                newAllLines: regrouped,
                beforeCount: allLines.length,
                afterCount: regrouped.length,
                changed: regrouped.length !== allLines.length || regrouped.some((l, i) => !allLines[i] || l.text !== allLines[i].text),
            };
        }

        // Deep-clone unselected lines so previewing NEVER mutates live editor line/word IDs
        const out = [];
        let buf = [];
        const flushBuf = () => {
            if (!buf.length) return;
            out.push(...buildRegroupedLines(buf, lbOpts));
            buf = [];
        };
        for (const l of allLines) {
            if (selIds.has(l.id)) {
                buf.push(l);
            } else {
                flushBuf();
                out.push(JSON.parse(JSON.stringify(l)));
            }
        }
        flushBuf();

        let wId = 1;
        out.forEach((l, i) => {
            l.id = i + 1;
            if (Array.isArray(l.words)) l.words.forEach((w) => { w.id = wId++; });
        });
        return {
            newAllLines: out,
            beforeCount: allLines.length,
            afterCount: out.length,
            changed: out.length !== allLines.length || out.some((l, i) => !allLines[i] || l.text !== allLines[i].text),
        };
    }

    function renderLineBreakModalPreview() {
        const summary = el('lb-summary');
        const previewWrap = el('lb-preview-wrap');
        const previewBox = el('lb-preview-box');
        const applyBtn = el('lb-apply');
        if (!summary || !previewWrap || !previewBox) return;

        const allLines = typeof lines !== 'undefined' ? lines : [];
        if (!allLines.length) {
            summary.innerHTML = '<span>No lyrics loaded in the editor.</span>';
            previewWrap.classList.add('tr-hidden');
            if (applyBtn) applyBtn.disabled = true;
            return;
        }

        const res = computeLineBreakModalResult();
        if (applyBtn) applyBtn.disabled = false;
        summary.innerHTML = `<span>Result: <b>${res.beforeCount}</b> lines → <b>${res.afterCount}</b> lines</span><span class="tr-mono" style="font-size:11px; color:var(--text-muted);">${lbOpts.pauseGap.toFixed(1)}s pause · max ${lbOpts.maxWords} words${lbOpts.breakDot ? ' · break "."' : ''}${lbOpts.breakComma ? ' · break ","' : ''}</span>`;

        previewWrap.classList.toggle('tr-hidden', !lbOpts.showPreview);
        if (lbOpts.showPreview) {
            const pvLines = res.newAllLines.map((l) => ({
                start: (l.startMs || 0) / 1000,
                end: (l.endMs || 0) / 1000,
                text: l.text || '',
                words: Array.isArray(l.words) ? l.words.map((w) => ({
                    word: w.text,
                    start: (w.startMs || 0) / 1000,
                    end: (w.endMs || 0) / 1000,
                })) : [],
                speaker: '',
            }));
            previewBox.classList.add('show-line-ts');
            renderLinesPreviewInto(previewBox, pvLines, {});
        }
    }

    function openLineBreakModal() {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        const modal = el('linebreak-modal');
        if (!modal) return;
        syncLineBreakControls();

        const { hasSel } = getTargetLinesInfo('selected');
        const scopeSel = el('lb-scope');
        if (scopeSel) {
            const selOpt = scopeSel.querySelector('option[value="selected"]');
            if (selOpt) selOpt.disabled = !hasSel;
            scopeSel.value = hasSel ? 'selected' : 'all';
        }
        renderLineBreakModalPreview();
        modal.style.display = 'flex';
    }

    function applyLineBreakModal() {
        const allLines = typeof lines !== 'undefined' ? lines : [];
        if (!allLines.length) {
            notify('No lyrics loaded in the editor.', 'warning');
            return;
        }
        const res = computeLineBreakModalResult();
        lines = res.newAllLines;
        if (typeof normalizeLines === 'function') normalizeLines(lines);
        if (typeof pushHistory === 'function') pushHistory();
        if (typeof renderTimeline === 'function') renderTimeline();
        if (typeof updateDisplay === 'function') updateDisplay();
        el('linebreak-modal').style.display = 'none';
        notify(`Formatted lines: ${res.beforeCount} → ${res.afterCount} lines.`, 'success', 3000);
    }

    // ── Pure Quick Break Tools (Break at ".", Break at ",", and Max Words / Line) ──
    function isBlankGhostToken(w) {
        const t = String(w && w.text || '').trim();
        return !t || t === '\\' || t === '[Empty]';
    }

    function computeQuickBreakLines(allLines, mode, maxWords) {
        const isMaxWords = mode === 'maxWords';
        const re = mode === 'dot' ? DOT_RE : COMMA_RE;
        const { selIds, hasSel } = getTargetLinesInfo('selected');
        const out = [];
        let splitEvents = 0;
        let linesAffected = 0;

        for (const l of allLines) {
            const shouldProcess = !hasSel || selIds.has(l.id);
            if (!shouldProcess) {
                out.push(l);
                continue;
            }

            const hasWords = Array.isArray(l.words) && l.words.length > 0;
            const tokens = hasWords
                ? l.words.map((w) => ({ ...w }))
                : splitTextProportionally(l.text, Number(l.startMs) || 0, Math.max((Number(l.startMs) || 0) + 20, Number(l.endMs) || 20));

            if (tokens.length <= 1) {
                out.push(l);
                continue;
            }

            const groups = [];
            let cur = [];
            if (isMaxWords) {
                let curWordCount = 0;
                for (let i = 0; i < tokens.length; i++) {
                    const tok = tokens[i];
                    const blank = isBlankGhostToken(tok);
                    if (!blank && curWordCount >= maxWords) {
                        groups.push(cur);
                        cur = [];
                        curWordCount = 0;
                    }
                    cur.push(tok);
                    if (!blank) curWordCount++;
                }
            } else {
                for (let i = 0; i < tokens.length; i++) {
                    cur.push(tokens[i]);
                    const isLast = i === tokens.length - 1;
                    if (!isLast && endsWithPunct(tokens[i].text, re)) {
                        groups.push(cur);
                        cur = [];
                    }
                }
            }
            if (cur.length) groups.push(cur);

            if (groups.length <= 1) {
                out.push(l);
                continue;
            }

            linesAffected += 1;
            splitEvents += groups.length - 1;
            groups.forEach((grp) => {
                const startMs = Math.min(...grp.map((w) => Number(w.startMs) || 0));
                const endMs = Math.max(startMs + 20, ...grp.map((w) => Number(w.endMs) || Number(w.startMs) || 0));
                const textTokens = grp.filter((w) => !isBlankGhostToken(w));
                const newLine = {
                    id: 0,
                    startMs,
                    endMs,
                    text: textTokens.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim(),
                    words: grp.map((w) => ({ ...w })),
                };
                if (l.agent) newLine.agent = l.agent;
                if (l.songPart) newLine.songPart = l.songPart;
                if (l.isBackground) newLine.isBackground = true;
                if (l.role) newLine.role = l.role;
                out.push(newLine);
            });
        }

        return { out, splitEvents, linesAffected, hasSel, selCount: selIds.size };
    }

    function quickBreakEditorLines(mode, overrideMaxWords) {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        const allLines = typeof lines !== 'undefined' ? lines : [];
        if (!allLines.length) {
            notify('No lyrics loaded in the editor.', 'warning');
            return;
        }

        const isMaxWords = mode === 'maxWords';
        const maxWords = isMaxWords
            ? Math.round(clampNum(parseInt(overrideMaxWords ?? lbOpts.maxWords, 10), 2, 40, DEFAULT_LB.maxWords))
            : 0;
        const label = mode === 'dot' ? '.' : ',';
        const beforeCount = allLines.length;
        const { out, splitEvents } = computeQuickBreakLines(allLines, mode, maxWords);

        if (splitEvents === 0) {
            notify(
                isMaxWords
                    ? `No lines exceed ${maxWords} words to split.`
                    : `No "${label}" line breaks found to split.`,
                'info',
                2800
            );
            return;
        }

        let wId = 1;
        out.forEach((l, i) => {
            l.id = i + 1;
            if (Array.isArray(l.words)) l.words.forEach((w) => { w.id = wId++; });
        });

        lines = out;
        if (typeof normalizeLines === 'function') normalizeLines(lines);
        if (typeof pushHistory === 'function') pushHistory();
        if (typeof renderTimeline === 'function') renderTimeline();
        if (typeof updateDisplay === 'function') updateDisplay();

        notify(
            isMaxWords
                ? `Max Words (${maxWords}): ${beforeCount} → ${lines.length} lines (+${splitEvents} split${splitEvents === 1 ? '' : 's'}).`
                : `Break at "${label}": ${beforeCount} → ${lines.length} lines (+${splitEvents} split${splitEvents === 1 ? '' : 's'}).`,
            'success',
            3200
        );
    }

    function parseQuickMaxWordsInput() {
        const input = el('qmw-input');
        if (!input) return null;
        const raw = String(input.value || '').trim();
        if (!/^\d+$/.test(raw)) return null;
        const n = parseInt(raw, 10);
        if (!Number.isFinite(n) || n < 2 || n > 40) return null;
        return n;
    }

    function updateQuickMaxWordsPreview() {
        const preview = el('qmw-preview');
        const applyBtn = el('qmw-apply');
        if (!preview) return;

        const n = parseQuickMaxWordsInput();
        document.querySelectorAll('.qmw-preset-btn').forEach((btn) => {
            btn.classList.toggle('active', n !== null && Number(btn.dataset.words) === n);
        });

        preview.classList.remove('has-splits', 'is-error');
        if (n === null) {
            preview.textContent = 'Enter a whole number between 2 and 40.';
            preview.classList.add('is-error');
            if (applyBtn) applyBtn.disabled = true;
            return;
        }

        const allLines = typeof lines !== 'undefined' ? lines : [];
        if (!allLines.length) {
            preview.textContent = 'No lyrics loaded in the editor.';
            if (applyBtn) applyBtn.disabled = true;
            return;
        }

        const res = computeQuickBreakLines(allLines, 'maxWords', n);
        const scope = res.hasSel ? `in ${res.selCount} selected line${res.selCount === 1 ? '' : 's'}` : 'across all lines';
        if (res.splitEvents > 0) {
            preview.innerHTML = `<span>Will split <b>${res.linesAffected}</b> line${res.linesAffected === 1 ? '' : 's'} (${allLines.length} → <b>${res.out.length}</b> lines, +${res.splitEvents} split${res.splitEvents === 1 ? '' : 's'}) ${scope}.</span>`;
            preview.classList.add('has-splits');
            if (applyBtn) applyBtn.disabled = false;
        } else {
            preview.textContent = `No lines exceed ${n} words ${scope}.`;
            if (applyBtn) applyBtn.disabled = true;
        }
    }

    function openQuickMaxWordsModal() {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        const allLines = typeof lines !== 'undefined' ? lines : [];
        if (!allLines.length) {
            notify('No lyrics loaded in the editor.', 'warning');
            return;
        }
        const modal = el('quick-max-words-modal');
        const input = el('qmw-input');
        if (!modal || !input) return;
        input.value = String(lbOpts.maxWords);
        modal.style.display = 'flex';
        updateQuickMaxWordsPreview();
        input.focus();
        input.select();
    }

    function applyQuickMaxWordsModal() {
        const n = parseQuickMaxWordsInput();
        const input = el('qmw-input');
        if (n === null) {
            notify('Enter a whole number between 2 and 40.', 'warning');
            if (input) {
                input.focus();
                input.select();
            }
            return;
        }
        lbOpts.maxWords = n;
        saveLbOpts();
        syncLineBreakControls();
        if (el('quick-max-words-modal')) el('quick-max-words-modal').style.display = 'none';
        quickBreakEditorLines('maxWords', n);
    }

    // ── Raw JSON Import (Cohere Transcribe 2, WhisperX Local, speech.cpp & audio.cpp) ──
    function unwrapRawJson(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        if (raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result) &&
            (Array.isArray(raw.result.segments) || Array.isArray(raw.result.words) || Array.isArray(raw.result.tokens) ||
             (typeof raw.result.text === 'string' && raw.result.text.trim()))) {
            return raw.result;
        }
        return raw;
    }

    function detectAndNormalizeRawJson(rawObj, fileName = '') {
        const payload = unwrapRawJson(rawObj);
        if (!payload) throw new Error('JSON root must be an object.');

        const hasSegments = Array.isArray(payload.segments) && payload.segments.length > 0;
        const hasWords = Array.isArray(payload.words) && payload.words.length > 0;
        const hasTokens = Array.isArray(payload.tokens) && payload.tokens.length > 0;
        const hasText = typeof payload.text === 'string' && payload.text.trim().length > 0;

        if (!hasSegments && !hasWords && !hasTokens && !hasText) {
            throw new Error('Could not find "segments", "words", "tokens", or "text" in this JSON.');
        }

        const modelStr = String(payload.model || '');
        const isExplicitSpeechCpp = hasTokens ||
            typeof payload.stop === 'string' ||
            Array.isArray(payload.languages) ||
            typeof payload.untimed === 'string' ||
            (isPlainObj(payload.usage) && payload.usage.type === 'duration') ||
            (hasSegments && payload.segments.some((s) => isPlainObj(s) && (s.type === 'transcript.text.segment' || Array.isArray(s.speakers) || typeof s.speaker === 'number'))) ||
            /(?:qwen3-asr|reazonspeech|parakeet|haas|nemotron|klab-asr|kanaria|zonos3|\.gguf)/i.test(modelStr);

        const isExplicitWhisperX = Boolean(payload.source_file) ||
            Boolean(payload.output_language || payload.source_language) ||
            /^(tiny|base|small|medium|large|turbo)/i.test(modelStr) ||
            (hasSegments && payload.segments.some((s) => isPlainObj(s) && (Array.isArray(s.words) || 'avg_logprob' in s || 'no_speech_prob' in s || 'seek' in s))) ||
            (hasWords && payload.words.some((w) => isPlainObj(w) && 'score' in w));

        const isExplicitCohere = payload.mode === 'align' ||
            'alignment_error' in payload ||
            'model_fallback' in payload ||
            /^CohereLabs\//i.test(modelStr);

        const isExplicitAudioCpp = Array.isArray(payload.speaker_turns) ||
            (hasWords && payload.words.some((w) => isPlainObj(w) && ('start_sample' in w || 'end_sample' in w))) ||
            (hasSegments && payload.segments.some((s) => isPlainObj(s) && ('start_sample' in s || 'end_sample' in s))) ||
            (isPlainObj(payload.timing) && ('audio_duration_ms' in payload.timing || 'wall_ms' in payload.timing));

        const fakeFile = fileName ? { name: fileName } : null;
        if (isExplicitAudioCpp) {
            // Preserve `\n`-delimited lines immediately when importing audio.cpp JSON without `segments`
            const preserveNewlines = !hasSegments && hasWords && typeof payload.text === 'string' && payload.text.includes('\n');
            return normalizeAudioCppResult(payload, fakeFile, preserveNewlines ? { mode: 'align', text: payload.text } : {});
        }
        if (isExplicitSpeechCpp) {
            return normalizeSpeechCppResult(payload, fakeFile);
        }
        if (isExplicitWhisperX) {
            return normalizeWhisperXResult(payload, fakeFile);
        }
        if (isExplicitCohere) {
            return normalizeCohereResult(payload, fakeFile, payload.mode === 'align' ? 'align' : 'transcribe');
        }
        if (cfg.provider === 'audiocpp') {
            return normalizeAudioCppResult(payload, fakeFile);
        }
        if (cfg.provider === 'speechcpp') {
            return normalizeSpeechCppResult(payload, fakeFile);
        }
        if (hasSegments) {
            return normalizeWhisperXResult(payload, fakeFile);
        }
        return normalizeCohereResult(payload, fakeFile, payload.mode === 'align' ? 'align' : 'transcribe');
    }

    function openImportRawJsonModal() {
        if (el('tools-menu')) el('tools-menu').classList.remove('open');
        const m = el('import-raw-json-modal');
        if (!m) return;
        const st = el('irj-status');
        if (st) st.classList.add('tr-hidden');
        m.style.display = 'flex';
        setTimeout(() => { if (el('irj-textarea')) el('irj-textarea').focus(); }, 30);
    }

    function importRawJsonText(rawText, mode, fileName = '') {
        const st = el('irj-status');
        const stText = el('irj-status-text');
        const showErr = (msg) => {
            if (st && stText) {
                st.className = 'tr-status-line err';
                stText.textContent = msg;
            }
            notify(msg, 'error', 4000);
        };

        const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
        if (!trimmed) {
            showErr('Paste Raw JSON text or load a .json / .txt file first.');
            return false;
        }

        let parsed;
        try {
            parsed = JSON.parse(trimmed);
        } catch (err) {
            showErr(`Invalid JSON: ${err.message}`);
            return false;
        }

        let normalized;
        try {
            normalized = detectAndNormalizeRawJson(parsed, fileName);
        } catch (err) {
            showErr(err.message);
            return false;
        }

        if (isRunning && mode !== 'direct') {
            notify('Wait for the running transcription job to finish (or abort it) before loading into Preview.', 'warning', 4000);
            return false;
        }

        el('import-raw-json-modal').style.display = 'none';

        if (mode === 'direct') {
            const hadLyrics = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);
            if (hadLyrics && !confirm(`Replace currently loaded lyrics (${typeof lines !== 'undefined' ? lines.length : 0} line(s)) with this imported JSON?`)) {
                return false;
            }
            return applyResultToEditor(normalized, { replaced: hadLyrics });
        }

        // Load into Transcribe modal Preview & Raw JSON tabs (scoped to that provider tab)
        normalized.elapsed = '—';
        normalized.raw = parsed;
        const targetProvider = normalized.provider === 'whisperx'
            ? 'whisperx'
            : (normalized.provider === 'speechcpp'
                ? 'speechcpp'
                : (normalized.provider === 'audiocpp' ? 'audiocpp' : 'cohere'));
        lastResults[targetProvider] = normalized;
        cfg.provider = targetProvider;
        saveCfg();

        el('transcribe-modal').style.display = 'flex';
        syncTranscribeFormFromState();
        resolveEditorAudioFile().then(() => refreshAudioUI());
        syncResultViewForProvider();
        el('tr-out-tab-preview').click();

        const label = providerTag(targetProvider);
        setStatus(`Imported ${label} Raw JSON · ${normalized.words.length} words.`, 'ok');
        notify(`Imported ${label} Raw JSON into Preview. Adjust line rules if needed, then click Load into Editor.`, 'success', 3800);
        return true;
    }

    // ── Check if punctuation exists in current preview/editor (warning hint) ──
    function warnIfNoPunct(source, re, label) {
        if (!source || !source.length) return;
        const hasMatch = source.some((t) => endsWithPunct(t, re));
        if (!hasMatch) {
            notify(`No "${label}" punctuation found in the current text.`, 'warning', 3200);
        }
    }

    // ── Wire Events ──
    function bindEvents() {
        // Keep Quick Break menu label/title synced with persisted Max Words / Line
        syncLineBreakControls();

        // Toolbar & Menu entry points
        if (el('tool-transcribe-api')) el('tool-transcribe-api').onclick = () => openTranscribeModal();
        if (el('tool-import-raw-json')) el('tool-import-raw-json').onclick = () => openImportRawJsonModal();
        if (el('tool-line-break-settings')) el('tool-line-break-settings').onclick = () => openLineBreakModal();
        if (el('tool-break-at-dot')) el('tool-break-at-dot').onclick = () => quickBreakEditorLines('dot');
        if (el('tool-break-at-comma')) el('tool-break-at-comma').onclick = () => quickBreakEditorLines('comma');
        if (el('tool-break-max-words')) el('tool-break-max-words').onclick = () => openQuickMaxWordsModal();
        if (el('btn-quick-transcribe')) el('btn-quick-transcribe').onclick = () => openQuickTranscribeConfirm();

        // Quick Transcribe Confirm modal
        if (el('qt-cancel')) el('qt-cancel').onclick = () => {
            returnToQuickConfirm = false;
            el('quick-transcribe-confirm-modal').style.display = 'none';
        };
        if (el('qt-configure')) el('qt-configure').onclick = () => {
            // Keep Quick Transcribe popup open underneath so closing settings returns to it
            openTranscribeModal({ fromQuickConfirm: true });
        };
        if (el('qt-continue')) el('qt-continue').onclick = async () => {
            el('quick-transcribe-confirm-modal').style.display = 'none';
            await resolveEditorAudioFile();
            if (!getSelectedAudioFile()) {
                // Only open the full popup when there is no audio loaded yet
                openTranscribeModal();
                setStatus('No audio file loaded yet. Drop or select an audio file to transcribe.', 'warn');
                notify('Load an audio file first or drop one into the popup.', 'warning', 3500);
                return;
            }
            syncTranscribeFormFromState();
            runRequest({ autoLoad: true, compactWidget: true });
        };

        // Compact Quick Transcribe progress & abort widget buttons
        if (el('qt-prog-abort')) el('qt-prog-abort').onclick = abortActive;
        if (el('qt-prog-close')) el('qt-prog-close').onclick = () => {
            if (el('qt-progress-widget')) el('qt-progress-widget').classList.add('tr-hidden');
        };
        if (el('qt-prog-expand')) el('qt-prog-expand').onclick = () => {
            if (el('qt-progress-widget')) el('qt-progress-widget').classList.add('tr-hidden');
            openTranscribeModal();
        };

        // Transcribe modal close & reset buttons
        if (el('tr-close-top')) el('tr-close-top').onclick = closeTranscribeModal;
        if (el('tr-btn-cancel-modal')) el('tr-btn-cancel-modal').onclick = closeTranscribeModal;
        if (el('tr-btn-reset')) el('tr-btn-reset').onclick = resetTranscribeSettings;

        // Provider switch
        const switchProviderTab = (prov) => {
            cfg.provider = prov;
            saveCfg();
            syncTranscribeFormFromState();
            syncResultViewForProvider();
            checkHealth(false);
        };
        el('tr-prov-cohere').onclick = () => switchProviderTab('cohere');
        el('tr-prov-whisperx').onclick = () => switchProviderTab('whisperx');
        if (el('tr-prov-speechcpp')) el('tr-prov-speechcpp').onclick = () => switchProviderTab('speechcpp');
        if (el('tr-prov-audiocpp')) el('tr-prov-audiocpp').onclick = () => switchProviderTab('audiocpp');

        // Health pill
        el('tr-health-pill').onclick = () => checkHealth(false);

        // Cohere connection & params (don't auto-send existing X-API-Key to a newly edited URL)
        el('tr-cohere-url').onchange = () => {
            const newUrl = el('tr-cohere-url').value.trim();
            const changed = newUrl !== cfg.cohere.url;
            cfg.cohere.url = newUrl;
            saveCfg();
            if (changed && cfg.cohere.apiKey) {
                setStatus('URL changed — click the health pill to verify connection.', 'idle');
            } else {
                checkHealth(false);
            }
        };
        el('tr-cohere-key').onchange = () => { cfg.cohere.apiKey = el('tr-cohere-key').value.trim(); checkHealth(false); };
        el('tr-cohere-model').onchange = () => { cfg.cohere.model = el('tr-cohere-model').value; saveCfg(); };
        el('tr-cohere-switch').onclick = switchCohereModel;
        el('tr-tab-transcribe').onclick = () => { cfg.cohere.mode = 'transcribe'; saveCfg(); syncTranscribeFormFromState(); };
        el('tr-tab-align').onclick = () => { cfg.cohere.mode = 'align'; saveCfg(); syncTranscribeFormFromState(); };
        el('tr-cohere-lang').onchange = () => { cfg.cohere.language = el('tr-cohere-lang').value; saveCfg(); };
        el('tr-cohere-res').onchange = () => { cfg.cohere.resolution = el('tr-cohere-res').value; saveCfg(); };
        el('tr-cohere-mode').onchange = () => { cfg.cohere.transcriptMode = el('tr-cohere-mode').value; saveCfg(); };
        el('tr-cohere-punc').onchange = () => { cfg.cohere.punctuation = el('tr-cohere-punc').checked; saveCfg(); };
        el('tr-cohere-words').onchange = () => { cfg.cohere.wordTimestamps = el('tr-cohere-words').checked; saveCfg(); };
        el('tr-cohere-maxtok').onchange = () => { cfg.cohere.maxTokens = clampNum(parseInt(el('tr-cohere-maxtok').value, 10), 32, 4096, 512); saveCfg(); };
        el('tr-cohere-beams').onchange = () => { cfg.cohere.numBeams = clampNum(parseInt(el('tr-cohere-beams').value, 10), 1, 8, 1); saveCfg(); };
        el('tr-cohere-temp').onchange = () => { cfg.cohere.temperature = clampNum(parseFloat(el('tr-cohere-temp').value), 0, 1.5, 0); saveCfg(); };
        el('tr-cohere-rep').onchange = () => { cfg.cohere.repPenalty = clampNum(parseFloat(el('tr-cohere-rep').value), 0.8, 2.0, 1.0); saveCfg(); };
        el('tr-align-text').oninput = updateAlignStats;
        el('tr-btn-fill-lyrics').onclick = () => {
            const allLines = typeof lines !== 'undefined' ? lines : [];
            if (!allLines.length) {
                notify('No lyrics currently loaded in the editor.', 'info', 2500);
                return;
            }
            el('tr-align-text').value = allLines.map((l) => String(l.text || '').trim()).filter(Boolean).join('\n');
            updateAlignStats();
            notify(`Copied ${allLines.length} lines from editor.`, 'success', 2000);
        };

        // WhisperX connection & params
        el('tr-wx-url').onchange = () => { cfg.whisperx.url = el('tr-wx-url').value.trim(); saveCfg(); checkHealth(false); };
        el('tr-wx-apimode').onchange = () => { cfg.whisperx.apiMode = el('tr-wx-apimode').value; saveCfg(); };
        el('tr-wx-task').onchange = () => {
            cfg.whisperx.task = el('tr-wx-task').value;
            el('tr-wx-align').disabled = cfg.whisperx.task === 'translate';
            saveCfg();
            updateRunButtonLabel();
        };
        el('tr-wx-model').onchange = () => { cfg.whisperx.model = el('tr-wx-model').value; saveCfg(); };
        el('tr-wx-device').onchange = () => { cfg.whisperx.device = el('tr-wx-device').value; saveCfg(); };
        el('tr-wx-compute').onchange = () => { cfg.whisperx.computeType = el('tr-wx-compute').value; saveCfg(); };
        el('tr-wx-lang').onchange = () => { cfg.whisperx.language = el('tr-wx-lang').value; saveCfg(); };
        el('tr-wx-batch').oninput = () => {
            cfg.whisperx.batchSize = clampNum(parseInt(el('tr-wx-batch').value, 10), 1, 16, 4);
            el('tr-wx-batch-val').textContent = String(cfg.whisperx.batchSize);
            saveCfg();
        };
        el('tr-wx-align').onchange = () => { cfg.whisperx.align = el('tr-wx-align').checked; saveCfg(); };
        el('tr-wx-fallback').onchange = () => { cfg.whisperx.autoFallback = el('tr-wx-fallback').checked; saveCfg(); };
        el('tr-wx-diarize').onchange = () => {
            cfg.whisperx.diarize = el('tr-wx-diarize').checked;
            el('tr-wx-token-box').classList.toggle('tr-hidden', !cfg.whisperx.diarize);
            saveCfg();
        };
        el('tr-wx-minspk').onchange = () => { cfg.whisperx.minSpeakers = clampNum(parseInt(el('tr-wx-minspk').value, 10), 0, 30, 0); saveCfg(); };
        el('tr-wx-maxspk').onchange = () => { cfg.whisperx.maxSpeakers = clampNum(parseInt(el('tr-wx-maxspk').value, 10), 0, 30, 0); saveCfg(); };
        el('tr-wx-keep-seg').onchange = () => {
            cfg.whisperx.keepSegments = el('tr-wx-keep-seg').checked;
            saveCfg();
            renderPreview();
        };

        // speech.cpp connection & params (don't auto-send existing Bearer key to a newly edited URL)
        if (el('tr-sc-url')) {
            el('tr-sc-url').onchange = () => {
                const newUrl = el('tr-sc-url').value.trim() || DEFAULT_CFG.speechcpp.url;
                const changed = newUrl !== cfg.speechcpp.url;
                cfg.speechcpp.url = newUrl;
                speechCppServerInfo.checked = false;
                saveCfg();
                syncSpeechCppCommandHint();
                if (changed && cfg.speechcpp.apiKey) {
                    setStatus('URL changed — click the health pill to verify connection.', 'idle');
                } else {
                    checkHealth(false);
                }
            };
        }
        if (el('tr-sc-copy-cmd')) {
            el('tr-sc-copy-cmd').onclick = () => copySafe(getSpeechCppServeCommand(), 'speech serve command copied.');
        }
        if (el('tr-sc-key')) {
            el('tr-sc-key').onchange = () => {
                cfg.speechcpp.apiKey = el('tr-sc-key').value.trim();
                checkHealth(false);
            };
        }
        if (el('tr-sc-model')) {
            el('tr-sc-model').onchange = () => {
                cfg.speechcpp.model = el('tr-sc-model').value;
                saveCfg();
            };
        }
        if (el('tr-sc-refresh')) {
            el('tr-sc-refresh').onclick = () => checkHealth(true);
        }
        if (el('tr-sc-lang')) {
            el('tr-sc-lang').onchange = () => {
                cfg.speechcpp.language = el('tr-sc-lang').value;
                saveCfg();
            };
        }
        if (el('tr-sc-vad')) {
            el('tr-sc-vad').onchange = () => {
                cfg.speechcpp.vadMode = el('tr-sc-vad').value;
                if (el('tr-sc-vad-box')) el('tr-sc-vad-box').classList.toggle('tr-hidden', cfg.speechcpp.vadMode !== 'server_vad');
                saveCfg();
            };
        }
        if (el('tr-sc-vad-thresh')) {
            el('tr-sc-vad-thresh').onchange = () => {
                cfg.speechcpp.vadThreshold = clampNum(parseFloat(el('tr-sc-vad-thresh').value), 0.05, 0.95, 0.5);
                el('tr-sc-vad-thresh').value = cfg.speechcpp.vadThreshold;
                saveCfg();
            };
        }
        if (el('tr-sc-vad-pad')) {
            el('tr-sc-vad-pad').onchange = () => {
                cfg.speechcpp.vadPrefixPaddingMs = Math.round(clampNum(parseInt(el('tr-sc-vad-pad').value, 10), 0, 2000, 300));
                el('tr-sc-vad-pad').value = cfg.speechcpp.vadPrefixPaddingMs;
                saveCfg();
            };
        }
        if (el('tr-sc-vad-sil')) {
            el('tr-sc-vad-sil').onchange = () => {
                cfg.speechcpp.vadSilenceDurationMs = Math.round(clampNum(parseInt(el('tr-sc-vad-sil').value, 10), 100, 5000, 500));
                el('tr-sc-vad-sil').value = cfg.speechcpp.vadSilenceDurationMs;
                saveCfg();
            };
        }
        if (el('tr-sc-tmode')) {
            el('tr-sc-tmode').onchange = () => {
                cfg.speechcpp.transcriptMode = el('tr-sc-tmode').value;
                saveCfg();
            };
        }
        if (el('tr-sc-decoding')) {
            el('tr-sc-decoding').onchange = () => {
                cfg.speechcpp.decoding = el('tr-sc-decoding').value;
                saveCfg();
            };
        }
        if (el('tr-sc-timestamps')) {
            el('tr-sc-timestamps').onchange = () => {
                cfg.speechcpp.wordTimestamps = el('tr-sc-timestamps').checked;
                saveCfg();
            };
        }
        if (el('tr-sc-diarize')) {
            el('tr-sc-diarize').onchange = () => {
                cfg.speechcpp.diarize = el('tr-sc-diarize').checked;
                if (el('tr-sc-timestamps')) el('tr-sc-timestamps').disabled = cfg.speechcpp.diarize;
                saveCfg();
            };
        }
        if (el('tr-sc-prompt')) {
            el('tr-sc-prompt').onchange = () => {
                cfg.speechcpp.prompt = el('tr-sc-prompt').value;
                saveCfg();
            };
        }
        if (el('tr-sc-noise')) {
            el('tr-sc-noise').onchange = () => {
                cfg.speechcpp.noiseReduction = el('tr-sc-noise').value;
                saveCfg();
            };
        }
        if (el('tr-sc-keywords')) {
            el('tr-sc-keywords').onchange = () => {
                cfg.speechcpp.keywords = el('tr-sc-keywords').value;
                saveCfg();
            };
        }
        if (el('tr-sc-keep-seg')) {
            el('tr-sc-keep-seg').onchange = () => {
                cfg.speechcpp.keepSegments = el('tr-sc-keep-seg').checked;
                saveCfg();
                renderPreview();
            };
        }

        // audio.cpp connection & params (don't auto-send existing Bearer key to a newly edited URL)
        if (el('tr-ac-url')) {
            el('tr-ac-url').onchange = () => {
                const newUrl = el('tr-ac-url').value.trim() || DEFAULT_CFG.audiocpp.url;
                const changed = newUrl !== cfg.audiocpp.url;
                cfg.audiocpp.url = newUrl;
                audioCppServerInfo.checked = false;
                saveCfg();
                syncAudioCppCommandHint();
                if (changed && cfg.audiocpp.apiKey) {
                    setStatus('URL changed — click the health pill to verify connection.', 'idle');
                } else {
                    checkHealth(false);
                }
            };
        }
        if (el('tr-ac-copy-cmd')) {
            el('tr-ac-copy-cmd').onclick = () => copySafe(getAudioCppServeCommand(), 'audiocpp_server command copied.');
        }
        if (el('tr-ac-key')) {
            el('tr-ac-key').onchange = () => {
                cfg.audiocpp.apiKey = el('tr-ac-key').value.trim();
                checkHealth(false);
            };
        }
        if (el('tr-ac-model')) {
            el('tr-ac-model').onchange = () => {
                cfg.audiocpp.model = el('tr-ac-model').value;
                saveCfg();
                updateAudioCppServerUI(audioCppServerInfo.checked ? audioCppServerInfo : null);
            };
        }
        if (el('tr-ac-refresh')) {
            el('tr-ac-refresh').onclick = () => checkHealth(true);
        }
        if (el('tr-ac-tab-transcribe')) {
            el('tr-ac-tab-transcribe').onclick = () => {
                cfg.audiocpp.mode = 'transcribe';
                saveCfg();
                syncTranscribeFormFromState();
            };
        }
        if (el('tr-ac-tab-align')) {
            el('tr-ac-tab-align').onclick = () => {
                cfg.audiocpp.mode = 'align';
                saveCfg();
                syncTranscribeFormFromState();
            };
        }
        if (el('tr-ac-align-text')) {
            el('tr-ac-align-text').oninput = updateAudioCppAlignStats;
        }
        if (el('tr-ac-btn-fill-lyrics')) {
            el('tr-ac-btn-fill-lyrics').onclick = () => {
                const allLines = typeof lines !== 'undefined' ? lines : [];
                if (!allLines.length) {
                    notify('No lyrics currently loaded in the editor.', 'info', 2500);
                    return;
                }
                if (el('tr-ac-align-text')) {
                    el('tr-ac-align-text').value = allLines.map((l) => String(l.text || '').trim()).filter(Boolean).join('\n');
                }
                updateAudioCppAlignStats();
                notify(`Copied ${allLines.length} lines from editor.`, 'success', 2000);
            };
        }
        if (el('tr-ac-lang')) {
            el('tr-ac-lang').onchange = () => {
                cfg.audiocpp.language = el('tr-ac-lang').value;
                saveCfg();
            };
        }
        if (el('tr-ac-align-batched')) {
            el('tr-ac-align-batched').onchange = () => {
                cfg.audiocpp.alignBatched = el('tr-ac-align-batched').checked;
                saveCfg();
                if (el('tr-ac-align-text')) el('tr-ac-align-text').disabled = cfg.audiocpp.alignBatched;
                if (el('tr-ac-btn-fill-lyrics')) el('tr-ac-btn-fill-lyrics').disabled = cfg.audiocpp.alignBatched;
            };
        }
        if (el('tr-ac-chunk-sec')) {
            el('tr-ac-chunk-sec').onchange = () => {
                const v = Number(el('tr-ac-chunk-sec').value);
                cfg.audiocpp.maxChunkSec = [0, 25, 30, 60, 90, 120, 300].includes(v) ? v : 0;
                saveCfg();
            };
        }
        if (el('tr-ac-timestamps')) {
            el('tr-ac-timestamps').onchange = () => {
                cfg.audiocpp.returnTimestamps = el('tr-ac-timestamps').checked;
                saveCfg();
            };
        }
        if (el('tr-ac-prompt')) {
            el('tr-ac-prompt').onchange = () => {
                cfg.audiocpp.prompt = el('tr-ac-prompt').value;
                saveCfg();
            };
        }
        if (el('tr-ac-options-json')) {
            el('tr-ac-options-json').onchange = () => {
                cfg.audiocpp.optionsJson = el('tr-ac-options-json').value;
                saveCfg();
            };
        }
        if (el('tr-ac-keep-seg')) {
            el('tr-ac-keep-seg').onchange = () => {
                cfg.audiocpp.keepSegments = el('tr-ac-keep-seg').checked;
                saveCfg();
                renderPreview();
            };
        }

        // Audio dropzone inside Transcribe modal
        const dz = el('tr-dropzone');
        const fi = el('tr-audio-input');
        dz.onclick = () => fi.click();
        dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } };
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
        dz.ondragleave = () => dz.classList.remove('drag');
        dz.ondrop = (e) => {
            e.preventDefault();
            dz.classList.remove('drag');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                customAudioFile = e.dataTransfer.files[0];
                customAudioSource = 'file';
                setMicStatus('');
                refreshAudioUI();
            }
        };
        fi.onchange = () => {
            if (fi.files && fi.files[0]) {
                customAudioFile = fi.files[0];
                customAudioSource = 'file';
                setMicStatus('');
                refreshAudioUI();
            }
        };
        el('tr-btn-clear-audio').onclick = () => {
            customAudioFile = null;
            customAudioSource = null;
            fi.value = '';
            setMicStatus('');
            refreshAudioUI();
        };
        if (el('tr-btn-load-audio-editor')) {
            el('tr-btn-load-audio-editor').onclick = loadCustomAudioToEditor;
        }
        if (el('tr-mic-btn')) el('tr-mic-btn').onclick = toggleMicRecording;
        if (el('tr-mic-refresh')) el('tr-mic-refresh').onclick = () => refreshMicDevices(true);
        if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
            navigator.mediaDevices.addEventListener('devicechange', () => {
                if (!micStream) refreshMicDevices(false);
            });
        }

        // Run & Abort & Apply
        el('tr-btn-run').onclick = () => runRequest({ autoLoad: false });
        if (el('tr-btn-run-top')) el('tr-btn-run-top').onclick = () => runRequest({ autoLoad: false });
        el('tr-btn-abort').onclick = abortActive;
        if (el('tr-btn-abort-top')) el('tr-btn-abort-top').onclick = abortActive;
        if (el('tr-btn-apply-both')) {
            el('tr-btn-apply-both').onclick = () => {
                const cur = getCurrentResult();
                if (!cur || !customAudioFile) return;
                if (typeof handleAudioFile !== 'function') {
                    notify('Editor audio loader is unavailable.', 'error');
                    return;
                }

                const curAudioName = (typeof audioFullname !== 'undefined' && audioFullname) ? audioFullname : '';
                const hasAudio = Boolean(curAudioName) || Boolean(typeof audio !== 'undefined' && audio && audio.src);
                const hasLyrics = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);
                if (hasAudio || hasLyrics) {
                    const parts = [];
                    if (hasAudio) parts.push(`audio${curAudioName ? ` ("${curAudioName}")` : ''}`);
                    if (hasLyrics) parts.push(`lyrics (${typeof lines !== 'undefined' ? lines.length : 0} line(s))`);
                    const msg = `Replace currently loaded ${parts.join(' and ')} with "${customAudioFile.name}" and this transcription result?`;
                    if (!confirm(msg)) return;
                }

                const fileToLoad = customAudioFile;
                handleAudioFile(fileToLoad, false);
                activeEditorAudioFile = fileToLoad;
                customAudioFile = null;
                customAudioSource = null;
                if (el('tr-audio-input')) el('tr-audio-input').value = '';
                refreshAudioUI();

                if (applyResultToEditor(cur, { replaced: hasLyrics })) {
                    closeTranscribeModal({ dismissQuickConfirm: true });
                }
            };
        }
        el('tr-btn-apply').onclick = () => {
            const cur = getCurrentResult();
            if (!cur) return;
            const hadLyrics = (typeof lines !== 'undefined' && lines.length > 0) || Boolean(typeof lyricsFullname !== 'undefined' && lyricsFullname);
            if (applyResultToEditor(cur, { replaced: hadLyrics })) {
                closeTranscribeModal({ dismissQuickConfirm: true });
            }
        };

        // Output tabs (Preview / Raw JSON)
        el('tr-out-tab-preview').onclick = () => {
            el('tr-out-tab-preview').classList.add('active');
            el('tr-out-tab-json').classList.remove('active');
            el('tr-out-tab-preview').setAttribute('aria-selected', 'true');
            el('tr-out-tab-json').setAttribute('aria-selected', 'false');
            el('tr-out-view-preview').classList.remove('tr-hidden');
            el('tr-out-view-json').classList.add('tr-hidden');
        };
        el('tr-out-tab-json').onclick = () => {
            el('tr-out-tab-json').classList.add('active');
            el('tr-out-tab-preview').classList.remove('active');
            el('tr-out-tab-json').setAttribute('aria-selected', 'true');
            el('tr-out-tab-preview').setAttribute('aria-selected', 'false');
            el('tr-out-view-json').classList.remove('tr-hidden');
            el('tr-out-view-preview').classList.add('tr-hidden');
        };
        el('tr-btn-copy-json').onclick = () => copySafe(el('tr-json-out').textContent, 'JSON copied.');
        if (el('tr-btn-import-json')) el('tr-btn-import-json').onclick = () => openImportRawJsonModal();
        if (el('tr-btn-import-json-2')) el('tr-btn-import-json-2').onclick = () => openImportRawJsonModal();

        // Import Raw JSON Modal events
        let irjLoadedFilename = '';
        let irjLoadedSnapshot = '';
        const loadIrjFile = (f) => {
            if (!f) return;
            if (f.size > MAX_RAW_JSON_BYTES) {
                notify('JSON file is too large (max 20 MB).', 'error');
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                const txt = String(reader.result || '');
                irjLoadedFilename = f.name;
                irjLoadedSnapshot = txt;
                el('irj-textarea').value = txt;
                const st = el('irj-status');
                const stText = el('irj-status-text');
                if (st && stText) {
                    st.className = 'tr-status-line ok';
                    stText.textContent = `Loaded file: ${f.name} (${formatBytes(f.size)})`;
                }
            };
            reader.onerror = () => notify('Failed to read JSON file.', 'error');
            reader.readAsText(f);
        };
        const closeIrj = () => {
            irjLoadedFilename = '';
            irjLoadedSnapshot = '';
            if (el('irj-file-input')) el('irj-file-input').value = '';
            if (el('import-raw-json-modal')) el('import-raw-json-modal').style.display = 'none';
        };
        if (el('irj-close-top')) el('irj-close-top').onclick = closeIrj;
        if (el('irj-cancel')) el('irj-cancel').onclick = closeIrj;
        if (el('irj-browse-btn')) el('irj-browse-btn').onclick = () => el('irj-file-input').click();
        if (el('irj-file-input')) {
            el('irj-file-input').onchange = (e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                loadIrjFile(f);
            };
        }
        if (el('irj-load-preview')) {
            el('irj-load-preview').onclick = () => {
                const val = el('irj-textarea').value;
                const fn = val === irjLoadedSnapshot ? irjLoadedFilename : '';
                if (importRawJsonText(val, 'preview', fn)) { irjLoadedFilename = ''; irjLoadedSnapshot = ''; }
            };
        }
        if (el('irj-load-direct')) {
            el('irj-load-direct').onclick = () => {
                const val = el('irj-textarea').value;
                const fn = val === irjLoadedSnapshot ? irjLoadedFilename : '';
                if (importRawJsonText(val, 'direct', fn)) { irjLoadedFilename = ''; irjLoadedSnapshot = ''; }
            };
        }
        if (el('irj-textarea')) {
            el('irj-textarea').oninput = () => {
                if (el('irj-textarea').value !== irjLoadedSnapshot) irjLoadedFilename = '';
            };
            el('irj-textarea').ondragover = (e) => { e.preventDefault(); };
            el('irj-textarea').ondrop = (e) => {
                const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (!f) return;
                e.preventDefault();
                loadIrjFile(f);
            };
        }
        el('tr-word-filter').oninput = renderPreview;
        if (el('tr-chk-autoscroll')) {
            el('tr-chk-autoscroll').onchange = () => { cfg.autoScroll = el('tr-chk-autoscroll').checked; saveCfg(); };
        }
        el('tr-chk-word-ts').onchange = () => { cfg.showWordTs = el('tr-chk-word-ts').checked; saveCfg(); renderPreview(); };
        el('tr-chk-line-ts').onchange = () => { cfg.showLineTs = el('tr-chk-line-ts').checked; saveCfg(); renderPreview(); };

        // Preview audio playback highlight sync
        const pvPlayer = el('tr-audio-player');
        if (pvPlayer) {
            pvPlayer.addEventListener('play', () => {
                cancelAnimationFrame(pvRafId);
                pvRafId = requestAnimationFrame(pvHighlightTick);
            });
            pvPlayer.addEventListener('pause', () => {
                cancelAnimationFrame(pvRafId);
            });
            pvPlayer.addEventListener('ended', () => {
                cancelAnimationFrame(pvRafId);
                syncPreviewHighlight(pvPlayer.currentTime || 0, false);
            });
            pvPlayer.addEventListener('seeked', () => {
                syncPreviewHighlight(pvPlayer.currentTime || 0, true);
            });
            pvPlayer.addEventListener('timeupdate', () => {
                if (document.hidden || pvPlayer.paused) {
                    syncPreviewHighlight(pvPlayer.currentTime || 0, !pvPlayer.paused);
                }
            });
        }

        // Custom spinner up/down buttons for Max Words / Line (both modals)
        const stepMaxWords = (delta, fromStandalone) => {
            const next = Math.round(clampNum(lbOpts.maxWords + delta, 2, 40, 10));
            if (next === lbOpts.maxWords) return;
            lbOpts.maxWords = next;
            saveLbOpts();
            syncLineBreakControls();
            if (fromStandalone) renderLineBreakModalPreview();
            else renderPreview();
        };
        if (el('tr-lb-maxw-inc')) el('tr-lb-maxw-inc').onclick = (e) => { e.preventDefault(); stepMaxWords(1, false); };
        if (el('tr-lb-maxw-dec')) el('tr-lb-maxw-dec').onclick = (e) => { e.preventDefault(); stepMaxWords(-1, false); };
        if (el('lb-maxw-inc')) el('lb-maxw-inc').onclick = (e) => { e.preventDefault(); stepMaxWords(1, true); };
        if (el('lb-maxw-dec')) el('lb-maxw-dec').onclick = (e) => { e.preventDefault(); stepMaxWords(-1, true); };

        // Shared Line-Break controls inside Transcribe Modal
        const onTrLbChange = () => {
            lbOpts.pauseGap = clampNum(parseFloat(el('tr-lb-pause').value), 0.2, 2.0, 0.6);
            lbOpts.maxWords = Math.round(clampNum(parseInt(el('tr-lb-maxw').value, 10), 2, 40, 10));
            lbOpts.breakDot = el('tr-lb-dot').checked;
            lbOpts.breakComma = el('tr-lb-comma').checked;
            saveLbOpts();
            syncLineBreakControls();
            renderPreview();
        };
        el('tr-lb-pause').oninput = onTrLbChange;
        el('tr-lb-maxw').oninput = onTrLbChange;
        el('tr-lb-dot').onchange = () => {
            const cur = getCurrentResult();
            if (el('tr-lb-dot').checked && cur && cur.words) {
                warnIfNoPunct(cur.words.map((w) => w.word), DOT_RE, '.');
            }
            onTrLbChange();
        };
        el('tr-lb-comma').onchange = () => {
            const cur = getCurrentResult();
            if (el('tr-lb-comma').checked && cur && cur.words) {
                warnIfNoPunct(cur.words.map((w) => w.word), COMMA_RE, ',');
            }
            onTrLbChange();
        };

        // Standalone Line Break Modal controls
        const onStandaloneLbChange = () => {
            lbOpts.pauseGap = clampNum(parseFloat(el('lb-pause').value), 0.2, 2.0, 0.6);
            lbOpts.maxWords = Math.round(clampNum(parseInt(el('lb-maxw').value, 10), 2, 40, 10));
            lbOpts.breakDot = el('lb-dot').checked;
            lbOpts.breakComma = el('lb-comma').checked;
            lbOpts.showPreview = el('lb-show-preview').checked;
            saveLbOpts();
            syncLineBreakControls();
            renderLineBreakModalPreview();
        };
        el('lb-pause').oninput = onStandaloneLbChange;
        el('lb-maxw').oninput = onStandaloneLbChange;
        el('lb-dot').onchange = () => {
            if (el('lb-dot').checked && typeof lines !== 'undefined' && lines.length) {
                const toks = [];
                lines.forEach((l) => {
                    if (l.words && l.words.length) l.words.forEach((w) => toks.push(w.text));
                    else if (l.text) l.text.split(/\s+/).forEach((t) => toks.push(t));
                });
                warnIfNoPunct(toks, DOT_RE, '.');
            }
            onStandaloneLbChange();
        };
        el('lb-comma').onchange = () => {
            if (el('lb-comma').checked && typeof lines !== 'undefined' && lines.length) {
                const toks = [];
                lines.forEach((l) => {
                    if (l.words && l.words.length) l.words.forEach((w) => toks.push(w.text));
                    else if (l.text) l.text.split(/\s+/).forEach((t) => toks.push(t));
                });
                warnIfNoPunct(toks, COMMA_RE, ',');
            }
            onStandaloneLbChange();
        };
        el('lb-show-preview').onchange = onStandaloneLbChange;
        el('lb-scope').onchange = renderLineBreakModalPreview;
        el('lb-close-top').onclick = () => { el('linebreak-modal').style.display = 'none'; };
        el('lb-cancel').onclick = () => { el('linebreak-modal').style.display = 'none'; };
        el('lb-apply').onclick = applyLineBreakModal;

        // Quick Break: Max Words / Line modal controls
        const stepQmw = (delta) => {
            const input = el('qmw-input');
            if (!input) return;
            const cur = parseQuickMaxWordsInput();
            const base = cur !== null ? cur : lbOpts.maxWords;
            const next = Math.round(clampNum(base + delta, 2, 40, lbOpts.maxWords));
            input.value = String(next);
            updateQuickMaxWordsPreview();
        };
        if (el('qmw-inc')) el('qmw-inc').onclick = (e) => { e.preventDefault(); stepQmw(1); };
        if (el('qmw-dec')) el('qmw-dec').onclick = (e) => { e.preventDefault(); stepQmw(-1); };
        if (el('qmw-input')) {
            el('qmw-input').addEventListener('input', updateQuickMaxWordsPreview);
            el('qmw-input').addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    if (el('qmw-apply') && !el('qmw-apply').disabled) applyQuickMaxWordsModal();
                }
            });
        }
        document.querySelectorAll('.qmw-preset-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const input = el('qmw-input');
                if (!input) return;
                input.value = btn.dataset.words;
                updateQuickMaxWordsPreview();
                input.focus();
            });
        });
        if (el('qmw-close-top')) el('qmw-close-top').onclick = () => { el('quick-max-words-modal').style.display = 'none'; };
        if (el('qmw-cancel')) el('qmw-cancel').onclick = () => { el('quick-max-words-modal').style.display = 'none'; };
        if (el('qmw-apply')) el('qmw-apply').onclick = applyQuickMaxWordsModal;

        // Capture-phase key guard so global single-key editor shortcuts don't fire inside our modals
        window.addEventListener('keydown', (e) => {
            const trOpen = el('transcribe-modal') && el('transcribe-modal').style.display === 'flex';
            const lbOpen = el('linebreak-modal') && el('linebreak-modal').style.display === 'flex';
            const qmwOpen = el('quick-max-words-modal') && el('quick-max-words-modal').style.display === 'flex';
            const qtOpen = el('quick-transcribe-confirm-modal') && el('quick-transcribe-confirm-modal').style.display === 'flex';
            const irjOpen = el('import-raw-json-modal') && el('import-raw-json-modal').style.display === 'flex';
            if (!trOpen && !lbOpen && !qmwOpen && !qtOpen && !irjOpen) return;

            if (e.key === 'Escape') {
                // Close only the topmost popup so parent popups stay open
                if (irjOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeIrj();
                    return;
                }
                if (qmwOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    el('quick-max-words-modal').style.display = 'none';
                    return;
                }
                if (trOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    closeTranscribeModal();
                    return;
                }
                if (lbOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    el('linebreak-modal').style.display = 'none';
                    return;
                }
                if (qtOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    returnToQuickConfirm = false;
                    el('quick-transcribe-confirm-modal').style.display = 'none';
                    return;
                }
                return;
            }
            if (trOpen && !irjOpen && !qmwOpen && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isRunning) {
                e.preventDefault();
                e.stopPropagation();
                runRequest({ autoLoad: false });
                return;
            }
            if (e.target && (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
                e.stopPropagation();
                return;
            }
            // Prevent editor shortcuts (including Ctrl+Z/S/E/etc.) from firing behind open modals
            if ((e.ctrlKey || e.metaKey) && ['z', 'y', 's', 'e', 'o', '[', ']', '{', '}'].includes((e.key || '').toLowerCase())) {
                e.stopPropagation();
                return;
            }
            if (!e.ctrlKey && !e.metaKey && !e.altKey) {
                // Prevent Space/F/D/R/etc. from affecting timeline playback behind the modal
                e.stopPropagation();
            }
        }, true);

        // Click outside modal box to close (only for quick-confirm, quick-max-words, linebreak & import-raw-json; transcribe avoids accidental close during run)
        ['quick-transcribe-confirm-modal', 'quick-max-words-modal', 'linebreak-modal', 'import-raw-json-modal'].forEach((id) => {
            const m = el(id);
            if (!m) return;
            m.addEventListener('click', (e) => {
                if (e.target === m) m.style.display = 'none';
            });
        });

        window.addEventListener('beforeunload', () => {
            cancelAnimationFrame(pvRafId);
            stopMicRecordingIfActive();
            releaseMicStream();
            if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
            clearTimeout(pollTimer);
            clearInterval(timerInterval);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindEvents);
    } else {
        bindEvents();
    }

    window.LyricsTranscribe = {
        open: openTranscribeModal,
        openImportRawJson: openImportRawJsonModal,
        openQuickConfirm: openQuickTranscribeConfirm,
        openLineBreakFormatter: openLineBreakModal,
        openQuickMaxWords: openQuickMaxWordsModal,
        quickBreakAtDot: () => quickBreakEditorLines('dot'),
        quickBreakAtComma: () => quickBreakEditorLines('comma'),
        quickBreakMaxWords: (maxWords) => quickBreakEditorLines('maxWords', maxWords),
    };
})();
