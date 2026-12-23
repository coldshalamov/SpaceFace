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

test('ordinary wave-one court rock acknowledgement follows a real current Massline contact once', () => {
  const h = harness();
  latchCourtRock(h);
  const receipt = makeContact(h);
  assert.ok(receipt, 'the production impact observer generated its normal contact record');
  assert.equal(receipt.slung, false, 'a held swing is valid; release is not forced');
  assert.equal(h.state.player.masslineImpacts.latest, receipt);
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
  assert.equal(h.voices().at(-1).channel, 'bark', 'the contact yields to objective, tutorial and danger');
  assert.equal(h.voices().at(-1).text, 'Rock strike: Wasp Swarmer. Keep moving.');
  assert.equal(h.state.run.wave, 1, 'the announcer remains a read-only observer');
  h.bus.emit('tether:whipImpact', receipt);
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1,
    'duplicate delivery of the exact receipt is idempotent');
});

test('a released swing still acknowledges the exact court rock when its real contact lands', () => {
  const h = harness();
  latchCourtRock(h);
  const receipt = makeContact(h, { slung: true });
  assert.ok(receipt);
  assert.equal(receipt.slung, true);
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
});

test('the authored debris-material court slot remains eligible as its production wreck body', () => {
  const h = harness({ rockPatch: { type: 'wreck', data: { swarmArenaDebris: true,
    openingTerrainSlot: 3, tetherPayload: true } } });
  latchCourtRock(h);
  const receipt = makeContact(h);
  assert.ok(receipt, 'the current Massline observer accepts the shipped wreck collider');
  assert.equal(receipt.targetId, h.rock.id);
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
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
    latchCourtRock(h);
    makeContact(h);
    assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0,
      JSON.stringify(config));
  }
  const upgraded = harness({ ratingT: 1 });
  latchCourtRock(upgraded); makeContact(upgraded);
  assert.equal(upgraded.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0);
});

test('only a player-latched authored court rock and live hostile wave-one body can qualify', () => {
  const wrongSource = harness();
  wrongSource.state.player.tether = { active: true, targetId: 2 };
  wrongSource.bus.emit('tether:latched', { sourceId: 999, targetId: 2 });
  wrongSource.impacts.update(1 / 60, wrongSource.state);
  makeContact(wrongSource);
  assert.equal(wrongSource.voices().filter(line => line.id.includes('court-impact')).length, 0);

  const unmarked = harness({ rockPatch: { data: { tetherPayload: true } } });
  latchCourtRock(unmarked); makeContact(unmarked);
  assert.equal(unmarked.voices().filter(line => line.id.includes('court-impact')).length, 0);

  // One first-strike rule: any Swarm arena debris rock the lesson can target counts, including the gate
  // court's stockpile rocks (no opening-terrain slot at all) and later-round bank rocks.
  for (const data of [
    { swarmArenaDebris: true, openingPocket: true, stockpileId: 'gate_court', tetherPayload: true },
    { swarmArenaDebris: true, openingTerrainSlot: 8, tetherPayload: true },
  ]) {
    const debris = harness({ rockPatch: { data } });
    latchCourtRock(debris); makeContact(debris);
    assert.equal(debris.voices().filter(line => line.id.includes('court-impact')).length, 1,
      'any swarm arena debris rock earns the first rock-strike line: ' + JSON.stringify(data));
  }

  const neutral = harness();
  neutral.victim.team = neutral.player.team;
  latchCourtRock(neutral); makeContact(neutral);
  assert.equal(neutral.voices().filter(line => line.id.includes('court-impact')).length, 0);

  const posthumous = harness();
  latchCourtRock(posthumous);
  posthumous.victim.alive = false;
  makeContact(posthumous);
  assert.equal(posthumous.voices().filter(line => line.id.includes('court-impact')).length, 0);
});

test('stale, forged, non-current and unrelated contact records cannot trigger the line', () => {
  const h = harness();
  latchCourtRock(h);
  const actual = makeContact(h);
  const before = h.voices().filter(line => line.id.includes('court-impact')).length;
  h.state.simTime += 1 / 60; h.state.tick += 1;
  h.bus.emit('tether:whipImpact', actual);
  h.bus.emit('tether:whipImpact', { targetId: h.rock.id, victimId: h.victim.id, slung: true,
    time: h.state.simTime, tick: h.state.tick });
  assert.equal(h.voices().filter(line => line.id.includes('court-impact')).length, before);

  const unrelated = harness();
  latchCourtRock(unrelated);
  unrelated.state.player.tether = { active: true, targetId: 44 };
  unrelated.state.entities.set(44, { id: 44, alive: true, occupantGeneration: 404,
    type: 'asteroid', pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
    data: { swarmArenaDebris: true } });
  unrelated.impacts.update(1 / 60, unrelated.state);
  const otherRock = unrelated.state.entities.get(44);
  const receipt = makeContact(unrelated, { mass: otherRock });
  assert.equal(receipt.targetId, 44);
  assert.equal(unrelated.voices().filter(line => line.id.includes('court-impact')).length, 0);
});

test('recycled player/rock identities and absent body generations fail closed', () => {
  for (const which of ['player', 'rock']) {
    const h = harness();
    latchCourtRock(h);
    h[which].occupantGeneration += 1;
    makeContact(h);
    assert.equal(h.voices().filter(line => line.id.includes('court-impact')).length, 0, which);
  }
  const unstamped = harness();
  unstamped.rock.occupantGeneration = null;
  latchCourtRock(unstamped); makeContact(unstamped);
  assert.equal(unstamped.voices().filter(line => line.id.includes('court-impact')).length, 0);
});

test('the low-priority cue stays capped and the first clear belongs to Kiln', () => {
  const h = harness();
  h.announce._linesThisWave = 3;
  latchCourtRock(h); makeContact(h);
  assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1);
  assert.equal(h.announce._linesThisWave, 4);
  h.bus.emit('run:waveCleared', { wave: 1, killed: 1, admitted: 1 });
  assert.ok(h.voices().every(line => line.id !== 'survival:w1:clear'));
  assert.equal(h.announce._linesThisWave, 4);

  const full = harness();
  full.announce._linesThisWave = 4;
  latchCourtRock(full); makeContact(full);
  assert.equal(full.voices().filter(line => line.id === 'survival:w1:court-impact').length, 0);
});

test('a saved latest read-model receipt is not polled or replayed after a fresh announcer start', () => {
  const h = harness();
  latchCourtRock(h);
  const receipt = makeContact(h);
  assert.ok(receipt);
  const before = h.voices().length;
  h.announce.destroy();
  h.announce.init({ state: h.state, bus: h.bus });
  h.announce._speakOpening = () => true;
  h.state.run = { ...h.state.run, phase: 'wave_intro' };
  h.bus.emit('run:wavePlanned', { wave: 1, plan: h.plan });
  h.state.run = { ...h.state.run, phase: 'active' };
  h.bus.emit('tether:latched', { sourceId: h.player.id, targetId: h.rock.id });
  h.bus.emit('tether:whipImpact', receipt);
  assert.equal(h.voices().length, before, 'the same current receipt object cannot replay');
  assert.equal(h.announce._linesThisWave, 0, 'loading never polls the saved impact log for feedback');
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

test('deliberate throw contacts earn the strike; guns and bumps never do', () => {
  for (const tag of ['line_throw', 'massline_throw', 'massline_whip', 'rope_throw', 'tether_throw', 'telekinesis']) {
    const h = harness();
    telekinesisRockHit(h, { payloadPatch: { provenance: { actorId: h.player.id, tag } } });
    assert.equal(h.voices().filter(line => line.id === 'survival:w1:court-impact').length, 1, tag);
  }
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
    ['lagrange_crucible', 'the rock beside you'], ['cryo_drift', 'the rock beside you']]) {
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

test('round one does not repeat its banner question on the floor; later rounds still ask theirs', () => {
  for (const wave of [1, 2]) {
    const h = harness();
    h.announce.destroy();
    const announce = Object.create(survivalAnnounce);
    h.state.run = { ...h.state.run, wave, phase: 'wave_intro' };
    announce.init({ state: h.state, bus: h.bus });
    h.bus.emitted.length = 0;
    h.bus.emit('run:wavePlanned', { wave, plan: { packages: h.plan.packages, swarm: {} } });
    const ids = h.voices().map(line => line.id);
    assert.ok(ids.includes(`survival:w${wave}:twist`), `round ${wave} keeps its twist`);
    assert.equal(ids.includes(`survival:w${wave}:why`), wave !== 1, `round ${wave} why line`);
    announce.destroy();
  }
});
