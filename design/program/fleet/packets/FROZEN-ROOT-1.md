# FROZEN-ROOT-1 — the playable check and the owner-baseline probe can run against a frozen show build

Seat: DeepSeek. Small, urgent, fleet tooling.

Tonight the owner plays a frozen copy of the game. `node scripts/deploy-web.mjs --snapshot` copies `build/web` to
`build/show-<sha>`, and "Play SpaceFace" launches it with `node scripts/launch.mjs --build=player --web-root=<dir>`. But the two
checks the lead verifies with read the LIVE working tree, which twenty agents are editing right now:
- `scripts/check-game-playable.mjs` (23 cells);
- `scripts/probe-owner-baseline.mjs` (`--capture=swarm` and `--capture=adventure`).

So today the lead can only verify something other than what plays.

## Do
1. Add `--web-root=<dir>` to both scripts. When it is given, the game they boot is served from that directory, exactly
   as `scripts/launch.mjs --build=player --web-root` serves it: read how the launcher serves it and share that code, never
   copy it. Whatever they serve today stays the default.
2. Each script prints the root it served in its summary (`summary.txt` / report JSON: `webRoot: <dir or live tree>`),
   so a receipt proves what was checked.
3. Add a focused test: both scripts parse `--web-root`, refuse a missing directory with a clear error, and resolve the
   served root.
4. Prove it once through the lock against the existing snapshot:
   `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs --web-root=build/show-a64baf7a`.
   It may fail cells, because that snapshot is old. The point is that it serves that root. Report the cells.

## Checks
`npm run check:src-syntax`, your test, the one lock run above.

Receipt: `.devshots/director/marathon/FROZEN-ROOT-1.RECEIPT.md`.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- `scripts/probe-owner-baseline.mjs` may hold another lane's uncommitted hunks (VANISH-1 added `--presented-hold`). Run
  `git diff -- scripts/probe-owner-baseline.mjs` first. If hunks are not yours, stage only your own: build a patch of
  your hunks and `git apply --cached` it.
- Never write the word "demo".
