# Tools and checks

[Script tiers](SCRIPT_TIERS.md) and [the fast loop](../docs/AGENT_FAST_LOOP.md) cover the common commands.
For large source scans, consider one file at a time with `node --max-old-space-size=1024`.
Keeping every syntax tree in memory can overwhelm this laptop.

## What are you checking?

Try [shared evidence](../docs/GAME_EVIDENCE.md) first for a current example.
The [catalog](ci/evidence/catalog.mjs) registers questions and the commands that answer them.

- Logic or motion — `node scripts/agent-loop.mjs sim <scenario> --trace`. For `sf lab trace`,
  exit 4 is diagnostic. `captureOk` says whether the capture worked.
- Screens or scenes — `node scripts/ui-bench.mjs --shot=<id>` or `scripts/engine/world-stills.mjs`
  under the shared game lock. Scratch captures fit in `.devshots/<job>/`.
- Speed — `npm run flight -- <commit>` compares both openings. `npm run fight -- --source-baseline=<commit>`
  isolates the worker. Both handle locking. Exit 75 means memory pressure.
- Replays — `check:sim:quick` checks a reload. `node scripts/engine/behaviour-lock.mjs check`
  compares recorded behavior. For intentional changes, a private `--dir=.devshots/lock/<job>`
  keeps trial recordings separate from shared baselines.

`npm run build:indexes` generates the module, system and event maps.
`scripts/lib/gameServer.cjs` serves the game.

[Batch commands](../plans/first-hour/foundation/BUILD-RULES.md) cover delegation.
`node scripts/fleet/run.mjs <id> --preview` shows the assignment without launching anyone.
`scripts/fleet/astra-video.mjs` incurs a separate charge.
