import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { FIRST_BOARD_BUOY, isFirstBoardBuoy } from '../src/data/starterJobs.js';
import { actions } from '../src/systems/actions.js';
import { input } from '../src/systems/input.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { combat } from '../src/systems/combat.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { missions } from '../src/systems/missions.js';
import { missionNavReason, MISSION_MUTATIONS, PHYSICAL_BERTH_WU } from '../src/systems/missionShared.js';
import { objectiveText } from '../src/ui/sim/missionRecap.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';
import { bindEntityToRecord, normalizeRecord, spawnSpecFromRecord } from '../src/world/worldRecords.js';
import { starterBuoySavedMass, starterBuoySpec, starterBuoyRouteFocus } from '../src/missions/starterWorkday.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { helios } from './helpers/adventureMarks.mjs';

// Seed 543 used to roll a Ceres-bound drift_hulk and its no_slack clause
// behind a Helios buoy title. The public entry point is the first board.
function yard(t, starterId = 'starter_hitch', seed = 543, flying = false) {
  const helm = flying ? [input, actions, flightV3, environmentalMachinery, physics, combat, tetherGameplay, masslineThrow] : [];
  const sim = createSimulation({ seed, systems: [...helm, missions, ...(flying ? [world] : [])], updateOrder: helm });
  t.after(() => {
    sim.registry.get('physics')?._disableSg02DynamicAuthority();
    sim.dispose();
  });
  const { state } = sim;
  const dock = helios();
  state.mode = 'flight';
  state.world.currentSectorId = dock.sectorId;
  state.story.beatIndex = 1;
  const starter = NEW_GAME_STARTERS.find(row => row.id === starterId);
  const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
  const pilot = sim.spawn(makeShipEntitySpec(starter.shipId, { team: 0, isPlayer: true,
    factionId: 'faction_free', player: state.player, fittings, rot: 0,
    pos: flying ? { x: -358, z: 701 } : { x: 1400, z: -520 } }));
  state.playerId = pilot.id;
  Object.assign(state.player, { credits: 5000, activeShipIndex: 0, ownedShips: [{
    defId: starter.shipId, fittings,
  }] });
  const station = sim.spawn({ type: 'station', pos: { ...dock.pos }, radius: 80, hull: 1000,
    data: { stationId: dock.id } });
  if (flying) {
    Object.assign(state.settings.gameplay, { controlScheme: 'pilot', steeringView: 'overhead',
      steeringViewChosen: true, physicsBackend: 'rapier-dynamic' });
    const field = sim.registry.get('world'), sector = SECTORS.find(row => row.id === dock.sectorId);
    const active = state.world.activeSector = field._emptySectorBag();
    field._spawnWorldOneOffs(sector, active);
    field._spawnFreeDriveRing(sector, active);
    sim.bus.flush();
  }
  const owner = sim.registry.get('missions');
  return { sim, state, pilot, station, owner };
}

function accept(t, starterId, seed, flying) {
  const f = yard(t, starterId, seed, flying);
  const offer = f.owner.ensureBoard('station_helios').slots.find(o => o.params?.firstBoardId === FIRST_BOARD_BUOY.id);
  assert.ok(offer && isFirstBoardBuoy(offer));
  assert.equal(f.owner.acceptMission(offer.id), true);
  f.sim.bus.flush();
  const mission = f.state.missions.active.find(isFirstBoardBuoy);
  assert.equal(mission.targetEntityIds.length, 1);
  const buoy = f.state.entities.get(mission.targetEntityIds[0]);
  return { ...f, mission, buoy, offer };
}

for (const [starter, seed] of [['starter_hitch', 543], ['starter_wasp', 47], ['starter_mule', 4242]]) {
  test(`${starter} has one moving, light claim buoy, consistent directions and no freighter terms`, t => {
    const { state, offer, mission, owner, buoy, station } = accept(t, starter, seed);
    assert.equal(offer.reward_cr, 520);
    for (const line of [offer.brief, offer.summary, mission.brief, missionNavReason(mission), objectiveText(mission)]) {
      assert.match(line, /buoy/i);
      assert.match(line, /Helios/);
      assert.doesNotMatch(line, /Ceres|slag|freighter|slack/i);
    }
    assert.equal(mission.clauses?.length || 0, 0);
    assert.equal(buoy.type, 'payload');
    assert.equal(buoy.data.packagedPropFile, 'places/place_lane_beacon.glb');
    assert.equal(buoy.data.scanLabel, 'DRIFTING CLAIM BUOY');
    assert.equal(buoy.data.tetherable, true);
    assert.equal(buoy.mass, 18);
    assert.equal(buoy.physicsBody.mass, mission.params.massU);
    assert.ok(Math.hypot(buoy.vel.x, buoy.vel.z) > 1);
    assert.ok(Math.hypot(buoy.pos.x - station.pos.x, buoy.pos.z - station.pos.z) > PHYSICAL_BERTH_WU);
    assert.equal(owner._missionWaypoint(mission).targetEntityId, buoy.id);
    buoy.pos.x += 36;
    assert.equal(starterBuoyRouteFocus(mission, state).pos.x, buoy.pos.x);
    for (const patch of [{ claimBuoyVersion: null }, { claimBuoyVersion: 2 }, { firstBoardId: 'another' }]) {
      const old = { ...mission, params: { ...mission.params, ...patch } };
      assert.equal(starterBuoySpec(old, p => p), null);
      assert.equal(starterBuoyRouteFocus(old, state), null);
    }
    assert.equal(starterBuoySpec({ ...mission, source: 'starterJob' }, p => p), null);
    assert.match(MISSION_MUTATIONS.core_lost.brief('Helios', mission), /claim buoy/);
    assert.match(MISSION_MUTATIONS.core_lost.brief('Helios'), /slag core/);
  });
}

test('a moved, damaged claim buoy survives record capture and re-adoption exactly once', t => {
  const { sim, buoy, mission } = accept(t);
  Object.assign(buoy.pos, { x: -103, z: 742 });
  Object.assign(buoy.vel, { x: 17, z: 6 });
  buoy.hull = 139;
  const field = Object.create(world);
  field.init(sim.registry.ctx);
  const rec = normalizeRecord(JSON.parse(JSON.stringify(field.serialize().records.byId[buoy.data.worldRecordId])));
  assert.equal(rec.type, 'payload');
  assert.equal(rec.extra.starterWorkdayBuoy.jobId, FIRST_BOARD_BUOY.id);
  assert.equal(starterBuoySavedMass(buoy, rec), 18);
  const other = structuredClone(rec);
  other.extra.starterWorkdayBuoy.jobId = 'starter_pelican';
  assert.equal(starterBuoySavedMass(buoy, other), null);
  const reload = yard(t);
  const m = structuredClone(mission);
  m.targetEntityIds = [];
  reload.state.missions.active.push(m);
  const spec = spawnSpecFromRecord(rec);
  bindEntityToRecord(spec, rec);
  const fake = reload.sim.spawn({ ...spec, data: { ...spec.data, worldRecordId: 'other' } });
  assert.equal(reload.owner._adoptLiveMissionTargets(m), 0);
  assert.deepEqual(m.targetEntityIds, []);
  const live = reload.sim.spawn(spec);
  assert.notEqual(live.id, fake.id);
  assert.equal(reload.owner._adoptLiveMissionTargets(m), 1);
  assert.equal(reload.owner._adoptLiveMissionTargets(m), 0);
  reload.owner._spawnPhysicalTargetsFor(m, () => () => 0.5, 0, 0);
  assert.deepEqual(m.targetEntityIds, [live.id]);
  assert.equal(live.data.worldRecordId, buoy.data.worldRecordId);
  assert.equal(live.hull, 139);
  assert.equal(live.pos.x, -103);
  assert.equal(live.vel.z, 6);
  assert.equal(reload.owner._missionWaypoint(m).targetEntityId, live.id);
});

test('a pending old card can be corrected while a signed freighter job keeps its original body and terms', t => {
  const { owner, state, sim } = yard(t);
  const { slots } = owner.ensureBoard('station_helios');
  const old = slots.find(isFirstBoardBuoy);
  function legacyCard() {
    old.params = { firstBoardVerb: 'rope', firstBoardId: FIRST_BOARD_BUOY.id,
      variant: 'drift_hulk', massU: 63, bodyRadius: 22, scanLabel: 'DEAD FREIGHTER' };
    old.brief = 'Tow the dead freighter to Ceres Refinery.';
  }
  legacyCard();
  owner._injectFirstBoardOffers(helios(), slots, slots.length);
  assert.equal(slots.find(isFirstBoardBuoy), old);
  assert.equal(old.brief, FIRST_BOARD_BUOY.brief);
  legacyCard();
  assert.ok(owner.acceptMission(old.id));
  sim.bus.flush();
  const signed = state.missions.active.find(m => m.params.firstBoardId === FIRST_BOARD_BUOY.id);
  const original = state.entities.get(signed.targetEntityIds[0]);
  assert.equal(original.data.scanLabel, 'DEAD FREIGHTER');
  assert.equal(original.mass, 63);
  assert.equal(original.type, 'asteroid');
  owner.ensureBoard('station_helios');
  assert.equal(isFirstBoardBuoy(signed), false);
  assert.equal(signed.params.variant, 'drift_hulk');
  assert.equal(original.id, signed.targetEntityIds[0]);
});

function line(f, restore = false) {
  const { state, buoy, pilot, owner } = f;
  ensureCombatState(state);
  const service = createAttachmentService({ state, catalog: createCombatCatalog(), bus: { emit() {} },
    helpers: { combatPhysics: { createAttachment: () => 1, cutAttachment: () => true } } });
  const created = service.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: buoy.id });
  assert.ok(created.ok, created.reason);
  const { attachment } = created;
  state.player.tether = { active: true, targetId: buoy.id, attachmentId: attachment.id };
  if (restore) owner.restoreTowCustody(buoy);
  else owner._onPhysicalTetherLatched({ sourceId: pilot.id, targetId: buoy.id });
  return { service, attachment };
}

test('dock credit requires original line custody, or the pilot’s own released buoy arriving in the yard', t => {
  const f = accept(t);
  const { owner, pilot, buoy, mission, station, state } = f;
  Object.assign(buoy.pos, { x: station.pos.x + 120, z: station.pos.z });
  assert.equal(owner._tryPhysicalDockComplete(mission, 0), false, 'free drift is not a sling');
  const release = { sourceId: pilot.id, targetId: buoy.id, targetGeneration: buoy.occupantGeneration, deliberate: true };
  owner._onPhysicalReleaseRated(release);
  assert.equal(mission.status, 'active', 'a receipt alone cannot move a never-handled buoy');
  const { service, attachment } = line(f);
  assert.equal(owner._missionWaypoint(mission).stationId, 'station_helios');
  assert.equal(service.cut(attachment.id, pilot.id, 'player_released').ok, true);
  assert.equal(owner._tryPhysicalDockComplete(mission, 0), false, 'a stale mirror is not custody');
  for (const bad of [{ sourceId: 927 }, { targetGeneration: 'stale' }]) {
    owner._onPhysicalReleaseRated({ ...release, ...bad });
    assert.equal(mission.status, 'active');
  }
  owner._onPhysicalThrow({ payloadId: buoy.id });
  assert.equal(mission.status, 'active');
  owner._onPhysicalReleaseRated({ ...release, deliberate: false });
  owner._onPhysicalReleaseRated(release);
  assert.equal(mission.status, 'active', 'a broken line spends its old grip');
  const second = line(f);
  assert.equal(second.service.cut(second.attachment.id, pilot.id, 'player_released').ok, true);
  buoy.pos.x = station.pos.x + PHYSICAL_BERTH_WU + 100;
  owner._onPhysicalReleaseRated(release);
  assert.equal(mission.status, 'active');
  assert.equal(starterBuoyRouteFocus(mission, state).targetEntityId, buoy.id);
  buoy.pos.x = station.pos.x + 200;
  assert.equal(owner._tryPhysicalDockComplete(mission, 0), true);
  assert.equal(mission.params.completionMethod, 'sling_in');
  assert.equal(owner._tryPhysicalDockComplete(mission, 0), false);
});

test('a pilot can also bring the original buoy in without throwing it', t => {
  const f = accept(t);
  Object.assign(f.buoy.pos, { x: f.station.pos.x + 140, z: f.station.pos.z });
  line(f);
  assert.equal(f.owner._tryPhysicalDockComplete(f.mission, 0), true);
  assert.equal(f.mission.params.completionMethod, 'tow_in');
});

test('a restored line can sling the claim buoy home without replaying its latch', t => {
  const f = accept(t);
  const { owner, pilot, buoy, station, mission } = f;
  const { service, attachment } = line(f, true);
  assert.equal(owner._missionWaypoint(mission).stationId, 'station_helios');
  Object.assign(buoy.pos, { x: station.pos.x + 160, z: station.pos.z });
  assert.equal(service.cut(attachment.id, pilot.id, 'player_released').ok, true);
  owner._onPhysicalReleaseRated({ sourceId: pilot.id, targetId: buoy.id,
    targetGeneration: buoy.occupantGeneration, deliberate: true });
  assert.equal(mission.params.completionMethod, 'sling_in');
});

test('stock F and forward thrust tow the marked buoy between the live tanker and Hulk Gate', async t => {
  const { sim, state, pilot, buoy, owner, mission } = accept(t, 'starter_hitch', 543, true);
  const tanker = state.entityList.find(e => e.alive && e.data?.oneOffId === 'oneoff_great_tanker');
  const gate = state.world.dressing.rows.find(e => e.data?.vxFreeDriveId === 'vx_ring_hulk_gate');
  assert.ok(tanker?.collides && gate?.collides);
  assert.equal(await sim.registry.get('physics').prepareBackend(state, {}), true);
  const send = event => sim.registry.get('input').ingestLaneDomEvent(event);
  const point = { ...buoy.pos, active: true, screenX: 640, screenY: 260 };
  send({ type: 'pointermove', clientX: 640, clientY: 260 });
  send({ type: 'cursorProjection', ...buoy.pos, tetherPointer: point });
  sim.step();
  assert.equal(state.world.adventureArenaSites.activeSiteId, 'lagrange_crucible');
  assert.match(owner._missionWaypoint(mission).reason, /Gravity/);
  function pressF() {
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    sim.step();
  }
  pressF();
  assert.equal(state.player.tether.targetId, buoy.id);
  assert.equal(owner._missionWaypoint(mission).stationId, 'station_helios');
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  let passed = false;
  for (let i = 0; i < 210; i++) {
    sim.step();
    if (buoy.pos.x >= tanker.pos.x) {
      assert.ok(buoy.pos.z > tanker.pos.z + tanker.radius && buoy.pos.z < gate.pos.z - gate.radius,
        `tow crossed at ${buoy.pos.z}`);
      passed = true;
      break;
    }
  }
  assert.ok(passed, `pilot x ${pilot.pos.x}, load x ${buoy.pos.x}`);
  send(flightKeyUpDescriptor({ code: 'KeyW' }));
  pressF();
  assert.equal(state.player.tether.active, false);
  assert.equal(mission.status, 'active', 'short of the yard');
  assert.equal(mission.params.claimBuoyReleased, buoy.data.worldRecordId);
  assert.equal(owner._missionWaypoint(mission).targetEntityId, buoy.id);
});
