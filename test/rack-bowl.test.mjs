// "Bowl the raider rack" on its live mission path: the Ceres board, the staged lane, the hold,
// the strike tally, settlement and pay — and the two ways a contract can leave the board and
// come back (a save, a sector round trip) without a living raider ever reading as a fallen one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { snapshotFeatureMaps, applyFeatureConfigToMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';
import { createSimulation } from '../src/core/sim.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { AUTHORED_SET_PIECE_ENCOUNTERS } from '../src/data/encounters/set-piece-authored.js';
import { ActivityKind, RulesOfEngagement } from '../src/ai/doctrine.js';
import { missionNavReason } from '../src/systems/missionShared.js';
import { RACK_BOWL_TUNING, rackBowlBonusCr } from '../src/missions/rackBowl.js';
import { missions } from '../src/systems/missions.js';

const SECTOR = 'sector_ceres_belt';
const DOCTRINE = (pin) => `${pin.data.ai.activity.kind}/${pin.data.ai.roe}`;
const whip = (bus, rock, pin, player) => bus.emit('tether:whipImpact', {
  targetId: rock.id, victimId: pin.id, rating: 'solid', relSpeed: 80,
  massSpeed: 80, mass: rock.mass, momentum: rock.mass * 80, slung: true,
  severity: 1, tick: 0, time: 0, playerRelevance: 0.88,
});

function start(sector = SECTOR) {
  const sim = createSimulation({ seed: 15210, systems: [missions], updateOrder: [] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.player.credits = 250000;
  state.world.currentSectorId = sector;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  const system = sim.registry.get('missions');
  const said = [];
  system.helpers.voice = { say(o) { said.push(o.text); return true; } };
  const offer = system.ensureBoard('station_ceres').slots.find(row => row?.params?.authoredSetPieceId === 'rack_bowl');
  assert.ok(offer, 'Ceres board offers the rack');
  offer.collateral_cr = 0;
  const grants = [];
  bus.on('economy:grantCredits', p => grants.push(p));
  assert.equal(system.acceptMission(offer.id), true);
  const mission = state.missions.active.find(row => row.params?.authoredSetPieceId === 'rack_bowl');
  assert.ok(mission);
  const step = () => system.update(1 / 60, state);
  const bodies = role => mission.targetEntityIds.map(id => state.entities.get(id)).filter(e => e?.alive !== false && e?.data?.physicalRole === role);
  // A death the way the damage writer reports one (src/combat/damage.js): the body, then the kill.
  const kill = entity => {
    entity.alive = false;
    bus.emit('entity:killed', { id: entity.id, killerId: player.id, type: entity.type, pos: { ...entity.pos } });
  };
  return { sim, state, bus, system, mission, step, bodies, grants, said, kill, player };
}

test('Ceres rack stages once and settles a rock strike or guns for the right pay', () => {
  const encounter = AUTHORED_SET_PIECE_ENCOUNTERS.rack_bowl;
  assert.equal(encounter.lane, true);
  for (const actor of encounter.actors) assert.equal(actor.stagingByIndex.length, actor.count);
  for (const rock of [true, false]) {
    const h = start();
    try {
      h.step();
      const pins = h.bodies('rack_raider');
      const balls = h.bodies('bowl_iron');
      assert.equal(pins.length, 5);
      assert.equal(balls.length, 3);
      assert.equal(h.bodies('rack_reef').length, 7);
      const lane = structuredClone(h.mission.params.laneStage.lane);
      const cast = [...h.mission.targetEntityIds];
      h.system._ensureMissionTargets(h.mission);
      assert.deepEqual(h.mission.targetEntityIds, cast, 'the cast is issued once');
      assert.deepEqual(h.mission.params.laneStage.lane, lane);
      if (rock) whip(h.bus, balls[0], pins[0], h.player);
      h.kill(pins[0]);
      h.step();
      h.system._ensureMissionTargets(h.mission);
      assert.equal(h.bodies('rack_raider').length, 4, 'a fallen pin is not replaced');
      for (const pin of pins.slice(1)) { h.kill(pin); h.step(); }
      assert.equal(h.mission.status, 'completed');
      const grant = h.grants.find(p => p.reason === `mission:${h.mission.id}`);
      assert.ok(grant, 'completion pays the contract');
      assert.equal(rackBowlBonusCr(h.mission), rock ? RACK_BOWL_TUNING.strikeCr : 0);
      assert.equal(grant.amount, h.mission.reward_cr + (rock ? RACK_BOWL_TUNING.strikeCr : 0));
      // One line per step, the highest: the count rises, it does not talk over itself.
      assert.deepEqual(h.said.filter(line => /off one rock/.test(line)), rock
        ? ['Two off one rock.', 'Three off one rock.', 'Four off one rock.', 'Strike. All five off one rock.']
        : []);
      assert.equal(h.mission.params.completionMethod, rock ? 'bowl_the_rack' : 'cut_down_the_rack');
      assert.ok(h.said.includes("Strip the rack's toll take"), 'the follow-on offer follows the rack');
    } finally { h.sim.dispose(); }
  }
});

test('the wedge holds with guns cold until something touches it, and the pilot\'s guns close the strike window', () => {
  const h = start();
  try {
    h.step();
    const pins = h.bodies('rack_raider');
    for (const pin of pins) {
      assert.equal(pin.shield, 0, 'a parked raider keeps its shields cold');
      assert.equal(DOCTRINE(pin), `${ActivityKind.LOITER}/${RulesOfEngagement.HOLD_FIRE}`);
      assert.deepEqual({ x: pin.data.ai.activity.anchor.x, z: pin.data.ai.activity.anchor.z }, { x: pin.pos.x, z: pin.pos.z },
        'it holds its own slot');
    }
    h.step(); h.step();
    assert.ok(pins.every(pin => pin.data.ai.roe === RulesOfEngagement.HOLD_FIRE), "the owner's own step never wakes it");
    assert.equal(h.mission.params.rackBowl.liveUntil, null, 'nothing has the rack live');
    assert.equal(missionNavReason(h.mission, null, null), '0/5 down');

    const now = Number(h.state.simTime) || 0;
    // Any mass the pilot releases puts the rack live for the flight, staged iron or a field rock.
    const fieldRock = h.sim.spawn({ type: 'asteroid', pos: { x: 40, z: 0 }, radius: 12, mass: 40, hull: 100, hullMax: 100, data: {} });
    h.bus.emit('massline:throw', { payloadId: fieldRock.id, aimTargetId: null });
    assert.equal(h.mission.params.rackBowl.liveUntil, now + RACK_BOWL_TUNING.flightWindowS);
    // Anyone else's fire changes nothing; the pilot's own ends it.
    h.bus.emit('combat:fire', { ownerId: pins[0].id });
    assert.equal(h.mission.params.rackBowl.liveUntil, now + RACK_BOWL_TUNING.flightWindowS);
    h.bus.emit('combat:fire', { ownerId: h.player.id });
    assert.equal(h.mission.params.rackBowl.liveUntil, null);

    // Mass on a pin opens the strike window and wakes the whole wedge where it stands.
    whip(h.bus, fieldRock, pins[0], h.player);
    assert.equal(h.mission.params.rackBowl.rocks, 1);
    assert.equal(h.mission.params.rackBowl.liveUntil, now + RACK_BOWL_TUNING.strikeWindowS);
    for (const pin of pins) assert.equal(DOCTRINE(pin), `${ActivityKind.ATTACK_RUN}/${RulesOfEngagement.WEAPONS_FREE}`);
  } finally { h.sim.dispose(); }
  // A bullet wakes it too, whatever the pilot meant by it.
  const d = start();
  try {
    d.step();
    const pins = d.bodies('rack_raider');
    d.bus.emit('combat:damage', { targetId: pins[2].id, hullDamage: 3 });
    assert.ok(pins.every(pin => pin.data.ai.roe === RulesOfEngagement.WEAPONS_FREE));
  } finally { d.sim.dispose(); }
});

test('a pin is down when its kill is reported, never when it is missing: the sector round trip', () => {
  const h = start();
  try {
    h.step();
    const pins = h.bodies('rack_raider');
    h.kill(pins[0]); h.kill(pins[1]);
    h.step();
    assert.equal(h.mission.params.rackBowl.fallen, 2);
    assert.equal(missionNavReason(h.mission, null, null), '2/5 down');

    // The pilot jumps out. The sector evicts its residents before it changes hands, and
    // adoption empties the contract: a step can run against a board with no rack on it.
    for (const id of [...h.mission.targetEntityIds]) h.state.entities.delete(id);
    h.mission.targetEntityIds.length = 0;
    h.step();
    assert.equal(h.mission.status, 'active', 'an unloaded rack is not a rack that fell');
    assert.equal(h.mission.params.rackBowl.fallen, 2);

    // Back in Ceres: the survivors return from their world records with their tag and their AI,
    // but without the authored role the records never carry.
    const returned = pins.slice(2).map((pin, i) => h.sim.spawn({
      type: 'ship', team: 1, pos: { x: pin.pos.x, z: pin.pos.z }, hull: pin.hull, hullMax: pin.hullMax, radius: pin.radius,
      data: { enemyTypeId: 'wasp_swarmer', lootTableId: 'wasp_swarmer', missionId: h.mission.id, missionTag: h.mission.id,
        missionPinned: true, identityKey: `mission:${h.mission.id}:${i}`, ai: structuredClone(pin.data.ai) },
    }));
    assert.ok(returned.every(pin => pin.data.physicalRole === undefined));
    h.system._adoptLiveMissionTargets(h.mission);
    h.system._ensureMissionTargets(h.mission);
    const standing = h.bodies('rack_raider');
    assert.equal(standing.length, 3, 'the returned raiders are pins again');
    for (const pin of standing) assert.equal(pin.data.scanLabel, 'RACK RAIDER');
    h.step();
    assert.equal(h.mission.status, 'active');
    assert.equal(h.mission.params.rackBowl.fallen, 2);

    for (const pin of standing) { h.kill(pin); h.step(); }
    assert.equal(h.mission.status, 'completed', 'the contract settles on the kill that takes the last raider');
    const grant = h.grants.find(p => p.reason === `mission:${h.mission.id}`);
    assert.equal(grant.amount, h.mission.reward_cr, 'nothing was bowled, so the contract pays its fee alone');
  } finally { h.sim.dispose(); }
});

// The focused runtime the rack's physics rows use: flight, the native backend, combat and its
// consequences, the Massline's impact observer and the mission owner.
async function bowlLane({ speed, offset = 0, towedTo = -200, ticks = 330 }) {
  const { actions } = await import('../src/systems/actions.js');
  const { flightV3 } = await import('../src/systems/flightV3.js');
  const { physics } = await import('../src/core/physics.js');
  const { combat } = await import('../src/systems/combat.js');
  const { collisionConsequences } = await import('../src/systems/collisionConsequences.js');
  const { masslineImpacts } = await import('../src/systems/masslineImpacts.js');
  const rt = createAuthoritativeRuntime({ seed: 5150, systems: [actions, flightV3, physics, combat, collisionConsequences, masslineImpacts, missions] });
  const { state, bus } = rt;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const player = rt.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 10, mass: 60, hull: 200, hullMax: 200, collides: true, data: {} });
  state.playerId = player.id;
  state.player.credits = 250000;
  state.world.currentSectorId = SECTOR;
  const system = rt.getSystem('missions');
  const said = [];
  system.helpers.voice = { say(o) { said.push(o.text); return true; } };
  const grants = [];
  bus.on('economy:grantCredits', p => grants.push(p.amount));
  const offer = system.ensureBoard('station_ceres').slots.find(row => row?.params?.authoredSetPieceId === 'rack_bowl');
  offer.collateral_cr = 0;
  assert.equal(system.acceptMission(offer.id), true);
  const mission = state.missions.active.find(row => row.params?.authoredSetPieceId === 'rack_bowl');
  const byRole = role => mission.targetEntityIds.map(id => state.entities.get(id)).filter(e => e.data?.physicalRole === role);
  const lane = mission.params.laneStage.lane;
  const side = e => -(e.pos.x - lane.x) * lane.uz + (e.pos.z - lane.z) * lane.ux;
  const forward = e => (e.pos.x - lane.x) * lane.ux + (e.pos.z - lane.z) * lane.uz;
  // The pilot has towed the middle ball this far up the lane before the release.
  const ball = byRole('bowl_iron').find(e => Math.abs(side(e)) < 1);
  ball.pos.x = lane.x + lane.ux * towedTo;
  ball.pos.z = lane.z + lane.uz * towedTo;
  const prior = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try { await rt.getSystem('physics').prepareBackend(state, {}); } finally { restoreFeatureMaps(prior); }
  const hold = byRole('rack_raider').map(e => ({ x: e.pos.x, z: e.pos.z, doctrine: DOCTRINE(e) }));
  // Two seconds on the approach with nothing touching the rack.
  for (let t = 0; t < 120; t++) rt.step(1 / 60);
  const held = byRole('rack_raider');
  const holdDrift = Math.max(...held.map((e, i) => Math.hypot(e.pos.x - hold[i].x, e.pos.z - hold[i].z)));
  // The release, as the Massline reports it, then the body's own momentum.
  const dx = -20 - forward(ball), dz = offset - side(ball), len = Math.hypot(dx, dz);
  const mass = ball.physicsBody.mass;
  bus.emit('massline:throw', { payloadId: ball.id, aimTargetId: null });
  stampAssistChain(ball, { rootActorId: player.id, rootVerb: 'tether_throw', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
  queuePhysicsImpulse(ball, {
    x: mass * speed * (lane.ux * dx - lane.uz * dz) / len,
    z: mass * speed * (lane.uz * dx + lane.ux * dz) / len,
  }, { tick: state.tick, provenance: 'test' });
  for (let t = 0; t < ticks; t++) rt.step(1 / 60);
  const pins = byRole('rack_raider');
  return {
    rt, grants, said, holdDrift,
    holdDoctrine: [...new Set(hold.map(row => row.doctrine))],
    down: mission.params.rackBowl.fallen,
    status: mission.status,
    method: mission.params.completionMethod,
    survivors: pins.filter(e => e.alive !== false).map(DOCTRINE),
  };
}

test('in the engine\'s own physics a solid rock carried in and thrown straight takes the whole rack', async () => {
  const strike = await bowlLane({ speed: 55 });
  try {
    assert.ok(strike.holdDrift < 0.01, `the wedge holds its slots while the pilot works the approach (drifted ${strike.holdDrift}`);
    assert.deepEqual(strike.holdDoctrine, [`${ActivityKind.LOITER}/${RulesOfEngagement.HOLD_FIRE}`]);
    assert.equal(strike.down, 5);
    assert.equal(strike.status, 'completed');
    assert.equal(strike.method, 'bowl_the_rack');
    assert.ok(strike.said.includes('Strike. All five off one rock.'));
    assert.deepEqual(strike.grants, [2200 + RACK_BOWL_TUNING.strikeCr]);
  } finally { strike.rt.dispose(); }
  // A wide throw clips the near side of the wedge: fewer pins, and the rest are awake.
  const wide = await bowlLane({ speed: 60, offset: 20 });
  try {
    assert.ok(wide.down >= 1 && wide.down <= 3, `${wide.down} pins off a wide throw`);
    assert.equal(wide.status, 'active');
    assert.ok(wide.survivors.length > 0 && wide.survivors.every(d => d === `${ActivityKind.ATTACK_RUN}/${RulesOfEngagement.WEAPONS_FREE}`),
      'what the rock left standing fights back');
  } finally { wide.rt.dispose(); }
});

test('a real save and a real sector jump both bring the rack back as it was left', async () => {
  // Production profile, the save system's own envelope: the path a player's Continue takes.
  const flags = snapshotFeatureMaps();
  const r = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 5150 });
  applyFeatureConfigToMaps(r.config.features);
  const s = r.state;
  try {
    const ships = r.getSystem('ships'), world = r.getSystem('world'), mis = r.getSystem('missions');
    const save = r.getSystem('save'), physics = r.getSystem('physics');
    s.mode = 'flight'; s.ui.screenStack = []; ships.newGame(); s.onboarding = { active: false, finished: true };
    const player = r.spawn(makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, player: s.player, team: 0,
      fittings: ships.fittingsFromDefaults(NEW_GAME.shipId, NEW_GAME.fittedModules || []), pos: { x: 0, z: 0 } }));
    s.playerId = player.id; s.player.credits = 1000000;
    world.enterSector(SECTOR);
    const step = n => { for (let i = 0; i < n; i++) r.step(1 / 60); };
    step(5);
    let offer = null;
    for (let i = 0; i < 6 && !offer; i++) {
      r.bus.emit('dock:docked', { stationId: 'station_ceres' });
      offer = (mis.ensureBoard('station_ceres').slots || []).find(row => row?.params?.authoredSetPieceId === 'rack_bowl');
    }
    assert.ok(offer, 'the ordinary Ceres board offers the rack');
    offer.collateral_cr = 0;
    assert.equal(mis.acceptMission(offer.id), true);
    const rackOf = () => s.missions.active.find(m => m?.params?.authoredSetPieceId === 'rack_bowl');
    const mission = rackOf();
    mis._ensureMissionTargets(mission);
    await physics.prepareBackend(s);
    // Leave the berth: the mission tick is frozen while docked.
    r.bus.emit('dock:undocked', { stationId: 'station_ceres' });
    if (s.ui) s.ui.docked = false;
    const grants = [];
    r.bus.on('economy:grantCredits', p => grants.push(p.amount));
    const kill = e => { e.alive = false; r.bus.emit('entity:killed', { id: e.id, killerId: player.id, type: e.type }); };
    const id = mission.id;
    // The live pins as the mission owner knows them: tagged with the contract, carrying its role.
    const pins = () => s.entityList.filter(e => e?.alive !== false && e.type === 'ship' && e.data?.missionTag === id && e.data?.physicalRole === 'rack_raider');
    const read = () => { const m = rackOf(); return m && { status: m.status, fallen: m.params.rackBowl.fallen, pending: m.params.rackBowl.pending }; };
    step(40);
    assert.equal(pins().length, 5);
    for (const pin of pins().slice(0, 2)) kill(pin);
    step(40);
    assert.deepEqual(read(), { status: 'active', fallen: 2, pending: 0 });

    const envelope = save.serialize('rack-mid-fight');
    assert.ok(envelope, 'the save system writes the envelope');
    assert.equal(save.loadEnvelope(envelope), true, 'and accepts its own envelope');
    step(40);
    assert.deepEqual(read(), { status: 'active', fallen: 2, pending: 0 }, 'a Continue keeps the tally');
    assert.equal(pins().length, 3, 'and the three raiders that were alive');

    // Out of the sector and back, with no save in between: the sector evicts the cast, and the
    // survivors return from their world records.
    world.enterSector('sector_helios_prime');
    step(30);
    assert.equal(pins().length, 0, 'the cast is off the board while the pilot is away');
    assert.equal(read().status, 'active');
    world.enterSector(SECTOR);
    step(60);
    assert.deepEqual(read(), { status: 'active', fallen: 2, pending: 0 }, 'nobody died, so nobody fell');
    assert.equal(pins().length, 3, 'the returned raiders are pins again');

    for (const pin of pins()) kill(pin);
    step(60);
    assert.equal(rackOf(), undefined, 'the contract settles on the kill that takes the last raider');
    assert.deepEqual(grants, [2200], 'it is paid once, for the contract alone');
  } finally {
    r.dispose();
    restoreFeatureMaps(flags);
  }
});

test('an older active mission without a lane stage stages on arrival', () => {
  const h = start('sector_helios');
  try {
    const saved = JSON.parse(JSON.stringify(h.mission));
    delete saved.params.laneStage;
    h.state.missions.active[0] = saved;
    h.state.world.currentSectorId = 'sector_ceres_belt';
    h.system._ensureMissionTargets(saved);
    assert.ok(saved.params.laneStage?.lane);
    assert.equal(saved.targetEntityIds.length, 15);
    h.step();
    assert.equal(saved.status, 'active');
  } finally { h.sim.dispose(); }
});
