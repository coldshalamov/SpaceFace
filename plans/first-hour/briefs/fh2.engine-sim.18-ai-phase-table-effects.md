# fh2-engine-sim-18: Every side effect of the old AI stack is kept or knowingly retired

- **Player gets:** Barks, HUD threat halos, morale and flee calls still fire when enemies commit, telegraph and break off.
- **Feel / skill / environment:** Feel: the enemy still speaks and signals. Skill: telegraph events (the tells a player learns) are intact. Environment: none.
- **Design call:**
  - Critic fix 10: `snapshot()` (combatDoctrine.js:1560 onward) holds every doctrine's phase-to-maneuver mapping (maneuver kind, range, action_burst, formation lock, facing), and every call in tacticalAI.js:899-1109 stops for a row under the early-out. This job writes the table the brief omitted and moves each call onto a pass.
  - Data: `src/data/aiPhaseTable.js` maps (doctrine, phase) to maneuver kind, desired range band, burst flag, formation lock and facing mode; geometry.js reads it. Effects table in `src/ai/core/effects.js`, one row per old call with its pass (decide, fire, steer) or `deleted because`: announcePressureBreak -> `ai:flee` (:381-397); committed-lane cues and held telegraphs (:921-1009); the `ai:doctrinePhase` event and payload (:1031-1046, about 25 listeners incl. hud.js, threatHalo.js, combatOutcome.js, wingMorale.js, tetherGameplay.js); applyEngagementPosture (:1342-1364) and applyTurretEdgeEffects; applyNpcBombMirror and applyNpcFieldDeploy (:1088-1096); first-session attacker ownership (:941-946); kilnback and palletJack decision rewrites (:950, 963); applySquadTokenFireGate and applyCapitalBossFireGate; stepHostileBodyLaunches (reads CombatDoctrineRuntime.byEntity :146-160 -> rows); markCheapCohortMembers, restoreShovePanics, stepVentPressRestores (:906-911); the pack brain's ai:targetLost and ai:targetReacquired.
  - Rule: event NAMES and PAYLOAD SHAPES do not change; telegraph lead stays at least 36 ticks before dangerous attacks. Anything marked deleted needs a one-line reason that a reviewer can check (for example "stack-only bookkeeping, no listener").
  - Ordered after the projectile chain (critic): the bolt store lands before AI slices 18-21 so the god-build fight, the first-hour hit, gets its engine support first.
- **Build:**
1. Write aiPhaseTable.js and effects.js; wire the decide/fire/steer passes to call the effect rows.
2. Test: for each effect row a fixture shows the event fires with an identical payload from a row and from the stack; a listener census asserts every `ai:*` event still has its emitter.
- **Files:** src/data/aiPhaseTable.js (new), src/ai/core/effects.js (new), src/ai/core/brain.js (from fh2-engine-sim-16b), src/ai/core/geometry.js (from fh2-engine-sim-16b), src/systems/tacticalAI.js, test/ai-core-effects.test.mjs (new). **Lane:** sim
- **Deletes:** The stack-only side-effect calls for rows (their stack copies go in job 28).
- **Done means on:** On for doctrine rows on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-effects.test.mjs; node scripts/engine/ai-event-gate.mjs. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-18), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-17, fh2-engine-sim-14c
- **Wave:** 2
