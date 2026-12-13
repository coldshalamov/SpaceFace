# src/systems/ agent orientation

Registered systems run in the order declared in `src/sim/schedule.js`. See `src/runtime/AGENTS.md` for registration and `docs/SYSTEM_REGISTRY.md` for navigation.

## Important routing

- Flight: `flightV3.js`; shared math in `src/core/flight/`. `flight.js` is compatibility/test scope.
- AI: `tacticalAI.js` + `src/ai/`; `aiPorts.js` executes decisions. Legacy `ai.js` was deleted in Q4.
- Hostility/fire authority: `src/ai/engagementAuthority.js`; read `docs/COMMON_BUGS.md` before edits.
- Combat: registered `combat.js` plus shared `src/combat/` library.
- Tether: `tetherGameplay.js` coordinating combat attachments, weapons, physics, and focus/camera.
- Economy/cargo/factions/heat/ships: honor the root single-writer contract.
- Missions/story/onboarding: test reachability and ordering through the live producer, not only generated offers.
- Presentation orchestrators consume presentation data; they do not replace render/UI ownership.

## Imported helpers in this directory

Some files are libraries rather than registered ticks. Confirm importers in `docs/SYSTEM_REGISTRY.md`
or with `rg` before changing cadence/ownership. Examples include danger/economy-cycle, alphabet,
gamepad, telemetry, and touch helpers.

## Verification

Run the narrow subsystem test through own-tree, then `npm run -s check:sim:quick` (through game-lock)
for sim-affecting changes. Feel is the lead's design call, judged by playing once per landed batch.
