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
  townCallsign,
  townCallsignForEntity,
  shipCallsignKey,
} from '../src/data/townCallsigns.js';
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
  ceres: /^[A-Z][a-z]+-\d{1,2}T$/,
  tethys: /^L\d-B\d{2}[A-Z]$/,
  dione: /^[A-Z][a-z]+-[A-Z]$/,
  pallas: /^[A-Z][a-z]+-\d$/,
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
    assert.equal(receipt.callsign, townCallsignForEntity(entity, 'helios', SEED),
      'admitted speaker equals the ship\'s town callsign');
    // Rematerialise/save-load of this very ship: serialised data, new live id.
    const restored = JSON.parse(JSON.stringify({ id: 60606, data: entity.data }));
    assert.equal(townCallsignForEntity(restored, 'helios', SEED), receipt.callsign,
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
  assert.equal(againTown[0].callsign, townCallsignForEntity(firstEntity, 'helios', SEED));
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
