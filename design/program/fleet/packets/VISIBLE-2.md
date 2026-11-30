# VISIBLE-2 — freight near the player is drawn (the last undrawn class)

Seat: DeepSeek (OpenCode Go, max reasoning) or Devin. Files: src/render/entityMeshVisibility.js, the payload/freight
visual owner (grep `type === 'payload'` in src/render), the concealment rule (`entityRidesConcealed`), the census in
src/render/renderer.js `updateStreamingCensus` (~:3027; small Edit-tool hunks only — another lane edits renderer.js
31640–31700 and 34900–34940), plus tests.

## Why
After VISIBLE-1 (receipt `.devshots/fleet/runs/VISIBLE-1.devin3.*/RECEIPT.md`) the pinned gate's near-undrawn count fell
from 14–18 to 9, and **every remaining row is a freight `payload`** 430–575 wu from the player
(`.devshots/perf/check-backend-20261130-101025/report.json` → censusMax.solidUndrawn): 6 rows `hidden: true`, 3 rows
`visible: true` in presentation tier `R1_RUNWAY` with no draws (gate "hidden"). `shouldSubmitEntityMesh`
(entityMeshVisibility.js) returns false for R1_RUNWAY and the contact-horizon rule (solid inside 600 wu ⇒ submit) does
not catch these payloads.

## Do
1. For each of the 9: why is it hidden? If a payload is legitimately concealed (stowed inside a hauler's bay, riding a
   container), the census must not count it (fix the census, keep it able to catch a real miss). If it is loose
   freight in open space, it must be submitted and drawn like any other solid inside the contact horizon.
2. Make the contact-horizon rule cover payloads/freight (and any other solid type that misses it), using the same
   band VISIBLE-1 introduced (max(600 wu, closing speed × 2 s + radius)).
3. Same for the two PL-61 stowaway riders still counted late: count a rider from its reveal, not its birth.

## Check (all required)
- Focused tests: loose payload inside the horizon is submitted; stowed payload is not counted undrawn.
- `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `npm run check:backend` (takes the lock itself; do not wrap): solidUndrawn600 0 (or only rows you can prove are
  concealed), bodiesLate 0, programsOnGlass 0, standIns 0; cbP50 no worse than noise. Open 3 PNGs from frames/ —
  freight drawn and textured.
- Commit by exact paths.
