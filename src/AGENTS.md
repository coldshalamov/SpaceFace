# Source map

[main.js](main.js) starts the page. The [worker](core/wholeSimBrowserWorker.js) runs the
[scheduled systems](sim/AGENTS.md) that own gameplay state. Domain libraries supply rules.
UI sends intents and owns selection. Rendering, audio and presentation consume outcomes.

The [module map](../docs/MODULE_MAP.md) shows entry points. [Missions](missions/AGENTS.md)
also covers law and physical cargo. Offline scenarios live in `testing/`.
