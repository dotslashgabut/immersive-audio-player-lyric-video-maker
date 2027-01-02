# Release Notes

# 2.4.7

## What's New
- **Audio Censor & Custom SFX Export (`utils/audioCensor.ts`, `components/AudioCensorTab.tsx`)** *(New Feature)*:
  - Added a dedicated **`Audio Censor`** tab inside **Config & Transcription** (`components/TranscriptionSettingsModal.tsx`) to mute, censor, or replace specific spoken/sung word blocks in audio and export the result as 16-bit PCM `.wav` — 100% locally via Web Audio API:
    - **Contextual Preset Matching (`contextSansCore.tsx` Parity)**: Supports **Custom Context** (full Word/Phrase & Characters rules, Context Triggers, Wordlist, Pairing Words, Whitelist/Exceptions, `.txt` loaders, Whole Word Only, Case Sensitive), **Sopan Sans**, **Kasar Sans** (with Balanced / Stealth / Chaos / Puns / Flame modes), **Slop Sans**, **Sawit Sans**, and **Manual Selection Only**.
    - **8 Built-in Censor SFX + Custom Sound(s) + Multi-Sound (Random)**: Includes **Blank / Mute**, **Censor Beep (1kHz, adjustable frequency)**, **Static Noise**, **Siren Alarm**, **Radio Squelch**, **Vinyl Scratch**, **Low Tone Bleep**, and **Muffle / Duck**, plus multi-file custom audio uploads (`.mp3`, `.wav`, `.ogg`, etc. with `Trim` / `Loop` / `Play Full` fit modes) and **Multi-Sound (Random)** pooling with deterministic seed & **Reshuffle** controls.
    - **Fine-Tuning & Interactive Word-Block Preview**: Adjustable `SFX Volume`, `Original Bleed`, `Word Padding`, and `Crossfade`; clickable word chips to manually censor or exclude individual words, line-level `All`/`Clear` toggles, live **Original vs Censored** audio preview player, **Export Audio (.wav)**, and **Load Audio + Lyrics** directly into the player (carrying active player, imported, or transcribed lyrics).
  - **Bidirectional Custom Context Sync & Manual Word-Block Visual Sync**: Added **`From Render` / `To Render`** buttons (with **`+Manual`** checkbox to merge manually clicked words into `Custom Wordlist`) in **Audio Censor → Custom Context Rules** and **`From Audio Censor` / `To Audio Censor`** buttons in **Render Settings → Custom Context** (`specialPresets/customContextPreset.tsx`), plus an **`Include Manual Word Blocks (Visual)`** toggle in **Render Settings** (`specialPresets/contextSansCore.tsx`) so manually clicked or excluded Audio Censor word blocks are reflected at exact line/word positions across all 5 contextual visual presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`, `Custom Context`).

- **Custom Censor Audio Override for Video Export (`components/RenderSettings.tsx`, `App.tsx`)** *(New Feature)*:
  - Added a **`Custom Audio (Censor)`** toggle (default **OFF**) in **Render Settings** with a live summary of the active preset/sound mode and a **`Configure Audio Censor & Word Blocks...`** shortcut that opens directly to the `Audio Censor` tab.
  - When enabled, video exports across **WebCodecs**, **FFmpeg WASM**, and **Realtime MediaRecorder** (single track and playlist) automatically replace the exported video's audio track with the processed censored audio.

- **Universal Lyrics / Subtitle Import & One-Click Hot Fix in Config & Transcription (`utils/lyricHotfix.ts`, `components/TranscriptionSettingsModal.tsx`)** *(New Feature)*:
  - Upgraded the modal's **Import** dialog (`Import Sub / JSON`) to accept `.lrc`, `.elrc`, `.srt`, `.vtt`, `.ass`, `.ssa`, `.ttml`, `.xml`, `.sub`, `.txt`, and app/Apple JSON via `parseLyricFileContent`, alongside Raw ASR JSON (Cohere, WhisperX, speech.cpp, audio.cpp). Imported lyrics are immediately available in both transcription preview and **Audio Censor** (with `Player` / `Imported` / `Transcript` source switching).
  - Added **`Hot Fix`** and **`Orig TS`** quick buttons in the preview toolbar of both transcription tabs and the **Audio Censor** tab, as well as per-track **`Hot Fix` (`Zap`)** and **`Restore Original TS`** buttons right next to **AI Sync Transcribe** in `components/PlaylistEditor.tsx`: **Hot Fix** compacts whitespace, merges/removes empty word blocks, trims overlapping lines, and fills inter-word timestamp gaps monotonically (skipping background vocal lines), while **Orig TS** restores the exact original pre-Hot Fix timestamps.
  - Added **`Auto-scroll`**, **`Line ts`**, and **`Word ts`** preview controls to the **Audio Censor** tab for full parity with transcription tabs.

- **Per-Track Audio Export (`WAV`) in Playlist Editor (`components/PlaylistEditor.tsx`)** *(New Feature)*:
  - Added a **`WAV`** export button immediately to the right of the **`JSON`** button on every playlist track row (available both with and without loaded lyrics).
  - Downloads `.wav` tracks directly without re-encoding and automatically decodes & encodes other audio/video formats (MP3, FLAC, M4A, OGG, MP4, WebM, etc.) into 16-bit PCM `.wav` via Web Audio API + `audioBufferToWav`, with an inline loading spinner during conversion.

- **Word-by-Word Timestamp Animation (`Word Sync`) for All 5 Contextual Presets (`specialPresets/contextSansCore.tsx`, `specialPresets/types.ts`)** *(New Feature)*:
  - Added **`Word Sync`** (`animationMode: 'word'`) to **Animation / Transition** across **Slop Sans**, **Sopan Sans**, **Sawit Sans**, **Kasar Sans**, and **Custom Context**.
  - Reveals words progressively one-by-one right on each word's `start` timestamp (with automatic even-distribution fallback for line-only lyrics), keeps font sizing stable while revealing, preserves full OpenType `calt`/`COLR` and JS-rewrite phrase context, and synchronizes the **Original Text** sub-line underneath (persisted in JSON Import/Export).

- **New Keyboard Shortcuts (`U` / `Shift+U`)** *(Enhancement)*:
  - Added **`U`** to toggle the **Config & Transcription** popup and **`Shift+U`** to jump directly to the **Audio Censor** tab (documented in the in-app **Keyboard Shortcuts (`K`)** overlay and header button tooltip).

## Bug Fixes & UI Improvements
- **Stable Modal Layout, Single-Row Preview Toolbar & Filter Clear (`components/TranscriptionSettingsModal.tsx`, `components/AudioCensorTab.tsx`)**: Fixed vertical/horizontal layout jumps when switching to/from the **Audio Censor** tab by unifying modal height (`h-[88vh]`), column grid (`390px`), header live status pill (`X censored`), consistent footer bar, and width-invariant word chips; widened the modal to `max-w-[1360px]` so preview controls remain cleanly on one row on desktop screens; and added a quick clear (**`×`**) button inside the preview area's filter search input.
- **`Slop Sans` & `Sawit Sans` Audio Censor Accuracy (`specialPresets/contextSansCore.tsx`, `utils/audioCensor.ts`)**: Guarded `detectColrSquiggleCharRanges` with `isContextFontReady()` so fallback `Inter` never poisons `lineLayerCache` before `SlopSans.woff2`/`SawitSans.woff2` finishes loading, aligned `buildLineSentenceContext` with `contextSansCore`'s `isLikelyContinuation` rules, and added the monotonicity guard so cross-line bridging never cancels valid single-line matches (e.g., `"let that sink in"` followed by `"let that sink into the sand."`).
- **Contextual Presets Pre-First-Line Fix (`specialPresets/contextSansCore.tsx`)**: Removed the `isIntroPreview` fallback that prematurely displayed the first lyric/subtitle line at `00:00` (before `adapted[0].start`) in both live web preview and video exports across all 5 contextual presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`, `Custom Context`).
- **Version Sync**: Updated app version strings to **`2.4.7`** across `package.json`, `App.tsx`, `components/RenderSettings.tsx`, `README.md`, and `RELEASENOTES.md`.

# 2.4.6

## What's New
- **New Special Visual Preset: Custom Context ✨ (`special_custom_context`, 16 Total)** *(New Feature)*:
  - Added `specialPresets/customContextPreset.tsx` built on the shared `contextSansCore.tsx` engine with full parity across Live Preview, MediaRecorder, WebCodecs, FFmpeg WASM, Single-Frame PNG Capture, and JSON Import/Export:
    - **Target Mode Tabs (`Word / Phrase` & `Characters`)**: Switch between matching whole words/multi-word phrases (`Custom Wordlist` & `Custom Pairing Words`) or individual characters / character sequences anywhere inside text (`Custom Characters` & `Character Pairs`, e.g. `a => 4`, `e => 3`, `ng => ŋ`), with separate persisted inputs per tab.
    - **Flexible Pairing Separators**: Supports `=>`, `->`, and `=` (one pair per line, with `<Info />` format tooltip) for both word/phrase and character replacements.
    - **Main Context Trigger & Whitelist / Exceptions (Optional)**: Restrict rules to sentences containing at least one context trigger word/phrase (including cross-line sentence bridging), and exclude specific words or phrases via **Whitelist / Exceptions** so protected phrases (e.g. `not bad`) are never marked or replaced.
    - **UTF-8 `.txt` File Loaders & Emoji Support**: Added **Load `.txt`** buttons on all rule fields (**Main Context Trigger**, **Custom Wordlist / Characters**, **Custom Pairing Words / Character Pairs**, and **Whitelist / Exceptions**) with full UTF-8 emoji support and smart per-term Unicode word boundaries so emojis/symbols still match even when adjacent to letters under **Whole Word Only**.
    - **Custom Header Title & Font Family**: Customize the header title and choose between **Inter**, **Space Grotesk**, **Serif**, **Mono**, or **Custom / App Font** (with direct `.ttf`/`.otf`/`.woff`/`.woff2` upload, change, and remove controls).

- **8 Mark Styles for All 5 Contextual Presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`, `Custom Context`)** *(New Feature)*:
  - Added **Mark Style** selector in `specialPresets/contextSansCore.tsx`:
    - **None** (hide marks while keeping word replacements), **Underline** (default wave squiggle / COLR palm-tree or underline), **Highlight** (semi-transparent marker highlight rendered cleanly behind text), **Censor** (solid redaction block), **Strike** (center strikethrough), **Cross** (`X` cross-out with stroke-by-stroke Draw-In animation), **Emoji** (customizable emoji list + quick presets), and **Image** (upload custom PNG/JPG/WebP/SVG with automatic fit/tiling and `preloadAssets` support for offline video exports).
  - When **Emoji** or **Image / SVG** is selected, the underlying flagged text is cleanly hidden across both JS-rewrite presets (`Sopan Sans`, `Kasar Sans`, `Custom Context`) and COLR layer-extraction presets (`Slop Sans`, `Sawit Sans`, using even-odd clipping so transparent/shared/app backgrounds remain intact).
  - Added **Highlight Yellow (`#facc15`)**, **White (`#ffffff`)**, and **Ink Black (`#12101a`)** swatches to **Mark Color**, plus automatic dark/light contrast protection (`resolveReadableHighlight`) so status pills, original-line highlights, typewriter caret, and progress hairline remain readable when dark colors are used on Dark Ink or white is used on Light Paper.

## Bug Fixes & UI Improvements
- **Fixed Size Original Text Word-Wrapping (`specialPresets/contextSansCore.tsx`)**: Fixed `drawOriginalSubline()` in **Fixed Size** mode so long original lines wrap cleanly by words instead of shrinking font size, while accounting for wrapped height (`measureOriginalSublineBlockHeight`) in vertical stage centering and keeping highlights/strikethrough aligned during Typewriter animation.
- **Media Replace Button Icons (`components/RenderSettings.tsx`)**: Replaced the gear (`<Settings />`) icon on the 4 loaded-media replace buttons (**Custom Background Image**, **Custom Background Video**, **Channel Info / Watermark Image**, and **Floating Notes Media**) with the `<RefreshCw />` replace icon and descriptive `title`/`aria-label` tooltips.
- **Version Sync**: Updated app version strings to **`2.4.6`** across `package.json`, `App.tsx`, `components/RenderSettings.tsx` JSON export metadata (`appVersion`), `README.md`, and `RELEASENOTES.md`.

# 2.4.5-fix

## Bug Fixes
- **Contextual Presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`) Multi-Line Wrap & Aspect-Ratio Consistency (`specialPresets/contextSansCore.tsx`)**:
  - **Unwrapped Single-Line OpenType Shaping + Row Slicing**: Fixed missing underlines/palm trees in `Slop Sans` and `Sawit Sans` when narrow aspect ratios (`9:16`, `4:5`, `1:1`, `1:2`) wrap a single lyric line into 2+ visual rows. Each lyric line is now shaped as one unbroken horizontal line (up to `8192px`, never clipped to `contentW`) so OpenType `calt` preserves full cross-line phrase & trigger context, then accurately sliced onto each wrapped visual row while retaining `squiggleSpans` highlights on the original sub-line.
  - **100% Resolution-Independent Layout Parity (Web Preview vs Fullscreen vs Image Capture / Video Export)**: Replaced hardcoded pixel clamps in `fitHeroLayout()` and editorial chrome (`headerFs`, `origFs`, `gapBetween`, `pillFs`, `neighborFs`, empty state) with `refSize = Math.min(W, H)`-proportional sizing, and aligned `wrappedRows` measurement with `heroLayout.fontSize` and `wrappedRows.length` vertical centering (`Sopan Sans` / `Kasar Sans` + multi-row slice caret). Normal Web Preview, Fullscreen, 720p, and 1080p Image Capture / Video Export now produce identical line counts, word-wrap breakpoints, highlights, and word replacements.
  - **Cross-Line Sentence Context Bridging (`buildAdjacentSentenceContext`)**: Automatically bridges contiguous `<p>` / LRC lines belonging to the same split sentence (when the preceding line does not end with `.`/`!`/`?`, gap `≤ 1.2s`, up to 280 chars) so phrases split across subtitle lines (e.g., `"unlocking your full"` + `"potential"`) still trigger contextual OpenType alternates (`Slop Sans`, `Sawit Sans`) and JS rewrites (`Sopan Sans`, `Kasar Sans`) while displaying only the active line.
  - **`Auto-Fit` / `Fixed Size` Typography Mode (`fixedFontSize`)**: Added an **`Auto-Fit` | `Fixed Size`** toggle inside **Render Settings → Typography Size** for all 4 contextual presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`), allowing users to switch between dynamic width-fitting text and a constant font size across all lines (controlled by **Main Line Size** `0.6×–1.6×`, persisted in JSON Import/Export).
  - **`Slop Sans` Cross-Line Bridging Monotonicity Guard**: Prevented `buildAdjacentSentenceContext()` from merging lines that start a capitalized sentence or repeat the previous line's opening word (e.g., `"let that sink in"` followed by `"let that sink into the sand."`), and added a monotonicity fallback in `useLayerExtraction` so cross-line bridging never cancels a highlight that a line already triggers on its own.
  - **`Fade` & `Slide` Transition Fixes**: Fixed invisible `0%` opacity when clicking/seeking directly onto a line start (`elapsed <= 0.001`), eliminated post-line pop-back flashes when `activeIdx === -1` using a smooth `0.24s` exit tail, scaled `inDur`/`outDur` proportionally for short lines, and added smooth upward exit slides scaled to `refSize * 0.028`.
  - **Custom Original Label (`originalLabel: 'custom'` & `customOriginalLabel`)**: Added a **`Custom`** option with a manual text input (up to 48 characters, e.g. `Teks asli:`) alongside `You typed:`, `Original:`, and `No label` in **Render Settings → Original Text Display** (persisted in JSON Import/Export).

# 2.4.5

## What's New
- **4 New Contextual OpenType (`calt` / `COLR`) Special Visual Presets (15 Total)** *(New Feature)*:
  - Introduced a shared modular engine (`specialPresets/contextSansCore.tsx`) and 4 locally bundled contextual OpenType WOFF2 fonts (`public/fonts/`), bringing the collection from **11** to **15 Special Visual Presets ✨** with full parity across Live Preview, MediaRecorder, WebCodecs, FFmpeg WASM, Single-Frame PNG Capture, and JSON Import/Export:
    - **Slop Sans ✨ (`special_slop_sans`)**: Bundles `SlopSans.woff2` (`context-dot-dev/slopsans`) to underline English AI cliché phrases using live OpenType `calt` rules with dual-pass `COLR` squiggle extraction for custom underline colors.
    - **Sopan Sans ✨ (`special_sopan_sans`)**: Bundles `SopanSans.woff2` + `soften.js` (`clarsbyte/sopan-sans`) inspired by `sopansans.clarissabuilds.com`, softening Indonesian & English curse words with wavy underlines, original word highlighting (`You typed:`), and optional strikethrough.
    - **Sawit Sans ✨ (`special_sawit_sans`)**: Bundles `SawitSans.woff2` v2.0.1 (`nairkivm/sawit-sans`, ~30 KB) to underline Indonesian government-criticism phrases with repeating palm-tree rows (`calt` + `COLR`), custom color re-tinting, and clean `Inter` foreground rendering (with descenders crisp above the palm trees).
    - **Kasar Sans ✨ (`special_kasar_sans`)**: Bundles `KasarSans.woff2` + `kasar.js` (reverse of Sopan Sans) to turn polite Indonesian & English text into context-aware curses and regional puns, adding 5 modes: **Balanced**, **Stealth (`ss01`, no underline)**, **Chaos (`ss02`)**, **Puns Only (`ss03`)**, and **Flame (`ss04`, orange-to-red gradient wave underline)** — plus optional strikethrough on original words.
  - **Editorial Controls in `RenderSettings.tsx`**:
    - Theme switcher: **Light Paper** (`#fcf5e6`), **Dark Ink** (`#111014`), or **Shared** (app special theme/background).
    - **Underline Color** picker + 7 quick swatches + reset to font default.
    - **Animation / Transition**: `None`, `Fade`, `Slide`, or `Typewriter` (synced to word timestamps when available, with **Typewriter Speed** slider and **Blinking Cursor** toggle).
    - **Underline Effect**: `Instant`, `Draw-In` (left-to-right wipe), or `Subtle Pulse`.
    - **Typography Size**: independent **Main Line Size** (`0.6×–1.6×`) and **Original Text Size** (`0.6×–1.6×`) sliders.
    - **Original Text Display**: **Show Original Text**, **Show Original in Main Line** (raw `Inter` without contextual substitutions), **Original Label** (`You typed:`, `Original:`, or `No label`), **Highlight Changed Words**, and **Only Show When Changed**, plus layout toggles (**Top Header Bar**, **Bottom Status Pills**, **Progress Hairline**, **Neighbor Lyric Lines**).

- **Canvas 2D OpenType `calt` / `ccmp` Accuracy & Rendering Fixes** *(Bug Fix)*:
  - Fixed **`Slop Sans`** and **`Sawit Sans`** OpenType `calt` shaping in Chromium Canvas 2D by attaching hidden scratch canvases to the DOM with `font-feature-settings: "calt" 1` and `font-variant-ligatures: contextual` (`contextSansCore.tsx`), plus the same CSS safeguard on `SpecialPresetPreview.tsx`.
  - Fixed **`Sopan Sans`** context loss in Chromium Canvas 2D (where `ccmp` word-caching evaluated words in isolation) by rendering full-line `Sopan.find()` results via `Inter` outlines and vector sine-wave squiggles matching `build_font.py` geometry.
  - Fixed **`Sawit Sans`** overlapping uppercase `A` artifacts observed in `SawitSans` v2.0.0/v2.0.1 on Windows/Chromium by extracting only the authentic `COLR` palm-tree layer and rendering foreground text cleanly in `Inter` (`usePlainTextWithColrSquiggle: true`, `drawSquiggleUnderText: true`).

- **Clean Empty & Unsynced Lyrics State for Contextual Presets** *(Bug Fix / UX)*:
  - Removed all sample/example text and track-title hero fallbacks across `Slop Sans`, `Sopan Sans`, `Sawit Sans`, and `Kasar Sans`. When lyrics, subtitles, or transcripts are missing (`No lyrics loaded`) or unsynced (`Lyrics are not synced` across multi-line untimed lyrics), a minimal centered prompt guides the user to add or sync them.

- **Punctuation-Aware Wrapping & Multi-Sentence Splitting** *(Enhancement)*:
  - Upgraded `contextSansCore.tsx` (`wrapLinesWithRanges`, `fitHeroLayout`, and `splitBySentenceWithRanges`) so long conversation, transcription, and subtitle lines containing `.`, `!`, `?`, `;`, or `,` wrap cleanly after punctuation instead of breaking phrases mid-clause (ignoring numeric decimals like `2.5` or `1,000`).
  - Automatically splits multi-sentence long lines into 2–4 larger, readable lines while keeping `Sopan Sans` / `Kasar Sans` full-line context intact before wrapping and keeping `Sawit Sans` comma clauses together (`keepCommaTogether: true`) so `.gov` triggers stay paired with their target phrases.

- **Reverse Visual Preset Shortcut (`Shift + J`)** *(New Feature)*:
  - Updated `case 'j'` in `App.tsx` so **`Shift + J`** cycles to the **previous** visual preset (reverse order with wrap-around, matching all config sync / `recommendedFps` / toast behavior of **`J`**).
  - Updated the in-app **Keyboard Shortcuts** modal to show **`Cycle Visual Preset (Next / Prev)` — `J / Shift+J`**.

# 2.4.4

## What's New
- **`audio.cpp` Local API Transcription & Forced Alignment Integration** *(New Feature)*:
  - Added full **`audio.cpp`** (`audiocpp_server`, default `http://127.0.0.1:8080`) support as a 5th transcription provider across `services/localTranscribeService.ts`, `services/transcriptionConfig.ts`, `components/TranscriptionSettingsModal.tsx`, `components/PlaylistEditor.tsx`, `utils/parsers.ts`, `App.tsx`, and `components/RenderSettings.tsx`:
    - **Live Server Model Discovery (`GET /v1/models`)**: Automatically probes running `audiocpp_server` models (`id`, `task`, `family`, `device`, and `loaded` status), filters **Transcribe** vs **Forced Align** models by task, and provides CORS / `audiocpp_server.exe --config server.json` setup guidance.
    - **Transcribe & Forced Alignment Endpoints**: Uses `POST /v1/audio/transcriptions/details` (with `options={"return_timestamps":true}` to preserve words, segments, and `speaker_turns`, automatically falling back to `/v1/audio/transcriptions` if `/details` is unavailable) and `POST /v1/audio/alignments` (requires explicit language, keeps reference line breaks, and supports **batched `≤ 90s` alignment** of timed player lines to avoid Qwen3's `~110s` `max_source_positions` limit).
    - **Auto Mono WAV Conversion & Configurable Chunking**: Automatically converts non-WAV audio and files `>24 MB` to 16-bit mono WAV in the browser, with selectable `maxChunkSec` options (`Auto (only >24 MB)`, `25s`, `30s`, `60s`, `90s (Qwen3 safe)`, `120s`, `300s`).
    - **Rich Controls & In-Memory Auth**: Supports 37 languages + auto-detect, optional `prompt`, custom Advanced options JSON, `Keep audio.cpp segments`, and optional `Authorization: Bearer` API key (kept strictly in memory only; never saved to `localStorage`, with legacy purge).
    - **Raw JSON Import Parity**: Updated `detectAndNormalizeRawJson()`, `parseJSON()`, and `PlaylistEditor`'s `FileCode` importer to auto-detect `audio.cpp` payloads (`start_sample`/`end_sample`, `speaker_turns`, and `\n`-delimited segment breaks).
    - **Modal Layout Fix**: Fixed the `audio.cpp` tab info note wrapping bug in `components/TranscriptionSettingsModal.tsx` where inline `<code>` tags inside a `flex` `<p>` split into separate columns.

- **Expanded Offline Bundled Fonts (`58` → `71` Families, `739` WOFF2 Subsets)** *(Enhancement)*:
  - Added **13 new locally bundled Google Font families** (`92` `.woff2` files total):
    - **10 Special Preset fonts** (`46` files, `~924.2 KB`): **Instrument Serif**, **Syne**, **Big Shoulders Display**, **Unbounded**, **Bagel Fat One**, **Fredoka**, **DM Mono**, **DM Sans**, **Fraunces**, and **IBM Plex Mono** (plus upgraded **`Inter`** normal variable subsets from `400 700` to **`200 900`**).
    - **3 OS-font-equivalent Google Fonts** (`46` files, `~1.05 MB`): **Tinos** (*Times New Roman* metric clone), **Gelasio** (*Georgia* metric clone), and **Courier Prime** (crisp classic *Courier* monospace) — placed first in `classic`, `monospace`, and Special Preset **Serif Editorial** stacks for identical cross-platform offline rendering.
  - Added all 13 new families to **`fontGroups`** (`utils/fonts.ts`) so they appear directly in the main `FontSelector` dropdown (71 total built-in offline families, verified 1:1 with `fonts.css`), bumped Workbox `local-bundled-fonts-v1` `maxEntries` to `850` (`vite.config.ts`), and added `SYSTEM_OS_FONT_FAMILIES` / `isSystemOrGenericFontName()` so built-in Windows/macOS/Linux OS fonts (e.g., `Times New Roman`, `Consolas`, `Cambria`, `Segoe UI`, emoji fonts) never trigger Google Fonts CDN requests or console errors.
  - Updated `ensure*Fonts()` in all 7 Special Visual Presets (`kineticStagePreset`, `kinetikPreset`, `lyricPosterPreset`, `mochiLyricsPreset`, `vectorStagePreset`, `verseMotionPreset`, `versoPreset`) to be **offline-first** — loading and verifying local `/fonts/fonts.css` faces first with zero external CDN requests when intact, while retaining automatic Google Fonts CDN fallback if any local file is missing while online.

- **`speech.cpp` Local API Transcription Integration** *(New Feature)*:
  - Added full **`speech.cpp`** (`speech serve`, default `http://127.0.0.1:8080`) support as a 4th transcription provider across `services/localTranscribeService.ts`, `services/transcriptionConfig.ts`, `components/TranscriptionSettingsModal.tsx`, `components/PlaylistEditor.tsx`, and `utils/parsers.ts`:
    - **Live Server Capability Probing (`GET /v1/models`)**: Automatically inspects loaded recognition models (`id`, architecture, weight quantization, device, target sample rate), Voice Activity Detection (`silero-vad`), speaker diarization, and speech enhancement capabilities — complete with a one-click copyable `speech serve --cors-origin ...` CLI helper and HTTPS → local HTTP guidance.
    - **Automatic Mono WAV Conversion & Smart Chunking (`prepareSpeechCppWavPieces`)**: Uses Web Audio / `OfflineAudioContext` to convert & resample media up to `250 MB` into 16-bit mono PCM WAV at the model's native sample rate (default `16 kHz`), automatically splitting long tracks under `speech.cpp`'s multipart limit (`24 MB` chunks) and stitching word/segment timestamps seamlessly.
    - **Rich ASR Controls**: Supports 37 languages + auto-detect, **VAD Chunking** (`Auto (use VAD if loaded)`, `server_vad` default, custom `server_vad` with `threshold` / `prefix_padding_ms` / `silence_duration_ms`, and `Off`), `transcript_mode` (`verbatim`, `clean`, `intended`), `decoding` (`beam`, `greedy`), `wordTimestamps` (`verbose_json` with automatic fallback for untimed models), speaker `diarize` (`diarized_json`), `noiseReduction` (`near_field`, `far_field`), custom `prompt` & `keywords[]`, `keepSegments`, and optional `Authorization: Bearer` API key.
    - **Raw JSON Import Parity**: Updated `detectAndNormalizeRawJson()`, `parseJSON()`, and `PlaylistEditor`'s `FileCode` importer to auto-detect `speech.cpp` responses (including `tokens[]`, `segments[]`, and `words[]`).

- **8 New Special Visual Presets (11 Total) & Deterministic Seed Controls** *(New Feature)*:
  - Expanded `specialPresets/` with **8 procedural 60 FPS-ready Canvas 2D visualizers** — bringing the collection to **11 Special Visual Presets ✨** with full parity across Live Preview, MediaRecorder, WebCodecs, FFmpeg WASM, Single-Frame PNG Capture, and JSON Import/Export:
    - **Kinetik ✨ (`special_kinetik`)**: Swiss editorial kinetic typography visualizer with 10 motion families (`mask`, `spring`, `drift`, `slot`, `cascade`, etc.), 4 layouts (`asymmetric`, `stack`, `horizon`, `diagonal`), ghost trails, registration crosshairs, and film grain.
    - **Verse Motion ✨ (`special_verse_motion`)**: Centered atmospheric lyric studio with ambient radial glows, 8 word animations (`rise`, `pop`, `blur`, `slide`, `spin`, `float`, `stretch`, `glitch`), grid backdrop, context lines, word counter, and gradient waveform bars.
    - **Tetris Text ✨ (`special_tetris_text`)**: Classic arcade Tetris playfield built from falling lyric words instead of blocks, featuring 4 clear modes (`tetris`, `pair`, `each`, `pile`), stepped/smooth gravity, `arcade`/`hollow`/`echo` glyphs, retro palettes (`NES`, `Game Boy`, `Synth`, `CRT Green`), ghost drop previews, CRT scanlines, and impact cabinet shake.
    - **Verso ✨ (`special_verso`)**: Asymmetric editorial line compositions (`poster`, `split`, `cascade`, `architectural`) with 8 word treatments, 7 kinetic entrances, `x-bg` vocal support, and 4 matte audio visualizers (`Horizon Threads`, `Radial Compass`, `Tonal Curtain`, `Silent Pulse`).
    - **Lyric Poster ✨ (`special_lyric_poster`)**: Bold typographic poster visualizer turning each lyric line into a stacked editorial print with 5 color palettes (`Cobalt`, `Plum`, `Paper`, `Pine`, `Tomato`), 6 motions (`rise`, `slam`, `wipe`, `flip`, `focus`, `slide`), outline strokes, and bass pulse.
    - **Mochi Lyrics ✨ (`special_mochi_lyrics`)**: Playful pastel/dark stage featuring a blinking mochi mascot with word-synced parabolic hops & landing squash, 8 mixed candy word styles, and a rainbow pastel pill bar visualizer.
    - **Kinetic Stage ✨ (`special_kinetic_stage`)**: Minimalist dark/paper editorial stage with 8 word styles, 6 animations, vignette & film grain, `x-bg` vocals, and 4 architectural canvas visualizers (`bars`, `grid`, `rings`, `wave`).
    - **Vector Stage ✨ (`special_vector_stage`)**: Procedural motion-design stage with 7 choreography engines (`slit`, `spring`, `ribbon`, `poster`, `elastic`, `orbital`, `glyphs`), damped spring physics (`stiffness` & `reactivity`), font mixer, and 4 architectural backdrops (`guides`, `contour`, `slices`, `echo`).
  - **Deterministic Seed Controls (`SpecialSeedControl` & `,` Hotkey)**: Added `#1–#99999` seed controls (**Sequential** `-1`/`+1`, **Random** roll, and **Manual** number input) to all 8 procedural presets, plus global shortcut **`,`** to randomize the active Special Preset's seed on the fly.
  - **Single-Line Overlap & Font Preloading**: Added `getSpecialLineDisplayBounds()` in `specialPresets/shared.ts` so main vocals cleanly preempt overlapping `x-bg` lines, and extended `preloadFontsForRender` (`Archivo Black`, `Playfair Display`, `Press Start 2P`, `VT323`) for crisp initial export frames.

- **Offline Auto Timestamp Prediction (Acoustic Forced Alignment)** *(New Feature)*:
  - Introduced `utils/lyricTimestampPredictor.ts` and a new **Auto Predict Timestamps** section in **Render Settings** (`components/RenderSettings.tsx`) to automatically align unsynced plain-text lyrics/subtitles (`.txt`, unsynced `.lrc`, embedded `USLT`) or upgrade line-only lyrics with word-level karaoke timing — 100% offline with zero external API calls:
    - **Acoustic DSP & Viterbi Alignment**: Extracts vocal formants (`220–3400 Hz`), harmonicity, syllabic amplitude modulation, spectral flux onsets, and high-passed stereo Mid/Side center vocal ratios via an in-place radix-2 FFT, auto-detects **Music** vs **Speech** profiles, and aligns phrases/words to vocal islands while respecting blank-line verse breaks and `[Verse]`/`[Chorus]`/`[Instrumental]` tags.
    - **Multilingual Phonetic & Syllable Weighting**: Added script-aware phonetic weighting (`detectMultilingualContext` & `estimateTokenPhoneticWeight`) supporting **Japanese** Hiragana/Katakana/Kanji (morae, yōon glides, small kana), **Chinese/CJK**, **Korean Hangul**, **Thai/Lao/Khmer/Myanmar** (with `Intl.Segmenter` segmentation for space-free SEA scripts), **Devanagari/Indic** (conjuncts & inherent-schwa deletion), **Arabic/Hebrew** (harakat, tatweel elongation, omitted short vowels), and **English vs non-English Latin** (silent trailing `-e` only in English-dominant contexts, intervocalic `y` glides, elongated singing vowels). Verified with unit tests in `utils/__tests__/lyricTimestampPredictor.multilingual.test.ts`.
    - **Granular Controls & Export Parity**: Configurable **Target Scope** (`Unsynced`, `+ Word Sync`, `Force All`), **Audio Profile** (`Auto`, `Music`, `Speech`), **Timing Granularity** (`Word (Karaoke)` / `Line Only`), **Vocal Sensitivity** (`10%–100%`), **Timing Offset Bias** (`-1.0s` to `+1.0s`), and **Respect Verse & Section Breaks** — with live confidence/vocal-span diagnostics, one-click **Apply** to track/playlist, **Re-Align** button, **.LRC** file download, and automatic batch prediction during single/playlist video exports (**MediaRecorder**, **WebCodecs**, **FFmpeg WASM**).
    - **Precision, Origin Tracking & Cache Hardening**: Uses a caller-scoped `AbortSignal` wrapper (`withCallerAbort`) over a true LRU acoustic feature cache so rapid slider/offset adjustments or concurrent exports never abort or re-decode shared audio features; stamps applied lyrics with their source audio key (`predictedForAudioKey`, via `stampPredictedLyricsOrigin()` / `getPredictedLyricsOriginKey()` / `stripLyricsToUnsyncedText()`) so switching tracks or clicking **Re-Align** cleanly re-predicts without stale timing carryover; aligns words on the unshifted acoustic timeline with sub-frame linear interpolation before applying `leadOffset`; re-aligns degenerate all-zero word arrays in `+ Word Sync` mode; trims trailing non-vocal silence (`trimTrailingNonVocal`) on lines without explicit `endTime`; and preserves stanza separator metadata (`part`).

- **Full Right-to-Left (RTL) & Bidirectional (BiDi) Script Support (`utils/rtl.ts`)** *(New Feature)*:
  - **Unicode BiDi & Cursive Shaping**: Introduced `utils/rtl.ts` supporting Arabic, Hebrew, Syriac, Thaana, N'Ko, Adlam, and mixed RTL/LTR text across the Web Player (`App.tsx`), `PlaylistEditor.tsx`, `VisualEditor.tsx`, `utils/canvasRenderer.ts`, and **all 11 Special Visual Presets** (`specialPresets/*.tsx`):
    - **UAX #9 Word Reordering (`reorderWordsVisually`)**: Keeps singing/timing order logical while rendering pure RTL and mixed RTL+LTR lines (e.g., Arabic + English phrases) in natural bidirectional visual order with accurate inter-word spacing (`hasSpaceBetweenVisualWords`).
    - **Arabic Shaping & Harakat Preservation**: Splits characters by extended grapheme cluster (`splitGraphemesSafe` via `Intl.Segmenter`), disables non-zero `letterSpacing` on Arabic script, sets `ctx.direction` safely on Canvas 2D / `OffscreenCanvas` (`setCanvasDirection`), mirrors karaoke wipe gradients and clip-reveals right-to-left, and adds `@keyframes typewriter-reveal-rtl` in `index.css`.
    - **UI & Multi-Column Direction**: Adds `dir="auto"` across `PlaylistEditor` titles/artists/mini-timeline pills and `VisualEditor` lyric markers, and mirrors column reading order right-to-left for predominantly RTL lyrics in multi-column static views.
    - **Automatic Bundled RTL Font Fallback**: `ensureRtlFontFallback()` and `preloadFontsForRender()` (`utils/fonts.ts`) automatically insert locally bundled **`Noto Sans Arabic`** and **`Open Sans`** before generic CSS font families so Latin-only display fonts render Arabic/Hebrew lyrics cleanly offline and online.

- **Aesthetic Score Analyzer, Tournament Randomizer & Pure Preset Modules** *(New Feature / Architecture)*:
  - **Live Aesthetic Score Engine (`utils/aestheticScore.ts`)**: Evaluates `RenderConfig` in real time (`0–100`, grades **`S` Masterpiece** to **`D` Clashing**) across **Contrast & Readability** (WCAG contrast ratio across background/gradient stops & highlight boxes), **Color Harmony** (hue clustering into Monochrome, Neutral + Accent, Analogous, Complementary, Split-Complementary, Triadic), **Typography & Hierarchy**, and **Layout & Motion Balance** (9-point grid collision across primary & secondary lyric zones + FX budget analysis).
  - **Renderer-Accurate Scoring & CSS Color Parser**: Mirrors `canvasRenderer.ts` highlight color resolution when custom highlight colors are off (`resolveRenderedHighlightColors` & `karaoke-smooth-white`), distinguishes translucent `background` tint from black-text `pill`/`box`/`rounded`/`fill` shapes, alpha-composites semi-transparent colors (`#RGBA`, `#RRGGBBAA`, `rgb(r g b / a)`, `hsl()`/`hsla()`, named colors) over background stops while preserving exact gradient stop order, applies bottom gradient-overlay dimming to Three.js backgrounds, and uses case-insensitive primary/fallback font archetype classification.
  - **Smart Randomizer Modes (`utils/randomConfig.ts` & `RenderSettings.tsx`)**: Upgraded **Random Settings** (`L` hotkey & sidebar) with 3 modes — **Smart ✨** (28-candidate harmonious tournament), **Balanced** (14-candidate creative mix), and **Chaos** (classic unrestricted random) — alongside an expandable **Analyze** diagnostic card and a **Boost Aesthetic Score** optimizer (evaluates 40 candidates to beat the current score).
  - **Decoupled Preset & Render Option Modules (`utils/presetDefinitions.ts` & `utils/renderConfigOptions.ts`)**: Extracted `PRESET_DEFINITIONS`, `SPECIAL_PRESET_CATALOG`, and pure render option groups/helpers (`deriveHighlightColors`, `applyFontSizeScaleChange`, `fullFontGroups`, etc.) out of React UI modules, eliminating circular imports between `utils/`, `specialPresets/`, and `components/RenderSettings.tsx` for clean standalone/worker imports.

- **Player `A–B` Segment Loop, GPU-Composited Seekbar & New Keyboard Shortcuts** *(New Feature / Performance)*:
  - **Player `A–B` Loop Mode**: Added inline **`A`**, **`B`**, and **Clear (`×`)** buttons beside the player seekbar (with emerald/amber marker ticks and active range highlight), added **`Loop A-B`** to the Repeat cycle (`Off` → `Loop One` → `Loop A-B` → `Play All` → `Loop Playlist`), and added a quick **`A-B`** sync button in Render Settings → **Render Time Range (`A - B`)** to copy the player's `A–B` points directly into video export trimming.
  - **High-Performance `PlayerSeekBar`**: Extracted a memoized, `requestAnimationFrame`-throttled seekbar component using GPU `scaleX` / `translate3d` transforms (eliminating per-pointer-move React state re-renders) with millisecond hover/touch timecode tooltips (`MM:SS.mmm` / `HH:MM:SS.mmm`).
  - **Expanded Keyboard Shortcuts**:
    - **`A` / `S`**: Set Point A / Point B at the current playback timestamp; **`.`**: Clear `A–B` points.
    - **`V`**: Stop & Reset playback (jumps to Point A when `Loop A-B` is active).
    - **`Ctrl/Cmd + ← / →`**: Fine Rewind / Forward by **1s**.
    - **`Ctrl/Cmd + ↑ / ↓`**: Seek directly to the **Previous / Next Lyric Line**.
    - **`,`**: Randomize layout seed for the active seeded Special Preset.
    - **`E`**: Capture single-frame `.png` image at the current seekbar timestamp.

- **API Key Security Hardening & Transcription Defaults** *(Security / Enhancement)*:
  - **In-Memory API Keys & Legacy Purge**: API keys for **Gemini**, **Cohere**, **`speech.cpp`**, and **`audio.cpp`** are now stored strictly in memory for the active session and never written to `localStorage`; added `purgeLegacyApiKeysFromStorage()` to automatically remove any legacy stored keys.
  - **Production Build Secret Guard (`vite.config.ts`)**: Restricted `.env` `GEMINI_API_KEY` injection strictly to local `vite serve` development so secret keys are never bundled into production builds, and switched `fetchGeminiModels()` from `?key=` query parameters to the `x-goog-api-key` header.
  - **Updated Defaults**: Prioritized **`gemini-flash-lite-latest`** as the default Gemini model and **`Cohere Transcribe 2`** as the default local-first transcription provider.

# 2.4.3

## What's New
- **Local API Transcription (`Cohere Transcribe 2` & `WhisperX Local`)** *(New Feature)*:
  - Added full client integration in `services/localTranscribeService.ts` modeled after `sample-code-lyricseditor`:
    - **Cohere Transcribe 2**: Supports `/v2/audio/transcriptions` (Transcribe), `/align` (Forced Alignment preserving manual line breaks), `POST /models/switch`, `/health` (with automatic `/api` suffix fallback), `/abort`, optional `X-API-Key`, 14 languages + auto-detect, `10ms`/`80ms` resolution, `verbatim`/`clean` transcript mode, `word_timestamps`, `punctuation`, and advanced generation parameters (`max_new_tokens`, `num_beams`, `temperature`, `repetition_penalty`).
    - **WhisperX Local**: Supports `v2` async job creation with live progress polling and `/abort`, `v1` sync OpenAI-compatible `verbose_json`, `/api/health`, `/api/models` (with cached model indicators), transcribe/translate tasks, 16 languages + auto-detect, device/precision/batch size controls, word-level alignment, auto fallback, and optional speaker diarization (Hugging Face token kept in memory only, never persisted to `localStorage`).
  - **Shared Line-Break Rules & Sync**: Persisted configuration (`services/transcriptionConfig.ts` & `useTranscriptionConfig`) shared in real time between the header popup and `PlaylistEditor`, including `Line Pause` (`0.2s–2.0s`), `Max Words / Line` (`2–40` with spinner controls), `Break at "."`, `Break at ","`, and `Keep WhisperX segments`.

- **Header Config & Transcription Popup (`Mic` Icon Button)** *(New Feature)*:
  - Added a dedicated **`Mic`** icon button in the header (`App.tsx`) opening `components/TranscriptionSettingsModal.tsx` with tabbed configuration for **Gemini AI**, **Cohere 2**, and **WhisperX**.
  - Moved Gemini transcription controls into the popup alongside local API settings, with live API status health pill, custom model ID override, **Refresh Models**, audio input override (drop/browse or **microphone recording** converted to mono PCM WAV), synced click-to-seek preview with word/line timestamps & filter search, isolated per-provider results, `Raw JSON` viewer/copy/import, `Ctrl+Enter` run shortcut, `Abort`, `Reset Defaults`, `Apply Lyrics to Player`, and `Load Audio + Lyrics`.
  - Global single-key shortcuts are safely ignored while the modal is open (`Esc` closes only the topmost popup).

- **Gemini Service Fixes & Live Model Discovery (`services/geminiService.ts`)** *(Bug Fix / Enhancement)*:
  - Replaced deprecated/older default models (`gemini-2.5-flash` / `gemini-3-flash-preview`) with **`gemini-flash-latest`**, updating preset options to `gemini-flash-latest`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`, and `gemini-2.5-flash (Legacy)`.
  - Fixed `thinkingConfig` compatibility: uses `thinkingLevel: ThinkingLevel.LOW` for Gemini 3+/4 models (instead of `thinkingBudget`, which caused `400` errors), removes hardcoded `thinkingBudget: 0` in `translateSegments()`, and adds automatic single-retry fallback without `thinkingConfig` if a model rejects the field.
  - Added `fetchGeminiModels()` to retrieve live `generateContent`-capable models directly from Google's API, `inferAudioMimeType()` for reliable `.m4a`/`.flac`/`.ogg`/`.opus` handling, improved user-facing error messages for deprecated/404/quota/API key failures, cleaned up `abort` event listeners, and fixed duplicate JSON repair suffixes in `tryRepairJson()`.

- **Playlist Editor Transcription Controls, Online/Offline Status & Multi-Format Import (`components/PlaylistEditor.tsx`)** *(Enhancement)*:
  - Kept the inline **API Key** form (for Gemini API Key or optional Cohere `X-API-Key`, hidden for WhisperX) and added synced **Provider**, **Model**, and **Mode** dropdowns (`Line`/`Word`, `Transcribe`/`Align`, `Transcribe`/`Translate`).
  - Added a live **Status (`Online` / `Offline` / `Checking...`)** button with colored indicator dot and auto-check on local provider switch.
  - Fixed toolbar layout overlap caused by an unclosed dropdown wrapper div so the **Status** button aligns cleanly beside the transcription controls.
  - Added a per-track **`FileCode` Import** popup (rendered via `createPortal`) supporting copy-paste, drag & drop, and file browsing for **both** raw transcription JSON (**Cohere 2**, **WhisperX v1/v2**, **Gemini**) and common lyrics/subtitle formats (**LRC**, **eLRC**, **SRT**, **WebVTT**, **TTML**, **Apple JSON**, **LyricsFile YAML**, **ASS/SSA**, **YouTube SRV1–3 / JSON3**, **SAMI**, **TXT**) with live format/line/word count detection and optional **Keep WhisperX segments** toggle.
  - Updated `utils/parsers.ts` (`parseJSON` & `parseLyricFileContent`) to auto-detect and parse raw transcription JSON from Cohere Transcribe 2, WhisperX, and Gemini across all file uploads and drag-and-drop flows (including `.json` and `.txt` files).

- **Multi-File Load Shortcut (`` ` `` / `~`)** *(New Feature)*:
  - Added keyboard shortcut `` ` `` or **`~`** in `App.tsx` to open a multi-select file picker for loading **audio/video + lyrics/subtitles together** via the shared `processIncomingFiles()` / `pairMediaAndLyricFiles()` pipeline (same smart matching logic as drag & drop).
  - Updated the in-app **Keyboard Shortcuts** modal under **File Loading**.

# 2.4.2

## What's New
- **Seekbar Hover & Touch Time Preview Tooltip** *(New Feature)*:
  - **Live Timestamp Tooltip**: Hovering the mouse over or touching/scrubbing the player seekbar now displays a floating timestamp badge (`MM:SS` or `H:MM:SS` for long tracks) directly above the pointer position, accompanied by a position indicator dot and ghost progress fill.
  - **Touch-Friendly Ergonomics**: Expands the vertical hit zone of the slim seekbar for easier mouse & finger targeting, automatically elevates the tooltip higher during touch scrubbing so fingers do not obscure the readout, and dismisses cleanly when the finger lifts or cursor leaves.

- **Single-Frame Canvas Image Capture (`Capture Image`)** *(New Feature)*:
  - **Instant Frame Snapshot**: Added a **Capture Image** camera button (`Camera` icon) next to the Export Video button in the player footer (`App.tsx`) to export a high-resolution `.png` still frame (`720p` or `1080p` across all 12 aspect ratios) at the exact current seekbar timestamp.
  - **Full Render Parity**: Automatically preloads and seeks active/crossfading timeline video & image slides, metadata cover/video backgrounds, Channel Info watermarks & inline `<svg>` logos, Floating Notes media, Special Visual Preset assets, offline audio spectrum/waveform analysis (`computeFrequencyDataAtTime` & `computeWindowBarsFromAudioBuffer`), and required font subsets before drawing via `drawCanvasFrame`.
  - **Descriptive File Naming**: Saves snapshots cleanly as `<Title>_[<Timecode>]_<AspectRatio>_<Resolution>.png`.

- **New Lyric Display Modes (`Current Word Only` & Expanded Static Layouts)** *(New Feature)*:
  - **Current Word Only (`word-only`)**:
    - Displays synchronized lyrics **one word at a time** (`expandLyricsToWordLines` in `utils/lyricVisibility.ts`) across both the live Web View and all Canvas/Video Export engines.
    - **Word & Line-Level Timing Support**: Uses exact word/syllable timestamps when available (eLRC, TTML, karaoke VTT, ASS `\k`, Apple JSON, LyricsFile, YouTube SRV3) — intelligently grouping hyphenated and unspaced multi-syllable words while keeping CJK characters distinct and bridging `≤ 0.35s` micro-gaps — and automatically interpolates character-weighted word timings for line-only formats (standard LRC, SRT, VTT).
    - **Smart Background Vocal (`x-bg`) Priority**: Prioritizes main lyric words cleanly without stacked sub-lines; automatically hides any `x-bg` phrase that overlaps active main vocals while displaying non-overlapping call-and-response `x-bg` phrases word-by-word in parentheses `(word)`.
  - **Static Full Text (2 Columns) (`static-all-2col`)**:
    - Splits full-text static lyrics into balanced **Left & Right** columns (`splitStaticLyricsIntoTwoColumns`), automatically preferring natural blank-line verse breaks or `[Song Part]` boundaries near the visual midpoint and auto-fitting font size in both Web View and Canvas/Video Export.
  - **Compact Dot Mode (`static-compact-dot`)**:
    - Added **Compact ( `.` line, `.` verse + newline )** to join lines within each verse with periods (`. `) while separating verses onto new lines (preserving `[Song Part]` section headers).
  - **Hotkey Toast Label**: Pressing **`G`** to cycle Lyric Display Modes now displays the full human-readable mode label.

- **Self-Hosted Offline Font Bundle (58 WOFF2 Families) & Render Font Preloader** *(New Feature / Performance)*:
  - **100% Local Built-in Fonts (`public/fonts/` & `public/fonts/fonts.css`)**: Self-hosted all **58 built-in Google Font families** (including `Noto Sans SC / JP / KR / Arabic / Devanagari` multilingual subsets) as local `.woff2` assets — eliminating startup external Google Fonts CDN requests and ensuring 100% offline typography availability.
  - **Offline-Aware `GoogleFontLoader` & Automatic CDN Error Fallback**: Resolves all 58 bundled families directly from local `.woff2` files with zero external network requests when intact, while monitoring `document.fonts` (`loadingerror` & per-slice `FontFace` verification) to automatically purge broken local `@font-face` rules and fall back to **Google Fonts CDN** (`fonts.googleapis.com/css2`) if any local `.woff2` file or folder is missing/deleted (including automatic retry upon network reconnection).
  - **Unicode-Aware Render Font Preloader (`preloadFontsForRender`)**: Scans active track/playlist lyrics (including Song Parts, words, and `x-bg` vocals), metadata, overlay text, and effect/preset fonts to preload exact `@font-face` WOFF2 unicode-range subsets prior to Special Preset Preview, Image Capture, WebCodecs, and FFmpeg WASM rendering — preventing missing glyphs or fallback font flashes on initial exported frames.
  - **Optimized PWA Font Caching (`vite.config.ts`)**: Precaches core local `.woff2` fonts in the Service Worker while caching 350+ CJK unicode-range slices on demand via a dedicated 1-year `CacheFirst` runtime cache (`local-bundled-fonts-v1`).

- **Render Settings JSON Import / Export / Reset Enhancements** *(Enhancement)*:
  - Updated JSON **Export & Import** (`components/RenderSettings.tsx`) to validate all new `lyricDisplayMode` values (`word-only`, `static-all-2col`, `static-compact-dot`), recognize all 58 locally bundled WOFF2 fonts as built-in offline fonts, include `floatingNotesFontFamily` font notes, auto-activate remote Google Fonts and preload render font subsets on import, strip unused `floatingNotesMedia` data when inactive on export, and normalize/validate all Three.js, Floating Notes, and Output Settings parameters.
  - Updated **Reset to Defaults** to also clear Floating Notes media file inputs and in-session loaded remote Google Font state.

# 2.4.1
- Bug fixes.

# 2.4.0

## What's New
- **Special Visual Presets (`specialPresets/`)** *(New Feature)*:
  - **Modular Preset Architecture**: Introduced a dedicated `specialPresets/` engine with custom Canvas 2D layouts, offline & live audio waveform/bar analysis (`audioAnalysis.ts`), asset preloading, dynamic preset-specific settings panels in `RenderSettings.tsx`, and full parity across **Live Web Preview** (`SpecialPresetPreview`), **MediaRecorder**, **WebCodecs**, and **FFmpeg WASM** exports.
  - **Classic Card ✨ (`special_classic_card`)**: Designer music card layout featuring **Boxed Card** or **Full Width / Height** cover art, audio specification readout (format, sample rate, channels), reactive + static peak waveform progress bar, timestamp counter, and optional compact synchronized lyrics with word-level sweep highlighting.
  - **Full Lyrics ✨ (`special_full_lyrics`)**: Full-bleed editorial lyric layout with smooth focal scrolling, word-level karaoke sweep, optional edge depth blur, Song Part section badges (`Verse`, `Chorus`, etc.), compact **Top Track HUD**, and a reactive **Bottom Mini Waveform** strip.
  - **Bubble Game ✨ (`special_bubble_game`)**: Rhythm-game inspired gliding lyric bubbles (auto-recommends `60 FPS` with a `1.8x` export bitrate multiplier) supporting **Words** or **Lines** bubble modes, 4 movement directions (`Right → Left`, `Left → Right`, `Top → Bottom`, `Bottom → Top`), customizable **Emoji** lists or multiple **Custom PNG / SVG** icon uploads (with automatic SVG viewBox normalization & image caching), speech pills, pop sparkles, and a **Game Score & Progress HUD**.
  - **Shared Special Controls**: Includes 6 curated color themes (**Amber Glow**, **Midnight Blue**, **Mono Noir**, **Sunset Punch**, **Neon Pulse**, and **Custom** Accent/Background hex pickers), **Backdrop Mode** (**Theme + Blur** `0%–100%` or **App Background** to layer Timeline / Custom Image / Video / Three.js 3D scenes behind the preset), **Use Video as Cover** toggle, dedicated font presets (**Space Grotesk**, **Inter**, **JetBrains Mono**, **Serif Editorial**, or **App / Custom Font**), and full JSON Settings Import/Export support.

- **Render Time Range (`A - B` Clip Trim Export)** *(New Feature)*:
  - **Partial Track Rendering**: Added a **Render Time Range (A - B)** toggle in Output Settings (`RenderSettings.tsx` & `utils/timeRange.ts`) to export a specific `[Point A, Point B]` segment in **Current Song** mode without trimming external files first.
  - **Interactive Timeline & Precision Controls**: Features a draggable **A** (Start) and **B** (End) range bar with a live playhead indicator, **Set A** / **Set B** buttons to capture the current playback position, click-to-seek on **A** / **B** badges, keyboard arrow stepping (`0.1s`, `Shift` `1s`, `Alt` `0.01s`), and a **Full** duration reset button.
  - **Flexible Millisecond Timecodes**: Automatically formats timecodes as `MM:SS.mmm` (`< 1 hour`) or `HH:MM:SS.mmm` (`≥ 1 hour`) and parses flexible manual inputs (`HH:MM:SS.mmm`, `MM:SS.mmm`, `SS.mmm`).
  - **Cross-Engine Support**: Supported across **Realtime MediaRecorder**, **WebCodecs**, and **FFmpeg WASM** (with sample-accurate `sliceAudioBuffer` audio trimming and automatic `_[A_B]` filename suffixes).

- **Song Part Tags, Background Vocals (`x-bg`), & Multi-Line Active Lyrics** *(New Feature)*:
  - **Song Part Headers (`showSongPart`)**: Automatically parses song structure markers (`[Verse 1]`, `[Chorus]`, `[Bridge]`, `Verse 1:`, `[song-part: ...]`, TTML `itunes:songPart`, Apple JSON `structure`, LyricsFile `part`) and displays stylized section labels above lyrics in Web View and Video Export, controlled via **Song Part Tag** (`Show` / `Hide`) in Render Settings.
  - **Background Vocals (`x-bg` / `bgVocalMode`)**: Full support for standalone and attached background vocal lines and word-level karaoke (`[bg: ...]`, `[x-bg: ...]`, TTML `ttm:role="x-bg"`, Apple JSON `backgroundText`, LyricsFile `x-bg`, ASS background styles) with non-overlapping slot packing (`packBgSubLineSlots`) and three display modes in Render Settings:
    - **Auto Show/Hide**: Smoothly fades background vocals in (`0.25s`) and out (`0.30s`) around their active window while keeping the parent main lyric line continuously anchored (`getCompositeLineBounds`) without blinking or layout jumps.
    - **Always Show**: Keeps background vocals persistently visible alongside main lyrics.
    - **Always Hide**: Hides all standalone and attached `x-bg` vocals.
  - **Overlapping Multi-Line Active Highlighting**: Upgraded active-line resolution (`findActiveLyricIndices`) across the Web Player, Playlist mini lyric-timeline, and Canvas/Video exporters so overlapping duet or multi-vocal lines highlight simultaneously.

- **Expanded Lyric & Subtitle Format Support (`utils/parsers.ts`)** *(New Feature)*:
  - **New Formats & Auto-Detection**: Expanded `parseLyricFileContent` and file pairing (`27` supported lyric/subtitle extensions) with content-first detection and full word-level timing where available:
    - **Apple Music JSON** (`.applejson`, `.json` — syllable/word timestamps, `structure` song parts, `backgroundText` vocals, vocal `agent`, and embedded TTML/eLRC fallback).
    - **LyricsFile YAML** (`.lyricsfile`, `.yaml`, `.yml` — line/word millisecond cues, `part` tags, and `x-bg` vocals).
    - **YouTube TimedText & Captions** (`.srv1`, `.srv2`, `.srv3` with word-level `<s t="...">` offsets, and `.json3`).
    - **SAMI** (`.smi`, `.sami`), **Audacity Labels** (`.audacity`, `.labels`), **LRCX** (`.lrcx`), **DFXP** (`.dfxp`), and **SubViewer** (`.sbv`).
  - **Enhanced Existing Parsers**: Added **ASS/SSA** `\k` / `\kf` / `\ko` karaoke syllable timing, **TTML** `ttm:role="x-bg"` & `itunes:songPart` extraction, compound extension stripping (`.applejson.json`, `.lyricsfile.yaml`) in `pairMediaAndLyricFiles`, and improved CJK spacing & HTML entity decoding.

- **Universal Binary Embedded Cover Art & Metadata Extractor** *(New Feature / Enhancement)*:
  - **Magic-Byte Container Parsing (`utils/embeddedCover.ts` & `utils/embeddedLyrics.ts`)**: Introduced a zero-dependency binary cover art and metadata/lyrics extractor supporting **25+ audio & video formats** without relying solely on file extensions or `jsmediatags`:
    - **MP3 & ID3v2.2 / v2.3 / v2.4**: Extracts `APIC` / `PIC` front covers and `USLT` / `SYLT` lyrics with unsynchronization and non-compliant v2.4 frame-size recovery (including leading-ID3 FLAC/WAV files).
    - **FLAC & Ogg FLAC**: Reads block type 6 `PICTURE` and `VORBIS_COMMENT` metadata/lyrics.
    - **OGG Vorbis / Opus / Speex**: Streams OGG pages up to 64 MB to extract `METADATA_BLOCK_PICTURE`, `COVERART`, and Vorbis Comments without truncating lyrics after large embedded artwork.
    - **MP4 / M4A / M4B / ALAC**: Extracts `covr` artwork and `©nam` / `©art` / `©alb` / `©lyr` atoms.
    - **WAV / RF64 / BW64 & AIFF / AIFC**: Walks RIFF/FORM chunks across large lossless files (skipping PCM `data` chunks without loading audio into memory) to read `id3 `, `LIST INFO`, `NAME`, and `AUTH` tags.
    - **WMA / ASF, DSD (`.dsf` / `.dff`), & APEv2 (`.wv`, `.ape`, `.mpc`, `.tta`)**: Extracts `WM/Picture`, `WM/Lyrics`, DSD ID3 chunks, and binary APEv2 `Cover Art (Front)` + lyrics tags.

- **Typography & Build Improvements** *(Enhancement)*:
  - **Space Grotesk Font**: Added **Space Grotesk** to the built-in Modern & Clean Google Fonts library (`utils/fonts.ts`).
  - **Tailwind Scanning**: Updated `tailwind.config.js` content paths to include `./contexts/**/*` and `./specialPresets/**/*`.

# 2.3.19

## What's New
- **Typography & Lyric Layout Controls** *(New Feature)*:
  - **Prev / Next Font Size**: Added a dedicated **Prev / Next Font Size** slider (`10%` – `300%`) in **Typography & Style** (`RenderSettings.tsx`) to independently control the font size of previous and next (non-active) lyric lines without affecting the active lyric line.
  - **Auto Sync Toggle (`Auto`, default Off)**: Added an **Auto** checkbox next to **Prev / Next Font Size**. When disabled (default), changing **Current Font Size** leaves **Prev / Next Font Size** untouched. When enabled, **Prev / Next Font Size** automatically scales proportionally whenever **Current Font Size** is adjusted via the Render Settings slider, footer font-size buttons, `+` / `-` hotkeys, preset switching, or the randomizer.
  - **Vertical Lyric Line Spacing**: Added a **Line Spacing (Prev / Curr / Next)** slider (`0.0x` – `5.0x`) to fine-tune the vertical gap between previous, current, and next lyric lines.
  - **New Keyboard Shortcuts (`4`/`5` & `6`/`7`)**: Added quick hotkeys **`4` / `5`** to decrease/increase **Line Spacing** (`0.1x` steps) and **`6` / `7`** to decrease/increase **Prev / Next Font Size** (`10%` steps), and updated the in-app **Keyboard Shortcuts** popup modal.
  - **Web & Video Export Parity**: Applied consistently across both the live **Web View** (`App.tsx` / `index.css` with automatic active-line scroll recentering) and all **Video Export** engines (`canvasRenderer.ts` for MediaRecorder, WebCodecs, and FFmpeg), including Default preset inactive line scaling.
  - **Settings Export / Import / Reset / Randomizer**: Updated JSON **Export & Import**, **Reset to Default**, and **Randomize** (`RenderSettings.tsx` & `randomConfig.ts`) to persist, validate, and restore `secondaryFontSizeScale`, `autoSecondaryFontSize`, `secondaryFontSizeRatio`, and `lyricLineSpacing`.

- **Smart Drag-and-Drop Pairing & Expanded Lyric/Subtitle Formats** *(Enhancement / Bug Fix)*:
  - **Multi-Stage File Pairing (`pairMediaAndLyricFiles`)**: Fixed workspace and playlist drag-and-drop so dropping an audio/video file together with a lyric/subtitle/text file now pairs them even when their filenames differ, while strictly prioritizing matching filenames when dropping more than 2 files:
    1. **Exact Basename Match** (case-insensitive, including relative folder paths).
    2. **Prefix / Language-Tag Match** (e.g., `song.mp3` + `song.id.srt` or `song (official).mp4` + `song.lrc`, longest match first).
    3. **Positional Fallback Pairing** for remaining unpaired media and lyric files.
  - **Expanded Subtitle & Plain-Text Support**: Added universal parsing (`parseLyricFileContent`) for **`.txt`** (auto-detects synced LRC/SRT/VTT/SUB/ASS cues inside `.txt` or falls back to paragraph-preserving plain text), **`.sub`** (*SubViewer* and *MicroDVD*), **`.ass` / `.ssa`**, **`.elrc`**, and **`.json`** across drag-and-drop, manual lyric upload, playback, and video export.
  - **Async State & Embedded Lyrics Safeguards**: Fixed stale-closure and async `jsmediatags` race conditions in `App.tsx` where dropping mismatched-name lyric files could be overwritten by embedded metadata lyrics or cleared on playlist sync, and ensured multi-track drops cue the first track cleanly while queuing remaining paired tracks in the playlist.

# 2.3.18

## What's New
- **Floating Notes Overlay** *(New Feature)*:
  - **Custom Overlay Widget**: Added a fully configurable **Floating Notes** overlay that appears on top of the video canvas. Useful for channel watermarks, custom subtitles, sponsor callouts, or any persistent annotation.
  - **Layout Modes**: Choose from **Text Only**, **Media Only**, **Media Left + Text**, **Media Right + Text**, **Media Top + Text**, and **Media Bottom + Text** for flexible compositions.
  - **Media Support**: Load an image or video clip as the media component of the floating note. Video clips loop automatically and are composited into all export engines (FFmpeg, WebCodecs, Canvas).
  - **9-Point Positioning**: Place the overlay anywhere on the canvas — **Top Left/Center/Right**, **Left/Center/Right Middle**, and **Bottom Left/Center/Right**.
  - **Shape & Style**: Choose between **None** (transparent), **Sharp**, or **Rounded** container backgrounds. Control fill color, outline color, outline thickness, opacity, margin, width, and height.
  - **Typography Control**: Dedicated font family, size scale, weight, style, color, and text alignment for the text component.
  - **Visibility Modes**: Show the overlay **Always**, **Follow Lyrics** (mirrors Auto Lyric Visibility logic), **From Start** (first N seconds), **From End** (last N seconds), **From Start & End**, or **Specific** (custom time range).
  - **Full Export Support**: Floating Notes render correctly in the live Web View, **WebCodecs** encoder, and **FFmpeg** frame-by-frame renderer.

- **Extended 9-Point Grid Positions for Song Info & Channel Info** *(Enhancement)*:
  - **Left/Center/Right Middle**: Added three new **Middle** row position options (`Left Middle`, `Center Middle`, `Right Middle`) to the positioning dropdowns for both **Song Info** and **Channel Info** overlays, completing the full 9-point grid (3×3) from Top to Bottom.

- **Timeline Audio Mixing — FFmpeg Export** *(New Feature)*:
  - **Mix Audio Tracks into Export**: The FFmpeg renderer now decodes and mixes all **timeline audio slides** (sound effects, secondary audio clips) directly into the exported video's audio track using a new `timelineAudioMixer` utility.
  - **Sample-Accurate Mixing**: Audio clips are decoded, resampled to match the main track's sample rate, and blended with per-clip volume and mute settings before being written as a WAV intermediate file for FFmpeg processing.
  - **WAV Intermediate Pipeline**: Introduced `audioBufferToWav` helper to serialize mixed `AudioBuffer` data to raw WAV bytes, enabling clean handoff to the FFmpeg WASM encoder.

- **Granular Randomizer Controls** *(Enhancement)*:
  - **Per-Category Toggles**: The Random Settings generator now exposes individual enable/disable toggles for each randomization category: **Background Source**, **Background Effects**, **Audio Visualizer**, **Lyric Display Mode**, **Highlight Effect**, **Visible Elements**, **Intro Settings**, **Typography Style**, **Text Effect**, **Text Animation**, **Transition Effect**, **Visual Transition**, **Channel Info**, **Floating Notes**, and **Song Info Design**.
  - **Group Controls**: Quickly enable/disable all Typography & Style or all Style & Effect subcategories with grouped header toggles.
  - **Keyboard Shortcut**: Press **`L`** to instantly trigger a Random Settings generation from anywhere in the player.

- **Playlist Lyric Timeline — Horizontal Scroll Fix** *(Bug Fix)*:
  - **Native Wheel Listener**: Fixed the mini lyric-timeline blocks in the Playlist Editor so that **vertical mouse wheel** scrolling over an overflowing lyric strip now correctly scrolls that strip **horizontally** (using `deltaY → scrollLeft` mapping) instead of scrolling the page. Uses a non-passive `wheel` event listener with `preventDefault()` to avoid scroll propagation conflicts.

- **`Q` Hotkey — Lyric Visibility Mode Toggle** *(Bug Fix)*:
  - **Incorrect Behavior**: The `Q` key was previously wired to toggle `showLyrics` (the **Lyrics / Subtitles** toggle under **Visible Elements**), which simply hides or shows the lyrics layer entirely.
  - **Correct Behavior**: `Q` now correctly toggles `lyricVisibilityMode` between **Default** and **Auto** — matching the **DEFAULT / AUTO** button in the player footer and the **Lyric Visibility** section in Render Settings. In Auto mode, lyrics are intelligently hidden during instrumental gaps, intros, and outros.
  - **Overlay & Documentation**: Updated the in-app keyboard shortcut overlay and README to accurately describe the `Q` key as **"Lyric Visibility: Default / Auto"**.

- **Channel Info Position Grid — 9-Point UI Fix** *(Bug Fix)*:
  - **Missing Middle Row**: The Channel Info position picker in the Render Settings panel was only showing a **6-button** grid (Top row + Bottom row), missing the entire **Middle row** (`Left Middle`, `Center Middle`, `Right Middle`). These positions were already supported in the canvas renderer and App.tsx live preview but were inaccessible from the UI.
  - **Full 3×3 Grid**: Restored the complete **9-point grid** in the Channel Info position section, consistent with the Song Info and Floating Notes position pickers.
  - **Randomizer Updated**: Added `left-middle`, `center-middle`, and `right-middle` to the randomizer's position pool so all 9 positions can be randomly assigned to Channel Info.

# 2.3.17

## What's New
- **Auto Lyric Visibility & Auto-Hide Gaps** *(New Feature)*:
  - **Dynamic Visibility**: Added a new `lyricVisibilityMode` (toggled between **Default** and **Auto**). When set to **Auto**, the player and video exporter automatically hide lyrics during instrumental sections, intros, and outros to prevent static text lingering on screen.
  - **Smart Gap Detection**: For subtitle/timed files (e.g., TTML, SRT), it hides lyrics if the gap between lines exceeds 3 seconds. For LRC/eLRC files, it estimates line duration from word timing or word count, hiding lyrics during long gaps, and automatically hiding the final line during long outros (near the end of the track).
  - **Interactive Controls**: Added a direct visibility toggle button in the player footer control bar (`DEFAULT` / `AUTO` state) and a dedicated section under the Render Settings panel.

- **Enhanced LRC Word-Level End-Time Normalization** *(Improvement)*:
  - **Karaoke Flow**: Automatically extends short inferred word durations (Enhanced LRC) up to 3 seconds or the start of the next line. This ensures karaoke word highlighting transitions smoothly and does not end prematurely.

- **Playback Hotkey Extensions & UI Adjustments** *(Improvement)*:
  - **Alternative Stop Keys**: Added `V` as an alternative hotkey for stopping playback (`S / V` now stops playback).
  - **UI Cleanup**: Removed the redundant quality/bitrate dropdown from the footer control bar to keep the interface minimal, with quality settings now fully managed in the main settings sidebar.
  - **Shortcut Overlays**: Updated keyboard shortcut helpers and menus to reflect the new key assignments.


# 2.3.16

## What's New
- **Drag-and-Drop Workspace Loader** *(New Feature)*:
  - **Seamless Import**: Added a beautiful full-screen drag-and-drop overlay to the main workspace. You can now drag and drop audio/video files, lyric/subtitle files, and custom fonts directly onto the application window to load them instantly.
  - **Smart Grouping**: Automatically groups audio/video files with matching lyric files (by filename base) on import.
  - **Broad Support**: Automatically handles `.ttf`, `.otf`, `.woff`, `.woff2` for fonts, and all supported audio, video, and lyrics/subtitle formats.

- **Keyboard Dialog Shortcuts** *(New Feature)*:
  - **File Loading Shortcuts**: Added new hotkeys `1` (Load Audio/Video), `2` (Load Lyrics/Sub-files), and `3` (Load Font file) to quickly open file picker dialogs from anywhere in the player interface.
  - **Overlay Visibility**: Updated the keyboard shortcuts modal (accessible via `?` or `Y`) to include the new file loading key mappings.

- **Random Settings Generator** *(New Feature)*:
  - **Style Randomization**: Added a **Randomize** option under a new "Random Settings" row in the Render Settings panel. Generates randomized styling combinations across backgrounds, typography, alignments, layout scale parameters, karaoke text effects, visualizations, transition effects, and song/channel info displays for instant aesthetic inspiration.

- **Static & Unsynchronized Lyric Display Modes** *(New Feature)*:
  - **Static / Unsynced Layouts**: Added 4 new display modes under an "Unsynchronized / Static" section in the Lyric Display Mode dropdown:
    - **Static Full Text**: Displays all lines of lyrics simultaneously, automatically adjusting the font size to fit the vertical space.
    - **Compact ( / line, // verse )**: Groups lyrics into paragraphs and displays them as a continuous text block separated by slashes.
    - **Compact ( , line, . verse + newline )**: Groups lyrics by comma/newline.
    - **Compact ( no symbol, . verse + newline )**: Clean paragraph grouping without separators.
  - **Export Support**: Fully integrated with the canvas renderer to support offline renders (WebCodecs/FFmpeg) in these static display layouts.

- **Paragraph-Preserving Lyric Parsing** *(Improvement)*:
  - **Verse Detection**: Preserves single consecutive blank lines (paragraph breaks) when importing unsynced text lyrics or extracting embedded lyrics, enabling structured verse grouping for compact/static display modes.

- **Unsynchronized Embedded Lyrics Fix** *(Bug Fix)*:
  - **Root Cause**: Embedded lyrics without timestamps (e.g., `USLT` / Unsynchronized Lyrics Text) are parsed with `time: 0` for every line. The `currentLyricIndex` algorithm would always resolve to the **last line** (since all timestamps match `currentTime >= 0`), causing the preview to auto-scroll to the bottom and display incorrect active highlighting.
  - **Smart Detection**: Introduced an `isUnsyncedLyrics` check that detects when all lyric lines share a zero timestamp (`time === 0` with no `endTime`). This correctly identifies plain-text embedded lyrics that lack any timing information.
  - **Preview Fix (App.tsx)**: When unsynced lyrics are detected, `currentLyricIndex` returns `-1` instead of matching the last line. This prevents the auto-scroll from jumping to the end and keeps the lyrics view at the top for natural reading.
  - **Playlist Editor Fix (PlaylistEditor.tsx)**: Two improvements for unsynced lyrics:
    - **No False Highlighting**: The active lyric index is forced to `-1`, preventing the last lyric pill from being incorrectly highlighted as "active".
    - **Hidden Timestamps**: The `[00:00.00]` timestamp badge is hidden for unsynced lyrics, showing only the lyric text — since the timestamp carries no meaningful information.

- **UI & Dependency Updates**:
  - **UI Scale / Zoom Controls** *(New Feature)*: Added new `-` and `+` buttons next to the Bypass Auto-hide (eye) icon in the control footer. This allows users to decrease/increase the app's UI zoom/scale directly from the interface, with a reset option by clicking the percentage label. Also added keyboard shortcut support using the `8` (decrease), `9` (increase), and `0` (reset UI scale to 100%) keys (without modifier keys).
  - **Browser/OS Shortcut Conflict Fixes** *(Bug Fix)*:
    - **Global Modifier Safeguard**: Updated the global keyboard listener in `App.tsx` to ignore all simple single-key shortcuts when modifier keys (`Ctrl`, `Meta`/Cmd, `Alt`) are active (except for `Ctrl/Cmd + Shift + E` video export). This prevents the app from hijacking standard browser/OS shortcuts like `Ctrl + T` (new tab), `Ctrl + L` (focus URL bar), `Ctrl + D` (bookmark), `Ctrl + R` (reload), or clipboard copy/paste (`Ctrl + C` / `Ctrl + V`).
    - **Playlist Form Inputs Fix**: Resolved a critical issue in `PlaylistEditor.tsx` where typing in input fields (like the Gemini API Key input) bubbled to the parent container and triggered playlist hotkeys (like deleting songs on `Delete`/`Backspace` or changing track selection on arrow keys). Also added modifier key checks to prevent conflicts in playlist navigation.
    - **Timeline Move Safeguard**: Updated `VisualEditor.tsx` to ignore timeline arrow keys when modifier keys are active, avoiding conflicts with text-editing or history navigation shortcuts.
  - **Link Upgrades**: Updated the header links to point to the latest hosted versions: `LyricsEditor` (`https://dotslashgabut.github.io/lyricseditor/`) and `LyricalEditorPlus` (`https://dotslashgabut.github.io/lyricaleditorplus/`).
  - **Vite Upgrade**: Upgraded Vite dev dependency to `^8.0.16`.


# 2.3.15

## What's New
- **Audio Visualization Expansion** *(New Feature)*:
  - **New Visualizer Types**: Added four new audio visualization types to the Render Settings dropdown:
    - **Waveform (Filled)**: A symmetrical, dynamically filled representation of the audio envelope.
    - **Spectrum**: A continuous peak filled graph with a sharp top line tracking frequency magnitudes.
    - **Spectrogram**: A clean, scrolling waterfall interface plotting frequency history over time.
    - **Stereo Field**: Dynamic simulation of a phase goniometer/Lissajous monitor using offset phase mappings.
  - **Full Support**: Seamlessly integrated to render properly in real-time within the web preview and flawlessly baked into offline renderers (FFmpeg/WebCodecs).

- **Embedded Lyrics — Cross-Format Support** *(Bug Fix / New Feature)*:
  - **Root Cause**: The `jsmediatags` library only reads lyrics from **MP3** (ID3v2 `USLT` tag) and **M4A/ALAC** (MP4 `©lyr` atom). For FLAC, it parses Vorbis Comments but hardcodes only 5 fields (title, artist, album, track, genre) — the `LYRICS` field is completely ignored. For OGG, OPUS, and WAV, it has **no reader at all** and fails silently.
  - **Custom Binary Parser**: Introduced `utils/embeddedLyrics.ts` — a zero-dependency binary parser that directly reads embedded lyrics from:
    - **FLAC**: Parses metadata blocks to find the VORBIS_COMMENT block (type 4) and extracts `LYRICS`, `UNSYNCEDLYRICS`, `SYNCEDLYRICS` fields.
    - **OGG Vorbis / OPUS**: Parses OGG pages, reassembles the comment header packet (handling multi-segment packets), and reads Vorbis Comments including lyrics.
    - **WAV**: Parses RIFF chunks looking for `LIST INFO` sub-chunks (`ILYC`/`ILYR` for lyrics).
  - **Seamless Fallback**: The custom parser is called automatically when `jsmediatags` either returns no lyrics (FLAC) or fails entirely (OGG/OPUS/WAV). Title, artist, and album metadata are also extracted as a bonus for unsupported formats.
  - **All Code Paths Covered**: Works in the main player (single-file upload), the Playlist Editor (batch import), **and** the **Reload Embedded Lyrics** button (↻) — which was previously using a separate, outdated code path that only checked `lyrics || USLT`.

- **Workflow Improvements**:
  - **Playlist Auto-Sync**: Audio files and lyrics uploaded directly from the main view now seamlessly integrate into the persistent playlist. The track becomes instantly available within the Playlist Editor, eliminating isolated track states and creating a unified experience.

- **Branding & UI Updates**:
  - **Brand Icons**: Integrated `react-simple-icons` to properly display specific brand logos on the About page.
  - **Icons Update**: Updated `lucide-react` to the latest version for improved icon availability and security.


# 2.3.14

## What's New
- **Embedded Lyrics Support**:
  - **Metadata Extraction**: Automatically detect and extract embedded lyrics metadata (e.g., `USLT` tags) directly from audio files upon upload to the main player or playlist, seamlessly loading them into the timeline.
- **Video Render Fixes**:
  - **WebCodecs Export**: Fixed an issue where custom video backgrounds would fail to loop or sync correctly during **WebCodecs** playlist rendering. The background now seamlessly maintains continuity and timing across all tracks.
  - **Looping Logic**: Enhanced the `syncVideoElements` logic to ensure custom background videos loop precisely as intended in the exported video, matching the timeline preview.


# 2.3.13

## What's New
- **WebCodecs Export Fixes**:
  - **Firefox Compatibility**: Implemented an automatic audio codec fallback. If AAC encoding is not supported by the browser (common in Firefox), the engine now switches to **Opus**.
  - **Audio Resampling**: Added built-in audio resampling to 48kHz for Opus compatibility, ensuring consistent and high-quality audio output regardless of the source sample rate.
  - **Muxer Stability**: Resolved the "first chunk must have timestamp 0" validation error in `mp4-muxer` by implementing timestamp offsetting.
  - **Decoder Config Fix**: Fixed the `decoderConfig` / `colorSpace` null errors that caused muxing failures, ensuring exported videos are properly formatted and playable.
  - **Automatic Format Detection**: The exporter now correctly labels the output file extension (`.mp4` or `.mkv`) based on the underlying codec selection.
- **Playlist Export**: Improved stability when Batch Rendering multiple songs with varying audio formats.


# 2.3.12

## What's New
- **Three.js 3D Backgrounds** *(New Feature)*:
  - **15 Animated 3D Scenes**: A brand-new background source option — "Three.js 3D Background" — powered by WebGL via **Three.js**. Choose from: **Stars**, **Cubes**, **Waves**, **Particles**, **Galaxy**, **DNA Helix**, **Aurora**, **Matrix**, **Nebula**, **Rings**, **Tunnel**, **Warp**, **CyberGrid**, **Vortex**, and **Crystals**.
  - **Full Customization**: Control **Theme Color**, **Background Color**, **Animation Speed**, and toggle **Auto Camera Movement** for each scene.
  - **Cinematic Camera**: Each scene has a unique, smooth cinematic camera path that continuously orbits, pans, or dives through the 3D environment when Auto Camera Movement is enabled.
  - **Live & Export**: The 3D background renders in the live web player via the new `ThreeBackground` component. During video export (WebCodecs/FFmpeg), frames are composited directly via `threeRenderer.ts`.
  - **GPU Memory Management**: Scene objects are properly disposed (geometries, materials) when switching scenes or unmounting, preventing GPU memory leaks.
- **User Interaction**:
  - Improve **Render Settings** UI for import/export `json` and reset to default settings.
- **Shared AudioContext** *(Bug Fix)*:
  - Introduced `utils/audioContext.ts` — a module-level singleton `AudioContext` and a `WeakMap`-based `MediaElementAudioSourceNode` cache. This permanently fixes the `InvalidStateError: Failed to execute 'createMediaElementSource' on 'AudioContext'` crash that occurred when switching tracks or restarting renders.
  - The `AudioVisualizer`, `MediaRecorder` export, and all timeline audio sources now share the same `AudioContext` and reuse source nodes correctly.


# 2.3.11

## What's New
- **Accessibility Improvements**:
  - **Form Labeling**: Resolved "No label associated with a form field" errors by ensuring all form inputs (checkboxes, sliders, color pickers, file inputs) have proper `aria-label` attributes or associated `<label>` elements.
  - **Semantic HTML**: Replaced misused `<label>` tags (used as section headers) with `<span>` or `<div>` tags to improve screen reader navigation and compliance.
  - **Interactive Toggles**: Enhanced toggle switches (Real Color Media, Show Visualization, etc.) by making the text labels clickable using `htmlFor` and `id` attributes, improving both accessibility and user experience. 
- **Performance & Optimization**:
  - **Google Fonts Loading**: Refactored the fonts loader to add preconnect links efficiently and load fonts per group. Each font group now generates its own stylesheet link with unique IDs to prevent duplicate injections, while `fonts.gstatic` preconnect correctly uses `crossOrigin`.
  - **Extended Cache**: Increased the service worker cache for Google Fonts stylesheets from 10 to 30 entries, reducing cache evictions and ensuring better font availability.


# 2.3.10

## What's New
- **Audio Visualization Integration**:
  - **Universal Support**: Audio visualizations now work seamlessly across all modes: **Live Web View**, **MediaRecorder Export**, **WebCodecs Export**, and **FFmpeg Pro Export**.
  - **New Visualizers**:
    - **Particles (Rewritten)**: A completely new, high-performance particle system with 4 reactive layers: distinct rising embers (bass), frequency bursts (mids), floating orbs (highs), and shockwaves (bass drops).
    - **Bars**: Spectrum analyzer with cleaner aesthetics.
    - **Wave**: Smooth, oscillating waveform visualization.
    - **Circular & Pulse Ring**: Radial visualizations that react to beat intensity.
  - **Performance Core**: Refactored the entire visualization engine for 60FPS performance. Implemented off-screen canvas rendering, typed array pre-allocation, and smart throttling to minimize CPU usage during complex exports.
  - **Settings Control**: Added a full suite of customization options in the Render Settings panel:
    - **Type**: Bars, Wave, Circular, Particles, Pulse Ring.
    - **Color Mode**: Gradient, Accent, Rainbow.
    - **Position**: Bottom, Top, Center, Full Screen.
    - **Fine Tuning**: Adjustable Sensitivity, Opacity, and Bar Count.
- **Rendering Stability**:
  - **Custom Video Backgrounds**: Fixed an issue where custom video backgrounds would fail to loop or sync correctly during **WebCodecs** playlist rendering. The background now seamlessly maintains continuity and timing across all tracks.
  - **Looping Logic**: Enhanced the `syncVideoElements` logic to ensure custom background videos loop precisely as intended in the exported video, matching the timeline preview.
- **User Interaction**:
  - **Minimal Mode Safety**: Disabled the "Double-Click/Double-Tap" shortcut (which toggles Minimal Mode) while a render is in progress. This prevents accidental UI changes that could disrupt the detailed render progress view.
- **Bug Fixes & Improvements**:
  - **Export Stability**: Fixed "MediaElement already connected" errors during MediaRecorder exports by properly managing AudioContext graphs.
  - **WebCodecs & FFmpeg**: Implemented offline audio analysis (`computeFrequencyDataAtTime`) to ensure visualizations are generated accurately frame-by-frame during non-realtime exports.
  - **Layout**: Fixed double-clipping and positioning issues that caused visualizations to appear cut off or misaligned in the web player.
  - **Settings**: Updated JSON Import/Export/Reset logic to fully support all new visualization parameters, ensuring your custom visual styles are saved and restored correctly.
  - **Audio Visualization**: Fixed a resizing issue where the visualization would appear zoomed in or too large after toggling visibility off and on in the Web View.


# 2.3.9

## What's New
- **Playlist Improvements**:
  - **Drag-and-Drop Reordering**: Added a dedicated **Grip Handle** to every playlist item, allowing you to easily drag and reorder tracks to your preferred sequence.
- **Render Settings**:
  - **Matched Fonts**: Added a **"Same as Lyrics"** option for both **Channel Info** and **Song Info** fonts. This ensures your watermark and metadata overlays automatically match the main lyric font family for a cohesive design.
- **Bug Fixes**:
  - **Playlist Rendering**: Fixed a logic issue where the "Render All Playlist" mode would incorrectly start from the currently playing track instead of the beginning of the playlist. It now reliably processes the entire queue from the first song.
  - **UI Feedback**: Added clear toast notifications to confirm whether a "Single Track" or "Playlist" render has started.
  - **Visual Editor**: Fixed an issue where changing the playback speed of a clip did not update its duration on the timeline. Also improved the "Reset" button to correctly reset both speed and duration.
  - **Background Source**: Resolved an issue where the "Metadata / Default" background option would not display the cover art if the timeline contained items. It now correctly prioritizes your background source selection.


# 2.3.8

## What's New
- **Rendering Engine Fixes**:
  - **WebCodecs Reliability**: Resolved the "closed codec" error by implementing dynamic audio sample rate and channel detection. The engine now automatically adapts to the hardware's native sample rate for stable playlist exports.
  - **FFmpeg Playlist Sync**: Forced a consistent 44.1kHz audio output for all segments, ensuring seamless concatenation and preventing audio corruption in playlist exports.
  - **FFmpeg Offline Resilience**: Fixed "False Positive" local loading where servers/Vite would return HTML (SPA redirects) instead of binaries. Implemented **Binary Signature Verification** (\0asm magic number check) for WASM files.
- **PWA & Performance**:
  - **Extended Offline Support**: Increased Service Worker cache limit to **50MB** to ensure the large FFmpeg core WASM file is successfully cached for fully offline professional rendering.
  - **Google Fonts Persistence**: Implemented Workbox runtime caching for Google Fonts (CSS & Woff2), allowing your typography designs to remain consistent even without an active internet connection.
- **Improved Diagnostics**:
  - **Detailed Logging**: Added ultra-detailed UI logging for FFmpeg initialization, including path probing and content-type validation to help users troubleshoot hosting issues.


# 2.3.7

## What's New
- **Lyric Edge Margins**:
  - Added adjustable **Top Margin** and **Bottom Margin** sliders in the Typography & Style section. 
  - Allows precise control over the vertical spacing of lyrics when aligned to the Top or Bottom edge.
  - Real-time preview and consistent rendering for both Web View and Video Export.
- **Settings Management**:
  - Enhanced JSON **Import/Export** to include lyric margin preferences.
  - The "Reset to Default" button now correctly reverts margin scales to their factory state (1.0x).


# 2.3.6

## What's New
- **User Interface** : Replace codec selector with render engine.


# 2.3.5

## What's New
- **Playlist Management**:
  - **Export Playlist**: Added a new button in the playlist header to export the current list as a standard **.m3u8** file.
  - **Smart Duration**: The export process automatically scans files to calculate accurate duration (in seconds) for the `#EXTINF` metadata, ensuring broad compatibility with third-party players even if the tracks haven't been played in the app yet.
- **Settings Management**:
  - **Bug Fix**: Resolved an issue where the "Reset to Default" button in Render Settings would not correctly revert all settings (dropdowns/values) to their default state.


# 2.3.4

## What's New
- **Bug Fixes**


# 2.3.3

## What's New
- **Advanced Typography**:
  - **Individual Google Fonts**: You can now load and apply different Google Fonts to specific text elements independently.
  - **Granular Control**: Assign unique font families to **Lyrics**, **Channel Info**, and **Song Info** for a truly custom look.
- **Export & Rendering**:
  - **WebCodecs Acceleration**: Introduced a new **WebCodecs** rendering engine. This utilizes your device's hardware acceleration for ultra-fast video encoding (up to 5x faster than software rendering).
  - **Performance**: Capable of handling higher resolutions and frame rates with significantly reduced render times on supported devices.
- **Settings Management**:
  - **Robust Import**: Fixed a bug where importing settings JSON would fail to restore Font Weight and Font Style preferences for Song Info and Channel Info.
  - **Reliable Reset**: The "Reset to Defaults" action now correctly clears all custom font entries and restores distinct style toggles to their default states.


# 2.3.2

## What's New
- **Render Settings Enhancements**:
  - **Export & Import Settings**: You can now export your entire render configuration (including custom fonts, colors, and layout preferences) to a JSON file and import it anytime. Perfect for sharing presets or backing up your workspace.
  - **Enhanced Reset**: The "Reset to Defaults" button has been improved to correctly clear all custom font selections and restore the default styling.
- **Advanced typography**:
  - **Custom Font Styles**: Added granular control for **Channel Info** and **Song Info** overlays. You can now independently toggle **Bold** and **Italic** styles for these elements.
  - **Custom Colors**: Introduced dedicated color pickers for Channel Info and Song Info text, giving you full creative freedom over your watermark and metadata display.
- **Minimal Mode**:
  - **Preview Accuracy**: The Minimal Mode (Shortcut 'O') now perfectly mirrors your custom font choices (Family, Weight, Style, and Color) for Channel and Song Info, ensuring what you see is exactly what you get in the export.


# 2.3.1

## What's New
- **Render Settings**:
  - **Reset to Defaults**: Added a dedicated "Reset to Defaults" button (refresh icon) in the Render Settings panel. Quickly revert all visual, layout, and export configurations to their factory state.
  - **Color Fixes**: Resolved an issue where disabling "Custom Colors" did not correctly revert the highlight color to the default orange.
- **Visual Effects**:
  - **Cyberpunk Refinement**: Updated the "Cyberpunk" text effect with a more authentic font and improved glitch aesthetics.
  - **Smooth Transition Plus**: Fixed a bug where the active text color was not correctly applied in the Web View.
  - **Smooth Transition White**: Added a new karaoke highlight effect that features a smooth gradient wipe but keeps the future text (and the unplayed portion of the active word) permanently **White (Opacity 100%)**, essentially overriding any global font color or opacity settings. This creates a high-contrast look where the text is always fully visible.
- **Export & Rendering**:
  - **Gapless TTML**: Fixed word-level timestamp gaps in TTML exports, ensuring contiguous highlighting for smoother karaoke playback.
- **User Interface**:
  - **New Shortcut**: Added **Y** key to quickly toggle the "Keyboard Shortcuts" info overlay.
  - **Shortcuts Help**: Updated the Keyboard Shortcuts modal (`?` or `Y`) to include a new section for **Mouse & Touch Interactions** (e.g., Click-to-Seek, Double-Tap for Minimal Mode).
- **Documentation**:
  - **README Update**: Added detailed "Mouse & Touch Gestures" section and missing shortcuts to the main documentation.
- **AI Transcription**:
  - **Precision**: Tuned system prompts for Gemini to improve stability and reduce text repetition on longer audio files.


# 2.3.0

## What's New
- **Video File Support**:
  - **Video as Audio Source**: You can now load video files (MP4, WebM, etc.) directly into the player or playlist. The audio track will be played, and the video itself will automatically be set as the dynamic background.
  - **Seamless Integration**: Supports drag-and-drop in the Playlist Editor, automatically detecting video files and setting them up as visual covers.
  - **Format Support**: Validated support for standard web video formats including `mp4`, `webm`, `mkv`, `mov`, etc.
- **Enhanced Lyric Support**:
  - **Input Acceptance**: File pickers and drop zones now explicitly accept and parse `.vtt` and `.ttml` files alongside existing formats.
- **User Interaction**:
  - **Minimal Mode Shortcut**: Added "Double-Tap" / "Double-Click" gesture on the main screen area to quickly exit Minimal Mode, providing an alternative to the "O" keyboard shortcut for touch devices and mouse users.


# v2.2.9

## What's New
- **VTT Support**: Full support for WebVTT (`.vtt`) subtitle format.
  - **Import**: Drag & Drop or manually load `.vtt` files for any track.
  - **Playback**: Native parsing and synchronization of VTT timestamps, including **Word-Level** `<timestamp>` tags for karaoke effects.
  - **Export**: Export lyrics to **VTT** format, including robust end-time management (fallback logic matching SRT) and support for **Word-Level** tags (`<timestamp>`) for karaoke displays.
- **Playlist Management**:
  - **Auto-Detection**: The playlist editor now recognizes `.vtt` files during drag-and-drop operations for automatic pairing.
  - **Export Options**: Added 'VTT' to the quick export menu in the playlist item row.


# v2.2.8

## What's New
- **Bug Fixes**:
  - **Visual Presets**: Fixed text truncation issues in the **Subtitle** preset for both Web View and Exported Video.
  - **Code Cleanup**: Removed unrelated comments and unused code. 


# v2.2.7

## What's New
- **Real Color Media Source**: Added a new toggle in Render Settings under "Background Effects".
  - **Disable Darkening**: When enabled, removes the default semi-transparent dark overlay (used for text readability), allowing your background images and videos to display their true, vibrant original colors.
  - **Universal Support**: Works seamlessly in the Web Player, Live Recorder, and FFmpeg Render engine.
- **Settings Management**:
  - **Reset Logic**: "Reset All Settings" now correctly resets the Real Color Media Source preferences to default (false).
  - **Import/Export**: JSON settings import/export fully supports the new Real Color configuration.
- **Bug Fixes**:
  - Fixed loop video issue where videos would not loop correctly.


# v2.2.6

## What's New
- **FFmpeg WASM Integration**: Added a new "Pro" rendering engine option in the export panel.
  - **Frame-by-Frame Rendering**: Ensures perfect synchronization and zero dropped frames, even on slower devices.
  - **High Quality**: Supports direct encoding to **H.264 (MP4)**, **VP9 (WebM)**, and **AV1**.
  - **Smart Fallback**: Automatically switches between Multi-threaded (faster) and Single-threaded (compatible) modes based on your browser environment (COOP/COEP headers).
- **Offline Mode Support**: FFmpeg core files are now intelligently cached. The app works fully offline using local resources if available, falling back to CDN only when needed.
- **Visual Effects Compatibility**: Improved the export renderer to match the web preview more closely.
  - **Animated Fire**: Added dynamic flickering and heat wave animations to the 'Fire' text effect during export.
  - **VHS/Retro Drift**: Added color channel drift and static noise to the 'VHS' effect during export.
- **Settings Management**: Updated Export/Import JSON schema to include new Render Engine and Codec preferences.
- **Bug Fixes**:
  - Fixed discrepancy between Web View and Export for animated text effects.
  - Fixed dependency optimizer issues with FFmpeg worker files. 


# v2.2.5

## What's New
- **Visual Editor Enhancements**:
    - **Video Looping**: Automatically loops video clips when their duration on the timeline is extended beyond their original length. This allows for seamless background extensions without manual duplication.
    - **Duration Reset**: Added a "Reset" button to video thumbnails in the editor. Clicking this instantly reverts the clip's duration to its original source length.
    - **Consistent Rendering**: Looping behavior is perfectly synchronized between the Editor preview and the final Video Export.
- **Render Settings**:
    - **Gradient Overlay**: Added a "Black Gradient Overlay" toggle. This adds a subtle bottom-to-top fade to improve text readability against busy backgrounds.

## Bug Fixes
- **Subtitle Cropping**: Fixed an issue where subtitle text could appear cropped in the web view.
- **Audio Slider**: Fixed accuracy issues with the audio duration slider to ensure precise seeking.


# v2.2.4

## What's New
- **Visual Editor**:
    - **Playback Speed**: Replaced the fixed dropdown with a **Manual Input** field for precise playback rate control (0.25x - 2.0x). Supports decimal values and **Arrow Key** adjustments (Up/Down) for fine-tuning.
- **Rendering & Export**:
    - **Visual Fidelity**: Fixed discrepancies between the Web View and Exported Video. Highlight colors and Song Information styling now render exactly as seen in the preview.
    - **Smart Timestamp Inference**: Enhanced export logic for **TTML** and **SRT**, particularly for Enhanced LRC files. The exporter now filters out whitespace/empty timing tags and intelligently links word end-times to the next meaningful word's start time, ensuring perfectly contiguous, gapless karaoke highlights.
- **Playlist Workflow**:
    - **Auto-Load**: Added logic to automatically load the first track of any newly added audio batch, allowing for immediate playback without extra clicks.
- **User Interface**:
    - **UI Consistency**: Adjusted button heights/sizes in the Playlist Editor ("Add Files", "Add Folder") to match the Visual Editor for a reliable look and feel.
    - **Modal Shortcuts**: Confirmation dialogs (Delete, Clear, etc.) now support **Enter** to confirm and **Escape** to cancel.

## Bug Fixes
- **Export Colors**: Resolved an issue where highlight effects (e.g., Neon, Glow) in exported videos used incorrect or default colors instead of the user-selected custom colors.
- **Song Info Layout**: Fixed positioning and styling mismatches for Song Info overlays in the final render.
- **Visual Presets**: Fixed vertical alignment in the **Subtitle** preset and ensured **Classic Serif** renders properly in Italic during video export.
- **Channel Info**: Resolved a bug that caused duplicate Channel Info overlays to appear in certain render configurations.


# v2.2.3

## What's New
- **Lyric Rendering & Formats**:
    - **Formatting Polish**: Improved spacing logic for LRC, Enhanced LRC, and TTML formats (cleaner hyphen handling, precise word spacing).
    - **Newline Support**: Added support for literal newline characters (`\n`) in Enhanced LRC files.
    - **Style Scope**: New "Lyric Style Target" setting allows applying font styles (Bold, Italic) exclusively to the **Active Line** or **All Lines**.
- **Visual & Rendering**:
    - **SVG Support**: "Channel Info" now supports rendering raw SVG code for scalable logos/graphics.
    - **Highlight Stability**: Fixed text shifting issues when highlight effects are active.
    - **Intro Layout**: Fixed title/artist overlap in 'Auto' intro mode with large fonts.
- **User Interface**:
    - **Playlist Control**: Clicking the play button on the active track now correctly pauses playback.
    - **Custom Fonts**: Auto-activation of custom fonts upon upload/load.
    - **Preset Stability**: Adjusting font size or using shortcuts no longer forcibly switches the preset to "Custom", preserving the active preset identity.
    - **Shortcuts**: Fixed 'Z' (Cycle) and 'X' (Toggle) shortcuts to maintain effect presets correctly.

## Bug Fixes
- **Font Rendering**: Fixed a regression where custom fonts would sometimes fail to apply in the Web View or Export until manually reset.
- **Render Settings**: Fixed synchronization between UI toggles and internal render config.
- **Lyric Scroll**: Fixed scrolling behavior to reset correctly on song repeat.
- **Canvas Renderer**: Resolved type errors and custom color rendering issues.


# v2.2.2

## What's New
- **Lyric Editor & Formats**:
    - **Enhanced LRC Export**: Added support for exporting **Enhanced LRC** (Word-Level) format. The new **eLRC** button allows you to save karaoke-ready lyrics with precise word timings.
    - **Cleaner Parsed Lyrics**: Improved parsing logic to normalize spacing (removing excessive gaps) for a cleaner text display from enhanced lyric files.
    - **Online Lyric Search**: Integrated **@stef-0012/synclyrics** to search and download synchronized lyrics from multiple sources (**Musixmatch**, **LRCLIB**, **Netease**) directly in the playlist. Includes automatic fallback to **LRCLIB** API.
    - **Transcription Line Length**: Search prompts for transcription now enforce a strict **3-8 words per line** limit for better readability.
    - **Transcription Mode**: Added a new dropdown to choose between **Line** (Standard) and **Word** (Karaoke/Enhanced) granularity for AI transcription.
    - **Word Spacing Fix**: Resolved an issue where word-level lyrics lacked proper spacing in web and render views.
- **Visual Editor**:
    - **Click-to-Seek**: Clicking any lyric segment on the Visual Editor timeline now instantly jumps the player to that timestamp.
- **UI Interaction**:
    - **Minimal Mode Toggle**: Added a dedicated button in the main control bar to quickly toggle Minimal Mode.
    - **Playlist Layout**: Improved the Playlist Editor to keep control buttons visible on rows for better accessibility.
    - **Dropdown Fix**: Fixed a UI issue where the "Line/Word" dropdown box was obscured by a hover effect.
- **Channel Info Control**:
    - **Center Position**: Added **Top-Center** and **Bottom-Center** positioning options for watermark/logo placement.
    - **Styling**: Introduced new layout styles: `Classic` (Row), `Modern` (Column), `Minimal` (Text Only), `Logo Only`, and `Boxed`.
- **Render Settings**:
    - **JSON Import/Export**: Added robust **JSON Import/Export** functionality. Users can now backup, share, and restore their exact render configurations (including custom fonts and complex visual effects).
    - **Minimal Mode Automation**: Activating **Minimal Mode** (O) now automatically enables **UI Inhibit** (preventing controls from auto-hiding) for a stable viewing experience. This preference is remembered.

## Bug Fixes
- **Settings Export**: Fixed precision issues in exported JSON settings (rounding floating-point values) to ensure cleaner configuration files.
- **Search Functionality**: Resolved "Could not find suitable search function" errors when fetching synchronized lyrics.
- **Text Rendering**: Fixed handling of hyphenated words (e.g. "semi-automatic") to prevent incorrect spacing splits in Web and Video rendering.
- **Channel Info**: Fixed layout consistency for 'Minimal' style in render output to match web preview.
- **Transcription State**: Fixed an infinite loading state if an API key was not provided.
- **Internal Cleanup**: Removed unused code and comments for better performance and maintainability.


# v2.2.1

## What's New
- **Advanced Backgrounds**:
    - **Custom Image Source**: You can now select "Custom Image" directly from the Background Source dropdown in Render Settings, allowing for easier single-image background setup.
- **Minimal Mode Refinements**:
    - **UI Polish**: Improved positioning, sizing, and margins for Channel Info and Song Info elements in Minimal Mode.
    - **Visual Consistency**: Aligned album art and text in the web view to perfectly match the final video export.
    - **Shortcut**: Added **O** shortcut to quickly toggle Minimal Mode on/off.
- **Channel Info Control**:
    - **Adjustable Margins**: New slider setting to fine-tune the edge margin of the Channel Info display.
    - **Z-Index Fix**: Resolved issues where channel info could be obstructed by other elements.
- **Render Settings**:
    - **Settings Sync**: Fixed synchronization issues between shortcuts and the Render Settings panel (e.g., Highlight Effect 'Z').
    - **Visual Preset Dropdown**: Added a dedicated dropdown menu to apply visual presets (Simple, Large, Social, etc.) directly from the panel. The dropdown is now fully synchronized with the **J** keyboard shortcut.
    - **Robust Import/Export**: Settings export/import now correctly handles custom fonts and ensures all render configurations (resolution, FPS, quality) are preserved.
- **System Notifications**:
    - **Expanded Feedback**: Added toast notifications for major keyboard shortcuts (e.g., 'H' for UI Inhibit) to confirm actions.
    - **Improved UX**: Optimized notification duration and removed duplicates for a cleaner experience.
- **Clean UI**:
    - **Smart Channel Info**: Channel Info overlay is now hidden by default on the main player view and only appears when **Minimal Mode** (O) is active, keeping the main interface clutter-free.
- **Lyric Interactions**:
    - **Copy to Clipboard**: Clicking the current/active lyric line now copies the text to the clipboard.
- **AI & Transcription (Gemini)**:
    - **Mixed-Language Mastery**: Significantly improved handling of multi-lingual audio (Code-Switching). The AI now accurately distinguishes between mixed languages (e.g., Japanese + English) within the same sentence.
    - **Native Script Preservation**: Enforced strict rules to keep words in their native script (e.g., English words in a Japanese song remain in Latin script, avoiding unnecessary Katakana conversion).
    - **Resilience**: Added robust JSON repair logic and timestamp normalization to handle truncated or malformed API responses, ensuring fewer failures on long audio files.

## Bug Fixes
- **Lyric Alignment**: Fixed text alignment issues where wrapped second lines were not correctly centered in Canvas and Video export.
- **Sync**: Fixed double notifications when changing effects via shortcuts.
- **Defaults**: Fixed issue where toggling off settings (Channel Info/Intro) didn't correctly reset their sub-settings to defaults.


# v2.2.0

## What's New
- **Advanced Karaoke Effects**: Added 10+ new highlight effects including `Neon`, `Glow`, `Bounce`, `Wave`, and solid colors (`Blue`, `Purple`, `Green`, `Pink`, `Cyan`).
- **Shape Highlights**: Introduced shape-based highlights: `Pill`, `Box`, and `Rounded Box` backgrounds.
- **Customizable Highlight Colors**: New color pickers for **Text/Glow Color** and **Background/Shape Color** allow for full personalization of karaoke effects.
- **TTML/XML Support**: Native support for `.ttml` and `.xml` lyric files with word-level timing precision (Karaoke mode).
- **Polished Settings UI**: Redesigned dropdowns in the Render Settings panel (Highlight, Background, FPS, Codec, etc.) with a modern, grouped interface.
- **Improved Keyboard Shortcuts**: 
    - **X**: Toggle Highlight Effect On/Off.
    - **Z**: Cycle through all available Highlight Effects.
    - **F**: Toggle Fullscreen.
    - Added "Visual Effects" section to the Keyboard Shortcuts help modal.
- **Improved TTML Handling**: Enhanced parsing and export of Word-Level timing data (`<span>` tags) for precise karaoke synchronization.
- **Smart Presets**: Selecting a named color effect (e.g., "Karaoke Blue") automatically configures the custom color pickers.
- **Refined Rendering**: Improved visual consistency for both live playback and video export.


# v2.1.0

## What's New
- **Advanced Lyric Management**:
    - **Manually Load Lyrics**: You can now manually load lyric (`.lrc`) or subtitle (`.srt`) files for any track in the playlist.
    - **Clear Lyric Button**: Added a dedicated button to clear/delete the lyric timeline for a specific track.
    - **Sync Across Components**: Lyric changes (load/delete) in the Playlist Editor now instantly sync with the main Player/Timeline view.
- **Playlist Improvements**:
    - **Drag & Drop**: Added robust drag-and-drop support for Audio (`mp3`, `wav`, etc.) and Lyric (`lrc`, `srt`) files directly into the Playlist Editor.
    - **Smart Pairing**: Dropped files are automatically paired by filename (e.g., `song.mp3` + `song.lrc` = one track).
- **AI-Powered Transcription (Gemini)**:
    - **Gemini Integration**: Built-in support for Google's Gemini models (`gemini-2.5-flash`, `gemini-3-flash-preview`, etc.) for high-quality audio transcription.
    - **Smart Transcription**: Refined prompts to ensure complete coverage and minimize missed lines.
    - **Abort Control**: Added the ability to stop/abort an ongoing transcription process.
    - **Timestamp Correction**: Logic to clamp timestamps to audio duration and prevent playback jumps to incorrect times.
- **Editor & Export Improvements**:
    - **LRC Export Refinement**: Improved logic for handling blank lines and ensuring the final timestamp doesn't exceed audio duration.
    - **Timeline Alignment**: Fixed ruler and playhead alignment issues for precise seeking.
    - **Visual Editor Defaults**: Media background defaults to black; "Import Media" button moved for better accessibility.
    - **Split Shortcut**: Changed the "Split" shortcut to **X** to avoid conflict with Stop (S).
    - **Lyric Mode Shortcut**: Added **G** shortcut to quickly cycle through lyric display modes (Show All, Previous-Next, Next Only, Active Only).
    - **Text Case Shortcut**: Added **C** shortcut to cycle through text case options (Normal, Upper, Lower, Title, Sentence, Invert).
- **Playback Enhancements**:
    - **Advanced Repeat Logic**: Expanded to 4 modes: **Off**, **Repeat One**, **Play All** (Stop at end), and **Repeat All** (Loop Playlist).

## Bug Fixes
- **Transcription**: Fixed "Gemini Timestamp Jump" where clicking a timestamp would jump to a different model's result.
- **UX**: Fixed issue where the Transcribe Model dropdown wasn't selected by default.
- **Export**: Resolved timestamp overflow issues in LRC/SRT exports.


# v2.0.9

## What's New
- **Typography Enhancements**:
    - **Text Case Control**: New options to transform lyric and song info text: **Normal**, **Uppercase**, **Lowercase**, **Title Case**, **Sentence Case**, and **Invert Case**.
    - **Smart Fallback**: 'Normal' case respects the default aesthetic of the selected preset (e.g., 'Metal' preset will still default to Uppercase unless overridden).
- **Intro Enhancements**:
    - **Refined Typography**: 'Auto' mode now elegantly displays Title and Artist on separate lines for better readability.
    - **Manual Control**: Toggle Intro text between 'Auto' (metadata) and 'Manual' custom text.
    - **Playlist Logic**: In 'Manual' mode, intro triggers only on the first song; in 'Auto' mode, it triggers on every song.
- **Visual & Rendering**:
    - **Blur Strength Slider**: Fine-tune the intensity of the background blur effect.
    - **Default to Instant**: Transition effect now defaults to 'None' (Instant Cut) for a sharper editing start.
    - **Solid Color Default**: 'Solid Color' background now defaults to pure black.
    - **Info Padding**: New slider to adjust the distance of Song Info text from the screen edges.
    - **JSON Settings**: Render Settings export/import now includes all new typography and text case preferences.
- **Improved UX**:
    - **Shortcut**: Press **D** to quickly toggle the Render Settings panel.
    - **Reset Logic**: Improved 'Reset' button reliability in Render Settings.

## Bug Fixes
- **Render Stability**: 
    - Fixed a brief black screen flash (0.xx sec) at the start of rendered videos.
    - Resolved vertical black line artifacts on default backgrounds.
- **Playlist Rendering**: Fixed 'All Playlist' render scope clickability issues.
- **Playback**: Resolved browser playback issues after a render cycle.
- **Settings Sync**: Fixed synchronization of blur settings between main view and render panel.
- **Dependencies**: Removed unused packages for a cleaner build.


# v2.0.8

## What's New
- **Professional Video Export**:
    - **Full Control**: Customize Resolution (720p, 1080p), Frame Rate (24, 30, 60 FPS), and Quality (Low, Med, High).
    - **Codecs**: Support for **H.264 (MP4)**, **VP9 (WebM)**, and **AV1**.
    - **Aspect Ratios**: Expanded support for social media formats (16:9, 9:16, 4:5, 4:3, 2:1, 21:9, etc.).
    - **Visual Toggles**: Quick toggles for background blur directly in the export panel.
- **User Interface & Experience**:
    - **Header Shortcuts**: Added quick access buttons for **LyricFlow** and **LyricalVision**.
    - **Mobile Optimization**: Fixed viewport height issues (`100dvh`) for a stable native-app feel on mobile browsers.
    - **Layout Improvements**: Swapped Playlist and Timeline/Edit buttons in the header for better ergonomics.
    - **Editor Actions**: Relocated 'Delete' button and added a new 'Close' action for faster slide management.
- **Advanced Render Settings**:
    - **Smart Gradient**: Generate beautiful backgrounds instantly by picking a single color.
    - **Song Info Design**: 
        - **Styles**: New 'Modern + Cover', 'Circle Cover', 'Boxed', and 'Minimal' styles.
        - **Positioning**: 9-point grid positioning system.
        - **Padding**: Adjustable margin scale to keep text safe from edges.
    - **Live Font Preview**: Hover over fonts in the list to see them applied instantly.
    - **Text Animations**: New effects including Bounce, Pulse, Wave, Glitch, Shake, and Typewriter.
- **Enhanced Lyric Control**:
    - **Display Modes**: Options for *Show All*, *Previous-Active-Next*, *Next Only*, and *Active Only*.
    - **Custom Preset**: Auto-saves manual changes to a 'Custom' preset.
    - **'None' Preset**: Option to hide all text and overlays completely.

## Bug Fixes
- **Mobile Viewport**: Fixed issue where address bar would hide bottom controls on mobile.
- **Lyric Display**: Fixed an issue where "Show All" would sometimes truncate lines.
- **UI Stability**: Auto-close behavior for dropdowns and better Render Panel visibility management.
