# Troubleshooting & Tips

## Export Stops or Runs Out of Memory

Long 4K timelines require substantial browser memory.

- Switch the sequence resolution to `1080p` or `720p` in **Sequence Settings** or **Project Settings**.
- Lower frame rate to `30` or `24` FPS if `60` FPS is unnecessary.
- Close heavy background tabs before rendering.

## Export Fails to Start

- Ensure the active sequence contains at least one video, image, audio, or text clip (FX-only timelines cannot export).
- Confirm an active internet connection on your first export session so FFmpeg WebAssembly assets load.
- Use a modern desktop Chromium, Edge, or Firefox browser.

## Choppy Preview Playback

- Pause playback while adjusting high **Blur** values, then press <kbd>Space</kbd> to preview.
- Verify hardware acceleration is enabled in browser settings.

## Backing Up Projects

Projects, sequences, media, and fonts are stored locally in IndexedDB. Clearing browser site data removes local storage—use the **Archive** icon in the header (or **Export** in the Project Hub) to save `.hyperproj` backups before clearing data or switching browsers.
