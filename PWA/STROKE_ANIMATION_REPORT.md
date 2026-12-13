# Native Stroke Order playback

## Root cause

The previous PWA animated its own SVG polyline clipped to the stroke shape. Each stroke took `clamp(0.42 × median length, 260, 850) / speed` milliseconds. On each animation frame, linear progress changed a normalized dash offset from 1 to 0. A 200-unit round cap started at the first median point, with no lead-in. For a small stroke, the initial cap could cover almost its entire contour. The code used vanilla DOM and requestAnimationFrame throughout.

The shortest stroke of 谢 is stroke 6, with a median length of 98.07 data units. The pre-patch production build’s first visible frame started at the original median point. Reproducing its old mask at 2% of the stroke’s normalized animation time painted 99.9% of the contour area. This was a mask geometry issue even though the old renderer gave that stroke 260 ms at 1.0x. The native duration for the same stroke is about 232.7 ms at 1.0x or 465.4 ms at 0.5x.

## Implementation

The PWA calls the official `animateCharacter()` API in Hanzi Writer 3.7.3, the same version embedded in `Hanzi GIF Maker v1.4.html`. The library is bundled with the application and its `charDataLoader` supplies the existing locally decoded vectors and medians. [Hanzi Writer animation and data loading documentation](https://hanziwriter.org/docs.html).

The native version computes each stroke’s duration as `(strokeLength + 600) / (3 × speed)` and eases time with `(1 - cos(π × t)) / 2`. It extends the mask’s starting point by 100 data units, clips it to the original contour, and draws with a 200-unit stroke, round caps, and miter joins. Its two dash lengths are `strokeLength + 100` and its offset is `0.999 × dashLength × (1 - easedProgress)`. Playback uses the library’s own frame scheduler. The PWA retains its existing zero extra delay between strokes. The GIF Maker comparison uses its supplied `100 / speed` delay.

The visible counter follows completed native SVG masks. Selecting another character or leaving the page cancels playback. The existing controls and grid use their current layout and theme colors.

## Reference comparison

For each of 谢, 必, 永, 我, 你, 好, 星, 期, 一 and 小, the browser compared sampled clipped mask coverage using the native SVG geometry from the GIF Maker’s Replay engine and its supplied `nativePartial` Canvas function. The comparison used the same local stroke coordinates and normalized time. The table shows the shortest stroke in 谢. Percentages describe the area covered by ink within the original contour.

| Stroke time elapsed | Old PWA mask | Original Replay mask | Native GIF mask |
| --- | ---: | ---: | ---: |
| 2% | 99.9% | 11.1% | 11.1% |
| 8% | 100% | 14.1% | 14.1% |
| 20% | 100% | 31.6% | 31.5% |
| 40% | 100% | 84.7% | 84.6% |
| 100% | 100% | 100% | 100% |

The coverage test isolates one stroke at a time. It does not measure phone display refresh or GIF encoder timing. Browser timing, controls and offline results are recorded in [the test report](../TEST_REPORT.md).

