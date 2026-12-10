# fh2-feel-swarm-curve-09: The Bench stops selling weapon levels (REBASED: the switch moved to 09c)

- **Player gets:** The Bench no longer offers weapon levels; power comes from the hand.
- **Feel / skill / environment:** Feel: the Bench is a shop, the hand is the build. Skill: n/a. Environment: Forge and Taps stay on the Foundry floor.
- **Rebased on b5d7be239e3:** the SWARM_WEAPON_LEVELS_ON_SALE switch is not in the files this brief named: it lives in src/systems/survivalDraft.js (const at about line 106, the dead sale path at about line 1471) and is deleted by new job fh2-feel-swarm-curve-09c, which also removes the off-switch baseline entry. This job keeps everything else.
- **Design call (kept):** Advisor call 1: "Delete: weapon levels". Saved runs holding old weapon levels must still load: the ships read-back becomes a no-op on load and src/save/migrations.js zeroes the field.
- Save shape (engine-boot-save-input): this job changes saved data, so it carries its own migration step in `src/save/migrations.js` and a fixture under `test/fixtures/saves/`, in this same change. `test/save-shape-lock.test.mjs` (job 30) fails without them.
- **Build:**
1. Delete src/data/swarmWeaponLevels.js and its readers: the read-back in src/systems/ships.js (find with git grep swarmWeaponLevels; the old brief said src/data/ships.js), the swarmDraft.js rows, the src/data/survivalEvolutions.js and src/ui/gameGraphModules.js references.
2. Migration entry: drop weaponLevels from saved runs.
3. Delete test/seed-sw-13-weapon-levels-4242.test.mjs.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 which goldens moved.
- **Files:** src/data/swarmWeaponLevels.js, src/systems/ships.js, src/data/swarmDraft.js, src/data/survivalEvolutions.js, src/save/migrations.js, test/seed-sw-13-weapon-levels-4242.test.mjs. **Lane:** sim
- **Deletes:** Weapon levels.
- **Done means on:** The Bench no longer lists weapon levels; old saves load. No flag.
- **Check:** node --test test/no-new-off-switches.test.mjs test/swarm-depth.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 50 minutes. **Seat:** zcode
- **Depends on:** fh2-feel-swarm-curve-10, fh2-feel-swarm-curve-09c, fh2-engine-boot-save-input-30-save-shape-lock
- **Wave:** 2
