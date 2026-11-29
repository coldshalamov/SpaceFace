# POWERS-LOOK-1 — the five powers feel like force, not cheap stickers

Seat: Gemini Neon (taste + implementation). Commit each power as soon as it looks right in a real
frame and its tests pass (stage exact paths only, never `git add -A`; merge never rebase; other
agents share this checkout). Write RECEIPT.md in your run folder with the frame paths you looked at.

## Why
The owner, in his own words: "there's powers you can buy (even though the VFX makes them feel shitty,
it's really cheap) that like will bull doze stuff in front of you so you can fly around an asteroid
field and then bull doze with this cone straight through it and now you're flying at the enemies...
with 25 big-ass asteroids barreling towards them." The five powers (Pull, Shove, Pin, Bomb, Plow; they
act on press at the cursor) are the Conjurer's whole fantasy: "One press and the whole field moves."
Read design/overhaul/01_THE_GAME.md sections 1, 3, 6, 7 and design/overhaul/07_LOOK_AND_LIGHT.md first.

## The look (owner's law)
Industrial machinery pushed to arcade energy, lit like a real place. Every glow has a source you can
point at; light travels from it and LANDS on surfaces (hulls, rock faces, deck plating) where it
reveals form. Effects are force made visible: shock fronts, sheets, arcs, trails, debris, dust, heat
shimmer. NEVER: rings around things ("Sonic rings" — he hates them), blurry blobs standing in for
light, flat radial halos, billboard stickers over 3D bodies, screen shake on ordinary casts, a whole
screen washed in colour. Switching the effect off must leave the bodies moving exactly the same.

## What to build (per power)
Give each power three readable beats, sized to its gameplay radius and duration:
1. Anticipation at the ship/cursor (a short charge that tells you what is coming: field lines
   gathering, a lens of distortion forming, sparks drawn inward for Pull, a forward-leaning pressure
   wedge for Shove/Plow, a hot core for Bomb, a stake glint for Pin).
2. Release: a shock front that visibly travels (distortion + a thin bright leading edge + dust/debris
   kicked along the surface it crosses), one brief light pulse from the event-light POOL that lights
   nearby hulls and rocks, sparks or grit along contact normals where it hits bodies.
3. Afterglow: what remains for a second — settling dust, heat shimmer, embers, a scorch or streak on a
   surface — then gone.
Plow especially: the "bulldozer cone" should read as a moving wall of pressure in front of the ship
that the rocks ride on, not a coloured triangle.

## Hard performance rules (the owner's other half of this pass)
- Use the EXISTING fixed light pools (src/render/vfx.js event lights ~6, src/render/weapons/weaponLights.js)
  — never add or remove THREE lights at runtime: changing the light count relinks every lit shader
  and hitches the frame.
- No new material per cast; pooled meshes/instances only; every material you add must be registered
  in the power precompile group (`createPowerFxPrecompileGroup` in src/render/vfx/kit/powerFx.js) so
  it compiles behind the loading veil, never mid-fight.
- No per-frame allocation in update paths. Respect src/render/vfx/vfxBudget.js tiers (low preset on an
  Intel iGPU is the demo machine: the low tier must still read clearly).

## Files you own
src/render/vfx/kit/powerFx.js, src/render/vfx/actionEventRecipes.js, src/render/actionVfx.js, new files
under src/render/vfx/kit/ if needed, plus a capture script and tests. Do NOT edit src/render/vfx.js
trail code, src/render/weapons/presenter.js or energyBoltPool.js (another agent owns them now). If you
need a hook in another file, keep it to a few lines and say so in the receipt.

## Verify by looking
Write or extend a capture script (see scripts/capture-causal-vfx-families.mjs, which drives the live
VFX owner after a normal boot) that, in a Swarm Foundry run with targets and rocks nearby, casts each
power and saves anticipation / release / afterglow frames at 1920x1080. Run it ONLY through
`node scripts/fleet/game-lock.mjs run -- <command>` (one game instance on this machine; it waits for
the lock). Open every frame yourself and judge it against the law above; iterate until each power
would not look out of place in a 2026 release. Build one contact sheet (ImageMagick `montage`) with
before and after for all five powers and put its path at the top of the receipt. Also run the existing
tests touching these files and `npm run check:sim` (presentation-only work must not move it).
