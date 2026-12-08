// Live finding 2026-12-07 (lane 1, #1355 c23): in Swarm, a sleeping rock Shift-Tabbed with the cursor still, a light Wasp near the
// cursor, hold F: the Line roped the Wasp. The Swarm throw-assist narrowed the press to throwable hostiles under the cursor and the
// Shift-Tab object fell out of the list. The selection decides: F ropes the selected rock. Sibling of line-shift-tab-hold-f-worker.test.mjs.
// Cloud finding 2026-12-07: Shift-Tab an object 104 wu away, hold F 1.5 s, release. The Line must latch the SELECTED object
// (asleep or drifting), reel it, and the release must launch it at the Tab lock. Hold F: the Line latches the body and you tow it. Release F: it is thrown at the aim point (the Tab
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

for(const scene of [{name:'cursor on the rock',vel:{x:0,z:0},settle:240,swarm:true,cursor:'rock'},{name:'cursor resting on the Wasp',vel:{x:0,z:0},settle:240,swarm:true,cursor:'foe'}])test('Swarm: Shift-Tab rock 104 wu away, a light Wasp beside it ('+scene.name+'): hold F ropes the selected rock, never the Wasp',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;class El{constructor(){this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){},contains(){return false}};}appendChild(e){this.children.push(e);e.parentNode=this;return e}removeChild(e){this.children=this.children.filter(x=>x!==e)}replaceChildren(...es){this.children=[];for(const e of es)this.appendChild(e)}querySelector(){return new El()}setAttribute(k,v){this.attributes[k]=String(v)}removeAttribute(){}getBoundingClientRect(){return{left:0,top:0,width:0,height:0}}addEventListener(){}removeEventListener(){}remove(){}contains(){return false}getContext(){return null}}
 doc.createElement=()=>new El();doc.head=new El();doc.body=Object.assign(new El(),{tagName:'BODY'});doc.documentElement=Object.assign(new El(),{});doc.documentElement.classList={add(){},remove(){},toggle(){},contains(){return false}};doc.activeElement=doc.body;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  main.render=main.render||{};/* the live page paints no mark for this rock: the press must still rope the selected object */ main.render.getSubmittedLineMark=()=>null;
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift(),leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;
  // The production worker has no window: give the in-process host its own inert one so it does not also hear the page's keys (the lane is the only key path).
  const win2=Object.assign(new Target(),{innerWidth:1280,innerHeight:800,setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0,cancelAnimationFrame(){},getComputedStyle:win.getComputedStyle,matchMedia:win.matchMedia});globalThis.window=win2;
  const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:104,z:0},vel:{x:scene.vel.x,z:scene.vel.z},data:{swarmArenaDebris:true,placeId:'x_pebble'}});
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,mass:10,radius:5,pos:scene.swarm?{x:92,z:22}:{x:0,z:-900},data:{defId:'ship_wasp',enemyId:'wasp',fittings:[],intent:{},ai:{hostileTeams:[0]}}});ensurePhysicsBodySpec(foe);
  if(scene.swarm)state.run={kind:'survival',ruleset:'swarm',phase:'combat'};
  for(const e of [...state.entities.values()])if(['payload','wreck','pickup','asteroid'].includes(e.type)&&e.id!==rock.id){runtime.despawn?runtime.despawn(e.id):(e.alive=false);}
  const evs=[];for(const n of ['tether:latchDenied','tether:latched','massline:throw','massline:releaseCancelled','massline:releaseValidated','tether:released','tether:cut','tether:broke'])host.host.bus.on(n,p=>evs.push(n+':'+JSON.stringify(p).slice(0,1100)));
  let seq=0;let cur=null;const pin=()=>{if(!cur)return;const wi=host.host.state.input||(host.host.state.input={});wi.aimWorld={x:cur.x,z:cur.z,active:true};wi.aimIntentActive=true;};
  pin();const first=await asWorker(()=>host.tick({tick:++seq,steps:6,commands:[],generation:0}));first.commandSequence=0;leanH.publish(first,{deliver:receive});await pumpLane(lane);
  {const ph=host.host.registry.get('physics');for(let i=0;i<150&&!(ph._sg02&&ph._sg02.records.has(player.id)&&ph._sg02.records.has(rock.id));i++){pin();await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));await new Promise(r=>setTimeout(r,20));}}
  const manager={isOpen:()=>false,pushScreen(){},popScreen(){},top:()=>null,getActiveScreenDef:()=>null};
  input=createUiInput({state:main,bus,registry:{get:()=>null}},manager);
  const key=(type,code,shift=false)=>{const ev={key:code,code,target:doc.body,shiftKey:shift,ctrlKey:false,altKey:false,metaKey:false,repeat:false,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};doc.dispatch(type,ev);win.dispatch(type,ev);};
  const flush=async(rounds=40)=>{for(let i=0;i<rounds;i++){
   const msg=posts.shift();if(!msg){await new Promise(r=>setTimeout(r,0));if(!posts.length)break;continue;}
   if(msg.kind==='clockCommand'){
    pin();const reply=await asWorker(()=>host.tick({...msg,kind:'tick',tick:++seq,steps:1}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;leanH.publish(reply,{deliver:receive});await pumpLane(lane);
   }
  }};
  for(let i=0;i<scene.settle;i++){pin();await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
    for(let n=0;n<12&&state.player.targetId!==rock.id;n++){key('keydown','Tab',true);key('keyup','Tab',true);await flush();for(let i=0;i<3;i++){pin();await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}}
  assert.equal(state.player.targetKind,'object','Shift-Tab selects an object');const picked=state.entities.get(state.player.targetId);assert.equal(picked.id,rock.id,'the 104 wu rock is the selection '+picked.type+JSON.stringify(picked.pos)+JSON.stringify(picked.data).slice(0,200));
  main.input=main.input||{};cur=scene.cursor==='rock'?{x:104,z:0}:scene.cursor==='foe'?{x:foe.pos.x,z:foe.pos.z}:{x:300,z:-120};main.input.aimWorld={...cur,active:true};main.input.aimIntentActive=true;
  
  pin();
  key('keydown','KeyF');await flush();
  for(let i=0;i<90;i++){pin();await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  const held=state.entities.get(rock.id);
  const tether=state.player?.tether;
  
  
  assert.ok(tether?.active,'F latched the rock; tether='+JSON.stringify(tether)+' events='+evs.join(' | '));assert.equal(tether.targetId,picked.id,'the selected rock is what F roped');
    key('keyup','KeyF');await flush();

  for(let i=0;i<6;i++){pin();await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  const r=state.entities.get(picked.id);
  const sp=Math.hypot(r.vel.x,r.vel.z);
  assert.ok(sp>100,'the released rock is launched, speed='+sp);
  
  void held;
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
