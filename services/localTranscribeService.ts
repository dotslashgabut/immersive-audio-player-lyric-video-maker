import { LyricLine, LyricWord } from '../types';
import {
  CohereTranscribeConfig,
  LineBreakOptions,
  WhisperXTranscribeConfig,
  clampNum,
} from './transcriptionConfig';

export interface NormalizedWord {
  word: string;
  start: number; // seconds
  end: number;   // seconds
  speaker?: string;
  confidence?: number;
  score?: number;
}

export interface NormalizedSegment {
  start: number; // seconds
  end: number;   // seconds
  text: string;
  words: NormalizedWord[];
  speaker?: string;
}

export interface NormalizedTranscriptResult {
  provider: 'cohere' | 'whisperx';
  mode: string;
  model: string;
  device: string;
  filename: string;
  language: string;
  duration: number;
  text: string;
  words: NormalizedWord[];
  segments: NormalizedSegment[];
  warnings: string[];
  elapsed?: string;
  raw: any;
}

export interface PreviewLine {
  start: number;
  end: number;
  text: string;
  words: NormalizedWord[];
  speaker: string;
}

export interface HealthCheckResult {
  ok: boolean;
  status: 'ok' | 'busy' | 'err';
  label: string;
  detail: string;
  activeModel?: string;
  resolvedUrl?: string;
  whisperxModels?: { value: string; label: string; cached?: boolean }[];
}

const DOT_RE = /[.!?…。！？]["'”’)\]]*$/;
const COMMA_RE = /[,;:，、；：]["'”’)\]]*$/;

export function normalizeUrl(raw: string, fallback: string): string {
  let u = String(raw || '').trim().replace(/\/+$/, '');
  if (!u) return fallback;
  if (!/^https?:\/\//i.test(u)) {
    u = (/^(localhost|127\.|192\.168\.|10\.)/.test(u) ? 'http://' : 'https://') + u;
  }
  return u;
}

export function cohereHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const k = String(apiKey || '').trim();
  return k ? { ...extra, 'X-API-Key': k } : { ...extra };
}

export function genJobId(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function fmtClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`;
}

function endsWithPunct(text: string, re: RegExp): boolean {
  return re.test(String(text || '').trim());
}

function createAbortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

// ── Health Checks ──────────────────────────────────────────────────────────────

async function fetchCohereHealth(base: string, apiKey: string, signal?: AbortSignal) {
  const res = await fetch(`${base}/health`, {
    headers: cohereHeaders(apiKey),
    signal,
  });
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('json')) {
    throw new Error(`NOT_JSON:${res.status}`);
  }
  const data = await res.json();
  return { res, data };
}

export async function checkCohereHealth(
  cfg: CohereTranscribeConfig,
  externalSignal?: AbortSignal
): Promise<HealthCheckResult> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 10000);
  const onExternalAbort = () => ctrl.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    let base = normalizeUrl(cfg.url, 'http://127.0.0.1:8000');
    let out: { res: Response; data: any };
    let resolvedUrl: string | undefined;

    try {
      out = await fetchCohereHealth(base, cfg.apiKey, ctrl.signal);
    } catch (e: any) {
      if (!/\/api$/.test(base) && String(e?.message || '').startsWith('NOT_JSON')) {
        const retryBase = `${base}/api`;
        out = await fetchCohereHealth(retryBase, cfg.apiKey, ctrl.signal);
        base = retryBase;
        resolvedUrl = retryBase;
      } else {
        throw e;
      }
    }

    const { res, data } = out;
    if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);

    const isUp = data.status === 'ready' || data.status === 'ok';
    const activeModel = data.model || data.active_model;
    if (isUp && activeModel) {
      const short = String(activeModel).split('/').pop() || activeModel;
      return {
        ok: true,
        status: 'ok',
        label: `${data.offline ? 'Offline' : 'Online'} · ${short} (${data.device || '?'})`,
        detail: `Connected to ${base}`,
        activeModel,
        resolvedUrl,
      };
    }
    if (isUp) {
      return {
        ok: true,
        status: 'busy',
        label: 'Connected · no model',
        detail: 'Server is up, but no model is loaded yet.',
        resolvedUrl,
      };
    }
    if (data.status === 'loading') {
      return {
        ok: false,
        status: 'busy',
        label: 'Loading model...',
        detail: 'Cohere server is currently loading a model.',
        resolvedUrl,
      };
    }
    return {
      ok: false,
      status: 'err',
      label: 'Model error',
      detail: data.last_error || 'Cohere model error',
      resolvedUrl,
    };
  } catch (e: any) {
    const detail =
      e?.name === 'AbortError'
        ? 'Timed out after 10s. Is the local Cohere server running?'
        : e instanceof TypeError
          ? 'Cannot reach server or blocked by CORS.'
          : String(e?.message || e);
    return { ok: false, status: 'err', label: 'API Offline (retry)', detail };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function checkWhisperXHealth(
  cfg: WhisperXTranscribeConfig,
  externalSignal?: AbortSignal
): Promise<HealthCheckResult> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 10000);
  const onExternalAbort = () => ctrl.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const base = normalizeUrl(cfg.url, 'http://127.0.0.1:8765');
    const [hRes, mRes] = await Promise.all([
      fetch(`${base}/api/health`, { signal: ctrl.signal, cache: 'no-store' }),
      fetch(`${base}/api/models`, { signal: ctrl.signal, cache: 'no-store' }).catch(() => null),
    ]);

    const hCt = hRes.headers.get('content-type') || '';
    if (!hCt.includes('json')) {
      throw new Error(`Not WhisperX API JSON (HTTP ${hRes.status})`);
    }
    const health = await hRes.json();
    if (!hRes.ok || health.status !== 'ok') {
      throw new Error(health?.detail || 'Health check failed');
    }

    let whisperxModels: { value: string; label: string; cached?: boolean }[] | undefined;
    if (mRes && mRes.ok) {
      const mData = await mRes.json().catch(() => null);
      if (mData && Array.isArray(mData.models) && mData.models.length > 0) {
        whisperxModels = mData.models.map((name: string) => {
          const cached = Boolean(mData.cache && mData.cache[name] && mData.cache[name].downloaded);
          return {
            value: name,
            label: cached ? `${name} (cached)` : name,
            cached,
          };
        });
      }
    }

    const dev = health.cuda_available ? 'CUDA' : 'CPU';
    const ver = health.whisperx_version ? `v${health.whisperx_version}` : 'ready';
    return {
      ok: true,
      status: 'ok',
      label: `Online · WhisperX ${ver} (${dev})`,
      detail: `Python ${health.python || '?'} · PyTorch ${health.torch_version || '?'} · ${health.cuda_available ? health.cuda_device || 'CUDA' : 'CPU'}`,
      whisperxModels,
    };
  } catch (e: any) {
    const detail =
      e?.name === 'AbortError'
        ? 'Timed out after 10s. Is the local WhisperX server running?'
        : e instanceof TypeError
          ? 'Cannot reach server or blocked by CORS.'
          : String(e?.message || e);
    return { ok: false, status: 'err', label: 'API Offline (retry)', detail };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function switchCohereModel(
  cfg: CohereTranscribeConfig,
  targetModel: string,
  signal?: AbortSignal
): Promise<{ model: string; device?: string; fallbackUsed: boolean; raw: any }> {
  const base = normalizeUrl(cfg.url, 'http://127.0.0.1:8000');
  const res = await fetch(`${base}/models/switch`, {
    method: 'POST',
    headers: cohereHeaders(cfg.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model: targetModel }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `HTTP ${res.status}`);
  }
  return {
    model: data.model || targetModel,
    device: data.device,
    fallbackUsed: Boolean(data.fallback_used),
    raw: data,
  };
}

// ── Normalizers ────────────────────────────────────────────────────────────────

export function normalizeCohereResult(
  data: any,
  fileName: string,
  fallbackMode: string,
  fallbackModel: string,
  fallbackLang: string
): NormalizedTranscriptResult {
  const words: NormalizedWord[] = Array.isArray(data?.words)
    ? data.words
        .map((w: any) => ({
          word: String(w.word ?? w.text ?? '').trim(),
          start: Number(w.start) || 0,
          end: Number(w.end) || Number(w.start) || 0,
        }))
        .filter((w: NormalizedWord) => w.word.length > 0)
    : [];

  const warnings: string[] = [];
  if (data?.model_fallback) {
    warnings.push(
      `Model auto-fallback to ${data.model_fallback.fallback_model || data.model} (${data.model_fallback.reason || 'memory limit'}).`
    );
  } else if (data?.alignment_error) {
    warnings.push(`Alignment warning: ${data.alignment_error}`);
  }

  return {
    provider: 'cohere',
    mode: data?.mode || fallbackMode || 'transcribe',
    model: data?.model || fallbackModel,
    device: data?.device || '',
    filename: data?.filename || fileName || 'audio',
    language: data?.language || fallbackLang || 'auto',
    duration: Number(data?.duration) || 0,
    text: data?.text || words.map((w) => w.word).join(' '),
    words,
    segments: [],
    warnings,
    raw: data,
  };
}

export function normalizeWhisperXResult(
  res: any,
  fileName: string,
  fallbackTask: string,
  fallbackModel: string
): NormalizedTranscriptResult {
  const rawSegments: any[] = Array.isArray(res?.segments) ? res.segments : [];
  const flatWords: NormalizedWord[] = [];

  const normSegments: NormalizedSegment[] = rawSegments.map((seg, idx) => {
    const segStart = Number(seg.start) || 0;
    const segEnd = Number(seg.end) || segStart;
    const speaker = seg.speaker || seg.speaker_id || '';
    let segWords: any[] = Array.isArray(seg.words) ? seg.words : [];

    // OpenAI v1 verbose_json returns flat top-level words array
    if (!segWords.length && Array.isArray(res?.words) && res.words.length > 0) {
      segWords = res.words.filter((w: any) => {
        const at = Number(w.start);
        return (
          Number.isFinite(at) &&
          at >= segStart - 0.001 &&
          (at < segEnd || (idx === rawSegments.length - 1 && at <= segEnd + 0.001))
        );
      });
    }

    const normWords: NormalizedWord[] = [];
    for (const w of segWords) {
      if (!w || typeof w !== 'object') continue;
      const txt = String(w.word ?? w.text ?? '').trim();
      if (!txt) continue;
      const hasStart = w.start !== undefined && w.start !== null && Number.isFinite(Number(w.start));
      const hasEnd = w.end !== undefined && w.end !== null && Number.isFinite(Number(w.end));
      const ws = hasStart ? Number(w.start) : segStart;
      const we = hasEnd ? Number(w.end) : ws;
      const obj: NormalizedWord = { word: txt, start: ws, end: we, speaker };
      if (w.score !== undefined && Number.isFinite(Number(w.score))) {
        obj.confidence = Math.round(Number(w.score) * 100);
        obj.score = Number(w.score);
      }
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

  if (!flatWords.length && Array.isArray(res?.words)) {
    for (const w of res.words) {
      const txt = String(w.word ?? w.text ?? '').trim();
      if (!txt) continue;
      flatWords.push({
        word: txt,
        start: Number(w.start) || 0,
        end: Number(w.end) || Number(w.start) || 0,
        speaker: '',
      });
    }
  }

  const warnings: string[] = Array.isArray(res?.warnings) ? res.warnings.slice() : [];
  if (res?.fallback_used && res.requested_model && res.requested_model !== res.model) {
    warnings.unshift(`Auto-fallback: ${res.requested_model} → ${res.model} (${res.device || ''}).`);
  }

  return {
    provider: 'whisperx',
    mode: res?.task || fallbackTask || 'transcribe',
    model: res?.model || fallbackModel,
    device: res?.device || '',
    filename: res?.source_file || fileName || 'audio',
    language: res?.output_language || res?.source_language || res?.language || 'auto',
    duration: Number(res?.duration) || 0,
    text: res?.text || normSegments.map((s) => s.text).join('\n'),
    words: flatWords,
    segments: normSegments,
    warnings,
    raw: res,
  };
}

function unwrapRawJson(raw: any): any | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (
    raw.result &&
    typeof raw.result === 'object' &&
    !Array.isArray(raw.result) &&
    (Array.isArray(raw.result.segments) || Array.isArray(raw.result.words))
  ) {
    return raw.result;
  }
  return raw;
}

function parseFlexibleTs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  const str = String(val ?? '').trim();
  if (!str) return 0;
  const clean = str.replace(',', '.');
  if (!clean.includes(':')) {
    const n = parseFloat(clean);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }
  const parts = clean.split(':');
  if (parts.length === 3) {
    return (parseInt(parts[0], 10) || 0) * 3600 + (parseInt(parts[1], 10) || 0) * 60 + (parseFloat(parts[2]) || 0);
  }
  if (parts.length === 2) {
    return (parseInt(parts[0], 10) || 0) * 60 + (parseFloat(parts[1]) || 0);
  }
  return 0;
}

export function detectAndNormalizeRawJson(
  rawObj: any,
  fileName = ''
): NormalizedTranscriptResult {
  const payload = unwrapRawJson(rawObj);
  if (!payload) throw new Error('JSON root must be an object.');

  const hasSegments = Array.isArray(payload.segments) && payload.segments.length > 0;
  const hasWords = Array.isArray(payload.words) && payload.words.length > 0;
  const hasText = typeof payload.text === 'string' && payload.text.trim().length > 0;

  if (!hasSegments && !hasWords && !hasText) {
    throw new Error('Could not find "segments", "words", or "text" in this JSON.');
  }

  // Detect Gemini transcription JSON ({ segments: [{ startTime, endTime, text, words? }] })
  const isGeminiJson =
    hasSegments &&
    (payload.provider === 'gemini' ||
      (payload.segments[0]?.startTime !== undefined && payload.segments[0]?.start === undefined));

  if (isGeminiJson) {
    const flatWords: NormalizedWord[] = [];
    const normSegments: NormalizedSegment[] = payload.segments
      .filter((s: any) => s && typeof s.text === 'string')
      .map((s: any) => {
        const start = parseFlexibleTs(s.startTime);
        const end = Math.max(start, parseFlexibleTs(s.endTime));
        const words: NormalizedWord[] = Array.isArray(s.words)
          ? s.words
              .map((w: any) => {
                const word = String(w?.text ?? w?.word ?? '').trim();
                if (!word) return null;
                const ws = parseFlexibleTs(w.startTime ?? w.start);
                const we = Math.max(ws, parseFlexibleTs(w.endTime ?? w.end));
                const nw: NormalizedWord = { word, start: ws, end: we };
                flatWords.push(nw);
                return nw;
              })
              .filter(Boolean) as NormalizedWord[]
          : [];
        return { start, end, text: String(s.text).trim(), words };
      });

    return {
      provider: 'cohere',
      mode: payload.granularity || (flatWords.length > 0 ? 'word' : 'line'),
      model: payload.model || 'gemini',
      device: 'cloud',
      filename: payload.filename || fileName || 'gemini-transcript.json',
      language: payload.language || 'auto',
      duration: Number(payload.duration) || 0,
      text: normSegments.map((s) => s.text).join('\n'),
      words: flatWords,
      segments: normSegments,
      warnings: [],
      raw: rawObj,
    };
  }

  const isWhisperX =
    hasSegments ||
    Boolean(payload.source_file) ||
    Boolean(String(payload.model || '').toLowerCase().match(/^(tiny|base|small|medium|large|turbo)/));

  if (isWhisperX) {
    return normalizeWhisperXResult(payload, fileName, payload.task || 'transcribe', payload.model || 'small');
  }
  return normalizeCohereResult(
    payload,
    fileName,
    payload.mode === 'align' ? 'align' : 'transcribe',
    payload.model || '',
    payload.language || 'auto'
  );
}

// ── Transcription Execution ────────────────────────────────────────────────────

export interface RunCohereOptions {
  jobId?: string;
  alignText?: string;
  modeOverride?: 'transcribe' | 'align';
  signal?: AbortSignal;
  onStatus?: (msg: string) => void;
  onJobId?: (jobId: string) => void;
}

export async function runCohereTranscription(
  file: File,
  cfg: CohereTranscribeConfig,
  options: RunCohereOptions = {}
): Promise<NormalizedTranscriptResult | null> {
  const base = normalizeUrl(cfg.url, 'http://127.0.0.1:8000');
  const jobId = options.jobId || genJobId();
  const mode = options.modeOverride || cfg.mode;
  options.onJobId?.(jobId);

  const form = new FormData();
  form.append('file', file, file.name);
  form.append('job_id', jobId);
  form.append('model', cfg.model);
  form.append('language', cfg.language);
  form.append('resolution', cfg.resolution);

  let endpoint = '/v2/audio/transcriptions';
  if (mode === 'transcribe') {
    form.append('transcript_mode', cfg.transcriptMode);
    form.append('punctuation', String(cfg.punctuation));
    form.append('word_timestamps', String(cfg.wordTimestamps));
    form.append('response_format', 'verbose_json');
    form.append('max_new_tokens', String(cfg.maxTokens));
    form.append('num_beams', String(cfg.numBeams));
    form.append('temperature', String(cfg.temperature));
    form.append('repetition_penalty', String(cfg.repPenalty));
    options.onStatus?.('Uploading & transcribing with Cohere...');
  } else {
    endpoint = '/align';
    const transcript = (options.alignText || '').trim();
    if (!transcript) {
      throw new Error('Reference lyrics/transcript text is required for Cohere Forced Alignment.');
    }
    form.append('transcript', transcript);
    options.onStatus?.('Uploading & running forced alignment with Cohere...');
  }

  const res = await fetch(`${base}${endpoint}`, {
    method: 'POST',
    headers: cohereHeaders(cfg.apiKey),
    body: form,
    signal: options.signal,
  });

  const ct = res.headers.get('content-type') || '';
  let data: any;
  if (ct.includes('application/json')) {
    data = await res.json();
    if (res.status === 499 || data?.status === 'aborted') return null;
    if (!res.ok) throw new Error(data?.detail || `HTTP ${res.status}`);
  } else {
    const textBody = await res.text();
    if (res.status === 499) return null;
    if (!res.ok) throw new Error(textBody || `HTTP ${res.status}`);
    data = {
      text: textBody,
      words: [],
      filename: file.name,
      model: cfg.model,
      language: cfg.language,
    };
  }

  const headerModel = res.headers.get('X-Model-Used');
  const headerFallback = res.headers.get('X-Model-Fallback') === '1';
  if (headerModel && (!data.model || headerFallback)) {
    data.model = headerModel;
  }

  return normalizeCohereResult(data, file.name, mode, cfg.model, cfg.language);
}

export interface RunWhisperXOptions {
  hfToken?: string;
  signal?: AbortSignal;
  onStatus?: (msg: string) => void;
  onProgress?: (pct: number, indeterminate: boolean) => void;
  onJobId?: (jobId: string) => void;
}

export async function runWhisperXTranscription(
  file: File,
  cfg: WhisperXTranscribeConfig,
  options: RunWhisperXOptions = {}
): Promise<NormalizedTranscriptResult | null> {
  const base = normalizeUrl(cfg.url, 'http://127.0.0.1:8765');
  const fd = new FormData();
  fd.append('file', file, file.name);
  fd.append('model', cfg.model);
  fd.append('device', cfg.device);
  fd.append('compute_type', cfg.computeType);
  fd.append('language', cfg.language);
  fd.append('batch_size', String(cfg.batchSize));
  fd.append('task', cfg.task);
  fd.append('align', cfg.task === 'transcribe' && cfg.align ? 'true' : 'false');
  fd.append('diarize', cfg.diarize ? 'true' : 'false');
  fd.append('hf_token', options.hfToken || '');
  fd.append('min_speakers', String(cfg.minSpeakers || 0));
  fd.append('max_speakers', String(cfg.maxSpeakers || 0));
  fd.append('auto_fallback', cfg.autoFallback ? 'true' : 'false');

  if (cfg.apiMode === 'v1') {
    fd.append('response_format', 'verbose_json');
    if (cfg.task === 'transcribe' && cfg.align) {
      fd.append('timestamp_granularities[]', 'word');
    }
    const path = cfg.task === 'translate' ? '/v1/audio/translations' : '/v1/audio/transcriptions';
    options.onStatus?.(`Sending synchronous WhisperX v1 ${cfg.task} request...`);
    options.onProgress?.(0, true);

    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      body: fd,
      signal: options.signal,
    });
    const ct = res.headers.get('content-type') || '';
    const payload = ct.includes('json') ? await res.json() : await res.text();
    if (!res.ok) {
      const detail =
        payload && typeof payload === 'object' && payload.detail
          ? payload.detail
          : typeof payload === 'string'
            ? payload.slice(0, 300)
            : `HTTP ${res.status}`;
      throw new Error(detail);
    }
    return normalizeWhisperXResult(payload, file.name, cfg.task, cfg.model);
  }

  // v2 async job with polling + abort
  options.onStatus?.('Uploading media to WhisperX v2...');
  options.onProgress?.(0, true);

  const createRes = await fetch(`${base}/v2/audio/transcriptions`, {
    method: 'POST',
    body: fd,
    signal: options.signal,
  });
  const createCt = createRes.headers.get('content-type') || '';
  const created = createCt.includes('json') ? await createRes.json() : await createRes.text();
  if (!createRes.ok) {
    const detail =
      created && typeof created === 'object' && created.detail
        ? created.detail
        : `HTTP ${createRes.status}`;
    throw new Error(detail);
  }

  const jobId = created.job_id || created.id;
  if (!jobId) throw new Error('WhisperX did not return a job_id.');
  options.onJobId?.(jobId);

  while (true) {
    if (options.signal?.aborted) throw createAbortError();

    const pRes = await fetch(`${base}/v2/audio/transcriptions/${encodeURIComponent(jobId)}`, {
      signal: options.signal,
      cache: 'no-store',
    });
    const job = await pRes.json().catch(() => ({}));
    if (!pRes.ok) {
      throw new Error(job?.detail || `Polling error HTTP ${pRes.status}`);
    }

    const pct = clampNum(Number(job.progress || 0), 0, 100, 0);
    options.onProgress?.(pct, pct === 0);
    options.onStatus?.(`${pct}% · ${job.message || job.status || 'Processing...'}`);

    if (job.status === 'completed') {
      if (!job.result) throw new Error('WhisperX completed without result payload.');
      return normalizeWhisperXResult(job.result, file.name, cfg.task, cfg.model);
    }
    if (job.status === 'cancelled') {
      return null;
    }
    if (job.status === 'failed') {
      throw new Error(job.error || job.message || 'WhisperX job failed.');
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        options.signal?.removeEventListener('abort', onAbort);
        resolve();
      }, 1000);
      const onAbort = () => {
        clearTimeout(timer);
        reject(createAbortError());
      };
      if (options.signal?.aborted) {
        onAbort();
        return;
      }
      options.signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}

export async function abortLocalJob(
  provider: 'cohere' | 'whisperx',
  url: string,
  jobId: string,
  apiKey?: string,
  whisperxApiMode: 'v1' | 'v2' = 'v2'
): Promise<boolean> {
  try {
    if (provider === 'cohere') {
      const base = normalizeUrl(url, 'http://127.0.0.1:8000');
      const res = await fetch(`${base}/abort`, {
        method: 'POST',
        headers: cohereHeaders(apiKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ job_id: jobId }),
      });
      return res.ok;
    }
    if (provider === 'whisperx' && whisperxApiMode === 'v2') {
      const base = normalizeUrl(url, 'http://127.0.0.1:8765');
      const res = await fetch(
        `${base}/v2/audio/transcriptions/${encodeURIComponent(jobId)}/abort`,
        { method: 'POST' }
      );
      return res.ok;
    }
  } catch {
    // Ignore abort network failures; caller falls back to AbortController
  }
  return false;
}

// ── Line-Break & Conversion Engine ─────────────────────────────────────────────

export function groupWordsByRules(words: NormalizedWord[], opts: LineBreakOptions): PreviewLine[] {
  if (!Array.isArray(words) || !words.length) return [];
  const pauseGap = Number.isFinite(opts.pauseGap) ? opts.pauseGap : 0.6;
  const maxWords = Math.max(1, Math.round(opts.maxWords || 10));
  const brkDot = Boolean(opts.breakDot);
  const brkComma = Boolean(opts.breakComma);

  const out: NormalizedWord[][] = [];
  let cur: NormalizedWord[] = [];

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

export function buildLinesFromAlignedText(text: string, words: NormalizedWord[]): PreviewLine[] | null {
  if (!text || !text.includes('\n') || !Array.isArray(words) || !words.length) {
    return null;
  }
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const result: PreviewLine[] = [];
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

export function buildPreviewLines(
  result: NormalizedTranscriptResult | null,
  opts: LineBreakOptions,
  keepSegments: boolean
): PreviewLine[] {
  if (!result) return [];

  if (result.mode === 'align' && result.text && result.words && result.words.length > 0) {
    const aligned = buildLinesFromAlignedText(result.text, result.words);
    if (aligned) return aligned;
  }

  if (result.provider === 'whisperx' && keepSegments && Array.isArray(result.segments) && result.segments.length > 0) {
    return result.segments
      .map((seg) => ({
        start: Number(seg.start) || 0,
        end: Math.max(Number(seg.start) || 0, Number(seg.end) || 0),
        text: String(seg.text || '').trim(),
        words: Array.isArray(seg.words) ? seg.words : [],
        speaker: seg.speaker || '',
      }))
      .filter((l) => l.text || l.words.length > 0);
  }

  if (Array.isArray(result.words) && result.words.length > 0) {
    return groupWordsByRules(result.words, opts);
  }

  if (Array.isArray(result.segments) && result.segments.length > 0) {
    return result.segments
      .map((seg) => ({
        start: Number(seg.start) || 0,
        end: Math.max(Number(seg.start) || 0, Number(seg.end) || 0),
        text: String(seg.text || '').trim(),
        words: [],
        speaker: seg.speaker || '',
      }))
      .filter((l) => l.text.length > 0);
  }

  if (result.text && result.text.trim()) {
    return result.text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((txt, idx) => ({
        start: idx * 3,
        end: (idx + 1) * 3,
        text: txt,
        words: [],
        speaker: '',
      }));
  }

  return [];
}

/**
 * Converts normalized local API transcription result into LyricLine[] compatible with the player/editor.
 */
export function normalizedResultToLyricLines(
  result: NormalizedTranscriptResult,
  opts: LineBreakOptions,
  keepSegments: boolean
): LyricLine[] {
  const previewLines = buildPreviewLines(result, opts, keepSegments);
  const lyrics: LyricLine[] = previewLines
    .map((pl) => {
      const start = Math.max(0, Number(pl.start) || 0);
      const end = Math.max(start + 0.02, Number(pl.end) || start + 0.02);

      let words: LyricWord[] | undefined;
      let text = pl.speaker ? `${pl.speaker}: ${pl.text}`.trim() : String(pl.text || '').trim();

      if (Array.isArray(pl.words) && pl.words.length > 0) {
        words = pl.words
          .map((w) => {
            const ws = Math.max(0, Number(w.start) || 0);
            const we = Math.max(ws + 0.02, Number(w.end) || ws + 0.02);
            return {
              text: String(w.word || '').trim(),
              startTime: ws,
              endTime: we,
            };
          })
          .filter((w) => w.text.length > 0);

        if (words.length > 0) {
          const minStart = Math.min(...words.map((w) => w.startTime));
          const maxEnd = Math.max(...words.map((w) => w.endTime));
          text = (pl.speaker ? `${pl.speaker}: ` : '') + words.map((w) => w.text).join(' ');
          return {
            time: minStart,
            endTime: maxEnd,
            text,
            words,
            ...(pl.speaker ? { agent: pl.speaker } : {}),
          };
        }
      }

      return {
        time: start,
        endTime: end,
        text,
        ...(pl.speaker ? { agent: pl.speaker } : {}),
      };
    })
    .filter((l) => l.text.length > 0);

  return lyrics.sort((a, b) => a.time - b.time);
}

// ── Microphone WAV Encoding ────────────────────────────────────────────────────

export function encodeMonoWav(audioBuffer: AudioBuffer): Blob {
  const sampleRate = audioBuffer.sampleRate;
  const numSamples = audioBuffer.length;
  const numChannels = audioBuffer.numberOfChannels;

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
  const writeStr = (offset: number, str: string) => {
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
    const s = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function blobToWavFile(blob: Blob, baseName: string): Promise<File | null> {
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx: AudioContext = new AudioCtx();
  try {
    const arr = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arr);
    const wavBlob = encodeMonoWav(audioBuf);
    return new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' });
  } catch (err) {
    console.warn('[mic] WAV conversion failed, using original blob:', err);
    return null;
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore
    }
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = (error) => reject(error);
  });
}
