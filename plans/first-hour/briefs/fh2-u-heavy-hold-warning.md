# fh2-u-heavy-hold-warning: A heavy hold warns you in flight with your live stop distance

- **Player gets:** When cargo mass makes braking long, a flight tell shows your stop distance in meters before the gate or the rock.
- **Design call:** The flight model already publishes stop distance and the station panel shows the mass ratio; the flight HUD shows neither. One line (plain units, R18) that appears only when stop distance exceeds the distance to the nearest gate or rock. No chip over the fight.
- **Build:**
  1. In src/ui/panels/massDelta.js export the live stop distance reader the flight HUD can call.
  2. In src/ui/hud.js show the line under the speed read when it matters.
  3. Add test/u-heavy-hold-warning.test.mjs: shown when heavy and near; hidden when light.
- **Files:** src/ui/hud.js, src/ui/panels/massDelta.js, test/u-heavy-hold-warning.test.mjs. **Lane:** screens.
- **Done means on:** A loaded ship near a gate shows the line in a normal save, checked by one still. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-heavy-hold-warning.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 45 minutes.
- **Depends on:** none
