# FH1-WORDS — every word a new player reads in the first hour, checked at HEAD with exact fixes

Seat: ember.

Changes: no code. You are the game's editor. Read every player-facing string a new player meets in the first hour, at HEAD, and write the exact replacement for each one that is wrong, clumsy, too long for its place or breaks the house rules. A builder lands your rows later; your old text must match the source exactly so it can be replaced as written.

THE FIRST HOUR (in order):
- Title screen, Swarm door (setup, Launch), loading veil lines, Swarm round 1 teaching cards (rope a rock, tap again to throw, shoot), round toasts and kill lines, between-round shop and cards, Run Over screen.
- Adventure: New Game, loading, the Helios harbour opening (first mission: the 47-A sample), objective lines in the HUD and in Pause, the onboarding rail, the first flight to the station, Dock prompt, station hub (Jobs, Market, Shipyard, People), the Getting Started strip, the Helios desk conversation, the first job board and contract text, undock, first paid shift.
- Always: Pause, Settings, Controls, Help, Save/Load, toasts and barks heard in the first ten minutes.

Where to look: `git grep -n` for a visible phrase from the screen, then read the file at HEAD with `git show HEAD:<path>`. Start under `src/ui/`, `src/missions/`, `src/systems/onboarding.js`, `src/systems/barkDirector.js`, `src/data/` and `src/content/` (whichever exist). Some of these files have uncommitted edits by builders right now: always quote HEAD, never the working tree.

House rules (from `design/overhaul/00_RULINGS.md`; read its words/voice rulings first):
- The tool is "the Line"; "rope" is the only verb for it (never tether, grapple, latch in player text).
- "Dock", never berth. Credits are always "N cr", lower case, number first.
- Sentence case everywhere. No engine words in player text: sector, rebuild, cook, warm, spawn, tick, entity, admission.
- Short: a toast or teaching card is one line a player reads at a glance in flight (aim under ~60 characters); a button is one to three words.
- Keys print the bound key the game already formats; never hard-code a key name in a string that has a live key token.
- Characters keep their voice: a bark can be playful; a teaching card is plain and direct.

For each string that needs a change write `{ screen, file, line, old, new, why }`: `old` is the exact source text at HEAD (template tokens included), `new` keeps the same tokens. Do not rewrite strings that are already fine. Also list up to five places where the first hour says the same thing two different ways (two names for one thing), with the one name to keep.

Write `.devshots/codex/deep-review/sweep-0107/rows/words.json` as you go, so a cut session keeps its work.

Number: strings read; rows written; the five worst in one line each.
Budget: 50 minutes.

Files: only the one JSON file above. Do not edit code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds, screenshots or game boots. Search with `git grep` (never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`).

## Rules
- Read-only in the repo: never edit, checkout, restore, reset, stash, add or commit anything.

## Report
Lead with done or not done. Then the count, the five worst rows (old -> new), and the file path.
