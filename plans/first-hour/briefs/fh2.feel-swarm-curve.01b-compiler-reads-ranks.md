# fh2-feel-swarm-curve-01b: The bounce event and the duplicate Swarm nodes leave (DELTA on the landed ranked draft)

- **Player gets:** Ranks you hold change the spec your gun fires from; a bounce is announced to render and audio.
- **Feel / skill / environment:** Feel: nothing is special-cased, so every combination just works. Skill: ranks stack past one copy, so building deep pays. Environment: bounce rides one rule that rope and telekinesis throws reuse later.
- **Already landed (b5d7be239e3):** The compile reads ranks: src/data/swarmRanks.js swarmRankAttackStacks feeds the shared attack compiler (src/combat/adventureAttackReaders.js, src/systems/playerModifiers.js). +1 Shot is the existing Twin Mount trait at maxRank 3 (a lane of side-by-side bolts, laneWu; src/data/attackTraits.js), Bounce = mod_bank_shot, Pierce = mod_piercing_core, Flame = mod_incendiary_payload at maxRank 3. The one-copy limit is gone for these four. The ranked cards are Pilot Tree cards that may be taken again (src/data/pilotTree.js pilotCardMaxRank), and each pick still scores a branch point, so the capstone-evolution gates already count ranks: nothing to add there.
- **Design call (kept):** one bounce rule. The old weapons.js single-use ricochet (gunner_ricochet, about lines 733 and 3892) and bruiser_heavy_slugs (about line 3580) duplicate Bounce and Knockback in Swarm. Corrected for the landed code: the ranked cards are Swarm-only (nodeAvailableInDoor swarmOnly), so Adventure pilots keep their node until job 27 moves Adventure onto fitted traits; this job only takes the duplicates out of Swarm, it does not delete the nodes from Adventure.
- **Still missing (this job builds only this):**
  - Mark gunner_ricochet and bruiser_heavy_slugs adventureOnly in pilotTree.js so a Swarm hand never offers a second Bounce or Knockback; Wide Mind and Long Reel become ranked cards in job 06 and leave Swarm there. Strong Mind stays: it is the ranked card.
  - The event projectile:bounced {x, y, nx, ny, weaponId, rank} emitted from the spec bounce path in weapons.js (render job 08 and audio job 07 read it).
  - Test: a run holding only ranked picks bounces rank-many times and the event carries the surface normal; Swarm eligibility excludes the two nodes.
- **Build:**
1. pilotTree.js: adventureOnly on the two duplicates (keep pilotLive.js ids; Adventure still uses them).
2. weapons.js: projectile:bounced from the existing spec bounce.
3. Test: test/swarm-ranks-compile.test.mjs.
4. Golden: this job may move Swarm replays; record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/data/pilotTree.js, src/systems/weapons.js, test/swarm-ranks-compile.test.mjs. **Lane:** sim
- **Deletes:** The duplicate Bounce and Knockback nodes from the Swarm hand (not from Adventure).
- **Done means on:** Bouncing shots announce themselves; no Swarm hand offers two Bounces. No flag.
- **Check:** node --test test/swarm-ranks-compile.test.mjs test/swarm-ranked-cards.test.mjs test/pilot-tree-no-dead-cards.test.mjs; npm run -s check:sim through own-tree (record privately)
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 1
