import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { addCargo } from '../src/systems/cargo.js';
import { sectorSim } from '../src/systems/sectorSim.js';
import { story } from '../src/systems/story.js';

for (const [commodityId, expected] of [
  ['cmdty_narcotics', 1],
  ['cmdty_stolen_goods', 1],
  ['cmdty_ore_iron', 0],
]) {
  test(`the patrol checks ${commodityId} after 90 seconds in high security`, () => {
    const state = createGameState(47), bus = createBus();
    const ctx = { state, bus, helpers: {}, registry: new Map() };
    state.mode = 'flight';
    state.simTime = 200;
    state.tick = 12000;
    const radio = Object.create(story);
    Object.create(sectorSim).init(ctx);
    radio.init(ctx);
    assert.equal(addCargo(state, commodityId, 1), 1);
    const sectorId = 'sector_helios_prime';
    const sector = SECTOR_BY_ID.get(sectorId);
    state.world.sectors[sectorId] = sector;
    state.world.currentSectorId = sectorId;
    state.world.enterSerial = 1;
    const inspections = [];
    bus.on('comms:popup', line => {
      if (line.text.startsWith('RANDOM INSPECTION IN PROGRESS')) inspections.push(line);
    });
    bus.emit('sector:enter', {
      sectorId, sector, entryPoint: { x: 0, z: 0 }, firstVisit: true,
      continuous: false, noTeleport: false, enterEpoch: state.world.enterSerial,
      payloadGenerationCutoff: null, enterSimTime: state.simTime, enterTick: state.tick,
    });
    function poll() {
      state.simTime += 5;
      state.tick += 300;
      radio.update(1 / 60, state);
    }
    for (let elapsed = 5; elapsed <= 90; elapsed += 5) poll();
    assert.equal(inspections.length, 0);
    poll();
    assert.equal(inspections.length, expected);
  });
}
