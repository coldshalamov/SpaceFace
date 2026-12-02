# THE POLISH PROGRAM: twelve workflows that make the SAME game feel like a 2026 A-list release (run before new features)

**The owner, 2026-12-01:** "this game isn't nearly as polished as a game on steam would be... It's more than making
extra features... there's quite a bit of technical magic that has to happen to produce the experience."

So this program comes **first.** It changes almost nothing a player would name as a feature. It changes how everything
looks, moves, sounds, loads and holds together.
- Run the workflows in order. Each is a repeatable loop: **measure → find the worst offender → fix it the way shipped
  engines do → gate it so it never comes back.**
- Repeat each loop until its gate is green. Then keep the gate in CX-006, so regressions fail on the day they land.
- New-feature plans (signature moments, wagers, weather, and the rest) wait until workflows P1-P8 are green.

## P1. Frame pacing: smooth beats fast
The A-list standard is consistent frame delivery, not average fps.
- **Fixed sim step plus render interpolation:** every rendered transform is interpolated between the last two sim
  states with alpha = accumulator / step. That covers ships, debris, effects anchors, the camera, the Line and UI
  anchors. Nothing may render a raw latest-sim pose. Find every object that snaps once per sim tick, which shows as
  judder at 30 or 60 fps.
- **Frame-time consistency:** measure the variance, not the mean.
  - Gate: p99 frame time ≤ 1.25× the median.
  - Gate: no frame over 2× the target in a 10-minute bot run.
  - Gate: present intervals aligned to vsync, with no alternating 16/33 ms cadence at 60.
- **Zero-allocation frame:** the render, HUD and audio paths allocate nothing per frame, using pooled vectors, scratch
  arrays and preallocated strings. GC pauses are the classic web-game hitch. Gate: heap growth per frame = 0 in a
  60-second steady scene, from Chrome's sampling heap profiler.
- **No first-use stutter:** precompile every shader program and pipeline the game can use (the PSO-cache technique)
  behind the title (CX-002). Gate: 0 program compiles after the first control, for 30 minutes of mixed bot play.

## P2. Motion quality: nothing jitters, snaps or pops
- **Camera:** critically damped springs only (CX-019). Snap to whole render pixels at the end of the chain, to avoid
  shimmering on static geometry. No jitter when the ship is still.
- **Every value that changes visibly eases:** HUD numbers roll, bars drain, lights fade over 80-300 ms, and colours
  crossfade. Any instant change a player can see is a defect, except hit flashes.
- **Animation blending:** state changes on ships (boost on or off, thruster sets, recovery from a tumble) blend over
  100-200 ms. Never a one-frame switch.
- **LOD and residency transitions:** dithered crossfades, using screen-door transparency over about 250 ms, instead of
  swapping meshes. Combined with CX-004, nothing ever pops.

## P3. Image quality: the techniques that separate "web game" from "game"
- **Anti-aliasing:** temporal AA (TAA with a sharpen pass) or SMAA at Low, with MSAA where TAA ghosts on thin lines
  (the Line, trails). Gate: no stair-stepping on hull edges or the Line in 1:1 crops.
- **Shadow stability:** shadow-map texel snapping (stable cascades), so shadows don't swim as the camera moves. Use
  slope-scaled bias tuned per material to remove acne and peter-panning.
- **Textures:** anisotropic filtering at 8-16×, mipmaps on everything, KTX2/Basis with correct colour spaces (sRGB for
  albedo, linear for normal and ORM). Gate: an audit that every texture has mips and the correct colour space.
- **Particles and transparency:**
  - depth-faded soft particles, so no hard intersection lines with hulls or decks;
  - correct sort order for transparents;
  - premultiplied alpha.
- **Ambient occlusion:** a cheap GTAO or SSAO at half resolution, so contact shadows ground ships on decks and props on
  floors. "Floating" is often missing AO.
- **Colour pipeline:** a linear lighting workflow, one tonemapper (CX-118), a fixed exposure per scene, and the UI
  composited in the correct colour space (no washed-out HUD).
- **Z-fighting and decals:** polygon offset for decals. Gate: an audit of coplanar surfaces in every arena.

## P4. Game feel: the craft of a hit
- **Every player action answers within 1 frame** in three channels: visual, audio and haptic (CX-005, CX-018, CX-140).
- **Anticipation and follow-through:** powers wind up for 2-4 frames (a light gathers) and leave a residue (dust
  settles, sparks cool). Kills have a 3-frame impact moment on the body (CX-018).
- **Per-body hit-stop** (target only, 60-90 ms) on heavy hits, never the global clock.
- **Sound layering:** each impact plays a transient, a body and a tail, from different samples (CX-066). Single-sample
  hits sound cheap.
- **Gate:** the frame-diff test (a visible change within 1 frame of every input), and CX-007's "danger reads" metric.

## P5. Audio polish: the mix of a shipped game
- **A master bus with a limiter** (no clipping ever) and a gentle compressor on SFX.
- **Ducking:** music under combat (the existing −3.1 dB) and SFX under radio lines.
- **Spatialisation:** stereo panning by screen position, distance attenuation, and a subtle doppler on fast fly-bys.
- **No clicks or pops:** every start and stop gets a 5-10 ms fade. Loops are seamless (CX-065).
- **Voice management:** priority-based voice stealing that never drops the player's own sounds (AUDIO-AUDIT-1's caps).
- **Gate:** an offline render of a busy 60 s Swarm bounce checked for clipping (true peak ≤ -1 dBTP), clicks
  (sample-discontinuity scan), and loudness within targets.

## P6. Interface polish: the invisible professionalism
- **No layout shift:** reserved space for changing text, tabular figures, fixed-width numeric boxes.
- **Focus management:** focus never lost, never on a hidden element, always returning to the triggering control when a
  modal closes.
- **Input glyphs switch** instantly between keyboard, pad and touch (CX-072).
- **Every screen at every size:** 720p, 1080p, 1440p, 4K (UI scale), ultrawide (21:9 safe areas), phone.
  - Gate: the bench at all sizes, with no clipped text, overlapping elements or offscreen controls.
- **Transitions:** screens fade or slide over 180-300 ms. No hard cuts and no white flashes. The cursor and controls
  are never visible during transitions.

## P7. Stability: it never breaks
- **Chaos soak:** an 8-hour run of CX-007 bots with randomised inputs (fuzzing) across both modes, with random alt-tab,
  resize, pause, save/load and quit/continue.
  - Gate: 0 crashes, 0 unhandled errors, 0 stuck states (CX-008, CX-009).
- **Edge cases:** display change mid-game, GPU context loss, low memory (allocate pressure on purpose), slow disk, a
  missing asset (graceful fallback, never a crash), and a corrupt save.
- **Determinism audit:** run the same seed twice, and the state hashes must match. Catches hidden `Math.random` or
  wall-clock use.
- **An error budget of 0:** any console error in a bot run is a bug, with an owner and a fix.

## P8. Loading and boot: never a black screen
- **CX-002's targets,** plus progressive streaming by distance and visibility with prefetch along the route (CX-004).
- The first frame is a lit scene within 2 s of the window. No progress bar over black.
- **Gate:** a cold-boot trace recorded each night, with time to title and time to first control on the scoreboard
  (CX-080).

## P9. Perceptual regression testing: the A-list QA backbone
- **Golden images:** the 24 fixed moments (CX-080), captured nightly at fixed seeds and compared with the last approved
  set using a perceptual metric (SSIM or FLIP).
- Differences over a threshold are flagged with side-by-side crops. Your vision review (DEFINITION-OF-DONE) accepts or
  rejects each one, and approved changes become the new goldens.
- **Performance CI:** every merge records frame-time percentiles, sim ms per tick, memory and load times on the fixed
  scenarios. A regression of more than 5% blocks the merge.

## P10. Engineering professionalism: the codebase behaves like a studio's
- **One system per idea** (CX-081), clear ownership (MODULE_MAP), and data-driven tuning: no literals in gameplay
  code, numbers in data files (the decided sheets).
- **Types at boundaries:** JSDoc types checked by `tsc --checkJs` on the sim, its messages and the save schema. Lint
  rules for the refusals (CX-139).
- **Instrumentation:** named timing scopes on every owner (CX-082's overlay), always available in dev builds and free in
  show builds.
- **Reproducible release candidates** only (CX-104).

## P11. Hardware coverage: it runs well where players are
- **Test matrix:**
  - the owner's laptop (Intel integrated, preset Low, the reference);
  - a mid discrete GPU (High);
  - a 4-core low-end (Low);
  - Chrome, Edge and Firefox;
  - a mid-range phone (CX-071).
- **The boot probe** picks the preset once (the owner's rule), and the preset is right on each machine. Gate: each
  matrix row holds its target, or is refused with the plain message (CX-070). Use emulation, documented, until
  hardware exists.

## P12. The polish pass: the finishing loop (last, and forever)
- Every week, play the 24 moments and the first ten minutes of both doors yourself (with vision, frame by frame).
- List the 20 smallest things that look or feel off: a 1-pixel misalignment, a sound slightly late, an ease that
  overshoots, a colour that doesn't match the palette, a frame that hitches.
- Fix all 20. This is how shipped games get their polish: hundreds of tiny fixes, not features.
- Log them in `.devshots/codex/POLISH-LOG.md` with before and after crops.

## Order and gates (add each gate to CX-006 as it turns green)
P1 → P7 → P2 → P3 → P4 → P5 → P6 → P8 → P9 → P10 → P11 → P12 (continuous).

**The bar:** a stranger who plays it next to a polished Steam game of the same genre cannot point to a technical seam:
no judder, hitch, pop, clip, shimmer, click, dead frame or black screen.
