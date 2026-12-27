import assert from 'node:assert/strict';
import {
  easeSectorTransition,
  interpolateSectorPost,
  SECTOR_VISUAL_TRANSITION_SECONDS,
  snapshotSectorPost,
} from '../src/render/sectorVisualTransition.js';

assert.equal(SECTOR_VISUAL_TRANSITION_SECONDS, 1.5);
assert.equal(easeSectorTransition(0), 0);
assert.equal(easeSectorTransition(1), 1);
assert.ok(easeSectorTransition(0.5) > 0.45 && easeSectorTransition(0.5) < 0.55);

const start = snapshotSectorPost({ exposure: 0.96, bloomStrengthScale: 1.0, bloomThresholdBias: 0 });
const target = snapshotSectorPost({ exposure: 0.84, bloomStrengthScale: 1.25, bloomThresholdBias: -0.08 });
const frame = {};
interpolateSectorPost(start, target, 0.5, frame);
assert.ok(frame.exposure < start.exposure && frame.exposure > target.exposure);
assert.ok(frame.bloomStrengthScale > start.bloomStrengthScale);
assert.ok(frame.bloomThresholdBias < start.bloomThresholdBias);

const end = interpolateSectorPost(start, target, 1, {});
assert.deepEqual(end, target, 'the presentation seam must land exactly on the authored target');

console.log('sector visual transition: OK');

import test from 'node:test';
import { Group } from 'three';
import { createInfrastructureMotionTracker, stationLoadingWork } from '../src/render/infrastructureMotion.js';
import { stationSideEventDirector, pathPoints } from '../src/systems/stationSideEventDirector.js';
import { SIDE_EVENTS } from '../src/data/stationSideEvents.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { installDeepFieldPresentation } from '../src/render/deepFieldPresentation.js';
import { resolveBackgroundStructure, resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { updateTravelSky } from '../src/render/sectorVisualTransition.js';
import { resolveWorldCueReceipt } from '../src/render/vfx/worldCueRecipes.js';

import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';

test('worker jump reaches the flight sky, holds the departure axis and releases on arrival', () => {
  const from = 'sector_helios_prime', to = 'sector_ceres_belt';
  const source = { jump: { state: 'IDLE', via: null, targetSectorId: null, chargeNeeded: 0, chargeT: 0 } };
  const differ = createDomainDiffer(), domains = new Map();
  let serial = 0;
  const send = change => {
    Object.assign(source.jump, change);
    const updates = differ.diff(source, ++serial).updates.filter(update => update.segs[0] === 'jump');
    for (const update of updates) applyDomainPathUpdate(domains, update);
    return updates.length;
  };
  assert.equal(send({}), 1);
  const state = { jump: domains.get('jump'), world: { currentSectorId: from } };
  const sky = { state, _sectorId: from };
  assert.equal(send({}), 0, 'idle flights send no repeated jump packets');
  assert.equal(send({ state: 'CHARGING', via: 'gate', targetSectorId: to, chargeT: 1, chargeNeeded: 2 }), 1);
  assert.equal(updateTravelSky(sky, 1/60).amount, 0.225);
  assert.equal(send({ state: 'JUMPING', blend: 0.5, _departedSectorId: from }), 1);
  state.world.currentSectorId = to;
  assert.ok(updateTravelSky(sky, 1/60).amount > 0.6);
  assert.equal(send({ state: 'IDLE', targetSectorId: null, via: null, blend: 0 }), 1);
  sky._sectorId = to;
  assert.equal(updateTravelSky(sky, 1/60).amount, 0);
  assert.equal(state.jump.state, 'IDLE');
  send({ state: 'CHARGING', _unfiled: true, targetSectorId: to });
  assert.equal(state.jump.targetSectorId, null);
  assert.equal(source.jump.targetSectorId, to);
  assert.equal(updateTravelSky(sky, 1/60).amount, 0);
});

test('gate spool releases on abort and neither crossing inherits departure streaks', () => {
  const state = createGameState(9871);
  state.mode = 'flight';
  state.player.credits = 10000;
  state.player.ownedShips = [{ defId: 'ship_drifter', fittings: [] }];
  state.player.activeShipIndex = 0;
  const bus = createBus(), helpers = {}, fleet = { ...ships }, route = { ...world };
  const ctx = { state, bus, helpers, registry: { get: name => name === 'ships' ? fleet : null } };
  ({ ...core }).init(ctx);
  fleet.init(ctx);
  route.init(ctx);
  state.playerId = helpers.spawnEntity(makeShipEntitySpec('ship_drifter', {
    isPlayer: true, fittings: [], player: state.player,
  })).id;
  route._resolveShipModules();
  const home = 'sector_helios_prime', belt = 'sector_ceres_belt';
  state.world.currentSectorId = home;
  installDeepFieldPresentation(SpaceBackground);
  const sky = Object.assign(Object.create(SpaceBackground.prototype), {
    state, _sectorId: home, group: new Group(), skySeed: 9871, starCount: 300,
    H: 180, starCell: 1800, starPxToWorld: 1,
    backgroundStructure: resolveBackgroundStructure(resolveSectorVisualProfile(SECTOR_BY_ID.get(home))),
  });
  sky._createStars();
  const u = sky.stars.mat.uniforms;
  const field = sky.stars.pts.geometry;
  assert.ok(field.attributes.aBase.array.some(base => base < 0.31));
  assert.ok(u.uDustFlow);
  assert.equal(sky.group.children.length, 1, 'empty space borrows the star draw without spawning traffic');
  bus.on('sector:enter', ({ sectorId }) => { sky._sectorId = sectorId; });
  const site = SECTOR_BY_ID.get(home);
  const station = makeCatalogStationSpawnSpec(site.stations[0], site, { x: 0, z: 0 }, { x: 100, z: 0 });
  station.id = site.stations[0].id;
  const tracker = createInfrastructureMotionTracker(), root = new Group();
  tracker.bindEvents(bus);
  tracker.updateStationMotion(station, root, 0, 0);
  const call = { ...SIDE_EVENTS.hauler_dock, kind: 'hauler_dock', bearing: 0.4 };
  stationSideEventDirector._emitSeam.call({ bus }, call, station, pathPoints(station, call), []);
  tracker.updateStationMotion(station, root, 12, 1 / 60);
  assert.ok(stationLoadingWork(root));
  const draw = () => updateTravelSky(sky, 0.05);
  assert.equal(draw().amount, 0);
  function prepare(targetSectorId) {
    bus.emit('world:requestJump', { via: 'gate', targetSectorId });
    assert.equal(state.jump.state, 'CHARGING');
    route._tickCharging(state.jump.chargeNeeded / 2, state);
    assert.ok(draw().amount > 0);
  }
  prepare(belt);
  state.settings.video.motionReduce = true;
  assert.ok(draw().edge > 0);
  assert.equal(u.uSmearStretch.value, 1);
  state.settings.video.motionReduce = false;
  bus.emit('world:abortJumpCharge', {});
  assert.ok(draw().amount > 0);
  assert.equal(draw().amount, 0);
  assert.ok(stationLoadingWork(root), 'cancellation keeps the current shift');
  for (const target of [belt, home]) {
    prepare(target);
    route._tickCharging(state.jump.chargeNeeded, state);
    assert.equal(state.jump.state, 'JUMPING');
    draw();
    const cue = resolveWorldCueReceipt({ id: 'travel.jump.committed', sourceId: state.playerId }, state);
    assert.deepEqual(u.uFlowWorld.value.toArray(), [cue.direction.x, cue.direction.z]);
    assert.equal(Math.sign(cue.direction.x), target === belt ? -1 : 1);
    for (let i = 0; i < 256 && state.jump.state === 'JUMPING'; i++) route._tickJumping(1.2, state);
    assert.equal(sky._sectorId, target);
    if (target === home) tracker.updateStationMotion(station, root, 13, 1 / 60);
    assert.equal(stationLoadingWork(root), undefined, 'a retained root never relights the old cargo call');
    assert.equal(draw().amount, 0);
    assert.equal(u.uSmearStretch.value, 1);
    route.update(state.jump.cooldownT, state);
    draw();
  }
  tracker.unbindEvents();
  sky.stars.pts.geometry.dispose();
  sky.stars.mat.dispose();
});
