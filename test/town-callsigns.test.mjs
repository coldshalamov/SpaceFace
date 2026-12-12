// fh2-d-radio-town-callsigns: each place names its ships in its own style.
//
// Producer under test is the real one end to end: a real sector:enter in
// sector_helios_prime drives traffic's real spawn, the real
// traffic.update/_stepTrafficRadio picks the Helios town line near the live
// Helios station, admits it through barkDirector._admitBark onto the real
// voiceArbiter, and the surface toast reaches the real comms speaker plate
// (createComms + speakerCard over the fake HUD DOM). No callsign field is
// hand-set anywhere in this file.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  TOWN_CALLSIGN_MAX_CHARS,
  TOWN_CALLSIGN_STYLES,
  TOWN_CALLSIGN_HAIL_WINDOW,
  townCallsign,
  townCallsignForEntity,
  shipCallsignKey,
  resolveTownCallsign,
} from '../src/data/townCallsigns.js';
import { hash32 } from '../src/core/rng.js';
import { save } from '../src/save/saveSystem.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { traffic } from '../src/systems/traffic.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { createComms } from '../src/ui/comms.js';
import { createStage } from '../src/ui/stage.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const HELIOS = 'sector_helios_prime';
const SEED = 4242;
const TOWN_IDS = ['helios', 'ceres', 'tethys', 'dione', 'pallas'];
const TOWN_PATTERNS = {
  helios: /^H-\d{2}[A-Z]$/,
  ceres: /^[A-Z][a-z]+-\d{1,3}T$/,
  tethys: /^L\d-B\d{2}[A-Z]$/,
  dione: /^[A-Z][a-z]+-\d{2}[A-Z]$/,
  pallas: /^[A-Z][a-z]+-\d{1,2}-[A-Z]$/,
};

test('every town styles the same ship differently, within the plate limit, deterministically', () => {
  for (const shipId of ['ship-1', 'traffic:miner:3:1200:-400', 4177]) {
    const calls = TOWN_IDS.map((townId) => {
      const callsign = townCallsign(SEED, shipId, townId);
      assert.ok(callsign, `${townId} mints a callsign for ${shipId}`);
      assert.ok(callsign.length <= TOWN_CALLSIGN_MAX_CHARS,
        `${townId} callsign fits the name plate (${callsign})`);
      assert.match(callsign, TOWN_PATTERNS[townId], `${townId} style pattern: ${callsign}`);
      assert.equal(townCallsign(SEED, shipId, townId), callsign,
        `${townId} callsign repeats for the same seed and ship (no ambient randomness)`);
      return callsign;
    });
    assert.equal(new Set(calls).size, calls.length,
      `the same ship is called differently in every town: ${calls.join(', ')}`);
  }
  assert.equal(townCallsign(SEED, 'ship-1', 'nowhere'), null, 'unknown town mints nothing');
  assert.equal(townCallsign(SEED, '', 'helios'), null, 'a ship with no identity mints nothing');
  // The seed matters: a different run names the same hull differently somewhere.
  const otherRun = TOWN_IDS.map((townId) => townCallsign(99, 'ship-1', townId));
  const thisRun = TOWN_IDS.map((townId) => townCallsign(SEED, 'ship-1', townId));
  assert.ok(otherRun.some((callsign, i) => callsign !== thisRun[i]),
    'a different run seed re-names the fleet');
});

test('the durable identity stamps the callsign: a rematerialised hull keeps its name', () => {
  const stamped = {
    id: 4177,
    data: { worldRecordId: 'record_helios_miner_3', identityKey: 'traffic:miner:3:0:0' },
  };
  const fromEntity = townCallsignForEntity(stamped, 'helios', SEED);
  assert.ok(fromEntity);
  assert.equal(shipCallsignKey(stamped), 'record_helios_miner_3', 'durable record wins over entity id');
  // Save/load + rematerialise: only the serialised data survives, under a new
  // live entity id. The callsign must not move.
  const restored = JSON.parse(JSON.stringify({ id: 90210, data: stamped.data }));
  assert.equal(townCallsignForEntity(restored, 'helios', SEED), fromEntity,
    'same durable data under a new entity id keeps one callsign across save/load');
  assert.equal(townCallsign(SEED, 'record_helios_miner_3', 'helios'), fromEntity);
  // Plain ids still work for unstamped hulls.
  assert.equal(townCallsignForEntity({ id: 55, data: {} }, 'ceres', SEED),
    townCallsign(SEED, '55', 'ceres'));
});

// The guard's ledger exactly as traffic keeps it: last hails per town plus the
// per-ship settled salt memo. hailOnce asserts the window guarantee on the
// candidate before voicing it, mirroring the traffic path.
function hailOnce(ledger, memo, seed, shipId, townId) {
  const key = shipCallsignKey(shipId);
  const resolved = resolveTownCallsign(seed, shipId, townId, ledger, memo.get(`${townId}|${key}`) || 0);
  assert.ok(resolved && resolved.callsign, `${townId} guard resolves ${shipId}`);
  const townWindow = ledger.filter((row) => row.townId === townId).slice(-TOWN_CALLSIGN_HAIL_WINDOW);
  assert.ok(!townWindow.some((row) => row.callsign === resolved.callsign && row.shipKey !== key),
    `${townId}: ${resolved.callsign} is not voiced by two different ships inside the hail window`);
  ledger.push({ townId, shipKey: key, callsign: resolved.callsign });
  let rows = ledger.filter((row) => row.townId === townId);
  while (rows.length > TOWN_CALLSIGN_HAIL_WINDOW) {
    ledger.splice(ledger.indexOf(rows[0]), 1);
    rows = ledger.filter((row) => row.townId === townId);
  }
  memo.set(`${townId}|${key}`, resolved.salt);
  return resolved;
}

test('every town pattern space holds at least 2000 values, all plate-sized and in style', () => {
  for (const townId of TOWN_IDS) {
    const style = TOWN_CALLSIGN_STYLES[townId];
    assert.ok(style.spaceSize >= 2000, `${townId} nominal space ${style.spaceSize} >= 2000`);
    const seen = new Set();
    for (let i = 0; i < 60000; i++) {
      const callsign = style.make(hash32(7, 'space-probe', townId, i));
      assert.match(callsign, TOWN_PATTERNS[townId], `${townId} style: ${callsign}`);
      assert.ok(callsign.length <= TOWN_CALLSIGN_MAX_CHARS, `${townId} fits the plate: ${callsign}`);
      seen.add(callsign);
    }
    assert.ok(seen.size >= 2000,
      `${townId} reaches at least 2000 distinct callsigns (saw ${seen.size} in 60000 hashes)`);
  }
});

test('200 ships per town in fleets of 24 alive at once never share a callsign', () => {
  // Traffic-style durable identities, the reviewer's plausible-fleet scheme.
  const ids = Array.from({ length: 200 }, (_, i) => `traffic:hauler:${i}:${1200 + i * 137}:${-400 + i * 89}`);
  for (const townId of TOWN_IDS) {
    const ledger = [];
    const memo = new Map();
    for (let start = 0; start < ids.length; start += 24) {
      const fleet = ids.slice(start, start + 24);
      const names = new Map();
      // Two hail rounds per fleet, as ships alive together would hail.
      for (let round = 0; round < 2; round++) {
        for (const id of fleet) names.set(id, hailOnce(ledger, memo, SEED, id, townId).callsign);
      }
      assert.equal(new Set(names.values()).size, names.size,
        `${townId} fleet of ${names.size} alive at once answers to ${names.size} distinct names`);
      for (const callsign of names.values()) {
        assert.match(callsign, TOWN_PATTERNS[townId], `${townId} guarded style: ${callsign}`);
      }
    }
  }
});

test('a colliding second ship salts deterministically and keeps its salted name across hails', () => {
  // Real collision pairs at seed 4242 (pure hash): Helios H-99P, Pallas Idle-30-W.
  const pairs = [
    { townId: 'helios', first: 'probe-77', second: 'probe-221' },
    { townId: 'pallas', first: 'ship-130', second: 'ship-361' },
  ];
  for (const { townId, first, second } of pairs) {
    const pure = townCallsign(SEED, first, townId);
    assert.equal(townCallsign(SEED, second, townId), pure,
      `${townId} pair really collides on the pure hash (${pure})`);
    const ledger = [];
    const memo = new Map();
    const firstHail = hailOnce(ledger, memo, SEED, first, townId);
    assert.equal(firstHail.callsign, pure, `${townId} first ship keeps the plain name`);
    assert.equal(firstHail.salt, 0, `${townId} first ship needs no salt`);
    const secondHail = hailOnce(ledger, memo, SEED, second, townId);
    assert.ok(secondHail.salt > 0, `${townId} second ship salts instead of sharing ${pure}`);
    assert.notEqual(secondHail.callsign, pure, `${townId} salted name differs`);
    assert.match(secondHail.callsign, TOWN_PATTERNS[townId], `${townId} salted name stays in style`);
    assert.equal(townCallsign(SEED, second, townId, secondHail.salt), secondHail.callsign,
      `${townId} salted name is the deterministic rehash`);
    // 20 further hails, interleaved with other ships voicing in the same town:
    // the salted ship keeps its salted name, the first ship keeps its plain one.
    for (let round = 0; round < 20; round++) {
      const again = hailOnce(ledger, memo, SEED, second, townId);
      assert.equal(again.callsign, secondHail.callsign,
        `${townId} salted ship keeps one name across hails (round ${round})`);
      assert.equal(again.salt, secondHail.salt, `${townId} settled salt does not drift`);
      hailOnce(ledger, memo, SEED, `other-${townId}-${round}`, townId);
    }
    assert.equal(hailOnce(ledger, memo, SEED, first, townId).callsign, pure,
      `${townId} first ship still answers to the plain name`);
  }
});

test('a real save/load round-trip keeps every town callsign for the same ship', () => {
  const freighter = {
    id: 4177, type: 'ship', alive: true, pos: { x: 1200, z: -400 }, vel: { x: 0, z: 0 }, radius: 6,
    flags: { persistent: true },
    data: {
      worldRecordId: 'wr_helios_miner_3', identityKey: 'traffic:miner:3:1200:-400',
      trafficRole: 'miner', role: 'miner', durable: true,
    },
  };
  const before = {};
  for (const townId of TOWN_IDS) before[townId] = townCallsignForEntity(freighter, townId, SEED);
  const shellState = (entity) => ({
    meta: { seed: SEED, playtimeS: 5, createdAt: 'test' },
    save: { currentSlot: null },
    playerId: 7,
    player: { credits: 0, cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 10, capMass: 10 } },
    economy: {}, factions: {},
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, records: { byId: {} } },
    missions: { boards: {}, active: [], completedLog: [], nextId: 1 },
    story: { beatIndex: 0 }, automation: { drones: [], meta: {} }, crafting: { queues: {} }, settings: {},
    entityList: [entity],
    entities: new Map([[entity.id, entity]]),
    simTime: 12, tick: 4,
  });
  const player = {
    id: 7, type: 'ship', alive: true, pos: { x: 10, z: -5 }, vel: { x: 0, z: 0 },
    flags: { persistent: true }, data: { defId: 'ship_kestrel' },
  };
  const state = shellState(freighter);
  state.entityList = [player, freighter];
  state.entities.set(player.id, player);
  save.state = state;
  save.registry = { get: () => null };
  const serialized = save.serializeData();
  const roundTripped = JSON.parse(JSON.stringify(serialized.entities.persistent || []));
  assert.ok(roundTripped.some((row) => row.data && row.data.worldRecordId === 'wr_helios_miner_3'),
    'the freighter serialises as a persistent entity with its durable identity');
  const spawned = [];
  const fresh = shellState({ id: 999, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: { persistent: true }, data: {} });
  fresh.entities.clear();
  fresh.entityList.length = 0;
  save.state = fresh;
  save.helpers = { spawnEntity: (spec) => { const e = Object.assign({ alive: true }, spec); spawned.push(e); return e; } };
  save._spawnPersistentEntities(roundTripped, new Map());
  const restored = spawned.find((row) => row.data && row.data.worldRecordId === 'wr_helios_miner_3');
  assert.ok(restored, 'the real restore path respawns the freighter');
  for (const townId of TOWN_IDS) {
    assert.equal(townCallsignForEntity(restored, townId, SEED), before[townId],
      `${townId} callsign survives save/load (${before[townId]})`);
  }
});

function bootSim() {
  const heliosDef = SECTORS.find((sector) => sector.id === HELIOS);
  assert.ok(heliosDef, 'helios sector def exists');
  const systems = [
    spawnBudget, voiceArbiter, barkDirector, traffic, cargo, economy, factions, heat,
    encounterDirector, npcJobsRuntime,
  ];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  sim.spawn({
    type: 'station', team: 2, pos: { x: 1280, z: -420 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_helios', name: 'Helios Station' },
  });
  sim.spawn({
    type: 'station', team: 2, pos: { x: -920, z: 1080 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_coalition', name: 'Coalition Yard' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1200, z: -400 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const surfaces = [];
  bus.on('barkDirector:voice', (payload) => {
    if (!payload || payload.reason !== 'traffic-radio') return;
    receipts.push(payload);
  });
  bus.on('voice:surface', (payload) => {
    if (payload && String(payload.id || '').startsWith('trafficRadio:')) surfaces.push(payload);
  });
  bus.emit('sector:enter', { sectorId: HELIOS, sector: heliosDef });
  return { sim, state, bus, player, receipts, surfaces };
}

function advance(sim, seconds) {
  sim.runTicks(Math.round(seconds * 60));
}

test('live traffic radio near Helios names each hailer by its Helios callsign, repeatably', () => {
  const h = bootSim();
  advance(h.sim, 170);

  const townReceipts = h.receipts.filter((r) => r.townId === 'helios');
  assert.ok(townReceipts.length >= 1,
    `automatic traffic radio speaks near Helios (receipts: ${h.receipts.length})`);
  const byShip = new Map();
  for (const receipt of townReceipts) {
    assert.ok(receipt.speakerName && receipt.callsign,
      `town hail carries a callsign: ${JSON.stringify(receipt)}`);
    assert.equal(receipt.speakerName, receipt.callsign, 'receipt names its speaker once, consistently');
    assert.match(receipt.callsign, TOWN_PATTERNS.helios, `Helios style: ${receipt.callsign}`);
    assert.ok(receipt.callsign.length <= TOWN_CALLSIGN_MAX_CHARS, 'fits the plate');
    const entity = h.state.entities.get(receipt.entityId);
    assert.ok(entity, 'the speaking freighter is a live entity');
    // The admitted name is the ship's town callsign under its settled guard
    // salt (0 unless a different ship voiced the plain name inside the
    // town hail window first) — traffic's own memo is the settling record.
    const settledSalt = (traffic._townCallsignSaltByShip
      && traffic._townCallsignSaltByShip.get(`helios|${shipCallsignKey(entity)}`)) || 0;
    assert.equal(receipt.callsign, townCallsign(SEED, entity, 'helios', settledSalt),
      'admitted speaker equals the ship\'s guarded town callsign');
    // Rematerialise/save-load of this very ship: serialised data, new live id.
    const restored = JSON.parse(JSON.stringify({ id: 60606, data: entity.data }));
    assert.equal(townCallsign(SEED, restored, 'helios', settledSalt), receipt.callsign,
      'the callsign survives a save/load of the speaking ship');
    const prev = byShip.get(receipt.entityId);
    if (prev != null) {
      assert.equal(receipt.callsign, prev, 'the same ship keeps one callsign across hails');
    }
    byShip.set(receipt.entityId, receipt.callsign);
    // The director ledger (the admission record) carries the same speaker.
    const ledger = (h.state.barkDirectorRuntime && h.state.barkDirectorRuntime.voiceLedger) || [];
    const row = ledger.find((entry) => entry.voiceId === receipt.voiceId);
    assert.ok(row, `ledger holds the admission for ${receipt.voiceId}`);
    assert.equal(row.speakerName, receipt.callsign, 'ledger speaker is the town callsign');
  }
  // The arbiter surfaces most admitted lines (some expire queued behind the
  // floor); every surfaced town line carries its callsign, and at least one does.
  const surfacedTown = h.surfaces.filter((entry) =>
    townReceipts.some((r) => r.voiceId === entry.id));
  assert.ok(surfacedTown.length >= 1, 'the voice floor surfaced a town hail');
  for (const surface of surfacedTown) {
    const receipt = townReceipts.find((r) => r.voiceId === surface.id);
    assert.equal(surface.speakerName, receipt.callsign,
      'surfaced speaker is the town callsign');
  }

  // Determinism through the live producer: a fresh run on the same seed names
  // its first town hailer the same way.
  const again = bootSim();
  advance(again.sim, 90);
  const againTown = again.receipts.filter((r) => r.townId === 'helios');
  assert.ok(againTown.length >= 1, 'second run speaks near Helios');
  const firstEntity = again.state.entities.get(againTown[0].entityId);
  const againSalt = (traffic._townCallsignSaltByShip
    && traffic._townCallsignSaltByShip.get(`helios|${shipCallsignKey(firstEntity)}`)) || 0;
  assert.equal(againTown[0].callsign, townCallsign(SEED, firstEntity, 'helios', againSalt));
  assert.equal(againTown[0].callsign, townReceipts[0].callsign,
    'same seed, same first town callsign');
});

test('the comms speaker plate shows the town callsign for a live town hail', (t) => {
  const h = bootSim();
  const { doc, restore } = installDom();
  // The fake DOM has no insertAdjacentHTML; the other comms mounts patch it the same way.
  const hudCreateElement = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = hudCreateElement(tag);
    node.insertAdjacentHTML = (_, html) => { node.innerHTML += html; };
    return node;
  };
  const root = doc.createElement('div');
  root.id = 'ui-root';
  doc.body.appendChild(root);
  const stage = createStage({ document: doc });
  const comms = createComms({
    state: h.state, bus: h.bus, stage,
    screenManager: { top: () => null, isOpen: () => false },
  });
  t.after(() => { comms.destroy(); stage.destroy(); restore(); });

  let shownName = null;
  let shownLine = null;
  for (let step = 0; step < 40 && !shownName; step++) {
    advance(h.sim, 10);
    comms.tickLines();
    shownName = doc.querySelector('.sf-speaker__name')?.textContent || null;
    shownLine = doc.querySelector('.sf-speaker__line')?.textContent || null;
  }
  const townReceipts = h.receipts.filter((r) => r.townId === 'helios');
  assert.ok(townReceipts.length >= 1, 'a town hail aired while comms listened');
  assert.ok(shownName, 'the speaker plate showed a named voice');
  assert.ok(townReceipts.some((r) => r.callsign === shownName),
    `plate name "${shownName}" is a live town callsign (${townReceipts.map((r) => r.callsign).join(', ')})`);
  assert.ok(shownLine && shownLine.length >= 20, `plate carries the hail text: ${shownLine}`);
  assert.ok(townReceipts.some((r) => r.text === shownLine),
    'plate text is the admitted hail text');
});
