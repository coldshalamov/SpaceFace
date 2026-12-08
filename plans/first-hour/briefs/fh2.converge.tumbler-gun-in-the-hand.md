# fh2-converge-tumbler-gun-in-the-hand: The Tumbler gun reaches a Swarm player

- **Player gets:** A gun that knocks enemies end over end into whatever is behind them is offered in the Swarm level-up hand from round 4: the owner's "anything pushed hard enough tumbles into a bowling ball".
- **Feel / skill / environment:** Feel: a shot that makes the enemy the projectile. Skill: aim the knock so the tumbling hull strikes the pack; the first time one does, the game says so once. Environment: furnace wall, crates and rocks become the bowling pins (the tumble-pin credit job gives that its reward).
- **Design call:** Converge section 2 row 3. `wpn_tumbler_m` (`src/data/weapons.js:529`) is fully built and on no Swarm shelf. Add one row to the authored verb list in `src/data/swarmDraft.js` (the list that holds `disc_launcher` and `glaive`), same shape, exactly: `{ id: 'tumbler', defId: 'wpn_tumbler_m', verb: 'Tumble', kind: 'verb', shape: null, fromWave: 4, blurb: 'Hits spin enemies into the pack behind them.' }`. No new rank numbers: rank and level 2-5 ride the shared `swarmWeaponLevels.js` step (0.12 per level on the gun's own numbers: `impulsePerHit` 900 grows, `environmentImpulsePerHit` 1500 grows, `tumbleTorque` 80 grows) with no card-specific effect. Skill cue: `src/systems/onboarding.js` gets one once-per-save line the first time a Tumbler-flung hull kills something: "A tumbling hull is a bowling ball. Aim the knock at the pack." (plain words; `scripts/check-plain-words.mjs` must pass).
- **Build:**
  1. Read the verb rows in `swarmDraft.js`; add the Tumbler row.
  2. Add the one-shot onboarding line in `onboarding.js`.
  3. `test/swarm-tumbler-card.test.mjs`: the draft can deal it from wave 4 and never before; it passes the draft validators (every `defId` is a live weapon).
  4. `ls test/ovh-14-stage-killers-and-tumbler-heist.test.mjs` exists; keep it green. No golden deals a wave-4 draft unless `behaviour-lock check` says otherwise; if it moves, record in a private dir and report it for the closeout job. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/data/swarmDraft.js`, `src/systems/onboarding.js`, `src/data/weapons.js` (read only), `test/swarm-tumbler-card.test.mjs`. **Lane:** sim
- **Deletes:** none (it switches a built gun on)
- **Done means on:** A Swarm run from round 4 can offer the Tumbler in the hand.
- **Check:** node --test test/swarm-tumbler-card.test.mjs test/ovh-14-stage-killers-and-tumbler-heist.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-02
- **Wave:** 2
