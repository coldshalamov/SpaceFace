# fh2-u-weather-front: An announced rock stream crosses a lane: fly around it, ride it, or lure pirates into it

- **Player gets:** Now and then the radio announces a rock stream crossing a lane. You can detour, wait, or time a run through it; rocks in it hurt anyone, so pirates chasing you can be led into it.
- **Design call:** First slice of roaming weather, built on the existing ion-storm blackout so there is one weather system, not two. One front type (rock stream) that moves on a straight announced path with a visible leading edge; the HUD line reuses the ion-storm announcer. Later front types (solar flare, gravity tide) are rows added to the same table.
- **Build:**
  1. Generalize the ion-storm row in src/data/environmentalMachinery.js into a front table and add a rock_stream row.
  2. Step the front in src/systems/environmentalMachinery.js and spawn real rock bodies along its edge so damage is ordinary collision.
  3. Reuse src/ui/ionStormHud.js for the announcement and the heading read.
  4. Add test/u-weather-front.test.mjs through the live system: the front announces, moves, and spawns bodies in its band.
- **Files:** src/data/environmentalMachinery.js, src/systems/environmentalMachinery.js, src/ui/ionStormHud.js, test/u-weather-front.test.mjs. **Lane:** sim.
- **Done means on:** A rock stream is announced and crosses a lane in a normal Adventure save; ion storms still behave as before. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-weather-front.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
