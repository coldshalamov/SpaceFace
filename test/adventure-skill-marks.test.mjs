import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  starterJobForShip, nextStarterStep, starterJobStepsDone, starterEpisodeOfferReady,
} from '../src/data/starterJobs.js';
import { HITCH_CLAIM_STAGE } from '../src/data/claimableBodies.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { installAchievements, resetAchievementsForTests, readAdventureSkillMarks } from '../src/systems/achievements.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { pl38TugOfWar, PL38_TUNING } from '../src/systems/plants/pl38TugOfWar.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import { starterWorkSite } from '../src/missions/starterWorkday.js';

const SEED = 4242;

function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}

function boot() {
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  const sim = createSimulation({ seed: SEED, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  const info = helios();
  state.world.currentSectorId = info.sectorId;
  const payouts = [];
  const ropeDelivered = [];
  sim.bus.on('economy:grantCredits', (payload) => {
    if (payload && String(payload.reason || '').startsWith('mission:')) payouts.push(payload.amount);
  });
  sim.bus.on('objective:rope_delivered', (payload) => ropeDelivered.push(payload));
  return { sim, state, player, info, payouts, ropeDelivered, missionsSys: sim.registry.get('missions') };
}

function starterOffer(offers, step) {
  return offers.find((offer) => offer && offer.params
    && offer.params.starterJobId === 'starter_hitch'
    && offer.params.starterStep === step) || null;
}

function stillActive(h, mission) {
  return h.state.missions.active.some((row) => row.id === mission.id);
}

function acceptRopeStep(h) {
  h.state.missions.starterJobStep = { starter_hitch: 1 };
  const offer = starterOffer(h.missionsSys.ensureBoard(h.info.id).slots, 2);
  assert.ok(offer, 'the rope step is on the board');
  assert.equal(h.missionsSys.acceptMission(offer.id), true);
  const rope = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
  assert.ok(rope, 'the rope mission is active');
  const core = h.state.entities.get(rope.targetEntityIds[0]);
  assert.ok(core, 'the claim boulder spawned');
  const hopper = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
  return { rope, core, hopper };
}


function storage() {
  const m = new Map();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
}

test('live hopper delivery stamps both feats, persists ledger lines, and a collision denies clean tow', () => {
  for (const collision of [false, true]) {
    resetAchievementsForTests();
    const h = boot();
    h.state.run = { kind: 'adventure', phase: 'inactive' };
    const ledger = installAchievements({ bus: h.sim.bus, state: h.state, storage: storage(), shell: null, voice: false });
    const ctx = { state: h.state, bus: h.sim.bus, helpers: {} };
    swarmJuice.init(ctx); swarmJuiceHud.init(ctx);
    const stamps = [];
    h.sim.bus.on('swarm:masteryStamp', p => stamps.push(p.id));
    try {
      const { core, hopper } = acceptRopeStep(h);
      h.sim.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: core.id });
      if (collision) h.sim.bus.emit('physics:impact', { aId: core.id, bId: 987 });
      core.pos.x = hopper.x; core.pos.z = hopper.z; core.vel.x = 25; core.vel.z = 0;
      h.sim.bus.emit('tether:reel', { actorId: h.state.playerId, targetId: core.id });
      assert.equal(h.ropeDelivered[0].speed, 25);
      assert.equal(h.ropeDelivered[0].cleanTow, !collision);
      assert.equal(ledger.isMasteryFeatEarned('clean_tow'), !collision);
      assert.equal(ledger.isMasteryFeatEarned('hopper_swing'), true);
      assert.equal(stamps.includes('clean_tow'), !collision);
      assert.ok(stamps.includes('hopper_swing'));
      assert.equal(readAdventureSkillMarks().find(r => r.id === 'feat_hopper_swing').unlocked, true);
      if (!collision) assert.ok(swarmJuiceHud._stampQueue.some(s => s.id === 'hopper_swing'));
    } finally { ledger.dispose(); swarmJuice.destroy(); swarmJuiceHud.destroy(); h.sim.dispose(); }
  }
});

test('a fresh player latch resets contact from the previous tow', () => {
  resetAchievementsForTests();
  const h = boot();
  const ledger = installAchievements({ bus: h.sim.bus, state: h.state, storage: storage(), shell: null, voice: false });
  try {
    const { core, hopper } = acceptRopeStep(h);
    h.sim.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: core.id });
    h.sim.bus.emit('physics:impact', { aId: core.id, bId: 987 });
    h.sim.bus.emit('tether:detached', { ownerId: h.state.playerId, targetId: core.id });
    h.sim.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: core.id });
    core.pos.x = hopper.x; core.pos.z = hopper.z;
    h.sim.bus.emit('tether:reel', { actorId: h.state.playerId, targetId: core.id });
    assert.equal(h.ropeDelivered[0].cleanTow, true);
    assert.equal(ledger.isMasteryFeatEarned('clean_tow'), true);
  } finally { ledger.dispose(); h.sim.dispose(); }
});

test('mastery stamps cross into the simulation presenter', () => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('feat:earned'));
});

test('the contested crate payout earns and stamps tug won once', () => {
  resetAchievementsForTests();
  const h = boot();
  const ledger = installAchievements({ bus: h.sim.bus, state: h.state, storage: storage(), shell: null, voice: false });
  const ctx = { state: h.state, bus: h.sim.bus, helpers: { spawnEntity: spec => h.sim.spawn(spec) } };
  swarmJuice.init(ctx); pl38TugOfWar.init(ctx);
  const stamps = []; h.sim.bus.on('swarm:masteryStamp', p => stamps.push(p.id));
  try {
    h.state.world.currentSectorId = 'sector_io_reach';
    h.player.pos.x = PL38_TUNING.anchor.x; h.player.pos.z = PL38_TUNING.anchor.z;
    pl38TugOfWar.update(0, h.state);
    const crate = h.state.entities.get(pl38TugOfWar._crateId);
    h.state.combat.attachments = { byId: { line: { targetId: crate.id, ownerId: h.state.playerId } } };
    pl38TugOfWar.update(0, h.state);
    crate.pos.x += PL38_TUNING.custodyDistanceWu + 1;
    pl38TugOfWar.update(0, h.state); pl38TugOfWar.update(0, h.state);
    assert.equal(ledger.isMasteryFeatEarned('tug_won'), true);
    assert.deepEqual(stamps.filter(id => id === 'tug_won'), ['tug_won']);
    assert.equal(readAdventureSkillMarks().find(r => r.id === 'feat_tug_won').unlocked, true);
  } finally { ledger.dispose(); swarmJuice.destroy(); pl38TugOfWar.destroy(); h.sim.dispose(); }
});
