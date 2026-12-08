# fh2-feel-frame-27-lock-sweep-break-audio-twin: Locking on has a sound: sweep, thunk, break

- **Player gets:** Tab onto an enemy and you hear a short rising sweep and a low thunk as the circle lands; breaking the lock is a small dry clink.
- **Feel / skill / environment:** Feel: weighty selection (every sound needs a visual twin, R8). Skill: the audio tells a blind lock from a good one. Environment: not applicable.
- **Design call:** No audio lane exists in the scheduler; this job takes lane render (src/audio and src/render both run on the main presentation thread). It follows the sibling telekinesis cast cue job (fh2-feel-verbs-tk-cast-sound, wave 0), which fills the silent verbs first. Three cues synthesised in the existing pipeline (assets/audio/generate-samples.mjs): lock.sweep (110 ms rising noise band, 600 to 2400 Hz), lock.land (70 ms low thunk at 90 Hz plus click), lock.break (45 ms dry tick). Each has an existing visual twin: sweep start, sigil bloom, sigil retract. Triggered from the reticle state machine on transitions (no new sim events), one voice per cue, sitting under the telekinesis low-pass.
- **Build:**
  1. Add three cue entries to src/audio/combatVerbCues.js and the sample generation entries.
  2. Emit on the targetReticle state transitions through the existing cue bus (cuePriorityBus).
  3. Test: each transition fires exactly one cue; no repeat on the same lock.
- **Files:** src/audio/combatVerbCues.js, assets/audio/generate-samples.mjs, src/render/targetReticle.js, test/lock-audio-cues.test.mjs. **Lane:** render (src/audio is the one non-render folder it touches, because both run on the main presentation thread). Commit only the three new WAV files (lock.sweep, lock.land, lock.break) by exact path; if generate-samples.mjs rewrites any other tracked WAV, restore those with git checkout of that path only.
- **Deletes:** Nothing.
- **Done means on:** Every lock in Swarm and Adventure.
- **Check:** node --test test/lock-audio-cues.test.mjs through own-tree. Replays must not move.
- **Budget:** 60 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-14-hard-lead-glyph, fh2-feel-verbs-tk-cast-sound, fh2-feel-verbs-hero-sound-recipes, fh2-feel-verbs-silent-verbs-wiring, fh2-feel-environment-environment-verb-sounds
- **Wave:** 5
