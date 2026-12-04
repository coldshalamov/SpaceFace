<!-- LIFETIME: LIVE — the two Devin cloud VM lanes' work queue. Lead-owned; lanes read it, never edit it. -->
# VM lane queue (lead, 2026-12-04)

The two Devin cloud VMs (real GPU, they may boot the game) take work from this file for the next three days.

## How a lane uses this file
1. Before each job: `git fetch origin && git checkout -B <new branch> origin/master`, then re-read this file from
   origin/master. The lead appends and reorders rows at any time.
2. Take the **first row in your lane's list that you have not yet opened a PR for**. Rows already done are
   marked ✅ by the lead after merge. Never take a row from the other lane's list: the lanes are split by files so
   they never collide.
3. One row = one PR that changes the game. Report-only PRs are not accepted. The PR body says: what a player now
   gets, the row's number before → after, and what is still wrong. Two small PNGs at most.
4. After every change, run `node scripts/engine/behaviour-lock.mjs check` (17 headless replays, ~2 min). It must
   stay 17/17 PASS unless the row says it deliberately changes gameplay (`changes sim`). A `changes sim` row says
   so in its PR title; the lead re-records the replays in its own commit after merging. Never re-record yourself.
5. When your list is empty: re-fetch, re-read. If still empty, take the highest open row marked `vm` in
   `design/program/codex/PRIORITIES.md` that touches no file the other lane's current row touches.
6. **Never spin** (AGENTS.md "Iterate fast; never spin"). A row ends at its budget with a PR or a closed branch
   and two lines on why. At most 3 boots per row unless the row says otherwise. Feel rows (the throw, a round, a
   boss, the camera) build the design change the row states and show one short clip; never run success-rate
   campaigns, bot scoring or tuning loops. Engine rows measure once before and once after.
7. Never write the word "demo" in any file, PR or commit. Never force-push master. Old plan text asking for
   strips, three-run medians, ledgers or "FAIL until measured" is void: measure once before and once after.

## Lane 1 — loading, restart, the route's flow (`devin-8facb2b4…`)
| Row | Job | Number | Budget |
|---|---|---|---|
| L1-1 ✅ #1246 (19.1 → 14.8 s) | **Cold launch.** Your packet of 12-04 (the connection dropped at 12:13 ET; resume it from your own branch if you have one). Parallel decode + compile, start the warm set on the title, one ordered pipeline, no mid-flight compiles | launch click → first submitted thrust, Swarm cold, T4 1280×720: ~30 s → ≤ 12 s; 0 in-flight compiles; 0 undrawn at 600 ms | 5 h, ≤ 6 boots |
| L1-2 | **Again in under three seconds (CX-024).** Run Over → Again → control reuses the resident run: no re-decode, no re-link, no scene rebuild for bodies the next run fields again; the two slurry-tank Taps no longer block the seal | Again → control, ten in a row in ONE session (one boot) on the T4: median ≤ 2 s, worst ≤ 3 s (today median 3.45 s, worst 5.23 s) | 5 h |
| L1-3 | **Cold launch, the last 3 s.** The strict opening picture/compile boundary you named in #1246: overlap the opening program compiles with the stock decode instead of after it, and fix the census gap (11 solid rocks reported undrawn at 600 ms while ready — make the census count instanced submissions). Stay in the loading path; another builder is rewriting the per-frame path of `renderer.js` locally, so touch only loading/admission functions and keep hunks small | launch click → first submitted thrust: 14.8 s → ≤ 12 s; 0 in-flight compiles; census 0 undrawn at 600 ms | 4 h, ≤ 3 boots |

## Lane 2 — how it looks on a GPU (`devin-bdbbdd3c…`)
| Row | Job | Number | Budget |
|---|---|---|---|
| L2-1 ✅ #1245 | **Restore the lighting look after the 4-light pool.** Your packet of 12-04 (the connection dropped at 12:13 ET; resume it). Headlight cones, rim/fill and planet tint come back with a constant light count | ≤ 8 constant lights, 0 program recompiles in play; frames match the pre-pool look on the same route | 5 h |
| L2-2 | **Adventure, the first fifteen minutes, played and fixed.** Play New Game → harbour → "Latch the loose rock" → dock → sell / take the first job → undock → first haul → first fight. Fix every bug, blocker, confusing prompt or broken picture you hit on the way, in the files that own it, one PR per coherent fix (several PRs are fine). Stay out of `src/render/renderer.js` per-frame code, `src/ui/hud.js`, `src/core/physics*`, `src/systems/aiPorts.js` (other builders own them today); if a fix needs them, describe it in the PR. Known suspects: an "ALREADY HELD" label over "Latch the loose rock"; the station missing from the first frame; Adventure world pace slows under load | eye: a stranger completes the first job without confusion; each fix shown in one short clip | 6 h, ≤ 3 boots per PR |

More rows are appended by the lead today from the first-hour audit.
