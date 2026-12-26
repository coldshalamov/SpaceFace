// The Line is the game's first lesson: a new pilot flies at the nearest pebble and presses the Line
// key with the mouse wherever it happens to be. The press must take something. (Issue #1352: in
// round one a real-GPU tester pressed it for a minute and got zero latches.)
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DT = 1 / 60;

function ship() {
  return { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 16, maxSpeed: 218, flags: {}, data: {} };
}
function pebble(id, x, z, mass = 12, radius = 12) {
  return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 },
    radius, mass, collides: true, data: {} };
}
function station(id, x, z) {
  return { id, type: 'station', team: 0, alive: true, pos: { x, z }, vel: { x: 0, z: 0 },
    radius: 60, mass: 90000, collides: true, data: {} };
}

function harness(contacts, { aimWorld, aimIntentActive = true, rot = 0 } = {}) {
  const p = ship();
  p.rot = rot;
  // The production pointer always carries its canvas pick (commit 04404ae96b,
  // "Tag the reachable body nearest the mouse when F has no direct hit"): a
  // miss is pickId:null, not a missing key. Mirror that shape here.
  if (aimWorld && !('pickId' in aimWorld)) {
    const picked = contacts.find((e) => e.pos.x === aimWorld.x && e.pos.z === aimWorld.z);
    aimWorld = { ...aimWorld, pickId: picked ? picked.id : null, pickGeneration: null };
  }
  const entityList = [p, ...contacts];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight', simTime: 1, tick: 60, playerId: p.id,
    player: { heat: 0, targetId: null,
      tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' } },
    entities, entityList,
    input: { aimWorld, aimIntentActive, aimAngle: 0, actions: { tetherFire: false, tetherCut: false, reelDelta: 0 } },
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 },
    combat: null,
  };
  ensureCombatState(state);
  const bus = createBus();
  const events = { latched: [], denied: [] };
  bus.on('tether:latched', (e) => events.latched.push(JSON.parse(JSON.stringify(e))));
  bus.on('tether:latchDenied', (e) => events.denied.push(JSON.parse(JSON.stringify(e))));
  const catalog = createCombatCatalog();
  const helpers = {
    combatPhysics: {
      createAttachment: (i) => ({ id: i.attachmentId, attachmentId: i.attachmentId, ownerId: i.ownerId, targetId: i.targetId }),
      cutAttachment: () => true, setAttachmentReel: () => true, getAttachmentTelemetry: () => null,
    },
  };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = { get: (n) => (n === 'actions' || n === 'combat' ? { kernel } : null) };
  const system = Object.assign({}, tetherGameplay);
  system.init({ state, bus, helpers, registry });
  return { state, events, system };
}

function settle(h, ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    buildStepSpatialQuery(h.state);
    h.system.update(DT, h.state);
  }
}
function press(h) {
  h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  h.state.tick += 1; h.state.simTime += DT;
  buildStepSpatialQuery(h.state);
  h.system.update(DT, h.state);
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
}

test('Line takes the pebble closest to the pointer even when the mouse points into empty space', () => {
  const court = [pebble(10, 95, 20), pebble(11, 110, -40), pebble(12, 80, 5), pebble(13, 100, 90)];
  for (const [aimWorld, expected] of [[{ x: -300, z: 0 }, 12], [{ x: 0, z: 300 }, 13], [{ x: 0, z: -250 }, 11]]) {
    const h = harness(court, { aimWorld });
    settle(h);
    press(h);
    assert.equal(h.events.latched.length, 1,
      `aim ${JSON.stringify(aimWorld)}: no latch, denied=${JSON.stringify(h.events.denied)}`);
    assert.equal(h.events.latched[0].targetId, expected, `aim ${JSON.stringify(aimWorld)}: closest pebble to the pointer`);
  }
});

test('Line press with no cursor and the nose turned away takes the nearest pebble', () => {
  const h = harness([pebble(10, 95, 20), pebble(12, 80, 5)], { aimWorld: { x: 0, z: 0 }, aimIntentActive: false, rot: Math.PI });
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12, JSON.stringify(h.events.denied));
});

test('The aimed pebble still wins over a nearer one when the mouse is on it', () => {
  const h = harness([pebble(10, 95, 60), pebble(12, 80, 5)], { aimWorld: { x: 95, z: 60 } });
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 10);
});

test('A pebble in reach beats a huge station when nothing is aimed at', () => {
  const h = harness([station(20, -200, 0), pebble(12, 90, 10)], { aimWorld: { x: 0, z: 300 } });
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12, JSON.stringify(h.events.denied));
});

test('The press shows the pebble it will take before the press', () => {
  const h = harness([pebble(12, 90, 10)], { aimWorld: { x: -300, z: 0 } });
  settle(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, 12);
  assert.equal(h.state.masslineAcquisition.selected.status, 'ready');
});

test('a locked rock in reach beats a nearer pebble when the pointer is inactive', () => {
  const h = harness([pebble(12, 80, 5), pebble(10, 95, 60)], { aimWorld: { x: -300, z: 0 }, aimIntentActive: false });
  h.state.player.targetId = 10; h.state.player.targetKind = 'object';
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 10, JSON.stringify(h.events.denied));
});

test('a Tab-locked hostile is the aim, not the catch: the press still ropes the nearest pebble', () => {
  const wasp = { id: 30, type: 'ship', team: 1, alive: true, pos: { x: 150, z: 20 }, vel: { x: 0, z: 0 }, radius: 12, mass: 80,
    data: { ai: { archetype: 'pirate' }, combat: {} } };
  const h = harness([pebble(12, 80, -70), wasp], { aimWorld: { x: -300, z: 0 } });
  h.state.player.targetId = 30; h.state.player.targetKind = 'hostile';
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12, JSON.stringify(h.events.denied));
});

test('with no lock a roped-nothing press still takes the nearest pebble (the lock does not leak)', () => {
  const h = harness([pebble(12, 80, 5), pebble(10, 95, 60)], { aimWorld: { x: -300, z: 0 } });
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12);
});

test('the Line takes the pebble closest to the pointer while Shift-Tab stays selected', () => {
  const h = harness([pebble(12, 80, 5), pebble(10, 95, 60)], { aimWorld: { x: 80, z: 5 } });
  h.state.player.targetId = 10; h.state.player.targetKind = 'object';
  settle(h);
  press(h);
  assert.equal(h.events.latched[0]?.targetId, 12);
  assert.equal(h.state.player.targetId, 10);
});
