// Continue a save taken mid-tow (owner report 2026-12-13): the autosave had his ship roped to shard 1 of a
// fractured authored boulder. Every shard carried the parent's authoredBoulderId, so all four shared one
// stable key; restore collapsed them into the first-listed shard and re-bound his line to a rock ~1 km away
// at the saved rest length, which flung the ship to 700-1,300 u/s. This drives the worker's own host
// (createSimTestHost = what wholeSimBrowserWorker runs): real cursor + F input to latch, the save owner's
// serialize, then Continue as main sends it (the envelope seeded in the campaign store, game:load on its
// qualified slot, physicsPrep, flight), and
// measures from the first tick after load. The save is rewritten into the old shape (one shared boulder
// key on every shard row and physics row), because that is what the owner's autosave holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { campaignHost } from './helpers/campaignStore.mjs';
import { captureDisplayedLineIdentity } from '../src/core/inputCapture.js';
import { fnv1a } from '../src/save/checksum.js';

const BOULDER = 'test_fractured_boulder';
const ORDINARY_FIELD = 'f_test_ordinary';
const ORDINARY_DECOY_SLOT = '41';
const ORDINARY_TOWED_SLOT = '42';
const dom = (d) => ({ kind: 'domEvent', d });
const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const slotOf = (s, id) => s.entities.get(id)?.data?.asteroidSlotId ?? null;
const playerLines = (s) => Object.values(s.combat?.attachments?.byId || {})
  .filter((a) => a && a.state === 'active' && a.ownerId === s.playerId);
const physicsLinesFromPlayer = (host) => {
  const owner = host.registry.get('physics')?._sg02;
  if (!owner || !owner.attachments) return null;
  return [...owner.attachments.values()].filter((a) => a.ownerId === host.state.playerId).length;
};

// Fresh Adventure; four shards of one fractured boulder, listed shard 0 first. Shard 0 sits ~900 u off;
// the pilot latches shard 1, ~100 u away, with the real cursor and F.
async function towShardAndSave() {
  const host = await createSimTestHost({ seed: 4242 });
  try {
    const s = host.state;
    const p = s.entities.get(s.playerId);
    // The opening now starts at Helios' berth approach (5c5db013b7 / 68f9e49ffe), where the
    // staged tableau rock sits ~58 u from the hull and every bearing corridor is blocked.
    // This test needs the open space the old spawn had, so stand the ship off in empty space.
    if (p.pos && Number.isFinite(p.pos.x)) { p.pos.x = 4000; p.pos.z = 3000; }
    if (p.vel) { p.vel.x = 0; p.vel.z = 0; }
    await host.step(2);
    const sector = s.world.currentSectorId;
    const clear = (a, from, to) => !s.entityList.some((e) => {
      if (!e || !e.alive || e.id === p.id || !e.pos || e.type === 'projectile' || e.type === 'fx') return false;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, along = dx * Math.cos(a) + dz * Math.sin(a);
      if (along < from || along > to) return false;
      return Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)) < (e.radius || 10) + 40;
    });
    const bearings = [0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4];
    const near = bearings.find((a) => clear(a, -20, 160));
    assert.notEqual(near, undefined, 'a clear bearing for the towed shard');
    const far = bearings.find((a) => a !== near && clear(a, 850, 950)) ?? near + Math.PI;
    const shard = (i, a, d) => host.runtime.spawn({ type: 'asteroid',
      pos: { x: p.pos.x + Math.cos(a) * d, z: p.pos.z + Math.sin(a) * d },
      radius: 10, mass: 320, hull: 120, hullMax: 120, collides: true, homeSectorId: sector,
      flags: { persistent: true },
      data: { typeId: 'ast_metallic', fieldId: 'f_test_shards', homeSectorId: sector, sectorId: sector,
        authoredBoulderId: BOULDER, asteroidSlotId: `boulder:${BOULDER}:shard:${i}`,
        isChunk: true, materialFragment: true, fractured: true, tetherPayload: true,
        size: 10, oreHP: 120, oreHPMax: 120, yieldU: 4 } });
    const shards = [shard(0, far, 900), shard(1, near, 100), shard(2, far, 940), shard(3, far + 0.3, 900)];
    await host.step(5);
    const towed = shards[1];
    await host.step(1, dom({ type: 'mousemove', clientX: 700, clientY: 300, movementX: 1, movementY: 0, overFlightCanvas: true }),
      dom({ type: 'cursorProjection', x: towed.pos.x, z: towed.pos.z }));
    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(s) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(30);
    assert.equal(s.player.tether.active, true, 'the pilot is roped before the save');
    assert.equal(s.player.tether.targetId, towed.id, 'the line holds shard 1');
    const line = playerLines(s)[0];
    const ship = s.entities.get(s.playerId);
    const saved = {
      lineId: line.id, rest: line.restLength, shipSpeed: speed(ship),
      dist: Math.hypot(towed.pos.x - ship.pos.x, towed.pos.z - ship.pos.z),
      towedPos: { x: towed.pos.x, z: towed.pos.z }, savedTowedId: towed.id,
    };
    const envelope = JSON.parse(JSON.stringify(host.registry.get('save').serialize('auto')));
    return { envelope, saved };
  } finally { host.dispose(); }
}

// An ordinary persistent rock (no authored boulder, no fracture/chunk flags) towed on Continue,
// with a second identical-looking persistent rock nearby. The decoy is spawned first (first-listed
// in the save), so a restore that re-binds by order or collapses same-type bodies steals the line;
// only the towed rock's own slot/key keeps it.
async function towOrdinaryAndSave() {
  const host = await createSimTestHost({ seed: 4242 });
  try {
    const s = host.state;
    const p = s.entities.get(s.playerId);
    if (p.pos && Number.isFinite(p.pos.x)) { p.pos.x = 4000; p.pos.z = 3000; }
    if (p.vel) { p.vel.x = 0; p.vel.z = 0; }
    await host.step(2);
    const sector = s.world.currentSectorId;
    const clear = (a, from, to) => !s.entityList.some((e) => {
      if (!e || !e.alive || e.id === p.id || !e.pos || e.type === 'projectile' || e.type === 'fx') return false;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, along = dx * Math.cos(a) + dz * Math.sin(a);
      if (along < from || along > to) return false;
      return Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)) < (e.radius || 10) + 40;
    });
    const bearings = [0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4];
    const near = bearings.find((a) => clear(a, -20, 160));
    assert.notEqual(near, undefined, 'a clear bearing for the towed rock');
    const rock = (slot, a, d) => host.runtime.spawn({ type: 'asteroid',
      pos: { x: p.pos.x + Math.cos(a) * d, z: p.pos.z + Math.sin(a) * d },
      radius: 10, mass: 320, hull: 120, hullMax: 120, collides: true, homeSectorId: sector,
      flags: { persistent: true },
      data: { typeId: 'ast_metallic', fieldId: ORDINARY_FIELD, homeSectorId: sector, sectorId: sector,
        asteroidSlotId: slot, size: 10, oreHP: 120, oreHPMax: 120, yieldU: 4 } });
    // Decoy first and ~80 u from the towed rock: identical type/size/mass/hull. It sits beyond
    // the towed rock off-bearing, so the real cursor+F latch above takes the towed rock.
    const decoy = rock(ORDINARY_DECOY_SLOT, near + 0.55, 150);
    const towed = rock(ORDINARY_TOWED_SLOT, near, 100);
    await host.step(5);
    await host.step(1, dom({ type: 'mousemove', clientX: 700, clientY: 300, movementX: 1, movementY: 0, overFlightCanvas: true }),
      dom({ type: 'cursorProjection', x: towed.pos.x, z: towed.pos.z }));
    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(s) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(30);
    assert.equal(s.player.tether.active, true, 'the pilot is roped before the save');
    assert.equal(s.player.tether.targetId, towed.id, 'the line holds the towed rock, not the decoy');
    const line = playerLines(s)[0];
    const ship = s.entities.get(s.playerId);
    const saved = {
      lineId: line.id, rest: line.restLength, shipSpeed: speed(ship),
      dist: Math.hypot(towed.pos.x - ship.pos.x, towed.pos.z - ship.pos.z),
      towedPos: { x: towed.pos.x, z: towed.pos.z }, savedTowedId: towed.id,
      decoyPos: { x: decoy.pos.x, z: decoy.pos.z }, savedDecoyId: decoy.id,
    };
    assert.ok(Math.hypot(saved.decoyPos.x - saved.towedPos.x, saved.decoyPos.z - saved.towedPos.z) < 100,
      'the decoy is a nearby body, not a far shard');
    const envelope = JSON.parse(JSON.stringify(host.registry.get('save').serialize('auto')));
    const savedSlots = envelope.data.entities.persistent
      .filter((row) => row?.data?.fieldId === ORDINARY_FIELD)
      .map((row) => row.data.asteroidSlotId).sort();
    assert.deepEqual(savedSlots, [ORDINARY_DECOY_SLOT, ORDINARY_TOWED_SLOT],
      'both ordinary rocks are persistent rows in the save');
    return { envelope, saved };
  } finally { host.dispose(); }
}

// The shape the owner's autosave holds: every shard row and physics row named by the parent's key.
function legacyShape(envelope, { dropSavedId = null } = {}) {
  const data = envelope.data;
  const rows = data.entities.persistent;
  let shardRows = 0;
  for (const row of rows) {
    if (row?.data?.authoredBoulderId !== BOULDER) continue;
    row.stableEntityKey = `boulder:${BOULDER}`;
    const body = data.physics?.bodies?.[String(row.id)];
    if (body) body.stableKey = `boulder:${BOULDER}`;
    shardRows++;
  }
  assert.equal(shardRows, 4, 'all four shards are in the save envelope');
  if (dropSavedId != null) {
    data.entities.persistent = rows.filter((row) => row.id !== dropSavedId);
    if (data.physics?.bodies) delete data.physics.bodies[String(dropSavedId)];
    if (Array.isArray(data.physics?.bodyOrder)) data.physics.bodyOrder = data.physics.bodyOrder.filter((id) => String(id) !== String(dropSavedId));
    // The envelope validator refuses a physics joint whose body row is gone; a consistent save
    // without that body has no joint row either. The combat line and the mirror still name it.
    for (const [id, joint] of Object.entries(data.physics?.attachments || {})) {
      if (String(joint.targetId) !== String(dropSavedId) && String(joint.ownerId) !== String(dropSavedId)) continue;
      delete data.physics.attachments[id];
      data.physics.attachmentOrder = (data.physics.attachmentOrder || []).filter((x) => x !== id);
    }
  }
  envelope.checksum = fnv1a(JSON.stringify(data));
  return envelope;
}

async function continueSave(t, envelope) {
  // SAVE-S2 retired the flat __laneStorage staging: Continue reads the campaign
  // file store over the save port, so seed the envelope there and load its
  // qualified slot the way the title screen does (game:load, loadSlotIntent).
  const { h: host, seed } = await campaignHost(t, { seed: 4242, boot: null });
  try {
    await seed('copy', 'auto', envelope);
    const loaded = [];
    const committed = [];
    host.bus.on('save:loaded', (p) => loaded.push(p && p.slot));
    host.bus.on('save:restoreCommitted', (p) => committed.push(p && p.slot));
    host.bus.on('save:error', (p) => loaded.push('error:' + JSON.stringify(p)));
    await host.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'busEmit', emit: 'game:load', payload: { slot: 'copy:auto', savedAt: envelope.savedAt } });
    // Generous waits: the load, the restore and the physics prep run on wall time, and a busy
    // machine slows all three.
    for (let i = 0; i < 6000 && !loaded.length; i++) { await host.send(0); await new Promise((r) => setTimeout(r, 5)); }
    assert.deepEqual(loaded, ['copy:auto'], 'Continue loads the autosave');
    // The worker publishes save:loaded while the paced physics restore is still running; main
    // (workerContinueTransition) waits for save:restoreCommitted before it finalizes and sends
    // physicsPrep. Waiting on the same event keeps the restore lease from refusing preparation.
    for (let i = 0; i < 6000 && !committed.length; i++) { await host.send(0); await new Promise((r) => setTimeout(r, 5)); }
    assert.deepEqual(committed, ['copy:auto'], 'the restore commits before physics preparation');
    // finalizeLoadedGame on main: physics.prepareBackend -> lane facade -> rpc physicsPrep.
    let reply = await host.send(0, { kind: 'rpc', id: 'continue-prep', op: 'physicsPrep', args: { backend: 'rapier-dynamic' } });
    for (let i = 0; i < 3000 && !((reply && reply.rpcAcks) || []).some((a) => a.id === 'continue-prep'); i++) {
      await new Promise((r) => setTimeout(r, 10));
      reply = await host.send(0);
    }
    await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(host.state.physicsRuntime?.diagnostics?.sg02Ready, true, 'the physics world is live after Continue');
    return host;
  } catch (error) {
    // A failed Continue must still free the lane: the next test's host claims
    // the same crowd transform columns.
    try { host.dispose(); } catch { /* teardown */ }
    throw error;
  }
}

// Real keyboard frames through the live input system: hold one key for n ticks, then release it.
const keyDown = (code) => dom({ type: 'keydown', code, pressed: true, repeat: false, shiftKey: false, blocked: false });
const keyUp = (code) => dom({ type: 'keyup', code, pressed: false });
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
async function holdKey(host, code, ticks) {
  await host.step(0, keyDown(code));
  await host.step(ticks);
  await host.step(1, keyUp(code));
}

// Two seconds from the first tick after load, one tick at a time.
async function watch(host, ticks = 120) {
  const s = host.state;
  const ship = s.entities.get(s.playerId);
  const tick0 = s.tick, pos0 = { x: ship.pos.x, z: ship.pos.z };
  let maxSpeed = speed(ship);
  const slots = new Set();
  for (let i = 0; i < ticks; i++) {
    await host.step(1);
    maxSpeed = Math.max(maxSpeed, speed(ship));
    for (const line of playerLines(s)) slots.add(slotOf(s, line.targetId));
  }
  return { maxSpeed, slots: [...slots], ticks: s.tick - tick0, moved: Math.hypot(ship.pos.x - pos0.x, ship.pos.z - pos0.z) };
}

test('Continue mid-tow on an old-shape save: the line holds the same shard, the ship is not slung, F lets go', async (t) => {
  const { envelope, saved } = await towShardAndSave();
  const host = await continueSave(t, legacyShape(envelope));
  try {
    const s = host.state;
    const ship = s.entities.get(s.playerId);
    const shards = s.entityList.filter((e) => e && e.alive !== false && e.data?.authoredBoulderId === BOULDER);
    assert.equal(shards.length, 4, 'every shard comes back as its own body');
    const lines = playerLines(s);
    assert.equal(lines.length, 1, 'the saved line is restored');
    const target = s.entities.get(lines[0].targetId);
    assert.equal(target.data.asteroidSlotId, `boulder:${BOULDER}:shard:1`, 'the line holds the shard it held at save');
    assert.ok(Math.hypot(target.pos.x - saved.towedPos.x, target.pos.z - saved.towedPos.z) < 1, 'at its saved place');
    assert.equal(s.player.tether.active, true);
    assert.equal(s.player.tether.targetId, target.id, 'the line mirror steers toward that shard');
    assert.ok(Math.abs(lines[0].restLength - saved.rest) < 1e-6, 'the saved rest length');
    const live = Math.hypot(target.pos.x - ship.pos.x, target.pos.z - ship.pos.z);
    assert.ok(Math.abs(live - saved.dist) < 1, `the saved line geometry (${live.toFixed(1)} vs ${saved.dist.toFixed(1)})`);

    const run = await watch(host);
    assert.equal(run.ticks, 120, 'two seconds of simulation ran');
    assert.deepEqual(run.slots, [`boulder:${BOULDER}:shard:1`], 'the line never holds another rock');
    assert.ok(run.maxSpeed <= saved.shipSpeed + 15,
      `no energy is injected: max ${run.maxSpeed.toFixed(1)} u/s vs ${saved.shipSpeed.toFixed(1)} u/s saved`);

    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(s) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(3);
    assert.equal(s.player.tether.active, false, 'one F tap lets go');
    assert.equal(playerLines(s).length, 0, 'no line is left on the ship');
  } finally { host.dispose(); }
});

// The missing case from the brief: a Continue from a save the test itself took (current shape,
// real cursor + F latch), then the pilot's hands on the restored hull. W and A/D must move the
// ship the crew just reloaded, and one F tap must drop the line still on it.
test('Continue from the synthetic mid-tow save: W and A/D fly the ship, one F press lets the line go', async (t) => {
  const { envelope } = await towShardAndSave();
  const host = await continueSave(t, envelope);
  try {
    const s = host.state;
    const ship = s.entities.get(s.playerId);
    assert.equal(s.player.tether.active, true, 'the saved line came back');
    assert.equal(playerLines(s).length, 1, 'the line record is on the ship');

    // D yaws right, A yaws left, read off the hull (p.rot), not an intent field.
    const rot0 = ship.rot;
    await holdKey(host, 'KeyD', 20);
    const right = wrapA(ship.rot - rot0);
    assert.ok(right > 1, `D yaws the restored hull right (${right.toFixed(2)} rad in 20 ticks)`);
    await host.step(30);
    const mid = ship.rot;
    await holdKey(host, 'KeyA', 20);
    const left = wrapA(ship.rot - mid);
    assert.ok(left < -1, `A yaws it left (${left.toFixed(2)} rad in 20 ticks)`);
    await host.step(30);

    // One F tap releases the saved line. (The along-the-nose W check below runs after the tap:
    // on the line the rope swings the hull round the shard. W on the line has its own test.)
    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(s) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(3);
    assert.equal(s.player.tether.active, false, 'one F tap lets go');
    assert.equal(playerLines(s).length, 0, 'no line is left on the ship');
    await host.step(30);

    // W thrusts along the nose the pilot just set.
    const x0 = ship.pos.x, z0 = ship.pos.z, heading = ship.rot;
    const forwardBefore = ship.vel.x * Math.cos(heading) + ship.vel.z * Math.sin(heading);
    await holdKey(host, 'KeyW', 60);
    const dx = ship.pos.x - x0, dz = ship.pos.z - z0;
    const forwardAfter = ship.vel.x * Math.cos(heading) + ship.vel.z * Math.sin(heading);
    assert.ok(Math.hypot(dx, dz) > 20, `W flies the restored hull (${Math.hypot(dx, dz).toFixed(1)} u in 60 ticks)`);
    assert.ok(forwardAfter > forwardBefore + 5,
      `W adds forward speed (${forwardBefore.toFixed(1)} -> ${forwardAfter.toFixed(1)} u/s)`);
    assert.ok(Math.abs(wrapA(Math.atan2(dz, dx) - heading)) < 0.35, `it flies along the nose the keys set (off by ${Math.abs(wrapA(Math.atan2(dz, dx) - heading)).toFixed(2)} rad, heading ${heading.toFixed(2)}, disp ${dx.toFixed(1)},${dz.toFixed(1)}, vel now ${ship.vel.x.toFixed(1)},${ship.vel.z.toFixed(1)})`);
  } finally { host.dispose(); }
});

// The pilot's first push happens with the reloaded line still on. Direction is not judged: the rope
// swings the hull round the shard, so "along the nose" is checked after release in the test above.
test('Continue mid-tow: W drives the hull while the saved line is still on', async (t) => {
  const { envelope } = await towShardAndSave();
  const host = await continueSave(t, envelope);
  try {
    const s = host.state;
    const ship = s.entities.get(s.playerId);
    const x0 = ship.pos.x, z0 = ship.pos.z, heading = ship.rot;
    const forward = () => ship.vel.x * Math.cos(heading) + ship.vel.z * Math.sin(heading);
    const before = forward();
    await holdKey(host, 'KeyW', 60);
    const moved = Math.hypot(ship.pos.x - x0, ship.pos.z - z0);
    assert.equal(s.player.tether.active, true, 'the line stayed on through the push');
    assert.ok(moved > 20, `W flies the restored hull on its line (${moved.toFixed(1)} u in 60 ticks)`);
    assert.ok(forward() > before + 5,
      `W adds forward speed on the line (${before.toFixed(1)} -> ${forward().toFixed(1)} u/s)`);
  } finally { host.dispose(); }
});

test('Continue when the towed shard did not come back: the line is cut cleanly, never re-bound', async (t) => {
  const { envelope, saved } = await towShardAndSave();
  const host = await continueSave(t, legacyShape(envelope, { dropSavedId: saved.savedTowedId }));
  try {
    const s = host.state;
    assert.equal(playerLines(s).length, 0, 'no line record on the ship');
    assert.equal(s.player.tether.active, false, 'the line mirror is inactive');
    const physicsLines = physicsLinesFromPlayer(host);
    if (physicsLines != null) assert.equal(physicsLines, 0, 'no physics joint on the ship');
    const run = await watch(host);
    assert.equal(run.ticks, 120);
    assert.equal(run.slots.length, 0, 'nothing is towed');
    assert.ok(run.maxSpeed <= saved.shipSpeed + 15, `the ship is not slung: max ${run.maxSpeed.toFixed(1)} u/s`);
  } finally { host.dispose(); }
});

test('Continue mid-tow on an ordinary persistent rock: a nearby lookalike decoy does not steal the line', async (t) => {
  const { envelope, saved } = await towOrdinaryAndSave();
  const host = await continueSave(t, envelope);
  try {
    const s = host.state;
    const ship = s.entities.get(s.playerId);
    const rocks = s.entityList.filter((e) => e && e.alive !== false && e.data?.fieldId === ORDINARY_FIELD);
    assert.equal(rocks.length, 2, 'both ordinary rocks come back as their own bodies');
    assert.deepEqual(rocks.map((e) => e.data.asteroidSlotId).sort(),
      [ORDINARY_DECOY_SLOT, ORDINARY_TOWED_SLOT], 'each rock keeps its own slot');
    const decoy = rocks.find((e) => e.data.asteroidSlotId === ORDINARY_DECOY_SLOT);
    assert.ok(!decoy.data.authoredBoulderId && !decoy.data.isChunk && !decoy.data.fractured,
      'the decoy is an ordinary rock, not a fractured shard');
    assert.ok(Math.hypot(decoy.pos.x - saved.decoyPos.x, decoy.pos.z - saved.decoyPos.z) < 1,
      'the decoy comes back at its own saved place, still nearby');

    const lines = playerLines(s);
    assert.equal(lines.length, 1, 'the saved line is restored');
    const target = s.entities.get(lines[0].targetId);
    assert.equal(target.data.asteroidSlotId, ORDINARY_TOWED_SLOT,
      'the line holds the towed ordinary rock, not the first-listed decoy');
    assert.notEqual(target.data.asteroidSlotId, decoy.data.asteroidSlotId);
    assert.ok(Math.hypot(target.pos.x - saved.towedPos.x, target.pos.z - saved.towedPos.z) < 1, 'at its saved place');
    assert.equal(s.player.tether.active, true);
    assert.equal(s.player.tether.targetId, target.id, 'the line mirror steers toward that rock');
    assert.ok(Math.abs(lines[0].restLength - saved.rest) < 1e-6, 'the saved rest length');
    const live = Math.hypot(target.pos.x - ship.pos.x, target.pos.z - ship.pos.z);
    assert.ok(Math.abs(live - saved.dist) < 1, `the saved line geometry (${live.toFixed(1)} vs ${saved.dist.toFixed(1)})`);

    const run = await watch(host);
    assert.equal(run.ticks, 120, 'two seconds of simulation ran');
    assert.deepEqual(run.slots, [ORDINARY_TOWED_SLOT], 'the line never slips onto the decoy');
    assert.ok(run.maxSpeed <= saved.shipSpeed + 15,
      `no energy is injected: max ${run.maxSpeed.toFixed(1)} u/s vs ${saved.shipSpeed.toFixed(1)} u/s saved`);

    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(s) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(3);
    assert.equal(s.player.tether.active, false, 'one F tap lets go');
    assert.equal(playerLines(s).length, 0, 'no line is left on the ship');
  } finally { host.dispose(); }
});
