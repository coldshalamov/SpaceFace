# fh2-engine-render-static-shadow-cache: A place's fixed walls and furniture cast from a shadow map drawn once

- **Player gets:** The Foundry hall's walls, racks, furnace housings and the Helios station's hull cast crisp, unmoving shadows from the moment the place loads, and the live shadow pass only has to draw what moves. No shadow crawl on the walls as you fly, no cost per frame for the parts that never move.
- **Feel / skill / environment:** Feel: a solid, lit, factory place. Skill: none. Environment: the hall's geometry throws shadows that the dynamic things (hulls, rocks, thrown wrecks) fall across, so mass reads against the architecture.
- **Lane:** render (shader and render look: Sonnet only). **Risk tier:** 2.
- **Design call:**
  - Today the one key-light shadow map is a ±300 ortho that follows the player, texel-snapped (`SHADOW_ORTHO_EXTENT`, `shadowCasterPolicy.js`), so a moving player re-renders every static wall into it whenever the lattice steps. A fixed place is the wrong thing to re-draw. A current game keeps a world-anchored static shadow layer and a small dynamic layer on top (the same idea as static and dynamic cascades in shipped engines), sized here for one hall and one station.
  - Static map: a `WebGLRenderTarget` with a depth texture (2048 on discrete, 1024 on integrated, the same sizes `_ensureKeyLightShadows` picks), world-anchored over the place's static bounds (the Foundry hall footprint from its set; the station footprint for Helios and other stations), looking along the key light's direction. It is rendered once, at place mount behind the loading veil, by the renderer into its own render target (`scene.overrideMaterial` depth material, camera layers restricted to one new `SHADOW_STATIC_LAYER` bit set at mount on the place's static casters: walls, floors' raised parts, fixed props). It is re-rendered only when the place's static set changes (a destroyed wall, a swapped set), which is a mount-time event, never a frame-time one. Everything that moves keeps going through the existing dynamic map, now with static casters excluded.
  - Receivers combine both: the dynamic map keeps Three's built-in sampling; the static map is one extra lookup folded into the one shared shadow chunk. Patch the shared shadow fragment chunk once at renderer init (the way `test/three-shadow-sampler-array.test.mjs` already pins Three's sampler handling) so `getShadow` returns the minimum of the dynamic result and the static result. Uniforms: `uStaticShadowMap`, `uStaticShadowMatrix`, `uStaticShadowBias`, `uStaticShadowOn`. One chunk patch means no new program variants. Where no static map is mounted (open space), `uStaticShadowOn = 0` and the lookup branch is skipped on a uniform, so every non-place scene renders exactly as before.
  - Scope: shadows are on only for the High preset and the Foundry hall key light. This job feeds both; it does not turn shadows on for any other preset.
  - Delete the dirty bookkeeping that makes a static caster request a dynamic-map refresh (`shadowCasterPolicyDirty`, `invalidateShadowCasterPolicy` and `noteRealtimeShadowCasterPose` for roots carrying the static layer bit); the dynamic map's refresh cadence from `shadows-freeze` stays.
  - Look gate: Foundry hall still at three player positions (centre, near a wall, at a gate) before and after. Pass rule: wall shadows identical to before at rest, stable between positions (no shimmer), dynamic hull shadows still fall across the static ones.
- **Build:**
  1. `src/render/staticShadowLayer.js` (new): create/render/dispose the static target, bounds from the mounted place, layer bit set at mount.
  2. The one shared-chunk patch and uniforms, installed at renderer init; `uStaticShadowOn` toggled at place mount and unmount.
  3. Remove static casters from the dynamic map (layer test) and delete their dirty-request bookkeeping.
  4. Test through the live producer: mount the real Foundry set headless with the mock renderer used by `test/foundry-render-set.test.mjs`, assert exactly one static render at mount, zero on 600 further frames, and that unmount clears `uStaticShadowOn`.
  5. Three stills, opened by eye.
- **Files:** src/render/staticShadowLayer.js (new), src/render/renderer.js, src/render/shadowCasterPolicy.js, test/static-shadow-layer.test.mjs (new), test/foundry-render-set.test.mjs, test/three-shadow-sampler-array.test.mjs.
- **Deletes:** The dirty-request bookkeeping for static casters.
- **Done means on:** The Foundry hall and station sectors on High, default launch.
- **Check:** see Risk tier and checks.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-shadow-caster-cap, fh2-engine-render-shadows-freeze
- **Wave:** 5

## Risk tier and checks
Tier 2 (a render pass and one shared shader chunk; no sim). Checks: `node --test test/static-shadow-layer.test.mjs test/foundry-render-set.test.mjs test/three-shadow-sampler-array.test.mjs test/shadow-caster-policy.test.mjs test/renderer-shadow-frame.test.mjs`. `check:sim` does not run. Three Foundry stills opened by eye (one world-stills run at three positions).

## Done when
- Entering the Foundry on High shows the hall's wall and furniture shadows already in place at first frame, steady while you fly.
- Hull and rock shadows still cross the walls' shadows correctly.
- Open space and every preset with shadows off draw exactly as before.
- Number: `shadow` pass milliseconds in the gpu-frame-split record at the Foundry on High with 12 ships; before: first split read; target: at most 40% of it, with zero static re-renders after mount (counted by the test).

## Stop rules
- Budget 90 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
