// RC-05 / RC-06 — the live travel-drive binding and the label it prints.
//
// G18-02 one set of keys: travelBurn ships unbound in every scheme (the context wheel holds the
// escape verbs). The stock table still seats no flight verb on an interface-owned code; a player
// who rebinds travelBurn gets exactly the live key pressed and printed.
//
// RC-06: the rail socket prints the live binding. resolveSlotLabels prefers the first non-lock code
// after the slot's own digit; NUM LOCK prints only when it is the sole binding. An unbound slot
// prints nothing. Binding arrays are never reordered.

import test from 'node:test';
import assert from 'node:assert/strict';

import { applyFlightKeyEvent } from '../src/systems/input.js';
import { DEFAULTS, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { INTERFACE_KEY_OWNERS } from '../src/ui/screens/settings.js';
import { resolveSlotLabels, resolveSlotKeys } from '../src/ui/powerRail.js';
import { verbBindingLabel } from '../src/onboarding/verbSpeech.js';

const SCHEMES = Object.keys(DEFAULTS.SCHEMES);

function flightHost() {
  // The fixed-tick keyboard seam: _keys is the held map, _keyEdgeQueue the press edges the
  // flight tick consumes (travelBurn is a SAMPLED_EDGE_ACTION, not a held axis).
  return { _keys: Object.create(null), state: { settings: {} } };
}

test('RC-05: travelBurn ships unbound (G18-02) in the default table and in every shipped scheme', () => {
  assert.deepEqual(DEFAULTS.BINDINGS.travelBurn, [], 'travelBurn has no stock key seat');
  assert.deepEqual(SCHEMES.sort(), ['classic', 'pilot']);
  for (const name of SCHEMES) {
    assert.deepEqual(DEFAULTS.SCHEMES[name].travelBurn, [],
      `${name} scheme leaves travelBurn unbound`);
  }
});

test('RC-05: F8 owns no interface verb — Help cannot open under the fallback press', () => {
  // The reserved-code table is the contract seam both directions: it names the owner a
  // candidate code would fire, and the settings capture refuses to seat a flight verb on it.
  assert.equal(INTERFACE_KEY_OWNERS.get('KeyH'), 'Help', 'h/H stays bound to Help — untouched');
  assert.equal(INTERFACE_KEY_OWNERS.get('F8'), undefined,
    'F8 is free: pressing it cannot reach the Help router case');
  // The whole class this defect belongs to: no stock flight seat may land on an interface code.
  for (const [name, scheme] of Object.entries(DEFAULTS.SCHEMES)) {
    for (const [action, codes] of Object.entries(scheme)) {
      for (const code of codes) {
        assert.equal(INTERFACE_KEY_OWNERS.get(code), undefined,
          `${name}.${action} seats ${code}, which the interface owns`);
      }
    }
  }
});

test('RC-05: an unbound travelBurn queues no edge; a rebound key does and keyup never re-fires', () => {
  const stock = flightHost();
  applyFlightKeyEvent(stock, { code: 'F8', pressed: true });
  assert.deepEqual(stock._keyEdgeQueue || [], [], 'an unbound key never queues a travelBurn edge');

  const host = flightHost();
  host.state = { settings: { controls: { bindings: { travelBurn: ['F8'] } } } };
  assert.equal(applyFlightKeyEvent(host, { code: 'F8', pressed: true }), true);
  const edge = host._keyEdgeQueue[0];
  assert.ok(edge, 'the press reaches the sampled-edge queue the flight tick drains');
  assert.equal(edge.action, 'travelBurn');
  assert.equal(edge.code, 'F8');
  assert.equal(edge.pressed, true);

  const hostNum = flightHost();
  hostNum.state = { settings: { controls: { bindings: { travelBurn: ['NumLock'] } } } };
  applyFlightKeyEvent(hostNum, { code: 'NumLock', pressed: true });
  assert.equal(hostNum._keyEdgeQueue[0].action, 'travelBurn', 'a rebound Num Lock is a live seat');
  applyFlightKeyEvent(hostNum, { code: 'F8', pressed: true });
  assert.equal(hostNum._keyEdgeQueue.length, 1, 'only the live key queues an edge');

  // Release edges do not re-fire (travelBurn is a latch; only the press is an edge).
  const host2 = flightHost();
  host2.state = { settings: { controls: { bindings: { travelBurn: ['F8'] } } } };
  applyFlightKeyEvent(host2, { code: 'F8', pressed: true });
  const n = host2._keyEdgeQueue.length;
  applyFlightKeyEvent(host2, { code: 'F8', pressed: false });
  assert.equal(host2._keyEdgeQueue.length, n, 'keyup queues no second edge');
});

test('RC-05: the lesson and HUD key label name the live binding', () => {
  const state = { settings: {} };
  assert.equal(verbBindingLabel(state, 'travelBurn', 'kbm'), 'Q (Travel Burn)',
    'unbound travelBurn names the context wheel slice that carries it');
  assert.equal(resolveActionLabel(state, 'travelBurn'), '', 'no stock key is printed while unbound');
  state.settings.controls = { bindings: { travelBurn: ['F8'] } };
  assert.equal(verbBindingLabel(state, 'travelBurn', 'kbm'), 'F8', 'the lesson prints the rebound key');
  assert.equal(resolveActionLabel(state, 'travelBurn'), 'F8');
});

test('RC-06: an unbound socket prints nothing; a bound one prefers the non-lock key', () => {
  const stock = DEFAULTS.BINDINGS;
  assert.equal(resolveSlotLabels(stock)[0], '', 'an unbound drive socket prints no key');

  const bound = { ...stock, travelBurn: ['NumLock', 'F8'] };
  const labels = resolveSlotLabels(bound);
  assert.equal(labels[0], 'F8', 'the drive socket prints the usable binding, not NUM LOCK');

  const soleLock = resolveSlotLabels({ ...stock, travelBurn: ['NumLock'] });
  assert.equal(soleLock[0], 'Num Lock', 'a sole Num Lock still prints its name');

  const rebindLock = resolveSlotLabels({ ...stock, travelBurn: ['CapsLock', 'KeyG'] });
  assert.equal(rebindLock[0], 'G', 'a lock-first rebind still surfaces the pressable key');

  const lockOnly = resolveSlotLabels({ ...stock, travelBurn: ['CapsLock'] });
  assert.equal(lockOnly[0], 'Caps Lock', 'a lock is named when nothing else is bound');

  // The key line keeps every binding in authored order behind the displayed label.
  const keys = resolveSlotKeys(bound);
  assert.equal(keys[0], 'F8 · Num Lock', 'the tip lists all seats, primary label first');
});

test('RC-06: a slot with its own rank digit still prints the digit', () => {
  const b = { ...DEFAULTS.BINDINGS, tether: ['Space', 'KeyF', 'Digit3'] };
  assert.equal(resolveSlotLabels(b)[3], '3', 'the hotbar rank wins where one is bound');
  // A lock code outranks nothing — but a digit still wins over a lock for its own slot.
  const mixed = { ...DEFAULTS.BINDINGS, chargeDetonate: ['NumLock', 'Digit2', 'KeyR'] };
  assert.equal(resolveSlotLabels(mixed)[2], '2', 'digit preference is unchanged by the lock filter');
});
