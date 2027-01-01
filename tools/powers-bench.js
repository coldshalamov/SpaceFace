import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPointerFrame } from '../src/render/livingPointer.js';
import { createEverywhere } from '../src/render/alien/everywhere.js';
import { oneFeelPhaseTable } from '../src/data/swarmFeelProfile.js';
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
const deck = new T.Mesh(new T.PlaneGeometry(720,540),new T.MeshStandardMaterial({map:steel,color:0x555556,roughness:.86}));
deck.rotation.x = -Math.PI/2;
deck.position.y = -16;
deck.receiveShadow = true;
scene.add(deck);
const models = [];
for (const name of ['kestrel','wasp_production_v1','hornet_production_v1']) {
  const { scene: model } = await new GLTFLoader().loadAsync('/assets/ships/parts/wholeships/'+name+'.glb');
  model.traverse(o => { if (o.isMesh) o.castShadow = true; });
  models.push(model);
}
const names = ['Shove','Pin','Bomb','Pull','Plow','Telekinesis'];
const speed = document.querySelector('select'), output = document.querySelector('output');
speed.value = q.has('t') ? '0' : q.get('speed') || '.25';
let power = q.get('power') || 'shove', tick, animal, F, ships;
const buttons = names.map(name => {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => { power = name.toLowerCase(); speed.value ||= '.25'; if (!+speed.value) speed.value = '.25'; reset(); };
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
  Object.assign(F,{ width:1280,height:720,fade:1,dt:1/60 });
  for (const h of ships || []) scene.remove(h.model);
  const layout = [[0,0,12,0],[64,-32,10,1],[108,51,14,2],[-84,40,11,1],[-175,-46,14,2]];
  let seed = 613;
  if (q.has('crowd')) for (let i=0;i<26;i++) {
    const a = i*2.39996, d = 39+3.95*i;
    layout.push([d*Math.cos(a),d*Math.sin(a),7,1]);
  }
  ships = layout.map(([x,z,r,type],id) => {
    const model = models[type].clone(), size = new T.Box3().setFromObject(model).getSize(new T.Vector3());
    model.scale.multiplyScalar(2*r/Math.max(size.x,size.z));
    model.rotation.y = id ? 2+(seed=seed*16807%2147483647)/2147483647*2 : 0;
    scene.add(model);
    return {model,id,x,z,r,y:0,x0:x,z0:z};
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
      const delta = (t-at)*92/d;
      h.x *= 1+delta; h.z *= 1+delta;
      impacts.set(h.id,h);
    }
    swarm.volleys = [{on:true,fieldId:'demo',centre:origin,age:t,reach,impacts}];
  }
  if (power==='pin' && t>=0) {
    const flight = .18, struggle = Math.max(0,t-flight);
    foe.x += 11*Math.sin(struggle*7);
    foe.z += 3*Math.sin(struggle*14);
    works.pins = [{on:true,age:t,id:1,from:origin,at:foe,fix:{x:64,z:-32,y:0},flight,land:t<flight?-1:flight,
      cut:-1,end:2.6,r:foe.r,fight:.33}];
  }
  const wpp = .5/camera.zoom;
  Object.assign(F.core,{on:true,x,z,y:0,nx:x/(640*wpp),ny:-z/(360*wpp),wpp});
  Object.assign(F.ship,{on:true,x:ship.x,z:ship.z,y:0,r:ship.r,wpp});
  for (const h of ships) h.model.position.set(h.x,0,h.z);
  animal.update(F,camera,swarm,works);
}
function at(t) {
  const end = Math.round(Math.min(5,Math.max(0,t))*60);
  if (end<tick) reset();
  while (tick<end) frame(++tick/60);
  renderer.render(scene,camera);
  output.value = (tick/60).toFixed(2)+' s';
}
globalThis.B = {at,renderer,scene,camera,url:()=>canvas.toDataURL('image/jpeg',.95)};
reset();
at(+q.get('t') || 0);
document.title = 'ready';
let last = performance.now(), remainder = 0;
function play(now) {
  remainder += Math.min(.1,(now-last)/1000)*Number(speed.value)*60;
  last = now;
  if (tick<0 || remainder>=1) {
    if (tick>=210) reset();
    at((tick+Math.floor(remainder))/60);
    remainder %= 1;
  }
  requestAnimationFrame(play);
}
requestAnimationFrame(play);
