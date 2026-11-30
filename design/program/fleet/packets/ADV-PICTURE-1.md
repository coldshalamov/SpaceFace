# ADV-PICTURE-1 — Adventure's first minute looks like a place and never blocks the first job

Seat: Devin SWE-2.1 Max (devin3). Files: wherever each cause is — the opening camera/framing (camera owner for the
47-A opening), the opening scene props near spawn, the parallax/backdrop planet, onboarding callouts
(src/systems/onboarding.js and the HUD callout that anchors "RMB / F Latch"), the opening traffic/encounter director,
the station jobs row and cargo (src/ui/station/screens/contracts.js and the hold), plus tests. Small Edit-tool hunks
in src/render/renderer.js only if a cause is there (another Devin lane edits renderer.js 31640–31700 and 34900–34940).
NOT: src/ui/screens/crucible.js, styles/crucible.css, src/ui/swarmCabinet.js (another agent's live work).

## Why
The owner plays the game in front of people tomorrow evening. ADV-ROUTE-1 (receipt
`.devshots/fleet/runs/ADV-ROUTE-1.devin3.2026-11-30T13-26-23/RECEIPT.md`) proved the taught route works (latch → throw
→ dock → first job → undock in ~40 s). A fresh-eyes capture (`.devshots/director/fresh-eyes/adventure-1796045405639/`,
frames A/026, A/027, A/029, A/040, A/053; crop `crop-026-bluepyramid.png`) found the first picture undersells it:
1. The opening is wide with the player's ship ~20 px; the camera pushes in over ~10 s. Start framed on the ship and
   the loose rock (the camera answers the player — ruling R10), no long push-in.
2. A huge flat, untextured blue pyramid sits beside spawn (crop-026). Find what it is (a stand-in, an unlit prop, a
   placeholder volume, a debug shape) and make it the real authored body or remove it.
3. The "RMB / F Latch" callout points at the station, not the rock. Anchor it to the rock the objective names.
4. A clip-art ringed planet hangs at ship scale and follows the ship (A/029, A/040, A/053). A backdrop planet must sit
   in the far sky at planetary scale with parallax, lit by the sector key light — or be removed. The owner bans rings
   on HUD/targets; a planet's ring is fine only if it reads as a real planet far away.
5. Within 4 s of control the kill feed reports someone else's fight ("The Cinder Run Courier · Guns", "Hull Debris ·
   Guns", A/027). Ruling R16: calm harbour opening, the player chooses the first fight. Keep the opening calm for the
   first minute (or keep a distant fight off the kill feed unless the player is involved).
6. **Decision (lead):** a full hold must never strand the first job. ADV-ROUTE-1's repeat filled the hold (12/12) with
   opening salvage and the recommended first haul showed "Need 8 units of hold space" / "Not ready yet". When the
   recommended job is blocked only by hold space and the player is docked, its row offers one action: "Sell salvage
   and take the job (+N cr)" — sells the salvage at the station's price, then accepts. This teaches selling. Keep the
   message plain.
7. Right after undock the contextual "E Fly to berth" prompt appears because the ship is still beside Helios; suppress
   it for a few seconds after undocking.

## Check (all required)
- Drive the route again: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --profile=devin3 --minutes=2 --out=<run>/probe` and the full-hold repeat; open the opening frames before/after.
- Focused tests for each fix. `npm run check:sim` — if the 47-A scenario hash moves only because of an intended
  opening change, re-record the golden in the same commit and say so; otherwise a moved hash is a bug.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `node scripts/ui-bench.mjs --shot=station-contracts --walk` for the jobs row; open the PNGs.
- Commit each fix by exact paths. Receipt: before/after frames per item.
