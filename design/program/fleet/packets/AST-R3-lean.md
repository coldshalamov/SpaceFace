# AST-R3-lean · READ-ONLY review: condense the codebase into a professional shape

Read-only. Change no tracked file. Write findings to your RECEIPT.md and scratch output under `.devshots/ast/`.
Budget: 75 minutes
Changes: none (read-only investigation)
Number: none

## Why

The owner: weaker agents built much of this game; the repo is bloated, agents get lost in it, changes have knock-on effects. He wants
the code condensed into "more lean and professional structures": easier to understand, fewer places for one idea, less context for
every agent. `src/` holds ~3,950 files and 12.5 MB of JavaScript; there are ~2,970 markdown files; `test/` is large.
AGENTS.md's professional test: "would a studio that ships games build it this way?" Four clocks where one will do: no.

## Do this

1. **Build the real import graph.** Write a small node script under `.devshots/ast/` that parses static and dynamic `import`s from the
   real entry points (find them: the Electron/browser HTML entry, `src/main*.js`, worker entries such as `wholeSimBrowserWorker`,
   `vite.config`/build config inputs, scripts the game loads at runtime). List every `src/` file **not reachable** from any runtime
   entry (separately: reachable only from tests or scripts). Report counts and bytes. Save the full lists as JSON in `.devshots/ast/`.
2. **Find the duplicates.** Name the systems that exist two or more times (two AIs, several batchers, several clocks, several event
   buses, several map/radar UIs, several save paths, flag/switch layers, "v2/v3/legacy" pairs, adapters/bridges that only forward).
   For each: the files, which one is better and why, live caller count of the other, and the migration that deletes it.
3. **Find the noise.** Modules under ~40 lines that only re-export or forward; directories that are one idea split into 20 files;
   per-feature flag modules; probe/diagnostic code shipped in the runtime bundle; data tables nobody reads.
4. **Propose the target shape.** A short top-level map of `src/` as a senior engineer would lay it out (what lives where, ~how many
   files), and the order of the moves to get there that never breaks the game (each move: wire callers, delete old, same commit).
5. Rank the 25 highest-value deletions/merges by (bytes and concepts removed) × (safety). Mark those that are pure dead-code deletion
   (tier 1, an Ember-class worker can do them) versus migrations (tier 2-3).

## Rules

- No tests, benches, boots, browsers, `npm run`, `git log -S`, or root-wide `grep -r` (`.devshots/` holds gigabytes). Use `git ls-files`,
  `git grep`, and your own script over `git ls-files src`. The laptop crashes under heavy load: keep scripts single-process and light.
- RECEIPT.md: protocol headings; under "Decisions I made" the ranked list:
  `title · files · bytes/concepts removed · live callers · replacement · tier · size · how to check`.
