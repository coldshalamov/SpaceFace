# TEXTURE-LATE-1 — nothing is drawn before its textures: no gold flash, no texture blip

Seat: DeepSeek (OpenCode Go, max reasoning). Ledger 26 row 37; standing rule S2 ("we just can't have invisible
objects"; nothing late).

## The owner's words (2026-11-30 ~20:15)
"In the tests you run I can see some objects being a sort of reflective gold and then blip in the textures onto it, so
not everything is being loaded on-time for the screen to show it yet. The models seem to load maybe for the most part,
but textures will sometimes lag."

## Why this slipped through
The gate (`npm run check:backend`) scores late MESHES (`bodiesLate`), stand-ins and on-glass compiles. It has no line
for a mesh drawn while its material's maps are not yet decoded and uploaded. That is the "bench green, felt red" gap:
the player sees it and no line measures it.

## Do
1. **Measure first** (a new probe line, then a gate line).
   - In the owner-baseline probe (`scripts/probe-owner-baseline.mjs`, report-only like LOAD-1's additions), count per
     frame the visible meshes whose material references a texture that is not yet ready. "Not ready" means: no image,
     image still decoding, a KTX2 still transcoding, or not yet uploaded to the GPU (`renderer.properties` /
     `initTexture` state).
   - Report `texturesLate`: the number of distinct bodies ever drawn with a missing map, the worst frame count, and
     which assets.
   - Run it through the lock on Swarm (`--capture=swarm --rounds=2 --max-min=6`) and Adventure (`--capture=adventure --minutes=3`).
   - Open the frames where it fires. Confirm it is the gold you see: a metal/rough material with a base tint and no
     maps yet.
2. **Find the cause.** Where does a body become visible before its textures? Candidates:
   - the GLB/KTX2 path (`src/render/assetLoader.js`, `GLTFLoader.js`, `embeddedKtx2Textures.js`, `glbPrepass.js`,
     `decodeTaskBudget.js`, `imageSourceDedupe.js`);
   - the GPU admission lane (`openingGpuAdmission.js`);
   - the authored upgrade path in the run flight reserve (`requestAuthoredUpgrade` in `src/render/renderer.js`, which
     LOAD-1 measured);
   - the stock → authored swap.
3. **Fix it the way a shipped game streams assets.**
   - A body's draw-ready test includes its textures (decoded, and uploaded with `renderer.initTexture`).
   - Until then the body keeps its previous ready look; its stock look is a textured, finished representation, never
     an untextured authored mesh.
   - Behind the veil, the opening's textures are part of what the veil waits for (R27: smooth over fast load).
   - Never lower quality at runtime (owner rule). Never show a placeholder look the player can notice.
4. **Add the gate line.** Add `texturesLate` to `scripts/check-backend.mjs` / `design/overhaul/backend-budgets.json`
   (budget 0, `exact`) once a capture reads 0. Add the test in `test/check-backend.test.mjs` for the new line.

## Files
- the texture/GLB loading owners above;
- small Edit-tool hunks only in `src/render/renderer.js` (commit promptly: other lanes edit it tonight);
- the probe (report-only addition);
- check-backend + budgets;
- tests.

Keep out of:
- the hazard/arc-coil files;
- the physics owner and Foundry builders;
- LOAD-2's title-warm work (it is moving the reserve/rock warm to the title; read its commits `git log --grep=LOAD-2`
  and build on them, do not undo them).

## Check (all required)
- **Before/after** `texturesLate` on Swarm and Adventure captures (through the lock, ≤ ~10 min turns; the lock is shared
  by several lanes tonight — WAIT when queued, never exit because it is busy). Open frames at the moments it fired
  before; describe them after.
- **Focused tests** for the draw-ready rule.
- **Sim and gates.**
  - `npm run check:sim` unchanged.
  - `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
  - `npm run check:backend` with the new line (it takes the lock itself; exit 2 means busy — retry later).
- **Commits** by exact paths, one per step. Never stash, reset, amend or rebase.

## Continue #2 (2026-12-01 00:40) — finish the wiring; write the receipt as you go
Your first pass timed out at 180 min with nothing committed. The lead saved your module and test
(`src/render/textureReadiness.js`, `test/texture-readiness.test.mjs`, 9/9) in its own commit. Your uncommitted wiring is
still in the tree (the `materialTextureFault` import and use in `src/render/bloom.js`; check `git diff` on
`partsLibrary.js` too — ADV-SMOOTH-1 is also editing that file, so commit ONLY your own hunks, e.g. with
`git add -p`-free tools: a private index or `git apply --cached` of your hunk).
- **Your Adventure capture measured it:** `texturesLate` showed 2 bodies (the player's `LOD0_Hull` map, a motion pod's
  roughnessMap) drawn before upload. That is the owner's gold flash.
- **Finish the rule.** Nothing is drawn before its maps are uploaded (pre-upload with `initTexture` behind the veil /
  in the reserve; keep the previous ready look until then).
- **Add `texturesLate` to check:backend** (budget 0, exact) with a test.
- **Show before/after** texturesLate on a Swarm and an Adventure capture.
- **Commit each step as soon as it works; append to the receipt after each step.** Keep each lock turn short.
- **Don't let the gate stall loading (ADV-SMOOTH-1's receipt, 01:40).** With your uncommitted `bloom.js` wiring in the
  shared tree, authored bodies WAIT for their maps:
  - Adventure launch → control went 18.6 → **29.5 s** (traffic reserve 4.1 → 7.6 s, first picture 8.0 → 15.1 s);
  - the title's Swarm stock warm staged only **1 of 41** bodies in its 20 s dwell (the first Wasp sat at
    "awaiting-authored-admission" 8.6 s; `stageRefusal: window-closed`).

  The rule stays (nothing drawn before its maps), but uploads must be PROACTIVE, as a shipped streamer does:
  - start each texture's decode + `initTexture` the moment its asset is parsed (time-sliced, a few per frame), not
    when the body asks for admission;
  - the admission check then only confirms.

  **Target:** Adventure launch → control back at or below 18.6 s, and the title warm staging all 41 bodies, with
  `texturesLate` still 0. Coordinate with LOAD-2 (deepseek, running; it owns the title warm) through its commits.
