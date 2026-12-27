// INF-052 — offscreen threat ranking favors imminent attackers, selects stably, caps small,
// keeps to legitimate knowledge (hostiles inside scanner range), and never sits on the
// objective marker. Drives the real createThreatHalo through its public update().
import test from 'node:test';
import assert from 'node:assert/strict';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { TELEGRAPH_CUE_TICKS } from '../src/ui/threatHalo.js';
import { mockDocument } from './helpers/threatDocument.mjs';

// Deterministic projector: world (x,z) → screen, always off-screen so every hostile inside
// scanner range is halo-eligible. Screen position follows world direction from (640,360).
function projectorFor(scale = 1) {
  return (world, out) => {
    out.x = 640 + world.x * scale;
    out.y = 360 + world.z * scale;
    out.onScreen = false;
    return out;
  };
}

function busOf() {
  const listeners = new Map();
  return {
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, payload) {
      for (const fn of listeners.get(name) || []) fn(payload);
    },
  };
}

function player() {
  return { id: 'player', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
}

function hostile(id, pos, vel, extra = {}) {
  return {
    id, type: 'ship', team: 1, alive: true, pos, vel: vel || { x: 0, z: 0 },
    data: { encounter: true, ...extra },
  };
}

function shownHostiles(halo) {
  return halo.records.hostiles.filter((rec) => rec.show);
}

function visibleIds(halo) {
  return shownHostiles(halo).map((rec) => rec.id);
}

// Same-tier hostiles at the right edge, near-equidistant, both drifting (bucket 0).
// Before INF-052 they traded rank (and edge placement) whenever raw distance jittered.
test('near-equal contacts keep their arcs stable while jitter stays inside one band', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'), busOf());
    const p = player();
    // alpha: dist ~700, beta: dist ~800 — same 650 WU band, same tier, same bucket.
    const a = hostile('alpha', { x: 700, z: 0 }, { x: -20, z: 0 }); // opening
    const b = hostile('beta', { x: 800, z: 0 }, { x: -20, z: 0 });
    const state = { tick: 100, simTime: 100 / 60, playerId: p.id, entityList: [p, a, b] };
    const project = projectorFor();
    halo.update(p, state, project);
    assert.deepEqual(visibleIds(halo), ['alpha', 'beta'], 'nearer band-mate leads at rest');

    // Jitter both distances by ±30 WU for 30 ticks — beta even becomes nearer — without
    // crossing a band. The slot assignment (and therefore edge placement order) must not flip.
    for (let t = 0; t < 30; t++) {
      const wobble = t % 2 === 0 ? 30 : -30;
      a.pos.x = 700 + wobble;
      b.pos.x = 800 - wobble;
      state.tick = 101 + t;
      state.simTime = state.tick / 60;
      halo.update(p, state, project);
      assert.deepEqual(visibleIds(halo), ['alpha', 'beta'],
        `tick ${t}: raw-distance jitter must not reshuffle equal candidates`);
    }

    // A genuine band crossing (beta closes under 650) DOES reorder — urgency still wins.
    b.pos.x = 600;
    halo.update(p, state, project);
    assert.deepEqual(visibleIds(halo), ['beta', 'alpha'], 'a real crossing reorders');
  } finally {
    globalThis.document = oldDoc;
  }
});

test('a fighter flying at the player holds a slot over an opening drifter when the cap bites', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'), busOf());
    const p = player();
    // Five same-tier hostiles: four opening drifters at mid-range, one closing hard.
    const closing = hostile('closing', { x: 900, z: 0 }, { x: -200, z: 0 });
    const drifters = [1, 2, 3, 4].map((n) => hostile('drift' + n, { x: 200 + n * 100, z: 0 }, { x: -10, z: 0 }));
    const state = { tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, closing, ...drifters] };
    halo.update(p, state, projectorFor(0.2));
    const ids = visibleIds(halo);
    assert.equal(ids.length, 4, 'small cap: at most four hostile arcs');
    assert.ok(ids.includes('closing'), 'the attacker flying at the player survives eviction');

    // ...and it is the FIRST slot (rank 0): nothing outranks a tier-equal closing attacker.
    assert.equal(ids[0], 'closing');
  } finally {
    globalThis.document = oldDoc;
  }
});

test('a telegraphed attacker is favored inside its tier, then the cue expires quietly', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const bus = busOf();
    const halo = createThreatHalo(mock.document.createElement('div'), bus);
    const p = player();
    const calm = hostile('calm', { x: 600, z: 0 }, { x: 0, z: 0 });
    const announced = hostile('announced', { x: 900, z: 0 }, { x: 0, z: 0 });
    const state = { tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, calm, announced] };
    halo.update(p, state, projectorFor(0.2));
    assert.deepEqual(visibleIds(halo), ['calm', 'announced']);
    bus.emit('ai:telegraph', {
      entityId: 'announced', mineId: null, kind: 'engine_flare',
      durationTicks: TELEGRAPH_CUE_TICKS, tick: 10,
    });
    halo.update(p, state, projectorFor(0.2));
    assert.deepEqual(visibleIds(halo), ['announced', 'calm'],
      'the announced attack run outranks its tier-equal neighbor');

    const expired = { tick: 10 + TELEGRAPH_CUE_TICKS + 1, simTime: (10 + TELEGRAPH_CUE_TICKS + 1) / 60, playerId: p.id, entityList: [p, calm, announced] };
    halo.update(p, expired, projectorFor(0.2));
    assert.deepEqual(visibleIds(halo), ['calm', 'announced'],
      'an expired cue drops back to band order without residue');
  } finally {
    globalThis.document = oldDoc;
  }
});

test('harmless contacts never surface and mass still anchors the top slot', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'), busOf());
    const p = player();
    const friend = { id: 'buddy', type: 'ship', team: 0, alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
    const hostileScout = hostile('scout', { x: 400, z: 0 }, { x: 0, z: 0 });
    const hostileHulk = hostile('hulk', { x: 500, z: 0 }, { x: 0, z: 0 }, { role: 'capital' });
    const state = { tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, friend, hostileScout, hostileHulk] };
    halo.update(p, state, projectorFor(0.2));
    const ids = visibleIds(halo);
    assert.ok(!ids.includes('buddy'), 'friendly contact is never a threat arc');
    assert.deepEqual(ids, ['hulk', 'scout']);
  } finally {
    globalThis.document = oldDoc;
  }
});

test('hostile arrows rank relative vertical closure and size by flight distance', t => {
  const previous = globalThis.document;
  globalThis.document = mockDocument().document;
  t.after(() => { globalThis.document = previous; });
  const halo = createThreatHalo(document.createElement('div'), busOf());
  t.after(() => halo.destroy());
  const p = player();
  p.data = { weapons: [{ range: 60 }] };
  p.pos.y = 40;
  const entityList = [p, hostile('a', { x: -60, y: -40, z: 0 }, { y: -60 }),
    hostile('b', { x: 60, y: 120, z: 0 }, { y: -60 })];
  const state = { tick: 1, simTime: 1 / 60, playerId: p.id, entityList,
    entities: new Map(entityList.map(e => [e.id, e])) };
  for (const [vy, first] of [[80, 'b'], [-200, 'a']]) {
    p.vel.y = vy;
    halo.update(p, state, projectorFor(15));
    const [closing, receding] = shownHostiles(halo);
    assert.equal(closing.id, first);
    assert.equal(closing.boost, true);
    assert.equal(receding.boost, false);
    assert.ok(closing.opacity > receding.opacity);
    assert.match(closing.ariaLabel, /CLOSING/);
    assert.equal(closing.arrowPx, 25.5, '100 units away despite being only 60 across');
  }
});

test('a waypoint below and behind the pilot clears the hostile arrow on its actual edge', t => {
  const previous = globalThis.document;
  globalThis.document = mockDocument().document;
  t.after(() => { globalThis.document = previous; });
  const halo = createThreatHalo(document.createElement('div'), busOf());
  t.after(() => halo.destroy());
  const p = player();
  const pos = { x: 0, y: -40, z: 3000 };
  const state = { tick: 10, simTime: 10 / 60, playerId: p.id,
    entityList: [p, hostile('left', { x: -1200, z: 0 })], nav: { waypoint: { kind: 'mission', pos } } };
  const project = (w, out) => Object.assign(out, { x: w.z > 0 ? 1540 : -260,
    y: w.z > 0 ? 360 + (w.y + 40) * 10 : 360, behind: w.z > 0, onScreen: false });
  halo.update(p, state, project);
  const [left] = shownHostiles(halo);
  assert.equal(left.edge, 'left');
  assert.ok(Math.abs(left.y - 360) >= 39, 'arrow clears the marker and its own half height');
  pos.y = 0;
  halo.update(p, state, project);
  assert.equal(shownHostiles(halo)[0].y, 360, 'moving the waypoint frees the bearing');
});

test('seeker slots use flight distance and put a missile directly astern on the bottom edge', t => {
  const previous = globalThis.document;
  globalThis.document = mockDocument().document;
  t.after(() => { globalThis.document = previous; });
  const halo = createThreatHalo(document.createElement('div'), busOf());
  t.after(() => halo.destroy());
  const p = player();
  p.pos.y = 45;
  const seeker = (x, y) => ({ id: x, alive: true, type: 'projectile', pos: { x, y, z: 0 },
    data: { kind: 'missile', targetId: p.id } });
  const state = { tick: 10, simTime: 10 / 60, playerId: p.id,
    entityList: [p, seeker(1, 0), seeker(10, 45), seeker(20, 45), seeker(30, 45)] };
  halo.update(p, state, (point, out) => {
    assert.equal(point.y, point.x === 1 ? 0 : 45);
    return Object.assign(out, { x: point.x === 20 ? 100 : point.x === 30 ? -50 : 640,
      y: point.x === 1 ? -50 : 360, behind: point.x === 10 || point.x === 20, onScreen: false });
  });
  assert.deepEqual(halo.records.missiles.filter(m => m.show).map(m => m.edge), ['bottom', 'right', 'left']);
});

test('no arc lands on the projected objective marker', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'), busOf());
    const p = player();
    // Hostile dead ahead (screen top-center) where the off-screen objective arrow clamps.
    const ahead = hostile('ahead', { x: 0, z: -1200 }, { x: 0, z: 0 });
    const state = {
      tick: 10, simTime: 10 / 60, playerId: p.id,
      entityList: [p, ahead],
      nav: { waypoint: { kind: 'mission', pos: { x: 0, z: -5000 } } },
    };
    halo.update(p, state, projectorFor(0.3));
    const box = { x: 640 - 52, y: 24 - 30, w: 104, h: 60 };
    const overridesObjective = (px, py, rect) => (
      px > rect.x - 27 && px < rect.x + rect.w + 27 && py > rect.y - 9 && py < rect.y + rect.h + 9
    );
    for (const rec of shownHostiles(halo)) {
      assert.ok(Number.isFinite(rec.x) && Number.isFinite(rec.y), 'visible arc carries its placement');
      assert.ok(!overridesObjective(rec.x, rec.y, box), 'arc pushed off the objective marker');
    }
  } finally {
    globalThis.document = oldDoc;
  }
});

test('between contact passes the halo tracks motion and reranks on imminent closure, target and life loss', () => {
  const oldDoc = globalThis.document;
  const mock = mockDocument();
  globalThis.document = mock.document;
  const halo = createThreatHalo(mock.document.createElement('div'), busOf());
  try {
    const p = player();
    const a = hostile('a', { x: 750, z: 0 });
    const b = hostile('b', { x: 950, z: 0 });
    const state = { tick: 1, simTime: 1 / 60, player: {}, playerId: p.id, entityList: [p, a, b] };
    const project = projectorFor();
    halo.update(p, state, project);
    assert.deepEqual(visibleIds(halo), ['a', 'b']);
    const y = shownHostiles(halo)[0].y;
    a.pos.z = 300;
    b.pos.x = 500;
    assert.equal(halo.update(p, state, project), false);
    assert.deepEqual(visibleIds(halo), ['a', 'b']);
    assert.notEqual(shownHostiles(halo)[0].y, y);
    b.vel.x = -150;
    assert.equal(halo.update(p, state, project), true);
    assert.deepEqual(visibleIds(halo), ['b', 'a']);
    b.vel.x = 0;
    b.pos.x = 1500;
    state.player.targetId = 'a';
    assert.equal(halo.update(p, state, project), true);
    assert.deepEqual(visibleIds(halo), ['a', 'b']);
    a.alive = false;
    state.tick++;
    assert.equal(halo.update(p, state, project), true);
    assert.deepEqual(visibleIds(halo), ['b']);
  } finally {
    halo.destroy();
    globalThis.document = oldDoc;
  }
});
