# Getting Started

Hyperion Editor is a browser-based multi-project video editor built with HTML5 Canvas, IndexedDB, and FFmpeg WebAssembly. Every project is stored locally with isolated media, fonts, settings, and independent sequences.

## System Requirements

| Component | Minimum | Recommended |
|---|---|---|
| **Browser** | Chrome 92+, Firefox 90+, Safari 16.4+ | Chrome or Edge 115+ |
| **Memory (RAM)** | 4 GB free | 8 GB+ for 4K |
| **Processor** | 64-bit multi-core | 6+ cores |
| **Storage** | 2 GB free | SSD storage |

## Workspace Overview

- **Studio Header**: Switch projects via **Projects**, rename the active project, toggle workspace modes (`Assembly`, `Editing`, `Effects`, `Text`, `Export`), change themes, open **Project Settings**, save `.hyperproj` files, or click **Export**.
- **Media Panel (Left)**: Isolated per-project asset library with grid/list toggle, search, orientation/type filters, quick timeline insert, and delete.
- **Program Monitor (Center)**: Live canvas preview at the active sequence's resolution with interactive move, resize, and rotation handles, plus playback and timecode readouts.
- **Inspector (Right)**: Contextual tabs for **Inspector** (properties & keyframes), **Text** (text layers & fonts), **FX** (visual effects), and **Export** (sequence render summary).
- **Timeline (Bottom)**: Multi-sequence tab bar above a multi-track canvas supporting video (`V`), audio (`A`), and effects (`FX`) layers, magnetic snapping, trimming, splitting, and undo/redo.

## Importing Media & Fonts

Add assets to the active project in three ways:

1. **Media Panel**: Click **+** in the Media header to upload video, image, audio, or font files.
2. **Drag and Drop**: Drop files anywhere onto the editor window.
3. **Timeline Quick Insert**: Right-click or press and hold empty timeline space, click **Add new media**, and upload or pick from the active project's library.

Supported formats: `.mp4`, `.webm`, `.mov`, `.mp3`, `.wav`, `.png`, `.jpg`, and fonts (`.ttf`, `.otf`, `.woff`, `.woff2`).
