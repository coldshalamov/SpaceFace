# Missions, law and physical cargo

`src/systems/missions.js` runs heists after law, physics, tether and facilities.
It handles pay and reputation through events.

`heistArbiter.js` considers all reports for a tick together. `causalTick` comes from
the triggering event. The earliest terminal fact wins over possession.

- `rackBowl.js` counts confirmed kills. A missing pin may just be a sector eviction.
- `src/law/authorityResponse.js` supplies timing and arrival geometry to `lawSecurity`.
- `heistFacilities` runs `stepCapture` after physics. In `src/physicalCargo/breakaway/`,
  `already_committed` needs a matching handoff and, on replay, a matching durable record.
  A delivery quote grants nothing.
