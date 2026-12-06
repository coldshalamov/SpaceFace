# W2-AUDIO-DUCK-CEILING — the music actually dips under big moments, and a loop that starts in a busy fight is heard

Seat: Claude builder (audio lane, the only audio writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes:
1. **One owner for the music duck.** `_applySettings` becomes the only writer of the music level. A duck is a request that it folds into its target. Under a mission-complete, ship purchase, rank-up, incoming-fire alarm, death or boss stinger, the music sits at about half for 0.8 to 2 s, instead of the one-frame blip the player gets today.
2. **One admission path for voices.** A sustained loop that starts while 12 one-shots are live (a mining beam, a beam weapon, a bomb or field hum, a drill grind, a fuel alarm) evicts the lowest-ranked throwaway one-shot, exactly as a one-shot already does. Today it is silently refused.
3. **One ceiling.** The decorative 24-voice constant that nothing in `src` enforces is deleted.

Number:
- Music level 30 frames after `_duckMusic(1.0)`: 1.0× the settings target today → ≤ 0.55× after.
- Loop starts refused when 12 non-primary one-shots are live: all of them today → 0 after.
- Voice ceilings in the code: 2 → 1.

Budget: 2 hours.

## Why (all lines on HEAD 145dc8d36f5; re-find them with `git grep -n` before editing)
- **The duck is stomped.**
  - `_duckMusic` (`src/audio/audioSystem.js:8821-8832`) ramps `rt.musicBus.gain` itself, then invalidates the bus cache.
  - `_applySettings` runs every frame (called at ~9970). It builds `musicTarget` at ~4776 with no duck term.
  - `ramp()` (4692-4708) therefore glides back to full within 50 ms.
  - The recovery block at ~10002-10012 is a second writer, aimed at a slightly wrong level.
  - `test/audio-parameter-churn.test.mjs:254-272` pins the stomp.
- **Loops are refused.**
  - `_startLoopVoice` returns null at ~7386 whenever `rt.voices.length >= MAX_AUDIO_VOICES` (12, line 369), with no steal.
  - One-shots evict through `_reserveVoiceSlot` (5083-5124).
  - The three station and gate call sites (~7869, ~7924, ~7993) each carry their own copy of the pre-check.
- **The second ceiling is dead.** `CX066_MAX_SIMULTANEOUS_VOICES = 24` (`src/audio/voiceBudget.js:13`) is imported only by `test/cx066-mass-aware-sound.test.mjs`.

## Build (the design call)
1. **Duck requests.**
   - Replace `rt._duckUntil` (init ~2899) with `rt._musicDuckReqs`, a small array of `{source, gain, endS, endWall}` capped at 8, the same pattern as the comms duck.
   - `_duckMusic(seconds, opts)`:
     - Return if there is no `rt.ctx`.
     - Upsert by `opts.source` (default `'cue'`). A re-fire from the same source extends `endS` (never shortens it) and keeps the deeper gain. The default gain is 0.5.
     - Set `endWall = _wallClockMs() + seconds*1000`, as `_commsDuck` (~4795) does, so a suspended context cannot hold a duck.
     - Then call `invalidateBusGainCache(rt,'music')`. It touches NO AudioParam and calls no `cancelScheduledValues`.
2. **`_activeMusicDuck(nowS)`.**
   - Prune expired entries, by either `endS` or wall clock.
   - Return the minimum live gain, else 1, floored at 0.25.
   - `_applySettings` multiplies `musicTarget` by it.
   - The release is smoothed (the lead's call: a 50 ms jump back to full music sounds like a pump). Keep one value `rt._musicDuckLive`, stepped in `_applySettings` on the frame's dt (if `_applySettings` has no dt, pass it from its frame call at ~9970). Attack: jump straight to the requested depth (the existing 50 ms ramp is the attack). Release: exponential toward the requested level with a 0.15 s time constant, and snap to the exact level once within 0.002, so the target equals `expectedBusTargets` exactly and automation returns to 0 after a release. Do not add a second envelope system.
3. **Delete the old writer and reset on pause.**
   - Delete the recovery block (~10002-10012) and the `_duckUntil` init.
   - In `_onPause`, and wherever a session reset clears audio state, set `rt._musicDuckReqs = []` so a duck cannot survive a pause.
4. **Callers.** They keep the name and first argument and pass `{source}`:
   - ~3333 `'mission'`
   - ~3410 `'purchase'`
   - ~3424 `'rank'`
   - ~5661 `'alarm'`, 1.1 s
   - ~5961 `'collision'`
   - ~6638 `'death'`, 2.0 s
   - ~8758 `'stinger'`
   The tests that stub `_duckMusic` stay valid.
5. **Comment.** Rewrite the comment at ~554-556. The remaining foreign writers of `musicBus.gain` are pause (~4597-4617) and bullet time (~603-610), and nothing else.
6. **Do NOT touch the comms duck.** Leave `_commsDuck` and `_activeCommsDuck` alone; that is a separate change.
7. **Loop admission.**
   - In `_startLoopVoice`, move the ceiling check below the cheap rejects (no recipe, residency, distance cull), and make it:
     `if (rt.voices && rt.voices.length >= MAX_AUDIO_VOICES && !this._reserveVoiceSlot(false)) return null;`
   - Delete the duplicate pre-checks at the three station and gate sites, so `_startLoopVoice` owns admission.
   - Add no `noSteal` option. Primary, critical, warning and refusal voices, and every loop already started, stay unstealable, as they are today.
8. **Ceiling constant.**
   - Delete `CX066_MAX_SIMULTANEOUS_VOICES` and fix the `voiceBudget.js` header.
   - In the cx066 test, assert `total <= MAX_AUDIO_VOICES + CONTINUOUS_BEDS`, and fix the "exceeded 24" message.
   - Keep `MAX_AUDIO_VOICES` at 12. A retune would be a separate lead call.

Files:
- `src/audio/audioSystem.js`
- `src/audio/voiceBudget.js`
- `test/audio-parameter-churn.test.mjs`
- `test/cx066-mass-aware-sound.test.mjs`
- new `test/audio-music-duck-owner.test.mjs`
- new `test/audio-loop-steal.test.mjs`

## Checks
- **New `test/audio-music-duck-owner.test.mjs`**, on the same settings-host harness `audio-parameter-churn` uses. Each case must fail on today's code where stated:
  - After `_duckMusic(1.0,{source:'mission'})` and 30 frames of `_applySettings`, the music level is ≤ 0.55× `expectedBusTargets(settings).music`. Fails today.
  - After expiry plus release, the level equals `expectedBusTargets` exactly, and automation returns to 0.
  - A deep 0.4 `'death'` duck (2 s) plus a shallow 0.6 `'mission'` duck (0.5 s): the level stays at 0.4 after the mission duck expires.
  - A same-source re-fire extends the duck but never shortens or lightens it.
  - A pause during a duck leaves the bus silent, and unpausing does not stay ducked.
  - A wall-clock expiry releases the duck while `ctx.currentTime` is frozen.
- **Rewrite `audio-parameter-churn.test.mjs:254-272`** under the new rule, and say so in its message: the duck never writes the AudioParam directly, the target stays ducked across frames, and `expectedBusTargets` holds once the duck expires.
- **New `test/audio-loop-steal.test.mjs`:**
  - Fill `rt.voices` with 12 non-primary one-shots. `_startLoopVoice('sfx_mining_beam', null, 0.6)` returns a voice, the count stays ≤ 12, and exactly one one-shot was dropped.
  - With 12 primary or critical voices, it returns null and drops nothing.
  - A loop past the distance cull, or with no recipe, evicts nothing.
  - No dangling `rt.loops` key is left.
- **Run through the watchdog only**, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`. Redirect the output to a scratch file and read the `ℹ pass/fail` lines. Run the new tests, then:
  - `audio-parameter-churn`
  - `cx066-mass-aware-sound`
  - `audio-audit-1`
  - the `_duckMusic`-stubbing tests (`git grep -l _duckMusic -- test`)
- `node --check` on both src files.
- Audio is presentation: `npm run -s check:sim` must stay exact, and no replay may move.
- If a red test fails in the same way on `git show HEAD:<file>` (a source swap), it was not yours. Name it and move on.

## Rules
- Commit with `git commit -m "<message>" -- <exact paths>` so your commit cannot sweep another agent's staged files; end the message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Edit only the files named.
- No game boots, browsers or captures.
- Never stash, reset, restore, rebase or amend.
- Some files are CRLF; keep their line endings (check with `file -b`).

Receipt: what the player now hears, the files, the commit hash and the test results.
