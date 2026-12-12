// fh2-d-radio-town-lines: each first-hour town sounds like itself on the radio.
//
// Producer under test is the real one end to end: a real band:tune (the radio
// tuner's bus event, src/ui/bandHud.js) on the real bandRadio system, a real
// player hull parked by a real spawned town station in the town's sector, and
// the generic rotation going through the real picker (selectBandLine in
// src/data/bandRadio.js -> pickTownRadioLine in src/data/townRadioVoice.js),
// spoken through the bark director's real admission gate (barkDirector._admitBark:
// mode tag, ten-minute line memory, speaker gap) onto the real voice arbiter.
// No field is hand-set to fake a town line.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import { selectBandLine } from '../src/data/bandRadio.js';
import {
  TOWN_RADIO_EVENT_KINDS,
  TOWN_RADIO_TOWNS,
  pickTownRadioLine,
  townRadioTownForSectorId,
} from '../src/data/townRadioVoice.js';
import { bandRadio } from '../src/systems/bandRadio.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';

const TOWNS = [
  { townId: 'helios', sectorId: 'sector_helios_prime', stationId: 'station_helios' },
  { townId: 'ceres', sectorId: 'sector_ceres_belt', stationId: 'station_ceres' },
  { townId: 'tethys', sectorId: 'sector_tethys_junction', stationId: 'station_tethys' },
  { townId: 'dione', sectorId: 'sector_dione_lane', stationId: 'station_dione' },
  { townId: 'pallas', sectorId: 'sector_pallas_drift', stationId: 'station_drift' },
];

test('every first-hour town has a disjoint 6-10 line bank for every traffic-radio event kind', () => {
  assert.deepEqual(TOWN_RADIO_TOWNS.map((t) => t.townId).sort(),
    TOWNS.map((t) => t.townId).sort());
  for (const spec of TOWNS) {
    const town = townRadioTownForSectorId(spec.sectorId);
    assert.ok(town, `${spec.sectorId} resolves to a town voice`);
    assert.equal(town.stationId, spec.stationId, `${spec.townId} keys on its real station`);
    assert.ok(town.signOff && town.countsLike && town.phrases.length >= 2,
      `${spec.townId} style card carries sign-off, counting habit and phrases`);
    for (const kind of TOWN_RADIO_EVENT_KINDS) {
      const lines = town.lines[kind];
      assert.ok(lines.length >= 6 && lines.length <= 10,
        `${spec.townId}/${kind} bank holds ${lines.length} lines (want 6-10)`);
      assert.equal(new Set(lines.map((l) => l.text)).size, lines.length,
        `${spec.townId}/${kind} lines are distinct`);
      for (const line of lines) {
        assert.ok(line.id.startsWith(`town_${spec.townId}_${kind}_`), `${line.id} is namespaced`);
        assert.ok(line.text.length >= 20 && line.text.length <= 110,
          `${line.id} reads at bark size: ${line.text}`);
      }
    }
  }
  // The same event kind yields a different bank in every other town: no shared text.
  for (const kind of TOWN_RADIO_EVENT_KINDS) {
    const seen = new Map();
    for (const town of TOWN_RADIO_TOWNS) {
      for (const line of town.lines[kind]) {
        assert.ok(!seen.has(line.text),
          `${kind} line shared by ${seen.get(line.text)} and ${town.townId}: ${line.text}`);
        seen.set(line.text, town.townId);
      }
    }
  }
});

test('town picks are deterministic from the seed and walk past recent history', () => {
  const first = pickTownRadioLine({ townId: 'ceres', kind: 'miner', seed: 4242, sequence: 7 });
  const again = pickTownRadioLine({ townId: 'ceres', kind: 'miner', seed: 4242, sequence: 7 });
  assert.deepEqual(again, first, 'same seed + sequence picks the same line (no ambient randomness)');
  const avoided = pickTownRadioLine({
    townId: 'ceres', kind: 'miner', seed: 4242, sequence: 7, recentLineIds: [first.id],
  });
  assert.ok(avoided && avoided.id !== first.id && avoided.text !== first.text,
    'a line in the recent history is never picked again while alternatives remain');
  assert.equal(pickTownRadioLine({ townId: 'nowhere', kind: 'miner', seed: 1, sequence: 0 }), null);
  assert.equal(pickTownRadioLine({ townId: 'ceres', kind: 'bogus', seed: 1, sequence: 0 }), null);
});

test('real picker: a deed/faction-channel line wins when set, the town bank fills generic rotation', () => {
  const deed = selectBandLine('the_margin', {
    eventKeys: { 'player.clear_lane': true },
    townId: 'helios', townKind: 'hauler',
  }, 4242, 0, 'sector_helios_prime');
  assert.ok(deed && deed.eventKey === 'player.clear_lane',
    `active deed line beats the town bank (got: ${deed && (deed.id || deed.text)})`);

  const townLine = selectBandLine('the_margin', {
    eventKeys: {}, townId: 'helios', townKind: 'hauler',
  }, 4242, 0, 'sector_helios_prime');
  assert.ok(townLine && townLine.townId === 'helios' && townLine.eventKind === 'hauler',
    'with no deed line set, generic rotation near Helios is the Helios bank');
  assert.ok(townRadioTownForSectorId('sector_helios_prime')
    .lines.hauler.some((l) => l.text === townLine.text), 'picked text is in the Helios hauler bank');

  const otherTown = selectBandLine('the_margin', {
    eventKeys: {}, townId: 'ceres', townKind: 'hauler',
  }, 4242, 0, 'sector_ceres_belt');
  assert.equal(otherTown.townId, 'ceres', 'the same picker call in Ceres water speaks Ceres');

  const noTown = selectBandLine('the_margin', { eventKeys: {} }, 4242, 0, 'sector_helios_prime');
  assert.ok(noTown && !noTown.townId, 'without town context the original channel pick stands');
});

function bootNearTown({ sectorId, stationId, playerOffsetWu = 200, seed = 4242 }) {
  const sectorDef = SECTORS.find((s) => s.id === sectorId)
    || [{ id: sectorId, stations: [] }][0];
  const sim = createSimulation({ seed, systems: [voiceArbiter, barkDirector, bandRadio] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  const station = sim.spawn({
    type: 'station', team: 2, pos: { x: 1000, z: -400 }, radius: 42, mass: 1e6,
    data: { stationId, name: stationId },
  });
  const player = sim.spawn({
    type: 'ship', team: 0,
    pos: { x: 1000 + playerOffsetWu, z: -400 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;

  const townReceipts = [];
  const queuedAtReceipt = new Map();
  bus.on('barkDirector:voice', (payload) => {
    if (!payload || payload.reason !== 'town-radio') return;
    townReceipts.push(payload);
    const arbiter = sim.registry.get('voiceArbiter');
    const queue = arbiter && arbiter.queue;
    const ids = [
      ...(queue && queue.active ? [queue.active] : []),
      ...((queue && queue.pending) || []),
    ].map((entry) => entry.id);
    queuedAtReceipt.set(payload.voiceId, ids.includes(payload.voiceId));
  });

  // The real tuner event a player makes in the radio tuner (src/ui/bandHud.js).
  bus.emit('band:tune', { channelId: 'concord_bulletin', source: 'radio-tuner' });
  void sectorDef;
  return { sim, state, bus, player, station, townReceipts, queuedAtReceipt };
}

function advance(sim, seconds) {
  sim.runTicks(Math.round(seconds * 60));
}

test('live band near Helios Station speaks Helios lines; near Ceres Refinery, Ceres lines', () => {
  const helios = bootNearTown({ sectorId: 'sector_helios_prime', stationId: 'station_helios' });
  advance(helios.sim, 90);
  assert.ok(helios.townReceipts.length >= 1,
    `Helios town voice speaks on the tuned band (receipts: ${helios.townReceipts.length})`);
  const heliosTown = townRadioTownForSectorId('sector_helios_prime');
  for (const receipt of helios.townReceipts) {
    assert.equal(receipt.townId, 'helios');
    assert.ok(TOWN_RADIO_EVENT_KINDS.includes(receipt.register),
      `town line rides a traffic event kind (got ${receipt.register})`);
    assert.ok(heliosTown.lines[receipt.register].some((l) => l.text === receipt.text),
      `Helios ${receipt.register} line comes from the Helios bank: ${receipt.text}`);
    assert.equal(helios.queuedAtReceipt.get(receipt.voiceId), true,
      `arbiter queue held ${receipt.voiceId} at receipt time`);
  }
  const texts = helios.townReceipts.map((r) => r.text);
  assert.equal(new Set(texts).size, texts.length,
    `no town line repeats inside its recent history: ${texts.join(' | ')}`);

  const ceres = bootNearTown({ sectorId: 'sector_ceres_belt', stationId: 'station_ceres' });
  advance(ceres.sim, 90);
  assert.ok(ceres.townReceipts.length >= 1,
    `Ceres town voice speaks on the tuned band (receipts: ${ceres.townReceipts.length})`);
  const ceresTown = townRadioTownForSectorId('sector_ceres_belt');
  for (const receipt of ceres.townReceipts) {
    assert.equal(receipt.townId, 'ceres');
    assert.ok(ceresTown.lines[receipt.register].some((l) => l.text === receipt.text),
      `Ceres ${receipt.register} line comes from the Ceres bank: ${receipt.text}`);
    assert.ok(!heliosTown.lines[receipt.register].some((l) => l.text === receipt.text),
      'the Ceres line is not a Helios line');
  }

  // Determinism through the live producer: a fresh run on the same seed speaks
  // the same first town line.
  const heliosAgain = bootNearTown({ sectorId: 'sector_helios_prime', stationId: 'station_helios' });
  advance(heliosAgain.sim, 90);
  assert.ok(heliosAgain.townReceipts.length >= 1, 'second Helios run speaks');
  assert.equal(heliosAgain.townReceipts[0].text, helios.townReceipts[0].text,
    'same seed, same first town line');
  assert.equal(heliosAgain.townReceipts[0].register, helios.townReceipts[0].register);
});

test('far from any town station the band keeps its generic channel voice', () => {
  const far = bootNearTown({
    sectorId: 'sector_helios_prime', stationId: 'station_helios', playerOffsetWu: 9000,
  });
  advance(far.sim, 60);
  assert.equal(far.townReceipts.length, 0,
    'no town voice is imposed across the sector away from its station');
});
