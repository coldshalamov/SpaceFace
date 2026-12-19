// FLOOR-GRAVITY-1 — the Foundry's floor law, measured against the owner's no-jank bar.
//
// Real SG-02 owner, real Rapier, the law's own numbers (src/data/arenaFloorLaw.js). Each test is
// one item of the packet's bar; the measured numbers print as diagnostics for the receipt.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { articulatedColliderRadius } from '../src/core/articulatedColliderBounds.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';

const DT = 1 / 60;
const LAW = Object.freeze({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 });
const FLOOR = LAW.floorTopY;

function rock(id, r, x, z, extra = {}) {
  const mass = Math.max(1, Math.round(0.25 * r * r * r));
  return {
    id, type: 'asteroid', alive: true, radius: r, mass,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    physicsBody: { schemaVersion: 1, radius: r, mass, inertiaY: 0.4 * mass * r * r, dynamic: true, ccd: true, revision: 0 },
    data: {}, ...extra,
  };
}

function ship(id, x, z, extra = {}) {
  const radius = 14;
  const mass = 24;
  return {
    id, type: 'ship', alive: true, radius, mass, combatSpeed: 200, maxSpeed: 400,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: 48, dynamic: true, ccd: true, revision: 0 },
    data: { defId: 'ship_kestrel' }, ...extra,
  };
}

function wall(id, x, z, hx, hz) {
  const radius = Math.hypot(hx, hz);
  return {
    id, type: 'station', alive: true, radius, mass: 1e6, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    physicsBody: {
      schemaVersion: 1, radius, mass: 1e6, inertiaY: 1e6, dynamic: false, ccd: false, revision: 0,
      collisionProxyManifest: {
        schemaVersion: 1, id: `test:wall:${hx}:${hz}`, referenceRadius: 'radius',
        flags: { collides: true, renderable: false, targetable: false, radarVisible: false },
        primitives: [{ kind: 'obb', id: 'body', x: 0, z: 0, angleDeg: 0, hx: hx / radius, hz: hz / radius }],
      },
    },
    data: {},
  };
}

async function world(entities, law = LAW) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  owner.setFloorLaw(law);
  owner.syncFromEntities(entities);
  return owner;
}

function run(owner, entities, seconds, each = null) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    owner.syncFromEntities(entities);
    owner.step(DT);
    if (each) each(i, (i + 1) * DT);
  }
}

const halfHeight = (r) => 0.8 * r;

test('law off: no floor, no gravity, every body stays in the plane', async () => {
  const r = rock(1, 10, 0, 0);
  const owner = await world([r], null);
  try {
    assert.equal(owner.world.gravity.y, 0);
    run(owner, [r], 1);
    assert.equal(owner.records.get(1).floorBody, false);
    assert.equal(r.pos.y ?? 0, 0);
  } finally { owner.dispose(); }
});

test('a floor transition updates the sweep bound when the existing ship gains or loses a keel', async () => {
  const hull = ship(11, 0, 0);
  const owner = await world([hull], null);
  try {
    const rec = owner.records.get(hull.id);
    const bare = articulatedColliderRadius(rec);
    owner.setFloorLaw(LAW);
    assert.equal(owner.records.get(hull.id), rec, 'the craft keeps its physical identity');
    assert.equal(rec.keel, true);
    const keel = rec.colliders.at(-1);
    const { x, y, z } = keel.shape.halfExtents;
    const offset = keel.translationWrtParent();
    const reach = Math.hypot(x, y, z) + Math.hypot(offset.x, offset.y, offset.z);
    assert.ok(reach > bare, 'this keel extends past the former sweep bound');
    assert.ok(articulatedColliderRadius(rec) >= reach, 'the sweep covers the complete keel');
    owner.setFloorLaw(null);
    assert.equal(rec.keel, false);
    assert.equal(articulatedColliderRadius(rec), bare, 'the old keel stops widening free-flight sweeps');
  } finally { owner.dispose(); }
});

test('bodies at rest are AT REST: land, no jitter, no sinking, asleep within ~2 s of settling', async (t) => {
  const radii = [6, 12, 20, 26];
  // Dropped from just above the ships' plane (a body knocked loose); placed bodies start on the floor.
  const rocks = radii.map((r, i) => { const e = rock(10 + i, r, i * 120, 0); e.pos.y = 0.5; return e; });
  const owner = await world(rocks);
  try {
    const land = new Map(); const sleep = new Map(); const ys = new Map();
    run(owner, rocks, 6, (i, t) => {
      for (const e of rocks) {
        const v = Math.hypot(e.vel.x, e.vel.y ?? 0, e.vel.z);
        if (!land.has(e.id) && (e.pos.y ?? 0) < -1 && Math.abs(e.vel.y ?? 0) < 1) land.set(e.id, t);
        if (!sleep.has(e.id) && e.physicsSleeping === true) sleep.set(e.id, t);
        if (t > 5) (ys.get(e.id) || ys.set(e.id, []).get(e.id)).push(e.pos.y);
        if (t > 5) assert.ok(v < 0.05, `rock ${e.id} still moving at ${v} WU/s at t=${t.toFixed(2)}`);
      }
    });
    const rows = [];
    for (const e of rocks) {
      const y = ys.get(e.id);
      const jitter = Math.max(...y) - Math.min(...y);
      const bottom = e.pos.y - halfHeight(e.radius);
      const settleToSleep = sleep.get(e.id) - land.get(e.id);
      rows.push({ r: e.radius, landed: +land.get(e.id).toFixed(2), asleep: +sleep.get(e.id).toFixed(2), settleToSleep: +settleToSleep.toFixed(2), jitter, sinkWU: +(FLOOR - bottom).toFixed(3) });
      assert.ok(land.has(e.id), `rock r=${e.radius} never landed`);
      assert.ok(sleep.has(e.id), `rock r=${e.radius} never slept`);
      assert.ok(settleToSleep <= 2.6, `rock r=${e.radius} slept ${settleToSleep.toFixed(2)} s after landing`);
      assert.ok(jitter < 1e-3, `rock r=${e.radius} jittered ${jitter} WU at rest`);
      assert.ok(Math.abs(FLOOR - bottom) < 0.25, `rock r=${e.radius} rests ${(FLOOR - bottom).toFixed(2)} WU into the floor`);
    }
    t.diagnostic(`rest ${JSON.stringify(rows)}`);
  } finally { owner.dispose(); }
});

test('nothing rolls or spins forever, nothing slides like ice: a shoved slab stops like steel on steel', async (t) => {
  const a = rock(20, 12, 0, 0);
  const b = rock(21, 12, 0, 300);
  const owner = await world([a, b]);
  try {
    run(owner, [a, b], 1.5);
    queuePhysicsImpulse(a, { x: 100 * a.mass, z: 0 });                 // a 100 WU/s shove
    owner.records.get(21).body.setAngvel({ x: 9, y: 6, z: 4 }, true);  // a hard spin
    const x0 = a.pos.x;
    let stopT = null; let spinT = null;
    run(owner, [a, b], 8, (i, t) => {
      if (stopT == null && t > 0.2 && Math.hypot(a.vel.x, a.vel.z) < 0.5) stopT = t;
      const w = owner.records.get(21).body.angvel();
      if (spinT == null && Math.hypot(w.x, w.y, w.z) < 0.05) spinT = t;
    });
    const skid = a.pos.x - x0;
    t.diagnostic(`skid from 100 WU/s: ${skid.toFixed(1)} WU in ${stopT?.toFixed(2)} s; spin 11.7 rad/s stops in ${spinT?.toFixed(2)} s`);
    assert.ok(stopT != null && stopT < 2.5, `shoved slab still sliding after ${stopT} s (ice)`);
    assert.ok(skid > 20 && skid < 150, `skid ${skid} WU`);
    assert.ok(spinT != null && spinT < 6, `spin lasted ${spinT} s`);
  } finally { owner.dispose(); }
});

test('no tunnelling at the extremes: a max blast into a wall and a slam into the floor', async (t) => {
  const w = wall(30, 400, 0, 24, 160);
  const fast = rock(31, 6, 0, 0);
  const owner = await world([w, fast]);
  try {
    run(owner, [w, fast], 1);
    queuePhysicsImpulse(fast, { x: 4000 * fast.mass, z: 0 });         // 4000 WU/s, far past any weapon
    let maxX = -Infinity; let minBottom = Infinity;
    run(owner, [w, fast], 3, () => {
      maxX = Math.max(maxX, fast.pos.x);
      minBottom = Math.min(minBottom, fast.pos.y - halfHeight(6));
    });
    const face = 400 - 24;
    t.diagnostic(`wall face x=${face}, deepest x=${maxX.toFixed(2)}; floor ${FLOOR}, lowest bottom ${minBottom.toFixed(2)}`);
    assert.ok(maxX < face, `body crossed the wall face (x=${maxX})`);
    assert.ok(fast.pos.x < face, 'body ended past the wall');
    assert.ok(minBottom > FLOOR - 1, `body went through the floor (${minBottom})`);
  } finally { owner.dispose(); }
});

test('a body dropped hard onto the floor stays above it (max-speed slam)', async (t) => {
  const r = rock(40, 6, 0, 0);
  r.pos.y = 0.5;
  r.vel.y = -4000;
  const owner = await world([r]);
  try {
    let minBottom = Infinity;
    run(owner, [r], 2, () => { minBottom = Math.min(minBottom, r.pos.y - halfHeight(6)); });
    t.diagnostic(`4000 WU/s slam: lowest bottom ${minBottom.toFixed(2)} vs floor ${FLOOR}`);
    assert.ok(minBottom > FLOOR - 1);
  } finally { owner.dispose(); }
});

test('a hovering hull clears a crate whose top stays below the belly', async (t) => {
  const crate = rock(50, 6, 0, 0);
  const hull = ship(51, -120, 0);
  const owner = await world([crate, hull]);
  try {
    run(owner, [crate, hull], 2);
    assert.ok(crate.pos.y < -15, `crate should rest on the floor (y=${crate.pos.y})`);
    owner.records.get(51).body.setLinvel({ x: 160, y: 0, z: 0 }, true);
    let hit = false;
    run(owner, [crate, hull], 1.5, () => {
      for (const c of owner.drainContactImpacts()) if ((c.aId === 50 && c.bId === 51) || (c.aId === 51 && c.bId === 50)) hit = true;
    });
    t.diagnostic(`crate pushed to ${Math.hypot(crate.pos.x, crate.pos.z).toFixed(1)} WU, contact receipt ${hit}`);
    assert.ok(hull.pos.x > 50, 'the ship crossed the crate');
    assert.equal(hit, false, 'no contact through empty air');
    assert.ok(Math.hypot(crate.pos.x, crate.pos.z) < 1, 'the crate stays on the floor');
  } finally { owner.dispose(); }
});

async function throwAt(law, speed, distance, aimed = true) {
  // A rope throw is a release: the body rides the line at the swing's speed, then the line is cut.
  const thrown = rock(60, 10, 0, 0);
  thrown.pos.y = 0.5; // a carried load rides at the line's height until it is let go
  const holder = ship(62, -60, 0);
  const target = ship(61, distance, 0);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    owner.setFloorLaw(law);
    owner.syncFromEntities([thrown, holder, target]);
    owner.step(DT);
    const made = owner.createAttachment({ attachmentId: 'throw', ownerId: 62, targetId: 60, defId: 'tether_standard',
      sourceWorld: { x: -60, z: 0 }, targetWorld: { x: 0, z: 0 }, restLength: 60 });
    assert.ok(made, 'line attached');
    owner.records.get(60).body.setLinvel({ x: speed, y: 0, z: 0 }, true);
    thrown.vel.x = speed;
    // The game releases an aimed throw with the target's distance, so the arc lands on the hull.
    assert.ok(owner.cutAttachment({ attachmentId: 'throw', reason: 'tether_cut',
      ...(aimed ? { loftAim: { distance, radius: target.radius } } : {}) }), 'line cut');
    let arrival = null;
    let apex = -Infinity;
    let hit = false;
    let hitY = null;
    const reach = 10 + 14;
    run(owner, [thrown, holder, target], 4, (i, t) => {
      for (const r of owner.drainContactImpacts()) {
        if ((r.aId === 60 && r.bId === 61) || (r.aId === 61 && r.bId === 60)) { hit = true; if (hitY == null) hitY = thrown.pos.y; }
      }
      if (arrival) return;
      apex = Math.max(apex, thrown.pos.y ?? 0);
      if (target.pos.x - thrown.pos.x <= reach + 6) arrival = { t, speed: Math.hypot(thrown.vel.x, thrown.vel.z), apex, y: thrown.pos.y };
    });
    return arrival ? { ...arrival, hit, hitY } : null;
  } finally { owner.dispose(); }
}

test('throws still work as weapons: speed at the target, law vs zero-g', async (t) => {
  const rows = [];
  for (const speed of [200, 350, 500]) {
    for (const distance of [160, 240, 300]) {
      const zeroG = await throwAt(null, speed, distance);
      const floor = await throwAt(LAW, speed, distance);
      rows.push({ speed, distance, zeroG: zeroG && +zeroG.speed.toFixed(0), floor: floor && +floor.speed.toFixed(0),
        frac: floor && zeroG ? +(floor.speed / zeroG.speed).toFixed(2) : 0, apex: floor && +floor.apex.toFixed(1) });
    }
  }
  // Continue #3 (lead ruling): THROW_LOFT_FULL 150 -> 90, so a slow live release keeps its zero-g
  // reach. These are the release speeds the live hook actually saw (49-148 WU/s); below 60 a
  // release is a set-down, and 70 still lands short of 100 WU. The distances each speed holds at
  // the bar's +-10 % are pinned here; the ones that cannot (90 at 240, 120 at 240) are measured
  // in the diagnostic rather than asserted.
  const medium = [];
  for (const [speed, distance] of [[90, 100], [90, 160], [120, 160], [150, 240]]) {
    const zeroG = await throwAt(null, speed, distance);
    const floor = await throwAt(LAW, speed, distance);
    medium.push({ speed, distance, zeroG: zeroG && +zeroG.speed.toFixed(0), floor: floor && +floor.speed.toFixed(0),
      frac: floor && zeroG ? +(floor.speed / zeroG.speed).toFixed(2) : 0, apex: floor && +floor.apex.toFixed(1) });
  }
  const shortRows = [];
  for (const [speed, distance] of [[90, 240], [120, 240]]) {
    const zeroG = await throwAt(null, speed, distance);
    const floor = await throwAt(LAW, speed, distance);
    shortRows.push({ speed, distance, floor: floor && +floor.speed.toFixed(0), frac: floor && zeroG ? +(floor.speed / zeroG.speed).toFixed(2) : 0 });
  }
  t.diagnostic(`throw ${JSON.stringify(rows)}`);
  t.diagnostic(`medium throws ${JSON.stringify(medium)}; beyond reach ${JSON.stringify(shortRows)}`);
  for (const row of rows) {
    assert.ok(row.floor != null, `throw ${row.speed} WU/s never reached ${row.distance} WU`);
    // Throws still work as weapons: within 10 % of the zero-g speed at the target out to 300 WU.
    assert.ok(row.frac >= 0.9, `throw ${row.speed} WU/s keeps only ${row.frac} of its speed at ${row.distance} WU`);
  }
  for (const row of medium) {
    assert.ok(row.floor != null, `medium throw ${row.speed} WU/s never reached ${row.distance} WU`);
    assert.ok(row.frac >= 0.9, `medium throw ${row.speed} WU/s keeps only ${row.frac} of its speed at ${row.distance} WU`);
  }
  // An unaimed slow release still takes the full carry arc (~40 WU) for distance; the keel's top is
  // the hull's own top, so it meets a hull at that roof, never 39 WU overhead (the Continue #3
  // phantom). An aimed one lands on the hull at its own height.
  const unaimed = await throwAt(LAW, 90, 100, false);
  const aimed = await throwAt(LAW, 90, 100, true);
  t.diagnostic(`90 WU/s at 100 WU: unaimed apex ${unaimed && unaimed.apex.toFixed(1)} hit ${unaimed && unaimed.hit} at y ${unaimed && (unaimed.hitY ?? -1).toFixed(1)}; aimed apex ${aimed && aimed.apex.toFixed(1)} hit ${aimed && aimed.hit} at y ${aimed && (aimed.hitY ?? -1).toFixed(1)}`);
  assert.ok(unaimed && unaimed.apex > 30, `an unaimed 90 WU/s release should arc ~40 WU, saw ${unaimed && unaimed.apex}`);
  // The rock's own half-height is 8: a centre below 34 means its belly meets the 24-WU roof.
  assert.ok(unaimed && unaimed.hit === true && unaimed.hitY < 18, `an unaimed lob must meet the hull at its roof, never overhead (hit y ${unaimed && unaimed.hitY})`);
  assert.ok(aimed && aimed.apex < 25, `an aimed 90 WU/s release should arc low, saw ${aimed && aimed.apex}`);
  assert.ok(aimed && Math.abs(aimed.y) < 12, `an aimed throw should meet the hull near its own height, saw y ${aimed && aimed.y}`);
  assert.ok(aimed && aimed.hit === true && aimed.hitY < 12, 'an aimed throw must hit the hull at its own height');
});

test('a pile settles and stays put: no explosion, no creep, all asleep', async (t) => {
  const pile = [];
  for (let i = 0; i < 12; i++) pile.push(rock(70 + i, 8 + (i % 3) * 3, (i % 4) * 16, Math.floor(i / 4) * 16 + (i % 2) * 4));
  for (const [i, e] of pile.entries()) e.pos.y = -6 + Math.floor(i / 4) * 22;
  const owner = await world(pile);
  try {
    let maxSpeed = 0;
    run(owner, pile, 4, () => { for (const e of pile) maxSpeed = Math.max(maxSpeed, Math.hypot(e.vel.x, e.vel.y ?? 0, e.vel.z)); });
    const before = pile.map((e) => ({ x: e.pos.x, y: e.pos.y, z: e.pos.z }));
    run(owner, pile, 6);
    const creep = Math.max(...pile.map((e, i) => Math.hypot(e.pos.x - before[i].x, e.pos.y - before[i].y, e.pos.z - before[i].z)));
    const asleep = pile.filter((e) => e.physicsSleeping === true).length;
    t.diagnostic(`pile: peak speed while settling ${maxSpeed.toFixed(1)} WU/s, creep 4-10 s ${creep.toFixed(3)} WU, asleep ${asleep}/12`);
    assert.ok(maxSpeed < 400, `pile exploded (${maxSpeed} WU/s)`);
    assert.ok(creep < 0.5, `pile crept ${creep} WU`);
    assert.equal(asleep, 12);
  } finally { owner.dispose(); }
});

test('a wreck spawned at hover height crashes to the floor and reports the landing', async (t) => {
  const wreck = rock(90, 16, 0, 0, { type: 'wreck' });
  wreck.vel.x = 60;
  const owner = await world([wreck]);
  try {
    const landings = [];
    run(owner, [wreck], 3, () => { const l = owner.drainFloorLandings(); if (l) landings.push(...l); });
    t.diagnostic(`wreck landings ${JSON.stringify(landings.map((l) => ({ speed: +l.speed.toFixed(0), y: +l.y.toFixed(1) })))} rest y ${wreck.pos.y.toFixed(2)}`);
    assert.ok(landings.length >= 1, 'no landing reported');
    assert.ok(Math.abs(wreck.pos.y - 0.34 * 16 - FLOOR) < 0.3, `wreck rests at ${wreck.pos.y}`);
  } finally { owner.dispose(); }
});

test('a body on a line rides at the line height; let go, it falls back to the floor', async (t) => {
  const load = rock(95, 10, 0, 0);
  const holder = ship(96, -80, 0);
  const owner = await world([load, holder]);
  try {
    run(owner, [load, holder], 2);
    const resting = load.pos.y;
    assert.ok(resting < -15, `load rests on the floor first (${resting})`);
    assert.ok(owner.createAttachment({ attachmentId: 'carry', ownerId: 96, targetId: 95, defId: 'tether_standard',
      sourceWorld: { x: -80, z: 0 }, targetWorld: { x: 0, z: 0 } }));
    run(owner, [load, holder], 1.5, () => {
      const line = owner.getAttachmentTelemetry({ attachmentId: 'carry' });
      assert.equal(line.restLength, 80, 'the vertical gap adds no rope at latch');
      assert.ok(Math.abs(line.targetWorld.y - load.pos.y) < 0.01);
      assert.ok(Math.abs(line.relativeSpeed) < 0.01, 'lifting the rock alone produces no radial motion');
      assert.ok(Math.abs(line.distance - line.restLength) < 0.01);
    });
    const carried = load.pos.y;
    owner.cutAttachment({ attachmentId: 'carry', reason: 'tether_cut' });
    let landedAt = null;
    run(owner, [load, holder], 2, (i, tt) => { if (landedAt == null && load.pos.y < resting + 0.5) landedAt = tt; });
    t.diagnostic(`carried: rest y ${resting.toFixed(1)} -> on the line ${carried.toFixed(2)}; let go, back on the floor in ${landedAt?.toFixed(2)} s`);
    assert.ok(Math.abs(carried - LAW.hoverY) < 2, `carried load at ${carried}`);
    assert.ok(landedAt != null && landedAt < 1.2, 'the released load fell back to the floor');
  } finally { owner.dispose(); }
});

test('placed bodies start resting on the floor; a body with no height never drops in from the plane', async (t) => {
  const placed = rock(97, 12, 0, 0);
  const owner = await world([placed]);
  try {
    const y0 = owner.records.get(97).body.translation().y;
    run(owner, [placed], 0.5);
    t.diagnostic(`placed rock starts at y ${y0.toFixed(2)} (floor ${FLOOR}, half-height ${halfHeight(12)})`);
    assert.ok(Math.abs(y0 - (FLOOR + halfHeight(12))) < 0.05);
    assert.ok(Math.abs(placed.pos.y - y0) < 0.05, 'it did not move');
  } finally { owner.dispose(); }
});

test('a big hull sweeping over low debris clears it without pushing it into the floor', async (t) => {
  const smalls = [];
  for (let i = 0; i < 10; i++) smalls.push(rock(200 + i, 4, 60 + i * 18, (i % 3 - 1) * 10));
  const big = ship(220, -60, 0);
  big.radius = 34; big.physicsBody.radius = 34; big.physicsBody.mass = 400; big.mass = 400;
  const owner = await world([...smalls, big]);
  try {
    run(owner, [...smalls, big], 1);
    let lowest = Infinity; let moved = 0;
    const start = smalls.map(e => ({ x: e.pos.x, z: e.pos.z }));
    for (let s = 0; s < 150; s++) {
      owner.records.get(220).body.setLinvel({ x: 260, y: 0, z: 0 }, true);
      run(owner, [...smalls, big], DT, () => {
        for (const e of smalls) lowest = Math.min(lowest, e.pos.y - halfHeight(4));
      });
    }
    for (const [i, e] of smalls.entries()) if (Math.hypot(e.pos.x - start[i].x, e.pos.z - start[i].z) > 0.1) moved++;
    t.diagnostic(`hull r34 at 260 WU/s over ten r4 bodies: lowest bottom ${lowest.toFixed(2)} (floor ${FLOOR}), ${moved}/10 shoved aside`);
    assert.ok(lowest > FLOOR - 0.5, `a body was pressed into the floor (${lowest})`);
    assert.ok(big.pos.x > 240, 'the hull passed all ten bodies');
    assert.equal(moved, 0, 'the keel ends above these bodies');
  } finally { owner.dispose(); }
});

// Continue #3: the keel column's top is the hull's own top (its authored height proportion, floored
// at 6 WU), so its top face is the craft's roof. What you see is what collides: a body falling onto
// a hovering ship lands on that roof; a body flying above the top passes over it.
test('a body falling onto a hovering ship lands on its roof, never inside the column', async (t) => {
  const hull = ship(230, 0, 0);
  const dropped = rock(231, 8, 0, 0);
  dropped.pos.y = 60;
  const owner = await world([hull, dropped]);
  try {
    run(owner, [hull, dropped], 3);
    const dx = dropped.pos.x - hull.pos.x; const dz = dropped.pos.z - hull.pos.z;
    // The Kestrel test hull's authored height proportion 0.31 x radius 14 is 4.3 WU, floored at 6.
    const roof = 6 + halfHeight(8);
    t.diagnostic(`dropped on the roof: after 3 s y ${dropped.pos.y.toFixed(2)} (roof ${roof}), offset from the hull (${dx.toFixed(1)}, ${dz.toFixed(1)}), hull moved to (${hull.pos.x.toFixed(1)}, ${hull.pos.z.toFixed(1)})`);
    assert.ok(dropped.pos.y > 5, `it sank inside the hull's column to y ${dropped.pos.y}`);
    assert.ok(Math.abs(dropped.pos.y - roof) < 1.5, `it should rest on the roof at ${roof}, not ${dropped.pos.y}`);
  } finally { owner.dispose(); }
});

// Continue #2: in a real swarm6 fight 65 % of floor bodies were awake and some slid slowly across
// the deck. Cause: the Foundry's passive room wells (a zero-g drift for loose terrain) pushed every
// resting body each tick. Under a floor law the room current (and an enemy field's equally gentle
// terrain drift) no longer acts on loose terrain; a player's power still does.
async function wellRun({ law, ownerId = null, strength = 34, handled = false }) {
  const { createGameState } = await import('../src/core/gameState.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { SpatialHash } = await import('../src/core/spatialHash.js');
  const { primeCoreRows } = await import('./helpers/primeCoreRows.js');
  const { fields } = await import('../src/systems/fields.js');
  const { recordImpulseProvenance } = await import('../src/combat/impulseKernel.js');
  const state = createGameState(17);
  const player = ship(1, -900, 0, { isPlayer: true, team: 0 });
  const r = rock(2, 10, 60, 0);
  const bodies = [player, r];
  state.playerId = 1;
  state.tick = 1; state.simTime = DT;
  state.entities = new Map(bodies.map((e) => [e.id, e]));
  state.entityList = bodies;
  state.entityIndex = { shipLike: [player], ships: [player], projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32);
  const owner = await world(bodies, law);
  const fieldOwner = Object.create(fields);
  const bus = createBus();
  const helpers = {
    queryRadius(pos, rad, out) { out.length = 0; return state.spatialHash.queryRadius(pos.x, pos.z, rad, out); },
    getEntity: (id) => state.entities.get(id),
  };
  fieldOwner.init({ state, bus, helpers });
  // The Foundry's loose_plate sag (strength 34, src/systems/survivalArena.js) or a player Well (240).
  const spec = { id: 'room-sag', kind: 'well', center: { x: 0, z: 0 }, radius: 300, strength, falloff: 1.15, maxAffected: 16 };
  if (ownerId == null) fieldOwner.registerEnvironmental(spec);
  else fieldOwner._kernel.register({ ...spec, ownerId, team: 0, durationS: Infinity });
  try {
    run(owner, bodies, 1.5); // land and settle
    const x0 = r.pos.x;
    let asleepAt = null;
    for (let i = 0; i < 300; i++) {
      state.tick++; state.simTime += DT;
      // A body the player keeps hitting (a shot every half second) is "player-handled" terrain.
      if (handled && i % 30 === 0) recordImpulseProvenance(r, { actorId: 1, weaponId: 'test_gun', tag: 'weapon_hit', appliedTick: state.tick, magnitude: 1 });
      state.spatialHash.rebuild(bodies);
      primeCoreRows(state);
      fieldOwner._applyForces(DT, state, state.fields);
      owner.syncFromEntities(bodies);
      owner.step(DT);
      if (asleepAt == null && r.physicsSleeping === true) asleepAt = (i + 1) * DT;
    }
    return { moved: Math.abs(r.pos.x - x0), asleepAt, y: r.pos.y };
  } finally { fieldOwner.destroy?.(); owner.dispose(); bus.clear?.(); }
}

test('the room current does not slide or wake loose terrain resting on the floor; a player power still moves it', async (t) => {
  const zeroG = await wellRun({ law: null });
  const room = await wellRun({ law: LAW });
  const power = await wellRun({ law: LAW, ownerId: 1, strength: 240 });
  // An enemy field only ever drifts terrain gently (the same capped drift as the room current),
  // so under the law it leaves a resting body where it lies too.
  const enemy = await wellRun({ law: LAW, ownerId: 99, strength: 240 });
  // The shutter_alternating current (120) on a body the player keeps shooting: it does not drift.
  const handled = await wellRun({ law: LAW, strength: 120, handled: true });
  const handledZeroG = await wellRun({ law: null, strength: 120, handled: true });
  t.diagnostic(`5 s in a room well: zero-g drift ${zeroG.moved.toFixed(1)} WU; floor law ${room.moved.toFixed(3)} WU, asleep at ${room.asleepAt?.toFixed(2)} s; player well under the law ${power.moved.toFixed(1)} WU; enemy well under the law ${enemy.moved.toFixed(3)} WU; a body the player keeps hitting, room current 120: law ${handled.moved.toFixed(3)} WU, zero-g ${handledZeroG.moved.toFixed(1)} WU`);
  assert.ok(zeroG.moved > 5, `the room well must be live in zero-g (moved ${zeroG.moved})`);
  assert.ok(room.moved < 0.05, `a resting body crept ${room.moved} WU under the room well`);
  assert.ok(room.asleepAt != null, 'a resting body under the room well never slept');
  assert.ok(power.moved > 5, `a player well must still drag a floor body (moved ${power.moved})`);
  assert.ok(enemy.moved < 0.05 && enemy.asleepAt != null, `an enemy well crept a resting body ${enemy.moved} WU`);
  assert.ok(handledZeroG.moved > 5, `the current must move a handled body in zero-g (moved ${handledZeroG.moved})`);
  assert.ok(handled.moved < 0.05, `the room current slid a body the player is handling ${handled.moved} WU across the deck`);
});

// Continue #2: throw DAMAGE, not just speed. The same release at the same hull, law on (the rock
// meets the hull's keel column) vs zero-g (it meets the hull): the solver's first contact receipt
// between the two, then the real damage resolver (src/combat/impulseKernel.js) on that receipt.
async function throwHit(law, speed, distance) {
  const { resolveCollisionConsequence } = await import('../src/combat/impulseKernel.js');
  const thrown = rock(60, 10, 0, 0);
  thrown.pos.y = 0.5;
  const holder = ship(62, -60, 0);
  const target = ship(61, distance, 0, { hull: 400, hullMax: 400, team: 1 });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    owner.setFloorLaw(law);
    owner.syncFromEntities([thrown, holder, target]);
    owner.step(DT);
    owner.drainContactImpacts();
    assert.ok(owner.createAttachment({ attachmentId: 'throw', ownerId: 62, targetId: 60, defId: 'tether_standard',
      sourceWorld: { x: -60, z: 0 }, targetWorld: { x: 0, z: 0 }, restLength: 60 }), 'line attached');
    owner.records.get(60).body.setLinvel({ x: speed, y: 0, z: 0 }, true);
    thrown.vel.x = speed;
    assert.ok(owner.cutAttachment({ attachmentId: 'throw', reason: 'tether_cut',
      loftAim: { distance, radius: target.radius } }), 'line cut');
    let hit = null;
    run(owner, [thrown, holder, target], 4, (i, t) => {
      if (hit) return;
      for (const r of owner.drainContactImpacts()) {
        const ids = [r.aId, r.bId];
        if (ids.includes(60) && ids.includes(61)) { hit = { ...r, t }; break; }
      }
    });
    if (!hit) return null;
    const consequence = resolveCollisionConsequence({
      target, other: thrown, exchangedMomentum: Math.max(0, hit.impulse),
      preSolveClosingSpeed: hit.preSolveClosingSpeed,
      projectileStrike: { strikerMass: thrown.mass, closingSpeed: hit.preSolveClosingSpeed },
      provenance: { actorId: 62, weaponId: 'tether_standard', tag: 'tether_throw', appliedTick: 1 },
      tick: 1, uncaused: false, pos: hit.pos, normal: hit.normal,
    });
    return { t: hit.t, closing: hit.preSolveClosingSpeed, impulse: hit.impulse, causal: hit.causalActorId,
      damage: consequence ? consequence.impactDamage : 0, control: consequence ? consequence.control : 'none' };
  } finally { owner.dispose(); }
}

test('throws still work as weapons: the hull takes the same hit, law vs zero-g (+-10 %)', async (t) => {
  const rows = [];
  for (const speed of [200, 350, 500]) {
    for (const distance of [160, 240, 300]) {
      const zeroG = await throwHit(null, speed, distance);
      const floor = await throwHit(LAW, speed, distance);
      rows.push({ speed, distance,
        closing: [zeroG && +zeroG.closing.toFixed(0), floor && +floor.closing.toFixed(0)],
        damage: [zeroG && +zeroG.damage.toFixed(1), floor && +floor.damage.toFixed(1)],
        control: [zeroG && zeroG.control, floor && floor.control],
        causal: [zeroG && zeroG.causal, floor && floor.causal],
        frac: zeroG && floor && zeroG.damage > 0 ? +(floor.damage / zeroG.damage).toFixed(2) : null });
    }
  }
  t.diagnostic(`throw damage [zero-g, law] ${JSON.stringify(rows)}`);
  for (const row of rows) {
    assert.ok(row.damage[0] != null && row.damage[1] != null, `throw ${row.speed} WU/s at ${row.distance} WU missed`);
    assert.ok(row.damage[0] > 0, `zero-g throw ${row.speed}@${row.distance} did no damage`);
    assert.ok(row.frac >= 0.9 && row.frac <= 1.1, `throw ${row.speed}@${row.distance}: damage ${row.damage[1]} vs ${row.damage[0]} zero-g`);
    assert.equal(row.control[1], row.control[0], `throw ${row.speed}@${row.distance} changes the hit's control effect`);
    assert.equal(row.causal[1], row.causal[0], `throw ${row.speed}@${row.distance} changes who caused the contact`);
  }
});

// Continue #2: live in the Foundry, small wreck debris resting on the deck was thrown 200-600 WU/s
// straight up (one climbed to y 1270). A hit's point is planar (y 0), so on a body lying below the
// plane the lever arm was vertical: a sideways blast became a violent tumble about a horizontal
// axis that the deck turned into a launch. The point is now taken at the body's own height.
test('an off-centre hit on small debris lying on the deck spins it flat and kicks it low, never launches it', async (t) => {
  const bits = [];
  for (let i = 0; i < 6; i++) bits.push(rock(300 + i, 3.2, i * 60, 0, { type: i % 2 ? 'wreck' : 'asteroid' }));
  const owner = await world(bits);
  try {
    run(owner, bits, 2);
    for (const [i, e] of bits.entries()) {
      const dv = 150 + i * 70; // weapon hits up to a point-blank bomb
      owner.applyImpulse({ entityId: e.id, impulse: { x: dv * e.mass, z: 0.4 * dv * e.mass },
        point: { x: e.pos.x - 1.5, z: e.pos.z + 2.4 }, reason: 'weapon_hit' });
    }
    let maxVy = 0; let maxY = -Infinity;
    run(owner, bits, 4, () => {
      for (const e of bits) { maxVy = Math.max(maxVy, e.vel.y ?? 0); maxY = Math.max(maxY, e.pos.y ?? 0); }
    });
    t.diagnostic(`six r3.2 bodies hit off-centre at 150-500 WU/s: highest climb ${maxVy.toFixed(1)} WU/s, highest y ${maxY.toFixed(1)} (deck ${FLOOR})`);
    // A hit's lift is <= 100 WU/s; the free-body bound holds any bounce at 120 WU/s.
    assert.ok(maxVy <= 120.5, `a hit launched debris at ${maxVy} WU/s`);
    assert.ok(maxY < 15, `debris climbed to y ${maxY}`);
  } finally { owner.dispose(); }
});

// Continue #2: the law-on gate capture drew a loose body at y -246282 — something fell out of the
// world and kept falling. The deck now reaches 16 000 WU each way from the hall, and a body found
// below the deck is put back on it (counted in the owner's diagnostics).
test('nothing falls out of the world: far past the hall there is still a deck, and a body below it is put back', async (t) => {
  const far = rock(400, 8, 4200, -3100);     // beyond the old slab (hall half extents + 400)
  far.pos.y = 0.5;
  const lost = rock(401, 8, 0, 0);
  const owner = await world([far, lost]);
  try {
    run(owner, [far, lost], 1);
    owner.records.get(401).body.setTranslation({ x: 0, y: -700, z: 0 }, true); // a solver fault stand-in
    run(owner, [far, lost], 3);
    t.diagnostic(`far body y ${far.pos.y.toFixed(2)}; lost body y ${lost.pos.y.toFixed(2)}; rescues ${owner._diagnostics.floorRescues | 0}`);
    assert.ok(Math.abs(far.pos.y - (FLOOR + halfHeight(8))) < 0.5, `a body past the hall fell to y ${far.pos.y}`);
    assert.ok(Math.abs(lost.pos.y - (FLOOR + halfHeight(8))) < 0.5, `a body below the deck stayed at y ${lost.pos.y}`);
    assert.equal(owner._diagnostics.floorRescues | 0, 1);
  } finally { owner.dispose(); }
});

// Continue #2: after the hit-height fix, round 3 still threw two tiny wrecks (mass 0.4-1.2) off
// the deck at 243-269 WU/s, one tumbling at 79 rad/s: a far blast's yaw kick on a tilted tiny body
// became a tumble the deck turned into a launch. A free body now has the sanity bound a planar body
// always had: it never rises faster than 120 WU/s (a blast's lift is 100, a throw's loft 110) and
// never spins faster than 24 rad/s.
test('tiny debris on the deck under a far blast and a hard spin: bounded rise, bounded tumble', async (t) => {
  const bits = [];
  for (let i = 0; i < 6; i++) bits.push(rock(500 + i, 2.3 + (i % 3) * 0.5, i * 50, 0, { type: 'wreck', mass: 0.4 }));
  for (const e of bits) { e.physicsBody.mass = 0.4 + (e.id % 3) * 0.4; e.physicsBody.inertiaY = 0.4 * e.physicsBody.mass * e.radius * e.radius; }
  const owner = await world(bits);
  try {
    run(owner, bits, 2);
    for (const [i, e] of bits.entries()) {
      // A bomb 60 WU off to the side: a big planar push, its point far from the body.
      owner.applyImpulse({ entityId: e.id, impulse: { x: 300 * e.physicsBody.mass, z: 120 * e.physicsBody.mass },
        point: { x: e.pos.x - 60, z: e.pos.z + 25 + i }, reason: 'impulse_charge' });
      owner.records.get(e.id).body.setAngvel({ x: 60, y: 40, z: -30 }, true); // a solver-fault spin
    }
    let maxVy = 0; let maxY = -Infinity; let maxSpin = 0;
    run(owner, bits, 4, () => {
      for (const e of bits) {
        maxVy = Math.max(maxVy, e.vel.y ?? 0); maxY = Math.max(maxY, e.pos.y ?? 0);
        const w = owner.records.get(e.id).body.angvel();
        maxSpin = Math.max(maxSpin, Math.hypot(w.x, w.y, w.z));
      }
    });
    t.diagnostic(`six tiny bodies, far blasts + 78 rad/s spins: climb ${maxVy.toFixed(1)} WU/s, highest y ${maxY.toFixed(1)}, spin ${maxSpin.toFixed(1)} rad/s`);
    assert.ok(maxVy <= 120.5, `climb ${maxVy}`);
    assert.ok(maxY < 30, `highest y ${maxY}`);
    assert.ok(maxSpin <= 24.5, `spin ${maxSpin}`);
  } finally { owner.dispose(); }
});

// Continue #3: bench --floor-stats found what still reaches the 120 rise cap in rounds 1-4. A tiny
// flat wreck at rest on the deck (no hit, no throw, no line; its last contact receipt 30 s old)
// took 216-326 WU/s of upward speed from its floor contact alone — the solver resolving a deep
// overlap. A gameplay rise (a hit's lift, a throw's loft, a carry) may use the full bound; a
// contact-only rise is held to a hop that stays under the flight plane.
test('a rest body the solver throws upward hops, while a blast lift still pops it', async (t) => {
  const popped = rock(600, 10, 0, 0);
  const lifted = rock(601, 10, 120, 0);
  const owner = await world([popped, lifted]);
  try {
    run(owner, [popped, lifted], 2);
    // A solver-fault stand-in: upward speed no gameplay rise produced (the bench saw 216-326).
    owner.records.get(600).body.setLinvel({ x: 0, y: 300, z: 0 }, true);
    // A real weapon hit's bounded lift: 400 WU/s of horizontal kick -> the 100 WU/s lift ceiling.
    owner.applyImpulse({ entityId: 601, impulse: { x: 400 * lifted.physicsBody.mass, z: 0 }, reason: 'weapon_hit' });
    let poppedPeak = 0;
    run(owner, [popped, lifted], DT, () => { poppedPeak = Math.max(poppedPeak, popped.vel.y ?? 0); });
    const liftedVy = lifted.vel.y ?? 0;
    t.diagnostic(`solver-thrown rest body: published rise ${poppedPeak.toFixed(1)} WU/s (was 300); blast lift: ${liftedVy.toFixed(1)} WU/s (ceiling 100)`);
    assert.ok(poppedPeak <= 80.5, `a contact-only rise kept ${poppedPeak} WU/s`);
    assert.ok(liftedVy > 80, `a weapon hit's lift was held to ${liftedVy} WU/s`);
  } finally { owner.dispose(); }
});
