import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import * as THREE from 'three';
import { createTargetReticle } from '../src/render/targetReticle.js';
import { resolveSelectionSigil, SIGIL_CLASS } from '../src/render/selectionSigil.js';
import { resolveWorldPresentationEntity } from '../src/world/presentationSources.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

test('real Shift-Tab and Backspace reach the production worker and the main mirror',async()=>{
 const stepHook={fn:null};
 const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane,input;
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
 const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();try{return await fn()}finally{if(sink)installSimCommandSink(sink)}};
 try{
  globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
  const init=posts.shift(),leanH=createLeanWorkerHarness({init,host:host.host});stepHook.fn=leanH.onStep;// The worker realm has no DOM: its keys arrive only as lane commands, never from the main fixture's document.
  globalThis.document=oldDoc;globalThis.window=oldWin;const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));globalThis.document=doc;globalThis.window=win;receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:leanH.ready}));await lane.readyPromise;
  const {state,runtime}=host.host;state.mode='flight';state.world.currentSectorId='sector_ceres_belt';
  const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
  const site=runtime.spawn({type:'wreck',team:0,hull:100,hullMax:100,pos:{x:60,z:0},data:{worldSiteTargetable:true,name:'test site'}});
  const first=await asWorker(()=>host.tick({tick:1,steps:0,commands:[],generation:0}));first.commandSequence=0;leanH.publish(first,{deliver:receive});await pumpLane(lane);
  assert.equal(main.playerId,player.id);assert.ok(main.entities.has(site.id));
  const manager={isOpen:()=>false,pushScreen(){},popScreen(){},top:()=>null,getActiveScreenDef:()=>null};
  input=createUiInput({state:main,bus,registry:{get:()=>null}},manager);
  const press=(code,shiftKey=false)=>{const ev={key:code,code,target:doc.body,shiftKey,ctrlKey:false,altKey:false,metaKey:false,repeat:false,prevented:false,preventDefault(){this.prevented=true},stopPropagation(){},stopImmediatePropagation(){}};doc.dispatch('keydown',ev);win.dispatch('keydown',ev);return ev;};
  let seq=1;const flush=async()=>{for(let i=0;i<12;i++){
   const msg=posts.shift();if(!msg)break;
   if(msg.kind==='clockCommand'){
    const reply=await asWorker(()=>host.tick({...msg,kind:'tick',tick:++seq,steps:1}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;leanH.publish(reply,{deliver:receive});await pumpLane(lane);
   }
  }};
  const ev=press('Tab',true);assert.equal(ev.prevented,true,'Tab never moves DOM focus in flight');
  await flush();
  assert.equal(state.player.targetId,site.id,'Shift-Tab reaches the worker and picks the nearest object');
  assert.equal(main.player.targetId,site.id,'the pick returns to the main mirror');
  { // the circle's subject on the MIRRORED main state: the lock must reach what the reticle draws
    assert.equal(resolveWorldPresentationEntity(main,site.id),main.entities.get(site.id),'the mirror resolves the same body');
    const sub=resolveSelectionSigil(main);
    assert.ok(sub,'the reticle has a subject for the mirrored object lock');
    assert.equal(sub.id,site.id);assert.equal(sub.klass,SIGIL_CLASS.CARGO,'an object lock is the gray circle');
  }
  press('Backspace');await flush();
  assert.equal(state.player.targetId,null,'Backspace clears the lock in the worker');
  press('Tab',true);await flush();
  assert.notEqual(state.player.targetId??null,null,'a new pick after the clear');
  // Swarm round one with the window unfocused: plain Tab still locks the nearest enemy, and the
  // lock comes back on the main mirror (selection never waits on pointer-lock or window focus).
  state.run={kind:'survival',phase:'active',ruleset:SWARM_RULESET,wave:1};main.run=state.run;
  doc.hasFocus=()=>false;
  const foe=runtime.spawn({type:'ship',team:1,hull:100,hullMax:100,pos:{x:90,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{huntPlayer:true},encounter:true}});
  press('Backspace');await flush();
  press('Tab');await flush();
  assert.equal(state.player.targetId,foe.id,'Tab picks the hostile in a Swarm round, unfocused');
  assert.equal(main.player.targetId,foe.id,'and the main mirror sees the lock');
  { const sub=resolveSelectionSigil(main);
    assert.ok(sub,'the reticle has a subject for the mirrored hostile lock');
    assert.equal(sub.id,foe.id);assert.equal(sub.klass,SIGIL_CLASS.HOSTILE,'a hostile lock is the red circle');
    // and the reticle itself, fed the mirrored state frame by frame, draws the lock
    const reticle=createTargetReticle({scene:new THREE.Scene(),eventTarget:new Target()});
    const oldCl=doc.body.classList;doc.body.classList={contains:c=>c==='sf-flight-pointer',add(){},remove(){}};
    try{
      for(let i=0;i<24;i++)reticle.update(main,(x,z,out)=>{out.x=x;out.z=z;return out},{wallDt:1/60,wallT:i/60,reduced:false});
      assert.equal(reticle._debug.lockId,foe.id,'the reticle locked the mirrored hostile');
      assert.equal(reticle._debug.sigilOn,true,'the circle is up');
      assert.equal(reticle.sigil.inspect().visible,true);
      assert.equal(reticle.sigil.inspect().klass,SIGIL_CLASS.HOSTILE);
    }finally{doc.body.classList=oldCl;reticle.dispose()}
  }
  // The leash break is a main-thread bus event: it must cross the lane and drop the lock in the worker.
  bus.emit('ui:selectBreak',{x:1,y:0});await flush();
  assert.equal(state.player.targetId,null,'the leash break crosses to the worker and drops the lock');
  assert.equal(main.player.targetId??null,null,'and the main mirror agrees');
 }finally{input?.dispose();lane?.close();host.shutdown();globalThis.document=oldDoc;globalThis.window=oldWin;}
});
