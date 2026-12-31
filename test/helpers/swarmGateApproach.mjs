// Give the same doorway pilots to CI and the hall checks. The fixture
// protects the pilot's hull to watch every arrival through its approach.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { foundryGatehouseBay } from '../../src/data/foundryHall.js';
import { FOUNDRY_GATE_OPEN_S, FOUNDRY_GATE_HOLD_MAX_S } from '../../src/systems/foundryGate.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT } from './foundryHallRuntime.mjs';

export async function gateApproach(wave, tap = false, ropeCrate = false) {
  const seed = 4242;
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: wave, seed });
  try {
    const hall = activeFoundryHall(state);
    const offset = e => [Math.round(e.pos.x - hall.start.x), Math.round(e.pos.z - hall.start.z)];
    const visible = new Map();
    const shots = [], bodies = [];
    const crate = state.entityList.find(e => e.alive && e.data?.propRole === 'spill_crate');
    const pot = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west');
    const fire = pot && { id: pot.id, start: offset(pot), samples: [] };
    const catches = [];
    bus.on('tether:latched', e => { if (e.sourceId === player.id) catches.push(e.targetId); });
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
      if (ropeCrate && tick < 2) {
        state.input.tetherPointer = tick === 0 ? { x: crate.pos.x, z: crate.pos.z, active: true } : null;
        state.input.actions.tetherFire = tick === 0;
      }
      runtime.step(DT);
      if (pot && tick % 120 === 0) fire.samples.push({ tick, at: offset(pot), damage: pot.hullMax - pot.hull });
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
      holdAt: waiting, hold, shots, bodies, fire, ...(ropeCrate && { crate: crate.id, catches }) };
  } finally { runtime.dispose(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controls = [];
  for (const args of [[1, false], [1, true], [1, false, true], [2, false]]) {
    const row = await gateApproach(...args);
    controls.push(row);
    console.log(JSON.stringify(row));
  }
  const [idle, tap, crate] = controls;
  assert.ok(crate.catches.includes(crate.crate), 'the crate was actually caught');
  for (const row of [idle, tap, crate]) {
    assert.ok(row.fire, 'the pot stands beside the gate');
    assert.equal(row.bodies.filter(b => b.lost?.kind === 'status' && b.lost.tick < row.holdAt).length, 0,
      'a pot left alone must not burn away the waiting pack');
  }
  for (const row of [idle, tap]) {
    const first = row.bodies.filter(b => b.born === 0);
    assert.equal(first.length, 3);
    assert.ok(first.every(b => b.out < row.holdAt && b.released >= row.holdAt && b.released <= row.holdAt + 12),
      'the three exit and release on the hold clock');
  }
}
