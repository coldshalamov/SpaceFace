# Gameplay systems

`src/sim/schedule.js` lists registered updates. Other files here are helpers.
[Runtime bindings](../runtime/AGENTS.md) connect them to the game.

Player thrust lives in `flightV3.js`. NPCs use `tacticalAI.js` and `aiPorts.js`
with `src/core/flightDynamics.js`. Rope behavior lives in `tetherGameplay.js`.

Encounters in `plants/` restart on New Game and load. `keep` and `kept` carry memory
across saves. [plantRuntime.js](../runtime/plantRuntime.js) routes events.
For indexed searches, consider [plantEntityViews.js](plantEntityViews.js).
