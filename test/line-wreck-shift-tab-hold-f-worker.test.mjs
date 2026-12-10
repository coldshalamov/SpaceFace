// Live finding 2026-12-07 (T4): a WRECK is selectable and ropeable like an asteroid. Shift-Tab a drifting wreck 73 wu away with a
// second wreck nearer the nose, hold F: the Line must latch THE SELECTED wreck. Then Tab-lock a hostile during the hold and
// release: the wreck must leave at the launch speed toward the lock. Whole route, sibling of line-shift-tab-hold-f-worker.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

for(const scene of [{name:'drifting wreck, cursor idle',vel:{x:0,z:-43.75},settle:0},{name:'drifting wreck, cursor resting on the decoy',vel:{x:0,z:-43.75},settle:0,cursorOnDecoy:true},{name:'NO Shift-Tab, mouse on the awake wreck',vel:{x:0,z:-82},settle:0,noSelect:true,fleeing:true},{name:'NO Shift-Tab, mouse on the awake wreck, Tab and release in the same instant',vel:{x:0,z:-82},settle:0,noSelect:true,sameBatch:true,fleeing:true}])test('Shift-Tab a WRECK 73 wu away ('+scene.name+') with a decoy nearby: F takes the pointed wreck or the idle Shift-Tab pick, and release launches it at the Tab lock',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;class El{constructor(){this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){},contains(){return false}};}appendChild(e){this.children.push(e);e.parentNode=this;return e}removeChild(e){this.children=this.children.filter(x=>x!==e)}replaceChildren(...es){this.children=[];for(const e of es)this.appendChild(e)}querySelector(){return new El()}setAttribute(k,v){this.attributes[k]=String(v)}removeAttribute(){}getBoundingClientRect(){return{left:0,top:0,width:0,height:0}}addEventListener(){}removeEventListener(){}remove(){}contains(){return false}getContext(){return null}}
 doc.createElement=()=>new El();doc.head=new El();doc.body=Object.assign(new El(),{tagName:'BODY'});doc.documentElement=Object.assign(new El(),{});doc.documentElement.classList={add(){},remove(){},toggle(){},contains(){return false}};doc.activeElement=doc.body;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  main.render=main.render||{};/* the live page paints no mark for this rock: the press must still rope the selected object */ main.render.getSubmittedLineMark=()=>null;
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{raycastToPlane(ndc,out){out.x=ndc.x*250;out.z=-ndc.y*200;return out;}},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift();
  // The production worker has no window: give the in-process host its own inert one so it does not also hear the page's keys (the lane is the only key path).
  const win2=Object.assign(new Target(),{innerWidth:1280,innerHeight:800,setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0,cancelAnimationFrame(){},getComputedStyle:win.getComputedStyle,matchMedia:win.matchMedia});globalThis.window=win2;
  const leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode=main.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'wreck',team:0,hull:100,hullMax:100,mass:scene.noSelect?5.6:1.48,radius:5,pos:{x:73,z:0},vel:scene.fleeing?{x:82,z:0}:{x:scene.vel.x,z:scene.vel.z},data:{}});
  const decoy=runtime.spawn({type:'wreck',team:0,hull:100,hullMax:100,mass:5.6,radius:6,pos:{x:55,z:-20},vel:{x:0,z:0},data:{}});ensurePhysicsBodySpec(decoy);
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,pos:{x:0,z:-300},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{forcePlayerTarget:true,huntPlayer:true}}});
  for(const e of [...state.entities.values()])if(['payload','wreck','pickup','asteroid'].includes(e.type)&&e.id!==rock.id&&e.id!==decoy.id){runtime.despawn?runtime.despawn(e.id):(e.alive=false);}
  const evs=[];for(const n of ['tether:latchDenied','tether:latched','massline:throw','massline:releaseCancelled','massline:releaseValidated','tether:released','tether:cut','tether:broke'])host.host.bus.on(n,p=>evs.push(n+':'+JSON.stringify(p).slice(0,1100)));
  let seq=0;
  const first=await asWorker(()=>host.tick({tick:++seq,steps:6,commands:[],generation:0}));first.commandSequence=0;leanH.publish(first,{deliver:receive});await pumpLane(lane);
  {const ph=host.host.registry.get('physics');for(let i=0;i<150&&!(ph._sg02&&ph._sg02.records.has(player.id)&&ph._sg02.records.has(rock.id));i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));await new Promise(r=>setTimeout(r,20));}}
  const manager={isOpen:()=>false,pushScreen(){},popScreen(){},top:()=>null,getActiveScreenDef:()=>null};
  input=createUiInput({state:main,bus,registry:{get:()=>null}},manager);
  const key=(type,code,shift=false)=>{const ev={key:code,code,target:doc.body,shiftKey:shift,ctrlKey:false,altKey:false,metaKey:false,repeat:false,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};doc.dispatch(type,ev);win.dispatch(type,ev);};
  const flush=async(rounds=40)=>{for(let i=0;i<rounds;i++){
   const msg=posts.shift();if(!msg){await new Promise(r=>setTimeout(r,0));if(!posts.length)break;continue;}
   if(msg.kind==='clockCommand'){
    const reply=await asWorker(()=>host.tick({...msg,kind:'tick',tick:++seq,steps:1}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;leanH.publish(reply,{deliver:receive});await pumpLane(lane);
   }
  }};
  for(let i=0;i<scene.settle;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
    for(let n=0;n<12&&!scene.noSelect&&state.player.targetId!==rock.id;n++){key('keydown','Tab',true);key('keyup','Tab',true);await flush();for(let i=0;i<3;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}}
  if(!scene.noSelect){assert.equal(state.player.targetId,rock.id,'Shift-Tab selected the wreck');assert.equal(state.player.targetKind,'object','Shift-Tab selects an object (sim)');}const picked=scene.noSelect?rock:state.entities.get(state.player.targetId);assert.equal(picked.id,rock.id,'the 104 wu rock is the selection '+picked.type+JSON.stringify(picked.pos)+JSON.stringify(picked.data).slice(0,200));
  const intended=scene.cursorOnDecoy?decoy:rock;
  if(scene.noSelect||scene.cursorOnDecoy){
   win.dispatch('mousemove',{type:'mousemove',clientX:(intended.pos.x/250+1)*640,
    clientY:(1+intended.pos.z/200)*400,target:doc.body,movementX:0,movementY:0});
  }
  key('keydown','KeyF');await flush();
  for(let i=0;i<90;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  assert.equal(state.player.tether?.targetId,intended.id,'F roped the pointed wreck or the idle Shift-Tab pick '+evs.join(' | '));
  if(!scene.noSelect)assert.equal(state.player.targetId,rock.id,'F preserves the Shift-Tab selection');
  for(let n=0;n<6&&!scene.sameBatch&&state.player.targetId!==foe.id;n++){{const f=host.host.state.entities.get(foe.id);Object.assign(f.data.ai,{passive:false,pirateDisengaged:false,huntPlayer:true,forcePlayerTarget:true});f.pos.x=0;f.pos.z=-300;f.vel.x=0;f.vel.z=0;}key('keydown','Tab');key('keyup','Tab');await flush();for(let i=0;i<3;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}}
  if(scene.sameBatch){{const f=host.host.state.entities.get(foe.id);Object.assign(f.data.ai,{passive:false,pirateDisengaged:false,huntPlayer:true,forcePlayerTarget:true});f.pos.x=0;f.pos.z=-300;f.vel.x=0;f.vel.z=0;}key('keydown','Tab');key('keyup','Tab');}else{assert.equal(state.player.targetId,foe.id,'Tab locked the hostile during the hold');assert.equal(state.player.targetKind,'hostile');}
  const held=state.entities.get(intended.id);
  const tether=state.player?.tether;
  assert.ok(tether?.active,'F latched the rock; tether='+JSON.stringify(tether)+' events='+evs.join(' | '));assert.equal(tether.targetId,intended.id,'the intended wreck is still held');
  key('keyup','KeyF');await flush();

  for(let i=0;i<6;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  const r=state.entities.get(intended.id);
  const sp=Math.hypot(r.vel.x,r.vel.z);
  const fo=state.entities.get(foe.id);const want=Math.atan2(fo.pos.z-r.pos.z,fo.pos.x-r.pos.x);let off=Math.abs(Math.atan2(r.vel.z,r.vel.x)-want);if(off>Math.PI)off=2*Math.PI-off;
  assert.ok(sp>125&&sp<155,'the released wreck leaves at about the 140 launch (the reel spring still adds or takes a few wu/s), speed='+sp+' '+evs.join(' | '));assert.ok(off<0.12,'toward the lock, off by '+off+' rad');
  void held;
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
