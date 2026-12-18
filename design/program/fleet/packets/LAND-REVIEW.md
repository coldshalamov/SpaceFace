# LAND-REVIEW — review, fix, then land; nothing reaches master unreviewed

Owner rule (2026-12-16): master holds only work that was reviewed and found worth keeping. No branches. Unready work stays
in the working tree until it is fixed and landed, or thrown away. You are the reviewer who lands.

Review every job whose newest run folder under .devshots/fleet/runs has a RECEIPT.md, whose edits are still uncommitted,
and which is not listed in .devshots/fleet/director-queue.txt and not still running (no EXIT.json). A crashed or red job
that is still claimed and not queued counts too. Uncommitted files that no receipt or claim accounts for are the tree's mess, and cleaning it is part of this job (owner
12-17: "we have a crazy bloated working tree"). An unowned change is one that no live run's Changes line and no unlanded
receipt claims, and that is more than an hour old. Do not leave one behind: run its owning tests through own-tree and
look at the screen with ui-bench if it is visual; commit it by exact path if it is good and wired in, fix it if it is
nearly right, or save its patch to .devshots/fleet/backup/ and discard it by reverting only those files. Anything that is
only generated output goes into .gitignore. Never touch a file a live run claims.

For each: first ask whether the idea and architecture are right; replace or throw out a bad one, never polish it. Then
hunt for what a player would meet, stability and frame rate first. Fix, test, then land by exact path:
git commit -m "<what a player gets> [FND:ID]" -- <paths>, git push origin master, node scripts/fleet/fnd-next.mjs
--release=ID. Before discarding uncommitted work save it with git diff -- <paths> > .devshots/fleet/backup/<ID>.patch and
remove only it with git apply -R. Never git reset/restore/stash/clean/merge/pull/rebase, never create a branch, never
deploy or touch build/player-release.json.

Changes: the files of the jobs you land
Number: every finished job is landed after review, reverted, or named as not ready and why
Budget: 90 minutes

Test only through node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>, one set at a time. No game boots, no parallel
subagents (the laptop is fragile). Some files are CRLF: keep line endings. Write your receipt to the path the runner gives.

## When docs/RETIRED-DOCS.md exists and is uncommitted (the document sort; batch outputs are .devshots/fleet/doc-triage/out-NN.txt) (owner 2026-12-17: valuable documents must not be lost)
It sorted old documents into CURRENT, HARVEST (ideas kept in docs/IDEAS-KEPT.md) and EMPTY, and deleted nothing. Review it
as a skeptic before anything goes. Read 40 documents it marked EMPTY, spread across folders, and 15 it marked HARVEST. If
more than two EMPTY calls hide a real idea, a number, a trap or an owner ruling, do not delete that folder: add the lost
idea to docs/IDEAS-KEPT.md yourself and keep the document. Check that every path in docs/RETIRED-DOCS.md still exists at
HEAD, and git grep -F -f <paths> over code, tests and scripts for readers of them (keep any document something reads).
Then git rm the listed EMPTY documents and the HARVEST ones whose ideas are in the ledger, and commit them with both ledger
files in one commit whose message names the HEAD hash the ledger states.

## Adversarial review before landing (owner 12-17)
Every builder brief now requires a DeepSeek adversarial review (`node scripts/fleet/oc.mjs --review`) with an "Adversarial review:" line in the receipt.
Before you land a job, read that line. If it is missing, or the findings it lists were neither fixed nor rebutted with evidence, run the review
yourself on that diff, fix what is real, and only then land. If the helper reports a usage limit, use `--ember` or review the diff yourself
asking the one question "what does the player see if this is wrong?". Jobs from before 12-17 09:45 have no such line; give those one fresh review.
### Never wait on slow reviews (owner 12-17: the reviewer sat 25 minutes on a hung review and starved every builder)
- Land only jobs whose run has finished (EXIT.json exists). Never review, or wait for a review of, a job that is still running; its diff will change under you.
- Give each DeepSeek review at most 10 minutes. If its output file is still empty then, kill that review by PID, say "review timed out" in the receipt, and judge the diff yourself. Never sleep-loop on one.
- Landing is what unblocks the builders, so land what is ready first, then spend leftover time on the rest.

