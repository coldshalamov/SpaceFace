# fh2-feel-swarm-curve-03: Flame and Knockback ranks: burning that spreads, hits that shove

- **Player gets:** Flame lights what it hits and the fire jumps from body to body; Knockback turns every hit into a shove that sends hulls into each other.
- **Feel / skill / environment:** Feel: fire reads as a hazard you made. Skill: knock a burning hull into a pack. Environment: burning knocked bodies set the crowd alight, so a throw into a pack becomes a firestorm.
- **Design call:**
  - Numbers come from the table (job 01): flame r1 ignite, r2 contact spread, r3 trail, r4 and r5 deeper; knockback x(1+0.5r). This job writes behaviour only.
  - Burn stacks to 3 sources and refreshes. Spread: a burning body ignites any body it touches within the table radius once per 0.5 s. Trail: a burning hull that is moving leaves fire segments for the table duration that ignite what crosses them, through the existing hazard fire emitter.
  - Fire and knock live in statuses.js and collisionConsequences.js as the single owners; nothing is special-cased per weapon. A knocked body keeps the existing billiards pass-it-on rules.
- **Build:**
1. statuses.js: stacking burn with source count and contact spread.
2. Fire trail through the hazard fire emitter (the look is job 33).
3. weapons.js hit path applies knock impulse by rank.
4. Fold the swarmDraft shelf incendiary and the heavy_slugs node into Flame and Knockback; the flamethrower stays as a gun.
5. Tests: spread cap, trail, determinism.
6. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/combat/statuses.js, src/systems/collisionConsequences.js, src/systems/weapons.js, src/data/swarmDraft.js, test/flame-knockback.test.mjs. **Lane:** sim
- **Deletes:** The incendiary and heavy_slugs shelf and node duplicates.
- **Done means on:** Flame and Knockback appear in the hand and act on every hit. No flag; wired into the ordinary route.
- **Check:** node --test test/flame-knockback.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-02
- **Wave:** 1
