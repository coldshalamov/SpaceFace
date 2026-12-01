# CX-019: The camera never loses the fight, never shakes, and frames what matters

Chunk: B · Wave 3 · Owners: the camera controller (grep `camera` in `src/render` and `src/core/presentation*`), the
chase-camera option (R3 on controller), and `design/program/FUN_CONVERGENCE_LOOP.md` ("the camera loses the fight" is a
named feel gut)

## Rules
No camera that reacts to the room (§7, "a seizure"). No shake (R10). The player's ship is always findable (CX-015).

## Creative call (made)
- **Approaches considered:**
  - (A) a fixed centre on the ship;
  - (B) lead-ahead in the velocity direction;
  - (C) a threat-aware framing that biases toward incoming danger;
  - (D) zoom by speed;
  - (E) zoom by the fight's extent.
- **Chosen:** B+C+E, all slow and damped.
  - Lead-ahead up to 18% of the screen in the travel direction.
  - Bias toward the centroid of threats within 1.2 screens, up to 10%.
  - Zoom out smoothly (over 0.8 s) when the fight's extent (you plus active threats plus your Line's target) exceeds
    80% of the view, within a preset band (±15%).
- **Amplified:** **the Line frames the swing.** While latched, the camera includes both ends of the Line, so the
  hummingbird orbit and the wrecking tow are always fully in frame.
- **Anchor:** Hotline Miami's mouse-lead camera, damped, and Asteroids-like readability. Smash Bros' fight-extent zoom,
  slowed.

## Build
1. Implement B, C and E with critically damped springs. Parameters go in one data file.
2. **The Line framing.**
3. **A test harness:** for 1,000 bot frames, the player is within the central 70% of the view, and ≥ 90% of active
   threats within 1 s of attacking are on screen.
4. **Options** in Settings (CX-058): lead-ahead off or on, and zoom band.

## Targets
| Target | Measure |
|---|---|
| The player is in the central 70% in 100% of frames | the harness |
| ≥ 90% of imminent attackers are on screen | the harness |
| 0 camera offsets from impacts | CX-018's test |

## Don'ts
- No shake, no punch zoom on hits, no rotation.
