import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { stationContacts } from '../src/systems/stationContacts.js';
import { SECTORS, STATION_SECTOR_BY_ID } from '../src/data/sectors.js';

function boot() {
  const bus = createBus();
  const state = { simTime: 40, player: {} };
  const contacts = { ...stationContacts };
  contacts.init({ state, bus });
  return { bus, state, contacts };
}

function rescue(bus, recordId, sectorId) {
  bus.emit('recovery:completed', { outcome: 'rescue', recoveryId: recordId, sectorId });
}

function talk(bus, contactId, stationId, role = 'barkeep') {
  bus.emit('ui:talkContact', { contactId, stationId, role, choiceId: 'rumors' });
}

test('station→sector map is built once, first sector wins', () => {
  const expected = new Map();
  for (const sector of SECTORS) {
    for (const station of sector.stations || []) {
      if (station?.id && !expected.has(station.id)) expected.set(station.id, sector.id);
    }
  }
  assert.deepEqual(new Map(Array.from(STATION_SECTOR_BY_ID, ([id, sector]) => [id, sector.id])), expected);
  assert.equal(STATION_SECTOR_BY_ID.get('station_helios').id, 'sector_helios_prime');
  assert.equal(STATION_SECTOR_BY_ID.get('station_ceres').id, 'sector_ceres_belt');
  assert.equal(STATION_SECTOR_BY_ID.get('station_missing'), undefined);
});

test('barkeep talks at two stations claim only their own sector rescue gossip', () => {
  const { bus, state, contacts } = boot();
  try {
    rescue(bus, 'rescue-helios', 'sector_helios_prime');
    rescue(bus, 'rescue-ceres', 'sector_ceres_belt');

    talk(bus, 'contact_barkeep_helios', 'station_helios');
    const helios = state.player.stationContacts.contact_barkeep_helios;
    assert.equal(helios.rescueMemory.recordId, 'rescue-helios');
    assert.equal(helios.rescueMemory.sectorId, 'sector_helios_prime');
    assert.equal(helios.rescueMemory.acknowledged, false, 'claimed this visit, heard next visit');
    assert.equal(state.stationLife.rescueNotices.sector_helios_prime, undefined);
    assert.equal(state.stationLife.rescueNotices.sector_ceres_belt.recordId, 'rescue-ceres',
      'another sector notice is untouched');

    talk(bus, 'contact_ceres_merchant', 'station_ceres', 'merchant');
    assert.equal(state.player.stationContacts.contact_ceres_merchant.rescueMemory, undefined,
      'only barkeep claims gossip');
    assert.equal(state.stationLife.rescueNotices.sector_ceres_belt.recordId, 'rescue-ceres');

    talk(bus, 'contact_barkeep_ceres', 'station_ceres');
    const ceres = state.player.stationContacts.contact_barkeep_ceres;
    assert.equal(ceres.rescueMemory.recordId, 'rescue-ceres');
    assert.equal(ceres.rescueMemory.sectorId, 'sector_ceres_belt');
    assert.equal(state.stationLife.rescueNotices.sector_ceres_belt, undefined);

    talk(bus, 'contact_barkeep_ceres', 'station_ceres');
    assert.equal(state.player.stationContacts.contact_barkeep_ceres.rescueMemory.acknowledged, true,
      'second meeting acknowledges, as before');

    rescue(bus, 'rescue-helios-again', 'sector_helios_prime');
    talk(bus, 'contact_barkeep_nowhere', 'station_missing');
    assert.equal(state.player.stationContacts.contact_barkeep_nowhere.rescueMemory, undefined);
    assert.equal(state.stationLife.rescueNotices.sector_helios_prime.recordId, 'rescue-helios-again',
      'unknown station resolves to no sector and claims nothing');
  } finally { contacts.destroy(); }
});

test('talks do not scan SECTORS: a sector added after load does not resolve', () => {
  const { bus, state, contacts } = boot();
  const fake = { id: 'sector_map_probe', stations: [{ id: 'station_map_probe' }] };
  SECTORS.push(fake);
  try {
    rescue(bus, 'rescue-probe', 'sector_map_probe');
    talk(bus, 'contact_barkeep_probe', 'station_map_probe');
    assert.equal(state.player.stationContacts.contact_barkeep_probe.rescueMemory, undefined,
      'map was built at module load, not rescanned per talk');
    assert.equal(state.stationLife.rescueNotices.sector_map_probe.recordId, 'rescue-probe');
  } finally {
    SECTORS.splice(SECTORS.indexOf(fake), 1);
    contacts.destroy();
  }
});
