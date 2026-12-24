// fh2-engine-sim-03: the rope census (rockCore) and the protected-plating set (hullFracture)
// are cached on state.combat.attachments.revision. Every tick the cached answer must equal an
// uncached recomputation, so a wrong invalidation fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRockCoreSystem, lineCensusRebuilds } from '../src/systems/rockCore.js';
import { holdAttachedPlatingLifetimes, protectedPlatingRebuilds } from '../src/systems/hullFracture.js';
import { noteAttachmentRosterChanged } from '../src/combat/runtime.js';

function makeState() {
  const entities = new Map();
  const add = (e) => { entities.set(e.id, e); return e; };
  const state = {
    playerId: 1, entities, mode: 'flight',
    player: { miningTargetId: null, tether: null, remoteMassline: null },
    combat: { attachments: { nextId: 1, byId: {}, revision: 0 } },
  };
  add({ id: 1, type: 'ship', pos: { x: 0, z: 0 }, alive: true });
  for (let id = 10; id < 20; id++) {
    add({ id, type: 'wreck', pos: { x: id, z: 0 }, alive: true, mass: 40 + id, data: { collisionTearOff: true }, ttl: 5 });
  }
  return { state, add };
}
const mkSystem = (state) => {
  const sys = createRockCoreSystem();
  const handlers = new Map();
  sys.init({ state, bus: { on: (n, f) => { handlers.set(n, f); return () => {}; }, emit() {} } });
  return sys;
};
const att = (state, id, row, bump = true) => {
  state.combat.attachments.byId[id] = { state: 'active', defId: 'attachment_massline', ...row };
  if (bump) noteAttachmentRosterChanged(state.combat.attachments);
};

// Reference: the old per-tick walk, uncached.
function referenceRating(state) {
  const out = [];
  for (const a of Object.values(state.combat.attachments.byId)) {
    if (a.state !== 'active') continue;
    const o = a.ownerId === 1 ? a.targetId : a.targetId === 1 ? a.ownerId : null;
    if (o == null) continue;
    const b = state.entities.get(o);
    if (b && b.alive !== false && b.pos) out.push(b);
  }
  let t = 0; for (const b of out) t += b.mass || 0;
  return { ratingT: Math.round(t * 10) / 10, count: out.length };
}
function referenceProtected(state) {
  const s = new Set(); const add = (i) => { if (i != null) s.add(i); };
  add(state.player.miningTargetId);
  if (state.player.tether?.active) { add(state.player.tether.targetId); add(state.player.tether.sourceId); }
  const r = state.player.remoteMassline;
  if (r?.active) { add(r.sourceId); add(r.targetId); add(r.caughtId); }
  for (const a of Object.values(state.combat.attachments.byId)) if (a.state === 'active') { add(a.ownerId); add(a.targetId); }
  return s;
}

test('cached rope rating and protected plating equal the uncached answer over a 600-tick rope fight', () => {
  const { state } = makeState();
  const sys = mkSystem(state);
  for (let tick = 0; tick < 600; tick++) {
    if (tick === 20) att(state, 'a', { ownerId: 1, targetId: 10 });
    if (tick === 60) att(state, 'b', { ownerId: 11, targetId: 1 });
    if (tick >= 140 && tick < 200) state.combat.attachments.byId.a.restLength = 3 + tick; // reel: no bump
    if (tick === 200) { state.combat.attachments.byId.a.state = 'cut'; noteAttachmentRosterChanged(state.combat.attachments); }
    if (tick === 230) att(state, 'c', { ownerId: 1, targetId: 13 });
    if (tick === 260) state.entities.get(11).alive = false; // endpoint dies without a bump
    if (tick === 300) state.entities.get(13).mass = 900;     // mass change without a bump
    if (tick === 320) state.player.miningTargetId = 14;
    if (tick === 340) state.player.tether = { active: true, targetId: 15, sourceId: 1 };
    if (tick === 360) state.player.tether = null;
    if (tick === 380) state.player.remoteMassline = { active: true, sourceId: 16, targetId: 17, caughtId: 18 };
    if (tick === 420) { delete state.combat.attachments.byId.c; noteAttachmentRosterChanged(state.combat.attachments); }
    if (tick === 450) att(state, 'd', { ownerId: 1, targetId: 19 });
    if (tick === 500) state.player.remoteMassline = null;
    sys.update(1 / 60, state);
    const ref = referenceRating(state);
    assert.equal(state.rockCore.ratingT, ref.ratingT, `rating at tick ${tick}`);
    assert.equal(state.rockCore.lineBodies, ref.count, `bodies at tick ${tick}`);
    const ttlBefore = new Map([...state.entities].map(([id, e]) => [id, e.ttl]));
    holdAttachedPlatingLifetimes(state, 1 / 60);
    const ref2 = referenceProtected(state);
    for (const [id, e] of state.entities) {
      const held = ref2.has(id) && e.alive !== false && e.type === 'wreck';
      assert.equal(e.ttl !== ttlBefore.get(id), held, `ttl hold for ${id} at tick ${tick}`);
    }
  }
});

test('the census rebuilds only on create and cut, not on reel or idle ticks', () => {
  const { state } = makeState();
  const sys = mkSystem(state);
  sys.update(1 / 60, state);
  const base = lineCensusRebuilds(state);
  for (let i = 0; i < 50; i++) sys.update(1 / 60, state);
  assert.equal(lineCensusRebuilds(state), base, 'idle ticks reuse the census');
  att(state, 'a', { ownerId: 1, targetId: 10 });
  for (let i = 0; i < 50; i++) { state.combat.attachments.byId.a.restLength = i; sys.update(1 / 60, state); }
  assert.equal(lineCensusRebuilds(state), base + 1, 'create rebuilds once; reel does not');
  state.combat.attachments.byId.a.state = 'cut'; noteAttachmentRosterChanged(state.combat.attachments);
  for (let i = 0; i < 10; i++) sys.update(1 / 60, state);
  assert.equal(lineCensusRebuilds(state), base + 2, 'cut rebuilds once');
  assert.equal(state.rockCore.lineBodies, 0);
});

test('an NPC tow plus a player line holds plating TTL, and cutting resumes decay', () => {
  const { state } = makeState();
  att(state, 'npc', { ownerId: 11, targetId: 12 });
  const ttl = (id) => state.entities.get(id).ttl;
  holdAttachedPlatingLifetimes(state, 1 / 60);
  assert.ok(ttl(11) > 5 && ttl(12) > 5, 'NPC tow endpoints held');
  assert.equal(ttl(13), 5, 'unroped plating decays');
  state.combat.attachments.byId.npc.state = 'cut'; noteAttachmentRosterChanged(state.combat.attachments);
  const before = protectedPlatingRebuilds(state);
  const held = ttl(11);
  holdAttachedPlatingLifetimes(state, 1 / 60);
  assert.equal(ttl(11), held, 'cut tow no longer held');
  for (let i = 0; i < 20; i++) holdAttachedPlatingLifetimes(state, 1 / 60);
  assert.equal(protectedPlatingRebuilds(state), before + 1, 'set rebuilt once after the cut, then reused');
});

// The real attachment service: rebind and transfer move endpoints in place, so they must bump
// the revision or the cached census / protected set keep the old endpoint.
async function realService() {
  const { createAttachmentService } = await import('../src/combat/attachments.js');
  const { createCombatCatalog, ensureCombatState } = await import('../src/combat/runtime.js');
  const def = {
    id: 'attachment_massline', version: 1, sourceSocketTags: ['tether'], targetSocketTags: ['tether'],
    ownership: { policy: 'initiator', transferable: true },
    break: { maxTension: 500, maxImpulse: 250, graceTicks: 1 },
    spring: { K: 120, zeta: 0.8, captureS: 0.25 }, limits: { maxPerOwner: 4 },
    cues: { created: 'combat.attachment.created', broken: 'combat.attachment.broken' },
  };
  const ent = (id, type, x) => ({ id, type, alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 50, data: { collisionTearOff: true }, ttl: 5 });
  const list = [ent(1, 'ship', 0), ent(2, 'wreck', 60), ent(3, 'wreck', 90), ent(4, 'ship', 20)];
  const state = { tick: 5, simTime: 0.1, playerId: 1, mode: 'flight', entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    player: { miningTargetId: null, tether: null, remoteMassline: null } };
  ensureCombatState(state);
  const physics = { createAttachment: () => ({ id: 'j' }), cutAttachment: () => true, getAttachmentTelemetry: () => ({ tension: 0, impulse: 0, yank: 0 }), setAttachmentReel: () => true };
  const service = createAttachmentService({ state, catalog: createCombatCatalog({ attachments: [def] }), helpers: { combatPhysics: physics }, bus: { emit() {} } });
  return { state, service, physics };
}

test('before solving, probe NPC joint presence but keep the player line sample', async () => {
  const { state, service, physics } = await realService();
  const pilot = service.create({ defId: 'attachment_massline', ownerId: 1, targetId: 2 }).attachment;
  const tow = service.create({ defId: 'attachment_massline', ownerId: 4, targetId: 3 }).attachment;
  const joints = new Set([pilot.id, tow.id]), reads = [];
  physics.hasAttachment = id => joints.has(id);
  physics.getAttachmentTelemetry = ({ attachmentId }) => {
    reads.push(attachmentId);
    return joints.has(attachmentId) ? { tension: 3, impulse: 1, yank: 0 } : null;
  };
  service.reconcilePhysics(true);
  assert.deepEqual(reads, [pilot.id]);
  assert.equal(service.solvedTelemetry(pilot.id).tension, 3);
  service.reconcilePhysics();
  service.updateTelemetryAndBreak();
  assert.deepEqual(reads, [pilot.id, pilot.id, tow.id]);
  assert.equal(tow.lastTension, 3);
  state.tick++;
  joints.delete(tow.id);
  assert.equal(service.reconcilePhysics(true).recreated, 1, 'a missing joint is rebuilt before motion');
});

test('rebind and transfer keep the cached rope rating and plating set correct', async () => {
  const { state, service } = await realService();
  const sys = mkSystem(state);
  const made = service.create({ defId: 'attachment_massline', ownerId: 1, targetId: 2 });
  assert.equal(made.ok, true);
  const check = (label) => {
    sys.update(1 / 60, state);
    const ref = referenceRating(state);
    assert.equal(state.rockCore.ratingT, ref.ratingT, `rating ${label}`);
    assert.equal(state.rockCore.lineBodies, ref.count, `bodies ${label}`);
    const before = new Map([...state.entities].map(([id, e]) => [id, e.ttl]));
    holdAttachedPlatingLifetimes(state, 1 / 60);
    const prot = referenceProtected(state);
    for (const [id, e] of state.entities) {
      assert.ok(service.findActiveForEntity(e) === (service.listForEntity(id)[0] ?? null),
        `line endpoint ${id} ${label}`);
      assert.equal(e.ttl !== before.get(id), prot.has(id) && e.type === 'wreck', `ttl hold ${id} ${label}`);
    }
  };
  check('after create');
  const r = service.rebind(made.attachment.id, 1, { targetId: 3 });
  assert.equal(r.ok, true, r.reason);
  check('after rebind');
  const t = service.transfer(made.attachment.id, 1, 4);
  assert.equal(t.ok, true, t.reason);
  check('after transfer');
});
