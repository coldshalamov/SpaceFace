// fh2-u-lived-in-events: five lived-in lane events reach every pocket sector that had no
// chain yet — gravity snag, static squall, dock rush hour and the memorial convoy in Pallas
// Drift (the memorial moved here from tier-4 Sedna so a first-hour player reaches it), and
// the pop-up toll gate in Sker Haven (a real prop gate you pay or run). Proved through the
// real producer: a real sector:enter drives traffic's real cast spawn, the real chain step,
// the real redirect/hold seams and the real traffic-radio gate, in simulated seconds on
// seed 4242.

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
  SKER_ACTIVITY_SECTOR_ID,
  SKER_POCKET_ACTOR_SLOT_ORDER,
} from '../src/data/sectorActivityPockets.js';
import {
  PALLAS_CAUSAL_CHAIN,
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
  for (const fragment of pickups('livedInFragment')) {
    assert.equal(fragment.data.livedInEventId, 'ev_gravity_snag', 'the fragment carries its event id for save/load');
    assert.equal(fragment.data.livedInRole, 'fragment', 'the fragment carries its chain role for save/load');
  }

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

test('Pallas memorial: the grave cast gathers, really orbits the salvor at a fixed radius, lays candles, disperses clean', () => {
  // The memorial convoy is the fourth Pallas link (after rush_worked): ~630 s after entry
  // the orbit phase starts. This harness has no flight integrator (see the Pallas test
  // above), so orbit movement is proved at the job route waypoint the real flight systems
  // consume each tick — traffic advances it on the circle from state.simTime.
  const h = boot(PALLAS);
  const { receipts, advanceTo, bySlot, pickups } = h;
  const ORBITERS = ['pallas_grave_patrol', 'pallas_ambush_escort', 'pallas_shoal_scav'];
  const subjectPos = (slotId) => {
    const entity = bySlot(slotId);
    assert.ok(entity && entity.data.jobId, `${slotId} is live with a job`);
    const route = h.state.npcJobs.byId[entity.data.jobId].job.route;
    const node = route.find((entry) => entry.id === 'causal:ev_memorial_convoy:subject');
    assert.ok(node, `${slotId} flies the memorial subject waypoint`);
    return node.pos;
  };

  advanceTo(80);
  assert.equal(starts(receipts).length, 0, 'Pallas opens calm');
  // Ride the authored cycle to the memorial gather (snag 180 + squall 150 + rush 170 after
  // the 90 s calm), then confirm the file closes on the grave salvor.
  advanceTo(600);
  const salvor = bySlot('pallas_grave_salvor');
  assert.ok(salvor, 'memorial beacon is live');
  advanceTo(605);
  const patrol = bySlot('pallas_grave_patrol');
  assert.ok(patrol, 'memorial cast is live');
  assert.equal(patrol.data.ceresCausalEventId, 'ev_memorial_convoy');

  // Orbit: three samples of the commanded hull position, 5 s apart, must differ and must
  // stay on the 60 wu circle around the beacon.
  const samples = [];
  for (const t of [650, 655, 660]) {
    advanceTo(t);
    const snap = {};
    for (const slotId of ORBITERS) snap[slotId] = { ...subjectPos(slotId) };
    samples.push(snap);
  }
  for (const slotId of ORBITERS) {
    const radii = samples.map((snap) => Math.hypot(
      snap[slotId].x - salvor.pos.x, snap[slotId].z - salvor.pos.z,
    ));
    for (const radius of radii) {
      assert.ok(radius > 56 && radius < 64, `${slotId} orbits at the fixed radius (${radius.toFixed(1)} wu)`);
    }
    const step1 = Math.hypot(samples[1][slotId].x - samples[0][slotId].x,
      samples[1][slotId].z - samples[0][slotId].z);
    const step2 = Math.hypot(samples[2][slotId].x - samples[1][slotId].x,
      samples[2][slotId].z - samples[1][slotId].z);
    assert.ok(step1 > 10 && step2 > 10,
      `${slotId} actually moves around the beacon (steps ${step1.toFixed(1)}, ${step2.toFixed(1)} wu)`);
  }

  advanceTo(725);
  const candles = pickups('livedInCandle');
  assert.ok(candles.length >= 4, 'candle pickups are laid in a ring at the drop');
  for (const candle of candles) {
    const ring = Math.hypot(candle.pos.x - salvor.pos.x, candle.pos.z - salvor.pos.z);
    assert.ok(ring > 40 && ring < 80, `each candle lies on the memorial ring (${ring.toFixed(1)} wu)`);
    assert.equal(candle.data.livedInEventId, 'ev_memorial_convoy', 'candles carry their event id for save/load');
    assert.equal(candle.data.livedInRole, 'candle', 'candles carry their chain role for save/load');
  }

  advanceTo(785);
  const snapCast = ['pallas_grave_salvor', ...ORBITERS];
  for (const slotId of snapCast) {
    assert.equal(bySlot(slotId).data.ceresCausalEventId, undefined, `${slotId} is clean after disperse`);
  }
  assert.ok(receipts.every((r) => r.activeCount <= 1), 'Pallas never runs two lived-in events at once');
});

function tollPylons(h) {
  return h.state.entityList.filter((entity) => entity.alive !== false
    && entity.type === 'prop' && entity.data && entity.data.livedInTollPylon === true);
}
function tollGateCentre(h) {
  const pylons = tollPylons(h);
  assert.equal(pylons.length, 2, 'the toll gate is a real pair of pylon bodies');
  return {
    x: (pylons[0].pos.x + pylons[1].pos.x) / 2,
    z: (pylons[0].pos.z + pylons[1].pos.z) / 2,
  };
}

test('Sker toll gate: a real gate you pay once to pass — hail, one 40 cr charge, pickets stand down, till after payment, no orphans on sector leave', () => {
  const h = boot(SKER);
  const { receipts, advanceTo, bySlot, pickups, jobRouteIds } = h;
  const hails = [];
  h.bus.on('comms:popup', (payload) => { if (payload && payload.sender === 'Sker toll gate') hails.push(payload); });

  advanceTo(80);
  assert.equal(starts(receipts).length, 0, 'Sker opens calm');
  advanceTo(100);
  const picket = bySlot('sker_door_picket');
  const runner = bySlot('sker_apron_runner');
  assert.ok(picket && runner, 'toll cast is live');
  assert.ok(jobRouteIds(picket).includes('causal:ev_toll_gate_popup:subject'),
    'the door picket is routed onto the runner: the gate declaring itself');
  const centre = tollGateCentre(h);
  assert.equal(pickups('livedInTill').length, 0, 'no till before the gate is settled');

  // Hail: come within hail range (but outside the gate) and the toll is named once.
  h.state.player.credits = 1000;
  h.player.pos.x = centre.x + 200;
  h.player.pos.z = centre.z;
  advanceTo(102);
  assert.ok(hails.some((hail) => hail.text.includes('Toll gate: 40 cr to pass')),
    'the hail names the toll: "Toll gate: 40 cr to pass"');
  assert.equal(h.state.player.credits, 1000, 'hail range alone charges nothing');

  // Pay: fly the gate centre. Exactly one 40 cr charge through the economy owner, the
  // pickets stand down (not hostile), and lingering in the gate does not charge twice.
  h.player.pos.x = centre.x;
  h.player.pos.z = centre.z;
  advanceTo(104);
  assert.equal(h.state.player.credits, 960, 'flying the gate pays the 40 cr toll once');
  assert.equal(bySlot('sker_door_picket').data.livedInTollPaid, true, 'the paid picket stands down');
  assert.notEqual(bySlot('sker_door_picket').data.ai.forcePlayerTarget, true, 'a paid gate does not fight');
  advanceTo(115);
  assert.equal(h.state.player.credits, 960, 'staying in the gate never charges twice');

  advanceTo(140);
  const till = pickups('livedInTill');
  assert.ok(till.length >= 3, 'after payment the till piles up for the runner job');
  for (const pickup of till) {
    assert.equal(pickup.data.livedInEventId, 'ev_toll_gate_popup', 'till carries its event id for save/load');
    assert.equal(pickup.data.livedInRole, 'till', 'till carries its chain role for save/load');
  }

  // Sector leave mid-event: the pylons are removed with the event, never orphaned.
  h.state.world.currentSectorId = 'sector_helios_prime';
  advanceTo(145);
  assert.equal(tollPylons(h).length, 0, 'no gate pylons outlive the sector');
  assert.equal(bySlot('sker_door_picket').data.ai.passive, true, 'the picket is passive again after the gate folds');
  assert.ok(receipts.every((r) => r.activeCount <= 1), 'Sker never runs two lived-in events at once');
});

test('Sker toll gate run: flying it broke turns both pickets hostile (crime-free), the till still mints after the fight starts, and a save/load mid-event never re-mints it', () => {
  const h = boot(SKER);
  const { advanceTo, bySlot, pickups } = h;

  advanceTo(105);
  const centre = tollGateCentre(h);
  h.state.player.credits = 10; // cannot pay the 40 cr toll
  h.state.player.heat = 0;
  h.player.pos.x = centre.x;
  h.player.pos.z = centre.z;
  advanceTo(107);
  assert.equal(h.state.player.credits, 10, 'a broke run charges nothing (no clamped partial toll)');
  for (const slotId of ['sker_door_picket', 'sker_seam_gun']) {
    const picket = bySlot(slotId);
    assert.equal(picket.data.ai.passive, false, `${slotId} drops its passive tax on the run`);
    assert.equal(picket.data.ai.forcePlayerTarget, true, `${slotId} hunts the player`);
    assert.equal(picket.data.livedInTollRun, true, `${slotId} is stamped as the aggrieved picket`);
    assert.ok(Array.isArray(picket.data.ai.hostileTeams) && picket.data.ai.hostileTeams.includes(0),
      `${slotId} declares the player team hostile (the ordinary hostile contract tacticalAI reads; traffic hulls are team 2, so the scanner read is not the fight signal)`);
  }
  assert.equal(h.state.player.heat, 0, 'the toll fight is crime-free: no heat for running a pirate gate');

  advanceTo(135);
  assert.ok(pickups('livedInTill').length >= 3, 'the till mints after the run turns hostile');
  const tillIds = pickups('livedInTill').map((pickup) => pickup.id).sort((a, b) => a - b);

  // Save mid-event: the transient link and its mint flag die, but the minted till pickups
  // are saved entities carrying their event/role — after the fresh calm the chain must
  // rebuild its mint-once flag from them instead of minting a second pile.
  h.bus.emit('save:loaded', {});
  advanceTo(235); // fresh 90 s calm after load, then setup re-declares the gate
  assert.equal(tollPylons(h).length, 2, 'the gate re-declares after load (fresh calm, then setup)');
  advanceTo(300); // collect reaches the mint check again well before this
  const tillAfterLoad = pickups('livedInTill').map((pickup) => pickup.id).sort((a, b) => a - b);
  assert.deepEqual(tillAfterLoad, tillIds, 'load never mints a second till');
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
