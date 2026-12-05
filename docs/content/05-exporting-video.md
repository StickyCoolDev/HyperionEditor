# Exporting Your Video

When your edit is finished, you can configure your output quality preferences and export your project directly to your device.

## Export Preferences

Before exporting, click the **Settings** (gear) icon in the top-right header and select the **Export** tab to review your output options:

- **Container Format**: Choose `.mp4`, `.webm`, or `.mov`.
- **Video Codec**: Choose between `H.264 / AVC (Standard)` for maximum compatibility, `H.265 / HEVC`, `VP9 (Web)`, or `AV1 (Next-Gen)`.
- **Compression**: Pick `Standard (Balanced)`, `High Quality (Lossless)`, or `Fast (Smaller File)`.
- **Target Bitrate**: Drag the slider between `2 Mbps` and `50 Mbps` (`12 Mbps` is selected by default) to balance visual detail against file size.
- **Fast Start (Web MOOV)**: Keep enabled so exported `.mp4` videos begin playing immediately when uploaded or streamed online.

## What Gets Included in Exports

Hyperion's export pipeline mirrors your live preview and timeline mix:

- **Multi-Track Layering**: Overlapping video and image clips render in track order (higher tracks appear above lower tracks) against your configured **Canvas Background**.
- **Keyframed Transforms & Effects**: Animated position, width, height, opacity, rotation, and visual effects (Blur, Brightness, Contrast, Grayscale, Color Tint, CRT Scanlines, Camera Shake) are rendered frame-accurately across the timeline.
- **Mixed & Keyframed Audio**: Audio from dedicated audio tracks and unmuted video clips is mixed cleanly with your keyframed **Audio Level** curves, while muted video clips stay silent.

## Common Resolution Presets

Choose the matching preset in **Project Settings -> Canvas** depending on where you plan to share your video:

| Preset | Dimensions | Aspect Ratio | Best For |
|---|---|---|---|
| **Full HD 1080p** | `1920 × 1080` | `16:9` | YouTube, widescreen presentations, standard web video |
| **4K Ultra HD** | `3840 × 2160` | `16:9` | High-detail desktop and TV playback |
| **Vertical** | `1080 × 1920` | `9:16` | Reels, Shorts, TikTok, and mobile stories |
| **Square** | `1080 × 1080` | `1:1` | Square social feeds and embeds |
| **HD 720p** | `1280 × 720` | `16:9` | Fast draft reviews and lightweight sharing |

## How to Export

1. Make sure at least one media clip is placed on the timeline.
2. Click the **Export Video** (download) icon in the top-right header bar.
3. A progress notification will appear in the bottom-right corner showing frame rendering and encoding progress (`0%` to `100%`).
4. Keep the browser tab open until **Export Complete!** appears—your finished `export.mp4` (or selected container format) will download automatically.
