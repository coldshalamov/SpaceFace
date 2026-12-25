# src/

The browser starts its simulation in `src/core/wholeSimBrowserWorker.js`. `docs/MODULE_MAP.md` lists each folder's owner, `docs/systems/` has one
page per system, and `docs/COMMON_BUGS.md` covers recurring traps.

- `src/core/` state, events, worker transport, frame pacing, physics. `src/runtime/` system start-up and host bindings.
- `src/sim/schedule.js` declares update order, modes and clocks. `src/systems/` holds the registered fixed-step systems.
- `src/ai/`, `src/combat/` are libraries those systems call. `src/data/` is content definitions with stable ids.
- `src/world/`, `src/story/`, `src/characters/`, `src/nemesis/`, `src/chronicler/`, `src/onboarding/`, `src/localization/`, `src/economy/`,
  `src/missions/` (its note also covers `src/law/` and `src/physicalCargo/`), `src/contracts/`, `src/careers/` are libraries too: they return
  numbers or intents, and the writers stay in `src/systems/`.
- `src/render/`, `src/audio/`, `src/presentation/` read the simulation and never write outcomes. `src/ui/` sends intents; it may write
  selection it owns, such as `state.player.targetId`.
- `src/save/` owns the save envelope. `src/observability/` is shipped diagnostics.
- `src/testing/` is offline only and never in the player bundle: `lab/` runs deterministic scenarios, `bots/` holds route bots.

Credits, cargo, wanted heat, reputation and derived ship stats each have one writer in `src/systems/`. Player flight is owned by `src/systems/flightV3.js`
(propulsion catalog); tactical NPC flight reads `src/core/flightDynamics.js` profiles via `aiPorts`. The two are tuned separately.
