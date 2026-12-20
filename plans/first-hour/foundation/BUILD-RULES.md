# One foundation batch

Use the [foundation plan](FOUNDATION.md) for the player outcome and [AGENTS.md](../../../AGENTS.md) for shared checkout and laptop safety. The [job list](../fh2-jobs.json) owns dependencies, implementation choices, tests and priorities. Older briefs supply examples. They cannot add a second job or override a current decision.

## Director

1. From the repo root preview `node scripts/fleet/fnd-next.mjs 3`. Use `--explain` for conflicts, `--briefs` for ready handoffs and `--json` for automation. Width counts active work. A preview changes nothing and starts no process.
2. Use the [build map](../../../build_map.md#production-boards) to choose a capability. Preview or claim with `node scripts/fleet/fnd-next.mjs 7 --board=ember --claim` (omit `--claim` for a preview). Valid boards are ember, engine, art, ui, sound and design. Width includes other boards. Keep one assignment owner per write set, and release with `--release=ID,ID` on transfer. The older worker filter describes a provider, not the skill needed. For a specific group use `--only=ID,ID --claim`. A named group is accepted together or refused together. Adjust width down when other sessions are busy. These commands reserve files and print briefs. Give one brief to each worker. Do not start multiple independent dispatchers.
3. A worker receives the live write set, player intent and focused checks. Use Ember for explicit backend transformations, Opus, Codex or Neon for cross-owner choices and visual work, and one director for integration. If two changes require the same contract, settle it first and fan out the disjoint callers. Do not stack child fleets.
4. Keep an assignment until its worker has stopped and the director has inspected the edits. Review the producer, consumers, deleted path and real player consequence together. Integrate by exact owned path with `[FND:<id>]` only for a completed job. Never take someone else’s changes. Release the matching ids with `node scripts/fleet/fnd-next.mjs --release=ID,ID`. Recompute the next group against the new checkout. Assignments persist locally across a restart. An abandoned worker needs an ownership check before release. No automatic expiry.
5. Run the appropriate combined checks once. The director alone boots the game, builds, selects Play or publishes. Use the combined product routes in the plan and the exact verified host and client. Keep the last known playable pair available. Update the release decision in the plan only when it changes.

The picker reserves file and folder paths, consumers explicitly listed in the job, focused test writes, deletions, serial resources and legacy live packets. Dirty paths remain protected even without an active worker record. A job marked solo runs by itself. Only one change that can move replays runs at once. An unfinished dependency cannot be satisfied by another proposal in the same group.

If the picker reports a scope decision, the director uses the current failure or surviving callers to replace a broad directory with exact producers, readers, tests and removals on the existing row. Set the reviewed scope in that row before assignment. Merge empty cleanup into the responsible row with `absorbedInto` and redirect its dependents. Never create work just to make a count reach zero. If a worker discovers an unlisted caller, the director extends that same assignment after checking overlaps. Leave other workers’ files intact.

## DeepSeek helpers

The director, Codex workers and Claude subagents may all call `node scripts/fleet/oc.mjs "<exact task and files>"` for grunt sub-work, or `node scripts/fleet/oc.mjs --review "<what to check>"` for an adversarial review. It runs DeepSeek V4.1 Flash at maximum reasoning and alternates between the two OpenCode Go accounts; add `--ember` for the smallest narrow jobs (exact mechanical edits, grep sweeps), which runs Muse Ember 1.1 through the `muse` command. At most four helpers run at once. The caller owns the result and reads the diff. No frontend, visual or art judgement.

## Worker

Read only the current brief, relevant outcome and code. Confirm the implementation still matches the premise before editing. The budget is for a coherent change. A renamed helper, new switch, disconnected path, test-only state injection or source grep cannot deliver it.

- Start from the actual input or data producer. Preserve the fixed simulation, existing devices, art direction, world density and deliberate slow time. Migrate every reader in your assignment and remove what it supersedes. Leave no separate implementation for Play.
- Change only the assigned files. Another worker may own the rest of the checkout. Never revert their edits. Keep the director informed of any change in the required write set. Do not commit, push or change the release unless explicitly assigned.
- Run small producer tests through `node scripts/test-kit/own-tree.mjs --own=path1,path2 -- node --test --test-concurrency=1 test/name.test.mjs`. Use the actual owned paths. Read-only tests stay unchanged. Run `npm run -s check:sim:quick` through the same wrapper for simulation changes. Use a private replay folder for affected recordings. The director owns shared goldens.
- No independent launch, broad test suite, capture campaign or performance run. Every heavy command uses the shared slot. The director runs any game inside `node scripts/fleet/game-lock.mjs run -- <command>` and plays once per integrated batch. A visible change needs a real look. A source test cannot judge motion.
- Return the user-visible result, exact changed paths, displaced code, focused check result and any remaining risk. Call out changes to simulation behavior, save shape, authority, loading or device input. Leave unverified play clearly labeled.
