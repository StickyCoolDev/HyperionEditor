# Using the Timeline

The timeline at the bottom of the screen is where you assemble your edit, align clips cleanly, adjust layers, trim and split footage, and manage keyframe timing.

## Adding Clips to Tracks

Once your media is imported into the **Project Media Library**:

1. Move your cursor to the track and time position where you want the clip to appear.
2. **Press and hold** on empty space in the timeline until the **Add new media** popup appears.
3. Click **Add new media** to open the selector modal, then click any clip in your library (or upload a new one) to place it onto that track.

## Managing Tracks

Hyperion starts with video tracks (`V2`, `V1`) and an audio track (`A1`), and you can customize them at any time:

- **Open the Track Menu**: **Right-click** or **press and hold** on any track header on the left (such as `V1` or `A1`), or on empty space below the last track.
- **Add Track Below**: Inserts a new video or audio track below the selected track and automatically updates track numbers.
- **Add VFX Track**: Adds a dedicated visual effects track where you can place effect blocks.
- **Delete Track**: Removes the selected track and any clips on it.

When video or image clips overlap across multiple video tracks at the same time, higher video tracks (such as `V2`) appear on top of lower tracks (`V1`).

## Moving, Trimming, and Splitting Clips

- **Scrubbing the Playhead**: Click or drag anywhere along the top time ruler to move the playhead and preview different moments of your edit.
- **Moving Across Time and Tracks**: Click and drag the body of any clip left or right to change when it starts, or drag vertically to move it onto another compatible track (video and image clips between video tracks, audio clips between audio tracks, and VFX clips between VFX tracks).
- **Trimming Edges**: Drag the left or right edge handle of a selected clip inward or outward to adjust its start point or duration. Trimming from the left edge preserves the timeline alignment of any existing keyframes on that clip.
- **Splitting a Clip**: Move the playhead to the exact spot where you want to make a cut, select the clip (or leave it beneath the playhead), and either click the **Scissors** icon in the timeline toolbar or press <kbd>S</kbd>. If the clip has keyframes, Hyperion splits them cleanly across both halves and inserts matching interpolated keyframes at the cut point so motion remains seamless.

## Magnetic Snapping & Gap-Free Alignment

**Magnetic Snapping** helps you butt clips directly against each other with zero blank frames or gaps between edits:

- **Toggle Snapping**: Click the **Magnet** icon in the timeline toolbar or press <kbd>N</kbd> to turn snapping on or off (enabled by default and remembered between sessions).
- **Snap Targets**: When dragging a clip or trimming its left or right edge, Hyperion automatically snaps to the **start and end edges of clips across all tracks** as well as the **Playhead**.
- **Visual Snap Guide**: A dashed vertical guide line appears across the timeline whenever a clip edge or trim handle locks onto a snap target.
- **Temporary Bypass**: Hold <kbd>Alt</kbd> while dragging or trimming to temporarily bypass snapping for freehand placement without changing the toolbar toggle.

## Positioning, Resizing, and Rotating Clips

When you select a **video** or **image** clip while the playhead is over it, a blue transform box appears around the clip inside the **Preview** window:

- **Move**: Drag inside the bounding box to reposition the clip on screen.
- **Resize**: Drag any corner handle to scale the clip. Hold <kbd>Shift</kbd> while dragging a corner handle to keep the clip's original proportions.
- **Rotate**: Drag the circular rotation handle extending from the top edge of the box to rotate the clip between `-180°` and `180°`.
- **Precision Controls**: Use the **Transform & Tween** section in the **Properties** panel to type exact `Pos X`, `Pos Y`, `Width`, `Height`, `Opacity (%)`, and `Rotation (°)` values, or click **Fit Canvas** to center and scale the clip to fill your project frame.

## Clip Context Menu & Deleting Clips

**Right-click** (or **press and hold**) any clip on the timeline to open its context menu:

- **Split at Playhead**: Cuts the clip at the current playhead position.
- **Split Audio to Track** *(video clips)*: Mutes the video clip and copies its audio onto an independent audio track.
- **Mute / Unmute Video Audio** *(video clips)*: Toggles the video's built-in audio on or off.
- **Delete Clip**: Prompts to remove the clip from the timeline without deleting the source file from your Media Bin. You can also select a clip and press <kbd>Backspace</kbd> or <kbd>Delete</kbd> to remove it immediately.

Use the **Undo** and **Redo** buttons in the timeline toolbar (or <kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd>) to revert or restore any edit, including keyframes and split audio clips.

## Zooming and Navigating

- **Zoom Slider & Buttons**: Use the **Zoom Out** (`-`) and **Zoom In** (`+`) buttons or drag the zoom bar on the right side of the timeline toolbar (`20%` to `500%`).
- **Mouse Wheel Zoom**: Hold <kbd>Ctrl</kbd> or <kbd>Alt</kbd> while scrolling anywhere on the timeline, or scroll directly over the top time ruler.
- **Pan Left / Right**: Click and hold the left/right arrow buttons in the timeline toolbar, or press <kbd>←</kbd> / <kbd>→</kbd> (or <kbd>A</kbd> / <kbd>D</kbd>). Hold <kbd>Shift</kbd> to pan faster.
