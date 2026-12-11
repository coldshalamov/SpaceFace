# fh2-d-pilot-looks-data: Eight Swarm pilots are looks only: a portrait, a livery and a quip

- **Player gets:** Pick who you fly as before a run: your face, your paint, your one-liner. Nothing else changes.
- **Design call:** Per the 12-10 lead call and the 12-08 ruling, pilots carry no passive, no ultimate and no starting card: everyone starts a run equal. The record is exactly {id, name, portrait, livery, quip}. Portraits come from the eight canonical portrait sources already in assets/concept/people. A source-reading test fails if any pilot record has a field that can touch stats, cards or the run start.
- **Build:**
  1. swarmPilotLooks.js: eight records.
  2. Livery entries in illustratedLivery.js.
  3. Test: record shape is exact; no field reaches the compiler.
- **Files:** src/data/swarmPilotLooks.js, src/render/illustratedLivery.js, test/swarm-pilot-looks.test.mjs. **Lane:** sim.
- **Deletes:** Nothing.
- **Done-when:** The eight records exist and the livery renders on the Swarm hull. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/swarm-pilot-looks.test.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none

## Changed approach (S4, 12-11)
Run 1 removed its own work because no picker consumes it. The picker, the saved choice and paint propagation belong to `fh2-d-pilot-looks-picker` (depends on this job); do NOT build them. This job lands exactly Build steps 1-3: the eight records, their livery entries registered in illustratedLivery.js under the same lookup the existing livery ids use (so the picker only has to pass an id), and the shape test. Landing a data layer whose consumer is the next job is accepted here. Commit it; do not remove it.
