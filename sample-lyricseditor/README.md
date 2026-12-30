<div align="center">
  
# LyricsEditor - Premium Lyrics & Subtitle Tool

<img src="favicon.svg" width="80" height="80" alt="LyricsEditor Logo">

A professional-grade, browser-based word-level lyrics and subtitle editor. Designed for precision, efficiency, and broad format compatibility.

</div>

![LyricsEditor Screenshot](screenshot.png)

##  Features

- **Word-Level Precision**: Adjust timings for individual words using an intuitive drag-and-drop timeline.
- **Per-Word Confidence Scoring & Review**:
    - Visual confidence badges for low-confidence alignment words (<75% amber dash, <50% red tint).
    - Header indicator showing total flagged words with one-click navigation and keyboard shortcuts (**Alt+N** / **Alt+P**) to review low-confidence words rapidly.
- **Universal Ghost Word-Block Gap Filling**:
    - Automatically bridges gaps between timestamps across all word-level formats (TTML, `.lyricsfile`, JSON, SRV2/3) with ghost word-blocks (`text: ""`).
    - Keeps word-blocks in each line connected edge-to-edge for continuous dragging, resizing, boundary snapping, and playback transitions.
    - Automatically filters empty ghost blocks on export by default (unless **Auto-insert blank words** is enabled) for clean, spec-compliant output.
- **Enhanced `.lyricsfile` & YAML Support**:
    - Native support for `.lyricsfile`, `.lyricsfile.yaml`, `.yaml`, and `.yml`.
    - Preserves per-word `confidence` / `score`, vocal agents, background vocals, and explicit `start_ms` / `end_ms`.
    - Tolerant parsing for omitted `end_ms` (interpolated automatically) and empty arrays (`words: []`, `words: null`, `words: ~`).
- **Multi-Format Support**: Import and export a wide variety of subtitle, lyrics, and karaoke formats.
- **Advanced Timeline**:
    - Interactive waveform-style word blocks.
    - **Real-Time Waveform Background**: Visualizes audio peaks directly behind word blocks for ultra-precise timing.
    - Drag edges to resize or drag the center to move words.
    - **Quick Split Line**: Hover between word blocks to split a line at that boundary with an inline scissors button.
    - **Quick Merge Lines**: Hover between two consecutive lines and click the inline merge button next to **+** to merge them together.
    - **Horizontal Auto-Follow**: When expanded (`1x`–`4x` via **A**), the timeline smoothly follows active word blocks and the playhead during playback.
    - Automatic gap filling and overlapping prevention, with an **Overlap Mode** toggle for when lines are meant to overlap (e.g. duets and background vocals).
    - Set a line's exact start/end in the Edit Line popup (`HH:MM:SS.xxx`), and optionally **Distribute Words by Letters** on apply.
- **Local API Transcription & Line Break Tools**:
    - Built-in **Transcribe / Align (Local API)** integration for [**Cohere Transcribe 2 Local**](https://github.com/dotslashgabut/CohereTranscribe2-Windows-Portable) (transcribe & forced align), [**WhisperX Local**](https://github.com/dotslashgabut/WhisperX-Studio-WebUI-Windows-Portable) (v1 sync / v2 async with progress polling, abort, and optional speaker diarization), [**speech.cpp**](https://github.com/nyosegawa/speech.cpp) (`speech serve` `/v1/audio/transcriptions` with live `/v1/models` capability detection, automatic in-browser 16-bit mono WAV conversion & >24 MB quiet-frame chunking, `server_vad` region chunking, `diarized_json`, prompt/keywords/noise reduction, and untimed ASR fallback), and [**audio.cpp**](https://github.com/0xShug0/audio.cpp) (`audiocpp_server` `/v1/audio/transcriptions/details` with automatic fallback to `/v1/audio/transcriptions`, `POST /v1/audio/alignments` forced alignment for models like `qwen3_forced_aligner`, `options={"return_timestamps":true}`, multi-model `/v1/models` listing, sample-offset timestamp conversion, `speaker_turns` attribution, and automatic WAV conversion/chunking), with **microphone recording**, **separate per-provider results** (Preview, Raw JSON, Stats, and Warnings stay isolated per tab), and one-click loading of audio/mic recordings + results into the editor.
    - **Quick Transcribe** toolbar button with a confirmation popup and a compact floating progress & abort widget (doesn't open the full config popup while running).
    - **Raw JSON Import** (paste, browse, or drag-and-drop) and automatic detection for Cohere / WhisperX / speech.cpp / audio.cpp JSON outputs.
    - **Line Break & Pause Formatter** (`Line Pause`, `Max Words / Line` with custom `▲`/`▼` spinner arrows, `Break at "."`, `Break at ","`) with live preview, plus **Quick Break at "."**, **Quick Break at ","**, and **Quick Break: Max Words / Line...** (custom value popup with presets and live split preview; preserves existing line breaks).
- **Smart Tools**:
    - **Transcription & Line Breaks**: Transcribe / Align (Local API), Import Raw JSON (Cohere / WhisperX / speech.cpp), Line Break & Pause Formatter, Quick Break at ".", Quick Break at ",", Quick Break: Max Words / Line.
    - **Global Tools**: Shift Time, Find & Replace, Sort by Time, Remove Empty Lines, Fill Gaps with Empty Lines, Fill Gap to End of Audio, Fix Overlaps (Shrink), Fix Overlaps (Shrink, Keep BG Vocals), Fix Jumps (Push Sequential), Merge/Split Selected Lines, Smart Merge (via Ref File), Sync Line to Words, Clear All.
    - **Background Vocals**: Convert BG Vocals to Main Lines, Remove Background Vocals.
    - **Word Tools**: Auto-Generate Word Timings, Fill Gaps, Convert Word Blocks to Lines (including ghost blocks to empty lines), Convert Empty Lines to Ghost Words, Convert Ghost Words to Empty Lines, Convert Ghost Words to Empty Lines (≥ 1s), Convert Ghost Words to Empty Lines (≥ ms)..., Remove Word Overlaps, Remove Empty Words, Compact Whitespace, Clear Word Timings, Merge Words in Lines, Split Words in Lines, Join Words (No Spaces), Distribute Words Evenly, Distribute Words by Letters.
    - **Text Formatting**: Change Case (Title, Sentence, Upper, Lower), Remove Punctuation.
    - **Line Attributes**: Set Song Part, Set Vocal Agent, Set Background Voice (for selected lines).
    - **Hot Fix**: One-click cleanup (compact whitespace, remove empty words, fill gaps).
- **Visual Feedback**:
    - **Word-Block Highlighting**: Words illuminate in real-time as the playback cursor passes over them, ensuring perfect synchronization.
    - **Toggle Control**: Easily enable or disable the highlighting feature using the toggle button in the toolbar.
- **Full Lyrics Preview (Fullscreen)**:
    - Karaoke-style, full-screen preview of your lyrics, synced live with the editor's playback (play/pause, seek, and prev/next line stay in sync).
    - Smooth scrolling, word-by-word highlight, song part labels (Verse, Chorus…), background vocals, and instrumental-break indicators.
    - Open it from the button next to **Next Line**, from **Tools → Full Lyrics Preview (Fullscreen)**, or press **V**.
    - Customizable themes, text size, alignment, typography (including your own font file), background blur, and cover image. Preview only: it never changes your lyrics.
- **Playback & Editing**:
    - High-precision audio playback with granular seeking.
    - Advanced looping modes: **Individual Words** (**L**), **Line** (**R**), and **Entire Song** (**O**).
    - Progress bar seeking and volume control (with shortcut support).
- **Professional UI**:
    - Dark mode by default with a premium aesthetic.
    - Responsive layout (works on tablets and desktops).
    - Compact and Default view modes.
    - Fullscreen support.
- **Workspace Management**:
    - **Drag & Drop**: Seamlessly load audio or lyrics files by dragging them anywhere into the editor.
    - **Add New Line**: Quick insertion button directly in the timeline header.
    - **Delete Selected**: Mass-deletion of checked lines for faster cleanup.
    - **Clear All**: One-click cleanup to reset the entire timeline.
    - **Asset Eject/Reload**: Easily remove or re-load audio and lyrics files.
    - **Smart Tooltips**: Full filename display on hover for easy identification.
    - **Improved Line Editing**: Automatic whitespace and newline normalization when editing text to ensure a clean, one-line structure.
- **Session Persistence**:
    - **Auto-Save**: Progress is automatically saved to local storage.
    - **True Persistence**: Uses **IndexedDB** to store audio and lyrics references, allowing for instant project restoration even after a page refresh (F5) without re-browsing files.
    - **Session Reset**: Clear your workspace and cache with a single "Reset Session" button.
- **Export Configuration**:
    - **Toggle Empty Lines**: Optional automatic insertion of empty "clear screen" lines in LRC and TTML exports to match the editor's visual state.
    - **Auto-insert Blank Words**: Optional toggle (default unchecked) in the Export menu for word-level formats (Enhanced LRC, TTML, Apple TTML, Apple JSON, VTT, SRV3, JSON, JSON3, Audacity, LyricsFile). Unchecked exports exclude ghost/blank word-block timestamps (`""`, `\`, `[Empty]`); checked keeps blank words and automatically inserts empty word timestamps in gaps (>10 ms).
- **Undo/Redo**: Full history support for all editing actions, including file loading and removal (up to 50 steps).

| | | |
|:-:|:-:|:-:|
| <img width="1366" height="768" alt="chrome_s5QzHBo92J" src="https://github.com/user-attachments/assets/516f4ab0-6538-48be-b02a-9959db2d7304" /> | <img width="1366" height="768" alt="chrome_pI1q44ARe2" src="https://github.com/user-attachments/assets/7fcea248-d303-4e63-9270-c249a6c136e8" /> | <img width="1366" height="768" alt="chrome_YuRcybaLvh" src="https://github.com/user-attachments/assets/db4924a7-b4e1-4476-ae34-d39682be6ba6" /> |
| <img width="1366" height="768" alt="chrome_HpER3fp8M7" src="https://github.com/user-attachments/assets/54b50c78-cd70-43d0-86e6-ad5b66e92c77" /> | <img width="1366" height="768" alt="chrome_bcdqTtP8Xj" src="https://github.com/user-attachments/assets/5cf6b02f-2621-4d82-a93b-b4c2450424d3" /> | <img width="1366" height="768" alt="chrome_4hWIwKrOvm" src="https://github.com/user-attachments/assets/fe6e6316-ea21-4995-bddd-60276edb2a51" /> |

https://github.com/user-attachments/assets/d695af6c-2de2-4083-954b-ee181cbc72d0

##  Supported Formats

### Import
- Apple JSON (.applejson, .applejson.json, or .json with Apple JSON schema)
- LRC (Standard & Enhanced with Vocal Agent Tags `v1:`, `v2:`, `v3:`, `ch:`, `bg:`, Background Vocals & Song Parts)
- ASS / SSA (Advanced SubStation Alpha karaoke & dialogue styles)
- SRT (SubRip)
- VTT (WebVTT)
- TTML (Timed Text Markup Language / Apple iTunes / Apple Music, including `itunes:song-part` / `itunes:songPart` song parts)
- LRCLIB & LyricsFile (`.lyricsfile`, `.lyricsfile.yaml`, `.yaml`, `.yml`)
- Bidirectional JSON (.json with Confidence, Agents, & Song Parts)
- Cohere Transcribe 2, WhisperX, speech.cpp & audio.cpp JSON (`.json` — `verbose_json`, `diarized_json`, `speech asr --format json` `tokens`, `audio.cpp` `start_sample`/`end_sample` & `speaker_turns`, v2 result/job wrapper, flat `words` arrays, or text-only output)
- YouTube XML (SRV1, SRV2, SRV3)
- YouTube JSON3
- Audacity Labels (.txt)
- Plain Text (.txt with automatic Song Part recognition)

### Export
- **Subtitles**: LRC, LRC (Multi-Timestamps), SRT, VTT, ASS, TTML, Apple TTML (iTunes), Audacity Labels
- **Karaoke (Word-Level)**: Apple JSON (`.applejson.json`), Enhanced LRC, Enhanced LRC (Testing), VTT (Words), ASS (Words), TTML (Words), Apple TTML (Words), LyricsFile YAML (`.lyricsfile.yaml`), YouTube SRV3 (Words), Audacity Labels (Words)
- **Other**: YouTube SRV1/SRV2/SRV3, JSON (Bidirectional with Confidence), YouTube JSON3, LRCLIB (`.lyricsfile`), YAML (`.yaml`), Plain Text (with Song Parts), Plain Text

##  Audio Precision & Sync

For professional, high-precision work, please consider the following:

- **Format Choice**: Use **WAV** or **FLAC** whenever possible for sample-accurate synchronization.
- **MP3 Limitations**: Standard MP3s may have encoder padding (silence) at the start, causing offsets.
- **Global & Partial Shift**: Use the **`[`** and **`]`** keys (or the UI buttons) to shift timings. If lines are selected, only those will be shifted.
- **Flexible Step**: Adjust the millisecond value in the shift input to control how much time is shifted per click.

##  Smart Merge & Smart Import

These advanced tools are designed to fix one of the most common issues in lyric editing: **bad line splitting from AI models** (like Whisper or Gemini).

- **The Problem**: AI models often output word-level timestamps with arbitrary line breaks that don't match the song's phrasing or poetic structure.
- **Smart Merge (External Files)**: 
    1. Load your word-timed file (**Primary**).
    2. Open **Tools → Smart Merge (via Ref File)...** (or click **Smart Reference Tools** in the toolbar) and select a "clean" text/lyrics file (**Reference**) that has the correct line phrasing.
    3. The editor will automatically redistribute all word timestamps into the line structure of your reference file, preserving every millisecond of timing while fixing the visual layout instantly.
- **Smart Import (Internal Tracks)**: 
    - If your file contains multiple segments (e.g., an Audacity Label file with separate word and phrase tracks), the **Multiple Segments** modal will appear.
    - Choose **Smart Import** to manually select which track is the **Primary** source and which is the **Reference** source.
    - The editor will execute the merge logic using the internal data of the single file, including built-in line-count validation and text similarity checks.

##  Local API Setup: speech.cpp & CORS

To transcribe audio locally with [**speech.cpp**](https://github.com/nyosegawa/speech.cpp) (`Tools → Transcribe / Align (Local API)...` → **speech.cpp** tab, or **Quick Transcribe** via **`B`**):

### 1. Install `speech.cpp`

- **Windows x64 (PowerShell)**:
  ```powershell
  irm https://raw.githubusercontent.com/nyosegawa/speech.cpp/main/install.ps1 | iex
  ```
- **macOS (Apple Silicon) & Linux x86-64**:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/nyosegawa/speech.cpp/main/install.sh | sh
  ```

Open a new terminal after installation. Models download automatically the first time `speech serve` names them.

### 2. Run `speech serve` with `--cors-origin`

By default, `speech serve` listens on `http://127.0.0.1:8080` and refuses cross-origin browser requests (`403 origin_not_allowed`). Pass `--cors-origin` so LyricsEditor can call the API from your browser:

- **Allow a specific web origin (recommended)**:
  ```sh
  speech serve cohere-transcribe-2.0-nano silero-vad --cors-origin "https://dotslashgabut.github.io"
  ```
  > **Note**: An HTTP `Origin` is `scheme://host[:port]` only — **do not** include a trailing `/` or URL path (use `https://dotslashgabut.github.io`, not `https://dotslashgabut.github.io/lyricseditor/`). Repeat `--cors-origin` to allow multiple origins (the **speech.cpp** tab in LyricsEditor provides a ready-to-copy command using `--cors-origin "*"`).

- **Allow any origin**:
  ```sh
  speech serve cohere-transcribe-2.0-nano silero-vad --cors-origin "*"
  ```
  *(Always wrap `"*"` in quotes so your shell does not expand `*` into directory filenames.)*

**Common ASR & companion models**:
| Model | Notes |
| :--- | :--- |
| `cohere-transcribe-2.0-nano` / `cohere-transcribe-2.0` | 14 languages, punctuation, 10 ms word & segment timestamps |
| `parakeet-tdt-0.6b-v3` | 25 European languages, punctuation, word & segment timestamps |
| `reazonspeech-v2` / `haas-ja-v1.5` | Japanese with punctuation, word & segment timestamps |
| `qwen3-asr-0.6b` / `qwen3-asr-1.7b` | 30 languages (plain transcript; LyricsEditor formats lines across the audio duration) |
| `silero-vad` | Companion VAD model enabling `chunking_strategy` (`server_vad`) for long audio (>60s) |
| `nemotron-3-diarization` | Companion speaker diarization model (use alongside `silero-vad` for `diarized_json`) |
| `re-use` | Companion speech enhancement model for `noise_reduction` (`near_field` / `far_field`) |

> LyricsEditor automatically converts non-WAV audio (`MP3`, `FLAC`, `M4A`, `OGG`, `Opus`, `MP4`, `WebM`, `AIFF`) and files over 24 MB into 16-bit mono WAV in your browser before uploading.

### 3. Accessing Local `http://` API from an `https://` Web Page

When opening LyricsEditor over **HTTPS** (e.g. GitHub Pages) while `speech serve` runs locally over **HTTP**, keep **API Base URL** set to `http://127.0.0.1:8080`:

- **Chrome & Edge**: `http://127.0.0.1` is exempt from Mixed Content blocking, **but** Chrome/Edge show a **Local Network Access** permission prompt on first connection — click **Allow** (or click the tune/lock icon left of the URL bar → set **Local network** / **Apps on device** to **Allow**, then reload).
- **Firefox**: Connects directly to `http://127.0.0.1:8080` once `--cors-origin` is set.
- **Brave**: Brave Shields blocks public HTTPS pages from reaching `127.0.0.1` by default — turn **Shields Off** for the editor page.
- **Safari**: Strictly blocks all `http://` requests from `https://` pages as Mixed Content — either serve LyricsEditor locally over `http://127.0.0.1` (e.g. `npx serve` / `python -m http.server`) or put a local HTTPS proxy in front of `speech serve`.
- **Another machine on your LAN (`192.168.x.x`)**: Browsers block `https://` pages from calling plain `http://192.168.x.x:8080`. Forward the port locally via SSH (`ssh -L 8080:127.0.0.1:8080 user@192.168.x.x`) and use `http://127.0.0.1:8080`, or place an HTTPS reverse proxy (Caddy, Tailscale HTTPS, Cloudflare Tunnel) in front of `speech serve`.

##  Local API Setup: audio.cpp & CORS

To transcribe or force-align audio locally with [**audio.cpp**](https://github.com/0xShug0/audio.cpp) (`Tools → Transcribe / Align (Local API)...` → **audio.cpp** tab, or **Quick Transcribe** via **`B`**):

### 1. Configure `server.json` with CORS

Set `"cors_origins": "*"` (or an explicit allowlist array of origins without trailing slashes) and list your ASR and/or align GGUF model(s) in `server.json`:

```json
{
  "host": "127.0.0.1",
  "port": 8080,
  "backend": "cuda",
  "lazy_load": true,
  "cors_origins": "*",
  "models": [
    {
      "id": "parakeet-tdt",
      "family": "parakeet_tdt",
      "path": "models/parakeet-tdt/model.gguf",
      "task": "asr"
    },
    {
      "id": "qwen3-align",
      "family": "qwen3_forced_aligner",
      "path": "models/Qwen3-ForcedAligner-0.6B-Q8_0/model.gguf",
      "task": "align"
    }
  ]
}
```

### 2. Run `audiocpp_server`

```powershell
audiocpp_server.exe --config server.json
```

- LyricsEditor fetches configured models from `GET /v1/models` (prioritizing `task: "asr"` models in **Transcribe** mode and `task: "align"` models in **Forced Align** mode, showing `Loaded` / `Lazy` status).
- **Transcribe** posts to `POST /v1/audio/transcriptions/details` with `options={"return_timestamps":true}` to preserve `words`, `segments`, and `speaker_turns` (automatically falling back to `POST /v1/audio/transcriptions` if `/details` returns `404`/`405`, and retrying without `options` if the model rejects `return_timestamps`). Includes an optional **Chunk Length** selector (`Auto`, `25s`, `30s`, `60s`, `90s`, `120s`, `300s`) to auto-split long audio at quiet frames for models with encoder limits like Qwen3 (`max_source_positions = 1500`, ~110s per pass in `audio.cpp`).
- **Forced Align** posts `file`, `model`, `language` (required — choose a specific language from the 39-language dropdown; LyricsEditor blocks submission if left on `Auto-detect` to avoid missing-language errors on models like `qwen3-align`), and `text` (with **Fill from Editor** support) to `POST /v1/audio/alignments` while preserving your manual line breaks. Enable **Align timed editor lines in ≤ 90s batches** when your editor already has line timings (e.g. from `.lrc`) to automatically slice and align full songs without hitting Qwen3's ~110s `max_source_positions` cap.
- Sample-offset timestamps (`start_sample` / `end_sample` using `sample_rate`), millisecond spans (`start_ms` / `end_ms`), and second spans (`start` / `end`) are normalized automatically.
- Non-WAV audio, malformed/streaming WAV headers, and files over 24 MB are automatically converted to clean 16-bit mono WAV in your browser before uploading.
- When opening LyricsEditor over **HTTPS**, keep **API Base URL** set to `http://127.0.0.1:8080` and follow the same browser **Local Network Access** / **Brave Shields** notes from the `speech.cpp` section above.
- Optional Bearer **API Key** is kept in memory only and never saved to browser storage.

##  Keyboard Shortcuts

### Playback & Volume
| Shortcut | Action |
| :--- | :--- |
| **Space** | Play / Pause Audio |
| **X** | Stop Audio (Reset to start) |
| **L** | Toggle Word Repeat |
| **R** | Toggle Line Repeat (Loop current line) |
| **O** | Toggle Song Repeat |
| **M** | Mute / Unmute Audio |
| **Ctrl + Up / Down** | Increase / Decrease Volume |
| **Left / Right** | Seek Audio (-2s / +2s) |

### Editing & Selection
| Shortcut | Action |
| :--- | :--- |
| **C** | Check / Uncheck Active Line |
| **N** | Insert New Blank Line |
| **Delete** | Delete Selected Lines |
| **Up / Down** | Select Previous / Next Line |
| **Home / End** | Jump to First / Last Line |
| **PgUp / PgDn** | Jump 5 Lines Backward / Forward |
| **Ctrl + Z / Ctrl + Shift + Z (or Ctrl + Y)** | Undo / Redo Changes |
| **[ / ]** | Shift Time Backward / Forward (100ms) |
| **Ctrl + [ / ]** | Shift Time (Large Step: 500ms) |

### Tools & UI
| Shortcut | Action |
| :--- | :--- |
| **1 / 2** | Load Audio / Load Lyrics |
| **~** | Load Audio/Video + Lyrics together (multi-select) |
| **Alt + N** | **Next Flagged Word** (Jump to next low-confidence word) |
| **Alt + P** | **Prev Flagged Word** (Jump to previous low-confidence word) |
| **E** | **Quick Export** (Prioritizes Word-Level/Karaoke formats) |
| **S** | Focus Search Box |
| **H** | Open Find & Replace |
| **T** | Open Global Time Shift modal |
| **F** | **Hot Fix** (One-click cleanup: compact whitespace, remove empty words, fill gaps, shrink line overlaps) |
| **B** | **Quick Transcribe** (Confirm dialog for Local API Transcribe; opens full modal when no audio is loaded) |
| **G** | **Jump to Line Number** |
| **W** | **Jump to Word Number** |
| **D** | Toggle Default / Compact View Mode |
| **A** | Cycle Expand Timeline Width (`1x`–`4x`) |
| **P** | Toggle Fullscreen |
| **K** | Open Keyboard Shortcuts help |
| **V** | Open **Full Lyrics Preview** (fullscreen) |
| **Esc** | Close Modals / Clear Search focus |

### Full Lyrics Preview
| Shortcut | Action |
| :--- | :--- |
| **Space** | Play / Pause |
| **X** | Stop Audio (Reset to start) |
| **Left / Right** | Seek Audio (-5s / +5s) |
| **Up / Down** | Previous / Next Line |
| **Home / End** | Jump to First / Last Line |
| **PgUp / PgDn** | Jump 5 Lines Backward / Forward |
| **S** | Toggle Preview Settings |
| **V** | Close Preview |
| **Esc** | Exit Fullscreen / Close Settings / Close Preview |

> While the preview is open it takes over the keyboard, so editor shortcuts cannot change your lyrics behind it.

##  What's New

### v0.1.8

- **Local API Transcribe — `speech.cpp` Integration**:
  - Added **speech.cpp** (`speech serve`) tab with live `/v1/models` capability detection, optional Bearer API key (never saved to `localStorage`), copyable `--cors-origin "*"` command hint, and HTTPS → local HTTP guidance.
  - Supports automatic in-browser 16-bit mono WAV conversion & >24 MB quiet-frame chunking, `server_vad` chunking, `transcript_mode`, `decoding`, `prompt`, `noise_reduction`, `keywords[]`, `diarized_json`, untimed ASR fallback (e.g. Qwen3-ASR), and Raw JSON auto-detection (`verbose_json`, `diarized_json`, `speech asr --format json` `tokens`).
  - Hardened `inspectWavHeader()` so WAV files with mismatched `RIFF` size, truncated/placeholder chunks (e.g. `0xFFFFFFFF` from streamed TTS outputs), trailing uninspected chunks, or unaligned PCM frames are automatically re-encoded into clean 16-bit mono WAV instead of failing with `ends inside a chunk`.
- **Local API Transcribe — `audio.cpp` Integration (Transcribe & Forced Align)**:
  - Added **audio.cpp** (`audiocpp_server`) tab supporting both **Transcribe** (`POST /v1/audio/transcriptions/details` with `options={"return_timestamps":true}` and automatic fallback to `/v1/audio/transcriptions`) and **Forced Align** (`POST /v1/audio/alignments` for models like `qwen3_forced_aligner`).
  - Multi-model `/v1/models` listing prioritizing `task: "asr"` in Transcribe mode and `task: "align"` in Forced Align mode (showing `Loaded` / `Lazy` status and surfacing `/v1/models` errors), sample-offset (`start_sample`/`end_sample`) & ms/sec timestamp normalization, `speaker_turns` attribution, optional Bearer API key (memory-only), **Fill from Editor**, line-break preservation, and Raw JSON auto-detection.
  - Required 39-language **Language** selection in Forced Align mode (blocks submission while left on `Auto-detect` to prevent missing-language errors on models like `qwen3-align`).
- **Header & Timeline Improvements**:
  - Added **Copy Text** button (`#btn-copy-plain-text`) in the header to the right of the mic (**Transcribe**) button to copy plain lyrics text (selected lines if any are checked, otherwise all lines) with clipboard fallback and checkmark feedback.
  - **Hot Fix** now scopes to selected lines when checkboxes are checked (or all lines if none are selected), with updated toolbar and menu tooltips.
  - **Quick Split & Insert Blank Word**: added inline **Add blank word** hover bubble alongside the scissors button between word blocks (`performInsertBlankWord`), with timestamp-based guide positioning and edge snapping.
- **Automated Regression Tests**:
  - Expanded `tests/audit.test.js` with `speech.cpp` parser/WAV/helper/flow tests (including malformed/streaming WAV header rejection) and `audio.cpp` multi-model, span conversion, `/v1/audio/transcriptions/details` + `404` fallback, and `/v1/audio/alignments` forced alignment tests.

### v0.1.7

- **Security & Privacy Hardening**:
  - **Cohere API Key no longer persisted**: `cohere.apiKey` is stripped before saving to `localStorage` and cleared on load (matching the existing Hugging Face token policy), with `autocomplete="new-password"` and an inline notice in the modal.
  - **XML, YAML, VTT & Metadata Injection Protection**: hardened `escapeXML` (escapes `& < > " '` and strips invalid XML 1.0 control characters) across TTML, Apple TTML, and Apple JSON exporters; added full `escapeYAML` round-trip escaping for `.lyricsfile`; hardened VTT cue escaping and LRC header sanitization; added `safeMetadataMerge` allowlist blocking `__proto__`, `constructor`, and `prototype` pollution.
  - **Hardened External Resources & URL Handling**: added `<meta name="referrer" content="no-referrer">`, `referrerpolicy="no-referrer"`, Font Awesome 6.7.2 Subresource Integrity (`integrity` + `crossorigin`), and `rel="noopener noreferrer"` on external links; hardened `normalizeUrl()` with `new URL()` validation and bounded file/polling limits in Local API Transcribe.
- **Parser & Data Integrity Fixes** (`parser.js`):
  - Fixed a ReDoS regex in `parseLRC`, preserved `[bg:...]` tags and leading words placed before the first `<timestamp>` tag (inheriting line `startMs` and honoring BG closing delimiters), and prevented simultaneous duet lines from collapsing `endMs`.
  - Fixed `timeToMs` (signs, TTML `ms`/`s`/`m`/`h` units, SMPTE, `NaN`), finite guards in `msTo*`, single-pass `decodeHTMLEntities`, `parseSRT`/`parseVTT` BOM/CR/`NOTE`/`STYLE`/`REGION` handling, invalid `NOTE` removal from `stringifySRT`, blank line after `WEBVTT`, `stringifyLRCMulti` grouping by `agent + songPart + text`, `parseAudacity` BOM/CR/`NaN`/tab preservation, and `exportAs` preserving multiline subtitle newlines.
  - Fixed `parseTranscriptionJSON` flat-word `score`/`confidence` `null`/empty/`boolean` coercion guards and O(n+m) flat-word assignment, `<parsererror>` detection in `parseTTML`, and `downloadFile` UTF-8 + deferred `revokeObjectURL`.
- **Editor, Metadata, Transcribe & Preview Bug Fixes**:
  - Removed 7 duplicate global functions in `script.js` that shadowed `parser.js`.
  - Fixed `getWordConfidence()` to prefer raw `0..1` `score` over derived integer `confidence`, hardened `bindDrag` pointer/cancel handling, fixed `repeat`/EOF behavior, `QuotaExceededError` history trimming, AIFF/MP4/ID3/FLAC/OGG/RIFF bounds checks, Smart Tools Unicode/BG handling, `Ctrl+Shift+Z` redo in the edit textarea, and race guards across cover art, custom fonts, microphone recording, modal open, and API health checks.
  - Hardened `metadata-editor.js` (`sanitizeMetadata`, NCName validation on agents, hardened ID3v2 unsync/DLI/UTF-16BE parser, and focus restore on close).
  - **Full Lyrics Preview (`lyrics-preview.js`)**: added right-to-left (`RTL_RE`) text layout and right-to-left karaoke highlight sweep for Arabic/Hebrew lines, added LRU `_blurCache` for inactive blurred lines (keyed by true line index `item.idx`, text content, and bitmap dimensions to prevent stale/duplicated lines while scrolling), and released offscreen buffers on close.
- **Darker Accessible Accent Color & UI Contrast**:
  - Darkened `--accent` to `#c44900` (`4.88:1` on `#fff`) and `--accent-hover` to `#a83c00` (`6.34:1` on `#fff`), added `--accent-text: #ff8533` (`7.16:1` on `#1a1a1d`) for accent text/icons on dark surfaces, darkened metadata badges (`v2`/`v3`/`v4`), updated `favicon.svg`, and added `color-scheme: dark`, `:focus-visible`, Firefox range styling, and `prefers-reduced-motion` scroll override.
- **Accessibility & HTML Hygiene**:
  - Added `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` across all modals, `role="tab"` + live `aria-selected` syncing in Local API Transcribe, explicit `type="button"` on all remaining buttons, `aria-label` on icon/close controls and inputs, fixed multi-control `<label>` wrappers, added missing audio `accept` extensions (`.opus,.flac,.aac,.aif,.aiff`), and fixed `YouTube SRV3 (Words)` label.
- **Automated Regression Tests**:
  - Added `tests/audit.test.js` using Node's built-in `node:test` runner (zero npm dependencies), covering XML/YAML escaping, prototype pollution, ReDoS/BG/duet `parseLRC`, `timeToMs`/`msTo*`, HTML entities, SRT/VTT/LRC multi/Audacity exports, `hasXmlParseError`, `parseTranscriptionJSON`, and `getWordConfidence`.

### v0.1.6

- **Overlap Mode (toggle, left of Hot Fix)**:
  - New toggle button in the toolbar that lets the start/end timestamps of a line go past the previous or next line while editing. Dragging a line's first or last word (or its edge handles) is no longer stopped at the neighbouring line, and the *Edit Line Text* popup accepts times that overlap neighbours.
  - Turned off by default; the state is remembered between sessions. With it off, behaviour is unchanged: lines stay within the previous/next line.
  - Only affects manual editing. *Hot Fix* and the *Fix Overlaps* tools still resolve overlaps when you run them.
- **Line Start / End in the "Edit Line Text" popup**:
  - New **Start** and **End** fields with a live duration, in `HH:MM:SS.xxx` format. Shorter forms such as `1:23.456`, `83.456`, or `83,456` are also accepted and are normalised when the field loses focus. Press Enter to apply.
  - Extending an edge stretches the word(s) on that edge; shrinking an edge compresses all words proportionally, so word blocks keep their relative layout. A side you did not change is never touched.
  - Validated while typing: invalid times and ranges shorter than 20 ms block *Apply* and highlight the field. With Overlap mode off, a time that would overlap the previous/next line (or go past the audio length) is limited and a warning explains why. The popup also shows whether Overlap mode is on. Everything is one undo step.
- **Responsive "Edit Line Text" popup**:
  - Fixed the popup not fitting some screens (phones, landscape, small windows, browser zoom): the dialog now adapts to the viewport, the header and the Apply/Cancel buttons stay visible, and only the middle section scrolls.
  - Toolbar buttons in the popup collapse to icons on narrow or short screens, and the text boxes scale with the screen height.
- **Toolbar & Selection Labels**:
  - **Load Audio** / **Load Lyrics** are now simply **Audio** / **Lyrics** and use an open-folder icon (the tooltips still show the 1 / 2 shortcuts).
  - The selection checkbox label reads **Select**, and changes to **Selected (N)** when lines are checked.
- **Fix Overlaps (Shrink, Keep BG Vocals)** (new tool, right below *Fix Overlaps (Shrink)* in the Tools menu):
  - Every word keeps its own timestamp. Only the word-block sitting on a line's edge is cut, **even when that block is a background (`x-bg`) word**; blocks in the middle of a line are never touched, so main and background words inside one line may still overlap each other.
  - Works across lines of any kind (main vs main, main vs a standalone background line, background vs background, lines that contain `x-bg` words, and lines that are not next to each other in the list).
  - The earlier line's last block is cut back to the later line's start (like *Fix Overlaps (Shrink)*). If that would squash whole words to the minimum length while cutting the later line's first block would not (for example a short background line starting under the last word of a main line), the later line's start is cut instead.
  - A line that sits completely inside another one (or has no room left for 20 ms blocks) cannot be fixed by cutting an edge, so it is left untouched and reported as an overlap that is left.
  - Shows how many overlaps were fixed (and how many are left), and the change can be undone.
- **Overlapping lines during playback**:
  - Every line under the playhead is now highlighted, not just the first one: the active word-block highlight and the red playhead line appear in **both** lines of an overlap.
  - **Loop current line** (and word repeat) now stays on the line you picked. Clicking a word-block (or the line's play button, or using prev/next/jump to line) on a line that overlaps another line binds the loop to that line, instead of drifting to the other line. A manual seek (progress bar, arrow keys) releases the pick, and the loop binds to the line under the new position. With nothing picked inside an overlap, the most recently started line is used.
  - The line you picked is also the one that scrolls into view and shows the stop icon on its play button.
- **Word tools: Split Words in Lines, Distribute Words by Letters, and a fixed Auto-Generate Word Timings**:
  - **Split Words in Lines** (Tools → Word Tools, right below *Merge Words in Lines*) is the opposite of *Merge Words in Lines*: it splits word blocks that hold several words into one block per word, without editing the text of each line. It also builds word blocks for lines that have none. Uses the selected lines, or all lines if none are selected. New blocks keep the original block's `x-bg`/agent flags and share its time span.
  - **Distribute Words by Letters** (right below *Distribute Words Evenly*) re-times the word blocks of each line in proportion to their number of letters (letters and digits in any script; punctuation-only words still get a small slice), the same estimate the Full Lyrics Preview uses for lines without word timing. Background (`x-bg`) words keep their own time range and blank/ghost blocks stay where they are.
  - **Auto-Generate Word Timings** now behaves predictably: it only creates word blocks for lines that have none (existing, possibly hand-edited word blocks are never overwritten), times them by letter count instead of equal slices, respects the selected lines, keeps existing word ids, and no longer fails silently: a message tells how many lines were generated, or that everything already has word blocks and which tool to use to re-time them. Previously it did nothing at all after an import (every line already had word blocks) and ignored the selection.
  - The Full Lyrics Preview also estimates timing by letter count for lines without word blocks.
- **Convert Ghost Words to Empty Lines (≥ 1s) & Custom (≥ ms)...** (new tools, right below *Convert Ghost Words to Empty Lines* in Tools → Word Tools):
  - **Convert Ghost Words to Empty Lines (≥ 1s)**: Works like *Convert Ghost Words to Empty Lines*, but only converts ghost/blank word-block segments (`""`, `\`, `[Empty]`) whose duration is 1 second or longer (`≥ 1000 ms`) into empty gap lines. Consecutive ghost blocks are measured as one combined span.
  - **Convert Ghost Words to Empty Lines (≥ ms)...**: Opens a modal where you can enter any custom minimum duration in milliseconds (with quick presets for `500`, `1000`, `2000`, and `3000` ms) and see a live count of how many ghost word-blocks and empty lines will be converted before applying.
  - Shorter ghost blocks stay in place inside their lyric line (without polluting the line's text). Lines without any matching ghost segment are left untouched. Both tools use the selected lines (or all lines if none are selected) and can be undone.
- **Tooltips for every Tools menu item**: hovering an item now explains what it does and whether it works on the selected lines or on all lines.
- **Local API Transcription & Forced Alignment** (*Tools → Transcription & Line Breaks → Transcribe / Align (Local API)...*):
  - Integrated client for **Cohere Transcribe 2** (`/v2/audio/transcriptions`, `/align`, `/models/switch`, `/health`, `/abort`, optional `X-API-Key`, 14 languages + auto-detect, `10ms`/`80ms` resolution, `verbatim`/`clean` transcript mode, word timestamps, punctuation, advanced generation parameters, and **Forced Align** mode that preserves manual line breaks and includes a **Fill from Editor** button). Note: Cohere's local API returns flat word timestamps without a `segments` array in Transcribe mode; use Forced Align or *Break at "."* for sentence-style line breaks.
  - Integrated client for **WhisperX Local** (`v2` async job polling with live progress and abort, `v1` sync OpenAI-compatible `verbose_json`, transcribe/translate, model/device/precision/batch size controls, word-level alignment, auto fallback to Small, optional speaker diarization with Hugging Face token **not** stored in browser storage, min/max speakers, and an option to keep original WhisperX segments).
  - **Isolated per-provider state**: switching between the *Cohere Transcribe 2* and *WhisperX Local* tabs keeps each provider's Preview, Raw JSON, Stats, Warnings, and elapsed time separate (including when importing Raw JSON).
  - Built-in audio preview (defaults to the loaded editor audio, drop/browse another audio/video file, or **record directly from your microphone** with device selector, refresh, and live timer) with real-time synced word & line highlighting (`requestAnimationFrame`), dimmed past words, click-to-seek on preview lines/words, toggleable auto-scroll, word filter highlighting, line/word timestamp toggles, Raw JSON tab with copy/import, and **Ctrl+Enter** to run.
  - **Load Audio / Mic into Editor**: when using a custom file or microphone recording, click **To Editor** in the Audio Input card to replace only the editor's audio, or click **Load Mic + Result** / **Load Audio + Result** (left of *Load into Editor*) in the footer to replace both the editor's audio and lyrics in one step.
  - **Reset Defaults**: footer button to reset provider, connection URLs, API key, model, parameters, line formatting, and preview toggles back to defaults (with confirmation) while keeping loaded audio, lyrics, and results.
  - **Quick Transcribe** (microphone button right of *Hot Fix*, shortcut **`B`**): opens a confirmation dialog summarizing your saved provider, URL, and audio (with *Configure...* keeping the Quick Transcribe popup open underneath so closing settings with `×`, *Close*, or `Esc` returns straight to it with refreshed info). Clicking *Continue* runs in the background with a compact floating **progress & Abort** widget below the toolbar and a spinner on the toolbar button (the full config modal is only opened if no audio is loaded yet).
  - Proper modal stacking and `Esc` handling: pressing `Esc` closes only the topmost popup (*Import Raw JSON* → *Local API Transcribe* → *Quick Transcribe*).
- **Raw JSON Import (Cohere / WhisperX)**:
  - New **Import Raw JSON (Cohere / WhisperX)...** modal (paste, browse, or drag-and-drop `.json`) with **Preview & Format** (opens in the matching provider tab of the transcription preview so you can tune line-break rules first) or **Load Direct**.
  - Normal lyrics import (`parser.js`) now auto-detects and parses Cohere Transcribe 2 and WhisperX JSON, including WhisperX v2 polling envelopes, v1 `verbose_json` flat `words` reattachment to segments, speaker labels, confidence/score values, alignment line breaks, and metadata extraction (language, duration, source filename, model).
- **Line Break & Pause Formatter & Quick Break Tools**:
  - **Line Break & Pause Formatter...** (*Tools → Transcription & Line Breaks*): re-formats loaded lyrics (all lines or selected lines only) using **Line Pause** (`0.2s`–`2.0s`), **Max Words / Line** (`2`–`40`, with custom `▲`/`▼` spinner arrows in both this modal and the transcription modal), **Break at "."** (`. ! ? … 。！？`), and **Break at ","** (`, ; : ，、；：`), with live line-count summary, optional preview, and undo support. Settings persist and are reused during transcription JSON import.
  - **Quick Break at "."** and **Quick Break at ","**: one-click line splitting after sentence-ending or clause punctuation.
  - **Quick Break: Max Words / Line...**: opens a compact popup to enter a custom word limit (`2`–`40`, with quick presets `4`, `6`, `8`, `10`, `12` and live split count preview) and splits only lines exceeding that limit while keeping all existing line breaks untouched.
- **Quick Split Line (Hover Scissors)**:
  - On non-touch devices, hovering between word blocks displays a dashed cut guide and a circular scissors button to split the line at that exact boundary in one click (supports overlapping main/`x-bg` lines and undo).
- **Quick Merge Lines**:
  - Added an inline merge button right next to the **+** (**Add new line here**) button between two consecutive lines, letting you merge adjacent lines in one click without checking their boxes first.
  - Reuses the same merge logic as *Merge Selected Lines* (preserving word timings, background vocals, and undo/redo), is omitted before the first line and after the last line, stays hidden during search, and appears on hover or keyboard focus.
- **Multi-File Loader (`~` / `` ` `` shortcut)**:
  - Press **`~`** or the backquote key (`` ` ``) to open a multi-select file picker and load audio/video + lyrics together (uses the same validation rules as drag-and-drop).
- **Single View Mode Toggle & Shortcut Updates**:
  - Merged the Default / Compact view buttons into a single toggle button (**`D`**).
  - Assigned **`C`** to check/uncheck the active lyrics line.
  - Reassigned **`A`** to cycle the expanded timeline width (`1x` → `1.5x` → `2x` → `3x` → `4x`).
- **Expanded Timeline Horizontal Auto-Follow**:
  - When timeline width is `>1x` during playback, the timeline smoothly follows active word blocks / the playhead horizontally (merged with vertical scrolling so neither cancels the other).
  - Pauses auto-follow briefly after manual horizontal wheel, touch, or scrollbar scrolling, and respects `prefers-reduced-motion`.
- **Export: Auto-insert Blank Words**:
  - Replaced **Hide ghost wordblocks** with an **Auto-insert blank words** toggle (default unchecked) in the Export menu, mirroring **Auto-insert empty lines** for word-level formats (Enhanced LRC, Enhanced LRC Testing, TTML, Apple TTML, Apple JSON, VTT, SRV3, JSON, JSON3, Audacity, LyricsFile).
  - Unchecked exports strip blank/ghost word-block timestamps (`""`, `\`, `[Empty]`); checked exports keep existing blank words (normalized to `""`) and automatically insert empty word timestamps into gaps (>10 ms) at line edges and between words. Background vocal parentheses in TTML/Apple JSON only wrap the first and last real words, and `part` is kept `false` on blank words in Apple JSON.
- **Edit Line Text: Distribute Words by Letters**:
  - Added a **Distribute Words by Letters** checkbox in the *Edit Line Text* popup (mutually exclusive with *Keep Word Timings*) to re-time word blocks proportionally to letter count on apply while preserving background vocal ranges.
- **UI & Full Lyrics Preview Polish**:
  - Adaptive single-row desktop timeline header layout (`≥ 1280px` / `≥ 1441px`) so search, action buttons, and filenames share space cleanly without overlap.
  - Repeated consecutive song-part badges now use muted light-grey styling (`.part-badge-cont`) so section transitions stand out more clearly.
  - Clearing the timeline now also resets and hides the low-confidence flagged word indicator.
  - **Full Lyrics Preview**: added **`Home` / `End`** (first/last line) and **`PgUp` / `PgDn`** (±5 lines) keyboard shortcuts, integer-rounded lyrics viewport bounds for crisper compositing, higher DPR cap (`3`), and max canvas dimension increased to `4096`.
  - Fixed `jumpLines` clamping when jumping forward while before the first line.
- **Individual Line Attributes Tools (Selected Lines)** (*Tools → Line Attributes*):
  - Added three dedicated tools so you can batch-edit each attribute independently on checked lines (shows a warning toast if no lines are selected, keeps your selection after applying, and supports undo/redo):
    - **Set Song Part...**: Set or clear `songPart` (`itunes:song-part`) using standard presets (`Verse`, `Chorus`, `Bridge`, `Intro`, `Outro`, `Pre-Chorus`, `Hook`, `Solo`) or a custom name, without touching `agent` or background-vocal flags. Pre-fills when all selected lines match, and includes an optional **Also apply to subsequent lines (until next part)** checkbox (off by default).
    - **Set Vocal Agent...**: Set or clear `agent` (`ttm:agent`) on selected lines and their word blocks, listing agents from Metadata Editor plus any extra agent IDs already present on the selected lines, without touching `songPart` or background-vocal flags.
    - **Set Background Voice...**: One-click actions to **Set as Background Vocal** (`x-bg`), **Set as Main Vocal** (clears `x-bg` and stale `bgPos`), or **Toggle Background / Main** per line, without touching `songPart` or `agent`.
  - Global keyboard shortcuts now ignore `<select>` elements so typing or using arrow keys inside dropdowns no longer triggers editor shortcuts.

### v0.1.5

- **TTML Song Part Import (`itunes:song-part` / `itunes:songPart`)**:
  - Importing a TTML file that contains song part attributes now fills the lyrics tag (Verse, Chorus, Bridge…) on each line, just like importing a `.txt` file with section headers.
  - The attribute is detected regardless of namespace prefix or spelling (`song-part`, `songPart`, `song_part`) and is read from the line's `<p>`, its enclosing `<div>` (including nested divs), or `<body>`.
  - More tolerant TTML detection for files that use single-quoted or prefixed namespace declarations.
- **Full Lyrics Preview (Fullscreen)**:
  - New fullscreen lyrics preview, rendered on a canvas and driven live by the editor's playback state.
  - Opens from the new button beside **Next Line**, from **Tools → Full Lyrics Preview (Fullscreen)**, or with the **V** shortcut.
  - Smooth line scrolling with an eased focus line, word-by-word sweep highlight with a subtle pop, edge blur on inactive lines, song part labels shown once per section, attached background vocals that fade in and out, and animated dots during instrumental breaks.
  - Footer waveform doubles as a progress bar: click or drag to seek.
  - Auto-hiding controls (previous line, play/pause, next line, time, settings, fullscreen, close) and keyboard shortcuts.
  - **Settings**: theme (Amber Glow, Midnight Blue, Mono Noir, Sunset Punch, Neon Pulse, or Custom accent/background), text size, alignment, lyrics edge blur, word highlight, song part labels, track header, background blur, typography (Space Grotesk, Inter, JetBrains Mono, Serif, or an uploaded custom font), preview-only timing offset, and cover image. Settings are remembered between sessions (except the timing offset).
  - Cover art is picked up automatically from the audio file's embedded tags (MP3, FLAC, M4A/MP4, OGG Vorbis/Opus, WAV, AIFF), or you can upload your own image.
  - **Custom font upload**: use any TTF, OTF, WOFF, or WOFF2 file (up to 15 MB) for the lyrics text. The font is remembered in your browser (IndexedDB) and can be removed at any time.
  - Responsive canvas that follows fullscreen transitions, window resizes, and mobile browser bar changes without stretching.
  - Added the Space Grotesk font and bolder Inter / JetBrains Mono weights to the Google Fonts request.

### v0.1.4

- **Apple JSON (`.applejson.json`) Import & Export**:
  - Full bidirectional support for Apple JSON syllable- and line-level lyric format (`.applejson`, `.applejson.json`, or `.json` with Apple JSON schema).
  - Preserves comprehensive song metadata: `songwriters`, `language`, `leadingSilence`, `lyricOffset`, `audioRole`, `duration`, `agents`, `translations`, and `transliterations`.
  - Syllable continuation (`part: true/false`) preserved for seamless word connection across all formats.
  - Multi-channel background vocal support (`background: true`, `backgroundText`) with clean parenthetical display formatting.
  - Generates bundled secondary formats inside the exported document: `lrc`, `elrc`, `elrcMultiPerson`, `plain`, and standard-compliant `ttmlContent`.
  - Dedicated **Apple JSON** export option added under Karaoke (Word-Level) in the export menu, defaulting to `${filename}.applejson.json`.

### v0.1.3

- **Mobile Portrait Layout Fix for Player Bar**:
  - Fixed a critical layout bug where the Play/Pause, Stop, and Loop buttons, along with the time display, could render below the visible viewport on portrait phones (as narrow as 320px wide) and become invisible and untappable.
  - Restructured the bottom player bar into explicit, correctly-sized rows on mobile: progress bar (full width), time display (centered), and playback controls with the volume slider, all guaranteed to stay within the visible screen.
  - `.player-controls` no longer gets compressed by the page's flex layout below the height it actually needs.
- **Volume Control Restored on Mobile**:
  - The volume slider was previously hidden entirely below 600px width; it's now shown in a compact form alongside the playback buttons.
- **Improved Touch Dragging for Seek Bar & Volume Slider**:
  - Added `touch-action: none` to the progress/seek bar and volume slider so dragging on touch devices no longer conflicts with page-scroll gestures.
- **Markup Refactor for Loop Controls**:
  - Replaced the inline-styled loop-button group with a reusable `.loop-group` class, enabling responsive resizing on smaller screens.

### v0.1.2

- **Enhanced LRC (Testing) Support ([rmpc Issue #620](https://github.com/mierak/rmpc/issues/620))**:
  - Implemented full import and export support for Enhanced LRC with vocal agent tags (`v1:`, `v2:`, `v3:`, `ch:`, etc.) and background vocal tags (`[bg: ...]`, `bg:`).
  - Added dedicated **Enhanced LRC (Testing)** (`lrc_enhanced_testing`) export option in the Karaoke (Word-Level) dropdown.
  - Generates trailing `<end_time>` tags for precise word end timings expected by `rmpc` and modern karaoke players (e.g. `v1:<00:06.118>word <00:08.330>`).
  - Supports simultaneous mixed lead and background vocals on the same line (e.g. `[bg:<time>...] v1:<time>... [bg:<time>...]`).
  - Universal `parseLRC` import parser that automatically detects agent prefixes and background vocal tags while stripping markup for clean display in the editor.
- **Background Vocal Multi-Channel Engine & Display Scrambling Fix**:
  - Resolved word display scrambling in the editor, TTML, JSON, and lyricsfile formats caused by overlapping background vocal and lead vocal timestamps.
  - Run-based text formatter (`formatLineDisplayText`) and channel partitioner (`partitionBgWords`) accurately organize words by channel (`[...startBg, ...mainWords, ...endBg]`).
  - Edit Lyric Line modal (`separateLineWordsForEdit`) cleanly isolates `startBg` and `endBg` fields without dumping background vocal words into the lead vocal textarea.
  - Per-channel independent word overlap resolution (`resolveTimingOverlaps`).
- **Multi-Channel Edit Line Text Modal**:
  - Redesigned the Edit Lyric Line popup modal with dedicated input channels: **Start Background Vocal (Intro)**, **Lead Vocal (Main Lyrics)**, and **End Background Vocal (Outro / Ad-lib)**.
  - Channel-isolated timing alignment engine (`alignChannel`) ensures background vocals and main lyrics do not collide or corrupt word timestamps during editing, blank insertions, or word restructuring.
  - Quick-action buttons to add or remove Start/End background vocal channels with a single click.
  - Full multi-input undo/redo (`Ctrl+Z` / `Ctrl+Y`), real-time highlight synchronization, drag-and-drop text manipulation, and granular word tools (Insert/Remove Blank `\`, Join Words).
- **Automatic Parentheses `(...)` Formatting for Background Vocals**:
  - Background vocal textareas automatically display and wrap words in `( ... )`.
  - Automatically encloses missing parentheses on typing, blur, and applying changes without manual formatting.
- **Song Part Auto-Detection & Section Structure Support**:
  - Auto-detects song part tags (e.g. `[Verse]`, `[Chorus]`, `[Bridge]`, `[Outro]`, `Verse:`, `Intro -`) from imported Plain Text (`.txt`) and LRC files.
  - Preserves `songPart` metadata seamlessly across Smart Merge, Track Line Attributes, and exports.
- **Dual Plain Text Export Options**:
  - **Plain Text (with Song Parts)**: Exports cleanly formatted lyrics under bracketed section headers with double-spaced stanza breaks.
  - **Plain Text (without Song Parts)**: Exports pure, clean lyrics text.
- **LyricsFile YAML Export & Restored Format Suite**:
  - Added **LyricsFile YAML (`.lyricsfile.yaml`)** with per-word confidence scoring, line-level `songPart`, and background vocal roles.
  - Restored explicit **LRCLIB (`.lyricsfile`)**, **YAML (`.yaml`)**, and **YouTube JSON3** export options.
- **Unified Background Vocal `<span ttm:role="x-bg">` Grouping (Apple TTML & TTML)**:
  - Solved fragmented background vocal spans when vocal timestamps overlap with lead lyrics.
  - Groups continuous background vocal phrases into a single, cohesive `<span ttm:role="x-bg">` block adhering to the **Apple Music TTML / W3C TTML Lyric Standard**.
- **Session Reset Optimization**:
  - Updated `clearDB()` to await IndexedDB transaction completion and explicitly close the database connection before reloading.

### v0.1.1

- **Per-Word Confidence Scoring & Rapid Review Navigation**:
  - Highlights alignment confidence directly on word blocks (<75% amber dash, <50% red tint).
  - Added dedicated header badge and navigation controls with **Alt+N** (Next) and **Alt+P** (Prev) shortcuts for rapid review of low-confidence words during or after audio playback.
- **Universal Ghost Word-Block Gap Filling on Import**:
  - Automatically bridges gaps between timestamps across all word-level formats (`TTML`, `.lyricsfile.yaml`, `JSON`, `SRV2/3`) with ghost word-blocks (`text: ""`).
  - Keeps word blocks in each line connected edge-to-edge for smooth timeline dragging, resizing, boundary snapping, and playback transitions.
  - Automatically filters ghost blocks on export so output files remain standard-compliant with only sung lyric spans.
- **Enhanced `.lyricsfile.yaml` & YAML Engine**:
  - Native line-by-line / indentation-aware parser for `.lyricsfile`, `.lyricsfile.yaml`, `.yaml`, and `.yml`.
  - Preserves per-word `confidence` / `score`, vocal agents, background vocal flags, and explicit `start_ms` / `end_ms`.
  - Tolerates omitted `end_ms` with automatic boundary interpolation, and handles empty word arrays (`words: []`, `words: null`, `words: ~`).
- **Enhanced Background Vocal Editing & Smart Tokenization**:
  - Resolved word-block disconnection issues when editing background vocal lines with spaces around parentheses (e.g. `( test )`, `( word1 word2 )`).
  - Parentheses are extracted cleanly as channel delimiters without generating phantom word-blocks or corrupting word timings.
- **Active Word Detection & Playback Navigation Fix**:
  - Fixed timestamp scale calculation and active word boundary tracking so `Alt+N` and `Alt+P` jump accurately forward and backward even during active audio playback.
- **Empty Line & Ghost Word-Block Bi-Directional Conversion Tools**:
  - **Convert Empty Lines to Ghost Words**: Converts empty lines into trailing ghost word-blocks attached to the preceding lyric line (keeping top empty lines intact).
  - **Convert Ghost Words to Empty Lines**: Intelligently extracts ghost word-blocks into empty lines above, below, or splitting the line in the middle.

### v0.1.0

- **UI/UX Improvements & Refinements**:
  - Comprehensive UI/UX testing and evaluation with the **KIMI K3** model.
  - Enhanced layout ergonomics and visual polish across the timeline, modals, and toolbar controls.
  - Optimized interactive feedback, transitions, and responsive adaptations for dense editing sessions.

### v0.0.9

- **Parentheses Background Vocal Sync Fix**: Resolved an issue where adding or removing parentheses `( )` in the Edit Text modal did not update the background vocal role (`x-bg`) on the timeline track when words matched identical or LCS tokens.
- **Isolated Row Drag Boundaries**: Drag boundaries and sibling interactions are now isolated between main vocals and background vocals. Adjusting background vocal blocks no longer bumps into or is constrained by main vocal blocks, allowing them to freely overlap.
- **Improved Multi-Row Overlap Editing**: Any track containing both main and background vocal words now automatically displays in double rows when hovered or dragged (regardless of whether they already overlap), giving users the immediate visual space to align overlapping parts.

### v0.0.8

- **Integrated Metadata Editor**: Added a tag editor popup under the Tools dropdown. Allows editing global parameters (Title, Artist, Album, Language, Creator, Lyricist, Copyright, iTunes Timing Mode, Leading Silence, Agent list, and Songwriters).
- **ID3 Tag & Lyrics Metadata Extraction**: Supports extracting ID3v2 tags directly from loaded audio files (or using filename heuristics) and extracting lyrics headers from loaded LRC/TTML files. Includes a confirmation check to prevent accidental overwrites.
- **Apple Music / iTunes TTML Support**: Adds export options for `Apple TTML (iTunes)` and `Apple TTML (Words)` Karaoke, including songwriters metadata, agents definitions, and segment groupings.
- **Interactive Multi-Row Overlap Layout**: Resolves timing overlap editing blocks. Sequential words layout on one row, but overlapping main and background vocal blocks dynamically split into double rows on hover or drag to make editing boundary timestamps simple.
- **Parentheses-Based Background Vocal Input**: Typing words inside parentheses `( )` in the Edit Text modal automatically flags them as background vocals (`ttm:role="x-bg"`).
- **Line Attributes dialog**: Added a tag icon button on timeline tracks to customize song parts (`itunes:song-part`) and vocal agents (`ttm:agent`). Includes option to automatically propagate parts to subsequent lines.
- **Symmetrical Track Indicators**: Redesigned left-hand `track-info` and right-hand `track-end-time` layouts into stacked double rows. Displays vocal agent and song part badges on the left, balanced by a purple `BG` indicator badge on the right, keeping layouts symmetrical and highly readable on narrow or portrait viewports.
- **Bidirectional JSON Support**: Fully exports and imports comprehensive song metadata (title, artist, album, language, agents list, songwriters, and duration) alongside explicit cue/word properties (vocal agents, song parts, background vocal roles, and exact timing ranges).

### v0.0.7

- **In-Browser AIFF Audio Support**: Adds full client-side decoding and conversion of AIFF (`.aif`, `.aiff`) audio files.
  - Custom binary parser manually extracts AIFF `FORM`, `COMM`, and `SSND` chunks.
  - Supports converting 8-bit, 16-bit, 24-bit, and 32-bit big-endian PCM samples into standard 16-bit little-endian WAV format on the fly.
  - Decodes 80-bit IEEE 754 extended precision float structures for accurate sample rate conversion.
  - Enables natively unsupported AIFF files to play seamlessly and render precise waveforms.
- **Improved Media Accessibility**: Integrated `.aif` and `.aiff` file formats into the standard audio file inputs and drag-and-drop workspace detectors.
- **Responsive Layout Optimization**: Configured `#btn-hotfix` to hide its text label and transition to icon-only mode on medium screens (under `1280px`), maximizing toolbar layout efficiency.
- **Clean Source Formatting**: Replaced corrupted separator characters (`â”€â”€`) in code comments with clean, standardized comment formatting for improved code readability.

### v0.0.6

- **Full Undo/Redo Session Persistence**: The entire multi-step undo/redo history stack (`history`) and current pointer index (`histIdx`) are now securely serialized and persisted in `localStorage` alongside your session. Refreshing (F5) or reloading the page no longer wipes out your undo/redo history, letting you step back and forth through your changes seamlessly!
- **Punctuation-Only Word-Block Merger**: Solves the issue of floating punctuation word-blocks (like `.` or `,`) by automatically merging them into their preceding word blocks (appending the text and extending the duration). This cleans up the alignment pool and prevents timing gaps or syllable-shift conflicts.
- **Smart Tag-Aware Alignment**: Automatically isolates bracketed or parenthesized tags (like `[Music]`, `(Instrumental)`) in the primary timeline during alignment. Skipped tags keep their exact original timings and are neatly converted into clean timeline empty lines, ensuring they never shift or pull subsequent lyric words out of sync.
- **Powerhouse Combined Smart Merge & Replace Tool**: Added the "Smart Merge + Replace Text" tool to the global list, combining structural alignment of AI line breaks with advanced reference-based text replacement.
- **Overlap-Free Timeline Structure**: Updated both standard and combined reference-based merge engines to ignore empty reference lines, completely preventing redundant timing overlaps and keeping your editor layout perfectly compact.
- **Direct Toolbar Shortcuts**: Added a new direct-access shortcut button for **Smart Replace Text** in the header toolbar. Featuring a responsive `desktop-only` design, it automatically adjusts for tablet and mobile views.

### v0.0.5

- **Enhanced Navigation Suite**: Added high-precision "Jump to Line" (**G**) and "Jump to Word" (**W**) modals with vertical adjustment controls for lightning-fast timeline navigation.
- **Advanced Loop Controls**: Expanded looping capabilities with dedicated modes for **Individual Words** (**L**) and **Entire Song** (**O**) (previously only available for **Line** (**R**)). Features a "Loop Lock" mechanism to prevent synchronization drift during word-level editing.
- **Shortcuts Refinement**: Reassigned core shortcuts for better mnemonics (e.g., **P** for Fullscreen, **O** for s**OOOOO**ng loop) and added keyboard shortcut tips to the initial placeholder screen.
- **UI Polishing**: Redesigned numeric input controls in modals to remove browser default spin buttons, replacing them with a custom premium vertical UI.
- **Comprehensive Gap Filling**: Expanded the gap-filling suite with "Fill Gap to Start of Audio" and "Fill All Gaps" (Start, Middle, and End). These tools ensure your lyrics cover the entire audio timeline perfectly, preventing unintended "blank screens" during playback.
- **Audacity Labels Power-Suite**: Full support for importing and exporting Audacity Label formats. Includes a specialized **Word-Level Export** mode that generates individual labels for every word in the timeline.
- **Advanced Multi-Segment Import**: Automatically detects multiple tracks or segments within VTT, SRT, and Audacity Labels files. New modal allows selecting specific tracks, joining all, or using Smart Import.
- **Manual Smart Import (Integrated Smart Merge)**: Manually pick your "Primary" timing track and "Reference" phrasing track from a single multi-segment file. This feature leverages the **Smart Merge** logic to automatically fix AI-generated line breaks by realigning word timings to your preferred structure, featuring line-count validation and similarity checks.
- **Real-Time Audio Waveform Background**: Added professional-grade audio waveform visualization behind every line in the timeline. Features symmetric peaks, auto-normalization, and layout-safe rendering for high-precision synchronization.
- **Intelligent Blank-Word Management**: 
    - **Auto-Conversion**: Empty lines automatically become "Ghost" blocks when merged into other lines to preserve silence.
    - **Smart Normalization**: Lines containing only blank words automatically revert to clean `[Empty]` placeholders after structural operations.
- **Advanced Timeline Integrity Tools**:
    - **Upgraded Hot Fix**: A one-click solution that now resolves word overlaps, fills timing gaps, and cleans up whitespace in a single pass.
    - **Fix Jumps (Push Sequential)**: A new cascading shift tool that resolves line collisions by pushing subsequent lines forward, preserving original durations and phrasing.
    - **Strict LRC Parsing**: The engine now strictly enforces line boundaries during import, automatically clamping word timestamps to prevent "backward jumps."
- **Edit Modal Enhancements**:
    - **Smarter Deletion**: Deleting words or placeholders (`\`) in the text modal now automatically merges their duration into the preceding word to fill the gap.
    - **Partial Joining**: The "Join Words" tool now supports selected text ranges for granular syllable merging.
    - **Refined Blank Removal**: The "Remove Blanks" tool now rejoins syllables perfectly without leaving orphaned spaces.
    - **Improved Tokenization**: Special symbols (`\`, `"`) are now treated as independent tokens even when attached to words, preventing accidental word merging.
- **UI/UX Refinements**: 
    - **Scroll Preservation**: Maintains scroll position during all structural operations (merge, split, edit).
    - **Muted Ghost Visuals**: Blank blocks now feature a muted background with a backdrop blur to make the background waveform less distracting.
- **Performance Optimization**: Waveform caching and 60fps rendering ensure a lag-free experience even on low-end devices.
- **Toolbar Refinement**: Synchronized action icons across the UI and added direct "Split" and "Smart Merge" buttons to the header toolbar. Improved mobile responsiveness for tool-heavy layouts.

### v0.0.4

- **Flexible Shift Control**: Added a new UI widget to shift time by custom millisecond amounts. Now supports shifting only selected lines or the whole timeline.
- **Improved Search UI**: Moved the search box to the timeline header for better focus. Added a minimal "x" button to clear filters instantly.
- **Safe Drag & Drop**: Refined the loading logic to prevent accidental file overwrites and limit drops to 1 audio + 1 lyrics file at a time.
- **Selection Feedback**: Added a live count of selected lines to the "Select All" label and implemented the indeterminate checkbox state.
- **Tablet-First Optimization**: Increased the mobile breakpoint to `1024px` to provide full "Icon-Only" support for iPad Air, iPad Pro (portrait), Surface Pro, and other mid-sized tablets.
- **Branded Logo Integration**: Replaced generic icons with the official `favicon.svg`, featuring a premium orange glow effect for better brand identity.
- **Global Icon-Only Mode**: Extended the smart icon transformation to the primary **Export** button and **App Logo**, ensuring zero layout overflow on narrow screens.
- **Zero-Overflow Header**: Grouped filenames and navigation controls ergonomically. Implemented thumb-friendly top-row navigation for arrows and dynamic filename widths (200px on desktop, 100px on mobile).
- **Track-Level Play/Stop Toggle**: Play buttons in the timeline rows now act as dynamic toggles (switching to a Stop icon when active) for faster playback control.
- **Auto-Scroll Navigation**: The Up/Down navigation buttons now automatically scroll and center the active lyrics line in view, even when paused.
- **UI structural Integrity**: Wrapped all button labels in spans to ensure robust responsive behavior and clean layout resets.
- **UI Polish**: Added "Pro Tips" for audio precision and improved the placeholder instructions for new users.

### v0.0.3

**Major Features & Persistence**
- **True Session Persistence**: Integrated IndexedDB to securely store audio and lyrics references. Your progress is now automatically saved and persists even after refreshing the page or closing the browser.
- **Automatic Audio Restoration**: Audio sources now reconnect automatically in the background after a page refresh, ensuring sound is ready without manual re-loading.
- **Asynchronous Initialization**: Improved startup performance by loading large assets in the background, keeping the UI responsive and instant.
- **Drag & Drop Support**: You can now load audio or lyrics files by simply dragging them anywhere into the editor. Includes safety alerts to prevent accidental file replacement.

**Workspace & Productivity**
- **Mass Deletion**: Added a new "Delete Selected" tool and keyboard shortcut (**Delete**) to remove multiple lines at once.
- **Quick Line Insertion**: Added a dedicated "Add New Line" button in the timeline header and shortcut (**N**) for faster editing.
- **Improved Line Editing**: The "Edit Line Text" modal now automatically normalizes whitespace and newlines, providing a clean, single-line editing experience.
- **Asset Management**: Refined the file eject/reload system with intuitive sync icons and full-filename tooltips on hover.
- **Improved Undo/Redo**: The history system now tracks all actions, including asset management and line deletions.

**Export Improvements**
- **Smart Quick Export**: The **`E`** shortcut now automatically prioritizes **Word-Level (Karaoke)** formats. 
- **TXT-to-TTML Mapping**: Plain text (.txt) files are now automatically quick-exported as **TTML Karaoke** files to preserve your timing work.
- **Export Configuration**: Added a toggle in the export menu to control the automatic insertion of empty "clear screen" lines for LRC and TTML formats.

**Technical Fixes**
- Fixed the issue where audio would play without sound after a page refresh.
- Improved text parsing to handle multi-line SRT/VTT cues more efficiently.
- Fixed history reset bugs when loading new assets.

---

##  Offline Mode Setup

To use LyricsEditor without an internet connection, you need to localize external dependencies:

### 1. Download Font Awesome 6.7.2
1. Download the **Font Awesome Free for Web** version `6.7.2` [here](https://fontawesome.com/download).
2. Extract the archive and copy the `css` and `webfonts` folders into your project directory (e.g., into a folder named `lib/font-awesome`).
3. Update the link in `index.html`:
   ```diff
   - <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css">
   + <link rel="stylesheet" href="lib/font-awesome/css/all.min.css">
   ```

### 2. Localize Fonts (Optional)
The app uses the "Inter", "JetBrains Mono", and "Space Grotesk" fonts from Google Fonts (the last two are used by the Full Lyrics Preview). For full offline support:
1. Download [Inter](https://fonts.google.com/specimen/Inter), [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono), and [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk) from Google Fonts.
2. Install them on your system or host them locally using `@font-face` in `styles.css`.
3. Alternatively, remove the Google Fonts link in `index.html` to use system default sans-serif fonts.

### 3. Run Locally
Once the files are downloaded, you can simply open `index.html` in any modern web browser. No local server is required.

---

##  Technical Details

- **Framework**: No framework (Vanilla JS).
- **Precision**: Uses `requestAnimationFrame` for high-precision synchronization between audio and UI.
- **Full Lyrics Preview**: Canvas 2D renderer (`lyrics-preview.js` / `lyrics-preview.css`) that reads the editor's live playback state and uses the Fullscreen API with a full-viewport fallback.
- **Local API Transcription**: Standalone client module (`transcribe.js` / `transcribe.css`) communicating directly with user-configured local Cohere Transcribe 2 or WhisperX servers (no cloud upload required).
- **Persistence**: Implements a dual-storage system:
    - **LocalStorage**: Stores text metadata, editing lines, and UI preferences.
    - **IndexedDB**: Persists large binary assets (Audio & Lyrics files) to allow instant re-loading without server-side storage.
- **Privacy & Security**: Lyrics editing and local storage happen client-side in your browser. Loading the hosted page fetches webfonts/icons from Google Fonts and cdnjs (with Subresource Integrity), and the optional Local API Transcribe feature sends audio/text directly to the endpoint URL you configure (defaulting to `http://127.0.0.1` loopback). API keys and Hugging Face tokens are not saved to browser storage.

##  License

MIT License
