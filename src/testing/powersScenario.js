// Focused seeded power fixture shared by the effects lab and physics tests.
// Motion comes only from the existing authoritative runtime and Rapier owner.
import { bootRealPath, OPEN_SPACE_BOUNDS, writeRealPathInput } from '../../scripts/lib/bench/realPath.mjs';
import { fields } from '../systems/fields.js';
import { massSeed } from '../systems/massSeed.js';
import { impulseCharges } from '../systems/impulseCharges.js';
import { bombs } from '../systems/bombs.js';
import { tumbleStates } from '../systems/tumbleStates.js';
import { tetherGameplay } from '../systems/tetherGameplay.js';
import { POWER_LEGACY_ACTIONS, bombUsesCharge } from '../systems/powerVerbs.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { addCargo } from '../systems/cargo.js';

export const POWER_SCENARIO_EVENTS = Object.freeze([
  'fields:deployed', 'fields:ended', 'fields:plowLaunched', 'fields:coneToggled',
  'massSeed:stakeCast', 'massSeed:staked', 'massSeed:stakeReleased',
  'massSeed:deployed', 'massSeed:locking', 'massSeed:locked', 'massSeed:collapsed',
  'bomb:detonated', 'bombs:detonated', 'charge:detonated', 'charge:stuck', 'charge:thrown',
  'physics:impact', 'combat:hitstunImpulse', 'combat:statusApplied',
]);

export async function createPowerScenario({ preset = 'pull-yank', seed = 4242,
  density = null, autoInput = true, rockCount = null, onEvent = null } = {}) {
  const power = preset.split('-')[0];
  const host = await bootRealPath({ seed, bounds: OPEN_SPACE_BOUNDS,
    systems: ['actions', 'flightV3', tumbleStates, 'collisionConsequences', bombs,
      impulseCharges, massSeed, fields, 'physics', tetherGameplay],
    hulls: [{ hullId: 'ship_kestrel', isPlayer: true,
      pos: { x: power === 'pull' ? -220 : -85, z: 0 }, rot: 0 }],
  });
  const { state, bus, player } = host;
  const events = [], targets = [], rocks = [];
  state.input.aimWorld = { x: power === 'pull' ? 0 : 75, z: 0 };
  state.camera = { ...state.camera, zoom: 144, tilt: 60 };
  state.render = { meshes: new Map(), interpolationAlpha: 1 };
  addCargo(state, 'cmdty_impulse_charge', 8);
  const wasp = ENEMY_TYPES.find(row => row.id === 'wasp_swarmer');
  function spawnWasp(pos) {
    const entity = host.spawnShip({ hullId: wasp.shipId, pos, team: 1, rot: Math.PI });
    Object.assign(entity.data, { lootTableId: wasp.id, silhouette: wasp.silhouette });
    targets.push(entity); return entity;
  }
  function spawnRock(pos, i) {
    const radius = 8 + state.rng() * 3;
    const entity = host.spawnObstacle({ pos, radius, mass: 16 + state.rng() * 4,
      inertiaY: 320, dynamic: true, hull: 400,
      data: { typeId: 'ast_common_rock', material: 'rock', seed: seed + i } });
    rocks.push(entity); return entity;
  }
  const count = density == null ? (power === 'pull' ? 10 : power === 'shove' ? 10 : 1) : density;
  if (power === 'pull') {
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2;
      spawnWasp({ x: Math.cos(angle) * 150, z: Math.sin(angle) * 150 });
    }
  } else if (power === 'shove') {
    for (let i = 0; i < count; i++) {
      const angle = (i + 0.5) / count * Math.PI * 2;
      const distance = count > 15 ? 45 + (i % 3) * 28 : 70;
      spawnWasp({ x: player.pos.x + Math.cos(angle) * distance,
        z: player.pos.z + Math.sin(angle) * distance });
    }
  } else if (power === 'pin' || power === 'bomb') {
    spawnWasp({ x: 75, z: 0 });
    for (let i = 1; i < count; i++) {
      const angle = i * 2.399963229728653;
      spawnRock({ x: 75 + Math.cos(angle) * (35 + i), z: Math.sin(angle) * (35 + i) }, i);
    }
  } else if (power === 'plow') {
    const amount = rockCount ?? (density == null ? 25 : density);
    for (let i = 0; i < amount; i++) {
      const row = Math.floor(i / 5), col = i % 5;
      spawnRock({ x: player.pos.x + 82 + row * 22,
        z: (col - 2) * 22 }, i);
    }
  } else { host.dispose(); throw new RangeError(`Unknown power scenario: ${preset}`); }
  for (const name of POWER_SCENARIO_EVENTS) bus.on(name, payload => {
    const event = { name, tick: state.tick, time: state.simTime, payload: structuredClone(payload) };
    events.push(event); if (onEvent) onEvent(name, payload, state);
  });
  function press(name) {
    const key = name === 'plow' ? 'rig' : name;
    let action = POWER_LEGACY_ACTIONS[key]?.[0];
    if (name === 'bomb') action = state.entityList.some(e => e.alive !== false && e.type === 'charge' && e.data?.ownerId === player.id) ? 'chargeDetonate'
      : bombUsesCharge(state) ? 'chargeThrow' : 'dropBomb';
    if (!action) throw new RangeError(`Unknown power input: ${name}`);
    state.input.actions[action] = true;
  }
  let started = false;
  function step(ticks = 1, hooks = {}) {
    for (let i = 0; i < ticks; i++) {
      const tick = state.tick;
      if (autoInput && !started) { press(power); started = true; }
      if (autoInput && power === 'bomb' && preset === 'bomb-detonate' && tick === 96) press('bomb');
      if (autoInput && power === 'plow') {
        const turn = preset === 'plow-turn' || preset === 'plow-launch';
        writeRealPathInput(state, { moveX: preset === 'plow-capture' ? (tick < 90 ? 0.9 : 0) : (tick < 45 ? 0.4 : 0),
          turnIntent: turn && tick >= 60 ? Math.max(-0.5, Math.min(0.5, (Math.PI / 2 - player.rot) * 4)) : 0 });
        if (turn && tick >= 60) state.input.aimWorld = { x: player.pos.x, z: player.pos.z + 300 };
        if (preset === 'plow-launch' && tick === 300) press('plow');
      }
      hooks.before?.({ tick, state, host });
      host.step(1);
      hooks.after?.({ tick: state.tick, state, host });
    }
    return ticks;
  }
  return { host, state, bus, player, targets, rocks, events, press, step,
    proof: () => host.proof(), dispose: () => host.dispose() };
}
