# RESEARCH-DS-UI (read-only research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; three.js 0.186 WebGL2; sim in a Web Worker at a fixed 60 Hz, deterministic; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md first. src/ is 1.69 million lines that agents accreted by bolting fixes onto old structures; the owner wants the theoretically optimal design for each system, then a port. A whole-repo review is in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/spec-*.md): read what covers your area. You are an INDEPENDENT second opinion to Claude planners: be bold and specific, disagree where you should; your engine review (research/deepseek-engine.md) was excellent, keep that standard. READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep). No game boots, browsers or captures.

Your area: the INTERFACE. The flight HUD (src/ui/hud.js is 10,000 lines; src/ui/orrery/*; radar, markers, target panel, floating text, prompts, toasts, alerts), the screens and menus (src/ui/screens, src/ui/station, src/ui/views, src/ui/deckplate, the orrery shell, galaxyMap.js 14,000 lines, src/ui/map), input routing between flight and menus (src/ui/input.js, src/systems/input.js, gamepad.js), focus and controller navigation, touch deck, accessibility, localization. Write the genius spec: one screen system and navigation stack, one HUD that reads a view model and writes the DOM only on change (or canvas/WebGL where better), one input action map, one prompt/message priority queue, one style system; for each: today (file:line, how many competing implementations), optimal, port steps with the game working after each, what is deleted, the fastest honest check (node tests, ui-bench stills).

Write the result to .devshots/codex/deep-review/research/deepseek-ui.md and a short RECEIPT.md.

Changes: none (research only).
Number: one research file covering HUD, screens, input routing, messages, style, accessibility.
Budget: 150 minutes.
