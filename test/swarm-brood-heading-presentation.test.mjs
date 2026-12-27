import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createBus} from '../src/core/eventBus.js';
import {createGameState} from '../src/core/gameState.js';
import {createRunState} from '../src/core/runState.js';
import {createBroodEngine, BROOD_ATTACK_ARRIVAL_S, BROOD_PHASE_LATCHED, BROOD_PHASE_FLOCK} from '../src/systems/swarmBrood.js';
import {TENDRIL_HEAD_LOOT_ID, SWARM_BROOD_FAMILIES} from '../src/data/swarmBrood.js';
import {SWARM_BROOD_LATE_FAMILIES} from '../src/data/swarmBroodLate.js';
import {SWARM_MACHINE_FAMILIES} from '../src/data/swarmMachine.js';
import {SURVIVAL_COHORT_TAG} from '../src/systems/waveMaterialization.js';
import {createBroodPresentation} from '../src/render/broodPresentation.js';
import {vfx} from '../src/render/vfx.js';

function boot(wave, telemetry = null) {
  const state=createGameState(4242), player={id:state.nextEntityId++,alive:true,type:'ship',team:0,
    pos:{x:0,z:0},vel:{x:0,z:0},radius:6,mass:400};
  state.mode='flight';state.entities.set(player.id,player);state.entityList.push(player);state.playerId=player.id;
  state.run=createRunState({kind:'survival',ruleset:'swarm',seed:4242});
  state.run.arenaId='helios_core';state.run.phase='active';state.run.wave=wave;
  if(telemetry) Object.assign(state.run.telemetry ??= {}, telemetry);
  const engine=createBroodEngine({bus:createBus(),getState:()=>state,fieldList:()=>[],routeDamage:r=>r});
  engine.prepareWave(state.run,wave);engine.spawnWave(state);
  state.simTime+=BROOD_ATTACK_ARRIVAL_S;
  return {state,engine};
}
function present(h) {
  h.state.swarmBrood=h.engine.view;
  const scene=new THREE.Scene(),pres=createBroodPresentation(scene,400),owner=Object.create(vfx);
  owner.state=h.state;owner._broodPresentation=pres;owner._updateBroodPresentation(1/60);
  return {scene,pres};
}
function direction(mesh, index) {
  const matrix=new THREE.Matrix4();mesh.getMatrixAt(index,matrix);
  const origin=new THREE.Vector3(0,0,0).applyMatrix4(matrix);
  return new THREE.Vector3(1,0,0).applyMatrix4(matrix).sub(origin).normalize();
}
function aligned(mesh,index,angle) {
  const d=direction(mesh,index);
  assert.ok(Math.hypot(d.x-Math.cos(angle),d.z-Math.sin(angle))<1e-5,
    `nose (${d.x},${d.z}) mismatches heading ${angle}`);
}
test('a latched leecher rides the ship or hot lure height and drops the offset on release', () => {
  const {state,engine}=boot(11), view=engine.view;
  const leecher=SWARM_BROOD_FAMILIES.findIndex(f=>f.id==='leecher');
  const i=view.family.findIndex((f,j)=>view.alive[j] && f===leecher);
  assert.ok(i>=0);
  view.px[i]=8;view.pz[i]=0;
  const pilot=state.entities.get(state.playerId);
  pilot.pos.y=0;
  const pres=createBroodPresentation(new THREE.Scene(),400);
  function step() {
    state.simTime+=1/60;state.tick++;engine.step(state);
    assert.equal(view.phase[i],BROOD_PHASE_LATCHED);
    return structuredClone(view);
  }
  function check(snapshot,expected) {
    pres.update(snapshot,1/60,{reducedMotion:true});
    const matrix=new THREE.Matrix4();
    let written=0;
    for(let j=0;j<snapshot.cap;j++) {
      if(!snapshot.alive[j]) continue;
      pres.mesh.getMatrixAt(written++,matrix);
      const y=snapshot.phase[j]===BROOD_PHASE_LATCHED ? expected : 0;
      assert.ok(Math.abs(matrix.elements[13]-(y+0.6))<1e-5);
    }
    assert.ok(written>1);
  }
  try {
    check(step(),0);
    pilot.pos.y=45;
    check(step(),45);
    const lure={id:state.nextEntityId++,alive:true,type:'asteroid',radius:6,pos:{x:0,y:-20,z:0},
      vel:{x:0,z:0},data:{lureSignature:1}};
    state.entities.set(lure.id,lure);
    state.player.tether={active:true,targetId:lure.id};
    check(step(),-20);
    state.player.tether.active=false;
    const released=step();
    check(released,45);
    released.phase[i]=BROOD_PHASE_FLOCK;
    check(released,45);
    pilot.pos.y=0;
    check(step(),0);
  } finally {pres.dispose();}
});

test('engine-published brood body headings aim the shared +X nose on both slopes', () => {
  for(const z of [60,-60]) {
    const h=boot(7);h.state.entities.get(h.state.playerId).pos.z=z;
    h.state.simTime+=1/60;h.state.tick++;h.engine.step(h.state);
    const {scene,pres}=present(h);
    try {
      const view=h.engine.view;let drawn=0,checked=0;
      for(let i=0;i<view.cap;i++) {
        if(!view.alive[i]) continue;
        assert.equal(pres.mesh.parent,scene);
        aligned(pres.mesh,drawn++,view.heading[i]);checked++;
      }
      assert.ok(checked>0);
    } finally {pres.dispose();}
  }
});
// Round 70 fields the Tendril in an ordinary run; round 16 is its own round on the Circuit, where
// it used to arrive as a bare head because the body asked the ordinary wave table.
const CIRCUIT={version:1,startArenaId:'helios_core',clearedStages:3,revision:4,status:'running',wonAtWave:null,
  route:['helios_core','lagrange_crucible','cryo_drift','lagrange_crucible'].map((id,i)=>({stage:i+1,arenaId:id,nodeId:id}))};
test('engine-published Tendril segment heading aims its own shared +X nose', () => {
  for(const [wave,vz,telemetry] of [[70,30],[70,-30],[16,30,{circuit:CIRCUIT}]]) {
    const h=boot(wave,telemetry), head={id:h.state.nextEntityId++,alive:true,type:'ship',team:2,
      pos:{x:120,z:0},vel:{x:-30,z:vz},radius:26,mass:300,
      data:{lootTableId:TENDRIL_HEAD_LOOT_ID,runCohort:SURVIVAL_COHORT_TAG}};
    h.state.entities.set(head.id,head);h.state.entityList.push(head);
    h.state.tick++;h.state.simTime+=1/60;h.engine.step(h.state);
    assert.ok(h.engine.view.segAliveCount>0);
    const {scene,pres}=present(h);
    try {
      assert.equal(pres.segs.parent,scene);assert.ok(pres.segs.count>0);
      aligned(pres.segs,0,h.engine.view.segHeading[0]);
    } finally {pres.dispose();}
  }
});

test('all shared-geometry families retain their scales and turn continuously across pi', () => {
  const families=[...SWARM_BROOD_FAMILIES,...SWARM_BROOD_LATE_FAMILIES,...SWARM_MACHINE_FAMILIES];
  const n=families.length, scene=new THREE.Scene(), pres=createBroodPresentation(scene,n);
  const view={cap:n,aliveCount:n,alive:Array(n).fill(1),px:Array(n).fill(0),pz:Array(n).fill(0),
    heading:Array(n).fill(Math.PI-0.001),family:families.map((_,i)=>i),phase:Array(n).fill(0),
    seedPhase:Array(n).fill(0),teleX:Array(n).fill(0),teleZ:Array(n).fill(0),timer:Array(n).fill(0)};
  try {
    pres.update(view,1/60,{simTime:1,reducedMotion:true});
    const before=[];
    for(let i=0;i<n;i++) {
      const m=new THREE.Matrix4(),p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3();
      pres.mesh.getMatrixAt(i,m);m.decompose(p,q,s);
      assert.ok(s.x>0 && s.y>0 && s.z>0, `${families[i].id} retains positive silhouette scales`);
      before.push({direction:direction(pres.mesh,i),scale:s});
      aligned(pres.mesh,i,view.heading[i]);
    }
    view.heading.fill(-Math.PI+0.001);
    pres.update(view,1/60,{simTime:2,reducedMotion:true});
    for(let i=0;i<n;i++) {
      const m=new THREE.Matrix4(),p=new THREE.Vector3(),q=new THREE.Quaternion(),s=new THREE.Vector3();
      pres.mesh.getMatrixAt(i,m);m.decompose(p,q,s);
      assert.ok(s.distanceTo(before[i].scale)<1e-5, `${families[i].id} scale is unchanged`);
      assert.ok(direction(pres.mesh,i).distanceTo(before[i].direction)<0.003, `${families[i].id} turns continuously`);
      aligned(pres.mesh,i,view.heading[i]);
    }
  } finally {pres.dispose();}
});

test('stationary brood and held markers keep their GPU rows, and unsubmitted changes survive a skipped draw', () => {
  const pres = createBroodPresentation(new THREE.Scene(), 400);
  const view = {
    cap: 2, aliveCount: 2, alive: [1, 1], px: [1, 2], pz: [0, 0],
    heading: [0, 0], family: [0, 1], phase: [0, 1], seedPhase: [0, 0],
    teleX: [0, 5], teleZ: [0, 10], timer: [0, 0.2],
  };
  const update = () => pres.update(view, 1 / 60, { simTime: 1, reducedMotion: true });
  try {
    update();
    const matrix = pres.mesh.instanceMatrix;
    const color = pres.mesh.instanceColor;
    const jaws = pres.rings.instanceMatrix;
    assert.equal(pres.rings.count, 1);
    for (const attr of [matrix, color, jaws]) attr.onUploadCallback();
    const versions = [matrix.version, color.version, jaws.version];
    update();
    assert.deepEqual([matrix.version, color.version, jaws.version], versions);
    view.px[1]++;
    update();
    assert.deepEqual(matrix.updateRanges, [{ start: 16, count: 16 }]);
    view.px[0]++;
    update();
    assert.deepEqual(matrix.updateRanges, [{ start: 0, count: 32 }]);
    assert.equal(color.version, versions[1]);
    assert.equal(jaws.version, versions[2]);
    matrix.onUploadCallback();
    assert.equal(matrix.updateRanges.length, 0);
  } finally {
    pres.dispose();
  }
});
