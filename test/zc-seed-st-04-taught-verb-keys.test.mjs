// SEED-ST-04 — each taught-verb beat line carries its live bound key, rebind-safe.
//
// taughtVerbLine is a pure resolver: the key label comes from the live binding registry at
// speak time, so the test drives it against a stub state whose bindings are the pilot scheme's
// defaults and then against a rebound state, and pins both the appended label and the untouched
// line when no label resolves (touch, unknown action).
import test from 'node:test';
import assert from 'node:assert/strict';

import { taughtVerbLine, BEATS } from '../src/systems/onboarding.js';

/** A minimal state whose key bindings read as the pilot scheme defaults. */
function stateWithBindings(bindings, device = 'keyboard') {
  return {
    input: { promptDevice: device },
    settings: { controls: { bindings: { ...bindings } } },
  };
}

test('opening flight prompts name the current default bindings', () => {
  const st = stateWithBindings({});
  assert.equal(taughtVerbLine(st, 'thrust', 'Thrust until the speed shows 40 m/s.'),
    'Thrust until the speed shows 40 m/s. (W/↑)');
  assert.equal(taughtVerbLine(st, 'tether', 'Rope the loose rock.'), 'Rope the loose rock. (RMB / F)');
  assert.equal(taughtVerbLine(st, 'tether:target:acquired', 'Latch it. Massline.'),
    'Latch it. Massline. (RMB / F)');
  assert.equal(taughtVerbLine(st, 'burst', 'Fire a short burst into the raider.'),
    'Fire a short burst into the raider. (LMB)');
});

test('scanner and mining prompts name the available tool and follow a remap', () => {
  const scan = (st) => taughtVerbLine(st, 'seam', 'Scan the rock.');
  const mine = (st) => taughtVerbLine(st, 'seam:scan:hit', 'Scan the bright spots.');
  const keyboard = stateWithBindings({});
  assert.equal(scan(keyboard), 'Scan the rock. (C)');
  assert.equal(mine(keyboard), 'Scan the bright spots. Hold Q and choose Mine Beam.');
  const rebound = stateWithBindings({ scanPulse: ['KeyC'], contextWheel: ['KeyT'] });
  assert.equal(scan(rebound), 'Scan the rock. (C)');
  assert.equal(mine(rebound), 'Scan the bright spots. Hold T and choose Mine Beam.');
  assert.equal(scan(stateWithBindings({ scanPulse: ['KeyC'] }, 'gamepad')),
    'Scan the rock. (LB + B)');
  assert.equal(scan(stateWithBindings({}, 'touch')), 'Scan the rock. Tap Powers → Flight → Scan.');
  assert.equal(mine(stateWithBindings({}, 'touch')), 'Scan the bright spots. Hold Mine.');
});

test('the label is live: a rebound tether key is the one that prints', () => {
  const st = stateWithBindings({ tether: ['KeyQ'] });
  assert.equal(taughtVerbLine(st, 'tether:target:acquired', 'Latch it. Massline.'),
    'Latch it. Massline. (RMB / Q)');
});

test('no label resolves to no suffix — the authored line stands', () => {
  const touch = stateWithBindings({}, 'touch');
  assert.equal(taughtVerbLine(touch, 'thrust', 'Thrust until the speed shows 40 m/s.'),
    'Thrust until the speed shows 40 m/s.');
  assert.equal(taughtVerbLine({}, 'brake', 'Brake until the speed shows 10 m/s.'), 'Brake until the speed shows 10 m/s.',
    'an untaught id passes through untouched');
  assert.equal(taughtVerbLine({}, 'thrust', ''), '');
});

test('SEED-ST-05: the winch line names the whole reel chord with live labels', () => {
  const st = stateWithBindings({});
  assert.equal(taughtVerbLine(st, 'tether:tether:latched', 'Hold tether to reel.'),
    'Hold RMB / F to reel in or hold S/↓ with it to pay out.');
  const rebound = stateWithBindings({ tether: ['KeyQ'], forward: ['KeyT'], reverse: ['KeyZ'] });
  assert.equal(taughtVerbLine(rebound, 'tether:tether:latched', 'Hold tether to reel.'),
    'Hold RMB / Q to reel in or hold Z with it to pay out.');
  assert.equal(taughtVerbLine(stateWithBindings({}, 'touch'), 'tether:tether:latched', 'Hold tether to reel.'),
    'Hold tether to reel.', 'touch resolves no labels — the authored line stands');
});

test('the beat table itself is untouched — lines stay authored, keys join at speak time', () => {
  assert.equal(BEATS.find((b) => b.key === 'thrust').line, 'Thrust until the speed shows 40 m/s.'); // first-hour words pass 12-07
  assert.equal(BEATS.find((b) => b.key === 'seam').followups[0].line, 'Scan the bright spots.');
});
