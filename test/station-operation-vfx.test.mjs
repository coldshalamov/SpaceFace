import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StationOperationVfx } from '../src/render/vfx/stationOperationVfx.js';
import { STATION_SIDE_EVENT_VFX_PROFILES } from '../src/render/stationSideEventVfx.js';

function setup(){
  const scene=new THREE.Scene(),root=new THREE.Mesh(new THREE.BoxGeometry(20,8,14),new THREE.MeshBasicMaterial());
  const station={id:2,pos:{x:0,z:0},rot:0,radius:4,alive:true,view:{root}};
  const ship={id:1,pos:{x:45,z:0},rot:Math.PI,radius:6,alive:true};
  const state={simTime:10,playerId:1,entities:new Map([[1,ship],[2,station]]),settings:{video:{}}};
  const owner=new StationOperationVfx(scene);
  return{owner,state,station,ship,scene,close(){owner.dispose();root.geometry.dispose();root.material.dispose();}};
}
function native(kind,id=kind){return{alive:true,eventId:id,kind,profile:STATION_SIDE_EVENT_VFX_PROFILES[kind],
  age:0,duration:3.8,stationId:2,entityId:null,fromX:28,fromZ:0,toX:-14,toZ:0,centerX:0,centerZ:0,bearing:0};}

test('native station operations retain bounded distinct geometry, measured faces and actual duration',()=>{
  const h=setup(),signatures=new Set();
  try{
    for(const kind of Object.keys(STATION_SIDE_EVENT_VFX_PROFILES)){
      h.owner.clear();h.state.simTime=10;h.owner.update(h.state);const n=native(kind);h.owner.acceptStation(n,h.state);
      h.state.simTime=10.4;h.owner.update(h.state);
      assert.ok(h.owner.batch.count>=3,kind);assert.equal(h.owner.inspect().instances[0].life,3.8);
      assert.ok(h.owner.batch.attributes.every(a=>a.array.every(Number.isFinite)));
      signatures.add(Array.from({length:h.owner.batch.count},(_,i)=>h.owner.batch.attributes[1].getX(i)).join(','));
      if(kind==='repair_drone'||kind==='sensor_sweep'){
        assert.equal(h.owner.slots[0].station.measured,true);
        assert.ok(h.owner.slots[0].station.hx>h.station.radius,'drawn hull bounds override smaller physics sphere');
      }
      h.state.simTime=13.9;h.owner.update(h.state);assert.equal(h.owner.batch.count,0,'actual duration releases the operation');
    }
    assert.ok(signatures.size>=5,'different operational constructions exist before tint');
  }finally{h.close();}
});

test('station motion is continuous between native cadence ticks, pauses, and clears on rewind',()=>{
  const h=setup();try{
    const n=native('hauler_dock');h.owner.acceptStation(n,h.state);
    h.state.simTime=10.3;h.owner.update(h.state);const x=h.owner.slots[0].x;
    h.state.simTime+=1/60;h.owner.update(h.state);assert.notEqual(h.owner.slots[0].x,x);
    assert.equal(n.age,0,'presentation never advances native/simulation records');
    const values=h.owner.batch.attributes.map(a=>Array.from(a.array));h.owner.update(h.state);
    assert.deepEqual(h.owner.batch.attributes.map(a=>Array.from(a.array)),values);
    h.state.simTime=1;h.owner.update(h.state);assert.equal(h.owner.live,0);assert.equal(h.owner.mesh.visible,false);
  }finally{h.close();}
});

test('validated job endpoints are snapshot surfaces and survive removed or recycled entity identities',()=>{
  const h=setup();try{
    const n={alive:true,receiptId:'job-a',profileIndex:0,age:0,pulse:1,
      sourceX:45,sourceZ:0,targetX:0,targetZ:0,routeX:0,routeZ:0};
    assert.ok(h.owner.acceptJob(n,{receiptId:'job-a',actorId:1,targetId:2},h.state));
    const s=h.owner.slots[6];assert.ok(s.x>=10,'receiver contact is outside drawn opaque face');assert.ok(s.sx<45);
    const endpoint=[s.x,s.z,s.sx,s.sz];h.state.entities.delete(2);h.ship.pos.x=200;
    h.state.simTime=10.15;h.owner.update(h.state);
    assert.deepEqual([s.x,s.z,s.sx,s.sz],endpoint);assert.ok(h.owner.batch.count>=5);
    n.alive=false;h.state.simTime+=.1;h.owner.update(h.state);assert.equal(h.owner.batch.count,0);
  }finally{h.close();}
});

test('operation capacity, idle sleep, reduced motion and owned disposal stay bounded',()=>{
  const h=setup();try{
    h.owner.update(h.state);const versions=h.owner.batch.attributes.map(a=>a.version);
    h.state.simTime+=1;h.owner.update(h.state);assert.deepEqual(h.owner.batch.attributes.map(a=>a.version),versions);
    for(let i=0;i<20;i++)h.owner.acceptStation(native('cargo_tractor','station-'+i),h.state);
    assert.equal(h.owner.live,6);h.state.simTime+=.3;h.owner.update(h.state);assert.ok(h.owner.batch.count<=36);
    h.state.settings.video.motionReduce=true;h.state.settings.video.flashReduce=true;h.owner.update(h.state);
    assert.equal(h.owner.particles.live,0);assert.ok(h.owner.batch.count>0);
    const x=h.owner.batch.attributes[0].getX(0);h.owner.reproject(100,20);
    assert.ok(Math.abs(h.owner.batch.attributes[0].getX(0)-(x+100))<1e-4);
    h.owner.dispose();h.owner.dispose();assert.equal(h.scene.children.length,0);
  }finally{h.close();}
});

import { CERES_JOB_ACTION_VFX_CONTRACTS as contracts } from '../src/render/ceresJobActionVfx.js';

function job(h,index,withTarget=true,applied=false){
  const contract=contracts.find(c=>c.profileIndex===index&&c.effectApplied===applied);
  const receipt={...contract,receiptId:contract.slotId,actorId:1,targetId:withTarget?2:null};
  const n={alive:true,receiptId:receipt.receiptId,profileIndex:index,age:0,pulse:1,sourceX:45,sourceZ:0};
  if(withTarget)Object.assign(n,{targetX:0,targetZ:0});
  assert.ok(h.owner.acceptJob(n,receipt,h.state));
  assert.equal(h.owner.acceptJob(n,receipt,h.state),false);
  return n;
}

test('FX-46 kerf cools between supplied cuts, opposed welds converge and interruption never seals',()=>{
  const h=setup(),b=h.owner.batch.attributes;
  const draw=t=>{h.state.simTime=10+t;h.owner.update(h.state);};
  try{
    const cut=job(h,3);
    draw(.05);const hot=b[3].getW(1);
    assert.deepEqual(Array.from({length:5},(_,i)=>b[1].getX(i)),[3,5,1,1,1]);
    assert.ok(Math.cos(b[0].getW(2))<0,'flakes leave the right-hand cutter travelling left');
    draw(.16);assert.ok(b[3].getW(1)<hot*.25);
    cut.pulse++;draw(.17);assert.ok(b[3].getW(1)>hot);
    cut.alive=false;draw(.18);assert.equal(h.owner.batch.count,0);
    const drone=native('repair_drone');h.owner.acceptStation(drone,h.state);
    draw(.22);const gap=()=>b[1].getY(6)-b[1].getY(5),start=gap();
    assert.ok(start>0);draw(.39);assert.ok(gap()<start*.2);
    assert.equal(b[1].getX(3),3);
    drone.eventId='replacement';draw(.4);assert.equal(h.owner.batch.count,0);
    assert.equal(h.owner.live,0);
  }finally{h.close();}
});

test('FX-46 missing endpoint or unapplied transfer shows only source, never a neighbouring hull',()=>{
  const h=setup();try{
    for(const [index,target] of [[3,false],[1,true]]){
      const n=job(h,index,target);
      h.state.simTime+=.1;h.owner.update(h.state);
      assert.equal(h.owner.batch.count,1);
      assert.equal(h.owner.slots[6].x,45);
      assert.equal(h.owner.acceptJob({...n,profileIndex:99,receiptId:'foreign'},{receiptId:'foreign'},h.state),false);
      h.owner.clear();
    }
    assert.equal(h.owner.acceptStation({...native('cargo_tractor'),profile:native('slag_pour').profile},h.state),false);
    job(h,1,true,true);h.state.simTime+=.1;h.owner.update(h.state);
    const fullCount=h.owner.batch.count;
    assert.equal(fullCount,5,'full motion draws two rails, the travelling packet and two receiver clamps');
    assert.equal(h.owner.batch.attributes[1].getX(0),2);
    assert.ok(Math.cos(h.owner.batch.attributes[0].getW(0))<0);
    h.state.settings.video.motionReduce=true;h.owner.update(h.state);
    assert.equal(h.owner.batch.count,fullCount-1,'reduced motion keeps both static rails and receiver clamps, suppressing only the travelling packet');
  }finally{h.close();}
});

test('FX-46 ambient logistics expire silently and station ownership loss cancels work',()=>{
  const h=setup();try{
    for(const kind of ['sensor_sweep','slag_pour','patrol_launch']){
      const n=native(kind);h.owner.acceptStation(n,h.state);
      h.state.simTime+=.4;h.owner.update(h.state);assert.ok(h.owner.batch.count);
      h.state.simTime+=3.5;
      for(let i=0;i<2;i++){h.owner.update(h.state);assert.equal(h.owner.batch.count,0);}
      h.owner.clear();h.owner.update(h.state);assert.equal(h.owner.live,0);
    }
    for(const change of [n=>n.stationId++,n=>n.entityId=1,()=>h.station.occupantGeneration=2,()=>h.state.world={currentSectorId:'other'},()=>h.station.alive=false]){
      const n=native('repair_drone');assert.ok(h.owner.acceptStation(n,h.state));
      change(n);h.owner.update(h.state);assert.equal(h.owner.live,0);
    }
  }finally{h.close();}
});
