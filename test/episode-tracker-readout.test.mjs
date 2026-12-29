// CX-fh2-fix-episode-tracker-in-sector: after taking the Forge yard raid and arriving in
// Vesta Forge, the flight tracker's destination line shows the distance and ETA to the
// episode's authored site centre — the same fix the GOAL diamond already points at —
// instead of "ROUTE PENDING". Driven through the live producer chain, never a hand-fed
// goal: a real missions system on a real bus takes the episode via the Helios board
// (`ui:acceptMission`), the HUD's own command resolution picks the tracked mission, and
// `flightDestinationSurface` (the live HUD model behind the tracker) paints the line.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { episodeRingMarkers } from '../src/ui/chart/chartObjective.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { flightDestinationSurface, resolveFlightObjectiveCommand } from '../src/ui/hud.js';

const HELIOS = 'sector_helios_prime';
const VESTA = 'sector_vesta_forge';

// The live take harness (same arrangement as episode-goal-marker.test.mjs): a real
// simulation docked at Helios with the first starter ticket settled, where the board
// posts the yard raid.
function liveHeliosSim() {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = HELIOS;
  state.onboarding = { active: false, finished: true };
  state.player.credits = 5000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  state.player.activeShipIndex = 0;
  state.missions.starterJobStep = { starter_hitch: 1 };
  state.playerId = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, data: {},
  }).id;
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  bus.emit('dock:docked', { stationId: 'station_helios' });
  return sim;
}

test('in-sector: the tracked yard raid reads distance and ETA to its site centre, not ROUTE PENDING', () => {
  const sim = liveHeliosSim();
  try {
    const { state, bus } = sim;
    bus.emit('ui:acceptMission', { missionId: 'episode_yard_raid' });
    const job = state.missions.active.find((row) => row && row.params && row.params.episodeId === 'episode_yard_raid');
    assert.ok(job, 'the live accept path landed the yard raid in missions.active');
    assert.equal(state.ui.trackedMissionId, job.id, 'taking it tracks it, like any ticket');

    // Arrive in the episode's sector and fly at a closing speed toward the ring's
    // authored centre, read off the live marker producer (never a hand-typed fix).
    // Arrival leaves no ordinary course armed — the taken episode arms no waypoint
    // of its own, which is exactly the empty travel readout under test.
    state.world.currentSectorId = VESTA;
    state.nav.waypoint = null;
    const markers = episodeRingMarkers({ state });
    assert.equal(markers.length, 1, 'live producer: one accepted, uncleared ring marker');
    const centre = sectorLocalToGlobalForSector(markers[0].center, VESTA);
    const player = state.entities.get(state.playerId);
    player.pos = { ...sectorGlobalOrigin(VESTA) };
    const dist = Math.hypot(centre.x - player.pos.x, centre.z - player.pos.z);
    const speed = 60;
    player.vel = {
      x: ((centre.x - player.pos.x) / dist) * speed,
      z: ((centre.z - player.pos.z) / dist) * speed,
    };

    const command = resolveFlightObjectiveCommand(state);
    const dest = flightDestinationSurface(state, command);
    assert.equal(dest.show, true, `tracker shows for the tracked episode (owner=${command.owner}, line=${JSON.stringify(dest.line)})`);
    assert.doesNotMatch(dest.line, /ROUTE PENDING/, `tracker names the goal's readings in-sector (owner=${command.owner}, line=${JSON.stringify(dest.line)})`);
    // 865 m from Vesta's origin to the yard-raid centre, ETA at 60 m/s closing.
    assert.match(dest.line, /865 m|0\.9 km/, `real distance to the site centre (line=${JSON.stringify(dest.line)})`);
    assert.match(dest.line, /ETA 14s/, `real ETA at the closing speed (line=${JSON.stringify(dest.line)})`);
  } finally {
    sim.dispose();
  }
});
