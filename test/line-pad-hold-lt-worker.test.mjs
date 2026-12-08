// Input parity (owner rule: every input reaches the same verb): Shift-Tab an object 104 wu away, HOLD the gamepad
// Line button (LT), release it. LT press ropes the selected object, holding reels it, and the LT release must
// launch it at the Tab lock exactly as releasing a held F does. Whole route: a real pad sample -> lane ->
// production worker sim -> main mirror. Sibling of line-shift-tab-hold-f-worker.test.mjs.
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

for(const scene of [{name:'asleep',vel:{x:0,z:0},settle:240},{name:'drifting',vel:{x:3,z:0},settle:0},{name:'cargo panel opens mid-hold: no throw',vel:{x:0,z:0},settle:240,lose:'cargo'},{name:'pad drops mid-hold: no throw',vel:{x:0,z:0},settle:240,lose:'drop'}])test('PAD: Shift-Tab object 104 wu away ('+scene.name+'): hold LT ropes it, release throws it at the Tab lock',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 let oldNav;const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;class El{constructor(){this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){},contains(){return false}};}appendChild(e){this.children.push(e);e.parentNode=this;return e}removeChild(e){this.children=this.children.filter(x=>x!==e)}replaceChildren(...es){this.children=[];for(const e of es)this.appendChild(e)}querySelector(){return new El()}setAttribute(k,v){this.attributes[k]=String(v)}removeAttribute(){}getBoundingClientRect(){return{left:0,top:0,width:0,height:0}}addEventListener(){}removeEventListener(){}remove(){}contains(){return false}getContext(){return null}}
 doc.createElement=()=>new El();doc.head=new El();doc.body=Object.assign(new El(),{tagName:'BODY'});doc.documentElement=Object.assign(new El(),{});doc.documentElement.classList={add(){},remove(){},toggle(){},contains(){return false}};doc.activeElement=doc.body;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  main.render=main.render||{};/* the live page paints no mark for this rock: the press must still rope the selected object */ main.render.getSubmittedLineMark=()=>null;
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift();
  // The production worker has no window: give the in-process host its own inert one so it does not also hear the page's keys (the lane is the only key path).
  const win2=Object.assign(new Target(),{innerWidth:1280,innerHeight:800,setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0,cancelAnimationFrame(){},getComputedStyle:win.getComputedStyle,matchMedia:win.matchMedia});globalThis.window=win2;
  const leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:104,z:0},vel:{x:scene.vel.x,z:scene.vel.z},data:{swarmArenaDebris:true,placeId:'x_pebble'}});
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,pos:{x:0,z:-900},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{},encounter:true}});
  for(const e of [...state.entities.values()])if(['payload','wreck','pickup','asteroid'].includes(e.type)&&e.id!==rock.id){runtime.despawn?runtime.despawn(e.id):(e.alive=false);}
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
    for(let n=0;n<12&&state.player.targetId!==rock.id;n++){key('keydown','Tab',true);key('keyup','Tab',true);await flush();for(let i=0;i<3;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}}
  assert.equal(state.player.targetKind,'object','Shift-Tab selects an object');const picked=state.entities.get(state.player.targetId);assert.equal(picked.id,rock.id,'the 104 wu rock is the selection '+picked.type+JSON.stringify(picked.pos)+JSON.stringify(picked.data).slice(0,200));
  const lock=foe;
  const pad={id:'pad',index:0,connected:true,mapping:'standard',timestamp:1,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0,touched:false})),vibrationActuator:null};oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[pad]},configurable:true});const setLT=on=>{pad.buttons[6]={pressed:on,value:on?1:0,touched:on};pad.timestamp+=1;};const padFrame=async()=>{lane.runner.advance(1/60,1);await flush();};
  /* a pad already held when first seen is a pre-held connect, not a press: ship an idle sample first */
  setLT(false);await padFrame();for(let i=0;i<4;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}await flush();
  setLT(true);await padFrame();
  for(let i=0;i<90;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  const held=state.entities.get(rock.id);
  const tether=state.player?.tether;
  assert.ok(tether?.active,'LT latched the rock; tether='+JSON.stringify(tether)+' events='+evs.join(' | '));assert.equal(tether.targetId,picked.id,'the selected rock is what F roped');
  if(scene.lose){if(scene.lose==='cargo')host.host.state.ui.cargoPanelOpen=true;else{pad.connected=false;pad.timestamp+=1;}await padFrame();for(let i=0;i<12;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}await flush();
   assert.ok(!evs.some(e=>e.startsWith('massline:throw')),'a lost or captured pad is not a release: no throw. '+evs.join(' | '));const rr=state.entities.get(picked.id);assert.ok(Math.hypot(rr.vel.x,rr.vel.z)<100,'the roped body was not hurled');return;}
  setLT(false);await padFrame();

  for(let i=0;i<6;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  const r=state.entities.get(picked.id);
  const sp=Math.hypot(r.vel.x,r.vel.z);
  assert.ok(sp>100,'the released rock is launched, speed='+sp);
  void held;
 }finally{if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
