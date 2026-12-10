# fh2-u-lived-in-events: Five more lived-in lane events reach every sector

- **Player gets:** Flying a lane you see small things happen that have causes: a gravity snag pulls a hauler off course, a static squall silences the radio, a memorial convoy passes, a toll gate pops up, a dock hits rush hour.
- **Design call:** About a third of the ambient event ids are wired as causal chains; these five are authored but not wired. Wire exactly these five (ev_gravity_snag, ev_static_squall, ev_memorial_convoy, ev_toll_gate_popup, ev_dock_rush_hour) through the same chain table, one per sector at a time, calm at the start (R16) and never on the same moment as another trigger (R23).
- **Build:**
  1. Add the five rows to src/data/sectorCausalChains.js with their cause, effect and sector list.
  2. Let src/systems/traffic.js read them the way it reads the existing chains.
  3. Add test/u-lived-in-events.test.mjs: each row fires once in its sector under its cause; two never fire on one tick.
- **Files:** src/data/sectorCausalChains.js, src/systems/traffic.js, test/u-lived-in-events.test.mjs. **Lane:** sim.
- **Done means on:** Each of the five can be seen in a normal Adventure save; the first minutes of Helios stay calm. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-lived-in-events.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
