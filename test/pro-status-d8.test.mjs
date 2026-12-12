import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { FIRE_BRAZIER } from '../src/data/hazardTotems.js';
import { collectStatusAttachedVictims, matterKindForStatusId } from '../src/render/statusAttachedVfx.js';
import { StatusMatterVfx, writeIonizedArcPoints, createStatusMatterPrewarmGroup } from '../src/render/vfx/statusMatterVfx.js';
import { buildFireBrazierVisual, updateFireBrazierVisuals, createFireHazardPrewarmGroup } from '../src/render/vfx/hazardFireVfx.js';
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

test('fire brazier packs three curved chamber flames into one factory mesh',()=>{
  const entity={id:87,type:'prop',radius:24,pos:{x:0,z:0},data:{hazardTotem:'fire'}};
  const before=JSON.stringify(entity),root=buildFireBrazierVisual(entity);
  const body=root.userData.hazardFire;
  assert.equal(body.radius,24);
  assert.equal(root.getObjectByName('brazier-drum'),undefined);
  const fan = root.getObjectByName('brazier-flame-fan');
  assert.ok(fan.isInstancedMesh);
  assert.equal(fan.count, 3);
  assert.equal(fan.geometry.index.count / 3, 36);
  assert.deepEqual(body.flames.map(flame => flame.hz), [8, 10, 12]);
  const mockRenderer={compile(scene){let meshes=0;scene.traverse(node=>{if(node.isMesh){assert.ok(node.geometry);assert.ok(node.material);meshes++;}});return meshes;}};
  assert.equal(mockRenderer.compile(root), 1);
  const vf = installHazardTotemVisuals(installVisualOverrides({ build() { assert.fail('hazards have a package boundary'); } }));
  const factoryRoot = vf.build({ ...entity, id: 88 });
  assert.equal(factoryRoot.name, 'HazardFireBrazier');
  assert.match(factoryRoot.userData.authoredPackageUrl, /hazard-totems\/fire-brazier\.glb$/);
  factoryRoot.userData.disposeOwned();
  assert.equal(JSON.stringify(entity),before);root.userData.disposeOwned();
});

test('one wake batch follows defensive event snapshots and fades and retires its points independently',()=>{
  const scene=new THREE.Scene(),bus=createBus(),state={tick:6};
  const host={scene,bus,state,_frameMembrane:{origin:{x:100,z:0}}};
  updateFireBrazierVisuals(host,.1,1/60,{});
  const points = [{ x: 125, z: 4, tick: 6 }, { x: 145, z: 4, tick: 12 }];
  bus.emit('hazard:fireWake', { entityId: 99, kind: 'fire', tick: 12, points });
  points[0].x=999;updateFireBrazierVisuals(host,.1,1/60,{});
  const wake = scene.getObjectByName('hazard-fire-wake');
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  assert.ok(wake.isInstancedMesh);
  assert.equal(wake.children.length, 0);
  assert.equal(wake.count, 2);
  assert.equal(wake.instanceMatrix.count, FIRE_BRAZIER.charged.pointLimit);
  assert.equal(wake.geometry.index.count / 3, 12);
  wake.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 125);
  assert.equal(wake.position.x, -100);
  wake.getColorAt(0, tint);
  const brightness = tint.r;
  const matrixVersion = wake.instanceMatrix.version;
  state.tick = 51;
  updateFireBrazierVisuals(host, .85, 1 / 60, {});
  wake.getColorAt(0, tint);
  assert.equal(tint.r, brightness * .5);
  assert.equal(wake.instanceMatrix.version, matrixVersion, 'Fading a stationary point updates only its color.');
  state.tick = 96;
  updateFireBrazierVisuals(host, 1.6, 1 / 60, {});
  assert.equal(wake.count, 1);
  wake.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 145, 'The surviving point moves into the submitted range.');
  state.tick = 102;
  updateFireBrazierVisuals(host, 1.7, 1 / 60, {});
  assert.equal(wake.visible, false);
  assert.equal(wake.count, 0);
  bus.emit('game:started',{});
  assert.equal(wake.parent, null);
});

test('the existing precompile keepalive includes every new status and fire material family',()=>{
  const warm=readFileSync(new URL('../src/render/precompile.js',import.meta.url),'utf8');
  assert.match(warm,/group\.add\(createStatusMatterPrewarmGroup\(\), createFireHazardPrewarmGroup\(\)\)/);
  assert.equal(createStatusMatterPrewarmGroup().children.length,3);
  const group = createFireHazardPrewarmGroup();
  assert.equal(group.children.length, 2);
  const [chamber, wake] = group.children.filter(mesh => mesh.isInstancedMesh);
  assert.equal(chamber.material, wake.material);
  assert.equal(chamber.instanceColor.count, 1);
  assert.equal(wake.instanceColor.count, 1);
  assert.equal(FIRE_BRAZIER.charged.pointLifetimeTicks,90);
});

test('a re-roped brazier starts its first char short, not as a streak back to where the last tow ended', () => {
  const scene = new THREE.Scene(); const bus = createBus(); const state = { tick: 0 };
  const lengths = [];
  const host = { scene, bus, state, _frameMembrane: { origin: { x: 0, z: 0 } }, state: { tick: 0, render: { floorMarks: {
    addWakeChar: (x, z, h, reach) => { lengths.push(reach); return 0; } } } } };
  const tow = (from, t0) => { const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: from + k * 30, z: 0, tick: t0 + k * 6 }); return pts; };
  host.state.tick = 42; updateFireBrazierVisuals(host, 0.7, 1 / 60, {});
  bus.emit('hazard:fireWake', { entityId: 7, kind: 'fire', tick: 42, points: tow(0, 0) });
  updateFireBrazierVisuals(host, 0.7, 1 / 60, {});
  assert.ok(lengths.length >= 2 && lengths[0] === 0 && lengths[1] > 0, 'inside one tow later chars stretch');
  // Release, wait over 1.5 s, re-rope a long way off: the first char of the new tow is short.
  const before = lengths.length;
  host.state.tick = 300;
  bus.emit('hazard:fireWake', { entityId: 7, kind: 'fire', tick: 300, points: tow(2000, 258) });
  updateFireBrazierVisuals(host, 5, 1 / 60, {});
  assert.ok(lengths.length > before);
  assert.equal(lengths[before], 0, 'the first char of the new tow has no reach');
  assert.ok(lengths.slice(before).every(r => r < 200), 'no char of the new tow reaches back across the 2000 WU jump');
});
