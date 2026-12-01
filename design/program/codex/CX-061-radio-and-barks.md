# CX-061: Radio and barks. One voice, the right mode, never twice, never over the action

Chunk: J/I · Wave 4 · Owners: `src/systems/barkDirector.js`, the HUD feed and toasts, and the comms UI

## The truth (2026-12-01)
SWARM-WORDS-1 found Adventure radio playing in Swarm ("Yardmaster: loose silicate rock in the lane…"), Madame Kiln
speaking twice on round 2, and a tell clipped off-screen. It fixed those with a `state.run.kind === 'survival'` guard.
The bark system needs one set of rules so these never come back.

## Build
1. **Mode tags:** every bark line is tagged `swarm`, `adventure` or `both`, and the director refuses a line whose tag
   does not match the run. A test enumerates every line in the catalog and asserts it has a tag.
2. **Never twice:**
   - a line is never spoken twice within 10 minutes;
   - a speaker never twice within 20 s;
   - one speaker per event, chosen by priority.
3. **Never over the action:**
   - radio lines wait for a lull (no enemy attack telegraph within 2 s) unless they are warnings;
   - warnings use the tell system (CX-015), not radio.
4. **The cast's voices:** a speaker table (name, faction, register) following CX-056's voice. A new line follows its
   speaker's register; the lead approves lines through `.devshots/codex/COPY_REVIEW.md`.
5. **Deed-aware lines** (CX-038): a few lines per speaker that reference the player's deeds through the world memory.

## Targets
| Target | Measure |
|---|---|
| 100% of lines are tagged, and 0 wrong-mode lines across 10 bot runs of each mode | the catalog test plus the bot logs |
| 0 duplicate lines within 10 min, and 0 overlapping speakers | the bot logs |
| 0 radio lines start during an active telegraph window (except warnings) | the bot logs |

## Don'ts
- No new speakers without the lead's copy. No exclamation marks.
