# fh2-content-first-hour-hull-first-chains: Each starter hull's identity job pays best, and the Pelican and Mule have a designed first hour

- **Player gets:** The Pelican's first ticket is a heavy buoy winch with a rope-hazard twist; the Mule's is a ram job through a wall of drifters. Mining no longer pays least.
- **Feel / skill / environment:** Feel: your hull's job feels like yours. Skill: winch timing / ram line. Environment: the buoy and the drifters.
- **Design call:** Advisor call 2: each hull's identity job pays best and mining is never lowest. Pay per step: Hitch 420/640/840 (kept), Pelican 520/760/960 (kept, already highest-per-effort), Mule raised to 560/800/1000. Dossier 04 shows mining paying 9-10k/h against 23-58k/h for couriers: lift the Hitch's third step to 1000 too. Pelican step 2 adds a drifting buoy inside a hazard lane; Mule step 1 requires 3 rams.
- **Build:** 1. Adjust `STARTER_JOBS` pay rows. 2. Add the hazard and ram-count params. 3. Test that identity-job pay per step is not lowest for any chain.
- **Files:** `src/data/starterJobs.js`, `test/starter-job-pay.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** new Adventure save, any starter hull.
- **Check:** `node --test test/starter-job-pay.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats
- **Wave:** 3
