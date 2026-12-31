// Runs the production announcer callback and current production massline-impact observer.
// Dependency ports are explicit: no browser, DOM, renderer, physics step or full registry is booted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { survivalAnnounce, waveOpeningLine } from '../src/systems/survivalAnnounce.js';

function makeBus() {
  const listeners = new Map();
  const emitted = [];
  return {
    emitted,
    on(name, fn) {
      const rows = listeners.get(name) || [];
      rows.push(fn);
      listeners.set(name, rows);
      return () => {
        const index = rows.indexOf(fn);
        if (index >= 0) rows.splice(index, 1);
      };
    },
    emit(name, payload) {
      emitted.push({ name, payload });
      for (const fn of [...(listeners.get(name) || [])]) fn(payload);
    },
  };
}

function harness({ runPatch = {}, planPatch = {}, rockPatch = {}, victimPatch = {}, ratingT = 0 } = {}) {
  const player = { id: 1, alive: true, occupantGeneration: 101, type: 'ship', team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 16 };
  const rock = { id: 2, alive: true, occupantGeneration: 202, type: 'asteroid',
    pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 220,
    data: { swarmArenaDebris: true, openingTerrainSlot: 0, tetherPayload: true }, ...rockPatch };
  const victim = { id: 3, alive: true, occupantGeneration: 303, type: 'ship', team: 1,
    pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
    data: { runCohort: 'survival', runWave: 1, lootTableId: 'wasp_swarmer',
      combat: { targetId: player.id }, ai: { forcePlayerTarget: true, huntPlayer: true } }, ...victimPatch };
  const state = {
    mode: 'flight', simTime: 0, tick: 0, playerId: player.id,
    run: { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }), phase: 'wave_intro', wave: 1,
      arenaId: 'helios_core', arenaMutators: [], ...runPatch },
    rockCore: { ratingT },
    entities: new Map([[player.id, player], [rock.id, rock], [victim.id, victim]]),
    entityList: [player, rock, victim],
    player: { tether: { active: false, targetId: null } },
    ui: { screenStack: [] },
  };
  const bus = makeBus();
  const announce = Object.create(survivalAnnounce);
  announce.init({ state, bus });
  // The line's existing plan composition is outside this focused seam; retain the real event setup,
  // arming, contact callback and line-budget owner without fabricating an opener.
  announce._speakOpening = () => true;
  const plan = { packages: [{ enemyId: 'wasp_swarmer', role: 'mass', count: 1, gateGroup: 'east' }],
    swarm: {}, ...planPatch };
  bus.emit('run:wavePlanned', { wave: 1, plan });
  state.run = { ...state.run, phase: 'active' };
  bus.emit('run:waveStarted', { wave: 1, tick: 0 });

  const impacts = Object.create(masslineImpacts);
  impacts.init({ state, bus });
  return { state, bus, announce, impacts, player, rock, victim, plan,
    voices: () => bus.emitted.filter(event => event.name === 'voice:say').map(event => event.payload) };
}

function latchCourtRock(h) {
  h.state.player.tether = { active: true, targetId: h.rock.id, attachmentId: 'line-1' };
  h.bus.emit('tether:latched', { sourceId: h.player.id, targetId: h.rock.id,
    attachmentId: 'line-1', type: 'tether_standard' });
  // Seed the real observer's on-line tracker while there is no contact yet.
  h.impacts.update(1 / 60, h.state);
}

function makeContact(h, { slung = false, gap = 0, mass = h.rock } = {}) {
  if (slung) h.state.player.tether = { active: false, targetId: null };
  mass.pos = { x: 40, z: 0 };
  mass.vel = { x: 60, z: 0 };
  h.victim.pos = { x: 42 + gap, z: 0 };
  h.victim.vel = { x: 0, z: 0 };
  h.state.simTime += 1 / 60;
  h.state.tick += 1;
  h.impacts.update(1 / 60, h.state);
  return h.state.player.masslineImpacts?.latest;
}

test('a hit your own ball made says nothing, on the Rope or let go, whatever the ball is', () => {
  for (const slung of [false, true]) for (const type of ['asteroid', 'wreck']) {
    const h = harness({ rockPatch: { type } });
    latchCourtRock(h);
    const receipt = makeContact(h, { slung });
    assert.ok(receipt, 'the production impact observer generated its normal contact record');
    assert.equal(receipt.slung, slung);
    for (const tag of ['massline_whip', 'massline_throw', 'rope_throw', 'line_throw', 'tether_throw']) {
      telekinesisRockHit(h, { payloadPatch: { provenance: { actorId: h.player.id, tag } } });
    }
    assert.deepEqual(h.voices().filter(line => line.id.includes('court-impact')), []);
    // Telekinesis is not the ball: its own first strike is still to be told.
    h.state.player.tether = { active: false, targetId: null };
    telekinesisRockHit(h);
    assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
  }
});

test('training, circuit, non-Foundry, mutator, upgraded tier and later-wave plans retain their owners', () => {
  const plans = [
    { planPatch: { openingLesson: { holdTicks: 2700 } } },
    { planPatch: { swarm: { circuit: { stage: 1 } } } },
    { runPatch: { arenaId: 'cryo' } },
    { runPatch: { arenaMutators: ['reef'] } },
    { runPatch: { wave: 2 } },
  ];
  for (const config of plans) {
    const h = harness(config);
    telekinesisRockHit(h);
    assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0,
      JSON.stringify(config));
  }
  const upgraded = harness({ ratingT: 1 });
  telekinesisRockHit(upgraded);
  assert.equal(upgraded.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0);
});

test('a friend, a corpse and a recycled pilot earn nothing', () => {
  const neutral = harness();
  neutral.victim.team = neutral.player.team;
  telekinesisRockHit(neutral);
  const posthumous = harness();
  posthumous.victim.alive = false;
  telekinesisRockHit(posthumous);
  const recycled = harness();
  recycled.player.occupantGeneration += 1;
  telekinesisRockHit(recycled);
  const unstamped = harness();
  unstamped.rock.occupantGeneration = null;
  telekinesisRockHit(unstamped);
  for (const h of [neutral, posthumous, recycled, unstamped]) {
    assert.deepEqual(h.voices().filter(line => line.id.includes('court-impact')), []);
  }
});

test('the low-priority cue stays capped and the first clear belongs to Kiln', () => {
  const h = harness();
  h.announce._linesThisWave = 3;
  telekinesisRockHit(h);
  const [line, second] = h.voices().filter(line => line.id === 'survival:w1:court-impact');
  assert.equal(line.channel, 'bark', 'the contact yields to objective, tutorial and danger');
  assert.equal(second, undefined);
  assert.equal(h.announce._linesThisWave, 4);
  h.bus.emit('run:waveCleared', { wave: 1, killed: 1, admitted: 1 });
  assert.ok(h.voices().every(line => line.id !== 'survival:w1:clear'));
  assert.equal(h.announce._linesThisWave, 4);

  const full = harness();
  full.announce._linesThisWave = 4;
  telekinesisRockHit(full);
  assert.equal(full.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0);
});

function telekinesisRockHit(h, { rock = h.rock, victim = h.victim, payloadPatch = {}, tickAdvance = true } = {}) {
  if (tickAdvance) {
    h.state.simTime += 1 / 60;
    h.state.tick += 1;
  }
  const payload = {
    tick: h.state.tick,
    otherId: rock.id,
    targetId: victim.id,
    targetHostile: true,
    provenance: { actorId: h.player.id, tag: 'telekinesis' },
    ...payloadPatch,
  };
  h.bus.emit('combat:collisionConsequence', payload);
  return payload;
}

test('any swarmArenaDebris rock thrown by Telekinesis earns the same first rock-strike acknowledgement', () => {
  for (const data of [
    { swarmArenaDebris: true, openingPocket: true, stockpileId: 'gate_court' },
    { swarmArenaDebris: true, openingTerrainSlot: 8 },
    { swarmArenaDebris: true, remnant: true },
  ]) {
    const h = harness({ rockPatch: { data } });
    telekinesisRockHit(h);
    const lines = h.voices().filter(line => line.id === 'survival:w1:court-impact');
    assert.equal(lines.length, 1, JSON.stringify(data));
    assert.equal(lines[0].text, 'Rock strike: Wasp Swarmer. Keep moving.');
  }
});

test('a one-shot Telekinesis rock strike still acknowledges when the victim died in the same collision', () => {
  const h = harness();
  h.victim.alive = false;
  telekinesisRockHit(h, { payloadPatch: { targetKilled: true } });
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
});

test('Telekinesis rock-strike acknowledgement fails closed for non-debris rock, wrong actor, wrong tick and generation mismatch', () => {
  const nonDebris = harness({ rockPatch: { data: { tetherPayload: true } } });
  telekinesisRockHit(nonDebris);
  assert.equal(nonDebris.voices().filter(line => line.id.includes('court-impact')).length, 0, 'non-debris rock');

  const wrongActor = harness();
  telekinesisRockHit(wrongActor, { payloadPatch: { provenance: { actorId: 999, tag: 'telekinesis' } } });
  assert.equal(wrongActor.voices().filter(line => line.id.includes('court-impact')).length, 0, 'wrong actor');

  const wrongTick = harness();
  wrongTick.state.tick += 1;
  wrongTick.bus.emit('combat:collisionConsequence', {
    tick: wrongTick.state.tick + 1, otherId: wrongTick.rock.id, targetId: wrongTick.victim.id,
    provenance: { actorId: wrongTick.player.id, tag: 'telekinesis' },
  });
  assert.equal(wrongTick.voices().filter(line => line.id.includes('court-impact')).length, 0, 'wrong tick');

  const generation = harness();
  telekinesisRockHit(generation, { payloadPatch: { otherGeneration: generation.rock.occupantGeneration + 1 } });
  assert.equal(generation.voices().filter(line => line.id.includes('court-impact')).length, 0, 'rock generation mismatch');
});

test('guns and bumps never earn the strike', () => {
  for (const tag of ['weapon_hit', 'plow_launch', 'massline_share', 'direct_contact', 'environment', 'chain_impact', '']) {
    const h = harness();
    telekinesisRockHit(h, { payloadPatch: { provenance: { actorId: h.player.id, tag } } });
    assert.equal(h.voices().filter(line => line.id.includes('court-impact')).length, 0, tag || '(empty)');
  }
});

test('round one\'s own answer — a Wasp thrown into a Wasp — is acknowledged as a hull strike', () => {
  const h = harness();
  const thrown = { id: 4, alive: true, occupantGeneration: 404, type: 'ship', team: 1,
    pos: { x: 380, z: 0 }, vel: { x: 90, z: 0 }, radius: 12,
    data: { runCohort: 'survival', runWave: 1, lootTableId: 'wasp_swarmer',
      combat: { targetId: h.player.id }, ai: { forcePlayerTarget: true, huntPlayer: true } } };
  h.state.entities.set(thrown.id, thrown);
  telekinesisRockHit(h, { rock: thrown });
  const lines = h.voices().filter(line => line.id === 'survival:w1:court-impact');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Hull strike on the Wasp Swarmer. Keep moving.');

  const self = harness();
  telekinesisRockHit(self, { rock: self.victim });
  assert.equal(self.voices().filter(line => line.id.includes('court-impact')).length, 0,
    'a body striking itself is not a throw');

  const friendly = harness();
  const ally = { ...thrown, team: friendly.player.team, data: { ...thrown.data, combat: {}, ai: {} } };
  friendly.state.entities.set(ally.id, ally);
  telekinesisRockHit(friendly, { rock: ally });
  assert.equal(friendly.voices().filter(line => line.id.includes('court-impact')).length, 0,
    'only a hostile wave-one hull counts as thrown ammunition');
});

test('the one-enemy opening asks for the swing the glass teaches, with what the room has to swing', () => {
  const plan = { packages: [{ enemyId: 'wasp_swarmer', role: 'mass', count: 1, gateGroup: 'east' }],
    swarm: {}, openingLesson: { holdTicks: 2700 } };
  for (const [arenaId, load] of [[undefined, 'the crate'], ['helios_core', 'the crate'],
    ['lagrange_crucible', 'a rock'], ['cryo_drift', 'a rock']]) {
    const line = waveOpeningLine(1, plan, null, arenaId);
    assert.ok(line.endsWith(`One hostile. Swing ${load} into it before the pack arrives.`), line);
    assert.doesNotMatch(line, /\bbox\b|throw|telekinesis/i, 'round 1 teaches the Rope');
    assert.doesNotMatch(line, /\bline it\b|\bF\b/, 'the line beside the crate names the control');
  }

  // The pack's own line comes while "rope the crate" is up. It says nothing the page would take back.
  const h = harness();
  h.bus.emit('run:openingLessonReleased', { wave: 1, tick: 100 });
  const pack = h.voices().find((said) => said.id === 'survival:w1:pack');
  assert.match(pack.text, /^The pack is inbound\./);
  assert.doesNotMatch(pack.text, /throw|rope|tether|hook|swing|crate|box/i);
});

test('the first two plans leave the voice free for the opening throw', () => {
  for (const wave of [1, 2]) {
    const h = harness();
    h.announce.destroy();
    const announce = Object.create(survivalAnnounce);
    h.state.run = { ...h.state.run, wave, phase: 'wave_intro' };
    announce.init({ state: h.state, bus: h.bus });
    h.bus.emitted.length = 0;
    h.bus.emit('run:wavePlanned', { wave, plan: { packages: h.plan.packages, swarm: {} } });
    const ids = h.voices().map(line => line.id);
    assert.equal(ids.some(id => id?.startsWith(`survival:w${wave}:`)), false);
    h.state.run.phase = 'active';
    h.bus.emit('run:waveStarted', { wave });
    assert.deepEqual(h.voices().map(line => line.id), wave === 1 ? [] : ['kiln:open:2']);
    announce.destroy();
  }
});
