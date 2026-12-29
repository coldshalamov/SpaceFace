import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { WORLD_EVENT_DAY_S, WORLD_EVENTS } from '../src/data/worldEvents.js';
import { bindPlants, FLIGHT_PLANT_STRIDE, loadPlants } from '../src/runtime/plantRuntime.js';
import { AUDIO_RECIPE_BY_ID, resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';
import { WORLD_EVENT_STAGERS, worldEventsPlant } from '../src/systems/plants/worldEventsPlant.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const DT = 1 / 60;

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

function harness(t, sectorId = HELIOS, plant = worldEventsPlant) {
  const state = {
    tick: 0, simTime: 0, mode: 'flight', playerId: 1, run: null,
    world: { currentSectorId: sectorId }, entities: new Map(), entityList: [],
    meta: { seed: 4242 }, player: {}, ui: {}, input: {},
    combat: { attachments: { byId: {} } }, story: { flags: {} }, traffic: { freighters: [] },
  };
  const bus = createBus();
  const messages = [], cues = [];
  bus.on('comms:popup', p => messages.push(p));
  bus.on('audio:cue', p => cues.push(p));
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const body = {
        ...spec, id: spec.id ?? nextId++, alive: true, data: { ...spec.data },
        pos: { x: 0, z: 0, ...spec.pos }, vel: { x: 0, z: 0, ...spec.vel },
      };
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
    removeEntity(id) {
      const body = state.entities.get(id);
      if (!body) return false;
      body.alive = false;
      state.entities.delete(id);
      state.entityList.splice(state.entityList.indexOf(body), 1);
      return true;
    },
  };
  const inst = Object.create(plant);
  inst.init({ state, bus, helpers });
  t.after(() => inst.destroy());
  helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60 });
  function at(now) {
    state.simTime = now;
    state.tick++;
    inst.update(DT, state);
  }
  return { at, inst, state, bus, helpers, messages, cues };
}

test('Continue reclaims a displaced resident before the first orphan sweep and cleans it up on exit', t => {
  const { at, inst, bus, helpers, state } = harness(t);
  const resident = helpers.spawnEntity({ type: 'wreck', pos: { x: 847, z: 31 },
    data: { transientSector: true, worldEvent: 'resident:helios_spine_grab' } });
  bus.emit('save:loaded', {});
  at(1);
  assert.deepEqual(inst.kit.residentsOf('helios_spine_grab'), [resident]);
  assert.equal(resident.pos.x, 847);
  bus.emit('sector:exit', {});
  assert.equal(state.entities.has(resident.id), false);
});

test('the Adventure flight door rings once for the Candle barge; Swarm omits the runner', async t => {
  const flight = await loadPlants('adventure');
  assert.ok(flight.children.includes(worldEventsPlant));
  assert.ok(!(await loadPlants('swarm')).children.includes(worldEventsPlant));
  const { at, messages, cues } = harness(t, HELIOS, bindPlants({ 0: worldEventsPlant }));
  for (let tick = 0; tick < FLIGHT_PLANT_STRIDE; tick++) at(1000 + tick * DT);
  assert.equal(messages.length, 0);
  assert.equal(cues.length, 0);
  for (let tick = 0; tick < FLIGHT_PLANT_STRIDE * 2; tick++) at(1300 + tick * DT);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].sender, 'Helios traffic');
  assert.equal(messages[0].text, "Candle barge out of Coalition for the Array. All lanes hold still till it's by.");
  assert.deepEqual(cues.map(p => p.id), ['world.toll']);
});

test('each timetable row announces at its own lead, cues at the pilot and closes once', t => {
  for (const row of WORLD_EVENTS) {
    const { at, inst, state, messages, cues } = harness(t, row.sectorId);
    inst.stagers = {}; // Radio and clock work independently of any cast dialogue.
    // Park the pilot thousands of world units from the anchor/path start: a
    // positional cue there is culled past ~1140wu, so the bell must ride at d=0.
    const player = state.entities.get(1);
    player.pos.x = 9999;
    player.pos.z = -8888;
    const start = row.firstDay * WORLD_EVENT_DAY_S + row.offsetS;
    const announce = start - row.announceS;
    at(announce - DT);
    assert.equal(messages.length, 0, row.id);
    at(announce);
    assert.equal(messages.length, 1, row.id);
    assert.equal(messages[0].sender, row.sender);
    assert.equal(messages[0].text, row.announce);
    assert.equal(cues[0].id, row.cue);
    assert.deepEqual(cues[0].position, { x: 9999, z: -8888 }, `${row.id} bell cued at the pilot, not the site`);
    at(announce + 1);
    at(start + row.liveS - DT);
    assert.equal(messages.length, 1, row.id);
    assert.equal(cues.length, 1, row.id);
    at(start + row.liveS);
    at(start + row.liveS + DT);
    assert.deepEqual(messages.map(p => p.text), [row.announce, row.after], row.id);
    assert.equal(messages[1].sender, row.sender);
  }
});

function stageBarge(inst) {
  const calls = [];
  inst.stagers = {
    helios_candle_barge: {
      start(kit, occ) {
        calls.push(['start', occ.elapsedS]);
        occ.mem.casket = kit.payload('world_event_casket', { pos: kit.at(occ.row.path[0]) });
      },
      update(kit, occ, dt) { calls.push(['update', occ.elapsedS, kit.dt, dt]); },
      onImpact(kit, occ, p) { calls.push(['impact', occ.mem.casket.id, p.bId]); },
      stop(kit, occ) { calls.push(['stop', occ.mem.casket.alive]); },
    },
  };
  return calls;
}

test('the barge keeps one occurrence through impacts and stops before retirement at 1535', t => {
  const { at, inst, state, bus, messages } = harness(t);
  const calls = stageBarge(inst);
  at(1320);
  const casket = state.entityList[1];
  assert.equal(casket.data.worldEvent, 'helios_candle_barge:2');
  bus.emit('physics:impact', { aId: 1, bId: casket.id });
  at(1400);
  at(1535);
  at(1536);
  bus.emit('physics:impact', { aId: 1, bId: casket.id });
  assert.deepEqual(calls, [
    ['start', 0], ['update', 0, DT, DT], ['impact', casket.id, casket.id],
    ['update', 80, DT, DT], ['stop', true],
  ]);
  assert.equal(state.entities.has(casket.id), false);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text, 'Barge is at the Array. Lanes are open.');
});

test('leaving mid-barge retires its cast silently; returning joins at elapsed time', t => {
  const { at, inst, state, messages } = harness(t);
  const calls = stageBarge(inst);
  at(1400);
  assert.equal(inst.kit.owned.size, 1);
  state.world.currentSectorId = CERES;
  at(1401);
  assert.deepEqual(calls, [['start', 80], ['update', 80, DT, DT], ['stop', true]]);
  assert.equal(inst.kit.owned.size, 0);
  assert.equal(state.entityList.length, 1);
  state.world.currentSectorId = HELIOS;
  at(1402);
  assert.deepEqual(calls[3], ['start', 82]);
  assert.equal(messages.length, 1);
});

test('Mill residents hear grinds outside their shift; only the live row receives its occurrence', t => {
  const { at, inst, bus, state, helpers } = harness(t, CERES);
  const heard = [];
  const onEvent = (kit, occ, name, p) => heard.push([kit.sectorId, occ?.key ?? null, name, p.id]);
  inst.stagers = {
    ceres_long_change: {
      resident(kit, row) {
        if (!kit.residentsOf(row.id).length) kit.wreck({ resident: row.id, pos: kit.at(row.anchor) });
      },
      start() {}, update() {}, onEvent,
    },
    ceres_rock_rain: { onEvent },
    helios_candle_barge: { onEvent },
  };
  at(1000);
  bus.emit('mill:ground', { id: 1 });
  at(1451);
  bus.emit('mill:ground', { id: 2 });
  assert.deepEqual(heard, [
    [CERES, null, 'mill:ground', 1], [CERES, null, 'mill:ground', 1],
    [CERES, 'ceres_long_change:2', 'mill:ground', 2], [CERES, null, 'mill:ground', 2],
  ]);
  assert.equal(inst.kit.residents.size, 1);
  for (const reset of ['a restart', 'sector:exit']) {
    if (reset === 'sector:exit') bus.emit(reset, { sectorId: CERES });
    else { const stagers = inst.stagers; startOver(inst, { state, bus, helpers }); inst.stagers = stagers; }
    assert.equal(state.entityList.length, 1, reset);
    const orphan = helpers.spawnEntity({ type: 'wreck', data: { worldEvent: 'resident:ceres_long_change' } });
    at(1452);
    assert.equal(state.entities.has(orphan.id), false, reset);
    assert.equal(inst.kit.residents.size, 1);
  }
  inst.destroy();
  bus.emit('mill:ground', { id: 3 });
  assert.equal(heard.length, 4);
  assert.equal(state.entityList.length, 1);
});

test('the registered stagers physically stage the Candle barge at 1320s, announced at 1300s', t => {
  const { at, inst, state, messages } = harness(t);
  assert.equal(inst.stagers, WORLD_EVENT_STAGERS);
  at(1300);
  assert.deepEqual(messages.map(p => p.text), ["Candle barge out of Coalition for the Array. All lanes hold still till it's by."]);
  at(1320);
  const staged = state.entityList.filter(b => b.data?.worldEvent === 'helios_candle_barge:2');
  assert.ok(staged.length >= 2, `barge convoy staged, got ${staged.length}`);
  assert.ok(staged.some(b => b.type === 'ship' && b.data.defId === 'ship_atlas'), 'atlas lead');
  assert.ok(staged.some(b => b.data.payloadType === 'world_event_casket'), 'casket payload');
  at(1535);
  assert.equal(state.entities.has(staged[0].id), false, 'convoy retired at live end');
});

test('every timetable row has a stager that puts bodies on the live clock', t => {
  for (const row of WORLD_EVENTS) {
    const stager = WORLD_EVENT_STAGERS[row.id];
    assert.ok(stager?.start && stager?.update, row.id);
    const { at, state } = harness(t, row.sectorId);
    const start = row.firstDay * WORLD_EVENT_DAY_S + row.offsetS;
    at(start);
    at(start + 1);
    // Rock rain disowns its stones on purpose, so count bodies either way.
    const bodies = state.entityList.filter(b => b.id !== 1
      && (typeof b.data?.worldEvent === 'string' && b.data.worldEvent.includes(row.id)
        || b.data?.worldEvent === undefined));
    assert.ok(bodies.length >= 1 && state.entityList.length > 1, `${row.id} staged bodies`);
  }
});

test('each announcement cue resolves to a playable audio recipe', () => {
  for (const cueId of ['world.toll', 'world.hooter', 'world.forgeBell']) {
    const recipeId = resolveAudioCueRecipeId(cueId);
    assert.ok(recipeId, `${cueId} resolves`);
    assert.ok(AUDIO_RECIPE_BY_ID[recipeId], `${cueId} -> ${recipeId} is a real recipe`);
  }
  for (const row of WORLD_EVENTS) assert.ok(resolveAudioCueRecipeId(row.cue), row.id);
  // The hooter is the established layered foghorn stack, not its lone 68Hz fundamental.
  assert.equal(resolveAudioCueRecipeId('world.hooter'), 'sfx_hauler_foghorn');
  assert.deepEqual(AUDIO_RECIPE_BY_ID.sfx_hauler_foghorn.layers,
    ['sfx_hauler_horn_fund', 'sfx_hauler_horn_fifth', 'sfx_hauler_horn_breath']);
});

test('loading an earlier save re-announces the occurrence it rolled back', t => {
  const { at, inst, state, bus, helpers, messages } = harness(t);
  inst.stagers = {};
  at(1300);
  assert.equal(messages.length, 1);
  at(1310);
  assert.equal(messages.length, 1);
  startOver(inst, { state, bus, helpers });
  inst.stagers = {};
  at(1301);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text, messages[0].text);
  at(1302);
  assert.equal(messages.length, 2, 'still only once in the restored world');
});

test('the scrap bell pays once per occurrence across a save taken after the pay', t => {
  const VESTA = 'sector_vesta_forge';
  const row = WORLD_EVENTS.find(r => r.id === 'vesta_scrap_bell');
  const start = row.firstDay * WORLD_EVENT_DAY_S + row.offsetS; // 2200, key ...:3
  const { at, inst, state, bus, helpers, messages } = harness(t, VESTA);
  assert.equal(inst.stagers, WORLD_EVENT_STAGERS);
  const pays = [];
  bus.on('economy:grantCredits', p => pays.push(p.amount));
  const bellLine = 'That bell\'s paid plate. Tow it clean, it\'s yours.';
  const hitFreighter = () => {
    const freighter = inst.kit.residentsOf(row.id)[0];
    assert.ok(freighter, 'dead freighter resident staged');
    bus.emit('physics:impact', { aId: 1, bId: freighter.id });
  };

  at(start);
  hitFreighter();
  hitFreighter();
  assert.deepEqual(pays, [250], 'one pay in the live occurrence');
  assert.equal(messages.filter(m => m.text === bellLine).length, 1);
  assert.equal(state.story.flags['we_scrapPaid:vesta_scrap_bell:3'], true, 'pay gate is a durable story flag');

  // A save taken now carries the flag whole; loading it re-stages the occurrence
  // in the restored world but must not pay a second time.
  const savedFlags = JSON.parse(JSON.stringify(state.story.flags));
  startOver(inst, { state, bus, helpers });
  state.story.flags = savedFlags; // what saveSystem restores from the save
  at(start);
  hitFreighter();
  assert.deepEqual(pays, [250], 'no second pay after load of a post-pay save');
  assert.equal(messages.filter(m => m.text === bellLine).length, 2,
    'flavour history reset with the world, so the hint line speaks again');

  // A fresh game starts with empty flags and a cleared spoken history: the bell
  // pays and speaks again, once the host has started the moment over.
  state.story.flags = {};
  startOver(inst, { state, bus, helpers });
  at(start);
  hitFreighter();
  assert.deepEqual(pays, [250, 250], 'a new game pays its own occurrence once');
  assert.equal(messages.filter(m => m.text === bellLine).length, 3);
});

// K5: one regional clock across long absences.

test('a long jump lands on the current occurrence only and the next boundary still fires', t => {
  const { at, inst, state, messages } = harness(t);
  const calls = stageBarge(inst);
  at(1400); // helios_candle_barge:2 live (1320..1535), announce window already open
  assert.deepEqual(messages.map(p => p.text), [
    "Candle barge out of Coalition for the Array. All lanes hold still till it's by.",
  ]);
  // One jump to day 16/17 Helios time: the live row there is the customs comb
  // (day 16: 9960..10110). No missed barge/customs tick replays.
  at(10000);
  assert.equal(messages.length, 2, 'only the landing occurrence announces');
  assert.equal(messages[1].text, 'Customs line forming off the Ceres gate. Hold your course, open your hold.');
  assert.equal(calls.filter(c => c[0] === 'start').length, 1, 'no barge restart for missed days 3..16');
  assert.ok(!messages.some(p => p.text === 'Barge is at the Array. Lanes are open.'),
    'the day-2 after line is not replayed after the jump');
  at(10300); // customs:16 after (10110..10410); barge:17 announce window opens (10320-20)
  at(10320); // barge:17 live start, exact tick
  at(10534); // barge:17 liveEnd-1
  assert.equal(messages.length, 4, 'no after line before the exact liveEnd tick');
  const liveCasket = state.entityList.find(b => b.data?.worldEvent === 'helios_candle_barge:17');
  assert.ok(liveCasket?.alive, 'the landing occurrence cast is still staged and unresolved at liveEnd-1');
  at(10535); // barge:17 liveEnd, exact tick
  assert.deepEqual(messages.map(p => p.text), [
    "Candle barge out of Coalition for the Array. All lanes hold still till it's by.",
    'Customs line forming off the Ceres gate. Hold your course, open your hold.',
    "Candle barge out of Coalition for the Array. All lanes hold still till it's by.",
    "Corridor's swept. Carry on.",
    'Barge is at the Array. Lanes are open.',
  ]);
  assert.deepEqual(calls, [
    ['start', 80], ['update', 80, DT, DT], ['stop', true],
    ['start', 0], ['update', 0, DT, DT], ['update', 214, DT, DT], ['stop', true],
  ], 'barge:2 stops silently at the jump; barge:17 runs its full exact window');
});

test('jumping past the live window retires the previous cast instead of leaving it staged', t => {
  const { at, inst, state, messages } = harness(t);
  const calls = stageBarge(inst);
  at(1400);
  const casket = state.entityList[1];
  assert.equal(casket.data.worldEvent, 'helios_candle_barge:2');
  // Continuous play retires this cast at 1535 (liveEnd). A single jump to the
  // next occurrence's soon window (1800, barge:3) must reconcile to the same
  // empty state, not leave barge:2 bodies staged under barge:3's preview.
  at(1800);
  assert.deepEqual(calls, [
    ['start', 80], ['update', 80, DT, DT], ['stop', true],
  ], 'barge:2 stop at the first tick past its live window (jump landed 1800)');
  assert.equal(inst.kit.owned.size, 0, 'no owned barge:2 bodies remain at 1800');
  assert.equal(state.entities.has(casket.id), false, 'barge:2 casket removed at 1800');
  assert.equal(messages.length, 1, 'barge:3 announce window (1900) has not opened at 1800');
});

test('loading into the same announce interval does not announce or cue again', t => {
  const { at, inst, state, bus, helpers, messages, cues } = harness(t);
  inst.stagers = {};
  at(1300);
  at(1310);
  assert.equal(messages.length, 1, 'barge:2 announced once before the save');
  assert.equal(cues.length, 1);
  const savedFlags = JSON.parse(JSON.stringify(state.story.flags));
  startOver(inst, { state, bus, helpers }); // the load path: teardown + boot again
  inst.stagers = {};
  state.story.flags = savedFlags; // what the save restores; simTime is still 1310
  at(1310);
  assert.equal(messages.length, 1,
    'same-interval load at tick 1310 must not re-announce helios_candle_barge:2, got ' + messages.length);
  assert.equal(cues.length, 1, 'same-interval load at tick 1310 must not re-cue, got ' + cues.length);
  at(1311);
  assert.equal(messages.length, 1, 'still only once on the next tick');
});

test('loading into the same live interval restages the cast once and retires it once', t => {
  const { at, inst, state, bus, helpers, messages } = harness(t);
  const key = 'helios_candle_barge:2';
  const staged = () => state.entityList.filter(b => b.data?.worldEvent === key);
  at(1400);
  const before = staged();
  assert.ok(before.length >= 2, 'convoy staged before the save, got ' + before.length);
  startOver(inst, { state, bus, helpers });
  at(1400);
  const after = staged();
  assert.equal(after.length, before.length, 'one restaged cast after the load, not a doubled one');
  assert.ok(after.every(b => !before.some(old => old.id === b.id)), 'pre-load bodies were retired by the teardown');
  const marker = messages.length;
  at(1535);
  assert.equal(staged().length, 0, 'the restaged cast retires at liveEnd');
  assert.deepEqual(messages.slice(marker).map(p => p.text), [
    'Barge is at the Array. Lanes are open.',
  ], 'exactly one after line for the loaded occurrence');
});

test('new game resets the spoken latch and the opening exemption holds again', t => {
  const VESTA = 'sector_vesta_forge';
  const { at, inst, state, bus, helpers, messages } = harness(t);
  inst.stagers = {};
  at(1300);
  assert.equal(messages.length, 1, 'barge:2 announced in the old campaign');
  // New Game on the retained host: fresh flags, clock back to zero, plant restarted.
  state.story.flags = {};
  state.simTime = 0;
  startOver(inst, { state, bus, helpers });
  inst.stagers = {};
  at(1199);
  assert.equal(messages.length, 1, 'no preview in the opening two days of the new campaign');
  state.world.currentSectorId = VESTA;
  at(1199);
  at(1200);
  assert.equal(messages.length, 1, 'Vesta opening preview (ingot soon at 1200) does not announce early');
  state.world.currentSectorId = HELIOS;
  at(1300);
  assert.equal(messages.length, 2, 'barge:2 announces fresh in the new campaign');
  assert.equal(messages[1].text, messages[0].text);
  at(1310);
  assert.equal(messages.length, 2, 'and only once in the new campaign');
});

test('two regions interleaved keep independent latches and one live cast each', t => {
  const { at, inst, state, messages } = harness(t, HELIOS);
  const calls = [];
  const mk = () => ({
    start(kit, occ) { calls.push(['start', occ.key, occ.elapsedS]); },
    update() {},
    stop(kit, occ) { calls.push(['stop', occ.key]); },
  });
  inst.stagers = { helios_candle_barge: mk(), ceres_long_change: mk() };
  const step = (sectorId, now) => { state.world.currentSectorId = sectorId; at(now); };
  step(HELIOS, 1300); // barge:2 announce window opens
  step(CERES, 1436); // long_change:2 announce window opens (1451-15)
  step(CERES, 1451); // long_change:2 live start
  step(HELIOS, 1500); // back mid-barge (elapsed 180); no second barge announce
  step(HELIOS, 1535); // barge:2 exact liveEnd
  step(CERES, 1560); // back mid-long-change (elapsed 109); no second long announce
  step(CERES, 1571); // long_change:2 exact liveEnd
  assert.deepEqual(messages.map(p => p.text), [
    "Candle barge out of Coalition for the Array. All lanes hold still till it's by.",
    'Long change. Watch off the Mill, fresh watch at the turn.',
    'Barge is at the Array. Lanes are open.',
    'Fresh watch on the Mill.',
  ]);
  assert.deepEqual(calls, [
    ['start', 'ceres_long_change:2', 0],
    ['stop', 'ceres_long_change:2'],
    ['start', 'helios_candle_barge:2', 180],
    ['stop', 'helios_candle_barge:2'],
    ['start', 'ceres_long_change:2', 109],
    ['stop', 'ceres_long_change:2'],
  ]);
});
