import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { classifyImpactResponsibility } from '../src/combat/killCausality.js';
import { readAssistChain, readRecentImpulseProvenance, holdImpulseProvenance,
  readRecentImpulseProvenanceHistory } from '../src/combat/impulseKernel.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { applyFeatureConfigToMaps, PRODUCTION_FEATURES, restoreFeatureMaps,
  snapshotFeatureMaps } from '../src/data/featureFlags.js';

const DT = 1 / 60;
function hull(id, x, hp = 1500) {
  return {
    id, occupantGeneration: 1, type: 'ship', team: id === 1 ? 0 : 1, isPlayer: id === 1,
    factionId: id === 1 ? 'pilot' : 'raiders', alive: true, collides: true,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 4, mass: 16,
    hull: hp, hullMax: hp, armorHp: 0, armorMax: 0, armorFlat: 0, shield: 0, shieldMax: 0,
    cap: 100, capMax: 100, capRegen: 5, lastDamageT: -1e9, flags: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 4, inertiaY: 128,
      shape: 'ball', material: 'ship', ccd: true },
    data: { derived: { damageReductionMult: 1 }, combatProfileId: 'combat_profile_standard_ship',
      intent: { fire: false, moveX: 0, moveZ: 0 } },
  };
}

async function train(t, speed, ids = [2, 3, 4], ram = false) {
  const previous = snapshotFeatureMaps();
  t.after(() => restoreFeatureMaps(previous));
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  const player = hull(1, ram ? 0 : -200);
  const a = ram ? player : hull(ids[0], 0), b = hull(ids[1], 20), c = hull(ids[2], 40, 1);
  if (ram) player.flags.boosting = true;
  a.vel.x = speed;
  const entityList = ram ? [a, b, c] : [player, a, b, c];
  const state = { tick: 100, simTime: 100 * DT, mode: 'flight', playerId: player.id,
    entityList, entities: new Map(entityList.map(e => [e.id, e])), meta: { seed: 47 },
    combat: { beams: [], threatTables: new Map() }, run: { kind: 'survival', ruleset: 'swarm' } };
  const bus = createBus(), helpers = { combatPhysics: { applyImpulse: () => true } };
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const kernel = createCombatKernel({ state, bus, helpers, registry: { get: () => null } });
  const tumble = Object.create(tumbleStates), collisions = Object.create(collisionConsequences);
  const producer = Object.assign(Object.create(physics), { bus, _sg02: owner,
    _pairMaterialScratch: {}, _sg02ImpactOptionsScratch: {} });
  const systems = { combat: { kernel }, physics: producer, collisionConsequences: collisions, tumbleStates: tumble };
  const registry = { get: key => systems[key] };
  producer.registry = registry;
  tumble.init({ state, bus, registry, helpers });
  collisions.init({ state, bus, registry, helpers });
  const kills = [], contacts = [], consequences = [];
  bus.on('combat:collisionConsequence', e => consequences.push(e));
  bus.on('entity:killed', e => kills.push(e));
  bus.on('physics:impact', e => contacts.push([e.aId, e.bId, e.preSolveClosingSpeed]));
  owner.syncFromEntities(entityList);
  if (!ram) bus.emit('massline:throw', { releaseId: 'massline:throw:100:' + a.id, payloadId: a.id,
    payloadSpeed: speed, mode: 'snap', tick: state.tick, time: state.simTime, exitAngle: 0 });
  const step = () => {
    state.tick++;
    state.simTime = state.tick * DT;
    kernel.prePhysics(DT);
    tumble.update(DT, state);
    owner.step(DT, state.tick);
    producer._emitSg02ContactImpacts(state);
    bus.flush();
  };
  return { state, a, b, c, step, contacts, kills, consequences };
}

for (const ids of [[2, 3, 4], [4, 3, 2]]) {
  test('a real throw passes through a second hull and pays the terminal contact once, ids ' + ids, async t => {
    const h = await train(t, 135, ids);
    const root = readAssistChain(h.a, h.state);
    assert.equal(root.hops, 0);
    for (let i = 0; i < 45 && !h.kills.length; i++) h.step();
    assert.ok(h.b.vel.x > 8, 'the solver actually launched the middle hull');
    assert.deepEqual(h.kills.map(kill => [kill.id, kill.killerId, kill.impactorId]), [[h.c.id, 1, h.b.id]]);
    const middle = readAssistChain(h.b, h.state), last = readAssistChain(h.c, h.state);
    assert.equal(middle.hops, 1);
    assert.equal(last.hops, 2);
    assert.equal(last.startedTick, root.startedTick);
    assert.equal(last.transferUntilTick, middle.transferUntilTick);
    assert.ok(last.transferEnergy > 0 && last.transferEnergy < middle.transferEnergy);
    assert.equal(readAssistChain(h.a, h.state).hops, 0, 'no echo back onto the first hull');
    const expires = middle.transferUntilTick;
    holdImpulseProvenance(h.b, expires + 600, h.state.tick);
    assert.equal(readRecentImpulseProvenance(h.b, expires + 1, undefined, true), null);
    assert.equal(readRecentImpulseProvenanceHistory(h.b, expires + 1, 900, true).length, 0);
  });
}

test('a slow contact cannot rearm the next hull, even with player custody', async t => {
  const h = await train(t, 12);
  assert.ok(readAssistChain(h.a, h.state), 'the striker has an actual player root');
  for (let i = 0; i < 85; i++) h.step();
  assert.ok(h.contacts.length > 0, 'the solver did produce a contact');
  assert.equal(readAssistChain(h.b, h.state), null);
  assert.equal(readRecentImpulseProvenance(h.b, h.state.tick), null);
  assert.equal(h.b.data.energisedUntil, undefined);
  assert.deepEqual(h.kills, []);
});

test('a boosted ram is direct only on the first hull, then the middle hull is the impactor', async t => {
  const h = await train(t, 135, [1, 3, 4], true);
  for (let i = 0; i < 45 && !h.kills.length; i++) h.step();
  assert.deepEqual(h.kills.map(k => [k.id, k.killerId, k.impactorId]), [[h.c.id, 1, h.b.id]]);
  const terminal = h.consequences.find(event => event.targetId === h.c.id);
  assert.equal(terminal.provenance.tag, 'chain_impact');
  assert.equal(classifyImpactResponsibility({ ...terminal.provenance, playerId: 1,
    impactTick: terminal.tick }).class, 'indirect');
});
