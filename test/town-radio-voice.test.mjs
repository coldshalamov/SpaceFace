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
  townRadioKindForRole,
  townRadioTownForSectorId,
  withTownSignOff,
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
        assert.ok(line.text.length >= 20 && line.text.length <= 90,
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

// A town line as aired: the bank text verbatim, or trimmed with the town
// sign-off closing it (one pick in four).
function isAiredTownLine(town, kind, text) {
  return town.lines[kind].some((l) => l.text === text || withTownSignOff(l.text, town.signOff) === text);
}

function airedTownTextIn(town, text) {
  return TOWN_RADIO_EVENT_KINDS.some((kind) => isAiredTownLine(town, kind, text));
}

test('sign-offs air as the closing clause of one line in four, never over ninety characters', () => {
  for (const town of TOWN_RADIO_TOWNS) {
    let signed = 0;
    let total = 0;
    for (const kind of TOWN_RADIO_EVENT_KINDS) {
      for (let sequence = 0; sequence < 40; sequence++) {
        const picked = pickTownRadioLine({ townId: town.townId, kind, seed: 777, sequence });
        assert.ok(picked && picked.text.length <= 90,
          `${town.townId}/${kind} aired line stays bark-sized: ${picked && picked.text}`);
        assert.ok(isAiredTownLine(town, kind, picked.text),
          `${town.townId}/${kind} aired line is a bank line${picked.text.endsWith(town.signOff) ? ' with its sign-off' : ''}: ${picked.text}`);
        total++;
        if (picked.text.endsWith(town.signOff)) signed++;
      }
    }
    const ratio = signed / total;
    assert.ok(ratio >= 0.15 && ratio <= 0.35,
      `${town.townId} sign-off airs on roughly one line in four (got ${signed}/${total})`);
  }
});

test('voice order is faction bank first, then town bank (the hook today, distinct towns sharing a faction)', () => {
  const factionBanks = {
    faction_test: {
      hauler: [{ id: 'faction_test_hauler_01', text: 'Faction yard hauler, priced and patient.' }],
    },
  };
  const factionPick = pickTownRadioLine({
    townId: 'helios', kind: 'hauler', seed: 5, sequence: 3,
    factionId: 'faction_test', factionBanks,
  });
  assert.ok(factionPick && factionPick.source === 'faction'
    && factionPick.text === 'Faction yard hauler, priced and patient.',
  `a faction bank for the speaking ship's faction beats the town bank (got: ${factionPick && factionPick.text})`);

  // No faction bank for faction_mts yet: the hook falls through to the town
  // bank, and the three faction_mts towns still sound distinct by town.
  const tethys = pickTownRadioLine({ townId: 'tethys', kind: 'hauler', seed: 5, sequence: 3, factionId: 'faction_mts' });
  const dione = pickTownRadioLine({ townId: 'dione', kind: 'hauler', seed: 5, sequence: 3, factionId: 'faction_mts' });
  const pallas = pickTownRadioLine({ townId: 'pallas', kind: 'hauler', seed: 5, sequence: 3, factionId: 'faction_mts' });
  for (const [townId, picked] of [['tethys', tethys], ['dione', dione], ['pallas', pallas]]) {
    assert.ok(picked && picked.source === 'town' && picked.townId === townId,
      `${townId} falls through the empty faction hook to its own bank`);
  }
  assert.ok(tethys.text !== dione.text && dione.text !== pallas.text && tethys.text !== pallas.text,
    'the faction_mts towns carry distinct lines already, by town');
});

test('the one shared role table maps traffic roles onto town bank kinds', () => {
  assert.equal(townRadioKindForRole('hauler'), 'hauler');
  assert.equal(townRadioKindForRole('courier'), 'courier');
  assert.equal(townRadioKindForRole('miner'), 'miner');
  assert.equal(townRadioKindForRole('patrol'), 'patrol');
  assert.equal(townRadioKindForRole('freighter'), 'hauler');
  assert.equal(townRadioKindForRole('bogus'), null);
  assert.equal(townRadioKindForRole(null), null);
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
  assert.ok(isAiredTownLine(townRadioTownForSectorId('sector_helios_prime'), 'hauler', townLine.text),
    'picked text is in the Helios hauler bank (sign-off variant allowed)');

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
    assert.equal(receipt.register, 'chatter',
      'tuned-band rotation is called chatter, never a claimed ship event');
    assert.ok(TOWN_RADIO_EVENT_KINDS.includes(receipt.townKind),
      `town line rides a bank rotation kind (got ${receipt.townKind})`);
    assert.ok(isAiredTownLine(heliosTown, receipt.townKind, receipt.text),
      `Helios ${receipt.townKind} line comes from the Helios bank: ${receipt.text}`);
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
    assert.equal(receipt.register, 'chatter');
    assert.ok(isAiredTownLine(ceresTown, receipt.townKind, receipt.text),
      `Ceres ${receipt.townKind} line comes from the Ceres bank: ${receipt.text}`);
    assert.ok(!airedTownTextIn(heliosTown, receipt.text),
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

test('tuned band never stalls mute when the town bank is exhausted: 900 simulated seconds at Helios', () => {
  const h = bootNearTown({ sectorId: 'sector_helios_prime', stationId: 'station_helios' });
  const heliosTown = townRadioTownForSectorId('sector_helios_prime');
  // Everything a player actually hears on this band: generic band-channel
  // lines (including the exhaustion fallback) and aired Helios town lines.
  const surfaces = [];
  h.bus.on('voice:surface', (payload) => {
    if (!payload) return;
    if (payload.channel === 'band' || airedTownTextIn(heliosTown, payload.text)) {
      surfaces.push({ t: Number(h.state.simTime) || 0, text: payload.text, channel: payload.channel });
    }
  });

  let sampledUntil = -1;
  let maxRefusalsInSecond = 0;
  let repeatRefusals = 0;
  for (let second = 0; second < 900; second++) {
    advance(h.sim, 1);
    const now = Number(h.state.simTime) || 0;
    const ring = (h.state.barkDirectorRuntime && h.state.barkDirectorRuntime.radioRefusals) || [];
    const fresh = ring.filter((row) => row && Number(row.t) > sampledUntil);
    maxRefusalsInSecond = Math.max(maxRefusalsInSecond, fresh.length);
    repeatRefusals += fresh.filter((row) => row.reason === 'repeat-line').length;
    sampledUntil = now;
  }

  assert.ok(surfaces.length >= 20, `the band keeps speaking for 900 s (${surfaces.length} surfaced lines)`);
  assert.ok(surfaces[0].t <= 60, `first band line surfaces promptly (t=${surfaces[0].t})`);
  let maxGap = 0;
  for (let i = 1; i < surfaces.length; i++) {
    maxGap = Math.max(maxGap, surfaces[i].t - surfaces[i - 1].t);
  }
  assert.ok(maxGap <= 60, `no silent gap over 60 s in 900 s at Helios (max gap ${maxGap.toFixed(1)} s)`);
  assert.ok(maxRefusalsInSecond <= 2,
    `no tick spams refusals (worst second saw ${maxRefusalsInSecond})`);
  assert.ok(repeatRefusals <= 40,
    `bank exhaustion costs at most one refusal per slot, not a 60-per-second stall (${repeatRefusals} total)`);
  assert.ok(h.state.bandRadio.sequence >= 40,
    `the band sequence keeps advancing through exhaustion (sequence ${h.state.bandRadio.sequence})`);
  assert.ok(h.townReceipts.length >= 24,
    `town voice resumes after its lines age out of the repeat window (${h.townReceipts.length} town receipts)`);
  const lastTown = h.townReceipts[h.townReceipts.length - 1];
  assert.ok(lastTown && lastTown.t > 700, `town voice is still speaking late in the run (last t=${lastTown && lastTown.t})`);
});

test('far from any town station the band keeps its generic channel voice', () => {
  const far = bootNearTown({
    sectorId: 'sector_helios_prime', stationId: 'station_helios', playerOffsetWu: 9000,
  });
  advance(far.sim, 60);
  assert.equal(far.townReceipts.length, 0,
    'no town voice is imposed across the sector away from its station');
});
