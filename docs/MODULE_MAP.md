# SpaceFace Module Map

> **Generated file.** Regenerate with `node scripts/build-module-map.mjs` or `npm run build:indexes`.
> Fail stale output with `node scripts/build-module-map.mjs --check`. Do not hand-edit.
>
> Scope: every immediate `src/` folder. The owner/entry module is the registered writer or
> clearest entry point the scanner can derive from the folder note or source comment. Treat it
> as the first file to read, not as permission to bypass the root single-writer contract.

## Trace a frame

- [Schedule](../src/sim/schedule.js) declares order, lane, clock and mode. Edit the declaration, then run `node scripts/generate-system-bindings.mjs` for a changed binding. The [registry](SYSTEM_REGISTRY.md) lists owners.
- For a missed shot, trace `inp.fire` and `fireGroup` in [input](../src/systems/input.js), then `state.input.fire` and `combat:fire` in [weapons](../src/systems/weapons.js). If the shot fired, follow the [event subscribers](EVENT_ROUTING.md) for missing feedback.
- For slow frames, separate [simulation steps](../scripts/bench-sim-fight.mjs) from [rendering a fixed scene](../scripts/engine/world-stills.mjs). Run either through `node scripts/fleet/game-lock.mjs run -- node <script> ...`. Use the same scene and settings for both revisions.
- For slow loading, start with [scene selection](../src/render/openingScenePlan.js), [publication and retries](../src/render/openingPlanCapture.js), then [GPU preparation](../src/render/flightCook.js).

## Source folders

| Folder | Owner / entry module | One-line purpose | Derivation source |
|---|---|---|---|
| `src/ai/` | `src/systems/tacticalAI.js` | `src/systems/tacticalAI.js` proposes actions and `src/systems/aiPorts.js` executes them. | `src/ai/AGENTS.md` |
| `src/audio/` | `src/audio/audioSystem.js` | `audioSystem.js` starts one AudioContext after a gesture and mixes outside the simulation. | `src/audio/AGENTS.md` |
| `src/careers/` | `src/careers/ladders/careerLadders.js` | `ladders/careerLadders.js` owns ladder progress and saves. | `src/careers/AGENTS.md` |
| `src/characters/` | `src/characters/bellhopRules.js` | Character rules return forces, scores or decisions for the matching adapters in `src/systems/`. | `src/characters/AGENTS.md` |
| `src/chronicler/` | `src/systems/chronicler.js` | `src/systems/chronicler.js` records facts in `state.chronicler`. | `src/chronicler/AGENTS.md` |
| `src/combat/` | `src/systems/combat.js` | `src/systems/combat.js` uses these mechanics for weapons, hits and targeting. Duplicate events should leave damage, loot and cues unchanged. | `src/combat/AGENTS.md` |
| `src/contracts/` | `src/contracts/combatLabSetupSchema.js` | These pure validators and codecs handle setups, scenarios, evidence and assets. `combatLabSetupSchema.js` preserves seed zero. | `src/contracts/AGENTS.md` |
| `src/core/` | `src/core/gameState.js` | `gameState.js` sets defaults shared with save normalization. `simLaneMain.js` sends input and clocks to `wholeSimBrowserWorker.js`. | `src/core/AGENTS.md` |
| `src/data/` | `src/data/factions/index.js` | Content IDs link definitions to saves, missions and manifests. Reusing an ID for a different thing can silently change an old save. | `src/data/AGENTS.md` |
| `src/economy/` | `src/systems/economy.js` | `src/systems/economy.js` writes credits and stock. | `src/economy/AGENTS.md` |
| `src/features/` | `src/features/proExperiencesBrowser.js` | The production browser's existing UI and prepared-frame owners drive these adapters. | `src/features/proExperiencesBrowser.js` |
| `src/input/` | `src/input/textEntry.js` | src/input/textEntry.js — the one definition of "the player is typing". | `src/input/textEntry.js` |
| `src/law/` | `src/law/authorityResponse.js` | Pure deterministic response policy for lawful-jurisdiction incidents. | `src/law/authorityResponse.js` |
| `src/localization/` | `src/localization/runtime.js` | `runtime.js` applies translated copy. | `src/localization/AGENTS.md` |
| `src/matter/` | `src/matter/aggregateCapture.js` | The merge step of a capture, shared by Gyre Snare and the Pull collector (packet 05: "extract only the reusable pure calculations/transaction seam that the two owners actually need"). | `src/matter/aggregateCapture.js` |
| `src/missions/` | `src/systems/missions.js` | `src/systems/missions.js` runs heists after law, physics, tether and facilities. | `src/missions/AGENTS.md` |
| `src/nemesis/` | `src/systems/nemesis.js` | `src/systems/nemesis.js` owns `state.nemesis`. | `src/nemesis/AGENTS.md` |
| `src/observability/` | `src/observability/sessionReport.js` | `sessionReport.js` computes player diagnostics locally, without network calls or personal data. | `src/observability/AGENTS.md` |
| `src/onboarding/` | `src/systems/onboarding.js` | `src/systems/onboarding.js` owns progress and dialogue. Completion comes from live positions and velocities. | `src/onboarding/AGENTS.md` |
| `src/physicalCargo/` | `src/physicalCargo/breakaway/captureKernel.js` | BREAKAWAY — the capture-fork mechanical kernel, promoted from the BREAKAWAY implementation packet. WHAT THIS IS: a tiny fixed-tick state machine for ONE load entering ONE receiving fork. | `src/physicalCargo/breakaway/captureKernel.js` |
| `src/presentation/` | `src/systems/presentationOrchestrator.js` | `src/systems/presentationOrchestrator.js` consumes cue recipes and classifiers through `src/systems/presentationAdapters.js`. | `src/presentation/AGENTS.md` |
| `src/render/` | `src/render/renderer.js` | `renderer.js` prepares the frame. `src/core/renderUpdatePhase.js` runs `vfx.update` before `drawPreparedFrame`. | `src/render/AGENTS.md` |
| `src/response/` | `src/response/mercyService/runtime.js` | Mercy Service runtime. One fixed 60 Hz step. | `src/response/mercyService/runtime.js` |
| `src/runtime/` | `src/runtime/authoritativeSystemManifest.js` | `authoritativeSystemManifest.js` binds the schedule to profiles. | `src/runtime/AGENTS.md` |
| `src/save/` | `src/save/saveSystem.js` | `saveSystem.js` handles save events. `pageSaveHost.js` owns the browser writer and `saveClient.js` connects the active simulation. | `src/save/AGENTS.md` |
| `src/shipjack/` | `src/shipjack/componentProvenance.js` | Read-only component evidence and shop quotations. | `src/shipjack/componentProvenance.js` |
| `src/sim/` | `src/sim/schedule.js` | `schedule.js` declares system order, clocks, modes, factories and aliases in `SYSTEM_DECLARATIONS`. | `src/sim/AGENTS.md` |
| `src/story/` | `src/systems/story.js` | `src/systems/story.js` presents the story. | `src/story/AGENTS.md` |
| `src/systems/` | `src/sim/schedule.js` | `src/sim/schedule.js` lists registered updates. Other files here are helpers. | `src/systems/AGENTS.md` |
| `src/testing/` | `src/testing/lab/index.js` | Deterministic Gameplay Lab — public surface (Phase 3 + Phase 4). | `src/testing/lab/index.js` |
| `src/ui/` | `src/ui/uiRoot.js` | `uiRoot.js` and `screenManager.js` mount one screen at a time. | `src/ui/AGENTS.md` |
| `src/world/` | `src/systems/world.js` | `src/systems/world.js` manages sectors, fuel, jumps and discovery. | `src/world/AGENTS.md` |

## Read next

- `src/AGENTS.md` explains the layer boundaries and which folders are libraries rather than
  registered ticks. The nearest nested `AGENTS.md` is the detailed owner note for the folder.
- `docs/SYSTEM_REGISTRY.md` is the generated registry-order index; `docs/EVENT_ROUTING.md` is
  the generated event index. Regenerate those two with `npm run build:indexes`.
- `ARCHITECTURE.md` owns cross-module contracts; `docs/COMMON_BUGS.md` owns recurring traps.
- Verify the working-tree diff before treating any ownership note as current.
