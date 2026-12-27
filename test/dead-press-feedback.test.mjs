// Dead presses answer. The receipt IS the fix: a key that cannot fire says why instead of
// swallowing the press in silence — the defect behind "I press things and nothing happens".
// One test per family named in the ordnance tips (powerRail.js `why`), so the words the HUD
// promises and the words the systems actually say cannot drift apart.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { bombs } from '../src/systems/bombs.js';
import { planetRuntime } from '../src/systems/planetRuntime.js';
import { fields } from '../src/systems/fields.js';

function toastRecorder() {
  const bus = createBus();
  const seen = [];
  bus.on('toast', (p) => seen.push(p.text));
  const outcomes = [];
  bus.on('presentation:powerOutcome', p => outcomes.push(p));
  return { bus, seen, outcomes };
}

test('a throw press inside the arming gap names the gap instead of going quiet', () => {
  const { bus, seen, outcomes } = toastRecorder();
  const state = {
    input: { actions: { chargeThrow: true } },
    player: { activeShipIndex: 0, ownedShips: [{ fittings: [] }], cargo: { items: { cmdty_impulse_charge: 2 } } },
  };
  const system = Object.create(impulseCharges);
  system.bus = bus;
  system._handleThrow({ id: 1 }, { throwCdT: 1.2 }, state);
  assert.deepEqual(outcomes.map(p => [p.power, p.result, p.readyAt]), [['bomb', 'cooldown', 1.2]]);
  assert.deepEqual(seen, [], 'the HUD already answers this press through the power caption');
  assert.equal(state.input.actions.chargeThrow, false, 'the press is consumed, not left to linger');
});

test('an empty throw sends one shortage to the power HUD', () => {
  const { bus, seen, outcomes } = toastRecorder();
  const state = {
    tick: 1,
    input: { actions: { chargeThrow: true } },
    player: { activeShipIndex: 0, ownedShips: [{ fittings: [] }], cargo: { items: {} } },
  };
  const system = Object.create(impulseCharges);
  system.bus = bus;
  system._handleThrow({ id: 1 }, { throwCdT: 0 }, state);
  assert.deepEqual(outcomes.map(p => [p.power, p.result, p.accepted]), [['bomb', 'empty', false]]);
  assert.deepEqual(seen, []);
});

test('cooling Pull and Shove each answer once, independent of a Bomb detonation', () => {
  for (const [kind, power] of [['well', 'pull'], ['repulsor', 'shove']]) {
    const { bus, seen, outcomes } = toastRecorder();
    const player = { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {}, data: {} };
    const state = { mode: 'flight', playerId: 1, simTime: 5, tick: 300, player: {}, entities: new Map([[1, player]]), entityList: [player] };
    const system = Object.assign(Object.create(fields), { state, bus });
    const rt = { cooldowns: { [kind]: 9 } };
    bus.emit('bombs:commanded', { ownerId: 1, count: 2, tick: 300 });
    system._deployRadial(state, rt, kind);
    assert.equal(rt.lastDenial.readyAt, 9);
    assert.deepEqual(outcomes.map(p => [p.power, p.result, p.readyAt]), [[power, 'cooldown', 9]]);
    assert.deepEqual(seen, []);
  }
});

test('a Bomb press denied during a rack cooldown leaves one answer on the visor', () => {
  const { bus, seen, outcomes } = toastRecorder();
  const player = { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const state = {
    mode: 'flight', playerId: 1, simTime: 5, tick: 300,
    entities: new Map([[1, player]]), entityList: [player],
    input: { actions: { dropBomb: true } },
    bombs: { rack: { sockets: 1, cells: [{ id: 'bomb_frag', count: 1 }] },
      cooldownUntil: 9, cooldowns: {}, selectedId: 'bomb_frag' },
  };
  const system = Object.assign(Object.create(bombs), { state, bus, _sweeps: [], _collect() {}, _tickBombs() {} });
  system.update(1 / 60, state);
  assert.equal(state.bombs.rack.cells[0].count, 1);
  assert.deepEqual(outcomes.map(p => [p.power, p.result, p.readyAt]), [['bomb', 'cooldown', 9]]);
  assert.deepEqual(seen, []);
});

test('the skim toggle answers away from a planet band and is wired to the no-site return', () => {
  const { bus, seen } = toastRecorder();
  const state = { input: { actions: { toggleSkimCollector: true } } };
  const system = Object.create(planetRuntime);
  system.bus = bus;
  system._denySkimToggle(state);
  assert.deepEqual(seen, ['Skim collector needs a planet band']);
  assert.equal(state.input.actions.toggleSkimCollector, false, 'the press is consumed');
  // update() itself is behind the authored planet flag (browser-only), so the wiring is pinned in
  // source: the deny runs on the early return that leaves the player away from every planet site.
  const src = readFileSync(new URL('../src/systems/planetRuntime.js', import.meta.url), 'utf8');
  assert.match(src, /this\._denySkimToggle\(state\);\s*\n\s*return;/);
});
