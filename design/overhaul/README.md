# The A-list overhaul: design truth

This folder is the owner's rulings and the design pages (00-09, 10). It is not a work queue: the work list is
`plans/first-hour/fh2-jobs.json` (front door `plans/first-hour/README.md`). Pages 11-28 are reference or history; "read first",
"plan of record" and "work top to bottom" in their rows are void.

**Started 2026-11-18 by the creative director at the owner's request:** sit in the driver's seat,
inspect every part of the game, fill the blanks with taste, and keep a running set of documents so that
when the plan is executed SpaceFace is the professional game the owner described — "with no lapse in
quality that anyone would notice".

| Page | What it decides |
|---|---|
| [23 Backend program](23_BACKEND_PROGRAM.md) | **The complete solution set (2026-11-29):** safety net first (reference scenes, budget gate, visual baselines, hitch recorder, motion invariants), the systematic waste hunt, every system package in dependency order with gates, the convergence loop, and WebGPU as a deliberate later step |
| [28 Performance targets](28_PERFORMANCE_TARGETS.md) | **The table of record (2026-11-30):** today's fixed 30 fps preset and the pinned gate budgets; the later 60 fps preset **(later, not current)** |
| [24 Finish program](24_FINISH_PROGRAM.md) | **After the backend program (2026-11-29):** loose ends and integrity (reviews, honest tests, unintegrated assets, duplicate sweep), quality runs (stranger first hour, screen photo sweep, tuning, later levels, soak), ranked improvements with obvious upside, content completion, the ship gate |
| [22 Unified systems](22_UNIFIED_SYSTEMS.md) | **The spec (2026-11-29):** contracts (presented world table, fact stream, run content manifest) and the ten unified systems that replace the layers — input, output, budget, gate, deletion ledger, build order |
| [21 One owner per job](21_ONE_OWNER_PLAN.md) | **Read first for any performance or presentation work (2026-11-29):** the seven owners (clock, quality, asset lifetime, drawing, sim step, sim-to-picture feed, render route), their gates, the chain, the deletion ledger |
| [20 Polish pass handoff](20_POLISH_PASS_HANDOFF.md) | **Read first (2026-11-29):** what the polish pass landed, measured state, weakest parts ranked, workflows that worked, next steps |
| [00 Rulings](00_RULINGS.md) | Where the owner's 2026-11-18 words override the written design (twelve rulings) |
| [01 The game](01_THE_GAME.md) | The game in one place: two maxima, seven laws of the fight, styles, the bar; the owner's words verbatim |
| [02 Inspection ledger](02_INSPECTION_LEDGER.md) | Every part of the game: seen, verified in code, claimed, or still open — **kept up to date** |
| [03 Combat](03_COMBAT.md) | The rope's mass polarity, damage vs kick, the five powers, the calm world, hit feel, tumble, enemies, stage kills, stealth |
| [04 Swarm](04_SWARM.md) | The run loop, level-up picks, one Scrap economy, the arena as a lit room, Run Over |
| [05 Adventure](05_ADVENTURE.md) | Labour → prospector → owner → power → influence; the board; the yard; the war |
| [06 Progression and economy](06_PROGRESSION_AND_ECONOMY.md) | The Pilot Tree (every node), Line Class as rope budget, money targets, fewer ledgers |
| [07 Look and light](07_LOOK_AND_LIGHT.md) | Every glow has a source and lands; surfaces under every fight; effects as force + light + matter |
| [08 Interface](08_INTERFACE.md) | Boot to title, the four-corner HUD, the banned words, the station as a hangar |
| [09 Sound](09_SOUND.md) | The last lane; the game reads muted |
| [10 Engine](10_ENGINE.md) | The active playable-flight spec. Control and motion, backend replacement, agent assignments and player-route acceptance. |
| [11 Work inventory](11_ORDER_OF_WORK.md) | The original tweaks and productions, retained for context |
| Retired (CLEANUP-1 I1) | Docs 12/13/15/16, HANDOFF_PERF_SESSION.md and the root GOAL_PROMPT.txt retired to git history — the open work is `plans/first-hour/fh2-jobs.json` |
| [14 Performance evidence](14_PERF_PLAN.md) | Dated measurements and experiments |
| [17 Stage-one campaign](17_AGENTIC_CAMPAIGN.md) | Product completion bar and campaign history |
| [18 Zero-pop-in residency](18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md) | The asset-residency and shader-warmup architecture (cooking, closed-cast banks) |

Follow the owner's direction and [root AGENTS.md](../../AGENTS.md). Start flight stability and performance work at
[10 Engine](10_ENGINE.md). Work and status live in `plans/first-hour/` (`fh2-jobs.json`, `fh2-status.mjs`); [26](26_OWNER_DIRECTIONS_LEDGER.md) records owner directions as reference. Historical receipts, handoffs, and queues supply evidence only.
