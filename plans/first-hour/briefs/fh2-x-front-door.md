# Every agent starts from the game and cannot crash the owner's laptop

**Why.** Codex and OpenCode auto-load the AGENTS.md chain. That chain never says what the game feels like, sends builders to the
20-repeat `npm run check:sim`, and four nested guides order game boots against the root rule. The owner's laptop has crashed
repeatedly (page-file / NVMe bugchecks under bursts of heavy processes); no agent-facing doc says so.

**Do (design calls made):**
1. Root AGENTS.md (keep it short; it is the front door):
   - Open with the pitch, verbatim: "I went to prison for moving things I shouldn't. They gave me a ship that can move anything."
     and the unit of surprise: "the thing that was trying to kill you becomes your ammunition." Then the house style in one line:
     neon clockwork and spray-smiley punk — gear teeth, escapement ticks, stencil and riveted plate lit by neon; never fantasy
     runes or torches, never steampunk valves, never dark-SaaS cards.
   - A "Machine safety" block (5 lines): the laptop crashes under bursts; every heavy command goes through own-tree or game-lock
     (both take a machine-wide slot now); builders use `npm run -s check:sim:quick` (the 20-repeat check:sim is the lead's, once
     per batch); never start more than one game; host-guard (scripts/fleet/host-guard.ps1) kills runaways and the fleet runner
     starts it.
   - Point the "Where things are" table at docs/systems/ (33 per-system pages) for "how a system works".
   - In "Checking your work" and the tier table replace `npm run -s check:sim` with check:sim:quick for builders.
2. Nested guides: delete the boot orders in src/core/AGENTS.md:20, src/systems/AGENTS.md:25, src/ai/AGENTS.md:13, test/AGENTS.md:17-20
   and the "require the affected public route" lines printed by scripts/lib/agentLoopPlan.mjs:65 and scripts/agent-loop.mjs:56.
   docs/VALIDATION_WORKFLOW.md: cut its player-truth section (lines ~33-165) to a 5-line pointer, but keep the `npm run <door>`
   strings test/fb-probe-doors.test.mjs:37-40 asserts.
   Give src/render/AGENTS.md, src/ui/AGENTS.md and assets' guide one style line each: render "every glow has a source and lands;
   neon on escapement ticks, never bloom blobs"; ui "stencil, spray and riveted plate, never dark-SaaS cards"; assets "industrial
   punk machinery, never fantasy runes or steam pipes".
3. docs/systems/flight.md:11 and every page that says right mouse throws the Line: RMB is telekinesis once owned
   (telekinesisOwned, src/data/pilotRecord.js); F is Rope. 'Line' becomes 'Rope' in player-facing words.
4. design/frontend/STATION_STANDARD.md:14-16 ("Think trading terminal ... Elite / EVE market windows") is the banned dark-SaaS
   look: replace with the house style and Field Hardware. docs/UI_VISUAL_ITERATION.md:35 likewise.
5. Delete void orders that tell agents to wait or hold: the 22b gate rule wherever it is cited, the "off-limits" comment in
   src/ui/... new-gameLayouts.js (git grep -n "off-limits"), and both NOW boards (root NOW.md is untracked: just delete the file;
   design/program/NOW.md: git rm). Remove pointers to them (git grep -n "NOW.md").
6. docs/POLICY_MANIFEST.md points at HISTORY-ONLY ledgers: repoint to design/overhaul/00_RULINGS.md and plans/first-hour/.

**Files:** AGENTS.md, src/core/AGENTS.md, src/systems/AGENTS.md, src/ai/AGENTS.md, test/AGENTS.md, src/render/AGENTS.md,
src/ui/AGENTS.md, assets/AGENTS.md (if it exists), docs/systems/*.md (docs/systems/massline.md is dirty: own-commit begin it),
docs/VALIDATION_WORKFLOW.md, scripts/lib/agentLoopPlan.mjs, scripts/agent-loop.mjs, design/frontend/STATION_STANDARD.md,
docs/UI_VISUAL_ITERATION.md, docs/POLICY_MANIFEST.md, NOW.md, design/program/NOW.md, and the one file holding "off-limits".
No new plan documents. **Check** `node --test test/fb-probe-doors.test.mjs` and any test that reads the docs you edit
(git grep -l "AGENTS.md\|STATION_STANDARD\|VALIDATION_WORKFLOW" -- test scripts) through own-tree. · tier 1 · docs · 60 min
