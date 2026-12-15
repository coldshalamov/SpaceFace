# src/missions/

Helpers for registered `src/systems/missions.js`. Not a tick. Heist runtime is called only from missions, after law, physics, tether, and facilities, so tick T's candidates exist before `stepArbiter`. See `docs/systems/missions.md` for how missions work.

- `src/missions/heistArbiter.js` is pure: no bus, economy, heat, or save key. Submit every report for tick T, then step once. Stamp `causalTick` from the causing event. The earliest terminal fact wins; a possession report never outranks a terminal.
- Do not pay, confiscate, or write heat here. Missions emits `economy:grantCredits` and `faction:repDelta`. Do not also rep-delta the offering faction.
- `src/missions/poiCausalOffers.js` returns board rows only. `src/missions/capitalBossSpawn.js` fills a new spec and a mission-owned ledger. It does not move a live actor.
- `src/missions/rackBowl.js` is the Ceres rack's lane geometry, doctrine records and strike tally: no bus, no spawn, no pay. A pin falls only on a kill the mission owner reports (`params.rackBowl.pending`); a body that is missing is never a fall, because a sector evicts its residents before it changes hands.

## src/law

`src/law/authorityResponse.js` is timing, ranking, and arrival geometry for `lawSecurity`. It does not spawn, write heat, or open incidents.

## src/physicalCargo

`src/physicalCargo/breakaway/` is the capture fork plus the fail-closed receiver gate. `heistFacilities` calls `stepCapture` after physics. `deliveryQuote` grants nothing. A bare `already_committed` string is not a commit; require a matching handoff and, on replay, a matching durable record.
