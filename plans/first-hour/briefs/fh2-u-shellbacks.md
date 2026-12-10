# fh2-u-shellbacks: Shellbacks: slow armoured grazers that curl into cannonballs when hit

- **Player gets:** A slow armoured grazer that ignores you until it is hit, then curls into a hard ball that rolls: hit it toward a pirate and it is a cannonball.
- **Design call:** A creature that becomes a projectile when struck: the room is the weapon without an HP sponge. Unprovoked it never attacks. Curled, it is a rigid body with real mass, so the Line and the gun both move it and its hits count as ordinary collision damage with the existing attribution.
- **Build:**
  1. Add a shellback species row and a curl state: on first hit it swaps to a dense ball body for a few seconds, then uncurls.
  2. Hits it deals use the existing collision damage and credit path; do not add a damage rule.
  3. Add test/u-shellbacks.test.mjs: unprovoked it idles; hit, it curls; the curled ball moves under a push.
- **Files:** src/data/alienEcology.js, src/systems/alienEcology.js, test/u-shellbacks.test.mjs. **Lane:** sim.
- **Done means on:** A shellback in a normal save curls when hit and can be thrown into another ship. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-shellbacks.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
