// Worker route: Shift-Tab remains selected while the live pointer decides which body F ropes.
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

for(const scene of [{name:'cursor on the rock',vel:{x:0,z:0},settle:240,swarm:true,cursor:'rock'},{name:'cursor resting on the Wasp',vel:{x:0,z:0},settle:240,swarm:true,cursor:'foe'},{name:'cursor leaves the canvas over the Wasp',vel:{x:0,z:0},settle:240,swarm:true,cursor:'foe',leave:true}])test('Swarm: Shift-Tab rock 104 wu away, a light Wasp beside it ('+scene.name+'): hold F ropes the pointed body when the canvas owns the pointer',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;class El{constructor(){this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){},contains(){return false}};}appendChild(e){this.children.push(e);e.parentNode=this;return e}removeChild(e){this.children=this.children.filter(x=>x!==e)}replaceChildren(...es){this.children=[];for(const e of es)this.appendChild(e)}querySelector(){return new El()}setAttribute(k,v){this.attributes[k]=String(v)}removeAttribute(){}getBoundingClientRect(){return{left:0,top:0,width:0,height:0}}addEventListener(){}removeEventListener(){}remove(){}contains(){return false}getContext(){return null}}
 doc.createElement=()=>new El();doc.head=new El();doc.body=Object.assign(new El(),{tagName:'BODY'});doc.documentElement=Object.assign(new El(),{});doc.documentElement.classList={add(){},remove(){},toggle(){},contains(){return false}};doc.activeElement=doc.body;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const canvas=Object.assign(new Target(),{tagName:'CANVAS',getBoundingClientRect:()=>({left:0,top:0,right:1280,bottom:800})});
 doc.getElementById=(id)=>id==='gl-canvas'?canvas:null;
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  main.render=main.render||{};/* the live page paints no mark for this rock: the press must still rope the selected object */ main.render.getSubmittedLineMark=()=>null;
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{raycastToPlane(ndc,out){out.x=ndc.x*250;out.z=-ndc.y*200;return out;}},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift(),leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;
  // The production worker has no window: give the in-process host its own inert one so it does not also hear the page's keys (the lane is the only key path).
  const win2=Object.assign(new Target(),{innerWidth:1280,innerHeight:800,setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0,cancelAnimationFrame(){},getComputedStyle:win.getComputedStyle,matchMedia:win.matchMedia});globalThis.window=win2;
  const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode=main.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:104,z:0},vel:{x:scene.vel.x,z:scene.vel.z},data:{swarmArenaDebris:true,placeId:'x_pebble'}});
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,mass:10,radius:5,pos:scene.swarm?{x:92,z:22}:{x:0,z:-900},data:{defId:'ship_wasp',enemyId:'wasp',fittings:[],intent:{},ai:{hostileTeams:[0]}}});ensurePhysicsBodySpec(foe);
  if(scene.swarm)state.run={kind:'survival',ruleset:'swarm',phase:'combat'};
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
  const underPointer=scene.cursor==='foe'?foe:rock;
  const intended=scene.leave?rock:underPointer;
  // The Wasp's AI flies it off its authored mark during the settle ticks, which
  // would put the cursor for it past the canvas edge (x>250wu maps beyond
  // 1280px) and F would rightly fall back to the selection. Pin it back beside
  // the rock, as spawned, so the pointer scene is the one named above.
  foe.pos.x=92;foe.pos.z=22;if(foe.vel){foe.vel.x=0;foe.vel.z=0;}
  win.dispatch('mousemove',{type:'mousemove',clientX:(underPointer.pos.x/250+1)*640,
   clientY:(1+underPointer.pos.z/200)*400,target:canvas,movementX:0,movementY:0});
  if(scene.leave) canvas.dispatch('pointerleave',{target:canvas});
  key('keydown','KeyF');await flush();
  for(let i=0;i<90;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  const tether=state.player?.tether;
  
  
  assert.ok(tether?.active,'F latched; tether='+JSON.stringify(tether)+' events='+evs.join(' | '));assert.equal(tether.targetId,intended.id,'F uses Shift-Tab after canvas exit and the pointer inside it');
  assert.equal(state.player.targetId,picked.id,'F leaves the Shift-Tab selection alone');
    key('keyup','KeyF');await flush();

  // Owner ruling 2026-12-13: F has no hold and no throw. Letting the key up throws nothing.
  for(let i=0;i<6;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  assert.equal(evs.find(e=>e.startsWith('massline:throw:')),undefined,'letting F up throws nothing: '+evs.join(' | '));
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
