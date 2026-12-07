# uf.unified-frame — one frame record for camera, pointer, selection, powers and draw

Lead design of record, 12-07 (workflow wf_706fc8f1-7a7: code-grounded survey, three independent architectures,
judges, one build plan; advisor-checked before dispatch). Owner: the draw/camera/pointer/selection/powers system
is "close-knit", build it as one system, "2x or 3x", later "5x"; "never hitching and freezing with my GPU at 25%".

Lane holders at dispatch (12-07 09:30): R1 = render lane; S-1 = telekinesis sim lane; S-2 input half = input
lane (feel call: YES, Tab locks during the freeze at once, edge stays in the tick stream); R2 = a bodies lane;
DS-1's hud.js half goes to the screens lane (one writer per file), its radar/targetPanel/gunnery half to DeepSeek.
R2-1 lands as its own commit and is judged by a VM clip before the 14:00 push (pose-feed gating and camera alpha
are freeze-bug territory no local check sees). Ledger rows 15 (hitch classes) and 19 (5x) stay open: this plan
answers the frame cost of the verb layer, not hitches or the Adventure sim (worker p50 14 ms vs 8 ms).

## 1. The system

Today the camera, the pointer, the red/gray circle, the HUD and the guns each work out "where is everything right now" separately. Each does it at a slightly different moment, so the circle runs ahead of the drawn enemy, the camera frames the ship and the target from two different instants, and in right-mouse slow time the pointer crawls. The new system works out the frame **once**: one clock, one position for every body (the same one the hull is drawn at), one selected target, one aim point and one cursor. Everything else only reads that record and draws. Speed then comes from drawing all the moving bodies as a few batched draws that are fed from that same record, instead of hundreds of separate objects.

**Frame model.** These are built once per rAF, in this order:

| # | Built once | Owner | Clock |
|---|---|---|---|
| 0 | FrameClock: realDt, worldDt (0 while held), wallDt, **rate** (read once) | `worldFrame.js` | wall |
| 1 | Presented reader `presented(id,out)`: fence rows **plus packet-owned Swarm combat actors**, through `presentedAnchor`'s representative path; generation/epoch safe; same signature as the RTB2 reader | `frameView.js` | presented time |
| 2 | Subject: one identity- and concealment-checked `projectTargetTruth`; one subject rule (selection, else the engaged gun target); presented pos, radius, class; Line far end | `frameView.js` | presented time |
| 3 | Lead: **the sim's** `aimPoint` lead, mirrored as an offset from the target and drawn on the presented hull | sim `aimPoint.js` → reader | tick |
| 4 | Camera: player **and** target from (1) at the same instant, fence alpha, one composition solver | camera files | world/wall as today |
| 5 | Cursor: one ndc/plane rule function (sensitivity, invertY, autoFire centring) with analytic world-per-pixel. The sim's cursor command keeps today's timing and calls the same rule | `pointerRay.js` | wall |
| 6 | Presenters (pointer, sigil, TK, power preview, HUD, instance feed) | readers only | wallDt for UI pieces, worldDt for world VFX |

## 2. Components

| Component | Owns | Replaces / deletes | Files |
|---|---|---|---|
| FrameClock | dt set plus one rate | reticle private clock, TK `performance.now`, 3 impure `easedPacingScale` reads, frameDt/presentDt split; later the main `timeEffects` ramp | `src/render/worldFrame.js`, `src/core/renderUpdatePhase.js`, `src/render/vfx.js` |
| FrameView | presented reader, subject, view | `targetContour.js`, raw-pos reads in sigil, reticle, TK and cameraFraming; 8 truth projections become 1 | `src/render/frameView.js` (new), `src/render/presentedAnchor.js` |
| Sim lead field | one lead plus target id, unsaved | HUD `truthLeadSolution`→`gunnery.leadSolution`, radar `solveLeadSolution` ×2, `playerProjSpeed` | `src/combat/aimPoint.js`, `src/ui/hud.js`, `src/ui/radar.js`, `src/ui/targetPanel.js`, `src/ai/gunnery.js` |
| Pointer rule | cursor→ground, one function | 3 rule copies, 2nd reticle ray, reticle and TK window listeners | `src/render/pointerRay.js` (new), `simLaneMain.js`, `targetReticle.js`, `telekinesisVfx.js` |
| Camera reader | framing from FrameView | raw `targetId` reads in cameraFraming/cameraDirector, every-frame `resolveChaseComposition` | `src/render/camera.js`, `cameraFraming.js`, `cameraDirector.js` |
| Verb marks | sigil (4 drawables), pointer, TK, power preview as one instanced family | sigil meshes and cloned material, reticle Points, TK `makeBatch` ×2, up to 87 preview meshes | `src/render/verbMarks.js` (new), `src/render/combat/instancedSpritePool.js` |
| Pool clock domain | world/wall clock per family, anchor row with generation check | the world-only `uGpTime` limit | `src/render/vfx/gpuParticlePool.js` |
| Hull families | cook-time merge by material family plus the runtime array material, landed together | 114 materials, `requiresPerShipMesh` residue, load-time `optimizeStaticBatches` | `scripts/lib/hullMaterialFamilies.mjs`, `src/render/hullArrayMaterial.js` |
| Instance feed | crowd bodies from FrameView | `syncEntityViews` body path, rigid-batch cohort, dead opaque batch, chip/rock pools | `src/render/instanceLayer/*`, `renderer.js` |

## 3. Expected win

Speedup = 1 / (0.53/k + 0.47·j), where k is the cut in submission (draws and state changes per pass) and j is the share of main-thread JS left.

- **Balanced** (k ≈ 2–2.9, j ≈ 0.6–0.75): **1.6–2.1x**.
- **High** (the normal replay folded, shadows instanced, k ≈ 3.3–5): **2.0–2.6x**.
- **3x on one thread** needs k ≈ 8 and j ≈ 0.57 (≤ ~60 draws and ≤ ~25 switches per pass). That is aggressive but allowed, with no render worker (I1).
- The GPU goes from 24% to about 50–65% busy, so the frame is still CPU-bound.
- The verb layer contributes about 0% of the speedup. Its value is correctness and a constant cost, so the richer pointer costs nothing extra.

**The one confirming number (VM):** main-thread ms per **uncapped** frame in Swarm round 1, measured on the preset issue #1352 used, with that preset recorded. Take it before the batch and after each body step. The per-category draw/program census (step R2‑2) only sets k; it does not confirm the win.

## 4. Build steps by lane

Each hot file has one writer:
- **R1** (render Sonnet): `frameView`, `pointerRay`, reticle, sigil, `targetContour`, TK VFX, `vfx.js`, `worldFrame`, `renderUpdatePhase`, camera files, `gpuParticlePool`, `verbMarks`.
- **R2** (bodies Sonnet): sole writer of `renderer.js`, `simLaneMain.js`, `presentationQueries`, `instanceLayer/*`, `bloom.js`, `post/spaceRenderGraph.js`, `frameStats.js`.
- **S** (tk-sim, or a DeepSeek worker if tk-sim is busy): `aimPoint.js`, `clock.js`, `systems/input.js`.
- **DS** (DeepSeek, parallel subagents): `hud.js`, `targetPanel.js`, `radar.js`, `gunnery.js`, cook scripts.
- **VM1/VM2**: boot and measure only. Local builders boot nothing.

Every check runs through `own-tree --own=<files>`.

**Next 24 h (owner plays tomorrow evening)**

| Step | Lane | Files | h | Player sees | Check |
|---|---|---|---|---|---|
| R1‑1 | R1 | `worldFrame`, `vfx` (move **both** `_updateTargetReticle` and `_updateTelekinesisVfx` ahead of `dt>0` return), `targetReticle`, `telekinesisVfx`, `renderUpdatePhase` | 2.5 | Pointer sweeps in 0.15 s during freeze and tracks the mouse when the world is held; TK overlay stays live; title animation at full speed under a 30 Hz cap | `node --test` world-frame-rate; check:sim exact |
| R2‑1 | R2 | `renderer.js` (fence alpha to `cam.follow`, `tryPresentedCall` static keys and no `Date.now`, two FrameView call sites), `simLaneMain.js` (gate `applyPoseFeedToFacade` on `advanced`) | 2.5 | Camera and hulls on one alpha; less work at 144 Hz and in freeze | `node --test`; check:sim exact |
| R1‑2 | R1 (after R2‑1 API) | `frameView.js`, `selectionSigil`, `targetReticle`, delete `targetContour.js` | 3 | Circle sits exactly under the drawn hull and drops at once on cloak or death | frame-view test; still of a lock |
| S‑1 | S | `aimPoint.js` (unsaved mirrored lead field) | 1.5 | — | check:sim exact; behaviour-lock |
| R2‑2 | R2 | `frameStats.js`, `bloom.js` (census counter by category, pass and preset) | 1.5 | — | draw-census test |
| R1‑3 | R1 | camera files | 3 | Ship and target framed from the same instant; a lost lock stops pulling the camera | camera-frame-view test |
| DS‑1 | DS (after R1‑2, S‑1) | `hud.js`, `targetPanel.js`, `radar.js`, `gunnery.js` | 3 | Pip, radar and circle agree with where the guns actually lead | `node --test` hud/radar; still |
| S‑2 | S, **lead's feel call first** | `clock.js` (Tab/Shift‑Tab instant edge) plus `systems/input.js` (stop swallowing Tab while aiming); `predictTab` deleted in R1 the same hour | 2 | Tab in freeze locks for real at once; today's ghost lock lasts about 50 s of wall time | check:sim; re-record only if a tape holds Tab during aim, and say so |
| VM‑1 | VM | — | — | — | baseline plus after-batch uncapped ms; census; preset |

**After the show**
1. R1‑4 `pointerRay.js` (R2 swaps the `raycastCursor` body in `simLaneMain`). The TK box no longer pops.
2. R2‑3 contact-band bit; delete `collectContactHorizonIds`.
3. R1‑5 pool clock domain plus anchor row.
4. R1‑6 / R1‑7 verb marks family (sigil, pointer, then TK and preview): about 7 draws (about 93 with a power key held) become 2.
5. R1‑8 the worker publishes rate; delete the main `timeEffects` ramp.
6. DS‑2 cook merge (`hullMaterialFamilies.mjs`, one cook at a time) **together with** R2‑4 `hullArrayMaterial.js` plus archetypes, sized from the census. Canopy glass stays undithered. Ship-jig still per family.
7. R2‑5 feed wire plus rocks. This proves the feed; it cuts no draws.
8. R2‑6a/b crowd hulls (Swarm combat actors included) plus del-rigid-batch in the same change. **VM‑2 number.**
9. R2‑7 pickups, bolts, debris, wrecks.
10. R2‑8 High MRT normals plus instanced shadow casters (multi-slice).
11. R2‑9 delete the draw guard via the I18 catalogue, if the census shows a residual cost.
12. R2‑10 swap to the RTB2 source and delete the fence chain.
13. DS‑3 HUD marks to `markerCanvas`, remove `#aim-reticle` while the world pointer is live.

## 5. Deleted

- `targetContour.js`
- `predictTab`/`predId` and the reticle's `selectNext` copy
- The reticle and TK window listeners and their `updateCursor` functions
- The reticle's private clock and the TK `performance.now` clock
- The main `timeEffects` ramp
- The HUD `truthLeadSolution` path, radar `playerProjSpeed`/`solveLeadSolution` ×2, and `gunnery` `primaryProjSpeed` for the player
- The every-frame `resolveChaseComposition`
- `cameraDirector`'s private selection read
- `collectContactHorizonIds`
- The sigil's 4 drawables and cloned material, the reticle Points, TK `makeBatch` ×2, and powerPreview's per-ribbon meshes
- `rigidOpaqueBatch.js`, `rigidOpaqueBatchPolicy.js`, `rigidBatchShadowGate.js`, `opaqueMaterialBatch`
- `asteroidInstancePool`, `creditChipBatch`
- `optimizeStaticBatchesForRoot`, `consolidateWreckDrawCalls`
- The `renderCapturedList` normal replay
- `BODIES_LEAN_DEFAULT` and `SF_RENDER_PATH`
- Later: the unready-draw guard, `snapshotFence`, `presentationWorld`, `presentationPublisher`, `presentationBindMemo`

## 6. Risks and cut line

**Risks**
- **Key collapse is the whole bet.** Only 8 of 157 draws repeat geometry plus material. Without the cook merge plus the array material, k stays near 1 and the gain is about 1.2–1.6x. "~15 crowd draws" is unproven until the census.
- **Preset unknown.** #1352's preset sets the Balanced vs High range. Record it.
- **Look risk.** Array textures need maps resampled to shared sizes. Use per-family arrays, judged by stills, never a test.
- **Pointer freeze returns** if any pointer particle enters `gpuParticlePool` before R1‑5.
- **Adventure stays sim-bound** (worker p50 14 ms vs 8 ms); this plan does not fix it.
- **Shared files.** tk-render, tk-sim and w2-hud-arcrail are live in the reticle, `systems/input.js` and `hud.js`. Re-grep by symbol, commit by path, own hunks only.
- **Machine.** NVMe crash history: run cooks serially.
- **Stale orders** to delete: I46 names the deleted `targetAcquisition.js`; sel.targeting S4 orders Tab prediction; the del-rigid-batch brief's line numbers are about 1,300 off and its delete-first order raises draws; the `selectionSigil.js:111` comment cites a gate that does not exist.

**Cut line (if late), in this order**
1. S‑2 (if the lead says no, delete the prediction only)
2. DS‑1 radar half
3. R1‑3 legacy-solver removal (keep the subject read)
4. R2‑2

**Never cut:** R1‑1, R2‑1, R1‑2. Never land the guard delete, the cook, or any body flip before the show.