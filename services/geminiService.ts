import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { TranscriptionSegment } from "../types";
import { DEFAULT_GEMINI_MODEL, resolveGeminiApiKey } from "./transcriptionConfig";

// Create AI client with explicit key or env fallback
const getAI = (apiKey?: string) => new GoogleGenAI({ apiKey: resolveGeminiApiKey(apiKey) });

const TRANSCRIPTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    segments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          startTime: {
            type: Type.STRING,
            description: "Absolute timestamp in MM:SS.mmm format (e.g. '01:05.300'). Cumulative from start.",
          },
          endTime: {
            type: Type.STRING,
            description: "Absolute timestamp in MM:SS.mmm format.",
          },
          text: {
            type: Type.STRING,
            description: "Transcribed text. Exact words spoken. No hallucinations. Must include every single word.",
          },
        },
        required: ["startTime", "endTime", "text"],
      },
    },
  },
  required: ["segments"],
};

const WORD_LEVEL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    segments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          startTime: { type: Type.STRING },
          endTime: { type: Type.STRING },
          text: { type: Type.STRING },
          words: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING, description: "The single word, or character (for Chinese), or linguistic unit." },
                startTime: { type: Type.STRING, description: "Start time of the word" },
                endTime: { type: Type.STRING, description: "End time of the word" },
              },
              required: ["text", "startTime", "endTime"],
            },
          },
        },
        required: ["startTime", "endTime", "text", "words"],
      },
    },
  },
  required: ["segments"],
};

/**
 * Infers a valid Gemini-supported audio MIME type when browsers leave file.type empty.
 */
export function inferAudioMimeType(fileName: string, rawMimeType?: string): string {
  const mime = (rawMimeType || "").trim().toLowerCase();
  if (mime && (mime.startsWith("audio/") || mime.startsWith("video/"))) {
    // Normalize common non-standard browser MIME types
    if (mime === "audio/x-m4a" || mime === "audio/m4a") return "audio/mp4";
    if (mime === "audio/x-wav") return "audio/wav";
    if (mime === "audio/mp3") return "audio/mpeg";
    return mime;
  }

  const ext = (fileName.split(".").pop() || "").toLowerCase();
  const map: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    flac: "audio/flac",
    ogg: "audio/ogg",
    opus: "audio/ogg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    webm: "audio/webm",
    mp4: "video/mp4",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    aiff: "audio/aiff",
    aif: "audio/aiff",
  };
  return map[ext] || "audio/mpeg";
}

/**
 * Robustly normalizes timestamp strings to MM:SS.mmm
 */
function normalizeTimestamp(ts: string): string {
  if (!ts) return "00:00.000";

  const clean = ts.trim().replace(/[^\d:.]/g, "");
  let totalSeconds = 0;

  if (!clean.includes(":") && /^[\d.]+$/.test(clean)) {
    totalSeconds = parseFloat(clean);
  } else {
    const parts = clean.split(":");
    if (parts.length === 3) {
      const h = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      const secParts = parts[2].split(".");
      const s = parseInt(secParts[0], 10) || 0;
      const ms = secParts[1] ? parseFloat("0." + secParts[1]) : 0;
      totalSeconds = h * 3600 + m * 60 + s + ms;
    } else if (parts.length === 2) {
      const m = parseInt(parts[0], 10) || 0;
      const secParts = parts[1].split(".");
      const s = parseInt(secParts[0], 10) || 0;
      const ms = secParts[1] ? parseFloat("0." + secParts[1]) : 0;
      totalSeconds = m * 60 + s + ms;
    }
  }

  if (isNaN(totalSeconds) || totalSeconds < 0) return "00:00.000";

  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  const ms = Math.round((totalSeconds % 1) * 1000);

  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/**
 * Attempts to repair truncated JSON strings commonly returned by LLMs when hitting token limits.
 */
function tryRepairJson(jsonString: string): any {
  const trimmed = jsonString.trim();

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed.segments && Array.isArray(parsed.segments)) {
      return parsed;
    }
    if (Array.isArray(parsed)) {
      return { segments: parsed };
    }
  } catch {
    // Continue to repair heuristics
  }

  const lastObjectEnd = trimmed.lastIndexOf("}");
  if (lastObjectEnd !== -1) {
    const sets = ["]}", "}", "]}]}"];
    for (const suffix of sets) {
      try {
        const parsed = JSON.parse(trimmed + suffix);
        if (parsed.segments && Array.isArray(parsed.segments)) return parsed;
      } catch {
        // try next suffix
      }
    }

    const repaired = trimmed.substring(0, lastObjectEnd + 1) + "]}";
    try {
      const parsed = JSON.parse(repaired);
      if (parsed.segments && Array.isArray(parsed.segments)) {
        return parsed;
      }
    } catch {
      // fall through
    }
  }

  if (trimmed.includes('"words"')) {
    throw new Error("Complex nested JSON (word-level) could not be parsed. Please try again.");
  }

  const segments: Array<{ startTime: string; endTime: string; text: string }> = [];
  const segmentRegex =
    /\{\s*"startTime"\s*:\s*"?([^",]+)"?\s*,\s*"endTime"\s*:\s*"?([^",]+)"?\s*,\s*"text"\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;

  let match;
  while ((match = segmentRegex.exec(trimmed)) !== null) {
    const rawText = match[3] !== undefined ? match[3] : match[4];
    let unescapedText = rawText;
    try {
      unescapedText = JSON.parse(`"${rawText.replace(/"/g, '\\"')}"`);
    } catch {
      unescapedText = rawText.replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, "\\");
    }

    segments.push({
      startTime: match[1],
      endTime: match[2],
      text: unescapedText,
    });
  }

  if (segments.length > 0) {
    return { segments };
  }

  throw new Error("Response structure invalid and could not be repaired.");
}

function stripMarkdownJsonFence(raw: string): string {
  let text = raw.trim();
  if (text.startsWith("```json")) {
    text = text.replace(/^```json\s*/, "").replace(/\s*```$/, "");
  } else if (text.startsWith("```")) {
    text = text.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  return text.trim();
}

function isThinkingConfigError(err: any): boolean {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    msg.includes("thinking") &&
    (msg.includes("not supported") ||
      msg.includes("invalid") ||
      msg.includes("unknown") ||
      msg.includes("cannot be set") ||
      msg.includes("budget") ||
      msg.includes("level"))
  );
}

/**
 * Fetches live Gemini models supporting generateContent for the given API key.
 */
export async function fetchGeminiModels(
  apiKey?: string,
  signal?: AbortSignal
): Promise<{ value: string; label: string }[]> {
  const key = resolveGeminiApiKey(apiKey);
  if (!key) {
    throw new Error("Gemini API Key is required to fetch available models.");
  }

  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
    {
      headers: { 'x-goog-api-key': key },
      signal,
    }
  );

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      detail = errBody?.error?.message || detail;
    } catch {
      // ignore parse failure
    }
    throw new Error(`Failed to fetch Gemini models: ${detail}`);
  }

  const data = await res.json();
  const rawModels: any[] = Array.isArray(data?.models) ? data.models : [];

  const filtered = rawModels
    .filter((m) => {
      const name = String(m?.name || "");
      const methods: string[] = Array.isArray(m?.supportedGenerationMethods)
        ? m.supportedGenerationMethods
        : [];
      const id = name.replace(/^models\//, "");
      if (!id.startsWith("gemini-")) return false;
      if (!methods.includes("generateContent")) return false;
      // Exclude non-transcription specialized variants
      if (/(embedding|imagen|veo|tts|aqa|robotics|computer-use|nano-banana)/i.test(id)) return false;
      return true;
    })
    .map((m) => {
      const id = String(m.name).replace(/^models\//, "");
      const displayName = String(m.displayName || id).trim();
      return {
        value: id,
        label: displayName !== id ? `${displayName} (${id})` : id,
      };
    });

  // Sort preferred flash-lite/flash latest models first, then newest version strings
  const rank = (id: string) => {
    if (id === "gemini-flash-lite-latest") return 0;
    if (id === "gemini-flash-latest") return 1;
    if (id.includes("flash-lite-latest")) return 2;
    if (id.includes("flash") && !id.includes("preview") && !id.includes("lite")) return 3;
    if (id.includes("flash-lite")) return 4;
    if (id.includes("flash") && id.includes("preview")) return 5;
    if (id.includes("pro") && !id.includes("preview")) return 6;
    return 7;
  };

  filtered.sort((a, b) => {
    const rDiff = rank(a.value) - rank(b.value);
    if (rDiff !== 0) return rDiff;
    return b.value.localeCompare(a.value);
  });

  if (filtered.length === 0) {
    throw new Error("No compatible Gemini generateContent models were returned for this API key.");
  }

  return filtered;
}

/**
 * Formats user-friendly error messages for Gemini API failures.
 */
export function formatGeminiError(err: any, modelName: string): string {
  const raw = String(err?.message || err || "Transcription failed.");
  const lower = raw.toLowerCase();

  if (lower.includes("not found") || lower.includes("404") || lower.includes("deprecated") || lower.includes("no longer available")) {
    return `Model "${modelName}" is unavailable or deprecated. Open Settings → Gemini AI, click Refresh Models, and pick a newer model (e.g. gemini-flash-lite-latest).`;
  }
  if (lower.includes("api key") || lower.includes("401") || lower.includes("403") || lower.includes("permission_denied") || lower.includes("api_key_invalid")) {
    return "API Key Error: Please check that your Gemini API key is valid and has access to this model.";
  }
  if (lower.includes("429") || lower.includes("quota") || lower.includes("rate limit") || lower.includes("resource_exhausted")) {
    return `Quota / Rate limit exceeded for "${modelName}". Wait a moment or try a Flash-Lite model.`;
  }
  if (lower.includes("fetch") || lower.includes("network") || lower.includes("failed to connect")) {
    return "Network error. Please check your internet connection.";
  }
  return raw;
}

function buildThinkingConfig(modelName: string): { thinkingLevel?: ThinkingLevel; thinkingBudget?: number } | undefined {
  const lower = modelName.toLowerCase();
  // Dedicated transcribe or lite models work best without explicit thinking overrides
  if (lower.includes("transcribe") || lower.includes("-lite") || lower.includes("latest")) {
    return undefined;
  }
  // Gemini 3+ and Gemini 4 models use thinkingLevel (NOT thinkingBudget)
  if (/gemini-(3|4)/.test(lower)) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  // Legacy Gemini 2.5 models use thinkingBudget
  if (lower.includes("gemini-2.5")) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

async function generateWithThinkingFallback(
  ai: GoogleGenAI,
  params: { model: string; contents: any; config: any },
  signal?: AbortSignal
): Promise<any> {
  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", onAbort, { once: true });
  });

  try {
    try {
      return await Promise.race([ai.models.generateContent(params), abortPromise]);
    } catch (err: any) {
      if (err?.name === "AbortError") throw err;
      // Retry once without thinkingConfig if the selected model rejects the field
      if (params.config?.thinkingConfig && isThinkingConfigError(err)) {
        const retryConfig = { ...params.config };
        delete retryConfig.thinkingConfig;
        return await Promise.race([
          ai.models.generateContent({ ...params, config: retryConfig }),
          abortPromise,
        ]);
      }
      throw err;
    }
  } finally {
    if (onAbort && signal) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

export async function transcribeAudio(
  modelName: string,
  audioBase64: string,
  mimeType: string,
  apiKey?: string,
  signal?: AbortSignal,
  granularity: "word" | "line" = "line"
): Promise<TranscriptionSegment[]> {
  const effectiveModel = (modelName || DEFAULT_GEMINI_MODEL).trim();
  const safeMime = inferAudioMimeType("audio.mp3", mimeType);

  try {
    const ai = getAI(apiKey);

    const timingPolicy = `
    TIMING RULES:
    1. FORMAT: strictly **MM:SS.mmm** (e.g., 01:23.450).
    2. CONTINUITY: Timestamps must be strictly chronological.
    3. ACCURACY: Sync text exactly to the audio.
    4. PRECISION: For fast speech/rap, ensure word-level timestamps are millisecond-accurate.
    `;

    let segmentationPolicy = "";

    if (granularity === "word") {
      segmentationPolicy = `
    SEGMENTATION: HIERARCHICAL WORD-LEVEL (TTML/KARAOKE/Enhanced LRC)
    ---------------------------------------------------
    CRITICAL: You are generating data for rich TTML or Karaoke display.

    1. STRUCTURE: Group words into short, natural lines/phrases (this is the parent object).
    2. LINE LENGTH: **CRITICAL** Keep lines SHORT (approx 3-8 words). Split long sentences into multiple lines.
       - Example: "I will love you forever and ever" -> Line 1: "I will love you", Line 2: "forever and ever".
    3. REPEATED WORDS & STUTTERS: **EXTREMELY IMPORTANT**
       - Treat every spoken utterance as a distinct word which must be timestamped.
       - Example: "No no no wait" -> 4 distinct word objects.
       - Example: "I I I didn't mean it" -> 3 distinct "I" objects followed by "didn't", "mean", "it".
       - NEVER merge repeated words into a single event.
    4. DETAILS: Inside each line object, you MUST provide a "words" array.
    5. WORDS: The "words" array must contain EVERY single word from that line with its own precise start/end time.
    6. CJK HANDLING: For Chinese, Japanese, or Korean scripts, treat each character (or logical block of characters) as a separate "word" for the purposes of karaoke timing.
    7. FAST SPEECH / RAP / CONVERSATION HANDLING:
       - Anticipate RAPID speech delivery (high words-per-minute).
       - Ensure NO DRIFT: Align every word's start/end exactly to its pronunciation.
       - For rapid-fire lyrics or conversation, word segments should be distinct and tightly packed.
      `;
    } else {
      segmentationPolicy = `
    SEGMENTATION: LINE-LEVEL (SUBTITLE/LRC MODE)
    ---------------------------------------------------
    CRITICAL: You are generating subtitles for a movie/music video.

    1. PHRASES: Group words into complete sentences or musical phrases.
    2. CLARITY: Do not break a sentence in the middle unless there is a pause.
    3. REPETITIONS: Separate repetitive vocalizations (e.g. "Oh oh oh") from the main lyrics into their own lines.
    4. LENGTH: Keep segments between 2 and 6 seconds for readability.
    5. WORDS ARRAY: You may omit the "words" array in this mode to save tokens.
      `;
    }

    const systemInstructions = `
    You are an expert Audio Transcription AI specialized in generating precise timed lyrics and subtitled conversations.

    TASK: Transcribe the audio file into JSON segments.
    MODE: ${granularity.toUpperCase()} LEVEL.

    ${timingPolicy}

    ${segmentationPolicy}

    LANGUAGE HANDLING (CRITICAL):
    1. RAPID CODE-SWITCHING: Audio often contains multiple languages mixed within the SAME sentence.
    2. MULTI-LINGUAL EQUALITY: The languages might NOT include English (e.g. Indonesian mixed with Japanese, Chinese mixed with Japanese). Treat all detected languages as equally probable.
    3. WORD-LEVEL DETECTION: Detect the language of every individual word.
    4. NATIVE SCRIPT STRICTNESS: Write EACH word in its native script.
       - Example: "Aku cinta kamu" (Indonesian) -> Latin.
       - Example: "愛してる" (Japanese) -> Kanji/Kana.
    5. MIXED SCRIPT PRESERVATION (IMPORTANT):
       - If specific English/Latin words are spoken amidst Japanese/Chinese/etc., KEEP them in LATIN script.
       - DO NOT transliterate English words into Katakana (e.g. if audio says "I love you", write "I love you", NOT "アイラブユー").
       - Maintain mixed text (Kanji/Kana + Latin) exactly as spoken.
    6. PROHIBITIONS:
       - DO NOT translate.
       - DO NOT romanize (unless explicitly spelled out).
       - DO NOT force English if it is not spoken.

    GENERAL RULES:
    - Verbatim: Transcribe exactly what is heard. Include fillers (um, ah) if sung.
    - Completeness: Transcribe from 00:00 to the very end. Do not summarize.
    - JSON Only: Output pure JSON. No markdown fences.
    `;

    const requestConfig: any = {
      responseMimeType: "application/json",
      responseSchema: granularity === "word" ? WORD_LEVEL_SCHEMA : TRANSCRIPTION_SCHEMA,
      temperature: 0.1,
    };

    const thinkingConfig = buildThinkingConfig(effectiveModel);
    if (thinkingConfig) {
      requestConfig.thinkingConfig = thinkingConfig;
    }

    const response: any = await generateWithThinkingFallback(
      ai,
      {
        model: effectiveModel,
        contents: [
          {
            parts: [
              {
                inlineData: {
                  data: audioBase64,
                  mimeType: safeMime,
                },
              },
              {
                text: systemInstructions,
              },
            ],
          },
        ],
        config: requestConfig,
      },
      signal
    );

    const rawText = response?.text;
    if (!rawText) throw new Error("Empty response from model.");

    const parsed = tryRepairJson(stripMarkdownJsonFence(rawText));
    const segments = parsed.segments || [];

    return segments.map((s: any) => ({
      startTime: normalizeTimestamp(String(s.startTime)),
      endTime: normalizeTimestamp(String(s.endTime)),
      text: String(s.text),
      words: s.words
        ? s.words.map((w: any) => ({
            text: String(w.text),
            startTime: normalizeTimestamp(String(w.startTime)),
            endTime: normalizeTimestamp(String(w.endTime)),
          }))
        : undefined,
    }));
  } catch (error: any) {
    if (error?.name === "AbortError") throw error;
    console.error(`Error with ${effectiveModel}:`, error);
    throw new Error(formatGeminiError(error, effectiveModel));
  }
}

export async function translateSegments(
  segments: TranscriptionSegment[],
  targetLanguage: string,
  apiKey?: string,
  modelName: string = DEFAULT_GEMINI_MODEL
): Promise<TranscriptionSegment[]> {
  try {
    const ai = getAI(apiKey);
    const effectiveModel = (modelName || DEFAULT_GEMINI_MODEL).trim();
    const config: any = {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startTime: { type: Type.STRING },
                endTime: { type: Type.STRING },
                text: { type: Type.STRING },
                translatedText: { type: Type.STRING },
              },
              required: ["startTime", "endTime", "text", "translatedText"],
            },
          },
        },
      },
    };

    const thinkingConfig = buildThinkingConfig(effectiveModel);
    if (thinkingConfig) {
      config.thinkingConfig = thinkingConfig;
    }

    const response = await generateWithThinkingFallback(ai, {
      model: effectiveModel,
      contents: [
        {
          parts: [
            {
              text: `Translate these segments into ${targetLanguage}.
              IMPORTANT: DO NOT CHANGE the timestamps at all. Keep the MM:SS.mmm format exactly as is.
              Data: ${JSON.stringify(segments)}`,
            },
          ],
        },
      ],
      config,
    });

    const rawText = response?.text;
    if (!rawText) throw new Error("Empty response from translation model");

    const parsed = JSON.parse(stripMarkdownJsonFence(rawText));
    return parsed.segments || [];
  } catch (error: any) {
    console.error("Translation error:", error);
    throw error;
  }
}

export async function generateSpeech(text: string, apiKey?: string): Promise<string | undefined> {
  try {
    const ai = getAI(apiKey);
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Zephyr" },
          },
        },
      },
    });

    return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  } catch (error) {
    console.error("TTS error:", error);
    throw error;
  }
}
