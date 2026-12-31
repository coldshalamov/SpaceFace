// SWARM-SURVIVE-1 / FND-SIM-NEW-PILOT-ONE-GRACE — a newcomer's first Swarm rounds.
//
// The owner's fresh-eyes capture (2026-11-29) found three things on the default door:
//   • boosting toward enemies clipped the Foundry rim at ~54 WU/s and still cost 150 hull —
//     two hits killed a fresh Hornet before the first lesson;
//   • with NO input the shield drained 100 → 43 in 9 s and the pilot was dead at ~27 s;
//   • the round ended (usually in death) before a stranger had learned to fly and shoot.
//
// The pilot can bank off the room repeatedly without losing hull. An idle pilot
// is still alive 30 s into round 1 on Easy. The run boot is the real production runtime at
// seed 4242 on the default Foundry — no injected systems and no hand-written damage maths in
// the integration arms.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { stuntGrammar } from '../src/systems/stuntGrammar.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_PARTITION_X } from '../src/data/foundryHall.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
} from '../src/systems/survivalRun.js';
import {
  PLAYER_TERRAIN_CRUMPLE_LAW,
  resolveCollisionLaw,
} from '../src/combat/impulseKernel.js';

// Every wall reading is a branch of the one collision law now (STRUCT-ONE-COLLISION-LAW).
const terrainCrumpleDamage = (speed, mass) => resolveCollisionLaw({ closingSpeed: speed, mass }).damage;
const playerTerrainCrumpleDamage = (speed, hullMax, stake = null) =>
  resolveCollisionLaw({ victimClass: 'pilot', closingSpeed: speed, hullMax, stake }).damage;
const playerTerrainBounceSpeed = (speed, capSpeed = 0) =>
  resolveCollisionLaw({ victimClass: 'pilot', closingSpeed: speed, capSpeed }).bounceSpeed;
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createImpactHit } from '../src/combat/damage.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { survivalArena } from '../src/systems/survivalArena.js';

const DT = 1 / 60;
const SEED = 4242;
const BOOST_CLOSING = 200;
const HORNET_HULL = 260;

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function steerTowardWorldDir(state, player, wx, wz, throttle = 1) {
  const mag = Math.hypot(wx, wz);
  const dx = mag > 1e-4 ? wx / mag : Math.cos(player.rot || 0);
  const dz = mag > 1e-4 ? wz / mag : Math.sin(player.rot || 0);
  const desiredAng = Math.atan2(dz, dx);
  const rot = Number(player.rot) || 0;
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  state.input.moveZ = Math.max(-1, Math.min(1, (dx * cf + dz * sf) * throttle));
  state.input.moveX = Math.max(-1, Math.min(1, (dx * -sf + dz * cf) * throttle));
  state.input.turnIntent = Math.max(-1, Math.min(1, wrapAngle(desiredAng - rot) / 0.35));
  state.input.turnIntentFromAim = true;
  state.input.aimAngle = desiredAng;
  state.input.aimWorld = {
    x: (Number(player.pos?.x) || 0) + dx * 200,
    z: (Number(player.pos?.z) || 0) + dz * 200,
  };
}

function clearInput(state, player) {
  state.input.moveX = 0;
  state.input.moveZ = 0;
  state.input.turnIntent = 0;
  state.input.fire = false;
  state.input.boost = false;
  state.input.brake = false;
  if (state.input.axes) {
    state.input.axes.moveX = 0;
    state.input.axes.moveY = 0;
    state.input.axes.thrust = 0;
  }
  if (player.flags) player.flags.boosting = false;
  for (const key of Object.keys(state.input.actions)) state.input.actions[key] = false;
}

async function bootEasySwarm() {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  if (!table.get('stuntGrammar')) table.set('stuntGrammar', stuntGrammar);
  const runtime = createAuthoritativeRuntime({
    profileId: 'production',
    nodeSafeOnly: true,
    seed: SEED,
    systemLookup: table,
    slots: {
      aiSlot: table.get('aiSlot'),
      flightSlot: table.get('flightSlot'),
      aiBackend: 'sg06-tactical',
    },
  });
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';

  // The node run has no DOM; keep synthetic controls authoritative.
  const inputSys = runtime.getSystem('input');
  if (inputSys && typeof inputSys.update === 'function') inputSys.update = () => {};
  state.input.actions = Object.fromEntries([
    'brake', 'boost', 'fire', 'secondary', 'autopursuit', 'tetherFire', 'tetherCut',
    'tetherReel', 'chargeThrow', 'chargeDetonate', 'deployWell', 'deployRepulsor',
    'toggleClearingCone',
  ].map((key) => [key, false]));
  state.input.axes = { moveX: 0, moveY: 0, strafe: 0, thrust: 0, turn: 0 };
  state.input.moveX = 0;
  state.input.moveZ = 0;
  state.input.turnIntent = 0;
  state.input.turnIntentFromAim = true;
  state.input.fire = false;
  state.input.boost = false;
  state.input.brake = false;

  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', {
    isPlayer: true,
    player: state.player,
    pos: { x: 0, z: 0 },
    fittings: ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s'],
    factionId: 'faction_free',
  }));
  state.playerId = player.id;

  const physics = runtime.getSystem('physics');
  const ready = await physics.prepareBackend(state, { reset: true });
  assert.equal(ready, true, 'the real Rapier backend must initialize');

  bus.emit('run:beginRequested', {
    kind: 'survival',
    ruleset: SWARM_RULESET,
    seed: SEED,
    arenaId: 'helios_core',
    startWave: 1,
    swarmStake: 'exhibition', // the door's default Easy
  });
  bus.emit('run:loadoutReady', {});
  const introTicks = SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS + 15;
  for (let i = 0; i < introTicks; i++) {
    if (state.run && state.run.phase === 'draft') bus.emit('run:draftResolved', {});
    if (state.run && state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
    runtime.step(DT);
    if (state.run && state.run.phase === 'active') break;
  }
  assert.equal(state.run && state.run.phase, 'active', 'the real Easy run must reach active flight');
  return { runtime, state, bus, player };
}

test('all stakes protect the pilot from ordinary contact and keep the rebound', () => {
  for (const stake of ['exhibition', 'contender', 'veteran', 'ironbound']) {
    for (const speed of [30, PLAYER_TERRAIN_CRUMPLE_LAW.threshold, BOOST_CLOSING, 240, 400]) {
      assert.equal(playerTerrainCrumpleDamage(speed, HORNET_HULL, stake), 0);
    }
  }
  assert.ok(playerTerrainBounceSpeed(BOOST_CLOSING) > 0);
});

test('a real pilot slam queues an outward bounce, not a second hit', () => {
  const player = {
    id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 396, z: 106 }, vel: { x: -120, z: -32 }, rot: 0, radius: 16, mass: 36,
    hull: 260, hullMax: 260, shield: 240, shieldMax: 240, data: {},
  };
  const state = {
    tick: 10, simTime: 10 / 60, playerId: 1,
    entities: new Map([[1, player]]), entityList: [player],
  };
  const run = { arenaId: 'helios_core', telemetry: { swarmStake: 'exhibition' } };
  const outward = { x: -396 / Math.hypot(396, 106), z: -106 / Math.hypot(396, 106) };
  survivalArena._applyPlayerSlam(state, run, player, 'foundry_rim_1', 200,
    { x: player.pos.x, z: player.pos.z }, { x: -outward.x, z: -outward.z });
  const command = consumePhysicsCommand(player);
  assert.ok(command && command.impulses.length > 0, 'the slam must queue a physics impulse');
  const impulse = command.impulses[command.impulses.length - 1];
  const alongOutward = impulse.x * outward.x + impulse.z * outward.z;
  assert.ok(alongOutward > 0, `the bounce pushes away from the wall (got ${alongOutward})`);
  assert.ok(Number.isFinite(player.data.arenaSlamAt), 'the slam cooldown is stamped once');
});

test('the hostile room weapon keeps its full crumple reading', () => {  // The room is the player's weapon: a hostile Wasp slammed into the Foundry rim still takes
  // the authored terrain reading, not the pilot's share.
  const wasp = terrainCrumpleDamage(BOOST_CLOSING, 16);
  assert.ok(wasp > HORNET_HULL * 0.25, 'a light hostile meeting the wall is still wrecked');
  assert.ok(wasp >= 300, `the hostile crumple law is untouched (got ${wasp})`);
});

test("a new pilot's first rounds ease incoming damage on any stake; the room's teeth do not", { timeout: 180_000 }, async (t) => {
  const { runtime, state, player } = await bootEasySwarm();
  t.after(() => runtime.dispose());
  const combat = runtime.getSystem('combat');
  // Real damage through the live combat path, on the standard (House Rules) stake:
  // the ramp is keyed to the new pilot, never to the stake.
  const hitLoss = (originKind) => {
    // The first-act mark is per wave: note it on each wave's hit or the opening
    // calm (swarm_waiting_for_player) rightly refuses the packet.
    noteSwarmPilotAction(state);
    player.shield = 100;
    player.shieldMax = 100;
    const hit = combat.onHit(createImpactHit({
      targetId: player.id, ownerId: 999, damage: 20, damageType: 'kinetic',
      pos: { x: player.pos.x, z: player.pos.z }, origin: { kind: originKind },
    }));
    assert.equal(hit.ok, true, `${originKind} hit must land through the live damage path (got ${hit.reason || hit.ok})`);
    return 100 - player.shield;
  };

  state.run.telemetry.newPilot = false;
  state.run.telemetry.swarmStake = 'standard';
  state.run.wave = 1;
  noteSwarmPilotAction(state);
  const veteranLoss = hitLoss('weapon');
  assert.ok(veteranLoss > 0, 'the baseline hit must bite');

  state.run.telemetry.newPilot = true;
  const scales = [0.35, 0.55, 0.75, 0.9, 1];
  for (let wave = 1; wave <= 5; wave++) {
    state.run.wave = wave;
    const loss = hitLoss('weapon');
    assert.ok(Math.abs(loss / veteranLoss - scales[wave - 1]) < 1e-6,
      `wave ${wave} on standard: new-pilot loss ${loss} vs veteran ${veteranLoss} (scale ${scales[wave - 1]})`);
  }

  // The room's own teeth bypass the ramp even at the gentlest round.
  state.run.wave = 1;
  const slamLoss = hitLoss('arena_slam');
  assert.ok(Math.abs(slamLoss / veteranLoss - 1) < 1e-6,
    `arena_slam at wave 1 takes full damage (loss ${slamLoss} vs veteran ${veteranLoss})`);

  // Matinee is composition only: without the new-pilot mark, exhibition eases nothing.
  state.run.telemetry.newPilot = false;
  state.run.telemetry.swarmStake = 'exhibition';
  state.run.wave = 1;
  const matineeLoss = hitLoss('weapon');
  assert.ok(Math.abs(matineeLoss / veteranLoss - 1) < 1e-6,
    `a veteran on exhibition takes full incoming damage (loss ${matineeLoss} vs veteran ${veteranLoss})`);
});

test('an idle pilot is still whole 30 s into Easy round 1', { timeout: 180_000 }, async (t) => {
  const { runtime, state, bus, player } = await bootEasySwarm();
  t.after(() => runtime.dispose());
  const damage = [];
  bus.on('combat:damage', (p) => {
    if (p && p.targetId === player.id) damage.push(p.amount);
  });

  for (let tick = 0; tick < 30 * 60; tick++) {
    clearInput(state, player);
    runtime.step(DT);
    if (player.alive === false) break;
  }

  assert.equal(player.alive, true, 'the idle pilot must survive the first 30 s on Easy');
  assert.equal(damage.length, 0, 'the opening is calm until the pilot touches it: no harm lands while idle');
  assert.equal(Math.round(player.hull), Math.round(player.hullMax), 'the idle hull is untouched');
  assert.equal(Math.round(player.shield), Math.round(player.shieldMax), 'the idle shield is untouched');
  assert.equal(state.run.phase, 'active', 'the round is still running, not a respawn or retry');
});

// Cross the court on normal thrust. Save Shift for the last straight run at the east partition:
// holding it across the hall can empty the tank and pressing it mid-turn can spend a reverse kick.
test('two boosted wall hits rebound without charging the pilot', { timeout: 180_000 }, async (t) => {
  const { runtime, state, bus, player } = await bootEasySwarm();
  t.after(() => runtime.dispose());
  const banks = [], slams = [];
  bus.on('combat:wallBank', (p) => {
    if (p.entityId !== player.id) return;
    banks.push({ tick: p.tick, surface: p.surfaceId, x: player.pos.x, z: player.pos.z,
      speed: p.speed, boosting: player.flags.boosting, energy: player.boost?.energy, phase: state.run.phase });
  });
  bus.on('combat:damage', (p) => {
    if (!p || p.targetId !== player.id || !p.origin || p.origin.kind !== 'arena_slam') return;
    slams.push(p.amount);
  });

  const hall = activeFoundryHall(state);
  const eastX = hall.at.x + FOUNDRY_PARTITION_X;
  const runUp = 240; // WU of clear lane to recharge and accelerate again
  let returned = false;
  for (let tick = 0; tick < 20 / DT && banks.length < 2; tick++) {
    if (player.alive === false || state.run.phase !== 'active') break;
    if (banks.length && player.pos.x <= Math.max(0, banks[0].x - runUp)) returned = true;
    const slamLeg = banks.length === 0 || returned;
    const targetX = slamLeg ? 1600 : 0;
    const targetZ = slamLeg ? 260 : 0;
    steerTowardWorldDir(state, player, targetX - player.pos.x, targetZ - player.pos.z, 1);
    const boost = slamLeg && player.pos.x >= eastX - runUp && state.input.moveZ > 0.95;
    state.input.boost = boost;
    state.input.actions.boost = boost;
    state.input.fire = false;
    state.input.brake = false;
    runtime.step(DT);
  }

  assert.deepEqual(slams, [], 'banks never send a damage packet');
  assert.equal(banks.length, 2);
  assert.ok(returned && banks[1].tick > banks[0].tick, 'the second hit follows a fresh run-up');
  for (const bank of banks) {
    assert.equal(bank.phase, 'active');
    assert.equal(bank.boosting, true, `both impacts must land under power ${JSON.stringify(banks)}`);
    assert.ok(bank.speed > PLAYER_TERRAIN_CRUMPLE_LAW.threshold);
  }
  assert.equal(player.alive, true, 'the pilot survives two boosted wall hits');
  assert.ok(player.hull > 0, 'the hull is still above zero after two hits');
});
