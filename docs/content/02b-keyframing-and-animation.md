# Keyframing & Animation

Animate transforms, typography size, visual effects, and audio levels smoothly over time.

## Animatable Properties

| Clip Type | Animatable Properties |
|---|---|
| **Image & Video** | `Pos X`, `Pos Y`, `Width`, `Height`, `Opacity (%)`, `Rotation (°)` |
| **Text Layers** | `Pos X`, `Pos Y`, `Width`, `Height`, `Font Size`, `Opacity (%)`, `Rotation (°)` |
| **Visual Effects (FX)** | `Blur (px)`, `Brightness`, `Contrast`, `Grayscale`, `Shake Intensity`, `Color Tint` |
| **Audio & Unmuted Video** | `Audio Level` (`0%` – `100%`) |

## Creating & Editing Keyframes

Each animatable row in the **Inspector** includes `< ◆ > ×`:

1. Select a clip and move the playhead to the start frame.
2. Click **◆** to add a keyframe (turns amber when active at the playhead).
3. Move the playhead to another frame and adjust the value or canvas transform gizmo—Hyperion updates or inserts a keyframe automatically.
4. Use **<** / **>** to jump between keyframes, or **×** to clear all keyframes on that property.

## Timeline Keyframe Diamonds

- **Select & Jump**: Click any diamond along the bottom of a clip to jump the playhead there.
- **Retime**: Drag a diamond horizontally along the clip (snaps to playhead).
- **Delete**: Select a diamond and press <kbd>Backspace</kbd> / <kbd>Delete</kbd>, or click **Delete** in the Active Keyframe bar.

## Easing Curves

When a keyframe is active at the playhead, choose its interpolation curve in the **Active Keyframe** bar:

| Easing | Motion |
|---|---|
| **Linear** | Constant speed between keyframes |
| **Ease In** | Starts slow, accelerates out |
| **Ease Out** | Starts fast, decelerates smoothly |
| **Ease In-Out** | Smooth acceleration and deceleration |
| **Hold (Step)** | Holds value until the next keyframe |
