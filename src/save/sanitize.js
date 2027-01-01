// Save sanitizers and normalizers, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SANITIZE).
// Zero behaviour change: bodies are verbatim; saveSystem.js imports what it still calls.
import { normalizeGearCollection } from '../systems/stationGear.js';
import { navString } from './slotCard.js';
import { isUnsafePlainKey } from './saveSlotIdentity.js';
import { normalizeGlassPreset, normalizeRacingRigSetting, normalizeSteeringViewSetting } from './profileSettings.js';
import { MASSLINE_BINDING_PROFILE_LEGACY, MASSLINE_BINDING_PROFILE_SPACE, migrateCaptureDefaultProfile, migrateOneSetOfKeysProfile } from '../core/graphicsProfileBootstrap.js';
import { readOrchardSaveSection, orchardHistoryFitsTick } from '../data/anvilOrchard.js';
import { PLANET_SITE } from '../data/planets.js';
import { normalizeShipjack } from '../shipjack/model.js';
import { migrateDrillSection } from './migrations.js';
import { syncDerivedPhysicsMass } from '../core/physicsAuthority.js';
import { defOf } from '../systems/cargoHold.js';
import { inShipStores } from '../systems/shipStores.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../systems/ships.js';
import { createCatalogStationRestore } from './catalogStationRestore.js';
import { COORDINATE_SCHEMA } from '../core/coordinates.js';
import { DEFAULT_AUTOSAVE_INTERVAL_S } from '../core/defaultSettings.js';
import { HOLD_TO_TOGGLE_ACTIONS } from '../systems/input.js';
import { prepareSaveSections } from './registry.js';
import { validSalvage } from './sectionTable.js';
import { positive } from '../core/math.js';
import { ORBIT_ASSIST_STRENGTH } from '../core/flight/orbitAssist.js';

export const DEFAULT_FLIGHT_MODE = 'assisted';
export const DEFAULT_PHYSICS_BACKEND = 'rapier-dynamic';
export const DEFAULT_AI_BACKEND = 'sg06-tactical';
export const DEFAULT_CONTROL_SCHEME = 'pilot'; // OWNER 12-11: keyboard flies, mouse aims; the pointer never steers
export const DEFAULT_MASSLINE_RELEASE_ASSIST = 'snap';
export const DEFAULT_ORBIT_ASSIST_STRENGTH = 'standard';
export const DEFAULT_TARGET_ASSIST_STRENGTH = 'full';
export const VALID_FLIGHT_MODES = new Set(['assisted', 'drift', 'newtonian']);
export const VALID_CONTROL_SCHEMES = new Set(['pilot', 'classic']);
export const VALID_MASSLINE_RELEASE_ASSISTS = new Set(['arm', 'snap', 'off']);
// The auto-target assist's domain lives in combat/autoTargetMode.js (TARGET_ASSIST_SCALES).
// Deliberately hand-written rather than imported: that module pulls in flightV3, and the save
// layer must not gain a flight import edge to read a four-value list. `test/verb-17-target-
// assist-strength.test.mjs` asserts the two agree, so drift reds a test instead of silently
// clamping a legal value. The fallback matches targetAssistScale's own fail-open to full, which
// is the safe direction: an unknown strength keeps the assist on rather than turning it off.
export const VALID_TARGET_ASSIST_STRENGTHS = new Set(['full', 'standard', 'light', 'off']);
// DERIVED, not hand-written like the three above: this is a flight-kernel domain, and a
// hand-written copy silently clamps a legal value the day ORBIT_ASSIST_STRENGTH grows one.
// orbitAssist.js has no imports of its own, so reading its frozen table here costs nothing.
export const VALID_ORBIT_ASSIST_STRENGTHS = new Set(Object.keys(ORBIT_ASSIST_STRENGTH));
export const DEFAULT_START_SECTOR = NEW_GAME.startingSectorId || NEW_GAME.startSectorId || 'sector_helios_prime';
// 'activity' stays on the skip list for the GENERIC entity cloner: it is non-enumerable anyway,
// and plainEntity persists it through the explicit residency-stamp mirror below.
export const TRANSIENT_ENTITY_SAVE_KEYS = new Set([
  'mesh',
  'view',
  'prevPos',
  'prevRot',
  'bank',
  'bankVel',
  'activity',
]);
// `boosting` is NOT transient: it is sim state (thrust engaged), and dropping it made a
// mid-boost save silently kill the burn on restore — the held input could neither continue
// nor re-edge, which is exactly the desync the 47a reload check reproduces. `noInterp`/`docked`
// stay transient (presentation latch / re-derived at dock arbitration).
export const TRANSIENT_ENTITY_FLAGS = new Set(['noInterp', 'docked']);
export const TRANSIENT_PLAYER_FLAGS = new Set(['invuln']);

export function hasRestorablePlayer(data) {
  const player = data && data.entities && data.entities.player;
  return !!(player && typeof player === 'object');
}

export function normalizeRestorableData(save, data, { rollback = false } = {}) {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'no_data' };
  if (!hasRestorablePlayer(data)) return { ok: false, reason: 'no_player' };
  migrateDrillSection(data);
  // Contradictory copies of one authored station cannot choose a body by array order.
  // Validate on the detached candidate, before restore events, transitions or rollback capture.
  try { createCatalogStationRestore(data.entities?.persistent, data); }
  catch (_) { return { ok: false, reason: 'ambiguous_catalog_station' }; }
  // Validate the new custody section on the detached candidate, before restore side effects.
  try {
    const orchard = readOrchardSaveSection(data.sites);
    if (!orchardHistoryFitsTick(orchard, data.entities?.tick)) return { ok: false, reason: 'invalid_orchard_history' };
    if (data.sites && Object.hasOwn(data.sites, 'anvilOrchard')) data.sites.anvilOrchard = orchard;
  } catch (_) { return { ok: false, reason: 'invalid_orchard_custody' }; }
  const savedPlayer = data.entities.player;
  if (savedPlayer.type && savedPlayer.type !== 'ship') return { ok: false, reason: 'invalid_player' };

  data.player = normalizePlayerSaveRecord(data.player, savedPlayer);
  // Old Adventure builds leaked the arena kit. An in-memory rollback, however,
  // can be restoring an actual temporary flight after a failed load.
  if (!rollback && data.player.combatProfile === 'crucible') delete data.player.combatProfile;
  data.cargo = normalizeCargoSaveRecord(data.cargo);
  // Only an ABSENT salvage section defaults to {}; a present malformed one rides
  // through to prepareSaveSections so validSalvage refuses the load as
  // invalid_salvage instead of this lane silently refilling worked wrecks.
  if (data.salvage == null) data.salvage = {};
  data.world = normalizeWorldSaveRecord(data.world);
  data.entities.player = normalizePlayerEntitySave(savedPlayer, data.player, data.cargo, save?.state);
  return prepareSaveSections(save, data);
}

export function normalizePlayerSaveRecord(player, savedEntity) {
  const out = (player && typeof player === 'object' && !Array.isArray(player)) ? player : {};
  if (out.shipjack != null) {
    const shipjack = normalizeShipjack(out.shipjack);
    if (shipjack) out.shipjack = shipjack;
    else delete out.shipjack;
  }
  if(out.shipControlTransfers != null){
    const journal=out.shipControlTransfers;
    if(!journal||journal.version!==1||!Array.isArray(journal.receipts)||journal.receipts.length>1024
      ||journal.receipts.some(r=>!r||typeof r.operationId!=='string'||r.operationId.length>128||typeof r.vesselId!=='string'||r.vesselId.length>128)){
      out.shipControlTransfers={version:0,receipts:[]}; // fail closed, never reopen a lost terminal key
    }
  }
  if (out.moduleSales != null) {
    const journal = out.moduleSales;
    if (!journal || journal.version !== 1 || !Array.isArray(journal.receipts) || journal.receipts.length > 1024
      || journal.receipts.some(row => !row || typeof row.operationId !== 'string'
        || !/^[A-Za-z0-9_:.\-]{1,128}$/.test(row.operationId)
        || typeof row.instanceId !== 'string' || row.instanceId.length > 128
        || typeof row.defId !== 'string' || row.defId.length > 128
        || typeof row.stationId !== 'string' || row.stationId.length > 128
        || !Number.isFinite(row.amount) || row.amount < 0 || !Number.isFinite(row.at))) {
      out.moduleSales = { version: 0, receipts: [] };
    }
  }
  if (Object.prototype.hasOwnProperty.call(out, 'loadoutPresets') && !Array.isArray(out.loadoutPresets)) out.loadoutPresets = [];
  const defId = resolveSavedDefId(out, savedEntity);
  const fittings = resolveSavedFittings(out, savedEntity, defId);
  const needsRepair = needsPlayerEntityRepair(savedEntity);
  // An empty roster still owes every non-roster normalization below (ledgers, inventory,
  // efficiency mods): only the per-hull steps need a hull to act on. A coherent entity with an
  // empty roster is left empty rather than fabricated; a garbage one is repaired to its hull.
  const hasRoster = Array.isArray(out.ownedShips) && out.ownedShips.length > 0;
  if (!hasRoster && needsRepair) out.ownedShips = [{ defId, fittings }];
  const rosterPresent = Array.isArray(out.ownedShips) && out.ownedShips.length > 0;
  if (rosterPresent && (!Number.isInteger(out.activeShipIndex) || out.activeShipIndex < 0 || out.activeShipIndex >= out.ownedShips.length)) {
    out.activeShipIndex = 0;
  }
  // FB-057/FB-061 — per-hull fields are absent on old saves and stay absent until written. A
  // malformed one is dropped, never repaired into fabricated content.
  for (const ship of (rosterPresent ? out.ownedShips : [])) {
    if (!ship || typeof ship !== 'object') continue;
    if (ship.name != null && typeof ship.name !== 'string') delete ship.name;
    else if (typeof ship.name === 'string' && !ship.name.trim()) delete ship.name;
    if (ship.cargo != null) {
      const hold = normalizeParkedHoldSaveRecord(ship.cargo);
      if (hold) ship.cargo = hold;
      else delete ship.cargo;
    }
  }
  if (rosterPresent) {
    const active = out.ownedShips[out.activeShipIndex] || (out.ownedShips[0] = { defId, fittings });
    if (!active.defId) active.defId = defId;
    if (!Array.isArray(active.fittings)) active.fittings = fittings;
  }
  if (!Array.isArray(out.moduleInventory)) out.moduleInventory = [];
  out.gearCollection = normalizeGearCollection(out.gearCollection);
  if (!Array.isArray(out.researchedNodes)) out.researchedNodes = [];
  if (!out.efficiencyMods || typeof out.efficiencyMods !== 'object' || Array.isArray(out.efficiencyMods)) {
    out.efficiencyMods = { miningYieldMult: 1, shieldRegenMult: 1, energyRegenMult: 1, cargoCapMult: 1, tradeFeeMult: 1 };
  }
  // researchFirsts is the bounded one-time RP grant ledger (data/researchGrants.js). Keep only
  // finite simTime stamps so a crafted or stale save cannot smuggle a malformed dedup record.
  if (out.researchFirsts != null) {
    if (typeof out.researchFirsts !== 'object' || Array.isArray(out.researchFirsts)) {
      delete out.researchFirsts;
    } else {
      for (const key of Object.keys(out.researchFirsts)) {
        if (!Number.isFinite(Number(out.researchFirsts[key]))) delete out.researchFirsts[key];
      }
    }
  }
  // researchGrantDays is the per-row sim-day cap ledger for the repeatable RP faucets
  // ({ [rowKey]: { dayKey, count } }). Keep only well-formed rows so a crafted or stale save
  // cannot widen a cap; a dropped row simply restarts its day count, never mints RP by itself.
  if (out.researchGrantDays != null) {
    const days = out.researchGrantDays;
    if (typeof days !== 'object' || Array.isArray(days)) {
      delete out.researchGrantDays;
    } else {
      for (const key of Object.keys(days)) {
        const row = days[key];
        if (!row || typeof row !== 'object' || Array.isArray(row)
          || typeof row.dayKey !== 'string' || !Number.isFinite(Number(row.count)) || Number(row.count) < 0) {
          delete days[key];
        } else {
          row.count = Math.floor(Number(row.count));
        }
      }
    }
  }
  // salvageRights is the stunt-paid claim balance (stuntGrammar mints, economy redeems). A stale
  // or crafted value normalizes to a non-negative whole number, never a negative purse.
  out.salvageRights = Math.max(0, Math.floor(Number(out.salvageRights) || 0));
  // defeatStreak is { count, lastDefeatSimTime } for the adaptive incoming floor. A streak without
  // a finite timestamp cannot prove a bounded window, so it fails closed back to baseline.
  if (out.defeatStreak != null) {
    const streak = out.defeatStreak;
    const last = streak && Number(streak.lastDefeatSimTime);
    if (typeof streak !== 'object' || Array.isArray(streak) || !Number.isFinite(last)) {
      delete out.defeatStreak;
    } else {
      streak.count = Math.max(0, Math.floor(Number(streak.count) || 0));
      streak.lastDefeatSimTime = last;
    }
  }
  return out;
}

export function needsPlayerEntityRepair(saved) {
  if (!saved || typeof saved !== 'object') return true;
  const data = saved.data && typeof saved.data === 'object' ? saved.data : null;
  return !(saved.type === 'ship'
    && data
    && data.defId
    && Number.isFinite(saved.hullMax) && saved.hullMax > 0
    && Number.isFinite(saved.capMax) && saved.capMax > 0
    // A hull may legitimately carry no weapons; only a missing weapons array marks a garbage entity.
    && Array.isArray(data.weapons));
}

/**
 * FB-061 — the hold parked aboard a hull that is not flying: { items, richLots, usedVolume,
 * usedMass }. The cargo owner recomputes its caches at runtime; on load we keep only the pieces
 * a record legitimately carries and drop the field entirely when nothing valid is inside, so an
 * old or crafted save cannot smuggle negative or phantom units into a parked hold.
 */
export function normalizeSlotList(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const s of list) {
    const qty = Math.floor(Number(s && s.qty));
    if (s && typeof s.commodityId === 'string' && s.commodityId && qty > 0) {
      out.push({ commodityId: s.commodityId, qty });
    }
    if (out.length >= 512) break; // a crafted save cannot grow an unbounded bag
  }
  return out.length ? out : [];
}

export function normalizeParkedHoldSaveRecord(cargo) {
  const out = (cargo && typeof cargo === 'object' && !Array.isArray(cargo)) ? cargo : {};
  const items = {};
  for (const [id, qty] of Object.entries(out.items && typeof out.items === 'object' && !Array.isArray(out.items) ? out.items : {})) {
    const n = Math.floor(Number(qty));
    if (typeof id === 'string' && id && n > 0) items[id] = n;
  }
  out.items = items;
  // v24: the parked hold's slot list is truth when present; an absent list re-packs from items.
  const slots = normalizeSlotList(out.slots);
  if (slots) {
    out.slots = slots;
    const mirror = {};
    for (const s of slots) mirror[s.commodityId] = (mirror[s.commodityId] || 0) + s.qty;
    out.items = mirror;
  }
  if (Array.isArray(out.richLots)) {
    out.richLots = out.richLots.filter((lot) => lot && typeof lot === 'object'
      && typeof lot.commodityId === 'string' && Number(lot.qty) > 0);
  } else {
    out.richLots = [];
  }
  out.usedVolume = Math.max(0, Number(out.usedVolume) || 0);
  out.usedMass = Math.max(0, Number(out.usedMass) || 0);
  if (!Object.keys(out.items).length) return null;
  return out;
}

export function normalizeCargoSaveRecord(cargo) {
  const out = (cargo && typeof cargo === 'object' && !Array.isArray(cargo)) ? cargo : {};
  if (!out.items || typeof out.items !== 'object' || Array.isArray(out.items)) out.items = {};
  // v24: a supplied slot list re-derives the items mirror; absent, items packs lazily on load.
  const slots = normalizeSlotList(out.slots);
  if (slots) {
    out.slots = slots;
    const mirror = {};
    for (const s of slots) mirror[s.commodityId] = (mirror[s.commodityId] || 0) + s.qty;
    out.items = mirror;
  }
  if (Number.isFinite(out.slotCount) && out.slotCount > 0) out.slotCount = Math.floor(out.slotCount);
  if (!Number.isFinite(out.capVolume) || out.capVolume <= 0) out.capVolume = NEW_GAME.cargoCapacity || 40;
  if (!Number.isFinite(out.capMass) || out.capMass <= 0) out.capMass = Math.max(60, out.capVolume);
  if (Array.isArray(out.richLots)) {
    out.richLots = out.richLots.filter((lot) => lot && typeof lot === 'object'
      && typeof lot.commodityId === 'string' && Number(lot.qty) > 0
      && (typeof lot.lotId === 'string' || typeof lot.richOpportunityId === 'string'))
      .map((lot) => ({ ...lot, qty: Math.max(0, Math.floor(Number(lot.qty) || 0)) }))
      .filter((lot) => lot.qty > 0);
  }
  return out;
}

export function normalizeWorldSaveRecord(world) {
  const out = (world && typeof world === 'object' && !Array.isArray(world)) ? world : {};
  if (!out.currentSectorId) out.currentSectorId = DEFAULT_START_SECTOR;
  if (!out.scanPings || typeof out.scanPings !== 'object' || Array.isArray(out.scanPings)) out.scanPings = {};
  out.coordinateSchema = COORDINATE_SCHEMA;
  out.frameOrigin = { x: 0, z: 0 };
  out.frameOriginSeq = 0;
  const fuel = (out.fuel && typeof out.fuel === 'object' && !Array.isArray(out.fuel)) ? out.fuel : {};
  const hasValidMax = Number.isFinite(fuel.max) && fuel.max > 0;
  const max = hasValidMax ? fuel.max : 100;
  const current = hasValidMax && Number.isFinite(fuel.current) ? Math.max(0, Math.min(max, fuel.current)) : max;
  out.fuel = { current, max };
  return out;
}

// Match cargo.recompute's stack order exactly. Grouping fractional tonnes by
// commodity changes the last bit and invalidates an unchanged physics body.
// Ship stores travel in the save manifest but leave the freight bag on load.
function holdMass(cargo, state) {
  const weight = (id, qty) => inShipStores(id) ? 0
    : nonNegativeNumber(defOf(state, id)?.mass, 0) * nonNegativeNumber(qty, 0);
  if (Array.isArray(cargo?.slots)) {
    return cargo.slots.reduce((sum, slot) => sum + weight(slot?.commodityId, slot?.qty), 0);
  }
  return Object.entries(cargo?.items || {}).reduce((sum, [id, qty]) => sum + weight(id, qty), 0);
}

export function normalizePlayerEntitySave(saved, player, cargo, state) {
  const defId = resolveSavedDefId(player, saved);
  const fittings = resolveSavedFittings(player, saved, defId);
  const base = makeShipEntitySpec(defId, {
    team: Number.isFinite(saved.team) ? saved.team : 0,
    factionId: saved.factionId || 'faction_free',
    isPlayer: true,
    player: { ...player, cargo: { usedMass: holdMass(cargo, state) } },
    fittings,
    pos: normalizedPos(saved.pos),
    rot: Number.isFinite(saved.rot) ? saved.rot : 0,
  });
  const out = overlayShip(clonePlain(base), saved, true);
  out.type = 'ship';
  out.alive = true;
  out.pos = normalizedPos(saved.pos);
  out.vel = normalizedPos(saved.vel);
  out.rot = Number.isFinite(saved.rot) ? saved.rot : base.rot;
  out.team = Number.isFinite(saved.team) ? saved.team : base.team;
  out.factionId = saved.factionId || base.factionId;
  out.radius = positive(saved.radius, base.radius);
  // Weight comes from the hull and its load as they are now, never from the save. A Vael lien rides on top:
  // faction_vael takes its own tonnes off again when it finds the anchor gone.
  out.mass = base.mass + nonNegativeNumber(out.data?.lienMass, 0);
  out.flightModel = clonePlain(base.flightModel);
  if (out.physicsBody && typeof out.physicsBody === 'object') {
    syncDerivedPhysicsMass(out, base.mass, base.flightModel.inertia);
  }
  normalizePlayerEntityData(out.data, base.data, defId, fittings);
  // A coherent save keeps its death-moment wreck (hull 0 stays 0). A garbage entity
  // (no defId/weapons, zero maxima) is not a wreck — it is repaired into the starter
  // ship, so its junk vitals must not override the restored base spec.
  normalizeVitals(out, base, needsPlayerEntityRepair(saved));
  if (!out.flags || typeof out.flags !== 'object' || Array.isArray(out.flags)) out.flags = {};
  return out;
}

export function normalizePlayerEntityData(data, baseData, defId, fittings) {
  data.defId = data.defId || defId;
  if (!data.derived || typeof data.derived !== 'object' || !Number.isFinite(data.derived.hullMax) || data.derived.hullMax <= 0) {
    data.derived = clonePlain(baseData.derived);
  }
  // The hull's own rule comes from the catalogue, so a ship saved before it had one gets it on Continue.
  data.derived.signature = baseData.derived.signature;
  // So do its weight, cruise and boost: a save made before they changed flies the hull as it is now.
  for (const key of ['mass', 'dryMass', 'ballastMass', 'cargoMass', 'operationalMass', 'flightModel', 'pilotSpeed', 'boost']) {
    data.derived[key] = clonePlain(baseData.derived[key]);
  }
  if (!Array.isArray(data.weapons) || !data.weapons.length) data.weapons = clonePlain(baseData.weapons || []);
  if (!data.miningBeam || typeof data.miningBeam !== 'object') data.miningBeam = clonePlain(baseData.miningBeam || null);
  if (!Array.isArray(data.fittings) || !data.fittings.length) data.fittings = clonePlain(baseData.fittings || fittings || []);
  if (!data.combat || typeof data.combat !== 'object') data.combat = { targetId: null, lockTarget: null, lockProgress: 0 };
  data.intent = null;
}

export function normalizeVitals(out, base, repairGarbage = false) {
  out.hullMax = positive(out.hullMax, base.hullMax);
  out.shieldMax = nonNegativeNumber(out.shieldMax, base.shieldMax);
  out.capMax = positive(out.capMax, base.capMax);
  out.armorMax = nonNegativeNumber(out.armorMax, base.armorMax);
  out.armorFlat = nonNegativeNumber(out.armorFlat, base.armorFlat);
  // repairGarbage: the saved entity was incoherent (no defId/weapons, zero maxima), so its
  // vitals are junk rather than a death-moment wreck; ignore them and start from the base ship.
  out.hull = boundedVital(repairGarbage ? NaN : out.hull, out.hullMax, base.hull, true);
  out.shield = boundedVital(repairGarbage ? NaN : out.shield, out.shieldMax, base.shield, true);
  out.cap = boundedVital(repairGarbage ? NaN : out.cap, out.capMax, base.cap, true);
  out.armorHp = boundedVital(repairGarbage ? NaN : out.armorHp, out.armorMax, base.armorHp, true);
  out.thrust = positive(out.thrust, base.thrust);
  out.turnRate = positive(out.turnRate, base.turnRate);
  out.maxSpeed = positive(out.maxSpeed, base.maxSpeed);
  out.drag = positive(out.drag, base.drag);
  if (!out.boost || typeof out.boost !== 'object' || Array.isArray(out.boost)) out.boost = clonePlain(base.boost || {});
  else {
    // The ship definition owns the meter size. Rebase an older save's charge by its fill
    // fraction so capacity increases apply to existing pilots without gifting a refill.
    const savedMax = nonNegativeNumber(out.boost.max, base.boost && base.boost.max);
    const savedEnergy = boundedVital(out.boost.energy, savedMax, base.boost && base.boost.energy, true);
    out.boost.max = nonNegativeNumber(base.boost && base.boost.max, savedMax);
    out.boost.energy = savedMax > 0
      ? out.boost.max * Math.min(1, savedEnergy / savedMax)
      : out.boost.max;
    // Base-first is deliberate: `base` is derived from the restored player record, so its
    // regenRate already carries efficiencyMods.energyRegenMult (ships.js boost derivation).
    // A stale saved rate must not outlive a respec; the upgrade itself survives via the record.
    out.boost.regenRate = nonNegativeNumber(base.boost && base.boost.regenRate, out.boost.regenRate);
    // The push and the burner belong to the hull and its fit, like the meter. Only the
    // charge, the waits and a burn in progress are the save's.
    for (const key of ['drainRate', 'dashImpulse', 'topSpeedPct', 'burnDurS', 'burnCdS']) {
      out.boost[key] = nonNegativeNumber(base.boost && base.boost[key], 0);
    }
    delete out.boost._burnBleed; // older saves only: speed on loan is never saved now (lentSpeed.js)
    for (const key of DROPPED_BOOST_KEYS) delete out.boost[key];
  }
}

export function resolveSavedDefId(player, savedEntity) {
  const active = player && Array.isArray(player.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
  return (savedEntity && savedEntity.data && savedEntity.data.defId)
    || (active && active.defId)
    || NEW_GAME.shipId
    || 'ship_kestrel';
}

export function resolveSavedFittings(player, savedEntity, defId) {
  const active = player && Array.isArray(player.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
  if (active && Array.isArray(active.fittings)) return active.fittings;
  if (savedEntity && savedEntity.data && Array.isArray(savedEntity.data.fittings)) return savedEntity.data.fittings;
  return defId === NEW_GAME.shipId
    ? fittingsFromDefaultModules(defId, NEW_GAME.fittedModules || [])
    : [];
}

export function finiteY(vector) {
  return Number.isFinite(vector?.y) ? vector.y : 0;
}

export function normalizedPos(pos) {
  return {
    x: Number.isFinite(pos && pos.x) ? pos.x : 0,
    y: finiteY(pos),
    z: Number.isFinite(pos && pos.z) ? pos.z : 0,
  };
}

export function nonNegativeNumber(value, fallback = 0) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function boundedVital(value, max, fallback, allowZero = false) {
  if (Number.isFinite(value) && (allowZero ? value >= 0 : value > 0)) {
    return Math.min(Math.max(0, value), Math.max(0, max || 0));
  }
  if (Number.isFinite(fallback) && (allowZero ? fallback >= 0 : fallback > 0)) {
    return Math.min(Math.max(0, fallback), Math.max(0, max || fallback));
  }
  return allowZero ? 0 : Math.max(1, max || 1);
}

export function sanitizeEntityFlagsForSave(flags, isPlayer = false) {
  if (!flags || typeof flags !== 'object' || Array.isArray(flags)) return {};
  const out = {};
  for (const k in flags) {
    if (isUnsafePlainKey(k) || k.charAt(0) === '_' || TRANSIENT_ENTITY_FLAGS.has(k) ||
        (isPlayer && TRANSIENT_PLAYER_FLAGS.has(k))) continue;
    const cv = clonePlain(flags[k]);
    if (cv !== undefined) out[k] = cv;
  }
  return out;
}

// A press costs a share of the tank and there is no wait (kick.js). Older saves still carry the old wait and price.
const DROPPED_BOOST_KEYS = new Set(['dashCd', 'dashCdT', 'dashCost']);

export function sanitizeBoostForSave(boost) {
  if (!boost || typeof boost !== 'object' || Array.isArray(boost)) return clonePlain(boost);
  const out = {};
  for (const k in boost) {
    if (isUnsafePlainKey(k) || (k.charAt(0) === '_' && !BOOST_SIM_STATE_KEYS.has(k)) || DROPPED_BOOST_KEYS.has(k)) continue;
    const cv = clonePlain(boost[k]);
    if (cv !== undefined) out[k] = cv;
  }
  return out;
}

export function clonePlain(v) {
  if (v == null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.map(clonePlain);
  if (v.isVector3) return { x: v.x, z: v.z };
  if (v.isObject3D || v.isMesh || v instanceof Map || v instanceof Set) return undefined;
  const out = {};
  for (const k in v) {
    if (isUnsafePlainKey(k)) continue;
    const child = clonePlain(v[k]);
    if (child !== undefined) out[k] = child;
  }
  return out;
}

// The ship spec is already detached. Apply each saved field once. The data
// bag always overlays the hull defaults, even for a malformed legacy value.
export function overlayShip(out, patch, root = false) {
  if (!patch || typeof patch !== 'object') return out;
  for (const k in patch) {
    if (isUnsafePlainKey(k)) continue;
    const value = patch[k];
    if (root && k === 'data') overlayShip(out.data, value);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const prior = Object.hasOwn(out, k) && out[k];
      out[k] = overlayShip(prior && typeof prior === 'object' && !Array.isArray(prior) ? prior : {}, value);
    } else out[k] = clonePlain(value);
  }
  return out;
}

export function sanitizeNavState(nav, opts) {
  const source = nav && typeof nav === 'object' && !Array.isArray(nav) ? nav : {};
  const route = sanitizeNavRoute(source.route);
  const out = {
    route,
    autoTravel: !!route && source.autoTravel === true,
    waypoint: sanitizeNavWaypoint(source.waypoint, opts),
    autopilot: sanitizeNavAutopilot(source.autopilot, opts),
  };
  // A rendezvous capture is a mid-maneuver snapshot: every local marker in it was authored
  // against the moving ship's position at capture time. The replot record retires the whole
  // local-fix block with it — a stale waypoint/route would aim the next burn at wreckage.
  if (out.autopilot && out.autopilot.status === 'rendezvous-replot') {
    out.route = null; out.autoTravel = false; out.waypoint = null;
  }
  // The route follower's executor (src/systems/routeFollower.js) rides along with the route it is
  // following, so a cross-sector trip resumes at the leg it reached instead of orphaning. The key is
  // OMITTED when there is nothing to persist, so the default nav shape stays byte-identical — several
  // suites deep-equal a whole nav against a literal with no executor key
  // (test/unified-map-professional.test.mjs:203, scripts/check-sectorSim.mjs:205).
  const executor = sanitizeNavExecutor(source.executor, out.route);
  if (executor) out.executor = executor;
  return out;
}

/** Executor legs carry a GLOBAL target (`global_v1`) resolved through the atlas at engage time. It is
 *  persisted rather than re-resolved on load so a restored trip cannot silently retarget if authored
 *  content moves under an old save; an unresolved leg stays unresolved and the follower interrupts. */
export function sanitizeNavExecutorLeg(leg) {
  if (!leg || typeof leg !== 'object' || Array.isArray(leg)) return null;
  const from = navString(leg.fromSectorId);
  const to = navString(leg.toSectorId);
  if (!from || !to) return null;
  const target = sanitizeNavPos(leg.target);
  return {
    index: Number.isFinite(leg.index) ? Math.max(0, Math.floor(leg.index)) : 0,
    fromSectorId: from,
    toSectorId: to,
    final: leg.final === true,
    ...(leg.via === 'drive' || leg.via === 'gate' ? { via: leg.via } : {}),
    resolved: !!target && leg.resolved === true,
    targetNodeId: navString(leg.targetNodeId),
    targetKind: navString(leg.targetKind),
    target,
    arrivalRadius: Number.isFinite(leg.arrivalRadius)
      ? Math.max(12, Math.min(500, leg.arrivalRadius))
      : 36,
    label: navString(leg.label) || `${from} → ${to}`,
  };
}

export function sanitizeNavExecutor(executor, route) {
  if (!route) return null;   // an executor without its route is an orphan; drop it
  if (!executor || typeof executor !== 'object' || Array.isArray(executor)) return null;
  const legs = Array.isArray(executor.legs)
    ? executor.legs.map(sanitizeNavExecutorLeg).filter(Boolean)
    : [];
  if (!legs.length) return null;
  const status = navString(executor.status) || 'idle';
  return {
    schema: navString(executor.schema) || 'route_executor_v1',
    status,
    // A save can only be written between ticks, so a restored executor is never mid-arm. Clearing
    // armedLegIndex forces the follower to re-arm the local autopilot for the leg it resumes on,
    // which is the same edge-triggered path a fresh engage takes.
    armedLegIndex: null,
    engaged: executor.engaged === true,
    legIndex: Number.isFinite(executor.legIndex)
      ? Math.max(0, Math.min(legs.length - 1, Math.floor(executor.legIndex)))
      : 0,
    legs,
    destinationSectorId: navString(executor.destinationSectorId) || legs[legs.length - 1].toSectorId,
    interruptReason: navString(executor.interruptReason),
    brakeMode: navString(executor.brakeMode),
    handoffWU: Number.isFinite(executor.handoffWU) ? Math.max(0, executor.handoffWU) : null,
  };
}

export function sanitizeNavRoute(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) return null;
  const legs = Array.isArray(route.legs) ? route.legs.map(sanitizeNavLeg).filter(Boolean) : [];
  if (!legs.length) return null;
  const out = { legs };
  if (Number.isFinite(route.totalFuel)) out.totalFuel = Math.max(0, route.totalFuel);
  if (Number.isFinite(route.totalHops)) out.totalHops = Math.max(0, Math.floor(route.totalHops));
  if (Number.isFinite(route.totalToll)) out.totalToll = Math.max(0, route.totalToll);
  if (route.mode === 'gate' || route.mode === 'dark' || route.mode === 'spine') out.mode = route.mode;
  const missionId = navString(route.missionId);
  if (missionId) out.missionId = missionId;
  return out;
}

export function sanitizeNavLeg(leg) {
  if (!leg || typeof leg !== 'object' || Array.isArray(leg)) return null;
  const from = navString(leg.from);
  const to = navString(leg.to);
  if (!from || !to) return null;
  const out = { from, to };
  if (Number.isFinite(leg.fuel)) out.fuel = Math.max(0, leg.fuel);
  if (Number.isFinite(leg.charge)) out.charge = Math.max(0, leg.charge);
  if (Number.isFinite(leg.interdict)) out.interdict = Math.max(0, Math.min(1, leg.interdict));
  if (leg.travelVia === 'drive' || leg.travelVia === 'gate') out.travelVia = leg.travelVia;
  if (Number.isFinite(leg.toll)) out.toll = Math.max(0, leg.toll);
  const target = sanitizeNavPos(leg.target);
  if (target) {
    out.target = target;
    out.label = navString(leg.label);
    out.arrivalRadius = Number.isFinite(leg.arrivalRadius) ? Math.max(12, Math.min(500, leg.arrivalRadius)) : 36;
  }
  return out;
}

export function sanitizeNavWaypoint(waypoint, opts) {
  if (!waypoint || typeof waypoint !== 'object' || Array.isArray(waypoint)) return null;
  // Older saves kept this position after dropping its transient encounter owner.
  if (waypoint.kind === 'distress_assist') return null;
  const out = {};
  for (const field of [
    'kind', 'missionId', 'missionType', 'stationId', 'sectorId', 'sectorName',
    'label', 'reason', 'mapLabel', 'markerId', 'markerKind', 'commodityId',
    // Whose job plotted this course. Without it, dropping the job after a load leaves the course up.
    'targetSectorId', 'courseMissionId',
  ]) {
    const value = navString(waypoint[field]);
    if (value) out[field] = value;
  }
  const targetEntityId = persistentNavEntityId(waypoint.targetEntityId);
  if (targetEntityId) out.targetEntityId = targetEntityId;
  const targetWorldRecordId = navString(waypoint.targetWorldRecordId);
  if (targetWorldRecordId) out.targetWorldRecordId = targetWorldRecordId;
  // SF-244: the save carried the bound body's durable identity — re-materialize the runtime
  // stable stamp so the restored course's readers resolve the same identity the armed course
  // meant instead of failing closed to the recorded fix for the whole trip. Restore-only: the
  // stamp is re-derived, never itself persisted into save data.
  if (targetWorldRecordId && opts && opts.forRestore === true) {
    out.stable = Object.freeze({
      key: `record:${targetWorldRecordId}`, durable: true, entityId: null, stamp: null,
    });
  }
  if (Number.isFinite(waypoint.storyBeat)) out.storyBeat = waypoint.storyBeat;
  if (waypoint.onboarding === true) out.onboarding = true;
  const pos = sanitizeNavPos(waypoint.pos);
  if (pos) out.pos = pos;
  return Object.keys(out).length ? out : null;
}

export function sanitizeNavAutopilot(autopilot, opts) {
  const source = autopilot && typeof autopilot === 'object' && !Array.isArray(autopilot) ? autopilot : {};
  // A rendezvous is a live-body burn: velocity-matched against a moving ship whose motion the
  // envelope cannot resume. Captured or restored, it disengages to a replot record rather than
  // becoming a fixed-point course to stale coordinates (BLACK FLAG save contract).
  const status = navString(source.status);
  if (source.rendezvous === true || (status && status.startsWith('rendezvous-'))) {
    return {
      active: false,
      rendezvous: true,
      target: null,
      targetEntityId: null,
      label: navString(source.label) || '',
      status: 'rendezvous-replot',
      arrivalRadius: Number.isFinite(source.arrivalRadius) ? Math.max(12, Math.min(500, source.arrivalRadius)) : 36,
    };
  }
  const target = sanitizeNavPos(source.target);
  const out = {
    active: !!target && source.active === true,
    target,
    targetEntityId: persistentNavEntityId(source.targetEntityId),
    label: navString(source.label) || '',
    status: navString(source.status) || (target ? 'armed' : 'idle'),
    arrivalRadius: Number.isFinite(source.arrivalRadius) ? Math.max(12, Math.min(500, source.arrivalRadius)) : 36,
  };
  // Anvil's approach routes around the sling band. A fixed destination alone would cut through it.
  if (target && source.planetaryApproach === PLANET_SITE.id) out.planetaryApproach = PLANET_SITE.id;
  const courseMissionId = navString(source.courseMissionId);
  if (target && courseMissionId) out.courseMissionId = courseMissionId;
  const targetWorldRecordId = navString(source.targetWorldRecordId);
  if (targetWorldRecordId) {
    out.targetWorldRecordId = targetWorldRecordId;
    // Same durable-bind rehydration as the waypoint, restore-only: the burn re-proves its
    // target through the stable model every tick, and the record key is the identity the save
    // preserved — the stamp itself is re-derived, never persisted into save data.
    if (opts && opts.forRestore === true) {
      out.stable = Object.freeze({
        key: `record:${targetWorldRecordId}`, durable: true, entityId: null, stamp: null,
      });
    }
  }
  return out;
}

export function sanitizeNavPos(pos) {
  if (!pos || typeof pos !== 'object' || Array.isArray(pos)) return null;
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  return { x: pos.x, z: pos.z };
}

export function navEntityId(value) {
  if (typeof value === 'string' && value) return value;
  if (Number.isFinite(value)) return String(value);
  return null;
}

export function persistentNavEntityId(value) {
  const id = navEntityId(value);
  return id && !/^\d+$/.test(id) ? id : null;
}

export function sanitizeRestoredSettings(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (!s.gameplay || typeof s.gameplay !== 'object' || Array.isArray(s.gameplay)) s.gameplay = {};
  s.gameplay.physicsBackend = DEFAULT_PHYSICS_BACKEND;
  s.gameplay.aiBackend = DEFAULT_AI_BACKEND;
  // Saves written before the legacy flight system was deleted carry a backend name; it is ignored.
  delete s.gameplay.flightBackend;
  delete s.gameplay.pursuitSlotAssist;
  // Converge-deleted flags never resurrect from an old save.
  delete s.gameplay.simCore;
  if (s.video && typeof s.video === 'object' && !Array.isArray(s.video)) delete s.video.photoFilters;
  // H15: never restore runtimeProfile from save — it is selected by the runtime host.
  if (Object.prototype.hasOwnProperty.call(s.gameplay, 'runtimeProfile')) {
    delete s.gameplay.runtimeProfile;
  }
  // OWNER 12-11: the pointer never steers the ship. Helm Assist is deleted, not just
  // re-defaulted: any restored 'helm-assist' — however it was stored, flags or no flags —
  // reads as Pilot. No one-time gate, so no stored profile can resurrect pointer steering.
  if (s.gameplay.controlScheme === 'helm-assist') s.gameplay.controlScheme = DEFAULT_CONTROL_SCHEME;
  s.gameplay.controlSchemeV2 = true;
  s.gameplay.controlSchemeV3 = true;
  if (!VALID_CONTROL_SCHEMES.has(s.gameplay.controlScheme)) {
    s.gameplay.controlScheme = DEFAULT_CONTROL_SCHEME;
  }
  if (!VALID_MASSLINE_RELEASE_ASSISTS.has(s.gameplay.masslineReleaseAssist)) {
    s.gameplay.masslineReleaseAssist = DEFAULT_MASSLINE_RELEASE_ASSIST;
  }
  // Without this rule every out-of-domain value reaches the flight kernel untouched. The kernel
  // normalizes, so nothing crashes — but its lowercasing means a case variant like 'OFF' from a
  // hand-edited profile resolves to a legal 'off' and silently disables the assist the player
  // never turned off, while the accessibility checklist reads the same value as an enabled
  // assist. Sanitizing is the single gate that keeps those two readers agreeing.
  if (!VALID_ORBIT_ASSIST_STRENGTHS.has(s.gameplay.orbitAssistStrength)) {
    s.gameplay.orbitAssistStrength = DEFAULT_ORBIT_ASSIST_STRENGTH;
  }
  if (!VALID_TARGET_ASSIST_STRENGTHS.has(s.gameplay.targetAssistStrength)) {
    s.gameplay.targetAssistStrength = DEFAULT_TARGET_ASSIST_STRENGTH;
  }
  // Damage numbers default ON. An old save that never stored the key (or stored junk) gets the
  // shipped default; an explicit true/false is the pilot's own choice. The legacy root key never survives.
  delete s.showDamageNumbers;
  if (typeof s.gameplay.damageNumbers !== 'boolean') s.gameplay.damageNumbers = true;
  // Capture is opt-in everywhere; junk restores to the shipped off, never to on.
  if (!s.capture || typeof s.capture !== 'object' || Array.isArray(s.capture)) s.capture = {};
  s.capture.recordFlightClips = s.capture.recordFlightClips === true;
  s.gameplay.pauseOnFocusLoss = s.gameplay.pauseOnFocusLoss !== false;
  // Profile-scoped Settings that used to reset on every launch. Defaults live in gameState.js; the
  // camera keys are absent from them on purpose (their readers fall back), so an invalid value
  // is dropped rather than pinned.
  s.glassPreset = normalizeGlassPreset(s.glassPreset);
  s.gameplay.hitPips = s.gameplay.hitPips !== false;
  if (normalizeSteeringViewSetting(s.gameplay.steeringView) === undefined) delete s.gameplay.steeringView;
  for (const key of ['racingDistance', 'racingHeight', 'racingLookAhead']) {
    const value = normalizeRacingRigSetting(key, s.gameplay[key]);
    if (value === undefined) delete s.gameplay[key];
    else s.gameplay[key] = value;
  }
  if (s.gameplay.ironmanChoiceLocked !== true) delete s.gameplay.ironmanChoiceLocked;
  if (!s.audio || typeof s.audio !== 'object' || Array.isArray(s.audio)) s.audio = {};
  s.audio.muteOnFocusLoss = s.audio.muteOnFocusLoss === true;
  if (!s.video || typeof s.video !== 'object' || Array.isArray(s.video)) s.video = {};
  // Render-only NOCTURNE preferences follow the profile. Older saves inherit the shipped
  // picture, and malformed values cannot silently turn off a feature or name an unknown tier.
  // Local shadows stay opt-in like the sun pass — a missing or malformed value reads false.
  for (const key of ['nocturne', 'nocturneAtmosphere']) {
    s.video[key] = s.video[key] !== false;
  }
  s.video.nocturneShadows = s.video.nocturneShadows === true;
  if (!['auto', 'integrated', 'balanced', 'high'].includes(s.video.nocturneQuality)) {
    s.video.nocturneQuality = 'auto';
  }
  // Same hole, quieter failure: a non-numeric autosave interval makes the `intervalS > 0` guard
  // false, so interval autosave stops firing for the rest of the session with no error at all,
  // and the Settings row renders it as '[object Object]'.
  if (!Number.isFinite(s.gameplay.autosaveIntervalS) || s.gameplay.autosaveIntervalS < 0
      || s.gameplay.autosaveIntervalS > 3600) {
    s.gameplay.autosaveIntervalS = DEFAULT_AUTOSAVE_INTERVAL_S;
  }

  if (!s.controls || typeof s.controls !== 'object' || Array.isArray(s.controls)) s.controls = {};
  if (!VALID_FLIGHT_MODES.has(s.controls.flightMode)) {
    s.controls.flightMode = DEFAULT_FLIGHT_MODE;
  }
  s.controls.bindings = normalizeControlBindings(s.controls.bindings);
  if (s.controls.masslineBindingProfile !== MASSLINE_BINDING_PROFILE_LEGACY
      && s.controls.masslineBindingProfile !== MASSLINE_BINDING_PROFILE_SPACE) {
    s.controls.masslineBindingProfile = MASSLINE_BINDING_PROFILE_SPACE;
  }
  // G18-02: one-time move onto the unified defaults — strips only migration-written seats, so a
  // profile with nothing of its own reads the new table while a real remap survives untouched.
  migrateOneSetOfKeysProfile(s);
  migrateCaptureDefaultProfile(s);
  if (!s.controls.gamepad || typeof s.controls.gamepad !== 'object' || Array.isArray(s.controls.gamepad)) {
    s.controls.gamepad = { enabled: true, deadzone: 0.12, invertY: false };
  }
  const gp = s.controls.gamepad;
  if (typeof gp.enabled !== 'boolean') gp.enabled = true;
  if (typeof gp.deadzone !== 'number' || !(gp.deadzone >= 0 && gp.deadzone <= 1)) gp.deadzone = 0.12;
  if (typeof gp.invertY !== 'boolean') gp.invertY = false;
  // Preserve both older control schemes, including the original aim-linked twin-stick.
  if (gp.scheme !== 'twinstick' && gp.scheme !== 'drive') gp.scheme = 'independent';
  if (typeof gp.schemeSuggested !== 'boolean') gp.schemeSuggested = false;
  // FB-004: pad response tuning. 'linear' is the shipped curve; deadzoneRight absent/invalid
  // inherits the shared deadzone at tick time rather than pinning a stale number here; the
  // sensitivities normalize to 1 like every other positive-scalar setting.
  if (gp.curve !== 'linear' && gp.curve !== 'expo') delete gp.curve;
  if (typeof gp.deadzoneRight !== 'number' || !(gp.deadzoneRight >= 0 && gp.deadzoneRight <= 1)) {
    delete gp.deadzoneRight;
  }
  if (typeof gp.sensitivityAim !== 'number' || !(gp.sensitivityAim > 0)) delete gp.sensitivityAim;
  if (typeof gp.sensitivityFly !== 'number' || !(gp.sensitivityFly > 0)) delete gp.sensitivityFly;
  // FB-004: pointer aim tuning rides its own subtree so a pad-less player never carries pad noise.
  if (!s.controls.mouse || typeof s.controls.mouse !== 'object' || Array.isArray(s.controls.mouse)) {
    s.controls.mouse = { sensitivity: 1, invertY: false };
  }
  const mouse = s.controls.mouse;
  if (typeof mouse.sensitivity !== 'number' || !(mouse.sensitivity > 0)) mouse.sensitivity = 1;
  if (typeof mouse.invertY !== 'boolean') mouse.invertY = false;
  if (!s.accessibility || typeof s.accessibility !== 'object' || Array.isArray(s.accessibility)) {
    s.accessibility = {};
  }
  // FB-005: rumble is its own accessibility axis, never tied to reduce-motion. Profile-scoped.
  const haptics = s.accessibility.haptics;
  if (haptics !== 'off' && haptics !== 'low' && haptics !== 'full') s.accessibility.haptics = 'full';
  // FB-113: hold-to-toggle is a per-verb boolean set; unknown verbs and non-true values drop out.
  // The verb list is the one input.js publishes — keep this gate in step with it.
  const htt = s.accessibility.holdToToggle;
  const httClean = {};
  if (htt && typeof htt === 'object' && !Array.isArray(htt)) {
    for (const verb of HOLD_TO_TOGGLE_ACTIONS) if (htt[verb] === true) httClean[verb] = true;
  }
  s.accessibility.holdToToggle = httClean;
  // Touch (P1-12): { enabled } where enabled is true/false/null (null = auto-detect on touch devices).
  if (!s.controls.touch || typeof s.controls.touch !== 'object' || Array.isArray(s.controls.touch)) {
    s.controls.touch = { enabled: null };
  }
  const tc = s.controls.touch;
  if (tc.enabled !== true && tc.enabled !== false) tc.enabled = null;
  // PRO-08: the overlay's own size and thumb placement ride along in the same object. Sanitizing
  // them here (rather than letting the builder clamp) is what makes the choice survive a reload,
  // and it keeps a hand-edited save from writing CSS it should not.
  if (typeof tc.scale !== 'number' || !Number.isFinite(tc.scale) || tc.scale <= 0) delete tc.scale;
  // Clamp in the slider's own units first, then snap by scaling by 20 and rounding an integer:
  // 0.05 is not exactly representable, so dividing by it would persist 1.2500000000000002.
  else tc.scale = Math.round(Math.min(1.6, Math.max(0.8, tc.scale)) * 20) / 20;
  if (tc.layout !== 'standard' && tc.layout !== 'lefty' && tc.layout !== 'compact') delete tc.layout;
  return s;
}

export function normalizeControlBindings(bindings) {
  if (bindings == null) return null;
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return null;
  const out = {};
  for (const action in bindings) {
    if (isUnsafePlainKey(action)) continue;
    const raw = bindings[action];
    const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
    const clean = [];
    for (const code of list) {
      if (typeof code !== 'string') continue;
      const trimmed = code.trim();
      if (trimmed) clean.push(trimmed);
    }
    if (clean.length || (Array.isArray(raw) && raw.length === 0)) out[action] = clean;
  }
  return Object.keys(out).length ? out : null;
}

// Burn-window fields are sim state despite the underscore convention (they decide whether
// boost thrust exists — a save mid-window must resume inside the same window or the replay
// diverges). _burnActive stays transient: it is re-derived every tick anyway.
export const BOOST_SIM_STATE_KEYS = new Set(['_burnT', '_burnCdT', '_burnDir', '_boostArmed']);


export function freezeInventoryPage(page) {
  if (page && typeof page === 'object' && !Object.isFrozen(page)) {
    for (const key in page) freezeInventoryPage(page[key]);
    Object.freeze(page);
  }
  return page;
}
