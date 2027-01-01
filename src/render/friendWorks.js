// What the friend's arms are out doing, read from the game for the drawing: Pin (friendPin.js), Bomb
// (friendCharge.js) and Plow (friendJaws.js).
// It only reads. A record is made when the game says a power answered, follows the thing as it is drawn, and ends on
// the game's own clock. What was already out when the picture came back (a loaded save) is picked up from the state.
// targetReticle.js calls it once a frame. The specks are the friend's own, drawn with its own material in one draw that
// is there only while an arm is out: no shader of its own, no light and no pass.

import * as THREE from 'three';
import { worldNowFor } from './worldFrame.js';
import { powerBody } from './vfx/kit/powerVisualShared.js';
import { createPin, PIN, PIN_GRAINS } from './friendPin.js';
import { ballSpeck, BURST_GRAINS, CHARGE, createBurst, edgeSpeck } from './friendCharge.js';
import { handSpeck, handStep, JAW_GRAINS, JAWS, JAWS_OVER, jawSpeck } from './friendJaws.js';
import { writePlowBowMount } from './vfx/kit/powerPlow.js';
import { frameViewOf } from './frameView.js';
import { plowTuning } from '../systems/plowPlan.js';
import { FIELD_DEFS } from '../data/fields.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { IMPULSE_CHARGES } from '../data/impulseCharges.js';

const LEAD = 30, LEAD_S = 0.34; // specks down the tail to your ship, and how long they take
const PINS = 4;
const CHARGES = 8, BURSTS = 2; // as many as may be out at once, and two going off
const PIN_ARM = 2, BOMB_ARM = 3, PLOW_ARM = 4;
/** What the game says about a power the friend's arms are out on. */
export const WORKS_EVENTS = ['massSeed:stakeCast', 'massSeed:deployed', 'massSeed:staked', 'massSeed:stakeReleased', 'massSeed:locking',
  'massSeed:collapsing', 'massSeed:collapsed', 'massSeed:cleared', 'massSeed:destroyed', 'charge:detonated', 'fields:plowLaunched'];
/** The most specks it can ask for in one frame. */
export const WORKS_GRAINS = PINS * PIN_GRAINS + CHARGES * CHARGE.ball + CHARGE.edges * CHARGE.edge + BURSTS * BURST_GRAINS + JAW_GRAINS + LEAD;

const FLOATS = 16, FLASH_S = 0.1;
const BLUE = [0.033, 0.352, 1], CYAN = [0.084, 0.823, 1], VIOLET = [0.352, 0.133, 1]; // the friend's own, linear
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const num = (v, or = 0) => (Number.isFinite(v) ? v : or);

export function createFriendWorks(material = null, blue = false) {
  const pins = Array.from({ length: PINS }, createPin);
  const body = { pos: {} }, tl = { x: 0, z: 0 };
  const env = { ship: null, winch: null, wpp: 0.3, scale: 1, still: false };
  const speck = { x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0, w: 1, a: 0, heat: 0, violet: 0, cyan: 0, white: 0 };

  const charges = Array.from({ length: CHARGES }, () => ({ on: false, id: null, gen: null, seen: false, born: 0, age: 0, gone: -1, boom: -1,
    x: 0, y: 0, z: 0, gx: 0, gz: 0, r: 8, held: false, armed: false, aft: false, vx: 0, vz: 0, reach: 130 }));
  const bursts = Array.from({ length: blue ? CHARGES : BURSTS }, createBurst);
  // Every hull the charges out now would reach: nearest to one of them first come, and never more than are drawn.
  const edges = Array.from({ length: blue ? 64 : CHARGE.edges }, () => ({ id: null, gen: null, gx: 0, gz: 0, x: 0, y: 0, z: 0, r: 8, rot: 0, share: 0, by: null, flash: -1 }));
  let edgeN = 0, myId = null;
  const light = [], near = { x: 0, y: 0, z: 0 }, nearby = { limit: edges.length };
  const jaws = { on: false, field: null, born: 0, age: 0, shutAt: -1, foldAt: -1, shut: -1, fold: -1, x: 0, y: 0, z: 0, side: 6, ax: 0, az: 0, dx: 1, dz: 0,
    reach: 260, half: 0.56, load: 0, run: 0, speed: 340, bowX: 0, bowZ: 0, apX: 0, apZ: 0 };
  const hands = Array.from({ length: JAWS.hands }, (_, i) => ({ on: false, id: null, gen: null, seen: false, seed: i + 1, side: 1, born: 0, lostAt: -1, thrownAt: -1, age: 0, lost: -1, thrown: -1,
    x: 0, y: 0, z: 0, gx: 0, gz: 0, r: 8, dx: 1, dz: 0, press: 0, slip: 0, wx: 0, wy: 0, wz: 0 }));
  const pilot = { pos: {} }, mount = { bow: 0, side: 0, y: 0 };
  let leadBorn = -9, time = 0;

  /** The arm goes down the friend's own tail into your ship: a light that runs from your hand to the hull. */
  function leadSpeck(k, t, hand) {
    const o = speck, w = env.winch, u = (k + 0.5) / LEAD, dx = w.x - hand.x, dy = w.y - hand.y, dz = w.z - hand.z, l = Math.hypot(dx, dz) || 1;
    const sag = l * 0.11 * (dx < 0 ? -1 : 1), q = Math.cos(u * Math.PI) * Math.PI, cross = sag * Math.sin(u * Math.PI) + Math.sin(u * 16 - t * 30 + (k & 1) * Math.PI) * 2.6 * env.wpp;
    o.x = hand.x + dx * u - dz / l * cross; o.y = hand.y + dy * u; o.z = hand.z + dz * u + dx / l * cross;
    o.hx = dx - dz / l * sag * q; o.hy = dy; o.hz = dz + dx / l * sag * q;
    const half = Math.min(l / LEAD * 0.36, 7 * env.wpp) / (Math.hypot(o.hx, o.hy, o.hz) || 1), run = t / 0.1 - u, lit = run < 0 ? Math.exp(run * 9) : Math.exp(-run * 2.2);
    o.hx *= half; o.hy *= half; o.hz *= half; o.w = -(1.1 + 1.9 * lit) * env.scale; o.heat = 0.85 * lit; o.violet = 0.45; o.cyan = 1; o.white = 0;
    // Close to the hull there is no room for it, and it is not drawn over the ship.
    o.a = lit * Math.min(1, (LEAD_S - t) * 10) * clamp01((l / env.wpp - 70) / 50);
    return o;
  }

  // ---- the draw ------------------------------------------------------------------------------------------------
  const data = new Float32Array(WORKS_GRAINS * FLOATS), lens = { x: 0, y: 0, z: 0, on: false };
  let used = 0, F = null, mesh = null, buffer = null;
  const range = { start: 0, count: 0 };
  if (material) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    buffer = new THREE.InstancedInterleavedBuffer(data, FLOATS).setUsage(THREE.DynamicDrawUsage);
    for (const [i, name] of ['aAt', 'aGlass', 'aTint', 'aRun'].entries()) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
    mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'sf-friend-arms';
    mesh.userData.presentationRole = 'target-instrument';
    mesh.userData.spacefaceOpeningImmediateFirstUse = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
  }
  /** One speck, as the friend's body is made of them (livingPointer.js): in the room, so hulls hide it and shots cross over it. */
  function ink(o) {
    let a = o.a * F.fade, heat = o.heat;
    if (!(a > 0.004) || used >= WORKS_GRAINS) return;
    if (lens.on) {
      // One that comes at the lens thins out before it is in the pilot's eye.
      const n = clamp01(((o.x - lens.x) * F.into.x + (o.y - lens.y) * F.into.y + (o.z - lens.z) * F.into.z - 24) / 46);
      a *= n * n * (3 - 2 * n);
      if (!(a > 0.004)) return;
    }
    let white = 0;
    if (o.white) { if (F.calm) { heat = 0.2; a *= 0.6; } else white = 0.85; }
    let d = used++ * FLOATS;
    data[d++] = o.x; data[d++] = o.y; data[d++] = o.z; data[d++] = 0;
    data[d++] = 0; data[d++] = 0; data[d++] = 2; data[d++] = 4 + Math.min(0.98, F.calm ? heat * 0.6 : heat);
    for (let k = 0; k < 3; k++) { let v = BLUE[k] + (CYAN[k] - BLUE[k]) * o.cyan; v += (VIOLET[k] - v) * o.violet; data[d++] = v + (1 - v) * white; }
    data[d++] = a; data[d++] = o.hx; data[d++] = o.hy; data[d++] = o.hz; data[d] = o.w;
  }

  const sameLife = (gen, row) => gen == null || row.generation == null || gen === row.generation;
  function pinOf(post, id) { for (const p of pins) if (p.on && p.post === post && p.id === id && p.cut < 0) return p; return null; }
  function freePin() {
    let old = pins[0];
    for (const p of pins) { if (!p.on) return p; if (p.born < old.born) old = p; }
    return old;
  }
  function begin(post, id, gen, now, from, to, flight, end) {
    const p = freePin();
    Object.assign(p, { on: true, post, id, gen: gen ?? null, born: now, age: 0, flight: Math.max(1 / 60, flight), end, land: -1, cut: -1, fight: 0, r: post ? PIN.postR : 8 });
    p.fromX = from.x; p.fromZ = from.z; p.from.y = num(from.y);
    p.gx = p.fixX = to.x; p.gz = p.fixZ = to.z; p.at.y = p.fix.y = num(to.y);
    return p;
  }
  function land(p, pos) {
    if (p.land < 0) p.land = Math.min(p.flight, Math.max(0, p.age));
    if (pos) { p.fixX = pos.x; p.fixZ = pos.z; p.fix.y = num(pos.y); }
  }
  const cut = (p) => { if (p && p.cut < 0) p.cut = Math.max(0, p.age); };

  /** One of the game's own receipts about a Pin. */
  function note(name, e, state) {
    if (!e || !state) return;
    const now = worldNowFor(state), me = state.playerId;
    if (name === 'massSeed:stakeCast') {
      if (e.ownerId != null && e.ownerId !== me || !e.from || !e.to) return;
      cut(pinOf(false, e.targetId));
      leadBorn = now;
      begin(false, e.targetId, e.targetGeneration, now, e.from, e.to, num(e.startAt, now + 0.1) - now, num(e.endAt, now + 4) - now);
    } else if (name === 'massSeed:deployed') {
      if (e.ownerId != null && e.ownerId !== me || !e.spawnPos || !e.lockPos) return;
      leadBorn = now;
      begin(true, e.seedId, null, now, e.spawnPos, e.lockPos, num(e.lockAt, now + 0.1) - now, num(e.expireAt, now + 30) - now);
    } else if (name === 'massSeed:staked') {
      const p = pinOf(false, e.targetId);
      if (!p || !e.pos) return;
      if (blue) p.age = now - p.born;
      land(p, e.pos);
      if (Number.isFinite(e.endAt)) p.end = e.endAt - p.born;
    } else if (name === 'massSeed:stakeReleased') cut(pinOf(false, e.targetId));
    else if (name === 'massSeed:locking') { const p = pinOf(true, e.seedId); if (p) land(p, e.pos); }
    else if (name === 'charge:detonated') goOff(e, now);
    else if (name === 'fields:plowLaunched') throwLoad(e, now);
    else cut(pinOf(true, e.seedId)); // collapsing, collapsed, cleared, destroyed
  }

  // ---- Bomb ----------------------------------------------------------------------------------------------------
  /** One of the friend's own went off. Whoever the blast really moved gets a hand of it. */
  function goOff(e, now) {
    let c = null;
    if (e.id != null && e.pos) for (const one of charges) if (one.on && one.id === e.id && one.boom < 0) c = one;
    if (!c) return;
    c.boom = now; c.gx = e.pos.x; c.gz = e.pos.z; if (Number.isFinite(e.pos.y)) c.y = e.pos.y;
    let b = bursts[0];
    for (const one of bursts) { if (!one.on) { b = one; break; } if (one.born < b.born) b = one; }
    Object.assign(b, { on: true, id: e.id, born: now, age: 0, gx: c.gx, gz: c.gz, y: c.y, reach: num(e.radius, c.reach), seed: (Number(e.id) || 7) % 97 + 1,
      vx: num(e.hostVelocity?.x), vz: num(e.hostVelocity?.z) });
    const hits = [], moved = new Set(e.hits || []);
    for (let i = 0; i < edgeN; i++) {
      const row = edges[i];
      if (!moved.has(row.id)) continue;
      row.flash = now; row.by = c; moved.delete(row.id);
      hits.push({ bearing: Math.atan2(row.gz - c.gz, row.gx - c.gx), far: Math.max(3, Math.hypot(row.gx - c.gx, row.gz - c.gz) - row.r * 0.9) });
    }
    if (!blue) b.aim(hits);
  }

  function readCharges(state, toLocal, now) {
    const list = entityIndexLane(state, 'charges') || state.entityList;
    for (const c of charges) c.seen = false;
    if (Array.isArray(list)) for (const e of list) {
      if (e?.type !== 'charge' || e.alive === false || !e.pos || (e.data?.ownerId ?? e.ownerId) !== state.playerId) continue;
      const d = e.data || {}, gen = e.occupantGeneration ?? e.generation ?? null;
      let c = null, empty = null;
      for (const one of charges) { if (one.on && one.id === e.id && one.gen === gen) c = one; else if (!one.on) empty = one; }
      if (!c) {
        c = empty;
        if (!c) continue;
        Object.assign(c, { on: true, id: e.id, gen, gone: -1, boom: -1, r: 4, held: false, born: Math.min(now, num(d.spawnedAt, now)) });
        if (now - c.born < 0.25) leadBorn = now;
      }
      if (c.boom >= 0) { c.seen = true; continue; }
      c.seen = true; c.gone = -1; c.armed = d.armed === true; c.aft = d.aftDrop === true;
      c.reach = (IMPULSE_CHARGES[d.chargeId] || IMPULSE_CHARGES.charge_standard).radius * (Number(d.radiusScale) > 0 ? Number(d.radiusScale) : 1);
      const host = d.hostId != null && d.localOffset ? powerBody(state, d.hostId, body) : null;
      if (host) {
        const q = num(host.rot), cs = Math.cos(q), sn = Math.sin(q), o = d.localOffset;
        c.gx = host.pos.x + cs * o.x - sn * o.z; c.gz = host.pos.z + sn * o.x + cs * o.z; c.y = num(host.pos.y) + num(o.y);
        if (!c.held) c.stuck = now - c.born;
        c.held = true; c.r = Math.min(14, num(host.radius, 8));
      } else {
        const row = powerBody(state, e.id, body);
        if (row) { c.gx = row.pos.x; c.gz = row.pos.z; c.y = num(row.pos.y); c.vx = num(row.vel?.x); c.vz = num(row.vel?.z); }
        c.held = false; c.r = 4;
      }
    }
    for (const c of charges) {
      if (!c.on) continue;
      if (!c.seen && c.gone < 0) c.gone = now;
      if (c.boom >= 0 ? now - c.boom > CHARGE.windS + 0.1 && !c.seen : c.gone >= 0 && now - c.gone > 0.2) { c.on = false; c.id = null; continue; }
      c.age = Math.max(0, now - c.born);
      toLocal(c.gx, c.gz, tl); c.x = tl.x; c.z = tl.z;
    }
    readEdges(state, now);
    for (let i = 0; i < edgeN; i++) { toLocal(edges[i].gx, edges[i].gz, tl); edges[i].x = tl.x; edges[i].z = tl.z; }
    for (const b of bursts) {
      if (!b.on) continue;
      b.age = now - b.born;
      if (b.age < -0.1 || b.age > CHARGE.total) { b.on = false; continue; }
      toLocal(b.gx, b.gz, tl); b.x = tl.x; b.z = tl.z;
    }
  }

  /** The blast's own rule (powerVerbs.js chargeLoad): from the charge to the middle of the body, height and all, and to your
   *  own hull's skin for one dropped astern. */
  function reachOf(x, y, z, skin) {
    let best = 0; edgeBy = null;
    for (const c of charges) {
      if (!c.on || !c.armed || c.boom >= 0 || c.gone >= 0) continue; // the press does nothing to one still in flight
      const share = 1 - Math.max(0, Math.hypot(x - c.gx, y - c.y, z - c.gz) - (c.aft ? skin : 0)) / c.reach;
      if (share > best) { best = share; edgeBy = c; }
    }
    return best;
  }
  let edgeBy = null;
  function addEdge(row) {
    if (edgeN >= edges.length) return;
    const y = num(row.pos.y), share = reachOf(row.pos.x, y, row.pos.z, row.id === myId ? num(row.radius) : 0);
    if (!(share > 0)) return;
    const e = edges[edgeN++];
    e.id = row.id; e.gen = row.generation ?? null; e.gx = row.pos.x; e.gz = row.pos.z; e.y = y; e.r = num(row.radius, 8); e.rot = num(row.rot); e.share = share; e.by = edgeBy; e.flash = -1;
  }
  function readEdges(state, now) {
    // Those just hit keep their light a moment longer. Everyone else is asked again each frame, where they are now.
    let n = 0;
    for (let i = 0; i < edgeN; i++) {
      const e = edges[i];
      if (e.flash < 0 || now - e.flash > FLASH_S || now < e.flash) continue;
      const row = powerBody(state, e.id, body);
      if (row && sameLife(e.gen, row)) { e.gx = row.pos.x; e.gz = row.pos.z; }
      edges[i] = edges[n]; edges[n++] = e;
    }
    edgeN = n; myId = state.playerId;
    let out = null;
    for (const c of charges) if (c.on && c.armed && c.boom < 0 && c.gone < 0) out = c;
    if (!out) return;
    const ships = entityIndexLane(state, 'ships') || state.entityList;
    if (Array.isArray(ships)) for (const e of ships) {
      if (e?.type !== 'ship' || e.alive === false || !e.pos) continue;
      const row = powerBody(state, e.id, body);
      if (row) addEdge(row);
    }
    if (state.render?.rowsNear) for (const c of charges) {
      if (!c.on || c.boom >= 0 || c.gone >= 0) continue;
      near.x = c.gx; near.y = c.y; near.z = c.gz; light.length = 0;
      state.render.rowsNear(near, c.reach, light, nearby);
      for (const row of light) {
        let known = false;
        for (let i = 0; i < edgeN && !known; i++) known = edges[i].id === row.id;
        if (!known && row.type === 'ship') addEdge(row);
      }
    }
  }

  // ---- Plow ----------------------------------------------------------------------------------------------------
  function throwLoad(e, now) {
    if (!jaws.on || !e.ids?.length) return;
    jaws.shutAt = now; jaws.foldAt = -1;
    if (e.dir) jaws.speed = Math.max(0, num(e.speed, 340) + num(e.shipVel?.x) * e.dir.x + num(e.shipVel?.z) * e.dir.z);
    for (const h of hands) if (h.on && e.ids.includes(h.id)) { h.thrownAt = now; h.lostAt = -1; }
  }
  function readPlow(state, toLocal, now) {
    let cone = null;
    for (const f of state.fields?.active || []) if (f?.kind === 'cone' && f.ownerId != null && f.ownerId === state.playerId && f.radius > 0 && f.halfAngleRad > 0 && f.dir && f.center) { cone = f; break; }
    const j = jaws;
    if (cone && (!j.on || j.shutAt >= 0 && j.field !== cone.id || j.foldAt >= 0)) {
      Object.assign(j, { on: true, born: now, shutAt: -1, foldAt: -1, load: 0 }); leadBorn = now;
      for (const h of hands) if (h.thrownAt < 0) h.on = false;
    }
    if (!j.on) return;
    if (cone) j.field = cone.id;
    else if (j.foldAt < 0 && j.shutAt < 0) j.foldAt = now;
    const me = cone && j.shutAt < 0 ? powerBody(state, state.playerId, pilot) : null;
    for (const h of hands) h.seen = false;
    if (me) {
      // The drawn hull's own heading and bow, as the scoop has always been posed (powerPlow.js).
      const drawn = frameViewOf(state) || state.render?.combatActors?.active, turned = drawn && Number.isFinite(me.rot);
      j.dx = turned ? Math.cos(me.rot) : cone.dir.x; j.dz = turned ? Math.sin(me.rot) : cone.dir.z;
      writePlowBowMount(mount, me, state.render?.meshes?.get(me.id));
      j.bowX = me.pos.x + j.dx * mount.bow; j.bowZ = me.pos.z + j.dz * mount.bow; j.y = mount.y; j.side = mount.side;
      j.apX = drawn ? me.pos.x + j.dx * FIELD_DEFS.cone.originGap : cone.center.x; j.apZ = drawn ? me.pos.z + j.dz * FIELD_DEFS.cone.originGap : cone.center.z;
      j.reach = cone.radius; j.half = cone.halfAngleRad;
      let span = 0;
      for (const rec of state.fields?.plow?.held || []) {
        const row = powerBody(state, rec.id, body);
        if (!row || rec.generation != null && rec.generation !== row.generation) continue;
        let h = null, empty = null;
        for (const one of hands) { if (one.on && one.thrownAt < 0 && one.id === rec.id && one.gen === (rec.generation ?? null)) h = one; else if (!one.on && !empty) empty = one; }
        if (!h) { h = empty; if (!h) continue; h.on = true; h.id = rec.id; h.gen = rec.generation ?? null; h.born = now; h.press = h.slip = 0; }
        h.seen = true; h.lostAt = h.thrownAt = -1; h.r = Math.max(2, num(row.radius, 8)); h.gx = row.pos.x; h.gz = row.pos.z; h.y = num(row.pos.y); h.dx = j.dx; h.dz = j.dz;
        const px = h.gx - me.pos.x, pz = h.gz - me.pos.z, side = pz * j.dx - px * j.dz;
        h.press = Math.min(1, 0.3 + Math.max(0, num(rec.f) - (px * j.dx + pz * j.dz)) / h.r); h.slip = Math.max(-1, Math.min(1, (side - num(rec.l)) / h.r));
        h.side = side < 0 ? -1 : 1; span += 2 * h.r;
      }
      if (blue) j.full = Math.min(1, (state.fields?.plow?.held?.length || 0) / Math.ceil(plowTuning(state).capacity));
      j.load = Math.min(1, span / Math.max(1, 2 * j.reach * Math.sin(j.half)));
    }
    j.age = Math.max(0, now - j.born); j.shut = j.shutAt < 0 ? -1 : now - j.shutAt; j.fold = j.foldAt < 0 ? -1 : now - j.foldAt;
    j.run = j.shut > JAWS.snapS ? j.speed * (j.shut - JAWS.snapS) : 0;
    toLocal(j.bowX, j.bowZ, tl); j.x = tl.x; j.z = tl.z; toLocal(j.apX, j.apZ, tl); j.ax = tl.x; j.az = tl.z;
    for (const h of hands) {
      if (!h.on) continue;
      if (h.thrownAt < 0 && !h.seen && h.lostAt < 0 && j.shutAt < 0) h.lostAt = now;
      if (h.thrownAt < 0 && j.shutAt >= 0 && h.lostAt < 0) h.lostAt = now;
      if (h.lostAt >= 0 && now - h.lostAt > JAWS.loseS || h.thrownAt >= 0 && now - h.thrownAt > JAWS_OVER) { h.on = false; continue; }
      if (h.thrownAt >= 0 && now - h.thrownAt < JAWS.runS) {
        const row = powerBody(state, h.id, body);
        if (row && sameLife(h.gen, row)) { h.gx = row.pos.x; h.gz = row.pos.z; h.y = num(row.pos.y); }
      }
      h.age = Math.max(0, now - h.born); h.lost = h.lostAt < 0 ? -1 : now - h.lostAt; h.thrown = h.thrownAt < 0 ? -1 : now - h.thrownAt;
      toLocal(h.gx, h.gz, tl); h.x = tl.x; h.z = tl.z;
      // The wrist hangs from the near jaw, a little over half way out.
      const long = Math.min(JAWS.longWu, j.reach), out = long * 0.34 * h.side, ahead = long * 0.55;
      h.wx = j.x + j.dx * ahead - j.dz * out; h.wz = j.z + j.dz * ahead + j.dx * out; h.wy = j.y * 0.7 + 1;
    }
    if (j.fold > JAWS.foldS && !cone || j.shut > JAWS_OVER) { j.on = false; j.field = null; }
  }
  function drawPlow(step, draw) {
    if (!jaws.on) return;
    for (let side = -1; side <= 1; side += 2) for (let k = 0; k < JAWS.jaw; k++) draw(jawSpeck(speck, jaws, side, k, env));
    let n = 0;
    for (const h of hands) if (h.on) n++;
    const jump = Math.max(step, handStep(n));
    for (const h of hands) if (h.on) for (let k = jump > 2 ? 2 : 0; k < JAWS.hand; k += jump) draw(handSpeck(speck, h, k, env));
  }

  function drawBombs(now, step, draw) {
    for (const c of charges) {
      if (!c.on) continue;
      const tight = c.boom >= 0 ? (now - c.boom) / CHARGE.windS : 0;
      if (tight >= 1 || tight < 0) continue;
      const left = c.gone >= 0 && c.boom < 0 ? 1 - (now - c.gone) / 0.2 : 1;
      for (let k = 0; k < CHARGE.ball; k += step) { ballSpeck(speck, c, k, env, env.still ? 0 : Math.max(tight, 0)); speck.a *= left; draw(speck); }
    }
    for (let i = 0; i < edgeN; i++) {
      const e = edges[i], flash = e.flash >= 0 ? 1 - (now - e.flash) / FLASH_S : 0;
      if (e.by) for (let k = 0; k < CHARGE.edge; k += step) draw(edgeSpeck(speck, e.by, e.x, e.y, e.z, e.r, e.rot, e.share, k, env, env.still ? 0 : flash));
    }
    for (const b of bursts) if (b.on && !env.still) for (let k = 0; k < BURST_GRAINS; k += step) draw(b.speck(speck, k, env));
  }

  /** Already out when the picture came up: a save, or a receipt that never came. */
  function adopt(state, now) {
    const list = state.massSeedStakes?.list;
    if (Array.isArray(list)) for (const st of list) {
      if (!st?.started || !st.pos || !(st.endAt > now) || st.ownerId !== state.playerId || pinOf(false, st.targetId)) continue;
      const p = begin(false, st.targetId, st.targetGeneration, num(st.castAt, now), st.pos, st.pos, 1 / 60, 0);
      p.end = st.endAt - p.born; p.land = Math.max(0, num(st.startAt, p.born) - p.born);
    }
    const seed = state.massSeed;
    if (seed?.seedId != null && seed.lockPos && seed.ownerId === state.playerId && (seed.phase === 'active' || seed.phase === 'warning') && seed.expireAt > now && !pinOf(true, seed.seedId)) {
      const p = begin(true, seed.seedId, null, num(seed.deployedAt, now), seed.spawnPos || seed.lockPos, seed.lockPos, num(seed.travelTimeS, 0.1), 0);
      p.end = seed.expireAt - p.born; p.land = p.flight;
    }
  }

  function readPins(state, toLocal, now) {
    adopt(state, now);
    for (const p of pins) {
      if (!p.on) continue;
      p.age = now - p.born;
      if (p.age < -0.1 || p.age > (p.cut >= 0 ? Math.min(p.cut, p.end) : p.end) + PIN.homeS + 0.2) { p.on = false; continue; }
      if (p.post) { if (p.land < 0 && p.age >= p.flight) land(p, null); }
      else {
        const row = powerBody(state, p.id, body);
        if (row && sameLife(p.gen, row)) {
          p.gx = row.pos.x; p.gz = row.pos.z; p.at.y = num(row.pos.y); p.r = Math.max(4, num(row.radius, 8));
          // Its engines surge against the hold (powerPinBomb.js pinEngineDrive): the legs take the strain in time with them.
          p.fight = row.source.type === 'ship' ? 0.3 + 0.3 * Math.sin(now * 13.8 + num(Number(p.id))) : 0;
        } else if (p.cut < 0) cut(p); // nothing left to hold
        // It never bit: whatever it was thrown at had gone, or shrugged it off.
        if (p.land < 0 && p.cut < 0 && p.age > p.flight + 0.25) cut(p);
      }
      toLocal(p.fromX, p.fromZ, tl); p.from.x = tl.x; p.from.z = tl.z;
      toLocal(p.gx, p.gz, tl); p.at.x = tl.x; p.at.z = tl.z;
      toLocal(p.fixX, p.fixZ, tl); p.fix.x = tl.x; p.fix.z = tl.z;
    }
  }

  function all(frame, put) {
    env.ship = frame.ship; env.still = !!frame.reduced;
    env.winch = frame.winch; env.scale = Math.max(0.9, Math.min(1.7, (frame.height || 720) / 720) * (1 - 0.15 * (frame.pilotView || 0)));
    const step = frame.sparse ? 2 : 1, since = time - leadBorn;
    if (!env.still && frame.core.on && !frame.asleep && since >= 0 && since < LEAD_S) for (let k = 0; k < LEAD; k++) put(leadSpeck(k, since, frame.body));
    for (const p of pins) {
      if (!p.on) continue;
      for (let i = 0; i < PIN.legs; i++) {
        if (!p.leg(i, env)) continue;
        for (let k = 0; k < PIN.grains; k += k < 6 ? 1 : step) put(p.speck(speck, k));
      }
    }
    drawBombs(time, step, put); drawPlow(step, put);
  }

  return {
    pins, note,
    charges, bursts, edges, jaws, hands, get edgeN() { return edgeN; },
    mesh,
    /** `wpp`: how much of the world a pixel is at your ship. */
    read(state, toLocal, camera = null, wpp = 0) {
      if (!state || !toLocal) return;
      const m = camera?.matrixWorld?.elements;
      lens.on = !!m; if (m) { lens.x = m[12]; lens.y = m[13]; lens.z = m[14]; }
      if (wpp > 0) env.wpp = wpp;
      time = worldNowFor(state);
      readPins(state, toLocal, time); readCharges(state, toLocal, time); readPlow(state, toLocal, time);
    },
    /** All three of these arms go by way of your ship, and the Bomb's is not back until the charge is. `a` is the frame's own. */
    arms(a) {
      a.atShip[PIN_ARM] = a.atShip[BOMB_ARM] = a.atShip[PLOW_ARM] = 1;
      if (jaws.on) { a.away[PLOW_ARM] = 1; a.left[PLOW_ARM] = Math.max(a.left[PLOW_ARM], jaws.shut < 0 ? 1 : JAWS_OVER - jaws.shut + 0.2); }
      for (const c of charges) if (c.on && c.boom < 0 && c.gone < 0) { a.away[BOMB_ARM] = 1; a.left[BOMB_ARM] = Math.max(a.left[BOMB_ARM], 1); }
      for (const b of bursts) if (b.on) { a.away[BOMB_ARM] = 1; a.left[BOMB_ARM] = Math.max(a.left[BOMB_ARM], CHARGE.total - b.age + 0.2); }
    },
    /** `frame` is the friend's own. With no `put` the specks go to the screen. */
    draw(frame, put = null) {
      F = frame; used = 0;
      if (frame.ship.on && (put || frame.fade > 0.004)) all(frame, put || ink);
      if (!mesh) return used;
      mesh.geometry.instanceCount = used; mesh.visible = used > 0;
      if (used) { range.count = used * FLOATS; buffer.updateRanges[0] = range; buffer.needsUpdate = true; }
      return used;
    },
    dispose() { mesh?.geometry.dispose(); },
    clear() {
      for (const p of pins) { p.on = false; p.id = null; }
      for (const c of charges) { c.on = false; c.id = null; }
      for (const b of bursts) b.on = false;
      edgeN = 0; leadBorn = -9; if (mesh) mesh.visible = false; jaws.on = false; jaws.field = null;
      for (const h of hands) h.on = false;
    },
  };
}
