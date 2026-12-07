// The whole route for the right-mouse cast: main-thread DOM events -> inputCapture descriptors ->
// the lane's command ring -> the worker's input system -> telekinesisEdges -> the telekinesis
// system -> bodies launched, and the cast record back on the main mirror. Same harness as
// tab-target-worker-roundtrip. The world cursor comes from a stand-in raycast helper on the lane
// helper: the lane's own cursor raycast maps the pointer to the floor, as the real camera does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

async function withRoute(run) {
  const host=createSimHost(),main=createGameState(47),bus=createBus(),posts=[];let receive,lane;
  const oldDoc=globalThis.document,oldWin=globalThis.window;
  const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;doc.hasFocus=()=>true;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
  // A real worker has no document: hide it so the sim's input system takes only lane descriptors, never DOM events directly.
  const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();const d=globalThis.document,w=globalThis.window;delete globalThis.document;delete globalThis.window;try{return await fn()}finally{globalThis.document=d;globalThis.window=w;if(sink)installSimCommandSink(sink)}};
  try {
    globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
    lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{raycastToPlane(ndc,out){out.x=ndc.x*500;out.z=-ndc.y*300;return out;}},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
    const init=posts.shift(),ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));receive(structuredClone({kind:'ready',seq:init.seq,...ready}));await lane.readyPromise;
    const {state,runtime}=host.host;state.mode='flight';state.world.currentSectorId='sector_ceres_belt';
    state.run={kind:'survival',phase:'active',ruleset:SWARM_RULESET,wave:1};main.run=state.run;main.mode='flight';
    const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
    const first=await asWorker(()=>host.tick({tick:1,steps:0,commands:[],generation:0}));receive(structuredClone({kind:'clockTick',...first,clockSequence:1}));
    let seq=1;
    const flush=async()=>{for(let i=0;i<12;i++){
      const msg=posts.shift();if(!msg)break;
      if(msg.kind==='clockCommand'){
        const commands=Array.isArray(msg.commands)?[...msg.commands]:[];
        const reply=await asWorker(()=>host.tick({...msg,commands,kind:'tick',tick:++seq,steps:1}));receive(structuredClone({kind:'clockTick',...reply,clockSequence:seq,commandSequence:msg.commandSequence}));
      }
    }};
    const at=(x,z)=>({clientX:(x/500+1)*640,clientY:(1+z/300)*400});
    const mouse=async(type,button,x,z)=>{win.dispatch('mousemove',{type:'mousemove',...at(x,z),target:doc.body,movementX:0,movementY:0});const ev={type,button,...at(x,z),target:doc.body,movementX:0,movementY:0,timeStamp:1000+seq,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};win.dispatch(type,ev);await flush();};
    const idle=async(n=2)=>{for(let i=0;i<n;i++){win.dispatch('mousemove',{type:'mousemove',clientX:640,clientY:400,target:doc.body,movementX:0,movementY:0});await flush();}};
    await run({ host, main, state, runtime, player, mouse, idle, flush, win });
  } finally { lane?.close(); host.shutdown(); globalThis.document=oldDoc; globalThis.window=oldWin; }
}

const foe = (runtime, x, z) => runtime.spawn({ type: 'ship', team: 1, hull: 100, hullMax: 100, mass: 16, radius: 12, pos: { x, z },
  data: { defId: 'ship_kestrel', fittings: [], intent: {}, ai: {} } });

test('hold right, drag a box with the left, release right: the worker throws toward the cursor, the mirror sees the cast', async () => {
  await withRoute(async ({ main, state, runtime, mouse, idle, flush }) => {
    const a = foe(runtime, 200, 0);
    await idle();
    await mouse('mousedown', 2, 150, -50);          // right press: enters aim, stays held
    assert.equal(state.player.telekinesis.phase, 'aim', 'the right press crosses to the worker and opens aim');
    await mouse('mousedown', 0, 150, -50);          // left press: the box corner (no gun fire)
    await mouse('mousemove', 0, 200, 0);
    await mouse('mouseup', 0, 250, 50);             // left release: the box closes, aim stays open
    await flush(); await flush();
    const tk = state.player.telekinesis;
    assert.equal(tk.phase, 'aim', 'closing a box does not end aim');
    assert.equal(tk.boxes.length, 1, 'the left drag made one box in the worker');
    assert.equal(tk.lastCast, null, 'nothing throws until the right button is released');
    await mouse('mouseup', 2, 400, 0);              // right release: throw toward the cursor
    assert.ok(tk.lastCast, 'the right release throws');
    assert.ok(tk.lastCast.ids.includes(a.id), 'the boxed body was caught');
    assert.equal(tk.phase, 'idle');
    await idle(2);
    const e = state.entities.get(a.id);
    // This host has no physics owner, so the throw is read where it waits: one queued impulse along the aim.
    const cmd = consumePhysicsCommand(e);
    assert.equal(cmd?.impulses?.length, 1, 'the boxed body got exactly one impulse');
    assert.ok(cmd.impulses[0].x > 100 && Math.abs(cmd.impulses[0].z) < 1, 'the impulse points at the cursor');
    assert.equal(cmd.impulses[0].provenance?.tag, 'telekinesis');
    assert.ok(main.player.telekinesis.lastCast, 'the cast record returns to the main mirror');
    assert.equal(state.timeScale, 1, 'time is back');
  });
});

test('a right release with no box leaves aim at once and time comes back', async () => {
  await withRoute(async ({ state, runtime, mouse, idle }) => {
    foe(runtime, 200, 0);
    await idle();
    await mouse('mousedown', 2, 150, -50);
    assert.equal(state.player.telekinesis.phase, 'aim');
    await mouse('mouseup', 2, 250, 50);
    assert.equal(state.player.telekinesis.lastCast, null, 'no box, no throw');
    assert.equal(state.player.telekinesis.phase, 'idle', 'a release with nothing boxed exits aim, never stuck');
    await idle(30);
    assert.equal(state.timeScale, 1);
  });
});
