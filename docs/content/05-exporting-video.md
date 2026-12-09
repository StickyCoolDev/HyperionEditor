# Exporting Your Video

Render the active sequence—including multi-track video, text layers, keyframed transforms, visual effects, and mixed audio—directly in your browser.

## Export Options

Open **Project Settings -> Export** (or switch to the **Export** workspace mode and click **Format & Codec Settings**) to configure output:

- **Container Format**: `.mp4`, `.webm`, or `.mov`
- **Video Codec**: `H.264 / AVC`, `H.265 / HEVC`, `VP9`, or `AV1`
- **Compression & Bitrate**: `Standard`, `High Quality`, or `Fast`, with target bitrate from `2` to `50 Mbps` (`12 Mbps` default)
- **Fast Start (Web MOOV)**: Keeps `.mp4` metadata at the start of the file for instant web playback

## Common Presets

| Preset | Dimensions | Ratio | Typical Use |
|---|---|---|---|
| **Full HD 1080p** | `1920 × 1080` | `16:9` | Widescreen web and YouTube |
| **4K Ultra HD** | `3840 × 2160` | `16:9` | High-resolution desktop and TV |
| **Vertical** | `1080 × 1920` | `9:16` | Shorts, Reels, TikTok |
| **Square** | `1080 × 1080` | `1:1` | Square social feeds |
| **HD 720p** | `1280 × 720` | `16:9` | Fast drafts |

## Exporting the Active Sequence

1. Select the sequence tab you want to render and ensure at least one media, text, or audio clip is on the timeline.
2. Click **Export** in the top-right header (or **Export Video** in the **Export** workspace panel).
3. Keep the tab open while frame rendering and encoding reach `100%`.
4. The finished video downloads automatically using the active sequence's name (for example, `sequence-1.mp4`).
