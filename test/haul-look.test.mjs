// The look of the haul: what a ship broken by a rock on the pilot's Rope is drawn as. The break is the real one
// (F on the Rope, Rapier contacts, the wreck owners' own order) and the body comes from the page's own selection.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { actions } from '../src/systems/actions.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { haul } from '../src/systems/haul.js';
import { input } from '../src/systems/input.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { mining } from '../src/systems/mining.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { wreckIsHauled } from '../src/render/haulPresentation.js';
import { wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips, settleColdHulk,
  wreckPackagedFile } from '../src/render/visualFactory.js';

/** A pilot over the Foundry's floor swings a rock on the Rope through one real enemy. */
async function breakWithRock(t, kind, { mass = 30, speed = 120 } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences, physics, combat,
    aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul, heroBeat] });
  const { state, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player })).id;
  ensureFoundryHall(state);
  const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + 170, z: start.z });
  Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
  Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
  const foe = sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(state)));
  const live = wholeShipVisualForEntity(foe, { requiredWholeShip: true }).file;
  const rock = sim.spawn({ type: 'asteroid', pos: { x: start.x + 170, z: start.z - foe.radius - 58 }, vel: { x: 0, z: 0 }, radius: 9,
    mass, hull: 400, hullMax: 400, physicsBody: { mass, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  queuePhysicsImpulse(rock, { x: 0, y: 0, z: speed * mass }, { tick: 0, kind: 'test' });
  const step = () => sim.step(SIM_DT);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  step();
  const point = { ...rock.pos, active: true, screenX: 750, screenY: 320 };
  send({ type: 'cursorProjection', ...point, tetherPointer: point });
  send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  step();
  send(flightKeyUpDescriptor({ code: 'KeyF' }));
  assert.equal(state.player.tether.targetId, rock.id, 'F puts the rock on the Rope');
  for (let i = 0; i < 90 && foe.alive; i++) step();
  for (let i = 0; i < 3; i++) step();
  const wrecks = state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  return { state, foe, live, wrecks, aboard: wrecks.find(e => e.collides === false) || null };
}

/** The hull's own surfaces, by the names and colours its shipped file gives them. */
function shippedBody(file) {
  const bytes = readFileSync('assets/ships/release/parts/' + file);
  const { materials } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const group = new THREE.Group();
  for (const row of materials) {
    const [r, g, b] = row.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1];
    const skin = new THREE.MeshStandardMaterial({ name: row.name });
    skin.color.setRGB(r, g, b);
    if (row.emissiveFactor) skin.emissive.setRGB(...row.emissiveFactor);
    group.add(new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), skin));
  }
  return group;
}

test('a Wasp broken by a rock on the Rope stays a Wasp: same hull, same length, its own paint, no lamp and no heat', async t => {
  const { state, foe, live, aboard, wrecks } = await breakWithRock(t, 'wasp_swarmer');
  assert.equal(foe.alive, false, 'the rock breaks it');
  assert.ok(aboard, 'and its wreck is on the rock');
  assert.equal(aboard.data.fracturePiece, 'remainder', 'the piece aboard is the heavy half of a real break');
  assert.equal(wreckPackagedFile(aboard), live, 'drawn as the very hull that was flying');
  assert.equal(wreckIsHauled(state, aboard), true, 'the page can tell it is on the haul');
  for (const loose of wrecks) if (loose !== aboard) assert.equal(wreckIsHauled(state, loose), false, 'the shard that flew off is not');

  // The page's own factory, with the hull prepared before the fight as a Swarm load prepares it.
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const [spec] = hulkExemplarSpecsForShips([foe]);
  const flying = shippedBody(live), body = shippedBody(live);
  for (const _ of deadenPackagedHulkSteps(body)) { /* paced producer */ }
  assert.ok(captureReadyWreck(cache, live, spec, body, { assetId: live, residency: { key: live } }, cache.generation));
  const root = factory.build(aboard);
  const length = root.userData.hull.scale.x * 2 * spec.radius; // the prepared body was fitted two radii long
  assert.ok(Math.abs(length - 1.72 * foe.radius) < 0.5, `it is as long as it flew: ${length.toFixed(1)} WU`);
  settleColdHulk(root); // what the renderer does with a wreck on the haul
  assert.equal(root.userData.hulkEmber, null, 'nothing is left to glow');
  const paint = (group, name) => group.children.find(node => node.material.name === name).material;
  for (const { material } of flying.children) {
    const dead = paint(root.userData.hull, material.name);
    assert.equal(dead.emissiveIntensity, 0, `${material.name} is out`);
  }
  const was = paint(flying, 'Material_Hull').color, is = paint(root.userData.hull, 'Material_Hull').color;
  const a = was.getHSL({}), b = is.getHSL({});
  assert.ok(Math.abs(a.h - b.h) < 0.02, 'its paint keeps its colour');
  assert.ok(is.r >= was.r * 0.6 && is.r < was.r, `and is only a bit darker: ${(is.r / was.r).toFixed(2)}`);
  cache.clear();
});

test('every enemy of the first four rounds that a thrown rock breaks is still drawn as itself', async t => {
  const kinds = new Set();
  for (let wave = 1; wave <= 4; wave++) {
    const plan = planWave({ mode: 'swarm', seed: SWARM_ARCADE_SEEDS.helios_core || 1, arenaId: 'helios_core', wave });
    for (const row of [...plan.packages, ...plan.swarm.roster]) kinds.add(row.enemyId);
  }
  assert.ok(kinds.has('wasp_swarmer'));
  const broke = [];
  for (const kind of kinds) {
    const { foe, live, aboard } = await breakWithRock(t, kind, { mass: 90, speed: 160 });
    if (foe.alive || !aboard) { broke.push(kind + ' (not carried)'); continue; }
    broke.push(kind);
    assert.equal(wreckPackagedFile(aboard), live, kind);
  }
  t.diagnostic(broke.join(', '));
  assert.ok(broke.filter(name => !name.includes('(')).length >= 2, broke.join(', '));
});

/** Swing a body round the pilot through the effects' own update, at the given picture lengths, and read the trail it draws. */
function swungTrail({ speed, load, seconds = 1, pictures = [1 / 15], radius = 70, reduced = false }) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const ball = { id: 2, type: 'asteroid', alive: true, pos: { x: radius, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const state = { playerId: 1, simTime: 0, tick: 0, render: { scene: new THREE.Scene() },
    player: { tether: { active: true, targetId: 2, load }, remoteMassline: { active: false } },
    entities: new Map([[1, player], [2, ball]]), entityList: [player, ball],
    settings: { video: { particleQuality: 'low', motionReduce: reduced }, accessibility: {} } };
  const fx = Object.create(vfx);
  fx.init({ state, bus: createBus(), helpers: { player: () => player } });
  for (let now = 0, i = 0; now < seconds; i++) {
    const dt = pictures[i % pictures.length];
    now += dt;
    const angle = now * speed / radius;
    Object.assign(ball.pos, { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
    Object.assign(ball.vel, { x: -Math.sin(angle) * speed, z: Math.cos(angle) * speed });
    fx._t = now;
    fx._updateMasslineSwingTrace(dt);
  }
  const { mesh, scratch } = fx._masslineSwingTrace;
  const spine = [];
  // Two quads a piece, newest first; the spine is the second corner at the near end and the fourth at the far one.
  const point = o => ({ x: scratch.positions[o], z: scratch.positions[o + 2], light: scratch.colors[o] + scratch.colors[o + 1] + scratch.colors[o + 2],
    red: scratch.colors[o], blue: scratch.colors[o + 2] });
  for (let o = 0; o < scratch.indexCount * 2; o += 24) {
    const wide = Math.hypot(scratch.positions[o] - scratch.positions[o + 3], scratch.positions[o + 2] - scratch.positions[o + 5]) * 2;
    if (!spine.length) spine.push({ ...point(o + 3), wide });
    spine.push({ ...point(o + 9),
      wide: Math.hypot(scratch.positions[o + 6] - scratch.positions[o + 9], scratch.positions[o + 8] - scratch.positions[o + 11]) * 2 });
  }
  const read = { visible: mesh.visible, spine, ball: { ...ball.pos }, corner: 0, swept: 0, length: 0 };
  for (let i = 1; i < spine.length; i++) {
    read.length += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].z - spine[i - 1].z);
    if (i < 2) continue;
    const [a, b, c] = [spine[i - 2], spine[i - 1], spine[i]];
    const turn = Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x),
      (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)));
    read.corner = Math.max(read.corner, turn * 180 / Math.PI);
    read.swept += turn * 180 / Math.PI;
  }
  fx.destroy();
  return read;
}

test('at 15 pictures a second the trail behind the ball is a curve, however unevenly the pictures come', () => {
  for (const pictures of [[1 / 15], [0.1, 0.033, 0.066, 0.05, 0.083, 0.033, 0.1]]) {
    for (const radius of [45, 70, 90]) {
      const trail = swungTrail({ speed: 190, load: 1, pictures, radius });
      assert.ok(trail.spine.length > 20, 'there is a trail');
      assert.ok(trail.corner < 4, `its sharpest corner is ${trail.corner.toFixed(1)} degrees at ${radius} WU`);
      for (const at of trail.spine) assert.ok(Math.abs(Math.hypot(at.x, at.z) - radius) < 0.3, 'and it lies on the path flown');
    }
  }
});

test('the trail reads as weight: full at the ball, gone within half a turn, nothing on a slow tow', () => {
  const heavy = swungTrail({ speed: 190, load: 1 });
  const [head] = heavy.spine, tail = heavy.spine.at(-1);
  assert.ok(Math.hypot(head.x - heavy.ball.x, head.z - heavy.ball.z) < 0.01, 'it starts at the ball');
  for (let i = 1; i < heavy.spine.length; i++) {
    assert.ok(heavy.spine[i].wide <= heavy.spine[i - 1].wide + 1e-4 && heavy.spine[i].light <= heavy.spine[i - 1].light + 1e-4,
      'widest and brightest at the ball, and only ever less behind it');
  }
  assert.ok(tail.light < head.light * 0.02, 'it ends in nothing');
  assert.ok(swungTrail({ speed: 260, load: 1, radius: 40 }).swept <= 181, 'half a turn is the end of it on the tightest swing');

  const light = swungTrail({ speed: 190, load: 0.3 }), slower = swungTrail({ speed: 130, load: 1 });
  assert.ok(head.red / head.blue > 4 && light.spine[0].blue > light.spine[0].red, 'a heavy ball leaves it orange, a light one the blue of the Rope');
  assert.ok(heavy.length > light.length * 1.4, `weight lengthens it: ${heavy.length.toFixed(0)} against ${light.length.toFixed(0)}`);
  assert.ok(heavy.length > slower.length * 1.3, `speed lengthens it: ${heavy.length.toFixed(0)} against ${slower.length.toFixed(0)}`);
  assert.equal(swungTrail({ speed: 40, load: 1 }).visible, false, 'a slow tow leaves nothing');
  assert.ok(swungTrail({ speed: 190, load: 1, reduced: true }).length < heavy.length * 0.6, 'reduced motion shortens it');
});

test('a fast screen draws the same trail as a slow one', () => {
  const slow = swungTrail({ speed: 190, load: 1 }), fast = swungTrail({ speed: 190, load: 1, pictures: [1 / 240] });
  assert.ok(Math.abs(slow.length - fast.length) < 25, `${slow.length.toFixed(0)} WU at 15 pictures, ${fast.length.toFixed(0)} at 240`);
});
