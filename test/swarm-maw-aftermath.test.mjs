// PRI-11c — what the Maw leaves. The round-five champion's wreckage seats in clear space
// (ballast at fight start, chunks at the death), the jaw stays through round
// six under the arena's ordinary lifetime, and thrown chunks bowl the Brood through the
// room's existing thrown-body law. Every case drives the real owners with a real seed —
// the blocked and packed rooms below are the ones the old code got wrong.
import test from 'node:test';
import assert from 'node:assert/strict';

import { mining } from '../src/systems/mining.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { HAUL, haulStrength, haulBreaks } from '../src/data/haul.js';
import { reserveFracture, livePiecesFit, observeFracturePiece, PHYSICAL_BREAKUP_LAW } from '../src/systems/hullFracture.js';
import { entityLocalPointToWorld } from '../src/combat/geometry.js';
import { createSimulation } from '../src/core/sim.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import {
  spawnSwarmCapitalBallast,
  capitalBossBallastPosition,
} from '../src/missions/capitalBossSpawn.js';
import { swarmArena, SWARM_WRECK_KEEP } from '../src/systems/swarmArena.js';
import { sweptDiscsOverlap } from '../src/systems/swarmSafety.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { SWARM_MAW_OFFCUT, SWARM_MAW_OFFCUT_TAG } from '../src/data/swarmMawOffcut.js';
const SEED = 4242;
const DT = 1 / 60;
// Use the first Maw unless a case explicitly fields one on another round.
const OFFCUT_WAVE = 5;
const FIGHT_ID = `swarm:w${OFFCUT_WAVE}:iron_maw`;
const MAW = requireCapitalBossEncounter('capital_boss_hulk');

function fightFixture(t, { seed = SEED, live = false } = {}) {
  let sim;
  const helpers = {
    routeCombatDamage(packet) { return packet; },
    // The minimal spawn port — the same shape helpers.spawnEntity has under the registry.
    spawnEntity(spec) {
      const { state } = sim;
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  sim = createSimulation({ seed, systems: [...(live ? [combat, tetherGameplay, mining] : []), createProductionCapitalBossEncounters()], helpers });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    arenaId: 'helios_core', phase: 'active', wave: 5, telemetry: {} };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -250, z: 0 },
    vel: { x: 0, z: 0 }, radius: 8, mass: 40, hull: 100, hullMax: 100, collides: true });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 28, mass: 420, hull: 680, hullMax: 680, collides: true,
    data: { isCapitalBoss: true, scanLabel: "Dreadnought 'Iron Maw'" } });
  const owner = sim.registry.get('capitalBossEncounters');
  const start = (fightId = FIGHT_ID, encounterId = MAW.id) =>
    owner.start({ encounterId, fightId, bossId: boss.id, targetId: player.id });
  const killBoss = () => sim.bus.emit('entity:killed', { id: boss.id });
  return { sim, state, player, boss, owner, helpers, start, killBoss };
}

// --- the ballast beat (F9) ---------------------------------------------------------------

test('ballast seats on the authored offsets when the room is clear', (t) => {
  const h = fightFixture(t);
  const ledger = {};
  const ids = spawnSwarmCapitalBallast({ state: h.state, fightId: FIGHT_ID,
    encounter: MAW, boss: h.boss, ledger, spawnEntity: h.helpers.spawnEntity });
  assert.equal(ids.length, 3, 'the Maw fields three KEEL BALLAST actors');
  for (let i = 0; i < ids.length; i++) {
    const authored = capitalBossBallastPosition(MAW, { pos: h.boss.pos, rot: 0 }, i);
    const b = h.state.entities.get(ids[i]);
    assert.equal(b.pos.x, authored.x, `slot ${i} keeps its authored seat`);
    assert.equal(b.pos.z, authored.z);
  }
});

test('a blocked authored offset seats clear of the bank instead of inside it', (t) => {
  const h = fightFixture(t);
  const authored = capitalBossBallastPosition(MAW, { pos: h.boss.pos, rot: 0 }, 0);
  const bank = h.sim.spawn({ type: 'asteroid', pos: { x: authored.x, z: authored.z },
    vel: { x: 0, z: 0 }, radius: 34, mass: 500, hull: 500, collides: true });
  const ids = spawnSwarmCapitalBallast({ state: h.state, fightId: FIGHT_ID,
    encounter: MAW, boss: h.boss, ledger: {}, spawnEntity: h.helpers.spawnEntity });
  assert.equal(ids.length, 3, 'a blocked seat steps aside, it is not lost');
  for (const id of ids) {
    const b = h.state.entities.get(id);
    const d = Math.hypot(b.pos.x - bank.pos.x, b.pos.z - bank.pos.z);
    assert.ok(d >= b.radius + bank.radius + 8 - 1e-6,
      `ballast ${id} keeps the clearance rule off the bank (${d})`);
  }
  // And it stays local: the reseated piece is still beside its authored slot.
  const moved = h.state.entities.get(ids[0]);
  assert.ok(Math.hypot(moved.pos.x - authored.x, moved.pos.z - authored.z) <= 160,
    'the seat walks to the nearest clear spot, not across the room');
});

test('a packed room spends the authored slots once — and never inside the pilot', (t) => {
  const h = fightFixture(t);
  h.sim.spawn({ type: 'station', pos: { x: h.boss.pos.x, z: h.boss.pos.z },
    vel: { x: 0, z: 0 }, radius: 2000, mass: 1e6, hull: 1000, collides: true });
  const ledger = {};
  const ids = spawnSwarmCapitalBallast({ state: h.state, fightId: FIGHT_ID,
    encounter: MAW, boss: h.boss, ledger, spawnEntity: h.helpers.spawnEntity });
  assert.deepEqual(ids, []);
  assert.equal(Object.keys(ledger).length, 3);
  for (const slot of Object.values(ledger)) {
    assert.equal(slot.state, 'unplaced');
    assert.equal(slot.entityId, null);
  }
  // The tombstone is durable: removing the wall cannot mint the actors back.
  assert.deepEqual(spawnSwarmCapitalBallast({ state: h.state, fightId: FIGHT_ID,
    encounter: MAW, boss: h.boss, ledger, spawnEntity: h.helpers.spawnEntity }), []);
});

test('the real fight start seats ballast clear — and a second start mints nothing', (t) => {
  const h = fightFixture(t);
  const authored = capitalBossBallastPosition(MAW, { pos: h.boss.pos, rot: 0 }, 1);
  const bank = h.sim.spawn({ type: 'asteroid', pos: { x: authored.x, z: authored.z },
    vel: { x: 0, z: 0 }, radius: 40, mass: 500, hull: 500, collides: true });
  h.start();
  const ballast = h.state.entityList.filter((e) => e.data && e.data.physicalRole === 'throw_mass');
  assert.equal(ballast.length, 3);
  for (const b of ballast) {
    assert.equal(sweptDiscsOverlap(b.pos, b.radius, bank, { clearance: 8 }), false,
      'ballast never lands inside the pilot\'s immediate flight path');
  }
  const count = h.state.entityList.length;
  h.start();
  assert.equal(h.state.entityList.length, count, 'the ledger keeps re-starts idempotent');
});

// --- the wreck scatter (F10) -------------------------------------------------------------

test('the fallen champion seats its chunks clear of the death site\'s furniture', (t) => {
  const h = fightFixture(t);
  // A bank parked exactly where the hull dies: every authored scatter seat sits inside it.
  const bank = h.sim.spawn({ type: 'station', pos: { x: h.boss.pos.x, z: h.boss.pos.z },
    vel: { x: 0, z: 0 }, radius: 90, mass: 1e6, hull: 1000, collides: true });
  h.start();
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.ok(Array.isArray(record.swarmAmmoChunks));
  assert.ok(record.swarmAmmoChunks.length >= 1, 'the search finds seats outside the bank');
  for (const id of record.swarmAmmoChunks) {
    const c = h.state.entities.get(id);
    assert.equal(sweptDiscsOverlap(c.pos, c.radius, bank,
      { velocity: c.vel, clearance: 4 }), false, `chunk ${id} seated clear of the bank`);
    assert.ok(Math.hypot(c.pos.x - h.boss.pos.x, c.pos.z - h.boss.pos.z) <= 64 + 160 + 1,
      'a reseated chunk stays at the death site, not across the room');
  }
});

test('the keel opens across a gap when the original split would hit the banks', t => {
  const h = fightFixture(t);
  const banks = [-138, 138].map(z => h.sim.spawn({ type: 'station', pos: { x: 0, z },
    vel: { x: 0, z: 0 }, radius: 46, mass: 1e6, hull: 1000, collides: true }));
  h.start();
  h.killBoss();
  const { mawDeath, swarmAmmoChunks } = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(mawDeath.halves.length, 2);
  assert.equal(h.state.entities.get(swarmAmmoChunks[0]).mass, 40);
  for (const id of [...mawDeath.halves, ...swarmAmmoChunks]) {
    const piece = h.state.entities.get(id);
    for (const bank of banks) assert.ok(Math.hypot(piece.pos.x, piece.pos.z - bank.pos.z)
      >= piece.radius + bank.radius + 4, 'the entire group clears both banks');
  }
});

test('a packed death site spends slots rather than spawning inside a solid', (t) => {
  const h = fightFixture(t);
  h.sim.spawn({ type: 'station', pos: { x: h.boss.pos.x, z: h.boss.pos.z },
    vel: { x: 0, z: 0 }, radius: 2000, mass: 1e6, hull: 1000, collides: true });
  h.start();
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.deepEqual(record.swarmAmmoChunks, [], 'no seat inside the band means no spawn');
});

test('a floor full of fighter debris still leaves two halves and a usable jaw', t => {
  const h = fightFixture(t);
  h.start();
  for (let i = 0; i < PHYSICAL_BREAKUP_LAW.livePieceCap - 3; i++) {
    const piece = h.sim.spawn({ type: 'wreck', pos: { x: 800, z: 10 * i },
      radius: 3, mass: 4, hull: 10, data: { fracturePiece: true } });
    observeFracturePiece(h.state, piece);
  }
  assert.equal(reserveFracture(h.state, 1), null, 'an incidental tear-off would spend the jaw');
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(record.mawDeath.halves.length, 2);
  assert.equal(record.swarmAmmoChunks.length, 1);
  assert.equal(h.state.entities.get(record.swarmAmmoChunks[0]).mass, SWARM_MAW_OFFCUT.mass);
  assert.equal(livePiecesFit(h.state, 1), false, 'the physical cap still holds');
});

test('the jaw can stay inside a ring of stones while both halves drift apart outside', t => {
  const h = fightFixture(t);
  h.start();
  const stones = [84, 220].flatMap(r => Array.from({ length: r === 84 ? 16 : 48 }, (_, i) => {
    const angle = i * Math.PI / (r === 84 ? 8 : 24);
    return h.sim.spawn({ type: 'asteroid', pos: { x: r * Math.cos(angle), z: r * Math.sin(angle) },
      vel: { x: 0, z: 0 }, radius: 10, mass: 45, hull: 80, collides: true });
  }));
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(record.mawDeath.halves.length, 2);
  const jaw = h.state.entities.get(record.swarmAmmoChunks[0]);
  assert.ok(Math.hypot(jaw.pos.x, jaw.pos.z) < 48);
  for (const id of record.mawDeath.halves) {
    const half = h.state.entities.get(id);
    assert.ok(Math.hypot(half.pos.x, half.pos.z) > 120);
    for (const rock of stones) assert.ok(!sweptDiscsOverlap(half.pos, half.radius, rock,
      { velocity: half.vel, clearance: 4 }));
  }
});

test('a narrow lane still kicks the two halves apart when the loose plates would hit the walls', t => {
  const h = fightFixture(t);
  h.player.pos.x = 0;
  h.player.pos.z = 500;
  h.start();
  for (const x of [-240, 240]) h.sim.spawn({ type: 'station', pos: { x, z: 0 },
    vel: { x: 0, z: 0 }, radius: 190, mass: 1e6, hull: 1000, collides: true });
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(record.swarmAmmoChunks.length, 1);
  const [a, b] = record.mawDeath.halves.map(id => h.state.entities.get(id));
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const speed = ((b.vel.x - a.vel.x) * dx + (b.vel.z - a.vel.z) * dz) / Math.hypot(dx, dz);
  assert.ok(Math.abs(speed - 140) < 1e-6, 'the admitted halves receive the full separation kick');
  assert.ok(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap - 3));
});

test('a corner leaves a slow jaw between the halves when the only clear lane is off centre', t => {
  const h = fightFixture(t);
  Object.assign(h.player.pos, { x: 0, z: 550 });
  h.boss.rot = Math.PI / 12;
  h.start();
  // The boss fits between the two banks. A half at its centre does not.
  // The ends close the extra space available farther down either bank.
  const banks = [[-434, 0, 350], [386, 0, 350], [0, 205, 38], [0, -205, 38]]
    .map(([x, z, radius]) => h.sim.spawn({ type: 'station', pos: { x, z }, radius,
      vel: { x: 0, z: 0 }, mass: 1e6, hull: 1000, collides: true }));
  const spent = reserveFracture(h.state, 9);
  assert.ok(spent);
  try {
    h.killBoss();
    const { mawDeath, swarmAmmoChunks } = h.state.capitalBossEncounters.fights[FIGHT_ID];
    assert.equal(mawDeath.halves.length, 2);
    assert.equal(swarmAmmoChunks.length, 1);
    const [port, starboard, jaw] = [...mawDeath.halves, ...swarmAmmoChunks].map(id => h.state.entities.get(id));
    assert.equal(jaw.mass, 40);
    assert.ok(jaw.pos.x < 0 && Math.abs(jaw.pos.x) <= h.boss.radius * 1.5);
    assert.ok(Math.hypot(jaw.vel.x, jaw.vel.z) < 1e-6);
    assert.ok(Math.abs(starboard.vel.z - port.vel.z - 140) < 1e-6);
    for (const p of [port, starboard, jaw]) {
      for (const b of banks) assert.equal(sweptDiscsOverlap(p.pos, p.radius, b,
        { velocity: p.vel, clearance: 4 }), false, 'the final kick clears the bank');
    }
  } finally { spent.cancel(); }
});

test('three free bodies keep the whole Maw break and leave the spare plating on the halves', t => {
  const h = fightFixture(t, { live: true });
  h.start();
  const spent = reserveFracture(h.state, 9);
  assert.ok(spent);
  h.boss.vel.x = 11;
  h.sim.registry.get('combat').kill(h.boss, h.player.id);
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(record.mawDeath.halves.length, 2);
  assert.equal(record.swarmAmmoChunks.length, 1);
  const parts = [...record.mawDeath.halves, ...record.swarmAmmoChunks].map(id => h.state.entities.get(id));
  assert.equal(parts[2].data.fractureVisual.partId, 'maw_jaw');
  assert.equal(parts[2].mass, 40);
  assert.equal(parts[0].mass, parts[1].mass);
  assert.ok(Math.abs(parts.reduce((sum, p) => sum + p.mass, 0) - h.boss.mass) < 1e-6);
  assert.ok(Math.abs(parts.reduce((sum, p) => sum + p.mass * (p.vel.x - 11), 0)) < 1e-6);
  assert.equal(reserveFracture(h.state, 1), null, 'the break used exactly the three free slots');
  spent.cancel();
  assert.ok(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap - 3));
});

test('a crowded Maw death pays all scrap without publishing a partial hull or chunks', t => {
  const h = fightFixture(t, { live: true });
  h.start();
  h.boss.data.lastThrowerId = h.player.id;
  const full = reserveFracture(h.state, 10); // space for two generic plates, never a full Maw
  assert.ok(full);
  let reason;
  h.sim.bus.on('entity:killed', event => { if (event.id === h.boss.id) reason = event.swarmBreak?.reason; });
  h.sim.registry.get('combat').kill(h.boss, h.player.id);
  assert.equal(reason, 'step budget');
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.equal(h.boss.alive, false);
  assert.deepEqual(record.swarmAmmoChunks, []);
  assert.deepEqual(record.mawDeath.halves, []);
  assert.equal(record.mawDeath.scrap.length, 60);
  const wrecks = h.state.entityList.filter(e => e.type === 'wreck' && e.alive);
  assert.equal(wrecks.length, 1);
  assert.equal(wrecks[0].mass, h.boss.mass);
  assert.equal(wrecks[0].data.lastThrowerId, h.player.id);
  full.cancel();
  assert.ok(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap));
});

test('a live rope tears the radial plate under the lug even after the pilot crosses the bow', t => {
  const h = fightFixture(t, { live: true });
  h.start();
  const { boss, state, sim, player } = h;
  const owner = sim.registry.get('combat');
  sim.helpers.combatPhysics = {
    createAttachment() { return { id: 1 }; },
    cutAttachment() { return true; }, getAttachmentTelemetry() { return null; },
  };
  h.owner.update(DT, state);
  const world = entityLocalPointToWorld(boss, { x: 10, z: 0 });
  const latch = owner.kernel.attachments.create({ defId: 'tether_standard',
    ownerId: player.id, targetId: boss.id, targetWorld: world });
  assert.ok(latch.ok, latch.reason);
  const plate = boss.data.armorPlates[0];
  const held = reserveFracture(state, 12);
  assert.ok(held);
  const pull = () => sim.bus.emit('tether:whipImpact', { targetId: boss.id, rating: 'crushing' });
  for (let n = 0; n < 5; n++) pull();
  assert.equal(plate.intact, true);
  assert.equal(latch.attachment.targetId, boss.id);
  held.cancel();
  pull();
  assert.equal(plate.intact, false);
  assert.equal(latch.attachment.targetId, plate.detachedEntityId);
  const torn = state.entities.get(plate.detachedEntityId);
  const anchor = entityLocalPointToWorld(torn, latch.attachment.targetAnchorLocal);
  assert.ok(Math.hypot(anchor.x - world.x, anchor.z - world.z) < 1e-6);
});

test('the Maw splits under a live line on its rotated port side with no extra mass', t => {
  const h = fightFixture(t, { live: true });
  h.start();
  const { boss, state, sim, player } = h;
  boss.rot = Math.PI / 2;
  boss.angVel = 0.4;
  boss.vel.x = 6;
  boss.data.lastThrowerId = player.id;
  const owner = sim.registry.get('combat');
  sim.helpers.combatPhysics = {
    createAttachment() { return { id: 1 }; },
    cutAttachment() { return true; }, getAttachmentTelemetry() { return null; },
  };
  const world = entityLocalPointToWorld(boss, { x: 3, z: -7 });
  const latch = owner.kernel.attachments.create({ defId: 'tether_standard',
    ownerId: player.id, targetId: boss.id, targetWorld: world });
  assert.ok(latch.ok, latch.reason);
  owner.kill(boss, player.id);
  const record = state.capitalBossEncounters.fights[FIGHT_ID];
  const { halves, scrap } = record.mawDeath;
  assert.equal(halves.length, 2);
  assert.equal(scrap.length, 60);
  assert.equal(latch.attachment.targetId, halves[0]);
  const anchor = entityLocalPointToWorld(state.entities.get(halves[0]), latch.attachment.targetAnchorLocal);
  assert.ok(Math.hypot(anchor.x - world.x, anchor.z - world.z) < 1e-6);
  const group = [...halves, ...record.swarmAmmoChunks].map(id => state.entities.get(id));
  assert.ok(group.every(p => p.data.lastThrowerId === player.id));
  const sum = fn => group.reduce((n, p) => n + fn(p), 0);
  assert.ok(Math.abs(sum(p => p.mass) - boss.mass) < 1e-6);
  const [a, b] = halves.map(id => state.entities.get(id));
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const opening = ((b.vel.x - a.vel.x) * dx + (b.vel.z - a.vel.z) * dz) / Math.hypot(dx, dz);
  assert.ok(Math.abs(opening - 140) < 1e-6, 'the spinning deck opens at the same rate');
  for (const k of ['x', 'z']) {
    assert.ok(Math.abs(sum(p => p.mass * (p.pos[k] - boss.pos[k]))) < 1e-6);
    assert.ok(Math.abs(sum(p => p.mass * (p.vel[k] - boss.vel[k]))) < 1e-6,
      `the halves, jaw and loose plates conserve ${k} momentum`);
  }
  const angular = sum(p => p.physicsBody.inertiaY * p.angVel
    + p.mass * (p.pos.x * p.vel.z - p.pos.z * p.vel.x));
  const inertia = boss.physicsBody?.inertiaY ?? 0.5 * boss.mass * boss.radius ** 2;
  assert.ok(Math.abs(angular - inertia * boss.angVel) < 1e-5, 'the kick adds no torque');
  assert.ok(!livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap - group.length + 1));
});

// --- the kept offcut (F11/F12) -----------------------------------------------------------

test('the Maw leaves one jaw with a real 40-tonne body, flagged for the arena', (t) => {
  const h = fightFixture(t);
  h.start();
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
  assert.ok(record.swarmAmmoChunks.length >= 4);
  const offcut = h.state.entities.get(record.swarmAmmoChunks[0]);
  assert.ok(offcut, 'the first piece is the kept offcut');
  assert.equal(offcut.data[SWARM_MAW_OFFCUT_TAG], true);
  assert.equal(offcut.radius, SWARM_MAW_OFFCUT.radius);
  assert.equal(offcut.mass, SWARM_MAW_OFFCUT.mass);
  // The authored native body is what the massline and the room feel — radius-derived wreck
  // mass would make it far too heavy to throw.
  const body = resolvePhysicsBodySpec(offcut);
  assert.equal(body.mass, SWARM_MAW_OFFCUT.mass);
  assert.equal(body.radius, SWARM_MAW_OFFCUT.radius);
  assert.equal(offcut.data.tetherable, true);
  assert.equal(offcut.data.physicalRole, 'throw_mass');
  assert.equal(offcut.data.swarmBossChunk, true, 'an ordinary boss chunk in every other way');
  assert.equal(offcut.data.scanLabel, "Maw's jaw");
  assert.deepEqual(offcut.data.fractureVisual, { partId: 'maw_jaw', label: "Maw's jaw" });
  assert.equal(body.mass, HAUL.coreStrengthMax);
  const strength = haulStrength({ coreMass: body.mass });
  assert.equal(haulBreaks({ closing: HAUL.breakSpeed, coreSpeed: HAUL.breakSpeed, targetMass: 36, strength }), true);
  assert.equal(haulBreaks({ closing: HAUL.breakSpeed, coreSpeed: HAUL.breakSpeed, targetMass: 41, strength }), false);
  for (const id of record.swarmAmmoChunks.slice(1)) {
    const c = h.state.entities.get(id);
    assert.equal(c.data[SWARM_MAW_OFFCUT_TAG], undefined, 'only one piece is kept small');
    assert.ok(c.radius >= 14, 'the rest of the scatter is full plate');
  }
});

test('W-2 2026-12-06: a Maw felled on another round leaves its offcut too, kept through the next round', (t) => {
  const h = fightFixture(t);
  const fightId = 'swarm:w10:iron_maw';
  h.start(fightId);
  h.killBoss();
  const record = h.state.capitalBossEncounters.fights[fightId];
  assert.ok(record.swarmAmmoChunks.length >= 4);
  const offcuts = record.swarmAmmoChunks.map((id) => h.state.entities.get(id))
    .filter((c) => c.data[SWARM_MAW_OFFCUT_TAG] === true);
  assert.equal(offcuts.length, 1, 'W-2 2026-12-06: the Maw is known by its record, not by round five: exactly one offcut');
  assert.equal(offcuts[0].radius, 14, 'the jaw has room for its teeth on any round');
  assert.equal(offcuts[0].data.swarmMawOffcutKeepThroughWave, 11,
    'W-2 2026-12-06: the offcut is kept through the round after its own fight (round 10 -> 11), not a fixed round six');
});

test('the jaw comes out toward the pilot from either side and clears the pilot at close quarters', t => {
  for (const [i, x, z] of [[0, -250, 0], [1, 0, 230], [2, 235, -120], [3, 0, -100]]) {
    const h = fightFixture(t, { seed: SEED + i });
    Object.assign(h.player.pos, { x, z });
    h.boss.rot = i * 1.7;
    h.start();
    h.killBoss();
    const record = h.state.capitalBossEncounters.fights[FIGHT_ID];
    const jaw = h.state.entities.get(record.swarmAmmoChunks[0]);
    assert.ok(jaw, 'loose jaw for approach ' + i);
    assert.equal(sweptDiscsOverlap(jaw.pos, jaw.radius, h.player, { velocity: jaw.vel, clearance: 4 }), false);
    if (Math.hypot(x, z) < 120) continue;
    assert.ok(jaw.pos.x * x + jaw.pos.z * z > 0, 'seated on the near side ' + i);
    const toward = (jaw.vel.x * x + jaw.vel.z * z) / Math.hypot(x, z);
    assert.ok(toward > 45 && toward < 80, 'clear approach ' + i + ' closing at ' + toward);
  }
});

test('the pilot can aim F at the jaw and only the first catch earns its call', t => {
  const h = fightFixture(t, { live: true });
  const { state, sim, player, boss } = h;
  const calls = [];
  const say = { ...swarmJuice };
  say.init({ state, bus: sim.bus });
  t.after(() => say.destroy());
  sim.bus.on('swarm:announce', p => { if (p.kind === 'spoil') calls.push(p); });
  sim.helpers.combatPhysics = {
    createAttachment() { return { id: 1 }; },
    cutAttachment() { return true; }, getAttachmentTelemetry() { return null; },
  };
  h.start();
  sim.registry.get('combat').kill(boss, player.id);
  const record = state.capitalBossEncounters.fights[FIGHT_ID];
  const jaw = state.entities.get(record.swarmAmmoChunks[0]);
  const catchJaw = { sourceId: player.id, targetId: jaw.id };
  sim.bus.emit('tether:latched', { ...catchJaw, targetId: record.mawDeath.halves[0] });
  sim.bus.emit('tether:latched', { ...catchJaw, sourceId: boss.id });
  assert.deepEqual(calls, []);
  state.input.tetherPointer = { ...jaw.pos, active: true };
  state.input.actions = { tetherFire: true };
  sim.registry.get('tetherGameplay').update(DT, state);
  assert.equal(state.player.tether?.targetId, jaw.id);
  assert.deepEqual(calls, [{ kind: 'spoil', text: "Maw's jaw. Still warm.", count: 1 }]);
  sim.bus.emit('tether:latched', catchJaw);
  assert.equal(calls.length, 1);
  sim.bus.emit('run:started', {});
  sim.bus.emit('tether:latched', catchJaw);
  assert.equal(calls.length, 2);
});

test('the offcut holds its lifetime through round six, then releases normally', (t) => {
  const state = createGameState(SEED);
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 } };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6, telemetry: {} };
  swarmArena.init({ state, bus, helpers });
  t.after(() => swarmArena.destroy());
  // A room at the cap: the furthest ordinary wreck is the release candidate, and the
  // flagged offcut sits furthest of all — exactly what the old cull would drop first.
  for (let i = 0; i < SWARM_WRECK_KEEP + 1; i++) {
    helpers.spawnEntity({ type: 'wreck', pos: { x: 100 + i, z: 0 }, vel: { x: 0, z: 0 },
      radius: 12, mass: 90, collides: true, data: {} });
  }
  const offcut = helpers.spawnEntity({ type: 'wreck', pos: { x: 5000, z: 0 },
    vel: { x: 0, z: 0 }, radius: 7, mass: 35, collides: true,
    data: { [SWARM_MAW_OFFCUT_TAG]: true, swarmBossChunk: true } });
  swarmArena._cullWrecks(6);
  assert.ok(!Number.isFinite(offcut.data.despawnAt), 'kept through the round-six plan');
  const marked = state.entityList.filter((e) => e.type === 'wreck'
    && e !== offcut && Number.isFinite(e.data && e.data.despawnAt));
  assert.equal(marked.length, 1, 'the cap still releases the furthest ordinary wreck');
  swarmArena._cullWrecks(7);
  assert.ok(Number.isFinite(offcut.data.despawnAt),
    'once the window closes it releases through the same deadline as every wreck');
});

// --- chunk bowling (F31) -----------------------------------------------------------------

function bossChunk(state, id, pos, vel) {
  const chunk = { id, alive: true, type: 'wreck', collides: true,
    pos: { x: pos.x, z: pos.z }, vel: { x: vel.x, z: vel.z },
    radius: 16, mass: 120,
    data: { swarmBossChunk: true, physicalRole: 'throw_mass', tetherable: true } };
  state.entities.set(chunk.id, chunk);
  state.entityList.push(chunk);
  state.entityIndex.wrecks.push(chunk);
  return chunk;
}

function firstAlive(bodies) {
  for (let i = 0; i < bodies.alive.length; i++) if (bodies.alive[i]) return i;
  return -1;
}

function stepN(engine, state, n) {
  for (let s = 0; s < n; s++) {
    state.simTime += DT;
    state.tick += 1;
    engine.step(state);
  }
}

// --- the seed stays the seed --------------------------------------------------------------

test('the aftermath is deterministic: same seed, same wreckage', (t) => {
  const a = fightFixture(t);
  const b = fightFixture(t);
  a.start();
  b.start();
  a.killBoss();
  b.killBoss();
  const poses = (h) => h.state.capitalBossEncounters.fights[FIGHT_ID].swarmAmmoChunks
    .map((id) => { const e = h.state.entities.get(id); return [e.pos.x, e.pos.z]; });
  assert.deepEqual(poses(a), poses(b), 'same seed → same seats, same count');
});
