import { queryPlacementObstacles } from '../systems/spawnClearance.js';
import { findSwarmArrival, sweptDiscsOverlap } from '../systems/swarmSafety.js';
import { forEachDressingRow } from '../world/dressingTable.js';
import { forEachFieldRock } from '../world/livingWorldViews.js';

// The lesson wall lies 420 WU out to starboard. The old 390 WU target on
// the same bearing buried it inside the impact rock. Put the Jumper and
// impact face on the port shoulder, leaving a through line past both rocks.
// Check the actual harbour at the instant of the ambush. A lighter or a
// Customs patrol can cross it during the pause after the pilot's first cut.
export function raidApproach(state, player, bearing, { split, raiderRange, rockRange, rockRadius, haulerRange }) {
  const at = (distance, angle) => ({
    x: player.pos.x + Math.cos(bearing + angle) * distance,
    z: player.pos.z + Math.sin(bearing + angle) * distance,
  });
  if (!split || state.world?.currentSectorId !== 'sector_helios_prime') {
    return { raider: at(raiderRange, 0), rock: at(rockRange, 0), hauler: at(haulerRange, 0.5), wing: at(480, -0.6) };
  }

  const nearby = [];
  function visit(body) {
    if (!body?.pos || body.alive === false || body.collides === false || body.physicsBody === false) return;
    const reach = 560 + (body.radius || 0) + Math.hypot(body.vel?.x || 0, body.vel?.z || 0);
    if (Math.abs(body.pos.x - player.pos.x) > reach || Math.abs(body.pos.z - player.pos.z) > reach) return;
    nearby.push(body);
  }
  queryPlacementObstacles(state, []).forEach(visit);
  forEachDressingRow(state, visit);
  forEachFieldRock(state, row => { if (!state.entities.has(row.id)) visit(row); });
  const nose = Number.isFinite(player.rot) ? player.rot : bearing + 0.2;
  const forwardX = Math.cos(nose), forwardZ = Math.sin(nose);
  function offBurn(pos, radius) {
    const x = pos.x - player.pos.x, z = pos.z - player.pos.z;
    return x * forwardX + z * forwardZ <= 0
      || Math.abs(x * forwardZ - z * forwardX) >= radius + (player.radius || 14) + 8;
  }
  function clear(pos, radius, clearance) {
    if (!offBurn(pos, radius)) return false;
    const sweep = { clearance };
    return !nearby.some(body => sweptDiscsOverlap(pos, radius, body, sweep));
  }
  // A pilot can fly out of the harbour before the pause ends. Use the
  // same bounded search as a restored impact rock if both flanks are full.
  function overflow(point, radius, anchor = player.pos) {
    return findSwarmArrival(state, point, radius, {
      anchor, reserved: nearby, require: pos => offBurn(pos, radius),
    }) || point;
  }

  // Keep the civilian on the far shoulder, clear of both the tether and
  // Helios. The wing holds off behind it, as before.
  function shoulder(distance, angles) {
    for (const clearance of [12, 2]) for (const angle of angles) {
      const point = at(distance, angle);
      if (clear(point, 12, clearance)) return point;
    }
    return overflow(at(distance, angles[0]), 12);
  }
  const hauler = shoulder(haulerRange, [-0.04, -0.12, -0.63, -0.78, -1]);
  nearby.push({ pos: hauler, radius: 12 });
  const wing = shoulder(480, [-0.6, -0.75, -0.9, -0.36, -1.1]);
  nearby.push({ pos: wing, radius: 12 });

  // Put the face just inside the Jumper's bearing. The maximum angle
  // still makes a sight line through the hull intersect the rock.
  for (const clearance of [12, 4, 0]) {
    for (const offset of [0.66, 0.72, 0.58, 0.51, 0.45, 0.78, -0.42, 0.98, -0.72, 1.22]) {
      const raider = at(raiderRange, offset);
      if (!clear(raider, 18, clearance)) continue;
      for (const inset of [0.04, 0.08, 0.14, 0, -0.08, -0.14]) {
        const rock = at(rockRange, offset - inset);
        if (clear(rock, rockRadius, clearance)) return { raider, rock, hauler, wing };
      }
    }
  }
  const raider = overflow(at(raiderRange, 0.66), 18);
  nearby.push({ pos: raider, radius: 18 });
  const angle = Math.atan2(raider.z - player.pos.z, raider.x - player.pos.x);
  const gap = rockRange - raiderRange;
  const rock = overflow({ x: raider.x + Math.cos(angle) * gap, z: raider.z + Math.sin(angle) * gap }, rockRadius, raider);
  return { raider, rock, hauler, wing };
}
