# Audio & Project Settings

Use **Project Settings**, the **Properties** panel, and timeline audio tracks to split audio from video, animate volume levels, and control sound quality, canvas dimensions, frame rate, and editor appearance.

## Working with Audio Tracks

- Place audio files (`.mp3`, `.wav`, and other supported audio formats) onto track **A1**, or add additional audio tracks from the track header menu (**Right-click** / **press and hold** a track header -> **Add Track Below**).
- Audio clips can be dragged horizontally to align with dialogue or music cues, dragged vertically between audio tracks, trimmed from either edge, and split at the playhead using <kbd>S</kbd>.
- Video clips placed on video tracks play their built-in audio automatically unless muted or split onto a separate track.

## Splitting Audio from Video

You can detach a video clip's audio onto its own dedicated audio track so you can move, trim, duck, or delete the audio independently of the picture:

1. Select any **video clip** on the timeline.
2. Trigger **Split Audio** in any of four ways:
   - Press <kbd>E</kbd>.
   - Click the **Split Audio** (waveform) icon in the timeline toolbar.
   - Click **Split Audio** under **Video Audio** in the **Properties** panel.
   - **Right-click** the video clip and choose **Split Audio to Track**.

When split, Hyperion mutes the source video clip (marked with `[MUTED]` on the clip label) and creates an independent audio clip aligned to the exact same start position, duration, and trim offset. If existing audio tracks overlap that time range, Hyperion automatically creates a new audio track (`A2`, `A3`, etc.) so nothing collides.

## Muting & Keyframing Audio Volume

- **Mute / Unmute Video Audio**: Select a video clip and click **Mute** / **Unmute** in the **Properties** panel (or right-click the clip and toggle **Mute Video Audio**).
- **Audio Level & Keyframes**: For any audio clip or unmuted video clip, adjust **Audio Level** (`0%` – `100%`) in the **Properties** panel. Click the **◆** keyframe button next to **Audio Level** to animate fade-ins, fade-outs, or music ducking under dialogue during both live preview and final export.

## Audio Output Settings

Click the **Settings** (gear) icon in the top header bar and open the **Audio** tab to configure your project's sound settings:

- **Include Audio Stream**: Toggle whether audio is included when exporting your project.
- **Audio Bitrate**:
  - `128 kbps (Compact)` — Smaller file size for quick previews.
  - `192 kbps (Standard AAC)` — Balanced quality for web and social video.
  - `256 kbps (High)` — Crisp audio for dialogue and music.
  - `320 kbps (Studio)` — Maximum clarity for music-focused edits.
- **Sample Rate**: Choose between `44.1 kHz (CD Audio)`, `48.0 kHz (Standard)` (recommended for most video), and `96.0 kHz (Hi-Res)`.

Click **Save Settings** to apply your choices, or **Reset Defaults** to restore original values.

## Canvas & Resolution Settings

In **Project Settings -> Canvas**, configure the shape, frame rate, and backdrop of your video:

- **Resolution Presets**: Pick `1920 × 1080 (16:9 Full HD)`, `1080 × 1080 (1:1 Square)`, `1080 × 1920 (9:16 Vertical)`, `3840 × 2160 (16:9 4K UHD)`, `1280 × 720 (16:9 HD)`, or **Custom Dimensions**.
- **FPS (Frames Per Second)**: Choose `24`, `25`, `29.97`, `30`, or `60` FPS.
- **Size (W / H)**: Enter custom pixel widths and heights between `128` and `7680`.
- **Canvas Background**: Use the color picker or enter a hex code (such as `#000000`) to set the background color shown behind clips or empty spaces.

## Switching Colour Themes

You can personalize the editor interface at any time using the **Theme** dropdown in the top header bar or inside **Project Settings -> Appearance**:

- **Default Dark**
- **White Mode**
- **Purple-ish Mode**
- **GitHub Dark Mode**

Your selected theme is saved automatically for future sessions.
