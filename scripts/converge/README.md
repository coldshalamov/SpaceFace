# The ten-minute card harness

`node scripts/ten-minute-card.mjs` plays one session and reports the owner's card.

## What it plays

- **Swarm** — rounds 1–3 with an ordinary persona (default `rigger:ordinary`, the Line-heavy
  style, because the card's first line is about throwing). It stops after round 3, on death, or at
  the Swarm cap.
- **Adventure** — the opening from launch to the first berth and the first job. It follows the
  rail's own waypoint, latches the loose rock, throws it, docks at Helios, and accepts the first
  job offer on the board. It stops when the job accepts, on death, or at the session cap.

Both legs run headless through CX-007's player bots (`src/testing/bots/**`). Boot, input, the
visible snapshot and the pilot are wrapped in `botAdapter.js`; a bot-interface change touches that
one file. The session sends only device-level input — keys, left mouse, the right mouse tap the Line
uses — plus the public dock intent the `E` key emits. It never calls a weapon, flight, tether or
combat function.

The game boot must run under the fleet lock:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/ten-minute-card.mjs
node scripts/fleet/game-lock.mjs run -- node scripts/ten-minute-card.mjs --quick
```

## What it checks

| Card line | Kind | Check |
|---|---|---|
| I threw something into something, and it was satisfying. | M | A thrown or Line-swung body strikes another body within five seconds. |
| Nothing froze, jumped or stuttered. | M | No step over 150 ms, at most two over 100 ms per minute, under 10% over 50 ms, no sim-time jump. |
| I could read everything on screen, and nothing overlapped. | V | Filmstrip rubric. |
| I always knew what I could do next. | M | Every half-second in-play sample names a next action. |
| I want another go. | O | Owner only. |

The step check measures the **simulation loop**, not a rendered frame. It catches a simulation
stall; it does not prove the picture was smooth. The `rhythm` vision rubric covers the picture.

## The report

The run writes:

- `.devshots/converge/TEN_MINUTE_CARD.md` — the daily report, one line per card line with PASS,
  FAIL or OWNER, the evidence, the vision moments and the owner questions.
- `.devshots/converge/TEN_MINUTE_CARD.json` — the same evaluation for a later read.
- `.devshots/converge/runs/<stamp>/` — the session, report and evaluation for that run.

An OWNER line is never ticked by the harness. A machine PASS on a line with an owner question is
reported as OWNER.

## Vision frames

A headless session has no renderer, so it cannot capture frames. The report names the moments and
their rubrics; the frame pass supplies the pictures and answers:

```json
{
  "throwImpact": {
    "frames": [".devshots/converge/frames/throw-01.jpg", "throw-02.jpg"],
    "answers": { "0": true, "1": true, "2": true, "3": true, "4": true },
    "note": "The rock and the derelict are both in frame; the derelict turns away."
  }
}
```

Run with `--captures=.devshots/converge/captures.json`. A moment with no frames is UNCAPTURED; a
moment with an unanswered rubric is UNCLEARED and fails its line.

## Options

```text
--seed=N              session seed (default 73311)
--persona=P:S         CX-007 persona (default rigger:ordinary)
--minutes=N           total play minutes (default 10)
--swarm-seconds=N     Swarm cap in sim seconds (default 240)
--max-wall-minutes=N  hard wall cap for the whole run (default 14, 0 = none)
--quick               two-minute smoke session
--captures=FILE       vision answers and frame paths as JSON
--out=DIR             report directory (default .devshots/converge)
--no-write            print the report, write nothing
--check               exit 1 when a machine check failed
```

## Tests

```sh
node --test test/converge-card.test.mjs
```

The tests are pure: no game boot, no browser.
