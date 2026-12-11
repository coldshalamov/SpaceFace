// fh2-u-lived-in-events: five lived-in lane events reach every pocket sector that had no
// chain yet — gravity snag, static squall and dock rush hour in Pallas Drift, the memorial
// convoy in Sedna Dark, the pop-up toll in Sker Haven. Proved through the real producer:
// a real sector:enter drives traffic's real cast spawn, the real chain step, the real
// redirect/hold seams and the real traffic-radio gate, in simulated seconds on seed 4242.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import {
  PALLAS_ACTIVITY_SECTOR_ID,
  PALLAS_POCKET_ACTOR_SLOT_ORDER,
  SEDNA_ACTIVITY_SECTOR_ID,
  SEDNA_POCKET_ACTOR_SLOT_ORDER,
  SKER_ACTIVITY_SECTOR_ID,
  SKER_POCKET_ACTOR_SLOT_ORDER,
} from '../src/data/sectorActivityPockets.js';
import {
  PALLAS_CAUSAL_CHAIN,
  SEDNA_CAUSAL_CHAIN,
  SKER_CAUSAL_CHAIN,
} from '../src/data/sectorCausalChains.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { traffic, CERES_CAUSAL_CHAIN_EVENT, SECTOR_CAUSAL_CHAINS } from '../src/systems/traffic.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';

const SEED = 4242;
const PALLAS = PALLAS_ACTIVITY_SECTOR_ID;
const SEDNA = SEDNA_ACTIVITY_SECTOR_ID;
const SKER = SKER_ACTIVITY_SECTOR_ID;

const CATALOG_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', 'design', 'incubator', 'microevent_library', 'catalog',
);
function loadCatalog() {
  const byId = new Map();
  for (const file of fs.readdirSync(CATALOG_DIR).filter((name) => name.endsWith('.json'))) {
    const doc = JSON.parse(fs.readFileSync(path.join(CATALOG_DIR, file), 'utf8'));
    const events = Array.isArray(doc) ? doc : (doc.events || Object.values(doc)[0]);
    for (const event of events) byId.set(event.id, event);
  }
  return byId;
}

function boot(sectorId) {
  const def = SECTORS.find((sector) => sector.id === sectorId);
  assert.ok(def, `${sectorId} sector def exists`);
  const systems = [
    spawnBudget, voiceArbiter, barkDirector, traffic, cargo, economy, factions, heat,
    encounterDirector, npcJobsRuntime,
  ];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  for (const station of SECTOR_ANCHORS[sectorId].stations) {
    sim.spawn({
      type: 'station', team: 2, pos: sectorLocalToGlobalForSector(station.pos, sectorId),
      radius: 42, mass: 1e6, data: { stationId: station.id, name: station.id },
    });
  }
  const player = sim.spawn({
    type: 'ship', team: 0, pos: sectorLocalToGlobalForSector({ x: 0, z: -3200 }, sectorId),
    vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const radio = [];
  bus.on(CERES_CAUSAL_CHAIN_EVENT, (payload) => receipts.push(payload));
  bus.on('barkDirector:voice', (payload) => {
    if (payload && payload.reason === 'traffic-radio') radio.push(payload);
  });
  bus.emit('sector:enter', { sectorId, sector: def });

  const owner = sim.registry.get('traffic');
  const advanceTo = (seconds) => {
    const target = Math.round(seconds * 60);
    const now = Math.round(state.simTime * 60);
    if (target > now) sim.runTicks(target - now);
  };
  const bySlot = (slotId) => state.entityList.find((entity) => entity.alive !== false
    && entity.data && entity.data.activityActorSlotId === slotId) || null;
  const pickups = (mark) => state.entityList.filter((entity) => entity.alive !== false
    && entity.type === 'pickup' && entity.data && entity.data[mark] === true);
  const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  const jobRouteIds = (entity) => {
    const entry = entity && entity.data && entity.data.jobId
      ? state.npcJobs.byId[entity.data.jobId] : null;
    return entry && entry.job && Array.isArray(entry.job.route)
      ? entry.job.route.map((node) => node.id) : [];
  };
  const followSlot = (slotId) => {
    const entity = bySlot(slotId);
    assert.ok(entity, `${slotId} is live to stage the player`);
    player.pos.x = entity.pos.x;
    player.pos.z = entity.pos.z;
  };
  return { sim, state, bus, owner, receipts, radio, advanceTo, bySlot, pickups, dist, jobRouteIds, followSlot, player };
}

const starts = (receipts) => receipts.filter((r) => r.kind === 'event_start');

test('the five lived-in links are catalog events on real casts, one live link at a time, calm first', () => {
  const catalog = loadCatalog();
  const rows = [
    [PALLAS, PALLAS_CAUSAL_CHAIN, new Set(PALLAS_POCKET_ACTOR_SLOT_ORDER)],
    [SEDNA, SEDNA_CAUSAL_CHAIN, new Set(SEDNA_POCKET_ACTOR_SLOT_ORDER)],
    [SKER, SKER_CAUSAL_CHAIN, new Set(SKER_POCKET_ACTOR_SLOT_ORDER)],
  ];
  const seen = new Set();
  for (const [sectorId, chain, slots] of rows) {
    const spec = SECTOR_CAUSAL_CHAINS.get(sectorId);
    assert.ok(spec, `${sectorId} has a chain row`);
    assert.equal(spec.maxConcurrent, 1, `${sectorId} runs one lived-in event at a time`);
    assert.equal(spec.calmS, 90, `${sectorId} keeps a calm opening`);
    const planted = new Set();
    for (const link of chain) {
      seen.add(link.id);
      const event = catalog.get(link.id);
      assert.ok(event, `${link.id} exists in the microevent catalog`);
      assert.deepEqual(link.phases.map((p) => p.name), event.phases.map((p) => p.name),
        `${link.id} keeps the catalog phase names`);
      assert.deepEqual(link.phases.map((p) => p.durationS), event.phases.map((p) => p.durationS),
        `${link.id} keeps the catalog phase durations`);
      for (const slotId of link.actorSlots) assert.ok(slots.has(slotId), `${link.id} binds a real slot: ${slotId}`);
      for (const need of link.requires) assert.ok(planted.has(need), `${link.id} requires ${need}, planted earlier`);
      for (const seed of link.seeds) planted.add(seed);
      for (const seed of link.interruptSeeds) planted.add(seed);
    }
  }
  assert.deepEqual([...seen].sort(), [
    'ev_dock_rush_hour', 'ev_gravity_snag', 'ev_memorial_convoy', 'ev_static_squall', 'ev_toll_gate_popup',
  ], 'exactly the five authored-but-unwired ids');
});

test('Pallas: calm opening, the snag pulls the hauler off its lane, the squall silences radio, rush stacks the hub', () => {
  const h = boot(PALLAS);
  const { owner, receipts, advanceTo, bySlot, pickups, dist, jobRouteIds, followSlot, radio } = h;

  // R16 calm: nothing starts in the first 80 s.
  advanceTo(80);
  assert.equal(starts(receipts).length, 0, 'no lived-in event fires during the calm opening');
  assert.equal(owner.getCeresCausalChainSnapshot().activeCount, 0);

  // Gravity snag: capture routes the ambush hauler off its lane onto the grave salvor's post.
  // (This harness has no flight integrator — like the existing sector-chain tests, movement is
  // proved at the job contract the real flight systems consume: route, subject node, restore.)
  advanceTo(95);
  const started = starts(receipts);
  assert.equal(started.length, 1);
  assert.equal(started[0].eventId, 'ev_gravity_snag');
  assert.ok(started[0].simTime >= 85, `the snag waits out the calm (started ${started[0].simTime})`);
  const hauler = bySlot('pallas_ambush_hauler');
  const salvor = bySlot('pallas_grave_salvor');
  assert.ok(hauler && salvor, 'snag cast is live');
  assert.equal(hauler.data.ceresCausalEventId, 'ev_gravity_snag');
  assert.deepEqual(jobRouteIds(hauler), [
    'causal:ev_gravity_snag:origin', 'causal:ev_gravity_snag:subject',
  ], 'the hauler is routed off its lane onto the eddy post, not walking its ambush lane');
  const subjectNode = h.state.npcJobs.byId[hauler.data.jobId].job.route[1];
  assert.ok(Math.hypot(subjectNode.pos.x - salvor.pos.x, subjectNode.pos.z - salvor.pos.z) < 1,
    'the route subject is the salvor post itself');

  // Visit cuts the fragment free as a real pickup at the salvor.
  advanceTo(235);
  assert.ok(pickups('livedInFragment').length >= 1, 'the freed fragment is a real pickup');

  // Static squall: crew shelters, holds still, and traffic radio goes silent for the phase.
  // Stage the player on the seam miner through the warning so the freeze check below is
  // measured against lines that really flowed first (not a vacuous zero).
  advanceTo(272);
  followSlot('pallas_seam_miner');
  const radioBeforeWarning = radio.length;
  advanceTo(292);
  followSlot('pallas_seam_miner');
  advanceTo(299);
  assert.ok(radio.length > radioBeforeWarning,
    `traffic radio flows while the crew stages (before=${radioBeforeWarning}, now=${radio.length})`);
  advanceTo(315);
  const miner = bySlot('pallas_seam_miner');
  const surveyor = bySlot('pallas_seam_surveyor');
  assert.ok(miner && surveyor, 'squall cast is live');
  assert.equal(miner.data.ceresCausalEventId, 'ev_static_squall');
  assert.equal(surveyor.data.ceresCausalEventId, 'ev_static_squall');
  assert.equal(miner.data.ceresCausalDisabled, true, 'the seam crew is held dark and still in the squall');
  assert.equal(surveyor.data.ceresCausalDisabled, true);
  followSlot('pallas_seam_miner');
  advanceTo(345);
  const radioAtSquallMid = radio.length;
  for (let t = 360; t <= 385; t += 15) {
    advanceTo(t);
    followSlot('pallas_seam_miner');
  }
  advanceTo(388);
  assert.equal(radio.length, radioAtSquallMid, 'traffic radio is silenced while the squall phase runs');

  // All clear releases the crew and the radio; rush hour then stacks the hub hauler.
  advanceTo(425);
  assert.notEqual(bySlot('pallas_seam_miner').data.ceresCausalDisabled, true, 'the crew works again after all_clear');
  followSlot('pallas_seam_miner');
  advanceTo(445);
  assert.ok(radio.length > radioAtSquallMid, 'traffic radio resumes after the squall clears');
  const rushStarts = starts(receipts).map((r) => r.eventId);
  assert.deepEqual(rushStarts, ['ev_gravity_snag', 'ev_static_squall', 'ev_dock_rush_hour'],
    'the three Pallas links fire in authored order');
  assert.ok(jobRouteIds(bySlot('pallas_hub_hauler')).includes('causal:ev_dock_rush_hour:subject'),
    'rush hour routes the hub hauler onto the tender stack');
  assert.ok(receipts.every((r) => r.activeCount <= 1), 'never two lived-in events at once in Pallas');

  // Sector leave mid-rush: the ledger retires and no stamp outlives Pallas.
  h.state.world.currentSectorId = 'sector_helios_prime';
  advanceTo(448);
  const snap = owner.getCeresCausalChainSnapshot();
  assert.ok(!snap || snap.sectorId !== PALLAS, 'no Pallas ledger outlives the sector');
  assert.equal(bySlot('pallas_hub_hauler')?.data.ceresCausalEventId, undefined,
    'the rush stamp is wiped with the ledger');
});

test('Sedna: the rim cast gathers on the arc salvor and lays real candles, then disperses clean', () => {
  const h = boot(SEDNA);
  const { receipts, advanceTo, bySlot, pickups, dist } = h;

  advanceTo(80);
  assert.equal(starts(receipts).length, 0, 'Sedna opens calm');
  advanceTo(95);
  const tender = bySlot('sedna_rounds_tender');
  const salvor = bySlot('sedna_arc_salvor');
  assert.ok(tender && salvor, 'memorial cast is live');
  assert.equal(tender.data.ceresCausalEventId, 'ev_memorial_convoy');
  assert.deepEqual(h.jobRouteIds(tender), [
    'causal:ev_memorial_convoy:origin', 'causal:ev_memorial_convoy:subject',
  ], 'the tender leaves its rounds route and files onto the arc salvor');
  const subjectNode = h.state.npcJobs.byId[tender.data.jobId].job.route[1];
  assert.ok(Math.hypot(subjectNode.pos.x - salvor.pos.x, subjectNode.pos.z - salvor.pos.z) < 1,
    'the file closes on the salvor at the sheared plate');

  advanceTo(225);
  const candles = pickups('livedInCandle');
  assert.ok(candles.length >= 4, 'candle pickups are laid in a ring at the drop');
  for (const candle of candles) {
    const ring = Math.hypot(candle.pos.x - salvor.pos.x, candle.pos.z - salvor.pos.z);
    assert.ok(ring > 40 && ring < 80, `each candle lies on the memorial ring (${ring.toFixed(1)} wu)`);
  }

  advanceTo(275);
  const snapCast = ['sedna_arc_salvor', 'sedna_rounds_tender', 'sedna_rounds_dish', 'sedna_drift_watcher'];
  for (const slotId of snapCast) {
    assert.equal(bySlot(slotId).data.ceresCausalEventId, undefined, `${slotId} is clean after disperse`);
  }
  assert.ok(receipts.every((r) => r.activeCount <= 1), 'Sedna never runs two lived-in events at once');
});

test('Sker: pickets close on the runner, hold it, and pile a real till; fold restores everyone', () => {
  const h = boot(SKER);
  const { receipts, advanceTo, bySlot, pickups, jobRouteIds } = h;

  advanceTo(80);
  assert.equal(starts(receipts).length, 0, 'Sker opens calm');
  advanceTo(100);
  const picket = bySlot('sker_door_picket');
  const runner = bySlot('sker_apron_runner');
  assert.ok(picket && runner, 'toll cast is live');
  assert.ok(jobRouteIds(picket).includes('causal:ev_toll_gate_popup:subject'),
    'the door picket is routed onto the runner: the gate declaring itself');

  advanceTo(135);
  assert.equal(bySlot('sker_apron_runner').data.ceresCausalDisabled, true,
    'the held runner sits still while the toll collects');
  assert.ok(pickups('livedInTill').length >= 3, 'the till is a real pile of pickups between the pirates');

  advanceTo(225);
  assert.equal(bySlot('sker_apron_runner').data.ceresCausalEventId, undefined, 'the runner is clean after the fold');
  assert.notEqual(bySlot('sker_apron_runner').data.ceresCausalDisabled, true, 'the runner is released');
  assert.ok(receipts.every((r) => r.activeCount <= 1), 'Sker never runs two lived-in events at once');
});

test('deterministic: two seed-4242 Sker boots start the toll on the same tick', () => {
  const first = boot(SKER);
  first.advanceTo(150);
  const second = boot(SKER);
  second.advanceTo(150);
  const a = starts(first.receipts).map((r) => [r.eventId, r.simTime]);
  const b = starts(second.receipts).map((r) => [r.eventId, r.simTime]);
  assert.deepEqual(a, b, 'same seed, same lived-in schedule');
  assert.ok(a.length >= 1 && a[0][1] >= 85, 'the toll waits out the calm on both boots');
});
