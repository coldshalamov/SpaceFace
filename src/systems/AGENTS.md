# src/systems/

Registered systems run in the order declared in `src/sim/schedule.js`. Binding is described in `src/runtime/AGENTS.md`; the index is
`docs/SYSTEM_REGISTRY.md`.

- Flight: `src/systems/flightV3.js` with `src/core/flight/`; id `flightSlot`, registry name `flight`.
- AI: `src/systems/tacticalAI.js` with `src/ai/`; `src/systems/aiPorts.js` carries out the decisions.
- Who may shoot whom: `src/ai/engagementAuthority.js` (see `docs/COMMON_BUGS.md`).
- Combat: `src/systems/combat.js` with `src/combat/`. Rope: `src/systems/tetherGameplay.js`.
- Encounters live in `plants/`. Use [plantSupport.js](plantSupport.js) for shared methods and [plantEntityViews.js](plantEntityViews.js) for indexed searches. The encounter owns its entities and memory, and the host restarts it on New Game and on a load: never listen for those to forget something. What must outlive a load goes through `keep`/`kept`. [plantRuntime.js](../runtime/plantRuntime.js) selects the mode, schedules the sector and routes events.
- Presentation orchestrators consume presentation data; rendering and UI still own the picture.
- Some files here are libraries, not ticks, for example `src/systems/dangerModel.js`, `src/systems/economyCycles.js`, `src/systems/alphabet.js`,
  `src/systems/gamepad.js`, `src/systems/telemetry.js`, `src/systems/touch.js`. Check who imports a file before changing its cadence.
