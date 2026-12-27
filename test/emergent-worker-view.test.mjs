import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { applyDomainPathUpdate } from '../src/sim/runtime/simFacade.js';
import { ensureEmergent, launchEmergent, setEmergentRay, tickEmergent } from '../src/systems/emergentPrimitives.js';
import { emergentPicture, emergentWeaponByKind } from '../src/data/emergentPrimitives.js';
import { EmergentPayloadPresentation } from '../src/render/forceLanguage/emergentPayloadPresentation.js';
import { createEmergentPrimitivePools } from '../src/render/forceLanguage/emergentPrimitivePools.js';
import { hullBurstFieldRecord } from '../src/render/forceLanguage/hullBurstField.js';

function fixture() {
  const pilot = { id: 9, radius: 5, alive: true, pos: { x: 0, y: 25, z: 0 }, rot: 0, pitch: 0.4,
    vel: { x: 0, y: 0, z: 0 }, data: { derived: { hullBurstKind: 'lance', hullBurstRank: 1 } } };
  const state = { tick: 2, simTime: 0.05, entities: new Map([[9, pilot]]), entityList: [pilot],
    input: {}, mode: 'flight', player: {}, playerId: 9 };
  const world = ensureEmergent(state);
  const d = createDomainDiffer(), domains = new Map();
  const page = { playerId: 9, entities: state.entities, settings: {} };
  function publish() {
    const { updates } = d.diff(state, state.tick);
    for (const u of updates) applyDomainPathUpdate(domains, structuredClone(u));
    page.simTime = state.simTime;
    for (const key of ['emergent', 'massSeed', 'hullBurst']) page[key] = domains.get(key);
    return updates.filter(u => u.segs[0] === 'emergent');
  }
  function step() {
    state.tick++;
    state.simTime += 1 / 60;
    tickEmergent(state, 1 / 60, {});
    return publish();
  }
  publish();
  return { pilot, state, world, page, domains, step };
}

test('one Arc Caster round crosses every worker step, draws in flight and retires without a pool dump', () => {
  const { world, page, step } = fixture();
  const view = new EmergentPayloadPresentation(new THREE.Scene(), { toLocal: (x, z, out) => Object.assign(out, { x, z }) });
  try {
    assert.equal(step().length, 0, 'dormant pool stays off the wire');
    const shot = world.projectiles[92];
    Object.assign(shot, { alive: true, kind: 'arc_caster', x: 12, y: 122, z: 5, vx: 240, vy: -14, vz: 8, age: 0,
      life: 1, ownerId: 9, ignoreId: 9 });
    world.projectileLive = 1;
    world.hot = true;
    for (let k = 0; k < 4; k++) {
      const edits = step();
      assert.equal(edits.length, 1);
      assert.ok(edits[0].bytes < 300);
      const p = emergentPicture(page);
      assert.deepEqual(Object.keys(p).sort(), ['hot', 'projectiles']);
      assert.equal(p.projectiles.length, 1);
      assert.equal(p.projectiles[0].x, 16 + 4 * k);
      view.update(1 / 60, page);
      const mesh = view.meshes.get('arc_caster');
      assert.equal(mesh.count, 1);
      assert.equal(mesh.instanceMatrix.array[12], shot.x);
      assert.ok(Math.abs(mesh.instanceMatrix.array[13] - (shot.y + 1.5)) < 0.0001);
      assert.ok(mesh.instanceMatrix.array[1] < 0);
    }
    shot.life = 0;
    step();
    assert.equal(emergentPicture(page).hot, false);
    view.update(1 / 60, page);
    assert.equal(view.meshes.get('arc_caster').count, 0);
    assert.equal(step().length, 0);
  } finally { view.dispose(); }
});

test('vertical discharges retain both heights, separate repeated layers, and use the published lifetime', () => {
  const { world, page, step } = fixture();
  const pools = createEmergentPrimitivePools();
  try {
    world.flashes.push({ kind: 'arc', x: 5, y: 12, z: 7, x2: 5, y2: 42, z2: 7, ttl: 0.19, scale: 1 },
      { kind: 'arc', x: 5, y: 112, z: 7, x2: 5, y2: 142, z2: 7, ttl: 0.16, scale: 1 });
    world.prisms.push({ x: 2, y: 20, z: 7, radius: 12, yaw: 0.4, life: 3 });
    step();
    const p = emergentPicture(page);
    assert.equal(p.presentation.length, 3);
    assert.equal(p.presentation[0].ttl, world.flashes[0].ttl);
    assert.equal(p.presentation[2].life, world.prisms[0].life);
    assert.equal(pools.update(page).arcs, 2);
    const m = pools.arcs.instanceMatrix.array;
    assert.ok(Math.abs(m[1] - 30) < 0.001);
    assert.equal(m[13], 27.5);
    assert.equal(m[29], 127.5);
    assert.ok(Math.abs(pools.prisms.instanceMatrix.array[13] - 20.6) < 0.001);
  } finally { pools.dispose(); }
});

test('dormant hardware carries first endpoint only, and a fresh round does not leak the proc graph', () => {
  const { world, page, state, pilot, step } = fixture();
  world.owners[9] = { grav: 24, quantum: 7, spent: 40 };
  step();
  assert.equal(emergentPicture(page).owners[9].grav, 24);
  assert.equal(emergentPicture(page).owners[9].spent, undefined);
  world.owners[9].grav = world.owners[9].quantum = null;
  step();
  assert.equal(emergentPicture(page).owners, undefined);
  assert.ok(launchEmergent(state, pilot, emergentWeaponByKind('arc_caster'), 0));
  step();
  assert.equal(emergentPicture(page).projectiles[0].kind, 'arc_caster');
  assert.equal(emergentPicture(page).procWorld, undefined);
});

test('a high thermal shot and its light share the same ray above a lower target', () => {
  const { state, page, pilot, step } = fixture();
  const body = { id: 11, type: 'asteroid', alive: true, pos: { x: 20, y: 0, z: 0 }, radius: 5,
    data: {}, heat: 0, vel: { x: 0, z: 0 } };
  state.entityList.push(body);
  state.entities.set(body.id, body);
  setEmergentRay(state, pilot, emergentWeaponByKind('thermal'), 0);
  step();
  assert.equal(body.heat, 0);
  const line = emergentPicture(page).presentation[0];
  assert.ok(line.y > 25 && line.y2 > line.y);
  assert.ok(Math.abs(Math.hypot(line.x2 - line.x, line.y2 - line.y) - 24) < 0.0001);
});

test('boost contact, Pin lock and customs gates arrive without worker-only state and clear immediately', () => {
  const { state, page, domains, step } = fixture();
  state.massSeed = { seedId: 14, phase: 'locked', lockPos: { x: 3, y: 44, z: 7 }, warnAt: 8, privateId: 42 };
  state.hullBurst = { phase: 'active', kind: 'lance', hits: 0, grip: { targetId: 14, refreshAt: 3 } };
  state.lawSecurity = { customsWeir: { id: 'weir', seen: true, active: true, segments: [{ x: 7 }, { x: 9 }] } };
  step();
  assert.deepEqual(page.massSeed.lockPos, state.massSeed.lockPos);
  assert.equal(page.massSeed.privateId, undefined);
  assert.equal(page.hullBurst.grip, true);
  const wedge = hullBurstFieldRecord(page);
  assert.equal(wedge.engaged, true);
  assert.ok(wedge.center.y > 25);
  assert.equal(domains.get('lawSecurity.customsWeir').segments.length, 2);
  state.massSeed.phase = 'idle';
  state.hullBurst.phase = 'ready';
  state.lawSecurity.customsWeir = null;
  step();
  assert.equal(hullBurstFieldRecord(page), null);
  assert.equal(page.massSeed, null);
  assert.equal(domains.get('lawSecurity.customsWeir'), null);
});
