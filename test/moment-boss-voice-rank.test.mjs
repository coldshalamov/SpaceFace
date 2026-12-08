// The boss's own voice outranks the generic stunt swell.
//
// momentDetector.js and feel.js fire 'moment.stinger' (rank 3, recordOnly) on any rated stunt, so
// a boss finished by a rated throw trick used to lose sfx_boss_down — and its duck — to the shared
// swell. The boss cues now rank 4: they beat the generic swell but still gate each other inside
// MOMENT_FAMILY_WINDOW_S, so two boss voices never smear into one chord.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MOMENT_CUE_GATES,
  MOMENT_FAMILY_WINDOW_S,
  momentCueAllowed,
  momentCueMemory,
  momentCueRecord,
} from '../src/audio/audioSystem.js';

test('the boss cues rank above the generic rated-stunt swell', () => {
  assert.equal(MOMENT_CUE_GATES['swarm.bossDown'].rank, 4);
  assert.equal(MOMENT_CUE_GATES['swarm.bossIntro'].rank, 4);
  assert.equal(MOMENT_CUE_GATES['moment.stinger'].rank, 3);
  // The call site raises a ducking cue to rank 3 (audioSystem _onCue: max(gate rank, duck ? 3 : 0)),
  // so the boss gates' rank 4 survives while a plain ducked cue still tops out at the swell's rank.
  assert.ok(MOMENT_CUE_GATES['swarm.bossDown'].rank > MOMENT_CUE_GATES['moment.stinger'].rank);
  assert.ok(MOMENT_CUE_GATES['swarm.bossIntro'].rank > MOMENT_CUE_GATES['moment.stinger'].rank);
  assert.equal(MOMENT_FAMILY_WINDOW_S, 0.6);
});

test('a rated-stunt swell 0.1 s earlier does not swallow the boss-down horn', () => {
  const mem = momentCueMemory();
  assert.equal(momentCueAllowed(mem, 'moment.stinger', 3, 0), true);
  momentCueRecord(mem, 'moment.stinger', 3, 0);
  assert.equal(momentCueAllowed(mem, 'swarm.bossDown', 4, 0.1), true,
    'the boss voice outranks the generic rank-3 swell that just rang');
  momentCueRecord(mem, 'swarm.bossDown', 4, 0.1);
  assert.equal(momentCueAllowed(mem, 'swarm.bossDown', 4, 0.2), false,
    'a second boss voice inside the family window is still gated');
});

test('the champion horn also beats the swell and still gates the boss family', () => {
  const mem = momentCueMemory();
  assert.equal(momentCueAllowed(mem, 'moment.stinger', 3, 1), true);
  momentCueRecord(mem, 'moment.stinger', 3, 1);
  assert.equal(momentCueAllowed(mem, 'swarm.bossIntro', 4, 1.1), true,
    'the champion horn outranks the generic swell');
  momentCueRecord(mem, 'swarm.bossIntro', 4, 1.1);
  assert.equal(momentCueAllowed(mem, 'swarm.bossDown', 4, 1.2), false,
    'the other boss cue inside the window is gated');
  assert.equal(momentCueAllowed(mem, 'swarm.bossIntro', 4, 1.2), false,
    'a repeat of the same boss cue inside the window is gated');
  assert.equal(momentCueAllowed(mem, 'swarm.bossDown', 4, 1.1 + MOMENT_FAMILY_WINDOW_S), true,
    'once the window has fully elapsed the boss family frees up');
});
