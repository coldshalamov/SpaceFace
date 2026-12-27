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

test('station work measures only the drawn endpoint and retains both retirement identities',()=>{
  const h=setup(),shipRoot=new THREE.Mesh(new THREE.BoxGeometry(3,6,4),new THREE.MeshBasicMaterial());
  h.ship.view={root:shipRoot};shipRoot.position.set(45,12,0);
  const measured=[],original=h.owner.box.setFromObject;
  h.owner.box.setFromObject=function(root,precise){measured.push(root);return original.call(this,root,precise);};
  try{
    for(const [kind,targeted,expected] of [['patrol_launch',true,shipRoot],
      ['hauler_dock',true,h.station.view.root],['repair_drone',false,shipRoot]]){
      h.owner.clear();measured.length=0;
      const n={...native(kind),entityId:1};
      if(!targeted)delete n.toX;
      assert.ok(h.owner.acceptStation(n,h.state));
      assert.deepEqual(measured,[expected]);
      h.state.simTime+=.25;h.owner.update(h.state);
      const slot=h.owner.slots[0];
      assert.equal(slot.source.body,h.ship);
      assert.equal(slot.station.body,h.station);
      assert.equal(slot.y,expected===shipRoot?9+6*.68:Math.max(1,-4+8*.68));
      const other=expected===shipRoot?h.station:h.ship;
      other.occupantGeneration=(other.occupantGeneration||0)+1;
      h.owner.update(h.state);
      assert.equal(h.owner.live,0,'even the unmeasured owner can retire a receipt');
    }
  }finally{h.close();shipRoot.material.dispose();shipRoot.geometry.dispose();}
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

import { salvageActions } from '../src/systems/salvageActions.js';
import {
  salvageLampGlow01, salvageLampLive, salvageLampPhase, SALVAGE_LAMP_FLOOR,
  SALVAGE_LAMP_BREATH, SALVAGE_LAMP_PERIOD_S, SALVAGE_LAMP_REDUCED_PERIOD_MUL, SALVAGE_LAMP_ARM_WARN_S,
} from '../src/render/salvageLamp.js';
import { vfx } from '../src/render/vfx.js';

function lampSamples(start,reactor,reduced=false){
  return Array.from({length:41},(_,i)=>salvageLampGlow01(2,start+i*.05,reduced,reactor));
}
function mean(values){return values.reduce((sum,x)=>sum+x,0)/values.length;}
function maxima(values){return values.filter((x,i)=>x>values[i-1]&&x>values[i+1]).length;}

test('FX-46B stable and distant reactors keep the exact work-lamp breath',()=>{
  for(const t of [0,.25,17,100])for(const reduced of [false,true]){
    const calm=salvageLampGlow01(2,t,reduced);
    if(!reduced)assert.equal(salvageLampGlow01(2,t),calm);
    for(const reactor of [undefined,null,false,1,'armed',{dueAt:t+60}]){
      assert.equal(salvageLampGlow01(2,t,reduced,reactor),calm);
    }
  }
});

test('FX-46B a closing deadline raises brightness and flicker frequency',()=>{
  const reactor={dueAt:100},near=lampSamples(99,reactor),calm=lampSamples(99);
  assert.ok(near.every(x=>x>=SALVAGE_LAMP_FLOOR&&x<=1));
  assert.ok(mean(near)>mean(calm));
  assert.ok(maxima(near)>maxima(calm));
  assert.ok(mean(near)>mean(lampSamples(84,reactor)));
});

test('FX-46B vent and safe tow settle at the floor while burst holds full flare',()=>{
  for(const reduced of [false,true]){
    for(const reactor of [{vented:true,dueAt:50},{towedClear:true}]){
      assert.ok(lampSamples(49,reactor,reduced).every(x=>x===SALVAGE_LAMP_FLOOR));
    }
    assert.ok(lampSamples(49,{burst:true},reduced).every(x=>x===1));
  }
});

test('FX-46B markers and invalid deadlines flicker urgently and reduced motion slows them',()=>{
  const urgent=lampSamples(100,true);
  assert.ok(Math.min(...urgent)>=.54&&Math.max(...urgent)>.9);
  assert.deepEqual(lampSamples(100,{dueAt:NaN}),urgent);
  assert.ok(maxima(lampSamples(100,true,true))<maxima(urgent));
  assert.ok(Number.isFinite(salvageLampGlow01(2,NaN,false,{dueAt:50})));
});

test('FX-46B damage keeps even a distant or towed fuse urgent without writing reactor state',()=>{
  const cooked={dueAt:10000,triggeredBy:9};
  assert.ok(mean(lampSamples(100,cooked))>mean(lampSamples(100,{dueAt:10000})));
  assert.deepEqual(lampSamples(100,{...cooked,towedClear:true}),lampSamples(100,cooked));
  assert.doesNotThrow(()=>lampSamples(49,Object.freeze({dueAt:50,vented:false,burst:false})));
});

function lampHost(reactor,scrap=2,settings={}){
  const player={id:1,pos:{x:0,z:0}},data={salvagePool:{scrap}};
  if(reactor!==undefined)data.unstableReactor=reactor;
  const wreck={id:2,type:'wreck',pos:{x:40,z:20},radius:10,data};
  const state={playerId:1,simTime:100,entities:new Map([[1,player],[2,wreck]]),entityList:[wreck],settings};
  return Object.assign(Object.create(vfx),{state,_scene:new THREE.Scene()});
}

function lampBrightness(reactor,settings){
  const host=lampHost(reactor,2,settings),{state}=host,data=state.entityList[0].data;
  const before=reactor===undefined?undefined:JSON.parse(JSON.stringify(reactor));
  const samples=sampleLampHost(host,100);
  assert.deepEqual(data.unstableReactor,before);
  return samples;
}

test('FX-46B live paying wreck brightens and flickers faster near its reactor deadline',()=>{
  const calm=lampBrightness(),near=lampBrightness({dueAt:100.5});
  assert.ok(Math.max(...calm)>Math.min(...calm));
  assert.ok(mean(near)>mean(calm));
  assert.ok(maxima(near)>maxima(calm));
});

test('FX-46B live lamp holds distinct steady vent and burst levels',()=>{
  const vent=lampBrightness({vented:true,dueAt:50}),burst=lampBrightness({burst:true});
  assert.ok(vent.every(x=>x===vent[0]));
  assert.ok(burst.every(x=>x===burst[0]));
  assert.ok(vent[0]<mean(lampBrightness({dueAt:100.5})));
  assert.ok(burst[0]>vent[0]);
});

test('FX-46B armed reactor cannot light a stripped wreck',()=>{
  const host=lampHost({dueAt:100.5},0);
  assert.equal(host._updateSalvageLamp(1),false);
  assert.equal(host._salvageLamp.mesh.visible,false);
});

function sampleLampHost(host,start){
  return Array.from({length:41},(_,i)=>{
    host.state.simTime=start+i*.05;
    assert.equal(host._updateSalvageLamp(i ? .05 : 1),true);
    assert.equal(host._salvageLamp.mesh.visible,true);
    return host._salvageLamp.scratch.colors[0];
  });
}

function lampPeaks(start,seconds,hz,reactor,reduced=false){
  return maxima(Array.from({length:seconds*hz+1},(_,i)=>
    salvageLampGlow01(7,start+i/hz,reduced,reactor)));
}

test('FX-46B warning cycles stay bounded at both early and late deadlines',ctx=>{
  for(const dueAt of [100.5,3600.5]){
    const start=dueAt-SALVAGE_LAMP_ARM_WARN_S;
    const fine=lampPeaks(start,SALVAGE_LAMP_ARM_WARN_S,1000,{dueAt});
    const frames=lampPeaks(start,SALVAGE_LAMP_ARM_WARN_S,60,{dueAt});
    ctx.diagnostic(`dueAt=${dueAt} maxima at 1ms=${fine}, at 60fps=${frames}`);
    assert.ok(fine>=5&&fine<=10);
    assert.ok(frames<=12);
  }
});

test('FX-46B reduced warning stays under five full cycles',()=>{
  const dueAt=3600.5;
  assert.ok(lampPeaks(dueAt-SALVAGE_LAMP_ARM_WARN_S,SALVAGE_LAMP_ARM_WARN_S,1000,{dueAt},true)<=5);
});

test('FX-46B constant urgency breathes at 2.5 Hz',()=>{
  const peaks=lampPeaks(0,12,1000,true);
  assert.ok(peaks>=27&&peaks<=33);
});

test('FX-46B calm lamp matches the original sine exactly',()=>{
  for(const id of [2,7,'wreck_11'])for(const reduced of [false,true]){
    const mul=reduced?SALVAGE_LAMP_REDUCED_PERIOD_MUL:1;
    for(const t of [0,.25,17,100,500]){
      const phase=t/(SALVAGE_LAMP_PERIOD_S*mul)+salvageLampPhase(id);
      const expected=SALVAGE_LAMP_FLOOR+SALVAGE_LAMP_BREATH*(.5+.5*Math.sin(2*Math.PI*(((phase%1)+1)%1)));
      for(const reactor of [undefined,null,false,{dueAt:t+60}]){
        assert.equal(salvageLampGlow01(id,t,reduced,reactor),expected);
      }
    }
  }
});

test('FX-46B flash reduction alone slows the live lamp like reduced motion',()=>{
  const reactor={dueAt:100.5};
  const flash=maxima(lampBrightness(reactor,{video:{flashReduce:true}}));
  assert.equal(flash,maxima(lampBrightness(reactor,{video:{motionReduce:true}})));
  assert.ok(flash<maxima(lampBrightness(reactor)));
});

test('FX-46B salvageActions arming drives the live lamp',()=>{
  const player={id:1,pos:{x:0,z:0}};
  const wreck={id:2,type:'wreck',pos:{x:40,z:20},radius:10,data:{parentType:'reactor',unstableReactor:true}};
  const state={simTime:3600,playerId:1,entities:new Map([[1,player],[2,wreck]]),
    player:{},entityList:[player,wreck],settings:{},tick:0};
  try{
    salvageActions.init({state,bus:{on(){},emit(){}},registry:{get:()=>null}});
    salvageActions.configureAuthoredWreck(wreck,{reactorTimerS:8,salvagePool:{cmdty_scrap_metal:2}});
    const {dueAt,vented,burst}=wreck.data.unstableReactor;
    assert.equal(dueAt,3600+8);
    assert.ok(!vented&&!burst);
    assert.equal(salvageLampLive(wreck.data.salvagePool),true);
    const host=Object.assign(Object.create(vfx),{state,_scene:new THREE.Scene()});
    const far=sampleLampHost(host,dueAt-9.5),near=sampleLampHost(host,dueAt-2);
    assert.ok(mean(near)>mean(far));
    assert.ok(maxima(near)>=maxima(far));
  }finally{
    state.simTime=3600;
    salvageActions.destroy();
  }
});
