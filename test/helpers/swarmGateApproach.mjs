// Give the same doorway pilots to CI and the hall checks. The fixture
// protects the pilot's hull to watch every arrival through its approach.
import { pathToFileURL } from 'node:url';
import { foundryGatehouseBay } from '../../src/data/foundryHall.js';
import { FOUNDRY_GATE_OPEN_S, FOUNDRY_GATE_HOLD_MAX_S } from '../../src/systems/foundryGate.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT } from './foundryHallRuntime.mjs';

export async function gateApproach(wave, tap = false) {
  const seed = 4242;
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: wave, seed });
  try {
    const hall = activeFoundryHall(state);
    const offset = e => [Math.round(e.pos.x - hall.start.x), Math.round(e.pos.z - hall.start.z)];
    const visible = new Map();
    const shots = [], bodies = [];
    let tick;
    bus.on('entity:killed', e => {
      const row = visible.get(e.id);
      if (row) row.lost = { tick, kind: e.provenance?.kind, other: e.impactorId };
    });
    bus.on('combat:fire', e => {
      if (visible.has(e.ownerId) && shots.length < 3) shots.push([tick, e.ownerId]);
    });
    const point = [hall.gateDoor.normal.x, hall.gateDoor.normal.z];
    const door = offset(hall.gateDoor);
    const waiting = Math.floor(FOUNDRY_GATE_HOLD_MAX_S / DT) - 6;
    let hold;
    for (tick = 0; tick < 9 * 60; tick++) {
      player.hull = player.hullMax;
      if (tap && tick === 1) noteSwarmPilotAction(state);
      runtime.step(DT);
      const pack = state.entityList.filter(e => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival');
      if (tick === waiting) hold = pack.map(e => ({ id: e.id, lane: e.data.foundryGateLane, pos: offset(e) }));
      for (const e of pack) {
        const bay = foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0);
        let row = visible.get(e.id);
        if (!row || row.life !== e.occupantGeneration) {
          const distance = d => Math.hypot(e.pos.x - d.pos.x, e.pos.z - d.pos.z);
          const nearest = hall.doors.reduce((a, b) => distance(a) < distance(b) ? a : b);
          row = { id: e.id, radius: e.radius, door: nearest.id, doorDistance: Math.round(distance(nearest)), life: e.occupantGeneration, born: tick, bay, pos: offset(e),
            kind: e.data.lootTableId, group: e.data.swarmGateGroup, wing: e.data.ai?.wingId };
          visible.set(e.id, row);
          bodies.push(row);
        }
        if (!bay && (e.pos.x - hall.gateDoor.pos.x) * point[0] + (e.pos.z - hall.gateDoor.pos.z) * point[1] > 0) row.out ??= tick;
        if (e.data.foundryGateDone) row.released ??= tick;
        if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 150) row.close ??= tick;
      }
    }
    return { seed, wave, tap, hz: 60, door, normal: point, opens: Math.round(FOUNDRY_GATE_OPEN_S / DT),
      holdAt: waiting, hold, shots, bodies };
  } finally { runtime.dispose(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [wave, tap] of [[1, false], [1, true], [2, false]]) {
    console.log(JSON.stringify(await gateApproach(wave, tap)));
  }
}
