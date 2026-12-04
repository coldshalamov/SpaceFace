import assert from 'node:assert/strict';
import test from 'node:test';

import { createAttachmentService } from '../src/combat/attachments.js';
import { noteAttachmentRosterChanged } from '../src/combat/runtime.js';

test('broken attachment history stays bounded during a long tether session', () => {
  const state = {
    tick: 0,
    combat: {
      attachments: { nextId: 1, byId: {} },
    },
  };
  const service = createAttachmentService({
    state,
    catalog: { attachments: new Map([['fixture', { id: 'fixture', cues: {} }]]) },
    helpers: { combatPhysics: { cutAttachment: () => true } },
    bus: null,
  });

  for (let i = 0; i < 192; i++) {
    state.tick = i;
    const attachment = {
      id: `att_${String(i + 1).padStart(6, '0')}`,
      defId: 'fixture',
      ownerId: 'player',
      targetId: `target_${i}`,
      state: 'active',
      physicsHandle: i,
      lastTension: 0,
      lastImpulse: 0,
    };
    state.combat.attachments.byId[attachment.id] = attachment;
    assert.equal(service.breakAttachment(attachment, 'test').ok, true);
  }

  assert.ok(
    Object.keys(state.combat.attachments.byId).length <= 128,
    'completed tether records must not grow without bound',
  );
});

test('active Line work reuses the roster without visiting broken history', () => {
  const rows = Object.fromEntries(Array.from({ length: 128 }, (_, i) => {
    const id = `broken_${i}`;
    return [id, { id, ownerId: 'player', state: 'broken', brokenTick: i }];
  }));
  const live = { id: 'live', defId: 'fixture', ownerId: 'player', targetId: 'rock', state: 'active' };
  rows[live.id] = live;
  let enumerations = 0;
  const attachments = {
    revision: 1,
    byId: new Proxy(rows, { ownKeys(target) { enumerations++; return Reflect.ownKeys(target); } }),
  };
  const entities = new Map([
    ['player', { id: 'player', alive: true }],
    ['rock', { id: 'rock', alive: true }],
  ]);
  const state = { tick: 128, entities, combat: { attachments } };
  const service = createAttachmentService({
    state,
    catalog: { attachments: new Map([['fixture', { id: 'fixture', cues: {} }]]) },
    helpers: { combatPhysics: { createAttachment() {}, cutAttachment() {}, getAttachmentTelemetry: () => ({}) } },
    bus: { emit(kind) {
      if (kind === 'tether:broken') assert.deepEqual(service.listForEntity('player'), []);
    } },
  });

  assert.deepEqual(service.listForEntity('player'), [live]);
  assert.equal(service.listForEntity('player', false).length, 129);
  for (let step = 0; step < 3; step++) {
    state.tick++;
    service.reconcilePhysics();
    service.updateTelemetryAndBreak();
  }
  assert.equal(enumerations, 1, 'reconcile and telemetry reuse the active roster over multiple steps');

  assert.equal(service.breakAttachment(live, 'test').ok, true);
  assert.equal(service.listForEntity('player', false).length, 128);
  const restored = { ...live, id: 'restored', state: 'active' };
  rows[restored.id] = restored;
  noteAttachmentRosterChanged(attachments);
  assert.deepEqual(service.listForEntity('player'), [restored]);

  const facade = createAttachmentService({ state, simLane: 'worker' });
  assert.deepEqual(facade.listForEntity('player'), [restored]);
  // Restore can merge a different ready line into the same host map at the
  // same revision. Keep the authoritative cache off this read-only path.
  delete rows[restored.id];
  rows[live.id] = { ...live, state: 'active' };
  assert.deepEqual(facade.listForEntity('player'), [rows[live.id]]);
});
