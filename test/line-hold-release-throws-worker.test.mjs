// Hold F: the Line latches the body and you tow it. Release F: it is thrown at the aim point (the Tab
// lock, else the pointer). Whole route: real keydown/keyup -> UI input -> lane -> production worker sim
// -> main mirror. The key-up is the edge under test: it must reach the worker as a throw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

test('hold F ropes a rock, releasing F throws it at the locked hostile',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;class El{constructor(){this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){},contains(){return false}};}appendChild(e){this.children.push(e);e.parentNode=this;return e}removeChild(e){this.children=this.children.filter(x=>x!==e)}replaceChildren(...es){this.children=[];for(const e of es)this.appendChild(e)}querySelector(){return new El()}setAttribute(k,v){this.attributes[k]=String(v)}removeAttribute(){}getBoundingClientRect(){return{left:0,top:0,width:0,height:0}}addEventListener(){}removeEventListener(){}remove(){}contains(){return false}getContext(){return null}}
 doc.createElement=()=>new El();doc.head=new El();doc.body=Object.assign(new El(),{tagName:'BODY'});doc.documentElement=Object.assign(new El(),{});doc.documentElement.classList={add(){},remove(){},toggle(){},contains(){return false}};doc.activeElement=doc.body;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift(),leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:90,z:0},vel:{x:0,z:0},data:{}});
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,pos:{x:0,z:-900},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{},encounter:true}});
  const evs=[];for(const n of ['tether:latchDenied','tether:latched','massline:throw','massline:releaseCancelled','massline:releaseValidated','tether:released','tether:cut','tether:broke'])host.host.bus.on(n,p=>evs.push(n+':'+JSON.stringify(p).slice(0,1100)));
  let seq=0;
  const first=await asWorker(()=>host.tick({tick:++seq,steps:6,commands:[],generation:0}));first.commandSequence=0;leanH.publish(first,{deliver:receive});await pumpLane(lane);
  {const ph=host.host.registry.get('physics');for(let i=0;i<150&&!(ph._sg02&&ph._sg02.records.has(player.id)&&ph._sg02.records.has(rock.id));i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));await new Promise(r=>setTimeout(r,20));}}
  const manager={isOpen:()=>false,pushScreen(){},popScreen(){},top:()=>null,getActiveScreenDef:()=>null};
  input=createUiInput({state:main,bus,registry:{get:()=>null}},manager);
  const key=(type,code)=>{const ev={key:code,code,target:doc.body,shiftKey:false,ctrlKey:false,altKey:false,metaKey:false,repeat:false,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};doc.dispatch(type,ev);win.dispatch(type,ev);};
  const flush=async(rounds=40)=>{for(let i=0;i<rounds;i++){
   const msg=posts.shift();if(!msg){await new Promise(r=>setTimeout(r,0));if(!posts.length)break;continue;}
   if(msg.kind==='clockCommand'){
    const reply=await asWorker(()=>host.tick({...msg,kind:'tick',tick:++seq,steps:1}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;leanH.publish(reply,{deliver:receive});await pumpLane(lane);
   }
  }};
  state.player.targetId=foe.id;state.player.targetKind='hostile';await asWorker(()=>host.tick({tick:++seq,steps:2,commands:[],generation:0}));
  assert.equal(state.player.targetId,foe.id,'the hostile lock stands');const lockId=foe.id;const lock=state.entities.get(lockId);
  key('keydown','KeyF');await flush();
  for(let i=0;i<40;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  await flush();
  const held=state.entities.get(rock.id);
  const tether=state.player?.tether;
  assert.ok(tether?.active,'F latched the rock');
  key('keyup','KeyF');await flush();

  for(let i=0;i<30;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  const r=state.entities.get(rock.id);
  const dx=lock.pos.x-r.pos.x,dz=lock.pos.z-r.pos.z,dl=Math.hypot(dx,dz),sp=Math.hypot(r.vel.x,r.vel.z);
  assert.ok(sp>100,'the released rock flies, speed='+sp);
  assert.ok((r.vel.x*dx+r.vel.z*dz)/(sp*dl)>0.8,'and points at the locked hostile');
  void held;
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
