import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createDamagePose } from '../src/render/ships/shipDamage.js';
import { BreakawayHardware, breaksFitting } from '../src/render/vfx/breakawayHardware.js';
import { FragmentBursts } from '../src/render/vfx/fragmentBursts.js';
import { emitPullPower, sustainPullPower } from '../src/render/vfx/kit/powerPull.js';
import { onMasslineInstrument } from '../src/audio/elementaryVoices.js';

test('a salvaged Mule uses its old tow socket on both paths without changing the joint', async () => {
  const { loadModelTruthCensus } = await import('../src/data/modelTruth.js');
  const { visualLineMount } = await import('../src/runtime/combatLineFrames.js');
  await loadModelTruthCensus();
  const body = { id: 37, radius: 22, type: 'wreck', data: { shipId: 'ship_mule' } };
  const joint = Object.freeze({ x: 0, y: 0, z: 0 });
  const seat = visualLineMount(body, joint);
  assert.ok(seat.x < 0 && Math.abs(seat.x) < body.radius * .6 && seat.y > 0);
  assert.equal(visualLineMount(body, null), seat);
  assert.deepEqual(visualLineMount({ ...body, data: { defId: 'ship_mule' } }, joint), seat);
  const bite = Object.freeze({ x: 12, y: 0, z: -3 });
  assert.equal(visualLineMount(body, bite), bite);
  body.data = { wreckOf: 'ship_unknown' };
  assert.equal(visualLineMount(body, joint), joint);
});

function fitting() {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const skin = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial());
  scene.add(root); root.add(skin);
  root.position.set(20, 0, -4); skin.position.set(5, 1, 0);
  root.userData.presentationOccupantGeneration = 2;
  const body = { id: 11, occupantGeneration: 2, alive: true, hull: 36, hullMax: 100,
    radius: 10, vel: { x: 14, z: 3 }, angVel: 2 };
  const pose = createDamagePose(root, { secondary: [skin] });
  pose(body); scene.updateMatrixWorld(true);
  return { scene, root, skin, body, pose, pool: new BreakawayHardware() };
}

test('a real tier crossing loses one fitted solid at its joint with inherited point velocity', () => {
  const { scene, root, skin, body, pose, pool } = fitting();
  const hit = { targetGeneration: 2, before: { hull: 36 }, after: { hull: 30 } };
  assert.ok(breaksFitting(hit, body));
  assert.ok(!breaksFitting({ ...hit, targetGeneration: 9 }, body));
  assert.ok(!breaksFitting({ ...hit, after: { hull: 0 } }, body), 'a fatal impact already owns its breakup');
  assert.ok(!breaksFitting({ ...hit, before: { hull: 30 } }, body));
  body.hull = 30; pose(body);
  assert.equal(skin.visible, false);
  const intact = skin.matrixWorld.clone();
  assert.ok(pool.launch(scene, root, body, 2, 1, 0));
  const chip = scene.getObjectByName('SF_LooseFitting');
  assert.ok(chip.matrix.equals(intact));
  assert.equal(chip.geometry, skin.geometry);
  assert.equal(pool.launch(scene, root, body, 2, 1, 0), false);
  pool.update(2.25);
  assert.ok(Math.abs(chip.matrix.elements[14] - (-4 + (3 + 2 * 5) * .25)) < 1e-6);
  assert.notEqual(chip.matrix.elements[0], intact.elements[0], 'solid tumbles');
  assert.ok(skin.matrixWorld.equals(intact), 'no writes to the retained hull');
  const poseAtPause = chip.matrix.clone();
  pool.update(2.25);
  assert.ok(chip.matrix.equals(poseAtPause));
  pool.reproject(-100, 33);
  const rebased = chip.matrix.clone(); pool.update(2.25);
  assert.ok(rebased.equals(chip.matrix));
  body.hull = 84; pose(body); pool.update(2.27);
  assert.ok(skin.visible); assert.equal(pool.live, 0); assert.equal(chip.parent, null);
  assert.ok(skin.geometry && skin.material);
});

test('a fitting never survives its resources, clock rewind or slot reset', () => {
  const { scene, root, skin, body, pool } = fitting();
  body.hull = 20;
  assert.ok(!pool.launch(scene, root, { ...body, occupantGeneration: 3 }, 0, 0, 1));
  for (let i = 0; i < 5; i++) pool.launch(scene, root, { ...body, id: i }, 1, 0, 1);
  assert.equal(pool.live, 3);
  skin.geometry.dispose();
  assert.equal(pool.live, 0);
  assert.equal(scene.children.length, 1);
  skin.geometry = new THREE.BoxGeometry();
  for (const age of [-1, 4, null]) {
    assert.ok(pool.launch(scene, root, body, 1, 0, 1));
    if (age == null) pool.clear(); else pool.update(1 + age);
    assert.equal(scene.children.length, 1); assert.equal(pool.live, 0);
  }
});

test('a released pull drains at its held angle and height after the receiver slot changes', () => {
  const field = { kind: 'well', id: 7, radius: 96, center: { x: 0, z: 0 } };
  const rock = { occupantGeneration: 4, radius: 8, alive: true, pos: { x: 0, y: 11, z: 47 } };
  const state = { fields: { active: [field] }, entities: new Map([[8, rock]]) };
  const sheets = [];
  const fx = { _toLocal: (x,z) => ({x,z}), time: 0, sheet: {}, stats: {casts:0},
    sheets: { emitSustained: s => sheets.push({...s}) }, wells: new Map(), reduced: {}, host: {} };
  emitPullPower(fx, 0, 0, 96, 7, state, { seed: 31 });
  fx.time = .5;
  fx.wells.get(7).loads = [{ time: .5, id: 8, generation: 4, dv: 20 }];
  sustainPullPower(fx, state);
  const held = sheets[0];
  assert.ok(Math.abs(Math.cos(held.p1)) < 1e-6);
  assert.ok(held.y0 > 11 && held.p2 < 60);
  sheets.length = 0; rock.pos.x = 1200; rock.occupantGeneration++; state.fields.active.length = 0;
  sustainPullPower(fx, state);
  assert.deepEqual(sheets[0], held);
  fx.time += .6; sustainPullPower(fx, state);
  assert.equal(fx.wells.size, 0);
});

test('the drill follows the last local bite and never follows the next occupant during shutdown', () => {
  const fx = Object.create(vfx);
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, rot: 0 };
  const body = { id: 2, alive: true, type: 'asteroid', occupantGeneration: 11,
    pos: { x: 43, y: 7, z: 0 }, rot: 0, radius: 6, vel: { x: 3, z: 4 }, angVel: 2 };
  fx.state = { tick: 1, settings: {}, playerId: 1, entities: new Map([[1,player],[2,body]]) };
  fx.helpers = { player: () => player };
  fx._scene = new THREE.Scene(); fx._spawnLocalXZ = {}; fx._entityLocalXZ = {};
  fx._toLocalXZ = (x,z,out) => Object.assign(out,{x,z});
  fx._initMiningBeam(); fx._onMiningStart({ targetId: 2 });
  const p = { sourceEntityId: 1, targetId: 2, contactLocal: { x: -6, z: 0 },
    contactPos: { x: 37, y: 7, z: 0 }, oreType: 'iron', seamHit: true };
  const surfaces = []; let contact;
  fx._spawnSprite = (...args) => surfaces.push(args);
  fx._eventLight = fx._composeImpact = () => {};
  fx._ensurePowerFx = () => ({miningContact(...args){contact = args;}});
  fx._onMiningTick(p);
  assert.equal(surfaces.length, 2);
  assert.equal(surfaces[0][2], 7); assert.equal(surfaces[0][11], -8);
  p.contactLocal.x = -5; fx._onMiningTick(p);
  assert.equal(surfaces.length, 2, 'second tick in one picture must not double the flash');
  p.contactLocal.x = 3000;
  fx._updateMiningBeam(.08);
  assert.equal(contact[0], 38); assert.equal(contact[8], 7);
  const end = fx._miningBeam.shaderShared.end.value;
  assert.deepEqual(end.toArray(), [38,7,0]);
  assert.deepEqual(contact[7], { x: 3, z: -6 }, 'sparks inherit spin at the presented bite');
  const drop = { minerId: 1, pos: { ...body.pos }, qty: 3, commodityId: 'iron' };
  const delivery = fx._miningBeam.shaderShared.delivery;
  fx._onMiningYield(drop);
  fx._onMiningYield({ ...drop, acceptedAmount: 0 });
  fx._onMiningYield({ ...drop, minerId: 9, acceptedAmount: 3 });
  assert.ok(delivery.value < 0);
  // A different miner emitted chips between the bite and the delivery.
  fx._miningMotion = { vx: -600, vz: 900 };
  let ejecta;
  fx._leanEffects = { fragments: { spawnMiningEjecta(...args) { ejecta = args.at(-1); } } };
  fx._onMiningYield({ ...drop, acceptedAmount: 1 });
  assert.deepEqual(ejecta, { vx: 3, vz: -8 }, 'delivery chips inherit the same point velocity as the flash');
  fx._leanEffects = null;
  assert.equal(delivery.value, .08);
  assert.equal(surfaces.at(-1)[1], 37);
  body.pos.y = 0;
  fx._updateMiningBeam(.01);
  assert.equal(end.y, 0, 'the plane through the origin is a valid work height');
  body.occupantGeneration++; body.pos.x += 400;
  fx._updateMiningBeam(.02);
  assert.equal(fx._miningBeam.active, false);
  fx._updateMiningBeam(.1); assert.equal(end.x, 38);
  fx._updateMiningBeam(1); assert.equal(fx._miningBeam.mesh.visible, false);
});

test('a grazing kinetic chip carries spin and exits along the exposed face', () => {
  let burst;
  const fx = Object.create(FragmentBursts.prototype);
  fx._burst = (...args) => { burst = args; return 1; };
  const body = { type:'ship', pos:{x:10,z:10}, vel:{x:9,z:2}, angVel:.5 };
  fx.spawnStrikeChip(0,2,0,-1,0,0,.2,0,.98,body,{x:6,z:10},91);
  assert.ok(burst[4]<0 && burst[6]>.9);
  assert.equal(burst[7],1); assert.equal(burst[10].vx,9); assert.equal(burst[10].vz,0);
});

test('unpositioned latch audio borrows the fitting once and rejects a replacement occupant', () => {
  const body = { pos:{x:9,z:15}, mass:1400, occupantGeneration:5 };
  const heard = [];
  const host = { state:{player:{},entities:new Map([[2,body]])},rt:{},_clearReelSeatBout(){},
    play(recipe,opts){heard.push(opts.position);return true;},_emitPresentationCaption(){} };
  const p = {targetId:2,targetGeneration:5};
  onMasslineInstrument(host,'attach',p);
  body.occupantGeneration++; body.pos.x=105;
  onMasslineInstrument(host,'attach',p);
  assert.deepEqual(heard,[{x:9,z:15},undefined]);
  assert.equal(p.pos,undefined);
});
