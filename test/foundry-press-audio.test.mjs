// LOOK-6 — the start press is heard. The room owner hands each press's crusher phase (the same pure
// clock the bite uses, trap origin included) to emitFoundryPressCues every tick; it emits one
// `audio:foundryPress` edge per phase per cycle, and the audio owner turns warning into a hydraulic
// hiss and surge into a clang plus a 60 Hz thump, one voice per press. No AudioContext here.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import { resolveLadderBinding } from '../src/audio/sampleLibrary.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { FOUNDRY_CRUSHER_WAVE_PERIOD, planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { swarmMachineKillWord } from '../src/data/swarmJuice.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { FOUNDRY_PRESS_CUE_EVENT, emitFoundryPressCues } from '../src/systems/foundryGate.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { survivalArena } from '../src/systems/survivalArena.js';

const DT = 1 / 60;

function boot({ wave = 1, still = true } = {}) {
  const hall = planFoundryHall({ at: { x: 700, z: -650 } });
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave, phase: 'active' });
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: hall.start }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  getCombatKernel(ctx).setKillHandler((victim) => { victim.alive = false; });
  const toys = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave, seed: 4, hall });
  const room = Object.assign(Object.create(survivalArena), {
    ctx, bus, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0,
    _deferredFields: still ? [] : null,
  });
  const ram = toys.find(toy => toy.ram === true);
  assert.ok(ram, 'the start press installs its ram');
  state.simTime = 5;
  state.tick = 300;
  noteSwarmPilotAction(state);
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 260 };
  pilot.vel = { x: 0, z: 0 };
  const cues = [], shopCues = [];
  bus.on(FOUNDRY_PRESS_CUE_EVENT, payload => (payload.shop ? shopCues : cues).push({ ...payload, at: state.simTime }));
  // R13-6 publishes each trap trip on the machine clock (its own test pins this contract).
  const clocks = [];
  bus.on('foundry:machineClock', payload => clocks.push({ ...payload, at: state.simTime }));
  return { state, bus, pilot, room, ram, toys, cues, shopCues, clocks };
}

function run({ state, room }, bodies, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    state.simTime += DT;
    for (const body of bodies) {
      if (body.alive === false) continue;
      body.pos.x += body.vel.x * DT;
      body.pos.z += body.vel.z * DT;
    }
    room._tickToys(DT, state);
  }
}

/** Feed cues to the real audio owner with a stub play; track the live voices per press. */
function audioHost(playerPos) {
  const host = Object.create(audio);
  host.state = { entities: new Map([[1, { id: 1, pos: { ...playerPos } }]]), playerId: 1 };
  host.rt = { voices: [] };
  const played = [], captions = [];
  let pressId = null;
  let maxPerPress = 0;
  host.play = (recipeId, opts) => {
    const voice = { recipeId, opts, pressId };
    played.push(voice);
    if (opts.caption) captions.push(opts.caption); // play() owns the words it was handed
    host.rt.voices.push(voice);
    return voice;
  };
  host._dropVoiceAt = (idx) => { host.rt.voices.splice(idx, 1); };
  return {
    host, played, captions,
    hearAll(cues) {
      for (const cue of cues) {
        pressId = cue.id;
        host._onFoundryPress(cue);
        const live = new Map();
        for (const v of host.rt.voices) live.set(v.pressId, (live.get(v.pressId) || 0) + 1);
        for (const n of live.values()) maxPerPress = Math.max(maxPerPress, n);
      }
    },
    get maxPerPress() { return maxPerPress; },
  };
}

test('one full start-press cycle emits warning, surge and calm exactly once, at the press', () => {
  const world = boot();
  const { ram, cues } = world;
  const firstWarning = ram.firstWarningDelayS;
  const { warningS, surgeS, calmS } = ram.cycle;
  // From calm at 5 s through the first warning, the stroke and most of the calm after it.
  run(world, [], firstWarning + warningS + surgeS + calmS * 0.8 - 5);

  assert.deepEqual(cues.map(cue => cue.phase), ['warning', 'surge', 'calm']);
  for (const cue of cues) {
    assert.equal(cue.id, 'foundry_start_press');
    assert.equal(cue.x, ram.anvil.x);
    assert.equal(cue.z, ram.anvil.z);
  }
  const wanted = [firstWarning, firstWarning + warningS, firstWarning + warningS + surgeS];
  cues.forEach((cue, i) => assert.ok(Math.abs(cue.at - wanted[i]) <= DT + 1e-9,
    `${cue.phase} fires on the crusher's own edge (${cue.at.toFixed(3)} vs ${wanted[i]})`));

  const ear = audioHost({ x: ram.anvil.x, z: ram.anvil.z - 260 });
  ear.hearAll(cues);
  assert.deepEqual(ear.played.map(v => v.recipeId), ['sfx_salvage_plate', 'sfx_kill_sine'],
    'warning hisses, surge clangs and thumps, calm is silent');
  const [hiss, clang] = ear.played;
  assert.equal(hiss.opts.rate, 0.7);
  assert.equal(hiss.opts.gain, 0.55);
  assert.deepEqual(hiss.opts.position, { x: ram.anvil.x, z: ram.anvil.z });
  assert.equal(clang.opts.ladderId, 'ladder_station_heavy');
  assert.equal(clang.opts.gain, 1, 'the clang plays at its asset gain');
  assert.deepEqual(clang.opts.position, { x: ram.anvil.x, z: ram.anvil.z });
  assert.equal(ear.maxPerPress, 1, 'one voice per press at a time');
  assert.equal(ear.host.rt.voices.length, 1, 'the surge cut the warning voice instead of stacking');
  assert.ok(ear.played.every(v => v.opts.captionOwned === true),
    'the borrowed recipes never caption as a salvage plate or a kill');
  assert.deepEqual(ear.captions.map(c => c.text), ['Press about to drop.'], 'only the warning is captioned');
});

test('shop presses walk the corners, announce the stroke and take a thrown Wasp on the beat', () => {
  const world = boot();
  const { state, pilot, toys, shopCues, bus } = world;
  const shops = toys.filter(toy => toy.shop);
  assert.equal(shops.length, 20);
  assert.ok(shops.every(toy => toy.hallPress && !toy.trap));
  assert.deepEqual([...new Set(shops.map(toy => toy.firstWarningDelayS))].sort(), [12, 14, 16, 18]);
  const ram = shops.find(toy => toy.firstWarningDelayS === 12);
  const bites = [];
  bus.on('combat:crushed', hit => bites.push(hit));
  run(world, [], 8);
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1, ram.anvil), id: 2, alive: true,
    pos: { ...ram.anvil }, vel: { x: 0, z: 0 } };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  state.entities.set(enemy.id, enemy);
  recordImpulseProvenance(enemy, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
  run(world, [enemy], 0.4);
  assert.equal(enemy.alive, true);
  run(world, [enemy], 6);
  assert.equal(bites[0]?.attackerId, pilot.id);
  assert.equal(bites[0].lethal, true);
  assert.equal(swarmMachineKillWord(bites[0]), 'PRESSED');
  assert.equal(new Set(shopCues.map(cue => cue.id)).size, shops.length);
  const local = shopCues.filter(cue => cue.id === ram.pressId);
  assert.deepEqual(local.map(cue => cue.phase), ['warning', 'surge', 'calm']);
  const ear = audioHost(ram.anvil);
  ear.hearAll(local);
  assert.deepEqual(ear.played.map(v => v.recipeId), ['sfx_salvage_plate', 'sfx_kill_sine']);
  assert.equal(ear.captions.length, 0);
});

test('a trap stroke also emits warning and surge, each once', () => {
  const world = boot();
  const { state, pilot, ram, cues, clocks } = world;
  assert.ok(ram.trap, 'the start press carries its trap bed');
  const enemy = { ...makeEnemySpawnSpec('wasp_swarmer', 1,
    { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 10 }), id: 2, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  enemy.pos = { x: ram.anvil.x, z: ram.anvil.z - ram.trap.bedHalfZ - 10 };
  enemy.vel = { x: 0, z: 60 };
  state.entities.set(enemy.id, enemy);
  recordImpulseProvenance(enemy, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });

  run(world, [enemy], 1.5);

  assert.equal(clocks.length, 1, 'the trap tripped once');
  const trip = clocks[0];
  const tellS = trip.trapTellS;
  assert.ok(Number.isFinite(tellS) && tellS > 0, 'the trap publishes its short tell');
  assert.deepEqual(cues.map(cue => cue.phase), ['warning', 'surge', 'calm'],
    'the trap stroke is heard: hiss, drop, then the calm');
  assert.ok(cues.every(cue => cue.id === ram.pressId));
  assert.ok(Math.abs(cues[0].at - trip.at) <= DT + 1e-9,
    `the hiss starts on the trap trip (${cues[0].at.toFixed(3)} vs ${trip.at.toFixed(3)})`);
  assert.ok(Math.abs(cues[1].at - (cues[0].at + tellS)) <= DT + 1e-9,
    `the drop lands after the short trap tell (${(cues[1].at - cues[0].at).toFixed(3)} s)`);

  const ear = audioHost({ x: ram.anvil.x, z: ram.anvil.z - 260 });
  ear.hearAll(cues);
  assert.deepEqual(ear.played.map(v => v.recipeId), ['sfx_salvage_plate', 'sfx_kill_sine']);
  assert.equal(ear.maxPerPress, 1);
});

test('cue layer: a short trap-shaped stroke from mid-calm is heard once each, then the ambient cycle', () => {
  // R13-6's trap shape (0.35 s tell, 0.6 s stroke, tripped from calm, ambient cycle restarting one
  // calm later) fed tick by tick through the latch and the real audio owner. This is the cue layer
  // only; the room-level trap test above is the one that proves the sim's trap clock reaches it.
  const bus = createBus();
  const cues = [];
  let now = 0;
  bus.on(FOUNDRY_PRESS_CUE_EVENT, payload => cues.push({ ...payload, at: now }));
  const toy = { pressId: 'foundry_start_press', anvil: { x: 10, z: -20 } };
  const tellS = 0.35;
  const strokeS = 0.6;
  const tripAt = 5;
  const phaseAt = (s) => {
    if (s < tripAt) return 'calm';
    if (s < tripAt + tellS) return 'warning';
    if (s < tripAt + tellS + strokeS) return 'surge';
    if (s < tripAt + tellS + strokeS + 4.5) return 'calm';
    if (s < tripAt + tellS + strokeS + 4.5 + 1.5) return 'warning';
    if (s < tripAt + tellS + strokeS + 4.5 + 2.5) return 'surge';
    return 'calm';
  };
  for (let tick = 0; tick <= Math.round(14 / DT); tick++) {
    now = tick * DT;
    emitFoundryPressCues(toy, phaseAt(now), bus);
  }
  assert.deepEqual(cues.map(cue => cue.phase), ['warning', 'surge', 'calm', 'warning', 'surge', 'calm'],
    'the trap stroke and the ambient stroke after it each sound once per edge');
  assert.ok(Math.abs(cues[0].at - tripAt) <= DT + 1e-9, 'the hiss starts on the trip');
  assert.ok(Math.abs(cues[1].at - (tripAt + tellS)) <= DT + 1e-9, 'the drop follows the short tell');

  const ear = audioHost({ x: 10, z: -200 });
  ear.hearAll(cues.slice(0, 3));
  assert.deepEqual(ear.played.map(v => v.recipeId), ['sfx_salvage_plate', 'sfx_kill_sine'],
    'a trap stroke hisses then clangs and thumps');
  assert.equal(ear.maxPerPress, 1, 'one voice per press through the short tell');
});

test('the round crusher speaks as its own press, one voice each', () => {
  const world = boot({ wave: FOUNDRY_CRUSHER_WAVE_PERIOD, still: false });
  const { ram, toys, cues } = world;
  const crusher = toys.find(toy => toy.id === 'foundry_crusher');
  assert.ok(crusher && crusher.pressId, 'the round crusher carries its press id');
  run(world, [], 20);
  const ids = new Set(cues.map(cue => cue.id));
  assert.ok(ids.has(ram.pressId) && ids.has(crusher.pressId), 'both presses are heard');
  for (const id of ids) {
    const phases = cues.filter(cue => cue.id === id).map(cue => cue.phase);
    for (let i = 1; i < phases.length; i++) assert.notEqual(phases[i], phases[i - 1], `${id} never repeats an edge`);
  }
  // Put the pilot between them so both are in earshot.
  const ear = audioHost({ x: (ram.anvil.x + crusher.anvil.x) / 2, z: (ram.anvil.z + crusher.anvil.z) / 2 });
  ear.hearAll(cues);
  assert.equal(ear.maxPerPress, 1, 'one voice per press at a time');
  assert.ok(ear.host.rt.voices.length <= 2);
});

test('the latch fires a skipped phase in order, stays quiet on a first calm, and ignores toys without a press', () => {
  const bus = createBus();
  const seen = [];
  bus.on(FOUNDRY_PRESS_CUE_EVENT, payload => seen.push(payload.phase));
  const toy = { pressId: 'p', anvil: { x: 1, z: 2 } };
  emitFoundryPressCues(toy, 'calm', bus);
  emitFoundryPressCues(toy, 'calm', bus);
  assert.deepEqual(seen, [], 'a press first seen at rest says nothing');
  emitFoundryPressCues(toy, 'warning', bus);
  emitFoundryPressCues(toy, 'warning', bus);
  emitFoundryPressCues(toy, 'calm', bus); // a hitch swallowed the whole stroke
  assert.deepEqual(seen, ['warning', 'surge', 'calm'], 'the drop is never lost');
  emitFoundryPressCues({ anvil: { x: 0, z: 0 } }, 'warning', bus);
  emitFoundryPressCues(toy, 'warning', null);
  assert.equal(seen.length, 3);
});

test('the press voices are real assets, and a press beyond 600 WU is silent', () => {
  const ids = new Set(RECIPES.map(recipe => recipe.id));
  assert.ok(ids.has('sfx_salvage_plate') && ids.has('sfx_kill_sine'));
  const sine = RECIPES.find(recipe => recipe.id === 'sfx_kill_sine');
  assert.equal(sine.wave, 'sine');
  assert.equal(sine.baseFreq, 60);
  assert.ok(resolveLadderBinding('ladder_station_heavy'), 'the clang sample is bound');

  const ear = audioHost({ x: 0, z: 0 });
  ear.hearAll([
    { id: 'far', phase: 'warning', x: 601, z: 0 },
    { id: 'near', phase: 'warning', x: 599, z: 0 },
  ]);
  assert.deepEqual(ear.played.map(v => v.pressId), ['near']);
});
