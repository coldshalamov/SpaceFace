# D-EMBER-B1 — BATCH: three small leftovers (dead triad text, unused census helpers, the mining key can be rebound)

Seat: ember11 (Muse Ember 1.1 on OpenCode Go). Do the three jobs in order. Each is its own commit with its own `[fh2:<id>]` tag.
- Read design/program/fleet/PROTOCOL.md "How to work" rule 7: check to each job's risk tier, then stop.
- Do not push. No game boots, no check:sim, no bench. Never `git add -A`/`.`; never grep -r from the repo root; never
  write the word "demo".
- Shared files: before you edit a file, run `bash scripts/fleet/own-commit.sh begin <paths>`. Commit with
  `bash scripts/fleet/own-commit.sh commit "<sentence> [fh2:<id>]" <paths>`, then check `git show --stat <sha>`
  lists only your files.

**Changes:** delete the dead `mod_triad_mount` description; delete two unused census helpers; add the mining key
to the keyboard rebind list.

**Number:** the three tagged commits land, and each job's named tests pass through own-tree. A test that was red
before you started is not yours: name it in the receipt.

**Budget:** 40 minutes total.

## Job 1 — ember-b1-triad-description (tier 1, 10 min)

**Files:** `src/data/modules.js`.

The Triad Mount left the game in `973127bc627`, and the v28 save migration turns a saved triad into the Twin
Mount. Its description line is still in the description map, at about line 1086:
`mod_triad_mount: 'Your shot throws a third, wider round, ...'`.

- Delete that one line.
- Keep `src/save/migrations.js` as it is: it converts old saves.
- Keep the comment at about line 808.
- Check: `node --check src/data/modules.js`, then
  `node scripts/test-kit/own-tree.mjs --own=src/data/modules.js -- node --import ./scripts/test-kit/register.mjs --test test/part-facts.test.mjs`.

## Job 2 — ember-b1-census-unused (tier 1, 10 min)

**Files:** `src/core/entityQuery.js`, `test/census-active-sets.test.mjs`.

`liveShips` (about line 748) and `taggedSet` (about line 757) are exported, but no `src` code calls them; only the
test does. `activeCombatants` is used by `src/combat/kernel.js`: keep it.

- Delete `liveShips` and `taggedSet`, and their test cases. Keep the `activeCombatants` cases.
- `src/world/farActorTable.js` has a local variable called `liveShips`. It is a different thing: leave it.
- Check: `git grep -n -E "\b(liveShips|taggedSet)\(" -- src test` finds nothing outside farActorTable's local, then
  `node --check src/core/entityQuery.js`, then the census test through own-tree.

## Job 3 — ember-b1-mine-rebindable (tier 2, 20 min)

**Files:** `src/ui/screens/settings.js`; a settings or rebind test that pins the REBINDABLE list, if one exists
(`git grep -l "REBINDABLE" -- test`).

The mining beam is bound to G (`src/data/inputBindingLabels.js:31`, action `mine`), but `REBINDABLE` in
`src/ui/screens/settings.js` (about line 271) does not list it. A player cannot rebind it, although every other
verb can be rebound.

- Add `'mine'` to `REBINDABLE`, next to `'siteBeam'` (the other beam).
- Confirm that the rebind row gets its label from the same label table every other row uses. If it shows a raw
  id, add the label in the same place the other rows get theirs.
- If a test pins the list, update it to the new list.
- Check: `node --check src/ui/screens/settings.js`, then the REBINDABLE tests through own-tree (at most 8 files).

Write the receipt (PROTOCOL.md format) and exit.
