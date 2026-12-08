# fh2-feel-swarm-curve-03: Flame spreads and trails, Knockback shoves bodies into bodies (DELTA on the landed ranked draft)

- **Player gets:** Flame lights what it hits and the fire jumps from body to body; Knockback turns every hit into a shove that sends hulls into each other.
- **Feel / skill / environment:** Feel: fire reads as a hazard you made. Skill: knock a burning hull into a pack. Environment: burning knocked bodies set the crowd alight, so a throw into a pack becomes a firestorm.
- **Already landed (b5d7be239e3):** Flame is a ranked card (mod_incendiary_payload, maxRank 3, src/data/attackTraits.js): rank 1 sets ships alight, ranks 2 and 3 burn twice and three times as hard (SWARM_RANK_STEPS in src/data/swarmRanks.js). Knockback is a ranked card (bruiser_knockback): swarmWeaponImpulseScale in src/systems/playerModifiers.js adds 0.35 of the base impulse per rank (SWARM_RANK_KNOCK_PER_RANK), "a third, two thirds, twice as hard". Both reach the hand and act on every player hit.
- **Design call (kept):** the combination feel is the point and is not built yet. Burn stacks to 3 sources and refreshes. Spread: a burning body ignites any body it touches within a short radius once per 0.5 s (Flame rank 2 and up). Trail: a burning hull that is moving leaves fire segments for about 2 s (rank 3) through the existing hazard fire emitter, igniting what crosses them. Fire and knock live in statuses.js and collisionConsequences.js as the single owners; a knocked body keeps the existing billiards pass-it-on rules. Keep the landed per-rank burn and knock numbers; the card lines in SWARM_RANK_STEPS change to match what spread and trail do.
- **Still missing (this job builds only this):** contact spread, the fire trail, burn sources stacking, and the card lines for ranks 2 and 3 saying so. The Bench shelf's incendiary and heavy-slugs duplicates are removed by job 09b, not here.
- **Build:**
1. statuses.js: stacking burn with source count and contact spread.
2. Fire trail through the hazard fire emitter (the look is job 33).
3. weapons.js hit path and collisionConsequences.js: knock impulse by rank reads the same swarmWeaponImpulseScale.
4. Tests: spread cap, trail, determinism.
5. Golden: this job moves Swarm replays; record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/combat/statuses.js, src/systems/collisionConsequences.js, src/systems/weapons.js, src/data/swarmRanks.js, test/flame-knockback.test.mjs. **Lane:** sim
- **Deletes:** Nothing here (the shelf duplicates go in 09b).
- **Done means on:** Flame spreads and trails on the ordinary route. No flag.
- **Check:** node --test test/flame-knockback.test.mjs test/swarm-ranked-cards.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** none (job 02 landed)
- **Wave:** 1
