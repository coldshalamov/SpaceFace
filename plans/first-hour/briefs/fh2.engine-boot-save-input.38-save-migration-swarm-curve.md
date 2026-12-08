# fh2-engine-boot-save-input-38-save-migration-swarm-curve: The Pilot Tree and Swarm power changes never cost a returning pilot their points

- **Player gets:** A pilot returning after the Swarm rebuild finds every spent point still counted: removed or renamed nodes refund their points.
- **Feel / skill / environment:** Feel: updates that respect your effort. Skill: earned ranks stay. Environment: none.
- **Design call:**
- `og.save-migrations-economy-cut` (pv5) and the README rule: anything that changes save shape lands with its migration IN THE SAME CHANGE. So the swarm-curve jobs that change saved data (`fh2-feel-swarm-curve-02`, `-09-bench-gear-only`, `-27-adventure-rig-data`) now depend on job 30 and each carries its own migration step and fixture. This job owns the one change that has no feel job: tonight's edits to `src/data/pilotTree.js`, `swarmRanks.js` and `survivalDraft.js`, and it also verifies the three feel migrations together (one fixture that walks all of them).
- One migration step (next version after the then-current `CURRENT_VERSION`) rebuilds `player.pilot.nodes` against the new node table: a node id that no longer exists, or whose cost changed, is removed and its paid cost added to `player.pilot.points` (a refund, never a loss); levels cap at the new max; run-draft perk ids that were renamed map through a rename table. The builder derives the removed and renamed ids by diffing the node tables at the commit it builds on and writes them into the migration as literal data, so the migration is pure and replayable. It lands before the pilot-tree edit it covers; the lead lands it first.
- Fixture: a v-current pilot save with one removed node and one renamed perk loads with points refunded and the rename applied; loading twice gives the same result.
- **Build:**
1. Version bump and migration; literal removed and rename tables.
2. Fixture and test; regenerate `SAVE_SCHEMA.md` and `save-shape.json` through their generators.
3. One chain test that loads a fixture from the version before the three feel jobs through the whole ladder.
- **Files:** src/data/saveVersion.js, src/save/migrations.js, test/fixtures/saves/pilot-refund.json (new), test/save-migration-pilot-refund.test.mjs (new), SAVE_SCHEMA.md, design/program/engine/save-shape.json. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every Continue of an older Adventure save.
- **Check:** `node --test test/save-migration-pilot-refund.test.mjs test/save-fixture-ladder.test.mjs test/save-shape-lock.test.mjs`; `npm run -s check:save-schema`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-30-save-shape-lock, fh2-engine-boot-save-input-32-save-chain-fixture-ladder
- **Wave:** 2
