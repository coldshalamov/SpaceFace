import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { crossSun, launchHour } from '../src/ui/tareHandover.js';
import { pumpUiFrame, resetUiFrameClockForTests } from '../src/ui/uiFrameClock.js';
import { createEarlyPressCapture } from '../src/ui/gameGraphWaves.js';

test('the title keeps one Hour request and waits for a flight picture', () => {
  const bus = createBus();
  const early = createEarlyPressCapture({bus, waves:{ drainNow:async () => {} }});
  const status = [];
  launchHour({handoff:{bus}, gameReady:Promise.resolve()}, () => status.push('flight'), () => status.push('failed'));
  assert.deepEqual(early.take(), [{name:'game:new', payload:{
    opening:'hour', starter:'starter_hitch', shipId:'ship_kestrel',
  }}]);
  bus.emit('ui:loadingHidden', {mode:'menu'});
  bus.emit('game:started', {});
  assert.deepEqual(status, []);
  bus.emit('ui:loadingHidden', {mode:'flight'});
  bus.emit('ui:loadingHidden', {mode:'flight'});
  bus.emit('game:startFailed', {});
  assert.deepEqual(status, ['flight']);
});

test('a failed start gives the failure pane back once', async () => {
  const bus = createBus();
  let failed=0;
  launchHour({handoff:{bus},gameReady:Promise.reject(new Error('boot'))},
    () => assert.fail('unpainted'), () => failed++);
  bus.emit('game:startFailed', {});
  await Promise.resolve();
  bus.emit('ui:loadingHidden', {mode:'flight'});
  assert.equal(failed,1);
});

test('three seconds of title, live stick during a slow load and one 380 ms flare', async t => {
  const bus=createBus(), title={hidden:false}, keys=new Set(['KeyW','KeyF']);
  const animations=[], inputs=[], frames=[];
  let address, released=0;
  const flare={style:{},remove(){},animate(_,options){
    const a={duration:options.duration??options};
    animations.push(a);
    return a;
  }};
  const canvas={dispatchEvent(e){inputs.push(e);}};
  class Input { constructor(type, data){ Object.assign(this,data,{type}); } }
  const win={
    MutationObserver:class {disconnect(){}}, MouseEvent:Input, KeyboardEvent:Input,
    document:{body:{append(){}},createElement:()=>flare,hasFocus:()=>true,
      getElementById:id=>id==='gl-canvas'?canvas:null},
    history:{replaceState(_,__,url){address=url;}},
    location:{href:'https://example.test/?opening=tare&beat=tow&hands=1&video=low'},
  };
  t.after(resetUiFrameClockForTests);
  const controller=new AbortController();
  crossSun({
    cut:100, start:async()=>({handoff:{bus},gameReady:Promise.resolve()}),
    signal:controller.signal, title, hud:{remove(){}}, fly:now=>frames.push(now),
    release(){released++;controller.abort();}, controls:()=>({x:317,y:251,keys}),
  },win);
  await Promise.resolve();
  assert.equal(address,'https://example.test/?opening=hour&video=low');
  pumpUiFrame(3099);
  assert.equal(title.hidden,false);
  pumpUiFrame(3100);
  assert.equal(title.hidden,true);
  pumpUiFrame(7200);
  assert.deepEqual(frames,[3100,7200]);
  assert.equal(animations.length,0);
  bus.emit('ui:loadingHidden',{mode:'flight'});
  pumpUiFrame(7300);
  animations[0].onfinish();
  assert.deepEqual(inputs.map(e=>e.code??e.clientX),[317,'KeyW']);
  assert.deepEqual(animations.map(a=>a.duration),[165,215]);
  animations[1].onfinish();
  pumpUiFrame(7700);
  assert.equal(frames.length,3);
  assert.equal(released,1);
});

test('the captured request starts the hungry lean in Helios through onboarding', async t => {
  const { adventure } = await import('./helpers/adventureHaul.mjs');
  const { onboarding } = await import('../src/systems/onboarding.js');
  const { runSession } = await import('../src/systems/runSession.js');
  const { bus, state, registry } = await adventure(t, { credits:5000, after:[runSession,onboarding] });
  registry.get('economy').newGame();
  const early = createEarlyPressCapture({bus, waves:{drainNow:async () => {}}});
  const cancel = launchHour({handoff:{bus}, gameReady:Promise.resolve()}, () => {}, assert.fail);
  t.after(cancel);
  const [{payload}] = early.take();
  // The simulation lane receives the request options before the flight receipt.
  bus.emit('game:newGame', payload);
  bus.emit('game:started', {});
  assert.equal(state.onboarding.hour.beat, 'lean');
  assert.equal(state.onboarding.hour.mood, 'hungry');
  assert.equal(state.player.credits, 0);
  assert.ok(state.entityList.some(e => e.data?.hourRole === 'engine'));
});
