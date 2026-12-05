// Wave G4 — one edge mark for a shooter outside the frame.
// The side matches the attacker's quadrant. An in-frame attacker gets none.
// The mark dies with the hostile. Projectiles do not each grow a mark.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createThreatHalo,
  hostileCanShoot,
  offscreenShooterMarker,
  teachLaneRect,
} from '../src/ui/threatHalo.js';

test('G4 quadrant sides, and in-frame or unarmed shooters get no mark', () => {
  const frame = { frameWidth: 1280, frameHeight: 720 };
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: true, onScreen: false, screenX: 2000, screenY: 360, ...frame,
  }).side, 'right');
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: true, onScreen: false, screenX: -400, screenY: 360, ...frame,
  }).side, 'left');
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: true, onScreen: false, screenX: 640, screenY: -200, ...frame,
  }).side, 'top');
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: true, onScreen: false, screenX: 640, screenY: 1400, ...frame,
  }).side, 'bottom');
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: true, onScreen: true, screenX: 2000, screenY: 360, ...frame,
  }), null);
  assert.equal(offscreenShooterMarker({
    alive: false, canShoot: true, onScreen: false, screenX: 2000, screenY: 360, ...frame,
  }), null);
  assert.equal(offscreenShooterMarker({
    alive: true, canShoot: false, onScreen: false, screenX: 2000, screenY: 360, ...frame,
  }), null);
});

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
      appendChild(child) {
        this.children.push(child);
        child.parentNode = this;
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
      },
    };
    elements.push(el);
    return el;
  };
  return { elements, document: { createElement: fakeElement } };
}

function arcSlots(mock) {
  return mock.elements.filter((el) => String(el.className).includes('sf-threat-halo__slot--arc'));
}

function visibleArcs(mock) {
  return arcSlots(mock).filter((el) => el.style.display === 'block');
}

test('G4 places one marker on the shooter quadrant and none for an in-frame or dead attacker', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'));
    const player = { id: 'player', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const shooter = {
      id: 'raider', type: 'ship', team: 1, alive: true,
      pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'] },
    };
    const bolts = [1, 2].map((n) => ({
      id: 'bolt-' + n, type: 'projectile', alive: true,
      pos: { x: 400 + n * 40, z: 20 }, vel: { x: -10, z: 0 },
      data: { kind: 'bolt' },
    }));
    const state = { tick: 10, simTime: 10 / 60, playerId: player.id, entityList: [player, shooter, ...bolts] };
    const offRight = (world, out) => {
      out.x = 640 + world.x;
      out.y = 360;
      out.onScreen = false;
      return out;
    };
    const realPerf = globalThis.performance;
    const t0 = realPerf.now();
    halo.update(player, state, offRight);
    const marks = visibleArcs(mock);
    assert.equal(marks.length, 1, 'one marker for the shooter, not one per bolt');
    assert.equal(marks[0].attributes['data-entity-id'], 'raider');
    assert.equal(marks[0].attributes['data-edge'], 'right');
    assert.equal(hostileCanShoot(shooter), true);

    const inFrame = (world, out) => {
      out.x = 640;
      out.y = 360;
      out.onScreen = true;
      return out;
    };
    halo.update(player, state, inFrame);
    assert.equal(visibleArcs(mock).length, 0,
      'an in-frame attacker retires immediately, including inside placement grace');
    globalThis.performance = { now: () => t0 + 400 };
    try {
      halo.update(player, state, inFrame);
      assert.equal(visibleArcs(mock).length, 0, 'a sustained in-frame attacker retires its edge mark');

      halo.update(player, state, offRight);
      assert.equal(visibleArcs(mock).length, 1);
      shooter.alive = false;
      halo.update(player, state, offRight);
      assert.equal(visibleArcs(mock).length, 0, 'the mark dies with the hostile');
    } finally {
      globalThis.performance = realPerf;
    }
  } finally {
    globalThis.document = oldDoc;
  }
});

test('G4 places and publishes the submitted local hull pose in its global frame', () => {
  const mock = mockDocument(); const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'));
    const player = { id: 1, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const shooter = { id: 2, occupantGeneration: 17, type: 'ship', alive: true, team: 1,
      pos: { x: 900, z: 0 }, data: { encounter: true, weapons: ['wpn_pulse'] } };
    const root = { visible: true, position: { x: 600, z: 0 } };
    const state = { tick: 10, simTime: 10 / 60, playerId: 1, entityList: [player, shooter],
      world: { frameOrigin: { x: 1000, z: 20 } }, render: { meshes: new Map([[2, root]]) } };
    const project = (world, out) => {
      out.x = world.x; out.y = world.z + 340; out.onScreen = world.x >= 0 && world.x <= 1280;
      out.behind = false; return out;
    };
    halo.update(player, state, project);
    const slot = visibleArcs(mock)[0];
    assert.ok(slot, 'submitted hull at1600 remains offscreen despite the newer sim pose at900');
    const placement = JSON.parse(slot.getAttribute('data-placement-read'));
    assert.equal(placement.id, shooter.id); assert.equal(placement.generation, 17);
    assert.equal(placement.x, 1600); assert.equal(placement.y, 360);
    assert.equal(placement.onScreen, false); assert.equal(placement.tick, state.tick);
    assert.ok(Number.isFinite(placement.at)); assert.ok(placement.expiresAt > placement.at);
    assert.equal(placement.checkedAt, placement.at);
    assert.equal(placement.frame, Number(slot.parentNode.getAttribute('data-placement-frame')));
    root.position.x = 100;
    halo.update(player, state, project);
    assert.equal(visibleArcs(mock).length, 0, 'the submitted hull entering frame retires the marker');
    assert.equal(slot.getAttribute('data-placement-read'), undefined, 'retired slot drops its placement');
    root.visible = false; shooter.pos.x = 1600;
    halo.update(player, state, project);
    assert.equal(JSON.parse(visibleArcs(mock)[0].getAttribute('data-placement-read')).x, 1600,
      'an unavailable/pooled root uses the canonical global simulation anchor');
    halo.destroy();
  } finally { globalThis.document = oldDoc; }
});

test('G4 indexed candidates publish only the canonical live occupant generation', () => {
  const mock = mockDocument(); const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const halo = createThreatHalo(mock.document.createElement('div'));
    const player = { id: 1, type: 'ship', team: 0, alive: true,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const makeShooter = (generation) => ({ id: 450, type: 'ship', team: 1, alive: true,
      occupantGeneration: generation, pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'] } });
    const original = makeShooter(101);
    const state = {
      tick: 10, simTime: 10 / 60, playerId: player.id,
      entities: new Map([[player.id, player], [original.id, original]]),
      entityList: [player, original],
      entityIndex: { __spacefaceEntityIndexV1: true, ships: [original], projectiles: [] },
    };
    const offRight = (world, out) => {
      out.x = 640 + world.x; out.y = 360; out.onScreen = false; out.behind = false; return out;
    };

    halo.update(player, state, offRight);
    let slot = visibleArcs(mock)[0];
    assert.ok(slot, 'a canonical indexed shooter publishes an edge marker');
    assert.equal(JSON.parse(slot.getAttribute('data-placement-read')).generation, 101);

    // Replacing an occupant without changing the list length leaves the derived index pointing
    // at the old object. The bucket is only an ID hint: resolve and publish the current life,
    // never the stale object's pose or a raw-id/null-generation marker.
    const replacement = makeShooter(202);
    state.entities.set(replacement.id, replacement);
    state.entityList[1] = replacement;
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    slot = visibleArcs(mock)[0];
    assert.ok(slot, 'a stale index resolves a current live replacement');
    assert.equal(JSON.parse(slot.getAttribute('data-placement-read')).generation, 202);

    // Once the index carries the current object, its transported generation remains exact too.
    state.entityIndex.ships[0] = replacement;
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    slot = visibleArcs(mock)[0];
    assert.ok(slot);
    assert.equal(JSON.parse(slot.getAttribute('data-placement-read')).generation, 202);

    // A missing generation, dead/non-ship occupant, or friendly replacement is never allowed
    // to turn into a marker merely because the derived bucket still contains the old object.
    state.entityIndex.ships[0] = replacement;
    delete replacement.occupantGeneration;
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    assert.equal(visibleArcs(mock).length, 0, 'a missing canonical generation fails closed');

    const dead = makeShooter(303);
    dead.alive = false;
    state.entities.set(dead.id, dead);
    state.entityIndex.ships[0] = replacement;
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    assert.equal(visibleArcs(mock).length, 0, 'a dead canonical occupant fails closed');

    const wreck = makeShooter(404);
    wreck.type = 'wreck';
    state.entities.set(wreck.id, wreck);
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    assert.equal(visibleArcs(mock).length, 0, 'a type-flipped canonical occupant fails closed');

    const friendly = makeShooter(505);
    friendly.team = 0;
    state.entities.set(friendly.id, friendly);
    state.tick += 1; state.simTime += 1 / 60;
    halo.update(player, state, offRight);
    assert.equal(visibleArcs(mock).length, 0, 'a friendly canonical replacement is not a threat');
    halo.destroy();
  } finally { globalThis.document = oldDoc; }
});

test('L1-14: a left-edge attacker chevron never lands on the round brief card', () => {
  // The Swarm round brief rides the left margin. When a shooter is off-screen west exactly
  // behind the card, its chevron must slide clear — never print under it (the first hit used
  // to come from nowhere). Geometry mirrors the measured card on a 1280x720 frame.
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  const savedRect = { ...teachLaneRect };
  try {
    teachLaneRect.x = 10;
    teachLaneRect.y = 175;
    teachLaneRect.width = 248;
    teachLaneRect.height = 75;
    const halo = createThreatHalo(mock.document.createElement('div'));
    const player = { id: 'player', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
    const shooter = {
      id: 'dart', type: 'ship', team: 1, alive: true,
      pos: { x: -900, z: 40 }, vel: { x: 0, z: 0 },
      data: { encounter: true, weapons: ['wpn_pulse'] },
    };
    const state = { tick: 10, simTime: 10 / 60, playerId: player.id, entityList: [player, shooter] };
    const offLeft = (world, out) => {
      out.x = -400;
      out.y = 110; // bearing crosses the left edge at along ~210 — inside the card, below the context column
      out.onScreen = false;
      return out;
    };
    halo.update(player, state, offLeft);
    const marks = visibleArcs(mock);
    assert.equal(marks.length, 1, 'the shooter still earns its chevron');
    assert.equal(marks[0].attributes['data-edge'], 'left');
    const m = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px/.exec(marks[0].style.transform || '');
    assert.ok(m, 'the marker carries its placement');
    const y = Number(m[2]);
    const cardTop = teachLaneRect.y;
    const cardBottom = teachLaneRect.y + teachLaneRect.height;
    assert.ok(y < cardTop - 10 || y > cardBottom + 10,
      `chevron centre y ${y} clears the card span ${cardTop}..${cardBottom}`);

    // Control: with no card measured the same bearing must NOT clear the card span — proving
    // the reservation, not some other furniture, is what moves the chevron.
    teachLaneRect.x = 0; teachLaneRect.y = 0; teachLaneRect.width = 0; teachLaneRect.height = 0;
    halo.update(player, state, offLeft);
    const bare = visibleArcs(mock);
    assert.equal(bare.length, 1);
    const mb = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px/.exec(bare[0].style.transform || '');
    const yBare = Number(mb[2]);
    assert.ok(yBare >= 175 - 10 && yBare <= 250 + 10,
      `control: without the reservation the chevron stays in the card span (y ${yBare})`);
    assert.notEqual(y, yBare, 'the reservation is what moves the chevron');
    halo.destroy();
  } finally {
    teachLaneRect.x = savedRect.x;
    teachLaneRect.y = savedRect.y;
    teachLaneRect.width = savedRect.width;
    teachLaneRect.height = savedRect.height;
    globalThis.document = oldDoc;
  }
});
