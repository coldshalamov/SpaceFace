// Exercise both post-boss arrivals through the planner, wave dispatch and live materializer.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { resetSwarmPressureState } from '../src/data/swarmMode.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { GATE_BEARINGS } from '../src/data/swarmArenaLayout.js';

const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 7;


function room(wave, seed = SEED) {
  resetSwarmPressureState();
  const state = createGameState(seed);
  state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', arenaId: ARENA },
  );
  state.mode = 'flight';
  const bus = createBus();
  const player = {
    id: state.nextEntityId++, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p.id, p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = {
        ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      };
      e._spawnPos = { ...e.pos };
      e._spawnTick = state.tick;
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((x) => x !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  };
  const sys = Object.create(survivalWave);
  sys.init({ state, bus, helpers });
  return { state, bus, sys, player };
}

function beginWave(h, wave = h.state.run.wave, seed = SEED) {
  const plan = planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false, `wave ${wave} plans clean: ${JSON.stringify(plan && plan.issues)}`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  return plan;
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.sys.update();
  }
}

function liveHostiles(h) {
  return h.state.entityList.filter((e) => e
    && e.alive !== false && e.data && e.data.runCohort === 'survival'
    && e.data.swarmGateFlare !== true && e.type !== 'beacon');
}

const bearingAngle = (gate) => {
  const b = GATE_BEARINGS[gate];
  return (Math.atan2(b.z, b.x) * 180) / Math.PI;
};
const angleOf = (pos) => (Math.atan2(pos.z, pos.x) * 180) / Math.PI;
const distOf = (pos) => Math.hypot(pos.x, pos.z);
function angleDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
const byGate = (bodies, gate) => bodies.filter((e) => e.data.swarmGateGroup === gate);

test('round 6 plan: two deep files, elite trailing the east file, counts preserved', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 6, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false);

  // db466bbfb7 "Feed the haul in round six": the se file drops to one Bruiser
  // ("Leave a gap in one file") and the second Wasp pack grows to three.
  // 6dd106df89: the held-back closer Bruiser (atOwedLeft) is not opening pressure.
  const opening = plan.packages.filter((p) => p.atOwedLeft == null);
  const counts = {};
  for (const pkg of opening) counts[pkg.enemyId] = (counts[pkg.enemyId] || 0) + pkg.count;
  assert.deepEqual(counts, { wasp_swarmer: 6, bruiser_brawler: 3, choir_zealot: 1 },
    'the authored opening cast after the round-six feed: six Wasps, three Bruisers, one Choir');
  assert.equal(opening.reduce((s, p) => s + p.count, 0), 10, 'opening pressure unchanged');

  const files = new Map();
  for (const pkg of opening) {
    if (pkg.enemyId !== 'bruiser_brawler') continue;
    if (!files.has(pkg.gateGroup)) files.set(pkg.gateGroup, []);
    files.get(pkg.gateGroup).push(pkg);
  }
  assert.deepEqual([...files.keys()].sort(), ['diagonal_b', 'se'],
    'the chargers ride two adjacent bearings — two files with a broadside gap between');
  for (const [gate, pkgs] of files) {
    const distances = pkgs.map((p) => p.distance);
    assert.ok(distances.every((d) => Number.isFinite(d)), `${gate} file authors its depths`);
    assert.deepEqual(distances, [...distances].sort((a, b) => a - b),
      `${gate} file steps outward in depth`);
  }

  const elite = plan.packages.find((p) => p.role === 'elite');
  assert.equal(elite.enemyId, 'bruiser_brawler', 'the named threat is the elite Bruiser');
  assert.equal(elite.gateGroup, 'diagonal_b', 'the elite trails the east file');
  const eastFile = files.get('diagonal_b');
  assert.equal(elite.distance, Math.max(...eastFile.map((p) => p.distance)),
    'the elite is the deepest body in its file');
  assert.ok(eastFile.filter((p) => p !== elite).every((p) => elite.atTick > p.atTick),
    'the elite arrives a beat after its file lead — its charge is a movement tell');

  const cast = swarmCastFor(6);
  assert.deepEqual(cast.stream.map((s) => s.enemyId).sort(),
    ['bruiser_brawler', 'choir_zealot', 'wasp_swarmer'], 'the stream mix is untouched');
});

test('round 6 live spawn: deep files on adjacent bearings, elite deepest and late', () => {
  const h = room(6);
  beginWave(h);
  tick(h, 400); // past the spaced elite arrival (t332), before any straggler-leash grace ends

  const bodies = liveHostiles(h);
  const opening = bodies.filter((e) => e._spawnTick === 0);
  assert.equal(opening.length, 3, 'the tick-0 opening pack still lands alone');
  assert.ok(opening.every((e) => e.data.lootTableId === 'wasp_swarmer' && e.data.swarmGateGroup === 'diagonal_a'));

  for (const gate of ['se', 'diagonal_b']) {
    const file = byGate(bodies, gate).filter((e) => e.data.lootTableId === 'bruiser_brawler');
    // db466bbfb7: se fields one charger (the gap), diagonal_b fields lead + elite.
    const expected = gate === 'se' ? 1 : 2;
    assert.equal(file.length, expected, `${gate} file fields its chargers`);
    for (const body of file) {
      assert.ok(angleDiff(angleOf(body._spawnPos), bearingAngle(gate)) <= 23,
        `${gate} file body stays on its bearing (angle ${angleOf(body._spawnPos).toFixed(1)})`);
    }
    const depths = file.map((e) => distOf(e._spawnPos));
    if (depths.length > 1) {
      assert.ok(depths[1] > depths[0] + 60,
        `${gate} file is deep: depth body lands well behind the lead (${depths.map((d) => Math.round(d)).join(' < ')})`);
    }
  }
  const seFile = byGate(bodies, 'se').filter((e) => e.data.lootTableId === 'bruiser_brawler');
  const eastFileBodies = byGate(bodies, 'diagonal_b').filter((e) => e.data.lootTableId === 'bruiser_brawler');
  const seMean = seFile.reduce((s, e) => s + angleOf(e._spawnPos), 0) / seFile.length;
  const eastMean = eastFileBodies.reduce((s, e) => s + angleOf(e._spawnPos), 0) / eastFileBodies.length;
  assert.ok(angleDiff(seMean, eastMean) >= 30, 'a broadside gap separates the two files');

  const eastKills = byGate(bodies, 'diagonal_b').filter((e) => e.data.lootTableId === 'bruiser_brawler');
  const elite = eastKills.find((e) => e.data.runRole === 'elite');
  const lead = eastKills.find((e) => e.data.runRole !== 'elite');
  assert.ok(elite && lead, 'the east file carries exactly one named elite');
  assert.ok(elite._spawnTick > lead._spawnTick,
    `the elite arrives after its file lead (t${elite._spawnTick} > t${lead._spawnTick})`);
  assert.ok(distOf(elite._spawnPos) > distOf(lead._spawnPos) + 100,
    'the elite spawns at the trailing end of its file');
  for (const wasp of opening) {
    const gap = Math.hypot(elite._spawnPos.x - wasp._spawnPos.x, elite._spawnPos.z - wasp._spawnPos.z);
    assert.ok(gap > 400,
      'no shield/commander blanket over the opening pack: the elite lands far across the room');
  }
});

test('round 6 spawn geometry is deterministic for the same seed', () => {
  const snapshot = () => {
    const h = room(6);
    beginWave(h);
    tick(h, 400);
    return liveHostiles(h).map((e) => `${e.data.lootTableId}|${e.data.swarmGateGroup}|${e._spawnTick}|${e._spawnPos.x.toFixed(3)}|${e._spawnPos.z.toFixed(3)}`);
  };
  assert.deepEqual(snapshot(), snapshot(), 'same seed, same files, same elite');
});

const byId = (bodies, id) => bodies.filter((e) => e.data.lootTableId === id);

test('round 11 plan: diagonal line leads, Warden keeps the gunner bearing, counts preserved', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 11, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false);

  // 6dd106df89: round eleven holds one more Warden back as its closer
  // (atOwedLeft); opening counts exclude it.
  const opening = plan.packages.filter((p) => p.atOwedLeft == null);
  const counts = {};
  for (const pkg of opening) counts[pkg.enemyId] = (counts[pkg.enemyId] || 0) + pkg.count;
  assert.deepEqual(counts, { wasp_swarmer: 6, lancer_sniper: 7, warden_escort: 1 },
    'the same opening bodies as before — only the wasps moved out from behind the dome');
  assert.equal(opening.reduce((s, p) => s + p.count, 0), 14, 'opening pressure unchanged');

  const line = plan.packages.filter((p) => p.enemyId === 'wasp_swarmer');
  assert.equal(line.length, 6, 'the line is six singleton hulls stepping outward');
  assert.ok(line.every((p) => p.gateGroup === 'diagonal_a' && p.atTick === 0 && p.count === 1),
    'every line hull rides the diagonal bearing on the lead tick');
  const depths = line.map((p) => p.distance);
  assert.ok(depths.every((d) => Number.isFinite(d)));
  assert.deepEqual(depths, [...depths].sort((a, b) => a - b), 'the line steps outward in depth');
  assert.ok(plan.packages.indexOf(line[0]) < plan.packages.findIndex((p) => p.enemyId === 'warden_escort'),
    'the diagonal line is authored ahead of the shielded formation');

  const warden = plan.packages.find((p) => p.enemyId === 'warden_escort');
  assert.equal(warden.debut, true, 'the Warden still owes its readable first sighting');
  const gunnerLine = plan.packages.filter((p) => p.enemyId === 'lancer_sniper' && p.atTick === 0);
  assert.ok(gunnerLine.length > 0 && gunnerLine.every((p) => p.gateGroup === warden.gateGroup),
    'the Warden keeps its own gunner bearing — the dome rides the Lancers’ gate');

  const cast = swarmCastFor(11);
  assert.deepEqual(cast.stream.map((s) => s.enemyId).sort(),
    ['lancer_sniper', 'warden_escort', 'wasp_swarmer'], 'the stream mix is untouched');
});

test('round 11 live spawn: uncovered diagonal line beside the shielded formation', () => {
  const h = room(11);
  beginWave(h);
  tick(h, 200); // past the spaced second gunner group; spawn snapshots are tick-true

  const bodies = liveHostiles(h);
  const warden = byId(bodies, 'warden_escort');
  assert.equal(warden.length, 1, 'one Warden fields');
  const [dome] = warden;
  assert.equal(dome._spawnTick, 0, 'the Warden lands with the gunner line on the lead tick');

  const line = byId(bodies, 'wasp_swarmer');
  assert.equal(line.length, 6, 'six uncovered hulls lead the arrival');
  assert.ok(line.every((e) => e._spawnTick === 0), 'the whole line lands on the lead tick');
  assert.ok(line.every((e) => e.data.swarmGateGroup === 'diagonal_a'),
    'the line rides the diagonal bearing, not the gunner bearing under the dome');
  for (const body of line) {
    assert.ok(angleDiff(angleOf(body._spawnPos), bearingAngle('diagonal_a')) <= 23,
      `line hull stays on the diagonal (angle ${angleOf(body._spawnPos).toFixed(1)})`);
    assert.ok(angleDiff(angleOf(body._spawnPos), angleOf(dome._spawnPos)) >= 25,
      'the line stands beside the shielded formation, with a gap between');
  }
  const depths = line.map((e) => distOf(e._spawnPos));
  assert.deepEqual(depths, [...depths].sort((a, b) => a - b),
    `the line lands as a deep diagonal file (${depths.map((d) => Math.round(d)).join(' < ')})`);
  assert.ok(depths.at(-1) - depths[0] > 250, 'the line spans real depth, not a clump');

  const gunners = byId(bodies, 'lancer_sniper');
  assert.equal(gunners.length, 7, 'both gunner groups field');
  const leadGunners = gunners.filter((e) => e._spawnTick === 0);
  assert.ok(leadGunners.length > 0
    && leadGunners.every((e) => e.data.swarmGateGroup === dome.data.swarmGateGroup),
    'the lead Lancers spawn on the Warden’s gunner bearing');
  const lineMean = line.reduce((s, e) => s + angleOf(e._spawnPos), 0) / line.length;
  const gunMean = leadGunners.reduce((s, e) => s + angleOf(e._spawnPos), 0) / leadGunners.length;
  assert.ok(angleDiff(lineMean, gunMean) >= 30,
    'a clean gap — the open road — separates the line from the shielded formation');
});

test('round 11 spawn geometry is deterministic for the same seed', () => {
  const snapshot = () => {
    const h = room(11);
    beginWave(h);
    tick(h, 200);
    return liveHostiles(h).map((e) => `${e.data.lootTableId}|${e.data.swarmGateGroup}|${e._spawnTick}|${e._spawnPos.x.toFixed(3)}|${e._spawnPos.z.toFixed(3)}`);
  };
  assert.deepEqual(snapshot(), snapshot(), 'same seed, same line, same formation');
});
