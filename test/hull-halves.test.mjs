// A ship the pilot's throw breaks parts where it is built into two bodies of its own model. Runs the real
// contact, damage, kill and split, and reads the pieces through the worker's sending and the page's receiving code.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences, stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { mining } from '../src/systems/mining.js';
import { PHYSICAL_BREAKUP_LAW } from '../src/systems/hullFracture.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { HULL_HALVES } from '../src/data/hullHalves.js';
import { hulkExemplarSpecsForShips, wreckPackagedFile } from '../src/render/visualFactory.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';

const HALF_FILES = Object.values(HULL_HALVES).flatMap(pair => Object.values(pair).map(half => half.file));
const body = (mass, radius, material) => ({ schemaVersion: 1, mass, radius, inertiaY: mass * radius * radius / 2,
  material, dynamic: true, ccd: true, revision: 0 });

function strike(t, { enemy = 'wasp_swarmer', closing = 90, thrown = true, heading = 0.7, pieces = 0 } = {}) {
  const sim = createSimulation({ seed: 77, systems: [collisionConsequences, combat, mining] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: -200, z: 0 }, radius: 11, mass: 40, hull: 140, hullMax: 140,
    physicsBody: body(40, 11, 'ship'), data: { defId: 'ship_kestrel' } });
  state.playerId = pilot.id;
  const spec = makeEnemySpawnSpec(enemy, 1, { x: 0, z: 0 });
  const ship = sim.spawn({ ...spec, rot: heading, angVel: 0, vel: { x: 0, z: 0 }, hull: 1, shield: 0, armorHp: 0,
    physicsBody: body(spec.mass, spec.radius, 'ship') });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: -20, z: 0 }, mass: 60, radius: 10, vel: { x: closing, z: 0 },
    hull: 400, hullMax: 400, physicsBody: body(60, 10, 'rock'), data: { typeId: 'ast_common_rock' } });
  if (thrown) stampPlayerThrow(state, rock);
  for (let i = 0; i < pieces; i++) sim.spawn({ type: 'wreck', pos: { x: 400 + i * 30, z: 0 }, mass: 5, radius: 4,
    data: { fracturePiece: 'seam' } });
  sim.registry.get('combat').kernel.prePhysics(1 / 60);
  bus.emit('physics:impact', { consequenceKernelVersion: 1, tick: state.tick, aId: rock.id, bId: ship.id,
    causalActorId: pilot.id, impulse: 5000, dp: 5000, preSolveClosingSpeed: closing, pos: { x: -8, z: 3 },
    normal: { x: 1, z: 0 } });
  bus.flush();
  sim.registry.get('collisionConsequences').update(1 / 60, state);
  sim.helpers.drainEntitySpawnJobs?.();
  assert.equal(ship.alive, false, 'the hit kills it');
  const wrecks = state.entityList.filter(e => e.type === 'wreck' && e.alive !== false && e.pos.x < 200);
  const page = createReadModel();
  const host = { dressingSourceIdentities: new WeakMap(), nextDressingSourceIdentity: 0 };
  applySpawnInfos(page, wrecks.map(e => structuredClone(entityInfoBlock(state, e.id, host))));
  return { state, ship, wrecks, drawn: wrecks.map(e => page.entities.get(e.id)) };
}

test('a Dart broken by the pilot\'s throw flies on as its own bow and its own stern', t => {
  const heading = 0.7;
  const { wrecks, drawn, ship } = strike(t, { heading });
  assert.equal(wrecks.length, 2);
  const bow = wrecks.find(e => e.data.fracturePiece === 'seam'), stern = wrecks.find(e => e !== bow);
  const { bow: bowRow, aft } = HULL_HALVES['wholeships/ashline_dart.glb'];
  assert.deepEqual(drawn.map(wreckPackagedFile).sort(), [bowRow.file, aft.file].sort(), 'the page draws the two halves');
  const ahead = (bow.pos.x - stern.pos.x) * Math.cos(heading) + (bow.pos.z - stern.pos.z) * Math.sin(heading);
  const apart = Math.hypot(bow.pos.x - stern.pos.x, bow.pos.z - stern.pos.z);
  assert.ok(ahead > apart * 0.999, 'the bow is ahead of the stern along the way the ship pointed');
  assert.ok(bow.angVel * stern.angVel < 0, 'they roll away from each other');
  const inertia = e => 0.5 * e.mass * e.radius ** 2;
  assert.ok(Math.abs(bow.angVel * inertia(bow) + stern.angVel * inertia(stern)) < 1e-6 * inertia(stern), 'from nothing');
  assert.ok(Math.abs(bow.mass + stern.mass - ship.mass) < 1e-9, 'and weigh what it weighed');
  assert.equal(bow.ttl, PHYSICAL_BREAKUP_LAW.tearOffLifetimeS, 'the offcut is not litter for ever');
  for (const half of wrecks) assert.equal(half.physicsBody.dynamic, true, 'each is a body the Rope can take');
});

test('a small ship stays whole for a gentle throw, a stray rock or a full room', t => {
  for (const options of [{ closing: 45 }, { thrown: false }, { pieces: PHYSICAL_BREAKUP_LAW.livePieceCap - 1 }]) {
    const { drawn } = strike(t, options);
    const whole = drawn.filter(e => !e.data.hullPlate);
    assert.equal(whole.length, 1, JSON.stringify(options));
    assert.equal(whole[0].data.fracturePiece, undefined);
    // Whichever seam the shed plate came off, it never draws as the bow of a second ship.
    for (const plate of drawn.filter(e => e.data.hullPlate)) {
      plate.data.fractureSeamId = 'light_forward_canopy';
      assert.ok(!HALF_FILES.includes(wreckPackagedFile(plate)));
    }
  }
});

test('a bruiser parts for any hit that crumples it', t => {
  const { drawn } = strike(t, { enemy: 'bruiser_brawler', closing: 45, thrown: false });
  assert.deepEqual(drawn.map(wreckPackagedFile).sort(),
    Object.values(HULL_HALVES['wholeships/ashline_lode.glb']).map(half => half.file).sort());
});

test('every half is a published body and is warm before the first kill needs it', () => {
  for (const [whole, pair] of Object.entries(HULL_HALVES)) for (const half of Object.values(pair)) {
    assert.ok(existsSync(new URL(`../assets/ships/release/parts/${half.file}`, import.meta.url)), half.file);
    assert.ok(half.share > 0.4 && half.share < 0.9, `${half.file} is a share of ${whole}`);
  }
  const warm = hulkExemplarSpecsForShips([{ id: 'dart', ...makeEnemySpawnSpec('wasp_swarmer', 1, { x: 0, z: 0 }) }])
    .map(wreckPackagedFile);
  const { bow, aft } = HULL_HALVES['wholeships/ashline_dart.glb'];
  assert.deepEqual(warm, ['wholeships/ashline_dart.glb', bow.file, aft.file]);
});
