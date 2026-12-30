// How worked a belt is has one home, state.fieldDepletion. The world, the bars and a loaded save
// all read it there.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { runMigrations, save } from '../src/save/saveSystem.js';
import { FRONTIER_RUMOR_DAY_SECONDS, frontierRumorOffer } from '../src/data/frontierRumors.js';
import { SECTORS } from '../src/data/sectors.js';
import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import {
  claimRichSeamOpportunity, fieldDepletion, fieldDepletionOf, fieldMemoryReadout, nextFieldOpportunityRecord,
  openRichSeamOpportunity, recordFieldExtraction, recoverFieldDepletion, sectorDepletionPressure,
} from '../src/systems/fieldDepletion.js';
import { readLifeLedger } from '../src/story/endings/lifeLedger.js';
import { richSeamTargetReadout } from '../src/ui/targetPanel.js';
import { cargo } from '../src/systems/cargo.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { world } from '../src/systems/world.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const STARTER = 'f_helios_starter';

function boot({ seed = 4242, arrangementVersion } = {}) {
  const sim = createSimulation({ seed, systems: [spawnBudget, cargo, fieldDepletion, world, save] });
  const { state } = sim;
  state.mode = 'flight';
  if (arrangementVersion != null) state.world.arrangementVersion = arrangementVersion;
  state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 }).id;
  return { sim, state, world: sim.registry.get('world'), saver: sim.registry.get('save') };
}
const homeOf = (e) => e.homeSectorId || e.data?.homeSectorId;
const beltRocks = (state, sectorId) => [...state.world.asteroidField.rocks, ...state.entityList]
  .filter((e) => (e.type === 'asteroid' || e.data?.asteroidSlotId != null) && e.alive !== false && e.liveEntityId == null
    && homeOf(e) === sectorId && e.data?.asteroidSlotId != null);
const seats = (rocks) => rocks.map((r) => `${r.data.fieldId}|${r.data.asteroidSlotId} ${r.pos.x.toFixed(2)},${r.pos.z.toFixed(2)}`).sort();

function continueFrom(from) {
  const envelope = JSON.parse(JSON.stringify(from.saver.serialize('ledger')));
  const next = boot({ seed: 9 });
  next.world.enterSector(HELIOS);
  const errors = [];
  next.sim.bus.on('save:error', (e) => { if (e?.slot !== 'auto') errors.push(e); });
  assert.equal(next.saver.loadEnvelope(envelope, 'ledger'), true, JSON.stringify(errors));
  return next;
}

function useUpStarter(t) {
  t.world.enterSector(HELIOS);
  for (let i = 0; i < 12; i++) recordFieldExtraction(t.state, { fieldId: STARTER, yieldU: 32 });
  // Every rock in the sector mined out: what is left standing is spent cores.
  for (const row of beltRocks(t.state, HELIOS)) Object.assign(row.data, { spentCore: true, yieldU: 0, respawnAt: 1e9 });
  t.state.simTime = 90;
  t.state.tick = 300;
  t.world.update(1 / 60, t.state);
}

test('a rock broken from across the border counts against the belt it belongs to', () => {
  const t = boot();
  t.world.enterSector(HELIOS);
  const rock = t.sim.spawn({ type: 'asteroid', pos: { x: 900, z: 0 }, radius: 8, homeSectorId: CERES,
    data: { fieldId: 'f_ceres_1', yieldU: 20, homeSectorId: CERES } });
  t.sim.bus.emit('asteroid:destroyed', { id: rock.id });
  assert.equal(fieldMemoryReadout(t.state, 'f_ceres_1').sectorId, CERES);
  assert.ok(sectorDepletionPressure(t.state, CERES).depletion > 0);
  assert.equal(sectorDepletionPressure(t.state, HELIOS).fields, 0, 'the sector the pilot was in is untouched');
  // A save written while rows were filed under the wrong sector is put right as it is read.
  t.sim.registry.get('fieldDepletion').deserialize({ fields: { f_ceres_1: { sectorId: HELIOS, depletion: 0.4 } } });
  assert.equal(fieldMemoryReadout(t.state, 'f_ceres_1').sectorId, CERES);
  t.sim.dispose();
});

test('an older save keeps its depletion: the ledger where it has a row, the old copy where it does not', () => {
  const data = {
    world: { discovery: {
      [HELIOS]: { discovered: true, visitedCount: 3, pois: {}, fieldsDepleted: { [STARTER]: 0.9, f_helios_outer: 0 } },
      [CERES]: { discovered: true, visitedCount: 1, pois: { x: {} }, fieldsDepleted: { f_ceres_1: 0.35 } },
    } },
    fieldDepletion: { schemaVersion: 2, fields: { [STARTER]: { fieldId: STARTER, sectorId: HELIOS, depletion: 0.2, extractedU: 300, destroyedCount: 12 } } },
  };
  assert.equal(runMigrations(data, 42), true);
  assert.deepEqual(data.world.discovery[CERES], { discovered: true, visitedCount: 1, pois: { x: {} } });
  assert.ok(!('fieldsDepleted' in data.world.discovery[HELIOS]));
  const t = boot();
  t.sim.registry.get('fieldDepletion').deserialize(data.fieldDepletion);
  assert.equal(fieldDepletionOf(t.state, STARTER), 0.2, 'the copy could be hours old; the ledger is not');
  assert.equal(fieldMemoryReadout(t.state, STARTER).extractedU, 300);
  assert.equal(fieldDepletionOf(t.state, 'f_ceres_1'), 0.35);
  assert.equal(fieldDepletionOf(t.state, 'f_helios_outer'), 0);
  assert.equal(runMigrations(data, 43), true, 'already current');
  t.sim.dispose();
});

test('Continue seats an old save\'s worked belts where the pilot left them', () => {
  for (const arrangementVersion of [1, 2]) {
    const before = boot({ arrangementVersion });
    recordFieldExtraction(before.state, { fieldId: 'f_helios_starter', yieldU: 400 });
    for (let i = 0; i < 4; i++) recordFieldExtraction(before.state, { fieldId: 'f_helios_starter', yieldU: 32 });
    before.world.enterSector(HELIOS);
    const was = seats(beltRocks(before.state, HELIOS));
    const after = continueFrom(before);
    assert.equal(after.state.world.arrangementVersion, arrangementVersion);
    assert.deepEqual(seats(beltRocks(after.state, HELIOS)), was, `arrangement ${arrangementVersion}`);
    before.sim.dispose();
    after.sim.dispose();
  }
});

test('a belt mined down to its cores is used up, and the onward rocks are still there after Continue', () => {
  const t = boot();
  useUpStarter(t);
  const promised = nextFieldOpportunityRecord(t.state, HELIOS);
  assert.ok(promised, 'spent cores do not count as a stocked belt');
  const onward = (state) => state.entityList.filter((e) => e.alive !== false && e.data?.opportunity === true).map((e) => e.data.asteroidSlotId).sort();
  const was = onward(t.state);
  assert.ok(was.length >= 2);
  const after = continueFrom(t);
  assert.deepEqual(onward(after.state), was, 'one rock per spot');
  t.sim.dispose();
  after.sim.dispose();
});

/** The page's copy of the sim, refreshed the way the worker sends it. */
function pageCopy(state) {
  const page = {}, differ = createDomainDiffer();
  let tick = 60;
  const publish = () => {
    for (let pass = 0; pass < 60; pass++) {
      for (const update of JSON.parse(JSON.stringify(differ.diff(state, ++tick).updates))) {
        const segs = update.segs.length === 1 ? update.segs[0].split('.') : update.segs;
        const holder = new Map([[segs[0], page[segs[0]]]]);
        applyDomainPathUpdate(holder, { ...update, segs }, new Set());
        page[segs[0]] = holder.get(segs[0]);
      }
    }
  };
  return { page, publish };
}

test('the station screen, which reads a copy of the sim, stops selling a seam the pilot has dug', () => {
  const t = boot({ seed: 7002 });
  const { page, publish } = pageCopy(t.state);
  const stations = SECTORS.flatMap((sector) => (sector.stations || []).map((station) => station.id));
  let offer = null;
  for (let day = 0; day < 40 && !offer; day++) {
    t.state.simTime = day * FRONTIER_RUMOR_DAY_SECONDS;
    offer = stations.map((id) => frontierRumorOffer(t.state, id)).find((row) => row?.kind === 'vein') || null;
  }
  assert.ok(offer, 'some bar has a vein to sell');
  publish();
  assert.equal(frontierRumorOffer(page, offer.sourceStationId)?.targetId, offer.targetId);
  recordFieldExtraction(t.state, { fieldId: offer.targetId, yieldU: 20 });
  publish();
  const now = frontierRumorOffer(t.state, offer.sourceStationId);
  assert.notEqual(now?.targetId, offer.targetId, 'the sim withdraws it');
  assert.deepEqual(frontierRumorOffer(page, offer.sourceStationId), now, 'and so does the screen');
  t.sim.dispose();
});

test('the target panel, which reads the same copy, shows a rich seam open and then worked', () => {
  const t = boot();
  const { page, publish } = pageCopy(t.state);
  const seam = { fieldId: 'f_ceres_1', activityObjectSlotId: 'seam_a' };
  const rock = { type: 'asteroid', data: seam };
  publish();
  assert.equal(richSeamTargetReadout(rock, page), null);
  openRichSeamOpportunity(t.state, { ...seam, sectorId: CERES, bonusU: 6, simTime: 0 });
  publish();
  assert.equal(richSeamTargetReadout(rock, page)?.state, 'open');
  claimRichSeamOpportunity(t.state, { ...seam, claimId: 'cut', claimedByKind: 'player', claimedById: 1, resolution: 'exploit', simTime: 1 });
  publish();
  assert.equal(richSeamTargetReadout(rock, page)?.state, 'worked');
  t.sim.dispose();
});

test('a belt only passing miners took ore from does not count as the pilot\'s work once it heals; a broken rock always does', () => {
  const t = boot();
  t.sim.bus.emit('mining:npcExtraction', { fieldId: 'f_ceres_1', sectorId: CERES, extractedU: 30 });
  recoverFieldDepletion(t.state, 1e7);
  assert.equal(fieldDepletionOf(t.state, 'f_ceres_1'), 0);
  assert.equal(readLifeLedger(t.state).fieldCount, 0);
  recordFieldExtraction(t.state, { fieldId: STARTER, yieldU: 30 });
  recoverFieldDepletion(t.state, 1e7);
  assert.equal(readLifeLedger(t.state).fieldCount, 1);
  assert.equal(readLifeLedger(t.saver.serialize('ledger')).fieldCount, 1, 'a saved game reads the same');
  t.sim.dispose();
});

test('every belt in the catalogue has one home', () => {
  const ids = SECTORS.flatMap((sector) => (sector.fields || []).map((field) => field.id));
  assert.equal(new Set(ids).size, ids.length);
});
