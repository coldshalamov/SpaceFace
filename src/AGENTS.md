# Source map

The page starts in [main.js](main.js). The browser runs simulation in
[wholeSimBrowserWorker.js](core/wholeSimBrowserWorker.js). Follow [core](core/AGENTS.md)
for frame delivery and [save](save/AGENTS.md) for storage and restore.

- [Schedule](sim/AGENTS.md) declares registered ticks. [Runtime](runtime/AGENTS.md) binds them.
  [Systems](systems/AGENTS.md) own gameplay writes including credits, cargo, heat, reputation
  and derived ship stats. Domain libraries supply rules, data and intents. The
  [module map](../docs/MODULE_MAP.md) lists them by folder. [Missions](missions/AGENTS.md)
  also covers law and physical cargo.
- Tune player propulsion in `systems/flightV3.js`. Tactical NPCs use `core/flightDynamics.js`
  profiles via `aiPorts`.
- Render, audio and presentation read outcomes. UI sends intents and owns selection such as
  `state.player.targetId`. Observability ships with the game. `testing/` scenarios and route
  bots stay offline.
