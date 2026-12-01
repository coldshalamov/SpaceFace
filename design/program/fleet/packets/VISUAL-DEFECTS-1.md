# VISUAL-DEFECTS-1 — the material and visual defects a watching developer would see

Seat: DeepSeek (OpenCode Go, max reasoning). Source: ZCode's vision pass over 54 of tonight's frames,
`.devshots/director/marathon/FRAME-QA-1.REPORT.md`. Read its rows and the top 10. The lead opened row 18's frame and
confirms it. Frames come from captures between 13:00 and 20:00 ET, so some may already be fixed. Reproduce each one on
current HEAD first.

## The defects (report row numbers)
1. **The player's own ship renders see-through** (rows 18; top-10 #1, severity 3). Hull faces are missing from above,
   and internals and engine glow show through. See ADV-FIRST-FIGHT-1 21-20-56 `adventure/frames/006|008|009`. Other
   runs show it opaque. Find out whether it is a cutaway/xray mode stuck on, a culling/normals problem on one LOD, or a
   transparency fade that never ends.
2. **Flat saturated magenta/pink blob among ships by the station** (row 20; #4, severity 3). This is the missing-material
   colour, in ADV-FIRST-FIGHT-1 22-07-29 `probe/frames/007-t0032`. Also check the translucent green ghost ship (row 21).
3. **Big plain-white untextured masses** (rows 6, 38, 46, 52; #6):
   - a hull-debris cube (TUMBLE-READ-1 026);
   - pale slabs by the boss gate (foundry-hall probe-boss1 008);
   - a featureless white wreck in the harbour (adv-harbour-verify 010);
   - white crates on the gate conveyor.

   Earlier today the Foundry's white walls turned out to be the triplanar panel patch drawing steel white; it was
   turned off on level steel only (cd26ac0fde). Check whether debris, crates, slabs and wrecks use the same patch or
   another flat material.
4. **Reflective gold boxes** (rows 29, 39; #7):
   - the popped asteroid renders as a flat gold box (floor-gravity look3 041 — the law was ON in that capture);
   - the boss "Iron Maw" washes out pale gold inside its plume.

   TEXTURE-LATE-1 (another deepseek lane, running) owns texture LATENESS. If a gold box is a late texture, leave it to
   them (read `git log --grep=TEXTURE-LATE`). If it is a wrong or proxy material, it is yours.
5. **The Line draws nothing while slack or latched at rest** (rows 2, 15; #9). It only draws when taut. The tether is
   the game's signature verb, so a latched line must always be visible (thin when slack, bright when taut).
6. **A blown-out pale partition wall**, a quarter of the frame (row 48; #10).
7. **Below the cut, only if cheap:**
   - green pad crosses floating detached beside the station (rows 8, 16);
   - a lamp post floating alone in the harbour void (row 27);
   - mirrored lettering on the station ring (row 9);
   - no floor shadow under a raised slab with the floor law on (row 30 — tell FLOOR-GRAVITY-1 in your receipt rather
     than editing their files).

## Do
For each defect:
1. Reproduce it on current HEAD, through the lock with short turns. Use an Adventure capture
   (`--capture=adventure --minutes=3`) and a Swarm capture (`--capture=swarm --rounds=2 --max-min=6`), or ui-bench /
   the forge preview where they suffice.
2. Name the cause.
3. Fix it the way a shipped game would: right material, right LOD, right sort or cull, never a runtime quality drop.
4. Open the after-frame and look at it.

Mark any that no longer reproduce as "already fixed" with the frame that shows it.

## Do not touch
- the hazard/arc-coil files;
- the physics owner and Foundry level builders (FLOOR-GRAVITY-1);
- TEXTURE-LATE-1's and LOAD-2's work (read their commits; build on them).

In `src/render/renderer.js`, small Edit-tool hunks only, committed promptly: several lanes edit it tonight.

## Check (all required)
- **Receipt table:** defect, status (fixed / already fixed / not reproducible / left + why), cause, commit, and the
  before/after frame paths you opened.
- **Focused tests** where a rule can be pinned.
- **Sim and playable.** `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- **Lock etiquette.** The lock is shared by several lanes: ≤ ~10 min turns; WAIT when queued, never exit because it is
  busy.
- **Commits** by exact paths, one per cause. Never stash, reset, amend or rebase.
