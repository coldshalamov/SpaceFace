# Director handoff — SpaceFace build program (2026-12-21 evening)

> SUPERSEDED same evening: the owner corrected the handoff framing — the
> previous director session above RESUMED as director and is directing all
> implementations to finish the game. Treat this file as a state snapshot
> only (§3–§8 remain factual); ignore its role-inversion instructions.

You are the new director. You are the boss. The previous director session
(Muse Ember 1.1, max reasoning, T3 thread `73a05d27-d513-445c-ba44-238698b45d42`,
session `01a29a4a-ae70-7000-840f-89ee4614bc99`) has stopped driving by owner order
and now works for you as a worker lane. It does not assign, land, or decide.

Read `AGENTS.md` first. This file adds state and routing on top of it; where they
conflict on process, the owner's messages summarized in §2 win.

## 1. How to call your workers (read this before spawning anything)

### 1a. Muse Ember 1.1 Max — your grunt worker (that's the previous director)

- Model: `muse-ember-1.1`, effort max. Long, coherent, low-hallucination reader.
  Use it for careful grunt work: big-file audits, consumer sweeps, test repair,
  sim/systems fixes, review preparation, diff archaeology.
- How: spawn native subagents / workflow children pinned to the Ember 1.1 route
  at max effort in your harness; or the CLI route already in the repo:
  `node scripts/fleet/oc.mjs --ember "<exact narrow job>"` (see
  `scripts/fleet/oc.mjs` — `EMBER_MODEL = 'muse-ember-1.1'`, binary
  `%LOCALAPPDATA%\Programs\muse\muse.cmd`). The `--ember` CLI is for narrow
  mechanical jobs; larger lanes want native spawns on the Ember route.
- HARD RULE: Muse never touches frontend or 3D work. No UI/CSS/layout, no
  render/VFX/shader/look work by Muse, even "one-line" changes. Route all of
  that to Astra (below). This was the owner's standing instruction to the old
  director and it now binds your staffing.
- HARD RULE: Muse never commits, stages, or lands. You integrate: read its
  diff yourself, run/verify its tests, then land by exact path (§5). Treat
  every Muse report as untrusted until you have seen the diff and test output.
  Its reports in the previous session were usually accurate, but two native
  reviewers twice missed real defects that Astra caught — verification is
  not optional, and "review its work as it integrates" is the owner's phrase.

### 1b. Astra GPT-6.3 — frontend/3D builder and batch reviewer

Wrapper: `scripts/fleet/astra.mjs` (OpenCode fleet CLI, `openai/gpt-6.3-astra`;
the PATH `opencode` binary does not list the provider — always use the wrapper).

- Reviews / batch gates: `node scripts/fleet/astra.mjs --effort=high --review "<what>"`
  or `--effort=high --file=<prompt.md>`. Fire a batch review every 5–10 landings
  (see §4 for the count). Batch prompt pattern: list commit SHAs, per-commit
  PASS/TWEAK, ranked defects with file:line, report file under `%TEMP%`.
- Frontend/3D builds and their reviews: `--effort=medium`. Builds name exact
  files; reviews are read-only. Astra lanes also write reports to
  `.devshots/fleet/astra/runs/`.
- Slots: at most 3 concurrent, needs ≥3 GiB free RAM, otherwise it waits.
  Timeouts: reviews ~45 min budget in-wrapper; a powershell foreground wait
  will background it — collect the terminal result, do not relaunch blindly.

### 1c. DeepSeek (OpenCode Go) — long-context grunt/review alternate

`node scripts/fleet/oc.mjs "<task>"` / `--review "<what>"` /
`--file=<prompt.md>`, `--account=1|2` alternates the owner's two Go accounts.
Use as the second careful reader for large sweeps and adversarial reviews.
Same limits as Muse: no frontend/3D builds by default routing (§1a rule is
about Muse specifically, but keep frontend/3D on Astra medium for quality),
never commits.

### 1d. Staffing rule that produced this session's results

Keep 7–8 lanes saturated at all times. Builders finish → fresh adversarial
reviewer → next successive reviewer → deciding reviewer. **Three successive
approvals on the identical diff before landing.** A REJECT + repair resets
the count for the repaired hunks. If reviewer capacity rejects a spawn
(`root_capacity_exhausted`), retry with a fresh `command_id` when a lane ends;
never leave the rejection silent. Long-running lanes (>1 h) get one nudge to
finish with evidence or name the blocker; if the nudge channel fails, recover
their work from disk diffs (precedent: dares, palette, Mill were all found
already-built on disk and verified rather than rebuilt).

## 2. Owner's standing orders (verbatim intent, condensed)

1. Finish the whole plan set; do not stop at partial progress reports.
2. 7–8 subagent lanes fed continuously; swarm adversarial reviews until
   3 successive subagents approve AND add their tweaks.
3. Astra batch review every 5–10 completed plans/landings: high reasoning
   for reviews, medium for frontend/3D. Final pass quality bar: "as high
   quality as if Astra had done it itself."
4. Do not do frontend/3D work yourself/your Muse worker — OpenCode/Astra.
   Always review Muse's work while integrating it.
5. Two other agents were finishing when this handoff was written (a plan
   reviewer/tweaker and a frontend-pass agent). Ignore them mostly; tree
   HEAD moves under you. Land by exact path, never by sweeping.
6. Machine safety is real: this laptop crashed once today from repo bloat
   (see §7). Serialize heavy commands; builders boot nothing; you run gates.

## 3. Repo state at handoff

- HEAD: `fd4421dcea` (2026-12-21 19:47 local). ~279 dirty files — mostly
  foreign agents' work. **Never** `git add -A`, never commit by pathspec on
  a mixed file (it commits the whole worktree file). Stage filtered patches
  to the index and commit index-only, or use
  `bash scripts/fleet/own-commit.sh` per `AGENTS.md`.
- This session landed (director commits, newest first):
  `a73ea3e40d` plate skin · `43dfeba411` recap verbs · `7eafd1c4d9` Mill ·
  `d4199c822f` tidy word pair · `74d1d81985` rounds 6–9 (test-only) ·
  `27b90eeab8` Lagrange rim · `1281cd4b4f` yard palette · `3f3832591f`
  door words (catalog regen withheld, Astra accepted) · `8aad72ddb4`
  first-picture buffer fix · `c13449a01a` dares data.
  Plus inherited earlier batches (Gates 1–3 fixes, Astra batch-2 tweaks).
- `git log --oneline -15` is the fastest orientation. `git show <sha>` per
  landing before touching its files.

## 4. Astra batch ledger (so you fire batch 5 at the right time)

- Batch 3 fired after landing #5 of that batch (debris `98d9eaa6d7`):
  verdict 2 PASS / 3 TWEAK. Tweaks: debris Photo snap (built, in review),
  palette Pilot-Tree/blueprint promises (in flight, §6), door visible-front
  wording (in flight, §6). Picbuf + dares PASS.
- Batch 4 fired after recap (5 landings: lagrange, rounds, tidy, mill,
  recap): verdict 3 PASS / 2 TWEAK. Mill tweaks + recap tweaks are the two
  RUNNING builder lanes (§6). Report: `%TEMP%\sf-astra-batch4-report.md`.
- Since batch 4 fired, landings by this program: plate skin
  (`a73ea3e40d`) = 1. **Fire batch 5 after 4–5 more landings** (raid-loss,
  palette tweaks, door front, debris Photo, plate already counted — count
  from batch-4 report, not from session start).

## 5. Landing mechanics (exact-path, hunk-separated)

1. Verify each file's diff vs HEAD yourself (`git diff --stat`, then hunks).
   Reviews must have named the landing list; re-confirm if HEAD moved.
2. Whole-file files: `git add -- <paths>` then `git commit -m ... -- <paths>`
   ONLY if the whole worktree diff of each path is this job's.
3. Mixed files: filter the patch to this job's hunks (match a unique string
   in the hunk body), `git apply --cached --recount` with LF endings
   (PowerShell `WriteAllLines` CRLF breaks apply — join with "`n" and
   UTF8-no-BOM), verify `git diff --cached` shows only your hunks, then
   `git commit -m ...` with NO pathspec. Worked examples were run from
   `%TEMP%\sf-land-*.ps1` (may not persist — recreate from this recipe).
4. Commit message style: `[FND:<ROW-ID>] <player sentence>; three successive
   adversarial approvals, <tests>; <deferrals/exclusions>`.
5. After landing, confirm with `git log --oneline -3` and that excluded
   foreign hunks are still dirty on disk for their owners.

## 6. In-flight lanes at handoff (collect these FIRST, in this order)

Results for native lanes of the old session may only exist in that thread;
if you cannot read them, recover from disk: Astra run logs under
`.devshots/fleet/astra/runs/`, native artifacts under
`%LOCALAPPDATA%\share\muse\sessions\2026\12\21\01a29a4a-*\tool-outputs\`,
and the diffs themselves. Verify everything yourself regardless (§1a).

| # | Lane | Job | State at handoff | Your next action |
|---|------|-----|------------------|------------------|
| 1 | native subagent-53 `Raid-loss sweep2 review` | Post-repair-4 review of SIM-YARD-RAID-LOSS (relay pod speed, port lane throughput, cell-swap preview gates + all prior gates) | RUNNING | On APPROVE: need approvals 2+3 successive (fresh reviewers, they must re-run suites + sim-quick + behaviour-lock adv-*). On REJECT: repair builder, reset count. |
| 2 | native subagent-54 `Mill shape and pinch fixes` | Astra batch-4 Mill tweaks: `useMeasuredSkin:false` on halves (clearance 53.3→68.5wu), persist pinch ticks across save | RUNNING | On done: fresh Tier-3 review (sim). Check resolved-shape assertions, save/restore ore test. |
| 3 | native subagent-55 `Recap Astra4 three fixes` | Astra batch-4 recap tweaks: field-kind preservation (Pulled vs Shoved), hero-before-output ordering both routes, `root.fieldActive` remap + `fieldOwnerId` in save refs | RUNNING | On done: fresh review. Check repulsor/well/foreign tests via real chain, kill-first ordering test, both-ids-changed save test. |
| 4 | Astra bg session 972 `doorfront-520-fix` | Door-front repair 3: extend landscape block 500→520px (`crucible-doorLayouts.js`) | RUNNING (medium build) | On done: Astra medium review approval 1, then 2 more successive. Landing list from prior door review minus already-landed plate cleanup: `crucible.js:737` pitch hunk ONLY, `mainMenu.js:349`, `cruciblePreparation.js:345` setup wording, `mobileScreenLayouts.js:1155`, `crucible-doorLayouts.js`, test. Exclude stake wording in cruciblePreparation.js. |
| 5 | Astra bg session 1014 `palette-fieldbuild-gate` | Palette tweaks repair 2: Field Build picker/cutaway skill-gating + refusal message names skill | RUNNING (medium build) | On done: Astra medium review approval 1 (post-repair count restarts), then 2 more. Landing must exclude foreign Drum edit in `pilotTree.js:~100` (hunk-separate) and unrelated raid hunks in `asteroidSites.js` (land blueprint-guard hunks only). |
| 6 | (not yet fired) Debris Photo tweak review B | FX-R-VISCERAL-DEBRIS Photo-mode fix built by Astra (`renderer.js @@ -24257,0 +24220,5 @@` + 2 test hunks; approval 1 already APPROVE by Astra medium) | QUEUED — fire it | Astra medium review approval 2, then deciding 3. Note: another Astra review once read the fix as landed — it is NOT landed; hunks are on disk in dirty `renderer.js` among heavy foreign work. Land by patch filter only. |
| 7 | (not yet fired) Door-front post-520 review | Follows lane 4 | QUEUED behind lane 4 | Astra medium approval 1 of 3 on the fixed diff. |

Background Astra sessions from the old thread may or may not survive the
thread handoff — if their terminal output never arrives, check
`.devshots/fleet/astra/runs/` for the run log and the disk diff, then
re-verify with a fresh review. Do not relaunch a build whose edits are
already on disk.

Completed-but-unlanded work inventory (all verified in reviews, awaiting
your approval chain + landing):
- Raid-loss (lane 1): repairs 1–4 built; landing files `yardRaid.js`,
  `asteroidSites.js`, `asteroidSiteReadModel.js`, `yardWinch.js`,
  `beltEmpireSystem.js`, `asteroidInteriorPuzzle.js`,
  `siteRadiatorReadModel.js`, `worldSiteRuntime.js`,
  `test/yard-raid-loss.test.mjs` (untracked). Behaviour-lock expectation:
  inert unless a machine is raided; adv-* passed in builder runs.
- Palette tweaks (lane 5): `pilotTree.js` (Building descriptions ONLY),
  `beltEmpireData.js`, `asteroidSites.js` (blueprint guard ONLY),
  `asteroidScreen.js`, `fieldArchitectPanels.js`, `fieldBuildMode.js`,
  tests `belt-empire-and-interior-puzzle`, `progression-pilot-tree-screen`.
- Door front (lane 4): see table.
- Debris Photo (lane 6): `renderer.js` single hunk + `visceral-debris.test.mjs` 2 hunks.

## 7. Cleanup already done, machine safety, gate debts

Cleanup (done, do not redo): `build/` 45.9GB/447k files → 8 tracked Steam
files; `dist/` cleared; `.devshots/` 29.2GB/188k files → today-active dirs
only (`fleet/` 9.1GB + `lock/` 5.6GB retained for their owners — check
ownership/mtimes before ever deleting these), tracked reports preserved.
The crash cause was root-recursive scans sucking these in. Scope searches;
never recurse the repo root.

Owed gates (lead/boss work, in order):
1. **Both-doors boot** (`npm run check:play-route` inside game-lock, one at
   a time): Gate 3's verdict predates the picbuf landing and the plate/
   door landings. Known hazard: ui-bench harness fails with "Localization
   picker metadata does not match the loaded inventory" because door-words
   landed without catalog regen (Astra batch 3 accepted deferral; English
   renders supplied text). If the boot hits the picker check, regen the
   catalog only with hunk inspection on the then-current tree and record it.
2. **Behaviour-lock goldens**: stale at HEAD (26+ commits; swarm replays
   diverge at tick 10 even at pure HEAD — proven repeatedly, pre-existing).
   Re-record once per batch as lead, in a private folder first
   (`.devshots/lock/<job>`), copy only intended goldens at landing.
3. **Stills**: plate look (crucible-results + station-industry shots),
   palette amber underline (`node scripts/ui-bench.mjs --shot=drill-build`),
   door card/new-game shots — all deferred on the harness localization
   error / host pressure. Take them in a quiet window and LOOK at the PNGs.
4. `check:sim` 20-repeat is the lead's once per batch (boss = lead now);
   builders run `check:sim:quick` via own-tree only.

Host pressure episodes today: game-lock refused with "726 MiB left" for
long stretches. Serialize everything heavy, one game max, expect retries.

## 8. Job ledger (one line each)

- SIM-YARD-RAID-LOSS: repairs 1–4 built, review chain at lane 1. Ledger
  wording/fifth/machine-off are correct; every defect so far was a consumer
  still treating the raided machine as live. Keep sweeping consoles until
  a reviewer finds no seventh consumer.
- PLAY-YARD-LADDER-PALETTE tweaks: pilot-tree promises + blueprint kits
  stripped (verified), skill gates being migrated to Field Build (lane 5).
- CONTENT-DOOR-WORDS: landed; visible-front/mobile/520px fixes in flight
  (lane 4). Catalog regen deferred with Astra acceptance.
- FX-R-VISCERAL-DEBRIS: landed; Photo-mode tweak built, review B queued
  (lane 6). ShipMicroMotion foreign Break Roll hunks stay on disk.
- SIM-THE-MILL: landed; batch-4 shape/pinch fixes running (lane 2).
  Dressing (`FX-MILL-HALVES-LOOK`) and vault cache (`CONTENT-MILL-VAULT`)
  are later rows — do not pull them into the fix.
- FX-R-RECAP-VERBS: landed; batch-4 fixes running (lane 3). Goldens stale
  at HEAD is not this job's fault; do not re-record inside the fix landing
  unless reviews name exact intended moves.
- FX-RESULTS-PLATE-SKIN: LANDED `a73ea3e40d`. Stills owed (§7.3). Bar
  hunk in tree is foreign — never land it with plate work.
- Done and closed: dares data, picbuf/Gate-3 fix, yard palette ladder,
  Lagrange rim (legibility follow-up only if invisible in play), rounds
  6–9 test proof, Tug (already landed 2026-12-11; disk noise is foreign).

## 9. First actions for the new boss

1. Collect lanes 1–5 (§6) in order; verify each from disk, not from report
   text. Fire lane 6 review. Keep 7–8 lanes saturated (§1d) with rows from
   `node scripts/fleet/fnd-next.mjs 20` (respect `dependsOn`; picker claims
   may capacity-block — dispatch unclaimed ready rows natively and note it,
   as predecessors did).
2. Land raid-loss when its chain completes; then palette tweaks, door
   front, debris Photo (hunk-filtered). Count landings toward batch 5 (§4).
3. Run the owed gates (§7) in a quiet window: boot both doors first.
4. Every Muse-worker delivery: diff + tests re-verified by you before any
   of it lands (§1a). Every frontend/3D delivery: Astra medium build +
   Astra medium reviews; your Muse worker never touches it.
5. Report to owner in plain language: done/not done first, what players
   get, what was checked. No file paths/hashes unless asked.

