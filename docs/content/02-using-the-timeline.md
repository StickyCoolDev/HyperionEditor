# Using the Timeline

Each sequence has its own timeline for arranging video, audio, text, and effect layers.

## Adding Clips to Tracks

- **From Media Panel**: Drag any item directly onto a timeline track, or click the **+** icon on a media item to insert it at the playhead.
- **From Timeline**: Right-click or press and hold empty track space, click **Add new media**, and choose a clip or effect.

## Managing Tracks

Sequences start with `V2`, `V1`, and `A1`, and can be customized per sequence:

- **Track Menu**: Right-click or press and hold a track header on the left (or empty space below tracks).
- **Actions**: Choose **Add Track Below**, **Add VFX Track** (`FX1`, `FX2`, ...), or **Delete Track**.

Higher video tracks render above lower tracks.

## Moving, Trimming, and Splitting

- **Scrub Playhead**: Click or drag along the top time ruler.
- **Move Clips**: Drag horizontally to shift timing, or vertically across compatible tracks (`V`, `A`, or `FX`).
- **Trim Edges**: Drag the left or right edge handle of a clip. Left-edge trims preserve existing keyframe alignment.
- **Split Clip**: Position the playhead and press <kbd>S</kbd> or click **Scissors**. Keyframes are split cleanly across both halves with matching interpolated values at the cut point.

## Magnetic Snapping

- **Toggle**: Click the **Magnet** icon or press <kbd>N</kbd>.
- **Snap Targets**: Snaps clip edges and trim handles to clip boundaries across all tracks and the playhead, shown with a vertical guide line.
- **Bypass**: Hold <kbd>Alt</kbd> while dragging or trimming for free placement.

## Preview Transform Handles

Selecting a **video**, **image**, or **text** clip beneath the playhead shows a transform box in the Program Monitor:

- **Move**: Drag inside the box.
- **Resize**: Drag corner handles (hold <kbd>Shift</kbd> to lock aspect ratio).
- **Rotate**: Drag the top circular handle (`-180°` to `180°`).
- **Exact Values**: Edit `Pos X`, `Pos Y`, `Width`, `Height`, `Opacity`, and `Rotation` in the **Inspector**, or click **Fit Canvas**.

## Context Menu, Undo, and Zoom

Right-click or press and hold any clip for **Split at Playhead**, **Split Audio to Track**, **Mute / Unmute Video Audio**, or **Delete Clip** (<kbd>Backspace</kbd> / <kbd>Delete</kbd>).

Undo/Redo (<kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd>) is tracked independently per sequence. Zoom from `20%` to `500%` using the toolbar slider or <kbd>Ctrl</kbd>/<kbd>Alt</kbd> + scroll.
