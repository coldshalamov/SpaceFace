# fh2-wire-impact-event-dedupe: one physics:impact per contact begin

- **Player gets:** A crash makes one impact sound, one spark burst and one stunt-witness credit, not several. Crowded fights stop spending seven times the audio, VFX and witness work per crash.
- **Why:** in the re-recorded swarm-chain golden (a68d3b95aef) physics:impact rose from 887 to 6330 events and physics:contactsCompleted from 508 to 1134 (kills 16 to 13, damage 30 to 25). Suspects are tonight's ports: sim-49 (chip fold keeping "receipts reach listeners"), sim-36 and sim-55a (shared grid), perf-body-passes, and the dead-physics deletion.
- **Design call (lead):**
  - Each physical contact pair emits at most one `physics:impact` per contact begin, as the old path did.
  - Folded chip contacts emit none of their own.
  - The swarm-chain impact count returns to within about 1.5x of 887.
  - Find the emitter that fires every step a pair stays in contact (or fires per chip) and make it fire on contact begin only, in the one physics contact step. Fix the cause; do not cap the count.
- **Build:**
1. Locate where `physics:impact` and `physics:contactsCompleted` are produced for contacts in `src/core/physics.js` and the aftermath/collision consequence files; find why the per-pair gate no longer holds.
2. Fix it so a pair emits once per contact begin; folded chips emit none.
3. One test driving the live physics step with two ships in sustained contact: exactly one impact per begin.
4. Report the swarm-chain impact count with `node scripts/engine/behaviour-lock.mjs` in a private --dir. The lead re-records goldens afterwards.
- **Files:** src/core/physics.js, src/systems/aftermathWrecks.js, src/core/collisionConsequences.js, test/physics-impact-once-per-contact.test.mjs (new). Other files only if the cause is there. **Lane:** sim
- **Budget:** 60 minutes.

## Risk tier and checks

Tier 3. Focused test through own-tree; `check:sim:quick` twice (the manager runs it); moves replays by design (they were inflated).
