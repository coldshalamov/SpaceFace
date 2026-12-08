# fh2-feel-swarm-curve-21: One debut clock, and one tell per enemy job

- **Player gets:** Each enemy job debuts once, on the course clock, and each job has its own tell you can learn.
- **Feel / skill / environment:** Feel: the roster introduces itself in order. Skill: you learn a job by its tell and answer it. Environment: the answer line already exists in ENEMY_JOB_WORDS.
- **Design call:**
  - Advisor call 2: "Enemy identity: by job, not kind. Hostile trims stay in a warm family. Each job gets its own tell (nine kinds share engine_flare today)."
  - Clock deleted: the fromWave field on SWARM_ROSTER rows (src/data/swarmMode.js, about line 389) is the second debut clock; swarmCharacter.js is moved to read the course cast debut (swarmCourseCast.js) and the field is removed.
  - Job table, one tell per job, all warm (pattern, pulse and silhouette marker, never hue): rush = fast engine pulse 6 Hz; burst = fuse blink that accelerates; reach = a thin steady charge line on the barrel rising over 1 s; wall = slow broad running-light bar along the hull edge 0.5 Hz; skirmish = alternating port and starboard strobe 2 Hz; deny = a rotating ring light on the hull top; seize = one hot hook-point at the bow that sweeps when the rope is ready; source = a belly bay glow at 0.3 Hz that deepens as a spawn nears.
  - enemyJobs.js: add ENEMY_JOB_TELL keyed by the eight jobs; set the nine kinds that carry the shared engine_flare tell (wasp_swarmer, choir_zealot, bruiser_brawler, kilnback, scissorwake, pallet_jack, casket_worm, brood_queen, mirrorjaw_foreman) to null so the job tell covers them. Kinds with their own telegraph events keep them. Visuals are job 22.
- **Build:**
1. swarmMode.js and swarmCharacter.js: one clock.
2. enemyJobs.js: the tell table and the nine nulls.
3. Test: every combat kind resolves a job tell; no kind debuts earlier than the course says.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmCharacter.js, src/data/swarmMode.js, src/data/enemyJobs.js, test/enemy-job-tells.test.mjs. **Lane:** sim
- **Deletes:** The SWARM_ROSTER fromWave clock and the nine shared engine_flare tells.
- **Done means on:** Every run. No flag.
- **Check:** node --test test/enemy-job-tells.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-16
- **Wave:** 2
