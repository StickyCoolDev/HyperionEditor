# Visual Effects (VFX)

Hyperion lets you apply non-destructive visual effects to any portion of your timeline using dedicated **VFX tracks**. Because effects sit on their own timeline blocks, you can move, trim, split, keyframe, and fine-tune them independently of your video clips.

## Adding a VFX Track and Effect

1. **Right-click** or **press and hold** on any track header (or the empty space below your tracks) and choose **Add VFX Track**.
2. **Press and hold** on an empty spot inside the new VFX track until **Add new media** appears, then click it.
3. Choose an effect from the **Available Effects** grid to insert an amber VFX block onto the timeline.

## Available Effects

| Effect | What It Does | Adjustable Settings |
|---|---|---|
| **Blur** | Softens the entire preview frame | **Blur Amount** (`0` – `50 px`) — keyframeable |
| **Brightness** | Increases or decreases overall exposure | **Brightness Amount** (`0` – `3`) — keyframeable |
| **Contrast** | Adjusts tonal contrast between lights and darks | **Contrast Amount** (`0` – `3`) — keyframeable |
| **Grayscale** | Removes color for a monochrome or black-and-white look | **Grayscale Amount** (`0` – `1`) — keyframeable |
| **Color Tint** | Overlays a colored tint across the frame | **Color Picker** & **Tint Opacity** (`0` – `1`) — keyframeable |
| **CRT Scanlines** | Adds retro horizontal scanlines and a subtle edge vignette | On/Off during block duration |
| **Camera Shake** | Adds dynamic handheld or impact camera motion | **Shake Intensity** (`0` – `100`) — keyframeable |

## Customizing, Timing, and Keyframing Effects

- **Adjust Effect Strength**: Click any VFX block on the timeline to open its controls in the **Properties** panel on the right, then drag the sliders or pick a tint color while watching the live preview.
- **Animate Effects with Keyframes**: Click the **◆** keyframe toggle beside **Blur**, **Brightness**, **Contrast**, **Grayscale**, **Shake Intensity**, or **Color Tint** to fade effects in and out, pulse camera shake on impacts, or shift tint colors smoothly over time.
- **Control Timing**: Drag the VFX block left or right to choose when the effect begins, drag it vertically between VFX tracks, or drag its left and right edges to shorten or extend how long the effect lasts.
- **Layer Multiple Effects**: Place multiple VFX tracks or split a VFX block with <kbd>S</kbd> to combine effects (for example, pairing **CRT Scanlines** with **Color Tint** or **Camera Shake**).
