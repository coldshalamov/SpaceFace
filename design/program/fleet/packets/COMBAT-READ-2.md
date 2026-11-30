# COMBAT-READ-2 — the leftovers of combat readability: rings and callout overlap

Seat: Devin SWE-2.1 Max (devin3). Read COMBAT-READ-1's two receipts first
(`.devshots/fleet/runs/COMBAT-READ-1.devin3.*/RECEIPT.md`) — it landed the hit wedge, plain words, shoot-first teaching,
latch grace and shorter boost, and left these. Files: whoever draws the player shield bubble, the Bruiser's red sphere,
the canister/pickup rims (src/render/**, small Edit-tool hunks in renderer.js / vfx.js), the callout layout (FLYBY card,
INCOMING warning, NEW CONTACT card, latch caption; src/ui/hud.js, src/ui/survivalHud.js, src/ui/swarmHudLayer.js,
src/ui/worldObjectInteraction.js), plus tests. NOT src/render/arenaSets/** (FOUNDRY-HALL-1).

## Why
The owner bans rings and circles on HUD/targets; they read as cheap overlays (fresh-eyes review, plan 25 F8). Still open:
1. **Rings:** a shield bubble around the player's ship; a red sphere on the Bruiser; cyan rims on canisters. A shield
   hit should read on the hull (a ripple at the impact that fades), a threat on the body itself (its lights, pose,
   glow), a pickup from its own material — never a drawn ring or sphere around a body.
2. **Callout overlap:** the FLYBY card covers world labels; INCOMING sits over the Bruiser it warns about; the latch
   caption can sit on top of the body it names. One layout rule: callouts avoid each other and the bodies they talk
   about; the floating latch caption sits beside its body, never over it.
Look at the current state first — some of this may already be gone after HIT-FEEL-1 / VANQUISH-1.

## Check (all required)
- A Swarm capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=6 --out=<run>/probe`)
  before and after; open frames showing a shield hit, a Bruiser, a canister, an INCOMING warning, a FLYBY; describe each.
- `node scripts/ui-bench.mjs --shot=<HUD shots you touch> --walk`; open the PNGs.
- Focused tests for the layout rule. `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths.
