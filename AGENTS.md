# SpaceFace

> "I went to prison for moving things I shouldn't. They gave me a ship that can move anything."

Swarm is a quick run. Adventure is a persistent world. In both, a pilot can turn
danger into a tool. A leaking engine could be a bomb, a burning wake or a way
out. The best tricks feel like the player's idea. The [blue pointer](design/bible/areas/art-direction.md)
stays exactly under their hand.

The owner's request sets the goal. The approach is yours. Code, tests and plans
can all preserve a bad guess. What was the choice meant to buy us? Knowing what
you know now, would you keep it, change it or do without it? A small comparison
on the same move can settle more than another rule.

The [build map](build_map.md) suggests work. Nearby `AGENTS.md` files cover local quirks.
[What good looks like](docs/CRAFT.md) is worth reading before you build anything.
For callers and tests, try `node scripts/sf.mjs where flight` with the relevant name.
Scope historical searches, e.g. `git grep -n swarmTellFloor HEAD -- 'src/*.js'`.
Unscoped searches and whole-tree archives can each read gigabytes of art.

Simulation has one writer per value and uses `state.rng` and `state.simTime`.
Changed save formats need migrations. Refactors keep existing replay baselines.

## What would show it worked?

Consider the smallest check that answers that question. For logic, try
`npm test -- src/path.js test/example.test.mjs` or sample with `npm test -- flight`.
This already isolates edits and takes a test slot. No extra checkout or lock needed.
For layout, [UI bench](docs/UI_VISUAL_ITERATION.md) shows a screen at play size.
Game feel is easier to judge in motion.

For a quick look before booting, run `node scripts/ci/look.mjs overview`. The
[shared game evidence](docs/GAME_EVIDENCE.md) has pictures, playtests and readouts
by question. Check the captured commit. If a recurring question is missing, add a
GitHub Actions check or capture and register it there for the next builder.

Save local boots for what still needs a running game. One boot can cover a batch.
The owner wants about a quarter of the boots agents used to run, or fewer.

A short note on what changed and what
you could verify is usually enough.

If several plausible settings would take repeated boots to compare, the
[GitHub measurement board](docs/AGENT_FAST_LOOP.md#parallel-measurements)
can try them on a published build while you keep working. Start small,
confirm the shortlist and skip the board for routine edits.

This laptop can crash under parallel boots or the full suite. GitHub runs the suite.
Game and browser runs share `node scripts/fleet/game-lock.mjs run -- <command>`.
Keep tests away from player saves. `server.js` uses temporary saves by default.

## When the owner names a director

The director owns the whole result. Follow the [director handoff](build_map.md#director-board)
at the start and close of a batch. Fix failures you find or take them through a named
builder to a checked result. Protect active work, real saves, memory and disk.

## Working together

Other builders work from local `master`. Commit only your edits there with
`git commit -m "<message>" -- <paths>`. Tree-wide resets or stashes disrupt their work.
If a file already has someone else's edits, consider
[own-commit](scripts/fleet/own-commit.sh) before editing. Board commits include `[FND:<id>]`.

For generated files in a shared checkout, try
`node scripts/fresh.mjs --write --head --only=localization --own=src/data/sectors.js`.
It rebuilds from the commit plus the named sources, without a linked worktree.

The queue handles pushes to `foundation/integration` and GitHub `master`.
`node scripts/ci/integration.mjs --status` shows progress.
Paid launches, Play and releases need the owner's go-ahead.

Keep bulk comparisons on GitHub. For disposable local output use
`node scripts/fleet/housekeeping.mjs run node probe.mjs`. Write to
`process.env.SF_SCRATCH` and copy keepers out before exit. Keep extracted
trees outside the checkout. When your job ends, preserve unique work and
retire your own clean temporary checkout with
`node scripts/fleet/housekeeping.mjs retire <path>`. On Windows, plain
`git worktree remove` can follow a junction and empty the main `node_modules`.
`node scripts/fleet/housekeeping.mjs` lists leftovers by size.

Leftovers filled about 160 GB in the last week of December. The cleaner
recognises `SF_SCRATCH` and names made by `mkdtemp`. Leaving `.devshots` and
unused `assets` out of copies saves space, as does keeping the clip and
deleting its temporary frames.
