// The friend's hold and throw on the whole headless game: real Rapier, the real light crowd in Blood, real
// pilots with their engines on, and nothing in space but what a case lays out. The cursor is a place on the
// screen, so it travels with the ship as a hand on a mouse does.
import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../../src/systems/waveMaterialization.js';
import { lightGrabOf } from '../../src/core/battle/lightGrab.js';
import { SWARM_FEEL_PROFILE } from '../../src/data/swarmFeelProfile.js';

const DT = 1 / 60;
const actions = () => ({ brake: false, boost: false, fire: false, secondary: false, tetherFire: false, tetherCut: false,
  chargeThrow: false, chargeDetonate: false, deployWell: false, deployRepulsor: false, toggleClearingCone: false });

export async function holdRig({ on = true, hull = 'ship_kestrel', seed = 4242, cruise = 0, gameplay = {} } = {}) {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed, systemLookup: table,
    slots: { aiSlot: table.get('aiSlot'), flightSlot: table.get('flightSlot'), aiBackend: 'sg06-tactical' } });
  const { state, bus } = runtime;
  state.mode = 'flight';
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', aiBackend: 'sg06-tactical', lightSwarm: true, ...gameplay });
  if (on) state.settings.gameplay.friendHoldLaunch = true;
  runtime.getSystem('input').update = () => {};
  Object.assign(state.input, { actions: actions(), axes: {}, moveX: 0, moveZ: 0, turnIntent: 0, turnIntentFromAim: false,
    fire: false, boost: false, brake: false, aimAngle: 0, aimWorld: { x: 150, z: 0 } });
  const player = runtime.spawn(makeShipEntitySpec(hull, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
    fittings: ['wpn_pulse_laser_s'], factionId: 'faction_free' }));
  state.playerId = player.id;
  if (await runtime.getSystem('physics').prepareBackend(state, { reset: true }) !== true) throw new Error('no Rapier');
  const seen = { impacts: [], deaths: [], rows: [], player: 0, powers: [] };
  bus.on('physics:impact', (p) => seen.impacts.push({ tick: state.tick, a: p.aId, b: p.bId, v: p.preSolveClosingSpeed }));
  bus.on('entity:killed', (p) => seen.deaths.push({ tick: state.tick, id: p.id ?? p.entityId, by: p.killerId }));
  bus.on('light:killed', (p) => seen.rows.push(...p.rows.map((row) => ({ tick: state.tick, ...row }))));
  bus.on('combat:damage', (p) => { if (p.targetId === player.id) seen.player += (p.hullDamage || 0) + (p.shieldDamage || 0); });
  bus.on('presentation:powerOutcome', (p) => seen.powers.push({ tick: state.tick, power: p.power, result: p.result, count: p.count }));
  const rig = {
    runtime, state, bus, player, seen, hand: { x: 150, z: 0 }, cruise, pack: player && runtime.getSystem('battle').helpers.pack,
    step(n = 1, each = null) {
      for (let i = 0; i < n; i++) {
        state.input.moveZ = rig.cruise ? 1 : 0;
        // At rest the pilot holds the brake, so what moves the ship here is what hits it.
        state.input.brake = state.input.actions.brake = !rig.cruise;
        state.input.aimWorld = { x: player.pos.x + rig.hand.x, z: player.pos.z + rig.hand.z };
        runtime.step(DT);
        state.input.actions.deployWell = state.input.actions.deployRepulsor = false;
        each?.(i);
      }
    },
    press(key) { state.input.actions[key === 1 ? 'deployWell' : 'deployRepulsor'] = true; rig.step(); },
    light(enemyId, x, z) { rig.pack.spawn({ enemyId, swarm: true, x: player.pos.x + x, z: player.pos.z + z, vx: player.vel.x, vz: player.vel.z }); },
    full(enemyId, x, z) {
      const spec = makeEnemySpawnSpec(enemyId, 1, { x: player.pos.x + x, z: player.pos.z + z });
      Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
      return runtime.spawn(applySwarmFeelSpec(spec, enemyId, SWARM_FEEL_PROFILE));
    },
    rock(x, z, radius, mass) {
      return runtime.spawn({ type: 'asteroid', pos: { x: player.pos.x + x, z: player.pos.z + z }, vel: { x: 0, z: 0 }, radius, mass,
        hull: 400, hullMax: 400, collides: true, team: 0,
        physicsBody: { schemaVersion: 1, shape: 'sphere', radius, mass, inertiaY: 0.4 * mass * radius * radius, dynamic: true, material: 'rock', revision: 0 },
        data: { kind: 'asteroid' } });
    },
    bodies: () => lightGrabOf(state),
    held: () => (state.fields?.hold?.held || []).filter((rec) => rec.landed).map((rec) => state.entities.get(rec.id)).filter(Boolean),
    /** How the knot sits: how many, how far its middle is from the hand, how wide, how fast it parts, and the gap to the hull. */
    knot() {
      const bodies = rig.held(), n = bodies.length;
      if (!n) return null;
      const hold = state.fields.hold;
      let x = 0, z = 0, vx = 0, vz = 0;
      for (const b of bodies) { x += b.pos.x / n; z += b.pos.z / n; vx += b.vel.x / n; vz += b.vel.z / n; }
      let wide = 0, loose = 0, gap = Infinity;
      for (const b of bodies) {
        wide = Math.max(wide, 2 * (Math.hypot(b.pos.x - x, b.pos.z - z) + b.radius));
        loose = Math.max(loose, Math.hypot(b.vel.x - vx, b.vel.z - vz));
        gap = Math.min(gap, Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) - b.radius - player.radius);
      }
      return { n, off: Math.hypot(hold.x - state.input.aimWorld.x, hold.z - state.input.aimWorld.z), wide, loose, gap,
        bodyOff: Math.hypot(x - hold.x, z - hold.z), x: x - player.pos.x, z: z - player.pos.z, vx, vz };
    },
    done() { runtime.dispose(); },
  };
  rig.step(5);
  return rig;
}
