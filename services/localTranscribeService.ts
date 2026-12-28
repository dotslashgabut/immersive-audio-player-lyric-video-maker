import { LyricLine, LyricWord } from '../types';
import {
  CohereTranscribeConfig,
  LineBreakOptions,
  SpeechCppTranscribeConfig,
  TranscriptionProvider,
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
  provider: 'cohere' | 'whisperx' | 'speechcpp';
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

export interface SpeechCppOptionSpec {
  name: string;
  type?: string;
  choices?: string[];
  [key: string]: any;
}

export interface SpeechCppRecognitionInfo {
  id: string;
  name: string;
  architecture: string;
  weightType: string;
  device: string;
  sampleRate: number;
  languages: string[];
  options: Record<string, SpeechCppOptionSpec>;
  defaults: Record<string, any>;
}

export interface SpeechCppServerInfo {
  checked: boolean;
  baseUrl: string;
  version: string;
  recognition: SpeechCppRecognitionInfo | null;
  hasDetection: boolean;
  detectionId: string;
  hasDiarization: boolean;
  diarizationId: string;
  hasEnhancement: boolean;
  enhancementId: string;
  genericModels: string[];
}

export interface HealthCheckResult {
  ok: boolean;
  status: 'ok' | 'busy' | 'err';
  label: string;
  detail: string;
  activeModel?: string;
  resolvedUrl?: string;
  whisperxModels?: { value: string; label: string; cached?: boolean }[];
  speechCppInfo?: SpeechCppServerInfo;
  speechCppModels?: { value: string; label: string }[];
}

const DOT_RE = /[.!?…。！？]["'”’)\]]*$/;
const COMMA_RE = /[,;:，、；：]["'”’)\]]*$/;
const SPEECH_UNSPACED_RE =
  /[\u2E80-\u2FDF\u3000-\u30FF\u31F0-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u{1AFF0}-\u{1B16F}\u{20000}-\u{323AF}]/u;

export const MAX_SPEECHCPP_WAV_BYTES = 24 * 1000 * 1000; // speech.cpp 25 MB multipart limit with margin
export const MAX_SPEECHCPP_INPUT_BYTES = 250 * 1024 * 1024;

let cachedSpeechCppServerInfo: SpeechCppServerInfo = {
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

function isPlainObj(v: unknown): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function isLocalOrPrivateHost(host: string): boolean {
  const h = String(host || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

export function normalizeUrl(raw: string, fallback: string): string {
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
  } catch {
    return fallback;
  }
}

export function normalizeSpeechCppUrl(raw: string): string {
  return normalizeUrl(raw, 'http://127.0.0.1:8080').replace(/\/v1$/i, '');
}

export function cohereHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const k = String(apiKey || '').trim();
  return k ? { ...extra, 'X-API-Key': k } : { ...extra };
}

export function speechCppHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const k = String(apiKey || '').trim();
  if (!k) return { ...extra };
  return { ...extra, Authorization: /^Bearer\s+/i.test(k) ? k : `Bearer ${k}` };
}

export function getSpeechCppCorsOriginArg(): string {
  try {
    const loc = typeof window !== 'undefined' ? window.location : null;
    if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:') && loc.origin && loc.origin !== 'null') {
      return loc.origin;
    }
  } catch {
    // ignore
  }
  return '*';
}

export function getSpeechCppServeCommand(modelsArg = 'cohere-transcribe-2.0-nano silero-vad'): string {
  return `speech serve ${modelsArg} --cors-origin "${getSpeechCppCorsOriginArg()}"`;
}

export function isHttpsToHttpMix(targetUrl: string): boolean {
  try {
    const loc = typeof window !== 'undefined' ? window.location : null;
    return Boolean(loc && loc.protocol === 'https:' && /^http:\/\//i.test(String(targetUrl || '')));
  } catch {
    return false;
  }
}

export function buildSpeechCppConnectError(targetUrl: string): string {
  const cmd = getSpeechCppServeCommand();
  if (isHttpsToHttpMix(targetUrl)) {
    return `Cannot reach speech.cpp or blocked by CORS / HTTPS rules. Run: ${cmd} — and allow browser "Local network" prompt (Chrome/Edge) or disable Brave Shields (Safari blocks HTTP on HTTPS).`;
  }
  return `Cannot reach speech.cpp or blocked by CORS. Start server with: ${cmd}`;
}

export function extractApiError(payload: any, status: number): string {
  if (payload && typeof payload === 'object') {
    if (typeof payload.detail === 'string' && payload.detail) return payload.detail;
    if (Array.isArray(payload.detail)) {
      const msgs = payload.detail
        .map((d: any) => (d && typeof d === 'object' ? d.msg || JSON.stringify(d) : String(d)))
        .filter(Boolean);
      if (msgs.length) return msgs.join('; ');
    }
    if (payload.error && typeof payload.error === 'object' && payload.error.message) {
      return String(payload.error.message);
    }
    if (typeof payload.error === 'string' && payload.error) return payload.error;
    if (typeof payload.message === 'string' && payload.message) return payload.message;
  }
  if (typeof payload === 'string' && payload.trim()) return payload.trim().slice(0, 300);
  return `HTTP ${status}`;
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
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), 3);
  return `${(n / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`;
}

function endsWithPunct(text: string, re: RegExp): boolean {
  return re.test(String(text || '').trim());
}

function createAbortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

// ── Health Checks & speech.cpp Model Discovery ─────────────────────────────────

export function parseSpeechCppModelsPayload(mData: any, baseUrl: string): SpeechCppServerInfo {
  const info: SpeechCppServerInfo = {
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
      const optionsMap: Record<string, SpeechCppOptionSpec> = {};
      if (Array.isArray(sp.options)) {
        for (const opt of sp.options) {
          if (isPlainObj(opt) && typeof opt.name === 'string') {
            optionsMap[opt.name] = opt as SpeechCppOptionSpec;
          }
        }
      }
      info.recognition = {
        id,
        name: typeof sp.name === 'string' && sp.name ? sp.name : id,
        architecture: typeof sp.architecture === 'string' ? sp.architecture : '',
        weightType: typeof sp.weight_type === 'string' ? sp.weight_type : '',
        device: typeof sp.device === 'string' ? sp.device : '',
        sampleRate:
          Number.isFinite(Number(sp.sample_rate)) && Number(sp.sample_rate) > 0
            ? Number(sp.sample_rate)
            : 16000,
        languages: Array.isArray(sp.languages)
          ? sp.languages.filter((l: unknown) => typeof l === 'string')
          : [],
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

export async function probeSpeechCppServer(
  base: string,
  apiKey?: string,
  signal?: AbortSignal
): Promise<SpeechCppServerInfo> {
  const headers = speechCppHeaders(apiKey);
  const [mOutcome, hOutcome] = await Promise.allSettled([
    fetch(`${base}/v1/models`, { headers, signal, cache: 'no-store' }),
    fetch(`${base}/health`, { headers, signal, cache: 'no-store' }),
  ]);

  if (mOutcome.status === 'rejected' && hOutcome.status === 'rejected') {
    throw mOutcome.reason || hOutcome.reason;
  }

  const mRes = mOutcome.status === 'fulfilled' ? mOutcome.value : null;
  const hRes = hOutcome.status === 'fulfilled' ? hOutcome.value : null;
  let mData: any = null;

  if (mRes) {
    const mCt = mRes.headers.get('content-type') || '';
    const body = mCt.includes('json')
      ? await mRes.json().catch(() => null)
      : await mRes.text().catch(() => '');
    if (!mRes.ok) {
      throw new Error(extractApiError(body, mRes.status));
    }
    if (!isPlainObj(body)) {
      throw new Error(`Not speech.cpp /v1/models JSON (HTTP ${mRes.status})`);
    }
    mData = body;
  } else if (hRes) {
    const hCt = hRes.headers.get('content-type') || '';
    const hBody = hCt.includes('json')
      ? await hRes.json().catch(() => null)
      : await hRes.text().catch(() => '');
    if (!hRes.ok || !isPlainObj(hBody) || hBody.status !== 'ok') {
      throw new Error(extractApiError(hBody, hRes.status));
    }
    mData = { data: [] };
  }

  const info = parseSpeechCppModelsPayload(mData, base);
  cachedSpeechCppServerInfo = info;
  return info;
}

export async function checkSpeechCppHealth(
  cfg: SpeechCppTranscribeConfig,
  externalSignal?: AbortSignal
): Promise<HealthCheckResult> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 10000);
  const onExternalAbort = () => ctrl.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const base = normalizeSpeechCppUrl(cfg.url);
  try {
    const info = await probeSpeechCppServer(base, cfg.apiKey, ctrl.signal);
    const speechCppModels: { value: string; label: string }[] = [];
    const seen = new Set<string>();
    if (info.recognition && !seen.has(info.recognition.id)) {
      seen.add(info.recognition.id);
      speechCppModels.push({ value: info.recognition.id, label: info.recognition.id });
    }
    for (const id of info.genericModels) {
      if (!seen.has(id)) {
        seen.add(id);
        speechCppModels.push({ value: id, label: id });
      }
    }

    if (info.recognition) {
      const rec = info.recognition;
      const devPart = rec.device ? ` (${rec.device})` : '';
      const extras: string[] = [];
      if (info.version) extras.push(`speech.cpp v${info.version}`);
      if (rec.weightType) extras.push(rec.weightType);
      if (info.hasDetection) extras.push(`VAD: ${info.detectionId}`);
      if (info.hasDiarization) extras.push(`Diarizer: ${info.diarizationId}`);
      if (info.hasEnhancement) extras.push(`Enhancer: ${info.enhancementId}`);

      return {
        ok: true,
        status: 'ok',
        label: `Online · ${rec.id}${devPart}`,
        detail: extras.length ? extras.join(' · ') : `speech.cpp · ${rec.id}`,
        activeModel: rec.id,
        speechCppInfo: info,
        speechCppModels,
      };
    }

    if (info.genericModels.length > 0) {
      return {
        ok: true,
        status: 'ok',
        label: `Online · ${info.genericModels[0]}`,
        detail: `OpenAI-compatible endpoint (${info.genericModels.length} model${info.genericModels.length === 1 ? '' : 's'})`,
        activeModel: info.genericModels[0],
        speechCppInfo: info,
        speechCppModels,
      };
    }

    return {
      ok: false,
      status: 'busy',
      label: 'Connected · no ASR model',
      detail: `speech.cpp is running without a recognition model. Run: ${getSpeechCppServeCommand()}`,
      speechCppInfo: info,
      speechCppModels,
    };
  } catch (e: any) {
    const detail =
      e?.name === 'AbortError'
        ? 'Timed out after 10s. Is speech serve running?'
        : e instanceof TypeError
          ? buildSpeechCppConnectError(base)
          : String(e?.message || e);
    return { ok: false, status: 'err', label: 'API Offline (retry)', detail };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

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
    if (!res.ok) throw new Error(extractApiError(data, res.status));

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
    throw new Error(extractApiError(data, res.status));
  }
  return {
    model: data.model || targetModel,
    device: data.device,
    fallbackUsed: Boolean(data.fallback_used),
    raw: data,
  };
}

// ── speech.cpp Payload & Audio Helpers ─────────────────────────────────────────

export function speakerIndexToLabel(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  let x = Math.floor(n);
  let s = '';
  while (x >= 0) {
    s = String.fromCharCode(65 + (x % 26)) + s;
    x = Math.floor(x / 26) - 1;
  }
  return s;
}

export function tokensToSpeechWords(tokens: any[]): NormalizedWord[] {
  if (!Array.isArray(tokens) || !tokens.length) return [];
  const groups: { start: number; end: number; text: string }[] = [];
  let prevLastChar = '';

  for (const tok of tokens) {
    if (!isPlainObj(tok)) continue;
    const raw =
      typeof tok.text === 'string'
        ? tok.text
        : typeof tok.word === 'string'
          ? tok.word
          : '';
    if (!raw) continue;
    const chars = Array.from(raw);
    const firstCh = chars[0] || '';
    const s = Number.isFinite(Number(tok.start)) ? Number(tok.start) : 0;
    const e = Number.isFinite(Number(tok.end)) ? Math.max(s, Number(tok.end)) : s;
    const startsWord =
      !groups.length ||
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
    .map(g => ({ word: g.text.replace(/^\s+/u, '').trim(), start: g.start, end: g.end }))
    .filter(w => w.word.length > 0);
}

export function joinSpeechText(a: string, b: string): string {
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

export function inspectWavHeader(
  headerBuf: ArrayBuffer,
  totalFileSize?: number
): {
  valid: boolean;
  channels?: number;
  sampleRate?: number;
  bitsPerSample?: number;
  durationSec?: number;
} {
  if (!headerBuf || headerBuf.byteLength < 44) return { valid: false };
  const view = new DataView(headerBuf);
  const tag = (at: number) =>
    String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3)
    );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return { valid: false };

  let fmt: { channels: number; sampleRate: number; bitsPerSample: number } | null = null;
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && size >= 16 && at + 24 <= view.byteLength) {
      const rawCode = view.getUint16(at + 8, true);
      const channels = view.getUint16(at + 10, true);
      const sampleRate = view.getUint32(at + 12, true);
      const bitsPerSample = view.getUint16(at + 22, true);
      let effCode = rawCode;
      if (rawCode === 0xfffe && size >= 40 && at + 34 <= view.byteLength) {
        effCode = view.getUint16(at + 32, true);
      }
      const supportedPcm = effCode === 1 && (bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32);
      const supportedFloat = effCode === 3 && bitsPerSample === 32;
      if ((!supportedPcm && !supportedFloat) || channels === 0 || sampleRate === 0) {
        return { valid: false };
      }
      fmt = { channels, sampleRate, bitsPerSample };
    } else if (id === 'data') {
      if (!fmt) return { valid: false };
      const totalBytes =
        totalFileSize !== undefined && Number.isFinite(totalFileSize) && totalFileSize > 0
          ? totalFileSize
          : view.byteLength;
      const dataBytes = Math.max(0, Math.min(size, totalBytes - (at + 8)));
      const bytesPerFrame = fmt.channels * (fmt.bitsPerSample / 8);
      const durationSec = bytesPerFrame > 0 ? dataBytes / (bytesPerFrame * fmt.sampleRate) : 0;
      return { valid: dataBytes > 0, ...fmt, durationSec };
    }
    const step = 8 + size + (size & 1);
    if (step <= 0) break;
    at += step;
  }
  return { valid: false };
}

export function encodePcm16MonoWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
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
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, Math.round(s * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function cutSpeechPieces(
  samples: Float32Array,
  sampleRate: number,
  maxWavBytes = MAX_SPEECHCPP_WAV_BYTES
): { samples: Float32Array; startSec: number }[] {
  const maxSamples = Math.max(sampleRate, Math.floor((maxWavBytes - 44) / 2));
  if (samples.length <= maxSamples) {
    return [{ samples, startSec: 0 }];
  }
  const windowSamples = Math.min(Math.round(8 * sampleRate), maxSamples >> 1);
  const frameSamples = Math.max(1, Math.round(0.1 * sampleRate));
  const pieces: { samples: Float32Array; startSec: number }[] = [];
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

export interface SpeechCppWavPiece {
  blob: Blob;
  filename: string;
  startSec: number;
  durationSec: number;
  totalDurationSec: number;
}

export async function prepareSpeechCppWavPieces(
  file: File,
  targetRate: number,
  signal?: AbortSignal,
  onStatus?: (msg: string) => void
): Promise<SpeechCppWavPiece[]> {
  const safeRate = Math.round(clampNum(Number(targetRate), 8000, 48000, 16000));
  const rawBase =
    String((file && file.name) || 'audio')
      .replace(/\.[^/.]+$/, '')
      .trim() || 'audio';

  if (file.size <= MAX_SPEECHCPP_WAV_BYTES) {
    try {
      const head = await file.slice(0, 65536).arrayBuffer();
      const wavInfo = inspectWavHeader(head, file.size);
      if (wavInfo.valid) {
        const dur = wavInfo.durationSec || 0;
        return [
          {
            blob: file,
            filename: /\.wav$/i.test(file.name || '') ? file.name : `${rawBase}.wav`,
            startSec: 0,
            durationSec: dur,
            totalDurationSec: dur,
          },
        ];
      }
    } catch {
      // fall through to Web Audio conversion
    }
  }

  if (file.size > MAX_SPEECHCPP_INPUT_BYTES) {
    throw new Error(
      `Audio file (${formatBytes(file.size)}) exceeds the 250 MB browser conversion limit. Convert it to 16 kHz mono WAV first (ffmpeg -i input -ac 1 -ar 16000 out.wav).`
    );
  }

  const AudioCtx =
    typeof window !== 'undefined' ? window.AudioContext || (window as any).webkitAudioContext : null;
  if (!AudioCtx) {
    throw new Error(
      'This browser does not support Web Audio decoding. Provide a 16-bit PCM WAV file under 24 MB.'
    );
  }

  onStatus?.('Converting audio to 16-bit mono WAV for speech.cpp...');
  const arr = await file.arrayBuffer();
  if (signal?.aborted) throw createAbortError();

  const ctx: AudioContext = new AudioCtx();
  let audioBuf: AudioBuffer;
  try {
    audioBuf = await ctx.decodeAudioData(arr);
  } catch (decodeErr: any) {
    throw new Error(
      `Browser could not decode "${file.name || 'audio'}" (${decodeErr?.message || 'unsupported codec'}). Convert to WAV first.`
    );
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore
    }
  }
  if (signal?.aborted) throw createAbortError();

  const totalDurationSec = audioBuf.duration || audioBuf.length / (audioBuf.sampleRate || safeRate);
  let monoSamples: Float32Array | null = null;
  let outRate = safeRate;

  const OfflineCtx =
    typeof window !== 'undefined'
      ? window.OfflineAudioContext || (window as any).webkitOfflineAudioContext
      : null;
  if (OfflineCtx && audioBuf.sampleRate !== safeRate && totalDurationSec > 0) {
    try {
      const frameCount = Math.max(1, Math.ceil(totalDurationSec * safeRate));
      const offline: OfflineAudioContext = new OfflineCtx(1, frameCount, safeRate);
      const src = offline.createBufferSource();
      src.buffer = audioBuf;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      monoSamples = rendered.getChannelData(0);
      outRate = rendered.sampleRate;
    } catch {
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

  if (signal?.aborted) throw createAbortError();

  const rawPieces = cutSpeechPieces(monoSamples, outRate, MAX_SPEECHCPP_WAV_BYTES);
  return rawPieces.map((p, idx) => ({
    blob: encodePcm16MonoWavBlob(p.samples, outRate),
    filename: rawPieces.length > 1 ? `${rawBase}-part${idx + 1}.wav` : `${rawBase}.wav`,
    startSec: p.startSec,
    durationSec: p.samples.length / outRate,
    totalDurationSec,
  }));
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
  const safeRes = isPlainObj(res) ? res : {};
  const rawSegments: any[] = Array.isArray(safeRes.segments) ? safeRes.segments.filter(isPlainObj) : [];
  const flatSortedWords: any[] = Array.isArray(safeRes.words)
    ? safeRes.words
        .filter((w: any) => isPlainObj(w) && Number.isFinite(Number(w.start)))
        .slice()
        .sort((a: any, b: any) => Number(a.start) - Number(b.start))
    : [];
  let flatCursor = 0;
  const flatWords: NormalizedWord[] = [];

  const pushNormWord = (w: any, fallbackStart: number, speaker: string): NormalizedWord | null => {
    if (!isPlainObj(w)) return null;
    const txt = String(w.word ?? w.text ?? '').trim();
    if (!txt) return null;
    const hasStart =
      w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start));
    const hasEnd =
      w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end));
    const ws = hasStart ? Number(w.start) : fallbackStart;
    const we = hasEnd ? Number(w.end) : ws;
    const obj: NormalizedWord = { word: txt, start: ws, end: we, speaker: speaker || '' };
    const hasScore =
      w.score !== undefined &&
      w.score !== null &&
      w.score !== '' &&
      typeof w.score !== 'boolean' &&
      Number.isFinite(Number(w.score));
    if (hasScore) {
      obj.confidence = Math.round(Number(w.score) * 100);
      obj.score = Number(w.score);
    }
    return obj;
  };

  const normSegments: NormalizedSegment[] = rawSegments.map((seg, idx) => {
    const segStart = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
    const segEnd = Number.isFinite(Number(seg.end)) ? Number(seg.end) : segStart;
    const speaker = seg.speaker || seg.speaker_id || '';
    let segWords: any[] = Array.isArray(seg.words) ? seg.words : [];

    // Assign each flat v1 word to at most one segment (prevents boundary duplication & gap loss)
    if (!segWords.length && flatSortedWords.length > 0) {
      const nextSeg = rawSegments[idx + 1];
      const nextStart = nextSeg && Number.isFinite(Number(nextSeg.start)) ? Number(nextSeg.start) : Infinity;
      const upper = idx === rawSegments.length - 1 ? Infinity : Math.min(segEnd, nextStart);
      const assigned: any[] = [];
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

    const normWords: NormalizedWord[] = [];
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

  if (!flatWords.length && Array.isArray(safeRes.words)) {
    for (const w of safeRes.words) {
      const obj = pushNormWord(w, 0, '');
      if (obj) flatWords.push(obj);
    }
  }

  const warnings: string[] = Array.isArray(safeRes.warnings) ? safeRes.warnings.slice() : [];
  if (safeRes.fallback_used && safeRes.requested_model && safeRes.requested_model !== safeRes.model) {
    warnings.unshift(`Auto-fallback: ${safeRes.requested_model} → ${safeRes.model} (${safeRes.device || ''}).`);
  }

  return {
    provider: 'whisperx',
    mode: safeRes.task || fallbackTask || 'transcribe',
    model: safeRes.model || fallbackModel,
    device: safeRes.device || '',
    filename: safeRes.source_file || fileName || 'audio',
    language: safeRes.output_language || safeRes.source_language || safeRes.language || 'auto',
    duration: Number(safeRes.duration) || 0,
    text: safeRes.text || normSegments.map((s) => s.text).join('\n'),
    words: flatWords,
    segments: normSegments,
    warnings,
    raw: res,
  };
}

export interface NormalizeSpeechCppExtra {
  warnings?: string[];
  stop?: string;
  duration?: number;
  model?: string;
  device?: string;
}

export function normalizeSpeechCppResult(
  data: any,
  fileName: string,
  fallbackLang = 'auto',
  fallbackModel = '',
  extra: NormalizeSpeechCppExtra = {}
): NormalizedTranscriptResult {
  const safe = isPlainObj(data) ? data : {};
  const rawSegments: any[] = Array.isArray(safe.segments) ? safe.segments.filter(isPlainObj) : [];

  // Support both OpenAI verbose_json `words` and speech.cpp CLI/worker `tokens`
  let sourceWords: any[] = [];
  if (Array.isArray(safe.words) && safe.words.length > 0) {
    sourceWords = safe.words.filter(isPlainObj);
  } else if (Array.isArray(safe.tokens) && safe.tokens.length > 0) {
    sourceWords = tokensToSpeechWords(safe.tokens);
  }

  const flatSortedWords = sourceWords
    .filter((w) => Number.isFinite(Number(w.start)))
    .slice()
    .sort((a, b) => Number(a.start) - Number(b.start));

  // Map integer speaker indices (speech asr --format json) in order of first appearance -> A, B, ...
  const speakerIntMap = new Map<number, string>();
  for (const seg of rawSegments) {
    if (
      typeof seg.speaker === 'number' &&
      Number.isFinite(seg.speaker) &&
      seg.speaker >= 0 &&
      !speakerIntMap.has(seg.speaker)
    ) {
      speakerIntMap.set(seg.speaker, speakerIndexToLabel(speakerIntMap.size));
    }
  }
  const resolveSpeaker = (spk: unknown): string => {
    if (typeof spk === 'string') return spk.trim();
    if (typeof spk === 'number' && speakerIntMap.has(spk)) return speakerIntMap.get(spk) || '';
    return '';
  };

  let flatCursor = 0;
  const flatWords: NormalizedWord[] = [];
  const makeWord = (w: any, fallbackStart: number, speaker: string): NormalizedWord | null => {
    if (!isPlainObj(w)) return null;
    const txt = String(w.word !== undefined ? w.word : w.text || '').trim();
    if (!txt) return null;
    const hasStart =
      w.start !== undefined && w.start !== null && typeof w.start !== 'boolean' && Number.isFinite(Number(w.start));
    const hasEnd =
      w.end !== undefined && w.end !== null && typeof w.end !== 'boolean' && Number.isFinite(Number(w.end));
    const ws = hasStart ? Number(w.start) : fallbackStart;
    const we = hasEnd ? Math.max(ws, Number(w.end)) : ws;
    return { word: txt, start: ws, end: we, speaker: speaker || '' };
  };

  const normSegments: NormalizedSegment[] = rawSegments.map((seg, idx) => {
    const segStart = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
    const segEnd = Number.isFinite(Number(seg.end)) ? Math.max(segStart, Number(seg.end)) : segStart;
    const speaker = resolveSpeaker(seg.speaker !== undefined ? seg.speaker : seg.speaker_id);
    let segWords: any[] = Array.isArray(seg.words) ? seg.words : [];

    if (!segWords.length && flatSortedWords.length > 0) {
      const nextSeg = rawSegments[idx + 1];
      const nextStart = nextSeg && Number.isFinite(Number(nextSeg.start)) ? Number(nextSeg.start) : Infinity;
      const upper = idx === rawSegments.length - 1 ? Infinity : Math.min(segEnd, nextStart);
      const assigned: any[] = [];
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

    const normWords: NormalizedWord[] = [];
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
  if (!flatWords.length && sourceWords.length > 0) {
    for (const w of sourceWords) {
      const obj = makeWord(w, 0, '');
      if (obj) flatWords.push(obj);
    }
  }

  const warnings: string[] = Array.isArray(extra.warnings) ? extra.warnings.slice() : [];
  if (typeof safe.untimed === 'string' && safe.untimed.trim()) {
    warnings.push(`Untimed output: ${safe.untimed.trim()}`);
  }
  if (safe.stop === 'model_limit' || extra.stop === 'model_limit') {
    warnings.push(
      'Model reached its token limit (X-Speech-Stop: model_limit). Enable VAD chunking (silero-vad) for long audio.'
    );
  }

  let lang = '';
  if (typeof safe.language === 'string' && safe.language.trim()) {
    lang = safe.language.trim();
  } else if (Array.isArray(safe.languages) && safe.languages.length > 0) {
    lang = safe.languages.filter(Boolean).join(',');
  } else {
    lang = fallbackLang || 'auto';
  }

  const dur =
    Number.isFinite(Number(safe.duration)) && Number(safe.duration) > 0
      ? Number(safe.duration)
      : isPlainObj(safe.usage) && Number.isFinite(Number(safe.usage.seconds))
        ? Number(safe.usage.seconds)
        : Number(extra.duration) || 0;

  const activeRec = cachedSpeechCppServerInfo?.recognition;
  const resolvedModel =
    safe.model || extra.model || fallbackModel || (activeRec && activeRec.id) || 'speech.cpp';
  const resolvedDevice = safe.device || extra.device || (activeRec && activeRec.device) || '';

  return {
    provider: 'speechcpp',
    mode: 'transcribe',
    model: resolvedModel,
    device: resolvedDevice,
    filename: safe.filename || fileName || 'audio',
    language: lang,
    duration: dur,
    text:
      typeof safe.text === 'string'
        ? safe.text
        : normSegments.length > 0
          ? normSegments.map((s) => s.text).join('\n')
          : flatWords.map((w) => w.word).join(' '),
    words: flatWords,
    segments: normSegments,
    warnings,
    raw: safe,
  };
}

function unwrapRawJson(raw: any): any | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (
    raw.result &&
    typeof raw.result === 'object' &&
    !Array.isArray(raw.result) &&
    (Array.isArray(raw.result.segments) ||
      Array.isArray(raw.result.words) ||
      Array.isArray(raw.result.tokens) ||
      (typeof raw.result.text === 'string' && raw.result.text.trim()))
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
  fileName = '',
  preferredProvider?: TranscriptionProvider
): NormalizedTranscriptResult {
  const payload = unwrapRawJson(rawObj);
  if (!payload) throw new Error('JSON root must be an object.');

  const hasSegments = Array.isArray(payload.segments) && payload.segments.length > 0;
  const hasWords = Array.isArray(payload.words) && payload.words.length > 0;
  const hasTokens = Array.isArray(payload.tokens) && payload.tokens.length > 0;
  const hasText = typeof payload.text === 'string' && payload.text.trim().length > 0;

  if (!hasSegments && !hasWords && !hasTokens && !hasText) {
    throw new Error('Could not find "segments", "words", "tokens", or "text" in this JSON.');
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
          ? (s.words
              .map((w: any) => {
                const word = String(w?.text ?? w?.word ?? '').trim();
                if (!word) return null;
                const ws = parseFlexibleTs(w.startTime ?? w.start);
                const we = Math.max(ws, parseFlexibleTs(w.endTime ?? w.end));
                const nw: NormalizedWord = { word, start: ws, end: we };
                flatWords.push(nw);
                return nw;
              })
              .filter(Boolean) as NormalizedWord[])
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

  const modelStr = String(payload.model || '');
  const isExplicitSpeechCpp =
    payload.provider === 'speechcpp' ||
    hasTokens ||
    typeof payload.stop === 'string' ||
    Array.isArray(payload.languages) ||
    typeof payload.untimed === 'string' ||
    (isPlainObj(payload.usage) && payload.usage.type === 'duration') ||
    (hasSegments &&
      payload.segments.some(
        (s: any) =>
          isPlainObj(s) &&
          (s.type === 'transcript.text.segment' || Array.isArray(s.speakers) || typeof s.speaker === 'number')
      )) ||
    /(?:qwen3-asr|reazonspeech|parakeet|haas|nemotron|klab-asr|kanaria|zonos3|\.gguf)/i.test(modelStr);

  const isExplicitWhisperX =
    payload.provider === 'whisperx' ||
    Boolean(payload.source_file) ||
    Boolean(payload.output_language || payload.source_language) ||
    /^(tiny|base|small|medium|large|turbo)/i.test(modelStr) ||
    (hasSegments &&
      payload.segments.some(
        (s: any) =>
          isPlainObj(s) && (Array.isArray(s.words) || 'avg_logprob' in s || 'no_speech_prob' in s || 'seek' in s)
      )) ||
    (hasWords && payload.words.some((w: any) => isPlainObj(w) && 'score' in w));

  const isExplicitCohere =
    payload.provider === 'cohere' ||
    payload.mode === 'align' ||
    'alignment_error' in payload ||
    'model_fallback' in payload ||
    /^CohereLabs\//i.test(modelStr);

  if (isExplicitSpeechCpp) {
    return normalizeSpeechCppResult(payload, fileName, payload.language || 'auto', payload.model || '');
  }
  if (isExplicitWhisperX) {
    return normalizeWhisperXResult(payload, fileName, payload.task || 'transcribe', payload.model || 'small');
  }
  if (isExplicitCohere) {
    return normalizeCohereResult(
      payload,
      fileName,
      payload.mode === 'align' ? 'align' : 'transcribe',
      payload.model || '',
      payload.language || 'auto'
    );
  }
  if (preferredProvider === 'speechcpp') {
    return normalizeSpeechCppResult(payload, fileName, payload.language || 'auto', payload.model || '');
  }
  if (hasSegments) {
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
  if (ct.includes('json')) {
    data = await res.json().catch(() => null);
    if (res.status === 499 || data?.status === 'aborted') return null;
    if (!res.ok) throw new Error(extractApiError(data, res.status));
    if (!isPlainObj(data)) throw new Error('Cohere returned an invalid JSON payload.');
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

  const normalized = normalizeCohereResult(data, file.name, mode, cfg.model, cfg.language);
  if (headerFallback && !data.model_fallback) {
    normalized.warnings.unshift(`Model auto-fallback to ${headerModel || data.model}.`);
  }
  return normalized;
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
  if (cfg.diarize && options.hfToken?.trim()) {
    fd.append('hf_token', options.hfToken.trim());
  }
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
    const payload = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) {
      throw new Error(extractApiError(payload, res.status));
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
  const created = createCt.includes('json') ? await createRes.json().catch(() => null) : await createRes.text();
  if (!createRes.ok) {
    throw new Error(extractApiError(created, createRes.status));
  }

  const jobId = isPlainObj(created) ? created.job_id || created.id : null;
  if (!jobId) throw new Error('WhisperX did not return a job_id.');
  options.onJobId?.(jobId);

  const pollStartedAt = Date.now();
  const POLL_MAX_DURATION_MS = 60 * 60 * 1000;
  const POLL_MAX_ERRORS = 5;
  let consecutiveErrors = 0;

  while (true) {
    if (options.signal?.aborted) throw createAbortError();
    if (Date.now() - pollStartedAt > POLL_MAX_DURATION_MS) {
      throw new Error('WhisperX job polling timed out after 60 minutes.');
    }

    let job: any = null;
    try {
      const pRes = await fetch(`${base}/v2/audio/transcriptions/${encodeURIComponent(jobId)}`, {
        signal: options.signal,
        cache: 'no-store',
      });
      const pCt = pRes.headers.get('content-type') || '';
      const body = pCt.includes('json') ? await pRes.json().catch(() => null) : null;
      if (!pRes.ok) {
        if (pRes.status >= 500 && ++consecutiveErrors < POLL_MAX_ERRORS) {
          options.onStatus?.(`Transient HTTP ${pRes.status}, retrying (${consecutiveErrors}/${POLL_MAX_ERRORS})...`);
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
    } catch (pollErr: any) {
      if (options.signal?.aborted || pollErr?.name === 'AbortError') {
        throw createAbortError();
      }
      if (++consecutiveErrors >= POLL_MAX_ERRORS) throw pollErr;
    }

    if (job) {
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
      if (job.status === 'failed' || job.status === 'error') {
        throw new Error(job.error || job.message || 'WhisperX job failed.');
      }
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          options.signal?.removeEventListener('abort', onAbort);
          resolve();
        },
        consecutiveErrors > 0 ? 2000 : 1000
      );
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

export interface RunSpeechCppOptions {
  serverInfo?: SpeechCppServerInfo | null;
  onServerInfo?: (info: SpeechCppServerInfo) => void;
  signal?: AbortSignal;
  onStatus?: (msg: string) => void;
  onProgress?: (pct: number, indeterminate: boolean) => void;
}

export async function runSpeechCppTranscription(
  file: File,
  cfg: SpeechCppTranscribeConfig,
  options: RunSpeechCppOptions = {}
): Promise<NormalizedTranscriptResult | null> {
  const base = normalizeSpeechCppUrl(cfg.url);
  let serverInfo =
    options.serverInfo && options.serverInfo.checked && options.serverInfo.baseUrl === base
      ? options.serverInfo
      : cachedSpeechCppServerInfo.checked && cachedSpeechCppServerInfo.baseUrl === base
        ? cachedSpeechCppServerInfo
        : null;

  // Lightweight capability probe if not yet checked for this base URL
  if (!serverInfo) {
    const probeCtrl = new AbortController();
    const probeTimer = setTimeout(() => probeCtrl.abort(), 4000);
    const onOuterAbort = () => probeCtrl.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });
    try {
      serverInfo = await probeSpeechCppServer(base, cfg.apiKey, probeCtrl.signal);
      options.onServerInfo?.(serverInfo);
    } catch {
      // Continue even if /v1/models is unavailable behind a custom OpenAI-compatible proxy
    } finally {
      clearTimeout(probeTimer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
  if (options.signal?.aborted) throw createAbortError();

  const serverMatched = Boolean(serverInfo && serverInfo.checked && serverInfo.baseUrl === base);
  const rec = serverMatched && serverInfo ? serverInfo.recognition : null;
  const opts = rec ? rec.options : null;
  const targetRate = rec && rec.sampleRate ? rec.sampleRate : 16000;

  const pieces = await prepareSpeechCppWavPieces(file, targetRate, options.signal, options.onStatus);
  if (options.signal?.aborted) throw createAbortError();

  const warnings: string[] = [];
  let keywordsList = String(cfg.keywords || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (keywordsList.length > 0 && opts && !opts.keywords && rec) {
    warnings.push(`Loaded model (${rec.id}) does not accept custom keywords[]; keywords were skipped.`);
    keywordsList = [];
  }

  const useDiarize = Boolean(cfg.diarize);
  const modelHasOwnSpeakers = Boolean(opts && opts.speakers);
  const responseFormat = useDiarize ? 'diarized_json' : 'verbose_json';

  let sendGranularities = Boolean(cfg.wordTimestamps && responseFormat === 'verbose_json' && !keywordsList.length);
  if (sendGranularities && opts && !opts.timestamps && rec) {
    sendGranularities = false;
    warnings.push(
      `Loaded model (${rec.id}) does not output word/segment timestamps; lines were formatted from plain text.`
    );
  }

  let vadStrategy: 'auto' | 'server_vad' | 'off';
  if (useDiarize && modelHasOwnSpeakers) {
    vadStrategy = 'off';
  } else if (useDiarize) {
    vadStrategy = cfg.vadMode === 'server_vad' ? 'server_vad' : 'auto';
  } else if (cfg.vadMode === 'auto_detect') {
    vadStrategy = serverMatched && serverInfo?.hasDetection ? 'auto' : 'off';
  } else {
    vadStrategy = cfg.vadMode;
  }

  const estTotalDur = pieces.length > 0 ? pieces[0].totalDurationSec || 0 : 0;
  if (vadStrategy === 'off' && rec && rec.architecture === 'fastconformer' && estTotalDur > 60) {
    warnings.push(
      `Tip: "${rec.id}" is more accurate on audio over 60s with VAD chunking. Start server with silero-vad (e.g. ${getSpeechCppServeCommand('<model> silero-vad')}).`
    );
  }

  let promptText = String(cfg.prompt || '').trim();
  if (promptText && opts && !opts.prompt && rec) {
    warnings.push(`Loaded model (${rec.id}) does not accept a prompt; prompt was skipped.`);
    promptText = '';
  }

  let tMode: string = cfg.transcriptMode || '';
  if (tMode && opts && rec) {
    if (!opts.transcript_mode) {
      warnings.push(`Loaded model (${rec.id}) does not accept transcript_mode; option was skipped.`);
      tMode = '';
    } else if (
      Array.isArray(opts.transcript_mode.choices) &&
      !opts.transcript_mode.choices.includes(tMode)
    ) {
      warnings.push(
        `Loaded model (${rec.id}) supports transcript_mode [${opts.transcript_mode.choices.join(', ')}]; "${tMode}" was skipped.`
      );
      tMode = '';
    }
  }

  let decMode: string = cfg.decoding || '';
  if (decMode && opts && !opts.decoding && rec) {
    warnings.push(`Loaded model (${rec.id}) does not accept decoding="${decMode}"; option was skipped.`);
    decMode = '';
  }

  let langTag = cfg.language && cfg.language !== 'auto' ? cfg.language : '';
  if (langTag && rec && Array.isArray(rec.languages) && rec.languages.length > 0) {
    const baseLang = langTag.split('-')[0].toLowerCase();
    const supported = rec.languages.some(
      (l) => l.toLowerCase() === baseLang || l.toLowerCase() === langTag.toLowerCase()
    );
    if (!supported) {
      const previewLangs = rec.languages.slice(0, 10).join(', ') + (rec.languages.length > 10 ? '…' : '');
      warnings.push(`Loaded model (${rec.id}) does not list "${langTag}" (${previewLangs}); switched to auto-detect.`);
      langTag = '';
    }
  }

  const noiseMode = cfg.noiseReduction || '';
  const explicitModel = String(cfg.model || '').trim();

  const buildPieceForm = (piece: SpeechCppWavPiece): FormData => {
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
      fd.append('chunking_strategy[threshold]', String(cfg.vadThreshold));
      fd.append('chunking_strategy[prefix_padding_ms]', String(cfg.vadPrefixPaddingMs));
      fd.append('chunking_strategy[silence_duration_ms]', String(cfg.vadSilenceDurationMs));
    }
    return fd;
  };

  const postPiece = async (
    piece: SpeechCppWavPiece,
    retryState: { retriedTs?: boolean; retriedVad?: boolean } = {}
  ): Promise<{ data: Record<string, any>; stop: string }> => {
    let res: Response;
    try {
      res = await fetch(`${base}/v1/audio/transcriptions`, {
        method: 'POST',
        headers: speechCppHeaders(cfg.apiKey),
        body: buildPieceForm(piece),
        signal: options.signal,
      });
    } catch (fetchErr: any) {
      if (fetchErr?.name === 'AbortError') throw fetchErr;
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
      if (
        res.status === 400 &&
        sendGranularities &&
        !retryState.retriedTs &&
        (errParam === 'timestamps' || errParam === 'timestamp_granularities[]' || /timestamp/i.test(errMsg))
      ) {
        sendGranularities = false;
        warnings.push('Loaded model does not support word/segment timestamps; fell back to plain transcript.');
        return postPiece(piece, { ...retryState, retriedTs: true });
      }
      // Graceful fallback if auto_detect VAD ran against a server without a detection model
      if (
        res.status === 400 &&
        cfg.vadMode === 'auto_detect' &&
        vadStrategy !== 'off' &&
        !useDiarize &&
        !retryState.retriedVad &&
        errParam.startsWith('chunking_strategy')
      ) {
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
    options.onStatus?.(`Uploading & transcribing with speech.cpp${rec ? ` (${rec.id})` : ''}...`);
    options.onProgress?.(0, true);
    const { data, stop } = await postPiece(pieces[0]);
    return normalizeSpeechCppResult(data, file.name, cfg.language, cfg.model, {
      warnings,
      stop,
      duration: pieces[0].totalDurationSec,
      model: explicitModel || (rec && rec.id) || '',
      device: (rec && rec.device) || '',
    });
  }

  // Multi-piece transcription for >24 MB audio (joined cleanly with time offsets)
  let mergedText = '';
  const mergedSegments: any[] = [];
  const mergedWords: any[] = [];
  const mergedLangs: string[] = [];
  let overallStop = 'complete';
  let untimedReason = '';
  let totalDur = 0;

  for (let i = 0; i < pieces.length; i++) {
    if (options.signal?.aborted) throw createAbortError();
    const p = pieces[i];
    const pct = Math.round((i / pieces.length) * 100);
    options.onProgress?.(pct, i === 0);
    options.onStatus?.(`Transcribing with speech.cpp (part ${i + 1}/${pieces.length} · ${fmtClock(p.startSec)})...`);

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
      : Array.isArray(data.tokens)
        ? tokensToSpeechWords(data.tokens)
        : [];
    for (const w of pieceWords) {
      if (!isPlainObj(w)) continue;
      mergedWords.push({
        ...w,
        start: (Number(w.start) || 0) + p.startSec,
        end: (Number(w.end) || 0) + p.startSec,
      });
    }

    const rawLang =
      typeof data.language === 'string'
        ? data.language.split(',')
        : Array.isArray(data.languages)
          ? data.languages
          : [];
    for (const l of rawLang) {
      const clean = String(l || '').trim();
      if (clean && mergedLangs[mergedLangs.length - 1] !== clean) mergedLangs.push(clean);
    }

    const pieceDur =
      Number.isFinite(Number(data.duration)) && Number(data.duration) > 0
        ? Number(data.duration)
        : p.durationSec || 0;
    totalDur = Math.max(totalDur, p.startSec + pieceDur);
  }

  const combinedRaw = {
    task: 'transcribe',
    ...(mergedLangs.length > 0 ? { language: mergedLangs.join(',') } : {}),
    duration: totalDur || estTotalDur,
    text: mergedText,
    ...(mergedSegments.length > 0 ? { segments: mergedSegments } : {}),
    ...(mergedWords.length > 0 ? { words: mergedWords } : {}),
    ...(untimedReason ? { untimed: untimedReason } : {}),
    pieces: pieces.length,
  };

  return normalizeSpeechCppResult(combinedRaw, file.name, cfg.language, cfg.model, {
    warnings,
    stop: overallStop,
    duration: totalDur || estTotalDur,
    model: explicitModel || (rec && rec.id) || '',
    device: (rec && rec.device) || '',
  });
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

export function splitUntimedTextByRules(
  text: string,
  opts: LineBreakOptions,
  durationSec?: number
): PreviewLine[] {
  const rawLines = String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!rawLines.length) return [];

  const brkDot = Boolean(opts && opts.breakDot);
  const brkComma = Boolean(opts && opts.breakComma);
  const maxWords = Math.max(2, Math.round(opts?.maxWords || 10));

  let chunks = rawLines;
  if (brkDot || brkComma) {
    const punctRe =
      brkDot && brkComma
        ? /([.!?…。！？,;:，、；：]["'”’)\]]*)/g
        : brkDot
          ? /([.!?…。！？]["'”’)\]]*)/g
          : /([,;:，、；：]["'”’)\]]*)/g;
    const next: string[] = [];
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

  const finalLines: string[] = [];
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

  if (
    (result.provider === 'whisperx' || result.provider === 'speechcpp') &&
    keepSegments &&
    Array.isArray(result.segments) &&
    result.segments.length > 0
  ) {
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
    return splitUntimedTextByRules(result.text, opts, result.duration);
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
