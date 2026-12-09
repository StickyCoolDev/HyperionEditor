# Hyperion Editor

Hyperion Editor is a browser-based multi-project video editing suite built with HTML5 Canvas, IndexedDB (Dexie), and FFmpeg WebAssembly.

## Core Features

- **Isolated Multi-Project Workspace**: Manage multiple projects from the **Project Hub**—each with its own media library, custom fonts, settings, and sequences—plus portable `.hyperproj` export and import.
- **Multiple Independent Sequences**: Create, rename, duplicate, and configure multiple timelines per project with independent aspect ratios, frame rates, tracks, playheads, and undo/redo stacks.
- **Workspace Modes**: Switch between `Assembly`, `Editing`, `Effects`, `Text`, and `Export` layouts in the studio header.
- **Multi-Track Timeline**: Arrange video, image, audio, text, and visual effect (`FX`) clips with drag-and-drop import, trimming, splitting (`S`), magnetic snapping (`N`), and audio detaching (`E`).
- **Text & Project Fonts**: Add styled text layers (`T`), load `.ttf`/`.otf`/`.woff`/`.woff2` files or Google Fonts per project, and keyframe font size and transforms.
- **Keyframing & VFX**: Animate transforms, font size, audio volume, and VFX (`Blur`, `Brightness`, `Contrast`, `Grayscale`, `Color Tint`, `CRT Scanlines`, `Camera Shake`) with easing curves.
- **In-Browser FFmpeg Export**: Render active sequences directly in the browser to `.mp4`, `.webm`, or `.mov`.

## Pages

- `/` — Main video editor studio
- `/docs/` — User guide and documentation (compiled from `docs/content/*.md`)
- `/forum/` — Community forum

## Deployment

- **Static Frontend (CDN)**: Run `VITE_API_BASE_URL=https://api.example.com npm run build` and upload `dist/` to any static host or CDN.
- **Standalone API Server**: Deploy `server.ts` with `npm run start:api` (`API_ONLY=true NODE_ENV=production node server.ts`), setting `GEMINI_API_KEY`, `FIREBASE_PROJECT_ID`, and `CORS_ORIGIN`.