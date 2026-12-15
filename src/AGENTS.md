# src/ agent orientation

The browser starts its simulation in `src/core/wholeSimBrowserWorker.js`.

System pages live under `docs/systems/` (index `docs/SYSTEM_REGISTRY.md`). `docs/MODULE_MAP.md` maps
module owners; `docs/COMMON_BUGS.md` owns recurring hostility, fallback, heat, save, and launcher
traps.

## Layer boundaries

- `src/core/` — state, events, worker transport, frame pacing and physics.
- `src/runtime/` — system initialization and host bindings.
- `src/sim/schedule.js` — update order, modes and clocks. Shared simulation helpers live in
  `src/sim/runtime/`.
- `src/systems/` — registered fixed-step systems and a few imported helpers.
- `src/ai/` and `src/combat/` — shared tactical/combat libraries used by registered systems.
- `src/data/` — stable IDs and data-driven definitions.
- `src/render/` — Three.js presentation and runtime asset integration; never owns sim results.
  Hazard notes also in `src/render/combat/`, `src/render/ships/`, `src/render/vfx/`,
  `src/render/forceLanguage/`.
- `src/testing/lab/` — deterministic gameplay scenarios. `src/testing/AGENTS.md` points at the lab.
- `src/ui/` — DOM presentation and input intents. UI may update explicitly UI/input-owned selection
  state such as `state.player.targetId`; it must not mutate gameplay-owned outcomes.
- `src/audio/`, `src/presentation/`, `src/save/`, `src/observability/` — each has its own AGENTS.md
  note. Audio and presentation do not write outcomes. Save owns the envelope.
- `src/world/`, `src/story/`, `src/characters/`, `src/nemesis/`, `src/chronicler/`, `src/onboarding/`,
  `src/localization/` — libraries. The registered writers stay in `src/systems/`.
- `src/economy/`, `src/missions/`, `src/contracts/`, `src/careers/` — pure math, schemas, or harnesses.
  Balance harnesses live outside the game code in `scripts/lib/balance/`.
  `src/missions/AGENTS.md` also covers `src/law/` and `src/physicalCargo/` (too small for their own
  note).
- Credits, cargo, WANTED heat, reputation, and derived ship stats still have one writer each in
  `src/systems/`. These folders return numbers or intents.

## Source rules

- Sim remains deterministic and independent of Three.js.
- Cross-domain changes follow root single-writer and event/intent contracts.
- Compatibility helpers under `src/core/flightDynamics.js` are tested support paths, not the live
  flight owner.
