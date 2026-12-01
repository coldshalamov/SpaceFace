# CX-081: One system per idea. Delete the duplicates, the dead code and the retired machinery

Chunk: M · Wave 2 · Owners: `design/overhaul/27_DUPLICATE_SYSTEMS.md` (read it), `docs/MODULE_MAP.md`, and the whole
`src/`

## The rule (AGENTS.md)
"Prefer one good system to two competing ones. When you find two implementations of the same idea, keep the better one,
move its callers over and delete the other."

## Build
1. **A duplicate census:** start from `27_DUPLICATE_SYSTEMS.md`, then search for more:
   - two kill-credit paths;
   - two bark systems;
   - two cargo or heat systems;
   - two camera controllers;
   - two input maps;
   - two UI systems (the deckplate is the one UI system: memory `deckplate-is-the-one-ui-system`).

   Per pair: which is better (by its tests, its callers and its owner), the caller list, and the migration.
2. **One pair per commit:** migrate the callers, delete the loser, and keep the tests green with `npm run check:sim`
   unchanged (unless the loser was the one the replay used: then prove equivalence or re-record with a reason).
3. **Dead code:** modules with no importer (from `check:src-imports`' graph), excluding entry points. Delete them in
   batches by folder, with the gate after each.
4. **Size:** the repo carries `.devshots` captures and old docs. Tracked files over 5 MB that no code or test reads
   come out of git (history keeps them).

## Targets
| Target | Measure |
|---|---|
| Every pair in `27_DUPLICATE_SYSTEMS.md` resolved, and the doc updated to "resolved" with commits | the doc |
| Unimported modules reduced by ≥ 90% (excluding entry points) | the import graph |
| `npm run gate:show` green after every batch | the gate |

## Don'ts
- Never delete a test that guards behaviour. Never delete a save migration.
