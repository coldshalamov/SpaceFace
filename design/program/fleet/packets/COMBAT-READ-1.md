# COMBAT-READ-1 — a stranger can read the Swarm fight at a glance

Seat: Devin SWE-2.1 Max (devin3) or DeepSeek. Files: wherever each cause is — the player shield effect and pickup/canister
highlight (grep the renderer/vfx owner of the shield bubble and canister rim), the Bruiser's red sphere (its telegraph
or shield owner), the hit-direction "Hull" marks (src/ui/hud.js / survivalHud.js / swarmHudLayer.js / markerCanvas.js),
the callout layout (FLYBY card, INCOMING, round brief, Run Over), the Line/latch refusal strings and the kill feed
wording (src/ui/killFeed.js), the boost trail owner, the Swarm round-1 teaching order (the teaching card, 2b62b99b69),
plus tests. Small Edit-tool hunks only in src/render/renderer.js, src/render/vfx.js, src/ui/hud.js, src/ui/killFeed.js,
src/ui/survivalHud.js and src/ui/uiRoot.js — other lanes have live edits there; never rewrite or restore those files.
NOT: src/ui/screens/crucible.js, styles/crucible.css, src/ui/swarmCabinet.js, src/ui/orrery/* (another agent's live work).

## Why
The owner plays the game in front of developers tomorrow evening and strangers will pick it up. A fresh-eyes review
of the first Swarm minutes (frames under `.devshots/director/fresh-eyes/swarm-1796045118362/`,
`swarm2-1796046355140/`, `powers-1796047391174/`; capture script `.devshots/director/fresh-eyes/fresh-eyes3.mjs`)
found the fight hard to read for reasons that have nothing to do with the physics, which is the good part:
1. **Rings.** A shield bubble circles the player's ship, the Bruiser wears a red sphere, canisters have cyan rims.
   The owner bans rings and circles on HUD/targets; they read as cheap overlays. A shield hit should read as a hit
   on the hull (a short ripple or flare at the impact point that fades), not a permanent bubble; a threat telegraph
   should be on the body itself (its own lights, its pose, its glow) or a short directional cue; pickups glow from
   their own material, not a drawn rim.
2. **Red "[■] Hull" marks** at hit directions look like enemy markers. A damage-direction cue must not look like a
   target: a short red wedge or edge glow pointing at the source, no text, gone in under a second.
3. **Text collisions.** The FLYBY card covers world labels; INCOMING sits over the Bruiser it warns about; the round
   brief prints through the Run Over screen. One layout rule: callouts avoid each other and the bodies they talk about;
   the round brief and every combat callout clear the moment Run Over opens.
4. **Jargon.** "NO BODY AIMED", "ALREADY HELD", "You Wasp Collision", "CRUSHING HIT 134". Plain words a stranger
   understands: e.g. "Aim at something to grab it", "Already on your Line", "A Wasp rammed you", a room kill named as
   what happened ("Smashed into the wall"). Numbers only where they help (damage numbers are fine near the body hit;
   not inside a sentence).
5. **The boost trail** is 4–5× the ship's length and hides your own ship. Your ship must stay the clearest thing on
   screen while boosting: a trail about the ship's length, thinner and fading near the hull so the hull reads.
6. **Teaching order.** Round 1 asks for the Line before a shot is fired, Wasps are 40 px slivers, and F with the
   cursor on a Wasp said "NO BODY AIMED". Teach shoot first (round 1 opening), then the Line on something big and
   slow (a rock or a canister) once the player has shot. Latch aim must accept the body under or right next to the
   cursor (a generous pick radius in screen pixels, not world units, so small ships are grabbable).

## Do
For each item: find the owner, fix the cause, and look at the result on a real frame. Prefer deleting a cheap
overlay to restyling it. One system per idea (if two systems draw direction cues or two lay out callouts, keep the
better one and move callers over). Keep every input path working (keyboard, mouse, controller, touch).

## Check (all required)
- `node scripts/ui-bench.mjs --shot=<the HUD/run-over ids you touched> --walk`; open the PNGs.
- A live Swarm capture on Easy with the fresh-eyes script (wrap in `node scripts/fleet/game-lock.mjs run -- ...`):
  open frames showing a shield hit, the Bruiser, a canister, a boost, a latch attempt on a Wasp, the Run Over screen.
  Receipt: before/after frame per item.
- Focused tests for the wording, the layout rule and the pick radius. `npm run check:sim` unchanged (if the teaching
  order change moves the hash for an intended reason, re-record the golden in the same commit and say so).
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths (`git commit -m "..." -- <paths>`).

## Continue from the first attempt (2026-11-30 12:25)
The first attempt (devin3, 27 min, `.devshots/fleet/runs/COMBAT-READ-1.devin3.2026-11-30T16-04-34/`, read its
transcript.md) stopped "not done" because the game lock was busy: its edits are UNCOMMITTED in the working tree —
src/ui/damageIndicators.js, src/ui/hud.js, src/ui/killFeed.js, src/ui/masslineHud.js, src/ui/stuntCallout.js,
src/data/swarmCourseCast.js, src/systems/tetherGameplay.js, src/render/thruster/ribbon/driveEnvelope.js,
test/damage-indicator-readability.test.mjs, test/throw-01-tag-matches-latch.test.mjs (other files in `git status` belong
to other lanes — do not commit them). Start from those edits: fix the timing-sensitive teaching test, then do the
checks (waiting for the game lock is normal — wait, do not stop), commit each item by exact paths (`git diff -- <file>`
first: every hunk must be yours), and write the receipt. If the lock is still busy after 30 minutes of waiting, commit
the items whose focused tests pass and check:sim matches, and list the unlooked frames in the receipt.
