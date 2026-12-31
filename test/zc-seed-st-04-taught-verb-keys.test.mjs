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

test('opening prompts name the current default bindings', () => {
  const st = stateWithBindings({});
  assert.equal(taughtVerbLine(st, 'rope', 'Rope the loose rock.'), 'Rope the loose rock. [F]');
  assert.equal(taughtVerbLine(st, 'rope:target:acquired', 'Latch it. Massline.'),
    'Latch it. Massline. [F]');
});

test('the label is live: a rebound tether key is the one that prints', () => {
  const st = stateWithBindings({ tether: ['KeyQ'] });
  assert.equal(taughtVerbLine(st, 'rope:target:acquired', 'Latch it. Massline.'),
    'Latch it. Massline. [Q]');
});

test('no label resolves to no suffix — the authored line stands', () => {
  const touch = stateWithBindings({}, 'touch');
  assert.equal(taughtVerbLine(touch, 'rope', 'Rope the loose rock.'), 'Rope the loose rock.');
  assert.equal(taughtVerbLine({}, 'brake', 'Brake until the speed shows 10 m/s.'), 'Brake until the speed shows 10 m/s.',
    'an untaught id passes through untouched');
  assert.equal(taughtVerbLine({}, 'rope', ''), '');
});

// Owner ruling 2026-12-13: the Rope key only latches and lets go. Nothing on it reels or throws,
// so the latched line names the live let-go key and the Raider line says swing it, then let go.
test('the latched Rope line names the live let-go key, never a reel or a throw', () => {
  const st = stateWithBindings({});
  const authored = 'Rope again — let go.';
  assert.equal(taughtVerbLine(st, 'rope:tether:latched', authored), '[F] again — let go.');
  const rebound = stateWithBindings({ tether: ['KeyQ'] });
  assert.equal(taughtVerbLine(rebound, 'rope:tether:latched', authored), '[Q] again — let go.');
  assert.equal(taughtVerbLine(stateWithBindings({}, 'touch'), 'rope:tether:latched', authored),
    authored, 'touch resolves no labels — the authored line stands');
});

test('the first real catch teaches which end swings, using the fitted masses and current controls', () => {
  const state = stateWithBindings({ forward: ['KeyI'], tether: ['KeyQ'], boost: ['KeyB'] });
  const pilot = { id: 2, mass: 25 }, load = { id: 3, mass: 220 };
  state.entities = new Map([[pilot.id, pilot], [load.id, load]]);
  state.playerId = pilot.id;
  state.player = { tether: { active: true, targetId: load.id } };
  const cue = () => taughtVerbLine(state, 'rope:tether:latched', 'Rope again — let go.');
  assert.equal(cue(), 'Hold [I] and turn to swing around it. [Q] lets go.');
  load.physicsBody = { dynamic: true, mass: 17 };
  assert.equal(cue(), 'Hold [I] and turn to swing it. [Q] lets go.');
  load.physicsBody.mass = 41;
  assert.match(cue(), /swing together/);
  state.camera = { zoomView: 'racing' };
  load.physicsBody.dynamic = false;
  assert.equal(cue(), 'Hold [B] and turn to swing around it. [Q] lets go.');
  state.input.promptDevice = 'touch';
  assert.equal(cue(), 'Hold boost and turn to swing around it. Rope lets go.');
  state.camera.zoomView = 'overhead';
  assert.equal(cue(), 'Hold thrust and turn to swing around it. Rope lets go.');
  state.input.promptDevice = 'gamepad';
  assert.match(cue(), /swing around it\. \[.+\] lets go\./);
  assert.doesNotMatch(cue(), /\[[IQW]\]/);
  state.input.promptDevice = 'keyboard';
  state.player.tether.active = false;
  assert.equal(cue(), '[Q] again — let go.');
});

test('the roped Raider line says swing it at the rock and let go, on every device', () => {
  const line = BEATS.find((b) => b.key === 'raider').followups[0].line;
  assert.equal(taughtVerbLine(stateWithBindings({}), 'raider:raid:latched', line),
    'Swing it at the rock. [F] again — let go.');
  assert.equal(taughtVerbLine(stateWithBindings({ tether: ['KeyQ'] }), 'raider:raid:latched', line),
    'Swing it at the rock. [Q] again — let go.');
  assert.equal(taughtVerbLine(stateWithBindings({}, 'touch'), 'raider:raid:latched', line),
    'Swing it at the rock. Rope again — let go.', 'touch taps the Rope button; there is no flick');
  for (const device of ['keyboard', 'gamepad', 'touch']) {
    assert.doesNotMatch(taughtVerbLine(stateWithBindings({}, device), 'raider:raid:latched', line), /throw|flick|aim/i);
  }
});

test('the beat table itself is untouched — lines stay authored, keys join at speak time', () => {
  assert.equal(BEATS.find((b) => b.key === 'rope').line, 'Rope the loose rock.');
  assert.equal(BEATS.find((b) => b.key === 'raider').followups[0].line,
    'Swing it at the rock. Rope again — let go.');
});
