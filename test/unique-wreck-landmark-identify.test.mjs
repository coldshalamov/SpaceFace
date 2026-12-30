// The Choir-Tender landmark is identified at its hull. The sector map row has no place of its own,
// so empty space never answers for the wreck, and a hull that appears late still does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { uniqueWrecks } from '../src/systems/uniqueWrecks.js';
import { world } from '../src/systems/world.js';

const HELIOS = 'sector_helios_prime';
const POI = 'poi_helios_choir_tender';
// Where each seed's leftover scatter draw used to put the landmark.
const EMPTY_SPOTS = [[4242, { x: -458.31, z: 2356.78 }], [7, { x: 1225.11, z: -1246.7 }]];

for (const [seed, emptySpot] of EMPTY_SPOTS) {
  test(`seed ${seed}: the Choir-Tender is identified at its hull and nowhere else`, () => {
    const sim = createSimulation({ seed, systems: [uniqueWrecks, world] });
    const { state, bus } = sim;
    state.mode = 'flight';
    const player = sim.spawn({ type: 'ship', team: 0, pos: { ...emptySpot }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 });
    state.playerId = player.id;
    const owner = sim.registry.get('world');
    const identified = [];
    bus.on('poi:identified', (p) => identified.push(p.poiId));
    owner.enterSector(HELIOS);
    const hull = () => state.entityList.find((e) => e.alive && e.data?.uniqueWreckId === 'wreck_choir_tender');
    const scanAt = (pos) => { player.pos.x = pos.x; player.pos.z = pos.z; owner._tickPOIScan(state); };

    assert.equal(hull(), undefined, 'no rumour yet, no hull');
    scanAt(emptySpot);
    assert.ok(!identified.includes(POI), 'empty space is not the wreck');

    bus.emit('game:started', {});
    assert.ok(hull(), 'the hull appears after the sector was already being scanned');
    scanAt(emptySpot);
    assert.ok(!identified.includes(POI));
    scanAt(hull().pos);
    assert.equal(identified.filter((id) => id === POI).length, 1);
    assert.equal(state.world.discovery[HELIOS].pois[POI].identified, true);
    sim.dispose();
  });
}
