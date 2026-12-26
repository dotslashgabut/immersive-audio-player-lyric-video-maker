<div align="center">
  <img src="public/icon.svg" width="100" />
  <h1>Immersive Audio Player & Lyric Video Maker</h1>
  <p><b>Version 2.4.3</b></p>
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
- **Seekbar Time Preview Tooltip (New)**: Hover your mouse or touch/scrub along the player seekbar to preview the exact target timestamp (`MM:SS` / `H:MM:SS`) in a floating tooltip with a live position marker.
- **Sorting & Management**: Sort by Filename, Artist, Title, Album (Ascending/Descending), or Shuffle.
- **Repeat Modes**: Cycle between **Off**, **Repeat One**, **Play All** (Play playlist once), and **Repeat All** (Loop playlist).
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
  - **Special Visual Presets ✨ (New)**: Dedicated modular Canvas layouts with live & offline audio waveform analysis, 6 color themes (**Amber Glow**, **Midnight Blue**, **Mono Noir**, **Sunset Punch**, **Neon Pulse**, and **Custom** hex), **Theme + Blur** or **App Background** compositing, **Use Video as Cover**, and preset-specific controls:
    - **Classic Card ✨**: Cover art card (**Boxed Card** or **Full Width / Height**) with audio format/sample-rate specs, reactive + static peak waveform bar, timestamp counter, and optional word-swept compact lyrics.
    - **Full Lyrics ✨**: Full-bleed focal-scrolling lyrics with word-level karaoke sweep, optional edge depth blur, Song Part section labels, **Top Track HUD**, and reactive **Bottom Mini Waveform**.
    - **Bubble Game ✨**: Rhythm-game gliding lyric bubbles (`Words` or `Lines` mode, 4 movement directions, customizable **Emoji** list or multiple **Custom PNG / SVG** icon uploads, speech pills, sparkles, and **Game Score & Progress HUD**; auto-recommends 60 FPS).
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
- **AI & Local API Transcription (Updated)**:
  - **Config & Transcription Popup (`Mic` Header Button)**: Dedicated modal to configure and run **Google Gemini AI**, **Cohere Transcribe 2** (local API), and **WhisperX Local** (`v2` async progress polling & `v1` sync OpenAI-compatible) — complete with API health indicator, **microphone recording** (mono PCM WAV), file drop override, synced word/line click-to-seek preview, `Raw JSON` tab, line-break rules (`Line Pause`, `Max Words`, `Break at "."`, `Break at ","`), and `Apply Lyrics to Player` / `Load Audio + Lyrics`.
  - **Google Gemini Fixes & Live Models**: Switched default from deprecated models to **`gemini-flash-latest`** (with `gemini-3.8-flash`, `gemini-3.5-flash-lite`, custom model ID override, and live **Refresh Models**), fixed `thinkingLevel` compatibility for Gemini 3+/4 with automatic retry fallback, and added audio MIME type inference.
  - **Cohere Transcribe 2 & WhisperX Local**: Supports Cohere Transcribe & Forced Align (`POST /models/switch`, 14 languages, `10ms`/`80ms`, `X-API-Key`, abort) and WhisperX Transcribe/Translate (model cache detection, device/precision/batch size, word alignment, auto-fallback, and optional speaker diarization with in-memory HF token).
  - **Playlist Editor Controls**: Keeps the quick **API Key** form alongside synced **Provider**, **Model**, **Mode**, and live **Online / Offline** status check button — with zero 20MB limit or internet requirement when using local APIs.
  - **Mixed-Language Support**: Expertly handles code-switching (e.g., K-Pop, J-Pop with English) and preserves native scripts (No forced transliteration).
  - **Line/Word**: Use **Line** for standard formats, and **Word** for precise karaoke highlighting (Enhanced).
- **Import Lyrics / Raw Transcription JSON**: Paste, drag & drop, or browse files in the **Playlist Editor** or **Transcription Popup** to auto-detect and import raw transcription JSON (**Cohere Transcribe 2**, **WhisperX v1/v2**, **Gemini**) as well as common lyrics/subtitle formats (**LRC**, **eLRC**, **SRT**, **WebVTT**, **TTML**, **Apple JSON**, **LyricsFile YAML**, **ASS/SSA**, **YouTube SRV1–3 / JSON3**, **SAMI**, **TXT**). Also supported automatically when uploading or dropping `.json`/`.txt` files.
- **Export Lyrics**: Save your transcribed or edited lyrics as `.lrc` (Standard or **Enhanced/Karaoke**), `.srt`, `.vtt` (Standard or **Karaoke**), `.json`, or `.txt` files.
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
  - **Render Time Range (`A - B`)**: Trim and export a specific `[Point A, Point B]` clip segment in Current Song mode using an interactive draggable `A`–`B` timeline bar, **Set A** / **Set B** playhead capture buttons, click-to-seek badges, and millisecond-accurate timecode inputs (`MM:SS.mmm` / `HH:MM:SS.mmm`) — supported across **MediaRecorder**, **WebCodecs**, and **FFmpeg WASM**.
  - **Single-Frame Canvas Image Capture (New)**: Click the **Camera** icon next to the Export Video button in the player footer to instantly capture and download a full-resolution `.png` snapshot (`720p` / `1080p` in your selected aspect ratio) of the rendered Canvas frame at the current seekbar timestamp — complete with active visualizers, Special Visual Presets, 3D backgrounds, timeline video frames, and overlays.
- **Settings Management**:
  - **Random Settings Generator**: Click "Randomize" in the Render Settings panel to instantly generate random styling combinations across backgrounds, typography, alignments, text effects, visualizations, transition effects, and layouts.
  - **JSON Import/Export**: Backup, share, or restore your exact render configurations (including custom fonts, colors, and layouts) with a single click.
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
  - **Font Freedom (58 Bundled Offline Fonts)**: Huge self-hosted library of **58 locally bundled WOFF2 Google Font families** (Sans, Serif, Display, Handwritten, Playful, Tech, Decorative, and International CJK/Arabic/Devanagari — 100% offline-ready with zero startup CDN requests), **Custom Font Upload**, and **Individual Google Font** loading for separate elements.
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
  - **Self-Hosted WOFF2 Fonts, Unicode Preloader & Auto CDN Fallback**: All **58 built-in Google Font families** are bundled locally in `public/fonts/` with on-demand Workbox `CacheFirst` caching for CJK unicode-range slices, automatic character-aware preloading (`preloadFontsForRender`) before Canvas snapshots and video exports, and automatic per-family fallback to **Google Fonts CDN** whenever any local `.woff2` file is missing or deleted.
- **Rendering Pipeline**: Highly optimized **Canvas 2D** pipeline. Text rendering is handled natively by the browser, ensuring perfect clarity. Advanced effects (Fire, VHS, etc.) are simulated in Canvas to match CSS visuals during export.
- **OffscreenCanvas Ready**: The application structure decouples rendering logic from the UI thread (`utils/canvasRenderer.ts`). This architecture supports `OffscreenCanvas` and Web Workers.
- **WebGPU Note**: While not currently used, the modular design allows for a hybrid approach in the future (e.g., using WebGPU for background visualizers while keeping Canvas 2D for crisp text overlays).

## Related Tools
Check out our other AI-powered tools for music and visuals:
- **[LyricsEditor](https://dotslashgabut.github.io/lyricseditor/)**: Premium lyrics editor for LRC, SRT, VTT, TTML & subtitle sync tool.
- **[LyricalEditorPlus](https://dotslashgabut.github.io/lyricaleditorplus/)**: Universal lyrics/subtitle editor & AI-powered lyrics generator.
- **[GeminiTranscription](https://ai.studio/apps/drive/1IQUhhLIAJ_dYYbcOLni-x8LLk7Py4SSX?fullscreenApplet=true)**: AI-powered transcription for your audio files.

## Keyboard Shortcuts

| Key | Function |
| :--- | :--- |
| **N** | Play Next Song |
| **B** | Play Previous Song |
| **Space / K** | Play / Pause |
| **Arrow Left / Right** | Rewind / Forward 5s (Player) OR Nudge Slide (Editor) |
| **Arrow Up / Down**| Navigate Playlist Tracks (Playlist) OR Scroll Lyrics (Player) |
| **M** | Toggle Mute |
| **R** | Toggle Repeat Mode (Off -> All -> One) |
| **J** | Next Visual Preset |
| **+ / -**| Increase / Decrease Current Lyric Font Size |
| **6 / 7** | Decrease / Increase Prev & Next Lyric Font Size |
| **4 / 5** | Decrease / Increase Lyric Line Spacing |
| **S** | Stop & Reset |
| **X** | Split Clip at Playhead (Timeline Editor) |
| **H** | Toggle UI Auto-Hide Inhibit |
| **G** | Cycle Lyric Display Mode |
| **C** | Cycle Text Case |
| **L** | Random Settings (Generate Random Style) |
| **Q** | Toggle Lyric Visibility Mode: Default / Auto |
| **T** | Open/Close Timeline Editor |
| **D** | Toggle Render Settings Panel |
| **I** | Toggle Header Info |
| **O** | Toggle Minimal Mode |
| **Y** | Toggle Shortcut Info Overlay |
| **P** | Toggle Player Controls |
| **X** | Toggle Highlight Effect On/Off |
| **Z** | Cycle Next Highlight Effect |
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

 To use the **AI Transcription** feature, you can use **Google Gemini** (cloud) or a local API (**Cohere Transcribe 2** / **WhisperX Local**).

 **Option A — Google Gemini (Cloud)**:
 1.  Get a free API Key from [Google AI Studio](https://aistudio.google.com/app/apikey).
 2.  Create a file named `.env.local` in the root directory and add (used for local `npm run dev` only; never bundled into production builds):
     ```env
     GEMINI_API_KEY=your_api_key_here
     ```
     _Alternatively, enter your API Key directly in the **Mic** header popup or the **Key** icon in the Playlist Editor (kept in memory only; never saved to `localStorage`)._
 3.  Click **Refresh Models** in the popup to pull the latest active Gemini models available for your key.

 **Option B — Local API (No Internet / No 20MB Limit)**:
 - **Cohere Transcribe 2**: Start your local server (default `http://127.0.0.1:8000`, optional `X-API-Key`).
 - **WhisperX Local**: Start your local server (default `http://127.0.0.1:8765`, supports `v2` async progress & `v1` sync).
 - Select the provider in the **Mic** header popup or **Playlist Editor**, and click **Status** to verify Online/Offline connectivity.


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
- **Local API Transcribe (Cohere Transcribe 2 & WhisperX) + Popup Konfigurasi (`Mic`) (Baru)**: Tombol ikon **`Mic`** di header membuka popup terpadu untuk **Google Gemini AI**, **Cohere Transcribe 2** (transcribe & forced align, `POST /models/switch`, optional `X-API-Key`), dan **WhisperX Local** (`v2` async progress polling & `v1` sync, auto-cache daftar model, opsional speaker diarization). Dilengkapi indikator status Online/Offline, rekam audio langsung dari mikrofon (WAV mono), preview interaktif click-to-seek, aturan pemenggalan baris (`Line Pause`, `Max Words`, `Break at "."`, `Break at ","`), dan sinkronisasi otomatis dengan `Playlist Editor` (tetap mempertahankan form API Key + dropdown Provider/Model/Mode + tombol cek status **Online/Offline**).
- **Perbaikan Gemini Service (Baru)**: Model default diperbarui ke `gemini-flash-latest` (dengan `gemini-3.8-flash`, `gemini-3.5-flash-lite`, custom model ID, dan tombol **Refresh Models** live dari API), perbaikan parameter `thinkingLevel` untuk Gemini 3+/4 dengan retry fallback otomatis, serta deteksi MIME type audio otomatis.
- **Import Raw Transcription JSON & Paste Lirik/Subtitle (Baru)**: Mendukung paste, drag & drop, atau load file untuk raw JSON hasil transkripsi (**Cohere 2**, **WhisperX v1/v2**, **Gemini**) sekaligus format lirik/subtitle umum (**LRC**, **eLRC**, **SRT**, **VTT**, **TTML**, **Apple JSON**, **LyricsFile YAML**, **ASS**, **SRV1–3**, **TXT**) lewat tombol `FileCode` di setiap track `Playlist Editor`, popup `Config & Transcription`, maupun parser otomatis `parseJSON` / `parseLyricFileContent`.
- **Tooltip Waktu Seekbar (Hover & Sentuh)**: Arahkan kursor mouse atau sentuh/geser pada seekbar player untuk menampilkan tooltip penunjuk waktu (`MM:SS` / `H:MM:SS`) secara real-time tepat di posisi kursor atau jari.
- **Capture Image Frame (`PNG` Snapshot) (Baru)**: Tombol **Kamera** baru di sebelah tombol Export Video pada footer player untuk memotret dan mengunduh frame Canvas beresolusi penuh (`720p` / `1080p` sesuai rasio aspek aktif) tepat di posisi waktu seekbar saat ini — lengkap dengan Audio Visualizer, Special Visual Presets, background video/timeline, watermark SVG, dan Floating Notes.
- **Mode Lirik Baru (`Current Word Only` & `Static 2 Columns`) (Baru)**: Mode **Current Word Only** untuk menampilkan lirik kata demi kata secara presisi (mendukung lirik per kata maupun interpolasi otomatis lirik per baris, serta prioritas otomatis terhadap vokal latar `x-bg`), ditambah mode **Static Full Text (2 Columns)** (pembagian 2 kolom kiri-kanan seimbang mengikuti jeda bait/bagian lagu) dan **Compact ( . line, . verse + newline )**.
- **58 Font Lokal WOFF2 100% Offline, Font Preloader & Auto-Fallback CDN (Baru)**: Seluruh **58 keluarga Google Fonts bawaan** (termasuk `Noto Sans` CJK, Arab, dan Devanagari) kini dibundel secara lokal dalam format `.woff2` tanpa request CDN saat startup, dilengkapi `preloadFontsForRender` untuk mencegah *flash* font fallback di frame awal serta deteksi error otomatis yang langsung melakukan **auto-fallback ke Google Fonts CDN** (saat online) apabila ada sebagian file/folder font lokal di `public/fonts/` yang terhapus.
- **Special Visual Presets ✨**: 3 preset visual modular kelas studio — **Classic Card ✨** (kartu cover art + info spek audio + waveform + lirik kompak), **Full Lyrics ✨** (lirik layar penuh dengan sapuan karaoke per kata, efek blur tepi, label bagian lagu, HUD atas & mini waveform bawah), dan **Bubble Game ✨** (gelembung lirik ala game ritme 60 FPS dengan mode kata/baris, 4 arah gerak, daftar Emoji kustom atau upload banyak ikon **PNG / SVG**, serta skor bintang) — lengkap dengan 6 tema warna + warna kustom serta dukungan komposisi **App Background** (Timeline / Video / Three.js 3D).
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
- **AI Transkripsi**: Dukungan **Google Gemini AI** (default `gemini-flash-latest` + **Refresh Models** live), **Cohere Transcribe 2** (local API), dan **WhisperX Local** (`v1`/`v2`) melalui popup ikon **`Mic`** di header atau langsung dari `Playlist Editor`.
- **Ekspor Lirik**: Simpan hasil transkripsi dalam format `.lrc`, `.srt`, `.vtt`, `.json`, atau `.txt`.
- **Timeline Canggih**: Dukungan **Multi-Layer** (2 Visual + 2 Audio), **Undo/Redo**, **Cut/Copy/Paste**, **Drag Selection**, dan **Snapping** otomatis.
- **Kontrol Skala & Zoom UI**: Tombol `-` dan `+` di samping ikon eye pada control footer untuk memperbesar/memperkecil seluruh tampilan antarmuka (UI zoom) secara langsung, klik persentase untuk mereset skala ke 100%, atau gunakan shortcut tombol **8** (kecilkan) dan **9** (besarkan). Pintasan keyboard (hotkey) global juga dilindungi agar tidak memblokir shortcut bawaan browser/OS saat tombol modifier (`Ctrl`/`Cmd`/`Alt`) sedang ditekan.
- **Shortcut Baru**: Tekan **1** (Muat Audio/Video), **2** (Muat Lirik), **\` / ~** (Muat Audio/Video + Lirik sekaligus), **3** (Muat Font), **4**/**5** (Jarak Vertikal Baris Lirik / Line Spacing), **6**/**7** (Ukuran Font Prev/Next), **8**/**9**/**0** (Skala UI / Reset - tanpa tombol modifier), **+/-** (Ukuran Font Current - tanpa tombol modifier), **D** (Render Settings), **O** (Minimal Mode), **K** (Info Shortcut), **Y** (Toggle Player), **N**/**B** (Next/Prev), **M** (Mute), **R** (Repeat), **P** (Playlist), **L** (Random Settings), **Q** (Lyric Visibility: Default/Auto), dan **Ctrl/Cmd+Shift+E** (Export). Ditambah pencegahan bubbling pintasan saat mengetik di form input.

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
