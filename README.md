<div align="center">
  <img src="public/icon.svg" width="100" />
  <h1>Immersive Audio Player & Lyric Video Maker</h1>
  <p><b>Version 2.4.7</b></p>
</div>

**Immersive Audio Player & Lyric Video Maker** is a powerful all-in-one web tool designed for music lovers and content creators. It combines a distraction-free audio player with a professional-grade timeline editor, allowing you to create stunning, synchronized lyric videos directly in your browser. Whether you want to enjoy your local music library with beautiful visuals or create viral content for TikTok, Instagram, and YouTube, this app delivers high-quality results without watermarks or server uploads.

**Online version** : via [**GitHub Page**](https://dotslashgabut.github.io/audioplayer/) | [**Vercel**](https://immersiveaudioplayer.vercel.app) | [**Netlify**](https://immersiveaudioplayer.netlify.app) | [**Huggingface Space**](https://huggingface.co/spaces/DotSlashGabut/lyric-video-maker)

![Immersive Audio Player Main Screen](screenshot-main-page.jpg)

![Immersive Audio Player Main Screen](screenshot-minimal-mode.jpg)

## Key Features

### 🎧 Advanced Audio Player & Playlist
- **Workspace Drag & Drop**: Drag & drop files directly onto the main player workspace to load them instantly. Supports pairing audio/video with lyric/subtitle/text files even when filenames differ, while automatically prioritizing matching filenames when dropping more than 2 files.
- **Smart Playlist**: Drag & drop multiple files. Intelligently pairs audio/video files with lyric/subtitle files (`.lrc`, `.elrc`, `.lrcx`, `.srt`, `.vtt`, `.ttml`, `.dfxp`, `.xml`, `.applejson`, `.lyricsfile`, `.yaml`/`.yml`, `.srv1`–`.srv3`, `.json`/`.json3`, `.sub`/`.sbv`, `.ass`/`.ssa`, `.smi`/`.sami`, `.audacity`/`.labels`, `.txt`) — prioritizing exact and prefix filename matches first, then falling back to positional pairing for unmatched files.
- **Broad Audio Format Support**: Handles **25+ audio & video formats** including **MP3**, **M4A/M4B/AAC/ALAC**, **FLAC / Ogg FLAC**, **OGG Vorbis / Opus / Speex**, **WAV / RF64**, **AIFF / AIFC**, **WMA / ASF**, **WavPack (`.wv`) / APE / Musepack (`.mpc`) / TTA**, **DSD (`.dsf` / `.dff`)**, and video files (`MP4`, `WebM`, `MKV`, `MOV`, `AVI`). Uses magic-byte binary container parsing to automatically extract metadata, **embedded cover art**, and **embedded lyrics**.
- **Interactive Lyric Timeline**: Each playlist item shows a mini-timeline of lyrics. Click any line to play that specific track starting from that time.
- **Seekbar Time Preview Tooltip & `A–B` Markers**: Hover your mouse or touch/scrub along the GPU-composited player seekbar to preview the exact target timestamp (`MM:SS.mmm` / `HH:MM:SS.mmm`) in a floating tooltip with a live position marker and visual `A–B` loop range ticks.
- **Sorting & Management**: Sort by Filename, Artist, Title, Album (Ascending/Descending), or Shuffle.
- **Repeat & `A–B` Loop Modes (Updated)**: Cycle between **Off**, **Loop One**, **Loop A–B** (loop any custom `[Point A, Point B]` segment set via the seekbar `A`/`B` buttons or `A`/`S` hotkeys), **Play All** (Play playlist once), and **Repeat All** (Loop playlist).
- **Immersive Mode**: UI controls automatically fade out when idle for a distraction-free experience.
- **Minimal Mode Interaction**: Double-click or double-tap anywhere on the screen to quickly exit Minimal Mode.
- **Smart Play/Pause**: Clicking the active track in the playlist toggles Play/Pause.
- **Unified Uploads**: Audio files and lyrics uploaded from the main interface are instantly auto-synced to your active playlist queue.
- **Auto-Load**: Automatically cues the first track for playback when adding new audio files.
- **Export Playlist**: Export your current playlist to `.m3u8` format.

![Playlist Management](screenshot-playlist.jpg)

### 📝 Synchronized Lyrics
- **Multi-Format Support**: Compatible with **27 lyric & subtitle extensions** with content-first auto-detection: `.lrc` / `.elrc` / `.lrcx` (Standard & Enhanced with **newline support**), `.srt`, **`.vtt`** (WebVTT with Word-Level timestamps), **`.ttml` / `.dfxp` / `.xml`** (Word-level precision, `itunes:songPart`, & `ttm:role="x-bg"`), **`.applejson`** (Apple Music syllable/word JSON), **`.lyricsfile` / `.yaml` / `.yml`** (LyricsFile YAML), **`.srv1` / `.srv2` / `.srv3` & `.json3`** (YouTube TimedText & word-level captions), **`.ass` / `.ssa`** (including `\k` / `\kf` / `\ko` karaoke tags), **`.sub` / `.sbv`** (SubViewer & MicroDVD), **`.smi` / `.sami`**, **`.audacity` / `.labels`**, **`.json`**, and **`.txt`** (auto-detects synced cues or loads plain-text verses).
- **Song Part Tags & Background Vocals (`x-bg`)**:
  - **Song Part Headers**: Automatically detects section tags (`[Verse 1]`, `[Chorus]`, `[Bridge]`, `Verse 1:`, `[song-part: ...]`, TTML/AppleJSON/LyricsFile structure metadata) and displays toggleable section badges (`Show` / `Hide`) above lyrics.
  - **Background Vocals (`x-bg`)**: Supports standalone and parent-attached background vocals (`[bg: ...]`, `[x-bg: ...]`, `ttm:role="x-bg"`, Apple `backgroundText`) with word-level karaoke highlighting and three visibility modes: **Auto Show/Hide** (smooth fade-in/out without shifting main lyrics), **Always Show**, or **Always Hide**.
  - **Overlapping Multi-Line Active Highlighting**: Simultaneously highlights overlapping duet or multi-vocal lines across the live player, playlist mini-timeline, and video exports.
- **Auto-Scroll & Centering**: Lyrics scroll automatically and active lines are perfectly centered.
- **Lyric Offset Control**: Fine-tune sync issues with **+0.1s / -0.1s** buttons directly in the player.
- **Click-to-Seek & Copy**: Click any lyric line to instantly jump to that exact time. **Click the active line** to copy its text to the clipboard.
- **Adjustable Font Size & Line Spacing**: Use **+** / **-** hotkeys to adjust current lyric size, **6** / **7** to adjust Prev/Next lyric font size, and **4** / **5** to adjust vertical line spacing on the fly.
- **Visual Presets**: Choose from a wide variety of display styles:
  - **Special Visual Presets ✨ (Expanded — 16 Presets)**: Dedicated modular 60 FPS-ready Canvas 2D layouts with live & offline audio waveform analysis, 6 color themes (**Amber Glow**, **Midnight Blue**, **Mono Noir**, **Sunset Punch**, **Neon Pulse**, and **Custom** hex), **Theme + Blur** or **App Background** compositing, **Use Video as Cover**, deterministic **Layout Seed (`#1–#99999`)** controls (**Sequential**, **Random** `,` hotkey, & **Manual** input), and preset-specific controls:
    - **Classic Card ✨**: Cover art card (**Boxed Card** or **Full Width / Height**) with audio format/sample-rate specs, reactive + static peak waveform bar, timestamp counter, and optional word-swept compact lyrics.
    - **Full Lyrics ✨**: Full-bleed focal-scrolling lyrics with word-level karaoke sweep, optional edge depth blur, Song Part section labels, **Top Track HUD**, and reactive **Bottom Mini Waveform**.
    - **Bubble Game ✨**: Rhythm-game gliding lyric bubbles (`Words` or `Lines` mode, 4 movement directions, customizable **Emoji** list or multiple **Custom PNG / SVG** icon uploads, speech pills, sparkles, and **Game Score & Progress HUD**; auto-recommends 60 FPS).
    - **Kinetik ✨ (New)**: Swiss editorial kinetic typography visualizer with 10 motion families (`mask`, `spring`, `drift`, `slot`, `cascade`), 4 layouts (`asymmetric`, `stack`, `horizon`, `diagonal`), ghost trails, registration crosshairs, and film grain.
    - **Verse Motion ✨ (New)**: Centered atmospheric lyric studio with ambient radial glows, 8 word animations (`rise`, `pop`, `blur`, `slide`, `spin`, `float`, `stretch`, `glitch`), grid backdrop, context cues, word counter, and gradient waveform bars.
    - **Tetris Text ✨ (New)**: Classic arcade Tetris playfield built with falling lyric words instead of blocks, 4 line-clear modes, stepped/smooth gravity, retro palettes (`NES`, `Game Boy`, `Synth`, `CRT Green`), ghost drop previews, scanlines, and cabinet impact shake.
    - **Verso ✨ (New)**: Asymmetric editorial line compositions (`poster`, `split`, `cascade`, `architectural`) with 8 word treatments, 7 kinetic entrances, `x-bg` vocals, and 4 matte audio visualizers (`Horizon Threads`, `Radial Compass`, `Tonal Curtain`, `Silent Pulse`).
    - **Lyric Poster ✨ (New)**: Bold typographic poster visualizer turning each lyric line into a stacked editorial print with 5 color palettes (`Cobalt`, `Plum`, `Paper`, `Pine`, `Tomato`), 6 motions, outline strokes, and bass pulse.
    - **Mochi Lyrics ✨ (New)**: Playful pastel/dark visualizer featuring an expressive blinking mochi mascot with word-synced hops & landing squash, 8 mixed candy word styles, and a rainbow pill bar visualizer.
    - **Kinetic Stage ✨ (New)**: Minimalist dark/paper editorial stage with 8 word styles, 6 animations, vignette & film grain, `x-bg` vocals, and 4 architectural canvas visualizers (`bars`, `grid`, `rings`, `wave`).
    - **Vector Stage ✨**: Procedural motion-design stage with 7 choreography engines (`slit`, `spring`, `ribbon`, `poster`, `elastic`, `orbital`, `glyphs`), damped spring physics, font mixer, and 4 architectural backdrops (`guides`, `contour`, `slices`, `echo`).
    - **Slop Sans ✨ (New)**: Editorial OpenType `calt` + `COLR` visualizer using locally bundled `SlopSans.woff2` to underline English AI clichés with custom underline colors, Light Paper / Dark Ink / Shared themes, Draw-In / Pulse effects, Typewriter animation, and original text underneath.
    - **Sopan Sans ✨ (New)**: Editorial visualizer inspired by `sopansans.clarissabuilds.com` using `SopanSans.woff2` + `soften.js` (`Sopan.find()`) for full-line context-aware Indonesian & English profanity softening with wavy underlines, original word highlighting, and optional strikethrough.
    - **Sawit Sans ✨ (New)**: Parody Indonesian visualizer using `SawitSans.woff2` (v2.0.1) to underline government-criticism phrases with repeating palm-tree lines (`calt` + `COLR`), custom color re-tinting, and crisp `Inter` foreground text rendering.
    - **Kasar Sans ✨**: The reverse of Sopan Sans using `KasarSans.woff2` + `kasar.js` to turn polite Indonesian & English text into context-aware curses and regional puns, with 5 modes (**Balanced**, **Stealth `ss01`**, **Chaos `ss02`**, **Puns Only `ss03`**, and **Flame `ss04`** gradient wave underline).
    - **Custom Context ✨ (New)**: Fully customizable editorial lyric visualizer with **Word / Phrase** and **Characters** mode tabs, custom wordlist & character list, custom word/character replacement pairs (`=>`, `->`, or `=`), optional **Main Context Trigger** words/phrases, optional **Whitelist / Exceptions**, UTF-8 `.txt` file loaders (with full emoji & multi-word phrase support), custom header title, and selectable or uploaded custom fonts.
    - **Shared Contextual Features (Updated)**: All 5 contextual presets (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`, `Custom Context`) support **8 Mark Styles** (**None**, **Underline**, **Highlight**, **Censor**, **Strike**, **Cross**, **Emoji**, and **Image** / SVG with hidden flagged text), **5 Animation / Transition Modes** (`None`, `Fade`, `Slide`, `Typewriter`, and **`Word Sync`** — revealing words one-by-one synced to word timestamps while preserving phrase context), punctuation-aware wrapping & automatic sentence splitting, **Auto-Fit / Fixed Size** typography (including word-wrapped original sub-lines in Fixed Size mode), dark/light contrast-safe UI highlights, and full editorial controls in `RenderSettings.tsx`.
  - **Standard**: Default, Big Text, Big Text (UP), Big Center (UP).
  - **Thematic**: Metal, Kids, Sad, Romantic, Tech, Gothic, Classic Serif, Monospace.
  - **Social**: 
    - **One Line / One Line (UP)**: Minimalist single-line display (Modern TikTok/Reels style).
    - **Slideshow**: Minimalist line-by-line.
    - **Subtitle**: Cinematic bottom-centered text (No song metadata).
    - **Just Video**: Hides text content.
    - **None**: Hides everything (Lyrics, Titles, and Metadata).
  - **Karaoke Styles**: **Neon**, **Glow**, **Bounce**, **Wave**, and **Color/Shape** highlights (Pill, Box, Rounded) with **customizable colors**. Extended with 20+ new word-level effects: **Scale**, **Underline**, **Outline**, **Shadow**, **Gradient**, **Glass**, **Neon Multi**, **Soft Glow**, **3D**, **Emboss**, **Chrome**, **Gold**, **Fire**, **Frozen**, **Rainbow**, **Mirror**, **VHS**, **Retro**, **Cyberpunk**, **Hologram**, **Comic**, **Glitch Text**, **Pulse**, **Breathe**, and **Float**.
  - **Text Animations**: Bounce, Pulse, Wave, Glitch, Shake, Typewriter, Heartbeat, Tada, Jello, and more.
  - **Display Modes**: Control lyric visibility context and **Style Target** (Apply styles to Active Line only or All Lines), including **Current Word Only** (word-by-word focal display with smart syllable grouping, line-only timing interpolation, and non-overlapping `x-bg` call-and-response support). Extended with **Static & Unsynchronized display modes** for unsynced or plain text lyrics:
    - **Static Full Text**: Displays all lines of lyrics statically, auto-scaling font size to fit within the viewport height.
    - **Static Full Text (2 Columns) (New)**: Balances full-text lyrics across Left & Right columns, preferring natural verse or `[Song Part]` breaks near the midpoint.
    - **Compact ( / line, // verse )**: Groups lyrics into paragraphs, joining lines with slashes.
    - **Compact ( , line, . verse + newline )**: Joins lines with commas and groups verses on newlines.
    - **Compact ( . line, . verse + newline ) (New)**: Joins lines with periods and separates verses onto newlines.
    - **Compact ( no symbol, . verse + newline )**: Joins lines with spaces and separates verses with newlines.
- **Offline Auto Timestamp Prediction (Acoustic Forced Alignment) (New)**:
  - **Zero-API Multilingual Unsynced Lyric Alignment**: Turn on **Auto Predict Timestamps** in Render Settings to automatically align plain-text / unsynced lyrics (`.txt`, unsynced `.lrc`, embedded `USLT`) or upgrade line-only lyrics (`+ Word Sync`) with word-level karaoke timestamps directly from the audio's vocal formants, harmonicity, syllabic modulation, stereo center channel, and Viterbi dynamic programming — 100% offline, with a shared LRU acoustic feature cache that survives live slider/offset tweaks without re-decoding audio. Includes multilingual phonetic/syllable weighting for **Latin** (English vs non-English), **CJK/Japanese morae**, **Korean Hangul**, **Thai/Lao/Khmer/Myanmar** (`Intl.Segmenter`), **Devanagari/Indic**, and **Arabic/Hebrew** (harakat & tatweel).
  - **Customizable, Origin-Tracked & Export-Ready**: Choose **Target Scope** (`Unsynced`, `+ Word Sync`, `Force All`), **Audio Profile** (`Auto`, `Music`, `Speech`), **Timing Granularity** (`Word (Karaoke)` / `Line Only`), **Vocal Sensitivity**, **Timing Offset Bias** (applied cleanly after true-timeline word alignment), and **Respect Verse & Section Breaks** (with automatic trailing non-vocal trimming on `+ Word Sync` lines). Applied timestamps record their source audio key (`predictedForAudioKey`) to avoid stale cross-track matches, offer a one-click **Re-Align** button, download as **`.LRC`**, or bake automatically into single/playlist video exports.
- **Full Right-to-Left (RTL) & Bidirectional (BiDi) Script Support (New)**:
  - **Arabic, Hebrew & Mixed RTL/LTR Rendering**: Added a dedicated Unicode BiDi utility (`utils/rtl.ts`) with UAX #9 word reordering (`reorderWordsVisually`), `Intl.Segmenter` grapheme-safe splitting, cursive-safe letter-spacing guards, right-to-left karaoke wipes and `typewriter-reveal-rtl` animation, and mirrored multi-column static reading order across the Web Player, Playlist Editor, Visual Timeline Editor, Canvas 2D renderer, and all **16 Special Visual Presets ✨**.
  - **Automatic Bundled RTL Font Fallback**: Automatically inserts locally bundled **`Noto Sans Arabic`** and **`Open Sans`** fallbacks ahead of generic CSS font families (and preloads them in `preloadFontsForRender`) so Latin-only display fonts render Arabic/Hebrew lyrics cleanly offline and online.
- **AI & Local API Transcription, Audio Censor & Hot Fix (Updated — v2.4.7)**:
  - **Config & Transcription Popup (`Mic` Header Button / `U` & `Shift+U` Hotkeys)**: Dedicated modal to configure and run **Cohere Transcribe 2** (local API), **WhisperX Local** (`v2` async progress polling & `v1` sync OpenAI-compatible), **`speech.cpp`** (`speech serve` local API), **`audio.cpp`** (`audiocpp_server` local API), and **Google Gemini AI** — complete with API health indicator, **microphone recording** (mono PCM WAV), file drop override, synced word/line click-to-seek preview (with filter search + quick clear `×` button), `Raw JSON` tab, one-click **`Hot Fix`** & **`Orig TS`** restore (whitespace cleanup, empty word merge, overlap trim, monotonic gap fill), universal **`Import Sub / JSON`** (`.lrc`, `.elrc`, `.srt`, `.vtt`, `.ass`, `.ttml`, `.xml`, `.sub`, `.txt`, app/Apple JSON, and Raw ASR JSON), line-break rules (`Line Pause`, `Max Words`, `Break at "."`, `Break at ","`), and `Apply Lyrics to Player` / `Load Audio + Lyrics`.
  - **Audio Censor & Custom SFX Export Tab (`Shift+U`) (New — v2.4.7)**: Dedicated offline Web Audio DSP tab to mute, beep, noise, siren, radio-squelch, vinyl-scratch, muffle, or replace specific word blocks with **Custom Sound(s)** or **Multi-Sound (Random)** pools — matching words via **Custom Context** rules (with bidirectional **`From Render` / `To Render`** sync + **`+Manual`** wordlist merge), **Sopan Sans**, **Kasar Sans**, **Slop Sans**, **Sawit Sans**, or **Manual Click**. Features clickable word-block preview, `Auto-scroll` / `Line ts` / `Word ts` / `Hot Fix` / `Orig TS`, live **Original vs Censored** preview player, **Export Audio (.wav)**, **Load Audio + Lyrics** to player, and **`Custom Audio (Censor)`** + **`Include Manual Word Blocks (Visual)`** toggles in **Render Settings** to bake censored audio into **WebCodecs**, **FFmpeg**, and **MediaRecorder** video exports and reflect manual word blocks visually across all 5 contextual presets.
  - **`audio.cpp` Local Server Support (New)**: Full integration with `audiocpp_server` (`GET /v1/models` live ASR/Align model discovery, `POST /v1/audio/transcriptions/details` with automatic fallback to `/v1/audio/transcriptions`, `POST /v1/audio/alignments` Forced Alignment with optional **≤ 90s batched alignment** for Qwen3 safety, automatic client-side 16-bit mono WAV conversion & configurable chunking up to `300s`, 37 languages, `speaker_turns`, `start_sample`/`end_sample` JSON parsing, `Keep audio.cpp segments`, custom Advanced options JSON, and optional in-memory `Authorization: Bearer` API key).
  - **`speech.cpp` Local Server Support (New)**: Full integration with `speech serve` (`GET /v1/models` live capability probe, automatic client-side 16-bit mono WAV resampling & 24 MB chunk stitching for files up to 250 MB, 37 languages, **VAD Chunking** via `silero-vad`, `transcript_mode`, `beam`/`greedy` decoding, `verbose_json` word timestamps, speaker `diarize`, `noiseReduction`, custom `prompt` & `keywords[]`, and one-click `speech serve --cors-origin` CLI command copy).
  - **Google Gemini & Security Hardening**: Defaults to **`gemini-flash-lite-latest`** (with `gemini-flash-latest`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`, custom model ID override, and live **Refresh Models** via `x-goog-api-key` header). All API keys (`Gemini`, `Cohere`, `speech.cpp`, `audio.cpp`) are kept strictly in memory only and never saved to `localStorage` or production bundles.
  - **Cohere Transcribe 2 & WhisperX Local**: Supports Cohere Transcribe & Forced Align (`POST /models/switch`, 14 languages, `10ms`/`80ms`, `X-API-Key`, abort) and WhisperX Transcribe/Translate (model cache detection, device/precision/batch size, word alignment, auto-fallback, and optional speaker diarization with in-memory HF token).
  - **Playlist Editor Controls**: Keeps the quick **API Key** form alongside synced **Provider**, **Model**, **Mode / VAD**, **Language** (for Forced Align), live **Online / Offline** status check button, and per-track **`Hot Fix`** & **`Restore Original TS`** buttons right next to **AI Sync Transcribe** — with zero 20MB limit or internet requirement when using local APIs.
  - **Mixed-Language Support**: Expertly handles code-switching (e.g., K-Pop, J-Pop with English) and preserves native scripts (No forced transliteration).
  - **Line/Word**: Use **Line** for standard formats, and **Word** for precise karaoke highlighting (Enhanced).
- **Import Lyrics / Raw Transcription JSON**: Paste, drag & drop, or browse files in the **Playlist Editor** or **Transcription Popup** to auto-detect and import raw transcription JSON (**Cohere Transcribe 2**, **WhisperX v1/v2**, **`speech.cpp`**, **`audio.cpp`**, **Gemini**) as well as common lyrics/subtitle formats (**LRC**, **eLRC**, **SRT**, **WebVTT**, **TTML**, **Apple JSON**, **LyricsFile YAML**, **ASS/SSA**, **YouTube SRV1–3 / JSON3**, **SAMI**, **TXT**). Also supported automatically when uploading or dropping `.json`/`.txt` files.
- **Export Lyrics & Audio (WAV)**: Save your transcribed or edited lyrics as `.lrc` (Standard or **Enhanced/Karaoke**), `.srt`, `.vtt` (Standard or **Karaoke**), `.ttml`, `.json`, or `.txt` files, or export any track's audio directly as 16-bit PCM **`.wav`** via the **`WAV`** button next to `JSON` in the Playlist Editor (instant passthrough for existing `.wav` files, automatic Web Audio decoding & WAV encoding for MP3/FLAC/M4A/OGG/MP4/WebM).
- **Online Lyric Search**: Built-in search engine to find and download synchronized lyrics from **LRCLIB** with a single click. **Netease** and **Musixmatch** (maybe not working).
- **Manual Management**: Manually load external `.lrc` / `.srt` files or clear existing lyrics for any track.
- **Embedded Cover Art & Lyrics Extraction**: Zero-dependency magic-byte binary parsers (`utils/embeddedCover.ts` & `utils/embeddedLyrics.ts`) automatically read embedded front cover art, metadata, and lyrics on import across:
  - **MP3 & ID3v2.2–v2.4**: `APIC` / `PIC` cover art and `USLT` / `SYLT` lyrics (including leading-ID3 FLAC/WAV files).
  - **M4A / M4B / ALAC**: MP4 `covr` artwork and `©lyr` / `©nam` / `©art` / `©alb` atoms.
  - **FLAC & Ogg FLAC**: Metadata block type 6 `PICTURE` and `VORBIS_COMMENT` (`LYRICS`, `UNSYNCEDLYRICS`, `SYNCEDLYRICS`).
  - **OGG Vorbis / Opus / Speex**: Streams OGG pages up to 64 MB for `METADATA_BLOCK_PICTURE`, `COVERART`, and Vorbis Comment lyrics without truncation.
  - **WAV / RF64 / BW64 & AIFF / AIFC**: Walks RIFF/FORM chunks (skipping multi-GB PCM `data` chunks) for `id3 `, `LIST INFO`, `NAME`, and `AUTH` tags.
  - **WMA / ASF, DSD (`.dsf` / `.dff`), & APEv2 (`.wv`, `.ape`, `.mpc`, `.tta`)**: `WM/Picture`, `WM/Lyrics`, DSD ID3 chunks, and APEv2 `Cover Art (Front)` + lyrics tags.
  - **Reload Button**: Re-extract embedded lyrics at any time using the ↻ button in the playlist.

### 🎬 Professional Visual Timeline Editor
 Create complex visual stories synchronized to your music.
- **Multi-Track Layering**:
  - **2 Visual Tracks**: Layer videos and images (Background + Overlay).
  - **2 Audio Tracks**: Layer sound effects or secondary audio.
- **Full Editing Suite**:
  - **Undo/Redo** (Ctrl+Z / Ctrl+Y): Never worry about mistakes.
  - **Copy/Cut/Paste** (Ctrl+C / Ctrl+X / Ctrl+V): Duplicate slides easily.
  - **Snapping**: Clips snap to each other, lyric timestamps, grid lines, and playhead for pixel-perfect timing.
  - **Video Looping**: Automatically loops video clips when extended beyond their original duration.
- **Advanced Selection**:
  - **Drag Selection**: Click and drag on the timeline background to interpretively select multiple clips.
  - **Shift + Click** for range selection.
  - **Ctrl + Click** for multi-selection.
- **Precise Control**:
  - **Arrow Keys**: Nudge selected clips by 0.1s.
  - **Lyric Navigation**: Click any lyric block on the timeline to jump the player to that exact time.
  - **Volume Mixing**: Independent mute/volume control for every video and audio clip on the timeline.
  - **Playback Speed**: Precise manual control for playback rate (0.25x - 2.0x) on individual video and audio clips.
- **Visual Effects**:
  - **Background Blur**: Toggle between 'Sharp' and 'Blur' for background media.

![Timeline Editor](screenshot-timeline.jpg)

### 🎥 Content Creation & Export
- **Flexible Render Settings**:
  - **Render Engine**: 
    - **Browser Recorder**: Fast, real-time capture.
    - **WebCodecs (New)**: Hardware-accelerated rendering for maximum speed and performance.
    - **FFmpeg WASM**: Professional frame-by-frame rendering (No dropped frames).
  - **Resolution**: 720p / 1080p.
  - **Frame Rate**: Support for **24, 30, and 60 FPS**.
  - **Quality**: Adjustable bitrate presets (**Low, Med, High**).
  - **Visual Toggles**: Quick toggle for **Background Blur** with **Adjustable Blur Strength** directly in the export panel.
  - **Codecs**: Full control over output format, supporting **H.264 (MP4)**, **VP9 (WebM)**, and **AV1** (where supported).
- **Aspect Ratios**: 
  - **16:9** (Landscape - YouTube)
  - **9:16** (Vertical - TikTok/Reels)
  - **1:1** (Square - Instagram)
  - **4:5** (Portrait - Instagram Feed)
  - **3:4** (Portrait - Standard)
  - **4:3** (Landscape - Classic TV)
  - **2:3** (Portrait - Digital Photography)
  - **3:2** (Landscape - Classic Photo)
  - **2:1** (Landscape - Panoramic)
  - **20:9** (Landscape - Modern Mobile, Cinematic)
  - **21:9** (Landscape - Ultra Widescreen)
  - **1:2** (Vertical - Split Screen)
- **Rendering Scope & A–B Time Range**:
  - **Full Song or Batch Playlist**: Export the current song or batch-render the entire playlist queue.
  - **Render Time Range (`A - B`)**: Trim and export a specific `[Point A, Point B]` clip segment in Current Song mode using an interactive draggable `A`–`B` timeline bar, **Set A** / **Set B** playhead capture buttons, one-click **`A-B`** sync from the player's active `A–B` loop markers, click-to-seek badges, and millisecond-accurate timecode inputs (`MM:SS.mmm` / `HH:MM:SS.mmm`) — supported across **MediaRecorder**, **WebCodecs**, and **FFmpeg WASM**.
  - **Single-Frame Canvas Image Capture**: Click the **Camera** icon next to the Export Video button in the player footer (or press **`E`**) to instantly capture and download a full-resolution `.png` snapshot (`720p` / `1080p` in your selected aspect ratio) of the rendered Canvas frame at the current seekbar timestamp — complete with active visualizers, Special Visual Presets, 3D backgrounds, timeline video frames, and overlays.
- **Settings Management & Aesthetic Score Analyzer (Updated)**:
  - **Smart Randomizer & Live Aesthetic Score (`0–100`, Grade `S`–`D`)**: Evaluates your visual configuration in real time across **WCAG Contrast & Readability** (aligned directly with `canvasRenderer`'s effective highlight presets, alpha-composited translucent boxes/gradient stops, and `karaoke-smooth-white` overrides), **Color Harmony**, **Typography & Hierarchy**, and **Layout & Motion Balance** (primary + secondary lyric zone collision checks). Choose between **Smart ✨** (28-candidate harmonious tournament), **Balanced** (14-candidate creative mix), or **Chaos** randomization modes, inspect diagnostic tips, or click **Boost Aesthetic Score** to search 40 candidates for an even higher-scoring look.
  - **JSON Import/Export**: Backup, share, or restore your exact render configurations (including custom fonts, colors, timestamp prediction options, and Special Preset layouts/seeds) with a single click.
  - **Reset to Defaults**: Improved reset functionality to verify and clear all custom font selections and return to factory defaults.
- **Audio Visualization**:
  - **Live & Export**: Real-time frequency analysis that works in the player AND is baked into your exported videos (WebCodecs/FFmpeg).
  - **Visualizer Types**: **Bars**, **Wave**, **Waveform (Filled)**, **Spectrum**, **Spectrogram**, **Stereo Field**, **Circular**, **Pulse Ring**, and **Particles**.
  - **Customization**: Full control over Position (Bottom, Center, Full), Colors (Gradient, Rainbow, Accent), Opacity, and Sensitivity.
- **Advanced Backgrounds**:
  - **Timeline Media**: Use your custom images and videos from the timeline.
  - **Custom Image**: Direct support for single custom background images.
  - **Smart Gradient**: Generate beautiful gradients from a single color.
  - **Custom Gradient**: Manually define complex linear gradients.
  - **Solid Color**: Simple, clean backgrounds.
  - **Gradient Overlay**: Optional bottom-up fade for better text readability.
  - **Real Color Media**: Toggle to disable the default dark dimming overlay, allowing background visual colors to pop.
  - **Three.js 3D Background (New)**: 15 fully animated, WebGL-powered 3D scenes — **Stars**, **Cubes**, **Waves**, **Particles**, **Galaxy**, **DNA Helix**, **Aurora**, **Matrix**, **Nebula**, **Rings**, **Tunnel**, **Warp**, **CyberGrid**, **Vortex**, and **Crystals** — with customizable color, speed, and cinematic auto-camera movement. Fully composited into video exports.
- **Lyric Display Control**:
  - **Modes**: Show All, Prev & Next (Centered), Current & Next, Current Line Only, **Current Word Only (New)**, or Static / Compact layouts (including **2-Column Static Full Text**).
  - **Visibility**: Toggle Lyrics, Title, Artist, Cover Art, and Intro overlays independently.
  - **Intro Overlay**: 
    - **Modes**: Toggle 'Auto' (MetaData triggers on every song) or 'Manual' (Custom text triggers only on first playlist song).
- **Typography & Visual Effects**:
  - **Font Freedom (71 Bundled Google Fonts + 4 Contextual OpenType Fonts)**: Huge self-hosted library of **71 locally bundled WOFF2 Google Font families** (`739` subsets — including all Special Visual Preset fonts such as **Instrument Serif**, **Syne**, **Big Shoulders Display**, **Unbounded**, **Bagel Fat One**, **Fredoka**, **DM Mono**, **DM Sans**, **Fraunces**, **IBM Plex Mono**, OS-equivalent fonts **Tinos**, **Gelasio**, and **Courier Prime**, plus upgraded **`Inter` 200–900** variable weights, CJK/Arabic/Devanagari — 100% offline-ready and selectable directly in the main `FontSelector` dropdown with zero startup CDN requests), plus **4 bundled contextual OpenType WOFF2 fonts** (**Slop Sans**, **Sopan Sans**, **Sawit Sans**, **Kasar Sans**), **Custom Font Upload**, and **Individual Google Font** loading for separate elements.
  - **Text Styling**: Controls for alignment, vertical position (**adjustable Top/Bottom margins**), **Current Font Size**, dedicated **Prev / Next Font Size** (with optional **Auto** proportional sync toggle), **Current Line Height**, **Line Spacing (Prev / Curr / Next)** vertical gap control, and color — synchronized across both live Web View and Video Export.
  - **Text Transformations**: **Uppercase**, **Lowercase**, **Title Case**, **Sentence Case**, and **Invert Case** overrides.
  - **Effects Library**: 
    - **Text Effects**: Shadow, Glow, Neon, 3D Pop, Glitch, Retro, and more.
    - **Animations**: Pulse, Bounce, Wave, Shake, Typewriter, Heartbeat, Flash, Spin, and more.
    - **Transitions**: Smooth Fade, Slide, Zoom, Flip, Motion Blur, Spiral, Shatter, and **None** (Instant Cut).
- **Song & Channel Info Customization**:
  - **Positioning**: 9-point grid automatic positioning (Top-Left to Bottom-Right).
  - **Song Styles**: Classic (Detailed), Modern + Cover, Circle Cover, Boxed Cover, Minimal (Text Only).
  - **Channel Styles**: Classic, Modern, Minimal, Logo Only (**SVG Support**), Boxed.
  - **Typography Control**: Custom Font Family, Weight (**Bold**), Style (**Italic**), and **Custom Color** for both Channel and Song Info.
  - **Padding**: Fine-tune margin from screen edges for both **Song Info** and **Channel Info** (Visible in Minimal Mode).
- **Smart Overlays**: Automatically generates metadata overlays for "Now Playing" visuals.
- **Dynamic Blur**: Apply real-time Gaussian-style blur to background images or videos for better lyric readability.
- **High-Fidelity Rendering**: Native **Canvas 2D** rendering allows for pixel-perfect text at any frame rate.

![Render Settings Panel](screenshot-render-settings1.jpg)

![Render Settings Panel Output Settings](screenshot-render-settings2.jpg)

![Export Interface](screenshot-render.jpg)

### 🛠 Technical Architecture
- **Dual Rendering Engine**: 
  - **MediaRecorder (Real-time)**: Captures the canvas stream in real-time. Fast for simple exports.
  - **WebCodecs API**: Uses the modern `VideoEncoder` API to access hardware encoding capabilities directly from the browser, offering a middle-ground between speed and quality.
  - **FFmpeg WASM (Offline/High-Quality)**: Client-side video encoding using FFmpeg compiled to WebAssembly. Supports frame-by-frame rendering for perfect synchronization and higher bitrates, regardless of computer speed.
  - **Robust Path Discovery**: Automatically probes multiple local paths (Absolute, Relative, BaseURL, Origin) to find core binaries in any hosting environment.
  - **Binary Integrity**: Uses binary signature verification (`\0asm` check) to prevent application-level redirects from being mistaken for valid assets.
  - **Offline Persistence**: Leverages PWA Service Workers with an expanded 50MB cache limit to ensure professional rendering is available anywhere.
  - **Smart Fallback**: Automatically switches between Multi-threaded (SharedArrayBuffer) and Single-threaded cores based on browser capabilities and server headers (COOP/COEP).
- **Typography Engine**:
  - **Self-Hosted WOFF2 Fonts, Unicode Preloader & Auto CDN Fallback**: All **71 built-in Google Font families** (`739` `.woff2` subsets) are bundled locally in `public/fonts/` with offline-first loading across all **Special Visual Presets ✨**, OS-font-equivalent defaults (**Tinos**, **Gelasio**, **Courier Prime**), automatic skipping of built-in Windows/macOS/Linux OS fonts from CDN requests, on-demand Workbox `CacheFirst` caching for CJK unicode-range slices, automatic character-aware preloading (`preloadFontsForRender`) before Canvas snapshots and video exports, automatic bundled RTL fallback (`Noto Sans Arabic` / `Open Sans`) via `utils/rtl.ts`, and automatic per-family fallback to **Google Fonts CDN** whenever any local `.woff2` file is missing or deleted.
- **Rendering Pipeline**: Highly optimized **Canvas 2D** pipeline. Text rendering is handled natively by the browser, ensuring perfect clarity. Advanced effects (Fire, VHS, etc.) are simulated in Canvas to match CSS visuals during export.
- **OffscreenCanvas & Worker Ready**: The application structure decouples rendering logic, preset metadata (`utils/presetDefinitions.ts`), and pure render option helpers (`utils/renderConfigOptions.ts`) from React UI components (`utils/canvasRenderer.ts`), eliminating circular module dependencies and supporting `OffscreenCanvas`, Web Workers, and standalone headless testing.
- **WebGPU Note**: While not currently used, the modular design allows for a hybrid approach in the future (e.g., using WebGPU for background visualizers while keeping Canvas 2D for crisp text overlays).

## Related Tools & Open-Source Projects

### Companion & Portable Tools
- **[LyricsEditor](https://dotslashgabut.github.io/lyricseditor/)** ([GitHub](https://github.com/dotslashgabut/lyricseditor)): Browser-based word-level lyrics & subtitle editor for LRC, Enhanced LRC, SRT, VTT, and TTML.
- **[LyricalEditorPlus](https://dotslashgabut.github.io/lyricaleditorplus/)**: Universal lyrics/subtitle editor & AI-powered lyrics generator.
- **[Cohere Transcribe 2 — Portable for Windows](https://github.com/dotslashgabut/CohereTranscribe2-Windows-Portable)**: Isolated, ready-to-run Windows portable local API & WebUI package for Cohere Transcribe 2 ASR and forced alignment.
- **[WhisperX Studio WebUI — Portable for Windows](https://github.com/dotslashgabut/WhisperX-Studio-WebUI-Windows-Portable)**: Ready-to-run Windows portable WebUI & local API wrapper for WhisperX transcription, alignment, and speaker diarization.

### AI Transcription & Local Speech Engines
- **[OpenAI Whisper](https://github.com/openai/whisper)**: General-purpose multilingual speech recognition model family.
- **[WhisperX](https://github.com/m-bain/whisperX)**: Fast automatic speech recognition with word-level timestamps & speaker diarization.
- **[Cohere Transcribe 2](https://huggingface.co/CohereLabs/cohere-transcribe-2.0)** ([Collection](https://huggingface.co/collections/CohereLabs/cohere-transcribe-20-6b16b2caa6e51ed5b803b472) · [Tech Report](https://github.com/Cohere-Labs/cohere-transcribe-2.0-tech-report)): Open-weight multilingual ASR & forced-alignment model family (`2.0` & `2.0-nano`).
- **[speech.cpp](https://github.com/nyosegawa/speech.cpp)**: Pure C++ (`ggml`) local speech recognition, TTS, and Silero VAD engine with OpenAI-compatible `speech serve`.
- **[audio.cpp](https://github.com/0xShug0/audio.cpp)**: Pure C++ (`ggml`) local audio AI engine & `audiocpp_server` for ASR, forced alignment, VAD, and TTS.

### Video Rendering, 3D & Media Libraries
- **[FFmpeg WASM](https://github.com/ffmpegwasm/ffmpeg.wasm)**: Pure WebAssembly / JavaScript port of FFmpeg powering offline frame-by-frame video export.
- **[mp4-muxer](https://github.com/Vanilagy/mp4-muxer)**: Lightweight browser MP4 muxer powering hardware-accelerated WebCodecs video export.
- **[Three.js](https://github.com/mrdoob/three.js)**: WebGL 3D library powering the 15 animated 3D background scenes.
- **[jsmediatags](https://github.com/aadsm/jsmediatags)**: Media tag reader for audio metadata extraction.

### Contextual OpenType Fonts
- **[Slop Sans](https://github.com/context-dot-dev/slopsans)**: OpenType `calt` + `COLR` font highlighting English AI clichés.
- **[Sopan Sans](https://github.com/clarsbyte/sopan-sans)**: Context-aware Indonesian & English profanity softening font & `soften.js`.
- **[Sawit Sans](https://github.com/nairkivm/sawit-sans)**: OpenType `calt` + `COLR` parody font for Indonesian editorial visuals.
- **[Kasar Sans](https://share.rasyidanaf.com/p/kasar-sans-v4-pub_ca2a65338da84af3a8275cc8dd4cd385/)**: Context-aware Indonesian & English reverse of Sopan Sans (`KasarSans.woff2` + `kasar.js`) with Balanced, Stealth (`ss01`), Chaos (`ss02`), Puns Only (`ss03`), and Flame (`ss04`) modes.

## Keyboard Shortcuts

| Key | Function |
| :--- | :--- |
| **N** | Play Next Song |
| **B** | Play Previous Song |
| **Space** | Play / Pause |
| **V** | Stop & Reset (Jumps to Point A when Loop A–B is active) |
| **A / S** | Set Point A / Set Point B at Current Playback Time |
| **.** | Clear A–B Loop Points |
| **Arrow Left / Right** | Rewind / Forward 5s (Player) OR Nudge Slide (Editor) |
| **Ctrl/Cmd + Arrow Left / Right** | Fine Rewind / Forward 1s (Player) |
| **Arrow Up / Down**| Navigate Playlist Tracks (Playlist) OR Scroll Lyrics (Player) |
| **Ctrl/Cmd + Arrow Up / Down** | Seek to Previous / Next Lyric Line |
| **M** | Toggle Mute |
| **R** | Cycle Repeat Mode (Off -> Loop One -> Loop A–B -> Play All -> Loop All) |
| **J / Shift + J** | Next / Previous Visual Preset |
| **+ / -**| Increase / Decrease Current Lyric Font Size |
| **6 / 7** | Decrease / Increase Prev & Next Lyric Font Size |
| **4 / 5** | Decrease / Increase Lyric Line Spacing |
| **X** | Split Clip at Playhead (Timeline Editor) / Toggle Highlight Effect (Player) |
| **Z** | Cycle Next Highlight Effect |
| **H** | Toggle UI Auto-Hide Inhibit |
| **G** | Cycle Lyric Display Mode |
| **C** | Cycle Text Case |
| **L** | Random Settings (Generate Aesthetic-Scored Style) |
| **,** | Randomize Layout Seed (Seeded Special Visual Presets) |
| **Q** | Toggle Lyric Visibility Mode: Default / Auto |
| **T** | Open/Close Timeline Editor |
| **U / Shift + U** | Open/Close Config & Transcription / Jump to Audio Censor Tab |
| **D** | Toggle Render Settings Panel |
| **P** | Toggle Playlist Panel |
| **I** | Toggle Header Info |
| **Y** | Toggle Player Controls |
| **O** | Toggle Minimal Mode |
| **K** | Toggle Shortcut Info Overlay |
| **F** | Toggle Fullscreen *(Note: may be blocked if a browser dialog is open — use **F11** or **Fn+F** for native browser fullscreen instead)* |
| **1** | Load Audio / Video File |
| **2** | Load Lyrics / Subtitle File |
| **\` / ~** | Load Audio/Video + Lyrics / Subtitles Together (Multi-select) |
| **3** | Load Font File |
| **8** | Decrease UI Scale (Zoom UI) |
| **9** | Increase UI Scale (Zoom UI) |
| **0** | Reset UI Scale to 100% |
| **Delete** | Remove selected Playlist Item or Visual Slide |
| **Ctrl + Z / Y** | Undo / Redo (Editor) |
| **Ctrl + C / X / V** | Copy / Cut / Paste (Editor) |
| **Escape** | Abort Video Rendering / Close Modal |
| **Enter** | Confirm Dialog Action |
| **E** | Capture Image at Current Seekbar Time |
| **Ctrl/Cmd + Shift + E** | Export / Render Video |

### Mouse & Touch Gestures
| Action | Function |
| :--- | :--- |
| **Hover / Touch Seekbar** | Preview target timestamp tooltip on seekbar |
| **Double Click / Tap** | Toggle Minimal Mode (O) |
| **Click Lyric Line** | Seek to that timestamp |
| **Click Active Lyric** | Copy lyric text to clipboard |
| **Drag Timeline** | Select multiple clips (Editor) |
| **Shift + Click** | Range Selection (Editor) |
| **Ctrl + Click** | Multi-Selection (Editor) |


## Installation

This application is built with React + Vite and requires **Node.js** to run.

1.  **Prerequisites**: Install **Node.js** (LTS version recommended).
2.  **Install Dependencies**:
    ```bash
    npm install
    ```
3.  **Start the Server**:
    ```bash
    npm run dev
    ```
4.  **Launch**: Open the URL shown in your terminal (usually `http://localhost:5173`) in Chrome or Edge.

## Configuration (Optional)

 To use the **AI Transcription** feature, you can use a local API (**Cohere Transcribe 2**, **WhisperX Local**, **`speech.cpp`**, or **`audio.cpp`**) or **Google Gemini** (cloud).

 **Option A — Local API (No Internet / No 20MB Limit)**:
 - **Cohere Transcribe 2**: Start your local server (default `http://127.0.0.1:8000`, optional `X-API-Key`).
 - **WhisperX Local**: Start your local server (default `http://127.0.0.1:8765`, supports `v2` async progress & `v1` sync).
 - **`speech.cpp` (`speech serve`)**: Start your local server with CORS enabled (default `http://127.0.0.1:8080`, e.g., `speech serve cohere-transcribe-2.0-nano silero-vad --host 127.0.0.1 --port 8080 --cors-origin http://localhost:5173`).
 - **`audio.cpp` (`audiocpp_server`)**: Start your local server with `"cors_origins": "*"` in `server.json` (default `http://127.0.0.1:8080`, e.g., `audiocpp_server.exe --config server.json`, optional `Authorization: Bearer` API key).
 - Select the provider in the **Mic** header popup or **Playlist Editor**, and click **Status** to verify Online/Offline connectivity.

 **Option B — Google Gemini (Cloud)**:
 1.  Get a free API Key from [Google AI Studio](https://aistudio.google.com/app/apikey).
 2.  Create a file named `.env.local` in the root directory and add (used for local `npm run dev` only; never bundled into production builds):
     ```env
     GEMINI_API_KEY=your_api_key_here
     ```
     _Alternatively, enter your API Key directly in the **Mic** header popup or the **Key** icon in the Playlist Editor (kept in memory only; never saved to `localStorage`)._
 3.  Click **Refresh Models** in the popup to pull the latest active Gemini models (default: `gemini-flash-lite-latest`).


## How to Use

1. **Build a Playlist**: 
    - Click **"Add Audio & Lyrics"** in the Playlist panel.
    - Select multiple audio files (MP3, M4A, FLAC, OGG, OPUS, WAV) and lyric files at once. The app will pair them automatically.
    - **Embedded lyrics** are extracted automatically from all supported formats on import.
2. **Design Visuals**: 
    - Press **T** to open the Timeline.
    - Drag & Drop media or use "Import Media".
    - Use **Ctrl+C / Ctrl+V** to duplicate sequences.
3. **Export Video**:
    - Choose your resolution and aspect ratio (e.g., **9:16** for TikTok).
    - Click the **Video Camera** icon.
    - Wait for the render to complete (Video plays in real-time).

---

## Panduan Pengguna (Bahasa Indonesia)

### Fitur Utama Baru
- **Audio Censor & Ekspor Audio Kustom + Override Audio Video (Baru — v2.4.7)**: Tab baru **`Audio Censor`** di popup **Config & Transcription** (`U` / `Shift+U`) untuk menyensor atau mengganti blok kata tertentu dalam audio secara 100% lokal (Web Audio API) menjadi **Blank / Mute**, **Censor Beep (1kHz)**, **Static Noise**, **Siren Alarm**, **Radio Squelch**, **Vinyl Scratch**, **Low Tone Bleep**, **Muffle / Duck**, **Custom Sound(s)**, hingga **Multi-Sound (Random)**. Mendukung pencocokan kata berbasis preset **Custom Context** (lengkap dengan sinkronisasi dua arah **`From Render` / `To Render`** + opsi **`+Manual`**), **Sopan Sans**, **Kasar Sans**, **Slop Sans**, **Sawit Sans**, maupun klik manual per kata. Dilengkapi tombol **`Import Sub / JSON`** (`.lrc`, `.elrc`, `.srt`, `.vtt`, `.ass`, `.ttml`, `.xml`, `.json`, `.txt`), tombol hapus cepat **`×`** pada filter pencarian preview, tombol cepat **`Hot Fix`** & **`Orig TS`** (tersedia juga di tiap track `Playlist Editor` di sebelah kanan **AI Sync Transcribe**), tombol ekspor audio **`WAV`** di sebelah kanan tombol `JSON` pada `Playlist Editor` (mendukung ekspor `.wav` langsung maupun konversi otomatis ke 16-bit PCM WAV), animasi/transisi baru **`Word Sync`** pada semua 5 preset kontekstual (menampilkan kata demi kata tepat sesuai timestamp), **Export Audio (.wav)**, **Load Audio + Lyrics** ke player, serta toggle **`Custom Audio (Censor)`** & **`Include Manual Word Blocks (Visual)`** di **Render Settings** agar audio hasil sensor otomatis dipakai saat ekspor video (**WebCodecs**, **FFmpeg**, dan **MediaRecorder**) dan blok kata manual ikut ditandai secara visual di seluruh 5 preset kontekstual.
- **Preset Custom Context ✨ & 8 Mark Styles untuk Semua Preset Kontekstual (v2.4.6)**: Menambahkan preset ke-16 **Custom Context ✨** (mode `Word / Phrase` & `Characters`, `Main Context Trigger`, `Whitelist / Exceptions`, load `.txt` UTF-8 + emoji, dan pilihan font kustom) serta 8 gaya penanda (**None**, **Underline**, **Highlight**, **Censor**, **Strike**, **Cross**, **Emoji**, dan **Image / SVG**) untuk seluruh 5 preset kontekstual (`Slop Sans`, `Sopan Sans`, `Sawit Sans`, `Kasar Sans`, `Custom Context`).
- **4 Special Visual Presets ✨ Kontekstual Baru: Slop Sans, Sopan Sans, Sawit Sans & Kasar Sans (v2.4.5)**: Dibangun di atas engine modular bersama `specialPresets/contextSansCore.tsx` lengkap dengan 4 font OpenType `calt`/`COLR` lokal (`public/fonts/slop-sans/`, `sopan-sans/`, `sawit-sans/`, `kasar-sans/`):
  - **Slop Sans ✨**: Menggarisbawahi frasa klise AI bahasa Inggris langsung dari aturan OpenType `calt` `SlopSans.woff2`.
  - **Sopan Sans ✨**: Memperhalus kata kasar (ID/EN) secara kontekstual sesuai `sopansans.clarissabuilds.com` menggunakan `SopanSans.woff2` + `soften.js` (`Sopan.find()` penuh satu baris sehingga konteks tetap akurat di Canvas 2D/export video).
  - **Sawit Sans ✨**: Font parodi Indonesia `SawitSans.woff2` (v2.0.1) yang menandai kritik ke pemerintah dengan garis barisan pohon sawit (`calt` + `COLR`) dan render teks `Inter` bersih tanpa glitch huruf bertumpuk.
  - **Kasar Sans ✨**: Kebalikan dari Sopan Sans (`KasarSans.woff2` + `kasar.js`) dengan 5 mode: **Balanced**, **Stealth (`ss01`)**, **Chaos (`ss02`)**, **Puns Only (`ss03`)**, dan **Flame (`ss04`)** (underline gradien oranye → merah).
  - **Pengaturan Lengkap di `RenderSettings.tsx`**: Pilihan tema (**Light Paper** `#fcf5e6`, **Dark Ink** `#111014`, **Shared**), warna underline kustom (color picker + swatches), animasi **None / Fade / Slide / Typewriter** (kecepatan & kursor berkedip), efek garis **Instant / Draw-In / Subtle Pulse**, slider ukuran **Main Line Size** & **Original Text Size**, opsi **Show Original Text**, **Show Original in Main Line**, **Highlight Changed Words**, **Strikethrough Original Words** (Sopan/Kasar), **Only Show When Changed**, pemenggalan baris & pemisahan kalimat otomatis sadar tanda baca (`.` `!` `?` `;` `,`) untuk baris percakapan/transkripsi panjang (`Sawit Sans` memprioritaskan `.` lewat `keepCommaTogether`), serta tampilan kosong informatif saat lirik belum dimuat atau masih *unsynced* (tanpa teks contoh).
- **Shortcut `Shift + J` untuk Preset Sebelumnya (Baru — v2.4.5)**: Kebalikan dari tombol **`J`**, tekan **`Shift + J`** untuk berpindah ke urutan visual preset sebelumnya (atas) dengan *wrap-around* otomatis dan sudah diperbarui di modal **Keyboard Shortcuts**.
- **Integrasi Local API `audio.cpp` (`audiocpp_server`) (v2.4.4)**: Dukungan penuh **`audio.cpp`** (`http://127.0.0.1:8080`) sebagai provider transkripsi & *forced alignment* lokal ke-5 (mendukung `/v1/models` live discovery, `/v1/audio/transcriptions/details` dengan fallback otomatis ke `/v1/audio/transcriptions`, `/v1/audio/alignments` + **batched `≤ 90s` alignment** untuk batas Qwen3, konversi otomatis ke WAV mono 16-bit & chunking fleksibel `25s–300s`, 37 bahasa, `speaker_turns`, `start_sample`/`end_sample` Raw JSON import, serta API Key `Bearer` opsional yang hanya disimpan di memori sesi).
- **Integrasi Local API `speech.cpp` (`speech serve`) (Baru — v2.4.4)**: Dukungan penuh **`speech.cpp`** (`http://127.0.0.1:8080`, `/v1/audio/transcriptions` & `/v1/models`) sebagai provider transkripsi lokal ke-4 di samping **Cohere Transcribe 2**, **WhisperX Local**, dan **Google Gemini AI** (default model kini `gemini-flash-lite-latest` dengan penyimpanan API Key murni di memori sesi). Dilengkapi deteksi kapabilitas model/VAD/diarisasi otomatis, konversi & pemotongan otomatis file audio hingga 250 MB ke WAV mono 16-bit (`prepareSpeechCppWavPieces`), 37 bahasa, **VAD Chunking** (`silero-vad`), `beam`/`greedy` decoding, `verbose_json` word timestamps, speaker diarization, serta tombol copy perintah `speech serve --cors-origin`.
- **8 Special Visual Presets ✨ Baru (Total 11 Preset) + Kontrol Seed (`#1–#99999`) (Baru — v2.4.4)**: Koleksi **Special Visual Presets ✨** kini bertambah 8 preset prosedural 60 FPS baru — **Kinetik ✨** (tipografi kinetik editorial Swiss), **Verse Motion ✨** (studio lirik atmosferik 8 animasi kata), **Tetris Text ✨** (arena arcade Tetris dari kata-kata lirik yang jatuh), **Verso ✨** (komposisi editorial asimetris + 4 visualizer matte), **Lyric Poster ✨** (poster tipografi tebal 5 palet warna), **Mochi Lyrics ✨** (maskot mochi menggemaskan yang melompat sinkron dengan kata), **Kinetic Stage ✨** (panggung editorial minimalis + 4 visualizer arsitektural), dan **Vector Stage ✨** (7 mesin koreografi berbasis fisika pegas) — lengkap dengan kontrol **Layout Seed** (**Sequential**, **Random** via tombol **`,`**, dan input **Manual**).
- **Dukungan Penuh Right-to-Left (RTL) & Bidirectional (BiDi) (Baru — v2.4.4)**: Utilitas BiDi terpadu (`utils/rtl.ts`) untuk teks **Arab, Ibrani, dan campuran RTL/LTR** (termasuk lirik, judul, metadata, `Song Part`, vokal latar `x-bg`, Channel Info, dan Floating Notes) di Web Player, Playlist Editor, Timeline Editor, Canvas 2D renderer, dan seluruh **11 Special Visual Presets ✨** — lengkap dengan pengurutan ulang kata UAX #9, pemisahan grafem aman agar huruf sambung Arab & harakat tidak rusak, sapuan karaoke & animasi *typewriter* kanan-ke-kiri, urutan baca 2 kolom cermin untuk RTL, serta fallback font lokal otomatis (**`Noto Sans Arabic`** & **`Open Sans`**).
- **Auto Predict Timestamps (Forced Alignment Akustik Multibahasa 100% Offline) (Baru — v2.4.4)**: Fitur baru di **Render Settings** untuk memprediksi timestamp baris & kata karaoke secara otomatis pada lirik teks biasa/unsynced (`.txt`, `.lrc` tanpa waktu, `USLT`) atau menambahkan sinkronisasi per kata (`+ Word Sync`) langsung dari analisis frekuensi vokal audio (FFT forman vokal, harmonisitas, isolasi vokal tengah stereo, & algoritma Viterbi) tanpa koneksi internet/API. Kini mendukung pembobotan suku kata multibahasa (**Latin**, **Jepang/CJK**, **Korea Hangul**, **Thai/Lao/Khmer/Myanmar** via `Intl.Segmenter`, **Devanagari/Indic**, dan **Arab/Ibrani**), pelacakan asal audio (`predictedForAudioKey`) dengan tombol **Re-Align** otomatis saat ganti lagu, unduh sebagai **`.LRC`**, atau otomatis diterapkan saat ekspor video/playlist.
- **Aesthetic Score Analyzer & Smart Tournament Randomizer (Baru — v2.4.4)**: Penilaian estetika desain visual secara real-time (`0–100`, Grade **`S`** hingga **`D`**) berdasarkan **Kontras WCAG & Keterbacaan**, **Harmoni Warna**, **Tipografi & Hierarki**, serta **Keseimbangan Layout & Animasi**. Dilengkapi 3 mode acak (**Smart ✨** turnamen 28 kandidat, **Balanced** 14 kandidat, **Chaos**) dan tombol **Boost Aesthetic Score** (mencari 40 kandidat terbaik).
- **Loop Segmen `A–B` di Player & Pintasan Navigasi Baru (Baru — v2.4.4)**: Tombol **`A`**, **`B`**, dan **Clear (`×`)** di samping seekbar (atau shortcut **`A`** / **`S`** / **`.`**) untuk menandai dan mengulang bagian lagu dengan mode **Loop A–B** (dan tombol **`A-B`** di Render Settings untuk menyalin titik A–B player langsung ke pemotongan ekspor video). Ditambah shortcut **`V`** (Stop), **`Ctrl/Cmd + ← / →`** (mundur/maju halus 1 detik), **`Ctrl/Cmd + ↑ / ↓`** (lompat ke baris lirik sebelumnya/berikutnya), **`,`** (acak seed Special Preset), dan **`E`** (Capture PNG).
- **Local API Transcribe (Cohere Transcribe 2, WhisperX, `speech.cpp` & `audio.cpp`) + Popup Konfigurasi (`Mic`)**: Tombol ikon **`Mic`** di header membuka popup terpadu untuk **Cohere Transcribe 2** (transcribe & forced align, `POST /models/switch`, optional `X-API-Key`), **WhisperX Local** (`v2` async progress polling & `v1` sync, auto-cache daftar model, opsional speaker diarization), **`speech.cpp`**, **`audio.cpp`**, dan **Google Gemini AI**. Dilengkapi indikator status Online/Offline, rekam audio langsung dari mikrofon (WAV mono), preview interaktif click-to-seek, aturan pemenggalan baris (`Line Pause`, `Max Words`, `Break at "."`, `Break at ","`), dan sinkronisasi otomatis dengan `Playlist Editor`.
- **Import Raw Transcription JSON & Paste Lirik/Subtitle**: Mendukung paste, drag & drop, atau load file untuk raw JSON hasil transkripsi (**Cohere 2**, **WhisperX v1/v2**, **`speech.cpp`**, **`audio.cpp`**, **Gemini**) sekaligus format lirik/subtitle umum (**LRC**, **eLRC**, **SRT**, **VTT**, **TTML**, **Apple JSON**, **LyricsFile YAML**, **ASS**, **SRV1–3**, **TXT**) lewat tombol `FileCode` di setiap track `Playlist Editor`, popup `Config & Transcription`, maupun parser otomatis `parseJSON` / `parseLyricFileContent`.
- **Tooltip Waktu Seekbar Presisi Milidetik (Hover & Sentuh)**: Arahkan kursor mouse atau sentuh/geser pada seekbar player (kini dioptimalkan dengan komposisi GPU `requestAnimationFrame`) untuk menampilkan tooltip waktu (`MM:SS.mmm` / `HH:MM:SS.mmm`) secara real-time beserta penanda rentang `A–B`.
- **Capture Image Frame (`PNG` Snapshot)**: Tombol **Kamera** di sebelah tombol Export Video pada footer player (atau tombol **`E`**) untuk memotret dan mengunduh frame Canvas beresolusi penuh (`720p` / `1080p` sesuai rasio aspek aktif) tepat di posisi waktu seekbar saat ini — lengkap dengan Audio Visualizer, 11 Special Visual Presets, background video/timeline, watermark SVG, dan Floating Notes.
- **Mode Lirik (`Current Word Only` & `Static 2 Columns`)**: Mode **Current Word Only** untuk menampilkan lirik kata demi kata secara presisi (mendukung lirik per kata maupun interpolasi otomatis lirik per baris, serta prioritas otomatis terhadap vokal latar `x-bg`), ditambah mode **Static Full Text (2 Columns)** (pembagian 2 kolom kiri-kanan seimbang mengikuti jeda bait/bagian lagu) dan **Compact ( . line, . verse + newline )**.
- **71 Font Lokal WOFF2 100% Offline, Font Preloader & Auto-Fallback CDN (Diperbarui — v2.4.4)**: Seluruh **71 keluarga Google Fonts bawaan** (`739` subset `.woff2` — termasuk 10 font baru khusus `specialPresets`, 3 font padanan OS **Tinos** / **Gelasio** / **Courier Prime**, upgrade **`Inter` 200–900**, serta `Noto Sans` CJK/Arab/Devanagari) dibundel secara lokal, tampil di dropdown `FontSelector` utama, dimuat secara *offline-first* oleh `specialPresets`, melewati font bawaan OS dari request Google Fonts CDN, dilengkapi `preloadFontsForRender`, serta **auto-fallback ke Google Fonts CDN** (saat online) jika ada file font lokal yang terhapus.
- **Special Visual Presets ✨ (11 Preset Modular)**: 11 preset visual modular kelas studio — **Classic Card ✨**, **Full Lyrics ✨**, **Bubble Game ✨**, **Kinetik ✨**, **Verse Motion ✨**, **Tetris Text ✨**, **Verso ✨**, **Lyric Poster ✨**, **Mochi Lyrics ✨**, **Kinetic Stage ✨**, dan **Vector Stage ✨** — lengkap dengan 6 tema warna + warna kustom serta dukungan komposisi **App Background** (Timeline / Video / Three.js 3D).
- **Render Time Range (`A - B`)**: Fitur potong & ekspor rentang waktu spesifik (`Point A` ke `Point B`) untuk lagu aktif menggunakan bar timeline `A–B` interaktif, tombol **Set A** / **Set B** dari posisi playhead, serta input timecode presisi milidetik (`MM:SS.mmm` / `HH:MM:SS.mmm`) di semua engine render (**MediaRecorder**, **WebCodecs**, dan **FFmpeg**).
- **Song Part, Background Vocals (`x-bg`), & Multi-Line Duet**: Deteksi otomatis penanda struktur lagu (`[Verse]`, `[Chorus]`, `[Bridge]`, dll.) dengan opsi **Show/Hide**, dukungan vokal latar **`x-bg`** (**Auto Show/Hide** dengan animasi fade halus tanpa menggeser lirik utama, **Always Show**, atau **Always Hide**), serta highlight simultan untuk baris lirik duet yang tumpang tindih.
- **Ekosistem 27 Format Lirik & Subtitle**: Kini mendukung **Apple Music JSON** (`.applejson`), **LyricsFile YAML** (`.lyricsfile`, `.yaml`), **YouTube TimedText & JSON3** (`.srv1`, `.srv2`, `.srv3`, `.json3`), **SAMI** (`.smi`/`.sami`), **Audacity Labels** (`.audacity`/`.labels`), **ASS/SSA Karaoke** (`\k`), `.lrcx`, `.dfxp`, `.sbv`, di samping `.lrc`, `.elrc`, `.srt`, `.vtt`, `.ttml`, `.sub`, dan `.txt`.
- **Ekstraktor Cover Art & Metadata Biner Universal**: Parser biner berbasis *magic-byte* tanpa dependensi untuk mengekstrak cover art tersemat, judul/artis/album, dan lirik tersemat dari **25+ format audio/video** (**MP3/ID3v2**, **FLAC/Ogg FLAC**, **OGG Vorbis/Opus/Speex**, **M4A/M4B/ALAC**, **WAV/RF64**, **AIFF/AIFC**, **WMA/ASF**, **WavPack/APE/MPC/TTA**, dan **DSF/DSDIFF**).
- **Tipografi Super Canggih**: Load **Google Fonts Individu** (kini termasuk **Space Grotesk**) secara terpisah untuk Lirik, Info Lagu, dan Nama Channel. Termasuk kontrol terpisah untuk **Current Font Size**, **Prev / Next Font Size** (lengkap dengan checkbox **Auto** untuk penyesuaian proporsional otomatis), **Line Spacing (Prev / Curr / Next)** untuk mengatur jarak vertikal antar baris lirik, serta gaya (Bold/Italic) dan warna kustom tiap elemen.
- **Rendering Kilat (WebCodecs)**: Engine baru memanfaatkan akselerasi hardware (GPU) untuk ekspor video hingga 5x lebih cepat. Tetap tersedia opsi **FFmpeg** untuk kualitas frame-by-frame.
- **Manajemen Pengaturan Lengkap**: **Ekspor/Impor JSON** untuk menyimpan/membagikan konfigurasi render. Dilengkapi dengan **Random Settings Generator** (tombol Randomize) untuk acak gaya visual instan, serta tombol **Reset** yang disempurnakan.
- **Workspace Drag & Drop Cerdas**: Tarik dan lepas (drag & drop) file audio/video, lirik/subtitle/teks (`.lrc`, `.srt`, `.vtt`, `.ttml`, `.sub`, `.ass`, `.txt`, dll.), atau font langsung ke layar utama player — mendukung pemasangan otomatis meskipun nama file berbeda, dengan tetap memprioritaskan nama file yang sama saat menjatuhkan lebih dari 2 file.
- **Ekstraksi Lirik Tersemat**: Fitur canggih untuk membaca lirik yang tertanam langsung di dalam file audio (FLAC Vorbis Lyrics, MP4 Lyrics, ID3v2 USLT, dll) secara otomatis saat import.
- **Timeline Lirik Interaktif**: Lihat cuplikan lirik di playlist. Klik baris mana saja untuk langsung memutar lagu itu.
- **Format & Tampilan Luas**: Dukungan lirik `.lrc`, `.srt`, **`.vtt` (termasuk Karaoke/Word-Level)**, dan **`.ttml` / `.xml`**. Mendukung **Mode Tampilan Statis / Unsynced** (Statis Full Text dan format compact baris/paragraf).
- **Support Video**: Load file video (MP4, WebM) sebagai track audio + background otomatis.
- **Karaoke Kustom**: Pilihan efek highlight baru (**Neon, Glow, Box, Pill**) dengan **Pewarnaan Kustom** (Text & Background Color).
- **Visual Efek**: Fitur **Background Blur** (dengan **Slider Kekuatan Blur**), **Smart Gradient**, dan **Text Animation** (Bounce, Pulse, Glitch, dll).
- **Kustomisasi Info Lagu**: Atur posisi, gaya tampilan, jarak tepi (padding), serta **Intro** teks (Auto/Manual).
- **AI Transkripsi**: Dukungan **Cohere Transcribe 2** (local API), **WhisperX Local** (`v1`/`v2`), **`speech.cpp`** (`speech serve` local API), **`audio.cpp`** (`audiocpp_server` local API), dan **Google Gemini AI** (default `gemini-flash-lite-latest` + **Refresh Models** live) melalui popup ikon **`Mic`** di header atau langsung dari `Playlist Editor`.
- **Ekspor Lirik & Audio (WAV)**: Simpan hasil transkripsi atau prediksi timestamp dalam format `.lrc`, `.srt`, `.vtt`, `.ttml`, `.json`, atau `.txt`, serta ekspor audio track mana pun ke format **`.wav`** (16-bit PCM) lewat tombol **`WAV`** di sebelah kanan tombol `JSON` pada `Playlist Editor`.
- **Timeline Canggih**: Dukungan **Multi-Layer** (2 Visual + 2 Audio), **Undo/Redo**, **Cut/Copy/Paste**, **Drag Selection**, dan **Snapping** otomatis.
- **Kontrol Skala & Zoom UI**: Tombol `-` dan `+` di samping ikon eye pada control footer untuk memperbesar/memperkecil seluruh tampilan antarmuka (UI zoom) secara langsung, klik persentase untuk mereset skala ke 100%, atau gunakan shortcut tombol **8** (kecilkan) dan **9** (besarkan). Pintasan keyboard (hotkey) global juga dilindungi agar tidak memblokir shortcut bawaan browser/OS saat tombol modifier (`Ctrl`/`Cmd`/`Alt`) sedang ditekan.
- **Shortcut Lengkap**: Tekan **1** (Muat Audio/Video), **2** (Muat Lirik), **\` / ~** (Muat Audio/Video + Lirik sekaligus), **3** (Muat Font), **4**/**5** (Jarak Vertikal Baris Lirik / Line Spacing), **6**/**7** (Ukuran Font Prev/Next), **8**/**9**/**0** (Skala UI / Reset), **+/-** (Ukuran Font Current), **J**/**Shift+J** (Visual Preset Berikutnya / Sebelumnya), **A**/**S**/**.** (Set Titik A / Set Titik B / Hapus A–B), **V** (Stop), **Ctrl/Cmd+←/→** (Mundur/Maju 1 detik), **Ctrl/Cmd+↑/↓** (Baris Lirik Sebelumnya/Berikutnya), **D** (Render Settings), **O** (Minimal Mode), **K** (Info Shortcut), **Y** (Toggle Player), **N**/**B** (Next/Prev), **M** (Mute), **R** (Repeat & Loop A–B), **P** (Playlist), **L** (Random Settings + Aesthetic Score), **,** (Acak Seed Special Preset), **Q** (Lyric Visibility: Default/Auto), **E** (Capture Gambar PNG), dan **Ctrl/Cmd+Shift+E** (Export Video). Ditambah pencegahan bubbling pintasan saat mengetik di form input.

### Cara Install & Jalankan
Aplikasi ini berbasis web modern (React + Vite).

1.  **Persiapan**: Pastikan PC kamu sudah terinstall **Node.js** (Versi LTS disarankan).
2.  **Install Dependensi**:
    Buka terminal/CMD di folder project, lalu ketik:
    ```bash
    npm install
    ```
3.  **Jalankan Aplikasi**:
    ```bash
    npm run dev
    ```
4.  **Buka Browser**: Akses alamat lokal yang muncul (biasanya `http://localhost:5173`) menggunakan Chrome atau Edge.

### Alur Kerja (Workflow)
1.  **Siapkan Playlist**: 
    - Klik **"Add Audio & Lyrics"** atau cukup **Drag & Drop** file audio (MP3, M4A, FLAC, OGG, OPUS, WAV) dan file lirik kamu.
    - File akan otomatis berpasangan jika namanya sama, dan lirik tersemat akan diekstrak secara otomatis.
2.  **Desain Visual (Editor Timeline)**:
    - Tekan **T** untuk membuka Timeline Editor.
    - Drag gambar/video ke track visual.
    - Gunakan **Ctrl+C / Ctrl+V** untuk duplikasi slide, dan **Drag** ujung klip untuk memanjangkan durasi (Video otomatis looping!).
3.  **Render Settings**
    - Tekan **D** untuk membuka Render Settings.
    - Pilih Preset tampilan yang sesuai.
    - Atur Desain Visual (Background, Text, dan lainnya).
    - Atur Layout Logo Channel, Nama Channel, Lirik, dan Info Lagu.
4.  **Ekspor Video**:
    - Tekan **Ctrl/Cmd + Shift + E** atau klik ikon Video.
    - Pilih **Render Engine**:
      - **WebCodecs**: Paling ngebut (menggunakan GPU). Cocok untuk preview cepat & upload sosmed.
      - **FFmpeg**: Kualitas maksimal (Frame-by-Frame). Gunakan jika butuh presisi tinggi.
    - Tentukan Resolusi (720p/1080p) dan **Format Rasio** (misal 9:16 untuk TikTok).
    - Klik **Start Render** dan tunggu hingga selesai.
