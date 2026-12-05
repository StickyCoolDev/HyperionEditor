# Hyperion Editor

Hyperion Editor is a browser-based multi-track video editor built with HTML5 Canvas, IndexedDB (Dexie), and FFmpeg WebAssembly.

## Core Features

- **Multi-Track Timeline**: Arrange video, image, audio, and visual effect (VFX) clips across layered tracks with drag-and-drop import, trimming, splitting (`S`), and full undo/redo history.
- **Keyframing & Tweening**: Animate image and video transforms (`Pos X`, `Pos Y`, `Width`, `Height`, `Opacity`, `Rotation`), VFX parameters (`Blur`, `Brightness`, `Contrast`, `Grayscale`, `Color Tint`, `Camera Shake`), and audio `Volume` levels using timeline keyframe diamonds, property panel toggles, and easing curves (`Linear`, `Ease In`, `Ease Out`, `Ease In-Out`, `Hold`).
- **Split Audio from Video**: Detach audio from any video clip onto an independent audio track (`E`, toolbar button, Properties panel, or clip context menu) while muting the source video.
- **Magnetic Snapping**: Snap clip edges and trim handles cleanly to adjacent clip boundaries and the playhead (`N` to toggle, hold `Alt` to bypass) with a live visual guide line.
- **Interactive Canvas Preview**: Move, proportionally resize (`Shift` + corner handle), and rotate selected video and image clips directly on the preview canvas.
- **In-Browser FFmpeg Export**: Render keyframed animations, VFX layers, and mixed audio directly in the browser to `.mp4`, `.webm`, or `.mov`.

## Pages

- `/` — Main video editor studio
- `/docs/` — User guide and documentation (compiled from `docs/content/*.md`)
- `/forum/` — Community forum