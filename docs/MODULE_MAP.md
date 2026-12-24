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
| `src/ai/` | `src/systems/tacticalAI.js` | This library supplies the live tactical AI used by `src/systems/tacticalAI.js` and executed through `src/systems/aiPorts.js`. | `src/ai/AGENTS.md` |
| `src/audio/` | `src/audio/audioSystem.js` | Presentation; not in the sim update order. `src/audio/audioSystem.js` runs a gesture-started animation frame and never writes gameplay outcomes. | `src/audio/AGENTS.md` |
| `src/careers/` | `src/careers/ladders/careerLadders.js` | System page: `docs/systems/careers.md`. | `src/careers/AGENTS.md` |
| `src/characters/` | `src/characters/bellhopRules.js` | Pure rules for Bracket, Ravel, Rubric, Ruckus, Solstice, and Red Kite. | `src/characters/AGENTS.md` |
| `src/chronicler/` | `src/systems/chronicler.js` | Evidence archive for `state.chronicler`. `src/systems/chronicler.js` is the only writer. | `src/chronicler/AGENTS.md` |
| `src/combat/` | `src/systems/combat.js` | The shared mechanics library behind the registered `src/systems/combat.js`: weapons, attachments, damage, targeting, cues and contacts. | `src/combat/AGENTS.md` |
| `src/contracts/` | `src/contracts/combatLabSetupSchema.js` | Not the mission board. | `src/contracts/AGENTS.md` |
| `src/core/` | `src/core/gameState.js` | Core owns state creation, the event bus, fixed-step loop, system registry, lifetime/physics authority, and shared low-level contracts. | `src/core/AGENTS.md` |
| `src/data/` | `src/data/factions/index.js` | Data-driven definitions and stable content ids. | `src/data/AGENTS.md` |
| `src/economy/` | `src/systems/economy.js` | Pure market, customs, freight, and resource-budget math. `src/systems/economy.js` is the only credits writer and the only stock writer. | `src/economy/AGENTS.md` |
| `src/features/` | `src/features/proExperiencesBrowser.js` | The production browser's existing UI and prepared-frame owners drive these adapters. | `src/features/proExperiencesBrowser.js` |
| `src/gallery/` | `src/gallery/orbital/live.js` | Browser-safe Gallery entry on the already running production sim. | `src/gallery/orbital/live.js` |
| `src/input/` | `src/input/textEntry.js` | src/input/textEntry.js — the one definition of "the player is typing". | `src/input/textEntry.js` |
| `src/law/` | `src/law/authorityResponse.js` | Pure deterministic response policy for lawful-jurisdiction incidents. | `src/law/authorityResponse.js` |
| `src/localization/` | `src/localization/runtime.js` | Copy and layout; not simulated state. | `src/localization/AGENTS.md` |
| `src/matter/` | `src/matter/aggregateCapture.js` | The merge step of a capture, shared by Gyre Snare and the Pull collector (packet 05: "extract only the reusable pure calculations/transaction seam that the two owners actually need"). | `src/matter/aggregateCapture.js` |
| `src/missions/` | `src/systems/missions.js` | Helpers for registered `src/systems/missions.js`. Not a tick. | `src/missions/AGENTS.md` |
| `src/nemesis/` | `src/systems/nemesis.js` | Schema and inference for `state.nemesis`. `src/systems/nemesis.js` is the only writer. | `src/nemesis/AGENTS.md` |
| `src/observability/` | `src/main.js` | A pure session report and its samplers; not a registered system and not started by `src/main.js`. | `src/observability/AGENTS.md` |
| `src/onboarding/` | `src/systems/onboarding.js` | Pure first-hour predicates. `src/systems/onboarding.js` writes `state.onboarding` and speaks lines. | `src/onboarding/AGENTS.md` |
| `src/physicalCargo/` | `src/physicalCargo/breakaway/captureKernel.js` | BREAKAWAY — the capture-fork mechanical kernel, promoted from the BREAKAWAY implementation packet. WHAT THIS IS: a tiny fixed-tick state machine for ONE load entering ONE receiving fork. | `src/physicalCargo/breakaway/captureKernel.js` |
| `src/presentation/` | `src/systems/presentationOrchestrator.js` | Pure cue data and classifiers; not a registered system. The system is `src/systems/presentationOrchestrator.js` plus `src/systems/presentationAdapters.js`. | `src/presentation/AGENTS.md` |
| `src/render/` | `src/render/renderer.js` | Presentation / GPU layer; never writes sim state. System pages: `docs/systems/rendering.md`, `docs/systems/camera.md`, `docs/systems/audio.md` (sound hooks). | `src/render/AGENTS.md` |
| `src/response/` | `src/response/mercyService/runtime.js` | Mercy Service runtime. One fixed 60 Hz step. | `src/response/mercyService/runtime.js` |
| `src/runtime/` | `src/runtime/authoritativeSystemManifest.js` | `src/runtime/authoritativeSystemManifest.js` owns initialization and profile selection: it re-exports the schedule's orders and tables, and `bindSystemEntries` validates and binds lane entries. | `src/runtime/AGENTS.md` |
| `src/save/` | `src/data/saveVersion.js` | The versioned envelope. | `src/save/AGENTS.md` |
| `src/shipjack/` | `src/shipjack/componentProvenance.js` | Read-only component evidence and shop quotations. | `src/shipjack/componentProvenance.js` |
| `src/sim/` | `src/sim/schedule.js` | `src/sim/schedule.js` owns fixed-step order, mode filters and clocks. | `src/sim/AGENTS.md` |
| `src/sports/` | `src/sports/kineticLeague/live.js` | Live circuit on the existing entity/physics/flight owners. | `src/sports/kineticLeague/live.js` |
| `src/story/` | `src/systems/story.js` | Narrative libraries. `src/systems/story.js` is the registered overlay. | `src/story/AGENTS.md` |
| `src/systems/` | `src/sim/schedule.js` | Registered systems run in the order declared in `src/sim/schedule.js`. | `src/systems/AGENTS.md` |
| `src/testing/` | `src/testing/lab/index.js` | Deterministic Gameplay Lab — public surface (Phase 3 + Phase 4). | `src/testing/lab/index.js` |
| `src/ui/` | `src/ui/uiRoot.js` | DOM/CSS overlay. It reads state and emits gameplay intents; the one direct write is selection it owns, such as `state.player.targetId`. | `src/ui/AGENTS.md` |
| `src/world/` | `src/world/livingWorldViews.js` | Records, catch-up, and activity class for the sim. | `src/world/AGENTS.md` |

## Read next

- `src/AGENTS.md` explains the layer boundaries and which folders are libraries rather than
  registered ticks. The nearest nested `AGENTS.md` is the detailed owner note for the folder.
- `docs/SYSTEM_REGISTRY.md` is the generated registry-order index; `docs/EVENT_ROUTING.md` is
  the generated event index. Regenerate those two with `npm run build:indexes`.
- `ARCHITECTURE.md` owns cross-module contracts; `docs/COMMON_BUGS.md` owns recurring traps.
- Verify the working-tree diff before treating any ownership note as current.
