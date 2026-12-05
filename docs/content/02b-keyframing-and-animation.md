# Keyframing & Animation

Hyperion's keyframing system lets you animate clip positions, sizes, opacity, rotation, visual effects, and audio volume levels smoothly over time.

## Animatable Properties

You can add keyframes to any of the following properties in the **Properties** panel:

| Clip Type | Animatable Properties |
|---|---|
| **Image & Video Clips** | `Pos X`, `Pos Y`, `Width`, `Height`, `Opacity (%)`, `Rotation (°)` |
| **Visual Effects (VFX)** | `Blur (px)`, `Brightness`, `Contrast`, `Grayscale`, `Shake Intensity`, `Color Tint` (color & opacity) |
| **Audio & Unmuted Video Clips** | `Audio Level` (`0%` – `100%` volume) |

## Creating and Editing Keyframes

Each animatable property in the **Properties** panel includes a compact keyframe control strip (`<` `◆` `>` `×`):

1. **Select a Clip** on the timeline and position the **Playhead** where you want the animation state to occur.
2. **Toggle Keyframe (`◆`)**: Click the diamond icon next to a property to insert a keyframe at the playhead using its current value. The diamond turns amber whenever the playhead sits on an active keyframe.
3. **Move to Another Time & Adjust**: Scrub the playhead to a second point inside the clip and either click `◆` again or adjust the slider, number box, color picker, or preview transform gizmo. Once a property has at least one keyframe, modifying it automatically updates the keyframe at the playhead or inserts a new one.
4. **Jump Between Keyframes (`<` / `>`)**: Click the left or right chevron beside a property to jump the playhead directly to its previous or next keyframe.
5. **Clear Property Keyframes (`×`)**: Click `×` to remove all keyframes for that specific property and return it to a static value.

## Working with Keyframe Diamonds on the Timeline

Whenever a clip contains keyframes, diamond markers appear along the bottom edge of the clip on the timeline:

- **Select & Jump**: Click any diamond on a clip to select it and move the playhead to that keyframe's timestamp.
- **Retime Keyframes**: Drag a diamond left or right along the clip to change when the transition happens (diamonds snap cleanly to the playhead while dragging).
- **Delete Keyframes**: Select a diamond on the timeline and press <kbd>Backspace</kbd> or <kbd>Delete</kbd> to remove all keyframes at that timestamp, or click **Delete** inside the **Active Keyframe** bar in the Properties panel.

## Easing Curves

When the playhead rests on a keyframe (or a keyframe diamond is selected), the **Active Keyframe** inspector bar appears at the bottom of the Properties panel showing the keyframe's offset (for example, `+1.50s`) and an **Easing** selector:

| Easing Mode | Motion Behavior |
|---|---|
| **Linear** | Constant, even speed from one keyframe to the next |
| **Ease In** | Starts slowly and accelerates into the next keyframe |
| **Ease Out** | Starts fast and decelerates smoothly into the target value |
| **Ease In-Out** | Smooth acceleration at the start and gentle deceleration at the end |
| **Hold (Step)** | Keeps the keyframe's exact value until the next keyframe, then jumps immediately |
