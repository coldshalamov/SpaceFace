// Opt-in stock Hornet simulation. Ordered gameplay systems, no saves, invulnerability or damage injection.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmOpeningFlight.mjs --pilot=rope --waves=5
// --pilot=gun drops F, --pilot=stationary drops F and W+D. Both still track the nearest live ship.
// --pilot=fixed holds primary down the starting lane without steering or tracking. Counts are cumulative.
// Add --production for the Swarm door's complete worker schedule, including the world and Brood.
// Add --big to --production to turn on the actual Big swarm setting and track its light ships too.
// The default is the smaller full-ship fixture used for isolated contact tests.
// --check-lane pairs a fixed two-wave hold with an immediate or delayed tracked clear.
// --seconds=30 caps each active wave and reports any ships left relative to the pilot.
// --production --pilot=fixed --turn-after=23 --waves=3 holds the first lane through 23s of R2,
// then tracks the nearest live ship through R3. Wave damage includes any shield later recovered.
// Use --pilot=stationary with --turn-after to track R1 and hold the lane only in R2.
// --take-angle adds one turning burst if repeated shots at the last enemy hit a totem.
// --production --pilot=rope --quiet-second --waves=2 keeps F, Shove and Bomb through R2, with the gun up.
// Inspect waveShots, rescues and the award. The next round goes back to normal fire.
// Compare --pilot=stationary --waves=1 --opener=miss with --opener=shove or --opener=bomb.
// Each engages the pack on tick one, then waits 2.5 seconds before sustained gunfire and F.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { checkFiringLane } from './swarmFiringLane.mjs';
import { pathToFileURL } from 'node:url';
import { lightGrabOf } from '../../src/core/battle/lightGrab.js';
import { CREDIT_S } from '../../src/core/battle/lightTable.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { physics } from '../../src/core/physics.js';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { BOMB_DRIFT, resolvedBombDef } from '../../src/data/bombs.js';
import { IMPULSE_CHARGES } from '../../src/data/impulseCharges.js';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, canonicalSystemId } from '../../src/sim/schedule.js';
import { actions } from '../../src/systems/actions.js';
import { aftermathWrecks } from '../../src/systems/aftermathWrecks.js';
import { aiPorts } from '../../src/systems/aiPorts.js';
import { autoTargetAssist } from '../../src/systems/autoTargetAssist.js';
import { bombs } from '../../src/systems/bombs.js';
import { capitalBossEncounters } from '../../src/systems/capitalBossRuntime.js';
import { cargo } from '../../src/systems/cargo.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { combat } from '../../src/systems/combat.js';
import { fields } from '../../src/systems/fields.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { haul } from '../../src/systems/haul.js';
import { impulseCharges } from '../../src/systems/impulseCharges.js';
import { input } from '../../src/systems/input.js';
import { masslineImpactDamage } from '../../src/systems/masslineImpactDamage.js';
import { masslineImpacts } from '../../src/systems/masslineImpacts.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { massSeed } from '../../src/systems/massSeed.js';
import { mines } from '../../src/systems/mines.js';
import { mining } from '../../src/systems/mining.js';
import { runSession } from '../../src/systems/runSession.js';
import { makeShipEntitySpec, ships } from '../../src/systems/ships.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { stuntGrammar } from '../../src/systems/stuntGrammar.js';
import { survivalArena } from '../../src/systems/survivalArena.js';
import { survivalDraft } from '../../src/systems/survivalDraft.js';
import { resetCrucibleMetaForTests, useCrucibleMetaStorage } from '../../src/systems/survivalRecords.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';
import { survivalRun } from '../../src/systems/survivalRun.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { swarmArena } from '../../src/systems/swarmArena.js';
import { swarmBossTricks } from '../../src/systems/swarmBossTricks.js';
import { swarmChain } from '../../src/systems/swarmChain.js';
import { swarmCourseTwists } from '../../src/systems/swarmCourseTwists.js';
import { swarmDrops } from '../../src/systems/swarmDrops.js';
import { swarmElites } from '../../src/systems/swarmElites.js';
import { swarmFortify } from '../../src/systems/swarmFortify.js';
import { swarmJuice } from '../../src/systems/swarmJuice.js';
import { swarmSupply } from '../../src/systems/swarmSupply.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../../src/systems/tacticalAI.js';
import { telekinesis } from '../../src/systems/telekinesis.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { tumbleStates } from '../../src/systems/tumbleStates.js';
import { weapons } from '../../src/systems/weapons.js';
import { clearCrucibleSetup, crucibleLaunchConfig, requestCrucibleRun, swarmDoorGunFor, swarmPlaySetup } from '../../src/ui/crucibleLaunch.js';
import { applyPreparedCrucibleSetup, applySandboxSetup } from '../../src/ui/sandbox/sandboxSetup.js';

function focusedSim(seed, course) {
  const systems = [input, autoTargetAssist, ships, runSession, survivalRun, survivalRewards, tumbleStates, actions, flightV3, physics,
    collisionConsequences, combat, weapons, telekinesis, fields, tetherGameplay, masslineThrow, swarmChain,
    swarmJuice, swarmSupply, swarmDrops, massSeed, bombs, cargo, impulseCharges, haul, aftermathWrecks,
    masslineImpacts, masslineImpactDamage, mining];
  if (course) systems.push(survivalArena, survivalDraft, swarmArena, spawnBudget, survivalWave, capitalBossEncounters,
    swarmBossTricks, swarmCourseTwists, swarmElites, swarmFortify, stuntGrammar, mines, aiPorts,
    createTacticalAISystem({ seed, config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } }));
  const byId = new Map(systems.map(s => [canonicalSystemId(s.name), s]));
  const ordered = ids => ids.map(id => byId.get(id)).filter(Boolean);
  return createSimulation({ seed, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER) });
}

// The worker admits a different set of owners through each door. Keep these imports off the
// contact-test path. The real Swarm setup and schedule run here in process with a fresh in-memory profile.
async function productionSim(seed) {
  const { createBoundRuntime } = await import('../../src/runtime/createBoundRuntime.js');
  const { loadWorkerSystemFactoryTable } = await import('../../src/runtime/workerSystemFactoryTable.js');
  const systemLookup = await loadWorkerSystemFactoryTable('swarm');
  const runtime = createBoundRuntime({ profileId: 'production', nodeSafeOnly: true, tacticalAI: true,
    systemLookup, stepMode: 'worker', seed });
  return { ...runtime, registry: { get: name => runtime.getSystem(name) }, helpers: runtime.getHelpers() };
}

async function preparedSetup(sim, setup, wave) {
  assert.ok(sim.helpers.broodRows && sim.registry.get('battle'), 'missing Brood simulation');
  let config;
  const door = { emit(name, payload) {
    if (name === 'game:new') config = structuredClone(payload.crucibleSetup);
  } };
  if (wave === 1) {
    assert.ok(requestCrucibleRun(door, setup, 'swarm') && config, 'Swarm door refused this loadout');
  } else {
    // The same checkpoint setup as the command-ring tests, with this door's real fit.
    const { swarmLaunchConfig } = await import('../../src/testing/bots/harness.js');
    config = swarmLaunchConfig({ ...setup, wave });
  }
  const result = applyPreparedCrucibleSetup(sim, config);
  sim.state.mode = 'flight';
  return result;
}

// A directed contact test can supply its own bodies in the same ship and flight stack.
// The comparison pilot is the Hornet. Passing the door's first ship also
// brings its own opening gun, independent of a returning pilot's profile.
export async function openingFlight({ seed = 73311, course = true, production = false, wave = 1, big = false,
    hullId = 'ship_hornet', observeSetup } = {}) {
  assert.ok(course || !production, 'the production door always includes the course');
  assert.ok(!big || production, 'Big swarm needs the production battle system');
  assert.ok(wave === 1 || (production && Number.isSafeInteger(wave) && wave > 1), 'a checkpoint uses the production course');
  resetCrucibleMetaForTests();
  if (production) {
    const profile = new Map();
    useCrucibleMetaStorage({ getItem: k => profile.get(k) ?? null, setItem: (k, v) => profile.set(k, v),
      removeItem: k => profile.delete(k) });
  }
  const gunDefId = swarmDoorGunFor(hullId, {})?.defId;
  const setup = swarmPlaySetup({ seed, hullId, gunDefId, arenaId: 'helios_core' });
  const sim = production ? await productionSim(seed) : focusedSim(seed, course);
  const { state, bus, registry } = sim;
  const host = registry.get('input'), solver = registry.get('physics'), machine = registry.get('survivalRun');
  const close = () => {
    if (!production) solver._disableSg02DynamicAuthority();
    sim.dispose();
    clearCrucibleSetup();
    resetCrucibleMetaForTests();
  };
  if (!production) Object.assign(state.settings.gameplay, { controlScheme: 'pilot', powerFire: 'press', physicsBackend: 'rapier-dynamic', lightSwarm: false });
  if (big) state.settings.gameplay.lightSwarm = true;
  registry.get('ships').buyShip({ defId: setup.hullId, setActive: true, grant: true });
  const pilot = sim.spawn(makeShipEntitySpec(setup.hullId, { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0 }));
  state.playerId = pilot.id;
  state.mode = production ? 'loading' : 'flight';
  const fight = () => {
    // Take the first card at every earned hand. Only the small fixture skips the rest of the break.
    for (let i = 0; i < 400 && state.run.phase !== 'active'; i++) {
      const run = state.run;
      if (run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
      if (run.phase === 'draft') {
        if (run.pilot.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        else {
          bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
          bus.emit('run:draftResolved', {});
        }
      }
      if (production) sim.step(SIM_DT);
      else machine.update(SIM_DT);
    }
    assert.equal(state.run.phase, 'active', 'could not enter the next fight');
  };
  try {
    observeSetup?.(bus);
    const ready = production ? await preparedSetup(sim, setup, wave) : applySandboxSetup(sim, crucibleLaunchConfig(setup, 'swarm', setup));
    assert.ok(ready?.ok, ready?.reason);
    assert.equal(state.player.combatProfile, 'crucible', 'exclude Adventure shield assist');
    assert.equal(state.run.credits, 0);
    if (!production) fight();
    if (!course) pilot.rot = 0; // The directed contact lane runs along +X.
    registry.get('combat').ensureKernel();
    assert.ok(await solver.prepareBackend(state, { reset: true }));
    if (production) {
      fight();
      assert.equal(state.run.wave, wave, 'entered requested round');
    }
  } catch (error) {
    close();
    throw error;
  }
  const send = event => host.ingestLaneDomEvent(event);
  const aimAt = ({ x, z }) => {
    // The projection gives the world point. A live screen sample keeps held fire in mouse mode.
    const screenX = 640 + (x - pilot.pos.x) / 4, screenY = 360 + (z - pilot.pos.z) / 4;
    const point = { x, z, active: true, screenX, screenY };
    send({ type: 'pointermove', clientX: screenX, clientY: screenY, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    return point;
  };
  const hold = (code, pos) => {
    const point = pos && aimAt(pos);
    send(flightKeyDownDescriptor(state, { code }, () => point));
  };
  const up = code => send(flightKeyUpDescriptor({ code }));
  const tap = (code, pos) => { hold(code, pos); up(code); };
  const step = () => {
    sim.step();
    // Acknowledge consumed edges just as the worker does or the input queue fills by wave four.
    host.commitFlightActions(state.tick);
    const receipts = host.peekFlightActionReceipts();
    if (receipts?.length) host.acknowledgeFlightActions(receipts.at(-1).sequence);
  };
  return { sim, state, bus, pilot, fight, hold, up, tap, send, aimAt, step, close };
}

// On the last pass the gun pilot would turn away at 130 WU, just
// outside both bomb range and the bow. Drive into the catch instead.
// Once the line bites, hold a boosted turn and throw as with the Wasps.
function closeAndSwing({ pilot, hold, up }) {
  const keys = new Set();
  function key(code, down) {
    if (down === keys.has(code)) return;
    if (down) { hold(code); keys.add(code); }
    else { up(code); keys.delete(code); }
  }
  return (target, held) => {
    const dx = target.pos.x - pilot.pos.x, dz = target.pos.z - pilot.pos.z;
    const lead = Math.min(0.55, Math.hypot(dx, dz) / 360);
    const bearing = Math.atan2(dz + lead * (target.vel.z - pilot.vel.z),
      dx + lead * (target.vel.x - pilot.vel.x)) - pilot.rot;
    const error = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    const linedUp = Math.abs(error) < 0.42;
    key('KeyA', !held && error < -0.18);
    key('KeyD', held || error > 0.18);
    key('KeyX', !held && !linedUp && Math.hypot(pilot.vel.x, pilot.vel.z) > 145);
    key('KeyW', held || linedUp);
    key('ShiftLeft', held || (linedUp && Math.hypot(dx, dz) < 250));
  };
}

function gunSilentPilot({ state, pilot, tap, hold, up, round }, start) {
  const chase = closeAndSwing({ pilot, hold, up });
  const stock = () => state.player.cargo?.items?.cmdty_impulse_charge ?? 0;
  let soloAt, armedAt;
  const radius = IMPULSE_CHARGES.charge_standard.fullDamageRadius;
  return (live, cursorWorld) => {
    const target = live[0], t = state.tick - start;
    const range = target ? Math.hypot(target.pos.x - pilot.pos.x, target.pos.z - pilot.pos.z) : Infinity;
    if (live.length === 1 && target.data?.lootTableId === 'corsair_raider') {
      if (soloAt == null) {
        soloAt = t;
        round.duel = { tick: t, start, target: target.id, hits: [], blasts: [], hull: target.hull, range: Math.round(range), stock: stock(),
          casts: 0, pops: [] };
        up('KeyW');
        up('KeyD');
      }
      const duel = t - soloAt;
      const onLine = state.player.tether?.active && state.player.tether.targetId === target.id;
      chase(target, !!onLine);
      if (onLine) round.duel.towTicks = (round.duel.towTicks || 0) + 1;
      const selection = { charges: [], bombs: [], plants: new Set() };
      const armed = armedOrdnanceCounts(state, state.simTime, selection);
      if (armed.total) {
        armedAt ??= duel;
        // The same key commands the whole bay. Check every live payload.
        // A drift bomb travels during the warning before the blast.
        let best;
        for (const e of [...selection.charges, ...selection.bombs]) {
          const drift = e.type === 'bomb';
          const dt = drift ? BOMB_DRIFT.warningS : 0;
          const gap = Math.hypot(target.pos.x - e.pos.x + dt * (target.vel.x - e.vel.x),
            target.pos.z - e.pos.z + dt * (target.vel.z - e.vel.z));
          const reach = drift ? resolvedBombDef(e.data).radius : radius;
          if (!best || gap / reach < best.gap / best.reach) {
            best = { gap, reach, host: e.data.hostId, payload: e.data.bombId ?? 'plate' };
          }
        }
        if (!best || best.gap <= best.reach || duel - armedAt >= 150) {
          round.duel.pops.push({ tick: t, ...best, gap: best ? Math.round(best.gap) : null, hull: target.hull });
          tap('Digit4', cursorWorld);
          armedAt = null;
        }
      } else {
        armedAt = null;
        if (duel % 30 === 10 && range < (stock() ? 260 : 125)) {
          tap('Digit4', cursorWorld);
          round.duel.casts++;
        }
        if (t % 180 === 145 && range < 260) tap('Digit2', cursorWorld);
      }
      return;
    }
    if ((t % 180 === 68 && range < 690) || (t % 60 === 46 && armedOrdnanceCounts(state).total)) tap('Digit4', cursorWorld);
    if (t % 180 === 145 && range < 260) tap('Digit2', cursorWorld);
  };
}

async function runOpening(seed, style, waves, opener, production, seconds, turnAfter, big, quietSecond, takeAngle, checkLane) {
  const { sim, state, bus, pilot, fight, hold, up, tap, send, aimAt, step, close } = await openingFlight({ seed, production, big });
  const total = { kills: 0, roomKills: 0, shots: 0, alliedFire: 0, enemyFire: 0, detonations: 0, otherFire: 0,
    pilotHits: 0, grabs: 0, cuts: 0, heldTicks: 0,
    cells: 0, scooped: 0, repairs: 0, healed: 0, drops: [] };
  let round;
  if (production) {
    // Distinguish a friendly shot stopped by the solid body from a hostile one
    // intercepted by its field. Keep the spot name even after its id is reused.
    bus.on('projectile:hit', hit => {
      if (!round || hit.ownerId !== pilot.id) return;
      const spot = state.entities.get(hit.targetId)?.data?.hazardTotemSpot;
      if (!spot) return;
      const stops = round.totemStops ??= {};
      const row = stops[spot] ??= { first: state.tick, shots: 0 };
      row.shots++;
      row.last = state.tick;
    }, { committedPresentation: true });
    bus.on('swarm:stragglerPulled', e => {
      if (!round) return;
      const ship = state.entities.get(e.id);
      const offset = p => [Math.round(p.x - pilot.pos.x), Math.round(p.z - pilot.pos.z)];
      // A small move into the fight is very different from a small move
      // between two offscreen doors. Keep both endpoints relative to us.
      round.rescues.push({ tick: state.tick, id: e.id, kind: ship?.data?.lootTableId,
        from: offset(e.from), to: offset(e.to), life: ship?.occupantGeneration,
        distance: Math.round(Math.hypot(e.to.x - e.from.x, e.to.z - e.from.z)) });
    });
    bus.on('run:awarded', e => {
      if (round && e.reason === 'swarm:flourish') round.award = { line: e.causePhrase, scrap: e.credits };
    });
    bus.on('swarm:roundFacts', e => {
      if (round) Object.assign(round, { pilotFired: e.facts.pilotFired, creditedKills: e.facts.creditedKills,
        returnedDartKills: e.facts.returnedDartKills, mawFed: e.facts.module?.mawFed });
    });
    Object.assign(total, { production, broodKills: 0, looseCannons: [], cannonShots: 0 });
    bus.on('swarm:broodKills', e => { total.broodKills += e.count; });
    bus.on('entity:spawned', ({ entity }) => {
      if (entity?.data?.looseCannon) total.looseCannons.push({ tick: state.tick, wave: state.run.wave,
        id: entity.id, team: entity.team, ownerId: entity.ownerId });
    });
  }
  bus.on('run:awarded', e => { if (e.reason === 'kill') { total.kills++; if (e.roomPay > 1) total.roomKills++; } });
  if (big) {
    const throws = new Map();
    Object.assign(total, { big, lightPaid: 0, lightRemoved: 0, lightThrown: 0, thrownImpactKills: 0, lightCauses: {} });
    bus.on('light:killed', e => {
      total.lightPaid += e.count;
      total.lightRemoved += e.removedCount;
      // run:awarded covers a whole batch of paid light deaths with one receipt.
      if (e.count > 1) total.kills += e.count - 1;
      let room = 0;
      for (const row of e.rows) if (row.credited) {
        total.lightCauses[row.cause] = (total.lightCauses[row.cause] || 0) + 1;
        if (row.cause === 'terrain') {
          room++;
          if (throws.get(row.key) >= state.simTime) total.thrownImpactKills++;
        }
      }
      if (room > 1) total.roomKills += room - 1;
    });
    bus.on('massline:throw', e => {
      const row = state.entities.get(e.payloadId)?.data?.lightRow;
      if (!row || !e.physicsEarned) return;
      total.lightThrown++;
      throws.set(`light:${row.slot}:${row.gen}`, state.simTime + CREDIT_S);
    });
  }
  // Loose Cannons and Dart deaths use the same receipt as gunfire.
  bus.on('combat:fire', e => {
    const owner = state.entities.get(e.ownerId);
    if (production && owner?.data?.looseCannon) total.cannonShots++;
    if (e.ownerId === pilot.id) total.shots++;
    else if (e.detonation) total.detonations++;
    else if (owner?.team === pilot.team) total.alliedFire++;
    else if (owner?.data?.runCohort === 'survival') total.enemyFire++;
    else total.otherFire++;
  });
  let damage = 0;
  if (quietSecond) {
    const recordBlast = e => {
      const d = round?.duel;
      if (!d || e.ownerId !== pilot.id) return;
      const target = state.entities.get(d.target);
      d.blasts.push({ tick: state.tick - d.start, payload: e.payloadId ?? 'plate', trigger: e.trigger,
        hit: e.hits?.includes(d.target), radius: e.radius,
        gap: target && e.pos ? Math.round(Math.hypot(target.pos.x - e.pos.x, target.pos.z - e.pos.z)) : null });
    };
    bus.on('bombs:detonated', recordBlast);
    bus.on('charge:detonated', recordBlast);
  }
  bus.on('combat:damage', e => {
    const d = round?.duel;
    if (d && e.targetId === d.target && e.hullDamage > 0) {
      d.hits.push({ tick: state.tick - d.start, hullDamage: e.hullDamage, source: e.sourceId, weapon: e.weaponId });
    }
    if (e.targetId !== pilot.id || !(e.shieldDamage > 0 || e.hullDamage > 0)) return;
    total.pilotHits++;
    damage += (e.shieldDamage || 0) + (e.hullDamage || 0);
  });
  bus.on('tether:attached', () => total.grabs++);
  bus.on('massline:throw', () => total.cuts++);
  bus.on('entity:spawned', e => { if (e.entity?.data?.chargeCell) total.cells++; });
  bus.on('pickup:collected', e => { if (e.kind === 'charge_cell') total.scooped++; });
  bus.on('swarm:supplyDropped', () => total.repairs++);
  bus.on('swarm:supplyCollected', () => total.healed++);
  bus.on('swarm:dropCollected', e => total.drops.push(e.dropId));
  const distance = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
  const steer = style === 'gun' || style === 'rope';
  const fixedAim = style === 'fixed' || turnAfter != null ? { x: 350 * Math.cos(pilot.rot), z: 350 * Math.sin(pilot.rot) } : null;
  const opening = opener && { opener };
  if (opening) {
    bus.on('presentation:powerOutcome', e => {
      if (state.run.wave === 1) opening.outcome = e.result;
    });
    bus.on('charge:stuck', e => { if (state.run.wave === 1) opening.host = e.hostId; });
    bus.on('charge:detonated', e => {
      if (state.run.wave === 1 && e.trigger === 'manual' && e.ownerId === pilot.id) opening.detonatedAt = state.tick;
    });
  }
  let lastTap = -120, lastHold = 0;
  try {
    for (let wave = 1; wave <= waves; wave++) {
      round = production && { rescues: [], award: null, ...(takeAngle && wave === 2 && { turn: null }) };
      const startShots = total.shots, startGrabs = total.grabs;
      if (wave > 1) fight();
      assert.equal(state.run.wave, wave);
      const start = state.tick;
      const light = big && sim.registry.get('survivalWave')._light;
      const startDamage = damage, startHits = total.pilotHits, startEnemyFire = total.enemyFire;
      const turn = turnAfter == null ? null : { turnAfter, trackingStarted: null };
      const trackAt = !turn || (wave === 1 && style === 'fixed') ? Infinity
        : wave === 2 ? start + Math.round(turnAfter / SIM_DT) : start;
      const open = wave === 1 && opener;
      const quiet = quietSecond && wave === 2 ? gunSilentPilot({ state, pilot, tap, hold, up, round }, start) : null;
      const fireAt = open ? start + Math.round(2.5 / SIM_DT) : start;
      let peakSpeed = 0, minShield = pilot.shield, minCap = pilot.cap, minHull = pilot.hull;
      if (steer) { hold('KeyW'); hold('KeyD'); }
      while (state.run.phase === 'active' && pilot.alive && state.tick - start < Math.round(seconds / SIM_DT)) {
        const tracking = !fixedAim || state.tick >= trackAt;
        const live = tracking ? state.entityList.filter(e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival') : [];
        if (tracking && big) live.push(...lightGrabOf(state).hostiles(pilot.pos.x, pilot.pos.z, 1600, 8, true));
        live.sort((a, b) => distance(a) - distance(b));
        const target = live[0], held = state.player.tether?.active;
        if (takeAngle && wave === 2) {
          if (!round.turn && live.length === 1 && distance(target) < 400) {
            const cover = Object.entries(round.totemStops || {}).find(([, hit]) =>
              hit.shots >= 6 && hit.last + 12 >= state.tick);
            if (cover) {
              round.turn = { tick: state.tick, spot: cover[0], stops: cover[1].shots, target: target.id };
              hold('KeyW');
              hold('KeyD');
            }
          }
          const age = state.tick - round.turn?.tick;
          if (age === 28) up('KeyD');
          if (age === 50) up('KeyW');
        }
        if (turn && target && !turn.trackingStarted) {
          const elapsed = state.tick - start;
          turn.trackingStarted = { tick: state.tick, waveTick: elapsed, seconds: elapsed * SIM_DT,
            targetId: target.id, damage: Math.round(damage - startDamage), shield: Math.round(pilot.shield), hull: Math.round(pilot.hull) };
        }
        if (held) total.heldTicks++;
        if (style === 'rope' && state.tick >= fireAt && state.tick - lastTap >= 18 && (!held || state.tick - lastHold >= 75)) {
          const next = held ? (target || pilot) : live.find(e => (e.lightRow || e.data.lootTableId === 'wasp_swarmer'
            || (quiet && live.length === 1 && e.data.lootTableId === 'corsair_raider'))
            && distance(e) > 45 && distance(e) < 395);
          if (next) {
            tap('KeyF', next.pos);
            lastTap = state.tick;
            if (!held) lastHold = state.tick;
          }
        }
        // A delayed R2 comparison must send the same first R1 click even
        // when the first light rows have not reached the table yet.
        const lane = style === 'fixed' || !tracking ? fixedAim : null;
        const cursorWorld = aimAt(target?.pos || { x: pilot.pos.x + (lane?.x ?? 245), z: pilot.pos.z + (lane?.z ?? 0) });
        if (open && state.tick === start) {
          if (open === 'miss') {
            // A shot away from the pack admits the same full fight as the two powers.
            const away = aimAt({ x: 2 * pilot.pos.x - cursorWorld.x, z: 2 * pilot.pos.z - cursorWorld.z });
            send({ type: 'mousedown', button: 0, cursorWorld: away });
          } else tap(open === 'bomb' ? 'Digit4' : 'Digit2', cursorWorld);
        } else if (open === 'miss' && state.tick === start + 1) send({ type: 'mouseup', button: 0, cursorWorld });
        else if (open === 'bomb' && !opening.detonatedAt && armedOrdnanceCounts(state).total) tap('Digit4', cursorWorld);
        if (quiet) quiet(live, cursorWorld);
        else if (state.tick === fireAt) send({ type: 'mousedown', button: 0, cursorWorld });
        const paidBefore = production && total.kills + total.broodKills;
        const cannonIndex = production && total.looseCannons.length;
        step();
        // A cannon can be spawned in the middle of a batch of paid deaths.
        if (production) for (let i = cannonIndex; i < total.looseCannons.length; i++) {
          Object.assign(total.looseCannons[i], { paidBefore, paidAfter: total.kills + total.broodKills });
        }
        peakSpeed = Math.max(peakSpeed, Math.hypot(pilot.vel.x, pilot.vel.z));
        minHull = Math.min(minHull, pilot.hull);
        minShield = Math.min(minShield, pilot.shield);
        minCap = Math.min(minCap, pilot.cap);
      }
      const run = state.run;
      let remaining;
      if (run.phase === 'active') {
        remaining = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
          .map(e => ({ id: e.id, kind: e.data.lootTableId, wing: e.data.ai?.wingId, hull: e.hull,
            dx: Math.round(e.pos.x - pilot.pos.x), dz: Math.round(e.pos.z - pilot.pos.z) }));
        if (big) for (const e of lightGrabOf(state).hostiles(pilot.pos.x, pilot.pos.z, 1600, 8, true)) {
          remaining.push({ id: e.id, kind: e.data.name, dx: Math.round(e.pos.x - pilot.pos.x), dz: Math.round(e.pos.z - pilot.pos.z) });
        }
      }
      const population = production && { ...round, waveShots: total.shots - startShots,
        plannedShips: sim.registry.get('survivalWave')._plannedBodies,
        ...(light && { plannedLight: light.total, sent: light.sent, lightDead: light.dead, left: sim.helpers.pack.count() }),
        paid: total.kills + total.broodKills, foundryStages: run.telemetry?.foundryLevel?.through || 0 };
      const harm = (turn || production) && { waveDamage: Math.round(damage - startDamage), waveHits: total.pilotHits - startHits,
        waveEnemyFire: total.enemyFire - startEnemyFire };
      const result = { seed, style, ...opening, ...population, ...turn, ...harm, wave, tick: state.tick, ticks: state.tick - start,
        phase: run.phase, alive: pilot.alive, remaining, newPilot: run.telemetry?.newPilot || 0, shieldMax: pilot.shieldMax,
        peakSpeed: Math.round(peakSpeed), minHull: Math.round(minHull),
        minShield: Math.round(minShield), minCap: Math.round(minCap), ...total, credits: run.credits,
        scrap: run.telemetry?.scrapEarned, xp: run.xp, cards: run.pilot?.nodes };
      console.log(JSON.stringify(result));
      if (checkLane) {
        checkFiringLane(result);
        if (wave === 2 && turnAfter == null) break;
      }
      if (quietSecond && wave <= 2) assert.ok(pilot.alive && run.phase !== 'ended', 'the pilot must survive both fights');
      if (quiet) {
        assert.ok(total.grabs > startGrabs, 'round two needs a real catch');
        assert.equal(total.shots, startShots, 'the pilot fired a gun in round two');
        if (round.pilotFired != null) assert.equal(round.pilotFired, false, 'the ledger heard a pilot shot');
      }
      if (!pilot.alive || run.phase === 'ended') break;
      if (remaining) assert.fail(`fight still active after ${seconds} seconds, ships remaining ${JSON.stringify(remaining)}`);
      if (steer || round?.turn) { up('KeyW'); up('KeyD'); }
      if (round?.duel) { up('KeyA'); up('KeyX'); up('ShiftLeft'); }
      send({ type: 'mouseup', button: 0, cursorWorld: { x: pilot.pos.x, z: pilot.pos.z, active: true } });
    }
  } finally {
    close();
  }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { pilot: { type: 'string', default: 'rope' },
    production: { type: 'boolean', default: false },
    big: { type: 'boolean', default: false },
    seconds: { type: 'string', default: '150' },
    'turn-after': { type: 'string' },
    'quiet-second': { type: 'boolean', default: false },
    'take-angle': { type: 'boolean', default: false },
    'check-lane': { type: 'boolean', default: false },
    opener: { type: 'string' },
    waves: { type: 'string', default: '5' }, seed: { type: 'string', default: '73311' } } });
  assert.ok(['rope', 'gun', 'stationary', 'fixed'].includes(values.pilot), 'choose --pilot=rope, gun, stationary or fixed');
  assert.ok([undefined, 'miss', 'shove', 'bomb'].includes(values.opener), 'choose --opener=miss, shove or bomb');
  assert.match(values.waves, /^[1-5]$/, 'choose --waves=1 through --waves=5');
  assert.ok(Number.isInteger(+values.seconds) && +values.seconds > 0 && +values.seconds <= 150, 'choose 1–150 seconds');
  if (values['quiet-second']) {
    assert.ok(values.production && values.pilot === 'rope' && +values.waves >= 2,
      'use --production --pilot=rope and at least two waves for --quiet-second');
  }
  const turnAfter = values['turn-after'];
  if (values['check-lane']) {
    assert.ok(values.production && !values.big && values.pilot === 'fixed' && !values.opener
      && +values.waves === (turnAfter == null ? 2 : 3) && +values.seconds === 50,
    'compare stock Hornets with 50 seconds each, hold for two waves or track for three');
  }
  if (values['take-angle']) {
    assert.ok(values.production && turnAfter != null && !values.big,
      'compare the ordinary Hornet with --production and --turn-after');
  }
  if (turnAfter != null) {
    assert.ok(['fixed', 'stationary'].includes(values.pilot) && +values.waves >= 2,
      'use --pilot=fixed or --pilot=stationary and at least two waves for --turn-after');
    assert.ok(turnAfter.trim() && +turnAfter >= 0 && +turnAfter < +values.seconds, 'turn during the second wave before its time limit');
  }
  assert.ok(Number.isSafeInteger(+values.seed) && +values.seed > 0, 'expected a positive --seed');
  await runOpening(+values.seed, values.pilot, +values.waves, values.opener, values.production, +values.seconds,
    turnAfter == null ? null : +turnAfter, values.big, values['quiet-second'], values['take-angle'], values['check-lane']);
}
