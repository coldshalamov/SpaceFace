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

## Director's review · 2026-12-02 (this wins where the text above differs)

**Verdict: the Swarm frame is about right. Do not tighten it. The new camera in the working tree must prove it
did not lose anything before it lands.**

### The frame, measured
From the 2026-12-02 round-1 frame (`02-swarm-flight-a.png` in
`.devshots/play-route/source-720-d3d11-after-cook-receipt/`, 1280×720), using the hearth grate as the ruler (156 WU
across with its rim, `foundryLevelArchitecture.js`):

| Fact | Value |
|---|---|
| Scale at the middle of the picture | about 2.2 px per WU across, 1.9 px per WU in depth |
| Floor in view | about 570 WU wide by 390 WU deep at the middle; the tilt shows more depth toward the top |
| The player's hull | about 55 px long, 7.6% of the picture's height |
| A Wasp | about 35-40 px with its engine glow, about 5% |
| The gatehouse door face | 280 WU from the start, near the right edge. It was placed for this frame (the owner's "Doors Open on camera", 2026-11-30) |
| The Line's reach | 520 WU: already more than the half-width of the picture |

A tighter frame would put round 1's door off the picture and shorten every verb's reach. What hides the actors
today is the light: a grey hull on an orange floor under an orange wash with no shadow under it. That is fixed by
CX-181, CX-182 and CX-015, not by zoom. An earlier Director's-cut draft of this plan ordered a tighter frame
(a scale table, Rest 160 / Fight 125, and removing the `sqrt(1.6)` Swarm factor). **That draft is withdrawn. If any
of it was built, undo it:** `tabletopPolicy.js` keeps `swarmFrame = isSwarmControls(state) ? Math.sqrt(1.6) : 1`,
and no Rest/Fight/Wide scale table exists.

### The rewrite in the working tree
`src/data/cameraFraming.js`, `src/render/cameraFraming.js`, `test/cx-019-camera-framing.test.mjs` and a 700-line
change to `src/render/camera.js` build the text above (lead, threat lean, extent zoom, Line framing). The old
look-ahead, aim lead and composition code was replaced. A camera cannot be reviewed by a unit test alone. Before this
lands:

1. **Every camera test that existed before the rewrite passes unedited:** `camera-glide`,
   `camera-glide-integration`, `camera-focus-separation`, `camera-neutral-pair`, `camera-nimble-regime`,
   `camera-tether-containment`, `camera-director-governor`, `camera-occluders`, `camera-clearance-*`,
   `gyre-camera-composition`, `dense-scene-camera-legibility`, `fb-099-screen-shake`, `no-screen-shake`. A test
   that had to be edited is listed in the receipt with the old rule, the new rule and why.
2. **These shipped behaviours survive** (each was in `camera.js` at HEAD; check each one in the new file):
   - the cursor leads the frame (`aimLead` at HEAD). The text above only names travel lead; a mouse player
     aims where they look, so confirm the aim lead survived, capped at 12% of the picture;
   - in Swarm a Line release does not change the zoom (`0fcb41cb7f`); Adventure keeps
     `MASSLINE_RELEASE_ZOOM_MIN/MAX` 0.06/0.14;
   - boost and speed zoom (`BOOST_CAMERA_ZOOM_TARGET`, `SPEED_ZOOM_MIN/MAX`), the death push
     (`DEATH_CAM_PUSH_ZOOM`), docking and kill-cam framing, the chase-camera option, reduced motion;
   - no roll, no pitch kick, no offset from any impact.
3. **The lead is capped.** Travel lead 18% plus threat lean 10% can push the player 28% off centre: at 1280×720
   that is 360 px, and the instrument panel covers the lower-left 18% of the picture. The sum of all offsets is
   capped at 20% of the picture, and the player's hull never enters the panel's box or the minimap's box because of
   the camera's own offset.
4. **A before-and-after strip.** The same seeded bot run from HEAD and from the working tree, 12 frames each over:
   the first 10 s of round 1; one full Line swing and throw; a run to a far wall and back. Laid side by side in the
   receipt. The lead reviewer looks at it. If the new strip is not at least as steady, the rewrite does not land.

### Add, small (after the rewrite is proven)
1. **A guard.** `frameScaleAt(state, viewport)` (pixels per WU at the player's position) and a harness over bot
   frames: the player's hull never draws under 7.5% of the picture's height in Swarm.
2. **A player's choice in Settings** (CX-058), never changed by the game: **Camera: Standard / Close**. Standard is
   today's frame. Close is 15% tighter.
3. **Arrivals stay in the picture.** While a door within 700 WU is in its lamp or grind phase, the frame includes
   that door, opening slowly if it must (0.8 s) and returning slowly (1.6 s).
4. **A throw that would leave the picture is followed for 0.8 s** by opening the frame just enough to keep it in
   view. A throw that stays on screen changes nothing.

**Targets (in addition to the table above):** hull ≥ 7.5% of height in 100% of Swarm frames; the gatehouse door on
screen for the whole of round 1's reveal; the strip in item 4 accepted.
