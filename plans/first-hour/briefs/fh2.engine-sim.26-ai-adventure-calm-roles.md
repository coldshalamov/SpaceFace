# fh2-engine-sim-26: Haulers, patrols and traders run as rows

- **Player gets:** Station traffic and calm ships cost less, so a trafficked sector holds 12 ms.
- **Feel / skill / environment:** Feel: a busy harbor without a busy cost. Skill: reading traffic lanes. Environment: Helios's lanes.
- **Design call:**
  - plans/first-hour/briefs/rebuild.A-ai-core.md stage 4 (calm roles): IDENTITY_WING_ROLE, MANEUVER_SPEED_CAPS and the calm-role recipes move into src/data/aiBehaviours.js; racingDriver.js, podHunt.js, lootSweep.js, egressExit.js and levelTransit.js roles become behaviour rows. Replay-moving (Adventure).
- **Build:**
1. Calm roles to rows.
2. Test: a hauler follows its lane and avoids a rock; a patrol holds station.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/data/aiBehaviours.js (from fh2-engine-sim-16b), src/ai/racingDriver.js, src/ai/podHunt.js, src/ai/lootSweep.js, src/ai/egressExit.js, src/ai/levelTransit.js, test/ai-core-calm-roles.test.mjs (new). **Lane:** sim
- **Deletes:** The stack's calm-role path.
- **Done means on:** All Adventure AI on rows. No flag, no default-off switch.
- **Check:** node --test test/ai-core-calm-roles.test.mjs; lock adv replays into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-26), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-25
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
