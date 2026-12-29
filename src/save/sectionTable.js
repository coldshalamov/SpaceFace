// The one ordered table of save slot sections. The order here IS the envelope key order, and the
// checksum is insertion-order sensitive, so this order is the byte layout of every saved file: do not
// reorder, and add new sections with registerSaveSection({ after: "<key>" }) beside their owner.
//
// The save owner reads each section once before yielding. Phase labels are for tools.
import { captureRunIds, validRunIds } from '../core/runIdentity.js';
import { migrateEntropy, validateEntropy } from './sectionRegistry.js';
import { serializeCombatState } from '../combat/persistence.js';
import { captureIndustrialDisasters, restoreIndustrialDisasters } from '../features/industrialDisasters/saveAdapter.js';
import { rigWorkshopSavePlanEntry, restoreRigWorkshopSaveSlot } from '../features/rigWorkshop/integration.js';
import { shipbreakingYardSavePlanEntry, restoreShipbreakingYardSteps } from '../features/shipbreakingYard/save.js';
import { serializeShipLedgerBoard, deserializeShipLedgerBoard, revalidateShipLedgerBoard } from '../systems/shipLedger.js';
import { sharedSaveSectionRegistry } from './registry.js';

let registered = false;

// FND-LIFE-64 shape validators: a corrupt pirate section refuses the whole load
// as invalid_<key> (registry.js prepareSaveSections) instead of half-restoring a
// deal at a guessed price. Absent (null/undefined) is an older slot — fresh bag.
// Numeric fields that always ride a live record must be finite numbers here —
// null, strings and missing values are resealed corruption, not a deal to guess
// at. Null admission survives only where a legit producer writes it: crew
// lastPaidAt/grudgeAt (JSON encodes -Infinity as null) and brakeSince (null
// whenever the brake is up). Conditionally-written disengage windows
// (disengagedAt/until/offerUntil) may be absent on a pending nerve record but
// never null or non-finite when present.
function isPlainBag(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value) {
  return Number.isFinite(value);
}

function finiteOrAbsent(value) {
  return value === undefined || Number.isFinite(value);
}

function finiteOrNull(value) {
  return value == null || Number.isFinite(value);
}

function validIdList(value) {
  return value == null
    || (Array.isArray(value) && value.every((id) => typeof id === 'number' || typeof id === 'string'));
}

function validPirateParley(value) {
  if (value == null) return true;
  if (!isPlainBag(value)) return false;
  if (value.squads != null && !isPlainBag(value.squads)) return false;
  if (value.crews != null && !isPlainBag(value.crews)) return false;
  for (const rec of Object.values(value.squads || {})) {
    if (!isPlainBag(rec)) return false;
    if (!validIdList(rec.memberIds)) return false;
    if (!['startedAt', 'demandAt', 'deadlineAt', 'breakOffUntil', 'scoopUntil', 'bribeValue', 'bribeUnits', 'bribeExtension']
      .every((field) => finite(rec[field]))) return false;
    if (!(rec.brakeSince == null || finite(rec.brakeSince))) return false;
    if (typeof rec.phase !== 'string') return false;
    if (typeof rec.resolved !== 'boolean') return false;
    if (rec.demand != null && (!isPlainBag(rec.demand) || !finite(rec.demand.amount))) return false;
    if (rec.demand != null && rec.demand.qty != null && !finite(rec.demand.qty)) return false;
    if (rec.tithe != null && (!isPlainBag(rec.tithe) || !finite(rec.tithe.qty))) return false;
  }
  for (const mem of Object.values(value.crews || {})) {
    if (!isPlainBag(mem)) return false;
    if (!['paid', 'consecutivePays'].every((field) => finite(mem[field]))) return false;
    if (!['lastPaidAt', 'grudgeAt'].every((field) => finiteOrNull(mem[field]))) return false;
  }
  return true;
}

function validPirateDisengage(value) {
  if (value == null) return true;
  if (!isPlainBag(value)) return false;
  if (value.squads != null && !isPlainBag(value.squads)) return false;
  if (value.baselines != null && !isPlainBag(value.baselines)) return false;
  for (const rec of Object.values(value.squads || {})) {
    if (!isPlainBag(rec)) return false;
    if (!validIdList(rec.memberIds)) return false;
    if (!['firstSeenAt', 'triggerAt'].every((field) => finite(rec[field]))) return false;
    if (!['disengagedAt', 'until', 'offerUntil']
      .every((field) => finiteOrAbsent(rec[field]))) return false;
  }
  for (const baseline of Object.values(value.baselines || {})) {
    if (!Number.isFinite(baseline)) return false;
  }
  return true;
}

// FND-LIFE-65 shape validator: the authored-point salvage ledger. A corrupt
// `points` bag refuses the whole load as invalid_salvage instead of quietly
// refilling a worked wreck to its authored roll. Absent (null/undefined) is an
// older slot — the owner seeds a fresh ledger. Quantities are finite and
// non-negative; a pocket claim names its commodity, one lifecycle state and
// only finite tallies.
export function validSalvage(value) {
  if (value == null) return true;
  if (!isPlainBag(value)) return false;
  if (value.sources != null && !isPlainBag(value.sources)) return false;
  if (value.sources != null) {
    // FND-LIFE-65 repair-2: only the owner's two authored descriptors may occupy
    // the source ledger (salvage.sourceDescriptor — keep these literals in step
    // with it); unknown keys and non-object records are exactly what
    // normalizeSourceLedger silently drops, letting the source re-mint fresh.
    for (const [sourceKey, record] of Object.entries(value.sources)) {
      if (sourceKey !== 'salvage-point:ceres:tally-three:crate'
        && sourceKey !== 'salvage-point:sector_vesta_forge:zone_vesta_derelict:sal0') return false;
      if (!isPlainBag(record)) return false;
    }
  }
  // FND-LIFE-65 repair: deserialization only honors a populated ledger under the
  // recognized schema — a schema-less populated bag must refuse here, loudly,
  // never validate and then silently discard the worked remainders.
  const pointsPopulated = isPlainBag(value.points) && Object.keys(value.points).length > 0;
  const sourcesPopulated = isPlainBag(value.sources) && Object.keys(value.sources).length > 0;
  if ((pointsPopulated || sourcesPopulated) && value.schema !== 'spaceface.salvageSourceLedger.v1') return false;
  if (value.points == null) return true;
  if (!isPlainBag(value.points)) return false;
  const keys = Object.keys(value.points);
  if (keys.length > 8192) return false;
  for (const key of keys) {
    // FND-LIFE-65 repair-2: mirror normalizePointLedger's composite-key
    // eligibility exactly (sector|zone|zone:salN) — a key it would skip must
    // refuse here instead of vanishing silently on Continue.
    const parts = key.split('|');
    if (parts.length !== 3 || parts.some((part) => !part)) return false;
    if (!parts[2].startsWith(`${parts[1]}:sal`)) return false;
    const entry = value.points[key];
    if (!isPlainBag(entry)) return false;
    if (entry.remaining != null) {
      if (!isPlainBag(entry.remaining)) return false;
      for (const qty of Object.values(entry.remaining)) {
        if (!finite(qty) || qty < 0) return false;
      }
    }
    if (entry.pocket != null) {
      const pocket = entry.pocket;
      if (!isPlainBag(pocket)) return false;
      // Whitespace-only trims to null in the owner's cleanIdentity and the claim
      // would drop silently — require a nonempty trimmed commodity id.
      if (typeof pocket.commodityId !== 'string' || !pocket.commodityId.trim()) return false;
      if (pocket.state !== 'held' && pocket.state !== 'delivered' && pocket.state !== 'lost') return false;
      if (pocket.phase != null && pocket.phase !== 'held' && pocket.phase !== 'free') return false;
      if (pocket.qty != null && (!finite(pocket.qty) || pocket.qty < 0)) return false;
      if (pocket.paid != null && (!finite(pocket.paid) || pocket.paid < 0)) return false;
      if (pocket.lostQty != null && (!finite(pocket.lostQty) || pocket.lostQty < 0)) return false;
      if (pocket.integrity != null && (!finite(pocket.integrity) || pocket.integrity < 0 || pocket.integrity > 1)) return false;
    }
    // A content-free row carries no durable fact; admitting it would let the
    // owner's normalize drop it in silence — refuse the hand-corrupted shape.
    if (entry.remaining == null && entry.pocket == null) return false;
  }
  return true;
}

// FND-LIFE-65 repair-3: clonePlain (saveSystem) discards any bag carrying a
// truthy isVector3/isObject3D/isMesh marker and strips __proto__/constructor/
// prototype keys at every level — all BEFORE section validation runs on the
// cloned graph. A raw salvage section containing any of those triggers would
// lose bags silently; the prepare lanes refuse it on the raw section instead.
export function salvageCloneRoutePresent(value, depth = 0) {
  if (!value || typeof value !== 'object') return false;
  if (depth > 64) return true;
  if (value.isVector3 || value.isObject3D || value.isMesh) return true;
  if (Array.isArray(value)) return value.some((item) => salvageCloneRoutePresent(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return true;
    if (salvageCloneRoutePresent(value[key], depth + 1)) return true;
  }
  return false;
}

function validPirateRumor(value) {
  if (value == null) return true;
  if (!isPlainBag(value)) return false;
  if (value.zones != null && !isPlainBag(value.zones)) return false;
  if (value.counterIntelProfileZones != null && !isPlainBag(value.counterIntelProfileZones)) return false;
  if (value.counterIntelReceipts != null
    && (!Array.isArray(value.counterIntelReceipts)
      || !value.counterIntelReceipts.every((receipt) => typeof receipt === 'string'))) return false;
  if (!(value.lastRouteFeedbackPlanKey == null || typeof value.lastRouteFeedbackPlanKey === 'string')) return false;
  for (const rec of Object.values(value.zones || {})) {
    if (!isPlainBag(rec)) return false;
    if (!['heat', 'routeDanger', 'routeConvoy', 'routeFeedbackUntil', 'eventCount', 'lossCount']
      .every((field) => finite(rec[field]))) return false;
  }
  return true;
}

/** Registers the base slot sections once. `clonePlain` is the save owner's plain-JSON cloner. */
export function registerBaseSaveSections({ clonePlain }) {
  if (registered) return;
  registered = true;
  const system = name => (save, value) => save._callDeserialize(name, value);
  const chunked = name => (save, value) => save._callDeserializeChunked(name, value);
  const def = (key, phase, capture, restore = system(key), options = {}) => sharedSaveSectionRegistry.register({
    key, version: 1, scope: 'slot', phase, capture, restore, ...options,
  }, { detached: true });
  // state.run is deliberately excluded from save data (PQ-133 ruling 2).
  def('meta', 'serialize:meta', (save, state) => save._serializeMeta(),
    (save, value) => save._restoreMeta(value));
  def('player', 'serialize:player', (save, state) => save._serializePlayer(),
    (save, value) => save._restorePlayer(value));
  def('cargo', 'serialize:cargo', (save, state) => save._serializeCargo(),
    (save, value) => save._restoreCargo(value));
  // Salvage must restore before world enterSector rematerializes an authored wreck. Its own
  // serializer owns the bounded source ledger; save only preserves the dependency order.
  def('morrow', null, (save, state) => save._callSerialize('morrow') || {});
  def('vesper', null, (save, state) => save._callSerialize('vesper') || {});
  def('bracket', null, (save, state) => save._callSerialize('bracket') || {});
  def('ravel', null, (save, state) => save._callSerialize('ravel') || {});
  def('solstice', null, (save, state) => save._callSerialize('solstice') || {});
  def('rubric', null, (save, state) => save._callSerialize('rubric') || {});
  def('ruckus', null, (save, state) => save._callSerialize('ruckus') || {});
  def('ruud', null, (save, state) => save._callSerialize('ruud') || {});
  def('docket', null, (save, state) => save._callSerialize('docket') || {});
  def('salvage', 'serialize:salvage', (save, state) => save._callSerialize('salvage') || {},
    undefined, { validate: validSalvage });
  // Pro-experience outfit table: sits beside salvage so coherent pools and settlement
  // receipts persist before economy/world/entities capture (feature INTEGRATION.md §3).
  def('salvageOutfits', 'serialize:salvageOutfits', (save, state) => save._callSerialize('salvageOutfits'));
  // survivorPod rides the same boundary: its promoted/stripped records must be present before
  // enterSector's salvage replan (and the survivorPod promotion listener) runs — otherwise a
  // stripped pod re-promotes as a live one.
  def('survivorPod', 'serialize:survivorPod', (save, state) => save._callSerialize('survivorPod') || {});
  def('economy', 'serialize:economy', (save, state) => save._callSerialize('economy') || {},
    chunked('economy'));
  def('economyContracts', 'serialize:economyContracts', (save, state) => save._callSerialize('economyContracts') || {});
  def('factions', 'serialize:factions', (save, state) => save._callSerialize('factions') || {});
  // The Verge border record (paid permits, incident ledger, receipt dedupe keys,
  // court, live marks) rides the same boundary — additive slot, absent owner → {}.
  def('vergeCourt', 'serialize:vergeCourt', (save, state) => save._callSerialize('vergeCourt') || {});
  // The Frontier board (homestead recs, leads, debts, disputes, calls,
  // vendettas, paid stamps, planted sites) rides the same boundary. The plan
  // key IS the envelope key — 'frontier', matching the section table and
  // the data.frontier the restore lane reads.
  def('frontier', 'serialize:frontierHomesteads', (save, state) => save._callSerialize('frontierHomesteads') || {},
    system('frontierHomesteads'));
  // The Helix docket (deeds, standing, desk ledger, notices, fines, warrants,
  // precedents, paid stamps, manifest) rides the same boundary — without it a
  // Continue launders every open instrument and re-pays every precedent.
  // Same slot as the section table; absent key restores a fresh bag.
  def('helix', 'serialize:helix', (save, state) => save._callSerialize('faction_helix') || {},
    system('faction_helix'));
  // The Vael ledger (lien book, invoices, writs, clauses, debtors, stains,
  // paid stamps) rides the same boundary — without it a Continue launders
  // every unsettled lien and re-pays every once-only dividend.
  // Same slot as the section table; absent key restores a fresh ledger.
  def('vael', 'serialize:vaelLiens', (save, state) => save._callSerialize('vaelLiens') || {},
    system('vaelLiens'));
  // Meridian's open obligations, the Archive's marks and errands, and Tallyho's
  // hunts and bets ride the same boundary — a Continue must not wipe a warrant,
  // launder a black-file mark, or keep a bet's charge while dropping the bet.
  // Same slots as the section table; an absent key restores a fresh bag.
  def('meridian', 'serialize:meridian', (save, state) => save._callSerialize('faction_meridian') || {},
    system('faction_meridian'));
  def('archive', 'serialize:archive', (save, state) => save._callSerialize('archiveRedaction') || {},
    system('archiveRedaction'));
  def('tallyho', 'serialize:tallyho', (save, state) => save._callSerialize('tallyho') || {});
  // The Choir's resonance ledger (visits, paid legs, pilgrims), Concord's formation
  // locks and clamps, and Fulfillment's order book and route clocks ride the same
  // boundary — a Continue must not re-pay a paid leg or reopen a closed order.
  // Same slots as the section table; an absent key restores a fresh bag.
  def('choir', 'serialize:choir', (save, state) => save._callSerialize('choirResonance') || {},
    system('choirResonance'));
  def('concord', 'serialize:concord', (save, state) => save._callSerialize('faction_concord') || {},
    system('faction_concord'));
  def('fulfillment', 'serialize:fulfillment', (save, state) => save._callSerialize('fulfillmentRoutes') || {},
    system('fulfillmentRoutes'));
  // Reaction queues live here. Partial rock heat rides the world resource snapshot.
  def('environmentMaterials', 'serialize:environmentMaterials', (save, state) => save._callSerialize('environmentMaterials') || { reactions: [], blasts: [] },
    (save, value, s) => save._callDeserialize('environmentMaterials', value, s.entityIdRemap));
  def('reactiveMatter', null, (save, state) => save._callSerialize('reactiveMatter'));
  def('spectrum', null, (save, state) => save._callSerialize('spectrum'));
  def('mercyService', null, (save, state) => save._callSerialize('mercyService'));
  def('wreckCourt', 'serialize:physical-play', (save, state) => save._callSerialize('wreckCourt'));
  // Industrial-disaster crisis state must land before world/entities/native physics —
  // a save between impulse submission and solve has to preserve that impulse.
  def('industrialDisasters', null, (save, state) => captureIndustrialDisasters({ state, registry: save.registry }),
    (save, value) => {
      const verdict = restoreIndustrialDisasters(value, { state: save.state, registry: save.registry });
      if (!verdict.ok) throw new Error('industrialDisasters restore refused: ' + (verdict.reason || 'invalid save section'));
    });
  def('world', null, (save, state, links) => save._callSerialize('world', links) || {},
    (save, value, s) => save._callDeserializeChunked('world', value, { npcJobs: s.data.npcJobs }));
  def('drill', null, (save, state, links) => {
    const pending = save._callSerialize('drill');
    if (pending) links.drillAsteroidId = pending.asteroidId;
    return pending;
  },
    (save, value, s) => save._callDeserialize('drill', value, { entityIdRemap: s.entityIdRemap }));
  def('entities', null, (save, state, links) => {
    const entities = save._serializeEntities(links);
    if (links) links.savedBodies = entities.persistent;
    return entities;
  },
    (save, value, s) => save._restoreEntitySteps(value, s));
  def('combat', null, (save, state, links) => serializeCombatState(state, links?.carriers, links?.savedBodies),
    (save, value, s) => save._restoreCombatSteps(value, s.entityIdRemap, s.data.npcJobs));
  // FND-LIFE-64: pirate toll/yield outcomes. Captured beside combat; restored after
  // entities+combat through the session remap (saveSystem calls) so a paid deal,
  // a refused attack and an open yield offer survive Continue exactly once.
  def('pirateParley', 'serialize:pirateParley', (save, state) => save._callSerialize('pirateParley') || { squads: {}, crews: {} },
    (save, value, s) => save._callDeserialize('pirateParley', value, s.entityIdRemap), { validate: validPirateParley });
  def('pirateDisengage', 'serialize:pirateDisengage', (save, state) => save._callSerialize('pirateDisengage') || { squads: {}, baselines: {} },
    (save, value, s) => save._callDeserialize('pirateDisengage', value, s.entityIdRemap), { validate: validPirateDisengage });
  // Rig Workshop: this same slot immediately after the combat slot in both capture
  // lanes (feature integration.js) — persistent machine identity rides the envelope.
  def('rigWorkshop', null, (save) => rigWorkshopSavePlanEntry(save.registry)[1](),
    (save, value, s) => restoreRigWorkshopSaveSlot(s.data, save.registry, s.entityIdRemap));
  // SG-02 world snapshot (solver warm-start, islands, contacts) — entity scalars alone
  // cannot rebuild a bit-identical world, and reload determinism hinges on it.
  def('physics', null, (save, state) => save._serializeNativePhysics(),
    (save, value) => save.registry?.get?.('physics')?.deserialize?.(value, { deferNative: true }));
  // PQ-205.03: the bomb rack (fitted cells, socket count, hangar stock, cooldowns,
  // selection) is owned and serialized by the bombs system. Absent owner → {} →
  // deserialize applies the starter kit (additive default for pre-rack saves).
  def('bombs', null, (save, state) => save._callSerialize('bombs') || {});
  // FB-015: bounded system-owned deployable rows (snare anchors, charge plates, tether webs)
  // — the entities themselves stay transient.
  def('snares', null, (save, state) => save._callSerialize('masslineSnares'),
    system('masslineSnares'));
  def('charges', null, (save, state) => save._callSerialize('impulseCharges'),
    system('impulseCharges'));
  def('stunts', null, (save, state) => save._callSerialize('stuntGrammar'),
    (save, value, s) => {
      try {
        save.registry?.get?.('stuntGrammar')?.deserialize?.(value, s.entityIdRemap, {
          pendingBodyRefs: [...(save._ceresEntityReferenceRestore?.pending?.values() || [])].map(entry => entry.alias),
        });
      } catch (err) { throw save._annotateRegion(err, 'stuntGrammar'); }
    });
  def('fields', 'serialize:world-commit', (save, state) => save._callSerialize('fields'),
    (save, value, s) => save._callDeserializeChunked('fields', value, s.entityIdRemap));
  def('kineticCatalysts', 'serialize:kineticCatalysts', (save, state) => save._callSerialize('kineticCatalysts'),
    (save, value, s) => save._callDeserialize('kineticCatalysts', value, s.entityIdRemap));
  def('missions', 'serialize:missions', (save, state) => save._callSerialize('missions') || save._serializeMissions(),
    (save, value) => save._restoreMissionsChunked(value));
  // Packet 09: executable capital boss scores. The system owns serialize() (score clocks,
  // casts, victim receipts, orders); absent owner (headless fixtures) serializes nothing.
  def('capitalBoss', 'serialize:capitalBoss', (save, state) => save._callSerialize('capitalBossEncounters'),
    (save, value) => save._restoreCapitalBossFightsChunked(value));
  def('convoyRaid', 'serialize:convoyRaid', (save, state) => save._callSerialize('convoyRaid'));
  def('towjaw', 'serialize:towjaw', (save, state) => save._callSerialize('towjaw'));
  def('derelictExpedition', 'serialize:derelictExpedition', (save, state) => save._callSerialize('derelictExpedition'));
  def('stormChase', 'serialize:stormChase', (save, state) => save._callSerialize('stormChase'));
  def('careerOrigins', 'serialize:careerOrigins', (save, state) => save._callSerialize('careerOrigins') || clonePlain(state.careers && state.careers.origins || {}));
  def('careerLadders', 'serialize:careerLadders', (save, state) => save._callSerialize('careerLadders') || clonePlain(state.careers && state.careers.ladders || {}));
  def('scenario', 'serialize:scenario', (save, state) => save._callSerialize('scenarioRuntime') || clonePlain(state.scenario || {}),
    (save, value) => save._restoreScenario(value));
  def('automation', 'serialize:automation', (save, state) => save._callSerialize('automation') || save._serializeAutomation(),
    (save, value) => save._restoreAutomation(value));
  def('crafting', 'serialize:crafting', (save, state) => save._callSerialize('crafting') || save._serializeCrafting(),
    (save, value) => save._restoreCrafting(value));
  def('sectorSim', 'serialize:sectorSim', (save, state) => save._callSerialize('sectorSim') || {},
    chunked('sectorSim'));
  // §34 rows 520–523/549: the world-pressure bag (tide, gate audits, Slow Gray,
  // colossus remains) — owner-serialized, bounded on normalize (v19).
  def('worldPressure', 'serialize:worldPressure', (save, state) => save._callSerialize('worldPressure') || {},
    chunked('worldPressure'));
  // LINE-03 rows 498–501: tonnage/class/stamp bag — owner-serialized, old saves
  // normalize to a fresh bag (additive, no envelope bump).
  def('lineProgression', 'serialize:lineProgression', (save, state) => save._callSerialize('lineProgression') || {},
    chunked('lineProgression'));
  def('npcJobs', 'serialize:npcJobs', (save, state, links) => {
    const jobs = save._callSerialize('npcJobsRuntime') || {};
    if (links && jobs.byId) for (const id of links.refusedJobs) delete jobs.byId[id];
    return jobs;
  },
    chunked('npcJobsRuntime'));
  def('traffic', 'serialize:traffic', (save, state) => save._callSerialize('traffic') || {},
    chunked('traffic'));
  def('claims', 'serialize:claims', (save, state) => save._callSerialize('claims') || clonePlain(state.claims || { bodies: [] }),
    chunked('claims'));
  // GOLD-CREW/GOLD-LONG-BERTH (v20): keep the incremental capture plan aligned
  // with the section table or worker-encoded saves silently drop these bags.
  def('crew', 'serialize:crew', (save, state) => save._callSerialize('crew') || clonePlain(state.crew || {}),
    chunked('crew'));
  def('longBerth', 'serialize:longBerth', (save, state) => save._callSerialize('longBerth') || clonePlain(state.longBerth || {}),
    chunked('longBerth'));
  def('sites', 'serialize:sites', (save, state) => save._callSerialize('asteroidSites') || clonePlain(state.sites || {}),
    chunked('asteroidSites'));
  def('formations', 'serialize:formations', (save, state) => save._callSerialize('asteroidFormations') || clonePlain(state.formations || {}),
    chunked('asteroidFormations'));
  def('aceMemory', 'serialize:aceMemory', (save, state) => save._callSerialize('aceMemory') || clonePlain(state.aceMemory || {}),
    chunked('aceMemory'));
  // Nemesis packet: rival arc memory (owner-serialized) + spawn reservation ledger, and the
  // SG-06 Enemy Mind cognition namespace (plain state subtree, version 1).
  def('nemesis', 'serialize:nemesis', (save, state) => save._callSerialize('nemesis') || clonePlain(state.nemesis || null));
  def('nemesisDeployment', 'serialize:nemesisDeployment', (save, state) => save._callSerialize('nemesisEncounter') || clonePlain(state.nemesisDeployment || null),
    system('nemesisEncounter'));
  def('enemyMind', null, (save, state) => clonePlain(state.enemyMind || null),
    (save, value) => { save.state.enemyMind = value ?? null; }, { validate: value => value == null || value.version === 1 });
  def('tacticalAI', null, (save, state) => save._callSerialize('tacticalAI'),
    (save, value) => value ?? null);
  // The plan must walk keys in exactly the section table order — the chunked/worker
  // lane assembles `data` in this order and the envelope checksum is insertion-order
  // sensitive, so a plan that drifts from serializeData yields a different byte layout
  // than the synchronous lane. The latchNine..borrowedVoice machinery block sits between
  // enemyMind and lossLedger there, and worldNews after encounterDirector — keep both.
  def('latchNine', 'serialize:latchNine', (save, state) => save._callSerialize('latchNine'));
  def('scissorwake', 'serialize:scissorwake', (save, state) => save._callSerialize('scissorwake'));
  def('lastShift', 'serialize:lastShift', (save, state) => save._callSerialize('lastShift'));
  def('redKite', 'serialize:redKite', (save, state) => save._callSerialize('redKite'));
  def('sableVenn', 'serialize:sableVenn', (save, state) => save._callSerialize('sableVenn'));
  def('ilexArk', 'serialize:ilexArk', (save, state) => save._callSerialize('ilexArk'));
  def('kilnback', 'serialize:kilnback', (save, state) => save._callSerialize('kilnback'));
  def('mothlight', 'serialize:mothlight', (save, state) => save._callSerialize('mothlight'));
  def('palletJack', 'serialize:palletJack', (save, state) => save._callSerialize('palletJack'));
  def('secondRinse', 'serialize:secondRinse', (save, state) => save._callSerialize('secondRinse'));
  def('towlineTable', 'serialize:towlineTable', (save, state) => save._callSerialize('towlineTable'));
  def('shipbreakingYard', 'serialize:shipbreakingYard', (save) => shipbreakingYardSavePlanEntry(save)[1](),
    (save, value, s) => restoreShipbreakingYardSteps(save, s.data));
  def('borrowedSun', 'serialize:borrowedSun', (save, state) => save._callSerialize('borrowedSun'));
  def('borrowedVoice', ['serialize:borrowedVoice', 'serialize:enemyMind'], (save, state) => save._callSerialize('borrowedVoice'));
  def('lossLedger', 'serialize:lossLedger', (save, state) => save._callSerialize('lossLedger') || clonePlain(state.lossLedger || {}),
    chunked('lossLedger'));
  def('provenance', 'serialize:provenance', (save, state) => save._serializeBoundedMemory('provenance'),
    chunked('provenanceLedger'));
  def('factionPresence', 'serialize:factionPresence', (save, state) => save._callSerialize('factionPresence') || clonePlain(state.factionPresence || {}));
  def('bandRadio', 'serialize:bandRadio', (save, state) => save._callSerialize('bandRadio') || clonePlain(state.bandRadio || {}));
  def('v2Flavor', 'serialize:v2Flavor', (save, state) => save._callSerialize('v2Flavor') || clonePlain(state.v2Flavor || {}));
  def('aftermathWrecks', 'serialize:aftermathWrecks', (save, state) => save._callSerialize('aftermathWrecks') || clonePlain(state.aftermathWrecks || {}),
    chunked('aftermathWrecks'));
  // Garden live state rides persistent entities; this optional owner section retains finite loss.
  def('understoryGardens', 'serialize:understoryGardens', (save, state) => save._callSerialize('understoryGardens'));
  // Discovered-crime bookkeeping: the unreported-kill docket + priced-incident ledger.
  // Without it a save boundary launders unwitnessed kills — the wreck can never convict.
  def('lawSecurity', 'serialize:lawSecurity', (save, state) => save._callSerialize('lawSecurity') || {},
    chunked('lawSecurity'));
  def('fieldDepletion', 'serialize:fieldDepletion', (save, state) => save._callSerialize('fieldDepletion') || clonePlain(state.fieldDepletion || {}),
    chunked('fieldDepletion'));
  def('livingPoiBehaviors', 'serialize:livingPoiBehaviors', (save, state) => save._callSerialize('livingPoiBehaviors') || clonePlain(state.livingPoiBehaviors || {}));
  def('signalInvestigation', 'serialize:signalInvestigation', (save, state) => save._serializeSignalInvestigation(),
    (save, value) => save._restoreSignalInvestigation(value));
  // GOLD-LEDGER (row 444): the player-authored evidence board — absent key keeps an
  // untouched run lazy; evidence re-validation happens on restore, not here.
  def('shipLedger', 'serialize:shipLedger', (save, state) => serializeShipLedgerBoard(state) || {},
    (save, value) => {
      deserializeShipLedgerBoard(value, save.state);
      revalidateShipLedgerBoard(save.state);
    });
  def('recoveryEncounters', 'serialize:recoveryEncounters', (save, state) => save._callSerialize('recoveryEncounter') || clonePlain(state.recoveryEncounters || {}),
    chunked('recoveryEncounter'));
  // Genie 01: world memory + inbox (inbox is part of the save; serialize() does not drain it).
  def('chronicler', 'serialize:chronicler', (save, state) => save._serializeBoundedMemory('chronicler'),
    chunked('chronicler'));
  // Genie 02: session-drama arc state (engine state subtree; schema-validated on restore).
  def('tensionDirector', 'serialize:tensionDirector', (save, state) => clonePlain(state.tensionDirector || null),
    (save, value) => { save.state.tensionDirector = value ?? null; });
  def('regionalEcology', 'serialize:regionalEcology', (save, state) => save._callSerialize('regionalEcology') || clonePlain(state.regionalEcology || {}));
  def('stationServices', 'serialize:stationServices', (save, state) => save._callSerialize('stationServices') || {});
  // PULSE-MAIL / PULSE-TIME history: letters already delivered (plus the witnessed trigger
  // events) and the calendar announcements already spoken. Without them every Continue
  // re-sent each due letter and re-announced the day's watch, market and festival lines.
  // Absent key (older saves) restores a fresh log. Same slot as the section table.
  def('mail', 'serialize:mail', (save, state) => save._callSerialize('mail') || {});
  def('calendar', 'serialize:calendar', (save, state) => save._callSerialize('worldClock') || {},
    system('worldClock'));
  // FB-114: the first-hour rail (rescue/raid/claimed/missing-three) — a save at
  // rail step N resumes at step N instead of dropping to the returning-pilot path.
  def('onboarding', 'serialize:onboarding', (save, state) => save._callSerialize('onboarding'));
  def('encounterDirector', 'serialize:encounterDirector', (save, state) => save._serializeEncounterDirector(),
    (save, value) => { save.state.encounterDirector = value ?? null; });
  // Adventure light packs still in the fight at capture (battle-owned). The encounter itself stays
  // dropped: packs restore encounter-less. Absent (undefined) when nothing is left, so old saves and
  // pack-less saves stay byte-identical; deserialize validates and stashes for save:loaded.
  def('lightPacks', 'serialize:lightPacks', (save, state) => save._callSerialize('battle') || undefined,
    (save, value) => save._callDeserialize('battle', value));
  // FND-LIFE-64: pirate rumour heat + counter-intel receipts beside the encounter
  // director they feed. Restored in the ledger tail (saveSystem) before save:loaded.
  def('pirateRumor', 'serialize:pirateRumor', (save, state) => save._callSerialize('pirateRumor') || { schemaVersion: 1, zones: {}, lastRouteFeedbackPlanKey: null, counterIntelReceipts: [], counterIntelProfileZones: {} },
    system('pirateRumor'), { validate: validPirateRumor });
  // The chart's own memory: wreck fields you witnessed, couriers still missing, and the
  // world-beat dedupe keys (starved shelves, claim legs, day snapshot, chronicler-legend
  // day). Without this section every save/load wipes the marks the galaxy map draws and
  // replays the headlines it just read. Bounded on write; absent key (old saves) restores
  // nothing — the bag starts fresh exactly as it does today.
  def('worldNews', 'serialize:worldNews', (save, state) => save._serializeWorldNews(),
    (save, value) => save._restoreWorldNews(value));
  def('flight', 'serialize:flight', (save, state) => save._serializeFlight(),
    (save, value) => save._restoreFlight(value));
  def('nav', 'serialize:nav', (save, state, links) => save._serializeNav(links),
    (save, value) => save._restoreNav(value));
  // v2: settings.gameplay.pursuitSlotAssist retired with its behaviour; the key leaves
  // the shape and the v36->v37 envelope migration drops it from older saves.
  def('settings', 'serialize:settings', (save, state) => save._serializeSettings(),
    (save, value) => save._restoreSettings(value), { version: 2 });
  // J4 screen state memory (build map §11.12). UI-only: state.ui is NOT in
  // core/simSnapshot.js's allow-list, so this cannot drift the 47a replay hashes.
  def('uiScreenMemory', 'serialize:uiScreenMemory', (save, state) => save._serializeScreenMemory(),
    (save, value) => save._restoreScreenMemory(value));
  // PQ-183.01 watch list: pinned refs are UI-owned player state, same persistence lane.
  def('uiWatchlist', 'serialize:uiWatchlist', (save, state) => save._serializeWatchlist(),
    (save, value) => save._restoreWatchlist(value));
  def('runIds', null, (save, state) => captureRunIds(state),
    (save, value) => { save.state.runIds = { ...value }; }, { validate: validRunIds });
  def('barkDirector', null, save => save._callSerialize('barkDirector') ?? null,
    (save, value, s) => save._callDeserialize('barkDirector', clonePlain(value), s.entityIdRemap), {
      validate: value => value === null || (Array.isArray(value?.voiceLedger)
        && value.voiceLedger.every(row => Number.isFinite(row?.t) && typeof row.text === 'string')
        && ['laneHornDockAt', 'stationPaAt', 'adriftConfessionAt', 'laneHornGrudges'].every(key =>
          Array.isArray(value[key]) && value[key].every(pair => Array.isArray(pair) && pair.length === 2))),
    });
  // Worker autosave must include continuation; omitting it reseeds on Continue.
  def('entropy', 'serialize:entropy', (save, state) => save._serializeEntropy(),
    (save, value) => save._restoreEntropy(value), { version: 2, migrate: migrateEntropy, validate: validateEntropy });
}
