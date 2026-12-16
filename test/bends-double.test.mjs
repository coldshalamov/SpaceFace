import test from 'node:test';
import assert from 'node:assert/strict';

import { laneInputWrite } from '../src/core/simLaneCommands.js';
import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { masslineSnares } from '../src/systems/masslineSnares.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DT = 1 / 60;

function ship(id, pos, vel, extra = {}) {
  return {
    id, type: 'ship', team: 1, alive: true, pos: { ...pos }, vel: { ...vel },
    rot: 0, radius: 12, mass: 120, data: { ai: { archetype: 'pirate' }, combat: {} }, ...extra,
  };
}

function stubCombatPhysics() {
  const joints = new Map();
  return {
    createAttachment(input) {
      const h = { id: input.attachmentId, attachmentId: input.attachmentId, ownerId: input.ownerId, targetId: input.targetId };
      joints.set(input.attachmentId, h); return h;
    },
    cutAttachment(input) { joints.delete(input.attachmentId); return true; },
    setAttachmentReel() { return true; },
    getAttachmentTelemetry() { return null; },
    _joints: joints,
  };
}

function buildHarness(bodies) {
  const p = {
    id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 8, mass: 16, maxSpeed: 218, flags: {}, data: { lineHeadId: 'head_coupler' },
  };
  const entityList = [p, ...bodies];
  const state = {
    mode: 'flight', simTime: 10, tick: 600, playerId: 1, rng: () => 0.5,
    player: {
      heat: 0, targetId: null, lineHeadId: 'head_coupler',
      tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' },
    },
    entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    spatialHash: {
      diagnostics: { activeBuckets: 1 },
      queryRadius(x, z, r, out) {
        for (const e of entityList) {
          if (!e || !e.pos || e.alive === false) continue;
          if (Math.hypot(e.pos.x - x, e.pos.z - z) <= r + (e.radius || 0)) out.push(e);
        }
      },
    },
    input: {
      aimWorld: { x: 140, z: 0 }, aimAngle: 0, tetherMode: null,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0 },
    },
    combat: null,
  };
  ensureCombatState(state);
  const bus = createBus();
  const catalog = createCombatCatalog();
  const helpers = { combatPhysics: stubCombatPhysics() };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = { get(name) { return (name === 'actions' || name === 'combat') ? { kernel } : null; } };
  const snares = Object.create(masslineSnares);
  snares.init({ state, bus, helpers, registry });
  const system = Object.create(tetherGameplay);
  system.init({ state, bus, helpers, registry });
  return { state, p, bus, system, attachments, helpers, snares };
}

function tick(h, { fire = false, aim = null, tap = false } = {}) {
  h.state.tick += 1; h.state.simTime += DT;
  if (aim) {
    h.state.input.aimWorld = { ...aim };
    h.state.input.tetherPointer = { ...aim, active: true };
  }
  // A second Rope tap on a live line reaches tetherGameplay as the grammar's cut (owner ruling
  // 2026-12-13: the tap lets go. A Coupler or Clamp can hand off to an explicit lock).
  h.state.input.actions = { tetherFire: fire, tetherCut: tap, reelDelta: 0, ...(tap ? { massline: { cut: true } } : {}) };
  h.system.update(DT, h.state);
  h.attachments.breakOrphans();
  h.snares.update(DT, h.state);
}
const press = (h, aim) => tick(h, { fire: true, aim });
const idle = (h, aim, n = 3) => { for (let i = 0; i < n; i++) tick(h, { aim }); };
const joints = h => [...h.helpers.combatPhysics._joints.values()];

for (const staple of [false, true]) test((staple ? 'Clamp' : 'Coupler') + ' hands a moving pair to one native web and leaves the pilot free', () => {
  const a = ship(2, { x: 140, z: 0 }, { x: 12, z: -4 });
  const b = ship(3, { x: 210, z: 60 }, { x: -6, z: 9 });
  const c = ship(4, { x: 170, z: -70 }, { x: 0, z: 0 });
  const h = buildHarness([a, b, c]);
  if (staple) h.p.data.lineHeadId = 'head_evidence_clamp';
  const signals = [];
  h.bus.on(staple ? 'lineHead:stapled' : 'lineHead:coupled', e => signals.push(e));
  press(h, a.pos);
  idle(h, a.pos);
  const key = h.state.player.tether.attachmentId;
  assert.equal(h.state.player.tether.targetId, a.id);
  const before = [{ ...a.vel }, { ...b.vel }];
  laneInputWrite(h.state, 'player.targetId', b.id);
  tick(h, { aim: b.pos, tap: true });
  assert.equal(signals.length, 1);
  assert.equal(h.state.player.tether.active, false);
  const web = h.attachments.get(key);
  assert.equal(web.defId, 'attachment_snarl');
  assert.equal(web.controlMode, staple ? 'staple' : 'coupler');
  assert.equal(web.restLength, Math.hypot(70, 60));
  assert.deepEqual(joints(h).map(j => [j.ownerId, j.targetId]), [[a.id, b.id]]);
  assert.deepEqual([a.vel, b.vel], before);
  assert.equal(h.snares.serialize().webs.length, 1);
  press(h, c.pos);
  idle(h, c.pos);
  assert.equal(h.state.player.tether.targetId, c.id);
  assert.equal(joints(h).length, 2);
  if (staple) h.state.simTime += 20;
  else b.alive = false;
  tick(h);
  assert.deepEqual(joints(h).map(j => [j.ownerId, j.targetId]), [[1, c.id]]);
});

test('a Coupler releases on hover without creating a new web', () => {
  const a = ship(2, { x: 140, z: 0 }, { x: 5, z: 0 });
  const b = ship(3, { x: 200, z: 40 }, { x: -3, z: 2 });
  const h = buildHarness([a, b]);
  press(h, a.pos);
  tick(h, { aim: b.pos, tap: true });
  assert.equal(h.state.player.tether.active, false);
  assert.equal(joints(h).length, 0);
  assert.equal(h.snares.serialize().webs.length, 0);
});

test('losing a body in the rebound event leaves neither an expiry nor a joint', () => {
  const a = ship(2, { x: 140, z: 0 }, { x: 5, z: 0 });
  const b = ship(3, { x: 200, z: 40 }, { x: -3, z: 2 });
  const h = buildHarness([a, b]);
  press(h, a.pos); idle(h, a.pos);
  h.bus.on('tether:rebound', () => { b.alive = false; });
  laneInputWrite(h.state, 'player.targetId', b.id);
  tick(h, { aim: b.pos, tap: true });
  tick(h);
  assert.equal(joints(h).length, 0);
  assert.equal(h.state.player.tether.active, false);
  assert.equal(h.snares.serialize().webs.length, 0);
});

test('a lost first hull cannot drag a replacement into the web', () => {
  const a = ship(2, { x: 140, z: 0 }, { x: 5, z: 0 });
  const b = ship(3, { x: 200, z: 40 }, { x: -3, z: 2 });
  const h = buildHarness([a, b]);
  press(h, a.pos); idle(h, a.pos);
  a.alive = false;
  idle(h, b.pos, 18);
  press(h, b.pos); idle(h, b.pos);
  assert.deepEqual(joints(h).map(j => [j.ownerId, j.targetId]), [[1, b.id]]);
});
