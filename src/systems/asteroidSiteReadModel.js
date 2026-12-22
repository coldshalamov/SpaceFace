// Site read/projection vocabulary shared by the native owner and detached mirror readers.
// No init/update/production/materialization authority is reachable through this module.
// Runtime reconciliation operates only on caller-owned records: the native owner supplies its
// durable record; the public mirror boundary below first clones that one site's save-safe data.
import { COLS, ROWS, generateDrillField, resolveBoreFamily, normalizeClearedTiles, applyClearedTiles, applyFlaggedTiles, applyRubbleTiles, applyFillMarks, FILL_TILE, tileIndex, entryShaftIndex } from './drillFieldModel.js';
import { applySealedDeadDropCap, sealedDeadDropCapMissing } from './boreDeadDrop.js';
import { PACKED_FILL, SITE_MACHINE_BY_ID, SITE_RECIPE_BY_ID, SITE_BALANCE, classifySiteSpecialization } from '../data/sites.js';
import { siteSeating, neighbourLift, buildRockReport } from './siteReport.js';
import { contactProfile, machineCapability, clamp01, round3 } from './siteProduction.js';
import { buildComponents, buildPowerComponents, laneCapacity, laneThroughput, storeTotal, reconcileStores, previewStoreReconciliation, wouldOwnComponent, stagedCourierLoad } from './siteLogistics.js';
import { paintStructuralFalls } from './siteStructuralModel.js';
import { validateSurveyTarget } from './siteSurvey.js';
import { solveRadiatorThermal, radiatorSignature } from './siteRadiatorReadModel.js';
import { sellableCargoQuantity } from './cargoReservations.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { EXCAVATION_ROBOT } from '../data/automation.js';
import {
  evaluateSubterraneanSynergies,
  generateInteriorCutawaySchematic,
  findBestBlueprintSeats,
} from './asteroidInteriorPuzzle.js';
import {
  ensureEmpireState,
  getEmpireModifiers,
  getActiveWeather,
  getSiteDroneCapacity,
  computeSectorSupplyMatrix,
} from './beltEmpireSystem.js';

export function getAsteroidSiteFromState(state, siteId) {
  const byId = state && state.sites && state.sites.byId;
  if (!byId || siteId == null) return null;
  return byId[siteId] || null;
}

export function findAsteroidSiteFromState(state, asteroidId) {
  if (asteroidId == null) return null;
  const sites = state && state.sites;
  const byId = sites && sites.byId;
  if (!byId || typeof byId !== 'object') return null;
  const order = Array.isArray(sites.order) ? sites.order : Object.keys(byId);
  for (const siteId of order) {
    const site = byId[siteId];
    if (site && site.asteroidId === asteroidId) return site;
  }
  return null;
}

function cloneAsteroidSiteForRead(site) {
  // Site records are save-safe plain data.  JSON cloning deliberately keeps
  // this boundary independent of structured-clone availability in probes and
  // browser builds while ensuring the projection's lane-store reconciliation
  // cannot mutate the mirrored record.
  return JSON.parse(JSON.stringify(site));
}

function isolatedAsteroidSitesView(state, siteId) {
  const site = getAsteroidSiteFromState(state, siteId);
  if (!site) return null;
  const sites = state && state.sites && typeof state.sites === 'object'
    ? state.sites : { byId: {} };
  const isolatedState = {
    ...(state || {}),
    sites: {
      ...sites,
      byId: { ...(sites.byId || {}), [siteId]: cloneAsteroidSiteForRead(site) },
    },
  };
  const view = Object.create(asteroidSiteReadMethods);
  view.state = isolatedState;
  view._rt = new Map();
  view._surveyByAsteroid = new Map();
  view._accessCache = null;
  return view;
}

/** Pure projection for a mirrored site record.  The source state is untouched. */
export function projectAsteroidSiteFromState(state, siteId) {
  const view = isolatedAsteroidSitesView(state, siteId);
  return view ? asteroidSiteReadMethods.projection.call(view, siteId) : null;
}

/** Pure packed-fill preflight for a mirrored state. It never spends a block or changes a cell. */
export function canPackFillAsteroidSiteFromState(state, request) {
  const site = findAsteroidSiteFromState(state, request && request.asteroidId);
  const view = site ? isolatedAsteroidSitesView(state, site.id) : null;
  if (!view) return { ok: false, reason: 'fill-no-claim', missing: {} };
  view.siteForAsteroid = (asteroidId) => findAsteroidSiteFromState(view.state, asteroidId);
  return asteroidSiteReadMethods.canPackFill.call(view, request || {});
}

/** Pure placement preflight for a mirrored state.  It never commits materials or a machine. */
export function canInstallAsteroidSiteFromState(state, request) {
  const siteId = request && request.siteId;
  const asteroidId = request && request.asteroidId;
  const view = siteId != null
    ? isolatedAsteroidSitesView(state, siteId)
    : (() => {
      const site = findAsteroidSiteFromState(state, asteroidId);
      return site ? isolatedAsteroidSitesView(state, site.id) : null;
    })();
  if (!view) {
    // Preserve the authority's reason vocabulary for a cold first-install
    // preview, where no durable site exists yet.
    const coldView = Object.create(asteroidSiteReadMethods);
    coldView.state = state || {};
    coldView._rt = new Map();
    coldView._surveyByAsteroid = new Map();
    coldView._accessCache = null;
    return asteroidSiteReadMethods.canInstall.call(coldView, request || {});
  }
  // The mirror may intentionally omit full entity.data rows; a durable site
  // record is sufficient for this read-only preflight's identity check.
  view.siteForAsteroid = (asteroidId) => findAsteroidSiteFromState(view.state, asteroidId);
  return asteroidSiteReadMethods.canInstall.call(view, request || {});
}

export function createAsteroidSiteMirrorReadView(state, siteId, cloneReadValue) {
  const source = getAsteroidSiteFromState(state, siteId);
  if (!source || typeof source !== 'object') return null;
  const sites = state && state.sites && typeof state.sites === 'object' ? state.sites : {};
  const isolated = {
    ...(state || {}),
    sites: {
      ...sites,
      byId: { ...(sites.byId || {}), [siteId]: cloneReadValue(source) },
    },
  };
  const view = Object.create(asteroidSiteReadMethods);
  view.state = isolated;
  view._rt = new Map();
  view._surveyByAsteroid = new Map();
  view._accessCache = null;
  view.siteForAsteroid = (asteroidId) => findAsteroidSiteFromState(view.state, asteroidId);
  return view;
}

function constructionAccess(field, machines, start, excluded = -1) {
  const occupied = new Set((machines || []).map((m) => tileIndex(m.col, m.row)));
  const open = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS
    && tileIndex(c, r) !== excluded && !occupied.has(tileIndex(c, r))
    && field[c]?.[r]?.type === 'empty' && !field[c][r].structure;
  const reachable = new Uint8Array(COLS * ROWS);
  if (!start || !open(start.col, start.row)) return reachable;
  const queue = [start];
  reachable[tileIndex(start.col, start.row)] = 1;
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const c = cell.col + dc; const r = cell.row + dr;
      const idx = tileIndex(c, r);
      if (!open(c, r) || reachable[idx]) continue;
      reachable[idx] = 1; queue.push({ col: c, row: r });
    }
  }
  return reachable;
}

const NEIGHBOUR_SEAT_CACHE = new Map();
// The entity record is the freshest copy of the bore flags; _rockField paints the
// entity list whenever it is an array and the site mirror only otherwise. The
// seating stamp keys on that same effective list, so a site-only edit under an
// entity override cannot bust the cache and an entity-only edit always does.
function effectiveFlagList(site, dd, key) {
  return dd && Array.isArray(dd[key]) ? dd[key] : site[key];
}
function seatingStamp(site, dd) {
  // Every input the _rockField miss path can paint from, by value: the effective
  // seed and resolved bore family behind generateDrillField, the cleared list,
  // each fall's cell and contact-bearing tile fields, the sealed dead-drop
  // mouth, and the five effective flag lists. Lists are keyed on their
  // normalized contents (the exact set the painters apply), so lengths alone
  // cannot hide a same-size swap and reordered entries cannot bust the cache.
  // A hit then proves the cached share was measured on this exact rock shape.
  const rawSeed = Number.isFinite(site.boreSeed) ? site.boreSeed : site.asteroidId;
  const seed = (rawSeed >>> 0) || 1;
  const norm = (list) => normalizeClearedTiles(list).join(',');
  const falls = site.structure && Array.isArray(site.structure.falls) ? site.structure.falls : [];
  // Mirror paintStructuralFalls (siteStructuralModel.js:309): a falsy fall or a
  // tile-less fall paints nothing, so both stamp nothing beyond presence. A
  // present tile stamps type/ore/vented plus a hazard tri-state
  // (true/false/absent): at a sealed dead-drop mouth the cap decision reads
  // tile.hazard === true exactly (boreDeadDrop.js:229), so hazard must bust.
  const fallStamp = falls
    .filter((f) => !!f)
    .map((f) => {
      const tile = f.tile;
      const tileStamp = tile
        ? `${tile.type || ''}:${tile.ore || ''}:${tile.vented ? 1 : 0}:${tile.hazard === true ? 1 : tile.hazard === false ? 0 : -1}`
        : 'x';
      return `${f.col},${f.row}:${tileStamp}`;
    }).join('|');
  // Exactly as sealedMouth reads the drop: only a sealed drop paints (and
  // clears) the mouth, so witnessed/stacks/room never reach the field.
  const drop = site.deadDrop;
  let deadStamp = '-';
  if (drop && drop.sealed === true && drop.mouth) {
    const col = Math.trunc(Number(drop.mouth.col));
    const row = Math.trunc(Number(drop.mouth.row));
    if (Number.isInteger(col) && Number.isInteger(row)) deadStamp = `${col},${row}`;
  }
  const machines = (Array.isArray(site.machines) ? site.machines : [])
    .filter((m) => m != null)
    .map((m) => `${m.defId}@${m.col},${m.row}:${m.mode || ''}`).sort().join('|');
  return [
    seed, resolveBoreFamily(site),
    norm(site.cleared),
    norm(effectiveFlagList(site, dd, 'drillVented')),
    norm(effectiveFlagList(site, dd, 'drillScars')),
    norm(effectiveFlagList(site, dd, 'drillRubble')),
    norm(effectiveFlagList(site, dd, 'drillFill')),
    norm(effectiveFlagList(site, dd, 'drillFaults')),
    fallStamp, deadStamp, machines,
  ].join('#');
}

export const asteroidSiteReadMethods = {
  /** How well this rock was dug: the share of useful rock its machines touch. Pure read. */
  siteSeating(site) {
    if (!site) return siteSeating(null);
    return siteSeating(site, this._runtime(site).geo);
  },

  /** What this rock's linked neighbours of other trades add to it. Pure read. */
  neighbourLift(site) {
    const byId = this.state && this.state.sites && this.state.sites.byId;
    if (!site || !byId) return neighbourLift(null);
    // The common case, a rock with no line in or out, costs one pass over the claims.
    return neighbourLift(site, byId, (other) => this._seatingShareOf(other));
  },

  /**
   * A NEIGHBOUR's seating, read without touching its record. A read view clones only the rock it
   * was asked about, and `_runtime` re-homes lane stock on the record it is given, so a neighbour
   * is measured straight off its rock here. (The sim's owner overrides this with its own cached
   * runtime, which it is allowed to keep.)
   */
  _seatingShareOf(other) {
    const rt = this._rt && this._rt.get(other.id);
    if (rt && rt.field && !rt.fieldDirty && !rt.geoDirty) return siteSeating(other, rt.geo).share;
    // Rebuilding a rock costs about 2 ms and the rover board re-reads its claim on every change,
    // so a neighbour's answer is kept until that neighbour's digging or machines change. This is
    // the display side only: the sim's owner never comes through here.
    const ent = this.state && this.state.entities && this.state.entities.get ? this.state.entities.get(other.asteroidId) : null;
    const stamp = seatingStamp(other, ent && ent.data);
    const kept = NEIGHBOUR_SEAT_CACHE.get(other.id);
    if (kept && kept.stamp === stamp) return kept.share;
    const field = this._rockField(other);
    const geo = {};
    for (const m of Array.isArray(other.machines) ? other.machines : []) {
      geo[m.id] = contactProfile(field, m.col, m.row, COLS, ROWS);
    }
    const share = siteSeating(other, geo).share;
    if (NEIGHBOUR_SEAT_CACHE.size >= 128) NEIGHBOUR_SEAT_CACHE.delete(NEIGHBOUR_SEAT_CACHE.keys().next().value);
    NEIGHBOUR_SEAT_CACHE.set(other.id, { stamp, share });
    return share;
  },

  /** The rock as this claim knows it: generated from the seed, then every saved list applied. */
  _rockField(site) {
    const seed = Number.isFinite(site.boreSeed) ? site.boreSeed : site.asteroidId;
    const field = generateDrillField((seed >>> 0) || 1, resolveBoreFamily(site));
    applyClearedTiles(field, site.cleared);
    // A fallen slab is rock again, painted after the cleared list reopens the cell.
    paintStructuralFalls(field, site.structure);
    // The sealed mouth is a cap even when an older cleared list still names it.
    applySealedDeadDropCap(site, field);
    // Vented seams and seismic faults live on the asteroid record, outside site.cleared.
    // Paint them so contact reads (gas taps, fracture scars) stay truthful off-session.
    // A resident rock's data is the freshest copy; an off-sector claim reads its own
    // mirrors (kept by copyDrillSessionAccounting and re-stamped on rematerialize).
    const ent = this.state.entities && this.state.entities.get ? this.state.entities.get(site.asteroidId) : null;
    const dd = ent && ent.data;
    const flagList = (key) => effectiveFlagList(site, dd, key);
    applyFlaggedTiles(field, flagList('drillVented'), (t) => { if (t.type === 'empty') t.vented = true; });
    applyFlaggedTiles(field, flagList('drillScars'), (t) => { if (t.type === 'empty') t.scar = true; });
    // Live order (drill.js begin): rubble first, faults last, so a seismic shot that softened
    // standing fill keeps the mark on the rebuilt field.
    applyRubbleTiles(field, flagList('drillRubble'));
    applyFillMarks(field, flagList('drillFill'));
    applyFlaggedTiles(field, flagList('drillFaults'), (t) => { if (t.type !== 'empty') t.fault = true; });
    return field;
  },

  siteForAsteroid(asteroidId) {
    if (asteroidId == null) return null;
    const ent = this.state.entities && this.state.entities.get ? this.state.entities.get(asteroidId) : null;
    const siteId = ent && ent.data && ent.data.siteId;
    if (!siteId) return null;
    const site = this.state.sites && this.state.sites.byId[siteId];
    return (site && (site.asteroidId === asteroidId)) ? site : null;
  },

  getSite(siteId) {
    return getAsteroidSiteFromState(this.state, siteId);
  },

  machineAt(site, col, row) {
    if (!site) return null;
    for (const m of site.machines) {
      if (m.col === col && m.row === row) return m;
    }
    return null;
  },

  hasCore(site) {
    return !!site && site.machines.some((m) => m.defId === 'sm_massline_core');
  },

  _runtime(site) {
    let rt = this._rt.get(site.id);
    if (!rt) {
      rt = { field: null, fieldDirty: true, netDirty: true, geoDirty: true, status: {}, compRatio: {}, laneComps: [], powerComps: [], stores: {}, capacity: {}, geo: {} };
      this._rt.set(site.id, rt);
    }
    if (rt.field && sealedDeadDropCapMissing(rt.field, site)) rt.fieldDirty = true;
    if (rt.fieldDirty || !rt.field) {
      rt.field = this._rockField(site);
      rt.fieldDirty = false;
      rt.geoDirty = true;
      // Power runs through crystal and copper left in the rock, so a changed field can join or
      // split the power networks.
      rt.netDirty = true;
    }
    if (rt.netDirty) {
      const machineCells = new Map();
      for (const m of site.machines) machineCells.set(tileIndex(m.col, m.row), m.id);
      // Veins conduct: crystal and copper left in the rock carry power like a laid cable.
      rt.powerComps = buildPowerComponents(rt.field, site.overlays.power, machineCells, COLS, ROWS);
      rt.laneComps = buildComponents(new Set(site.overlays.lane), machineCells, COLS);
      // Re-home persisted lane stock onto the new topology, then persist the mapping back.
      const merged = reconcileStores(site.laneStores, rt.laneComps);
      site.laneStores = rt.laneComps.map((comp) => ({ cells: comp.cells.slice(), store: merged[comp.key] || {} }));
      rt.stores = {};
      rt.capacity = {};
      rt.throughput = {};
      const machineDefs = new Map(site.machines.map((m) => [m.id, m.defId]));
      rt.machineDefs = machineDefs;
      const machineById = new Map();
      for (const m of site.machines) if (!machineById.has(m.id)) machineById.set(m.id, m);
      for (let i = 0; i < rt.laneComps.length; i++) {
        const comp = rt.laneComps[i];
        rt.throughput[comp.key] = laneThroughput(comp, (mid) => machineDefs.get(mid));
        rt.stores[comp.key] = site.laneStores[i].store;
        rt.capacity[comp.key] = laneCapacity(comp, (mid) => {
          const m = machineById.get(mid);
          const def = m && SITE_MACHINE_BY_ID.get(m.defId);
          return (def && def.storeBonus) || 0;
        });
      }
      rt.laneCompByMachine = {};
      for (const comp of rt.laneComps) {
        for (const mid of comp.machineIds) rt.laneCompByMachine[mid] = comp.key;
      }
      rt.powerCompByMachine = {};
      for (const comp of rt.powerComps) {
        for (const mid of comp.machineIds) rt.powerCompByMachine[mid] = comp.key;
      }
      rt.netDirty = false;
    }
    if (rt.geoDirty) {
      rt.geo = {};
      for (const m of site.machines) {
        rt.geo[m.id] = contactProfile(rt.field, m.col, m.row, COLS, ROWS);
      }
      rt.geoDirty = false;
    }
    return rt;
  },

  canInstall({ asteroidId, defId, col, row, preview = false }) {
    const def = SITE_MACHINE_BY_ID.get(defId);
    if (!def) return { ok: false, reason: 'unknown-machine', missing: {}, profile: null };
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= COLS || row < 0 || row >= ROWS) {
      return { ok: false, reason: 'out-of-bounds', missing: {}, profile: null };
    }
    const ent = this.state.entities && this.state.entities.get ? this.state.entities.get(asteroidId) : null;
    if (!ent || ent.type !== 'asteroid') return { ok: false, reason: 'no-asteroid', missing: {}, profile: null };

    const site = this.siteForAsteroid(asteroidId);
    const d = this.state.drill;
    const sessionHere = !!(d && d.active && d.asteroidId === asteroidId && d.field);
    // Field truth: the live session field when drilling, else the durable record.
    let field = null;
    if (sessionHere) field = d.field;
    else if (site) field = this._runtime(site).field;
    else return { ok: false, reason: 'no-session', missing: {}, profile: null };

    const tile = field[col] && field[col][row];
    if (!tile || tile.type !== 'empty') return { ok: false, reason: 'not-hollow', missing: {}, profile: null };
    // This is the permanent arrival and return socket, even after the rover moves away.
    // In particular a non-removable Core must never turn the next visit into a blocked spawn.
    if (col === Math.floor(COLS / 2) && row === 0) {
      return { ok: false, reason: 'entry-reserved', missing: {}, profile: null };
    }
    if (site && this.machineAt(site, col, row)) return { ok: false, reason: 'occupied', missing: {}, profile: null };
    if (sessionHere && d.avatar && d.avatar.col === col && d.avatar.row === row) {
      return { ok: false, reason: 'rover-here', missing: {}, profile: null };
    }
    if (def.unique && site && site.machines.some((m) => m.defId === defId)) {
      return { ok: false, reason: 'unique', missing: {}, profile: null };
    }

    // PQ-024 / PQ-145.01: the first machine commits the claim survey. When a survey exists
    // but no longer matches the rock (the assayed formation was drilled into), that commit
    // refuses VISIBLY — it never silently rerolls to a different formation. Same gate for
    // Core and for any other first install; later machines on an already-staked claim skip it.
    if (!(site && site.anchored)
      && this._surveyAdoption(site, asteroidId, field).status === 'stale') {
      return { ok: false, reason: 'survey-stale', missing: {}, profile: null };
    }

    // Brief §5 learning curve: before the claim is staked, installation is physical — the rover
    // must be beside the cell. Once the first machine has anchored the site, construction can
    // reach farther along excavated tunnels; sealed cavities still need a physical access path.
    const anchored = !!(site && site.anchored);
    if (!anchored) {
      if (!sessionHere) return { ok: false, reason: 'no-session', missing: {}, profile: null };
      const dc = Math.abs((d.avatar ? d.avatar.col : -99) - col);
      const dr = Math.abs((d.avatar ? d.avatar.row : -99) - row);
      if (dc + dr !== 1) return { ok: false, reason: 'rover-not-adjacent', missing: {}, profile: null };
    }

    const accessFrom = sessionHere ? d.avatar : { col: Math.floor(COLS / 2), row: 0 };
    const access = this._accessCache;
    if (!access || access.field !== field || access.col !== accessFrom?.col || access.row !== accessFrom?.row
      || access.machineCount !== (site?.machines.length || 0)) {
      this._accessCache = { field, col: accessFrom?.col, row: accessFrom?.row,
        machineCount: site?.machines.length || 0, cells: constructionAccess(field, site?.machines, accessFrom) };
    }
    if (!this._accessCache.cells[tileIndex(col, row)]) {
      return { ok: false, reason: 'no-access-route', missing: {}, profile: null };
    }

    const profile = contactProfile(field, col, row, COLS, ROWS);
    // A vented seam qualifies a gas tap the same as a sealed pocket — the tap just pays less.
    if (def.requiresContact === 'gas' && (profile.gas + (profile.vented || 0)) <= 0) {
      return { ok: false, reason: 'needs-gas-contact', missing: {}, profile };
    }

    const missing = this._missingMaterials(site, def.cost, this._fundingStoresFor(site, col, row));
    if (Object.keys(missing).length) return { ok: false, reason: 'materials', missing, profile };
    const check = { ok: true, reason: null, missing: {}, profile };
    if (preview && sessionHere) {
      const shaft = entryShaftIndex();
      check.sealsReturn = this._accessCache.cells[shaft] === 1
        && constructionAccess(field, site?.machines, accessFrom, tileIndex(col, row))[shaft] === 0;
    }
    return check;
  },

  /**
   * Can this hollow cell be packed solid again (sites.js PACKED_FILL)? Pure read.
   * Fill is rover work inside a staked claim: the rig must be in the rock and able to reach the
   * cell. It never goes where something else lives: a machine, the rover, the entrance, a cable or
   * lane, a planted charge, a vented seam a gas tap may still be sipping.
   * With `preview`, also says what the block gives the machines beside it (`gain`) and whether it
   * cuts the rover's way back to the entrance (`sealsReturn`, a warning: fill can be bored again).
   * @returns {{ ok:boolean, reason:string|null, missing:Object, gain?:Object, sealsReturn?:boolean }}
   */
  canPackFill({ asteroidId, col, row, preview = false }) {
    const no = (reason, missing = {}) => ({ ok: false, reason, missing });
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= COLS || row < 0 || row >= ROWS) {
      return no('out-of-bounds');
    }
    const site = this.siteForAsteroid(asteroidId);
    if (!site || !site.anchored) return no('fill-no-claim');
    const d = this.state.drill;
    if (!(d && d.active && d.asteroidId === asteroidId && d.field)) return no('no-session');
    const field = d.field;
    const tile = field[col] && field[col][row];
    if (!tile) return no('out-of-bounds');
    if (tile.type !== 'empty') return no('fill-solid');
    if (tile.structure || this.machineAt(site, col, row)) return no('occupied');
    const idx = tileIndex(col, row);
    if (idx === entryShaftIndex()) return no('entry-reserved');
    if (d.avatar && d.avatar.col === col && d.avatar.row === row) return no('rover-here');
    if (tile.vented) return no('fill-vented');
    if (site.overlays && (site.overlays.power.includes(idx) || site.overlays.lane.includes(idx))) return no('fill-line');
    if (d.charge && d.charge.col === col && d.charge.row === row) return no('fill-charge');
    const mouth = site.deadDrop && site.deadDrop.mouth;
    if (mouth && Math.trunc(Number(mouth.col)) === col && Math.trunc(Number(mouth.row)) === row) return no('occupied');

    const reach = constructionAccess(field, site.machines, d.avatar);
    if (!reach[idx]) return no('no-access-route');

    const missing = this._missingMaterials(site, PACKED_FILL.cost, this._fundingStoresFor(site, col, row));
    if (Object.keys(missing).length) return no('materials', missing);

    const check = { ok: true, reason: null, missing: {} };
    if (preview) {
      const shaft = entryShaftIndex();
      check.sealsReturn = reach[shaft] === 1
        && constructionAccess(field, site.machines, d.avatar, idx)[shaft] === 0;
      const swap = this._previewCellSwap(site, field, col, row, FILL_TILE());
      check.gain = swap ? { ...swap.gained, machineCount: swap.machineCount } : null;
    }
    return check;
  },

  /**
   * What the machines around one cell gain or lose if that cell became `nextTile`. Pure read over
   * the given field. Null when no machine beside the cell reads the rock.
   */
  _previewCellSwap(site, field, c, r, nextTile) {
    const neighbors = [];
    for (const machine of site.machines) {
      const def = SITE_MACHINE_BY_ID.get(machine.defId);
      const recipe = SITE_RECIPE_BY_ID.get(machine.mode);
      if (!def || (!def.usesGeology && !recipe?.contactKinds?.length && !recipe?.contactOres?.length)) continue;
      // A raid-switched-off neighbour gains nothing from the swap until it is
      // back on (strict >: equality is back on): promising its gain here would
      // promise output the yard cannot make while it is dark.
      if (Number(machine.raidDownUntil) > (this.state?.simTime || 0)) continue;
      if (Math.abs(machine.col - c) > 1 || Math.abs(machine.row - r) > 1) continue;
      if (machine.col === c && machine.row === r) continue;
      neighbors.push({ machine, def });
    }
    if (!neighbors.length) return null;
    // Only the swapped cell's tile can change any neighbour's ring read, so
    // stage the swap in place (restored in finally) instead of copying the
    // whole field per preview. Synchronous and restored before return: the
    // caller's field is byte-identical afterwards.
    const beforeCaps = neighbors.map(({ machine, def }) => {
      const geo = contactProfile(field, machine.col, machine.row, COLS, ROWS);
      return { geo, cap: machineCapability(def, geo, machine.mode) };
    });
    // Gains and losses are kept apart per machine, so one machine's gain never hides another's loss.
    const gained = { contacts: 0, power: 0, processBonus: 0, rate: 0 };
    const lost = { contacts: 0, power: 0, processBonus: 0, rate: 0 };
    const rateDelta = {};
    const savedTile = field[c][r];
    field[c][r] = nextTile;
    try {
      neighbors.forEach(({ machine, def }, index) => {
        const geoBefore = beforeCaps[index].geo;
        const capBefore = beforeCaps[index].cap;
        const geoAfter = contactProfile(field, machine.col, machine.row, COLS, ROWS);
        const capAfter = machineCapability(def, geoAfter, machine.mode);
        const moves = {
          contacts: (geoAfter.solid | 0) - (geoBefore.solid | 0),
          power: capAfter.powerGen - capBefore.powerGen,
          processBonus: capAfter.processMultiplier - capBefore.processMultiplier,
        };
        for (const key of Object.keys(moves)) {
          if (moves[key] > 0) gained[key] += moves[key];
          else lost[key] -= moves[key];
        }
        const goods = Object.keys(capBefore.outputsPerMin || {});
        for (const goodId of Object.keys(capAfter.outputsPerMin || {})) {
          if (!goods.includes(goodId)) goods.push(goodId);
        }
        for (const goodId of goods) {
          const delta = (Number(capAfter.outputsPerMin[goodId]) || 0)
            - (Number(capBefore.outputsPerMin[goodId]) || 0);
          if (Math.abs(delta) > 1e-9) rateDelta[goodId] = (rateDelta[goodId] || 0) + delta;
        }
      });
    } finally {
      field[c][r] = savedTile;
    }
    for (const delta of Object.values(rateDelta)) {
      if (delta > 0) gained.rate += delta;
      else lost.rate -= delta;
    }
    for (const side of [gained, lost]) {
      side.power = round3(side.power);
      side.processBonus = round3(side.processBonus);
      side.rate = Math.round(side.rate * 1000) / 1000;
    }
    return { gained, lost, rateDelta, machineCount: neighbors.length };
  },

  previewBreak(siteId, col, row) {
    const site = this.getSite(siteId);
    if (!site) return null;
    const c = col | 0;
    const r = row | 0;
    const rt = this._runtime(site);
    const field = rt && rt.field;
    const tile = field && field[c] && field[c][r];
    if (!tile || tile.type === 'empty') return null;
    const swap = this._previewCellSwap(site, field, c, r, {
      type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0,
    });
    if (!swap) return null;
    return {
      contactsLost: swap.lost.contacts,
      powerLost: swap.lost.power,
      processBonusLost: swap.lost.processBonus,
      rateLost: swap.lost.rate,
      rateDelta: swap.rateDelta,
      machineCount: swap.machineCount,
    };
  },

  _fundingStoresFor(site, col, row) {
    if (!site) return [];
    // Reconcile FIRST: laneStores must reflect the current topology before eligibility is
    // computed. A pending setOverlay leaves stale pre-change cell lists on the persisted stores,
    // and intersecting against those let an install beside the MINORITY half of a fresh split
    // consume stock the reconcile was about to hand to the majority (round-3 finding).
    this._runtime(site);
    const machineCells = new Map();
    for (const m of site.machines) machineCells.set(tileIndex(m.col, m.row), m.id);
    const comp = wouldOwnComponent(
      new Set(site.overlays.lane), machineCells, COLS, tileIndex(col, row),
    );
    if (!comp) return [];
    const owned = new Set(comp.cells);
    return site.laneStores.filter((ls) => (ls.cells || []).some((c) => owned.has(c)));
  },

  _missingMaterials(site, cost, fundingStores) {
    const missing = {};
    const stores = Array.isArray(fundingStores) ? fundingStores : [];
    for (const goodId of Object.keys(cost || {}).sort()) {
      let need = cost[goodId];
      for (const ls of stores) need -= Math.floor(Math.max(0, Number(ls.store[goodId]) || 0));
      need -= sellableCargoQuantity(this.state, goodId);
      if (need > 0) missing[goodId] = need;
    }
    return missing;
  },

  _surveyAdoption(site, asteroidId, field) {
    const sv = this._surveyByAsteroid.get(asteroidId);
    if (!sv) return { status: 'derive', survey: null };
    if (sv.seed !== (((asteroidId >>> 0) || 1)) || !field) return { status: 'stale', survey: sv };
    if (!validateSurveyTarget({ material: sv.material, cells: sv.cells }, field, COLS, ROWS)) {
      return { status: 'stale', survey: sv };
    }
    return { status: 'adopt', survey: sv };
  },

  surveyStatusFor(asteroidId) {
    if (asteroidId == null) return null;
    const site = this.siteForAsteroid(asteroidId);
    if (site && site.survey) {
      return {
        state: site.survey.lifecycle,
        volatile: false,
        targetId: site.survey.targetId,
        material: site.survey.material,
        cells: site.survey.cells.length,
        revealed: site.survey.revealedCells.length,
        receipt: site.survey.receipt ? { ...site.survey.receipt } : null,
      };
    }
    if (site && site.anchored) return null;
    const sv = this._surveyByAsteroid.get(asteroidId);
    if (sv) {
      return {
        state: 'cold', volatile: true, targetId: sv.targetId, material: sv.material,
        cells: sv.cells.length, revealed: sv.revealed.length, receipt: null,
      };
    }
    if (site) {
      return { state: 'cold', volatile: true, targetId: null, material: null, cells: 0, revealed: 0, receipt: null };
    }
    return null;
  },

  surveyCellRole(asteroidId, idx) {
    if (asteroidId == null || !Number.isFinite(idx)) return null;
    const site = this.siteForAsteroid(asteroidId);
    if (site && site.survey) {
      if (!site.survey.cells.includes(idx)) return null;
      return {
        material: site.survey.material,
        revealed: site.survey.revealedCells.includes(idx),
        state: site.survey.lifecycle,
        volatile: false,
      };
    }
    const sv = this._surveyByAsteroid.get(asteroidId);
    if (!sv || (site && site.anchored) || !sv.cells.includes(idx)) return null;
    return { material: sv.material, revealed: sv.revealed.includes(idx), state: 'cold', volatile: true };
  },

  previewMachineRemoval(siteId, machineId) {
    const site = this.getSite(siteId);
    const machine = site && site.machines.find((m) => m.id === machineId);
    if (!site || !machine) return { spilledTotal: 0, spilled: [], placed: [] };
    const machineCells = new Map();
    for (const m of site.machines) {
      if (m.id === machineId) continue;
      machineCells.set(tileIndex(m.col, m.row), m.id);
    }
    const nextComps = buildComponents(new Set(site.overlays.lane), machineCells, COLS);
    return previewStoreReconciliation(site.laneStores, nextComps);
  },

  previewOverlayRemoval(siteId, kind, col, row) {
    const site = this.getSite(siteId);
    if (!site || kind !== 'lane') return { spilledTotal: 0, spilled: [], placed: [] };
    const idx = tileIndex(col, row);
    if (!site.overlays.lane.includes(idx)) return { spilledTotal: 0, spilled: [], placed: [] };
    const machineCells = new Map();
    for (const m of site.machines) machineCells.set(tileIndex(m.col, m.row), m.id);
    const nextLane = new Set(site.overlays.lane);
    nextLane.delete(idx);
    const nextComps = buildComponents(nextLane, machineCells, COLS);
    return previewStoreReconciliation(site.laneStores, nextComps);
  },

  projection(siteId, incomingIndex = null) {
    const site = this.getSite(siteId);
    if (!site) return null;
    const rt = this._runtime(site);
    const machineById = new Map();
    for (const m of site.machines) if (!machineById.has(m.id)) machineById.set(m.id, m);

    const power = [];
    let sharedLeft = Number(site.sharedPowerInMw) || 0;
    for (const comp of rt.powerComps) {
      let gen = 0;
      let draw = 0;
      for (const mid of comp.machineIds) {
        const m = machineById.get(mid);
        const def = m && SITE_MACHINE_BY_ID.get(m.defId);
        if (!def) continue;
        // Mirror the live power pass: a raid-switched-off machine neither
        // draws nor generates (strict >: equality is back on).
        if (Number(m.raidDownUntil) > (this.state?.simTime || 0)) continue;
        const cap = machineCapability(def, rt.geo[m.id], m.mode);
        gen += cap.powerGen;
        draw += cap.powerDraw;
      }
      if (sharedLeft > 0 && draw > gen) {
        const boost = Math.min(sharedLeft, draw - gen);
        gen += boost;
        sharedLeft -= boost;
      } else if (sharedLeft > 0 && draw > 0) {
        gen += sharedLeft;
        sharedLeft = 0;
      }
      power.push({
        key: comp.key,
        cells: comp.cells,
        overlayCells: comp.overlayCells,
        // crystal and copper left in the rock that this network runs through, no cable laid
        conductorCells: comp.conductorCells || [],
        machineIds: comp.machineIds,
        gen: round3(gen),
        draw: round3(draw),
        ratio: draw > 0 ? round3(clamp01(gen / draw)) : 1,
      });
    }

    const empire = ensureEmpireState(this.state?.sites, this.state?.simTime || 0);
    const empMods = getEmpireModifiers(empire);
    const weather = getActiveWeather(empire, this.state);
    const synergies = evaluateSubterraneanSynergies({
      site,
      field: rt.field,
      geoByMachine: rt.geo,
      compRatio: Object.fromEntries(power.map((row) => [row.key, row.ratio])),
      powerCompByMachine: rt.powerCompByMachine,
      empireDoctrines: empire.doctrines,
      weather,
      simTime: this.state?.simTime || 0,
    });
    const powerByKey = new Map();
    for (const row of power) if (!powerByKey.has(row.key)) powerByKey.set(row.key, row);
    const bonusCap = (synergies.summary.orbitalStorageBonus || 0) + (empMods.laneCapacityBonus || 0);
    const lanes = rt.laneComps.map((comp) => {
      const stored = storeTotal(rt.stores[comp.key]);
      const capacity = (rt.capacity[comp.key] || 0) + bonusCap;
      return {
        key: comp.key,
        cells: comp.cells,
        overlayCells: comp.overlayCells,
        machineIds: comp.machineIds,
        capacity,
        stored: round3(stored),
        store: rt.stores[comp.key],
        throughputPerMin: laneThroughput(comp, (mid) => rt.machineDefs.get(mid), SITE_BALANCE,
          (mid) => powerByKey.get(rt.powerCompByMachine[mid])?.ratio || 0),
        ratedThroughputPerMin: rt.throughput[comp.key],
        // A10 over-capacity diagnostics: a merge may legally exceed capacity (stock is NEVER
        // clamped or deleted); these report the exact pressure so the operator — and A11's
        // bottleneck presenter — see precisely how much must drain before intake resumes.
        overCapacity: round3(Math.max(0, stored - capacity)),
        intakeRoom: round3(Math.max(0, capacity - stored)),
      };
    });

    const machines = site.machines.map((m) => {
      const def = SITE_MACHINE_BY_ID.get(m.defId);
      const powerKey = rt.powerCompByMachine[m.id];
      const laneKey = rt.laneCompByMachine[m.id];
      const powerComp = powerByKey.get(powerKey) || null;
      const cap = def ? machineCapability(def, rt.geo[m.id], m.mode) : null;
      // A raid-switched-off machine is served nothing even on a live network:
      // its row and the export rate summed from rows below read 0 (strict >).
      const raidSeconds = Number(m.raidDownUntil) - (this.state?.simTime || 0);
      const raided = raidSeconds > 0;
      // The last production tick can predate either edge of the shutdown.
      let status = rt.status[m.id];
      if (raided) {
        status = { state: 'raided', limit: 'raid', ratePerMin: {}, powerRatio: 0, raidSeconds };
      } else if (!status || status.state === 'raided') {
        status = { state: 'idle', limit: null, ratePerMin: {} };
      }
      return {
        id: m.id,
        defId: m.defId,
        col: m.col,
        row: m.row,
        mode: m.mode,
        job: m.job ? { ...m.job } : null,
        geo: rt.geo[m.id],
        capability: cap,
        powerRatio: raided ? 0 : (powerComp ? powerComp.ratio : (def && def.power > 0 ? 1 : 0)),
        laneKey: laneKey ?? null,
        status,
      };
    });

    // Aggregate export rate: everything export-flagged that extraction/refining is producing.
    let exportRatePerMin = 0;
    for (const m of machines) {
      if (!m.capability) continue;
      for (const goodId of Object.keys(m.capability.outputsPerMin)) {
        if (!site.exportOff[goodId]) exportRatePerMin += m.capability.outputsPerMin[goodId] * (m.powerRatio || 0);
      }
    }

    const podRecipe = SITE_RECIPE_BY_ID.get('sr_fab_courier');
    const load = stagedCourierLoad(site.exportBuffer);
    // Pod destination + options resolved HERE so the screen never imports sector data itself.
    const destSector = SECTOR_BY_ID.get(site.sectorId);
    // The screen/worker read view has no cadence cache. Use its freshly projected
    // power networks with the same kernels as the live exterior-fin step.
    const radiatorRuntime = {
      ...rt,
      compRatio: Object.fromEntries(power.map((row) => [row.key, row.ratio])),
      compPower: Object.fromEntries(power.map((row) => [row.key, row])),
    };
    const incomingLinks = [];
    if (incomingIndex) {
      // Sector pass: rows were grouped by target once for the whole pass, in
      // the same scan order the per-site fallback below uses. Self and
      // cross-sector rows are filtered here exactly as the fallback filters.
      for (const row of incomingIndex.get(site.id) || []) {
        if (row.fromSiteId === site.id || row.fromSectorId !== site.sectorId) continue;
        incomingLinks.push(row.link);
      }
    } else {
      const allSites = (this.state && this.state.sites && this.state.sites.byId) || {};
      for (const other of Object.values(allSites)) {
        if (!other || other.id === site.id || other.sectorId !== site.sectorId) continue;
        for (const link of Array.isArray(other.links) ? other.links : []) {
          if (!link || link.targetSiteId !== site.id || link.active === false) continue;
          incomingLinks.push({
            id: link.id || `${other.id}->${site.id}:${link.kind}`,
            fromSiteId: other.id,
            fromAsteroidId: other.asteroidId ?? null,
            kind: link.kind === 'power' ? 'power' : 'material',
            goodId: link.goodId || null,
            ratePerMin: Number(link.ratePerMin) || 0,
            transferredU: Number(link.transferredU) || 0,
          });
        }
      }
    }

    const totalPowerGenMw = round3(power.reduce((s, c) => s + (Number(c.gen) || 0), 0)
      + Math.max(0, sharedLeft)
      + Math.max(0, Number(synergies.summary.orbitalPowerNetMw) || 0));
    const totalPowerDrawMw = round3(power.reduce((s, c) => s + (Number(c.draw) || 0), 0)
      + Math.max(0, -(Number(synergies.summary.orbitalPowerNetMw) || 0)));
    const specialization = classifySiteSpecialization({
      ...site,
      powerGenMw: totalPowerGenMw,
      powerDrawMw: totalPowerDrawMw,
    });
    const thermalSolved = solveRadiatorThermal(site, radiatorRuntime, 0, this.state?.simTime || 0);
    const cutawaySchematic = generateInteriorCutawaySchematic(site, rt.field, machines, site.overlays, thermalSolved);
    const blueprintSuggestions = findBestBlueprintSeats(rt.field, site, 'bp_smelter_crucible', 3);

    return {
      thermal: thermalSolved,
      signature: radiatorSignature(site, radiatorRuntime, this.state?.simTime || 0),
      site,
      hasCore: this.hasCore(site),
      anchored: site.anchored,
      power,
      lanes,
      machines,
      specialization,
      directive: synergies.directive,
      synergies,
      anomalies: synergies.anomalies,
      drones: (Array.isArray(site.drones) ? site.drones : []).map((d) => ({ ...d })),
      maxDrones: getSiteDroneCapacity(site, empire),
      capacitorMwS: round3(Number(site.capacitorMwS) || 0),
      cutawaySchematic,
      blueprintSuggestions,
      reserves: { ...(site.reserves || {}) },
      links: (Array.isArray(site.links) ? site.links : []).map((l) => ({ ...l })),
      incomingLinks,
      defenses: (Array.isArray(site.defenses) ? site.defenses : []).map((d) => ({ ...d })),
      sharedPowerInMw: Number(site.sharedPowerInMw) || 0,
      sharedPowerOutMw: Number(site.sharedPowerOutMw) || 0,
      totalPowerGenMw,
      totalPowerDrawMw,
      exportRatePerMin: round3(exportRatePerMin),
      courier: {
        destinationId: site.podDestinationId || null,
        stagedUnits: load.stagedUnits,
        readyUnits: site.fleet.podsReady > 0 && machines.some(m => (
          m.defId === 'sm_cargo_port' && m.powerRatio > 0 && m.laneKey != null
        )) ? load.units : 0,
        stations: (destSector && Array.isArray(destSector.stations) ? destSector.stations : [])
          .map((st) => ({ id: st.id, name: st.name })),
      },
      fleet: {
        ...site.fleet,
        inFlightCount: site.fleet.inFlight.length,
        podCapacity: SITE_BALANCE.podCapacity,
        podBuildS: podRecipe ? podRecipe.buildS : 90,
      },
      // Reusable shuttle tier: one hull per Shuttle Dock, its lane state for the drawer.
      shuttle: site.shuttle ? {
        status: site.shuttle.status || 'docked',
        hullsReady: site.shuttle.hullsReady || 0,
        phase: site.shuttle.flight ? site.shuttle.flight.phase : null,
        stationId: site.shuttle.flight ? site.shuttle.flight.stationId : (site.podDestinationId || null),
        stationName: site.shuttle.flight ? site.shuttle.flight.stationName : null,
        outboundUnits: site.shuttle.flight ? Object.values(site.shuttle.flight.outboundCargo || {}).reduce((s, n) => s + (Number(n) || 0), 0) : 0,
        returnUnits: site.shuttle.flight ? Object.values(site.shuttle.flight.returnCargo || {}).reduce((s, n) => s + (Number(n) || 0), 0) : 0,
        launches: site.shuttle.launches || 0,
        delivered: site.shuttle.delivered || 0,
        lost: site.shuttle.lost || 0,
        replacementCostCr: SITE_BALANCE.shuttleReplacementCostCr,
        shuttleCapacity: SITE_BALANCE.shuttleCapacity,
      } : null,
      // Factory robots: durable rows for the drawer (bodies fly in the world beside the rock).
      excavationRobots: (Array.isArray(site.excavationRobots) ? site.excavationRobots : []).map((r) => ({
        id: r.id,
        callsign: r.callsign || 'Robot',
        groupId: r.groupId || `site:${site.id}`,
        factoryMachineId: r.factoryMachineId,
        phase: r.phase || 'seeking',
        stockFull: r.stockFull === true,
        targetAsteroidId: r.targetAsteroidId != null ? r.targetAsteroidId : null,
        cargoGood: r.cargoGood || null,
        cargoU: round3(Number(r.cargoU) || 0),
        dugU: Math.max(0, Math.trunc(Number(r.dugU) || 0)),
        wearU: Math.max(0, Math.trunc(Number(r.wearU) || 0)),
        durabilityU: Math.max(1, Math.trunc(Number(r.durabilityU) || 120)),
        entityId: r.entityId != null ? r.entityId : null,
      })),
      // Wild rocks a robot can be assigned to (same list the drawer offers; auto = nearest).
      robotTargets: (() => {
        const rocks = [];
        const ents = this.state && this.state.entities;
        const works = ents && site.asteroidId != null ? ents.get(site.asteroidId) : null;
        if (ents && typeof ents.forEach === 'function' && works && works.pos) {
          ents.forEach((ent) => {
            if (!ent || ent.alive === false || ent.type !== 'asteroid' || ent.id === site.asteroidId) return;
            if (ent.data && ent.data.siteId) return;
            if (!ent.pos || !Number.isFinite(ent.pos.x) || !Number.isFinite(ent.pos.z)) return;
            if (Math.hypot(ent.pos.x - works.pos.x, ent.pos.z - works.pos.z) > EXCAVATION_ROBOT.rangeWu) return;
            const remRaw = ent.data && ent.data.yieldRemainingU != null ? ent.data.yieldRemainingU : ent.data && ent.data.yieldU;
            if (Number.isFinite(Number(remRaw)) && Number(remRaw) <= 0) return;
            rocks.push({
              id: ent.id,
              name: (ent.data && (ent.data.name || ent.data.oreType)) || 'Wild rock',
              yieldU: Number.isFinite(Number(remRaw)) ? Math.max(0, Math.round(Number(remRaw))) : null,
            });
          });
        }
        return rocks.sort((a, b) => a.id - b.id);
      })(),
      exportBuffer: site.exportBuffer,
      exportOff: site.exportOff,
      field: rt.field,
      seating: siteSeating(site, rt.geo),
      neighbours: this.neighbourLift(site),
    };
  },

  sectorNetworkProjection(sectorId = null) {
    const activeSectorId = sectorId || (this.state && this.state.world && this.state.world.currentSectorId) || null;
    const allSites = (this.state && this.state.sites && this.state.sites.byId) || {};
    const order = (this.state && this.state.sites && Array.isArray(this.state.sites.order))
      ? this.state.sites.order : Object.keys(allSites);
    const nodes = [];
    const links = [];
    let totalPowerGenMw = 0;
    let totalPowerDrawMw = 0;
    let totalStoredU = 0;
    let defenseCount = 0;
    const roleCounts = {};
    // Incoming links grouped by target once for this pass (same value order
    // projection's own scan uses), instead of rescanning every site's links
    // for every node. Built fresh per call — no cross-pass sharing.
    const incomingIndex = new Map();
    for (const other of Object.values(allSites)) {
      if (!other) continue;
      for (const link of Array.isArray(other.links) ? other.links : []) {
        if (!link || link.targetSiteId == null || link.active === false) continue;
        const row = {
          fromSiteId: other.id,
          fromSectorId: other.sectorId,
          link: {
            id: link.id || `${other.id}->${link.targetSiteId}:${link.kind}`,
            fromSiteId: other.id,
            fromAsteroidId: other.asteroidId ?? null,
            kind: link.kind === 'power' ? 'power' : 'material',
            goodId: link.goodId || null,
            ratePerMin: Number(link.ratePerMin) || 0,
            transferredU: Number(link.transferredU) || 0,
          },
        };
        const rows = incomingIndex.get(link.targetSiteId);
        if (rows) rows.push(row);
        else incomingIndex.set(link.targetSiteId, [row]);
      }
    }

    for (const siteId of order) {
      const site = allSites[siteId];
      if (!site || (activeSectorId && site.sectorId !== activeSectorId)) continue;
      const proj = this.projection(siteId, incomingIndex);
      if (!proj) continue;
      const ent = this.state.entities && this.state.entities.get ? this.state.entities.get(site.asteroidId) : null;
      const pos = ent && ent.pos ? { x: ent.pos.x, z: ent.pos.z } : (site.anchor ? { x: site.anchor.x, z: site.anchor.z } : null);
      const storedU = round3(proj.lanes.reduce((s, l) => s + (Number(l.stored) || 0), 0));
      totalPowerGenMw += proj.totalPowerGenMw;
      totalPowerDrawMw += proj.totalPowerDrawMw;
      totalStoredU += storedU;
      defenseCount += proj.defenses.length;
      const specId = proj.specialization?.id || 'outpost';
      roleCounts[specId] = (roleCounts[specId] || 0) + 1;
      nodes.push({
        siteId: site.id,
        asteroidId: site.asteroidId,
        sectorId: site.sectorId,
        anchored: !!site.anchored,
        pos,
        specialization: proj.specialization,
        totalPowerGenMw: proj.totalPowerGenMw,
        totalPowerDrawMw: proj.totalPowerDrawMw,
        storedU,
        machines: proj.machines,
        lanes: proj.lanes,
        reserves: proj.reserves,
        links: proj.links,
        incomingLinks: proj.incomingLinks,
        defenses: proj.defenses,
        directive: proj.directive,
        synergies: proj.synergies,
        anomalies: proj.anomalies,
        drones: proj.drones,
        maxDrones: proj.maxDrones,
        capacitorMwS: proj.capacitorMwS,
        cutawaySchematic: proj.cutawaySchematic,
        fleet: proj.fleet,
        courier: proj.courier,
        exportOff: proj.exportOff,
        exportBuffer: proj.exportBuffer,
        exportRatePerMin: proj.exportRatePerMin,
        signature: proj.signature,
        thermal: proj.thermal,
        seating: proj.seating,
        neighbours: proj.neighbours,
      });
    }

    const nodeBySite = new Map(nodes.map((n) => [n.siteId, n]));
    for (const node of nodes) {
      for (const link of node.links) {
        if (!link || link.active === false) continue;
        const target = nodeBySite.get(link.targetSiteId);
        links.push({
          ...link,
          fromSiteId: node.siteId,
          fromAsteroidId: node.asteroidId,
          toSiteId: link.targetSiteId,
          toAsteroidId: target ? target.asteroidId : null,
          fromPos: node.pos,
          toPos: target ? target.pos : null,
        });
      }
    }

    const empire = ensureEmpireState(this.state?.sites, this.state?.simTime || 0);
    const empireModifiers = getEmpireModifiers(empire);
    const weather = getActiveWeather(empire, this.state);
    const supplyMatrix = computeSectorSupplyMatrix(this, activeSectorId);
    // The one summary of each rock, built from the flow ledger above (never a second count).
    const matrixRowBySite = new Map((supplyMatrix.sites || []).map((row) => [row.siteId, row]));
    for (const node of nodes) {
      node.report = buildRockReport({
        specialization: node.specialization,
        seating: node.seating,
        lift: node.neighbours,
        matrixRow: matrixRowBySite.get(node.siteId) || null,
        machines: node.machines,
        defenses: node.defenses,
      });
    }

    return {
      sectorId: activeSectorId,
      sites: nodes,
      links,
      empire,
      empireModifiers,
      weather,
      supplyMatrix,
      totals: {
        siteCount: nodes.length,
        totalPowerGenMw: round3(totalPowerGenMw),
        totalPowerDrawMw: round3(totalPowerDrawMw),
        totalStoredU: round3(totalStoredU),
        activeLinkCount: links.length,
        defenseCount,
        droneCount: supplyMatrix.totalDrones,
        totalDefenseRating: supplyMatrix.totalDefenseRating,
        roleCounts,
      },
    };
  },
};
