// A pack pilot is handed only what COMBAT_DOCTRINE_READS declares for its doctrine. These hold the
// declaration to the doctrine code (no read past the line) and the sensor owner to the declaration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  COMBAT_DOCTRINE_READS, CombatDoctrineId, SensorReads, stepCombatDoctrine,
} from '../src/ai/combatDoctrine.js';
import { ContactKind } from '../src/ai/contracts.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { engageEntityCloak } from '../src/systems/cloak.js';

// What each level leaves in a frame.
function within(level, contact) {
  if (level === SensorReads.ALL || contact.kind === ContactKind.TETHER) return true;
  const ship = contact.kind === ContactKind.SHIP
    || (contact.kind === ContactKind.OBJECTIVE && contact.fortifyTarget === true);
  return ship && (level === SensorReads.SHIPS || contact.hostile === true);
}

// A contact past the line may be told apart from the others, and nothing more.
const SORTING_KEYS = new Set(['kind', 'hostile', 'fortifyTarget']);
function sealed(contact) {
  return new Proxy(contact, { get(target, key) {
    if (!SORTING_KEYS.has(key)) throw new ReadPast(`read .${String(key)} of an undeclared ${target.kind}`);
    return target[key];
  } });
}
class ReadPast extends Error {}

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PILOT = 7;
function scene(seed) {
  const next = random(seed);
  const chance = (p) => next() < p;
  const pick = (list) => list[Math.floor(next() * list.length)];
  const point = (spread) => ({ x: (next() - 0.5) * spread, z: (next() - 0.5) * spread });
  const contacts = [];
  const kinds = [ContactKind.SHIP, ContactKind.SHIP, ContactKind.SHIP, ContactKind.SHIP, ContactKind.HAZARD,
    ContactKind.PROJECTILE, ContactKind.OBJECTIVE, ContactKind.TETHER];
  const count = 4 + Math.floor(next() * 14);
  for (let i = 0; i < count; i++) {
    const kind = pick(kinds);
    const hostile = kind !== ContactKind.TETHER && chance(0.55);
    contacts.push({ id: 100 + i, kind, hostile, team: hostile ? 0 : 1, alive: true, valid: true,
      visible: chance(0.9), confidence: chance(0.8) ? 0.9 : 0.3, threat: next(), pos: point(chance(0.5) ? 300 : 1400),
      vel: point(120), radius: 8 + next() * 30, planarRadius: 10, tags: [], targetId: null,
      cargoBand: pick(['empty', 'light', 'valuable', 'rich']), mobilityBand: 'medium', operationalMassBand: 'medium',
      tetherabilityBand: 'good', tethered: chance(0.2), disabled: chance(0.05), tumbling: false, exposed: false,
      objectiveValue: 0, fortifyTarget: kind === ContactKind.OBJECTIVE && chance(0.5),
      ownerId: null, massClass: 4 });
    const row = contacts[i];
    if (kind === ContactKind.TETHER) {
      row.ownerId = chance(0.5) ? PILOT : 100;
      row.targetId = chance(0.7) ? 101 : 102;
      row.attachmentId = `line_${i}`;
    }
  }
  const warden = chance(0.3);
  const self = { id: PILOT, team: 1, pos: point(100), vel: point(200), rot: next() * 6, radius: 14, planarRadius: 14,
    hullFraction: chance(0.4) ? 0.25 : 0.9, heatFraction: chance(0.2) ? 0.95 : 0.1, roe: 'weapons_free',
    activity: chance(0.5) ? { kind: 'attack_run', reason: 'wing', targetId: null, startedTick: 0 } : null,
    factionBehavior: null, ramAuthorized: chance(0.2), swarmTellFloor: chance(0.4), swarmHunt: chance(0.15),
    swarmLastStand: chance(0.15), swarmSpecialistKind: warden ? 'warden' : null,
    swarmWardTargetId: warden ? 100 + Math.floor(next() * count) : null, operationalMassBand: 'medium',
    woundedFallbackSpent: chance(0.2), subsystemFractions: chance(0.3) ? { subsystem_drive: 0.2 } : {},
    turretPhaseEdges: chance(0.3) ? [1, 2] : null, turretsLost: chance(0.3) ? 1 : 0, aimProjectileSpeed: 600 };
  return { self, contacts, age: Math.floor(next() * 500) };
}

const source = readFileSync(new URL('../src/ai/combatDoctrine.js', import.meta.url), 'utf8');
const PHASES = [...new Set([...source.matchAll(/(?:phase === |enter\(record, |\? |: )'([a-z_]+)'/g)].map((m) => m[1]))];

// Steps one record through every phase name, once on the declared picture and once on the whole
// picture with the rest sealed. Returns why the doctrine read past `level`, or null.
function readsPast(doctrineId, level) {
  for (let seed = 1; seed <= 60; seed++) {
    const { self, contacts, age } = scene(seed);
    const narrow = { tick: 1000, self, contacts: contacts.filter((c) => within(level, c)) };
    const whole = { tick: 1000, self, contacts: contacts.map((c) => (within(level, c) ? c : sealed(c))) };
    const run = (perception, record, tick) => stepCombatDoctrine(record,
      { seed: 47, tick, entityId: PILOT, doctrineId, perception });
    try {
      const opened = run(narrow, null, 1000);
      assert.deepEqual(run(whole, null, 1000), opened);
      if (!opened) continue;
      for (const phase of PHASES) {
        const forced = () => Object.assign(structuredClone(opened),
          { phase, phaseStartedTick: 1000 - age, phaseChangedTick: 1000 - age });
        const narrowed = run(narrow, forced(), 1001);
        assert.deepEqual(run(whole, forced(), 1001), narrowed);
      }
    } catch (error) {
      if (error instanceof ReadPast || error instanceof assert.AssertionError) return `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
  return null;
}

test('every combat doctrine declares what it reads', () => {
  assert.deepEqual(Object.keys(COMBAT_DOCTRINE_READS).sort(), Object.values(CombatDoctrineId).sort());
  for (const level of Object.values(COMBAT_DOCTRINE_READS)) assert.ok(Object.values(SensorReads).includes(level));
});

test('no doctrine reads past its declared picture, in any phase', () => {
  assert.ok(PHASES.length > 25, 'phase names found in the doctrine source');
  for (const doctrineId of Object.values(CombatDoctrineId)) {
    assert.equal(readsPast(doctrineId, COMBAT_DOCTRINE_READS[doctrineId]), null, doctrineId);
  }
});

test('the check above catches a declaration that is too small', () => {
  assert.notEqual(readsPast(CombatDoctrineId.ESCORT_SCREEN, SensorReads.HOSTILES), null, 'escort without wards');
  assert.notEqual(readsPast(CombatDoctrineId.PACK_PURSUIT, SensorReads.SHIPS), null, 'pursuit without cover');
  assert.notEqual(readsPast(CombatDoctrineId.PACK_PURSUIT, SensorReads.HOSTILES), null, 'pursuit without allies');
});

test('the sensor owner builds exactly the declared picture, alone and in a wing, through a cloak', (t) => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, helpers: { aiSensors } } = sim;
  const spawn = (type, team, x, z, data) => sim.spawn({ type, team, pos: { x, z }, radius: 10, collides: true, data });
  const pilots = [0, 30, 60].map((x) => spawn('ship', 1, x, 0, { ai: { sensorRange: 800 } }));
  const player = spawn('ship', 0, 200, 40);
  state.playerId = player.id;
  const mate = spawn('ship', 1, 90, 60);
  const dark = spawn('ship', 0, 260, -30);
  spawn('asteroid', 0, 120, 80);
  spawn('wreck', 0, 140, -80);
  spawn('pickup', 0, 170, 20);
  spawn('station', 0, 220, 90, { swarmFortify: { schemaVersion: 1 } });
  state.combat.attachments = { byId: { a: { id: 'a', state: 'active', ownerId: player.id, targetId: mate.id,
    defId: 'attachment_massline', length: 200 } } };
  const ids = pilots.map((pilot) => pilot.id);
  const copy = (frames, id) => structuredClone(frames.get(id).contacts.map((c) => ({ ...c })));
  const read = (list, reads) => aiSensors.liveFramesFor(list, state.tick, { ephemeral: true, reads });
  const kinds = new Set();
  for (const cloaked of [false, true]) {
    state.tick++;
    if (cloaked) engageEntityCloak(dark, 25, state.simTime);
    const whole = read(ids);
    const full = Object.fromEntries(ids.map((id) => [id, copy(whole, id)]));
    for (const c of full[ids[0]]) kinds.add(c.kind);
    for (const level of Object.values(SensorReads)) {
      // A wing where only the middle pilot reads everything, then each pilot alone.
      const mixed = read(ids, [level, SensorReads.ALL, level]);
      for (const [i, id] of ids.entries()) {
        const expected = full[id].filter((c) => within(i === 1 ? SensorReads.ALL : level, c));
        assert.deepEqual(copy(mixed, id), expected, `wing, level ${level}, pilot ${i}, cloaked ${cloaked}`);
      }
      for (const id of ids) {
        assert.deepEqual(copy(read([id], [level]), id), full[id].filter((c) => within(level, c)),
          `alone, level ${level}, cloaked ${cloaked}`);
      }
      const together = read(ids, [level, level, level]);
      for (const id of ids) assert.deepEqual(copy(together, id), full[id].filter((c) => within(level, c)));
    }
  }
  for (const kind of [ContactKind.SHIP, ContactKind.HAZARD, ContactKind.OBJECTIVE, ContactKind.TETHER]) {
    assert.ok(kinds.has(kind), `the scene shows a ${kind}`);
  }
});
