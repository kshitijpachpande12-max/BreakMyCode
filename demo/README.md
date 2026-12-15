# BreakMyCode demo assets

These files were captured from the running app and are ready for Devpost's **Project Files** section.

## Video

- `breakmycode-demo.mp4` — 44 seconds, 1280 × 720, 60 fps, H.264, no audio. Scene changes use short crossfades.
- Shows the real browser flow: initial answer sheet → load **Subarray sum · bug** → **Check my code** → smallest failing input → reveal all three hints → load **Inversions · correct** → no failing case after 200 generated cases.
- Captions are burned in, so the video is understandable without sound.

## Screenshots

| File | Shows |
| --- | --- |
| `screenshots/01-initial.png` | Empty red-pen answer sheet and saved-example buttons |
| `screenshots/02-example-loaded.png` | Subarray sum bug loaded from a saved example |
| `screenshots/03-failure.png` | Smallest failing input `1 0 / 0`, expected `1`, actual `2` |
| `screenshots/04-hint-1.png` | First hint: what is special about the input |
| `screenshots/05-hint-2.png` | Second hint: the flawed assumption |
| `screenshots/06-hint-3.png` | Third hint: where to look, with no corrected code |
| `screenshots/07-correct-example.png` | Correct example completing 200 cases with no failure |

## Suggested Devpost upload order

1. `breakmycode-demo.mp4`
2. `screenshots/03-failure.png`
3. `screenshots/06-hint-3.png`
4. `screenshots/07-correct-example.png`

The remaining screenshots can be uploaded as a ZIP if Devpost allows more files.
