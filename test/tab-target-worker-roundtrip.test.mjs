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

test('Tab stays out of text entry and modals, pins lock identity through death/reuse, cycles while holding fire, and keeps steering pointer-independent', async () => {
  const { createSimulation, SIM_DT } = await import('../src/core/sim.js');
  const { input: inputSys } = await import('../src/systems/input.js');
  const { autoTargetAssist } = await import('../src/systems/autoTargetAssist.js');
  const { weapons } = await import('../src/systems/weapons.js');
  const { flightKeyDownDescriptor, flightKeyUpDescriptor, flightMouseDownDescriptor, flightPointerDescriptor } = await import('../src/core/inputCapture.js');
  const { isPointerControlTarget } = await import('../src/data/inputCapturePredicates.js');
  const { lockedBody } = await import('../src/combat/aimPoint.js');
  const { projectHudContact, createTargetPanel } = await import('../src/ui/targetPanel.js');
  const { createTargetTruth, projectTargetTruth } = await import('../src/combat/targetTruth.js');
  const { occupantGenerationOf } = await import('../src/core/entity.js');
  const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../src/systems/ships.js');
  const { NEW_GAME } = await import('../src/data/newGameDefaults.js');

  const sim = createSimulation({ seed: 4242, systems: [inputSys, autoTargetAssist, weapons] });
  const { state, registry } = sim;
  const controls = registry.get('input');
  const assist = registry.get('autoTargetAssist');
  const wpn = registry.get('weapons');
  const step = () => {
    state.tick += 1;
    state.simTime += SIM_DT;
    controls.update(SIM_DT, state);
    assist.update(SIM_DT, state);
    wpn.update(SIM_DT, state);
  };
  try {
    state.mode = 'flight';
    state.ui = state.ui || {};
    state.ui.screenStack = [];
    const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
      isPlayer: true, pos: { x: 0, z: 0 }, rot: 0,
      fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
    }));
    state.playerId = player.id;
    const foeA = sim.spawn({
      type: 'ship', team: 1, alive: true, pos: { x: 140, z: 0 }, vel: { x: 0, z: 40 }, radius: 12, hull: 100, hullMax: 100,
      data: { ai: { archetype: 'pirate' }, combat: { targetId: player.id }, intent: { fire: true }, callsign: 'Viper-A' },
    });
    const foeB = sim.spawn({
      type: 'ship', team: 1, alive: true, pos: { x: 180, z: 90 }, vel: { x: -20, z: 0 }, radius: 12, hull: 100, hullMax: 100,
      data: { ai: { archetype: 'pirate' }, combat: {}, intent: {}, callsign: 'Viper-B' },
    });

    // 1. Tab stays away from text entry (<input>) and modals (screenStack).
    const fakeInputEl = {
      tagName: 'INPUT', type: 'text', isContentEditable: false,
      closest: (sel) => (sel.includes('input') ? fakeInputEl : null),
    };
    controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'Tab', key: 'Tab', target: fakeInputEl, timeStamp: 10 }));
    step();
    controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'Tab' }));
    assert.equal(state.player.targetId, null, 'Tab in text entry never locks a target');

    state.ui.screenStack = [{ id: 'settings' }];
    controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'Tab', key: 'Tab', timeStamp: 20 }));
    step();
    controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'Tab' }));
    assert.equal(state.player.targetId, null, 'Tab while a modal/screen is open never locks a target');
    state.ui.screenStack = [];

    // 2. Lock foeA via Tab: aimLead publishes accepted target & aim positions + occupantGeneration immediately.
    const tab = flightKeyDownDescriptor(state, { code: 'Tab', key: 'Tab', timeStamp: 30 }, () => ({
      active: true, x: foeA.pos.x, z: foeA.pos.z, pickId: foeA.id, pickGeneration: occupantGenerationOf(foeA),
    }));
    assert.equal(tab.cursorWorld.pickGeneration, occupantGenerationOf(foeA));
    controls.ingestLaneDomEvent(tab);
    step();
    controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'Tab' }));
    assert.equal(state.player.targetId, foeA.id);
    const genA = occupantGenerationOf(foeA);
    assert.ok(genA > 0, 'real enemy carries occupantGeneration');
    assert.equal(state.player.aimLead.targetId, foeA.id);
    assert.equal(state.player.aimLead.targetGeneration, genA);
    assert.equal(state.player.aimLead.targetX, foeA.pos.x);
    assert.equal(state.player.aimLead.targetZ, foeA.pos.z);
    assert.equal(state.player.aimLead.valid, true);
    assert.ok(Math.abs((state.player.aimLead.targetZ + state.player.aimLead.dz) - state.player.aimLead.aimZ) < 1e-6);

    // 3. Incoming reply mismatch: if an entity map already holds a replacement hull at the same numeric id
    //    while the mirrored aimLead still pins genA, lockedBody and projectHudContact refuse the impostor.
    const impostor = {
      id: foeA.id, type: 'ship', team: 1, alive: true, pos: { x: 140, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
      hull: 100, hullMax: 100, data: { ai: { archetype: 'pirate' }, combat: {}, intent: {}, callsign: 'Impostor' },
    };
    Object.defineProperty(impostor, 'occupantGeneration', { value: genA + 500, writable: true, configurable: true, enumerable: false });
    const mirror = {
      mode: 'flight', simTime: state.simTime, tick: state.tick, playerId: player.id,
      player: { ...state.player, aimLead: { ...state.player.aimLead } },
      entities: new Map([[player.id, player], [foeA.id, impostor]]),
      entityList: [player, impostor],
      input: { aimWorld: { x: 50, z: -30 } },
    };
    assert.equal(lockedBody(mirror), null, 'lockedBody refuses a reused id whose generation mismatches pinned aimLead');
    const { selectTab } = await import('../src/combat/targetSelect.js');
    assert.equal(selectTab(mirror, tab.cursorWorld, null).id, null, 'the press cannot follow a replacement');
    assert.equal(selectTab(mirror, null, null, [foeA.id], [genA]).id, null, 'sensor fallback rejects a recycled life');
    assert.equal(resolveSelectionSigil(mirror), null, 'the reticle drops the replaced hull');
    const contact = projectHudContact(mirror, projectTargetTruth(mirror, createTargetTruth()), {});
    assert.equal(contact.subject, null, 'projectHudContact refuses the reused id on a mirrored state');

    // 4. Holding an action (fire + thrust) across foeA death + id reuse: never follows reused id, Tab cycles to real foeB.
    controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyW', key: 'w', timeStamp: 40 }));
    controls.ingestLaneDomEvent(flightMouseDownDescriptor({ button: 0, timeStamp: 41 }, null,
      { clientX: 640, clientY: 360 }, state, () => ({ x: 140, z: 0, active: true })));
    step();
    assert.equal(state.input.fire, true, 'fire is held');
    assert.ok(state.input.moveZ > 0, 'forward thrust is held');

    // Replace foeA's numeric id in place (simulating death + immediate id reuse) while fire + W stay held.
    state.entities.set(foeA.id, impostor);
    const idxA = state.entityList.indexOf(foeA);
    if (idxA >= 0) state.entityList[idxA] = impostor;
    // Move foeB far from pointer so handoff declines and the lock releases instead of following impostor.
    foeB.pos.x = 620; foeB.pos.z = 520;
    step();
    assert.notEqual(state.player.targetId, impostor.id, 'lock never follows a reused numeric id after death');
    assert.equal(state.player.targetId, null, 'with no other hostile inside handoff range, lock releases cleanly');
    assert.equal(state.input.fire, true, 'holding fire survives target death/release');
    assert.ok(state.input.moveZ > 0, 'holding thrust survives target death/release');

    // Now bring foeB into fight range and remove impostor, press Tab while still holding fire + W.
    state.entities.delete(impostor.id);
    state.entityList = state.entityList.filter((e) => e !== impostor);
    foeB.pos.x = 180; foeB.pos.z = 40;
    controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'Tab', key: 'Tab', timeStamp: 60 }));
    step();
    controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'Tab' }));
    assert.equal(state.player.targetId, foeB.id, 'Tab cycles to the real live enemy while holding fire and thrust');
    assert.equal(state.player.aimLead.targetId, foeB.id);
    assert.equal(state.player.aimLead.targetGeneration, occupantGenerationOf(foeB));
    assert.equal(state.input.fire, true);

    // 5. Steering stays completely independent of pointer movement.
    controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code: 'KeyW' }));
    const rotBefore = player.rot;
    for (const [cx, cy] of [[100, 100], [1180, 120], [1180, 700], [80, 680]]) {
      controls.ingestLaneDomEvent(flightPointerDescriptor({ type: 'mousemove', clientX: cx, clientY: cy }, null, state));
      step();
      assert.equal(state.input.turnIntent, 0, `moving pointer to (${cx},${cy}) never steers turnIntent`);
      assert.equal(state.input.moveX, 0, `moving pointer to (${cx},${cy}) never injects lateral moveX`);
      assert.equal(state.input.moveZ, 0, `moving pointer to (${cx},${cy}) never injects thrust moveZ`);
      assert.equal(player.rot, rotBefore);
    }

    // 6. targetPanel distinguishes interactive live card from passive lost fade overlay.
    const oldDoc = globalThis.document;
    const makeNode = (tag = 'div', cls = '') => {
      const attrs = new Map();
      const classes = new Set(cls ? cls.split(' ') : []);
      const node = {
        tagName: tag.toUpperCase(),
        dataset: {},
        style: { display: '' },
        textContent: '',
        firstChild: null,
        _innerHTML: '',
        set innerHTML(v) { this._innerHTML = v; this.firstChild = v ? {} : null; },
        get innerHTML() { return this._innerHTML; },
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
          contains: (c) => classes.has(c),
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null,
        removeAttribute: (k) => attrs.delete(k),
        addEventListener() {},
        blur() {},
        querySelector: () => makeNode(),
        closest(sel) {
          if (sel.includes('[role="button"]') && attrs.get('role') === 'button') return this;
          if (sel === '#hud') return this;
          return null;
        },
      };
      return node;
    };
    const root = makeNode('div', 'sf-hud');
    root.appendChild = (c) => { root.child = c; return c; };
    globalThis.document = { createElement: (t) => makeNode(t) };
    try {
      const panel = createTargetPanel({ state, bus: sim.bus });
      panel.update({ slow: true });
      assert.equal(isPointerControlTarget(panel.el), true, 'live target disclosure card is an interactive control');
      // Kill foeB so the panel enters its passive sf-target--lost fade.
      foeB.alive = false;
      step();
      panel.update({ slow: true });
      assert.equal(panel.el.classList.contains('sf-target--lost'), true, 'lost target enters fade state');
      assert.equal(isPointerControlTarget(panel.el), false, 'fading lost-target overlay is passive so gun fire passes through');
    } finally {
      globalThis.document = oldDoc;
    }
  } finally {
    sim.dispose();
  }
});
