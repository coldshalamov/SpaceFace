# D-FH2-SWEEP-B1 — BATCH: fix six first-hour bugs found by the show-build sweep

Seat: deepseek. This is a batch packet: follow the "Batch packets" section of `design/program/fleet/PROTOCOL.md`. It has 6 jobs.
- Write the receipt at minute 0, and update each row as its job lands.
- Commit each job as soon as its checks pass.
- At minute 30, skip any refuter that has not started. At minute 40, start nothing new.
- Write the final receipt right after the last commit, then exit. Do not sit idle after the receipt.
- Do not push. No game boots.
- Never run `git add -A`, `git add .` or `git add -N`. Stage exact paths only.
- **Shared files.** On 12-09 at 07:15, other agents had uncommitted edits in `src/ui/hud.js`, `src/systems/gamepad.js`,
  `src/data/inputContexts.js` and `src/save/saveSystem.js`, and a live session was editing hud.js and gamepad.js. For
  every file you touch, run `bash scripts/fleet/own-commit.sh begin <paths>` before your first edit. Commit with
  `bash scripts/fleet/own-commit.sh commit "<message> [fh2:<id>]" <paths>`, which commits only your own change. Never
  revert or restore another agent's hunks.

**Source.** On 12-08 at 21:40, eight Muse Ember reviewers swept the show build (`f0ebf62cdcf`). Sonnet skeptics then
confirmed each bug below against that build's code. Master has moved on since then, so **first check each bug at HEAD**.
If HEAD already fixes it, record "already fixed at HEAD by <sha>" in the receipt and move on. Line numbers are from the
show build and may have shifted.

**Changes:** six file-disjoint jobs below. Each is built by its own subagent, refuted by a fresh one, and committed on
its own with its `[fh2:<job id>]` tag.

**Number:** each job ends LANDED (with a focused test that fails before your fix and passes after) or REVERTED (with
the refuter's reason). `npm run -s check:sim:quick` stays green against the golden committed at HEAD. None of these
jobs touches the simulation.

**Budget:** 50 minutes.

## Job 1 — sweep-berth-arrow: the Helios objective arrow points at the berth, not the station centre
**Files:** `src/ui/hud.js`, plus a test.
**Bug:** around hud.js:5846, `const livePos = nw.stationId && !freightBerth ? resolveNavStation(nw)?.pos : null;`
swaps every station-bound waypoint for the station's live centre. That includes the onboarding "Dock at Helios"
berth course, which already carries the berth anchor. Docking is measured to the berth anchor: within 20 units, at a
speed of 12 or less. A player who hand-flies to the diamond stops against the hull about 65 units from the centre,
outside the dock gate, and gets no prompt.
**Fix:** keep the waypoint's own berth anchor whenever the waypoint carries one. That covers the onboarding berth
course and any berth-bound waypoint, not just the first-trade freight contract. Use the live station centre only for
waypoints that have no berth anchor.

## Job 2 — sweep-pause-my-ship: Pause > My Ship opens the ship screen on the first press
**Files:** `src/ui/screens/pause.js`, and `src/ui/uiRoot.js` only if you take the registration route. Add a test.
**Bug:** around pause.js:462, `mk('My Ship', () => nav(ctx, 'pushScreen', 'ship'), ...)` pushes 'ship' directly.
But 'ship' is registered only on demand, by the F2 path (`_ensureShipScreenRegistered` in uiRoot.js). Until F2 has
been pressed once, the screen manager warns "unknown screen" and nothing happens.
**Fix:** route My Ship through the same open-ship-screen request that F2 uses, which registers the screen and then
opens it. Check that the pause stack re-seats correctly when the screen is pushed from pause.

## Job 3 — sweep-shadows-migration: an old saved profile can no longer turn sun shadows back on
**Files:** `src/save/saveSystem.js`, plus a test.
**Bug:** these all apply every profile migration EXCEPT `migrateDefaultShadowsProfile` (exported from
`src/core/graphicsProfileBootstrap.js`):
- `SaveSystem._loadProfileSettings`, around line 1537;
- both merges in `_restoreSettings`, around lines 8416-8431.

So a profile or save written by an older build with `video.shadows=true` and no stamp overwrites the migrated `false`.
The next settings write then stores `true` with the stamp, which defeats the migration for good.
**Fix:** add `migrateDefaultShadowsProfile` to all three migration chains. The test loads an old unstamped profile
with shadows on and asserts that the live settings have shadows off.

## Job 4 — sweep-pad-chords: controller target lock works, and LB chords stop toggling the Plow
**Files:** `src/data/inputContexts.js`, `src/systems/gamepad.js`, the Swarm controls file that defines
`SWARM_FLIGHT_ACTIONS`, plus a test.
**Bugs:**
- (a) `_deviceSelect` in `src/systems/input.js`, around line 1788, is the only consumer of `cycleTarget` and
  `cycleObject`. It is gated by `contextActionAllowed`, and no context allowlist names those two actions, so LB+R3 and
  LB+L3 never lock anything.
- (b) gamepad.js, around line 1713: LB is both the Plow's solo button (`rig: ['l1']`) and the modifier for every LB
  chord. Chord completion consumes only the chord key, so each LB chord also toggles the Plow.

**Fix:**
- (a) Add `cycleTarget` and `cycleObject` to the flight, combat and Swarm action sets.
- (b) While a chord completes, also consume the modifier's solo edge. Use the clean professional form: the modifier's
  solo verb fires on release only if no chord key was pressed while it was held. Update the comment at gamepad.js
  lines 53-54 to match.
- Tests: both chords produce select edges in flight, combat and Swarm, and an LB chord does not toggle rig.

## Job 5 — sweep-armory-pad-and-extract-hold: the Swarm armory "More" opens on a controller, and "Hold to cash out" really needs a hold
**Files:** `src/ui/screens/crucibleDraft.js`, plus a test.
**Bugs:**
- (a) Around line 1417, the try-it-free button (`parts` entry next to Hold) and Hold sit inside a native `details` element whose `summary` ("More") has no tabindex
  or role. The controller focus list skips it, so a pad player can never open More.
- (b) Around line 2945, the bench Extract word reads "Hold F to cash out", but its `click` listener calls
  `requestSurvivalExtraction` at once. One click, tap, Enter or pad A ends the run with no hold.

**Fix:**
- (a) Give the summary `tabindex=0` and `role=button`, so pad A opens it.
- (b) Route activation through the shared hold helper, so a plain click starts the hold and only a completed hold
  extracts. A tap shows the hold fill, then lets go.

## Job 6 — sweep-title-pad-leftright: controller left and right work on the title while it is still loading
**Files:** `src/ui/titlePadPoller.js`, plus a test.
**Bug:** before handoff, the poller reads only D-pad up/down (buttons 12/13) and stick Y, and dispatches only
ArrowUp/ArrowDown. The Swarm and Adventure doors sit side by side, so the Adventure door cannot be reached by
controller until loading finishes.
**Fix:** also read D-pad left/right (buttons 14/15) and stick X (`axes[0]`), and dispatch ArrowLeft/ArrowRight, which
the title's ladder already handles. Repeat timing matches the vertical axis.
