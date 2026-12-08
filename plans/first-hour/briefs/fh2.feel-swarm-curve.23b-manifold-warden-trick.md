# fh2-feel-swarm-curve-23b: Manifold Warden: it collects the heat you owe, and you can bill it back

- **Player gets:** The Manifold Warden in the Cryo arena drains your weapon heat headroom unless you stay cold, and shattering its vents hands the heat back to it.
- **Feel / skill / environment:** Feel: a boss that taxes your trigger. Skill: pacing fire and using cold arena law instead of spamming. Environment: the cryo drift law and its vents are the lever.
- **Design call:**
  - Trigger: every 12 s a 4 s collection: each of the player shots during the window adds +50% heat. Tell: the manifold rings glow amber for 1.5 s before. Counter: telekinesis or rope a cold rock into a manifold vent (three vents, 200 hull each); each shattered vent shortens the window by 1 s and deals 8% boss hull as the heat flows back. Replaces the borrowed hunter trick id sensor-ghost for this boss (arenaBossIdentities.js cryo_drift.bossTrickId; hunterTricks.js).
  - Law-tie: the vents belong to the cryo arena (cryoDriftArena.js).
- **Build:**
1. arenaBossIdentities.js and data/swarmBossTricks.js: new trick id manifold-collect.
2. swarmBossTricks.js: window, heat mult, vent hits.
3. Test: window cadence, vent shortening, determinism.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/arenaBossIdentities.js, src/data/swarmBossTricks.js, src/systems/swarmBossTricks.js, src/systems/cryoDriftArena.js, test/swarm-boss-tricks.test.mjs. **Lane:** sim
- **Deletes:** The borrowed hunter trick sensor-ghost for this boss.
- **Done means on:** The Cryo arena boss. No flag.
- **Check:** node --test test/swarm-boss-tricks.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-23
- **Wave:** 3
