# fh2-feel-swarm-curve-01: One stacking-primitive table: every Swarm power is a rank on one record

- **Player gets:** Every gun and non-gun power in a Swarm run is one ranked entry on a single run record, so combinations come from the table and never from one-off code.
- **Feel / skill / environment:** Feel: a rank-up is a visible, audible change to your very next shot. Skill: the build you hold is a sentence you can say ("two bounces, pierce, three bolts"). Environment: the same ranks ride on rope-thrown and telekinesis-thrown bodies (jobs 14 and 15), so rocks and walls become part of the build.
- **Design call:**
  - Advisor call 1: "Ranked primitives in the hand. Guns: +1 Shot, Bounce, Pierce, Flame, Knockback, Rapid Fire. Non-gun: Plating, Shield, Strong Mind, Wide Mind, Long Reel." Rank cap 3 for the show, 5 once the pooled projectile core lands.
  - Constants, exported once from src/data/swarmPrimitives.js and read by everyone (audio, render, crossover, cards): SWARM_RANK_CAP = 3 and GOD_RANK_TOTAL = 12 (the sum of held ranks that counts as god mode). No other file may hard-code either number.
  - The table is the ONLY place per-rank numbers live. Each row: id, name, family (gun|body|mind|line), perRank = an array for ranks 1..5 (ranks 4 and 5 are filled in now so job 26 is a one-constant change), partners (ids), composes (one plain line per partner, shown on cards), branch (the pilot branch it scores for: shot, bounce, pierce, rapid = Guns; knockback = Knockback; long_reel = Line; strong_mind, wide_mind = Powers; plating = Ramming). Jobs 02, 03 and 06 only READ these numbers.
  - Per-rank numbers: shot = bolts 1+r (spacing 16 WU, heat +20% per rank); bounce = r bounces, no damage loss; pierce = r bodies passed, -10% damage per body; flame = r1 ignite 6/s for 3 s, r2 contact spread 70 WU once per 0.5 s, r3 2 s fire trail, r4 burn 9/s and spread 90 WU, r5 trail 3 s; knockback = impulse x(1+0.5r); rapid = +12% rate per rank; plating = +20% max hull per rank; shield = +25% capacity and -15% recharge delay per rank (delay floor -70%); strong_mind = telekinesis level min(5,1+r) and at r5 +20% throw impulse; wide_mind = +1 telekinesis box per rank (4 to 9); long_reel = +25% reach per rank.
  - Partner pairs (both directions): shot-bounce, shot-pierce, flame-knockback, flame-pierce, knockback-strong_mind, strong_mind-wide_mind, strong_mind-long_reel, plating-shield, rapid-shot.
  - One owner writes it: runSession owns run.primitives {id: rank}; everything else reads it or listens for the event run:primitiveRanked {id, rank, total}.
- **Build:**
1. Create src/data/swarmPrimitives.js: the frozen table plus helpers rankOf, canRank, partnersOf, totalRanks, branchPointsFrom.
2. runSession.js: run.primitives record, rankPrimitive(id) honouring the cap, event run:primitiveRanked, reset at run start, saved with the run.
3. src/save/migrations.js: add one entry. A saved run with no primitives gets {}; a saved run holding the folded pilot nodes converts them (gunner_ricochet to bounce 1, bruiser_heavy_slugs to knockback 1, rigger_long_reel to long_reel 1, conjurer_strong_mind to strong_mind 1, conjurer_wide_mind to wide_mind 1). Old saves must load.
4. Tests: table shape (every partner exists, every perRank array has 5 entries), cap, determinism, migration of an old run record.
- **Files:** src/data/swarmPrimitives.js, src/systems/runSession.js, src/save/migrations.js, test/swarm-primitives.test.mjs. **Lane:** sim
- **Deletes:** Nothing yet; job 01b removes the nodes this table replaces.
- **Done means on:** Every Swarm run holds a primitives record from the first level-up; the event fires on every pick. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-primitives.test.mjs; node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim (the hash must NOT move: this job adds data only)
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
