// (edge pull)  main-thread DOM events -> inputCapture descriptors ->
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
import { isInstantTelekinesisEdge } from '../src/core/clock.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract=JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json',import.meta.url),'utf8'));

async function withRoute(run) {
  const sent=[];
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
      const commands=Array.isArray(msg.commands)?[...msg.commands]:[];for(const c of commands)sent.push(c);
      const reply=await asWorker(()=>host.tick({...msg,commands,kind:'tick',tick:++seq,steps}));reply.commandSequence=Number.isSafeInteger(msg.commandSequence)?msg.commandSequence:0;lean.publish(reply,{deliver:receive});
    };
    const drainPosts=async(steps=1)=>{let n=0;for(let i=0;i<12;i++){const msg=posts.shift();if(!msg)break;if(msg.kind==='clockCommand'){await runCommand(msg,steps);n++;}}return n;};
    const flush=async()=>{await drainPosts(1);await lane.runner.prepareWithoutAdvance();await drainPosts(0);await lane.runner.prepareWithoutAdvance();};
    const at=(x,z)=>({clientX:(x/500+1)*640,clientY:(1+z/300)*400});
    const mouse=async(type,button,x,z)=>{win.dispatch('mousemove',{type:'mousemove',...at(x,z),target:doc.body,movementX:0,movementY:0});const ev={type,button,...at(x,z),target:doc.body,movementX:0,movementY:0,timeStamp:1000+seq,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};win.dispatch(type,ev);await flush();};
    const idle=async(n=2)=>{for(let i=0;i<n;i++){win.dispatch('mousemove',{type:'mousemove',clientX:640,clientY:400,target:doc.body,movementX:0,movementY:0});await flush();}};
    const key=async(type,code)=>{const ev={type,key:code,code,target:doc.body,shiftKey:false,ctrlKey:false,altKey:false,metaKey:false,repeat:false,timeStamp:1000+seq,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}};doc.dispatch(type,ev);win.dispatch(type,ev);await flush();};
    await run({ host, main, state, runtime, player, mouse, idle, flush, win, key, sent });
  } finally { lane?.close(); host.shutdown(); globalThis.document=oldDoc; globalThis.window=oldWin; }
}


// Lane 1 (issue 1355) replayed these sequences on the pushed build and the sim read the release up to a
// 0.5 s tick later because the worker clock only pulled for a left release and a tapped right release.
// A button or key edge is a verb edge: every one that crosses to the worker while time is almost frozen
// must be pull-eligible, so the sim reads it on the next frame.
const edgesOf = (sent) => sent.filter((c) => c && c.t === 'dom' && c.p && c.p.d
  && ['mousedown', 'mouseup', 'keydown', 'keyup'].includes(c.p.d.type)).map((c) => c.p.d);
const label = (d) => `${d.type}:${d.button ?? d.code}`;

test('the owner sequence (right down, left down, drag, left up, right up) crosses the route and every edge pulls a tick', async () => {
  await withRoute(async ({ mouse, idle, sent }) => {
    await idle();
    await mouse('mousedown', 2, -70, -55);
    await mouse('mousedown', 0, -70, -55);
    for (let i = 1; i <= 8; i++) await mouse('mousemove', 0, -70 + i * 17.5, -55 + i * 13.75);
    await mouse('mouseup', 0, 70, 55);
    await mouse('mouseup', 2, 70, 55);
    const edges = edgesOf(sent);
    assert.deepEqual(edges.map(label), ['mousedown:2', 'mousedown:0', 'mouseup:0', 'mouseup:2']);
    for (const d of edges) assert.equal(isInstantTelekinesisEdge(d), true, `${label(d)} must pull a tick`);
  });
});

test('a held right release (a box drag) and the F press and release pull a tick', async () => {
  await withRoute(async ({ mouse, idle, key, sent }) => {
    await idle();
    await mouse('mousedown', 2, -100, -60);
    await mouse('mouseup', 2, 120, 80);
    await key('keydown', 'KeyF');
    await key('keyup', 'KeyF');
    const edges = edgesOf(sent);
    assert.deepEqual(edges.map(label), ['mousedown:2', 'mouseup:2', 'keydown:KeyF', 'keyup:KeyF']);
    for (const d of edges) assert.equal(isInstantTelekinesisEdge(d), true, `${label(d)} must pull a tick`);
  });
});

test('pointer travel and held-key repeats never pull', () => {
  assert.equal(isInstantTelekinesisEdge({ type: 'mousemove' }), false);
  assert.equal(isInstantTelekinesisEdge({ type: 'keydown', code: 'KeyF', repeat: true }), false);
  assert.equal(isInstantTelekinesisEdge({ type: 'resize' }), false);
});
