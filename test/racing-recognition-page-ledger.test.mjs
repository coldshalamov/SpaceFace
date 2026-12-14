// HUNT-FIX-PAGE-2 row 3 — the race board lists every takedown of the session.
//
// The worker builds the heats and emits race:takedown; the production bridge flattens it and
// the racing HUD's own listener (not this test) records it in the page ledger the race board
// renders. Nothing here writes the ledger by hand or injects a receipt into it: the only
// writers are the real HUD listener and the cap it feeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { racingOfferFor } from '../src/data/raceLevels.js';
import { configureRacingCorridorSession } from '../src/world/racingCorridor.js';
import { createRacingOpponents } from '../src/missions/racingOpponents.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { mountRacingHud } from '../src/ui/racingHud.js';
import { renderRacingRecognition } from '../src/ui/racingRecognition.js';
import { fakeDom, textLines } from './helpers/fake-dom.mjs';

const SEED = 4242;

function memoryStorage() {
  const rows = new Map();
  return {
    getItem(key) { return rows.has(key) ? rows.get(key) : null; },
    setItem(key, value) { rows.set(key, String(value)); },
  };
}

// Worker side: the same fixture shape test/inf50-al-hf-10.test.mjs drives — the real
// createRacingOpponents heat, the player shoved into Rook's line, his real shutter contact
// posting the receipt on the sim bus. No physics port, so the legacy shutter fallback voices it.
function workerHeat() {
  const sector = { id: 'sector_tethys_junction' };
  const player = {
    id: 1, type: 'ship', alive: true, radius: 18, rot: 0, mass: 20,
    pos: { x: 1_000_000, z: 1_000_000 }, vel: { x: 0, z: 0 }, data: { name: 'You' },
  };
  const state = {
    mode: 'flight', simTime: 1, tick: 60, meta: { seed: SEED }, playerId: 1,
    entities: new Map([[1, player]]), entityList: [player],
    world: { currentSectorId: sector.id, sectors: { [sector.id]: sector } },
    missions: { active: [] }, settings: { gameplay: {} }, ui: {}, input: { actions: {} },
  };
  configureRacingCorridorSession(state, true);
  let nextId = 10;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: nextId++, alive: true,
        pos: { x: spec.pos.x, z: spec.pos.z },
        vel: { x: 0, z: 0 },
        data: spec.data,
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      state.entities.delete(id);
      const index = state.entityList.findIndex((row) => row.id === id);
      if (index >= 0) state.entityList.splice(index, 1);
    },
  };
  const offer = racingOfferFor('practice_level_junction_return');
  const mission = {
    id: 'heat-takedown', type: 'race', status: 'active',
    params: {
      ...offer.params, raceMode: 'race', raceOpponents: 1, raceDifficulty: 'club',
      raceStartSimS: 0, gridUntilSimS: 0,
    },
  };
  const bus = createBus();
  const receipts = [];
  bus.on('race:takedown', (row) => receipts.push(row));
  const pack = createRacingOpponents({ state, bus, helpers });
  state.entityList.push({
    id: 'tally-shutter', alive: true, radius: 20, pos: { x: 2_000_000, z: 2_000_000 },
    data: { name: 'Tally customs shutter', raceSetPiece: { id: 'tally_customs_shutter', kind: 'shutter' } },
  });
  return { state, player, mission, pack, receipts };
}

// The two production ticks that put Rook on the shutter, then shove the player into his line.
function shoveRookIntoShutter({ state, player, mission, pack }) {
  state.simTime += 0.1;
  pack.update(mission);
  const rook = state.entities.get(pack.inspect().rivals[0].entityId);
  rook.pos.x = 2_000_012;
  rook.pos.z = 2_000_000;
  state.simTime += 0.1;
  pack.update(mission);
  player.pos.x = rook.pos.x - 28;
  player.pos.z = rook.pos.z;
  player.vel.x = 50;
  player.vel.z = 0;
  state.simTime += 0.1;
  pack.update(mission);
}

test('a bridged worker takedown reaches the race board through the racing HUD listener', () => {
  const worker = workerHeat();
  shoveRookIntoShutter(worker);
  assert.equal(worker.receipts.length, 1, 'the worker heat posted exactly one takedown');
  const payload = worker.receipts[0];
  assert.equal(payload.name, 'Rook Six');

  // The production bridge: the worker emit is projected onto the page wire.
  const projected = projectBridgeEvent('race:takedown', payload);
  assert.equal(projected.dropped, false, 'the takedown payload crosses the bridge');
  assert.deepEqual(projected.flat, payload, 'every board field survives the projection');

  const previousDocument = globalThis.document;
  globalThis.document = fakeDom();
  try {
    // Page side: the real racing HUD constructs on its own page bus, as presentationRegistry mounts it.
    const pageBus = createBus();
    const state = { mode: 'flight', simTime: 1, playerId: null, entities: new Map(),
      missions: { active: [] }, ui: { docked: false } };
    const hud = mountRacingHud({ root: globalThis.document._make('div'), bus: pageBus,
      state, screens: { isOpen: () => false, pushScreen() {} } });
    assert.ok(hud, 'the racing HUD mounts');

    // The board's ledger starts empty — the worker's own array stays in the worker.
    const before = textLines(renderRacingRecognition(memoryStorage()));
    assert.equal(before.some((line) => line.startsWith('Takedown ·')), false,
      'the board lists no takedown before one reaches the page');

    // Replay the bridged event exactly as the page bus would deliver it.
    pageBus.emit('race:takedown', projected.flat);
    const after = textLines(renderRacingRecognition(memoryStorage()));
    assert.ok(after.includes('Takedown · Rook Six lost 2.00s in the Tally customs shutter.'),
      `the board lists the takedown (got ${JSON.stringify(after.filter((line) => line.startsWith('Takedown ·')))})`);

    // The page ledger is capped at the worker's 24, oldest dropped, so a long session stays readable.
    for (let i = 1; i <= 25; i++) {
      const row = projectBridgeEvent('race:takedown',
        { name: `Rival ${i}`, setPieceName: 'Shutter Row', lostS: 2 });
      pageBus.emit('race:takedown', row.flat);
    }
    const capped = textLines(renderRacingRecognition(memoryStorage()))
      .filter((line) => line.startsWith('Takedown ·'));
    assert.equal(capped.length, 24, 'the board lists at most 24 takedowns');
    assert.equal(capped[0], 'Takedown · Rival 2 lost 2.00s in the Shutter Row.',
      'the oldest receipts drop first');
    assert.equal(capped[23], 'Takedown · Rival 25 lost 2.00s in the Shutter Row.',
      'the newest receipt is the last line');
    assert.equal(capped.some((line) => line.includes('Rook Six')), false,
      'the first receipt left the ledger with the cap');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
