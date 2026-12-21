// WF-14: offscreen shooter names itself — every visible hostile arc carries words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createThreatHalo, hostileLabelFor } from '../src/ui/threatHalo.js';
import { TELEGRAPH_CUE_TICKS } from '../src/ui/threatHalo.js';

function mockDocument() {
  const elements = [];
  const fakeElement = (tag) => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      attributes: {},
      style: {},
      children: [],
      innerHTML: '',
      parentNode: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      getAttribute(k) { return this.attributes[k]; },
      appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
      removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; },
    };
    elements.push(el);
    return el;
  };
  return { elements, document: { createElement: fakeElement } };
}
function busOf() {
  const listeners = new Map();
  return {
    on(n, f) { if (!listeners.has(n)) listeners.set(n, new Set()); listeners.get(n).add(f); return () => listeners.get(n).delete(f); },
    emit(n, p) { for (const f of listeners.get(n) || []) f(p); },
  };
}
const projector = (w, o) => { o.x = 640 + w.x * 0.2; o.y = 360 + w.z * 0.2; o.onScreen = false; return o; };
const player = () => ({ id: 'player', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
const hostile = (id, pos, vel, extra = {}) => ({ id, type: 'ship', team: 1, alive: true, pos, vel: vel || { x: 0, z: 0 }, data: { encounter: true, ...extra } });
// The halo now publishes plain records instead of DOM slot elements; a shown hostile record is
// the same visible arc the old sf-threat-halo__slot--arc element carried.
const arcs = (halo) => halo.records.hostiles.filter((rec) => rec.show);

test('hostileLabelFor names role + closing state', () => {
  assert.equal(hostileLabelFor('raider', 2, false), 'RAIDER — CLOSING');
  assert.equal(hostileLabelFor('miner', 0, false), 'MINER — HOLDING');
  assert.equal(hostileLabelFor('raider', 0, true), 'RAIDER — ATTACKING');
  assert.equal(hostileLabelFor('raider', 1, false), 'RAIDER — DRIFTING');
});

test('every visible hostile arc carries a readable label; closing outranks holding', () => {
  const mock = mockDocument();
  const old = globalThis.document;
  globalThis.document = mock.document;
  try {
    const bus = busOf();
    const halo = createThreatHalo(mock.document.createElement('div'), bus);
    const p = player();
    const closing = hostile('closing', { x: 900, z: 0 }, { x: -200, z: 0 }, { role: 'raider' });
    const holder = hostile('holder', { x: 400, z: 0 }, { x: 0, z: 0 }, { role: 'miner' });
    const state = { tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, closing, holder] };
    halo.update(p, state, projector);
    const visible = arcs(halo);
    assert.equal(visible.length, 2);
    assert.equal(halo.records.visible, true, 'records.visible mirrors that markers are on the glass');
    for (const rec of visible) {
      const label = rec.ariaLabel;
      assert.ok(label && label.length > 0, 'arc must name its shooter');
      assert.match(label, /CLOSING|HOLDING|DRIFTING|ATTACKING/);
    }
    const byId = Object.fromEntries(visible.map((rec) => [rec.id, rec.ariaLabel]));
    assert.match(byId.closing, /CLOSING/);
    assert.match(byId.holder, /HOLDING/);
    assert.equal(visible[0].id, 'closing', 'closing contact leads');
  } finally { globalThis.document = old; }
});

test('near-corner bearing uses the viewport side before the chip inset is applied', () => {
  const old = globalThis.document;
  try {
    // Gauntlet seed4242, sim46.65: the shooter is outside only X. Comparing against
    // the smaller inset rectangle incorrectly moved its right-hand marker onto the top.
    for (const [x, y, edge] of [
      [1283.2540673731626, 2.1249740009887885, 'right'],
      [-3.2540673731626, 2.1249740009887885, 'left'],
      [1283.2540673731626, 717.8750259990112, 'right'],
      [-3.2540673731626, 717.8750259990112, 'left'],
    ]) {
      const mock = mockDocument();
      globalThis.document = mock.document;
      const halo = createThreatHalo(mock.document.createElement('div'), busOf());
      const p = player();
      const attacker = hostile(404, { x: 400, z: 0 });
      const state = { tick: 2799, simTime: 46.65, playerId: p.id, entityList: [p, attacker] };
      halo.update(p, state, (_world, out) => Object.assign(out, { x, y, onScreen: false, behind: false }));
      const visible = arcs(halo);
      assert.equal(visible.length, 1, `${edge} corner keeps the shooter marker`);
      assert.equal(visible[0].edge, edge, `${x},${y}`);
      halo.destroy();
    }
  } finally { globalThis.document = old; }
});

test('telegraph wins the label while tether-cut latch still wins overall', () => {
  const mock = mockDocument();
  const old = globalThis.document;
  globalThis.document = mock.document;
  try {
    const bus = busOf();
    const halo = createThreatHalo(mock.document.createElement('div'), bus);
    const p = player();
    const announced = hostile('announced', { x: 900, z: 0 }, { x: 0, z: 0 }, { role: 'raider' });
    const state = { tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, announced] };
    bus.emit('ai:telegraph', { entityId: 'announced', mineId: null, kind: 'engine_flare', durationTicks: TELEGRAPH_CUE_TICKS, tick: 10 });
    halo.update(p, state, projector);
    const rec = arcs(halo)[0];
    assert.ok(rec);
    assert.match(rec.ariaLabel, /ATTACKING/);
  } finally { globalThis.document = old; }
});

// UI-LANE-1: the round brief card stops hiding the left-edge threat marker. When round 3 opens at
// 1280x720 the brief sits in the left margin exactly where an off-screen attacker's chevron rides
// the left edge; the chevron vanished under it as the first Dart entered. The teaching lane now
// publishes its box (teachLaneRect) and the halo reserves it, so the chevron slides down the edge
// to just under the card — and stays visible.
import { teachLaneRect } from '../src/ui/threatHalo.js';
import {
  teachLaneRect as laneRectFromTeaching,
  mountSwarmTeaching,
  resetSwarmTeachingSession,
} from '../src/ui/swarmTeaching.js';

const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x
  && a.y < b.y + b.height && a.y + a.height > b.y;

function markerBoxOf(rec) {
  assert.ok(Number.isFinite(rec.x) && Number.isFinite(rec.y), 'the record carries its edge placement');
  return { x: rec.x - 13, y: rec.y - 13, width: 26, height: 26 };
}

/** One left-edge contact at screen height `sy`, a live waypoint, viewport w x h. */
function placeLeftContact(w, h, sy) {
  const mock = mockDocument();
  globalThis.document = mock.document;
  globalThis.window = { innerWidth: w, innerHeight: h };
  const halo = createThreatHalo(mock.document.createElement('div'), busOf());
  const p = player();
  const dart = hostile('dart', { x: -900, z: 0 }, { x: 200, z: 0 }, { role: 'raider' });
  const state = {
    tick: 10, simTime: 10 / 60, playerId: p.id, entityList: [p, dart],
    nav: { waypoint: { pos: { x: 0, z: -2000 } } },
  };
  halo.update(p, state, (world, out) => {
    if (world.x === 0 && world.z === -2000) return Object.assign(out, { x: w * 0.5, y: -40, onScreen: false });
    return Object.assign(out, { x: -60, y: sy, onScreen: false, behind: false });
  });
  const visible = arcs(halo);
  const result = { visible, objective: halo.reservation(6), teach: halo.reservation(7) };
  halo.destroy();
  return result;
}

test('UI-LANE-1: the left-edge chevron slides under the mounted round brief card, never beneath it', () => {
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  try {
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      const edge = Math.min(32, Math.max(16, h * 0.024));
      // The lane's real seat: left at --sf-hud-edge, top at --sf-speaker-top (218 px), a 304 px
      // card; 130 px is the round brief (kicker, title, two-line ask, detail).
      const card = { x: edge, y: 218, width: 304, height: 130 };
      for (const sy of [240, 280, 300, Math.min(h * 0.5, card.y + card.height - 4)]) {
        teachLaneRect.width = 0;
        const before = placeLeftContact(w, h, sy);
        assert.equal(before.visible.length, 1, `${w}x${h} y${sy}: chevron shows with no card`);
        assert.ok(intersects(markerBoxOf(before.visible[0]), card),
          `${w}x${h} y${sy}: without the reservation the chevron sits where the card would be`);

        Object.assign(teachLaneRect, card);
        const after = placeLeftContact(w, h, sy);
        assert.equal(after.visible.length, 1, `${w}x${h} y${sy}: the chevron stays on the glass, not hidden`);
        const rec = after.visible[0];
        assert.equal(rec.edge, 'left', `${w}x${h} y${sy}: still on the left edge`);
        const box = markerBoxOf(rec);
        assert.ok(!intersects(box, card),
          `${w}x${h} y${sy}: chevron ${JSON.stringify(box)} must not sit under the card ${JSON.stringify(card)}`);
        assert.ok(box.y >= card.y + card.height,
          `${w}x${h} y${sy}: the chevron slides DOWN to just under the card`);
        assert.ok(box.y <= card.y + card.height + 8 + 26 + 8 + 1,
          `${w}x${h} y${sy}: and stays just under it, not parked far down the edge (${box.y})`);
        assert.deepEqual(after.objective, before.objective, `${w}x${h}: reservation [6] (objective) is unchanged`);
        assert.ok(after.objective.width > 0, 'the objective reservation is live in this fixture');
      }
    }
  } finally {
    teachLaneRect.width = 0; teachLaneRect.height = 0; teachLaneRect.x = 0; teachLaneRect.y = 0;
    globalThis.document = oldDoc;
    globalThis.window = oldWin;
  }
});

test('UI-LANE-1: with no card on the glass the eighth reservation is empty and nothing moves', () => {
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  try {
    Object.assign(teachLaneRect, { x: 20, y: 218, width: 0, height: 130 });
    const { visible, teach } = placeLeftContact(1280, 720, 300);
    assert.deepEqual(teach, { x: 0, y: 0, width: 0, height: 0 }, 'a width-0 lane reserves nothing at all');
    assert.equal(visible.length, 1);
    Object.assign(teachLaneRect, { x: 0, y: 0, width: 0, height: 0 });
    const clean = placeLeftContact(1280, 720, 300);
    assert.deepEqual(markerBoxOf(visible[0]), markerBoxOf(clean.visible[0]),
      'a stale height behind width 0 moves nothing: the chevron rides its true bearing');
  } finally {
    teachLaneRect.width = 0; teachLaneRect.height = 0; teachLaneRect.x = 0; teachLaneRect.y = 0;
    globalThis.document = oldDoc;
    globalThis.window = oldWin;
  }
});

/** A bare document whose lane host answers getBoundingClientRect from `box()` and counts reads. */
function laneDocument(box, view = null) {
  const counter = { reads: 0 };
  const byId = new Map();
  const make = (tag) => ({
    tagName: String(tag).toUpperCase(), children: [], parentNode: null, dataset: {}, style: {},
    className: '', textContent: '', _id: '',
    get id() { return this._id; },
    set id(v) { this._id = v; byId.set(v, this); },
    classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
    setAttribute() {}, removeAttribute() {},
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; },
    getBoundingClientRect() {
      counter.reads++;
      return { ...box(), height: this.children.length ? 130 : 0 };
    },
  });
  const document = {
    head: make('head'), body: make('body'), defaultView: view,
    createElement: make,
    getElementById: (id) => byId.get(id) || null,
  };
  return { document, counter };
}

test('UI-LANE-1: the teaching lane publishes its box when a card mounts and clears it when the card retires', () => {
  assert.equal(laneRectFromTeaching, teachLaneRect, 'swarmTeaching re-exports the one rect the halo reads');
  const oldDoc = globalThis.document;
  const { document, counter } = laneDocument(() => ({ left: 20, top: 218, width: 304 }));
  globalThis.document = document;
  resetSwarmTeachingSession();
  const lane = mountSwarmTeaching({ ttlMs: 60_000 });
  try {
    assert.equal(teachLaneRect.width, 0, 'no card, no box');
    assert.equal(lane.offer({ id: 'swarm:brief:3', line: 'Darts dive in pairs.', repeat: true }), 'shown');
    assert.deepEqual({ ...teachLaneRect }, { x: 20, y: 218, width: 304, height: 130 }, 'the mounted card publishes its lane box');
    assert.ok(counter.reads >= 1 && counter.reads <= 2, 'one read at the moment the card mounts, not a stream');
    lane.retire('swarm:brief:3');
    assert.equal(teachLaneRect.width, 0, 'the retired card leaves no reservation behind');
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    globalThis.document = oldDoc;
  }
});

test('UI-LANE-1: a window resize under a live card re-reads the lane box once; the listener leaves with the seat', () => {
  const oldDoc = globalThis.document;
  let laneTop = 218;
  const listeners = new Map();
  const view = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  const { document, counter } = laneDocument(() => ({ left: 20, top: laneTop, width: 304 }), view);
  globalThis.document = document;
  resetSwarmTeachingSession();
  const lane = mountSwarmTeaching({ ttlMs: 60_000 });
  try {
    assert.equal(typeof listeners.get('resize'), 'function', 'the lane listens for a window resize');
    listeners.get('resize')();
    assert.equal(counter.reads, 0, 'a resize with no card on the glass reads nothing');
    assert.equal(lane.offer({ id: 'swarm:brief:3', line: 'Darts dive in pairs.', repeat: true }), 'shown');
    const afterMount = counter.reads;
    laneTop = 260; // the card's seat after the player resizes the window
    listeners.get('resize')();
    assert.equal(counter.reads, afterMount + 1, 'one read per resize event, not a frame stream');
    assert.equal(teachLaneRect.y, 260, 'the reservation follows the re-flowed card');
  } finally {
    lane.destroy();
    assert.equal(listeners.has('resize'), false, 'destroy takes the resize listener off');
    resetSwarmTeachingSession();
    globalThis.document = oldDoc;
  }
});

import { createScreenProjectionMemo } from '../src/ui/flightViewProjection.js';
import { projectPresentedHudAnchor } from '../src/ui/hud.js';

test('warning and halo share the drawn life across turn, refit, rebase and id reuse', t => {
  const old = globalThis.document;
  globalThis.document = mockDocument().document;
  t.after(() => { globalThis.document = old; });
  const halo = createThreatHalo(document.createElement('div'), busOf());
  t.after(() => halo.destroy());
  const p = player(), e = hostile(42, { x: 400, z: 0 });
  e.occupantGeneration = 1;
  const mesh = { visible: true, position: { x: 450, z: 0 }, userData: { presentationOccupantGeneration: 1 } };
  const state = { tick: 5, playerId: p.id, entityList: [p, e, e], world: { frameOrigin: { x: 50, z: 0 } },
    render: { meshes: new Map([[e.id, mesh]]) } };
  const frame = createScreenProjectionMemo(), calls = [], scratch = {};
  let turn = 1;
  const project = point => {
    calls.push(point.x);
    return Object.assign(scratch, { x: 640 + turn * point.x * 2, y: 360, onScreen: false });
  };
  const paint = () => halo.update(p, state, project, null, false, null, null, frame);
  const warning = (offset = 0) => projectPresentedHudAnchor(state, frame, e, {}, {}, offset);
  frame.begin(project, state);
  const first = warning();
  paint();
  assert.deepEqual(calls, [500]);
  assert.deepEqual(arcs(halo).map(a => a.edge), ['right']);
  warning(20);
  warning(35);
  assert.equal(first.x, 1640);
  assert.equal(warning().x, 1640);
  assert.deepEqual(calls, [500, 520, 535]);
  state.world.frameOrigin.x += 100;
  mesh.position.x -= 100;
  paint();
  assert.deepEqual(calls, [500, 520, 535, 500]);
  e.occupantGeneration = mesh.userData.presentationOccupantGeneration = 2;
  paint();
  assert.equal(calls.length, 5, 'a new occupant at the same point owns a fresh sample');
  assert.equal(arcs(halo)[0].generation, 2);
  turn = -1;
  frame.begin(project, state);
  paint();
  assert.equal(warning().x, -360);
  assert.equal(arcs(halo)[0].edge, 'left');
  assert.equal(calls.length, 6);
  frame.end();
});
