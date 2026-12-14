// Swarm rock regression, whole worker route: the pilot Shift-Tabs a rock, ropes it with F and presses F again, so the Line lets it go
// (owner ruling 2026-12-13: no throw, the rock keeps its own momentum). The let-go rock is spent: its pick is let go (targetId no longer names it, the assist switch did not flip), so the NEXT F
// ropes the rock under the cursor, not the rock already flying away. Before commit 0c72ed038f4 the stale pick kept the thrown rock selected and F
// went back to it. Key down, held ticks and key up ship through the lane exactly as the sibling does.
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

for(const scene of [{name:'asleep',vel:{x:0,z:0},settle:240}])test('Swarm: Shift-Tab a rock, F ropes it, release throws it; the next F ropes the rock under the cursor ('+scene.name+')',async()=>{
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
  const init=posts.shift(),leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;
  // The production worker has no window: give the in-process host its own inert one so it does not also hear the page's keys (the lane is the only key path).
  const win2=Object.assign(new Target(),{innerWidth:1280,innerHeight:800,setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0,cancelAnimationFrame(){},getComputedStyle:win.getComputedStyle,matchMedia:win.matchMedia});globalThis.window=win2;
  const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode=main.mode='flight';host.host.registry.get('world').enterSector('sector_ceres_belt');
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const rock=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:104,z:0},vel:{x:scene.vel.x,z:scene.vel.z},data:{swarmArenaDebris:true,placeId:'x_pebble'}});
  const other=runtime.spawn({type:'asteroid',team:0,hull:100,hullMax:100,mass:40,radius:6,pos:{x:0,z:130},vel:{x:0,z:0},data:{swarmArenaDebris:true,placeId:'x_pebble'}});
  ensurePhysicsBodySpec(player);ensurePhysicsBodySpec(rock);ensurePhysicsBodySpec(other);
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,pos:{x:0,z:-900},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});
  for(const e of [...state.entities.values()])if(['payload','wreck','pickup','asteroid'].includes(e.type)&&e.id!==rock.id&&e.id!==other.id){runtime.despawn?runtime.despawn(e.id):(e.alive=false);}
  const evs=[];for(const n of ['tether:latchDenied','tether:latched','massline:throw','massline:releaseCancelled','massline:releaseValidated','tether:released','tether:cut','tether:broke'])host.host.bus.on(n,p=>evs.push(n+':'+JSON.stringify(p).slice(0,1100)));
  let seq=0;
  const first=await asWorker(()=>host.tick({tick:++seq,steps:6,commands:[],generation:0}));first.commandSequence=0;leanH.publish(first,{deliver:receive});await pumpLane(lane);
  {const ph=host.host.registry.get('physics');for(let i=0;i<150&&!(ph._sg02&&ph._sg02.records.has(player.id)&&ph._sg02.records.has(rock.id)&&ph._sg02.records.has(other.id));i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));await new Promise(r=>setTimeout(r,20));}}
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
    key('keydown','KeyF');await flush();
  for(let i=0;i<90;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  const tether=state.player?.tether;
  assert.ok(tether?.active,'F latched the rock; tether='+JSON.stringify(tether)+' events='+evs.join(' | '));assert.equal(tether.targetId,picked.id,'the selected rock is what F roped');
  key('keyup','KeyF');await flush();
  for(let i=0;i<6;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  assert.ok(state.player.tether?.active,'letting F up keeps the rock on the line');
  // The second press lets go.
  key('keydown','KeyF');await flush();
  for(let i=0;i<6;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));}
  key('keyup','KeyF');await flush();
  const assistBefore=state.player.targetAssistDisabled;
  for(let i=0;i<20;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%5===0)await flush();}
  assert.ok(!state.player.tether?.active,'the second F ended the Line; tether='+JSON.stringify(state.player.tether)+' events='+evs.join(' | '));
  assert.notEqual(state.player.targetId,rock.id,'the let-go rock is no longer the pick (selection '+state.player.targetId+')');
  assert.equal(state.player.targetAssistDisabled,assistBefore,'letting go left the assist switch as the pilot had it');
  // The cursor goes over the OTHER rock and F is pressed again: the new rope must take the rock under the cursor.
  const op=state.entities.get(other.id).pos;
  win.dispatch('mousemove',{type:'mousemove',clientX:(op.x/250+1)*640,
   clientY:(1+op.z/200)*400,target:doc.body,movementX:0,movementY:0});
  key('keydown','KeyF');await flush();
  for(let i=0;i<90;i++){await asWorker(()=>host.tick({tick:++seq,steps:1,commands:[],generation:0}));if(i%10===0)await flush();}
  await flush();
  const second=state.player.tether;
  assert.ok(second?.active,'the second F latched something; tether='+JSON.stringify(second)+' events='+evs.join(' | '));
  assert.equal(second.targetId,other.id,'the second F ropes the cursor rock '+other.id+', not '+second.targetId+' (thrown rock was '+rock.id+'); selection '+state.player.targetId+' events='+evs.join(' | '));
  key('keyup','KeyF');await flush();
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
