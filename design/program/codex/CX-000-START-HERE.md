# CX-000 — START HERE: the handoff from the lead (2026-12-01 evening) and Codex's first day

> **VOID GATES · lead, 2026-12-04.** Every "Stage 0 ledger", "three runs", "subtraction runs", "matched pairs",
> "accepted only with frames/measured targets" and "FAIL until measured" requirement in this library is withdrawn.
> Those gates were the lead's mistake: they turned two days of Codex and both T4 VMs into capture loops while the
> game barely changed. AGENTS.md "Spend effort on changes, not proof" governs: a job changes the game, names the
> number it moves and its budget, and measures once before and once after. Only the speed plan is active until the
> perf-crowd number moves; the rest of this library is parked as reference.


**Director's note · 2026-12-02:** read `DIRECTOR-BRIEF.md`, then `PRIORITIES.md` and `LEAD-ANSWERS.md`, before the order below. They win where they differ from this handoff. `PRIORITIES.md` step 0 lists what is already started in the working tree and what each piece owes before it lands.

Read this before anything else in the library, then `TASTE-RULES.md` and `COPY.md`, then `README.md`, then the plans in the order below. Where any plan is ambiguous, TASTE-RULES decides; never invent. Also read CX-139 (what must never be built) and CX-138 (what the HUD may show). The "decided" sheets (CX-113 to CX-140) carry the exact numbers, names and layouts. Where a plan and a decided sheet differ, the sheet wins.

## 1. The state you inherit
- **The owner's live show build is frozen.** `build/show-873a4e4` is served by `node scripts/launch.mjs --build=player --web-root=build/show-873a4e4` (repo
  root). It is a clean export of master `873a4e4f71`. It passed `deploy-web.mjs` verify: every runtime asset reachable,
  production headers with `crossOriginIsolated`, and the player smoke Swarm → Again → Adventure New Game.
  - **Never modify, delete or rebuild `build/show-873a4e4`, `build/web`, or that `.bat`.**
  - Build your own snapshots under new names.
- **The agent fleet is stopped.** Stop files are in `.devshots/fleet/queues/*.stop` and `ds-pool.max` is 0. You run
  your own subagents, so you do not need the fleet. Leave its stop files alone.
- **The web release is NOT published.** Vercel refused the upload ("Not authorized": the CLI login expired).
  - Never log in, never handle tokens, never type the linked Vercel project's name into any file.
  - When the owner says the CLI is logged in AND tells you to publish:
    1. `node scripts/deploy-web.mjs --preview --skip-build --yes`;
    2. then `node scripts/deploy-web.mjs --prod --yes`.

    `build/web` is the clean 873a4e4 build.
- **Master is pushed and green on the lock-free gate.** `npm run check:sim` sha256 is
  `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`; `check:src-syntax` and `check:src-imports` are
  clean. There are 3,757 modules.
- **The probe and playable checks cannot test a lean show bundle.** `probe-owner-baseline.mjs --web-root` and
  `check-game-playable.mjs --web-root` need dev hooks (`window.SF`) that the show bundle strips, so they report
  `{sf:false}` on ANY frozen bundle. Verify a bundle with `deploy-web.mjs`'s `verify()` (it runs
  `scripts/probe-player-build.mjs`). Verify behaviour with probe captures of the live tree at the same commit.
- **Captures die on a loaded machine.** With 10+ agents running, a cold boot took 4-13 minutes and the lock's memory
  guard killed captures. Run at most 2-3 boot-heavy subagents at a time, and keep the rest of your work lock-free.

## 2. Your first job: triage the orphaned edits (about 30 min, before any plan)
When the fleet was stopped, these files held uncommitted edits from interrupted lanes:
- **Scripts:** `scripts/cook-collapse-materials.mjs`, `scripts/probe-first-haul.mjs`, and the untracked
  `scripts/economy-hour-table.mjs`.
- **Game code:** `src/balance/prospectorPublicRoute.js`, `src/render/compilePresentSlice.js`, `src/render/renderer.js`,
  `src/render/rockTriplanar.js`, `src/render/shipMicroMotion.js`.
- **Tests and bots:** `test/rock-triplanar-reliability.test.mjs`, `src/testing/bots/pilotBot.js`,
  `test/gate-bot-maw.test.mjs`.
- **Styles:** `styles/deckplate.generated.css`.

For each file:
1. **Find its owner.** Read `git diff -- <file>`; lanes tag their hunks with comments such as `ICE-ROCKS-1:` or
   `CX-006`. Then read that lane's receipt in `.devshots/director/marathon/` or `.devshots/codex/`.
2. **If the hunks are coherent and their focused tests pass** (and `npm run check:sim` is unchanged), commit them by
   exact paths, with the message `CX-000 triage: <lane> — <what>`.
3. **Otherwise,** save them to `.devshots/codex/orphans/<file>.patch` and restore that one file
   (`git checkout -- <file>`, one path at a time, never tree-wide).

Write the outcome per file in `.devshots/codex/CX-000.RECEIPT.md`.

## 3. What was started on 2026-12-01 (continue it; do not restart it)
| Plan | Progress | Where |
|---|---|---|
| CX-007 player bots | headless bot lab; `scripts/bot-run.mjs --mode=swarm` works (round 1 seed 73311 in about 14 s wall); the Adventure route is partial | `.devshots/codex/CX-007.RECEIPT.md`, `src/testing/bots/**` |
| CX-006 show-route gate | 18 commits; the bot plays to the round-5 boss ("feed the Maw") | `git log --grep CX-006`, `.devshots/codex/CX-006.RECEIPT.md` |
| CX-090 ten-minute card | 18 commits; the opening swing, throw and berth steps | `git log --grep CX-090` |
| CX-080 convergence loop | 7 commits; gate-result sharing; unbuilt metrics named | `git log --grep CX-080` |
| CX-061 radio rules | 10 commits; one rule set, tagged by mode, never twice | `git log --grep CX-061` |
| CX-083 zero reds | 12 commits; the red ledger is current | `git log --grep CX-083`, `design/overhaul/15_RED_TESTS.txt` |
| CX-052 powers | the look landed (PRO-POWERS-LOOK-1: Pull lens, Plow edge, the light-pool critical tier, prewarm); physics `powersPhysicsV2` exists but is OFF (POWERS-PHYSICS-1, 3 commits, interrupted) | receipts in `.devshots/director/marathon/` |
| CX-004 no vanish | VANISH-1 landed (`7f84904d45`, `e5f8964bc7`); not yet proven on frames | the `--presented-hold=report` probe mode |
| CX-030 first hour | the dock works (ADV-BERTH-1); beat 11 rocks are throwable, with a warning and a 3-4 Wasp pack (BEAT-11-LOOK-1, `d7a2e1a133`); the ice rocks show real stone (ICE-ROCKS-1, `a63c354de3`). Check the "immediate re-dock after undock" that one reviewer reported (unverified). | receipts |
| CX-055 one finish | HUD steps 1-4 landed (`99abb16b14`…`0da950d145`: oblique speed figure, crafted dial, notched bars with a ghost, power sockets, finish tokens `--dp-fin-*`). Steps 5-6 and every other screen are not done. | `.devshots/director/marathon/HUD-POLISH-1.RECEIPT.md` |
| CX-070 web | WEB-FIRST-RUN-1 was interrupted with nothing committed: start from the plan | — |
| CX-072 controllers | CONTROLLER-1 was interrupted with nothing committed. One controller commit exists (`ce94c34ab1`, the pad-only Swarm launch). | — |
| CX-071 phones | MOBILE-1 landed the portrait card (`897e71b155`). Open: radar caption legibility, Run Over buttons on a phone, real-handset 30 fps. | `.devshots/director/marathon/MOBILE-1.RECEIPT.md` |
| CX-002 load | LOAD-3 timed out. Its receipt names the two causes (a single-task burst that builds the first stock body; a guard that keeps the title's warm from starting on the main menu), and the patch it set aside to re-apply on a quiet machine. | `.devshots/director/marathon/LOAD-3.RECEIPT.md` |
| CX-003 sim hot path | PR #1139 is a draft that conflicts with master: finish it on its branch | the PR |

## 3b. Priorities
If you can finish only part of the library, follow `PRIORITIES.md` top-down.

## 4. Day one, in parallel (subagents), after the triage. Also start CX-109 (review and integrate every PR) on day one
**Wave 1 (tools):**
- finish CX-007 (the Adventure route);
- finish CX-006 (all six steps);
- finish CX-080 (the scoreboard plus the frame rubric);
- finish CX-083 (zero reds).

**Then, in parallel, the show-route quality plans** (they touch different files):
- CX-055 (one finish: HUD steps 5-6, then the screens in show order);
- CX-002 (load: re-apply LOAD-3's patch first and measure);
- CX-052 (powers: decide `powersPhysicsV2` with the bots);
- CX-030 (the first hour, with the route bot);
- CX-053 (no placeholders: census first).

**Each night,** run CX-080's scoreboard and write `.devshots/converge/DAILY.md`. The owner reads it.

**Use the fleet from day one** (`FLEET-FOR-CODEX.md`). Run DeepSeek lanes on the lock-free parts of Wave 1-2 (test repair, tooling, data entry from the decided sheets), with Devin on long tool work and Neon or ZCode on look reviews when signed in, while you do the hardest plans yourself. Every lane gets an exact packet, and you review every result (receipt, diff, gate, frames).

**Polish first** (`POLISH-PROGRAM.md`): after the tools, run its twelve workflows before any new-feature plan. The owner wants the same game made professional (frame pacing, no hitches or pops, image quality, game feel, audio, UI, stability) more than he wants additions.

## 5. The rules that protect the owner
- Never touch the frozen show build or its launcher.
- Never publish to Vercel production without the owner's instruction that day.
- Never write the word "demo".
- Plain-words copy only, from the plans' tables. Anything else is `COPY-PENDING`.
- One game boot at a time, through `scripts/fleet/game-lock.mjs`.

## 6. The week, until the lead's reset (Saturday 2026-12-05 23:00 ET)
| Day | Focus (PRIORITIES rows) | End-of-day proof |
|---|---|---|
| Wed 12-02 | triage (CX-000), PR integration (CX-109), the tools: bots, gate, scoreboard, zero reds (row 1), release discipline (row 2) | `npm run gate:show` green; the first `.devshots/converge/DAILY.md` |
| Thu 12-03 | engine: the sim under 8 ms (CX-003), nothing pops or vanishes (CX-004), 60 fps and the load (CX-001/002), flight and collisions (row 6) | the scoreboard's frame and sim numbers before and after |
| Fri 12-04 | the Swarm hook: the first five minutes, rounds 1-10, Iron Maw and Corsair Wing, powers, the Line, impact, effects, arenas (rows 7-12) | the 24 moments' frames reviewed; CX-106's beat sheet green |
| Sat 12-05 | interface finish, the Adventure first hour, sound, web/phone/pad (rows 13-17) | a release candidate (CX-104) with verify plus the player smoke passed, NOT published; `FOR_THE_OWNER.md` summarising the week in plain words |

Then keep going down PRIORITIES. Every day ends with a pushed master, a green gate, and DAILY.md.
