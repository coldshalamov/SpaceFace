import assert from 'node:assert/strict';
import test from 'node:test';
import { createHotpathTrace, installHotpathReference, runHotpathPair } from './helpers/hotpathReference.mjs';

const reference = [{ path: 'src/systems/aiPorts.js',
  fixture: 'test/fixtures/pro-hotpath/aiPorts.master.js.gz',
  sha256: 'b3d4cff7d824593b773ea0afaad8a6a55f4abbef199c8a835bee0d0648e3649d' }];

if (process.env.SF_HOTPATH_TRACE) {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(reference);
  const { aiPorts } = await import('../src/systems/aiPorts.js');
  const { createGameState } = await import('../src/core/gameState.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { normalizeActivity } = await import('../src/ai/doctrine.js');
  const state = createGameState(47);
  state.mode = 'flight'; state.tick = 0; state.simTime = 0;
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  const helpers = {}, bus = createBus(), ports = Object.create(aiPorts);
  ports.init({ state, bus, helpers, registry: { get() { return null; } } });
  const ship = (id, team, x, ai = null) => ({ id, type: 'ship', alive: true, team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free', pos: { x, z: (id % 5) * 18 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 32, maxSpeed: 140, turnRate: 2.4,
    hull: 100, hullMax: 100, cap: 100, capMax: 100, collides: true,
    data: { ...(ai ? { ai } : {}), intent: { fire: false }, combat: {},
      weapons: [{ defId: 'wpn_pulse_laser_s', projSpeed: 420 }] } });
  const ai = role => ({ squadId: 'hotpath_wing', doctrine: 'scavenger', preferredRole: role,
    passive: false, motive: 'assigned_interdiction', engagementTrigger: 'authorized_hostile_spawn',
    zoneId: 'zone_ceres_ambush', combatDoctrineId: 'interceptor_flyby', roe: 'weapons_free',
    sensorRange: 900, forcePlayerTarget: true,
    capabilities: ['drive', 'sensor', 'weapon', 'ranged', 'ranged', 'unknown', 1, null],
    activity: normalizeActivity({ kind: 'attack_run', reason: 'fixture', anchor: { x: 0, z: 0 },
      leashRadius: 2600, startedTick: 0 }) });
  const actors = [ship(100, 1, -40, ai('leader')), ship(101, 1, 0, ai('striker')), ship(102, 1, 40, ai('support'))];
  const player = ship(200, 0, 400), target = ship(201, 0, 450), nested = ship(800, 1, 10000, ai('tug'));
  const far = Array.from({ length: 96 }, (_, index) => ship(1000 + index, 2, 20000 + index * 200));
  state.playerId = player.id;
  let rows = [...actors, player, target, nested, ...far];
  state.entities = new Map(rows.map(entity => [entity.id, entity])); state.entityList = rows;
  state.entityIndex = { __spacefaceEntityIndexV1: true, collidables: rows };
  state.combat.entities = {};
  state.combat.trace = { events: [] };
  const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
  const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
  const retained = [], getterEvents = [], nestedFrames = [];
  let nestedSensorExercised = false, thrownSensorExercised = false;
  let reentered = false, recycled = false, shrunk = false, grew = false;
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      state.tick = tick % 701 === 0 ? tick - 20 : tick; state.simTime = state.tick / 60;
      getterEvents.length = 0; nestedFrames.length = 0;
      for (let index = 0; index < actors.length; index++) {
        const entity = actors[index];
        entity.pos.x = (index - 1) * 40 + (tick % 23) / 8;
        entity.vel = { x: tick % 5, z: -index };
        entity.data.ai.preferredRole = ['sniper', 'tug', 'thief', 'screen', 'support'][Math.floor(tick / 17 + index) % 5];
        entity.data.weapons[0].damageType = tick % 7 === 0 ? 'emp' : 'kinetic';
        const base = { drive: tick % 19 !== 0, weapon: tick % 23 !== 0,
          sensor: tick % 29 !== 0, tether: index !== 1, power: true, unknown: tick % 31 !== 0 };
        state.combat.entities[entity.id] = { capabilities: base,
          subsystems: { subsystem_sensor: { health: 50 + tick % 51, maxHealth: 100 } } };
      }
      state.combat.entities[nested.id] = { capabilities: { drive: false, tether: true, sensor: true } };
      let reads = 0;
      Object.defineProperty(state.combat.entities[actors[0].id].capabilities, 'sensor', {
        enumerable: true, configurable: true,
        get() {
          getterEvents.push({ actor: actors[0].id, read: ++reads });
          if (reads === 1) {
            ports._capabilitiesFor(nested, state.tick);
            reentered = true;
          }
          return reads % 2 === 1 ? tick % 29 !== 0 : tick % 31 !== 0;
        },
      });
      const sensor = state.combat.entities[actors[0].id].subsystems.subsystem_sensor;
      let sensorReads = 0, throwAtRead = Infinity;
      Object.defineProperty(state.combat.entities[actors[0].id].subsystems, 'subsystem_sensor', {
        enumerable: true, configurable: true,
        get() {
          getterEvents.push({ kind: 'sensor', read: ++sensorReads });
          if (sensorReads === throwAtRead) throw new TypeError('fixture sensor read');
          if (sensorReads === 2 && tick % 97 === 0 && tick % 13 !== 0) {
            // The outer batch already supplied its candidate array to _sensorFrameFor.
            // A nested singleton resets shared batch scratch, but cannot rewrite outer options.
            nestedFrames.push(structuredClone(helpers.aiSensors.liveFramesFor(
              [actors[1].id], state.tick, { ephemeral: true })));
            nestedSensorExercised = true;
          }
          return sensor;
        },
      });
      if (tick % 601 === 0) {
        const previous = actors[1];
        const next = ship(previous.id, 1, previous.pos.x, ai('support'));
        actors[1] = next; state.entities.set(next.id, next);
        rows[rows.indexOf(previous)] = next;
        recycled = true;
      }
      if (tick % 257 === 0) rows.reverse();
      state.spatialHash.rebuild(rows);
      const ids = tick % 13 === 0 ? [actors[0].id] : actors.map(entity => entity.id);
      shrunk ||= ids.length === 1; grew ||= shrunk && ids.length > 1;
      const capabilities = actors.map(entity => ({ id: entity.id,
        value: ports._capabilitiesFor(entity, state.tick) }));
      const roster = structuredClone(helpers.aiRoster.liveListSquads(state.tick));
      const ephemeral = structuredClone(helpers.aiSensors.liveFramesFor(ids, state.tick, { ephemeral: true }));
      let thrownSensor = null;
      if (tick % 211 === 0) {
        throwAtRead = sensorReads + 2;
        try {
          helpers.aiSensors.liveFramesFor(actors.map(entity => entity.id), state.tick, { ephemeral: true });
          assert.fail('the injected sensor accessor must throw inside frame construction');
        } catch (error) {
          assert.equal(error.message, 'fixture sensor read');
          thrownSensor = { name: error.name, message: error.message };
          thrownSensorExercised = true;
        } finally { throwAtRead = Infinity; }
        nestedFrames.push(structuredClone(helpers.aiSensors.liveFramesFor(
          actors.map(entity => entity.id), state.tick, { ephemeral: true })));
      }
      const frozen = helpers.aiSensors.frameFor(actors[0].id, state.tick);
      const live = structuredClone(helpers.aiSensors.liveFrameFor(actors[0].id, state.tick));
      let durable = null;
      if (tick % 113 === 0) {
        durable = helpers.aiSensors.liveFramesFor(actors.map(entity => entity.id), state.tick);
        retained.push({ value: durable, snapshot: structuredClone(durable) });
        retained.push({ value: frozen, snapshot: structuredClone(frozen) });
        retained.push({ value: capabilities[0].value, snapshot: structuredClone(capabilities[0].value) });
        if (retained.length > 9) retained.splice(0, 3);
      }
      for (const item of retained) assert.deepEqual(item.value, item.snapshot,
        'later sensor/capability calls cannot mutate durable published values');
      trace.write({ tick, simTick: state.tick, capabilities, roster, ephemeral, frozen, live, durable,
        diagnostics: ports.inspect(), getterEvents, nestedFrames, thrownSensor, capabilityCache: ports._capabilityCache,
        tagCache: ports._tagCache, subsystemCache: ports._subsystemFractionCache,
        contactBases: ports._contactBaseCache, recentEvents: ports._recentEventsByTarget,
        publishedRoster: ports._liveRosterScratch, membershipKey: ports._liveRosterMembershipKey,
        batchCount: ports._liveSensorBatchEntryCount,
        batchEntries: ports._liveSensorBatchEntries.map(entry => ({ candidates: entry.candidates,
          contacts: entry.contacts, contactRecords: entry.contactRecords, tetherContacts: entry.tetherContacts,
          frame: entry.frame, request: entry.request, requestActive: entry.requestActive })),
        entities: actors, reentered, recycled, shrunk, grew,
        nestedSensorExercised, thrownSensorExercised });
    }
    assert.equal(reentered && recycled && shrunk && grew && nestedSensorExercised && thrownSensorExercised, true);
  } finally { trace.close(); }
} else {
  test('AI ports preserve 3600 ticks of capability, roster and sensor state with durable lifetimes', () => {
    runHotpathPair({ child: 'test/pro-hotpath-aiPorts.test.mjs', rows: reference,
      ticks: 3600, label: 'AI ports allocation reuse' });
  });
}
