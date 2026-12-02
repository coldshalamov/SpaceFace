# CX-052: The five powers at the A-list bar. Force made visible, on surfaces and bodies

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: B/H · Wave 3 · Owners: PR #1138's presentation (merged 2026-12-01 as `52b34cc22f`: `src/render/vfx/**`,
`src/render/forceLanguage/**`, the effects lab `status-lab.html`), PRO-POWERS-LOOK-1's receipt (Neon), and
POWERS-PHYSICS-1's receipt (DeepSeek)

## Live demo decision, 2026-12-02

Keep `powersPhysicsV2` **off by default**. In the CX-007 Conjurer comparison, each arm
started each Swarm round independently with seed 73311, the ordinary Hornet loadout and a
150 s session limit. Times below run from the wave-start event to the clear event.

| Round | V2 off | V2 on |
|---|---:|---:|
| 1 | 22.2 s | 30.0 s |
| 2 | 51.4 s | 47.5 s |
| 3 | 44.6 s | 42.9 s |
| 4 | 75.8 s | 89.1 s |
| 5 | still fighting at 146.5 s | still fighting at 146.5 s |

The Conjurer logged 0 room kills and 72 bullet kills per arm. Action and reaction occurred
in 37/37 ten-second windows with V2 off and 40/40 with V2 on. V2 gathered Wasps and
held a Line anchor more reliably in the focused tests, but failed the demo promotion gate.
The raw per-round casts and outcomes are in `.devshots/cx052/rounds.json`.

Nocturne owns physical light selection. Each power leases one logical VFX source with
critical priority on admission. The thruster `EventLightPool` produces CPU-side plume
and attitude-jet samples. Deleting it would remove exhaust lighting. The fetched
`origin/pro/powers-force` ends at `fb942e60da` with no later pool implementation to merge.

At the Swarm camera, Shove now points one of three separated gold crests toward the
nearest struck body and carries its lamp along that crest. Pin modulates the held ship's
existing exhaust even at full throttle. Plow capture writes a per-body rim strength.
Rock materials already have the shader when they enter play, and shared wreck fittings
keep their original shader when captured.
Power effects age by elapsed world time. A missed render frame used to discard the
whole interval once it reached 250 ms, leaving spent lamps and particles in the room.

With 50 affected bodies, the lab measured 4 added draws for Pull, 4 for Shove, 3 for
Pin, 2–4 for Bomb, and 3–4 for Plow. Each used one source. The six-frame strips are in
`.devshots/cx052/lab`, with updated Shove, Pin, and Plow strips in their respective
`*-final` folders. The round-5 boss capture exercised all five powers and reached
three concurrent physical power lights on the Foundry floor. Before the Plow material
fix, its global counter saw two new Foundry prop programs during visible play.
After the fix, keyboard casts of all five powers held at 183 programs in round 1 and
185 in round 5. The boss run on the Intel integrated GPU reported
`programsOnGlass = 0`. Frame sequences and per-cast counters are in
`.devshots/cx052/final-live` and `.devshots/cx052/boss-final`.

A further round-1 run with the missed-frame fix observed one unnamed standard material
linking in an 18.6 ms scene pass during the first Shove. The per-cast snapshot could
not identify its mesh. A draw-instrumented repeat of that first Shove held at 174
programs with zero on glass. An unconditional zero across demo starts remains open.
In the same round-1 run, Pull, Pin and Plow held three physical lights on 13 sampled
frames. Their median frame interval was 33.3 ms and p95 was 50.0 ms. These are whole
frame intervals during capture. See `.devshots/cx052/door-timing/report.json`
and `.devshots/cx052/shove-link/report.json`.

## The truth
#1138 gave each power force, light and matter, but left gaps:
- "Pull's lens distortion is hard to distinguish";
- "Plow's thin edge, orange rim and grinding sparks are subtle";
- a light-pool gap (three shared lights cannot guarantee one lamp per simultaneous power);
- shaders that compiled on first use in the lab.

POWERS-PHYSICS-1 ships a cooldown fix and puts Pull, Shove and Pin tuning behind `powersPhysicsV2` (default off).

## Look targets (exact colours from the external job, keep them)
- Pull `#d9c8ff`: an inward refraction lens at the well that visibly bends the scene; violet source; inward debris
  streaks.
- Shove `#ffd9a0`: three disconnected pressure-front segments travelling outward; warm bow light on the surfaces they
  sweep.
- Pin `#9ff7ff`: a travelling bolt, a stake landing with a flare, and a taut cable; the held ship's engine visibly
  struggling.
- Bomb: a red lamp `#ff5a3c` blinking on its host, then a localized fireball, one room-light pulse, a deck scorch,
  and momentum-carrying debris.
- Plow: arcs `#8fd8ff` from both bow prongs to every captured rock, a warm rim `#ffb35c` on captured rocks, grinding
  sparks, and energized trails on launched rocks for 3 s.

## Build
1. Fix the gaps above, each with a filmstrip at the real game camera.
2. **Decide `powersPhysicsV2`.** Run the CX-007 bots both ways on rounds 1-10. If V2 raises the Conjurer's ten-second
   test score and room-kill share without trivialising rounds (round lengths stay within 60-150 s), make it the
   default. Re-record the golden and say why.
3. **Cost:** at most 1 light and 6 draw calls per power, and 0 first-use compiles (prewarm through the title, CX-002).

## Targets
| Target | Measure |
|---|---|
| Each power's 6-frame filmstrip passes the checklist: shape, light on a body, matter moving, colours, no ring, no full-screen flash, readable at the camera | the frames |
| ≤ 6 draws and 1 light per power, with 50 affected bodies | the renderer counters |
| 0 program compiles at the first cast of each power in a real Swarm run | the counters |

## Don'ts
- No rings (Pull's well is a lens, not a circle). Effects off leaves bodies moving identically.

## Lead note (2026-12-01 evening): reconcile two light-pool fixes, and keep ONE
- After master merged #1138 at `52b34cc22f`, Pro kept working on `pro/powers-force`. Its log ends with a bounded
  light pool ("a 35-light pool", "implemented 16-slot cap"), so it guarantees a lamp to every simultaneous power.
  Fetch the branch and list the commits after `fb942e60da`.
- Master already fixed the same gap a different way: PRO-POWERS-LOOK-1's critical tier with same-frame preemption
  (`7eb6ccbf12`; its receipt in `.devshots/director/marathon/`).
- **Rule (one system per idea, CX-081):** measure both in a real Swarm r5 capture with 3 powers firing at once.
  - Count the powers whose light lands on a body, and the frame time.
  - Keep the better one and delete the other.
  - If Pro's later commits also carry other fixes (lab warm-up omissions, the Pull lens width), cherry-pick those
    separately, each one measured.
- PR #1138 itself shows merged, so the later commits need their own small PR or a local merge.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- Per-power picture: `src/render/vfx/kit/powerPull.js`, `powerShove.js`, `powerPinBomb.js`, `powerPlow.js`, `powerVisuals.js`, `powerVisualShared.js` (`applyPowerLight` sets `priority = 4`, `importance = 4`). Shared sheets: `src/render/vfx/kit/forceSheets.js`, `shockShell.js`, `sparkField.js`, `src/render/forceLanguage/plowRim.js`.
- Pull's lens: `src/render/weapons/distortionField.js` (`POWER_LENS_MAX_PIXELS`, the throat-peaked profile), plus `src/render/bloom.js` distortion targets.
- The light pool: `src/render/nocturne/director.js` (critical tier `priority >= 4`, frame-0 preemption; the fix from `7eb6ccbf12`), and the bounded `EventLightPool` in `src/render/thruster/systems/eventLight.js` / `src/render/vfx.js` `_eventLight`.
- Physics: `src/data/fields.js:70-111` (`POWERS_PHYSICS_V2_DEFAULT_ON = false`, `powersPhysicsV2Enabled`, the Pull/Shove numbers), `src/systems/fields.js:1540`, `src/systems/massSeed.js:424`, `src/data/powerPreview.js:285`, `src/core/fields/fieldKernel.js`.
- Lab and capture: `status-lab.html`, `src/render/statusLab.js` (`POWER_LAB_PRESETS`, `POWER_FILMSTRIP_OFFSETS` :34-35, :232-238), `scripts/capture-status-lab.mjs:10,56`.
- Tests already exist: `test/pro-powers-{pull,shove,pin,bomb,plow,light,lab,cooldown,physics,anchor}.test.mjs` (ten files).

**What already exists**
- Every visual gap the plan lists was closed by PRO-POWERS-LOOK-1, receipts with frame paths and per-power numbers: Pull's lens now peaks at 34 px inside a throat and tapers to 0 at both edges; Plow has the thin open `#8fd8ff` edge, `#ffb35c` rock rims folded into `installIllustratedSurface`, and grinding sparks; the light pool now gives powers Nocturne's critical tier with same-frame preemption; first-use power compiles are 0 in the lab and in a real Swarm run.
- The plan's exact colours are already the shipped constants (`powerVisualShared.js`, `forceLanguage`), and all five passes are recorded with draw-call (`+2` to `+4`, budget 6), light (1, budget 1) and near-white (0 to 0.000145) numbers.
- The physics V2 work exists and is measured: Pull 10/10 Wasps inside 40 WU (was 0/10), Shove rim 102-131 WU/s (was 16/3.8), Pin 0.03 WU drift (was 155 WU); 196/197 focused tests, with the one failure pre-existing.
- The cooldown fix is shipped live (Pull 6 s, Shove 5 s); the rail reads correctly.

**Current numbers**
- `powersPhysicsV2` is still default **OFF** (`src/data/fields.js:78`); there is no Settings row for it (only the capture hook `scripts/powers-physics-page-capture` / env `SF_POWERS_PHYSICS_V2`). The plan's "decide V2" has not been decided in code.
- Draw/light budget: Pull +4, Shove +4, Pin +3, Bomb +2/+4, Plow +3/+4 draws at 1 and 50 bodies; 1 light each; `programsOnGlass` budget 0, measured 0.
- Round lengths OFF/ON from the receipt: 9.0/23.1 s (r1), 54.2/48.2 (r2), 27.3/33.6 (r3), 64.8/44.0 (r4), boss not cleared either arm (r5). That is inside the plan's 60-150 s band for rounds 2-4 but outside it at rounds 1 and 5.
- The Conjurer's ten-second-test and room-kill share are not reported in either receipt; those are the metrics the plan says decide V2.

**Contradictions**
- LEAD-QUESTION: the plan's "The truth / #1138 left gaps" section is stale. All four gaps (Pull lens, Plow edge/rim/sparks, light-pool gap, first-use compiles) are closed and measured in `.devshots/director/marathon/PRO-POWERS-LOOK-1.RECEIPT.md`. Is the remaining work only the V2 decision and a fresh acceptance pass, or does the lead see a new gap not in that receipt?
- LEAD-QUESTION: the plan's "Lead note (2026-12-01 evening)" asks to reconcile Pro's later branch (`pro/powers-force`, a 16-slot bounded pool) against master's critical tier (`7eb6ccbf12`). Master's critical tier is in the tree and tested (`test/pro-powers-light.test.mjs`); the Pro branch's commits cannot be listed from the working tree without a fetch, which this packet forbids (no pull/push). The reconciliation is therefore unverified here and needs someone with the branch.
- The plan's light budget says "at most 1 light and 6 draw calls per power". The shipped light is `EventLightPool`'s shared slot, not a per-power private light; counting "one light per power" is true only while the slot is held. With 3 powers at once the critical tier proves 3/3 in a real run, but the pool's total slot count is the real ceiling.
- The plan says "≤ 60-150 s round lengths" as a V2 gate; the receipt's round 1 is 9 s OFF / 23.1 s ON and round 5 is not cleared in either arm. The gate as written would fail V2 on round 1 even though V2 improved it. Restate the gate (probably rounds 2-4, or exclude the boss).
- The plan's "re-record the golden" applies only if V2 becomes default. The golden currently pins flag-OFF force; flipping the flag without re-recording moves `check:sim`.

**Risks and order**
- Do not rebuild the power pictures; the four files and the shared light tier are the owners. Any new effect must join the existing prewarm path or `programsOnGlass` turns red.
- The V2 decision is a sim change: it moves `check:sim` and the bot's ten-second/room-kill metrics. Decide with a matched OFF/ON bot series on rounds 1-10, not a feel claim.
- `src/render/nocturne/director.js` is shared with arena lights, plumes, weapons and fixtures; a change to the critical tier can starve them. The existing `test/pro-powers-light.test.mjs` pins the 3-power case; extend it, don't replace it.
- Order: (1) get the branch list from someone with `pro/powers-force` if the lead still wants the comparison; (2) otherwise keep master's critical tier and delete the duplicate pool from the plan; (3) run the V2 bot series and decide; (4) if ON, re-record the golden and add a Settings row; (5) fresh 6-frame filmstrips for the acceptance record.
