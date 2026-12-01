# CX-068: Madame Kiln hosts the Pit. Swarm is a show with a host who notices what you do

Chunk: C/J · Wave 4 · Owners: Swarm's host voice (Madame Kiln: `kilnMomentLine`, `swarmJuiceHud.js`, `course.question`),
the round plates, and CX-061's bark rules

## The truth
Madame Kiln already speaks at round starts (SWARM-WORDS-1 fixed her double line on round 2). She is the Kiln faction's
face (CX-063): theatrical and dry.

## The lead's call
- Kiln speaks at most 3 times a round:
  - at the start (one line, the round's promise, CX-020);
  - once at a notable deed (the first room kill, a multi-kill ≥ 3, a boss plate torn);
  - at the clear (one line, a verdict on your style).
- She **notices style:** her verdicts reference your build sentence (CX-024: "A Rigger. How quaint. The rocks thank
  you.").
- She has a presence: a lit balcony or booth in each arena (CX-026) where her silhouette stands, visible in wide
  shots. No portrait pop-ups.

## Build
1. **Deed triggers** from sim events, rate-limited by CX-061.
2. **Lines:** about 60 lines (starts, deeds and verdicts by style), all from the lead's `CX-068-kiln.md`, or
   `COPY-PENDING` with one neutral line per slot.
3. **The booth:** a small set piece per arena, lit by its own source, with an idle animation (a silhouette, nothing
   uncanny).

## Targets
| Target | Measure |
|---|---|
| At most 3 Kiln lines per round, never two within 8 s | the bot logs |
| Verdicts match the run's dominant style in ≥ 90% of bot runs | a test |

## Don'ts
- No portrait pop-ups over the fight. No exclamation marks.
