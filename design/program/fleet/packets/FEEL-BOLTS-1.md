# FEEL-BOLTS-1 — bolts and trails move smoothly (the "inchworm" fix)

Seat: Devin SWE-2.1 (implementation). Commit each working step as soon as its tests are green: stage exact
paths only (never `git add -A` / `commit -a`), merge never rebase. Several agents share this checkout:
touch only the files listed below; if you need another file, say so in the receipt. Do NOT boot the
game (another agent holds the single game slot for a baseline); verification by frames comes later.
Write RECEIPT.md in your run folder with RAW command output for every check you claim. A claim
without pasted output counts as not done.

## The problem
The owner says weapon fire, hits and trails move in a "strange inchworm, hitchy" way. The sim runs at
a fixed 60 Hz in a worker; the main thread presents it. A code read found these causes:

A. Bolt streak is tick-anchored at the tail and frame-anchored at the head. The bolt shader draws the
   body from `aBoltPrev` to `aBoltPos` (src/render/weapons/energyBoltPool.js ~77-80). The presenter
   feeds the tail from the raw previous-tick position and the head from a per-frame lerp
   (src/render/weapons/presenter.js ~692-699, ~780). So the streak stretches within a tick, then the
   tail snaps forward on the next commit; it beats whenever display rate and 60 Hz drift.
B. Double interpolation on two clocks: on the production route projectile `pos` is already blended and
   coasted on the combat-packet clock (src/runtime/committedCombatFrame.js ~177-205,
   src/runtime/projectileDrawFrames.js ~140-146); the presenter then lerps prevPos->pos AGAIN by the
   snapshot-fence alpha (src/render/vfx.js ~11787, src/render/renderer.js ~35686).
C. Two playout clocks: ships follow the snapshot fence; projectiles and combat actors follow
   committedCombatFrame with its own monotone hold (~196-198). A bolt and the muzzle it left can slide.
G. Skipped ticks snap: interpolation is dropped unless `receivedTick + 1 === coverageTick`
   (projectileDrawFrames.js ~105), so any coalesced packet makes every bolt hop.
D. Trail heads update below display rate: projectile wakes emit at 45 Hz (vfx.js ~1178, ~11814), NPC
   engine ribbons sample at 30 Hz (~1168, ~16246), reduced-tier trails rebuild every third frame
   (~984, ~15459-15464, ~16255-16263).
Line numbers are approximate (files changed since); re-locate by reading.

## What to build (in this order, one commit each)
1. ONE presented position per projectile. On the committed route, remove the second lerp. Build the
   streak from head and velocity: tail = head - velocity * streakTime (a fixed, per-recipe streak time,
   clamped to the distance travelled since spawn so a fresh bolt does not draw behind the muzzle).
   Never use the raw previous-tick position for the tail.
2. Skipped ticks: when a packet coalesces ticks, extrapolate from the last known position and velocity
   instead of dropping interpolation (bounded: never extrapolate past the bolt's lifetime/impact).
3. ONE playout clock: slave the combat frame's presented sim time to the snapshot fence's presented
   time (src/render/snapshotFence.js), so ships, muzzles and bolts are drawn at the same instant. Keep
   the monotone guarantee (time never runs backward) without a separate hold.
4. Trail heads every frame: keep history sampling at its cadence, but re-seat the head vertex (and the
   emit point) on every rendered frame at the presented position, for projectile wakes, engine
   ribbons and reduced-tier trails.

## Files you own
src/render/weapons/presenter.js, src/render/weapons/energyBoltPool.js,
src/runtime/projectileDrawFrames.js, src/runtime/committedCombatFrame.js, src/render/snapshotFence.js,
the trail sections of src/render/vfx.js (only the sampling/head code named above), and
src/render/engineTrailSurfaces.js. Plus new focused tests under test/.

## Verify (no game boot)
- New unit tests: (a) for a bolt moving at constant velocity, presented streak length is constant
  across a sequence of frames at 60, 90 and 144 Hz display against a 60 Hz sim with jitter, and the
  head spacing per frame is even (variance near zero); (b) a coalesced packet (ticks 10 -> 13) yields
  continuous head positions; (c) ship pose and bolt spawn point are drawn at the same presented time;
  (d) a trail head equals the presented position on every frame.
- Run the existing tests that cover these files (grep test/ for the module names) and
  `npm run check:sim` (presentation-only work must NOT move it). Paste raw output.
