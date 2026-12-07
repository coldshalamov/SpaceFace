# MUSIC-CLOCK-1 — music keeps time through a main-thread stall

Seat: fusion3 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: every music stem plays from one main-thread sequencer, `scheduleNotes()` in `src/audio/audioSystem.js`
(~9475-9497). It runs a `setTimeout(…, 40)` loop and schedules notes only 0.12 s ahead of `ctx.currentTime`. Any
main-thread stall longer than ~120 ms (a shader compile, a wave spawn, a save, a GC) does two things:
1. The music goes silent for the rest of the stall, because nothing was scheduled past 0.12 s.
2. When the timer finally fires, the `while (seq.nextNoteTime < ctx.currentTime + 0.12)` loop schedules every missed
   sixteenth at once, with start times already in the past. Web Audio plays them all immediately: a burst of notes.
The show laptop is Intel integrated graphics and stalls more than the dev machine, so a player hears this in the first
hour at round starts and spawns.

Design call (lead, what a current game does: schedule ahead on the audio clock, never catch up by bursting):
- Look ahead 0.6 s and wake every 100 ms (`SCHEDULE_AHEAD_S = 0.6`, `SCHEDULE_TICK_MS = 100`, named constants at the
  top of the music section). A stall shorter than ~0.5 s is then inaudible.
- Late notes are dropped, never played. If `seq.nextNoteTime < ctx.currentTime` when the scheduler wakes, advance
  `nextNoteTime` by whole sixteenths until it is at or after `ctx.currentTime`, and advance `seq.step` and
  `seq.macroBar` by the same number of steps so the bar stays in phase. Then schedule normally. No note is ever started
  with a time earlier than `ctx.currentTime`.
- Music changes (intensity crossfade, stem stop) must still sound prompt. Read how a stem is stopped or crossfaded
  (`seq.active`, `seq.destroyed`, the stem's gain nodes). If stopping a stem would leave up to 0.6 s of already
  scheduled notes ringing, make the stop ramp that stem's own gain to 0 over ~80 ms, instead of shortening the
  lookahead. Say which you did.
- One scheduler for all stems: if any other music path schedules notes with its own short timer, put it on the same
  rule. `_defer` (~7784) is for one-shot cues; leave it alone.

Number (one new test, `test/music-clock-1.test.mjs`, with a fake AudioContext whose currentTime you advance by hand and
a fake timer):
- After a 400 ms stall: today a gap plus a burst of ~6 past-due notes. After the fix: 0 notes started before
  currentTime, and no gap (notes already ran to 0.6 s ahead).
- After a 2 s stall: 0 notes started before currentTime, and `step` is in phase (equal to elapsed sixteenths mod 64).

Budget: 60 minutes.

## Files
`src/audio/audioSystem.js` (the music sequencer section only; AUDIO-SPINE-1 just committed other hunks in this file:
run `git diff -- src/audio/audioSystem.js` first and commit only your own hunks), the new test, and any music test
that pins the old 0.12 s / 40 ms numbers (`git grep -n "0.12\|scheduleNotes" -- test`).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test test/music-clock-1.test.mjs <the audio tests>`
  (at most 8 test files per call; `git grep -l "audioSystem" -- test | grep -i -E "music|stem|duck|audio-"`).
- Audio is not simulation: no 47-A run.
- `node scripts/fleet/head-link-check.mjs` after you commit.

## Do not touch
Note choices, tempo, sound design, the authored stem WAVs, the Elementary backend, `src/systems/**`, `src/render/**`.
