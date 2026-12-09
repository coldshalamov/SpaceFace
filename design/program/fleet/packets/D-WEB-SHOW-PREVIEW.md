# D-WEB-SHOW-PREVIEW — upload the pinned show build to the website as a preview

Seat: deepseek. ONE job, not a batch. No subagents, no refuters, no code edits, no commits, no game boots, no
check:sim. The owner asked for the website to be updated tonight (12-08 21:15). This run uploads the pinned show
build as a PREVIEW. Promoting it to production is the lead's step after this run, never yours.

**Source.** The pinned show build is `build/rc-f0ebf62cdcf4`, built from `f0ebf62cdcf49718a447f83b7cac6cb1318adb00`.
It already passed the release checks: asset and bundle reachability, production headers, and a player smoke run
with console=0. `scripts/deploy-web.mjs` uploads exactly those verified bytes, and `docs/VERCEL_DEPLOYMENT.md`
explains the pipeline. The checkout is already linked to the Vercel project; it is called "the linked project" below.

**Budget:** 30 minutes. The upload is about 900 MB and takes several minutes. That is normal, not a hang.

## Steps (do exactly these, in order)

1. **Record what production serves now** (the rollback target). Run the read-only `vercel ls` in the repo root.
   - Copy the newest deployment with status Ready and target Production into the receipt: its URL and age.
   - If the list does not show the target, also copy the top 10 lines verbatim.
2. **Upload the preview.** Run `node scripts/deploy-web.mjs --preview --candidate=build/rc-f0ebf62cdcf4` and let it
   finish. It copies the verified bytes into `.vercel/output` and runs `vercel deploy --prebuilt --yes`, which
   makes a preview, not production.
3. **Check the receipt it wrote.** Read `build/web-preview.json` and confirm all three:
   - `sourceCommit` starts with `f0ebf62cdcf`;
   - `buildDigest` equals `buildDigest` in `build/rc-f0ebf62cdcf4/release.json`;
   - `smokeVerified` is `true`.
4. **Check the preview answers.** Run `curl -sI <preview url>` and note the HTTP status line.
   - 200 is good.
   - 401 or 403 means Vercel's preview protection. That is expected; note it and do not try to get around it.
5. **Write the receipt and exit.** Include:
   - the production URL from step 1;
   - the preview URL;
   - the three step-3 values;
   - the step-4 status line;
   - the total time;
   - any error, verbatim.

## Forbidden (each one has broken a past run or could break the live site)
- `node scripts/deploy-web.mjs --prod`, `vercel promote`, `vercel deploy --prod`, `vercel alias`, `vercel rollback`.
  Production is not yours to touch.
- `vercel build`, or `vercel deploy` without `--prebuilt`. Either one ships this shared checkout's uncommitted files
  from other agents.
- `--skip-smoke` and `--skip-build`. The script refuses them with `--candidate`, so do not try to work around that.
- `vercel login`, `vercel link`, `vercel env`, or anything that asks for a token, password or browser sign-in.
- Printing any token, or reading `.vercel/` files other than what the script writes.
- Editing any file other than your receipt. Committing anything. `git add`, `git stash`, `git checkout`, `git reset`.
- Running the deploy a second time. If step 2 fails, stop.

## On any error
Stop at that step. For example, Vercel answers "Not authorized", the CLI is missing, or the script throws. Copy the
error text verbatim into the receipt and exit. Do not retry with other flags, and do not try a different route.
