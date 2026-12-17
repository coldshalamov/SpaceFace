import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNAL_REMIX, sampleSignalRemix, signalCover, attachIntroSignalRemix } from '../src/ui/introSignalRemix.js';
import { installIntroSignalRemix } from '../src/ui/introSignalRemixBoot.js';
import { pumpUiFrame, resetUiFrameClockForTests, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';

// Pure score / optical contracts. Existing geometry/feedback suites still own
// their source engines; these tests must not rebaseline or weaken those suites.
test('32-second negative plays in 18 seconds without seeking or replacing assets', () => {
  assert.equal(SIGNAL_REMIX.sourceSeconds / (SIGNAL_REMIX.sourceSeconds / SIGNAL_REMIX.loopSeconds), 18);
  const src = readFileSync(new URL('../src/ui/introSignalRemix.js', import.meta.url), 'utf8');
  assert(!/currentTime\s*=|Math\.random\(|fetch\(/.test(src));
  assert(src.includes("from './loadingSignalTableaux.js'"));
  assert(!src.includes('new Audio'));
  assert.equal(SIGNAL_REMIX.glyphs.length,16);
});
test('pure edit score is finite, deterministic and bounded for malformed clocks', () => {
  for (const time of [NaN,Infinity,-Infinity,-10,0,1.125,18,350,1e6]) {
    const a=sampleSignalRemix(time,time), b=sampleSignalRemix(time,time);
    assert.deepEqual(a,b);
    for(const n of Object.values(a)) assert(Number.isFinite(n));
    assert(a.zoom>=1.03 && a.zoom<=1.30); assert(a.sculpture>=0 && a.sculpture<=1.11);
    assert(a.splice>=0&&a.splice<=1);assert(a.echo<=.45);
  }
});
test('splices line up with the existing six shot boundaries', () => {
  for (const cut of [0,4,10.4,16.6,22.4,28.8]) assert.equal(sampleSignalRemix(5,cut).splice,1);
  assert.equal(sampleSignalRemix(5,7).splice,0);
});
test('live overprint bridges the movie fade and preserves source-wrap continuity', () => {
  assert(sampleSignalRemix(18,31.8).bridge>.95);
  assert(sampleSignalRemix(18,0).bridge>.95);
  const a=sampleSignalRemix(18,32-1e-5),b=sampleSignalRemix(18,1e-5);
  for(const key of Object.keys(a)) assert(Math.abs(a[key]-b[key])<.0001,key);
});
test('flash reduction removes the splice/tear score, without freezing the slow camera', () => {
  const a=sampleSignalRemix(0,0,true),b=sampleSignalRemix(8,10.4,true);
  assert.equal(a.splice,0);assert.equal(b.splice,0);assert.equal(a.echo,.1);
  assert(Math.abs(a.panX)<.007);assert.notEqual(a.panX,b.panX);
});
test('cover UVs preserve video proportions on ultrawide and portrait screens',()=>{
  assert.deepEqual(signalCover(1280,720,1920,1080),[1,1]);
  assert.deepEqual(signalCover(2560,1080,1920,1080),[1,.75]);
  const portrait=signalCover(390,844,1920,1080);assert(portrait[0]<.27);assert.equal(portrait[1],1);
  assert(signalCover(0,0,0,0).every(Number.isFinite));
});
test('native media proof is attached before the game graph; live title optics remain optional afterwards',()=>{
  const src=readFileSync(new URL('../src/ui/bootEntry.js',import.meta.url),'utf8');
  // LOAD-TIME-1: the graph evaluates in parallel with the film proof, so the proof is
  // observed (void), never awaited ahead of the title chunk.
  const media=src.indexOf('void Promise.all([ring?.ready, artwork?.playbackReady ?? artwork?.ready])');
  const main=src.indexOf("import('./titleEntry.js')");
  const title=src.indexOf("import('./introSignalRemixBoot.js')");
  assert(media>=0 && main>=0 && media>main && title>media, 'title chunk import starts, proof attaches beside it, title optics come after');
  assert(src.includes('.catch(() => { /* Decoration cannot block boot. */ });'));
  assert(!src.includes('bootstrapLoadingTerminal'));
});
test('headless/unsupported hosts keep the original movie untouched',()=>{
  assert.equal(attachIntroSignalRemix(null),null);assert.equal(installIntroSignalRemix({}),null);
  const video={parentNode:{},playbackRate:1};
  const canvas={style:{},setAttribute(){},getContext(){return null;}};
  const errors=[];
  assert.equal(attachIntroSignalRemix(video,{document:{createElement:()=>canvas},onError:e=>errors.push(e.message)}),null);
  assert.equal(video.playbackRate,1);assert.equal(errors.length,1);
});

function coldRemixFixture({ parallel = true } = {}) {
  resetUiFrameClockForTests();
  const observed = [], retired = [], timings = [];
  const parallelStatus = 0x91b1, linkStatus = 0x8b82;
  let complete = false, canvases = 0;
  const noOp = () => {};
  const drawing = new Proxy({}, { get: (_, key) => key === 'canvas' ? null : noOp });
  const gl = new Proxy({
    LINK_STATUS: linkStatus, TEXTURE0: 0, FRAMEBUFFER_COMPLETE: 1,
    getExtension: (name) => parallel && name === 'KHR_parallel_shader_compile'
      ? { COMPLETION_STATUS_KHR: parallelStatus } : null,
    createProgram: () => ({}), createShader: () => ({}),
    compileShader: () => observed.push('compile'), linkProgram: () => observed.push('link'),
    getShaderParameter: () => { observed.push('blocking-shader-status'); return true; },
    getProgramParameter: (_, key) => {
      observed.push(key === parallelStatus ? 'poll' : 'link-status');
      return key === parallelStatus ? complete : true;
    },
    getUniformLocation: (_, key) => key,
    uniform4f: (loc, ...values) => { if (loc === 'timing') timings.push(values); },
    checkFramebufferStatus: () => 1,
    drawArrays: () => observed.push('draw'),
    deleteProgram: () => observed.push('delete-program'),
  }, { get: (target, key) => target[key] ?? noOp });
  const canvas = { style: {}, setAttribute: noOp, addEventListener: noOp, removeEventListener: noOp,
    getContext: () => gl, remove: () => observed.push('remove') };
  const video = { parentNode: { insertBefore: () => observed.push('mount') }, playbackRate: 1,
    readyState: 4, videoWidth: 1920, videoHeight: 1080, duration: 32, currentTime: 0.1,
    addEventListener: noOp, removeEventListener: noOp };
  const document = { createElement: () => canvases++ === 0 ? canvas : { getContext: () => drawing } };
  const env = { setTimeout: (fn) => retired.push(fn) };
  const ctl = attachIntroSignalRemix(video, { document, env });
  const next = (timestamp) => pumpUiFrame(timestamp);
  return { observed, retired, timings, canvas, video, ctl, next, finish: () => { complete = true; } };
}

test('cold remix leaves the movie visible while its program links asynchronously', () => {
  const { observed, retired, canvas, video, ctl, next, finish } = coldRemixFixture();
  assert.deepEqual(observed, ['compile', 'compile', 'link']);
  ctl.resume();
  next(30); next(66);
  assert.deepEqual(observed, ['compile', 'compile', 'link', 'poll', 'poll']);
  assert.equal(video.playbackRate, 1);
  assert.equal(canvas.style.display, 'none');
  finish();
  next(100);
  assert.deepEqual(observed.slice(-4), ['poll', 'link-status', 'mount', 'draw']);
  assert.equal(canvas.style.display, 'block');
  assert.equal(video.playbackRate, 32 / 18);
  assert.equal(ctl.inspect().frameCount, 1);
  ctl.destroy();
  assert.equal(video.playbackRate, 1);
  assert.equal(uiFrameClockBusy(), false);
  assert.deepEqual(observed.slice(-2), ['delete-program', 'remove']);
  assert.equal(retired.length, 0);
});

test('title remix advances by the host UI delta, resets on re-entry and discards hidden time', () => {
  const { ctl, next, finish, timings } = coldRemixFixture();
  finish();
  ctl.resume();
  assert.equal(uiFrameClockBusy(), true, 'one subscription is active for the running title film');
  ctl.resume();
  next(100); // first frame of the subscription: reset delta, elapsed stays 0
  assert.equal(ctl.inspect().frameCount, 1);
  assert.equal(timings.at(-1)[0], 0, 'a new subscription does not consume the pre-subscribe delta');
  next(200); // host uiDt 0.1 s
  assert.equal(ctl.inspect().frameCount, 2, 'a ready film paints once per due host frame');
  assert.ok(Math.abs(timings.at(-1)[0] - 0.1) < 1e-9, 'elapsed follows the host uiDt, not wall time');
  assert.equal(timings.length, 2, 'one draw callback per host frame, never a second');

  ctl.pause();
  assert.equal(uiFrameClockBusy(), false, 'pause cancels the subscription');
  const pausedFrames = ctl.inspect().frameCount;
  next(5200); // host timestamp passes the whole pause; nothing runs while paused
  assert.equal(ctl.inspect().frameCount, pausedFrames, 'no callback survives pause');

  ctl.resume();
  assert.equal(uiFrameClockBusy(), true, 'resume reinstates exactly one subscription');
  next(6000); // host uiDt is the clamped hidden gap; the first resumed frame discards it
  assert.equal(ctl.inspect().frameCount, pausedFrames + 1);
  assert.ok(Math.abs(timings.at(-1)[0] - 0.1) < 1e-9, 'hidden time is discarded on restore');
  next(6016);
  assert.equal(timings.length, 3, 'resume preserves the film frame cap');
  next(6034);
  assert.ok(Math.abs(timings.at(-1)[0] - 0.134) < 1e-9, 'normal UI motion resumes from the preserved elapsed time');
  assert.equal(timings.length, 4, 'resume did not create a duplicate update callback');
  ctl.destroy();
  assert.equal(uiFrameClockBusy(), false);
});

test('closing the title before link completion removes the layer and retires its program later', () => {
  const { observed, retired, video, ctl, finish } = coldRemixFixture();
  ctl.resume();
  ctl.destroy();
  assert.deepEqual(observed, ['compile', 'compile', 'link', 'poll', 'remove']);
  assert.equal(video.playbackRate, 1);
  assert.equal(uiFrameClockBusy(), false);
  assert.equal(retired.length, 1);
  finish();
  retired.shift()();
  assert.deepEqual(observed.slice(-2), ['poll', 'delete-program']);
  assert.equal(retired.length, 0);
});

test('a host without nonblocking link readiness plays the film without starting the remix shader', () => {
  const { observed, canvas, video, ctl } = coldRemixFixture({ parallel: false });
  assert.equal(ctl, null);
  assert.deepEqual(observed, []);
  assert.equal(canvas.style.display, 'none');
  assert.equal(video.playbackRate, 1);
});

function fixture({reduced=false,playing=true,native=false,title=false}={}) {
  resetUiFrameClockForTests();
  const observers=[],idle=new Map(),videoFrames=new Map();let id=0,pumpStamp=0;
  class Element {
    constructor(id='') {this.id=id;this.nodeType=1;this.isConnected=true;this.hidden=false;this.style={};this.listeners=new Map();this.classes=new Set();this.classList={contains:x=>this.classes.has(x),add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};}
    addEventListener(t,fn){if(!this.listeners.has(t))this.listeners.set(t,new Set());this.listeners.get(t).add(fn);}
    removeEventListener(t,fn){this.listeners.get(t)?.delete(fn);}
    emit(t){for(const fn of [...this.listeners.get(t)||[]])fn({target:this});}
    querySelector(){return null;} matches(s){return s.includes('#'+this.id);}
    contains(e){return e===this||e===video&&this===root;}
    closest(){return root;}
  }
  const root=new Element(title ? 'cinematic-splash' : 'boot-overlay'),html=new Element('html'),video=new Element('boot-intro-video');
  if (reduced) html.classList.add('sf-reduce-motion');
  video.parentNode=root;video.readyState=4;video.videoWidth=1920;video.playbackRate=1;video.paused=!playing;
  video.native=native; video.hasAttribute=name=>name==='data-boot-native'&&video.native;
  let plays=0,pauses=0;
  video.play=()=>{plays++;video.paused=false;return Promise.resolve();};
  video.pause=()=>{pauses++;video.paused=true;video.emit('pause');};
  const state={running:false,destroyed:false,resumes:0,pauses:0,preferences:[]};
  const fakeCtl={resume(){state.running=true;state.resumes++;},pause(){state.running=false;state.pauses++;},preferences(p){state.preferences.push(p);},destroy(){state.destroyed=true;state.running=false;},inspect(){return {...state};}};
  video.__sfSignalRemix=fakeCtl;
  const document=new Element('document');document.body=new Element('body');document.documentElement=html;document.hidden=false;
  document.createElement=()=>new Element();document.querySelectorAll=()=>video.isConnected?[video]:[];video.ownerDocument=document;
  class Observer{constructor(fn){this.fn=fn;this.active=true;observers.push(this);}observe(target){this.target=target;}disconnect(){this.active=false;}}
  const env={MutationObserver:Observer,requestAnimationFrame:fn=>{idle.set(++id,fn);return id;},cancelAnimationFrame:n=>idle.delete(n),getComputedStyle:()=>({display:'block',visibility:'visible'}),addEventListener(){},removeEventListener(){}};
  const idleOptions=[];
  if (title) {
    video.requestVideoFrameCallback = fn => { videoFrames.set(++id, fn); return id; };
    video.cancelVideoFrameCallback = n => videoFrames.delete(n);
    env.requestIdleCallback = (fn, options) => { idleOptions.push(options); idle.set(++id, fn); return id; };
    env.cancelIdleCallback = n => idle.delete(n);
  }
  const flush=()=>{const work=[...idle.values()];idle.clear();for(const fn of work)fn(0);pumpStamp+=16;pumpUiFrame(pumpStamp);};
  const present=()=>{const work=[...videoFrames.values()];videoFrames.clear();for(const fn of work)fn(0,{presentedFrames:1});};
  const mutate=(target,records=[])=>{for(const o of [...observers])if(o.active&&o.target===target)o.fn(records);};
  const ctl=installIntroSignalRemix(document,env);
  return {document,env,root,video,html,ctl,state,flush,present,mutate,idle,idleOptions,videoFrames,observers,counts:()=>({plays,pauses})};
}
test('title decoration waits for a delivered movie frame and has no forced idle deadline', () => {
  const f = fixture({ title: true });
  assert.equal(f.idle.size, 0);
  assert.equal(f.videoFrames.size, 1);
  f.present();
  assert.equal(f.videoFrames.size, 0);
  assert.equal(f.idle.size, 1);
  assert.deepEqual(f.idleOptions, [undefined]);
  assert.equal(f.state.resumes, 0);
  f.flush();
  assert.equal(f.state.resumes, 1);
  f.ctl.destroy();
});
test('shared binder installs once, initializes lazily and never owns input',()=>{
 const f=fixture();assert.strictEqual(installIntroSignalRemix(f.document,f.env),f.ctl);
 assert.equal(f.state.resumes,0);assert.equal(uiFrameClockBusy(),true);f.flush();assert.equal(f.state.resumes,1);
 assert(!f.video.listeners.has('keydown'));assert(!f.video.listeners.has('click'));f.ctl.destroy();
 assert.equal(uiFrameClockBusy(),false);
});
test('hiding a loading host stops its video and optical frame work; show restores owned intent',()=>{
 const f=fixture();f.flush();f.root.classList.add('hidden');f.mutate(f.root);
 assert.equal(f.state.running,false);assert.equal(f.video.paused,true);
 f.root.classList.remove('hidden');f.mutate(f.root);assert.equal(f.counts().plays,1);assert.equal(f.state.running,true);f.ctl.destroy();
});
test('externally paused video is never autoplayed by decoration',()=>{
 const f=fixture();f.flush();f.video.pause();f.ctl.refresh();assert.equal(f.counts().plays,0);assert.equal(f.state.running,false);f.ctl.destroy();
});
test('initial reduced motion allocates no renderer; the Motion setting toggles the remix',()=>{
 const f=fixture({reduced:true});assert.equal(f.idle.size,0);assert.equal(f.video.paused,true);
 f.html.classList.remove('sf-reduce-motion');f.mutate(f.html);f.flush();assert.equal(f.state.running,true);
 f.html.classList.add('sf-reduce-motion');f.mutate(f.html);assert.equal(f.state.running,false);
 assert.equal(f.state.preferences.at(-1).motion,true);f.ctl.destroy();
});
test('flash reduction is a separate preference on the actual running controller',()=>{
 const f=fixture();f.flush();f.html.classList.add('sf-reduce-flash');f.mutate(f.html);
 assert.deepEqual(f.state.preferences.at(-1),{motion:false,flash:true});assert(f.state.running);f.ctl.destroy();
});
test('hidden document cancels deferred creation and cannot spend invisible frames',()=>{
 const f=fixture();f.document.hidden=true;f.document.emit('visibilitychange');assert.equal(uiFrameClockBusy(),false);
 f.flush();assert.equal(f.state.resumes,0);f.document.hidden=false;f.document.emit('visibilitychange');f.flush();assert.equal(f.state.running,true);f.ctl.destroy();
});
test('video errors tear down the optional layer instead of affecting the boot owner',()=>{
 const f=fixture();f.flush();f.video.emit('error');assert.equal(f.state.destroyed,true);f.ctl.refresh();f.flush();assert.equal(f.state.resumes,1);f.ctl.destroy();
});
test('detaching a splash/boot host releases its observers, deferred callbacks and renderer',()=>{
 const f=fixture();f.flush();f.video.isConnected=false;
 f.mutate(f.document.body,[{addedNodes:[],removedNodes:[f.root]}]);assert.equal(f.state.destroyed,true);assert.equal(f.ctl.inspect().length,0);
 f.ctl.destroy();f.ctl.destroy();assert(f.observers.every(o=>!o.active));assert.equal(uiFrameClockBusy(),false);
});
test('native boot media cannot acquire an opaque live optical overlay',()=>{
 const f=fixture({native:true});f.flush();f.ctl.refresh();
 assert.equal(f.ctl.inspect().length,0);assert.equal(uiFrameClockBusy(),false);
 assert.equal(f.state.resumes,0);assert.equal(f.counts().pauses,0);f.ctl.destroy();
});
test('native ownership acquired before deferred init prevents the stale renderer from starting',()=>{
 const f=fixture();assert.equal(uiFrameClockBusy(),true);f.video.native=true;f.flush();
 assert.equal(f.state.resumes,0);assert.equal(f.ctl.inspect().length,0);f.ctl.destroy();
});
