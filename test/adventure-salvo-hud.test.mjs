// The flight HUD's reading of Adventure's 90 second +1 Shot: the bolts the guns really add and when
// the next one lapses, on simulation time, across the worker mirror, with nothing drawn when idle.
import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/hud-fake-dom.mjs';
import { compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { creditAdventureSalvo, resetAdventureSalvo } from '../src/combat/adventureSalvo.js';
import { adventureSalvoEnds, shownSalvoEnds } from '../src/combat/adventureSalvoView.js';
import { createRunState } from '../src/core/runState.js';
import { WEAPONS } from '../src/data/weapons.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { applyDomainPathUpdate } from '../src/sim/runtime/simFacade.js';
import { createFlightCluster, paintFlightClusterSalvo } from '../src/ui/orrery/flightCluster.js';

const GUN = 'wpn_pulse_laser_s';

function rig(weaponIds = [GUN]) {
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
    data: { fittings: [], weapons: weaponIds.map((defId) => ({ defId })) } };
  const state = { mode: 'flight', tick: 6000, simTime: 100, playerId: 1, run: null, fields: {}, input: {},
    player: { pilot: { nodes: [], fitted: {} } }, entities: new Map([[1, ship]]), entityList: [ship] };
  return { ship, state,
    loan(at) { state.simTime = at; creditAdventureSalvo(state, ship, 0, 5); },
    extra: () => compileFittedAttackSpec(state, ship, GUN).spec.emitter.rootCount - 1 };
}

test('the reading is the number of extra bolts the gun compiles, and when each lapses', () => {
  const h = rig();
  assert.equal(adventureSalvoEnds(h.state), null);
  h.loan(100);
  h.loan(110);
  h.loan(130);
  assert.deepEqual(adventureSalvoEnds(h.state), [190, 200, 220]);
  for (const [at, ends] of [[189.9, [190, 200, 220]], [190, [200, 220]], [200, [220]], [220, null]]) {
    h.state.simTime = at;
    assert.deepEqual(adventureSalvoEnds(h.state), ends, `at ${at}`);
    assert.equal(h.extra(), ends?.length ?? 0, `the gun agrees at ${at}`);
  }
});

test('gear that fills the cap hides the oldest loans, and the next drop is the real one', () => {
  const h = rig();
  h.loan(100);
  h.loan(110);
  h.loan(130);
  h.ship.data.fittings = ['mod_twin_mount'];
  const before = h.extra();
  assert.deepEqual(adventureSalvoEnds(h.state), [220]);
  h.state.simTime = 205;
  assert.equal(h.extra(), before, 'two lapsed loans cost no bolt');
  h.state.simTime = 220;
  assert.equal(h.extra(), before - 1);
  assert.equal(adventureSalvoEnds(h.state), null);

  const full = rig();
  full.loan(100);
  full.ship.data.fittings = ['mod_twin_mount', 'mod_twin_mount_mk1'];
  assert.equal(adventureSalvoEnds(full.state), null);
});

test('guns that never fire the extra bolt promise nothing', () => {
  const kinds = { beam: (w) => w.continuous, cone: (w) => w.coneHalfAngleDeg > 0,
    mine: (w) => w.tracking === 'deploy', fan: (w) => w.volley?.count > 1 };
  for (const [kind, is] of Object.entries(kinds)) {
    const def = WEAPONS.find(is);
    assert.ok(def, `${kind} exists`);
    const h = rig([def.id]);
    h.loan(100);
    assert.equal(adventureSalvoEnds(h.state), null, `${kind}: ${def.id}`);
    h.ship.data.weapons.push({ defId: GUN });
    assert.deepEqual(adventureSalvoEnds(h.state), [190], `${kind} beside a bolt gun`);
  }
});

test('looking never ends a loan the guns still hold, and a Swarm run shows none', () => {
  const h = rig();
  h.loan(100);
  h.state.simTime = 50;
  assert.equal(adventureSalvoEnds(h.state), null);
  h.state.simTime = 101;
  h.state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });
  assert.equal(adventureSalvoEnds(h.state), null);
  h.state.run = null;
  assert.deepEqual(adventureSalvoEnds(h.state), [190]);
  assert.equal(h.extra(), 1);
});

test('the worker sends expiry times once, keeps quiet while they run, and a reload clears the page', () => {
  const h = rig();
  const differ = createDomainDiffer(), domains = new Map();
  const page = { playerId: 1, entities: h.state.entities };
  const publish = () => {
    h.state.tick++;
    const sent = differ.diff(h.state, h.state.tick).updates.filter((u) => u.segs[0] === 'fields');
    for (const u of sent) applyDomainPathUpdate(domains, structuredClone(u));
    page.fields = domains.get('fields');
    return sent.length;
  };
  publish();
  assert.equal(shownSalvoEnds(page), null);
  h.loan(100);
  assert.equal(publish(), 1);
  assert.deepEqual(shownSalvoEnds(page), [190]);
  for (let i = 1; i <= 30; i++) {
    h.state.simTime = 100 + i;
    assert.equal(publish(), 0, 'a running loan is silent');
  }
  assert.equal(JSON.stringify([h.state.player, h.state.fields, h.ship.data]).includes('190'), false, 'nothing saved holds it');
  resetAdventureSalvo(h.state);
  assert.equal(publish(), 1);
  assert.equal(shownSalvoEnds(page), null);
});

test('the plate draws a loan on game time, rests while paused, and leaves no node behind', () => {
  const dom = installDom({ countWrites: true });
  let cluster;
  try {
    cluster = createFlightCluster();
    const node = () => cluster.el.querySelector('.orr-cluster__salvo');
    const paint = (ends, now) => { dom.resetWrites(); paintFlightClusterSalvo(cluster.el, ends, now); return dom.writes.length; };
    const text = (part) => node().querySelector(`.orr-cluster__salvo-${part}`).textContent;

    assert.equal(paint(null, 100), 0, 'idle writes nothing');
    assert.equal(node(), null);

    paint([190, 200], 143.2);
    assert.equal(text('count'), '+2 Shots');
    assert.equal(text('time'), '47s');
    const bolts = node().querySelector('.orr-cluster__salvo-bolts').children;
    assert.deepEqual([...bolts].map((b) => b.style['--left']), ['52%', '63%']);
    assert.equal(paint([190, 200], 143.2), 0, 'a paused clock writes nothing');
    assert.equal(paint([190, 200], 143.6), 0, 'nor does the rest of the same second');

    // The page's own clock drops a lapsed bolt even before the next mirror pass.
    paint([190, 200], 190);
    assert.equal(text('count'), '+1 Shot');
    assert.equal(text('time'), '10s');
    assert.equal(bolts.length, 1);
    assert.ok(node().classList.contains('is-ending'));

    paint([190, 200], 200);
    assert.equal(node(), null);
    for (let now = 100; now < 101; now += 1 / 60) {
      paint([now + 90], now);
      assert.equal(text('time'), '90s', `a fresh loan at ${now}`);
    }
    paint([190], 20);
    assert.equal(node(), null, 'times left from before a load are not shown');
  } finally {
    cluster?.dispose();
    dom.restore();
  }
});
