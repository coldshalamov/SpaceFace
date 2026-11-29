# IMPACT-LOOK-1 — every hit lands with weight (gun impacts that feel A-list, not cheap)

Seat: Gemini Neon (taste + implementation). Commit each gun family when it looks right in a real frame
(stage only your own hunks, never `git add -A`; merge never rebase). RECEIPT.md lists the frames you
opened, with a before/after contact sheet path at the top.

## Why
The owner: attacks would be "much more satisfying" if the VFX were "less of a kind of disappointment
when I use them". Hit TIMING was just fixed (HITS-ON-TIME-1, ba5432411b: impact cues now fire on the
frame the bolt arrives, from the presented target pose). Now the LOOK. A code read found why impacts
read cheap: only 2 weapon lights and 6 event lights, and a muzzle flash yields its slot to the contact
(src/render/weapons/weaponLights.js ~10, src/render/vfx.js ~609, src/render/weapons/presenter.js ~292);
distortion is tiny (offset 0.035) and only spawned for muzzle haze, near-misses and powers
(src/render/weapons/distortionField.js ~39); bloom default 0.40 (src/render/bloom.js ~75); ordinary hits
have no impact frame (hit-stop is hero-beat only, by the owner's ruling R10 — keep that: the camera never
shakes for ordinary hits; impact is felt ON THE BODY that was hit).

## Build (inside R10 and the owner's look law)
Per gun family (hose/minigun, pulse, autocannon, cannon/concussion "thump", beam, missile):
- a one-frame hot white core at the contact point, then a short colour-graded flash that LIGHTS the hit
  hull (use the existing light pools — never add/remove THREE lights at runtime; changing the light
  count recompiles every lit shader and hitches the frame);
- sparks/grit thrown along the hit normal and off the surface, sized by the gun's kick (hoses: many
  small fast sparks, no push; cannons: a heavy chunk spray and a short distortion ring ON the hull);
- a lingering mark (scorch, glow fading on the plate) for heavy hits;
- shields read as a surface lit from the impact point, not a flat bubble.
Lift bolt HDR cores so they bloom from a source. No rings around anything, no flat radial halos, no
blur blobs, no screen-wide flashes. Respect src/render/vfx/vfxBudget.js tiers (Intel iGPU low preset
must still read). No new material per hit; register new materials in the existing precompile groups.

## Files you own
src/render/weapons/recipes.js, weaponLights.js, distortionField.js, src/render/vfx/weaponImpactVfx.js,
src/render/bloom.js (defaults only). `gunImpact` lives in src/render/vfx/kit/powerFx.js: if POWERS-LOOK-1
is still listed in .devshots/fleet/active/, do not edit powerFx.js — put your code in weaponImpactVfx.js
and leave a one-line hook note in the receipt. Do NOT edit presenter.js, energyBoltPool.js,
committedCombatFrame.js, projectileDrawFrames.js or requiredCombatOutcomes.js (another agent owns the
combat clock now).

## Verify by looking
Use scripts/capture-combat-vfx-acceptance.mjs (normal-route acceptance for projectile impacts) or extend
it; run captures ONLY through `node scripts/fleet/game-lock.mjs run -- <command>`. Stills of each gun on
hull, armour and shield at 1920x1080; open every frame yourself. Run the tests touching your files and
`npm run check:sim` (must not move).
