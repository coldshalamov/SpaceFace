# fh2-u-traffic-radio: Traffic ships talk on the radio in role

- **Player gets:** Haulers, couriers, miners and patrols say one short line in their own voice now and then ("on the bearing", "holding for dock"), so the lane sounds inhabited before you touch it.
- **Design call:** Traffic ships already fly causal roles and carry a role tag but are silent. Give each role a short bark set and say one through the existing bark arbiter, rate-capped (one line per role per half minute, none during a fight). No new audio system.
- **Build:**
  1. Add role bark rows to src/data/barks.js.
  2. In src/systems/traffic.js request a bark for a ship at a calm moment through the existing arbiter.
  3. Add test/u-traffic-radio.test.mjs: a calm hauler speaks once; a fight suppresses it; the rate cap holds.
- **Files:** src/systems/traffic.js, src/audio/barkVoice.js, src/data/barks.js, test/u-traffic-radio.test.mjs. **Lane:** sim.
- **Done means on:** In a calm sector of a normal save, traffic can be heard and the arbiter cap holds. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-traffic-radio.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
