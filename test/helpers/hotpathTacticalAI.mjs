// Test-only deterministic production pack and adversarial hazard traces.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHotpathTrace, installHotpathReference } from './hotpathReference.mjs';

if (process.env.SF_HOTPATH_ARM === 'reference') {
  installHotpathReference(JSON.parse(process.env.SF_HOTPATH_REFERENCE));
}
const { PackBrain } = await import('../../src/ai/pack/packBrain.js');
const { SpatialHash } = await import('../../src/core/spatialHash.js');
const { updatePlayerAwareness } = await import('../../src/ai/playerAwareness.js');
const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
const stats = { matrixSqrtCalls: 0, packSqrtCalls: 0, matrixCallsByTick: [], witnesses: {} };

function body(id, type, x, z, radius = 14) {
  return { id, type, alive: true, collides: true, radius, mass: 15,
    pos: { x, z }, vel: { x: 0, z: 0 }, data: {},
    physicsBody: { dynamic: true, mass: 15 } };
}

function countedRefresh(brain, state, record, tick, counter) {
  const sqrt = Math.sqrt;
  let count = 0;
  Math.sqrt = value => { count++; return sqrt(value); };
  try { brain._refreshHazards(state, record, tick); }
  finally { Math.sqrt = sqrt; }
  stats[counter] += count;
  return count;
}

const matrixBrain = new PackBrain({ seed: 73311 });
const matrixSelf = body(2, 'ship', 0, 0, 12);
const matrixRecord = { entity: matrixSelf, hz: new Float32Array(24), hzCount: 0, hzTick: -1 };
let matrixNestedRecord = null;
let matrixRows = [];
let queryCount = 0;
const matrixState = { spatialHash: { queryRadius(_x, _z, _r, out) {
  queryCount++;
  for (const row of matrixRows) out.push(row);
  return out;
} } };

const player = { ...body(1, 'ship', 0, 0, 12), team: 0, rot: 0, hull: 200, hullMax: 200 };
const ships = [player];
const all = new Map([[player.id, player]]);
for (let i = 0; i < 12; i++) {
  const ship = { ...body(10 + i, 'ship', 260 + i * 15, 110), team: 1, rot: 0,
    hull: 100, hullMax: 100,
    data: { runCohort: 'survival', lootTableId: i % 4 === 0 ? 'choir_zealot' : 'wasp_swarmer',
      ai: { wingId: `wing:${i % 3}`, activity: { kind: 'attack_run' } } } };
  ships.push(ship); all.set(ship.id, ship);
}
const hazards = [];
for (let i = 0; i < 120; i++) {
  const hazard = body(1000 + i, i % 7 === 0 ? 'wreck' : 'rock', 100 + i, 200, 8 + i % 24);
  if (i % 11 === 0) hazard.data.foundryHallBox = { hx: 18, hz: 7 };
  hazards.push(hazard); all.set(hazard.id, hazard);
}
const state = { tick: 0, simTime: 0, playerId: player.id, player, entities: all,
  entityList: [...all.values()], input: { actions: {} }, massline2: {},
  runtime: { features: { massline2: { enabled: true, cloak: true } } },
  run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 20 },
  spatialHash: new SpatialHash(64),
  entityIndex: { __spacefaceEntityIndexV1: true, ready: true, physicsBodies: hazards } };
const requests = [], events = [], retained = [];
const context = {
  bus: { emit(name, payload) { events.push({ name, payload: structuredClone(payload) }); } },
  maneuverPort: { request(value) {
    requests.push(structuredClone(value));
    retained.push({ value, snapshot: structuredClone(value) });
    if (retained.length > 12) retained.shift();
  } },
};
let brain = new PackBrain({ seed: 73311 });

function attachCounter(owner) {
  const refresh = owner._refreshHazards;
  owner._refreshHazards = function (...args) {
    const sqrt = Math.sqrt;
    let count = 0;
    Math.sqrt = value => { count++; return sqrt(value); };
    try { return refresh.apply(this, args); }
    finally { Math.sqrt = sqrt; stats.packSqrtCalls += count; }
  };
}
attachCounter(brain);

function packOwned(owner) {
  const owned = {};
  for (const [key, value] of Object.entries(owner)) {
    if (typeof value !== 'function') owned[key] = value;
  }
  return owned;
}

function recordWitness(name) {
  stats.witnesses[name] = (stats.witnesses[name] || 0) + 1;
}

function explicitRows(tick) {
  const mode = tick % 11;
  if (mode > 7) return null;
  matrixSelf.pos.x = 0; matrixSelf.pos.z = 0;
  const rows = [];
  if (mode === 0) {
    recordWitness('all retained gaps are NaN');
    for (let i = 0; i < 8; i++) rows.push(body(4000 + i, 'rock', NaN, i, 10));
    rows.push(body(4008, 'rock', 1, 0, 10), body(4009, 'rock', -1, 0, 10));
  } else if (mode === 1) {
    recordWitness('first maximum wins ties');
    for (let i = 0; i < 8; i++) rows.push(body(4100 + i, 'rock', i % 2 ? -30 : 30, 0, 10));
    rows.push(body(4108, 'rock', 0, 20, 10), body(4109, 'rock', 0, -20, 10));
  } else if (mode === 2) {
    recordWitness('Float32 storage changes retained gaps');
    matrixSelf.pos.x = 16777216;
    for (let i = 0; i < 24; i++) {
      rows.push(body(4200 + i, 'rock', 16777216 + 32 + (23 - i) / 8, 0, 10 + i / 65536));
    }
  } else if (mode === 3) {
    recordWitness('negative and zero gaps');
    for (let i = 0; i < 8; i++) rows.push(body(4300 + i, 'rock', 6 + i / 4, 0, 10));
    rows.push(body(4308, 'rock', -0, -0, 10), body(4309, 'rock', 10, 0, 10));
  } else if (mode === 4) {
    recordWitness('non-finite candidate and retained gaps');
    for (let i = 0; i < 8; i++) rows.push(body(4400 + i, 'rock', i ? 20 + i : Infinity, 0, i === 1 ? 1e40 : 10));
    rows.push(body(4408, 'rock', NaN, 0, 10), body(4409, 'rock', Infinity, 0, 10),
      body(4410, 'rock', 12, 0, 10), body(4411, 'rock', 0, 0, 1e40));
  } else if (mode === 5) {
    recordWitness('observer moves between eligible candidates');
    for (let i = 0; i < 9; i++) rows.push(body(4500 + i, 'rock', 30 + i, 0, 10));
    const moving = body(4509, 'rock', 80, 0, 10);
    Object.defineProperty(moving, 'type', { get() {
      matrixSelf.pos.x = 100; matrixSelf.pos.z = -40;
      return 'rock';
    } });
    rows.push(moving, body(4510, 'rock', -20, 0, 10));
  } else if (mode === 6) {
    recordWitness('observer moves at every eligible candidate');
    for (let i = 0; i < 24; i++) {
      const moving = body(4600 + i, 'rock', 16777216 + 30 + i / 8, -20 + i, 10 + i / 65536);
      Object.defineProperty(moving, 'type', { get() {
        matrixSelf.pos.x = 16777216 + (i % 3) * 70;
        matrixSelf.pos.z = i % 2 ? -40 : 40;
        return 'rock';
      } });
      rows.push(moving);
    }
  } else if (mode === 7) {
    recordWitness('nested refresh reuses one brain for a different record');
    for (let i = 0; i < 8; i++) rows.push(body(4700 + i, 'rock', 20 + i * 10, 0, 10));
    rows.push(body(4708, 'rock', 15, 0, 10));
    matrixNestedRecord = { entity: body(4800, 'ship', 1000, 0, 12),
      hz: new Float32Array(24), hzCount: 0, hzTick: -1 };
    const innerRows = [];
    for (let i = 0; i < 8; i++) innerRows.push(body(4801 + i, 'rock', 1000, 0, 10));
    innerRows.push(body(4809, 'rock', 1100, 0, 10));
    const innerState = { spatialHash: { queryRadius(_x, _z, _r, out) {
      queryCount++;
      for (const row of innerRows) out.push(row);
      return out;
    } } };
    const last = body(4709, 'rock', 5, 0, 10);
    let entered = false;
    Object.defineProperty(last, 'type', { get() {
      if (!entered) {
        entered = true;
        matrixBrain._refreshHazards(innerState, matrixNestedRecord, tick);
      }
      return 'rock';
    } });
    rows.push(last);
  }
  return rows;
}

try {
  for (let tick = 1; tick <= ticks; tick++) {
    state.tick = tick; state.simTime = tick / 60;
    requests.length = 0; events.length = 0;
    matrixSelf.pos.x = tick % 17 === 0 ? 16777216 : (tick % 23) / 8;
    matrixSelf.pos.z = (tick % 19) / 16;
    const count = [0, 1, 7, 8, 9, 16, 48, 128][tick % 8];
    matrixRows = [];
    for (let i = 0; i < count; i++) {
      const j = tick % 2 ? count - i : i;
      const radius = i % 9 === 0 ? 5 : 8 + j % 13;
      const h = body(3000 + i, 'rock', matrixSelf.pos.x + 30 + (j % 31) + (j % 3) / 65536,
        matrixSelf.pos.z + (j % 7) / 32, radius);
      if (i % 13 === 0) h.data.foundryHallBox = { hx: 16, hz: 8 };
      if (i % 23 === 0) h.type = 'projectile';
      if (i % 29 === 0) h.alive = false;
      if (i % 31 === 0) h.collides = false;
      if (tick % 47 === 0 && i % 17 === 0) h.pos.x = NaN;
      if (tick % 53 === 0 && i % 19 === 0) h.pos.z = Infinity;
      if (tick % 59 === 0 && i % 11 === 0) h.radius = 1e40;
      if (tick % 61 === 0 && i % 7 === 0) h.pos.x = matrixSelf.pos.x;
      matrixRows.push(h);
      if (i % 37 === 0) matrixRows.push(h);
    }
    matrixNestedRecord = null;
    const explicit = explicitRows(tick);
    if (explicit) matrixRows = explicit;
    matrixRows.push(null, matrixSelf, { alive: true, type: 'rock', collides: true, pos: null });
    const beforeQueries = queryCount;
    const sqrtCalls = countedRefresh(matrixBrain, matrixState, matrixRecord, tick, 'matrixSqrtCalls');
    stats.matrixCallsByTick.push({ tick, sqrtCalls, queryCount: queryCount - beforeQueries });
    if (matrixNestedRecord) {
      assert.equal(matrixRecord.hz[6 * 3], 5, 'outer refresh replaces its farthest retained slot');
      assert.equal(matrixRecord.hz[7 * 3], 15, 'nested refresh cannot replace the outer gap cache');
      assert.equal(matrixNestedRecord.hzCount, 8);
    }

    player.pos.x = 70 * Math.sin(tick / 137); player.pos.z = 90 * Math.cos(tick / 113);
    player.vel.x = 10 * Math.cos(tick / 137); player.vel.z = -10 * Math.sin(tick / 113);
    for (let i = 1; i < ships.length; i++) {
      const ship = ships[i];
      ship.pos.x = 210 + i * 14 + 80 * Math.sin((tick + i * 11) / 83);
      ship.pos.z = 40 + i * 9 + 70 * Math.cos((tick + i * 7) / 109);
      ship.vel.x = 35 * Math.cos((tick + i) / 77);
      ship.vel.z = 25 * Math.sin((tick + i) / 97);
      ship.rot = (tick + i * 13) / 59;
      ship.hull = tick % 503 < 80 && i % 4 === 0 ? 20 : 100;
    }
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      h.pos.x = 180 + (i % 20) * 12 + 15 * Math.sin((tick + i) / 61);
      h.pos.z = -20 + Math.floor(i / 20) * 29 + 9 * Math.cos((tick + i) / 71);
      h.alive = (tick + i) % 97 !== 0;
      h.collides = (tick + i) % 89 !== 0;
    }
    if (tick % 601 === 0) {
      const old = ships[3];
      const replacement = structuredClone(old);
      replacement.data.ai = { wingId: 'wing:replacement', activity: { kind: 'attack_run' } };
      ships[3] = replacement; all.set(replacement.id, replacement);
      state.entityList[state.entityList.indexOf(old)] = replacement;
    }
    if (tick % 900 === 100) state.massline2.cloak = { active: true, radius: 100 };
    if (tick % 900 === 200) state.massline2.cloak.active = false;
    updatePlayerAwareness(state);
    state.spatialHash.rebuild([...all.values()]);
    brain.step(state, context, ships, tick);
    for (const prior of retained) assert.deepEqual(prior.value, prior.snapshot,
      'subsequent planning must not rewrite an earlier public motor request');
    trace.write({ tick, matrix: { hz: matrixRecord.hz, hzCount: matrixRecord.hzCount,
      hzTick: matrixRecord.hzTick, scratch: matrixBrain.hazardScratch, observer: matrixSelf.pos,
      nested: matrixNestedRecord },
    pack: packOwned(brain), requests, events, entities: all,
    awareness: state.aiAwareness, time: state.simTime });
    if (tick === 1800) { brain = new PackBrain({ seed: 73311 }); attachCounter(brain); }
  }
} finally {
  trace.close();
  writeFileSync(join(process.env.SF_HOTPATH_WORK_DIRECTORY, `${process.env.SF_HOTPATH_ARM}.json`),
    JSON.stringify(stats) + '\n');
}
