# src/systems/ agent orientation

Registered systems run in the order declared in `src/sim/schedule.js`. See `src/runtime/AGENTS.md` for registration and binding, `docs/SYSTEM_REGISTRY.md` for navigation, and `docs/systems/` for the system pages.

## Important routing

- Flight: `src/systems/flightV3.js` + `src/core/flight/`; declared in `src/sim/schedule.js` as id `flightSlot`, registry name `flight`.
- AI: `src/systems/tacticalAI.js` + `src/ai/`; `src/systems/aiPorts.js` executes decisions.
- Hostility/fire authority: `src/ai/engagementAuthority.js` (see `docs/COMMON_BUGS.md`).
- Combat: registered `src/systems/combat.js` plus shared `src/combat/` library.
- Tether: `src/systems/tetherGameplay.js` coordinating combat attachments, weapons, physics, and focus/camera.
- Economy/cargo/factions/heat/ships: honor the root single-writer contract.
- Missions/story/onboarding: reachability and ordering are verified through the live producer, not only generated offers.
- Presentation orchestrators consume presentation data; they do not replace render/UI ownership.

## Imported helpers in this directory

Some files are libraries rather than registered ticks. Importers are listed in `docs/SYSTEM_REGISTRY.md` or found with a source search before changing cadence or ownership. Examples include `src/systems/dangerModel.js`, `src/systems/economyCycles.js`, `src/systems/alphabet.js`, `src/systems/gamepad.js`, `src/systems/telemetry.js`, and `src/systems/touch.js`.

## Verification

Focused subsystem tests cover each system; `npm run -s check:sim:quick` replays the recorded flight twice across a save reload.

See `docs/systems/` (system pages), `docs/SYSTEM_REGISTRY.md`, and `docs/systems/architecture-guard.md`.
