# fh2-engine-render-shadow-caster-cap: The sun shadow draws a fixed, ranked set of casters, with cheap proxy bodies

- **Player gets:** On High, the sun's shadow map stops re-drawing every ship, rock and wreck in range each time it refreshes. The shadows you read (yours, the nearest few enemies, the big rocks you are about to throw, the hall's furniture) are crisp, and far clutter keeps only its contact shadow. Frame time in a crowd stops growing with the crowd.
- **Feel / skill / environment:** Feel: grounded, lit place; shadows that belong to the things that matter. Skill: reading the big mass that is about to hit you by its shadow. Environment: the Foundry hall's lights stay put.
- **Lane:** render. **Risk tier:** 2.
- **Design call:**
  - Shadows are on only where the preset says so: `shadows: true` is High alone in `src/core/videoSettingsDefaults.js` (Low, Balanced, igpu60, phone and integrated are `false`), plus the Foundry hall's own key light (`_ensureKeyLightShadows`, `renderer.js` about line 36243). This job is for those two. It must not turn shadows on anywhere else.
  - `fh2-engine-render-shadows-freeze` makes the shadow plan (map size, cadence, caster radius) a once-per-preset resolution. This job adds the one missing number to that plan: a caster cap, `SHADOW_CASTER_CAP` per preset, fixed at load: High 96, Foundry hall 128 (it is a closed room with static furniture, see the static cache job), integrated-tier Foundry 48. Owner rule: no runtime adaptive quality; the cap is constant data, not a function of frame time.
  - Ranking is by the content the player cares about, deterministic and cheap: player hull first; then every caster ranked by `projectedRadius * roleWeight` where the role weight is 4 for anything the player holds on a tether or has locked, 3 for a boss, 2 for a champion or ace, 1.5 for a throwable rock above the mass threshold, 1 for ordinary ships, 0.5 for small debris. The top `CAP` casters win. Ranking runs where `syncShadowCasterPolicy` already visits casters (the `SHADOW_CAST_RADIUS` band, `src/render/shadowCasterPolicy.js`), reusing the existing 10-unit hysteresis so a body at the cut does not flicker. A caster that loses its slot sets `castShadow = false` once and keeps its contact shadow (`contactShadowReceivers.js`).
  - Cheap proxy bodies: a ship that casts uses its lod2 body for the depth pass even while lod0 or lod1 is displayed (lod2 is about 4,000 triangles against up to 74,000 at lod0; silhouettes agree because the families are cooked to match). Implement with the existing per-mesh depth-material route (`shadowDepthAdmission.js`): the depth pass draws the family's lod2 mesh as the caster, never the displayed mesh. Instanced hulls register their lod2 key as the caster key.
  - Delete the old policy that tested casters one by one with nothing bounding the total.
  - Look gate: one asteroid-field still and one crowded-fight still on High before and after at one seed. Pass rule: the player's shadow, the nearest enemy's shadow and the locked target's shadow are present and unchanged in shape; lost shadows are only on far, small things.
- **Build:**
  1. Add `SHADOW_CASTER_CAP` and the role-weight table to the shadow plan from `shadows-freeze`; resolve at load.
  2. Rank and flip `castShadow` inside the existing caster sync; no new traversal.
  3. lod2 proxy casters in `shadowDepthAdmission.js` and the instance layer's caster key.
  4. Tests: `test/shadow-caster-policy.test.mjs` gets a live case with 300 synthetic casters through the real sync (cap holds at 96, player and locked target always in, hysteresis prevents flicker); `test/shadow-depth-admission.test.mjs` asserts the proxy.
  5. Two stills, opened by eye.
- **Files:** src/render/shadowCasterPolicy.js, src/render/shadowDepthAdmission.js, src/render/instanceLayer/instanceLayer.js, src/render/renderer.js, src/core/videoSettingsDefaults.js, test/shadow-caster-policy.test.mjs, test/shadow-depth-admission.test.mjs.
- **Deletes:** The unbounded per-caster admission path and any per-frame caster count branches left after `shadows-freeze`.
- **Done means on:** High preset and the Foundry hall, default launch.
- **Check:** see Risk tier and checks.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-shadows-freeze, fh2-engine-render-ship-lod-all-hulls, fh2-engine-render-gpu-frame-split
- **Wave:** 4

## Risk tier and checks
Tier 2 (render behaviour on one preset; no sim). Checks: `node --test test/shadow-caster-policy.test.mjs test/shadow-depth-admission.test.mjs test/shadow-present-cadence.test.mjs test/hitch-render-shadow-cadence.test.mjs test/renderer-shadow-frame.test.mjs test/shadow-caster-registry.test.mjs`. `check:sim` does not run. Two stills (crowded fight, asteroid field) on High from `scripts/engine/world-stills.mjs`, opened by eye.

## Done when
- On High, in a crowded fight, your shadow, the nearest enemies' and the locked target's shadows are all there; far clutter has contact shadows only.
- No shadow pops on and off while you fly past the cut line (hysteresis).
- Low, Balanced, igpu60, phone and integrated render exactly as before (still has no sun shadows).
- Number: `shadow` pass milliseconds in the gpu-frame-split record on High at the swarm12 scene; before: first split read; target: at most half of that, flat as crowd grows from 12 to 40 ships.

## Stop rules
- Budget 70 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
