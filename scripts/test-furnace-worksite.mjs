// Run the Ceres detail through the shipping mission, intake and dressing owners.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { applySectorAnchors } from '../src/data/sectorAnchors.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { forEachDressingRow } from '../src/world/dressingTable.js';
import { solidDressingPlanFor } from '../src/world/solidDressing.js';
import { entityVisualCullRadius } from '../src/render/visualCullRadius.js';
import { handlePayloadSectorTransition } from '../src/combat/industrialBeam.js';
import { missions } from '../src/systems/missions.js';
import { world } from '../src/systems/world.js';
import { buildMissionBoardContract } from '../src/story/campaign47a/embodiedMissions.js';
import { createCampaign47aState } from '../src/story/campaign47a/campaignSchema.js';
import * as work from '../src/missions/furnaceWorksite.js';
import * as runtime from '../src/missions/furnaceWorksiteRuntime.js';
import * as intake from '../src/systems/furnaceIntake.js';

const CERES = 'sector_ceres_belt';

function clearMites(state) {
  const deadFauna = Object.fromEntries([...work.FURNACE_MITE_KEYS].map(k => [k, true]));
  state.world.alienEcology = { sites: { closed_refinery: { deadFauna } } };
}

function harness(partial = 0, saved = null) {
  const state = createGameState(23);
  state.story = { beatIndex: 1, branch: null, flags: {}, campaign47a: createCampaign47aState() };
  state.story.campaign47a.stepProgress['1'] = { completed: ['alloy_run', 'scale_4'], updatedAtS: 0 };
  state.world.currentSectorId = CERES;
  state.missions = { active: [], nextId: 1, boards: {}, completedLog: [], receipts: [] };
  const bus = createBus();
  const events = [];
  for (const kind of ['entity:killed', 'furnace:fed', 'mission:completed', 'economy:grantCredits']) {
    bus.on(kind, p => events.push([kind, p]));
  }
  const helpers = {
    spawnEntity(spec) {
      const e = { ...spec, id: state.nextEntityId++, alive: true };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const e = state.entities.get(id);
      if (e) e.alive = false;
      return state.entities.delete(id);
    },
  };
  const owner = Object.create(missions);
  owner.init({ state, bus, helpers, registry: { get: () => null } });
  const m = saved || owner._instanceFromOffer(buildMissionBoardContract(1, {
    seed: 23, epoch: 0, state: { story: state.story },
  }));
  assert.equal(m.storyTag, 'campaign47a:b1:infested');
  if (!saved) {
    assert.equal(m.params.furnaceWorksiteVersion, 1);
    assert.equal(m.objectiveTarget, 4);
  }
  if (partial) m.params.furnaceFeeds = partial;
  state.missions.active.push(m);
  runtime.syncFurnaceWorksite(owner, m);
  const sys = intake.createFurnaceIntake();
  sys.init({ state, bus, helpers });
  return { m, state, bus, helpers, sys, events, owner,
    tick() { runtime.syncFurnaceWorksite(owner, m); sys.update(); },
    pods: () => state.entityList.filter(e => e.alive && e.data?.furnaceMissionId),
    completed: () => events.filter(([kind]) => kind === 'mission:completed').length,
  };
}

test('canonical Ceres ring global exactly once, full visible radius, empty collider', () => {
  const s = intake.furnaceIntakeSpec();
  assert.equal(s.pos.x, -10808);
  assert.equal(s.pos.z, 9832);
  assert.equal(s.data.ringRadius, 90);
  assert.equal(s.data.visualRadius, 90);
  assert.equal(s.collides, false);
  assert.equal(s.physicsBody, false);
});

test('three real massline payloads outside open intake', () => {
  const h = harness();
  assert.equal(h.pods().length, 3);
  for (const e of h.pods()) {
    assert.ok(Math.hypot(e.pos.x + 10808, e.pos.z - 9832) > 250);
    assert.equal(e.data.tetherable, true);
    assert.equal(e.physicsBody.dynamic, true);
  }
  h.tick();
  assert.equal(h.events.filter(([k]) => k === 'furnace:fed').length, 0);
});

test('ambient ore still burns, raw local and living hull do not', () => {
  const h = harness();
  h.helpers.spawnEntity({
    type: 'asteroid',
    pos: {
      x: -10808,
      z: 9832
    }
  });
  h.helpers.spawnEntity({
    type: 'asteroid',
    pos: {
      x: 1480,
      z: 1640
    }
  });
  h.helpers.spawnEntity({
    type: 'ship',
    pos: {
      x: -10808,
      z: 9832
    }
  });
  h.tick();
  const receipts = h.events.filter(([k]) => k === 'furnace:fed');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0][1].missionId, null);
  assert.equal(work.furnaceAccounting(h.m).received, 0);
});

test('receipt requires exact owned taken body, rejects ambient/wrong mission/wrong slot/replay', () => {
  const h = harness(),
    e = h.pods()[0];
  e._furnaceTaken = true;
  const r = {
    entityId: e.id,
    sectorId: CERES,
    missionId: h.m.id,
    lotSlot: 0
  };
  assert.ok(work.furnaceReceiptMatches(h.m, r, e));
  for (const bad of [{
    ...r,
    missionId: 'other'
  }, {
    ...r,
    lotSlot: 2
  }, {
    ...r,
    sectorId: 'sector_helios_prime'
  }]) assert.equal(work.furnaceReceiptMatches(h.m, bad, e), false);
  h.m.params.furnaceLots[0].received = true;
  assert.equal(work.furnaceReceiptMatches(h.m, r, e), false);
});

test('inclusive lip crossing emits owned receipt once, removes payload', () => {
  const h = harness(),
    e = h.pods()[0];
  e.pos = {
    x: -10718,
    z: 9832
  };
  h.tick();
  h.tick();
  const r = h.events.filter(([k]) => k === 'furnace:fed');
  assert.equal(r.length, 1);
  assert.equal(r[0][1].lotSlot, 0);
  assert.equal(e.alive, false);
});

test('accepted partial completion omits already delivered lots', () => {
  const h = harness(2);
  assert.equal(h.pods().length, 1);
  assert.equal(h.pods()[0].data.furnaceLotSlot, 2);
  assert.equal(h.m.params.furnaceFeeds, 2);
});

test('live adoption retains moved pose, no resets or copies on save/reentry', () => {
  const h = harness(),
    e = h.pods()[0];
  e.pos.x -= 150;
  e.vel = {
    x: 17,
    z: 2
  };
  h.tick();
  const x = e.pos.x;
  h.bus.emit('save:loaded');
  h.bus.emit('sector:enter', {});
  assert.equal(h.pods().length, 3);
  assert.equal(e.pos.x, x);
  assert.equal(h.m.params.furnaceLots[0].vel.x, 17);
});

test('lost and received lots are not recreated', () => {
  const h = harness();
  h.m.params.furnaceLots[0].received = true;
  h.m.params.furnaceLots[1].lost = true;
  runtime.syncFurnaceWorksite(h.owner, h.m);
  runtime.syncFurnaceWorksite(h.owner, h.m);
  assert.equal(h.pods().length, 1);
});

test('production receipt method pays only after both legs and only once', () => {
  const h = harness();
  clearMites(h.state);
  h.m.objectiveProgress = 4;
  for (const e of h.pods()) e.pos = {
    x: -10808,
    z: 9832
  };
  h.tick();
  h.tick();
  assert.equal(h.m.status, 'completed');
  assert.equal(h.completed(), 1);
  assert.equal(h.m.params.furnaceFeeds, 3);
});

test('JSON mission ledger restores exact moved lot without replaying receipts', () => {
  const h = harness(1),
    e = h.pods()[0];
  e.pos.x -= 123;
  e.vel = {
    x: 13,
    z: -2
  };
  h.tick();
  const saved = JSON.parse(JSON.stringify(h.m));
  const restored = harness(0, saved);
  assert.equal(restored.pods().length, 2);
  assert.equal(restored.pods()[0].pos.x, e.pos.x);
  assert.equal(restored.pods()[0].vel.x, 13);
  assert.equal(restored.m.params.furnaceFeeds, 1);
});

test('production kill path loses owned pod; unrelated removal never fails detail', () => {
  const h = harness(),
    e = h.pods()[0];
  h.bus.emit('entity:destroyed', {
    id: e.id,
    entity: e
  });
  assert.equal(h.m.status, 'active');
  e.alive = false;
  h.bus.emit('entity:killed', {
    id: e.id,
    entity: e,
    killerId: 'npc'
  });
  assert.equal(h.m.status, 'active');
  assert.equal(h.m.params.furnaceLots[0].lost, true);
  h.tick();
  assert.equal(h.pods().length, 2);
});

test('versioned detail binds actual ecology, counts cleared state without kill receipts; legacy stays seven', () => {
  const h = harness();
  delete h.m.params.furnaceWorksiteVersion;
  h.m.objectiveTarget = 7;
  assert.equal(runtime.syncFurnaceWorksite(h.owner, h.m), false);
  assert.equal(h.m.objectiveTarget, 7);
  h.m.params.furnaceWorksiteVersion = 1;
  h.m.objectiveTarget = 4;
  h.state.world.alienEcology = {
    sites: {
      closed_refinery: {
        deadFauna: {
          'closed_refinery:suture_mite:0': true
        }
      }
    }
  };
  const mite = h.helpers.spawnEntity({
    type: 'fauna',
    pos: {
      x: -10688,
      z: 9992
    },
    data: {
      ecology: {
        speciesId: 'suture_mite',
        faunaKey: 'closed_refinery:suture_mite:1'
      }
    }
  });
  runtime.syncFurnaceWorksite(h.owner, h.m);
  assert.equal(h.m.objectiveProgress, 1);
  assert.deepEqual([...h.m.targetEntityIds], [mite.id]);
  assert.equal(mite.data.missionTag, undefined);
  assert.equal(h.events.filter(([k]) => k === 'entity:killed').length, 0);
  assert.equal(work.furnaceAccounting(h.m).received, 0);
});

test('normal world one-off spawner owns persistent static hauler; mission never duplicates it', () => {
  const h = harness();
  const sector = applySectorAnchors(SECTOR_BY_ID.get(CERES));
  const owner = Object.assign(Object.create(world), {
    state: h.state,
    helpers: h.helpers,
    bus: h.bus
  });
  const active = {
    dressing: [],
    pois: []
  };
  owner._spawnWorldOneOffs(sector, active);
  const hulks = () => {
    const rows = [];
    forEachDressingRow(h.state, row => {
      if (row.data?.placeId === 'place_dead_hulk' && row.pos.x === 1880 - 12288 && row.pos.z === 1810 + 8192) rows.push(row);
    });
    return rows;
  };
  assert.equal(hulks().length, 1);
  const [hull] = hulks();
  const hulkTruth = modelTruthRow('place_dead_hulk');
  assert.equal(hull.pos.x, 1880 - 12288);
  assert.equal(hull.pos.z, 1810 + 8192);
  assert.equal(hull.collides, true);
  assert.equal(hull.physicsBody.dynamic, false);
  assert.equal(hull.data.collisionProxy, 'skin:place_dead_hulk');
  const plan = solidDressingPlanFor('place_dead_hulk', {
    radius: 42
  });
  assert.equal(plan.drawScale, 1);
  assert.equal(plan.silhouetteWu, 27.783053);
  assert.ok(hulkTruth.proposedSkin.adopted);
  assert.equal(hulkTruth.proposedSkin.primitives.length, 24);
  runtime.syncFurnaceWorksite(h.owner, h.m);
  assert.deepEqual(hulks(), [hull]);
  for (const e of h.pods()) assert.ok(Math.hypot(e.pos.x - hull.pos.x, e.pos.z - hull.pos.z) > 100);
  assert.ok(Math.hypot(hull.pos.x + 10808, hull.pos.z - 9832) > 42 + 90);
  // Conservative station-to-gate traffic corridors (300 WU half-width) stay clear.
  const segmentDistance = (p, a, b) => {
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
  };
  for (const a of [{
    x: -1100,
    z: 620
  }, {
    x: 780,
    z: -940
  }]) for (const b of [{
    x: 1870,
    z: -1230
  }, {
    x: 2040,
    z: -10
  }, {
    x: -1470,
    z: 1630
  }]) assert.ok(segmentDistance({
    x: 1880,
    z: 1810
  }, a, b) > 342);
  // Canonical field footprint and Second Measure dressing exclusion stay clear.
  for (const [x, z, r] of [[420, -720, 480], [-680, 240, 420], [920, 860, 380], [-500, 1600, 740]]) assert.ok(Math.hypot(1880 - x, 1810 - z) > r + 42);
});

test('mission release retains pose and live custody, borrowed fauna is untouched', () => {
  const h = harness(),
    e = h.pods()[0];
  e.pos.x -= 234;
  e.vel = {
    x: 12,
    z: 8
  };
  runtime.retireFurnaceWorksite(h.owner, h.m);
  assert.equal(h.pods().length, 3);
  runtime.syncFurnaceWorksite(h.owner, h.m);
  assert.equal(h.pods().length, 3);
  assert.equal(h.pods()[0].pos.x, e.pos.x);
  assert.equal(h.pods()[0].vel.z, 8);
});

test('the save captures the current physics pose', () => {
  const h = harness(),
    e = h.pods()[0];
  e.pos.x -= 177;
  e.vel = {
    x: 31,
    z: 4
  };
  const row = h.owner.serialize().active[0];
  assert.equal(row.params.furnaceLots[0].pos.x, e.pos.x);
  assert.equal(row.params.furnaceLots[0].vel.x, 31);
  assert.equal(row.targetEntityIds.length, 0);
});

test('actual hard and continuous exit hooks preserve held/custody pods and release borrowed fauna references', () => {
  for (const continuous of [false, true]) {
    const h = harness(),
      e = h.pods()[0];
    h.m.needsTargets = true;
    e.flags.tethered = true;
    e.pos.z += 41;
    h.m.targetEntityIds = [e.id];
    h.owner._onSectorExit({
      sectorId: CERES,
      continuous
    });
    assert.equal(h.pods().length, 3);
    assert.equal(e.alive, true);
    assert.equal(h.m.targetEntityIds.length, 0);
    assert.equal(h.m.params.furnaceLots[0].pos.z, e.pos.z);
  }
});

test('actual terminal cleanup releases borrowed fauna without deleting living material', () => {
  const h = harness();
  h.m.status = 'failed';
  h.m.targetEntityIds = [991];
  h.owner._cleanupTargets(h.m);
  assert.equal(h.m.targetEntityIds.length, 0);
  assert.equal(h.pods().length, 3);
});

test('sector transition removes generic scrap, then the ledger retires a duplicate pinned lot', () => {
  const h = harness();
  const original = h.pods().map(e => e.id);
  const forged = h.helpers.spawnEntity(work.furnaceLotSpec(h.m, h.m.params.furnaceLots[0]));
  const ordinary = h.helpers.spawnEntity({
    type: 'payload',
    data: {},
    pos: {
      x: 0,
      z: 0
    }
  });
  assert.equal(work.isFurnaceOwnedLot(forged, h.state), false);
  handlePayloadSectorTransition(h.state, h.helpers);
  assert.equal(ordinary.alive, false);
  h.owner.spawnTargetsForSector(CERES);
  assert.equal(forged.alive, false);
  assert.deepEqual(h.pods().map(e => e.id), original);
});

test('real sector spawn generator restores pods after all four fauna are cleared', () => {
  const h = harness();
  h.m.objectiveProgress = 4;
  h.m.objectiveTarget = 4;
  h.m.needsTargets = true;
  h.m.targetEntityIds = [];
  clearMites(h.state);
  for (const e of h.pods()) h.helpers.removeEntity(e.id);
  h.owner.spawnTargetsForSector(CERES);
  assert.equal(h.pods().length, 3);
  assert.equal(work.furnaceAccounting(h.m).received, 0);
});

test('cleanup, save and repeated sector entry keep one set of remaining lots', () => {
  const h = harness();
  h.m.status = 'failed';
  h.pods()[0].pos.x -= 555;
  h.owner._cleanupTargets(h.m);
  h.state.missions.active = [];
  h.pods()[0].pos.x -= 111;
  const saved = JSON.parse(JSON.stringify(h.owner.serialize()));
  assert.equal(saved.furnaceWorksiteAftermath.lots.length, 3);
  assert.equal(saved.furnaceWorksiteAftermath.lots[0].pos.x, h.pods()[0].pos.x);
  const fresh = harness();
  for (const e of fresh.pods()) fresh.helpers.removeEntity(e.id);
  fresh.state.missions.active = [];
  fresh.owner.deserialize(saved);
  fresh.owner.spawnTargetsForSector(CERES);
  assert.equal(fresh.pods().length, 3);
  assert.equal(fresh.pods()[0].pos.x, h.pods()[0].pos.x);
  fresh.owner.spawnTargetsForSector(CERES);
  assert.equal(fresh.pods().length, 3);
});

test('retry adopts surviving aftermath identity and does not replace received or lost slots', () => {
  const h = harness();
  h.m.params.furnaceLots[0].received = true;
  h.m.params.furnaceLots[1].lost = true;
  for (const e of h.pods().slice(0, 2)) h.helpers.removeEntity(e.id);
  const body = h.pods()[0];
  h.m.status = 'failed';
  runtime.retireFurnaceWorksite(h.owner, h.m);
  const retry = {
    ...h.m,
    id: 'detail-2',
    status: 'active',
    params: {
      furnaceWorksiteVersion: 1,
      furnaceFeedsNeeded: 3
    },
    objectiveProgress: 0,
    objectiveTarget: 4
  };
  h.state.missions.active = [retry];
  runtime.syncFurnaceWorksite(h.owner, retry);
  assert.equal(h.pods().length, 1);
  assert.equal(h.pods()[0], body);
  assert.equal(body.data.furnaceMissionId, 'detail-2');
  assert.equal(retry.params.furnaceFeeds, 1);
  assert.equal(retry.params.furnaceLosses, 1);
  assert.equal(retry.params.furnaceLots[1].lost, true);
  assert.equal(h.state.missions.furnaceWorksiteAftermath, undefined);
});

test('settled material uses real furnace and kill receipts without awards or resurrection', () => {
  const h = harness();
  h.m.status = 'failed';
  runtime.retireFurnaceWorksite(h.owner, h.m);
  h.state.missions.active = [];
  const [fed, dead, live] = h.pods();
  fed.pos = {
    x: -10808,
    z: 9832
  };
  h.sys.update();
  assert.equal(h.state.missions.furnaceWorksiteAftermath.lots[0].received, true);
  dead.alive = false;
  h.bus.emit('entity:killed', {
    id: dead.id,
    entity: dead
  });
  assert.equal(h.state.missions.furnaceWorksiteAftermath.lots[1].lost, true);
  runtime.materializeFurnaceAftermath(h.owner, CERES);
  assert.equal(h.pods().length, 1);
  assert.equal(h.pods()[0], live);
  assert.equal(h.completed(), 0);
});

test('aftermath restore rejects malformed slot count, identity, status and position', () => {
  const h = harness();
  const good = {
    version: 1,
    missionId: h.m.id,
    lots: h.m.params.furnaceLots
  };
  assert.ok(runtime.normalizeFurnaceAftermath(good));
  for (const bad of [{
    ...good,
    version: 2
  }, {
    ...good,
    missionId: ''
  }, {
    ...good,
    lots: good.lots.slice(1)
  }, {
    ...good,
    lots: good.lots.map((r, i) => i ? r : {
      ...r,
      pos: {
        x: NaN,
        z: 0
      }
    })
  }, {
    ...good,
    lots: good.lots.map((r, i) => i ? r : {
      ...r,
      received: true,
      lost: true
    })
  }]) assert.equal(runtime.normalizeFurnaceAftermath(bad), null);
});

test('0/1/2/3 real receipts plus complementary verified losses settle once, proportionally, only after clearance', () => {
  for (let received = 0; received <= 3; received++) {
    const h = harness();
    h.m.objectiveTarget = 4;
    h.m.reward_cr = 480;
    const bodies = h.pods();
    for (let i = 0; i < received; i++) {
      bodies[i].pos = {
        x: -10808,
        z: 9832
      };
      h.sys.update();
    }
    for (let i = received; i < 3; i++) {
      bodies[i].alive = false;
      h.bus.emit('entity:killed', {
        id: bodies[i].id,
        entity: bodies[i]
      });
    }
    assert.equal(h.m.status, 'active');
    assert.equal(h.completed(), 0);
    assert.equal(work.furnaceAccounting(h.m).received, received);
    assert.equal(h.m.params.furnaceLosses || 0, 3 - received);
    clearMites(h.state);
    h.tick();
    h.tick();
    assert.equal(h.m.status, 'completed');
    assert.equal(h.m.reward_cr, 160 * received);
    assert.equal(h.completed(), 1);
    assert.equal(h.m.params.furnaceFeeds, received);
    assert.deepEqual(h.events.filter(([k, p]) => k === 'economy:grantCredits' && p.reason === 'mission:' + h.m.id).map(([, p]) => p.amount), received ? [160 * received] : []);
    if (received < 3) assert.match(h.m.title, /lost/);
    if (received === 0) assert.equal(h.m.params.furnaceOutcome, 'clearance_only_cargo_lost');
    for (const e of bodies) h.bus.emit('entity:killed', {
      id: e.id,
      entity: e
    });
    assert.equal(h.completed(), 1);
  }
});

test('clearance alone and unverified disposal loss do not settle v1 or fabricate receipts', () => {
  const h = harness();
  h.m.objectiveTarget = 4;
  clearMites(h.state);
  h.tick();
  assert.equal(h.m.objectiveProgress, 4);
  assert.equal(h.m.status, 'active');
  h.bus.emit('entity:killed', {
    id: 999,
    entity: {
      data: {
        furnaceMissionId: h.m.id,
        furnaceLotSlot: 0
      }
    }
  });
  assert.equal(h.m.params.furnaceLosses, undefined);
  h.pods()[0].pos = {
    x: -10808,
    z: 9832
  };
  h.tick();
  assert.equal(h.m.params.furnaceFeeds, 1);
  assert.equal(h.m.status, 'active');
});

test('legacy contract retains ambient feed and quota without spawning finite lots', () => {
  const saved = {
    id: 'legacy',
    status: 'active',
    storyTag: 'campaign47a:b1:infested',
    destSectorId: CERES,
    params: {
      furnaceFeedsNeeded: 3,
      furnaceFeeds: 1
    },
    objectiveProgress: 3,
    objectiveTarget: 7
  };
  const h = harness(0, saved);
  assert.equal(h.pods().length, 0);
  h.helpers.spawnEntity({
    type: 'asteroid',
    pos: {
      x: -10808,
      z: 9832
    }
  });
  h.tick();
  assert.equal(h.m.params.furnaceFeeds, 2);
  assert.equal(h.m.objectiveTarget, 7);
  assert.equal(h.m.objectiveProgress, 3);
});

test('full active deserialize drops IDs and restores moved material outside Ceres', () => {
  const h = harness();
  h.pods()[0].pos = {
    x: 13000,
    z: 9000
  };
  const saved = JSON.parse(JSON.stringify(h.owner.serialize()));
  const fresh = harness();
  for (const e of fresh.pods()) fresh.helpers.removeEntity(e.id);
  fresh.state.world.currentSectorId = 'sector_tethys_junction';
  fresh.owner.deserialize(saved);
  const m = fresh.state.missions.active[0];
  assert.equal(m.params.furnaceLots[0].entityId, undefined);
  fresh.owner.spawnTargetsForSector('sector_tethys_junction');
  assert.equal(fresh.pods().length, 1);
  assert.equal(fresh.pods()[0].data.furnaceOriginSectorId, CERES);
  assert.equal(fresh.pods()[0].homeSectorId, 'sector_tethys_junction');
  assert.equal(fresh.pods()[0].pos.x, 13000);
  assert.equal(fresh.pods()[0].pos.z, 9000);
});

test('forged corpse and lost-slot receipt fail closed; zero hull cannot revive as pending', () => {
  const h = harness(),
    e = h.pods()[0];
  h.bus.emit('entity:killed', {
    id: e.id,
    entity: {
      ...e,
      alive: false
    }
  });
  assert.equal(h.m.params.furnaceLots[0].lost, undefined);
  h.bus.emit('entity:killed', {
    id: e.id,
    entity: e
  });
  assert.equal(h.m.params.furnaceLots[0].lost, undefined);
  h.m.params.furnaceLots[0].lost = true;
  e._furnaceTaken = true;
  assert.equal(work.furnaceReceiptMatches(h.m, {
    entityId: e.id,
    missionId: h.m.id,
    lotSlot: 0,
    sectorId: CERES
  }, e), false);
  const lots = h.m.params.furnaceLots.map(r => ({
    ...r
  }));
  lots[1].hull = 0;
  const normalized = runtime.normalizeFurnaceAftermath({
    version: 1,
    missionId: h.m.id,
    lots
  });
  assert.equal(normalized.lots[1].lost, true);
});

test('malformed active ledger is paused without stale IDs, extra slots or replacement material', () => {
  const h = harness();
  const saved = JSON.parse(JSON.stringify(h.owner.serialize()));
  saved.active[0].params.furnaceLots.push({
    ...saved.active[0].params.furnaceLots[0],
    slot: 3
  });
  const fresh = harness();
  for (const e of fresh.pods()) fresh.helpers.removeEntity(e.id);
  fresh.owner.deserialize(saved);
  const m = fresh.state.missions.active[0];
  assert.equal(m.params.furnaceLedgerInvalid, true);
  assert.equal(m.params.furnaceLots.length, 0);
  fresh.owner.spawnTargetsForSector(CERES);
  assert.equal(fresh.pods().length, 0);
  assert.equal(m.status, 'active');
  assert.equal(fresh.completed(), 0);
  m.status = 'failed';
  fresh.owner._cleanupTargets(m);
  assert.equal(fresh.state.missions.furnaceWorksiteAftermath.invalid, true);
});

test('retry outside Ceres immediately adopts one finite aftermath and restored custody identity', () => {
  const h = harness();
  h.m.status = 'failed';
  runtime.retireFurnaceWorksite(h.owner, h.m);
  h.state.world.currentSectorId = 'sector_tethys_junction';
  const body = h.pods()[0];
  body.pos = {
    x: 13000,
    z: 9000
  };
  const retry = {
    ...h.m,
    id: 'retry-tethys',
    status: 'active',
    params: {
      furnaceWorksiteVersion: 1,
      furnaceFeedsNeeded: 3
    },
    objectiveProgress: 0,
    objectiveTarget: 4
  };
  h.state.missions.active = [retry];
  runtime.syncFurnaceWorksite(h.owner, retry);
  assert.equal(body.data.furnaceMissionId, retry.id);
  assert.equal(h.pods().length, 3);
  assert.equal(h.state.missions.furnaceWorksiteAftermath, undefined);
  delete retry.params.furnaceLots[0].entityId;
  assert.equal(work.isFurnaceOwnedLot(body, h.state), true);
});

test('malformed aftermath stays explicitly paused across retry, never mints replacement lots', () => {
  const h = harness();
  for (const e of h.pods()) h.helpers.removeEntity(e.id);
  runtime.restoreFurnaceAftermath(h.owner, {
    version: 1,
    missionId: 'old',
    lots: []
  });
  assert.equal(h.state.missions.furnaceWorksiteAftermath.invalid, true);
  runtime.syncFurnaceWorksite(h.owner, h.m);
  assert.equal(h.m.params.furnaceLedgerInvalid, true);
  assert.equal(h.pods().length, 0);
  assert.equal(h.completed(), 0);
});

test('visible radius remains 90 WU with a 14 WU body proxy', () => {
  const spec = intake.furnaceIntakeSpec();
  assert.equal(entityVisualCullRadius(spec), 90);
  const negative = {
    ...spec,
    data: {
      ...spec.data
    }
  };
  delete negative.data.visualRadius;
  assert.equal(entityVisualCullRadius(negative), 14);
  assert.equal(spec.collides, false);
  assert.equal(spec.physicsBody, false);
});
