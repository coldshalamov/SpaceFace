# DATA-NAMES: put `CX-149-names-decided.md` into the game's data, exactly

Seat: DeepSeek (grunt data entry; Codex reviews). Read `design/program/codex/README.md`, `TASTE-RULES.md`, then the sheet
`design/program/codex/CX-149-names-decided.md`.

## Do
- Implement the sheet's tables **exactly** in a names data module (e.g. `src/data/names.js`) and the generators that pick rival, ship and wreck names.
  - Keep existing names and ids where the sheet says so.
  - Where today's data already holds a value the sheet marks "keep", keep it.
- Write one focused test per table row, or per rule the sheet states.
- UI/data only: it can run in parallel with other lanes.
- If `npm run check:sim`'s sha256 moves:
  - for data that is meant to change behaviour, re-record `test/47a.telemetry.save-v27.expected.json` in the same
    commit, with `data from CX-149-names-decided.md` in the message;
  - first run `git log -3 -- test/47a.telemetry.save-v27.expected.json`. If another lane re-recorded since you started,
    stop and report.

## Checks
names only; a test that generation draws only from the lists; `npm run check:src-syntax`; `check:src-imports`. Receipt: `.devshots/codex/DATA-NAMES.RECEIPT.md`, listing every
row as implemented or kept-as-is (with the reason).

## Rules
- Shared checkout: commit by exact paths, each table section its own commit, with the message `DATA-NAMES: <section>`.
- Never stash, reset, amend or rebase.
- Never invent values or text: an empty cell means keep today's value, logged as `ASSUMED:`.
- Never write the word "demo".
