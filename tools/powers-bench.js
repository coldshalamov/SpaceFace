import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPointerFrame } from '../src/render/livingPointer.js';
import { createEverywhere } from '../src/render/alien/everywhere.js';
import { oneFeelPhaseTable } from '../src/data/swarmFeelProfile.js';
import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';
import { MASS_SEED_DEF } from '../src/data/massSeed.js';
import { FIELD_DEFS } from '../src/data/fields.js';

const q = new URLSearchParams(location.search), canvas = document.querySelector('canvas');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(), camera = new T.OrthographicCamera(-320,320,180,-180,1,800);
camera.position.set(0,400,0);
camera.up.set(0,0,-1);
camera.lookAt(0,0,0);
scene.add(new T.HemisphereLight(0xc0dbed,0x382319,1.25));
const sun = new T.DirectionalLight(0xffe3bd,3.6);
sun.position.set(-160,320,110);
sun.castShadow = true;
Object.assign(sun.shadow.camera,{ left:-320,right:320,top:320,bottom:-320,far:800 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(1024,1024);
sun.shadow.bias = -.0004;
scene.add(sun);
const steel = await new T.TextureLoader().loadAsync('/assets/background/foundry-deck-x3.webp');
steel.colorSpace = T.SRGBColorSpace;
steel.wrapS = steel.wrapT = T.RepeatWrapping;
steel.repeat.set(4,3);
const deck = new T.Mesh(new T.PlaneGeometry(720,540),new T.MeshStandardMaterial({map:steel,color:0x353a40,roughness:.86}));
deck.rotation.x = -Math.PI/2;
deck.position.y = -16;
deck.receiveShadow = true;
scene.add(deck);
const models = [];
for (const name of ['kestrel','wasp_production_v1','hornet_production_v1']) {
  const { scene: model } = await new GLTFLoader().loadAsync('/assets/ships/parts/wholeships/'+name+'.glb');
  model.traverse(o => { if (o.userData.nonRender || o.userData.collision || o.name==='COLLISION_HULL') o.visible = false;
    else if (o.isMesh) o.castShadow = true; });
  models.push(model);
}
const names = ['Shove','Pin','Bomb','Pull','Plow','Telekinesis'];
const speed = document.querySelector('select'), output = document.querySelector('output');
speed.value = q.has('t') ? '0' : q.get('speed') || '.25';
let power = q.get('power') || 'shove', tick, animal, F, ships;
const buttons = names.map(name => {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => { power = name.toLowerCase(); if (!+speed.value) speed.value = '.25'; reset(); };
  speed.before(b);
  return b;
});
const origin = { x:0, y:0, z:0 }, reach = FIELD_DEFS.repulsor.radius, span = oneFeelPhaseTable('repulsor').punchS;
function reset() {
  tick = -1;
  animal?.dispose();
  animal = createEverywhere();
  scene.add(animal.mesh);
  F = createPointerFrame();
  Object.assign(F,{ width:canvas.width,height:canvas.height,fade:1,dt:1/60 });
  for (const h of ships || []) scene.remove(h.model);
  const layout = [[0,0,12,0],[64,-32,10,1],[108,51,14,2],[-84,40,11,1],[-175,-46,14,2]];
  let seed = 613;
  if (q.has('crowd')) for (let i=0;i<35;i++) {
    const a = i*2.39996, d = 42+3.4*i;
    layout.push([d*Math.cos(a),d*Math.sin(a),7,1]);
  }
  ships = layout.map(([x,z,r,type],id) => {
    const model = models[type].clone(), size = new T.Box3().setFromObject(model).getSize(new T.Vector3());
    model.scale.multiplyScalar(2*r/Math.max(size.x,size.z));
    model.rotation.y = id ? 2+(seed=seed*16807%2147483647)/2147483647*2 : 0;
    scene.add(model);
    return {model,id,x,z,r,y:0,x0:x,z0:z,turn:model.rotation.y};
  });
  buttons.forEach(b => b.setAttribute('aria-pressed', String(b.textContent.toLowerCase()===power)));
  camera.zoom = power==='pin' ? 2.2 : 1;
  camera.updateProjectionMatrix();
  frame(-1/60);
}
function frame(t) {
  const [ship,foe] = ships, swarm = {}, works = {};
  for (const h of ships) { h.x = h.x0; h.z = h.z0; }
  let x = 45, z = -48;
  if (power==='shove' && t>=0) {
    const impacts = new Map();
    for (const h of ships.slice(1)) {
      const d = Math.hypot(h.x,h.z), at = d/reach*span;
      if (d>=reach || t<at) continue;
      h.side = Math.atan2(h.z,-h.x); h.at = at;
      const force = 1-d/reach, age = t-at;
      h.y = 12*force*Math.sin(Math.PI*Math.min(1,age/.32));
      h.model.rotation.z = .34*Math.sin(age*23)*Math.exp(-age*5);
      const delta = age*(12+125*force)/d;
      h.x *= 1+delta; h.z *= 1+delta;
      impacts.set(h.id,h);
    }
    swarm.volleys = [{on:true,fieldId:'demo',centre:origin,age:t,reach,impacts}];
  }
  if (power==='pin' && t>=0) {
    const flight = (Math.hypot(foe.x,foe.z)-foe.r)/MASS_SEED_DEF.boltSpeed, struggle = Math.max(0,t-flight);
    foe.x += 11*Math.sin(struggle*7);
    foe.z += 3*Math.sin(struggle*14);
    works.pins = [{on:true,age:t,id:1,from:origin,at:foe,fix:{x:64,z:-32,y:0},flight,land:t<flight?-1:flight,
      cut:-1,end:flight+4,r:foe.r,fight:.33}];
  }
  if (power==='bomb' && t>=0) {
    const land = Math.hypot(56,28)/IMPULSE_CHARGES.charge_standard.throwSpeed;
    const c = {id:1,on:true,x:56*Math.min(1,t/land),z:-28*Math.min(1,t/land),r:10,age:t,
      stuck:land,held:t>=land,armed:t>=land,reach:IMPULSE_CHARGES.charge_standard.radius,gone:-1,boom:t<1.6?-1:1.6};
    if (q.has('edge')) c.x += 267*Math.min(1,t/land);
    works.charges = [c];
    works.edges = [];
    if (c.armed) for (const h of ships) {
      const dx = h.x-c.x, dz = h.z-c.z, d = Math.hypot(dx,dz);
      if (d>=c.reach) continue;
      if (t>=1.6) {
        const k = Math.min(.7,t-1.6)*(1-d/c.reach)*108/d;
        h.x += k*dx; h.z += k*dz;
      }
      if (t<1.7) works.edges.push({...h,by:c,share:1-d/c.reach,flash:c.boom});
    }
    works.edgeN = works.edges.length;
    if (t>=1.6) works.bursts = [{...c,age:t-1.6}];
  }
  if (power==='pull' && t>=0 && t<3.2) {
    const centre = {x:33,z:17}, v = { on:true, centre, fieldId:'demo', age:t, letGo:-1, reach:FIELD_DEFS.well.radius,
      used:[],id:[],x:[],z:[],y:[],r:[],heavy:[],closing:[],taut:[],let:[] };
    for (const h of ships.slice(1)) {
      const heavy = h.id===2, k = (heavy ? .03 : .75)*(1-Math.exp(-t*1.6));
      if (Math.hypot(h.x-centre.x,h.z-centre.z)>v.reach) continue;
      h.x += (centre.x-h.x)*k; h.z += (centre.z-h.z)*k;
      for (const key of ['id','x','z','y','r']) v[key].push(h[key]);
      v.heavy.push(+heavy); v.closing.push(heavy?1:30); v.used.push(1); v.let.push(-1); v.taut.push(Math.min(1,t*3));
    }
    x = centre.x+Math.max(0,t-.24)*31; z = centre.z+Math.max(0,t-.24)*21;
    swarm.hauls = [v];
  }
  if (power==='plow') {
    ship.x = -138;
    const {radius,halfAngleRad,originGap,plow} = FIELD_DEFS.cone;
    const thrown = t<1.9 ? -1 : t-1.9;
    const bodies = ships.slice(1).filter(h => h.x>ship.x && Math.abs(h.z)<(h.x-ship.x+originGap)*Math.tan(halfAngleRad));
    works.hands = [];
    for (const h of bodies) {
      const age = t-.18-h.id*.065;
      if (age<0) continue;
      const slide = 1-Math.exp(-4*age);
      const pocket = 62 + 132*(h.z/154)**2;
      h.x += (ship.x+pocket-h.x)*slide + Math.max(0,thrown)*plow.launchSpeed;
      h.z += 6*Math.sin(3*age+h.id)*slide;
      works.hands.push({...h,on:true,age,lost:-1,thrown,press:.7});
    }
    works.jaws = {on:t>=0,age:t,shut:thrown,fold:-1,dx:1,dz:0,x:ship.x+12,z:0,side:9,
      ax:ship.x+originGap,az:0,y:0,reach:radius,half:halfAngleRad,full:works.hands.length/plow.capacity};
  }
  if (power==='telekinesis' && t>=0) {
    const k = Math.min(1,t/.7), aiming = t<1.55, since = aiming ? -1 : t-1.55;
    const g = {on:true,aiming,drawing:k<1,boxes:1,x0:[25],x1:[25+122*k],z0:[-63],z1:[-63+149*k],since,
      used:[],id:[],x:[],z:[],y:[],r:[],age:[],heavy:[],let:[],thrown:[],aimed:t>.8,ux:.96,uz:-.28};
    for (const h of ships.slice(1)) {
      if (h.x<25 || h.x>g.x1[0] || h.z<-63 || h.z>g.z1[0]) continue;
      h.y = 5*Math.min(1,t*3);
      h.model.rotation.y = h.turn+.19*Math.sin(t*2+h.id);
      h.x += Math.max(0,since)*g.ux*260; h.z += Math.max(0,since)*g.uz*260;
      for (const key of ['id','x','z','y','r']) g[key].push(h[key]);
      g.used.push(1); g.let.push(-1); g.heavy.push(0); g.thrown.push(!aiming); g.age.push(t);
    }
    x = g.x1[0]+Math.max(0,Math.min(1,t-.7))*65; z = g.z1[0]-Math.max(0,Math.min(1,t-.7))*95;
    swarm.lift = g;
    F.charge = aiming ? 1 : Math.min(1,since/8);
  }
  const wpp = 640/canvas.width/camera.zoom;
  Object.assign(F.core,{on:true,x,z,y:0,nx:x/(canvas.width*.5*wpp),ny:-z/(canvas.height*.5*wpp),wpp});
  Object.assign(F.ship,{on:true,x:ship.x,z:ship.z,y:0,r:ship.r,wpp});
  for (const h of ships) h.model.position.set(h.x,h.y,h.z);
  if (q.has('hurt') && Math.round(t*60)===30) animal.flinch();
  F.firing = q.has('fire');
  animal.update(F,camera,swarm,works);
}
function at(t) {
  const end = Math.round(Math.min(5,Math.max(0,t))*60);
  if (end<tick) reset();
  while (tick<end) frame(++tick/60);
  renderer.render(scene,camera);
  output.value = (tick/60).toFixed(2)+' s';
}
// Optional while filming a frozen frame. Time only the skin, grains and heart.
// Leave lighting on the deck and ship shading to the live flight comparison.
async function gpu(samples=24) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { unavailable:'GPU timing extension missing' };
  speed.value = '0';
  const [skin,,heart] = animal.mesh.children, owner = animal;
  const before = skin.onBeforeRender, after = heart.onAfterRender;
  const elapsed = [], next = () => new Promise(resolve=>requestAnimationFrame(resolve));
  let query = null;
  try {
    let calls = 0, start = 0;
    skin.onBeforeRender = () => {
      start = renderer.info.render.calls;
      gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
    };
    heart.onAfterRender = () => {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      calls = renderer.info.render.calls-start;
    };
    for (let i=0;i<samples;i++) {
      if (animal!==owner || +speed.value) throw Error('Keep one frame paused while timing');
      query = gl.createQuery();
      renderer.render(scene,camera);
      for (let n=0; !gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE); n++) {
        if (n>120 || gl.isContextLost()) return { unavailable:'Timer did not complete' };
        await next();
      }
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) elapsed.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
      gl.deleteQuery(query);
      query = null;
    }
    elapsed.sort((a,b)=>a-b);
    const ms = p => elapsed[Math.floor(elapsed.length*p)];
    return { calls, samples:elapsed.length, medianMs:ms(.5), p95Ms:ms(.95) };
  } finally {
    if (query) gl.deleteQuery(query);
    skin.onBeforeRender = before;
    heart.onAfterRender = after;
  }
}
globalThis.B = {at,gpu,renderer,scene,camera,url:()=>canvas.toDataURL('image/jpeg',.95)};
reset();
at(+q.get('t') || 0);
document.title = 'ready';
let last = performance.now(), remainder = 0;
function play(now) {
  remainder += Math.min(.1,(now-last)/1000)*Number(speed.value)*60;
  last = now;
  if (tick<0 || remainder>=1) {
    if (tick>=(power==='pin' ? 280 : 210)) reset();
    at((tick+Math.floor(remainder))/60);
    remainder %= 1;
  }
  requestAnimationFrame(play);
}
requestAnimationFrame(play);
