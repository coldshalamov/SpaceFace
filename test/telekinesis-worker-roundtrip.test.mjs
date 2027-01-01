// The whole route for the right-mouse cast: main-thread DOM events -> inputCapture descriptors ->
// the lane's command ring -> the worker's input system -> telekinesisEdges -> the telekinesis
// system -> bodies launched, and the cast record back on the main mirror. Same harness as
// tab-target-worker-roundtrip. The world cursor comes from a stand-in raycast helper on the lane
// helper: the lane's own cursor raycast maps the pointer to the floor, as the real camera does.
import test from 'node:test';
import * as THREE from 'three';
import { createTelekinesisVfx } from '../src/render/telekinesisVfx.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

async function withRoute(run) {
  const stepHook={fn:null};
  const host=createSimHost({onStep:(state)=>stepHook.fn?.(state)}),main=createGameState(47),bus=createBus(),posts=[];let receive,lane;
  const oldDoc=globalThis.document,oldWin=globalThis.window;
  const doc=new Target(),win=new Target();doc.documentElement={classList:{add(){},remove(){}}};doc.body={tagName:'BODY',style:{}};doc.activeElement=doc.body;doc.getElementById=()=>null;doc.hasFocus=()=>true;win.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1'});
  // A real worker has no document: hide it so the sim's input system takes only lane descriptors, never DOM events directly.
  const asWorker=async fn=>{const sink=laneCommandSink();uninstallSimCommandSink();const d=globalThis.document,w=globalThis.window;delete globalThis.document;delete globalThis.window;try{return await fn()}finally{globalThis.document=d;globalThis.window=w;if(sink)installSimCommandSink(sink)}};
  try {
    globalThis.document=doc;globalThis.window=win;win.innerWidth=1280;win.innerHeight=800;Object.assign(win,{setInterval,clearInterval,setTimeout,clearTimeout,performance,requestAnimationFrame:()=>0});win.cancelAnimationFrame=()=>{};win.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
    lane=createSimLaneRuntime({state:main,bus,registry:{},helpers:{raycastToPlane(ndc,out){out.x=ndc.x*500;out.z=-ndc.y*300;return out;}},flags:{lane:'worker',sab:false,warnings:[]},clockMode:'worker-local',channelFactory:()=>({onMessage(fn){receive=fn},post(msg){posts.push(msg)},terminate(){}})});
    const init=posts.shift(),lean=createLeanWorkerHarness({init,host:host.host});stepHook.fn=lean.onStep;
    const ready=await asWorker(()=>host.init({...init,scenarioContract:contract}));receive(structuredClone({kind:'ready',seq:init.seq,...ready,leanTransport:lean.ready}));await lane.readyPromise;
    const {state,runtime}=host.host;state.mode='flight';state.world.currentSectorId='sector_ceres_belt';
    state.run={kind:'survival',phase:'active',ruleset:SWARM_RULESET,wave:1};main.run=state.run;main.mode='flight';
    const player=runtime.spawn({type:'ship',isPlayer:true,team:0,hull:100,hullMax:100,pos:{x:0,z:0},data:{defId:'ship_kestrel',fittings:[],intent:{},ai:{}}});state.playerId=player.id;
    const first=await asWorker(()=>host.tick({tick:1,steps:0,commands:[],generation:0}));first.commandSequence=0;lean.publish(first,{deliver:receive});await pumpLane(lane);
    let seq=1;
    const runCommand=async(msg,steps=1)=>{
      const commands=Array.isArray(msg.commands)?[...msg.commands]:[];
      const reply=await asWorker(()=>host.tick({...msg,commands,kind:'tick',tick:++seq,steps}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;lean.publish(reply,{deliver:receive});
    };
    const drainPosts=async(steps=1)=>{let n=0;for(let i=0;i<12;i++){const msg=posts.shift();if(!msg)break;if(msg.kind==='clockCommand'){await runCommand(msg,steps);n++;}}return n;};
    // Commands the frame pump produces while draining the mirror are cursor/viewport updates: apply
    // them without advancing, exactly as the worker's zero-step clock batch would. The test's own
    // gesture batches advance one step each.
    const flush=async()=>{await drainPosts(1);await lane.runner.prepareWithoutAdvance();await drainPosts(0);await lane.runner.prepareWithoutAdvance();};
    const at=(x,z)=>({clientX:(x/500+1)*640,clientY:(1+z/300)*400});
    const mouse=async(type,button,x,z)=>{win.dispatch('mousemove',{type:'mousemove',...at(x,z),target:doc.body,movementX:0,movementY:0});const ev={type,button,...at(x,z),target:doc.body,movementX:0,movementY:0,timeStamp:1000+seq,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};win.dispatch(type,ev);await flush();};
    const idle=async(n=2)=>{for(let i=0;i<n;i++){win.dispatch('mousemove',{type:'mousemove',clientX:640,clientY:400,target:doc.body,movementX:0,movementY:0});await flush();}};
    await run({ host, main, state, runtime, player, mouse, idle, flush, win });
  } finally { lane?.close(); host.shutdown(); globalThis.document=oldDoc; globalThis.window=oldWin; }
}

const foe = (runtime, x, z, mass = 16) => runtime.spawn({ type: 'ship', team: 1, hull: 100, hullMax: 100, mass, radius: 12, pos: { x, z },
  data: { defId: 'ship_kestrel', fittings: [], intent: {}, ai: {} } });

// The owner's grammar (12-07): RIGHT press-drag-release lays a box, LEFT press-drag-release aims the arrow
// and its release fires, a right tap with no box leaves, Backspace cancels. Every edge goes through the
// DOM capture, the lane descriptors, the worker input system and the telekinesis system, then back to the mirror.
test('right-drag a box over a body, left-drag an arrow, release: the worker throws along the arrow and the mirror sees the cast', async () => {
  await withRoute(async ({ main, state, runtime, mouse, idle }) => {
    const a = foe(runtime, 200, 0);
    await idle();
    await mouse('mousedown', 2, 150, -50);          // right press: enters aim
    assert.equal(state.player.telekinesis.phase, 'aim', 'the right press crosses to the worker and opens aim');
    await mouse('mouseup', 2, 250, 50);             // right release: closes the box, does not fire
    assert.equal(state.player.telekinesis.boxes.length, 1, 'the right drag made one box in the worker');
    assert.equal(main.player.telekinesis.boxes.length, 1, 'the box reaches the main mirror');
    assert.equal(state.player.telekinesis.lastCast, null, 'releasing the right button alone never throws');
    assert.equal(state.player.telekinesis.phase, 'aim');
    await mouse('mousedown', 0, 0, 0);              // left press: the arrow starts (no gun fire)
    await mouse('mouseup', 0, 300, 0);              // left release: the throw
    const tk = state.player.telekinesis;
    assert.ok(tk.lastCast, 'the left release throws');
    assert.ok(tk.lastCast.ids.includes(a.id), 'the boxed body was caught');
    assert.deepEqual(tk.lastCast.dir, { x: 1, z: 0 }, 'along the arrow');
    assert.equal(tk.phase, 'idle');
    await idle(2);
    // This host has no physics owner, so the throw is read where it waits: one queued impulse along the arrow.
    const cmd = consumePhysicsCommand(state.entities.get(a.id));
    assert.equal(cmd?.impulses?.length, 1, 'the boxed body got exactly one impulse');
    assert.ok(cmd.impulses[0].x > 100 && Math.abs(cmd.impulses[0].z) < 1, 'the impulse points along the arrow');
    assert.equal(cmd.impulses[0].provenance?.tag, 'telekinesis');
    assert.ok(main.player.telekinesis.lastCast, 'the cast record returns to the main mirror');
    assert.equal(state.timeScale, 1, 'time is back');
  });
});

test('a RIGHT tap with no box and no drag leaves aim at once, full speed, and never throws', async () => {
  await withRoute(async ({ state, runtime, mouse, idle }) => {
    foe(runtime, 200, 0);
    await idle();
    await mouse('mousedown', 2, 150, -50);
    assert.equal(state.player.telekinesis.phase, 'aim', 'the right press eases into the crawl');
    await mouse('mouseup', 2, 150, -50);            // a tap: no drag, no box
    assert.equal(state.player.telekinesis.phase, 'idle', 'a right tap with no box leaves aim at once');
    assert.equal(state.player.telekinesis.lastCast, null, 'no throw');
    await idle(30);
    assert.equal(state.timeScale, 1);
  });
});


test('worker box selects light and heavy bodies, moves the aim and releases only accepted lives', async () => {
  await withRoute(async ({ main, state, runtime, mouse, idle, win, flush }) => {
    const light = foe(runtime, 190, -25, 12);
    const heavy = foe(runtime, 220, 25, 96);
    const miss = foe(runtime, 350, 180);
    const view = createTelekinesisVfx({ THREE, scene: new THREE.Scene(), eventTarget: win });
    const paint = () => view.update(main, null, { wallDt: 0.06 });
    try {
      await idle(); paint();
      await mouse('mousedown', 2, 145, -70); paint();
      await mouse('mouseup', 2, 265, 70); paint();
      const { bodies } = view._debug;
      assert.equal(bodies.n, 2);
      const li = bodies.ids.indexOf(light.id), hi = bodies.ids.indexOf(heavy.id);
      assert.ok(li >= 0 && hi >= 0);
      assert.ok(bodies.mass[li] < bodies.mass[hi]);
      await mouse('mousedown', 0, 0, 0); paint();
      win.dispatch('mousemove', { type: 'mousemove', target: document.body, clientX: 960, clientY: 400, movementX: 320, movementY: 0 });
      await flush(); paint();
      assert.ok(main.player.telekinesis.vectorFrom);
      await mouse('mouseup', 0, 250, 0); paint();
      const cast = main.player.telekinesis.lastCast;
      assert.deepEqual(cast.ids, state.player.telekinesis.lastCast.ids);
      assert.equal(cast.ids.length, 2);
      for (const body of [light, heavy]) {
        assert.ok(cast.ids.includes(body.id));
        const impulse = consumePhysicsCommand(body).impulses.at(-1);
        const { cast: told } = view.held(), { dir } = told; // what the friend throws by
        assert.ok(told.ids.includes(body.id) && impulse.x > 0 && dir.x > 0);
        assert.ok(Math.abs(impulse.z * dir.x - impulse.x * dir.z) < 0.001);
      }
      assert.ok(!cast.ids.includes(miss.id));
      assert.equal(bodies.n, 0);
    } finally { view.dispose(); }
  });
});
