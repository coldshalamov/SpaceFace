import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { weapons, incineratorBeamOrigins } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import { resolveMuzzleProfile } from '../src/render/vfxProfiles.js';
import { SHIPS } from '../src/data/ships.js';
import { buildSlotList, fits, buildWeaponList } from '../src/systems/ships.js';
import { offerDraft } from '../src/data/survivalDraft.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import * as THREE from 'three';
import { PersistentCombatBeamPool, BEAM_COOLING_S } from '../src/render/combat/persistentBeams.js';
import { vfx } from '../src/render/vfx.js';

const ID = 'wpn_incinerator_m', DT = 1/60;
const def = WEAPONS.find(w => w.id === ID);

test('a thermal ray keeps the sampled slope on a climbing hull, during release and across a missing owner', t => {
  const owner = { id: 1, alive: true, pos: { x: 10, y: 24, z: 2 }, prevPos: { x: 10, y: 16, z: 2 },
    rot: 0, pitch: -.6, occupantGeneration: 9 };
  const actors = new Map([[1, owner]]);
  const fx = { _scene: new THREE.Scene(), _ent: id => actors.get(id),
    state: { render: { frameRecord: { fallbackAlpha: .5 } }, entities: actors } };
  vfx._initCombatBeams.call(fx);
  const pool = fx._combatBeams;
  t.after(() => pool.dispose());
  const beam = { ownerId: 1, sourceLife: 9, beamKey: '1:0', weaponId: ID, sourceLocalForward: 2,
    sourceLocalSide: 1, sourceLocalY: 1, from: { x: 12, y: 23, z: 3 }, to: { x: 52, y: 3, z: 3 } };
  const local = (x, z, out) => { out.x = x - 10; out.z = z; };
  const draw = time => {
    pool.update(time, local, null, 0, fx._beamOriginResolver);
    const p = pool.geometry.attributes.position;
    return [p.getX(0), p.getY(0), p.getX(2), p.getY(2)];
  };
  pool.upsert(beam, 0);
  assert.deepEqual(draw(.04), [2, 21, 42, 1]);
  actors.set(2, { id: 2, alive: true, occupantGeneration: 8, pos: { x: 32, y: 11, z: 3 }, rot: 0 });
  pool.upsert({ ...beam, blocked: true, contactId: 2, contactLife: 8,
    contactLocalX: 0, contactLocalY: 0, contactLocalZ: 0 }, .045);
  assert.deepEqual(draw(.045), [2, 21, 22, 11]);
  pool.stop(beam, .05);
  actors.clear();
  assert.deepEqual(draw(.06), [2, 21, 22, 11]);
  pool.upsert(beam, .1);
  assert.deepEqual(draw(.11), [2, 23, 42, 3]);
});

function world() {
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = {state, bus, helpers, registry: {get() {return null;}}};
  core.init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx); fight.init(ctx);
  const ship = helpers.spawnEntity({ type: 'ship', pos: {x:0,z:0}, radius:6, mass:12,
    hull:400, hullMax:400, cap:4000, capMax:4000, capRegen:0, collides:true, team:0, rot:0,
    data:{weapons:[{defId:ID,slotIndex:0,heatPerSec:0}]} });
  state.playerId=ship.id; ship.isPlayer=true;
  function target(x,z,shield=0) {
    return helpers.spawnEntity({type:'ship',pos:{x,z},radius:1.4,mass:12,team:1,
      hull:5000,hullMax:5000,shield,shieldMax:shield,shieldRegen:0,armorFlat:0,
      cap:0,capMax:0,collides:true,rot:0,data:{}});
  }
  function tick(fire=true) {
    primeCoreRows(state);
    state.input.fire=fire;
    state.input.aimAngle=Math.PI/2; // the battery must not follow mouse aim
    fight.kernel.prePhysics(DT);
    gun.update(DT,state);
    fight.update(DT,state);
    state.simTime+=DT; state.tick++;
  }
  return {state,bus,ship,target,tick};
}
test('climbing twin apertures bank with the nose, clear deck traffic and strike separate raised ships', () => {
  const w = world();
  Object.assign(w.ship, { _chaseFlight: true, pitch: .24, bank: .46 });
  w.ship.pos.y = 18;
  const below = [w.target(40, -1.92), w.target(70, 1.92)];
  w.tick();
  assert.ok(below.every(t => t.hull === t.hullMax));
  const [left, right] = w.state.combat.beams;
  assert.ok(left.from.y - right.from.y > 1.5);
  const above = [left, right].map(({ from, to }, i) => {
    const run = to.x - from.x;
    assert.ok(Math.abs((to.y - from.y) / run - Math.tan(w.ship.pitch)) < 1e-8);
    assert.ok(Math.abs(Math.hypot(run, to.y - from.y) - def.range) < 1e-7);
    const x = 40 + 30 * i;
    const victim = w.target(x, from.z);
    victim.pos.y = from.y + (x - from.x) * Math.tan(w.ship.pitch);
    return victim;
  });
  const hits = [];
  w.bus.on('combat:fire', p => hits.push(projectBridgeEvent('combat:fire', p)));
  w.tick();
  assert.equal(hits.length, 2);
  for (const [i, { flat: shot }] of hits.entries()) {
    assert.equal(shot.contactId, above[i].id);
    assert.ok(above[i].hull < above[i].hullMax);
    assert.equal(shot.sourceLocalY, shot.from.y - w.ship.pos.y);
    assert.equal(shot.contactLocalY, shot.to.y - above[i].pos.y);
  }
});

test('a pointer beam hits the higher ship through a clear lane and stamps the entry wound there', () => {
  const w = world();
  w.ship.data.weapons[0].defId = 'wpn_beam_laser_m';
  w.ship._chaseFlight = true;
  w.ship.pos.y = 19;
  const high = w.target(76, 0);
  high.pos.y = 38;
  const low = w.target(35, 0);
  Object.assign(w.state.input, { aimWorld: { ...high.pos }, aimIntentActive: true });
  let seat;
  w.bus.on('combat:damage', p => { seat = p.beamContact; });
  w.tick();
  const [beam] = w.state.combat.beams;
  assert.equal(beam.contactId, high.id);
  assert.equal(low.hull, low.hullMax);
  assert.ok(high.hull < high.hullMax);
  assert.ok(beam.to.y > 37 && beam.to.y < high.pos.y);
  assert.ok(Math.abs(beam.to.y - 19 - beam.to.x / 4) < 1e-7);
  assert.equal(seat.contactLocalY, beam.to.y - high.pos.y);
});

test('Incinerator is a late-run, continuous thermal battery with its own red presentation',()=>{
  assert.equal(def.rof,0); assert.equal(def.continuous,true); assert.equal(def.damageType,'thermal');
  assert.ok(SWARM_DRAFT_OFFERS.some(o=>o.defId===ID&&o.fromWave===10));
  const profile=resolveMuzzleProfile(ID,null);
  assert.equal(profile.variant,'incinerator-beam'); assert.equal(profile.accentColor,'#ff150c');
  assert.ok(profile.beamRadiance>1);
});
test('parallel apertures rotate with the nose and ignore a lateral mount offset',()=>{
  const p=incineratorBeamOrigins({pos:{x:10,z:20},rot:Math.PI/2,radius:6},{x:100,z:24,y:0});
  assert.ok(Math.abs(p[0].z-24)<1e-8 && Math.abs(p[1].z-24)<1e-8);
  assert.ok(Math.abs((p[0].x+p[1].x)/2-10)<1e-8);
  assert.ok(p[0].x>p[1].x);
});
test('rays independently hit and clip; one battery spends and releases once per mount', async ()=>{
  const w=world(); const a=w.target(40,-1.92), b=w.target(70,1.92);
  const events=[], stops=[];
  w.bus.on('combat:fire',p=>{if(p.weaponId===ID)events.push({...p,to:{...p.to}})});
  w.bus.on('combat:beamStop',p=>{if(p.weaponId===ID)stops.push(p.beamKey)});
  const cap=w.ship.cap;
  w.tick();
  const rays=w.state.combat.beams;
  assert.equal(rays.length,2); assert.notEqual(rays[0].beamKey,rays[1].beamKey);
  assert.ok(Math.abs(rays.reduce((n,r)=>n+r.dpsThisTick,0)-def.dps*DT)<1e-8);
  assert.ok(rays.every(r=>Math.abs(r.from.z-r.to.z)<1e-8));
  assert.ok(a.hull<a.hullMax && b.hull<b.hullMax);
  assert.equal(events.length,2); assert.ok(events[0].to.x<events[1].to.x);
  // Wave B (5fb64eb12f): a player beam has no capacitor requirement — it cuts while held;
  // only NPC beams drain cap. The player battery therefore spends nothing here.
  assert.equal(w.ship.cap, cap);
  const beamFramesUrl = new URL('../src/runtime/combatBeamFrames.js', import.meta.url);
  const drawPacketUrl = new URL('../src/runtime/combatDrawPacket.js', import.meta.url);
  if (existsSync(beamFramesUrl) && existsSync(drawPacketUrl)) {
    const [{ canRepresentCombatBeam, fillCombatBeamRows }, { COMBAT_DRAW_BEAM }] = await Promise.all([
      import(beamFramesUrl.href),
      import(drawPacketUrl.href),
    ]);
    // Single-mount combatBeamFrames must never collapse twin thermal receipts.
    for (const ev of events) assert.equal(canRepresentCombatBeam(ev), false);
    const rows = new Float64Array(COMBAT_DRAW_BEAM.STRIDE * 4);
    assert.equal(fillCombatBeamRows(w.state, { beams: rows, beamCapacity: 4 }), 0);
  }
  w.tick(false); assert.equal(w.state.combat.beams.length,0); assert.equal(new Set(stops).size,2);
});
test('a bare hull burns after release; shield-only contact never ignites',()=>{
  // Keep the shielded target outside the burning hull's 30-WU spread ring: this test isolates
  // what the ray itself does to a shield, not what a fire the player started spreads to.
  const w=world(); const a=w.target(40,-1.92), shielded=w.target(200,1.92,1000);
  for(let i=0;i<10;i++)w.tick();
  w.tick(false);
  const burn=()=>w.state.combat.entities[String(a.id)]?.statuses?.status_burning;
  assert.equal(burn()?.stacks,3);
  assert.equal(burn()?.expiresTick, 250, 'last exposure at tick 9 expires 240 ticks after next-tick application');
  assert.ok(!w.state.combat.entities[String(shielded.id)]?.statuses?.status_burning);
  const after=a.hull;
  for(let i=0;i<90;i++)w.tick(false);
  assert.ok(a.hull<after,'periodic damage after trigger release');
  for(let i=0;i<240;i++)w.tick(false);
  assert.equal(burn(),undefined,'fire expires');
  const expired=a.hull;
  for(let i=0;i<60;i++)w.tick(false);
  assert.equal(a.hull,expired,'expired fire stops damaging');
});

// A front-only fit is legal on real ships and appears through the actual Swarm armory,
// not simply in the authored source table. Side/rear/ring sockets must refuse it.
test('real front-only fitting, runtime zero gimbal and late Swarm shelf admission',()=>{
  const hull=SHIPS.find(s=>s.id==='ship_hornet');
  const slots=buildSlotList(hull);
  const slot=slots.find(s=>s.type==='weapon'&&s.facing==='front');
  const fittings=Array(slots.length).fill(null);
  for(const facing of ['rear','left','right','turret']) assert.equal(fits({...slot,facing},def),false);
  assert.equal(fits(slot,def),true);
  const earlier=offerDraft({hullId:hull.id, fittings, seed:44, wave:9, count:1000, ruleset:SWARM_RULESET});
  assert.ok(earlier.ok && !earlier.offers.some(o=>o.defId===ID));
  const late=offerDraft({hullId:hull.id,fittings,seed:44,wave:10,count:1000,ruleset:SWARM_RULESET});
  const offer=late.offers.find(o=>o.defId===ID);
  assert.ok(offer,'real draft offers a fit that meets capacity');
  fittings[offer.slotIndex]=ID;
  assert.equal(buildWeaponList(hull,fittings,true)[0].gimbalArc,0);
});
test('a second fitted battery gets distinct, stable forward apertures',()=>{
  const s={pos:{x:0,z:0},rot:0,radius:10};
  const a=incineratorBeamOrigins(s,{x:8,z:0},0,2);
  const b=incineratorBeamOrigins(s,{x:8,z:0},1,2);
  assert.equal(new Set([...a,...b].map(p=>p.z)).size,4);
  assert.ok([...a,...b].every(p=>p.x===8));
  assert.ok(Math.abs([...a,...b].reduce((n,p)=>n+p.z,0))<1e-8);
});
test('two receipts survive bridge projection and own independent retained HDR geometry',()=>{
  const w=world(); w.target(40,-1.92); w.target(70,1.92);
  const receipts=[];
  w.bus.on('combat:fire', p=>{if(p.weaponId===ID)receipts.push(projectBridgeEvent('combat:fire',p));});
  w.tick();
  assert.equal(receipts.length,2);
  const pool=new PersistentCombatBeamPool(THREE);
  const profile=resolveMuzzleProfile(ID,null);
  try {
    for(const r of receipts){
      assert.ok(!r.dropped && r.flat.thermalContact==='material');
      pool.upsert(structuredClone(r.flat),0,profile);
    }
    pool.update(.1,null,null,3);
    const [a,b]=receipts.map(r=>pool._byKey.get(r.flat.beamKey));
    assert.ok(a.toX<b.toX && a.fromZ!==b.fromZ);
    assert.equal(pool.activeCount,2);
    assert.equal(pool.geometry.getAttribute('aSfThermal').getX(a.slot*4),3);
    assert.ok(pool.geometry.getAttribute('color').getX(a.slot*4)>1);
    const bright=pool.geometry.getAttribute('color').getX(a.slot*4);
    pool.update(.12,null,{flashOpacityScale:.3},3);
    assert.ok(pool.geometry.getAttribute('color').getX(a.slot*4)<bright*.5);
    assert.equal(pool.retarget({attackerId:w.ship.id,weaponId:ID,pos:{x:1,z:0}},.13),0);
    pool.stop(receipts[0].flat,.15);
    pool.upsert(receipts[1].flat,.3,profile);
    pool.update(.15+BEAM_COOLING_S+.001,null);
    assert.ok(pool._byKey.has(receipts[1].flat.beamKey));
    assert.equal(pool.activeCount,1);
    assert.equal(pool.geometry.getAttribute('aSfThermal').getX(a.slot*4),0);
  } finally {pool.dispose();}
});
test('occlusion on one ray does not let it damage a hull behind its first contact',()=>{
  const w=world();
  const cover=w.target(35,-1.92);
  const behind=w.target(80,-1.92);
  const other=w.target(65,1.92);
  for(let i=0;i<5;i++)w.tick();
  assert.ok(cover.hull<cover.hullMax && other.hull<other.hullMax);
  assert.equal(behind.hull,behind.hullMax);
});

// FX-37 seam world: the real kernel/weapons/combat sweep into the live vfx presenter,
// with presented meshes seated per life (the FX-37 row twin-cutter harness shape).
function seamWorld() {
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx);
  fight.init(ctx);
  const ship = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12,
    hull: 400, hullMax: 400, cap: 4000, capMax: 4000, capRegen: 0, collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: ID, slotIndex: 0, heatPerSec: 0 }] } });
  state.playerId = ship.id;
  ship.isPlayer = true;
  const scene = new THREE.Scene(), meshes = new Map();
  state.render = { ...state.render, scene, meshes,
    renderer: { domElement: { addEventListener() {}, removeEventListener() {} } } };
  const system = Object.create(vfx);
  system.init(ctx);
  function receiver(shield = 0, z = 0, radius = 1.4) {
    const target = helpers.spawnEntity({ type: 'ship', pos: { x: 40, z }, vel: { x: -2, z: 0 },
      radius, mass: 12, team: 1, hull: 5000, hullMax: 5000, shield, shieldMax: shield,
      shieldRegen: 0, armorFlat: 0, cap: 0, capMax: 0, collides: true, rot: 0, data: {} });
    const mesh = new THREE.Group();
    mesh.position.set(target.pos.x, 0, target.pos.z);
    mesh.userData.sfStableEntityKey = target.occupantGeneration;
    mesh.userData.presentationOccupantGeneration = target.occupantGeneration;
    meshes.set(target.id, mesh);
    scene.add(mesh);
    return target;
  }
  function fire() {
    primeCoreRows(state);
    state.input.fire = true;
    fight.kernel.prePhysics(DT);
    gun.update(DT, state);
    fight.update(DT, state);
    state.simTime += DT;
    state.tick++;
  }
  return { state, bus, ship, meshes, system, receiver, fire };
}

// FX-37 migration: the old case fed hand-built receipts (no blocked/contactLife) into a
// stub host and counted transient flame sprites. The seam lane now seats thermal work
// faces only from the real sweep's material receipts, so drive that lane: a bare aperture
// seats a seam bound to its hull life, a shielded aperture seats none, consecutive ticks
// join one head, a miss breaks it — and no tick emits a flame sprite burst.
test('twin thermal sweep seats independent seams through the real receipt lane; no sprite burst',()=>{
  const w = seamWorld();
  try {
    const sprites = [];
    const spawnSprite = w.system._spawnSprite;
    w.system._spawnSprite = (...args) => {
      sprites.push(args);
      if (spawnSprite) return spawnSprite.apply(w.system, args);
    };
    const bare = w.receiver(0, -1.92);
    w.receiver(1000, 1.92);
    const pool = w.system._weaponPresenter.scorches;
    w.fire();
    assert.equal(pool.live, 1, 'the bare aperture seats a seam; the shielded aperture seats none');
    const head = pool.slots.find(s => s.alive);
    assert.equal(head.cutLife, bare.occupantGeneration, 'the seam is bound to the bare hull life');
    assert.equal(sprites.length, 0, 'the seam replaces the per-tick flame sprite burst');
    bare.pos.z += .25;
    bare.prevPos.z = bare.pos.z;
    w.meshes.get(bare.id).position.z = bare.pos.z;
    w.fire();
    assert.equal(pool.live, 1, 'the next tick joins the same seam head');
    assert.ok(head.width > .7, 'the joined head stretches along the cut');
    assert.equal(sprites.length, 0);
    bare.pos.z -= 10;
    w.fire();
    bare.pos.z += 10;
    w.fire();
    assert.equal(pool.live, 2, 'a missed sample ends the old seam and starts a new head');
    assert.equal(sprites.length, 0, 'no sprite burst at any tick of the sweep');
  } finally {
    w.system.destroy();
  }
});

test('measured Kestrel emitters sit behind the central nose, remain symmetric and scale with hull radius', () => {
  const a = { id: 'test-kestrel', type: 'ship', pos: { x: 0, z: 0 }, rot: 0, radius: 10, data: { defId: 'ship_kestrel' } };
  const nose = { x: 30, z: 0 };
  const pair = incineratorBeamOrigins(a, nose);
  assert.ok(pair[0].x > 0 && pair[0].x < nose.x);
  assert.ok(pair[0].z < 0 && pair[1].z > 0);
  assert.ok(Math.abs(pair[0].x - pair[1].x) < 1e-8);
  assert.ok(Math.abs(pair[0].z + pair[1].z) < 1e-8);
  const scaled = incineratorBeamOrigins({ ...a, radius: 20 }, { x: 60, z: 0 });
  assert.ok(Math.abs(scaled[0].x - 2 * pair[0].x) < 1e-8);
  assert.ok(Math.abs(scaled[0].z - 2 * pair[0].z) < 1e-8);
});
