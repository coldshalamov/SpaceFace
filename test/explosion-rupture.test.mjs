import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ExplosionRupture, explosionRuptureFamily, explosionSourceMaterial } from '../src/render/combat/explosionRupture.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';
import { createPersistentBeamPrecompileMeshes } from '../src/render/combat/persistentBeams.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { vfx } from '../src/render/vfx.js';

const entry = (extra = {}) => ({
  sourceType: 'ship', cause: 'generic', serial: 17, classId: 'ordinary',
  x: 20, z: -5, radius: 14, dirX: 1, dirZ: 0, targetVelocityX: 3, targetVelocityZ: -2, ...extra,
});
const make = options => new ExplosionRupture(new THREE.Scene(), options);

test('a late tear follows a moving, spinning breach through the scheduled beat and each branch delay', t => {
  const still = make(), moving = make();
  t.after(() => { still.dispose(); moving.dispose(); });
  const hit = entry({ materialId: 'armor', centerX: 16, centerZ: -8, frameStart: .12, phaseAt: .16 });
  still.emitPhase('internal', { ...hit, targetVelocityX: 0, targetVelocityZ: 0 });
  moving.emitPhase('internal', { ...hit, targetVelocityX: 120, targetVelocityZ: -40, angVel: 3 });
  assert.ok(moving.activeCount > 1);
  for (let i = 0; i < moving.activeCount; i++) {
    const a = still.records[i], b = moving.records[i];
    const at = b.born + hit.frameStart;
    const dx = a.x - hit.centerX, dz = a.z - hit.centerZ;
    const x = Math.cos(3 * at) * dx - Math.sin(3 * at) * dz;
    const z = Math.sin(3 * at) * dx + Math.cos(3 * at) * dz;
    assert.ok(at >= hit.phaseAt);
    assert.ok(Math.abs(b.x - hit.centerX - 120 * at - x) < 1e-6);
    assert.ok(Math.abs(b.z - hit.centerZ + 40 * at - z) < 1e-6);
    assert.ok(Math.abs(b.vx - 120 + 3 * z) < 1e-6);
    assert.ok(Math.abs(b.vz + 40 - 3 * x) < 1e-6);
  }
});

test('the dormant tear issues one loading draw without spawning an effect or altering a live pool', async t => {
  const { primeEmptyEventSurface } = await import('../src/render/flightCook.js');
  const owner = new ExplosionRupture(new THREE.Scene());
  t.after(() => owner.dispose());
  const { mesh } = owner;
  let touches = 0;
  const touch = (draws, session, options) => {
    assert.deepEqual(draws, [mesh]);
    assert.equal(mesh.geometry.instanceCount, 1);
    assert.equal(options.scissorForWarmup, true);
    assert.equal(owner.activeCount, 0);
    touches++;
    return Promise.resolve('touched');
  };
  const promise = primeEmptyEventSurface(mesh, touch);
  assert.equal(mesh.geometry.instanceCount, 0, 'the synchronous call owns the loan');
  assert.equal(await promise, 'touched');
  assert.throws(() => primeEmptyEventSurface(mesh, () => { throw Error('lost'); }), /lost/);
  assert.equal(mesh.geometry.instanceCount, 0);
  owner.emitPhase('rupture', entry({ sourceType: 'asteroid', materialId: 'ice' }));
  owner.update(.04);
  const live = mesh.geometry.instanceCount;
  assert.ok(live > 0);
  primeEmptyEventSurface(mesh, touch);
  assert.equal(mesh.geometry.instanceCount, live);
  assert.equal(touches, 1);
});

test('icy asteroid splits along opposed cold facets while carrying its former velocity', () => {
  const owner = make();
  const materialId = explosionSourceMaterial({ type: 'asteroid', entity: { data: { typeId: 'ast_icy' } } });
  owner.emitPhase('rupture', entry({ sourceType: 'asteroid', materialId }));
  const blades = owner.records.filter(r => r.alive);
  assert.equal(blades.length, 4);
  assert.ok(blades.every(r => r.kind === -1 && r.heat === 0 && r.length > 3 * r.width));
  assert.ok(blades.every(r => r.vx === 3 && r.vz === -2));
  assert.ok(Math.cos(blades[0].angle - blades[1].angle) < -0.95);
  owner.update(0.3);
  assert.equal(owner.attributes[1].getX(0), -1);
  owner.update(2);
  assert.equal(owner.activeCount, 0);
  owner.dispose();
});

test('material source and cause select visibly different constructions, not a shared puff recipe', () => {
  const cases = [
    [entry({ sourceType: 'asteroid' }), 'mineral', new Set([0])],
    [entry({ cause: 'kinetic' }), 'armor', new Set([1])],
    [entry(), 'reactor', new Set([2])],
    [entry({ sourceType: 'volatile_asteroid' }), 'fuel', new Set()],
  ];
  for (const [receipt, family, kinds] of cases) {
    const owner = make();
    assert.equal(explosionRuptureFamily(receipt), family);
    assert.equal(owner.emitPhase('rupture', receipt), true);
    assert.deepEqual(new Set(owner.records.filter(r => r.alive).map(r => r.kind)), kinds);
    if (family === 'fuel') assert.equal(owner.activeCount,0,'fuel gets a thermal body without phantom solid seams');
    assert.equal(owner.emitPhase('debris', receipt), false, 'existing solid debris retains its phase');
    owner.dispose();
  }
});

test('mineral and reactor breaks open from unequal seats and times', () => {
  for (const sourceType of ['asteroid', 'ship']) {
    const owner = make();
    const receipt = entry({ sourceType });
    owner.emitPhase('rupture', receipt);
    const parcels = owner.records.filter(r => r.alive);
    assert.ok(parcels.every(r => r.length < receipt.radius * 1.02), 'no hull-length petal or pressure rim');
    assert.ok(parcels.every(r => r.length / (r.width * 2) < 2.2), 'material occupies a broad cross-section');
    assert.ok(new Set(parcels.map(r => r.x)).size > 2, 'release seats are not a mirrored two-point fan');
    assert.ok(Math.max(...parcels.map(r => r.born)) > 0.03, 'branches arrive in sequence');
    assert.ok(Math.max(...parcels.map(r => r.speed)) / Math.min(...parcels.map(r => r.speed)) > 1.2,
      'matter separates along unequal trajectories rather than moving as one object');
    owner.update(0.018);
    const early = owner.mesh.geometry.instanceCount;
    owner.update(0.24);
    assert.ok(early > 0 && early < owner.mesh.geometry.instanceCount, 'later releases survive the native clock');
    owner.dispose();
  }
});

test('capital pressure uses bounded local parcels while separate internal failures cover hull scale', () => {
  const owner = make();
  const receipt = entry({ classId: 'capital', radius: 200 });
  owner.emitPhase('internal-secondary', receipt);
  owner.emitPhase('rupture', receipt);
  const parcels = owner.records.filter(r => r.alive);
  assert.ok(parcels.every(r => r.kind === 2 && r.length < 19 && r.width < 7),
    'capital rupture cannot restore giant cyan rims or long armor-flame substitutes');
  const ordinary = make();
  ordinary.emitPhase('rupture', entry());
  assert.ok(parcels.filter(r => r.phase === 'rupture').length > ordinary.activeCount,
    'capital violence comes from more separate releases, not oversized individual parcels');
  ordinary.dispose();
  const internal = parcels.filter(r => r.phase === 'internal-secondary');
  assert.ok(internal.some(r => Math.hypot(r.x - receipt.x, r.z - receipt.z) > 15),
    'large hulls fail at real source-scaled seats instead of magnifying each flame');
  owner.dispose();
});

test('stable receipt reconstructs the same silhouette; seed and direction alter its transport', () => {
  const a = make(), b = make(), c = make();
  a.emitPhase('rupture', entry()); b.emitPhase('rupture', entry());
  c.emitPhase('rupture', entry({ serial: 18, dirX: 0, dirZ: 1 }));
  a.update(0.2); b.update(0.2); c.update(0.2);
  for (let i = 0; i < a.attributes.length; i++) assert.deepEqual(a.attributes[i].array, b.attributes[i].array);
  assert.notDeepEqual(a.attributes[1].array, c.attributes[1].array);
  assert.notDeepEqual(a.attributes[3].array, c.attributes[3].array);
  for (const owner of [a,b,c]) owner.dispose();
});

test('clock pauses without uploads, retimes retirement analytically, and rewinds to empty', () => {
  const owner = make();
  owner.emitPhase('rupture', entry()); owner.update(0.3);
  const versions = owner.attributes.map(a => a.version);
  const snapshot = owner.attributes.map(a => a.array.slice());
  owner.update(0.3);
  assert.deepEqual(owner.attributes.map(a => a.version), versions);
  owner.attributes.forEach((a,i) => assert.deepEqual(a.array,snapshot[i]));
  owner.update(4);
  assert.equal(owner.activeCount,0); assert.equal(owner.mesh.geometry.instanceCount,0); assert.equal(owner.mesh.visible,false);
  const asleep = owner.attributes.map(a => a.version);
  owner.update(5); assert.deepEqual(owner.attributes.map(a => a.version),asleep);
  owner.emitPhase('ignition',entry()); owner.update(5.1); owner.update(0);
  assert.equal(owner.activeCount,0);
  owner.dispose();
});

test('localization and rebasing move anchors only, keeping age, shape and inherited motion', () => {
  const owner = make({ localize: (x,z,out) => {out.x=x-100;out.z=z+50;return out;} });
  owner.emitPhase('rupture',entry()); owner.update(0.1);
  const p = owner.attributes[0].array.slice(), age=owner.attributes[2].array.slice();
  const shape=owner.attributes[1].array.slice(), motion=owner.attributes[3].array.slice();
  owner.reproject(-30,12);
  for(let i=0;i<owner.mesh.geometry.instanceCount;i++) {
    assert.ok(Math.abs(owner.attributes[0].getX(i)-(p[i*3]-30))<1e-5);
    assert.ok(Math.abs(owner.attributes[0].getZ(i)-(p[i*3+2]+12))<1e-5);
  }
  assert.deepEqual(owner.attributes[1].array,shape);
  assert.deepEqual(owner.attributes[2].array,age);
  assert.deepEqual(owner.attributes[3].array,motion);
  owner.dispose();
});

test('unsigned collision axes are canonical and terrain sheets vent away from incoming motion', () => {
  const a=make(), b=make();
  const receipt=entry({cause:'terrain_collision',hasNormal:true,normalX:1,normalZ:0,targetVelocityX:25,targetVelocityZ:0});
  a.emitPhase('rupture',receipt);
  b.emitPhase('rupture',{...receipt,normalX:-1});
  a.update(0.2);b.update(0.2);
  assert.deepEqual(a.attributes[3].array,b.attributes[3].array,'normal sign does not invent another impact');
  assert.ok(a.records.filter(r=>r.alive).every(r=>Math.cos(r.angle)<0),'terrain material goes back out of the contact');
  a.dispose();b.dispose();
});

test('accessibility keeps causal body but lowers flash and travel; disposal is bounded and idempotent', () => {
  const owner = make({capacity:8});
  owner.emitPhase('rupture',entry()); owner.emitPhase('rupture',entry()); owner.emitPhase('rupture',entry());
  assert.equal(owner.activeCount,8);
  owner.update(0.2,{video:{motionReduce:true,flashReduce:true}});
  assert.ok(Math.abs(owner.attributes[2].getW(0)-0.24)<1e-6);
  assert.ok(owner.attributes[4].getX(0)<0.25);
  assert.equal(owner.mesh.material.depthWrite,false);
  assert.equal(owner.mesh.material.blending,THREE.NormalBlending,'dark material separates the hot lips');
  const scene=owner.mesh.parent;
  owner.dispose();owner.dispose();owner.update(1);
  assert.equal(scene.children.length,0);assert.equal(owner.activeCount,0);
});

test('actual cause schedules retire all matter and retain distinct phase choreography', () => {
  for(const cause of ['generic','kinetic','explosive','terrain_collision','ship_collision']) {
    const owner=make(), lifecycle=new PhasedExplosionLifecycle({capacity:2});
    lifecycle.start({classId:'ordinary',radius:14,sourceType:'ship',cause,direction:{x:1,z:0}});
    const seen=[];
    for(let frame=0;frame<300;frame++) {
      lifecycle.update(1/60,(phase,rec)=>{ seen.push(phase);owner.emitPhase(phase,rec); });
      owner.update((frame+1)/60);
    }
    assert.ok(seen.includes('rupture'));assert.ok(seen.includes('debris'));
    assert.equal(owner.activeCount,0,`${cause} has no orphaned material`);
    owner.dispose();
  }
});

test('shipping phase dispatch replaces legacy ball layers and retains event illumination', () => {
  const owner=make(), legacy=[], lights=[];
  const harness=Object.create(vfx);
  harness._explosionRupture=owner;
  harness.state={settings:{video:{}}};
  harness.bus={emit:()=>{}};
  harness._spawnSprite=(...args)=>legacy.push(args);
  harness._flashLight=(...args)=>lights.push(args);
  for(const phase of ['ignition','internal','rupture','pressure','residue']) harness._emitExplosionPhase(phase,entry());
  // LOOK-05C: the only sprites are the painted flipbook body (hot flash core, breach fire licks, fireball,
  // thinning smoke) - never the former layered ball, ring or glow-card envelope.
  assert.ok(legacy.length>0&&legacy.length<=12,'primary destruction stamps only the bounded painted body');
  assert.ok(legacy.every(a=>[0,1,2,4].includes(a[0])),'painted body is flash/ring/puff/combustion only: no fresnel');
  assert.ok(owner.activeCount>0);assert.equal(lights.length,2);
  owner.dispose();
});

import { DynamicLightPool, EVENT_LIGHT_BUDGET } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

function fight(t) {
  const scene = new THREE.Scene(), lights = new DynamicLightPool(scene);
  bindNocturneScene(scene, lights);
  const pool = createGpuParticlePool(scene, { fragments: true });
  const sprites = [], phases = [], structure = [];
  const h = Object.assign(Object.create(vfx), {
    _scene: scene, _explosions: new PhasedExplosionLifecycle(), _explosionRupture: make(),
    _leanEffects: pool, _spawnLocalXZ: {}, _pendingDetonations: [], _detonationCount: 0,
    state: { settings: {}, entities: new Map(), simTime: 1 }, bus: { emit() {} },
    _posFrom: p => p.pos, _ent: () => null, _playerPos: () => ({ x: 0, z: 0 }),
    _toLocalXZ: (x,z,out) => Object.assign(out, { x, z }),
    _ensurePowerFx: () => assert.fail('no duplicate bomb'),
    _spawnSprite: (...args) => sprites.push(args),
    _admitAndSpawnArcadeStructural: (name,p,yes) => structure.push(yes),
    _killBreachHeat: () => null, _composeImpact() {}, _noteKillHandoff() {}, _emitJuiceCue() {},
  });
  function step(dt) {
    h.state.simTime += dt;
    h._updatePendingDetonations();
    h._explosions.update(dt, (phase,e) => {
      phases.push([e.serial,phase]);
      h._emitExplosionPhase(phase,e);
    });
  }
  t.after(() => { h._explosions.clear(); h._explosionRupture.dispose(); lights.dispose(); pool.dispose(); });
  return { h, sprites, phases, structure, step, pool, lights };
}

const tank = { pos:{x:12,z:7}, radius:18, energy:144, vel:{x:31,z:-6},
  presentation:{position:{x:16,z:8},normal:{x:0,z:1}} };

test('a climbing reactor carries its captured breach through delayed jets, fragments and smoke', t => {
  const { h, step, sprites, pool } = fight(t);
  const jets = h._explosionRupture;
  const velocity = { x: 7, y: 23, z: -6 };
  const receipt = { id: 6, type: 'ship', materialId: 'reactor', radius: 5,
    pos: { x: 12, y: 35, z: 7 }, presentation: { position: { x: 16, z: 8 }, targetVelocity: velocity } };
  h._onKilled(receipt);
  velocity.y = -500; // the retained beat must be independent of a released source
  h.state.simTime += 0.1;
  jets.update(h.state.simTime);
  step(0);
  const e = h._explosions.entries[0];
  assert.equal(e.targetVelocityY, 23);
  const plug = sprites.find(s => s[0] === 4);
  assert.equal(plug[2], 35.75);
  assert.equal(plug[15], 23);
  assert.ok(Math.abs(pool.families.metal.data[1] - 35.65) < 1e-4);
  assert.ok(pool.families.metal.data[5] > 23);
  step(.09);
  jets.update(h.state.simTime);
  const origins = jets.attributes[0];
  assert.ok(jets.mesh.geometry.instanceCount >= 2);
  for (let i = 0; i < jets.mesh.geometry.instanceCount; i++) {
    assert.ok(Math.abs(origins.getY(i) - (35 + 23 * .09 - .9 - i * .04)) < 1e-4);
  }
  const version = origins.version;
  jets.update(h.state.simTime);
  assert.equal(origins.version, version);
  for (let i = 0; i < 50 && e.active && e.phaseIndex < e.schedule.events.length; i++) step(.03);
  const smoke = sprites.find(s => s[0] === 2);
  assert.ok(smoke[2] > 35 && smoke[15] === 23);
  h._explosions.clear();
  const planar = h._explosions.start({ radius: 5, classId: 'small', materialId: 'armor' });
  assert.equal(planar.targetVelocityY, 0);
});

test('a legacy planar kill can borrow climb only from the same victim, with explicit zero preserved', () => {
  const victim = { occupantGeneration: 3, pos: { y: 32 }, vel: { x: 0, y: 9, z: 0 } };
  const targetVelocity = { x: 1, z: 2 };
  const p = { occupantGeneration: 3, presentation: { targetVelocity } };
  const read = () => vfx._destructionInput(p, { x: 10, z: 20 }, 3, 'armor', victim);
  assert.deepEqual(read().targetVelocity, { x: 1, y: 9, z: 2 });
  victim.occupantGeneration++;
  assert.equal(read().targetVelocity.y, undefined);
  assert.equal(read().y, 0);
  victim.occupantGeneration--;
  targetVelocity.y = 0;
  p.presentation.position = { x: 11, y: 0, z: 20 };
  assert.equal(read().targetVelocity.y, 0);
  assert.equal(read().y, 0);
});

test('FX-41 environment detonation transports one authored burn from breach through cooling', t => {
  const {h, sprites, phases, step, pool} = fight(t);
  h._onEnvironmentDetonated({...tank,secondaryFailure:true});
  step(0);
  const e = h._explosions.entries[0];
  assert.deepEqual([e.x,e.z,e.centerX,e.centerZ,e.energy,e.extent,e.normalX,e.normalZ,
    e.targetVelocityX,e.targetVelocityZ],[16,8,12,7,144,18,0,1,31,-6]);
  assert.deepEqual(sprites.map(a=>[a[0],a[1],a[3]]),[[0,16,8],[4,16,8]]);
  assert.equal(h.activeEffectLights(),1);
  const metal = pool.families.metal.data;
  assert.deepEqual([metal[0],metal[2]],[16,8]);
  assert.ok(metal[16]>2 && metal[4] !== 0);
  for(let i=0;i<80;i++) step(0.01);
  assert.deepEqual(phases.map(a=>a[1]),['ignition','roll','curl','secondary','debris','residue']);
  assert.deepEqual(sprites.map(a=>a[0]),[0,4,4,4,4,2]);
  // Flash, plug, secondary and smoke ride the moving breach. The two jets
  // escape opposite lips of the fault in that same moving frame.
  assert.ok(e.impulseZ > -6);
  for (const i of [0,1,4,5]) assert.deepEqual(sprites[i].slice(10,12), [31,e.impulseZ]);
  const forward = sprites[2][11] - e.impulseZ, back = sprites[3][11] - e.impulseZ;
  assert.ok(forward > 0 && back < 0 && forward > -back, 'vent outruns its backwash');
  assert.ok(Math.abs(sprites[2][10] - 31) < forward && Math.abs(sprites[3][10] - 31) < -back,
    'the breach normal sets the dominant axis of both jets');
  assert.ok(sprites.at(-1)[4] > sprites[1][4] && sprites.at(-1)[8]===0);
  assert.equal(h.activeEffectLights(),1);
  step(1);
  assert.equal(h.activeEffectLights(),0);
  assert.equal(sprites.length,6);
});

test('the station burn follows one blast footprint after the tank leaves the world', t => {
  const { h, step, sprites, phases } = fight(t);
  const receipt = { id:306, type:'payload', radius:13, mass:60, materialId:'fuel', fuelBlastRadius:70,
    pos:{x:12,z:7}, presentation:{position:{x:18,z:9},cause:'explosive'} };
  const ignite = () => {
    h._onKilled(receipt);
    h.state.simTime += .25;
    h._updatePendingDetonations();
    step(0);
  };
  ignite();
  const wave = sprites.find(a=>a[0]===5);
  assert.ok(wave);
  assert.deepEqual([wave[1],wave[3],wave[6]], [12,7,140], 'pressure leaves the reservoir centre');
  for (let i=0;i<24;i++) step(.1);
  assert.equal(sprites.filter(a=>a[0]===5).length, 1);
  assert.equal(phases.filter(a=>a[1]==='secondary').length, 1);
  assert.ok(sprites.some(a=>a[0]===4 && a[2]>13), 'last vent reaches above the broken head');
  assert.equal(h._explosions.activeCount,0);
  sprites.length=0;
  h.state.settings.video={motionReduce:true};
  ignite();
  assert.ok(!sprites.some(a=>a[0]===5), 'no expanding front under reduced motion');
  h._explosions.clear();
  const next=h._explosions.start({materialId:'fuel',radius:3,classId:'small',sourceType:'payload'});
  assert.equal(next.fuelBlastRadius,0);
  assert.equal(next.secondary,false,'a loose bottle cannot inherit a reservoir vent');
});

test('FX-41 live reactor stages its structural tear alongside one ignition', t => {
  const {h, step, sprites} = fight(t);
  h._onKilled({...tank, id:6, type:'ship', materialId:'reactor', radius:5});
  // bc15703227: a craft kill holds 90ms, then breaks up — flush the due beat
  // without advancing the explosion clock, so ignition still lands at age 0.
  h.state.simTime += 0.1; h._updatePendingDetonations();
  step(0);
  const tears = h._explosionRupture.records.filter(r => r.alive);
  assert.ok(tears.length > 0 && tears.every(r => r.kind === 2 && r.phase === 'rupture'));
  assert.deepEqual(sprites.map(a => a[0]), [0,4]);
  assert.equal(h.activeEffectLights(), 1);
  step(3);
  assert.equal(h.activeEffectLights(), 0);
});

test('FX-41 actual asteroid and inert ship kills keep structure without fire or light (ship flash only)', t => {
  const {h,step,sprites,pool,structure} = fight(t);
  for(const type of ['asteroid','ship']) h._onKilled({id:type,type,pos:tank.pos,radius:5,presentation:{cause:'explosive'}});
  step(0.25); step(1);
  assert.deepEqual(structure,[false,true]);
  assert.ok(pool.families.stone.spawned>0 && pool.families.metal.spawned>0);
  // 0f49427d08 [FND:COMBAT-READ-2]: every killed ship flashes as it breaks
  // (0.1s, hull-sized), so the inert ship contributes one flash sprite; the
  // asteroid still contributes none, and neither spawns fire or light.
  assert.equal(sprites.length,1,'only the inert ship kill flash');
  assert.equal(sprites[0][0],0,'SPR_FLASH from _emitKillFlash');
  assert.equal(h.activeEffectLights(),0);
});

test('FX-41 small fuel kill, pause, overlapping events and discard preserve separate light ownership', t => {
  const {h,step,sprites,phases,lights} = fight(t);
  h._onKilled({...tank,id:5,type:'ship',materialId:'fuel',mass:1,radius:3});
  // bc15703227 craft-kill hold (90ms): flush the due beat at age 0, as above.
  h.state.simTime += 0.1; h._updatePendingDetonations();
  step(0);
  const first=h._explosions.entries[0], velocity=first.impulseZ;
  assert.equal(first.classId,'small');
  assert.deepEqual(sprites.map(a=>a[0]),[0,4]);
  step(0); step(0);
  assert.equal(first.age,0);
  assert.equal(sprites.length,2);
  for(let i=0;i<9;i++) h._onEnvironmentDetonated({...tank,vel:{x:-20,z:3}});
  step(0.01);
  assert.ok(first.schedule.duration < h._explosions.entries[1].schedule.duration);
  assert.equal(first.impulseZ,velocity);
  assert.ok(h.activeEffectLights()>0 && h.activeEffectLights()<=EVENT_LIGHT_BUDGET);
  step(0.31);
  assert.deepEqual(phases.filter(a=>a[0]===0).map(a=>a[1]),['ignition','debris','residue']);
  assert.equal(phases.filter(a=>a[1]==='ignition').length,10);
  assert.ok(!phases.some(a=>a[1]==='secondary'));
  const before=sprites.length;
  h._explosions.clear();
  step(2);
  assert.equal(lights.effects.size,0);
  assert.equal(sprites.length,before);
});

test('the precompile salvo family probes admit every rupture construction into one pool', () => {
  // Mirror of the probe entries in createVfxPrecompileSalvo — the warm enumerates the whole
  // combat family matrix so no family's admission path can silently fall out of the staged draw.
  const probes = [
    { materialId: 'ice' },
    { sourceType: 'asteroid' },
    { sourceType: 'ship', cause: 'ship_collision' },
    { sourceType: 'ship', cause: 'generic' },
  ];
  const owner = new ExplosionRupture(new THREE.Scene(), { capacity: 32 });
  for (const probe of probes) {
    owner.emitPhase('rupture', {
      serial: 7, classId: 'ordinary', x: 0, z: -8, radius: 3, dirX: 1, dirZ: 0, ...probe,
    });
  }
  owner.update(0.16);
  assert.deepEqual(new Set(owner.records.filter(r => r.alive).map(r => r.kind)), new Set([-1, 0, 1, 2]),
    'ice, stone, armor and reactor tears stage in the same warm draw');
  assert.ok(owner.mesh.visible, 'the warm mesh must actually draw for the program to link');
  owner.dispose();
});

test('the beam precompile specimen pins the same program keys the live pool links', () => {
  const group = createPersistentBeamPrecompileMeshes(THREE);
  const names = [];
  group.traverse((o) => { if (o.material && o.material.customProgramCacheKey) names.push(o.material.customProgramCacheKey()); });
  assert.deepEqual(names.sort(), ['sf-beam-structure-core', 'sf-beam-structure-sheath'],
    'specimen materials carry the exact live beam role keys');
});

test('explosive weapon cause never converts known rock into fuel; source substance survives deletion', () => {
  const stone={type:'asteroid',cause:'explosive',entity:{type:'asteroid',data:{typeId:'ast_common_rock'}}};
  const hydrogen={type:'asteroid',cause:'explosive',entity:{type:'asteroid',data:{typeId:'ast_gas_cloud',commodityId:'cmdty_gas_hydrogen'}}};
  const material=explosionSourceMaterial(stone);
  assert.equal(material,'rock');
  assert.equal(explosionRuptureFamily(entry({sourceType:'asteroid',cause:'explosive',materialId:material})),'mineral');
  assert.equal(explosionSourceMaterial(hydrogen),'fuel');
  assert.equal(explosionRuptureFamily(entry({sourceType:'asteroid',cause:'explosive',materialId:'fuel'})),'fuel');
  assert.equal(explosionSourceMaterial({type:'asteroid',entity:{data:{typeId:'ast_icy',commodityId:'cmdty_volatiles'}}}),'ice','corrosive volatiles are not combustible fuel');
  assert.equal(explosionRuptureFamily(entry({sourceType:'ship',cause:'explosive',materialId:'hull'})),'reactor');
  assert.equal(explosionRuptureFamily(entry({sourceType:null,cause:'explosive',materialId:'unknown'})),'fuel','cause is only a fallback for an unknown source');
});

test('native destruction routes rocks into mineral chips and bounds capital panels independently of hull radius', () => {
  const calls=[];
  const structure=[];
  const harness=Object.create(vfx);
  harness.state={settings:{video:{}},entities:new Map(),playerId:1};
  harness._scene=new THREE.Scene();
  harness._explosions=new PhasedExplosionLifecycle();
  harness._explosionRupture={};
  harness._posFrom=p=>p.pos;
  harness._ent=()=>null;
  harness._spawnLocalXZ={x:0,z:0};
  harness._toLocalXZ=(x,z,out)=>{out.x=x;out.z=z;return out;};
  harness._admitAndSpawnArcadeStructural=(_event,_payload,emitStructure)=>structure.push(emitStructure);
  harness._composeImpact=(...args)=>calls.push(['panels',args[9]]);
  const pool = createGpuParticlePool(harness._scene, { fragments: true });
  harness._ensurePowerFx = () => null;
  harness._leanEffects={fragments:{
    spawnFracture:(...args)=>{ pool.fragments.spawnFracture(...args); calls.push(['stone',args[3].materialId]); },
    spawnExplosion:(...args)=>{ pool.fragments.spawnExplosion(...args); calls.push(['hull']); },
  }};
  harness._queueExplosion({id:2,type:'asteroid',pos:{x:0,z:0},radius:11,vel:{x:80,z:-42},cause:'explosive',entity:{data:{typeId:'ast_common_rock'}}},'ordinary');
  assert.deepEqual(calls,[['stone','rock']]);
  assert.equal(harness._explosions.entries[0].materialId,'rock');
  assert.equal(structure.at(-1),false,'mineral spall replaces generic hull shards');
  calls.length=0;
  harness._queueExplosion({id:3,type:'ship',pos:{x:0,z:0},radius:200,vel:{x:80,z:-42}},'capital');
  assert.ok(pool.families.stone.data[4] > 40 && pool.families.metal.data[4] > 40);
  assert.equal(calls[0][0],'panels');assert.ok(calls[0][1]<15,'capital debris uses a bounded material-piece radius');
  assert.equal(calls[1][0],'hull');
  assert.equal(structure.at(-1),true,'hull breakup retains its structural fragments');
  calls.length=0;
  harness._queueExplosion({id:4,type:'asteroid',pos:{x:0,z:0},radius:18,entity:{data:{typeId:'ast_gas_cloud'}}},'ordinary');
  assert.equal(harness._explosions.entries[2].materialId,'fuel');
  const owner = make();
  harness._explosionRupture = owner;
  harness._eventLight = () => {};
  const sprites = [];
  let handoffs = 0;
  harness._emitPaintedExplosionBody = function (phase, source) {
    if (phase === 'ignition' && explosionRuptureFamily(source) === 'fuel') handoffs++;
    return vfx._emitPaintedExplosionBody.call(this, phase, source);
  };
  harness._spawnSprite = kind => sprites.push(kind);
  harness._emitExplosionPhase('ignition', harness._explosions.entries[0]);
  assert.ok(!sprites.includes(4), 'inert stone never ignites');
  harness._emitExplosionPhase('ignition', harness._explosions.entries[2]);
  assert.equal(handoffs, 1);
  assert.ok(sprites.includes(4));
  owner.dispose();
  pool.dispose();
  assert.equal(calls.length,0,'gas fuel does not invent hull panels or mineral blocks');
  assert.equal(structure.at(-1),false,'gas fuel also suppresses generic causal kill shards while preserving audio admission');
});
