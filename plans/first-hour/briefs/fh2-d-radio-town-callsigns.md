# fh2-d-radio-town-callsigns: Callsigns follow the town: each place names its ships in its own style

- **Player gets:** A hauler out of one town is called by a number-and-letter tag, one from another by a nickname, so you hear where it comes from.
- **Design call:** townCallsigns.js holds a generator per town (pattern, word stock) driven by the same deterministic hash as pilotCallsigns.js (no Math.random). Comms shows the callsign through the same name plate as every other voice (fh2-gap-comms-line). No new voices.
- **Build:**
  1. townCallsigns.js generators.
  2. Wire into the name plate in src/ui/comms.js.
  3. Test: the same seed gives the same callsign; each town's style differs.
- **Files:** src/data/townCallsigns.js, src/data/pilotCallsigns.js, src/ui/comms.js, test/town-callsigns.test.mjs. **Lane:** sim.
- **Deletes:** Nothing.
- **Done-when:** Traffic hails show town-styled callsigns in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/town-callsigns.test.mjs; npm run -s check:sim.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 60 minutes.
- **Depends on:** fh2-d-radio-town-lines
