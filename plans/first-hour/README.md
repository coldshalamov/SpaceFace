# The first-hour plan of record

This folder is the one live plan for SpaceFace's first hour (Swarm and Adventure from the title to the
end of the first boss). It replaces every older queue and board as a source of orders; older planning
files are history, read for facts about the code only.

## Read

- `schedule-v2.md`: what is building now and the next waves, one job per lane per wave.
- `briefs/<job id>.md`: the build brief for a job. A builder's brief is its whole assignment.
- `jobs-v2.json`: every job (id, lane, files, intent, dependsOn, movesSim, priority, status). Search by id.
- Architecture law: [`design/program/engine/INVARIANTS.md`](../../design/program/engine/INVARIANTS.md),
  beside [`TARGET.md`](../../design/program/engine/TARGET.md). `design/decision-memo.md` is why the
  structure was chosen; `design/neon-*.md` are the designs two jobs are built from.

## Change

The plan is data. Never hand-edit `jobs-v2.json`, `waves-v2.json` or `schedule-v2.md`.

1. Add an op to `ops-v2.json` under the `lead` source (`edit` a job's fields such as `status` and
   `landedIn`, `add` a job, `removeDep` / `addDep`), with a `reason`.
2. `node plans/first-hour/apply-ops.mjs` (rebuilds `jobs-v2.json` from `jobs-merged.json` plus the ops).
3. `node plans/first-hour/reorder.mjs` (rebuilds `waves-v2.json` and `schedule-v2.md`).
4. Commit the four files together.

Scheduling rules the tools enforce: one writer per lane per wave (SIM, RENDER, SCREENS, SAVE, AUDIO,
ASSETS); at most one job that moves the simulation golden per wave; a job whose files collide with
another stays out of its wave; landed jobs leave the schedule.

Lead and Neon decide the architecture; the lead writes the design call into every brief.
