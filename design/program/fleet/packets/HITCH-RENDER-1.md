# HITCH-RENDER-1 — the frame's ordinary work fits the slot (HITCH-AUDIT-1 fixes 1, 2, 4, 6)

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/renderer.js ONLY the regions named below (small Edit-tool hunks;
another lane edits renderer.js 31640–31700 and 34900–34940), src/core/presentationRunner.js (compile drain call
site), src/render/compilePresentSlice.js, plus tests.

## Why
The owner's #1 complaint is hitching. HITCH-AUDIT-1 (read its receipt in full:
`.devshots/fleet/runs/HITCH-AUDIT-1.ember.2026-11-30T13-20-27/RECEIPT.md`) found no single spike — the ordinary frame
(callback ~21–24 ms of a 33.3 ms slot) is too big, so bursts tip it over; ~11–14 % of frames > 50 ms on the pinned gate.

## Do (each fix measured on its own; keep it only if its line moves and nothing else gets worse)
1. Fix 1: the post-present compile drain (renderer.js:13838 `drainAfterPresentCompile`, called at
   presentationRunner.js:1743–1750) never spends more than 2 ms of a presented frame; the contact-pick compile moves
   off the presented frame to an idle/background turn (bounded dispatch like compilePresentSlice.js:473).
2. Fix 2: `syncEntityViews` visible sweep (renderer.js:32067) writes material/option bags only when the value changed,
   reusing the scratch pattern already used for hidden rows. Same values, fewer writes.
3. Fix 4: the fence-pack, rebind and frame-task drains (renderer.js:34634, :34736, :34832) share ONE per-frame
   budget instead of three back-to-back slices.
4. Fix 6: per-frame shadow/backdrop maintenance (renderer.js:34971–35031) runs on change (receiver tally /
   player-cell change), not every frame — without shadow pop (look at frames).

## Check (all required)
- `node --test --test-reporter=dot test/render-package-pilots.test.mjs` first and after each change (a watchdog kills
  any node process over 12 GB — a silent death means unbounded allocation; revert that change).
- Focused tests per fix. `npm run check:sim` top-level "sha256" equals "baselineSha256".
- `npm run check:backend` (takes the lock itself; do not wrap) after each fix: report cbP50, over-50 ms share (first
  140 s, raw.ndjson rows [wallMs, worldSubmittedFrames, liveFlags, presentedTime, callbackMs, renderMs, uiMs]), over100
  per minute, longTasks by owner; every other line no worse. Open 3 PNGs from frames/.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18 at the end.
- Commit each kept fix separately by exact paths. Save `git diff -- <files>` as HITCH-RENDER-1.patch before any revert.

## Added 2026-11-30 12:40 — background bodies still compile on glass
The playable check on 4623655e11..ce70cb659d logged `[GPU brick] bloomScene 526.4ms` with owner `L5_planet`
(SpriteMaterial, parent SpaceBackground — the Helios ringed backdrop planet ADV-PICTURE-1 resized). Earlier fleet runs
logged the same class: `Parallax_FarDust_Instances` 705 / 374 ms, `SF_CommonRockInstances_v0/v1` 482 / 672 ms,
`SF_KeyedAsteroidInstances_32..34` 279–671 ms. Find whether these land behind the veil or in flight (the playable check
and the Adventure probe both log them). Every background / parallax / instanced-rock material variant that a run can
show must be in the warm set before the veil lifts (bloom scene included) — no half-second GPU stall in play.
