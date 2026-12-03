# CX-105: Signature moments. The game reliably produces twenty moments people want to share, recognises them, and files an incident report

> **Waits for `design/program/WISH-THE-REPLAY.md` (2026-12-02).** That work stamps the run's best moment with its
> tick and keeps its recording. The recogniser here feeds that recorder; it does not get a clip buffer of its own.

Chunk: B/L · Wave 4 (after CX-007, CX-010, CX-012, CX-013, CX-014, CX-018) · Owners: the sim event stream (kills,
collisions, Line, powers), a new `src/systems/momentRecognizer.js` (sim-side, deterministic), CX-079's clip buffer,
and CX-056's voice

## The creative call (the lead's, with the owner's creativity protocol)
1. **Contextualize.** SpaceFace's one unfair advantage is mass and momentum on a rope. Every viral clip of a physics
   game is three seconds a stranger understands instantly and wants to try. Today those moments happen by accident and
   then vanish.
2. **Diverge.** The candidate moments:
   - (A) bowling strikes: a tumbling ship flattening a formation;
   - (B) the hummingbird: a light ship orbiting a heavy one while pouring fire;
   - (C) the avalanche: 25 ploughed rocks into a carrier;
   - (D) the bolas: two pirates tied together and left to kill each other;
   - (E) the punt: an enemy sent across the screen into a black hole.
3. **Cross-pollinate.**
   - A+C: **the avalanche strike**, a ploughed wall of rock bowling through a formation.
   - B+D: **the maypole**, orbiting a heavy while the Coupler ties enemies to it.
   - C+E: **the drain**, rocks and a carrier spiralling into a well together.
4. **Amplify** (the bold idea, doubled). **The game knows when you did something extraordinary and files the paperwork.**
   - The sim measures each moment by physics: mass moved, chain length, distance and kills.
   - At the next calm second, the HUD offers one key (`F9` / View+Y), with no pause and no pop-up over the fight.
   - That key cuts an 8-second clip from the ring buffer (CX-079) with a title card in the deadpan ledger voice: an
     **incident report**.
   - The run summary (CX-024) lists the run's incident reports. The share card (CX-025) can carry the best one.
5. **Anchor.** Burnout's crash replays, Tony Hawk's trick names, and Rocket League's replay saves: the game names the
   feat, so the player gets to brag in the game's own words.

## The twenty moments (detect exactly these; the thresholds are starting values for CX-103 to tune)
| # | Moment | Detection (sim, deterministic) | Incident report line (exact copy) |
|---|---|---|---|
| 1 | Strike | one tumbling hull kills ≥ 3 | `Incident report: {n} hulls, one bowling ball.` |
| 2 | Avalanche strike | ≥ 10 ploughed rocks kill ≥ 4 within 3 s | `Incident report: {rocks} rocks filed under {kills} pilots.` |
| 3 | Hummingbird | ≥ 3 kills while orbiting a body ≥ 4× your mass | `Incident report: pilot never landed. Neither did the shots.` |
| 4 | Wrecking ball | a towed body kills ≥ 3 by collision in one tow | `Incident report: towed cargo exceeded its paperwork.` |
| 5 | Bolas | two Coupler-tied enemies die by colliding with each other | `Incident report: two pirates, one rope, mutual consent.` |
| 6 | Punt | a body you launched crosses ≥ 1,500 WU into a well or planet | `Incident report: delivered to the well. No signature required.` |
| 7 | Drain | ≥ 5 bodies, including a capital, lost to one well within 6 s | `Incident report: the well collected the full set.` |
| 8 | Cue | a cannon-launched rock kills ≥ 2 | `Incident report: corner pocket.` |
| 9 | Maypole | ≥ 2 enemies tied to a heavy you orbit, then killed | `Incident report: the dance ended badly for everyone else.` |
| 10 | Return to sender | a latched enemy thrown into its own pack kills ≥ 2 | `Incident report: returned to sender, postage due.` |
| 11 | Furnace feed | ≥ 3 enemies lost to one furnace in a round | `Incident report: furnace fed. Furnace satisfied.` |
| 12 | Press | a crusher flattens ≥ 2 at once | `Incident report: flattened for easier storage.` |
| 13 | Snowplough | ≥ 4 kills by ramming in 5 s, on a heavy hull | `Incident report: right of way established.` |
| 14 | Shatter | a frozen body thrown kills ≥ 2 (CX-017) | `Incident report: shipped cold, arrived broken.` |
| 15 | Short | a shock-on-fire chain kills ≥ 3 (CX-016/017) | `Incident report: electrical fault, widespread.` |
| 16 | Pin and punish | a pinned enemy killed by a thrown body within 2 s | `Incident report: held in place for the inspection.` |
| 17 | Black hole | Pull:Implode collapses ≥ 4 into each other | `Incident report: everyone met in the middle.` |
| 18 | Undertaker | a kill with the Tumbler from out of the target's sight | `Incident report: cause of death, unclear. Direction, unknown.` |
| 19 | Untouched | a round cleared with the hull at 100% | `Incident report: hull returned in original packaging.` |
| 20 | Boss by the room | a boss's final damage from a room machine | `Incident report: management was crushed under the workload.` |

## Build
1. **`momentRecognizer`:** a sim-side system that subscribes to the existing kill, collision, Line, power and status
   events and keeps short rolling windows (≤ 6 s). It emits `moment:recognized {id, actors, metrics}`. Deterministic,
   with no allocation per frame (pooled windows). One test per moment, driven by a scripted scenario.
2. **The offer:** a single quiet chip in the HUD finish (CX-055), `F9 · Save incident` with a glyph per scheme, shown
   for 6 s at the next calm second (no attack telegraph within 1.5 s). It never covers the fight's centre, and it is
   rate-limited to one per 20 s.
3. **The clip:** CX-079's ring buffer re-rendered offscreen, 8 s ending 1 s after the moment. Title card: the report
   line in the voice's type (end card, 1.5 s), and the game's name small in the corner. Local file only.
4. **Run summary and card:** CX-024 lists this run's reports (at most 3). CX-025's card can use the best report's
   still and line.
5. **Proof by bot:** CX-007 personas must produce each moment at least once across 50 seeded runs (rounds 1-15, plus
   the Adventure first hour). Moments the bots never reach have their setups added by CX-020 (round twists) or
   CX-012 (room machines), not by lowering thresholds below the table's meaning.

## Targets
| Target | Measure |
|---|---|
| 20 of 20 moment tests pass | `node --test test/moment-*.test.mjs` |
| ≥ 16 of 20 moments occur naturally in 50 bot runs, and the rest have authored setups | the bot sweep |
| The recogniser costs ≤ 0.15 ms per sim step at 50 bodies | the profiler |
| An ordinary player gets their first offer within the first 10 minutes of Swarm in ≥ 80% of runs | the bot |

## Don'ts
- No slow-motion, no pause, and no pop-up over the fight.
- Never invent report lines. New moments need the lead's copy, or `COPY-PENDING`.
