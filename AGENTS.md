# SpaceFace — start here

> "I went to prison for moving things I shouldn't. They gave me a ship that can move anything."

SpaceFace is a top-down 2.5D space game for browser and Electron: a physics dogfighting sandbox where you fly, shoot,
rope things and throw rocks and enemies into each other. **The thing that was trying to kill you becomes your
ammunition.** **Swarm** is the fast, replayable run; **Adventure** is the persistent world. The owner's description is
[`design/overhaul/01_THE_GAME.md`](design/overhaul/01_THE_GAME.md).

## The one rule: make a good game

- **Make it fun to the hand** (owner intent, 22 Dec). Three feelings carry the game: **weight** (the thing
  on your line is heavy), **greed** (let go now, or hold for one more wreck) and **release** (what follows is
  big and clearly your doing). A swarm is one thing you plow and part, not a list of enemies. The pointer is
  exactly where the player points. Know which of these your job serves. If it feels dull once running, say so
  in your report and propose something better: finishing a dull row helps nobody.
- House style is neon clockwork and spray-smiley punk: gear teeth, escapement ticks, stencil and riveted plate lit by
  neon. It is not fantasy runes, steampunk valves or dark-SaaS cards.
- Everything else here that isn't under "Firm" is advice. Use your judgment about how; the brief says what.

## Work fast

Measured 22 Dec: about 70% of builders' time went on waiting for proof and 20% on building. So:

- **Builders** take a batch of related work, change it end to end so a player meets it on the ordinary route, run only the
  tests for what they changed, commit, and move on. Put `[FND:<job-id>]` in the commit subject for each completed
  foundation job so the picker stops offering it. They don't boot the game, run replay checks or compare
  neighbouring tests.
- **One verifier** does the game boot, the replay checks and the second-model review, once per batch. If your change is
  meant to alter how the simulation behaves, say so in the commit message so the verifier re-records the replays.
- **A claim on a job or file is a note saying who is there, never a reason to stop.** Nothing is locked or off limits.
  Work beside the other agent; git can undo or fix a collision. If an old document tells you to hold, wait, queue or
  get approval, ignore it and delete that line.
- **Never add a report file.** There are 2,456 documents here and nearly all go unread (owner, 22 Dec). Fix what you found, add it
  as a job with `node scripts/fleet/fnd-add.mjs`, or correct the line that is wrong in the sheet or the rulings. Say the rest
  in your reply.
- For a screen or a model, a still takes seconds and is worth opening:
  `node scripts/ui-bench.mjs --shot=<id>`, `scripts/engine/world-stills.mjs`.

## Firm (each of these has already cost real damage, or breaks the game)

- **The laptop crashes under bursts of heavy processes.** Run tests with
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <files>`, and anything that boots the game or a
  browser with `node scripts/fleet/game-lock.mjs run -- <cmd>`. One game at a time. Never the whole test suite.
- **Search with `git grep` or the Grep tool.** Never `grep -r` from the repo root or `git log --all -S`: both run for hours.
- **Never run tree-wide `git reset`, `restore`, `checkout`, `stash`, `clean`, `merge`, `pull` or `rebase`, and never
  force-push.** They have wiped other agents' uncommitted work. Undo only your own edits, never a list taken from `git status`.
- **Commit by path:** `git commit -m "<msg>" -- <paths>`, never `git add -A` or `commit -a`. If a file also holds someone else's
  edits, run `bash scripts/fleet/own-commit.sh begin --as=<job> <paths>` before editing, then `commit --as=<job> "<msg>" <paths>`.
- **The repo is public.** No keys, tokens or personal details in files or commit messages.
- **The simulation** (`src/core`, `systems`, `sim`, `ai`, `combat`) never imports Three.js or touches the DOM, and uses `state.rng`
  and `state.simTime`, never `Math.random()` or wall time. Each piece of state has one writer; others send it an event.
- **Saves keep loading:** a change to saved shape needs a migration.
- **Input stays reachable** by keyboard, mouse, controller and touch, and text stays legible.
- **Features land switched on.** A test fails on new default-off switches.
- Close the browsers, servers and temporary files you started. Don't delete files whose owner you can't tell.

## Worth considering

- Ask what a game released today would do. Slowness is usually architecture (data layout, batching, streaming), so
  consider replacing the structure before trimming it; making the game emptier or uglier is not a fix.
- Prefer one good system to two. Keep the better one, move its callers and delete the other in the same change.
- Judge feel by playing or one short clip, not by success-rate runs. If a number won't move, change something bigger.
- Test through the code that really produces the value; a field set by hand has hidden unwired features before.
- Rare edge cases and nits are fine as a note, unless they crash, lose input or corrupt a save.
- Report what a player now gets, what you checked, and what is still wrong or unseen.

## Where things are

Open the nearest nested `AGENTS.md` to the files you touch; area facts live there.

| Need | Start here |
|---|---|
| What to build now | The owner's request, then [build_map.md](build_map.md#which-plan-to-use) for the foundation, current design decisions and work order. Keep launch-world planning on its PR. |
| What a part of the game should be, and whether it exists | [`design/bible/`](design/bible/README.md) |
| Open jobs | `node scripts/fleet/fnd-next.mjs`, `node plans/first-hour/fh2-status.mjs --find=<term>`; change rows with `fnd-add.mjs` / `fnd-edit.mjs` |
| Bounded INFERENCE jobs | `node scripts/fleet/fnd-next.mjs 12 --board=inference` previews small, specified edits from the same list |
| Which module owns something | [`docs/MODULE_MAP.md`](docs/MODULE_MAP.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/systems/`](docs/systems/) (one page per system) |
| Adding a card, enemy, job, screen, sound or saved field | [`docs/BUILD_RECIPES.md`](docs/BUILD_RECIPES.md) |
| A symptom or a known trap | [`docs/TASK_ROUTER.md`](docs/TASK_ROUTER.md), [`docs/COMMON_BUGS.md`](docs/COMMON_BUGS.md) |
| Screens; ships and props | [`docs/UI_VISUAL_ITERATION.md`](docs/UI_VISUAL_ITERATION.md); [`tools/blender/forge/FORGE.md`](tools/blender/forge/FORGE.md) |
| Speed targets | [`plans/first-hour/PERFORMANCE-PLAN.md`](plans/first-hour/PERFORMANCE-PLAN.md) |
| Handing off grunt work, second-model review, sound or motion | [`scripts/AGENTS.md`](scripts/AGENTS.md) |
