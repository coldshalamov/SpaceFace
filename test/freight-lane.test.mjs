import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { buildStepSpatialQuery, hasStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { CRYO_ARENA_ID } from '../src/systems/cryoDriftArena.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  FREIGHT_FIRST_DEPART_S,
  FREIGHT_PERIOD_S,
  FREIGHT_DEBUT_WAVE,
  FREIGHT_WARN_LEAD_S,
  FREIGHT_STRING_COUNT,
  FREIGHT_SPACING_WU,
  FREIGHT_SPEED_WU_S,
  FREIGHT_CONTAINER_MASS_T,
  FREIGHT_HEAVY_HULL_FRACTION,
  FREIGHT_PLAYER_HULL_FRACTION,
  FREIGHT_SHOVE_WU_S,
  FREIGHT_HOLD_TICKS,
  FREIGHT_CLAMP_FORCE,
} from '../src/systems/freightLane.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { makeFields } from './helpers/cryoFields.mjs';

const DT = 1 / 60;

function boot({ wave = FREIGHT_DEBUT_WAVE, published = false, beforeUpdate = null } = {}) {
  const state = createGameState(7);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit: rawBus.emit.bind(rawBus),
  };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const fields = makeFields();
  const ctx = { state, bus, helpers, registry: { get: (name) => name === 'fields' ? fields : null } };
  survivalArena.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  run.arenaId = FOUNDRY_ARENA_ID;
  run.wave = wave;
  run.phase = 'wave_intro';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  // PIT-01: the lane debuts on 'Mind the Gap' — the harness rides its first legal round.
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave }) });
  const kernel = getCombatKernel(ctx);
  const events = { warnings: [], departures: [], clears: [], contacts: [], released: [], retired: [], kills: [], horn: [], alerts: [] };
  bus.on('freight:warning', (p) => events.warnings.push({ ...p }));
  bus.on('alert', (p) => events.alerts.push({ ...p }));
  bus.on('freight:departed', (p) => events.departures.push({ ...p }));
  bus.on('freight:clear', (p) => events.clears.push({ ...p }));
  bus.on('freight:contact', (p) => events.contacts.push({ ...p }));
  bus.on('freight:released', (p) => events.released.push({ ...p }));
  bus.on('entity:retired', (p) => events.retired.push({ ...p }));
  bus.on('entity:killed', (p) => events.kills.push({ ...p }));
  bus.on('audio:cue', (p) => { if (p && p.id === 'sfx_hauler_foghorn') events.horn.push({ ...p }); });

  const impulses = new Map();
  function tick() {
    state.tick += 1;
    state.simTime = state.tick / 60;
    kernel.prePhysics(DT);
    // Published variants publish the step grid after the real roster is in
    // place, stage same-step motion, then refit before the freight consumer
    // runs inside survivalArena.update — the live-route order core uses.
    if (published) {
      buildStepSpatialQuery(state);
      assert.equal(hasStepSpatialQuery(state), true, 'step grid published after the real roster is in place');
    }
    if (beforeUpdate) beforeUpdate();
    if (published) syncStepSpatialQuery(state, DT);
    survivalArena.update(DT, state);
    // Headless integrator: the SG-02 owner would apply the mirrored velocity and the
    // queued impulses; here we do both and keep receipts for the assertions.
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (e && e.alive !== false && cmd && cmd.control && e.data && e.data.freightString != null) {
        // Stand-in for the dynamic body owner: integrate the servo force it would apply.
        const m = Math.max(1, e.mass || 1);
        e.vel.x += (cmd.control.force.x / m) * DT;
        e.vel.z += (cmd.control.force.z / m) * DT;
      }
      if (e && e.alive !== false && e.data && e.data.freightString != null) {
        e.pos.x += (e.vel && e.vel.x || 0) * DT;
        e.pos.z += (e.vel && e.vel.z || 0) * DT;
      }
      if (cmd && cmd.impulses && cmd.impulses.length) {
        const mass = Math.max(1, e.mass || (e.physicsBody && e.physicsBody.mass) || 1);
        for (const imp of cmd.impulses) {
          (impulses.get(e.id) || impulses.set(e.id, []).get(e.id)).push({ x: imp.x, z: imp.z });
          if (e.vel) { e.vel.x += imp.x / mass; e.vel.z += imp.z / mass; }
        }
      }
    }
  }

  function tickUntil(simTime, maxTicks = 20000) {
    let n = 0;
    while (state.simTime < simTime && n++ < maxTicks) tick();
    assert.ok(n < maxTicks, `tickUntil(${simTime}) exceeded ${maxTicks} ticks`);
  }

  function tickN(n) { for (let i = 0; i < n; i++) tick(); }

  function spawn(spec) {
    return helpers.spawnEntity({ type: 'ship', team: 2, ...spec });
  }

  function freightMembers() {
    return state.entityList.filter((e) => e && e.alive !== false && e.data && e.data.freightString != null);
  }

  return { state, ctx, bus, kernel, events, helpers, tick, tickN, tickUntil, spawn, freightMembers, impulses,
    destroy() { survivalArena.destroy(); kernel.dispose(); } };
}

test('the lane holds its debut: rounds 1–3 run no traffic, round 4 departs at 20 s', () => {
  for (const wave of [1, 2, 3]) {
    const h = boot({ wave });
    try {
      h.tickUntil(65);
      assert.equal(h.events.warnings.length, 0, `round ${wave} lights no lane warning`);
      assert.equal(h.events.departures.length, 0, `round ${wave} sends no string`);
      assert.equal(h.events.horn.length, 0, `round ${wave} never sounds the horn`);
      assert.equal(h.events.alerts.filter(a => a && typeof a.key === 'string' && a.key.startsWith('freight:')).length, 0,
        `round ${wave} raises no HUD cue`);
      assert.equal(h.freightMembers().length, 0, `round ${wave} fields no containers`);
    } finally { h.destroy(); }
  }
  const h = boot({ wave: FREIGHT_DEBUT_WAVE });
  try {
    h.tickUntil(21);
    assert.equal(h.events.departures.length, 1, 'the debut round departs its first string at 20 s');
  } finally { h.destroy(); }
});

test('Rush Hour sounds each warning at the mouth where the lead car enters', () => {
  const h = boot({ wave: 16 });
  try {
    h.bus.emit('freight:rushRequested', { wave: 16, firstDepartS: 8, periodS: 20, alternateDir: true });
    h.tickUntil(30);
    const { departures, warnings, horn } = h.events;
    assert.deepEqual(departures.map(d => d.dir), [1, -1]);
    assert.equal(horn.length, departures.length);
    for (const [i, departure] of departures.entries()) {
      assert.equal(warnings[i].dir, departure.dir);
      const { x, z } = departure.members[0];
      assert.deepEqual(horn[i].position, { x, z });
    }
  } finally { h.destroy(); }
});

test('freight timetable: warning exactly 3 s before departure, first string at 20 s, then every 40 s', () => {
  const h = boot();
  try {
    h.tickUntil(62);
    assert.equal(h.events.warnings.length, 2, 'two warnings inside 62 s of installed room');
    assert.equal(h.events.departures.length, 2, 'two strings departed');
    const w0 = h.events.warnings[0];
    assert.ok(Math.abs(w0.departAt - w0.t - FREIGHT_WARN_LEAD_S) < 0.05,
      `warning leads departure by ${FREIGHT_WARN_LEAD_S} s (got ${w0.departAt - w0.t})`);
    assert.ok(Math.abs(w0.departAt - FREIGHT_FIRST_DEPART_S) < 0.05, 'first departure at +20 s');
    assert.ok(Math.abs(h.events.departures[1].t - h.events.departures[0].t - FREIGHT_PERIOD_S) < 0.05,
      'second string 40 s after the first');
    assert.equal(w0.blinkHz, 2, 'warning carries the authored 2 Hz blink truth');
    assert.equal(w0.x0, -400); assert.equal(w0.x1, 400);
    assert.equal(h.events.horn.length, 2, 'the foghorn plays at each warning');
    // C01 — the warning also raises ONE short HUD cue through the one-voice floor, so a muted
    // or off-lane pilot still gets told; the amber lights ride the same freight:warning event.
    const cues = h.events.alerts.filter(a => a && typeof a.key === 'string' && a.key.startsWith('freight:'));
    assert.equal(cues.length, 2, 'each warning raises exactly one HUD cue through the one-voice floor');
    assert.match(cues[0].text || '', /freight/i);
    assert.match(cues[0].text || '', /lane/i);
    assert.ok((cues[0].ttl || 0) >= FREIGHT_WARN_LEAD_S, 'the cue outlives the amber blink lead');
    assert.ok(Math.abs(h.events.horn[0].position.x - w0.x0) < 1e-9, 'the horn sounds at the west end');
    // Five containers, 30 WU apart, at 140 WU/s on the rail.
    const members = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex);
    assert.equal(members.length, FREIGHT_STRING_COUNT);
    for (let i = 1; i < members.length; i++) {
      const gap = members[i - 1].pos.x - members[i].pos.x;
      assert.ok(Math.abs(gap - FREIGHT_SPACING_WU) < 2, `member ${i} spacing ~30 WU (got ${gap})`);
    }
    for (const m of members) {
      assert.ok(Math.abs(m.vel.x - FREIGHT_SPEED_WU_S) < 5, `member speed ~140 (got ${m.vel.x})`);
      assert.equal(m.mass, FREIGHT_CONTAINER_MASS_T);
      assert.equal(m.data.freightString != null, true);
      assert.equal(isAttachable(m, 999), true, 'a string container is latchable with the Line');
    }
  } finally { h.destroy(); }
});

test('light enemy dies on contact; kill is an environment kill without provenance', () => {
  const h = boot();
  try {
    const wasp = h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, pos: { x: -200, z: 0 } });
    h.tickUntil(23);
    assert.equal(wasp.alive, false, 'a 24 t hull standing in the lane is dead');
    const contact = h.events.contacts.find((c) => c.targetId === wasp.id);
    assert.ok(contact, 'freight:contact receipt exists');
    assert.equal(contact.killed, true);
    assert.equal(contact.player, false);
    assert.equal(contact.creditActorId, FOUNDRY_ARENA_ID, 'no throw provenance → the arena takes the kill');
    const kill = h.events.kills.find((k) => k.id === wasp.id);
    assert.ok(kill, 'kernel published a kill receipt');
    assert.notEqual(kill.killerId, h.state.playerId, 'the arena kill is not credited to the player');
  } finally { h.destroy(); }
});

test('thrown provenance inside the 4 s window credits the crushing kill to the thrower', () => {
  const h = boot();
  try {
    const pilot = h.spawn({ mass: 20, radius: 10, hull: 100, hullMax: 100, pos: { x: -700, z: -700 } });
    h.state.playerId = pilot.id;
    const wasp = h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, pos: { x: -200, z: 0 } });
    // The pilot threw the wasp into the lane one second ago (inside thrownProvenanceS).
    h.tickUntil(21);
    recordImpulseProvenance(wasp, { tag: 'tether_release', actorId: pilot.id, appliedTick: h.state.tick });
    h.tickUntil(24);
    assert.equal(wasp.alive, false);
    const contact = h.events.contacts.find((c) => c.targetId === wasp.id);
    assert.equal(contact.creditActorId, pilot.id, 'the thrown hull is the pilot\'s kill');
  } finally { h.destroy(); }
});

test('heavy enemy loses 60% of max hull and is shoved perpendicular out of the lane', () => {
  const h = boot();
  try {
    const heavy = h.spawn({ mass: 200, radius: 14, hull: 100, hullMax: 100, pos: { x: -150, z: 3 } });
    h.tickUntil(24);
    const contact = h.events.contacts.find((c) => c.targetId === heavy.id);
    assert.ok(contact, 'the string touched the heavy hull');
    assert.ok(heavy.alive !== false && heavy.hull > 0, 'a heavy hull survives');
    assert.ok(heavy.hull <= 100 - FREIGHT_HEAVY_HULL_FRACTION * 100 + 1,
      `hull lost ~60% of max (hull now ${heavy.hull})`);
    const shoves = h.impulses.get(heavy.id) || [];
    assert.ok(shoves.length > 0, 'a shove impulse was queued');
    const imp = shoves[shoves.length - 1];
    // Lane runs +x; the exit impulse is perpendicular (z), ~120 WU/s * mass.
    assert.ok(Math.abs(imp.x) < Math.abs(imp.z) * 0.05, 'the shove is perpendicular to the lane');
    assert.ok(Math.abs(Math.abs(imp.z) / 200 - FREIGHT_SHOVE_WU_S) < 40,
      `exit speed ~120 WU/s (got ${Math.abs(imp.z) / 200})`);
  } finally { h.destroy(); }
});

test('the player loses 40% of max hull and is shoved out of the lane', () => {
  const h = boot();
  try {
    const pilot = h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, pos: { x: -100, z: -2 } });
    h.state.playerId = pilot.id;
    h.tickUntil(24);
    const contact = h.events.contacts.find((c) => c.targetId === pilot.id);
    assert.ok(contact && contact.player === true, 'the string touched the pilot');
    assert.ok(pilot.hull <= 200 - FREIGHT_PLAYER_HULL_FRACTION * 200 + 1,
      `hull lost ~40% of max (hull now ${pilot.hull})`);
    const shoves = h.impulses.get(pilot.id) || [];
    assert.ok(shoves.length > 0, 'a shove impulse was queued for the pilot');
  } finally { h.destroy(); }
});

test('a shielded player still loses exactly 40% of max hull; the shield is not the buffer', () => {
  const h = boot();
  try {
    const pilot = h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, shield: 500, shieldMax: 500, pos: { x: -100, z: -2 } });
    h.state.playerId = pilot.id;
    h.tickUntil(24);
    assert.ok(h.events.contacts.find((c) => c.targetId === pilot.id && c.player), 'the string touched the pilot');
    assert.ok(Math.abs(pilot.hull - (200 - FREIGHT_PLAYER_HULL_FRACTION * 200)) < 0.5,
      `hull lost 40% despite a full shield (hull now ${pilot.hull})`);
    assert.equal(pilot.shield, 500, 'the shield was not drained by the crush');
  } finally { h.destroy(); }
});

test('an armored heavy loses 60% of max hull; plating does not absorb the crush', () => {
  const h = boot();
  try {
    const heavy = h.spawn({ mass: 200, radius: 14, hull: 100, hullMax: 100, armorFlat: 50, armorHp: 400, shield: 300, pos: { x: -150, z: 3 } });
    h.tickUntil(24);
    assert.ok(h.events.contacts.find((c) => c.targetId === heavy.id), 'the string touched the heavy');
    assert.ok(Math.abs(heavy.hull - (100 - FREIGHT_HEAVY_HULL_FRACTION * 100)) < 0.5,
      `hull lost 60% despite armor and shield (hull now ${heavy.hull})`);
    assert.equal(heavy.armorHp, 400, 'armor HP untouched');
    assert.equal(heavy.shield, 300, 'shield untouched');
  } finally { h.destroy(); }
});

test('a shielded, armored light hull still dies', () => {
  const h = boot();
  try {
    const wasp = h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, shield: 900, armorFlat: 60, armorHp: 900, pos: { x: -200, z: 0 } });
    h.tickUntil(23);
    assert.equal(wasp.alive, false);
  } finally { h.destroy(); }
});

test('a latched container cuts loose after 0.5 s above the hold threshold', () => {
  const h = boot();
  try {
    const pilot = h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, pos: { x: -700, z: -700 } });
    h.state.playerId = pilot.id;
    h.tickUntil(21);
    const members = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex);
    assert.equal(members.length, FREIGHT_STRING_COUNT);
    const target = members[2];
    const attId = 'att_freight_test';
    h.state.combat.attachments.byId[attId] = {
      id: attId, defId: 'attachment_massline', ownerId: pilot.id, targetId: target.id,
      controllerId: pilot.id, state: 'active', createdTick: h.state.tick,
      lastTension: 0, lastImpulse: 0, lastYank: 0,
    };
    const att = h.state.combat.attachments.byId[attId];
    // Riding the string must NOT cut it loose: tension under the hold threshold.
    att.lastTension = 100;
    h.tickN(FREIGHT_HOLD_TICKS + 10);
    assert.equal(target.data.freightString != null, true, 'a slack ride stays on the string');
    assert.equal(h.events.released.length, 0);
    // Now haul on it — sustained tension over the envelope.
    att.lastTension = 1e9;
    for (let i = 0; i < FREIGHT_HOLD_TICKS + 2; i++) { att.lastReelTick = h.state.tick; h.tick(); }
    assert.equal(target.data.freightString, null, 'the container cut loose from the string');
    assert.equal(target.data.freightReleased, true);
    const rel = h.events.released.find((r) => r.entityId === target.id);
    assert.ok(rel, 'freight:released receipt exists');
    assert.equal(rel.reason, 'line_tension');
    assert.equal(rel.actorId, pilot.id);
    // The released body is still an ordinary, alive, tetherable heavy body.
    assert.equal(target.alive, true);
    assert.equal(target.mass, FREIGHT_CONTAINER_MASS_T);
    assert.equal(isAttachable(target, pilot.id), true, 'the loose container stays Line-eligible');
    // The rest of the string keeps moving and reaches the east end.
    const before = h.freightMembers().length;
    assert.equal(before, FREIGHT_STRING_COUNT - 1, 'the other four containers are still on the rail');
    h.tickUntil(30);
    assert.equal(h.freightMembers().length, 0, 'the remaining string despawns at the east end');
  } finally { h.destroy(); }
});

test('the string despawns at the east end and the lane clears', () => {
  const h = boot();
  try {
    h.tickUntil(28);
    assert.ok(h.events.departures.length >= 1);
    const clear = h.events.clears.find((c) => c.stringId === h.events.departures[0].stringId);
    assert.ok(clear, 'freight:clear fired when the last container passed');
    assert.equal(h.freightMembers().length, 0, 'no freight bodies linger east of the exit');
    const retired = h.events.retired.filter((r) => r.reason === 'freight-east-exit');
    assert.equal(retired.length, FREIGHT_STRING_COUNT, 'all five containers retired at the east exit');
  } finally { h.destroy(); }
});

test('the same seed produces identical freight outcomes', () => {
  // survivalArena is a singleton host — run the two boots sequentially and compare.
  const run1 = boot();
  for (let i = 0; i < 2400; i++) run1.tick();
  const w1 = run1.events.warnings.map((w) => [w.t, w.departAt, w.x0, w.x1]);
  const d1 = run1.events.departures.map((d) => [d.t, d.stringId, d.count]);
  const p1 = run1.freightMembers().map((m) => Math.round(m.pos.x * 100));
  run1.destroy();
  const run2 = boot();
  for (let i = 0; i < 2400; i++) run2.tick();
  const w2 = run2.events.warnings.map((w) => [w.t, w.departAt, w.x0, w.x1]);
  const d2 = run2.events.departures.map((d) => [d.t, d.stringId, d.count]);
  const p2 = run2.freightMembers().map((m) => Math.round(m.pos.x * 100));
  run2.destroy();
  assert.deepEqual(w1, w2, 'warning timetable is identical for the same seed');
  assert.deepEqual(d1, d2, 'departures are identical for the same seed');
  assert.deepEqual(p1, p2, 'container positions are bit-identical for the same seed');
});

test('orphaned freight bodies (a load mid-string) are retired when the room re-arms', () => {
  const h = boot();
  try {
    h.tickUntil(22);
    const members = h.freightMembers();
    assert.equal(members.length, FREIGHT_STRING_COUNT);
    // Simulate the director losing its records (load): a fresh install must not leave them driving nowhere.
    survivalArena._freight.arm({ arenaId: 'not_the_foundry' });
    assert.equal(h.freightMembers().length, 0, 'orphan containers retired');
  } finally { h.destroy(); }
});

function latch(h, idx = 2) {
  const pilot = h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, pos: { x: -700, z: -700 } });
  h.state.playerId = pilot.id;
  h.tickUntil(21);
  const target = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex)[idx];
  const att = {
    id: 'att_ride', defId: 'attachment_massline', ownerId: pilot.id, targetId: target.id,
    controllerId: pilot.id, state: 'active', createdTick: h.state.tick,
    lastTension: 1e9, lastImpulse: 0, lastYank: 0,
  };
  h.state.combat.attachments.byId[att.id] = att;
  return { pilot, target, att };
}

test('a cargo clamp needs half a second of uninterrupted pull, even on a strong Rope', () => {
  const h = boot();
  try {
    const { pilot, target, att } = latch(h);
    function pull(force, ticks) {
      for (let i = 0; i < ticks; i++) {
        att.lastTension = force;
        att.lastReelTick = h.state.tick;
        h.tick();
      }
    }
    pull(12000, FREIGHT_HOLD_TICKS - 1);
    pull(FREIGHT_CLAMP_FORCE, 1);
    pull(12000, FREIGHT_HOLD_TICKS - 1);
    assert.equal(h.events.released.length, 0);
    pull(12000, 1);
    assert.deepEqual(h.events.released.map(e => [e.actorId, e.entityId]), [[pilot.id, target.id]]);
  } finally { h.destroy(); }
});

test('uncoupling a middle car does not turn its neighbours into lateral impacts', () => {
  for (const published of [false, true]) {
    const h = boot({ published });
    try {
      const { target, att } = latch(h, 2);
      const stringId = target.data.freightString;
      const rider = h.spawn({ mass: 40, radius: 12, hull: 100, hullMax: 100, collides: true,
        pos: { ...target.pos }, data: { swarmFreightRider: { memberId: target.id, stringId } } });
      for (let i = 0; i < FREIGHT_HOLD_TICKS; i++) {
        att.lastReelTick = h.state.tick;
        h.tick();
      }
      assert.equal(target.data.freightReleased, true);
      h.tickN(6);
      for (const body of [target, rider]) {
        assert.equal(h.events.contacts.some(c => c.targetId === body.id), false);
        assert.equal(h.impulses.get(body.id)?.length ?? 0, 0);
      }
      assert.equal(target.vel.z, 0);
    } finally { h.destroy(); }
  }
});

test('a passive ride (huge tension, towed along the lane) never cuts the container loose in 10 s', () => {
  const h = boot();
  try {
    const { pilot, target } = latch(h);
    for (let i = 0; i < 600; i++) { pilot.vel.x = FREIGHT_SPEED_WU_S; pilot.vel.z = 0; h.tick(); if (!target.alive) break; }
    assert.equal(h.events.released.length, 0, 'riding is not hauling');
  } finally { h.destroy(); }
});

test('reeling, swinging, or hauling back against the string cuts the container loose', () => {
  for (const mode of ['reel', 'swing', 'haulback']) {
    const h = boot();
    try {
      const { pilot, target, att } = latch(h);
      for (let i = 0; i < FREIGHT_HOLD_TICKS + 2; i++) {
        if (mode === 'reel') att.lastReelTick = h.state.tick;
        else if (mode === 'swing') { pilot.vel.x = FREIGHT_SPEED_WU_S; pilot.vel.z = 90; }
        else { pilot.vel.x = -30; pilot.vel.z = 0; }
        h.tick();
      }
      assert.equal(target.data.freightString, null, `${mode} cut it loose`);
    } finally { h.destroy(); }
  }
});

test('east-end despawn releases the pilot latch; a cut-loose container is never despawned by the string', () => {
  const h = boot();
  try {
    const { pilot, target, att } = latch(h, 0);
    const cutCalls = [];
    h.helpers.combatPhysics = { cutAttachment: (r) => cutCalls.push(r.reason) };
    const loose = h.freightMembers().find((m) => m.data.freightIndex === 4);
    // Cut member 4 loose by hauling, then let the whole string run out the east end.
    const att2 = { ...att, id: 'att_haul', targetId: loose.id };
    h.state.combat.attachments.byId[att2.id] = att2;
    for (let i = 0; i < FREIGHT_HOLD_TICKS + 2; i++) { att2.lastReelTick = h.state.tick; h.tick(); }
    assert.equal(loose.data.freightReleased, true);
    h.tickUntil(34);
    assert.equal(target.alive, false, 'the latched string member despawned at the east end');
    assert.notEqual(att.state, 'active', 'its latch was cut, no orphaned tether');
    assert.ok(cutCalls.includes('freight_east_exit'), 'the physics joint was cut with the despawn');
    assert.equal(loose.alive, true, 'the cut-loose container survives the string cleanup');
    assert.ok(Math.abs(pilot.pos.x + 700) < 1e-6 && Math.abs(pilot.pos.z + 700) < 1e-6, 'the player was not snapped anywhere');
    // Re-arm (wave end) retires the string but not the loose body.
    survivalArena._freight.arm({ arenaId: 'not_the_foundry' });
    assert.equal(loose.alive, true, 'room teardown leaves the released heavy body to the wave cleanup');
  } finally { h.destroy(); }
});

// Q04 (SIM-13a): the freight contact gather uses the published step grid's
// collision footprints instead of the legacy hash cell size. Both variants
// below drive the real consumer (survivalArena -> freightLane._contactSweep)
// through the harness tick; the published variant publishes
// buildStepSpatialQuery after the real roster is in place each tick and
// syncs after the staged same-step motion, before the consumer runs. The
// staged positions are relative to the lead container at the origin, with
// container reach 20: centre (10 < 34), edge (exactly 28 = 20+8), outside
// (-29), large (centre 210 away — beyond the 160 grid cell — inside
// 20+200), no-radius fallback (exactly -24 = 20+4), a noncollider, and a
// same-string body. Spawn order is id order, so cold list order and the
// grid's id order must agree on the colliding targets.
function stagedContactRun(published) {
  let stage = null;
  const h = boot({
    published,
    beforeUpdate: () => { if (!stage) return; const fn = stage; stage = null; fn(); },
  });
  let snap;
  try {
    const park = { x: -700, z: -700 };
    const centre = h.spawn({ mass: 200, radius: 14, hull: 100, hullMax: 100, collides: true, pos: { ...park } });
    const edge = h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, collides: true, pos: { ...park } });
    const outside = h.spawn({ mass: 24, radius: 8, hull: 40, hullMax: 40, collides: true, pos: { ...park } });
    const large = h.spawn({ mass: 200, radius: 200, hull: 100, hullMax: 100, collides: true, pos: { ...park } });
    const noRadius = h.spawn({ mass: 200, hull: 100, hullMax: 100, collides: true, pos: { ...park } });
    const ghost = h.spawn({ mass: 60, radius: 10, hull: 200, hullMax: 200, collides: false, pos: { ...park } });
    h.tickUntil(21);
    const members = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex);
    assert.equal(members.length, FREIGHT_STRING_COUNT, 'the real string is on the rail');
    const lead = members[0];
    const sameString = h.spawn({
      mass: 60, radius: 10, hull: 200, hullMax: 200, collides: true, pos: { ...park },
      data: { freightString: lead.data.freightString },
    });
    const labelled = new Map([
      [centre.id, 'centre'], [edge.id, 'edge'], [outside.id, 'outside'],
      [large.id, 'large'], [noRadius.id, 'noRadius'], [ghost.id, 'ghost'],
      [sameString.id, 'sameString'],
    ]);
    const contactsBefore = h.events.contacts.length;
    const killsBefore = h.events.kills.length;
    stage = () => {
      lead.pos.x = 0; lead.pos.z = 0; lead.vel.x = 0; lead.vel.z = 0;
      for (const m of members.slice(1)) { m.pos.x = -10000; m.pos.z = 1000; m.vel.x = 0; m.vel.z = 0; }
      centre.pos.x = 10; centre.pos.z = 0;
      edge.pos.x = 28; edge.pos.z = 0;
      outside.pos.x = -29; outside.pos.z = 0;
      large.pos.x = 210; large.pos.z = 0;
      noRadius.pos.x = -24; noRadius.pos.z = 0;
      ghost.pos.x = 12; ghost.pos.z = 4;
      sameString.pos.x = 5; sameString.pos.z = 0;
    };
    const rosterBefore = h.state.entityList.map((e) => e.id);
    h.tick();
    assert.deepEqual(h.state.entityList.map((e) => e.id), rosterBefore,
      'the borrowed roster is never mutated or reordered by the gather');
    // Let the kernel publish the edge kill/receipts without a second sweep:
    // the lead is retired, the rest of the string is parked a room away.
    lead.alive = false;
    h.tick(); h.tick(); h.tick();
    const stagedContacts = h.events.contacts.slice(contactsBefore);
    const impulseCount = (e) => (h.impulses.get(e.id) || []).length;
    snap = {
      order: stagedContacts.filter((c) => labelled.has(c.targetId)).map((c) => labelled.get(c.targetId)),
      killed: Object.fromEntries(stagedContacts
        .filter((c) => labelled.has(c.targetId))
        .map((c) => [labelled.get(c.targetId), c.killed === true])),
      leadContact: stagedContacts.some((c) => c.targetId === lead.id),
      kills: h.events.kills.slice(killsBefore)
        .filter((k) => labelled.has(k.id)).map((k) => labelled.get(k.id)),
      hull: {
        centre: centre.hull, edge: edge.hull, outside: outside.hull, large: large.hull,
        noRadius: noRadius.hull, ghost: ghost.hull, sameString: sameString.hull,
      },
      alive: {
        edge: edge.alive !== false, outside: outside.alive !== false,
        large: large.alive !== false, ghost: ghost.alive !== false,
      },
      impulses: {
        centre: impulseCount(centre), outside: impulseCount(outside),
        ghost: impulseCount(ghost), sameString: impulseCount(sameString),
      },
    };
  } finally { h.destroy(); }
  return snap;
}

test('Q04: published footprint gather matches cold outcomes at centre, exact edge, and large-hull reach', () => {
  const cold = stagedContactRun(false);
  const pub = stagedContactRun(true);
  // Damage order and target identity agree on every colliding target. The
  // noncollider is the one original divergence: the cold roster scan has
  // always crushed it, the old published hash never held it — and the
  // published grid path keeps that admission.
  assert.deepEqual(pub.order, ['centre', 'edge', 'large', 'noRadius'],
    'published: centre, exact-edge, large-hull and fallback-radius contacts in id order');
  assert.deepEqual(cold.order, ['centre', 'edge', 'large', 'noRadius', 'ghost'],
    'cold: same colliding contacts in roster order, plus the legacy noncollider crush');
  assert.equal(Math.abs(pub.hull.centre - cold.hull.centre) < 0.5, true, 'centre hull loss agrees');
  assert.ok(Math.abs(pub.hull.centre - 40) < 0.5, `centre heavy loses 60% (hull ${pub.hull.centre})`);
  assert.ok(Math.abs(pub.hull.large - 40) < 0.5,
    `large hull with centre beyond a cell is crushed for 60% (hull ${pub.hull.large})`);
  assert.ok(Math.abs(pub.hull.noRadius - 40) < 0.5,
    `radius-less hull at the fallback-4 edge is crushed for 60% (hull ${pub.hull.noRadius})`);
  assert.equal(pub.alive.edge, false, 'published: exact-edge light hull dies');
  assert.equal(cold.alive.edge, false, 'cold: exact-edge light hull dies');
  assert.equal(pub.killed.edge, true, 'published: edge contact is the lethal crush');
  assert.deepEqual(pub.kills, ['edge'], 'published: only the edge hull is killed');
  assert.deepEqual(cold.kills, ['edge'], 'cold: only the edge hull is killed');
  // Just outside the disc, the same string, and the container itself are
  // untouched on both paths — the exact disc test trims the broad box.
  for (const [label, run] of [['cold', cold], ['published', pub]]) {
    assert.equal(run.hull.outside, 40, `${label}: one WU past the edge takes no damage`);
    assert.equal(run.alive.outside, true, `${label}: outside hull lives`);
    assert.equal(run.hull.sameString, 200, `${label}: same-string body is never crushed by its own string`);
    assert.equal(run.leadContact, false, `${label}: the container never crushes itself`);
    assert.equal(run.impulses.outside, 0, `${label}: outside hull is never shoved`);
    assert.equal(run.impulses.sameString, 0, `${label}: same-string body is never shoved`);
    assert.ok(run.impulses.centre > 0, `${label}: centre hull is shoved out of the lane`);
  }
  // Noncollider admission is the old published-hash contract, preserved:
  // crushed by the cold scan, invisible to the published gather.
  assert.ok(Math.abs(cold.hull.ghost - 80) < 0.5, `cold: noncollider loses 60% (hull ${cold.hull.ghost})`);
  assert.ok(cold.impulses.ghost > 0, 'cold: noncollider is shoved');
  assert.equal(pub.hull.ghost, 200, 'published: noncollider hull is untouched');
  assert.equal(pub.impulses.ghost, 0, 'published: noncollider is never shoved');
});

// Cryo also keeps seats without a string id out of the sweep. This drives
// that lane through the real freight arm (wave 12, swarm ruleset) on both
// paths: the rider seated on the lead box must be skipped entirely, while
// the control hull beside it is contacted and shoved (in Swarm an unplaced
// enemy takes the shove but no hull damage — the rider takes neither).
function cryoRiderRun(published) {
  let stage = null;
  const h = boot({
    published,
    beforeUpdate: () => { if (!stage) return; const fn = stage; stage = null; fn(); },
  });
  let snap;
  try {
    h.state.run.ruleset = SWARM_RULESET;
    survivalArena._freight.arm({
      arenaId: CRYO_ARENA_ID, wave: 12, at: { x: 0, z: 0 }, installedAt: 0, seed: 7,
    });
    assert.equal(survivalArena._freight.diagnostics().armed, true, 'the Cryo delivery lane is armed');
    const rider = h.spawn({
      mass: 200, radius: 10, hull: 100, hullMax: 100, collides: true,
      pos: { x: -700, z: -700 }, data: { swarmFreightRider: { memberId: 0 } },
    });
    const control = h.spawn({
      mass: 200, radius: 10, hull: 100, hullMax: 100, collides: true, pos: { x: -700, z: -720 },
    });
    h.tickUntil(9);
    const members = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex);
    assert.equal(members.length, FREIGHT_STRING_COUNT, 'the Cryo string departed');
    const lead = members[0];
    const laneZ = lead.pos.z;
    const contactsBefore = h.events.contacts.length;
    stage = () => {
      lead.pos.x = 0; lead.pos.z = laneZ; lead.vel.x = 0; lead.vel.z = 0;
      for (const m of members.slice(1)) { m.pos.x = -10000; m.pos.z = laneZ; m.vel.x = 0; m.vel.z = 0; }
      rider.pos.x = 10; rider.pos.z = laneZ;
      control.pos.x = 15; control.pos.z = laneZ + 3;
    };
    const rosterBefore = h.state.entityList.map((e) => e.id);
    h.tick();
    assert.deepEqual(h.state.entityList.map((e) => e.id), rosterBefore,
      'the borrowed roster is never mutated or reordered by the gather');
    const stagedContacts = h.events.contacts.slice(contactsBefore);
    snap = {
      riderContact: stagedContacts.some((c) => c.targetId === rider.id),
      controlContact: stagedContacts.some((c) => c.targetId === control.id),
      riderHull: rider.hull,
      controlHull: control.hull,
      riderCrushedBy: rider.data.freightCrushedBy ?? null,
      controlCrushedByString: control.data.freightCrushedBy === lead.data.freightString,
      riderImpulses: (h.impulses.get(rider.id) || []).length,
      controlImpulses: (h.impulses.get(control.id) || []).length,
    };
  } finally { h.destroy(); }
  return snap;
}

test('Q04: Cryo rider is excluded on cold and published paths while the control hull is contacted', () => {
  for (const published of [false, true]) {
    const run = cryoRiderRun(published);
    const label = published ? 'published' : 'cold';
    assert.equal(run.riderContact, false, `${label}: the seated rider is never a contact`);
    assert.equal(run.riderHull, 100, `${label}: rider hull untouched`);
    assert.equal(run.riderCrushedBy, null, `${label}: rider never marked crushed by the string`);
    assert.equal(run.riderImpulses, 0, `${label}: rider is never shoved`);
    assert.equal(run.controlContact, true, `${label}: control hull in the same disc is contacted`);
    assert.equal(run.controlCrushedByString, true, `${label}: control hull is marked by this string`);
    assert.ok(run.controlImpulses > 0, `${label}: control hull is shoved out of the lane`);
    assert.equal(run.controlHull, 100, `${label}: unplaced Swarm enemy takes no hull damage from the lane`);
  }
});

test('a freight contact can put a second hull in the path of a later container this tick', t => {
  const h = boot({ published: true });
  t.after(() => h.destroy());
  h.state.tick = FREIGHT_FIRST_DEPART_S * 60 - 1;
  h.tick();
  const members = h.freightMembers().sort((a, b) => a.data.freightIndex - b.data.freightIndex);
  assert.equal(members.length, FREIGHT_STRING_COUNT);
  const lead = members[0], tail = members.at(-1);
  const hull = pos => h.spawn({ pos, mass: 200, radius: 6, hull: 100, hullMax: 100, collides: true });
  const first = hull(tail.pos), next = hull({ x: -1000, z: -1000 });
  const touched = [];
  h.bus.on('freight:contact', ({ targetId, containerId }) => {
    if (targetId !== first.id && targetId !== next.id) return;
    touched.push([targetId, containerId]);
    if (targetId === first.id) {
      Object.assign(next.pos, lead.pos);
      syncStepSpatialQuery(h.state, DT);
    }
  });
  h.tick();
  assert.deepEqual(touched, [[first.id, tail.id], [next.id, lead.id]]);
});
