# Troubleshooting & Tips

If you run into playback slowdowns or export issues while editing, try the steps below.

## Export Stops or Runs Out of Memory

Large projects—especially long 4K timelines—require substantial system memory.

- **Lower Project Resolution**: Open **Project Settings -> Canvas** and switch from `4K` to `1080p` or `720p`.
- **Lower Frame Rate**: Set **FPS** to `30` or `24` if you do not require `60 FPS`.
- **Free System Memory**: Close unused browser tabs and background applications before starting an export.
- **Trim Unused Footage**: Split and delete unneeded sections of long source clips before exporting.

## Export Fails to Start

- **Check Timeline Contents**: Make sure your timeline contains at least one video, image, or audio clip (VFX-only timelines with no media clips cannot be exported).
- **Check Internet Connection**: Ensure you have an active connection if exporting for the first time in a new browser session.
- **Use a Supported Desktop Browser**: For the most reliable results, use an up-to-date version of Chrome, Edge, or Firefox on desktop.

## Choppy Preview Playback

- **Pause While Adjusting Effects**: When tweaking heavy effects like high **Blur** values, pause playback, adjust the slider in the Properties panel, and then press <kbd>Space</kbd> to preview.
- **Enable Hardware Acceleration**: Make sure hardware/graphics acceleration is turned on in your browser's system settings so video frames play smoothly.
- **Close Extra Tabs**: Keeping multiple heavy tabs open can reduce the memory and processing power available for smooth previewing.

## Missing Clips After Clearing Browser Data

Your imported media and project settings are saved locally in your browser. If you clear your browser site data or switch to a private/incognito window, your Media Bin will start empty—simply re-import your source files to continue editing.
