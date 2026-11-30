# ADV-HARBOUR-1 — Adventure opens in a harbour you can see, and the first job uses mass

Seat: Devin SWE-2.1 Max (devin3 — you did ADV-ROUTE-1 and ADV-PICTURE-1; read both receipts first). Files: the
opening framing/camera and spawn composition for the 47-A opening, src/data/sectorAnchors.js / sectorVisualProfiles.js
(Helios), the station approach look (station lights / berth markers), the station screen backdrop
(src/ui/station/**, styles), the berth prompt (src/ui/flightHelm.js), the title's Adventure Continue
(src/ui/mainMenu.js or its owner), the gate prompt words (src/ui/alerts.js ~:623), the board recommendation
(src/ui/station/screens/contracts.js `boardRecommendedOfferId` and src/data/economyContractTemplates.js), plus tests.
Small Edit-tool hunks only in src/render/renderer.js (other lanes edit it). NOT the Swarm files.

## Why
Ruling R26 (design/overhaul/00_RULINGS.md): every place commits to what it is. The owner shows Adventure to developers
tomorrow evening. An experience audit (2026-11-30) found the opening undersells the place it names:
1. The title says "Start as hired labour in the Helios harbour", but first control is a ship and a pebble in black
   (`.devshots/fleet/runs/ADV-PICTURE-1.devin3.2026-11-30T15-13-42/probe-after/frames/007-adventure-control.png`).
   A harbour should be in frame: the lit station, docking lights, traffic in its lanes, freight moving — busy but
   calm — with the lesson rock in the foreground. Frame the lesson so the station and its traffic sit behind it.
2. On approach the station reads as tan boxes, flat beige light quads and a green ring arc (`.../frames/013-t0045.png`).
   Make the approach read as a lit working station: real lights, berth lane markers, no ring arc (owner bans rings).
3. "DOCKED" shows while "Fly to berth · 13 m" is still up (`.../015`). Clear the berth prompt on dock.
4. The station screen is a dashboard over black (`.../017`) while the painted Helios loading art — the best picture of
   this place — goes unused. Put the Helios painting (or the live station view) behind the station screen.
5. A fresh save shows "0m played · Continue" on the title. Hide Continue when there is no real progress.
6. The gate prompt says "OPEN STARMAP (N) TO JUMP" (alerts.js:623) while the map key says "Fly in to jump". One rule,
   one wording, matching what actually works.
7. The recommended first job is a risk-0 preloaded haul where cargo is a hold count (economyContractTemplates.js:322–347)
   while "Tow the dead freighter" and "Ice Volatiles" sit lower. This is a game about mass: if a Line job (tow /
   ice) works end to end from Helios, recommend it first. If it does not work end to end, say so and leave the order.

## Check (all required)
- Drive the route: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --profile=devin3 --minutes=3 --out=<run>/probe`;
  open the first-control, approach, docked, station-screen and first-job frames before (paths above) and after; say in
  the receipt what each shows. If you changed the recommended job, drive it to completion once and show the frames.
- `node scripts/ui-bench.mjs --shot=<station + title shots you touched> --walk`; open the PNGs.
- Focused tests per item. `npm run check:sim` — if the 47-A hash moves only because of an intended opening composition
  change, re-record the golden in the same commit and say so; otherwise a moved hash is a bug.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths.
