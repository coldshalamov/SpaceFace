// node scripts/foundry-bench.mjs --page=thing-bench --out=... under game-lock.
// For interactive use open /tools/thing-bench.html?opening=tare
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadModelTruthCensus } from '../src/data/modelTruth.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { buildHoldGeometry } from '../src/render/wreckHoldKit.js';
import { lampSurface, steelFinish } from '../src/render/holdSurface.js';
import { FOUNDRY_NIGHT_STEEL_TEXTURE } from '../src/render/arenaSets/foundrySteelSheet.js';
import { fitDrawer } from '../src/render/opening/thing/drone.js';
import { createThing } from '../src/render/opening/thing/draw.js';
import { createTaking } from '../src/render/opening/thing/taking.js';
import { smoothstep as ease } from '../src/render/friendShape.js';
import { createLivingPointer, createPointerFrame } from '../src/render/livingPointer.js';

const params = new URLSearchParams(location.search);
const scripted = params.has('script');
const el = id => document.getElementById(id);
const bench = globalThis.__foundryBench = { ready:false, standIns:[
  'Ward Nine wall and deck, bench lighting, no simulation, HUD, bloom or combat',
], failedBodies:[] };
if (!scripted && params.get('opening') !== 'tare') {
  el('read').value = 'Open with ?opening=tare';
} else {
  main().catch(err => { bench.error = el('read').value = err.stack; });
}

async function main() {
  const canvas = el('view'), W = canvas.width, H = canvas.height;
  const renderer = new T.WebGLRenderer({canvas, antialias:true, preserveDrawingBuffer:scripted});
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  bench.machine = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown';
  const room = new T.Scene(), ship = new T.Scene();
  const camera = new T.PerspectiveCamera(50,W/H,.1,1200);
  camera.up.set(0,0,-1);
  const [asset,sheet] = await Promise.all([
    new GLTFLoader().loadAsync('/assets/ships/parts/places/place_mining_drone.glb'),
    new T.TextureLoader().loadAsync('/'+FOUNDRY_NIGHT_STEEL_TEXTURE),
    loadModelTruthCensus(),
  ]);
  const drone = fitDrawer(asset.scene);
  ship.add(drone.root);
  const vault = VAULT_BY_SECTOR.sector_io_reach;
  const {geometry,strip} = buildHoldGeometry(vault);
  const steel = steelFinish(strip);
  sheet.colorSpace = T.SRGBColorSpace;
  await steel.wear(Promise.resolve(sheet),true);
  const wall = new T.Mesh(geometry,[steel.surface,lampSurface(),steel.surface]);
  wall.position.set(-vault.offset-104,-9,0);
  room.add(wall);
  for (const scene of [room,ship]) {
    const sun = new T.DirectionalLight(0xffe5c3,scene===room ? .85 : 2.4);
    sun.position.set(-6,5,2);
    const rim = new T.DirectionalLight(0xa9dfff,scene===room ? .42 : 2);
    rim.position.set(4,2,-5);
    scene.add(sun,rim,new T.HemisphereLight(0xc2dcff,0x876955,scene===room ? .42 : 1.4));
  }
  const thing = createThing(), grade = createTaking();
  const friend = createLivingPointer(), frame = createPointerFrame();
  frame.right.x = 1;
  frame.up.z = -1;
  const target = new T.WebGLRenderTarget(W,H,{colorSpace:T.SRGBColorSpace});
  const stages = {
    lamp:[0,0], moths:[60,0], flood:[2460,4], whole:[9216,9], fading:[1202,6],
    scrap:[12,0], fed:[40,1], spent:[22,1], companion:[320,5], grown:[1280,9],
  };
  const names = Object.keys(stages);
  const heights = [230,150,54,10];
  const armCount = n => [15,19,59,151,418,418,1202,3497,3497].filter(k=>n>k).length;
  const stage = el('stage'), height = el('height'), count = el('count');
  names.forEach(s => stage.add(new Option(s,s)));
  stage.value = 'whole';
  let mouse, history = [], last = 0;
  canvas.onpointermove = e => {
    const r = canvas.getBoundingClientRect();
    mouse = {x:W*((e.clientX-r.left)/r.width-.5),y:H*(.5-(e.clientY-r.top)/r.height)};
  };
  canvas.onpointerleave = () => { mouse = null; history = []; };
  function gesture(t,h) {
    const pace = 2.5 * ease((t-7)/1.7) * (1-ease((t-9.5)/1.6));
    return {x:Math.min(236,h*1.06)*(Math.cos(t*.93+pace*2.6)*.81+.3),
      y:Math.min(147,h*.64)*Math.sin(t*1.36+pace*3.4)};
  }
  function movie(t) {
    if (t<1.5) return ['lamp',54,0,0,0,0];
    if (t<4.5) return ['moths',54,Math.min(60,1+Math.floor(59*ease((t-1.8)/1.1))),0,t-1.5,0];
    if (t<5.8) {
      const u = (t-4.5)/1.3;
      return ['flood',54+38*ease(u),60+Math.floor(9156*u*u),Math.floor(9*u),t-4.5,0];
    }
    if (t<10) return ['whole',92+138*ease((t-5.8)/1.85),9216,9,2,Math.min(1,(t-5.8)/1.9)];
    const u = ease((t-10)/4.5);
    const n = Math.round(12+9204*(1-u)**5);
    return [n===12?'scrap':'fading',230-176*u,n,armCount(n),2,1];
  }
  let draws = 0;
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query = null;
  function show(t, mode, h, n, arms, age = .6, unfold = 1, look = 0, live = false) {
    const ppm = H/(2*h*Math.tan(25*Math.PI/180));
    const dark = mode==='moths' || (mode==='lamp' && t<1.5);
    camera.position.set(0,h,0);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    const pos = live && mouse ? mouse : gesture(t,h);
    let past = gesture(t-.06,h), dt = .06;
    if (live && mouse) {
      history.push({...pos,t});
      while (history.length>1 && history[1].t<t-.06) history.shift();
      past = history[0];
      dt = Math.max(.001,t-past.t);
    }
    const hand = { x:pos.x/ppm,y:pos.y/ppm,vx:(pos.x-past.x)/ppm/dt,vy:(pos.y-past.y)/ppm/dt,
      nx:2*pos.x/W,ny:2*pos.y/H };
    const input = { hand, hull:{x:0,y:0}, grains:n, arms, time:t, age, unfold,
      pxPerM:ppm, mood:mode, reach:[] };
    if (mode==='whole' && unfold===1) input.reach[4] = {x:51,y:-7};
    const share = thing.update(input,camera,W,H,look);
    const light = dark ? 0 : mode==='flood' ? .08*ease(age) : .25 + .75*ease(unfold*2);
    renderer.info.reset();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x070e16);
    renderer.clear();
    if (light) renderer.render(room,camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    grade.draw(renderer,camera,target.texture,thing.body,light);
    if (light && (mode!=='flood' || age>.36)) {
      drone.root.rotation.y = Math.PI/2 + .34*Math.sin(t*.64);
      drone.update(t,thing.body.grade,.45*Math.sin(t*3),mode==='lamp');
      renderer.render(ship,camera);
    }
    const before = renderer.info.render.calls;
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
    if (thing.mesh.visible) renderer.render(thing.mesh,camera);
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
    draws = renderer.info.render.calls - before;
    if (share) {
      Object.assign(frame,{fade:share,t,dt:Math.min(.05,Math.max(0,t-last))});
      Object.assign(frame.core,{on:true,nx:hand.nx,ny:hand.ny,x:hand.x,y:0,z:-hand.y,wpp:1/ppm});
      Object.assign(frame.body,{x:hand.x,y:0,z:-hand.y,wpp:1/ppm});
      Object.assign(frame.home,{x:-pos.x,y:-pos.y,hull:3*ppm});
      frame.lens.y = h;
      friend.draw(frame);
      renderer.render(friend.body,camera);
      renderer.render(friend.mesh,camera);
    }
    last = t;
  }
  const sequence = (t,live=false) => show(t,...movie(t),0,live);
  const stripCanvas = el('strip'), ctx = stripCanvas.getContext('2d');
  function tile(k,t) {
    const row = Math.floor(k/names.length), col = k%names.length;
    const mode = names[col], h = heights[row];
    show(t,mode,h,...stages[mode],mode==='moths'?1.95:.59);
    const x = col*240, y = row*160;
    ctx.drawImage(canvas,x,y,240,135);
    ctx.fillStyle = '#0e131b';
    ctx.fillRect(x,y+135,240,25);
    ctx.fillStyle = '#acc2ce';
    ctx.font = '14px monospace';
    ctx.fillText(mode+'  /  '+h+' m',x+8,y+152);
  }
  async function measure() {
    const samples = [];
    const queries = [];
    let prev;
    for (let i=0;i<95;i++) {
      const now = await new Promise(requestAnimationFrame);
      if (i>=15) samples.push(now-prev);
      prev = now;
      query = timer && i>=15 && i%4===0 ? gl.createQuery() : null;
      sequence(8+i/60);
      if (query) queries.push(query);
      query = null;
    }
    const gpu = queries.filter(q=>gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))
      .map(q=>gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);
    queries.forEach(q=>gl.deleteQuery(q));
    samples.sort((a,b)=>a-b);
    const pixel = new Uint8Array(4);
    const sync = () => gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    sync();
    const start = performance.now();
    for (let i=0;i<40;i++) renderer.render(thing.mesh,camera);
    sync();
    bench.states = {draws,median:samples[40],p95:samples[76],fps:80000/samples.reduce((a,b)=>a+b),
      syncedBodyMs:(performance.now()-start)/40,
      gpuMs:timer && !gl.getParameter(timer.GPU_DISJOINT_EXT) ? gpu.sort((a,b)=>a-b)[gpu.length>>1] : null};
  }
  const clip = params.get('view')==='clip';
  bench.order = clip ? Array.from({length:45},(_,i)=>i) :
    ['oil','porcelain','deep','drawer','moths','flood','fed','scrap','friend','strip'];
  bench.shoot = async name => {
    const shot = (file,c=canvas) => ({file:file+'.jpg',url:c.toDataURL('image/jpeg',.96)});
    if (clip) return Array.from({length:10},(_,j)=>{
      const i = name*10+j;
      sequence(i/30);
      return shot(String(i).padStart(4,'0'));
    });
    if (name==='strip') {
      for (let k=0;k<40;k++) tile(k,8);
      return [shot(name,stripCanvas)];
    }
    if (name==='drawer') show(7,'lamp',10,0,0);
    else if (name==='moths') sequence(3.45);
    else if (name==='flood') sequence(5.12);
    else if (name==='fed') show(7,'fed',54,40,1);
    else if (name==='friend') show(7,'companion',54,320,5);
    else if (name==='scrap') sequence(14.9);
    else show(8,'whole',230,9216,9,2,1,['oil','porcelain','deep'].indexOf(name));
    return [shot(name)];
  };
  if (scripted) {
    if (!clip) await measure();
    bench.programs = renderer.info.programs.length;
    bench.ready = true;
    return;
  }
  let play = performance.now(), i = 0;
  el('play').onclick = () => { play = performance.now(); history=[]; };
  el('compare').onclick = () => { stripCanvas.hidden = !stripCanvas.hidden; };
  stage.onchange = () => { play=null; count.value=stages[stage.value][0]; };
  height.onchange = el('look').onchange = () => { play=null; };
  count.oninput = () => { play=null; stage.value=+count.value>320?'fading':+count.value?'fed':'lamp'; };
  function animate(now) {
    const t = now/1000, n = +count.value;
    if (!stripCanvas.hidden) tile(i++%40,t);
    if (play!==null) sequence(((now-play)/1000)%15,true);
    else {
      const mode = stage.value;
      const arms = mode==='fading' ? armCount(n) : mode==='fed' ? Math.min(5,Math.ceil((n-12)/62)) : stages[mode][1];
      show(t,mode,+height.value,n,arms,mode==='moths'?2.4:.6,1,el('look').selectedIndex,true);
    }
    el('read').value = thing.body.count+' / '+thing.body.tips.length+' arms';
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}
