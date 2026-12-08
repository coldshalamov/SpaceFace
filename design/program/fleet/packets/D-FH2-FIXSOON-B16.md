# D-FH2-FIXSOON-B16 — BATCH: the Swarm door reads the screen's real mode, the Cloak slice shows only when a cloak is fitted, and damage numbers on one hull fold into one climbing total

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- At most 3 jobs. Commit each job the moment its checks pass. At minute 40, start nothing new.
- Do not push. No game boots.

Checklist rows (Opus verdicts in the workflow journals under `subagents/workflows/`):
- gate 26g (wf_7c1c4a4a-b41): f44b6cb6124 fix-soon and nit, f0ebf62cdcf fix-soon, 5de723f2fbf fix-soons;
- gate 26c (wf_074fb7e1-eff): a2d642e6cc1 fix-soon 2.

**Changes:** three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** every job in this batch LANDED (or REVERTED with the refuter's reason), its named test red at HEAD goes green, and the sim hash does not move.

**Done when:**
- every job is LANDED, or REVERTED with the refuter's reason;
- each job's named tests pass at HEAD plus the batch, through own-tree;
- `npm run -s check:sim:quick`, run through `node scripts/fleet/game-lock.mjs run --`, stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb. None of these jobs touches the simulation.

**Budget:** 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix16-door-guard-screen-mode: the title's Swarm door reads the mode the screen manager shows (riskiest, do first)

**Files:**
- `src/ui/screens/mainMenu.js`
- `src/ui/screenManager.js`
- `test/swarm-door-launch.test.mjs`

**The problem.** `_playSwarm` (mainMenu.js ~1074) guards with `document.body.dataset.gameMode || ctx.state.mode`. But `uiRoot.frame` (uiRoot.js ~2156) rewrites `body.dataset.gameMode` from the raw, lagged `ctx.state.mode` on every render frame. So after Main Menu from pause or Run Over, a quick press is still ignored until the worker answers.

**The fix:**
1. Add `mode: () => effectiveMode()` to the object `createScreenManager` returns (screenManager.js ~858).
2. In `_playSwarm`, read it first:
   `const shownMode = (ctx && ctx.screenManager && typeof ctx.screenManager.mode === 'function' && ctx.screenManager.mode()) || (ctx && ctx.state && ctx.state.mode) || '';`
   Then block only when `shownMode && shownMode !== 'menu'`.
   Confirm how the title reaches the screen manager (ctx.screenManager or `getManager(ctx)`, exported at ~855) and use that.
3. **Start-failure release.** The `game:startFailed` release only runs on the card route, and is removed in `finally` before any async failure arrives.
   - Subscribe before the route split, on both the 'launch' and 'card' routes, for as long as the door is latched.
   - Unsubscribe when the door unlocks: inside the 10 s timer, or when the failure fires.
4. Replace the stray 0x08 byte in the comment at mainMenu.js ~159 with the letter `b` (`button:disabled`). Do it with a byte-safe edit, and check `git show HEAD | grep -c $'\x08'` is 0 after your commit.

**Tests.** Add cases:
- shown 'menu' from the manager over a lagged state.mode 'paused' launches;
- a manager mode 'flight' blocks;
- `game:startFailed` emitted after a launch frees `_swarmDoorBusy` on both routes.

**Checks:** `test/swarm-door-launch.test.mjs`, `test/title-doors-route.test.mjs` and `test/swarm-front-launch-focus.test.mjs` through own-tree.

## Job 2 — fix16-cloak-slice-needs-cloak: the Cloak wheel slice shows only for a pilot who can cloak

**Files:**
- `src/ui/contextWheel.js`
- one wheel test that pins slices, found with `git grep -l contextWheel -- test` (at most 2)

**The problem.** A first-hour pilot has no cloak module and no ghost_cloak skill. The Cloak slice on the Q / D-pad-down wheel then does nothing and shows no message: `cloak.update` returns early with no module (`src/systems/cloak.js` ~168-172).

**The fix:**
- Add `needsCloak: true` to the cloak slice.
- In `sliceAllowed`, return false when the pilot cannot cloak.
- Before writing it, confirm what the main-thread state carries under the default worker sim. Find which field says a cloak is fitted (for example `state.massline2.cloak.available`, or the player ship's fitted modules) and make sure it is mirrored to the main thread.
- If nothing is mirrored, read the same source the power bar uses to decide whether to show a cloak.

**Must keep:**
- `test/fb-pad-covers-the-hand.test.mjs` and `test/g18-02-one-set-of-keys.test.mjs` stay green. They need the verb reachable on the pad when a cloak IS fitted, so give their fixture a fitted cloak if needed.
- The Help pad row stays true.

**Checks:** those two tests plus the wheel test, through own-tree.

## Job 3 — fix16-damage-number-fold: steady fire on one hull shows one climbing number, not a stack of four

**Files:**
- `src/ui/floatingText.js`
- `test/weak-point-critical-feedback.test.mjs`
- one floatingText test, found with `git grep -l floatingText -- test` (at most 2)

**The problem.** Numbers on the same hull fold into one label only inside a 0.14 s window (`floatingText.js` ~848), but each label lives 0.72 s. Sustained fire therefore stacks up to 4 numbers about 6 px apart.

**The fix:**
- Fold a hit into the live number on the same hull and damage class for most of its life: `n.age > 0.45` instead of `> 0.14`.
- The folded label restarts its pop, so one hull shows one climbing total.
- Keep the shared ledger cap (FT_MAX_LIVE=4) and reduced-motion lifetimes.

**The stale test.** `test/weak-point-critical-feedback.test.mjs` ~182 expects the exact spring scale. `update()` writes a quantized scale (`Math.round(sc*200)/200`), so quantize the expected value the same way.

**Checks:** these tests through own-tree.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Preserve each file's line endings. Check `git diff --numstat` before every commit: hundreds of lines means a CRLF flip; convert it back.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal neon-industrial look stays.
- The house pattern style is neon clockwork: never fantasy, never steam.

## Do not touch
`src/ui/swarmTeaching.js`, `src/ui/screens/crucible.js`, `src/ui/loadingPresenter.js`, `src/systems/` (read only), and anything outside each job's files.
