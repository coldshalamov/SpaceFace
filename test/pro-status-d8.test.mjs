import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_RUPTURE } from '../src/data/redBarrel.js';
import { INDUCTION_CRUCIBLE } from '../src/data/hazardTotems.js';
import { collectStatusAttachedVictims, matterKindForStatusId } from '../src/render/statusAttachedVfx.js';
import { StatusMatterVfx, writeIonizedArcPoints, createStatusMatterPrewarmGroup } from '../src/render/vfx/statusMatterVfx.js';
import { buildInductionCrucibleVisual, updateInductionCrucibleVisuals, createFireHazardPrewarmGroup } from '../src/render/vfx/hazardFireVfx.js';
import { installHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

function fixture(statusId,expiresTick=24){
  const scene=new THREE.Scene(),root=new THREE.Group();
  const material=new THREE.MeshStandardMaterial({color:0x665544});
  const hull=new THREE.Mesh(new THREE.BoxGeometry(20,6,12),material);
  root.userData.hull=hull;root.userData.visualBounds={size:[20,6,12],center:[0,0,0]};root.add(hull);scene.add(root);
  const entity={id:3,type:'ship',alive:true,radius:12,pos:{x:0,z:0},rot:0,vel:{x:0,z:0},data:{}};
  const state={tick:0,simTime:0,entities:new Map([[3,entity]]),playerId:3,
    render:{meshes:new Map([[3,root]]),interpolationAlpha:1},settings:{},
    combat:{entities:{3:{statuses:{[statusId]:{statusId,stacks:1,expiresTick}}}}}};
  const owner=new StatusMatterVfx(scene);
  owner.touchStatus({entityId:3,statusId},state);owner.update(state);
  return {scene,root,hull,entity,state,owner};
}

test('ionized and cryo map through the shared collector and have separate cadence identities',()=>{
  assert.equal(matterKindForStatusId('status_ionized'),'ionized');
  assert.equal(matterKindForStatusId('status_cryo_lock'),'cryo');
  const f=fixture('status_ionized');
  f.state.combat.entities[3].statuses.status_cryo_lock={stacks:1,expiresTick:90};
  const victims=collectStatusAttachedVictims(f.state);
  assert.deepEqual(victims.map(row=>row.kind),['ionized','cryo']);
  assert.equal(new Set(victims.map(row=>row.key)).size,2);f.owner.dispose();
});

test('ionized has three four-segment 6–10 WU arcs, re-seeded each six ticks, with immediate expiry',()=>{
  const a=new Float32Array(10),b=new Float32Array(10),c=new Float32Array(10);
  for(let arc=0;arc<3;arc++){
    writeIonizedArcPoints(a,13,0,arc);writeIonizedArcPoints(b,13,5,arc);writeIonizedArcPoints(c,13,6,arc);
    assert.deepEqual(a,b);assert.notDeepEqual(a,c);
    let length=0;for(let i=0;i<4;i++)length+=Math.hypot(a[(i+1)*2]-a[i*2],a[(i+1)*2+1]-a[i*2+1]);
    assert.ok(length>=6&&length<=10);
  }
  const f=fixture('status_ionized'),detail=f.owner.slots[0].detail;
  const { arcMesh } = detail;
  assert.deepEqual(detail.root.children.filter(mesh => mesh.visible), [arcMesh]);
  assert.equal(arcMesh.geometry.index.count, 3 * 4 * 6);
  assert.equal(arcMesh.geometry.attributes.position.count, 3 * 4 * 4);
  assert.equal(arcMesh.material.color.getHex(), 0xbfe6ff);
  assert.equal(arcMesh.material.blending, THREE.AdditiveBlending);
  assert.equal(arcMesh.material.side, THREE.DoubleSide);
  assert.equal(arcMesh.material.depthWrite, false);
  assert.equal(arcMesh.material.forceSinglePass, true);
  const positions = arcMesh.geometry.attributes.position;
  const indices = arcMesh.geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    for (const v of [a, b, c]) assert.equal(positions.getY(v), positions.getY(0));
    const area = (positions.getX(b) - positions.getX(a)) * (positions.getZ(c) - positions.getZ(a))
      - (positions.getZ(b) - positions.getZ(a)) * (positions.getX(c) - positions.getX(a));
    assert.ok(area > 0, 'ion strips share one winding');
  }
  const version = positions.version;
  f.state.entities.get(3).pos.y = -28;
  f.state.tick=1;f.state.simTime=1/60;f.owner.update(f.state);
  assert.equal(detail.root.position.y, -28, 'motion follows the body between shape updates');
  assert.equal(positions.version, version);
  f.state.tick=6;f.state.simTime=.1;f.owner.update(f.state);
  assert.ok(Math.abs(detail.root.position.y + positions.getY(0) - (-28 + 3 + .8)) < 1e-5);
  f.state.tick=24;f.state.simTime=.4;f.owner.update(f.state);
  assert.equal(f.owner.live,0);assert.equal(detail.root.visible,false);f.owner.dispose();
});

test('cryo tints actual hull geometry by 25%, seats four static white points, and leaves shared materials intact',()=>{
  const f=fixture('status_cryo_lock',90),detail=f.owner.slots[0].detail;
  const originalMaterial=f.hull.material,originalColor=originalMaterial.color.getHex();
  const overlay=[...detail.overlays.values()][0].mesh;
  assert.equal(overlay.geometry,f.hull.geometry);assert.equal(overlay.material.opacity,.25);
  assert.equal(overlay.material.color.getHex(),0xd8f3ff);
  assert.equal(overlay.material.depthWrite,true);assert.equal(overlay.material.depthFunc,THREE.LessDepth);
  assert.equal(detail.sparkles.length,4);
  const seats=detail.sparkles.map(mesh=>mesh.position.toArray());
  for(const sparkle of detail.sparkles){assert.equal(sparkle.material.color.getHex(),0xffffff);assert.ok(sparkle.position.y>=3);}
  f.state.tick=6;f.state.simTime=.1;f.owner.touchStatus({entityId:3,statusId:'status_cryo_lock'},f.state);f.owner.update(f.state);
  assert.deepEqual(detail.sparkles.map(mesh=>mesh.position.toArray()),seats);
  delete f.state.combat.entities[3].statuses.status_cryo_lock;f.owner.update(f.state);
  assert.equal(detail.root.visible,false);assert.equal(f.hull.material,originalMaterial);assert.equal(originalMaterial.color.getHex(),originalColor);
  f.owner.dispose();
});

test('a burning thrown rock remains attached to the unchanged burn construction',()=>{
  const f=fixture('status_burning',120);f.entity.type='asteroid';f.entity.vel.x=300;
  f.entity.pos.x=60;f.state.tick=12;f.state.simTime=.2;
  f.owner.touchStatus({entityId:3,statusId:'status_burning'},f.state);f.owner.update(f.state);
  assert.equal(f.owner.slots[0].x,60);assert.equal(f.owner.batch.count,6);assert.ok(f.owner.mesh.visible);f.owner.dispose();
});

test('the intact induction crucible is neon clockwork: coil turns, a ticking dial and a melt on one program',()=>{
  const entity={id:87,type:'prop',radius:24,pos:{x:0,z:0},data:{hazardTotem:'fire'}};
  const before=JSON.stringify(entity),root=buildInductionCrucibleVisual(entity);
  const body=root.userData.hazardCrucible;
  assert.equal(body.radius,24);
  const coil = root.getObjectByName('crucible-coil-neon');
  const dial = root.getObjectByName('crucible-escapement');
  const melt = root.getObjectByName('crucible-melt');
  assert.equal(coil.count, INDUCTION_CRUCIBLE.look.coilTurnY.length);
  assert.equal(dial.count, INDUCTION_CRUCIBLE.look.crownTicks);
  assert.equal(melt.count, 1);
  // One additive program for every neon part; no flame volume and no torch anywhere on the body.
  assert.equal(new Set([coil, dial, melt].map(mesh => mesh.material)).size, 1);
  assert.equal(coil.material.name, 'SF_Crucible_Induction_Neon');
  assert.equal(coil.material.blending, THREE.AdditiveBlending);
  root.traverse(node => assert.doesNotMatch(`${node.name} ${node.material?.name || ''}`, /flame|brazier|torch/i));
  // The coil turns sit on the copper the package winds at these heights.
  const matrix = new THREE.Matrix4();
  INDUCTION_CRUCIBLE.look.coilTurnY.forEach((y, i) => { coil.getMatrixAt(i, matrix); assert.ok(Math.abs(matrix.elements[13] - y) < 1e-5); });
  const mockRenderer={compile(scene){let meshes=0;scene.traverse(node=>{if(node.isMesh){assert.ok(node.geometry);assert.ok(node.material);meshes++;}});return meshes;}};
  assert.equal(mockRenderer.compile(root), 3);
  const vf = installHazardTotemVisuals(installVisualOverrides({ build() { assert.fail('hazards have a package boundary'); } }));
  const factoryRoot = vf.build({ ...entity, id: 88 });
  assert.equal(factoryRoot.name, 'HazardInductionCrucible');
  assert.match(factoryRoot.userData.authoredPackageUrl, /hazard-totems\/induction-crucible\.glb$/);
  factoryRoot.userData.disposeOwned();
  assert.equal(JSON.stringify(entity),before);root.userData.disposeOwned();
});

test('cracking the pot vents the melt downwind and fills the crown toward rupture, even with motion off', () => {
  const entity = { id: 871, type: 'prop', radius: 24, vel: { x: 0, z: 0 },
    data: { hazardTotem: 'fire' }, hullMax: 2000, hull: 2000 };
  const root = buildInductionCrucibleVisual(entity);
  const host = { scene: new THREE.Scene(), bus: createBus(), state: { entities: new Map([[entity.id, entity]]) } };
  host.scene.add(root);
  const { melt, ticks } = root.userData.hazardCrucible;
  const frame = (time, reducedMotion = false) => updateInductionCrucibleVisuals(host, time, 1/60, { reducedMotion });
  const lit = () => {
    const tint = new THREE.Color();
    let count = 0;
    for (let j = 0; j < ticks.count; j++) { ticks.getColorAt(j, tint); if (tint.r > 1) count++; }
    return count;
  };
  try {
    entity.hull -= CRUCIBLE_RUPTURE.primeDamage - 1;
    frame(1);
    assert.equal(melt.count, 1);
    entity.hull--;
    frame(2);
    assert.ok(melt.count > 1);
    assert.equal(root.children.length, 3);
    const first = lit(), tip = new THREE.Matrix4();
    assert.ok(first > 0 && first < ticks.count / 2);
    melt.getMatrixAt(6, tip);
    const x = tip.elements[12];
    assert.ok(tip.elements[13] > INDUCTION_CRUCIBLE.look.crownY);
    entity.vel.x = 250;
    frame(2.05);
    melt.getMatrixAt(6, tip);
    assert.ok(tip.elements[12] < x - 10);
    entity.hull = entity.hullMax - CRUCIBLE_RUPTURE.burstDamage + 1;
    frame(3, true);
    assert.equal(lit(), ticks.count - 1);
    const fixed = melt.instanceMatrix.array.slice();
    frame(5, true);
    assert.deepEqual(melt.instanceMatrix.array, fixed);
    entity.hull = entity.hullMax;
    frame(6);
    assert.equal(melt.count, 1);
    assert.equal(lit(), 0);
  } finally { root.userData.disposeOwned(); }
});

test('the escapement steps the coil pulse and the dial head, and runs fast while the crucible is on the Line',()=>{
  const scene=new THREE.Scene(),bus=createBus(),state={tick:0};
  const host={scene,bus,state,_frameMembrane:{origin:{x:0,z:0}}};
  const root=buildInductionCrucibleVisual({id:5,type:'prop',radius:24,pos:{x:0,z:0},data:{hazardTotem:'fire'}});
  scene.add(root);
  const dial=root.getObjectByName('crucible-escapement'),coil=root.getObjectByName('crucible-coil-neon');
  const tint=new THREE.Color();
  const head=()=>{let best=-1,bright=-1;for(let j=0;j<dial.count;j++){dial.getColorAt(j,tint);if(tint.r>bright){bright=tint.r;best=j;}}return best;};
  const litTurn=()=>{for(let i=0;i<coil.count;i++){coil.getColorAt(i,tint);if(tint.r===1)return i;}return -1;};
  const { dormant, charged } = INDUCTION_CRUCIBLE.look.stepHz;
  updateInductionCrucibleVisuals(host,0,1/60,{});
  const head0=head(),turn0=litTurn();
  // One dormant step later the head has ticked on by one and the pulse has climbed one turn.
  updateInductionCrucibleVisuals(host,1/dormant,1/60,{});
  assert.equal(head(),(head0+1)%dial.count);
  assert.equal(litTurn(),(turn0+1)%coil.count);
  // The hazard owner's mode edge: on the Line the same second holds many more steps.
  bus.emit('hazard:totemMode',{coilId:5,kind:'fire',mode:'charged',latched:true});
  updateInductionCrucibleVisuals(host,1,1/60,{});
  const fast=head();
  updateInductionCrucibleVisuals(host,1+1/charged,1/60,{});
  assert.equal(head(),(fast+1)%dial.count);
  assert.ok(charged>dormant*2);
  // Reduced motion holds a steady dial.
  updateInductionCrucibleVisuals(host,3.3,1/60,{reducedMotion:true});
  const steady=head();
  updateInductionCrucibleVisuals(host,4.1,1/60,{reducedMotion:true});
  assert.equal(head(),steady);
  root.userData.disposeOwned();
});

test('one wake batch follows defensive event snapshots and fades and retires its points independently',()=>{
  const scene=new THREE.Scene(),bus=createBus(),state={tick:6};
  const host={scene,bus,state,_frameMembrane:{origin:{x:100,z:0}}};
  // Wake batches only paint for a registered crucible root (FX-47, e958283af4).
  const crucibleRoot=buildInductionCrucibleVisual({id:99,type:'prop',radius:24,pos:{x:0,z:0},data:{hazardTotem:'fire'}});
  scene.add(crucibleRoot);
  updateInductionCrucibleVisuals(host,.1,1/60,{});
  const points = [{ x: 125, z: 4, tick: 6 }, { x: 145, z: 4, tick: 12 }];
  bus.emit('hazard:fireWake', { entityId: 99, kind: 'fire', tick: 12, points });
  points[0].x=999;updateInductionCrucibleVisuals(host,.1,1/60,{});
  const wake = scene.getObjectByName('hazard-induction-wake');
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  assert.ok(wake.isInstancedMesh);
  assert.equal(wake.children.length, 0);
  assert.equal(wake.count, 2);
  assert.equal(wake.instanceMatrix.count, INDUCTION_CRUCIBLE.charged.pointLimit);
  // Reach the same plane as a hit. One draw contains the broad wash,
  // the curling jet and the hot metal thrown off its edges.
  wake.geometry.computeBoundingBox();
  const { min, max } = wake.geometry.boundingBox;
  assert.ok(min.y < 0 && max.y > 0, 'the hot volume crosses hull height');
  assert.ok(max.z - min.z >= INDUCTION_CRUCIBLE.charged.reachWu * 1.7);
  assert.ok(wake.geometry.index.count / 3 <= 360);
  assert.equal(wake.geometry.getAttribute('slag').count, wake.geometry.getAttribute('position').count);
  assert.equal(wake.material, crucibleRoot.getObjectByName('crucible-melt').material);
  assert.equal(wake.material.uniforms.uPour.value, .1, 'the bath reads the presentation time');
  wake.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 125);
  assert.equal(matrix.elements[13], 0);
  assert.ok(matrix.elements[0] > 1 && Math.abs(matrix.elements[2]) < 1e-6, 'length follows the flight tangent');
  assert.equal(wake.position.x, -100);
  wake.getColorAt(0, tint);
  const brightness = tint.r;
  const matrixVersion = wake.instanceMatrix.version;
  state.tick = 51;
  updateInductionCrucibleVisuals(host, .85, 1 / 60, {});
  wake.getColorAt(0, tint);
  assert.equal(tint.r, brightness * .5);
  // Cooling: white-hot to orange, the green and blue falling faster than the red.
  assert.ok(tint.g < tint.r * .6 && tint.b < tint.g);
  assert.equal(wake.instanceMatrix.version, matrixVersion, 'Fading a stationary point updates only its color.');
  updateInductionCrucibleVisuals(host, .85, 1 / 60, { reducedMotion: true });
  assert.equal(wake.material.uniforms.uRoll.value, 0, 'reduced motion stops the curl');
  assert.equal(wake.material.uniforms.uPour.value, 0, 'reduced motion holds the melt still');
  state.tick = 96;
  updateInductionCrucibleVisuals(host, 1.6, 1 / 60, {});
  assert.equal(wake.count, 1);
  assert.equal(wake.material.uniforms.uRoll.value, 1);
  assert.equal(wake.material.uniforms.uPour.value, 1.6);
  wake.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 145, 'The surviving point moves into the submitted range.');
  state.tick = 102;
  updateInductionCrucibleVisuals(host, 1.7, 1 / 60, {});
  assert.equal(wake.visible, false);
  assert.equal(wake.count, 0);
  bus.emit('game:started',{});
  assert.equal(wake.parent, null);
  crucibleRoot.userData.disposeOwned();
});

test('the existing precompile keepalive includes every new status and induction material family',()=>{
  const warm=readFileSync(new URL('../src/render/precompile.js',import.meta.url),'utf8');
  assert.match(warm,/group\.add\(createStatusMatterPrewarmGroup\(\), createFireHazardPrewarmGroup\(\)\)/);
  assert.equal(createStatusMatterPrewarmGroup().children.length,3);
  const group = createFireHazardPrewarmGroup();
  assert.equal(group.children.length, 2);
  const [coil, wake] = group.children.filter(mesh => mesh.isInstancedMesh);
  // The prewarm draws the very program the body and the wake draw on glass.
  const live = buildInductionCrucibleVisual({id:41,type:'prop',radius:24,pos:{x:0,z:0},data:{hazardTotem:'fire'}});
  assert.equal(coil.material, wake.material);
  assert.equal(coil.material, live.getObjectByName('crucible-coil-neon').material);
  assert.equal(coil.instanceColor.count, 1);
  assert.equal(wake.instanceColor.count, 1);
  assert.equal(INDUCTION_CRUCIBLE.charged.pointLifetimeTicks,90);
  live.userData.disposeOwned();
});

test('a re-roped crucible starts its first char short, not as a streak back to where the last tow ended', () => {
  const scene = new THREE.Scene(); const bus = createBus(); const state = { tick: 0 };
  const lengths = [];
  const host = { scene, bus, state, _frameMembrane: { origin: { x: 0, z: 0 } }, state: { tick: 0, render: { floorMarks: {
    addWakeChar: (x, z, h, reach) => { lengths.push(reach); return 0; } } } } };
  const crucibleRoot = buildInductionCrucibleVisual({ id: 7, type: 'prop', radius: 24, pos: { x: 0, z: 0 }, data: { hazardTotem: 'fire' } });
  scene.add(crucibleRoot);
  const tow = (from, t0) => { const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: from + k * 30, z: 0, tick: t0 + k * 6 }); return pts; };
  host.state.tick = 42; updateInductionCrucibleVisuals(host, 0.7, 1 / 60, {});
  bus.emit('hazard:fireWake', { entityId: 7, kind: 'fire', tick: 42, points: tow(0, 0) });
  updateInductionCrucibleVisuals(host, 0.7, 1 / 60, {});
  assert.ok(lengths.length >= 2 && lengths[0] === 0 && lengths[1] > 0, 'inside one tow later chars stretch');
  // Release, wait over 1.5 s, re-rope a long way off: the first char of the new tow is short.
  const before = lengths.length;
  host.state.tick = 300;
  bus.emit('hazard:fireWake', { entityId: 7, kind: 'fire', tick: 300, points: tow(2000, 258) });
  updateInductionCrucibleVisuals(host, 5, 1 / 60, {});
  assert.ok(lengths.length > before);
  assert.equal(lengths[before], 0, 'the first char of the new tow has no reach');
  assert.ok(lengths.slice(before).every(r => r < 200), 'no char of the new tow reaches back across the 2000 WU jump');
  crucibleRoot.userData.disposeOwned();
});
