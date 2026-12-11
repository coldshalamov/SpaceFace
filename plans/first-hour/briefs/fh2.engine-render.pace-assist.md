# fh2-engine-render-pace-assist: Honest slowdown: the world eases down when it cannot keep up, on one clock

- **Player gets:** In a huge fight the world eases into a slightly slower pace with a visible and audible cue, instead of silently running at 0.68x with a lurch.
- **Feel / skill / environment:** Feel: a deliberate slow beat, never a stutter. Skill: thinning the crowd brings the full pace back, a mark of control. Environment: heavy fights tell you they are heavy.
- **Design call:**
- Dossier 07 open decision 1 (owner leans: restore the authored pace assist). One scale, shared with telekinesis slow time: `state.paceAssist` in 0..1 is computed from step cost (see the trigger note below), eased with the existing `PacingRamp` in `timeEffects.js` and fed into the same `state.timeScale` target TK slow time uses; the lowest scale wins, they never stack. Never a quality change.
- Trigger and floor, set by the engine-sim critic (decision 1, B): the trigger is the fight, never step cost. A slower machine must not change encounter feel, so `paceAssist` rises when three or more hostile hulls are within 900 WU of the player (count from the entity index, deterministic) and eases to a 0.88 floor; it eases back when the count drops, with the visible and audible cue. Step cost is never an input. The scale only changes how many 60 Hz steps run per wall second, never what a tick does, so AI slots and cadence rows (fh2-engine-sim-23, 38, 42) count ticks and stay identical at any scale; fh2-engine-sim-42 asserts it. The old combatPace.js was deleted; this builds on `PacingRamp` and the min rule with telekinesis slow time.
- **Build:**
1. Compute `paceAssist` from the hostile count near the player (not step cost) in `clock.js`.
2. Feed it into the `timeEffects.js` target through `PacingRamp`; TK slow time and pace share the min rule.
3. Test with synthetic hostile counts: ramps in at three, ramps out, never below 0.88.
4. Re-record the golden only if the sim hash moves and say so.
- **Files:** src/core/clock.js, src/core/timeEffects.js, test/pace-assist.test.mjs (new). **Lane:** sim
- **Deletes:** The silent unauthored slowdown path in the worker step loop.
- **Done means on:** Always.
- **Check:** `node --test test/pace-assist.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitstop-time-effects
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Owner call, not an engineering one: the trigger eases the world to a 0.88 floor with three or more hostile hulls, while the release requirement is at least 0.99x world pace (and graphicsProfileBootstrap.js deletes the slowMotionInHeavyFights setting). Do not build as written until the owner picks. Whichever is chosen, the proof record reports world pace requested versus achieved separately so a deliberate 0.88 never reads as a sim failure.
- **Depends on (current):** fh2-engine-render-hitstop-time-effects

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `read-proof worldPace requested vs achieved`
- Before number (source): None.
- Target: Owner decision recorded.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 75 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

- Run 1 (terra, 6 min) stopped with no code: the packet reached for cues and both clock hosts. Narrowed: THIS job is the sim half only. Owner call settled: build the 0.88 floor as written. Do: compute `state.paceAssist` from hostile count within 900 WU (entity index), ease it with PacingRamp, feed the shared min-rule scale in timeEffects.js, apply in the worker clock host and the fallback host through the same call. Do NOT delete the old slowdown path and do NOT add cues here; those are fh2-engine-render-pace-assist-b. Test with synthetic hostile counts.
