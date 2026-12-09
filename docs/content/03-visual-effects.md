# Visual Effects (VFX)

Apply non-destructive visual effects on dedicated **FX tracks** (`FX1`, `FX2`, ...), independent of your video clips.

## Adding Effects

- **Effects Workspace / FX Tab**: Switch to **Effects** mode in the top header (or open the **FX** tab in the right inspector) and click any effect card to insert it at the playhead.
- **FX Track Menu**: Right-click or press and hold a track header, select **Add VFX Track**, then right-click/hold empty space on the `FX` track and choose **Add new media**.

## Available Effects

| Effect | Behavior | Keyframeable Parameters |
|---|---|---|
| **Blur** | Softens the composite frame | `Blur Amount` (`0` – `50 px`) |
| **Brightness** | Adjusts overall exposure | `Brightness Amount` (`0` – `3`) |
| **Contrast** | Adjusts tonal contrast | `Contrast Amount` (`0` – `3`) |
| **Grayscale** | Desaturates to monochrome | `Grayscale Amount` (`0` – `1`) |
| **Color Tint** | Blends a color wash over the frame | `Color` & `Tint Opacity` (`0` – `1`) |
| **CRT Scanlines** | Retro scanlines and edge vignette | Duration-based |
| **Camera Shake** | Dynamic handheld or impact motion | `Shake Intensity` (`0` – `100`) |

## Timing & Layering

Click any FX block to adjust its sliders or keyframes in the **Inspector**. Drag FX blocks horizontally to shift timing, resize edges to change duration, split with <kbd>S</kbd>, or stack multiple `FX` tracks to combine effects.
