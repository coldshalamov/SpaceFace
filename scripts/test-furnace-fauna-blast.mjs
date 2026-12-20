#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { schedulePhysicalBlast, queryPhysicalBodies, deliverPhysicalImpulse, tickPhysicalEffects } from '../src/combat/physicalEffects.js';
import * as geometry from '../src/combat/pylonShieldGeometry.js';

const entity = (id, type, extra = {}) => ({ id, type, alive: true, pos: { x: 0, z: 0 }, radius: 4, ...extra });
function fixture(mode = 'index') {
  const mite = entity(2, 'fauna', { physicsBody: false, collides: false, hull: 60, species: 'suture_mite' });
  const rejected = entity(3, 'fauna', { physicsBody: false, collides: false, species: 'other' });
  const ship = entity(4, 'ship');
  const cargo = entity(5, 'payload', { collides: false });
  const far = entity(6, 'fauna', { physicsBody: false, species: 'suture_mite', pos: { x: 1000, z: 0 } });
  const dead = entity(7, 'fauna', { physicsBody: false, species: 'suture_mite', alive: false });
  // Duplicate rows must not produce a second hit through either discovery path.
  const entities = [mite, rejected, ship, ship, cargo, far, dead];
  const state = { tick: 1, entities: new Map(entities.map(e => [e.id, e])), entityList: entities };
  if (mode === 'index' || mode === 'unready') state.entityIndex = { __spacefaceEntityIndexV1: true, ready: mode !== 'unready', fauna: mode === 'unready' ? [] : [mite, mite, rejected, far, dead], pickups: [], wrecks: [], payloads: [cargo, cargo], mines: [] };
  if (mode !== 'fallback') buildStepSpatialQuery(state);
  return { state, mite, ship, cargo };
}
const acceptsMite = e => e.type === 'fauna' && e.species === 'suture_mite';
function blast(f, predicate) {
  const hits = [];
  schedulePhysicalBlast(f.state, { center: { x: 0, z: 0 }, radius: 96, alsoEligible: predicate, onBody: e => hits.push(e.id) });
  tickPhysicalEffects(f.state, 1 / 60);
  return hits;
}
for (const mode of ['index', 'unready', 'absent-index', 'fallback']) {
  assert.deepEqual(blast(fixture(mode), acceptsMite), [2, 4, 5], mode + ': approved fauna and ordinary bodies exactly once');
  assert.deepEqual(blast(fixture(mode)), [4, 5], mode + ': ordinary effects unchanged');
  assert.deepEqual(blast(fixture(mode), () => false), [4, 5], mode + ': rejected predicate');
  const f = fixture(mode);
  const bodies = queryPhysicalBodies(f.state, { x: 0, z: 0 }, 96, {}, []);
  assert.deepEqual(Array.from(bodies, e => e.id), [4, 5], mode + ': no body eligibility widening');
  const optedIn = queryPhysicalBodies(f.state, { x: 0, z: 0 }, 96, {}, [], { alsoEligible: acceptsMite });
  assert.deepEqual(optedIn.map(e => e.id), [2, 4, 5], mode + ': only explicit recipients join the query');
  assert.equal(deliverPhysicalImpulse(f.state, f.mite, { x: 420, z: 0 }), false, mode + ': kinematic fauna not shoved');
  const exclusions = [];
  schedulePhysicalBlast(f.state, { center: { x: 0, z: 0 }, radius: 96, alsoEligible: acceptsMite, excludeId: 2, onBody: e => exclusions.push(e.id) });
  assert.deepEqual(exclusions, [4, 5], mode + ': exclusion survives supplemental lane');
  const contained = [];
  schedulePhysicalBlast(f.state, { center: { x: 0, z: 0 }, radius: 96, alsoEligible: acceptsMite, contains: e => e.id === 2, onBody: e => contained.push(e.id) });
  assert.deepEqual(contained, [2], mode + ': contains applies to supplemental lane');
}
console.log('PASS: indexed/true-unready/absent-index/fallback parity; no opt-in and rejected-species negatives; dead/range/exclusion/contains; dedup; unchanged craft/cargo; no kinematic shove.');

{
  const { state, mite } = fixture();
  state.playerId = 1;
  state.settings = { gameplay: { difficulty: 'veteran' } };
  state.entities.set(1, entity(1, 'ship', { team: 0 }));
  mite.team = 1;
  mite.hullMax = mite.hull;
  let kills = 0;
  const router = createDamageRouter({ state, bus: createBus(), catalog: createCombatCatalog(), helpers: {} },
    { schedule() {} }, { onKill(target) { kills++; target.alive = false; } });
  for (const expectedHull of [30, 0]) {
    schedulePhysicalBlast(state, {
      center: { x: 0, z: 0 }, radius: 96, alsoEligible: acceptsMite,
      onBody(target) {
        if (target !== mite) return;
        const packet = scalarHitToDamagePacket({ damage: 30, damageType: 'explosive', subsystemShare: 0 });
        packet.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
        const result = router({ attackerId: 1, targetId: mite.id, packet, origin: { kind: 'bomb', id: 'bomb_frag' } });
        assert.equal(result.ok, true);
      },
    });
    assert.equal(mite.hull, expectedHull);
  }
  assert.equal(kills, 1);
}
console.log('PASS: scheduled blasts use the damage router: 60 -> 30 -> 0 hull, one lethal callback.');

// Exercise the real shield branch, not just its no-panel early-out. A delayed
// attributed blast cannot reach fauna across a live panel; recycled endpoints
// invalidate that panel and must not continue protecting the same numeric ids.
for (const recycled of [false, true]) {
  const f = fixture(); f.mite.pos.x = 40;
  const panel = geometry.makePanel(20, -40, 20, 40, 1);
  const a = entity(10, 'pylon', {occupantGeneration: 'a'});
  const b = entity(11, 'pylon', {occupantGeneration: recycled ? 'replacement' : 'b'});
  f.state.entities.set(a.id, a); f.state.entities.set(b.id, b);
  f.state.shieldPylons = {schemaVersion: 1, blocking: 1, inbox: [], pairs: [{
    id: 'test-panel', state: 'active', energy: 1000, pending: 0,
    a: {id: 10, life: 'a'}, b: {id: 11, life: 'b'}, ownerId: 10,
    panel, bounds: geometry.panelBounds(panel),
  }]};
  const reached = [];
  schedulePhysicalBlast(f.state, {center: {x: 0, z: 0}, radius: 96,
    alsoEligible: acceptsMite, payload: {sourceId: 99, damage: 30},
    onBody: body => reached.push(body.id)});
  tickPhysicalEffects(f.state, 1 / 60);
  assert.equal(reached.includes(2), recycled);
  assert.equal(f.state.shieldPylons.inbox.length, recycled ? 0 : 1);
}
console.log('PASS: actual shield geometry blocks attributed fauna blast; recycled endpoint generation removes protection.');
