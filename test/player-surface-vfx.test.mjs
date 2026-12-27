import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONTACT_MARK_KINDS, HULL_SCORCH_CAPACITY, HullScorchPool } from '../src/render/weapons/contactMarks.js';
import { planPlayerSurfaceSplash, surfaceResponseKind, PLAYER_SPLASH_QUALITY } from '../src/render/weapons/playerSurfaceSplash.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { createWeaponImpactVfxMethods } from '../src/render/vfx/weaponImpactVfx.js';

test('a thermal work face follows the measured hit and a vertical receiver, then restores planar clearance', t => {
  const scorches = new HullScorchPool(null, { capacity: 4 });
  t.after(() => scorches.dispose());
  const beam = { beamKey: 'a', simTick: 1, contactId: 2, contactLife: 3, thermalContact: 'material', blocked: true,
    contactLocalX: 0, contactLocalZ: 0, contactLocalY: 1, from: { x: 0, y: 16, z: 3 }, to: { x: 0, y: 0, z: 3 }, dir: 0 };
  let target;
  const fx = { ...createWeaponImpactVfxMethods({}), state: { settings: {} }, _ent: () => target,
    _tableVfxCulled: () => false, _toLocalXZ: (x, z) => ({ x, z }),
    _weaponPresenter: { scorches, _mesh: () => null, _captureTargetLocal: () => ({ attached: false }) } };
  fx._seatCut(beam);
  const slot = scorches.slots[0];
  assert.deepEqual([slot.localY, slot.ny], [0, 1]);
  target = { pos: { x: 0, y: 18, z: 3 }, occupantGeneration: 3 };
  fx._seatCut({ ...beam, simTick: 2 });
  assert.deepEqual([slot.localY, slot.ny], [19, 1]);
  fx._seatCut({ ...beam, simTick: 3, spatial: false, contactLocalX: 1, contactLocalY: null });
  assert.deepEqual([slot.localY, slot.ny], [.35, .25]);
  assert.equal(scorches.slots.filter(s => s.alive).length, 1);
});

const common = {
  ownerId: 1, playerId: 1, targetType: 'asteroid', targetAlive: true,
  attached: true, hitShield: false, visible: true, now: 5, lastAt: 3, active: 0, targetRadius: 12,
};

test('surface splash is reserved for confirmed, visible player-to-asteroid contacts', () => {
  for (const change of [{ownerId:2},{playerId:2},{ownerId:null},{targetType:'ship'},
    {targetAlive:false},{attached:false},{hitShield:true},{visible:false},{now:NaN}]) {
    assert.equal(planPlayerSurfaceSplash({...common,...change}),null,JSON.stringify(change));
  }
  assert.ok(planPlayerSurfaceSplash(common));
});

test('source pressure is hard-capped at all quality levels and resets across sim clock rewind', () => {
  for (const [quality,q] of Object.entries(PLAYER_SPLASH_QUALITY)) {
    assert.equal(planPlayerSurfaceSplash({...common,quality,active:q.capacity}),null);
    assert.equal(planPlayerSurfaceSplash({...common,quality,lastAt:common.now-q.cooldown/2}),null);
    assert.ok(planPlayerSurfaceSplash({...common,quality,lastAt:common.now-q.cooldown}));
    assert.ok(planPlayerSurfaceSplash({...common,quality,lastAt:100}));
  }
});

test('impact verbs select different materials without recoloring identical mechanics', () => {
  assert.equal(surfaceResponseKind('railgun'),CONTACT_MARK_KINDS.mineralSplash);
  assert.equal(surfaceResponseKind('thermal-bolt'),CONTACT_MARK_KINDS.thermalSeat);
  assert.equal(surfaceResponseKind('disruptor'),CONTACT_MARK_KINDS.inductionBranch);
  assert.notEqual(surfaceResponseKind('disruptor'),surfaceResponseKind('concussion-slug'));
});

test('curved receiver marks share the one hull-mark batch and do not create lights or simulations', () => {
  const scene = new THREE.Scene(), pool = new HullScorchPool(scene);
  try {
    assert.equal(scene.children.length,1,'no new pass or scene hierarchy');
    assert.equal(pool.capacity,HULL_SCORCH_CAPACITY,'the one hull-mark batch, not a second pass');
    // The patch is the first 150 corners; receiver triangles share the batch after it (226a38eb40).
    assert.equal(pool.cardVertices,150,'5x5 curved patch');
    assert.ok(pool.geometry.getAttribute('aSurface'));
    assert.equal(pool.mesh.count,0);
    pool.spawn({ targetId:3, surfaceSplash:true, markKind:CONTACT_MARK_KINDS.mineralSplash,
      life:1,width:3,height:3,seed:.5,localX:8,localY:0,localZ:0 });
    assert.equal(pool.slots.filter(s=>s.alive).length,1);
    pool.update(.12,()=>({x:8,y:0,z:0,nx:1,ny:0,nz:0,surfaceX:0,surfaceY:0,surfaceZ:0,surfaceRadius:9}));
    assert.equal(pool.mesh.count,1);
    assert.equal(pool.surface.getW(0),9);
    assert.ok(pool.mark.getX(0)>4 && pool.mark.getX(0)<5);
    pool.update(1.2,()=>({x:8,y:0,z:0,nx:1,ny:0,nz:0}));
    assert.equal(pool.live,0);
    assert.equal(pool.mesh.count,0);
    assert.equal(scene.children.length,1);
  } finally {pool.dispose();}
  assert.equal(scene.children.length,0);
});

test('mining gouge/fracture arguments survive the presenter and reach the existing material batch', () => {
  const mesh=new THREE.Object3D();
  const body=mesh.userData.asteroidInstanceBody=new THREE.Mesh(new THREE.SphereGeometry(10));
  mesh.add(body);
  body.visible=false;
  body.userData.asteroidInstanceAdopted=true;
  const state={playerId:1, entities:new Map([[2,{id:2,type:'asteroid',radius:12,alive:true}]]),
    render:{meshes:new Map([[2,mesh]])},settings:{video:{particleQuality:'low'}},simTime:0};
  const p=new WeaponVfxPresenter({scene:new THREE.Scene(),state});
  try {
    p.stampMiningScar(2,10,0.3,0,1,0,0,2,0.9,CONTACT_MARK_KINDS.gouge,0.7);
    const s=p.scorches.slots.find(s=>s.alive);
    assert.equal(s.markKind,CONTACT_MARK_KINDS.gouge);
    assert.equal(s.fracture,0.7);
    p.scorches.update(.05,slot=>p._resolveScorchPose(slot));
    assert.equal(p.scorches.mesh.count,1);
    body.userData.asteroidInstanceAdopted=false;
    p.scorches.update(.05,slot=>p._resolveScorchPose(slot));
    assert.equal(p.scorches.mesh.count,0);
    assert.equal(s.surfaceSplash,false);
  } finally {p.dispose();}
});

test('player asteroid hit attaches the bright material reaction, while NPC hits retain normal effects', () => {
  const mesh=new THREE.Object3D();mesh.updateMatrixWorld(true);
  const rock={id:2,type:'asteroid',radius:18,alive:true};
  const state={playerId:1, entities:new Map([[2,rock],[1,{id:1,type:'ship',pos:{x:0,z:0}}]]),
    render:{meshes:new Map([[2,mesh]])},settings:{video:{particleQuality:'high'}},simTime:2};
  const p=new WeaponVfxPresenter({scene:new THREE.Scene(),state});
  try {
    const hit={ownerId:1,targetId:2,weaponId:'wpn_plasma_cannon_m',pos:{x:17,z:0},
      normal:{x:1,z:0},approach:{x:-1,z:0},projectileId:22};
    p.handleHit(hit,false);
    const reactions=p.scorches.slots.filter(s=>s.alive && s.surfaceSplash);
    assert.equal(reactions.length,1);
    assert.equal(reactions[0].markKind,CONTACT_MARK_KINDS.thermalSeat);
    p.scorches.update(.05,s=>p._resolveScorchPose(s));
    assert.equal(p.scorches.surface.getW(0),18);
    p.handleHit({...hit,projectileId:23},false);
    assert.equal(p.scorches.slots.filter(s=>s.alive && s.surfaceSplash).length,1,'cooldown suppresses duplicates');
    state.simTime+=.12;
    p.handleHit({...hit,ownerId:3},false);
    assert.equal(p.scorches.slots.filter(s=>s.alive && s.surfaceSplash).length,1,'NPC hits do not spend hero budget');
  } finally {p.dispose();}
});

test('optional splash never evicts permanent retained scars',()=>{
  const scene=new THREE.Scene(),pool=new HullScorchPool(scene,{capacity:2});
  try {
    pool.spawn({targetId:1,persistent:true,life:5});
    pool.spawn({targetId:2,persistent:true,life:5});
    assert.equal(pool.spawn({targetId:3,surfaceSplash:true,markKind:CONTACT_MARK_KINDS.mineralSplash}),-1);
    assert.equal(pool.slots.filter(s=>s.alive&&s.persistent).length,2);
  } finally {pool.dispose();}
});

test('shared hull marks upload only their plate triangles and follow the next hull pose together', () => {
  const root = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial());
  root.add(plate);
  const state = { entities: new Map([[2, { id: 2, type: 'ship', alive: true }]]),
    render: { meshes: new Map([[2, root]]) }, settings: { video: {} }, simTime: 1 };
  const p = new WeaponVfxPresenter({ scene: new THREE.Scene(), state });
  try {
    const pool = p.scorches;
    // A fresh texture must upload in full. Acknowledge that first allocation.
    pool.faces.onUpdate(pool.faces);
    for (const localY of [0, 0.3]) {
      pool.spawn({ targetId: 2, attached: true, part: plate, localX: 2, localY,
        nx: 1, ny: 0, nz: 0, width: 2, height: 2 });
    }
    const step = () => pool.update(1 / 60, p._scorchPoseCallback);
    assert.equal(step(), 2);
    const width = pool.faces.image.width;
    assert.equal(pool.geometry.drawRange.count, 6, 'two triangles on the receiving side');
    assert.deepEqual(pool.faces.updateRanges, [{ start: 0, count: 24 }, { start: width * 4, count: 24 }]);
    pool.faces.onUpdate(pool.faces);
    const version = pool.faces.version;
    root.position.x = 9;
    assert.equal(step(), 2);
    assert.equal(pool.pos.getX(0), 11);
    assert.equal(pool.pos.getX(1), 11);
    assert.equal(pool.faces.version, version, 'moving a hull must not re-upload its local triangles');
    plate.visible = false;
    assert.equal(step(), 0);
    plate.visible = true;
    pool.spawn({ targetId: 2, attached: true, surfaceSplash: true });
    assert.equal(step(), 3);
    assert.equal(pool.geometry.drawRange.count, 150, 'a mixed batch keeps the full splash grid');
  } finally {
    p.dispose();
    plate.geometry.dispose();
    plate.material.dispose();
  }
});
