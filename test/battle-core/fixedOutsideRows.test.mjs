// Fixed outside bodies: battle._writeOutside against a reference writer below that
// recomputes every column the old way, over a Swarm-hall-shaped room for 120 steps while the pilot moves,
// a rock moves, a shaped wall slides like a door, a Foundry patch breaks, a physics body is replaced, a
// wall object is removed and reused as a new occupant, collides flips, the crane picks up its billet, an
// assist chain is stamped on a rock and expires, and a payload's glue runs down. Every O column, the row
// count and the row order must match bit for bit at every step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { battle, LIGHT_LAW } from '../../src/systems/battle.js';
import * as BL from '../../src/core/battle/battleLayout.js';
import { playerOwnsBody } from '../../src/combat/playerOwnsBody.js';
import { isTumbling } from '../../src/combat/tumbleStatus.js';
import { stampAssistChain } from '../../src/combat/impulseKernel.js';
import { isDynamicPhysicsBodyEntity, physicsBodyMaterial, physicsBodyNativeReady } from '../../src/core/physicsAuthority.js';
import { borrowProxyWorldPrimitives, proxyScaleFor, resolveCollisionProxyManifest } from '../../src/data/collisionProxyManifests.js';
import { indexedShipLikeScan, indexedTypeScan } from '../../src/world/livingWorldViews.js';

const CAP = 64, WINDOW = BL.CELL * 62;
const LANES = [['asteroids', 'asteroid'], ['wrecks', 'wreck'], ['payloads', 'payload'], ['stations', 'station']];
const friendlyShip = (e, t) => (e.type === 'ship' || e.type === 'drone') && e.team === t;
const enemyShip = (e, t) => (e.type === 'ship' || e.type === 'drone') && e.team !== t;
function ploughSpeed(e, owned, playerId, playerTeam) {
  if (e.id === playerId) return LIGHT_LAW.ploughPlayer;
  if (owned) return LIGHT_LAW.plough;
  return !enemyShip(e, playerTeam) && Number(e.mass) >= LIGHT_LAW.ploughMass ? LIGHT_LAW.plough : 0;
}
const heightOf = (e) => { const y = e?.pos?.y; return Number.isFinite(y) ? y : 0; };

/** The old wallShapes, recomputed fresh every call (no cache): the reference the rows must match. */
function refWallShapes(e) {
  const box = e.data?.foundryHallBox || e.data?.levelSolidBox;
  if (!box) return [];
  const manifest = resolveCollisionProxyManifest(e) || e.physicsBody?.collisionProxyManifest || null;
  const rot = Number.isFinite(e.rot) ? e.rot : 0;
  if (manifest?.compactHull?.length) {
    const scale = proxyScaleFor(e, manifest);
    let loX = Infinity, hiX = -Infinity, loZ = Infinity, hiZ = -Infinity;
    for (const p of manifest.compactHull) {
      loX = Math.min(loX, p.x * scale); hiX = Math.max(hiX, p.x * scale);
      loZ = Math.min(loZ, p.z * scale); hiZ = Math.max(hiZ, p.z * scale);
    }
    const hx = (hiX - loX) / 2, hz = (hiZ - loZ) / 2, c = Math.cos(rot), s = Math.sin(rot);
    const mx = (loX + hiX) / 2, mz = (loZ + hiZ) / 2;
    return [{ x: e.pos.x + c * mx - s * mz, z: e.pos.z + s * mx + c * mz, hx, hz, r: Math.hypot(hx, hz), cos: c, sin: s }];
  }
  const shapes = [];
  for (const p of manifest ? borrowProxyWorldPrimitives(e, manifest) : []) {
    if (p.kind === 'circle') shapes.push({ x: p.x, z: p.z, hx: 0, hz: 0, r: p.r, cos: 1, sin: 0 });
    else if (p.kind === 'capsule') {
      const dx = p.bx - p.ax, dz = p.bz - p.az, len = Math.hypot(dx, dz), hx = len / 2 + p.r;
      shapes.push({ x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2, hx, hz: p.r, r: Math.hypot(hx, p.r),
        cos: len ? dx / len : 1, sin: len ? dz / len : 0 });
    } else if (p.kind === 'obb') shapes.push({ x: p.x, z: p.z, hx: p.hx, hz: p.hz, r: Math.hypot(p.hx, p.hz),
      cos: Math.cos(p.rot || 0), sin: Math.sin(p.rot || 0) });
  }
  if (shapes.length) return shapes;
  const hx = Number(box.hx) || 0, hz = Number(box.hz) || 0;
  return hx || hz ? [{ x: e.pos.x, z: e.pos.z, hx, hz, r: Math.hypot(hx, hz), cos: 1, sin: 0 }] : [];
}

/** The old _writeOutside, unchanged: the reference writer. */
function referenceWriteOutside(state, player, signature, out, h, origin, props) {
  const list = []; let unseen = 0;
  const add = (e, kind, fixed, shape = null) => {
    const i = list.length;
    if (i >= CAP) { unseen++; return; }
    const mass = Number(e.mass) > 0 ? e.mass : 1;
    out.O_X[i] = (shape?.x ?? e.pos.x) - origin.x;
    out.O_Z[i] = (shape?.z ?? e.pos.z) - origin.z;
    out.O_Y[i] = heightOf(e);
    out.O_VX[i] = e.vel?.x || 0;
    out.O_VZ[i] = e.vel?.z || 0;
    const body = e.physicsBody && typeof e.physicsBody === 'object' ? e.physicsBody : null;
    const bodyR = body && Number.isFinite(body.radius) && body.radius > 0 ? body.radius : null;
    out.O_R[i] = shape?.r ?? bodyR ?? e.radius ?? 6;
    out.O_BEAM[i] = (e.type === 'asteroid' || !!e.data?.foundryHallBox)
      && physicsBodyMaterial(e) !== 'sensor' && physicsBodyMaterial(e) !== 'massline_sensor' ? 1 : 0;
    out.O_HX[i] = shape?.hx || 0;
    out.O_HZ[i] = shape?.hz || 0;
    out.O_COS[i] = shape?.cos ?? 1;
    out.O_SIN[i] = shape?.sin ?? 0;
    out.O_INVM[i] = fixed ? 0 : 1 / mass;
    out.O_KIND[i] = kind;
    out.O_TEAM[i] = e.team || 0;
    const owned = playerOwnsBody(state, e) && (e === player || !friendlyShip(e, player.team)
      || state.player?.tether?.targetId === e.id || isTumbling(state, e));
    out.O_CREDIT[i] = owned ? 1 : 0;
    const cruising = e === player && !owned;
    out.O_RAM[i] = cruising || (!owned && enemyShip(e, player.team)) ? 0 : 1;
    out.O_PLOUGH[i] = cruising ? LIGHT_LAW.ploughPlayer : ploughSpeed(e, owned, state.playerId, player.team);
    out.O_PLOUGHHULL[i] = cruising ? 0 : LIGHT_LAW.ploughHull;
    const remain = e.type === 'payload' && !shape?.afterFirst ? e.data?.broodRemain : null;
    out.O_SALVAGE[i] = remain ? e.id : 0;
    out.O_GLUE[i] = remain?.glueS > 0 ? remain.glueS : 0;
    list.push(e);
  };
  const near = (e) => e && e !== signature && e.alive !== false && e.collides !== false && e.pos
    && physicsBodyNativeReady(e)
    && Math.abs(e.pos.x - signature.pos.x) < WINDOW && Math.abs(e.pos.z - signature.pos.z) < WINDOW;
  add(signature, 1, false);
  if (signature !== player && player?.pos) add(player, 1, false);
  for (const e of indexedShipLikeScan(state)) {
    if (e !== player && (e?.type === 'ship' || e?.type === 'drone') && near(e)) add(e, 2, false);
  }
  const addFixed = (e) => {
    const shapes = refWallShapes(e);
    if (!shapes.length) { add(e, 4, true); return; }
    shapes.forEach((shape, n) => add(e, 4, true, { ...shape, afterFirst: n > 0 }));
  };
  for (const [bucket, type] of LANES) {
    for (const e of indexedTypeScan(state, bucket)) {
      if (e?.type !== type || !near(e)) continue;
      const fixed = type === 'station' || !isDynamicPhysicsBodyEntity(e);
      if (fixed) addFixed(e); else add(e, 3, false);
    }
  }
  for (const e of props) {
    if (e.data?.craneHeld || !near(e)) continue;
    const fixed = !isDynamicPhysicsBodyEntity(e);
    if (fixed) addFixed(e); else add(e, 3, false);
  }
  h[BL.H_ON] = list.length;
  return { list, unseen };
}

const prim = (z, hx = 0.04, hz = 3.4, angleDeg = 0) => ({ kind: 'obb', id: 'seg', x: 0, z, angleDeg, hx, hz });
const manifest = (id, primitives) => ({ schemaVersion: 1, id, referenceRadius: 'radius', primitives });
function makeRoom() {
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, collides: true, radius: 6, mass: 400,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {}, data: {}, occupantGeneration: 1 };
  const wallA = { id: 2, type: 'station', team: 1, alive: true, collides: true, rot: 0, radius: 100, mass: 9999,
    occupantGeneration: 2, pos: { x: 100, y: 0, z: -100 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'station', radius: 100, collisionProxyManifest: manifest('test:hall', [prim(-3.7), prim(3.7)]) },
    data: { foundryHallBox: { hx: 4, hz: 710 } } };
  const wallB = { id: 3, type: 'station', team: 1, alive: true, collides: true, rot: 0, radius: 60, mass: 800,
    occupantGeneration: 3, pos: { x: -200, y: 0, z: 150 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'station', radius: 60 }, data: { levelSolidBox: { hx: 50, hz: 6 } } };
  const patch = { id: 4, type: 'station', team: 1, alive: true, collides: true, rot: 0, radius: 90, mass: 900,
    occupantGeneration: 4, pos: { x: 300, y: 0, z: 0 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'station', radius: 90, collisionProxyManifest: manifest('test:patch', [prim(0, 0.05, 1)]) },
    data: { foundryHallBox: { hx: 5, hz: 90 } } };
  const rock = { id: 5, type: 'asteroid', team: 2, alive: true, collides: true, rot: 0, radius: 20, mass: 100,
    occupantGeneration: 5, pos: { x: 50, y: 0, z: 80 }, vel: { x: 120, z: -30 },
    physicsBody: { dynamic: false, material: 'rock', radius: 20 }, data: {} };
  const dynWreck = { id: 6, type: 'wreck', team: 1, alive: true, collides: true, rot: 0, radius: 15, mass: 100,
    occupantGeneration: 6, pos: { x: -80, y: 0, z: -60 }, vel: { x: 10, z: 0 },
    physicsBody: { dynamic: true, material: 'debris', radius: 15 }, data: {} };
  const ship = { id: 7, type: 'ship', team: 1, alive: true, collides: true, radius: 12, mass: 300,
    occupantGeneration: 7, pos: { x: 200, y: 3, z: 200 }, vel: { x: -50, z: 0 }, data: {} };
  const payload = { id: 8, type: 'payload', team: 0, alive: true, collides: true, rot: 0, radius: 10, mass: 30,
    occupantGeneration: 8, pos: { x: 150, y: 0, z: -200 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'payload', radius: 10 },
    data: { broodRemain: { kind: 'leech_glue', glueS: 3, splashRadius: 20, whipMult: 1 } } };
  const billet = { id: 9, type: 'prop', team: 0, alive: true, collides: true, rot: 0, radius: 18, mass: 2000,
    occupantGeneration: 9, pos: { x: -100, y: 0, z: 50 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'debris', radius: 18 }, data: { levelSolidBox: { hx: 20, hz: 12 } } };
  const crate = { id: 10, type: 'prop', team: 0, alive: true, collides: true, rot: 0, radius: 14, mass: 500,
    occupantGeneration: 10, pos: { x: -140, y: 0, z: -120 }, vel: { x: 5, z: 0 },
    physicsBody: { dynamic: true, material: 'debris', radius: 14 }, data: {} };
  const pieces = [11, 12].map((id, k) => ({ id, type: 'wreck', team: 1, alive: true, collides: true, rot: 0,
    radius: 12, mass: 250, occupantGeneration: 20 + id, pos: { x: 300 + (k ? 30 : -30), y: 0, z: 0 },
    vel: { x: (k ? 1 : -1) * 40, z: 0 }, physicsBody: { dynamic: true, material: 'debris', radius: 12 },
    data: { shearedSteel: true } }));
  const all = [pilot, wallA, wallB, patch, rock, dynWreck, ship, payload, billet, crate];
  const state = { playerId: 1, tick: 0, simTime: 0, mode: 'flight', run: { kind: 'survival', ruleset: 'swarm', phase: 'active' },
    player: { tether: { active: false, targetId: null } },
    entities: new Map(all.map((e) => [e.id, e])), entityList: [...all],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [ship], asteroids: [rock],
      wrecks: [dynWreck], payloads: [payload], stations: [wallA, wallB, patch] } };
  return { pilot, wallA, wallB, patch, rock, dynWreck, ship, payload, billet, crate, pieces, state, props: [billet, crate] };
}
function makeTable() {
  const names = Object.keys(BL).filter((n) => /^O_(?!COLS)/.test(n));
  const block = new Float32Array(BL.O_COLS * CAP);
  const out = Object.fromEntries(names.map((n) => [n, block.subarray(BL[n] * CAP, (BL[n] + 1) * CAP)]));
  return { world: { out, h: new Uint32Array(BL.H_LEN), caps: { outside: CAP } }, origin: { x: 0, z: 0 } };
}

test('fixed outside rows match the old writer bit for bit over 120 steps of hall changes', () => {
  const r = makeRoom(), { state, pilot } = r;
  const ours = makeTable(), ref = makeTable();
  battle.registry = { get: (name) => (name === 'survivalArena' ? { roomProps: () => r.props } : null) };
  battle._outside = [];
  const cols = Object.keys(BL).filter((n) => /^O_(?!COLS)/.test(n));
  let seen = {};
  for (let step = 0; step < 120; step++) {
    state.tick = step; state.simTime = step / 60;
    pilot.pos.x = step * 3; pilot.pos.z = (step % 40) * 2;
    r.rock.pos.x += 2; r.rock.pos.z -= 1;
    if (step === 30) r.rock.pos.y = 5;
    if (step >= 20 && step < 30) r.wallB.pos.x += 15;
    if (step === 31) r.wallB.data.levelSolidBox.hx = 7;
    if (step === 32) r.wallB.data.levelSolidBox.hz = 30;
    if (step === 35) r.wallA.team = 7;
    if (step === 36) r.wallA.physicsBody.collisionProxyManifest = {
      ...r.wallA.physicsBody.collisionProxyManifest, referenceRadius: 'dockRadius',
    };
    if (step === 37) r.wallA.data.dockRadius = 60;
    if (step === 38) delete r.wallA.data.dockRadius;
    if (step === 40) r.billet.data.craneHeld = true;
    if (step === 46) r.billet.data.craneHeld = false;
    if (step === 50) stampAssistChain(r.rock, { rootActorId: 1, rootVerb: 'ram',
      startedAt: state.simTime - 3.5, startedTick: step - 210, hops: 0 });
    if (step === 55) r.payload.data.broodRemain.glueS = 2;
    if (step === 60) {
      r.patch.hull = 0; r.patch.alive = false;
      for (const p of r.pieces) {
        state.entities.set(p.id, p); state.entityList.push(p); state.entityIndex.wrecks.push(p);
      }
    }
    if (step === 65) r.payload.data.broodRemain.glueS = 0;
    if (step === 70) r.rock.physicsBody = { dynamic: false, material: 'sensor', radius: 33 };
    if (step === 72) r.wallA.physicsBody = { ...r.wallA.physicsBody, material: 'sensor' };
    if (step === 75) r.dynWreck.mass = 5;
    if (step === 85) {
      const w = r.wallA, stations = state.entityIndex.stations;
      stations.splice(stations.indexOf(w), 1); state.entities.delete(w.id);
      state.entityList.splice(state.entityList.indexOf(w), 1);
      Object.assign(w, { id: 900, occupantGeneration: 4242, team: 3, radius: 140, mass: 50, alive: true,
        collides: true, rot: 0.7, pos: { x: -300, y: 9, z: 200 }, vel: { x: 0, z: 4 },
        physicsBody: { dynamic: false, material: 'station', radius: 140,
          collisionProxyManifest: manifest('test:reused', [prim(0, 0.1, 2, 20)]) },
        data: { foundryHallBox: { hx: 14, hz: 80 } } });
      stations.push(w); state.entities.set(w.id, w); state.entityList.push(w);
    }
    if (step === 90) r.wallB.collides = false;
    if (step === 95) r.wallB.collides = true;
    if (step === 100) r.rock.mass = 1;
    for (const t of [ours, ref]) { t.origin.x = pilot.pos.x; t.origin.z = pilot.pos.z; }
    battle._writeOutside(ours, state, pilot, pilot);
    const got = referenceWriteOutside(state, pilot, pilot, ref.world.out, ref.world.h, ref.origin, r.props);
    assert.equal(ours.world.h[BL.H_ON], ref.world.h[BL.H_ON], `step ${step}: row count`);
    assert.equal(battle._outside.length, got.list.length, `step ${step}: list length`);
    assert.equal(battle._unseen, got.unseen, `step ${step}: unseen`);
    for (let i = 0; i < got.list.length; i++) assert.equal(battle._outside[i], got.list[i], `step ${step}: row ${i} entity`);
    for (const col of cols) {
      for (let i = 0; i < CAP; i++) {
        const a = ours.world.out[col][i], b = ref.world.out[col][i];
        assert.ok(Object.is(a, b), `step ${step}: ${col}[${i}] ours=${a} ref=${b}`);
      }
    }
    const at = (e) => battle._outside.indexOf(e);
    if (step === 60) seen.credit60 = ours.world.out.O_CREDIT[at(r.rock)];
    if (step === 84) seen = { ...seen, hx84: ours.world.out.O_HX[at(r.wallA)], x84: ours.world.out.O_X[at(r.wallA)] };
    if (step === 86) seen = { ...seen, hx86: ours.world.out.O_HX[at(r.wallA)], x86: ours.world.out.O_X[at(r.wallA)] };
    if (step === 71) seen = { ...seen, rockR71: ours.world.out.O_R[at(r.rock)], rockBeam71: ours.world.out.O_BEAM[at(r.rock)] };
    if (step === 110) seen = { ...seen, rockPlough110: ours.world.out.O_PLOUGH[at(r.rock)] };
  }
  assert.equal(seen.credit60, 1, 'the stamped rock is the pilot\u2019s ball while its chain lives');
  assert.equal(seen.rockR71, 33, 'a replaced physics body re-derives the disc radius');
  assert.equal(seen.rockBeam71, 0, 'a replaced physics body re-derives the beam flag');
  assert.ok(Math.abs(seen.hx84 - 4) < 0.01, `the hall wall before reuse has half width 4 (got ${seen.hx84})`);
  assert.ok(Math.abs(seen.hx86 - 14) < 0.01, `the reused object\u2019s new wall has half width 14 (got ${seen.hx86})`);
  assert.notEqual(seen.x86, seen.x84, 'the reused object\u2019s rows follow its new pose');
  assert.equal(seen.rockPlough110, 0, 'the lightened rock stops ploughing once its chain has expired');
});

test('only changed shape slots are exported again, local to each outside buffer', () => {
  const { state, pilot, wallB } = makeRoom(), table = makeTable();
  const system = Object.assign(Object.create(battle), { _outside: [], registry: null });
  const out = table.world.out;
  let writes = 0;
  out.O_HX = new Proxy(out.O_HX, { set(column, i, x) { writes++; column[i] = x; return true; } });
  const write = () => system._writeOutside(table, state, pilot, pilot);
  write();
  const slot = system._outside.indexOf(wallB);
  assert.equal(writes, system._outside.length);
  writes = 0;
  table.origin.x += 100;
  write();
  assert.equal(out.O_X[slot], wallB.pos.x - 100);
  assert.equal(writes, 0);
  wallB.data.levelSolidBox.hx = 11;
  write();
  assert.equal(writes, 1);
  assert.equal(out.O_HX[slot], 11);
  table.world.out = makeTable().world.out;
  write();
  assert.equal(table.world.out.O_HX[slot], 11);
  assert.equal(table.world.out.O_COS[0], 1, 'disc defaults are initialized in a fresh buffer');
});
