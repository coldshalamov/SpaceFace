# SPEC-SHIP-CONTROL (read-only engine design spec)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js 0.186 WebGL2 render; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. A whole-repo review lives in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/, atlas/ as it lands, playtest/issue-1324.md and issue-1325.md = two cloud testers' worst-first reports). You are Gemini Neon, the architecture peer of the lead (the owner allows only the lead and Neon to make architecture decisions; you catch each other's mistakes). Be bold and specific; cite file:line.

The ship-control census (.devshots/codex/deep-review/census/ship-control.json, flight-model.json, ai-decisions.json, input.json) found no single ship-control system: about 14 writers (player input, AI layers, tether/tow, docking, autopilot, cinematics, onboarding, bosses...) assign entity.data.intent or call writePhysicsControl directly, feeding three different propulsion models; whoever runs last in the fixed system order wins. This is a prime suspect for "wonky" flight and tethers.

Design the ONE ship-control system the way a shipping studio would: the request interface every writer uses (what a request carries: source, priority, channel such as steer, thrust, fire, brake; lifetime), the arbitration rule (priority layers, blending vs override, per-channel ownership), where it runs in the fixed step, the single propulsion model it drives for player and AI (and how hull stats parameterise it), determinism (state.rng, state.simTime, stable order), what each of the 14 writers becomes, and every file and function deleted. Then the port sequence in steps that each land with the game working (behaviour-lock replays may move only where the step means to change behaviour). Cite file:line for every claim about today.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/research/spec-ship-control.md and a short RECEIPT.md.

Changes: none (research only).
Number: the interface, the arbitration rule, a row per writer, and the port steps.
Budget: 150 minutes.
