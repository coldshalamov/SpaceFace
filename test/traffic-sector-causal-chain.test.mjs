// Second ambient chain — "a staged story outside Ceres".
//
// Ceres alone had a sequence of things happening (surveyor, strike, haul, theft, calving). The
// causal-chain timer is now a per-sector table (traffic.SECTOR_CAUSAL_CHAINS): Ceres is row one and
// Helios Prime, the sector you start in, is row two — four catalog microevents (work, law, civilian,
// crime) strung across the four authored hulls that already fly there, on the same hard cap of two
// live links and the same cycle gap.
//
// Proved on the default seed 4242 against the live traffic owner (real createSimulation, real
// sector:enter), in simulated seconds. Sim code under test uses simTime only: no draw on the
// sector RNG, so Helios's ambient spawns are the ones the existing Helios pocket tests pin.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  CERES_ACTIVITY_SECTOR_ID,
  HELIOS_ACTIVITY_SECTOR_ID,
  HELIOS_POCKET_ACTOR_SLOT_ORDER,
  PALLAS_ACTIVITY_SECTOR_ID,
  TETHYS_ACTIVITY_SECTOR_ID,
  TETHYS_POCKET_ACTOR_SLOT_ORDER,
  VESTA_ACTIVITY_SECTOR_ID,
  VESTA_POCKET_ACTOR_SLOT_ORDER,
  activityPocketById,
} from '../src/data/sectorActivityPockets.js';
import {
  HELIOS_CAUSAL_CHAIN,
  SECTOR_CAUSAL_CHAIN_DEFS,
  TETHYS_CAUSAL_CHAIN,
  VESTA_CAUSAL_CHAIN,
} from '../src/data/sectorCausalChains.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { createContactHailResponse, livingWorkStatusText } from '../src/data/contactHail.js';
import { createMarketNews } from '../src/ui/marketNews.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import {
  CERES_CAUSAL_CHAIN,
  CERES_CAUSAL_CHAIN_CYCLE_GAP_S,
  CERES_CAUSAL_CHAIN_EVENT,
  CERES_CAUSAL_CHAIN_MAX_CONCURRENT,
  CERES_CAUSAL_CHAIN_SCHEMA,
  SECTOR_CAUSAL_CHAINS,
  SECTOR_CAUSAL_CHAIN_SCHEMA,
  traffic,
} from '../src/systems/traffic.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';

const SEED = 4242;
const HELIOS = HELIOS_ACTIVITY_SECTOR_ID;
const TETHYS = TETHYS_ACTIVITY_SECTOR_ID;
const VESTA = VESTA_ACTIVITY_SECTOR_ID;
const SECTOR_SCHEMA = SECTOR_CAUSAL_CHAIN_SCHEMA;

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

function bootHelios() {
  const heliosDef = SECTORS.find((sector) => sector.id === HELIOS);
  const systems = [spawnBudget, traffic, cargo, economy, factions, heat, encounterDirector, npcJobsRuntime];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  sim.spawn({
    type: 'station', team: 2, pos: { x: 1280, z: -420 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_helios', name: 'Helios Station' },
  });
  sim.spawn({
    type: 'station', team: 2, pos: { x: -920, z: 1080 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_coalition', name: 'Coalition Yard' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1200, z: -400 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const news = [];
  const richSeam = [];
  const deeds = [];
  bus.on(CERES_CAUSAL_CHAIN_EVENT, (payload) => receipts.push(payload));
  bus.on('news:publish', (payload) => news.push(payload));
  bus.on('field:richSeamOpened', (payload) => richSeam.push(payload));
  bus.on('stationLife:deedNoticed', (payload) => deeds.push(payload));
  // The real news consumer (the flight ticker + voice): the line must actually land there, not
  // just leave the traffic owner.
  const headlines = [];
  bus.on('news:headline', (payload) => headlines.push(payload));
  createMarketNews({ state, bus, helpers: { voice: { say: () => false } } });
  bus.emit('sector:enter', { sectorId: HELIOS, sector: heliosDef });

  const owner = sim.registry.get('traffic');
  const advanceTo = (seconds) => {
    const target = Math.round(seconds * 60);
    const now = Math.round(state.simTime * 60);
    if (target > now) sim.runTicks(target - now);
  };
  const bySlot = (slotId) => state.entityList.find((entity) => entity.alive !== false
    && entity.data && entity.data.activityActorSlotId === slotId) || null;
  return { sim, state, bus, owner, receipts, news, richSeam, deeds, headlines, advanceTo, bySlot, heliosDef };
}

function bootTethys() {
  const tethysDef = SECTORS.find((sector) => sector.id === TETHYS);
  const systems = [spawnBudget, traffic, cargo, economy, factions, heat, encounterDirector, npcJobsRuntime];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = TETHYS;
  sim.spawn({
    type: 'station', team: 2, pos: { x: 1050, z: 380 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_tethys', name: 'Tethys Station' },
  });
  sim.spawn({
    type: 'station', team: 2, pos: { x: -640, z: -1180 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_customs', name: 'Tethys Customs' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1100, z: 340 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const news = [];
  bus.on(CERES_CAUSAL_CHAIN_EVENT, (payload) => receipts.push(payload));
  bus.on('news:publish', (payload) => news.push(payload));
  const headlines = [];
  bus.on('news:headline', (payload) => headlines.push(payload));
  createMarketNews({ state, bus, helpers: { voice: { say: () => false } } });
  bus.emit('sector:enter', { sectorId: TETHYS, sector: tethysDef });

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
  return { sim, state, bus, owner, receipts, news, headlines, advanceTo, bySlot, pickups, tethysDef };
}

function bootVesta() {
  const vestaDef = SECTORS.find((sector) => sector.id === VESTA);
  const systems = [spawnBudget, traffic, cargo, economy, factions, heat, encounterDirector, npcJobsRuntime];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = VESTA;
  // Stations sit where the anchors say, sector-local to global — the same boot the pocket test runs.
  for (const station of SECTOR_ANCHORS[VESTA].stations) {
    sim.spawn({
      type: 'station', team: 2, pos: sectorLocalToGlobalForSector(station.pos, VESTA), radius: 42, mass: 1e6,
      data: { stationId: station.id, name: station.id },
    });
  }
  const player = sim.spawn({
    type: 'ship', team: 0, pos: sectorLocalToGlobalForSector({ x: 0, z: -3200 }, VESTA),
    vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const news = [];
  bus.on(CERES_CAUSAL_CHAIN_EVENT, (payload) => receipts.push(payload));
  bus.on('news:publish', (payload) => news.push(payload));
  const headlines = [];
  bus.on('news:headline', (payload) => headlines.push(payload));
  createMarketNews({ state, bus, helpers: { voice: { say: () => false } } });
  bus.emit('sector:enter', { sectorId: VESTA, sector: vestaDef });

  const owner = sim.registry.get('traffic');
  const advanceTo = (seconds) => {
    const target = Math.round(seconds * 60);
    const now = Math.round(state.simTime * 60);
    if (target > now) sim.runTicks(target - now);
  };
  const bySlot = (slotId) => state.entityList.find((entity) => entity.alive !== false
    && entity.data && entity.data.activityActorSlotId === slotId) || null;
  return { sim, state, bus, owner, receipts, news, headlines, advanceTo, bySlot, vestaDef };
}

const starts = (receipts) => receipts.filter((r) => r.kind === 'event_start');

test('the Helios chain is a registered table row: four catalog events, none of them Ceres ids', () => {
  const ceres = SECTOR_CAUSAL_CHAINS.get(CERES_ACTIVITY_SECTOR_ID);
  const helios = SECTOR_CAUSAL_CHAINS.get(HELIOS);
  assert.ok(ceres && helios, 'Ceres and Helios both have a chain row');
  assert.equal(ceres.chain, CERES_CAUSAL_CHAIN, 'Ceres is row one, unchanged');
  assert.equal(ceres.schema, CERES_CAUSAL_CHAIN_SCHEMA);
  assert.equal(helios.chain, HELIOS_CAUSAL_CHAIN);
  assert.equal(helios.schema, SECTOR_SCHEMA);
  assert.equal(SECTOR_CAUSAL_CHAIN_DEFS[HELIOS].chain, HELIOS_CAUSAL_CHAIN);
  // fh2-u-lived-in-events rewrote this pin: Pallas and Sker carry lived-in rows
  // (one live link at a time, 90 s calm) instead of being chainless. The memorial convoy
  // moved from tier-4 Sedna to Pallas (fourth link) in the fix round, so Sedna is the
  // chainless one again.
  for (const sectorId of ['sector_pallas_drift', 'sector_sker_haven']) {
    const row = SECTOR_CAUSAL_CHAINS.get(sectorId);
    assert.ok(row, `${sectorId} has a lived-in chain row`);
    assert.equal(row.maxConcurrent, 1, `${sectorId} runs one lived-in event at a time`);
    assert.equal(row.calmS, 90, `${sectorId} keeps the calm opening`);
  }
  assert.equal(SECTOR_CAUSAL_CHAINS.get('sector_sedna_dark'), undefined,
    'Sedna carries no chain row: the memorial convoy lives in first-hour Pallas now');

  // Same machinery, same tuning: one cap and one cycle gap for every sector.
  assert.equal(helios.maxConcurrent, CERES_CAUSAL_CHAIN_MAX_CONCURRENT);
  assert.equal(helios.cycleGapS, CERES_CAUSAL_CHAIN_CYCLE_GAP_S);
  assert.equal(helios.maxConcurrent, 2);
  assert.equal(helios.cycleGapS, 45);

  assert.equal(HELIOS_CAUSAL_CHAIN.length, 4);
  const ids = HELIOS_CAUSAL_CHAIN.map((link) => link.id);
  assert.equal(new Set(ids).size, ids.length, 'unique link ids');
  const ceresIds = new Set(CERES_CAUSAL_CHAIN.map((link) => link.id));
  for (const id of ids) assert.equal(ceresIds.has(id), false, `${id} is not one of the eleven Ceres links`);
});

test('every Helios link is the catalog event it names: same phases, same durations, four categories', () => {
  const catalog = loadCatalog();
  const categories = new Set();
  for (const link of HELIOS_CAUSAL_CHAIN) {
    const event = catalog.get(link.id);
    assert.ok(event, `${link.id} exists in the microevent catalog`);
    categories.add(event.category);
    assert.deepEqual(
      link.phases.map((phase) => phase.name),
      event.phases.map((phase) => phase.name),
      `${link.id} keeps the catalog's phase names`,
    );
    assert.deepEqual(
      link.phases.map((phase) => phase.durationS),
      event.phases.map((phase) => phase.durationS),
      `${link.id} keeps the catalog's phase durations`,
    );
    // The catalog's visible signal is the cue (first signal), or no cue when the phase has none.
    link.phases.forEach((phase, index) => {
      const signals = event.phases[index].signals || [];
      if (signals.length === 0) assert.equal(phase.cue, null, `${link.id}/${phase.name} has no cue`);
      else assert.ok(signals.includes(phase.cue), `${link.id}/${phase.name} cue ${phase.cue} is a catalog signal`);
    });
  }
  assert.deepEqual([...categories].sort(), ['civilian', 'crime', 'law', 'work']);
});

test('the Helios links ride the four authored hulls and every requirement is planted by an earlier link', () => {
  const heliosSlots = new Set(HELIOS_POCKET_ACTOR_SLOT_ORDER);
  const planted = new Set();
  const used = new Set();
  for (const link of HELIOS_CAUSAL_CHAIN) {
    assert.ok(link.actorSlots.length >= 1);
    for (const slotId of link.actorSlots) {
      assert.ok(heliosSlots.has(slotId), `${link.id} binds a real Helios slot: ${slotId}`);
      used.add(slotId);
    }
    for (const hint of link.jobHints) {
      assert.ok(link.actorSlots.includes(hint.actorSlotId), `${link.id} hint actor is a link actor`);
      if (hint.subjectSlotId) assert.ok(link.actorSlots.includes(hint.subjectSlotId));
      for (const phaseName of hint.phases) {
        assert.ok(link.phases.some((phase) => phase.name === phaseName), `${link.id} hint phase ${phaseName}`);
      }
    }
    assert.ok(link.phases.some((phase) => phase.name === link.seedAtPhase), `${link.id} seeds at a real phase`);
    for (const need of link.requires) assert.ok(planted.has(need), `${link.id} requires ${need}, planted earlier`);
    for (const seed of link.seeds) planted.add(seed);
    for (const seed of link.interruptSeeds) planted.add(seed);
  }
  assert.equal(used.size, 4, 'all four authored hulls take part');

  // The cast sits where the chain's fiction says: the work on the Sanctioned Claim, the law and
  // the freight on the spine by the tally post.
  const seam = activityPocketById('helios_starter_seam');
  const leg = activityPocketById('helios_freight_leg');
  assert.equal(seam.activityAnchor.zoneId, 'zone_helios_claim');
  assert.equal(leg.activityAnchor.placeId, 'poi_helios_tally');
  const inPocket = (pocket, slotId) => pocket.actorSlots.some((slot) => slot.id === slotId);
  assert.ok(inPocket(seam, 'helios_seam_miner') && inPocket(seam, 'helios_seam_fence'));
  assert.ok(inPocket(leg, 'helios_freight_hauler') && inPocket(leg, 'helios_customs_patrol'));
});

test('seed 4242: entering Helios stages the chain inside 180 s, capped at two live links', () => {
  const { owner, receipts, advanceTo, state } = bootHelios();
  advanceTo(180);

  const started = starts(receipts);
  const ids = started.map((r) => r.eventId);
  assert.ok(started.length >= 1, 'at least one chain event fires within 180 sim seconds');
  assert.ok(new Set(ids).size >= 2, `two or more distinct events fire: ${ids.join(', ')}`);
  assert.deepEqual(ids, [
    'ev_prospector_stakes_claim',
    'ev_customs_pullover',
    'ev_prospectors_posture',
    'ev_claim_jump',
  ], 'the four links open in authored order');
  assert.ok(started[0].simTime < 0.1, 'the first link opens the moment the sector arms');
  assert.ok(receipts.find((r) => r.kind === 'seed').simTime <= 60,
    'the first seed lands inside a minute so the second link does not wait on a long first act');

  assert.ok(receipts.length > 0);
  for (const r of receipts) {
    assert.equal(r.sectorId, HELIOS, 'every receipt names Helios, never a Ceres default');
    assert.equal(r.schema, SECTOR_SCHEMA);
    assert.ok(r.activeCount <= CERES_CAUSAL_CHAIN_MAX_CONCURRENT, `cap respected at ${r.simTime}: ${r.activeCount}`);
  }
  assert.ok(receipts.some((r) => r.activeCount === 2), 'the cap is actually used: two links overlap');

  const snap = owner.getCeresCausalChainSnapshot();
  assert.equal(snap.sectorId, HELIOS);
  assert.equal(snap.schema, SECTOR_SCHEMA);
  assert.ok(snap.activeCount <= 2);
  assert.equal(state.world.currentSectorId, HELIOS);
});

test('seed 4242: the cast shows each beat on its hull, then lets go', () => {
  const { owner, advanceTo, bySlot, state } = bootHelios();
  const stamp = (slotId) => {
    const data = bySlot(slotId).data;
    return [data.ceresCausalEventId || null, data.ceresCausalPhase || null, data.ceresCausalCue || null];
  };

  advanceTo(10);
  assert.deepEqual(stamp('helios_seam_miner'), ['ev_prospector_stakes_claim', 'hunt', 'reading_the_dark']);
  assert.deepEqual(stamp('helios_customs_patrol'), [null, null, null], 'customs is still on its beat');
  assert.match(livingWorkStatusText(bySlot('helios_seam_miner')), /^WORK · HUNT · READING THE DARK$/);

  // t=30: customs has flagged the hauler down, and its beat is replaced by a run at the hauler.
  advanceTo(30);
  assert.deepEqual(stamp('helios_customs_patrol'), ['ev_customs_pullover', 'flag_down', 'on_the_pin']);
  assert.deepEqual(stamp('helios_freight_hauler'), ['ev_customs_pullover', 'flag_down', 'on_the_pin']);
  const patrol = bySlot('helios_customs_patrol');
  const beatJobId = patrol.data.jobId;
  const routeIds = () => state.npcJobs.byId[patrol.data.jobId].job.route.map((node) => node.id);
  assert.ok(beatJobId, 'the patrol is job-owned');
  assert.deepEqual(routeIds(), [
    'causal:ev_customs_pullover:origin',
    'causal:ev_customs_pullover:subject',
  ], 'the patrol is closing on the hauler, not circling its beat');
  const live = owner._ceresCausal.active.find((link) => link.eventId === 'ev_customs_pullover');
  assert.equal(live.redirectedSlots.length, 1);

  // The lamp the catalog keeps for the hauler's wave-on would read as a tender in the hail table;
  // the phase-scoped means says what is true.
  advanceTo(100);
  assert.deepEqual(stamp('helios_freight_hauler'), ['ev_customs_pullover', 'wave_on', 'spine_wake']);
  const hail = createContactHailResponse(
    state,
    { kind: 'worker', targetId: bySlot('helios_freight_hauler').id },
    'status',
  );
  assert.match(JSON.stringify(hail), /INSPECTION DONE · RETURNING TO THE LANE/);
  assert.doesNotMatch(JSON.stringify(hail), /TENDER INBOUND/);

  // t=110: the pullover is over, customs is back on the very beat it left, and both hulls are clean.
  advanceTo(112);
  assert.deepEqual(stamp('helios_customs_patrol'), [null, null, null]);
  assert.deepEqual(stamp('helios_freight_hauler'), [null, null, null]);
  assert.equal(patrol.data.jobId, beatJobId, 'the patrol job id is the one it started with');
  assert.deepEqual(routeIds(), ['helios_spine_beat_a', 'helios_spine_beat_b'], 'and its route is the authored beat');
});

test('a hull shared by two live links keeps the cue of the one still running', () => {
  const { advanceTo, bySlot } = bootHelios();
  // The posture (55-150) and the jump (110-200) both fly the miner and the fence. When the posture
  // ends at 150 the jump is mid-phase; finishing one link must not blank the other's cue.
  advanceTo(152);
  for (const slotId of ['helios_seam_miner', 'helios_seam_fence']) {
    const data = bySlot(slotId).data;
    assert.equal(data.ceresCausalEventId, 'ev_claim_jump', `${slotId} still shows the running jump`);
    assert.equal(data.ceresCausalPhase, 'owner_returns');
    assert.equal(data.ceresCausalCue, 'stacking');
  }
});

test('a cycle closes with one Helios news line, waits the shared gap, then re-arms', () => {
  const { receipts, news, richSeam, deeds, headlines, state, advanceTo } = bootHelios();
  advanceTo(260);

  const complete = receipts.find((r) => r.kind === 'cycle_complete');
  assert.ok(complete, 'the four-link cycle resolves with no player input');
  assert.equal(complete.cycle, 1);
  assert.ok(Math.abs(complete.simTime - 200.1) < 0.05, `posture seeds at 110, the jump runs 110-200: ${complete.simTime}`);
  assert.ok(Math.abs(complete.nextEligibleAt - (complete.simTime + CERES_CAUSAL_CHAIN_CYCLE_GAP_S)) < 1e-6);

  const stories = news.filter((p) => p.kind === 'helios_claim_story');
  assert.equal(stories.length, 1, 'one cycle, one line');
  assert.equal(stories[0].channelId, 'news');
  assert.equal(stories[0].stationId, 'station_helios');
  assert.equal(stories[0].sectorId, HELIOS);
  assert.equal(stories[0].cycle, 1);
  assert.equal(stories[0].sourceRef, 'traffic:sector-causal-chain');
  assert.equal(stories[0].text, 'Helios customs pulls another hauler aside; the Sanctioned Claim argues over a stake.');
  assert.doesNotMatch(stories[0].text, /[a-z]_[a-z]|[a-z][A-Z]/, 'plain words, no internal ids');
  assert.doesNotMatch(stories[0].text, /loaded|cargo|manifest/i, 'the beat claims a stop, never a hold it cannot show');

  // And it reaches the flight news ticker, verbatim, with its provenance.
  const wired = headlines.filter((h) => h.kind === 'helios_claim_story');
  assert.equal(wired.length, 1, 'the ticker surfaces the Helios line once');
  assert.equal(wired[0].headline, stories[0].text);
  assert.equal(wired[0].stationId, 'station_helios');
  const logged = state.ui.marketNews.log.filter((row) => row.kind === 'helios_claim_story');
  assert.equal(logged.length, 1);
  assert.equal(logged[0].sourceRef, 'traffic:sector-causal-chain');
  assert.equal(news.filter((p) => p.kind === 'ceres_seam_story').length, 0, 'no Ceres line leaks out');

  const second = starts(receipts).filter((r) => r.cycle === 1);
  assert.ok(second.length >= 1, 'the chain re-arms after the gap');
  assert.equal(second[0].eventId, 'ev_prospector_stakes_claim');
  assert.ok(second[0].simTime - complete.simTime >= CERES_CAUSAL_CHAIN_CYCLE_GAP_S - 1e-6, 'the gap is the shared 45 s');

  // Ceres-only effects stay in Ceres: no rich-seam window, no station deed from a Ceres line.
  assert.equal(richSeam.length, 0);
  assert.equal(deeds.length, 0);
});

test('a customs link that loses a hull says the hauler went through unread', () => {
  const { owner, news, receipts, advanceTo, bySlot } = bootHelios();
  advanceTo(30);
  // Customs is lost mid-pullover: the link degrades (interrupt seeds) and the cycle still resolves.
  bySlot('helios_customs_patrol').alive = false;
  advanceTo(260);
  const pullover = receipts.filter((r) => r.eventId === 'ev_customs_pullover');
  assert.ok(pullover.some((r) => r.kind === 'event_interrupt'), 'the pullover is interrupted, not stuck');
  assert.equal(owner.getCeresCausalChainSnapshot().cycle >= 1, true, 'the cycle still closes');
  const story = news.find((p) => p.kind === 'helios_claim_story');
  assert.ok(story);
  assert.equal(story.text, 'Helios customs waves a hauler on unread; the Sanctioned Claim argues over a stake.');
});

test('the chain finds a Helios hull by the durable id the cast was minted with', () => {
  const { owner, state, advanceTo, bySlot } = bootHelios();
  advanceTo(2);
  for (const slotId of HELIOS_POCKET_ACTOR_SLOT_ORDER) {
    const entity = bySlot(slotId);
    assert.ok(entity.data.worldRecordId, `${slotId} carries a durable id`);
    assert.equal(
      owner._ceresCausalWorldRecordIdForSlot(slotId),
      entity.data.worldRecordId,
      `${slotId}: the chain's id for the slot is the id the cast was minted with`,
    );
    assert.equal(owner._ceresCausalSlotTerminallyGone(slotId), false, `${slotId} is alive, not terminal`);
  }
  // Once the world marks that record destroyed, the slot reads terminally gone in Helios exactly
  // as it does in Ceres.
  const recordId = bySlot('helios_customs_patrol').data.worldRecordId;
  state.world.records = { byId: { [recordId]: { id: recordId, alive: false, outcome: 'destroyed' } } };
  assert.equal(owner._ceresCausalSlotTerminallyGone('helios_customs_patrol'), true);
});

test('a Helios hull destroyed for good skips its link and never stalls the cycle', () => {
  const { owner, state, receipts, advanceTo, bySlot } = bootHelios();
  advanceTo(2);
  const patrol = bySlot('helios_customs_patrol');
  const recordId = patrol.data.worldRecordId;
  // This harness runs no world system, so the destroyed-for-good record is written the way the
  // world owner writes it on a kill.
  state.world.records = { byId: { [recordId]: { id: recordId, alive: false, outcome: 'destroyed' } } };
  patrol.alive = false;
  advanceTo(260);

  const skipped = receipts.find((r) => r.kind === 'event_interrupt' && r.eventId === 'ev_customs_pullover');
  assert.ok(skipped, 'the pullover is skipped, not waited on forever');
  assert.equal(skipped.outcome, 'skip_terminal_cast');
  assert.ok(receipts.some((r) => r.kind === 'cycle_complete'), 'the remaining links still close the cycle');
  assert.ok(owner.getCeresCausalChainSnapshot().cycle >= 1);
  assert.equal(starts(receipts).some((r) => r.eventId === 'ev_customs_pullover'), false,
    'a link with no customs hull never starts');
});

test('entering any other sector resets the Helios chain; the Ceres chain still arms on its own', () => {
  // Hard path: leave Helios the ordinary way and arrive in Pallas. fh2-u-lived-in-events gave
  // Pallas its own lived-in chain, so the new rule is: the Helios ledger dies on entry, both
  // live links abort cleanly, and Pallas arms its own ledger but starts nothing until its
  // 90 s calm window has passed.
  {
    const { owner, bus, state, receipts, advanceTo } = bootHelios();
    advanceTo(60);
    assert.equal(owner.getCeresCausalChainSnapshot().activeCount, 2, 'two links live before the jump');
    bus.emit('sector:exit', { sectorId: HELIOS });
    state.world.currentSectorId = PALLAS_ACTIVITY_SECTOR_ID;
    bus.emit('sector:enter', {
      sectorId: PALLAS_ACTIVITY_SECTOR_ID,
      sector: SECTORS.find((sector) => sector.id === PALLAS_ACTIVITY_SECTOR_ID),
    });
    assert.equal(owner.getCeresCausalChainSnapshot().sectorId, PALLAS_ACTIVITY_SECTOR_ID,
      'no Helios ledger outlives the sector; Pallas arms its own');
    assert.equal(receipts.filter((r) => r.kind === 'abort').length, 2, 'both live links aborted cleanly');
    advanceTo(120);
    const snap = owner.getCeresCausalChainSnapshot();
    assert.equal(snap.sectorId, PALLAS_ACTIVITY_SECTOR_ID);
    assert.equal(snap.activeCount, 0, 'and Pallas starts nothing inside its calm window');
  }

  // Continuous path: a no-teleport handoff never runs the hard-enter cleanup. The first tick spent
  // in the other sector retires the ledger and wipes the stamps off the Helios hulls it left.
  {
    const { owner, state, receipts, advanceTo, bySlot } = bootHelios();
    advanceTo(60);
    const miner = bySlot('helios_seam_miner');
    assert.ok(miner.data.ceresCausalEventId, 'the miner is mid-beat');
    state.world.currentSectorId = PALLAS_ACTIVITY_SECTOR_ID;
    advanceTo(62);
    const snap = owner.getCeresCausalChainSnapshot();
    assert.equal(snap.sectorId, PALLAS_ACTIVITY_SECTOR_ID, 'the Helios ledger retired on the first Pallas tick');
    assert.equal(snap.activeCount, 0, 'Pallas is still inside its calm window');
    assert.ok(receipts.some((r) => r.kind === 'abort' && r.reason === 'wrong_sector'));
    assert.equal(miner.data.ceresCausalEventId, undefined, 'the stamp is gone with the ledger');
    assert.equal(starts(receipts).length, 3, 'nothing new started in the wrong sector');
  }

  // Ensure: only a sector with a row can arm; a ledger from another row is torn down first.
  {
    const { owner, state, receipts, advanceTo } = bootHelios();
    advanceTo(30);
    state.world.currentSectorId = 'sector_nowhere_belt';
    assert.equal(owner._ensureCeresCausalChain('test'), null);
    assert.equal(owner.getCeresCausalChainSnapshot(), null);

    advanceTo(31);
    state.world.currentSectorId = HELIOS;
    assert.equal(owner._ensureCeresCausalChain('test').sectorId, HELIOS);
    state.world.currentSectorId = CERES_ACTIVITY_SECTOR_ID;
    const ceresLedger = owner._ensureCeresCausalChain('test');
    assert.equal(ceresLedger.sectorId, CERES_ACTIVITY_SECTOR_ID);
    assert.equal(ceresLedger.schema, CERES_CAUSAL_CHAIN_SCHEMA, 'Ceres keeps its own schema');
    assert.equal(ceresLedger.active.length, 0, 'a fresh Ceres ledger, not Helios links under a Ceres name');
    assert.ok(receipts.some((r) => r.kind === 'chain_ready' && r.sectorId === CERES_ACTIVITY_SECTOR_ID
      && r.schema === CERES_CAUSAL_CHAIN_SCHEMA));
  }
});

// ── Tethys Junction, "the quiet handoff" ─────────────────────────────────────────────────────────
// Third chain row: five catalog events strung across the junction's authored cast so one Tethys
// afternoon reads as the catalog's own causal story — the queue holds, the watch passes its pin,
// the handoff slips through the hole that opens, the runner bolts and dumps, and the day's coda
// is a small hull looking at the yard the law's work ends up in.

test('the Tethys chain is a registered table row: five catalog events, none borrowed from another story', () => {
  const tethys = SECTOR_CAUSAL_CHAINS.get(TETHYS);
  assert.ok(tethys, 'Tethys has a chain row');
  assert.equal(tethys.chain, TETHYS_CAUSAL_CHAIN);
  assert.equal(tethys.schema, SECTOR_SCHEMA);
  assert.equal(SECTOR_CAUSAL_CHAIN_DEFS[TETHYS].chain, TETHYS_CAUSAL_CHAIN);
  assert.equal(tethys.maxConcurrent, CERES_CAUSAL_CHAIN_MAX_CONCURRENT);
  assert.equal(tethys.cycleGapS, CERES_CAUSAL_CHAIN_CYCLE_GAP_S);

  const taken = new Set([
    ...CERES_CAUSAL_CHAIN.map((link) => link.id),
    ...HELIOS_CAUSAL_CHAIN.map((link) => link.id),
  ]);
  const ids = TETHYS_CAUSAL_CHAIN.map((link) => link.id);
  assert.equal(new Set(ids).size, ids.length, 'unique link ids');
  for (const id of ids) assert.equal(taken.has(id), false, `${id} is not Ceres or Helios's`);
});

test('every Tethys link is the catalog event it names: phases, durations, and signals verbatim', () => {
  const catalog = loadCatalog();
  const categories = new Set();
  for (const link of TETHYS_CAUSAL_CHAIN) {
    const event = catalog.get(link.id);
    assert.ok(event, `${link.id} exists in the microevent catalog`);
    categories.add(event.category);
    assert.deepEqual(
      link.phases.map((phase) => phase.name),
      event.phases.map((phase) => phase.name),
      `${link.id} keeps the catalog's phase names`,
    );
    assert.deepEqual(
      link.phases.map((phase) => phase.durationS),
      event.phases.map((phase) => phase.durationS),
      `${link.id} keeps the catalog's phase durations`,
    );
    link.phases.forEach((phase, index) => {
      const signals = event.phases[index].signals || [];
      if (signals.length === 0) assert.equal(phase.cue, null, `${link.id}/${phase.name} has no cue`);
      else assert.ok(signals.includes(phase.cue), `${link.id}/${phase.name} cue ${phase.cue} is a catalog signal`);
    });
  }
  assert.ok(categories.size >= 3, 'the story spans categories: logistics, law, crime, civilian');
});

test('the Tethys links ride authored hulls and every requirement is planted by an earlier link', () => {
  const tethysSlots = new Set(TETHYS_POCKET_ACTOR_SLOT_ORDER);
  const planted = new Set();
  const used = new Set();
  for (const link of TETHYS_CAUSAL_CHAIN) {
    for (const slotId of link.actorSlots) {
      assert.ok(tethysSlots.has(slotId), `${link.id} binds a real Tethys slot: ${slotId}`);
      used.add(slotId);
    }
    for (const hint of link.jobHints) {
      assert.ok(link.actorSlots.includes(hint.actorSlotId), `${link.id} hint actor is a link actor`);
      if (hint.subjectSlotId) assert.ok(link.actorSlots.includes(hint.subjectSlotId));
      for (const phaseName of hint.phases) {
        assert.ok(link.phases.some((phase) => phase.name === phaseName), `${link.id} hint phase ${phaseName}`);
      }
    }
    assert.ok(link.phases.some((phase) => phase.name === link.seedAtPhase), `${link.id} seeds at a real phase`);
    for (const need of link.requires) assert.ok(planted.has(need), `${link.id} requires ${need}, planted earlier`);
    for (const seed of link.seeds) planted.add(seed);
    for (const seed of link.interruptSeeds) planted.add(seed);
  }
  assert.equal(used.size, 6, 'six authored hulls take part across the five links');

  // The cast sits where the fiction says: the handoff pair live at the Quiet Cache, the law and
  // the queue at the customs gate.
  const cache = activityPocketById('tethys_quiet_cache');
  const queue = activityPocketById('tethys_checkpoint_queue');
  const inPocket = (pocket, slotId) => pocket.actorSlots.some((slot) => slot.id === slotId);
  assert.ok(inPocket(cache, 'tethys_quiet_runner') && inPocket(cache, 'tethys_quiet_keeper'));
  assert.ok(inPocket(queue, 'tethys_toll_hauler') && inPocket(queue, 'tethys_customs_patrol'));
});

test('seed 4242: entering Tethys stages the chain in authored order, capped at two live links', () => {
  const { receipts, advanceTo, owner } = bootTethys();
  advanceTo(300);

  const started = starts(receipts);
  const ids = started.map((r) => r.eventId);
  assert.deepEqual(ids.slice(0, 5), [
    'ev_tanker_holds_for_berth',
    'ev_patrol_shift_change',
    'ev_criminal_handoff',
    'ev_smuggler_breaks',
    'ev_observation_stop',
  ], 'the five links open in authored order (cycle one may re-arm inside the window)');
  assert.ok(started[0].simTime < 0.1, 'the queue opens the moment the sector arms');
  for (const r of receipts) {
    assert.equal(r.sectorId, TETHYS, 'every receipt names Tethys');
    assert.equal(r.schema, SECTOR_SCHEMA);
    assert.ok(r.activeCount <= CERES_CAUSAL_CHAIN_MAX_CONCURRENT, `cap respected at ${r.simTime}: ${r.activeCount}`);
  }
  assert.ok(receipts.some((r) => r.activeCount === 2), 'the cap is actually used: two links overlap');
  const snap = owner.getCeresCausalChainSnapshot();
  assert.equal(snap.sectorId, TETHYS);
});

test('seed 4242: the shift change flies the relief to the beat corner, then restores both beats', () => {
  const { advanceTo, bySlot, state } = bootTethys();
  const stamp = (slotId) => {
    const entity = bySlot(slotId);
    const data = entity && entity.data || {};
    return [data.ceresCausalEventId || null, data.ceresCausalPhase || null, data.ceresCausalCue || null];
  };
  const laneJob = bySlot('tethys_lane_patrol');
  const beatJobId = laneJob.data.jobId;
  const routeIds = () => state.npcJobs.byId[laneJob.data.jobId].job.route.map((node) => node.id);

  // t≈80: the berth cleared at 60 and the watch change is mid-flight — the lane patrol is
  // closing on the gate patrol's corner, not walking its lane.
  advanceTo(80);
  assert.deepEqual(stamp('tethys_toll_hauler'), ['ev_tanker_holds_for_berth', 'approach', 'stacking']);
  assert.deepEqual(stamp('tethys_lane_patrol'), ['ev_patrol_shift_change', 'relief_inbound', 'clean_burn']);
  assert.deepEqual(routeIds(), [
    'causal:ev_patrol_shift_change:origin',
    'causal:ev_patrol_shift_change:subject',
  ], 'the relief is closing on the gate patrol');

  // t≈121: the pin passed (the link completes ≈118) and both hulls are back on their authored
  // beats, unstamped — before the runner's bolt re-stamps the lane patrol at ≈125.
  advanceTo(121);
  assert.deepEqual(stamp('tethys_lane_patrol'), [null, null, null]);
  assert.deepEqual(stamp('tethys_customs_patrol'), [null, null, null]);
  assert.equal(laneJob.data.jobId, beatJobId, 'the lane patrol keeps its authored job id');
});

test('seed 4242: the swap drops three real pickups in the gap; the jettison sprays three off the runner', () => {
  const { receipts, advanceTo, bySlot, pickups } = bootTethys();

  // The handoff's swap enters ≈125 s: the keeper closes on the runner and the three pieces land.
  advanceTo(140);
  const swap = receipts.find((r) => r.kind === 'phase' && r.eventId === 'ev_criminal_handoff');
  assert.ok(swap, 'the handoff ran its phases');
  const dropped = pickups('tethysHandoff');
  assert.equal(dropped.length, 3, 'three pieces of contraband ride the gap');
  for (const piece of dropped) {
    assert.equal(piece.data.legality, 'contraband', 'the take is evidence, not clean freight');
    assert.equal(piece.data.commodityId, 'cmdty_stolen_goods');
  }
  const runner = bySlot('tethys_quiet_runner');
  const keeper = bySlot('tethys_quiet_keeper');
  for (const piece of dropped) {
    const dRunner = Math.hypot(piece.pos.x - runner.pos.x, piece.pos.z - runner.pos.z);
    const dKeeper = Math.hypot(piece.pos.x - keeper.pos.x, piece.pos.z - keeper.pos.z);
    // 1261921245: the three pieces land spaced across the whole gap (drift +
    // perpendicular jitter in trafficCausalChainOps), so the middle piece sits
    // near the gap centre, not within 40 wu of a hull. It still lies in the gap:
    // on the runner->keeper segment, or close to a hull.
    const gx = keeper.pos.x - runner.pos.x, gz = keeper.pos.z - runner.pos.z;
    const gap2 = gx * gx + gz * gz || 1;
    const t = ((piece.pos.x - runner.pos.x) * gx + (piece.pos.z - runner.pos.z) * gz) / gap2;
    const perp = Math.abs((piece.pos.x - runner.pos.x) * gz - (piece.pos.z - runner.pos.z) * gx) / Math.sqrt(gap2);
    assert.ok(Math.min(dRunner, dKeeper) < 40 || (t >= -0.05 && t <= 1.05 && perp < 30),
      `the piece lies in the meet gap (min ${Math.min(dRunner, dKeeper).toFixed(1)} wu, t=${t.toFixed(2)}, perp=${perp.toFixed(1)} wu)`);
  }

  // The jettison enters ≈163 s: three pieces off the runner's tail.
  advanceTo(175);
  const sprayed = pickups('tethysJettison');
  assert.equal(sprayed.length, 3, 'the runner shed three pieces');
  for (const piece of sprayed) {
    assert.equal(piece.data.legality, 'contraband');
    assert.ok(Number.isFinite(piece.data.despawnAt), 'TTL-bounded evidence');
  }
});

test('seed 4242: the chain lamps never claim a failure or a law lock the hull does not have', () => {
  const { advanceTo, bySlot, state } = bootTethys();
  const hail = (slotId) => JSON.stringify(createContactHailResponse(
    state,
    { kind: 'worker', targetId: bySlot(slotId).id },
    'status',
  ));

  // The queueing hauler carries the patrol's pin cue but is not under a law lock, and its
  // cleared spine wake is no tender callout.
  advanceTo(10);
  assert.match(hail('tethys_toll_hauler'), /HOLDING FOR BERTH · QUEUE AHEAD/);
  assert.doesNotMatch(hail('tethys_toll_hauler'), /LAW LOCK|TENDER INBOUND/);
  advanceTo(65);
  assert.match(hail('tethys_toll_hauler'), /BERTH CLEARED · RUNNING IN/);
  assert.doesNotMatch(hail('tethys_toll_hauler'), /TENDER INBOUND/);

  // The bolting runner's clean burn is a flight, not a transit.
  advanceTo(130);
  assert.match(hail('tethys_quiet_runner'), /RUNNER BOLTING · PURSUIT FORMING/);
  assert.doesNotMatch(hail('tethys_quiet_runner'), /CLEAN TRANSIT BURN/);
});

test('a Tethys cycle closes with one news line on the customs station, then re-arms', () => {
  const { receipts, news, headlines, advanceTo, state } = bootTethys();
  advanceTo(300);

  const complete = receipts.find((r) => r.kind === 'cycle_complete');
  assert.ok(complete, 'the five-link cycle resolves with no player input');
  assert.equal(complete.cycle, 1);
  assert.ok(Math.abs(complete.nextEligibleAt - (complete.simTime + CERES_CAUSAL_CHAIN_CYCLE_GAP_S)) < 1e-6);

  const stories = news.filter((p) => p.kind === 'tethys_quiet_handoff');
  assert.equal(stories.length, 1, 'one cycle, one line');
  assert.equal(stories[0].stationId, 'station_customs');
  assert.equal(stories[0].sectorId, TETHYS);
  assert.equal(stories[0].sourceRef, 'traffic:sector-causal-chain');
  assert.equal(stories[0].text,
    'Tethys customs logs another tense watch; the Quiet Cache keeps its own hours.');
  assert.doesNotMatch(stories[0].text, /[a-z]_[a-z]|[a-z][A-Z]/, 'plain words, no internal ids');

  const wired = headlines.filter((h) => h.kind === 'tethys_quiet_handoff');
  assert.equal(wired.length, 1, 'the ticker surfaces the Tethys line once');
  assert.equal(wired[0].headline, stories[0].text);
  const logged = state.ui.marketNews.log.filter((row) => row.kind === 'tethys_quiet_handoff');
  assert.equal(logged.length, 1);
  assert.equal(news.filter((p) => p.kind === 'helios_claim_story').length, 0, 'no Helios line leaks out');

  const second = starts(receipts).filter((r) => r.cycle === 1);
  assert.ok(second.length >= 1, 'the chain re-arms after the gap');
  assert.equal(second[0].eventId, 'ev_tanker_holds_for_berth');
});

// ── Vesta Forge, "the feedstock day" ────────────────────────────────────────────────────────────
// Fourth chain row: four catalog events strung across the foundry's eight authored hulls so one
// Vesta afternoon reads as the zone copy always promised — ore haulers crossing the junction,
// the molten half of the crossing under escort, the yard taking five while the law is busy, and
// the dead freighter getting stripped in the gap. One seed opens the cycle; both middles share
// the cap; the last link waits on both middles' seeds, the catalog's "time crimes to when the
// law looks away" made literal.

test('the Vesta chain is a registered table row: four catalog events, none borrowed from another story', () => {
  const vesta = SECTOR_CAUSAL_CHAINS.get(VESTA);
  assert.ok(vesta, 'Vesta has a chain row');
  assert.equal(vesta.chain, VESTA_CAUSAL_CHAIN);
  assert.equal(vesta.schema, SECTOR_SCHEMA);
  assert.equal(SECTOR_CAUSAL_CHAIN_DEFS[VESTA].chain, VESTA_CAUSAL_CHAIN);
  assert.equal(vesta.maxConcurrent, CERES_CAUSAL_CHAIN_MAX_CONCURRENT);
  assert.equal(vesta.cycleGapS, CERES_CAUSAL_CHAIN_CYCLE_GAP_S);

  const taken = new Set([
    ...CERES_CAUSAL_CHAIN.map((link) => link.id),
    ...HELIOS_CAUSAL_CHAIN.map((link) => link.id),
    ...TETHYS_CAUSAL_CHAIN.map((link) => link.id),
  ]);
  const ids = VESTA_CAUSAL_CHAIN.map((link) => link.id);
  assert.equal(new Set(ids).size, ids.length, 'unique link ids');
  for (const id of ids) assert.equal(taken.has(id), false, `${id} is not another sector's story`);
});

test('every Vesta link is the catalog event it names: phases, durations, and signals verbatim', () => {
  const catalog = loadCatalog();
  const categories = new Set();
  for (const link of VESTA_CAUSAL_CHAIN) {
    const event = catalog.get(link.id);
    assert.ok(event, `${link.id} exists in the microevent catalog`);
    categories.add(event.category);
    assert.deepEqual(
      link.phases.map((phase) => phase.name),
      event.phases.map((phase) => phase.name),
      `${link.id} keeps the catalog's phase names`,
    );
    assert.deepEqual(
      link.phases.map((phase) => phase.durationS),
      event.phases.map((phase) => phase.durationS),
      `${link.id} keeps the catalog's phase durations`,
    );
    link.phases.forEach((phase, index) => {
      const signals = event.phases[index].signals || [];
      if (signals.length === 0) assert.equal(phase.cue, null, `${link.id}/${phase.name} has no cue`);
      else assert.ok(signals.includes(phase.cue), `${link.id}/${phase.name} cue ${phase.cue} is a catalog signal`);
    });
  }
  assert.deepEqual([...categories].sort(), ['civilian', 'crime', 'law', 'logistics']);
});

test('the Vesta links ride authored hulls and every requirement is planted by an earlier link', () => {
  const vestaSlots = new Set(VESTA_POCKET_ACTOR_SLOT_ORDER);
  const planted = new Set();
  const used = new Set();
  for (const link of VESTA_CAUSAL_CHAIN) {
    for (const slotId of link.actorSlots) {
      assert.ok(vestaSlots.has(slotId), `${link.id} binds a real Vesta slot: ${slotId}`);
      used.add(slotId);
    }
    for (const hint of link.jobHints) {
      assert.ok(link.actorSlots.includes(hint.actorSlotId), `${link.id} hint actor is a link actor`);
      if (hint.subjectSlotId) assert.ok(link.actorSlots.includes(hint.subjectSlotId));
      for (const phaseName of hint.phases) {
        assert.ok(link.phases.some((phase) => phase.name === phaseName), `${link.id} hint phase ${phaseName}`);
      }
    }
    assert.ok(link.phases.some((phase) => phase.name === link.seedAtPhase), `${link.id} seeds at a real phase`);
    for (const need of link.requires) assert.ok(planted.has(need), `${link.id} requires ${need}, planted earlier`);
    for (const seed of link.seeds) planted.add(seed);
    for (const seed of link.interruptSeeds) planted.add(seed);
  }
  assert.equal(used.size, 8, 'all eight authored hulls take part across the four links');

  // The cast sits where the fiction says: the junction pair are the sector's two runs, the law
  // walks the foundry approach, the break is the seam crew plus the relay tender, and the swarm
  // is the two cutters already authored on the dead freighter's drift.
  const seam = activityPocketById('vesta_feedstock_seam');
  const haul = activityPocketById('vesta_forge_haul');
  const drift = activityPocketById('vesta_derelict_drift');
  const relay = activityPocketById('vesta_slag_relay');
  const inPocket = (pocket, slotId) => pocket.actorSlots.some((slot) => slot.id === slotId);
  assert.ok(inPocket(seam, 'vesta_seam_miner') && inPocket(seam, 'vesta_seam_surveyor'));
  assert.ok(inPocket(haul, 'vesta_forge_hauler') && inPocket(haul, 'vesta_forge_patrol'));
  assert.ok(inPocket(drift, 'vesta_drift_cutter') && inPocket(drift, 'vesta_drift_prowler'));
  assert.ok(inPocket(relay, 'vesta_relay_tender') && inPocket(relay, 'vesta_slag_runner'));
});

test('seed 4242: entering Vesta stages the chain in authored order, capped at two live links', () => {
  const { receipts, advanceTo, owner } = bootVesta();
  advanceTo(200);

  const started = starts(receipts);
  const ids = started.map((r) => r.eventId);
  assert.deepEqual(ids.slice(0, 4), [
    'ev_haulers_rendezvous',
    'ev_hazmat_escort',
    'ev_yard_break',
    'ev_scavengers_at_fresh_wreck',
  ], 'the four links open in authored order (the cycle may re-arm inside the window)');
  assert.ok(started[0].simTime < 0.1, 'the junction opens the moment the sector arms');
  for (const r of receipts) {
    assert.equal(r.sectorId, VESTA, 'every receipt names Vesta');
    assert.equal(r.schema, SECTOR_SCHEMA);
    assert.ok(r.activeCount <= CERES_CAUSAL_CHAIN_MAX_CONCURRENT, `cap respected at ${r.simTime}: ${r.activeCount}`);
  }
  assert.ok(receipts.some((r) => r.activeCount === 2), 'the cap is actually used: two links overlap');
  const snap = owner.getCeresCausalChainSnapshot();
  assert.equal(snap.sectorId, VESTA);
});

test('seed 4242: the escort takes the runner\'s flank while the break gathers the seam crew', () => {
  const { advanceTo, bySlot, state } = bootVesta();
  const stamp = (slotId) => {
    const entity = bySlot(slotId);
    const data = entity && entity.data || {};
    return [data.ceresCausalEventId || null, data.ceresCausalPhase || null, data.ceresCausalCue || null];
  };
  const routeIds = (slotId) => {
    const entity = bySlot(slotId);
    const job = entity && entity.data.jobId && state.npcJobs.byId[entity.data.jobId];
    return job ? job.job.route.map((node) => node.id) : null;
  };
  const patrolJobId = bySlot('vesta_forge_patrol').data.jobId;
  const minerJobId = bySlot('vesta_seam_miner').data.jobId;

  // t≈30: the rendezvous holds its park — the hauler is mid-swap window, nobody is law-locked.
  advanceTo(30);
  assert.deepEqual(stamp('vesta_forge_hauler'), ['ev_haulers_rendezvous', 'park', 'on_the_pin']);
  assert.deepEqual(stamp('vesta_forge_patrol'), [null, null, null], 'the law has not moved yet');

  // t≈40: the escort joined at the swap window — the patrol is closing the runner's flank, and
  // the runner wears the later link's lamp while its rendezvous redirect still flies.
  advanceTo(40);
  assert.deepEqual(stamp('vesta_forge_patrol'), ['ev_hazmat_escort', 'join', 'on_the_pin']);
  assert.deepEqual(stamp('vesta_slag_runner'), ['ev_hazmat_escort', 'join', 'on_the_pin'],
    'a hull shared by two live links wears the running lamp');
  assert.deepEqual(routeIds('vesta_forge_patrol'), [
    'causal:ev_hazmat_escort:origin',
    'causal:ev_hazmat_escort:subject',
  ], 'the patrol is closing on the runner, not walking its beat');
  assert.deepEqual(routeIds('vesta_slag_runner'), [
    'causal:ev_haulers_rendezvous:origin',
    'causal:ev_haulers_rendezvous:subject',
  ], 'the runner is still finishing the junction crossing');

  // t≈100: the escort is in transit and the break is mid-huddle — both seam hulls left their
  // marks to gather on each other (the catalog's no-locker fallback), and the tender takes
  // the same five on its relay leg.
  advanceTo(100);
  assert.deepEqual(stamp('vesta_forge_patrol'), ['ev_hazmat_escort', 'transit', 'on_the_pin']);
  assert.deepEqual(stamp('vesta_seam_miner'), ['ev_yard_break', 'huddle', 'on_the_pin']);
  assert.deepEqual(stamp('vesta_seam_surveyor'), ['ev_yard_break', 'huddle', 'on_the_pin']);
  assert.deepEqual(stamp('vesta_relay_tender'), ['ev_yard_break', 'huddle', 'on_the_pin']);
  assert.deepEqual(routeIds('vesta_seam_miner'), [
    'causal:ev_yard_break:origin',
    'causal:ev_yard_break:subject',
  ], 'the miner left the ore face for the huddle');
  assert.deepEqual(routeIds('vesta_seam_surveyor'), [
    'causal:ev_yard_break:origin',
    'causal:ev_yard_break:subject',
  ], 'the surveyor left its scan line for the huddle');

  // t≈140: the escort handed off and the cutters are mid-strip; the break is relighting.
  advanceTo(140);
  assert.deepEqual(stamp('vesta_drift_cutter'), ['ev_scavengers_at_fresh_wreck', 'strip', 'picking_the_bones']);
  assert.deepEqual(stamp('vesta_drift_prowler'), ['ev_scavengers_at_fresh_wreck', 'strip', 'picking_the_bones']);
  assert.deepEqual(stamp('vesta_seam_miner'), ['ev_yard_break', 'back_to_it', 'spine_wake']);

  // t≈182: the scatter bolts the cutters while the law — never stamped, never wearing a salvage
  // lamp — is back on its authored beat.
  advanceTo(182);
  assert.deepEqual(stamp('vesta_drift_cutter'), ['ev_scavengers_at_fresh_wreck', 'scatter', 'breaking_the_pattern']);
  assert.deepEqual(stamp('vesta_forge_patrol'), [null, null, null],
    'the patrol plays the law by its presence, not by a stamp');

  // t≈196: the day is over — every stamp cleared and every redirected hull got its job back.
  advanceTo(196);
  for (const slotId of VESTA_POCKET_ACTOR_SLOT_ORDER) {
    assert.deepEqual(stamp(slotId), [null, null, null], `${slotId} is clean after the cycle`);
  }
  assert.equal(bySlot('vesta_forge_patrol').data.jobId, patrolJobId, 'the patrol kept its authored job id');
  assert.equal(bySlot('vesta_seam_miner').data.jobId, minerJobId, 'the miner kept its authored job id');
});

test('seed 4242: the chain lamps never claim a lock, a failure, or a tender the hull does not have', () => {
  const { advanceTo, bySlot, state } = bootVesta();
  const hail = (slotId) => JSON.stringify(createContactHailResponse(
    state,
    { kind: 'worker', targetId: bySlot(slotId).id },
    'status',
  ));

  // The park lamp is the catalog's pin, but the hold is a trade, not a law lock.
  advanceTo(30);
  assert.match(hail('vesta_forge_hauler'), /HELD FOR THE TRADE · RUNNING LIGHTS ONLY/);
  assert.doesNotMatch(hail('vesta_forge_hauler'), /LAW LOCK/);

  // The flank pin is an escort slot, not a pullover; the huddle's pin is a break, not a lock.
  advanceTo(100);
  assert.match(hail('vesta_forge_patrol'), /UNDER ESCORT · GIVE ROOM/);
  assert.doesNotMatch(hail('vesta_forge_patrol'), /LAW LOCK/);
  assert.match(hail('vesta_seam_miner'), /TOOLS DOWN · SHIFT BREAK AT THE YARD/);
  assert.doesNotMatch(hail('vesta_seam_miner'), /LAW LOCK/);

  // The relight's spine wake is a return to work; the tender was never inbound.
  advanceTo(140);
  assert.match(hail('vesta_seam_miner'), /BACK ON TOOLS · WORK RESUMING/);
  assert.doesNotMatch(hail('vesta_seam_miner'), /TENDER INBOUND/);

  // The scatter's broken pattern is guilt, not a failing drive.
  advanceTo(182);
  assert.match(hail('vesta_drift_cutter'), /LAW CONTACT · SCATTERING OFF THE FACE/);
  assert.doesNotMatch(hail('vesta_drift_cutter'), /DRIVE FAILING/);
});

test('a Vesta cycle closes with one foundry news line, then re-arms', () => {
  const { receipts, news, headlines, advanceTo, state } = bootVesta();
  advanceTo(260);

  const complete = receipts.find((r) => r.kind === 'cycle_complete');
  assert.ok(complete, 'the four-link cycle resolves with no player input');
  assert.equal(complete.cycle, 1);
  assert.ok(Math.abs(complete.simTime - 192.1) < 0.1,
    `the swarm ends the day at ~192 s: ${complete.simTime}`);
  assert.ok(Math.abs(complete.nextEligibleAt - (complete.simTime + CERES_CAUSAL_CHAIN_CYCLE_GAP_S)) < 1e-6);

  const stories = news.filter((p) => p.kind === 'vesta_feedstock_day');
  assert.equal(stories.length, 1, 'one cycle, one line');
  assert.equal(stories[0].channelId, 'news');
  assert.equal(stories[0].stationId, 'station_forge');
  assert.equal(stories[0].sectorId, VESTA);
  assert.equal(stories[0].cycle, 1);
  assert.equal(stories[0].sourceRef, 'traffic:sector-causal-chain');
  assert.equal(stories[0].text,
    'Vesta haulers swapped the junction and the slag ran out under escort; cutters swarmed the dead freighter while the yard broke.');
  assert.doesNotMatch(stories[0].text, /[a-z]_[a-z]|[a-z][A-Z]/, 'plain words, no internal ids');

  const wired = headlines.filter((h) => h.kind === 'vesta_feedstock_day');
  assert.equal(wired.length, 1, 'the ticker surfaces the Vesta line once');
  assert.equal(wired[0].headline, stories[0].text);
  const logged = state.ui.marketNews.log.filter((row) => row.kind === 'vesta_feedstock_day');
  assert.equal(logged.length, 1);
  assert.equal(news.filter((p) => p.kind === 'helios_claim_story').length, 0, 'no Helios line leaks out');
  assert.equal(news.filter((p) => p.kind === 'tethys_quiet_handoff').length, 0, 'no Tethys line leaks out');

  const second = starts(receipts).filter((r) => r.cycle === 1);
  assert.ok(second.length >= 1, 'the chain re-arms after the gap');
  assert.equal(second[0].eventId, 'ev_haulers_rendezvous');
  assert.ok(second[0].simTime - complete.simTime >= CERES_CAUSAL_CHAIN_CYCLE_GAP_S - 1e-6,
    'the gap is the shared 45 s');
});

test('a cutter lost in the swoop keeps the pile-on off the foundry news line', () => {
  const { receipts, news, advanceTo, bySlot } = bootVesta();
  // The swarm is mid-swoop (~125-137); losing a cutter now interrupts the link before its seed
  // phase, so drift_swarmed is never planted and the day reads honest.
  advanceTo(126);
  bySlot('vesta_drift_cutter').alive = false;
  advanceTo(300);

  const swarm = receipts.filter((r) => r.eventId === 'ev_scavengers_at_fresh_wreck');
  assert.ok(swarm.some((r) => r.kind === 'event_interrupt'), 'the swarm is interrupted, not stuck');
  assert.equal(
    swarm.some((r) => Array.isArray(r.seeded) && r.seeded.includes('drift_swarmed')),
    false,
    'the face was never reached: no drift_swarmed seed plants on the fallback path',
  );
  assert.ok(receipts.some((r) => r.kind === 'cycle_complete'), 'the cycle still resolves');
  const story = news.find((p) => p.kind === 'vesta_feedstock_day');
  assert.ok(story);
  assert.equal(story.text,
    'Vesta haulers swapped the junction and the slag ran out under escort; the yard took its break on schedule.');
});
