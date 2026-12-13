# fh2-engine-boot-save-input-22b-input-edge-golden-rerecord — Replay the command that actually flew

- **Player gets** two quick taps separated by a change of aim, in order, even when several simulation steps share a wake.
- **Design call** Keep the ordered input ring. A per-action bitfield loses repeated edges and the target under the first press. The main thread folds motion between barriers. The worker consumes the ordered envelopes, then writes one packed history row per executed tick. A wake with no step adds no history.
- **One playback source** The field list in inputCommandSnapshot defines the history schema, including depth of charge and line controls. The observer queue reads the same layout only when explicitly attached for replay tools. Ordinary flight sends a count and attribution. No extra input clone or second action sender. Keep the existing recordings when the resolved command stream is identical.
- **Files:** src/core/inputRing.js, src/core/inputCommandSnapshot.js, src/core/simLaneMain.js, src/runtime/laneSimulationService.js, test/input-ring.test.mjs, test/input-command-snapshot.test.mjs
- **Check** Run the worker-input group once with case 24. Exercise two taps with an intervening pointer move, pad trigger edges, simultaneous touch release, pause and resume. Check simulation determinism after changes to resolved ticks.
- **Tier** 3
