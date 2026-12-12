// SHIFT-62 (Lost signal): a failed hail names the last confirmed callsign for
// that target id; a contact never identified keeps today's generic refusal.
// Driven through the live route: scanner.init + bus `contactHail:request`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { scanner } from '../src/systems/scanner.js';
import { callsign } from '../src/data/contactHail.js';

function patrol(id = 2) {
  return { id, type: 'ship', alive: true, team: 2, occupantGeneration: 10,
    pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 },
    data: { trafficRole: 'patrol', callsign: 'CONCORD SEVEN',
      ai: { passive: true, lawful: true, spawnContext: 'patrol' } } };
}

function rig(target) {
  const player = { id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, data: {} };
  const entities = new Map([[player.id, player]]);
  if (target) entities.set(target.id, target);
  const state = { mode: 'flight', tick: 600, simTime: 10, meta: { seed: 4242 },
    playerId: player.id,
    player: { targetId: target ? target.id : 'ghost-1', heat: 0, credits: 500 },
    input: { actions: {} }, ui: { docked: false },
    entities, entityList: [...entities.values()],
    world: { currentSectorId: 'sector_shift62' }, factions: {},
    pirateParley: { squads: {} } };
  const bus = createBus();
  const offers = [], toasts = [];
  bus.on('contactHail:offer', (e) => offers.push(e));
  bus.on('toast', (e) => toasts.push(e));
  const system = Object.create(scanner);
  system.init({ state, bus });
  return { state, bus, system, offers, toasts, target };
}

test('the callsign reader is exported and reads the authored callsign', () => {
  assert.equal(callsign(patrol(), 4242), 'CONCORD SEVEN');
});

test('identified contact, then gone: the failed hail carries its callsign', () => {
  const h = rig(patrol());
  try {
    h.bus.emit('contactHail:request', { targetId: h.target.id });
    assert.equal(h.offers.length, 1, 'the first hail connects and identifies the contact');
    assert.match(h.offers[0].lines[0], /CONCORD SEVEN/);

    // The ship is gone from the world; the lock still points at its id.
    h.state.entities.delete(h.target.id);
    h.state.entityList = h.state.entityList.filter((e) => e.id !== h.target.id);
    h.bus.emit('contactHail:request', { targetId: h.target.id });

    assert.equal(h.offers.length, 1, 'no fabricated reply: still exactly one offer');
    assert.equal(h.toasts.at(-1).text, 'No answer from CONCORD SEVEN — no contact to hail');
  } finally { h.system.destroy(); }
});

test('never-identified contact keeps the generic refusal', () => {
  const h = rig(null);
  try {
    assert.equal(h.state.player.targetId, 'ghost-1');
    h.bus.emit('contactHail:request', { targetId: 'ghost-1' });
    assert.equal(h.offers.length, 0);
    assert.equal(h.toasts.at(-1).text, 'No contact to hail');
  } finally { h.system.destroy(); }
});

test('a dead contact still holding its callsign is named at refusal time', () => {
  const dead = patrol(3);
  dead.alive = false;
  const h = rig(dead);
  try {
    h.bus.emit('contactHail:request', { targetId: dead.id });
    assert.equal(h.offers.length, 0);
    assert.equal(h.toasts.at(-1).text, 'No answer — CONCORD SEVEN is gone');
  } finally { h.system.destroy(); }
});

test('a dead contact with no callsign keeps the generic wording', () => {
  const dead = { id: 4, type: 'ship', alive: false, pos: { x: 20, z: 0 }, data: {} };
  const h = rig(dead);
  try {
    h.bus.emit('contactHail:request', { targetId: 4 });
    assert.equal(h.offers.length, 0);
    assert.equal(h.toasts.at(-1).text, 'No answer — that contact is gone');
  } finally { h.system.destroy(); }
});
