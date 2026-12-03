# CX-025: A daily seed, a local best board, and a run card people can share

> **The run card's picture waits for `design/program/WISH-THE-REPLAY.md` (2026-12-02):** the best-moment still
> comes from that recording. The seed and the local board do not wait.

Chunk: C · Wave 5 · Owners: Swarm start (the seed), saves (`src/systems/save*`), and the Run Over screen (CX-024)

## Why
After the 2026-12-01 show, strangers play the web build. A daily seed gives a room of people the same run to compare,
and a shareable card spreads the game. **No accounts and no servers:** creating accounts or backends needs the owner's
explicit permission, so this plan stays local and static.

## Build
1. **The daily seed:** `Daily` on the Swarm door. The seed is derived from the UTC date
   (`hash('spaceface-daily-' + YYYY-MM-DD)`), so everyone gets the same arena, round twists and Crate offers that
   day. The ordinary Swarm stays random.
2. **A local best board:** the top 10 runs per mode (Daily and Open) in local storage, through the save system with a
   migration if the shape changes. Columns: round, score, build sentence (CX-024) and date.
3. **The run card:** on Run Over, `Share card` renders a 1200×630 PNG (Open Graph size), saved to the device, never
   uploaded. It holds:
   - the best-moment still (CX-024);
   - the round reached;
   - the build sentence;
   - the daily date;
   - the game's name.

   The copy and layout come from the lead's `CX-025-card.md`. If missing, use the plain layout of name, round,
   sentence and date, and mark `COPY-PENDING`.

## Targets
| Target | Measure |
|---|---|
| Two machines on the same UTC date get identical round-1 to round-5 spawns and Crate offers | a seeded sim test |
| The card renders in ≤ 300 ms with no hitch, and its PNG is under 400 KB | a test |
| Saves from before this plan still load | the save-migration test |

## Don'ts
- No network calls, no accounts, no analytics.
