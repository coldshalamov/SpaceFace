# fh2-feel-swarm-curve-09: The Bench stops selling weapon levels

- **Player gets:** The Bench no longer offers weapon levels; power comes from the hand.
- **Feel / skill / environment:** Feel: the Bench is a shop, the hand is the build. Skill: n/a. Environment: Forge and Taps stay on the Foundry floor.
- **Design call:**
  - Advisor call 1: "Delete: weapon levels". Split from the original job: this one deletes weapon levels and their switch; job 09b deletes the recipes and strips trait rows.
  - Saved runs holding old weapon levels must still load: the ships.js read-back (about line 2694) becomes a no-op on load and src/save/migrations.js zeroes the field.
- **Build:**
1. Delete SWARM_WEAPON_LEVELS_ON_SALE, swarmWeaponLevels.js and the ships.js read-back.
2. Migration entry: drop weaponLevels from saved runs.
3. Delete test/seed-sw-13-weapon-levels-4242.test.mjs and remove the switch entry from test/fixtures/off-switch-baseline.json (removal is the only direction the test allows).
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmWeaponLevels.js, src/data/ships.js, src/data/swarmDraft.js, src/save/migrations.js, test/fixtures/off-switch-baseline.json, test/seed-sw-13-weapon-levels-4242.test.mjs. **Lane:** sim
- **Deletes:** Weapon levels and the SWARM_WEAPON_LEVELS_ON_SALE switch.
- **Done means on:** The Bench no longer lists weapon levels; old saves load. No flag.
- **Check:** node --test test/no-new-off-switches.test.mjs test/swarm-depth.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 60 minutes. **Seat:** zcode
- **Depends on:** fh2-feel-swarm-curve-10
- **Wave:** 2
