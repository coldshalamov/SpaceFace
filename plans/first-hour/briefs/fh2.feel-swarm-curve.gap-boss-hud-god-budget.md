# fh2-gap-boss-hud-god-budget: Bosses get a health and phase bar, and god-mode carnage stays readable at 500 bolts

- **Player gets:** A boss shows a wide health bar with phase ticks and its name; on kill the build is named on a plate; god-tier fights cap hostile bolts and effects so the picture stays clear and fast.
- **Feel / skill / environment:** Feel: the boss is a big readable event. Skill: phase ticks let a skilled player plan. Environment: arena lights dim slightly during boss telegraphs so bolts read.
- **Design call:** Boss bar at top centre, 18% screen width, ticks at phase thresholds from boss data. Hard caps: 400 live hostile bolts (oldest unaimed hostile bolt fades first), 600 live particles, 120 decals; friendly bolts and hero effects are never culled. Build-name plate on boss kill for 2.5 s, derived from the top two stacked perks.
- **Build:** 1. Boss bar presenter from boss data events. 2. Cap policy table with fade-oldest-first in the bolt and particle pools. 3. Build-name derivation and plate. 4. Test: spawn 800 hostile bolts, live count holds at 400 and friendly bolts are never culled.
- **Files:** `src/ui/capitalBossOverlayMount.js`, `src/ui/swarmHudLayer.js`, `src/combat/projectilePool.js`, `src/data/swarmFeelProfile.js`, `test/gap-boss-hud-god-budget.test.mjs`. **Lane:** screens
- **Deletes:** Any ad-hoc boss label in the HUD.
- **Done means on:** Every boss fight on the default route.
- **Check:** `node --test test/gap-boss-hud-god-budget.test.mjs`; `node scripts/ui-bench.mjs --shot=boss-hud`
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-boss-kill-moment, fh2-feel-swarm-curve-34
- **Wave:** 3
