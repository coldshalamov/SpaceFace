# fh2-d-pilot-looks-picker: The Swarm door lets you pick your pilot, and the quip plays on the run start

- **Player gets:** A pilot strip on the Rig in the Swarm door; the chosen face shows on the HUD plate and the quip appears once as the run starts.
- **Design call:** The picker is one row of portraits on the Rig (Swarm shelf only), reachable by all four devices. Choosing writes only a look id to the save; the run start reads it for the plate and the quip and nothing else. A test pins that two runs with different pilots and the same seed produce the same simulation digest.
- **Build:**
  1. Pilot strip on the Rig; save one id.
  2. HUD plate and quip line at run start.
  3. Test: digest equal across pilots.
- **Files:** src/ui/screens/rig.js, src/ui/screens/crucible.js, src/ui/orrery/rigLayouts.js, test/swarm-pilot-picker.test.mjs. **Lane:** screens.
- **Deletes:** Nothing.
- **Done-when:** The picker is on the default Swarm door. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/swarm-pilot-picker.test.mjs; node scripts/ui-bench.mjs --shot=rig-swarm and open the PNG.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 80 minutes.
- **Depends on:** fh2-d-pilot-looks-data, fh2-d-rig-screen
