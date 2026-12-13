# CX-109: Review and integrate every open PR and post-merge branch, measured, the owner's way

Chunk: M · Wave 1 (alongside the triage in CX-000) · Owners: GitHub PRs on `coldshalamov/SpaceFace`
(`gh pr list --state open`), the `pro/*` branches, and master

## The owner's policy (2026-12-01, row 47 of the retired directions ledger, verbatim intent)
"PRs from cloud agents are only a transfer mechanism; nobody reviews them but the lead." Review, optimise, merge into
master promptly, keep master in sync and pushed, and keep every PR maintained to a high bar. On 2026-12-01: "all PRs will
probably have to be reviewed and integrated." While the lead is away, **you are the reviewer.**

## The queue on 2026-12-01 evening (refresh it with `gh pr list --state open` and `git branch -r`)
| Item | State | What to integrate |
|---|---|---|
| **#1139 `pro/sim-hotpath`** (ready, 15 commits, `e0658c0b`) | exact (check:sim unchanged, Swarm fingerprints identical) but not faster (CX-003's table) | 1) the measurement tooling (bench, profile and report scripts, work counters, docs tables, keeping JSON over 1 MB untracked); 2) each runtime commit only if your interleaved A/B shows it neutral or better beyond the IQR on Swarm r20, busy Adventure and 47a. Commits that slow 47a or Adventure without a gain elsewhere: leave them, and say why in the PR |
| **`pro/powers-force` after `fb942e60da`** (Pro kept pushing after #1138 merged) | a bounded light pool (16-slot cap) and possibly lab warm-up and lens fixes | CX-052's reconciliation: measure against master's critical tier (`7eb6ccbf12`), keep one, and cherry-pick the other fixes, each measured |
| **#1137 / `pro/sim-dormancy`** (closed; branch kept for its counters) | dormancy counters and a draft | integrate the counters if CX-003's profiling uses them; dormancy itself only through CX-003's targets |
| any other open PR | — | the same procedure |

## Procedure (per PR or branch)
1. **Fetch with an explicit refspec:** `git fetch origin +refs/heads/<b>:refs/remotes/origin/<b>`.
2. **Preview the merge** with `git merge-tree --write-tree master origin/<b>` (conflicts?), and run `git status` for
   your own working-tree overlap first.
3. **Review the diff for:**
   - claims against code;
   - the one-owner and one-system rules;
   - determinism;
   - per-frame allocation in render and HUD;
   - save shape;
   - no files over 2 MB;
   - no secrets;
   - no `.vercel/`.
4. **Gate:**
   - `npm run check:sim` (sha256 unchanged unless the PR is meant to change behaviour, with the golden re-recorded and
     explained);
   - `check:src-syntax`, `check:src-imports`;
   - CX-104's clean-build check;
   - CX-006's gate once it exists;
   - the PR's own tests.
5. **Integrate:** merge with `--no-ff` (never rebase) when the whole branch passes. Otherwise cherry-pick the
   accepted commits with `-x`. Push master.
6. **On GitHub:** comment a short review with what was integrated, what was not and why, with the measurements, then
   close the PR or leave it open for the remainder. Keep each PR honest and tidy: close stale ones with a reason.

## Targets
| Target | Measure |
|---|---|
| 0 open PRs older than 48 h without a review comment | `gh pr list` |
| Every integration has a gate record in `.devshots/codex/CX-109.RECEIPT.md` | the receipt |
| Master pushed and in sync after each integration | `git rev-list --left-right --count origin/master...master` = `0 0` |

## Don'ts
- Never force-push. Never merge a PR that moves the sim golden without an explained re-record. Never touch the frozen
  show build (CX-000).
