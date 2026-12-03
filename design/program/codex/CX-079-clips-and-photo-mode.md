# CX-079: Clips and a photo mode. The moments players want to share, captured without a hitch

> **Waits for `design/program/WISH-THE-REPLAY.md` (2026-12-02).** That work delivers the one recorder and the one
> playback stage. Do not build the rolling buffer in step 1 as a second recorder: when this plan starts, it records
> through that one.

Chunk: L/I · Wave 6 · Owners: CX-024's best-moment capture, CX-075's clip export, and the pause menu

## Build
1. **A rolling 8-second buffer:** keep the last 8 s of the sim's render inputs (snapshots, not video) in a ring buffer:
   a cheap memory cost, measured.
2. **`Save clip`** (pause menu, or a hotkey, default `F9`): re-render the buffer offscreen at 30 fps to a WebM
   (MediaRecorder) or PNG frames, locally. Never upload.
3. **Photo mode** (pause → `Photo`):
   - a free camera within 2 screens of your ship;
   - depth of field off or on;
   - the HUD hidden;
   - 3 lighting moods: as is, a low key, a rim;
   - save a PNG at 2× resolution.
4. **Never hitch:** the ring buffer has a fixed size, and the re-render happens only on request, with the game paused.

## Targets
| Target | Measure |
|---|---|
| The ring buffer costs ≤ 40 MB and ≤ 0.3 ms per frame | the probe |
| A clip re-renders an 8 s moment faithfully (frame-compare spot checks) | a test |
| Photo mode passes the bench and the controller walk | the bench |

## Don'ts
- No uploads, no accounts, no watermark beyond the game's name in the corner of clips (optional).
