import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CombatContactVfx, combatContactExtent, reflectedContactExtent } from '../src/render/vfx/combatContactVfx.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createAsteroidMotionTracker } from './helpers/asteroidMotionHarness.mjs';
import { createGameplayExplosion } from '../scripts/lib/vfxGameplayExplosion.mjs';
import { createGameplayWorldEvents } from '../scripts/lib/vfxGameplayWorldEvents.mjs';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { vfx } from '../src/render/vfx.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { mining } from '../src/systems/mining.js';
import { haul } from '../src/systems/haul.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { SALVAGE_LAMP_QUADS_PER_WRECK, salvageLampLive } from '../src/render/salvageLamp.js';
import { entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals } from '../src/sim/runtime/simReadModel.js';

function harness(capacity=24){
  const scene=new THREE.Scene(),root=new THREE.Group();
  root.userData.visualBounds={center:[0,1,0],size:[20,8,12]};scene.add(root);
  const body={id:1,type:'ship',alive:true,pos:{x:20,z:10},radius:10,rot:0,data:{}};
  const state={simTime:0,tick:12,settings:{video:{}},entities:new Map([[1,body]]),render:{scene,meshes:new Map([[1,root]])}};
  const origin={x:0,z:0},pool=new CombatContactVfx(scene,{capacity,toLocal:(x,z,out)=>{out.x=x-origin.x;out.z=z-origin.z;return out;}});
  const update=t=>{state.simTime=t;pool.update(state);};
  const p={targetId:1,otherId:2,tick:12,pos:{x:30,z:10},normal:{x:-1,z:0},feelDeltaV:34,deltaV:18,
    incoming:{x:-90,z:35},outgoing:{x:90,z:35},subsystemId:'drive'};
  return{scene,root,body,state,pool,origin,update,p};
}
function data(pool){const out=[];for(let i=0;i<pool.batch.count;i++)for(const attr of pool.batch.attributes)for(let k=0;k<4;k++)out.push(attr.array[i*4+k]);return out;}

test('a 78-piece pileup keeps every contact on one compact mesh with close-up lip and taper detail', t => {
  const h = harness();
  t.after(() => h.pool.dispose());
  for (let i = 0; i < 13; i++) {
    assert.ok(h.pool.emit('consequence', { ...h.p, otherId: i + 2, pos: { x: 30 + i, z: 10 } }, h.state));
  }
  h.update(.2);
  const { mesh, roots } = h.pool;
  assert.ok(roots.length === 1 && roots[0] === mesh && mesh.visible);
  assert.equal(mesh.count, 78);
  const { geometry } = mesh, positions = geometry.getAttribute('position');
  assert.ok(geometry.index.count / 3 * mesh.count <= 22464);
  assert.ok(positions.count * mesh.count <= 13338);
  const along = new Set(), across = new Set();
  for (const index of geometry.index.array) {
    along.add(positions.getX(index));
    across.add(positions.getY(index));
  }
  const path = [...along].sort((a, b) => a - b);
  assert.ok(path[0] === 0 && path.at(-1) === 1 && along.has(.5));
  assert.ok(path[1] <= .021 && path.at(-2) >= .979, 'fine steps remain at both tapered ends');
  for (const v of [-1, -.5, 0, .5, 1]) assert.ok(across.has(v), 'rolled sections retain their extrema');
  const arc = Math.abs(h.pool.batch.attributes[1].getZ(0) - h.pool.batch.attributes[1].getY(0));
  for (let i = 1; i < path.length; i++) {
    const sagitta = 1 - Math.cos(arc * (path[i] - path[i - 1]) * .5);
    assert.ok(sagitta < .001, 'the pressure arc stays within a thousandth of its radius');
  }
  h.update(.25);
  assert.ok(mesh.geometry === geometry && mesh.geometry.getAttribute('position') === positions);
});

test('collision consequences use bounded world extents rather than dimensionless camera trauma',()=>{
  assert.ok(combatContactExtent(7,34,true)>5);
  assert.ok(combatContactExtent(7,34,true)>combatContactExtent(7,34,false));
  assert.ok(combatContactExtent(70,150,true)<=17);
  const h=harness(),before=structuredClone(h.body);h.pool.emit('consequence',h.p,h.state);h.update(.2);
  assert.equal(h.pool.batch.count,6);assert.ok(h.pool.slots[0].radius>6);
  assert.deepEqual(h.body,before,'presentation cannot change the collision receiver');
  assert.equal(h.pool.slots[0].y,.15,'accepted consequence keeps its original contact plane');
  const kinds=new Set();for(let i=0;i<h.pool.batch.count;i++)kinds.add(data(h.pool)[i*36+4]);
  assert.deepEqual([...kinds].sort(),[1,3,4]);h.pool.dispose();
});

test('small contacts clear the actual authored body and reuse its measured surface',()=>{
  const h=harness();delete h.root.userData.visualBounds;h.body.type='asteroid';
  const geometry=new THREE.BoxGeometry(12,8,12),material=new THREE.MeshBasicMaterial();
  const mesh=new THREE.Mesh(geometry,material);mesh.position.y=3;h.root.add(mesh);
  const measure=h.pool.boundsBox.setFromObject;let measurements=0;
  h.pool.boundsBox.setFromObject=function(root){measurements++;return measure.call(this,root);};
  h.pool.emit('contact',h.p,h.state);h.update(.16);
  assert.ok(data(h.pool)[1]>7,'drawn contact sits above the model, not at the sim plane');
  h.pool.emit('bank',{...h.p,tick:13},h.state);h.update(.2);assert.equal(measurements,1);
  h.root.scale.y=2;h.pool.emit('mirror',{...h.p,tick:14},h.state);h.update(.3);
  assert.equal(measurements,2,'a changed mounted scale invalidates only the cached measurement');
  assert.ok(h.pool.slots[2].y+1.1>14);h.pool.dispose();geometry.dispose();material.dispose();
});

test('contact bounds follow the animated asteroid body and reuse an unchanged pose',()=>{
  const h=harness();delete h.root.userData.visualBounds;h.body.type='asteroid';
  const geometry=new THREE.BoxGeometry(12,4,4),material=new THREE.MeshBasicMaterial();
  const mesh=new THREE.Mesh(geometry,material);h.root.add(mesh);h.root.userData.asteroidInstanceBody=mesh;
  const tracker=createAsteroidMotionTracker();
  const measure=h.pool.boundsBox.setFromObject;let measurements=0;
  h.pool.boundsBox.setFromObject=function(...args){measurements++;return measure.apply(this,args);};
  try {
    tracker.updateAsteroidMotion(h.body,h.root,0,1/60);
    h.pool.emit('contact',{...h.p,tick:1},h.state);
    h.pool.emit('contact',{...h.p,tick:2},h.state);
    assert.equal(measurements,1,'unchanged body reuses bounds');
    for(let i=1;i<=100;i++)tracker.updateAsteroidMotion(h.body,h.root,i/60,1/60);
    h.pool.emit('contact',{...h.p,tick:3},h.state);
    const top=new THREE.Box3().setFromObject(h.root).max.y;
    assert.equal(measurements,2,'tumble refreshes bounds once on the next contact');
    assert.ok(Math.abs(h.pool.slots[2].y-Math.max(.15,top-.65))<1e-9);
    h.pool.emit('contact',{...h.p,tick:4},h.state);
    assert.equal(measurements,2,'subsequent unchanged contacts stay cached');
  } finally {h.pool.dispose();geometry.dispose();material.dispose();}
});

test('reflected releases use native velocity and stay bounded independently of trauma',()=>{
  const slow=harness(),fast=harness();slow.p.incoming={x:-12,z:4};slow.p.outgoing={x:12,z:4};
  fast.p.trauma=0;slow.p.trauma=100;
  slow.pool.emit('bank',slow.p,slow.state);fast.pool.emit('bank',fast.p,fast.state);
  assert.ok(fast.pool.slots[0].radius>slow.pool.slots[0].radius);
  assert.ok(reflectedContactExtent(11,96)>5);
  assert.equal(reflectedContactExtent(1000,10000),10);
  slow.pool.dispose();fast.pool.dispose();
});

test('unsigned collision normal reversal produces the same opposed geometry',()=>{
  const a=harness(),b=harness();b.p.normal={x:1,z:0};
  a.pool.emit('contact',a.p,a.state);b.pool.emit('contact',b.p,b.state);a.update(.16);b.update(.16);
  assert.deepEqual(data(a.pool),data(b.pool));a.pool.dispose();b.pool.dispose();
});

test('subsystem material sits on live hull height, follows rotation and retires on receiver removal',()=>{
  const h=harness();h.pool.emit('subsystem.disabled',h.p,h.state);h.update(.2);
  assert.equal(h.pool.batch.count,4);assert.ok(data(h.pool)[1]>5,'surface must clear the actual hull top');
  h.body.rot=Math.PI/2;h.body.pos.x=40;h.update(.3);assert.equal(data(h.pool)[0],40);
  assert.ok(Math.abs(data(h.pool)[3]-Math.PI)<1e-5,'local ribs rotate with receiver');
  const old=Array.from(h.pool.batch.attributes,a=>a.version);h.update(.3);
  assert.deepEqual(Array.from(h.pool.batch.attributes,a=>a.version),old,'pause does not upload');
  h.state.entities.delete(1);h.update(.4);assert.equal(h.pool.batch.count,0);h.pool.dispose();
});

test('subsystem warnings travel with a dipping hull and stop at an occupant change',t=>{
  const h=harness();t.after(()=>h.pool.dispose());
  h.body.occupantGeneration=5;h.body.pos.y=40;
  h.body.prevPos={x:20,y:-60,z:10};
  beginFrameRecord(h.state,.25,null);
  h.pool.emit('subsystem.restored',{...h.p,pos:h.body.pos,targetGeneration:5},h.state);
  h.update(.1);
  assert.ok(Math.abs(data(h.pool)[1]-(-35+5+.45))<1e-5);
  beginFrameRecord(h.state,.6,null);h.update(.15);
  assert.ok(Math.abs(data(h.pool)[1]-5.45)<1e-5);
  h.body.occupantGeneration++;h.update(.2);
  assert.equal(h.pool.batch.count,0);
});

test('bank and mirror use actual incoming and outgoing vectors with distinct constructions',()=>{
  const a=harness(),b=harness();a.pool.emit('bank',a.p,a.state);b.pool.emit('mirror',b.p,b.state);a.update(.18);b.update(.18);
  const headings=[Math.atan2(-35,90),Math.atan2(35,90)];
  assert.ok(Math.abs(data(a.pool)[3]-headings[0])<1e-5);
  assert.ok(Math.abs(data(a.pool)[36+3]-headings[1])<1e-5);
  assert.notEqual(data(a.pool)[4],data(b.pool)[4]);
  const h=harness();delete h.p.outgoing;h.pool.emit('mirror',h.p,h.state);h.update(.18);
  assert.equal(h.pool.batch.count,2,'an absent reflected velocity cannot invent another ray');
  a.pool.dispose();b.pool.dispose();h.pool.dispose();
});

test('retained world contacts rebase, stay bounded, clear, and perform no idle uploads',()=>{
  const h=harness(2);for(let i=0;i<10;i++)h.pool.emit('consequence',{...h.p,tick:i},h.state);
  assert.equal(h.pool.live,2);h.update(.2);const x=data(h.pool)[0];
  h.origin.x=100;h.pool.reproject(-100,0);h.update(.2);assert.ok(Math.abs(data(h.pool)[0]-(x-100))<1e-5);
  h.update(2);assert.equal(h.pool.batch.count,0);const versions=h.pool.batch.attributes.map(a=>a.version);
  h.update(3);assert.deepEqual(h.pool.batch.attributes.map(a=>a.version),versions);
  h.pool.clear();h.state.simTime=0;assert.equal(h.pool.emit('consequence',h.p,h.state),true);assert.equal(h.pool.live,1);
  h.pool.dispose();h.pool.dispose();
});

test('reduced flash attenuates the world geometry once and preserves the opposed contact',()=>{
  const a=harness(),b=harness();b.state.settings.accessibility={flashReduce:true};
  a.pool.emit('consequence',a.p,a.state);b.pool.emit('consequence',b.p,b.state);a.update(.2);b.update(.2);
  assert.equal(a.pool.batch.count,b.pool.batch.count);
  const full=data(a.pool),reduced=data(b.pool);
  assert.ok(Math.abs(reduced[8]/full[8]-.68)<1e-5);
  assert.ok(Math.abs(reduced[15]/full[15]-.3)<1e-5);
  a.pool.dispose();b.pool.dispose();
});

test('shipping collision, subsystem, and reflected-contact subscriptions reach the retained owner',()=>{
  const h=harness(),camera=new THREE.PerspectiveCamera(50,16/9,.1,1000);
  camera.position.set(0,90,75);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  h.body.mass=15;h.body.vel={x:0,z:0};h.body.prevPos={...h.body.pos};
  const target={id:2,type:'asteroid',alive:true,pos:{x:0,z:10},prevPos:{x:0,z:10},radius:11,mass:40,rot:0,vel:{x:0,z:0},data:{}};
  h.state.entities.set(2,target);Object.assign(h.state,{playerId:1,mode:'flight',entityList:[h.body,target],player:{},world:{}});
  h.state.render.camera=camera;const targetMesh=new THREE.Group();h.scene.add(targetMesh);
  const owner=createGameplayExplosion({scene:h.scene,camera,state:h.state});
  const fixture=createGameplayWorldEvents({state:h.state,owner,shipMesh:h.root,targetMesh});
  for(const id of ['world-collision-contact','world-collision-consequence','world-subsystem-disable',
    'world-subsystem-restore','world-bank-stone','world-ricochet-mirror']){
    fixture.reset();h.state.simTime=0;owner.reset();fixture.reset(id);
    for(let frame=1;frame<=30;frame++){h.state.simTime=frame/60;fixture.update();owner.update(1/60);}
    assert.ok(owner.inspect().combatContact?.surfaces>0,`${id} must draw through its production subscription`);
  }
  fixture.reset();owner.reset();assert.equal(owner.inspect().combatContact.live,0);
  owner.dispose();h.pool.dispose();
});

// ---- The haul ----
// What src/systems/haul.js publishes, field for field.
const HAUL_EVENTS = {
  'haul:grew': { count: 3, coreId: 9, memberId: 31, x: 1040, z: 2080, dirX: 0, dirZ: 1, radius: 12, lumpRadius: 30,
    word: 'LITTERING', victimId: null },
  'haul:shed': { count: 3, cause: 'wall', x: 1100, z: 2000, lumpRadius: 20 },
  'haul:lost': { x: 1050, z: 2010, radius: 12 },
  'haul:launched': { count: 6, coreId: 9, coreGeneration: 4, speed: 240, x: 1040, z: 2000, radius: 40 },
  'haul:caught': { count: 6, coreId: 9, x: 1040, z: 2000 },
  'haul:burst': { count: 6, coreId: 9, x: 1200, z: 2000, radius: 40, speed: 240, word: 'LARCENY', onBoss: false,
    reason: 'ship', struck: 1 },
  'haul:dropped': { count: 2, coreId: 9 },
};

/** The shipping subscriptions on a stub bus: every spark, flash and light request they make. */
function haulStage(settings = { video: {} }, pool = null) {
  const system = Object.create(vfx), handlers = new Map(), sparks = [], flashes = [], lights = [], sent = [], fireballs = [], embers = [];
  const pilot = { id: 1, type: 'ship', pos: { x: 1000, z: 2000 } };
  const state = { playerId: 1, simTime: 2, entities: new Map([[1, pilot]]), settings, render: {},
    world: { frameOrigin: { x: 1000, z: 2000 }, frameOriginSeq: 1 } };
  Object.assign(system, {
    state, _scene: new THREE.Scene(), _t: 2, _subs: [], helpers: {}, _spawnLocalXZ: { x: 0, z: 0 },
    _frameMembrane: createRenderFrameMembrane().reset(state),
    _leanEffects: pool ?? { spawnSpark: (x, y, z, vx, vy, vz, seed, intensity) => sparks.push({ x, z, vx, vz, seed, intensity }),
      spawnEmber: (x, y, z) => embers.push({ x, z }) },
    _spawnSprite: (kind, x, y, z, life, size0, size1, op0, op1, color) => flashes.push({ x, y, z, life, size: size1, color }),
    _requestEffect: (request) => { const source = { ...request }; lights.push(source); return source; },
    _queueExplosion: p => fireballs.push(p),
    _forgetMomentumSinkEntity() {}, _markEntityCacheDirty() {}, _markEntityCacheDirtyIfTrailType() {}, _onChainEntityKilled() {},
    bus: {
      on(name, fn, options) { (handlers.get(name) ?? handlers.set(name, []).get(name)).push({ fn, options }); return () => {}; },
      emit: (name, p) => sent.push([name, p]),
    },
  });
  system._weaponPresenterLocalizer = (x, z, out) => system._toLocalXZ(x, z, out);
  system._subscribe();
  const take = list => list.splice(0);
  /** The explosions a death ends in, once its held beat is over. */
  const settle = () => { state.simTime += 1; system._updatePendingDetonations(); return take(fireballs).length; };
  /** One look at the wrecks: how many wear the salvage glow, and what burns on them. */
  const look = () => {
    system._updateSalvageLamp(1);
    const { mesh, scratch } = system._salvageLamp;
    system._wreckWispSlots?.clear();
    system._updateWreckWisps();
    return { lamps: mesh.visible ? scratch.indexCount / 6 / SALVAGE_LAMP_QUADS_PER_WRECK : 0,
      flames: take(flashes).filter(flash => flash.color === '#ff8a3c').length, embers: take(embers).length };
  };
  return { state, system, settle, look, emit(name, over = {}) {
    const p = { ...HAUL_EVENTS[name], ...over };
    for (const { fn } of handlers.get(name) ?? []) fn(p);
    return { sparks: take(sparks), flashes: take(flashes), lights: take(lights), sent: take(sent), fireballs: take(fireballs) };
  } };
}
const bearings = sparks => sparks.map(s => Math.atan2(s.vz, s.vx));
const speeds = sparks => sparks.map(s => Math.hypot(s.vx, s.vz));
const within = (values, low, high) => values.every(v => v >= low - 1e-6 && v <= high + 1e-6);

test('wreck coolant follows the torn plate through drift, frame origin and occupant handoff', () => {
  const { state, system } = haulStage();
  const wreck = { id: 2, type: 'wreck', alive: true, occupantGeneration: 4,
    pos: { x: 1020, y: 45, z: 2000 }, radius: 9, data: { killedAt: 1.9 } };
  state.entities.set(2, wreck);
  state.entityList = [...state.entities.values()];
  const root = new THREE.Group();
  root.position.set(20, 45, 0);
  root.rotation.set(.2, 1.3, -.4);
  root.scale.set(2, 1, .7);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4), new THREE.MeshBasicMaterial());
  plate.position.x = 7;
  root.add(plate);
  root.userData.presentationOccupantGeneration = 4;
  state.render.meshes = new Map([[2, root]]);
  const sprites = [], embers = [];
  system._spawnSprite = (...args) => sprites.push(args);
  system._leanEffects.spawnEmber = (...args) => embers.push(args);
  try {
    assert.equal(system._updateWreckWisps(), 1);
    const [, x, y, z] = sprites[0];
    const local = plate.worldToLocal(new THREE.Vector3(x - 1000, y, z - 2000));
    assert.ok(new THREE.Vector3(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z))
      .distanceTo(new THREE.Vector3(1, 1.5, 2)) < 1e-6);
    assert.deepEqual(sprites[1].slice(1, 4), [x, y, z]);
    assert.deepEqual(embers[0].slice(0, 3), [x - 1000, y - .1, z - 2000]);
    assert.equal(system._updateWreckWisps(), 0);
    wreck.occupantGeneration++;
    assert.equal(system._updateWreckWisps(), 0, 'stale mesh must stay dark');
    root.userData.presentationOccupantGeneration++;
    plate.visible = false;
    assert.equal(system._updateWreckWisps(), 0);
    plate.visible = true;
    plate.position.y += 8;
    sprites.length = 0;
    assert.equal(system._updateWreckWisps(), 1, 'fresh occupant can vent in the same time slot');
    const expected = plate.localToWorld(local);
    assert.ok(expected.distanceTo(new THREE.Vector3(sprites[0][1] - 1000, sprites[0][2], sprites[0][3] - 2000)) < 1e-6);
  } finally { plate.geometry.dispose(); plate.material.dispose(); }
});

test('dying sputter uses the mounted nozzle and carries its vertical direction and velocity', () => {
  const { system } = haulStage();
  const streaks = [];
  system._c0 = new THREE.Color(); system._c1 = new THREE.Color();
  system._trailSocketWorldPose = () => ({ x: 1010, y: -20, z: 2020, forwardX: -.8, forwardY: .6, forwardZ: 0 });
  system._spawnProjectileTrailStreak = (...args) => streaks.push(args);
  system._emitDyingSputter({ id: 2, pos: { x: 1000, y: -30, z: 2000 }, vel: { x: 0, y: 5, z: 0 } });
  assert.equal(streaks.length, 3);
  for (const streak of streaks) assert.deepEqual(streak.slice(0, 3), [1010, -20, 2020]);
  assert.equal(streaks[1][14], .6);
  assert.equal(streaks[1][13], 19 * .6 + 3);
});

test('every haul event crosses from the simulation worker to the page whole', () => {
  for (const [name, payload] of Object.entries(HAUL_EVENTS)) {
    const wire = projectBridgeEvent(name, payload);
    assert.equal(wire.dropped, false, name);
    assert.deepEqual(wire.flat, payload, name);
  }
  // The two that tell of the lost ship's death, by the fields the picture reads.
  const dead = { id: 31, type: 'wreck', mass: 16, radius: 12, pos: { x: 1050, z: 2010 } };
  const killed = projectBridgeEvent('entity:killed', { ...dead, provenance: { kind: 'haul_lost', id: 'haul_lost', actorId: null } });
  assert.deepEqual([killed.dropped, killed.flat?.provenance?.kind, killed.flat?.mass], [false, 'haul_lost', 16]);
  const gone = projectBridgeEvent('entity:destroyed', { ...dead, reason: 'combat_killed' });
  assert.deepEqual([gone.dropped, gone.flat?.type, gone.flat?.reason], [false, 'wreck', 'combat_killed']);
});

test('a wreck slams on with one white weld, eight sparks away from the core and one light on the deck', () => {
  const h = haulStage(), seen = h.emit('haul:grew');
  assert.deepEqual(seen.flashes, [{ x: 1040, y: 1.2, z: 2080, life: 0.06, size: 12, color: 0xffffff }]);
  assert.equal(seen.sparks.length, 8);
  assert.ok(seen.sparks.every(s => s.x === 40 && s.z === 80), 'sparks fly in the picture\'s own frame');
  assert.ok(within(bearings(seen.sparks), Math.PI / 2 - 0.45, Math.PI / 2 + 0.45) && within(speeds(seen.sparks), 40, 110));
  assert.equal(seen.lights.length, 1);
  const [light] = seen.lights;
  assert.deepEqual([light.color, light.intensity, light.range, light.ttl, light.x, light.z], [0xffffff, 3, 90, 0.06, 40, 80]);
  assert.ok(light.priority >= 0.7, 'the light pool seats it at once instead of fading it in');
  assert.deepEqual([light.ground.colorHex, light.ground.radius], [0xffffff, 44]);
  assert.deepEqual(seen.sent, [], 'and it moves neither the camera nor anything else');
});

test('ships knocked off throw sparks back at the pilot, and one that is gone for good ends small and warm', () => {
  const h = haulStage(), shed = h.emit('haul:shed');
  assert.deepEqual([shed.sparks.length, shed.flashes.length, shed.lights.length], [12, 0, 0]);
  assert.ok(shed.sparks.every(s => s.vx < 0) && within(speeds(shed.sparks), 40, 110), 'the pilot is to the left of the wall');
  assert.equal(h.emit('haul:shed', { count: 0 }).sparks.length, 0, 'nothing came off');

  const lost = h.emit('haul:lost');
  assert.deepEqual(lost.flashes, [{ x: 1050, y: 1.2, z: 2010, life: 0.06, size: 12, color: 0xffb46a }]);
  assert.deepEqual([lost.sparks.length, lost.lights.length], [16, 0]);
  assert.ok(within(speeds(lost.sparks), 60, 160));

  // The same ship also dies as an ordinary wreck, told twice: the kill and the body leaving.
  const kill = { id: 31, type: 'wreck', mass: 16, radius: 12, pos: { x: 1050, z: 2010 }, provenance: { kind: 'haul_lost', actorId: null } };
  const killed = h.emit('entity:killed', kill);
  assert.equal(killed.sent.length, 1);
  assert.deepEqual([killed.sent[0][0], killed.sent[0][1].id, killed.sent[0][1].mass], ['audio:cue', 'combat.damage.kill', 16]);
  const gone = h.emit('entity:destroyed', { ...kill, reason: 'combat_killed' });
  for (const seen of [killed, gone]) {
    assert.deepEqual([seen.fireballs.length, seen.flashes.length, seen.lights.length, seen.sparks.length], [0, 0, 0, 0]);
  }
  assert.equal(h.settle(), 0, 'and none comes late');
});

test('combat cleanup never doubles the kill fireball or silences a separate rupture', () => {
  const h = haulStage(), now = seen => seen.fireballs.length;
  for (const type of ['wreck', 'drone', 'station']) {
    const body = { id: 31, type, mass: 16, radius: 12, pos: { x: 1050, z: 2010 } };
    h.state.entities.set(31, { ...body, alive: false, data: {} });
    const killed = projectBridgeEvent('entity:killed', { ...body, provenance: { kind: 'weapon', actorId: 1 } });
    const gone = projectBridgeEvent('entity:destroyed', { ...body, reason: 'combat_killed' });
    const shot = now(h.emit('entity:killed', killed.flat)) + now(h.emit('entity:destroyed', gone.flat)) + h.settle();
    assert.equal(shot, 1, type + ' shot apart: told twice, drawn once');
    assert.equal(now(h.emit('entity:destroyed', body)) + h.settle(), 1, type + ' gone any other way');
  }
});

test('release peels off the moving core and a hit cuts through a hull or back off steel', () => {
  for (const reduced of [false, true]) {
    const h = haulStage({ video: { motionReduce: reduced } });
    h.state.entities.set(9, { id: 9, occupantGeneration: 4, vel: { x: 0, z: 240 } });
    h.emit('haul:launched');
    const pool = h.system._combatContactVfx;
    pool.update(h.state);
    assert.equal(pool.batch.count, reduced ? 2 : 6);
    assert.equal(pool.slots[0].angle, Math.PI / 2);
    assert.deepEqual(data(pool).slice(0, 3).map(Math.round), [40, 2, 0]);
    h.state.entities.delete(9);
    h.state.simTime += .35;
    const hit = h.emit('haul:burst');
    h.state.simTime += .08;
    pool.update(h.state);
    assert.equal(pool.batch.count, reduced ? 2 : 8);
    assert.ok(data(pool).every(Number.isFinite));
    assert.equal(hit.sparks.length, reduced ? 24 : 48);
    assert.ok(hit.sparks.filter(s => s.vx > 0).length >= hit.sparks.length * .7);
    h.state.simTime += .45;
    pool.update(h.state);
    assert.equal(pool.batch.count, 0);
    h.emit('haul:launched');
    const wall = h.emit('haul:burst', { reason: 'wall', struck: 0 });
    assert.ok(wall.sparks.filter(s => s.vx < 0).length >= wall.sparks.length * .7);
    assert.equal(pool.live, 1, 'missing carrier still has a flight chord, but no guessed launch');
    pool.dispose();
  }
});

test('a hit with no known bearing sprays all round; one that hits nothing only comes apart', () => {
  const h = haulStage(), hit = h.emit('haul:burst');
  assert.deepEqual([hit.lights.length, hit.sparks.length, hit.flashes.length], [1, 48, 0]);
  const [light] = hit.lights;
  assert.deepEqual([light.color, light.intensity, light.range, light.ttl, light.x, light.z], [0x9fd2ff, 11.25, 240, 0.35, 200, 0]);
  assert.deepEqual([light.ground.colorHex, light.ground.radius], [0x9fd2ff, 110]);
  assert.ok(within(speeds(hit.sparks), 80, 260));
  assert.equal(new Set(hit.sparks.map(s => s.seed)).size, 48, 'no two sparks are the same one');
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) assert.ok(hit.sparks.some(s => s.vx * x > 0 && s.vz * z > 0));
  assert.deepEqual(hit.sent, [], 'and the camera is left alone');

  for (const reason of ['time', 'glass', 'slow', 'again', 'core']) {
    const miss = h.emit('haul:burst', { struck: 0, reason });
    assert.deepEqual([miss.lights.length, miss.sparks.length], [0, 8], reason);
  }
  assert.equal(h.emit('haul:burst', { struck: 0, reason: 'wall' }).lights.length, 1);
});

test('a burst on steel lights the room from the haul\'s own side of it', () => {
  const h = haulStage(), wall = { struck: 0, reason: 'wall' };
  const at = over => { const [{ x, z }] = h.emit('haul:burst', { ...wall, ...over }).lights; return [x, z]; };
  assert.deepEqual(at(), [160, 0], 'with the carrier gone: a haul\'s width back toward the pilot');
  h.state.entities.set(9, { id: 9, type: 'cargo', pos: { x: 1165, z: 2020 } });
  assert.deepEqual(at(), [165, 20], 'the body that carried the haul');
  h.state.entities.get(9).pos.x = 5000;
  assert.deepEqual(at(), [160, 0], 'not whatever has that id by now');
  assert.deepEqual(at({ reason: 'ship', struck: 1 }), [200, 0], 'a ship blocks no light');
});

test('reduced motion halves the haul\'s sparks and keeps its lights', () => {
  const h = haulStage({ video: { motionReduce: true } });
  const count = (name, over) => { const s = h.emit(name, over); return [s.sparks.length, s.lights.length]; };
  assert.deepEqual(count('haul:grew'), [4, 1]);
  assert.deepEqual(count('haul:shed'), [6, 0]);
  assert.deepEqual(count('haul:lost'), [8, 0]);
  assert.deepEqual(count('haul:burst'), [24, 1]);
  assert.deepEqual(count('haul:burst', { struck: 0, reason: 'time' }), [4, 0]);
});

test('nothing of the haul is drawn while the picture is frozen', () => {
  const h = haulStage();
  h.state.render._loadSession = { holds: { vfxFrozen: true } };
  for (const name of ['haul:grew', 'haul:shed', 'haul:lost', 'haul:burst']) {
    const seen = h.emit(name);
    assert.deepEqual([seen.sparks.length, seen.flashes.length, seen.lights.length], [0, 0, 0], name);
  }
});

test('the shipping particle pool seats every spark of a burst', () => {
  const pool = createGpuParticlePool(new THREE.Scene());
  haulStage(undefined, pool).emit('haul:burst');
  assert.equal(pool.liveCount('spark'), 48);
  pool.dispose();
});

test('twenty bursts build no pool or material, and the camera stays put', () => {
  const h = harness(), camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 1000);
  camera.position.set(0, 90, 75); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  Object.assign(h.state, { playerId: 1, mode: 'flight', entityList: [h.body], player: {}, world: {} });
  Object.assign(h.body, { mass: 15, vel: { x: 0, z: 0 }, prevPos: { ...h.body.pos } });
  h.state.render.camera = camera;
  const owner = createGameplayExplosion({ scene: h.scene, camera, state: h.state });
  const built = () => {
    let objects = 0; const materials = new Set();
    h.scene.traverse(o => { objects++; for (const m of [o.material].flat()) if (m) materials.add(m); });
    return [objects, materials.size];
  };
  const before = built(), eye = camera.position.clone();
  for (let i = 0; i < 20; i++) {
    h.state.simTime = i / 60;
    owner.fireEvent('haul:burst', { ...HAUL_EVENTS['haul:burst'], x: 40 + i, z: 10 });
    owner.update(1 / 60);
  }
  assert.ok(owner.inspect().eventLights > 0);
  assert.deepEqual(built(), before);
  assert.ok(camera.position.equals(eye));
  owner.dispose(); h.pool.dispose();
});

/** Real ships broken on the Rope in a Swarm run, and a page that is told only what the worker sends it. */
async function hauled(t, core) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences, physics, combat,
    aftermathWrecks, tetherGameplay, masslineImpacts, mining, haul] });
  const { state, registry, bus } = sim, system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const { start } = planFoundryHall({ at: { x: 700, z: -650 } });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { ...start }, player: state.player }));
  state.playerId = pilot.id;
  const wasp = (z, vz = 0) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: start.x + 170, z: start.z + z });
    spec.vel = { x: 0, z: vz };
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    return sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(state)));
  };
  const carrier = core === 'wasp' ? wasp(-70, 120) : sim.spawn({ type: 'payload', pos: { x: start.x + 170, z: start.z - 70 }, vel: { x: 0, z: 120 },
    radius: 7, mass: 10, hull: 200, hullMax: 200, data: { payloadType: 'freight' },
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 } });
  for (const z of [0, 32, 64]) wasp(z);
  assert.ok(await system.prepareBackend(state, { reset: true }));

  const page = haulStage(), told = [];
  for (const name of Object.keys(HAUL_EVENTS)) bus.on(name, p => { told.push(name); page.emit(name, projectBridgeEvent(name, p).flat); });
  const step = (ticks = 1) => { for (let i = 0; i < ticks; i++) sim.step(SIM_DT); };
  // One touch of the reel with it, so the line stays as long as it was caught: left alone it winds itself in.
  const tap = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    const send = event => registry.get('input').ingestLaneDomEvent(event);
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
  };
  step();
  tap(carrier);
  for (let i = 0; i < 150 && state.haul.ships.length < 3; i++) step();
  assert.equal(state.haul.ships.length, 3, 'three climb aboard');
  const ships = state.haul.ships.map(ship => ship.id);
  /** What is drawn on the wrecks of this haul, and how many of them pay. */
  const look = () => {
    const wrecks = [...ships, h.wreckId].map(id => state.entities.get(id)).filter(body => body?.alive);
    const wire = value => JSON.parse(JSON.stringify(value));
    const rows = [pilot, ...wrecks].map(({ id, type, pos, data: { salvagePool, killedAt } }) => wire({ id, type, pos, data: { salvagePool, killedAt } }));
    const entities = new Map(rows.map(row => [row.id, row]));
    applyEntityVitals({ entities }, wire([pilot, ...wrecks].map(e => [e.id, entityVitalsOf(e)])));
    const { active, targetId } = state.player.tether, { kind, ruleset } = state.run;
    Object.assign(page.state, { playerId: pilot.id, simTime: state.simTime, entityList: rows, entities,
      player: { tether: { active, targetId } }, run: { kind, ruleset } });
    return { paying: wrecks.filter(wreck => salvageLampLive(wreck.data.salvagePool)).length, ...page.look() };
  };
  const h = { state, registry, carrier, told, step, tap, look, wreckId: null };
  return h;
}

test('no ship on a real haul glows or burns, and each lights up again once the Rope has let it fall', async t => {
  const h = await hauled(t, 'crate');
  for (let i = 0; i < 4; i++) {
    h.step(15);
    assert.deepEqual(h.look(), { paying: 3, lamps: 0, flames: 0, embers: 0 }, 'they still pay, and hang there dark');
  }
  h.registry.get('combat').kernel.attachments.breakAttachment(h.state.player.tether.attachmentId, 'overload', 'test_break');
  h.step();
  assert.equal(h.told.at(-1), 'haul:dropped');
  assert.deepEqual(h.look(), { paying: 3, lamps: 3, flames: 3, embers: 3 }, 'loose wreckage is worth a stop again');
});

test('the wreck that carries a haul is as dark as the ships on it, on the Rope and in the air, until the burst', async t => {
  const h = await hauled(t, 'wasp');
  h.step(75); // the grip shields a ship just caught
  for (let i = 0; i < 40 && h.carrier.alive; i++) h.registry.get('combat').kernel.routeDamage({
    attackerId: h.state.playerId, targetId: h.carrier.id, origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    packet: scalarHitToDamagePacket({ damage: 200, damageType: 'kinetic', pos: { ...h.carrier.pos } }),
  });
  h.step(2);
  h.wreckId = h.state.player.tether.targetId;
  const wreck = h.state.entities.get(h.wreckId);
  assert.equal(wreck.type, 'wreck', 'the Rope keeps what is left of the ship');
  assert.deepEqual(h.look(), { paying: 4, lamps: 0, flames: 0, embers: 0 }, 'held');
  h.tap(wreck);
  assert.equal(h.told.at(-1), 'haul:launched');
  while (h.state.haulFlying) {
    assert.deepEqual(h.look(), { paying: 4, lamps: 0, flames: 0, embers: 0 }, 'in the air');
    h.step();
  }
  assert.equal(h.told.at(-1), 'haul:burst');
  assert.deepEqual(h.look(), { paying: 4, lamps: 4, flames: 4, embers: 4 }, 'and lit once it has come apart');
});
