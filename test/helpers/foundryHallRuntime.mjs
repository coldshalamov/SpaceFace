// Headless production runtime (real Rapier) in a Foundry Swarm run — the same boot the
// SWARM-TRUTH-1 causality check uses (scripts/check-swarm-causality.mjs), shared by the
// FOUNDRY-HALL-1 tests so they prove the hall on the real authority, not on a fake.
import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../../src/runtime/nodeSystemFactoryTable.js';
import { applyFeatureConfigToMaps, restoreFeatureMaps, snapshotFeatureMaps } from '../../src/data/featureFlags.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { stuntGrammar } from '../../src/systems/stuntGrammar.js';
import { SWARM_RULESET } from '../../src/data/swarmMode.js';
import { SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS } from '../../src/systems/survivalRun.js';

export const DT = 1 / 60;

function freshActions() {
  return {
    brake: false, boost: false, fire: false, secondary: false, autopursuit: false, tetherFire: false,
    tetherCut: false, tetherReel: false, chargeThrow: false, chargeDetonate: false, deployWell: false,
    deployRepulsor: false, toggleClearingCone: false,
  };
}

export async function bootFoundrySwarm({ seed = 4242, hullId = 'ship_hornet', startWave = 1, start = { x: 0, z: 0 } } = {}) {
  const table = getNodeSystemFactoryTable({ tacticalAI: true, flightBackend: 'v3' });
  if (!table.get('stuntGrammar')) table.set('stuntGrammar', stuntGrammar);
  const runtime = createAuthoritativeRuntime({
    profileId: 'production', nodeSafeOnly: true, seed, systemLookup: table,
    slots: { aiSlot: table.get('aiSlot'), flightSlot: table.get('flightSlot'), aiBackend: 'sg06-tactical', flightBackend: 'v3' },
  });
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.flightBackend = 'v3';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  const inputSys = runtime.getSystem('input');
  if (inputSys && typeof inputSys.update === 'function') inputSys.update = () => {};
  state.input.actions = freshActions();
  state.input.axes = { moveX: 0, moveY: 0, strafe: 0, thrust: 0, turn: 0 };
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0, turnIntentFromAim: true, fire: false,
    boost: false, brake: false, aimAngle: 0, aimWorld: { x: 200, z: 0 } });
  const player = runtime.spawn(makeShipEntitySpec(hullId, {
    isPlayer: true, player: state.player, pos: { x: start.x, z: start.z },
    fittings: ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s'], factionId: 'faction_free',
  }));
  state.playerId = player.id;
  const physics = runtime.getSystem('physics');
  const prev = snapshotFeatureMaps();
  applyFeatureConfigToMaps(runtime && runtime.config && runtime.config.features);
  const ready = await physics.prepareBackend(state, { reset: true });
  restoreFeatureMaps(prev);
  if (ready !== true) throw new Error('Rapier backend failed to initialize');
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId: 'helios_core', startWave });
  bus.emit('run:loadoutReady', {});
  const introTicks = SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS + 15;
  for (let i = 0; i < introTicks; i++) {
    if (state.run && state.run.phase === 'draft') bus.emit('run:draftResolved', {});
    if (state.run && state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
    runtime.step(DT);
    if (state.run && state.run.phase === 'active') break;
  }
  if (!state.run || state.run.phase !== 'active') throw new Error(`Swarm run never went active (${state.run && state.run.phase})`);
  return { runtime, state, bus, player };
}

export function steer(state, player, dx, dz, { boost = false } = {}) {
  const mag = Math.hypot(dx, dz) || 1;
  const ux = dx / mag;
  const uz = dz / mag;
  const desired = Math.atan2(uz, ux);
  const rot = Number(player.rot) || 0;
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  state.input.moveZ = Math.max(-1, Math.min(1, ux * cf + uz * sf));
  state.input.moveX = Math.max(-1, Math.min(1, ux * -sf + uz * cf));
  let turn = desired - rot;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  state.input.turnIntent = Math.max(-1, Math.min(1, turn / 0.35));
  state.input.turnIntentFromAim = true;
  state.input.aimAngle = desired;
  state.input.aimWorld = { x: player.pos.x + ux * 200, z: player.pos.z + uz * 200 };
  state.input.boost = boost;
  state.input.actions.boost = boost;
  if (player.flags) player.flags.boosting = boost;
}
