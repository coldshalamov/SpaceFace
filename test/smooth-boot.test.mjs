import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoadingProgressModel } from '../src/ui/loadingProgressModel.js';
import { startBrowserFrameHost } from '../src/ui/uiFrameClock.js';
import { createBootScheduler, waitForBootInput } from '../src/core/bootScheduler.js';
import { runBootInitializers } from '../src/core/bootSystemInit.js';
import { beginBootWork, observeBootWork, reportBootWork, createBootWorkAccumulator } from '../src/core/bootWork.js';
import vm from 'node:vm';

function advance(model, from, to, step = 1000 / 60) {
  let previous = model.snapshot().shown;
  for (let t = from; t <= to; t += step) {
    const value = model.tick(t);
    assert.ok(value >= previous, `rewound at ${t}`); assert.ok(value <= 1);
    previous = value;
  }
  return previous;
}
test('stalled stages creep for 10/30 seconds without claiming the next phase or 100%', () => {
  const m = createLoadingProgressModel();
  m.report({ id:'authored-library', progress:.30 },0,true);
  const a=advance(m,0,1000), b=advance(m,1000,10000);
  assert.ok(b>a+.01); assert.ok(b<.50);
  m.report({ id:'gpu-resources', progress:.90 },10000);
  const c=advance(m,10000,20000), d=advance(m,20000,40000);
  assert.ok(d>c); assert.ok(d<.94); assert.notEqual(m.format(),'100%');
});
test('repeat/late/invalid progress cannot reverse a session', () => {
  const m=createLoadingProgressModel();m.report({id:'authored-visuals',progress:.6},0,true);
  advance(m,0,8000);const before=m.snapshot().shown;
  m.report({id:'authored-library',progress:.3},8000);m.report({progress:NaN},8001);
  advance(m,8000,12000);assert.ok(m.snapshot().shown>=before);
});
test('repeated subwork retains the creep clock and accelerating reports remain monotonic', () => {
  const a=createLoadingProgressModel(),b=createLoadingProgressModel();
  a.report({id:'gpu-resources',progress:.9},0,true);b.report({id:'gpu-resources',progress:.9},0,true);
  for(let t=0;t<=30000;t+=50){a.tick(t);b.report({id:'gpu-resources',progress:.9},t);b.tick(t);}
  assert.ok(Math.abs(a.snapshot().shown-b.snapshot().shown)<1e-6);
});
test('100 is exclusive to finish, including an erroneous progress=1 event', () => {
  const m=createLoadingProgressModel();m.report({id:'entering-flight',progress:1},0,true);
  advance(m,0,100000);assert.ok(m.snapshot().shown<1);assert.notEqual(m.format(),'100%');
  m.finish();advance(m,100000,100500);assert.equal(m.format(),'100%');
});
test('new session resets both completed status and old target', () => {
  const m=createLoadingProgressModel();m.finish();advance(m,0,2000);assert.equal(m.snapshot().shown,1);
  m.report({id:'restoring-save',progress:.05},2000,true);
  assert.equal(m.snapshot().shown,0);assert.equal(m.snapshot().complete,false);
  advance(m,2000,3000);assert.ok(m.snapshot().shown<.08);
});
test('reduced motion reports real progress without speculative creep', () => {
  const m=createLoadingProgressModel();m.setReduced(true);
  m.report({id:'authored-library',progress:.25},0,true);
  advance(m,0,30000);assert.equal(m.snapshot().shown,.25);
  m.finish();m.tick(30001);assert.equal(m.snapshot().shown,1);
});
test('variable frame cadence and a long background interval stay bounded', () => {
  for(const hz of [30,60,144]){
    const m=createLoadingProgressModel();m.report({id:'authored-visuals',progress:.5},0,true);
    advance(m,0,5000,1000/hz);const before=m.snapshot().shown;
    m.tick(24*60*60*1000);assert.ok(m.snapshot().shown-before<=.21);
    m.tick(0);assert.ok(m.snapshot().shown>=before);
  }
});
test('cooperative budget batches tiny hooks; long hooks cause an immediate checkpoint', async () => {
  let time=0,yields=0;const scheduler=createBootScheduler({budgetMs:4,now:()=>time,yieldToMain:()=>{yields++;}});
  for(let i=0;i<3;i++){scheduler.measure('tiny',()=>time++);assert.equal(scheduler.checkpoint(),null);}
  scheduler.measure('fourth',()=>time++);await scheduler.checkpoint();assert.equal(yields,1);
  scheduler.measure('long',()=>time+=23);await scheduler.checkpoint();
  assert.equal(scheduler.snapshot().longestTaskMs,23);assert.equal(scheduler.snapshot().tasks,5);
});

test('startup input gate steps back for pending input and a press, never for a moving pointer', async () => {
  let pending=true,yields=0;const listeners=new Map();
  const host={addEventListener(type,fn,options){listeners.set(type,{fn,options});}};
  await waitForBootInput({host,isInputPending:()=>pending,yieldToMain:()=>{yields++;pending=false;return Promise.resolve();}});
  assert.equal(yields,1);
  for(const type of ['pointerdown','pointerup','pointercancel','mousedown','mouseup','keydown','keyup','touchstart','touchend','touchcancel']) {
    assert.equal(listeners.get(type)?.options?.capture,true,type);
    assert.equal(listeners.get(type)?.options?.passive,true,type);
  }
  // A shipped game keeps streaming while the cursor moves.
  for(const type of ['pointermove','mousemove','wheel']) assert.equal(listeners.has(type),false,type);
});

test('startup input gate is bounded and stops holding once its owner is gone', async () => {
  const host={addEventListener(){}};
  let yields=0;
  await waitForBootInput({host,maxWaitMs:0,isInputPending:()=>true,yieldToMain:()=>{yields++;return Promise.resolve();}});
  assert.equal(yields,0,'a spent cap never holds the warm');
  let live=3;yields=0;
  await waitForBootInput({host,isActive:()=>live-->0,isInputPending:()=>true,yieldToMain:()=>{yields++;return Promise.resolve();}});
  assert.equal(yields,3,'the gate lets go as soon as the title is gone, even with input pending');
  yields=0;
  await waitForBootInput({host,maxWaitMs:20,isInputPending:()=>true,yieldToMain:()=>{yields++;return new Promise(r=>setTimeout(r,5));}});
  assert.ok(yields>=1&&yields<20,`input that never clears holds the warm for at most the cap, got ${yields} yields`);
});

test('ordered async initialization preserves context, order and before-call rollback ownership',async()=>{
  const ctx={},calls=[],attempted=[];let time=0;let yields=0;
  const systems=[{name:'a',init(c){assert.equal(c,ctx);calls.push('a');time+=5;}},
    {name:'no-hook'}, {name:'b',init(){calls.push('b');time+=5;}}];
  const metrics=await runBootInitializers(systems,ctx,{now:()=>time,yieldToMain:()=>{yields++;}},attempted);
  assert.deepEqual(calls,['a','b']);assert.deepEqual(attempted,[systems[0],systems[2]]);
  assert.equal(metrics.tasks,2);assert.equal(yields,3);
});
test('initialization fails with the throwing system in attempted, never runs later hooks', async()=>{
  const attempted=[],sentinel=new Error('init failed');let later=false;
  const systems=[{name:'first',init(){}},{name:'bad',init(){throw sentinel;}},{name:'later',init(){later=true;}}];
  await assert.rejects(runBootInitializers(systems,{}, {yieldToMain:()=>{}},attempted),error=>error===sentinel);
  assert.equal(attempted.length,2);assert.equal(later,false);
});
test('progress observer failures do not affect successful initialization', async()=>{
  let calls=0;await runBootInitializers([{init(){calls++;}}],{}, {yieldToMain:()=>{},onProgress(){throw Error('UI');}});
  assert.equal(calls,1);
});
test('init hook returned promises are not repurposed as dependency barriers', async()=>{
  let second=false;const never=new Promise(()=>{});
  await runBootInitializers([{init(){return never;}},{init(){second=true;}}],{}, {yieldToMain:()=>{}});
  assert.equal(second,true);
});
test('boot checkpoints resume in a task after the title host, without requesting another frame', async t => {
  t.mock.method(performance, 'now', () => 0);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const frames = [];
  const host = startBrowserFrameHost({
    requestAnimationFrame(fn) { frames.push(fn); return frames.length; },
    cancelAnimationFrame() { frames.length = 0; },
  });
  t.after(host.stop);
  let done = false;
  const wait = createBootScheduler().checkpoint(true).then(() => { done = true; });
  assert.equal(frames.length, 1);
  frames.shift()(16);
  await Promise.resolve();
  assert.equal(done, false);
  t.mock.timers.tick(0);
  await wait;
  assert.equal(frames.length, 1, 'only the title host renewed its slot');
});
test('hidden boot advances without delivery of the reserved browser callback', async t => {
  let requests = 0;
  const host = startBrowserFrameHost({
    document: { visibilityState: 'hidden' },
    requestAnimationFrame() { return ++requests; }, cancelAnimationFrame() {},
  });
  t.after(host.stop);
  await createBootScheduler().checkpoint(true);
  assert.equal(requests, 1);
});
test('real work receipts advance only successful units and observer teardown is clean',()=>{
  const receipts=[],owner={};const off=observeBootWork(r=>receipts.push(r));
  const bad=observeBootWork(()=>{throw Error('bad observer');});
  const work=beginBootWork(owner,'textures',4);work.update(1);work.update(2,false);work.update(4);
  assert.equal(receipts[2].completed,1);assert.equal(receipts[2].status,'failed');
  assert.equal(receipts.at(-1).completed,4);assert.equal(receipts.at(-1).owner,owner);
  off();bad();reportBootWork(owner,{status:'complete'});assert.equal(receipts.length,4);
});
// FIRST-PICTURE-1 rewrote this rule: counted work is the honest fraction of
// the stage's band, so complete work reaches the ceiling (the old 18%
// reserve parked the bar at 88-89%). Dynamic totals still never rewind it.
test('counted work reaches the stage ceiling; dynamic totals never rewind it',()=>{
  const acc=createBootWorkAccumulator({id:'gpu-resources',progress:.9});
  const a=acc.accept({key:1,total:10,completed:10});const b=acc.accept({key:2,total:100,completed:0});
  assert.ok(a.progress>.93 && a.progress<=.94+1e-9, `complete work reaches the ceiling, got ${a.progress}`);
  assert.equal(a.progress,b.progress);
  assert.equal(acc.accept({kind:'cook-step',step:'lane',outcome:'sample'}),null);
  assert.equal(acc.accept({kind:'cook-step',step:'failed',outcome:'timeout'}),null);
});
// POLISH-2 / FRAME-QA-4 row 12: two counted passes share a stage band. The detail line reads the
// pass still being worked; when all are in, the pass that finished last names the one verdict.
test('the accumulator names the running pass and the one that finished last',()=>{
  const acc=createBootWorkAccumulator({id:'render-pipelines',progress:.78});
  const textures=acc.accept({key:1,kind:'textures',total:11,completed:11});
  assert.equal(textures.pending,null);
  assert.equal(textures.lastCompletedKind,'textures');
  const scenery=acc.accept({key:2,kind:'geometry',total:27,completed:20});
  assert.equal(scenery.pending.kind,'geometry');
  assert.equal(scenery.pending.completed,20);
  // A finished pass re-reporting complete does not take the line back from the running one.
  const reReport=acc.accept({key:1,kind:'textures',total:11,completed:11});
  assert.equal(reReport.pending.kind,'geometry');
  assert.equal(reReport.lastCompletedKind,'textures');
  const finished=acc.accept({key:2,kind:'geometry',total:27,completed:27});
  assert.equal(finished.pending,null);
  assert.equal(finished.lastCompletedKind,'geometry');
});
test('warm-up milestones earn visible progress, never a step count',()=>{
  const acc=createBootWorkAccumulator({id:'render-pipelines',progress:.78});
  let last=null;
  for(let i=0;i<5;i++){
    last=acc.accept({kind:'cook-step',step:`exact.stage-${i}`,outcome:'resolved'});
  }
  assert.ok(last.progress>.78, 'each milestone moves the bar inside its band');
  assert.equal(last.milestones,5);
});
