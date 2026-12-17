// src/data/shipRoleLattice.js — Milestone-5 fifteen-ship role lattice.
// Pure data + pure helpers. Consumed by systems/ships.js (derived behavior authority)
// and ui/screens/shipyard.js (why-this-ship + owned-hull compare). No Three.js, no RNG.
//
// Contract:
// - Exactly one lattice row per canonical player hull in SHIPS (15).
// - Roles drive real derived behavior through ships.getDerivedStats (flight class +
//   operational biases), not labels alone.
// - Adjacency / counter / career fit are authored progression metadata; unlock truth
//   still lives on hull.requiresTech + tech.js.
// - Dimension scores used for same-tier dominance checks are computed from live hull
//   catalog numbers (slots/mass/handling/tank/cargo) so declared identity cannot lie.

import { SHIPS, SHIP_BY_ID, validateShipDefinitions } from './ships.js';
import { MODULES } from './modules.js';
import { WEAPONS } from './weapons.js';
import { TECH_NODES } from './tech.js';

export const LATTICE_SCHEMA_ID = 'spaceface.shipRoleLattice.v1';
export const LATTICE_SCHEMA_VERSION = 1;

/** Ordered dimension keys used for same-tier Pareto checks and shipyard compare. */
export const LATTICE_DIMENSIONS = Object.freeze([
  'combat', 'cargo', 'mining', 'handling', 'tank', 'utility', 'speed',
]);

export const CAREER_IDS = Object.freeze(['hauler', 'hunter', 'prospector']);

// A role path is the smallest authored, costed fit that makes the hull's promise concrete.
// Authored on the hull record's roleSpec.path and derived here, never a second table.
// These are recommendations, never free grants: purchase price remains the bare hull price and
// planHullRolePath() reports the exact additional module + research cost. Quantities matter.
export const SHIP_ROLE_PATHS = Object.freeze(Object.fromEntries(SHIPS.map((ship) => {
  const path = ship.roleSpec && ship.roleSpec.path;
  if (!path) return [ship.id, null];
  return [ship.id, Object.freeze({
    id: path.id,
    signatureVerb: path.signatureVerb,
    counterplay: path.counterplay,
    kit: Object.freeze(path.kit.map((entry) => Object.freeze({ ...entry }))),
  })];
})));

const SIZE_RANK = Object.freeze({ S: 1, M: 2, L: 3 });

function slotEntries(def, type) {
  return (def && def.slots && def.slots[type]) || [];
}

function slotSizeScore(entries) {
  let score = 0;
  for (const entry of entries) {
    const size = typeof entry === 'string' ? entry : (entry && entry.size) || 'S';
    score += SIZE_RANK[size] || 1;
  }
  return score;
}

/**
 * Compute 0..100-ish dimension scores from a live ship def.
 * Pure function of catalog numbers — no fake UI stats.
 */
export function computeHullDimensions(shipDef) {
  if (!shipDef) {
    return Object.freeze({
      combat: 0, cargo: 0, mining: 0, handling: 0, tank: 0, utility: 0, speed: 0,
    });
  }
  const combat = slotSizeScore(slotEntries(shipDef, 'weapon')) * 14
    + (shipDef.tier || 0) * 4;
  const cargo = Math.min(100, (shipDef.cargo || 0) / 5.2);
  const mining = slotSizeScore(slotEntries(shipDef, 'mining')) * 18;
  const mass = Math.max(1, shipDef.mass || 1);
  const handling = Math.min(100, (shipDef.handling || 1) * 48);
  const tank = Math.min(100, ((shipDef.hull || 0) + (shipDef.shield || 0)) / 62);
  const utility = slotSizeScore(slotEntries(shipDef, 'utility')) * 12
    + slotSizeScore(slotEntries(shipDef, 'shield')) * 4;
  // Speed proxy: handling / sqrt(mass) scaled into a readable band.
  const speed = Math.min(100, ((shipDef.handling || 1) / Math.sqrt(mass / 18)) * 42);
  return Object.freeze({
    combat: Math.round(combat * 10) / 10,
    cargo: Math.round(cargo * 10) / 10,
    mining: Math.round(mining * 10) / 10,
    handling: Math.round(handling * 10) / 10,
    tank: Math.round(tank * 10) / 10,
    utility: Math.round(utility * 10) / 10,
    speed: Math.round(speed * 10) / 10,
  });
}

/**
 * Role lattice derived from each hull record's authored roleSpec (src/data/ships.js) — the hull
 * row and its role never have two separate definitions. Biases are small multipliers applied only
 * inside ships.js getDerivedStats (single writer). Hull visuals stay on the ship record.
 */
function latticeRowFor(ship) {
  const { path, ...spec } = ship.roleSpec;
  for (const value of Object.values(spec)) {
    if (value && typeof value === 'object') Object.freeze(value);
  }
  return Object.freeze({ shipId: ship.id, role: ship.role, ...spec });
}

const LATTICE_ROWS = Object.freeze(SHIPS.map(latticeRowFor));

export const SHIP_ROLE_LATTICE = Object.freeze(Object.fromEntries(
  LATTICE_ROWS.map((row) => [row.shipId, row]),
));

export const LATTICE_SHIP_IDS = Object.freeze(LATTICE_ROWS.map((row) => row.shipId));

const FITTABLE_BY_ID = new Map([...MODULES, ...WEAPONS].map((entry) => [entry.id, entry]));
const TECH_BY_ID = new Map(TECH_NODES.map((entry) => [entry.id, entry]));

function techClosure(ids) {
  const ordered = [];
  const seen = new Set();
  function visit(id) {
    if (!id || seen.has(id)) return;
    const node = TECH_BY_ID.get(id);
    if (!node) return;
    for (const prereq of node.prereqs || []) visit(prereq);
    seen.add(id);
    ordered.push(id);
  }
  for (const id of ids) visit(id);
  return ordered;
}

/** Exact bare-hull + recommended-role-kit + missing-research cost, with no free-item fiction. */
export function planHullRolePath(shipId, researchedNodes = []) {
  const def = SHIP_BY_ID.get(shipId);
  const path = SHIP_ROLE_PATHS[shipId];
  if (!def || !path) return null;
  const researched = researchedNodes instanceof Set ? researchedNodes : new Set(researchedNodes || []);
  const items = path.kit.map((entry) => {
    const fitDef = FITTABLE_BY_ID.get(entry.defId);
    const count = Math.max(1, Math.floor(Number(entry.count) || 1));
    return Object.freeze({
      defId: entry.defId,
      count,
      name: fitDef ? fitDef.name : entry.defId,
      slotType: fitDef ? fitDef.slotType : null,
      size: fitDef ? fitDef.size : null,
      unitCredits: fitDef ? fitDef.price : 0,
      credits: fitDef ? fitDef.price * count : 0,
      requiresTech: fitDef ? fitDef.requiresTech || null : null,
    });
  });
  const directTech = [def.requiresTech, ...items.map((item) => item.requiresTech)].filter(Boolean);
  const techPathIds = techClosure(directTech);
  const missingTechIds = techPathIds.filter((id) => !researched.has(id));
  const hullCredits = Math.max(0, Number(def.price) || 0);
  const kitCredits = items.reduce((sum, item) => sum + item.credits, 0);
  const researchCredits = missingTechIds.reduce((sum, id) => sum + (TECH_BY_ID.get(id)?.cost?.credits || 0), 0);
  const researchPoints = missingTechIds.reduce((sum, id) => sum + (TECH_BY_ID.get(id)?.cost?.rp || 0), 0);
  return Object.freeze({
    id: path.id,
    shipId,
    signatureVerb: path.signatureVerb,
    counterplay: path.counterplay,
    hullCredits,
    kitCredits,
    roleReadyCredits: hullCredits + kitCredits,
    researchCredits,
    researchPoints,
    allInCredits: hullCredits + kitCredits + researchCredits,
    techPathIds: Object.freeze(techPathIds),
    missingTechIds: Object.freeze(missingTechIds),
    items: Object.freeze(items),
  });
}

export function getLatticeRow(shipId) {
  if (shipId == null) return null;
  return SHIP_ROLE_LATTICE[String(shipId)] || null;
}

export function getLatticeRowForDef(shipDef) {
  if (!shipDef) return null;
  return getLatticeRow(shipDef.id) || null;
}

/** Flight-class identity for derived stats — lattice is source of truth when present. */
export function flightClassForHull(shipDefOrId) {
  const def = typeof shipDefOrId === 'string' ? SHIP_BY_ID.get(shipDefOrId) : shipDefOrId;
  const row = def ? getLatticeRow(def.id) : getLatticeRow(shipDefOrId);
  if (row && row.flightClass) return row.flightClass;
  const role = String((def && def.role) || '').toLowerCase();
  if (role.includes('fighter') || role.includes('interceptor')) return 'fighter';
  if (role.includes('hauler') || role.includes('freighter')) return 'hauler';
  if (role.includes('mining')) return 'miner';
  if (role.includes('corvette') || role.includes('gunship') || role.includes('battlecruiser') || role.includes('flagship')) {
    return 'capital';
  }
  return 'scout';
}

/** Operational biases applied only by ships.getDerivedStats. */
export function roleOperationalBiases(shipId) {
  const row = getLatticeRow(shipId);
  if (!row) {
    return Object.freeze({
      opMassBias: 1, handlingBias: 1, thrustBias: 1, turnBias: 1,
    });
  }
  return Object.freeze({
    opMassBias: row.opMassBias ?? 1,
    handlingBias: row.handlingBias ?? 1,
    thrustBias: row.thrustBias ?? 1,
    turnBias: row.turnBias ?? 1,
  });
}

/** Player-facing "why this ship" packet for shipyard / advisors. */
export function describeHullRole(shipId) {
  const row = getLatticeRow(shipId);
  const def = SHIP_BY_ID.get(shipId);
  if (!row || !def) return null;
  const dims = computeHullDimensions(def);
  const careers = CAREER_IDS
    .map((id) => ({ id, score: row.careerFit[id] || 0 }))
    .sort((a, b) => b.score - a.score);
  return Object.freeze({
    shipId: row.shipId,
    name: def.name,
    role: row.role,
    roleLabel: row.roleLabel,
    tier: def.tier,
    shortWhy: row.shortWhy,
    identityLine: row.identityLine,
    flightClass: row.flightClass,
    strengths: row.strengths,
    weaknesses: row.weaknesses,
    primaryCareers: row.primaryCareers,
    careerFit: row.careerFit,
    topCareers: Object.freeze(careers),
    upgradeAdjacency: row.upgradeAdjacency,
    counterRoles: row.counterRoles,
    rolePath: planHullRolePath(shipId),
    dimensions: dims,
    requiresTech: def.requiresTech || null,
  });
}

/**
 * Compare candidate hull vs owned/current hull using real catalog + optional derived stats.
 * Never invents numbers — derived block must come from getDerivedStats when provided.
 *
 * NXB-030: when the derived branch runs, the motion rows quote the LIVE propulsion profile
 * (`propulsion.combatSpeed` / `maxYawRate` / `mainAccel`) — the numbers the flight kernel
 * actually commands — not the legacy `maxSpeed`/`turnRate`/`thrust` spec fields, which kept
 * scaling with mass after the PQ-176 law stopped doing that. Rows carry `condition`, the words
 * that say when the advantage is real, so a compare row can never claim a turn or speed edge
 * the tick would not produce.
 */
export function compareHulls(candidateId, currentId, derivedCandidate = null, derivedCurrent = null) {
  const cand = SHIP_BY_ID.get(candidateId);
  const cur = SHIP_BY_ID.get(currentId);
  if (!cand) return null;
  const candDesc = describeHullRole(candidateId);
  const curDesc = cur ? describeHullRole(currentId) : null;

  function pair(label, a, b, higherIsBetter = true, condition = null) {
    const av = Number(a) || 0;
    const bv = Number(b) || 0;
    let delta = av - bv;
    let tone = 'same';
    if (Math.abs(delta) < 1e-6) tone = 'same';
    else if (higherIsBetter ? delta > 0 : delta < 0) tone = 'better';
    else tone = 'worse';
    return Object.freeze({
      label, candidate: av, current: bv, delta, tone, higherIsBetter,
      ...(condition ? { condition } : {}),
    });
  }

  // Local reads of the derived block's live profile — data/ must not import runtime systems,
  // and these mirror exactly what systems/shipCapabilities.js exposes for the same purpose.
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const liveFightSpeed = (d) => {
    const p = d && d.propulsion;
    return num(p && p.combatSpeed) || num(p && p.maxSpeed)
      || num(d && d.flightModel && d.flightModel.maxSpeed) || num(d && d.maxSpeed);
  };
  const liveYawCap = (d) => {
    const p = d && d.propulsion;
    return num(p && p.maxYawRate) || num(d && d.flightModel && d.flightModel.maxYawRate)
      || num(d && d.turnRate);
  };
  const liveForwardAccel = (d) => {
    const p = d && d.propulsion;
    for (const key of ['mainAccel', 'maxAccel', 'rcsForwardAccel', 'fieldAccel']) {
      const v = num(p && p[key]);
      if (v > 0) return v;
    }
    return num(d && d.flightModel && d.flightModel.mainAccel) || num(d && d.thrust);
  };

  const rows = [];
  if (derivedCandidate && derivedCurrent) {
    rows.push(pair('Hull', derivedCandidate.hullMax, derivedCurrent.hullMax));
    rows.push(pair('Shield', derivedCandidate.shieldMax, derivedCurrent.shieldMax));
    rows.push(pair('Cargo', derivedCandidate.cargoCap, derivedCurrent.cargoCap, true,
      'hold units one contract leg can accept'));
    rows.push(pair('Fight speed', liveFightSpeed(derivedCandidate), liveFightSpeed(derivedCurrent), true,
      'the governed cap — loading the hold never moves it, and a bigger drive does not buy it'));
    rows.push(pair('Turn rate', liveYawCap(derivedCandidate), liveYawCap(derivedCurrent), true,
      'the kernel yaw ceiling — only a thruster-bay refit moves it'));
    rows.push(pair('Thrust', liveForwardAccel(derivedCandidate), liveForwardAccel(derivedCurrent), true,
      'forward push at the printed mass — a fuller hold drops it'));
    rows.push(pair('Op. mass', derivedCandidate.operationalMass ?? derivedCandidate.mass,
      derivedCurrent.operationalMass ?? derivedCurrent.mass, false,
      'lighter reaches and leaves a stop sooner; heavier survives slams and tows more'));
  } else {
    rows.push(pair('Hull', cand.hull, cur ? cur.hull : 0));
    rows.push(pair('Shield', cand.shield, cur ? cur.shield : 0));
    rows.push(pair('Cargo', cand.cargo, cur ? cur.cargo : 0, true,
      'hold units one contract leg can accept'));
    rows.push(pair('Handling', cand.handling, cur ? cur.handling : 0));
    rows.push(pair('Mass', cand.mass, cur ? cur.mass : 0, false,
      'lighter reaches and leaves a stop sooner; heavier survives slams and tows more'));
  }

  rows.push(pair('Weapons', slotEntries(cand, 'weapon').length, cur ? slotEntries(cur, 'weapon').length : 0));
  rows.push(pair('Mining', slotEntries(cand, 'mining').length, cur ? slotEntries(cur, 'mining').length : 0));
  rows.push(pair('Utility', slotEntries(cand, 'utility').length, cur ? slotEntries(cur, 'utility').length : 0));

  return Object.freeze({
    candidateId,
    currentId: currentId || null,
    candidateName: cand.name,
    currentName: cur ? cur.name : null,
    candidateWhy: candDesc ? candDesc.shortWhy : '',
    currentWhy: curDesc ? curDesc.shortWhy : '',
    candidateRole: candDesc ? candDesc.roleLabel : cand.role,
    currentRole: curDesc ? curDesc.roleLabel : (cur && cur.role) || null,
    adjacencyFromCurrent: curDesc
      ? curDesc.upgradeAdjacency.includes(candidateId)
      : false,
    rows: Object.freeze(rows),
  });
}

/** True if a is strictly dominated by b on every lattice dimension (Pareto). */
export function isDominatedBy(dimA, dimB, dimensions = LATTICE_DIMENSIONS) {
  if (!dimA || !dimB) return false;
  let strictlyWorse = false;
  for (const key of dimensions) {
    const a = Number(dimA[key]) || 0;
    const b = Number(dimB[key]) || 0;
    if (a > b + 1e-9) return false;
    if (a < b - 1e-9) strictlyWorse = true;
  }
  return strictlyWorse;
}

/** Same-tier pairs where one hull is Pareto-dominated under live dimensions. */
export function findDominatedSameTierHulls(ships = SHIPS) {
  const byTier = new Map();
  for (const def of ships) {
    if (!byTier.has(def.tier)) byTier.set(def.tier, []);
    byTier.get(def.tier).push(def);
  }
  const dominated = [];
  for (const [tier, group] of byTier) {
    if (group.length < 2) continue;
    for (const a of group) {
      const dimA = computeHullDimensions(a);
      for (const b of group) {
        if (a.id === b.id) continue;
        const dimB = computeHullDimensions(b);
        if (isDominatedBy(dimA, dimB)) {
          dominated.push(Object.freeze({
            tier, dominatedId: a.id, byId: b.id, dimA, dimB,
          }));
        }
      }
    }
  }
  return dominated;
}

/** Validate lattice covers SHIPS 1:1 and adjacency/role consistency. */
export function validateRoleLattice(ships = SHIPS) {
  const errors = [...validateShipDefinitions(ships).errors];
  const shipIds = ships.map((s) => s.id);
  if (shipIds.length !== 15) errors.push('expected exactly 15 ships, got ' + shipIds.length);
  if (LATTICE_SHIP_IDS.length !== 15) errors.push('lattice rows must be exactly 15');

  for (const id of shipIds) {
    if (!SHIP_ROLE_LATTICE[id]) errors.push('missing lattice row for ' + id);
  }
  for (const id of LATTICE_SHIP_IDS) {
    if (!SHIP_BY_ID.has(id)) errors.push('lattice orphan shipId ' + id);
    if (!SHIP_ROLE_PATHS[id]) errors.push('missing role path for ' + id);
  }

  const roles = new Set();
  for (const def of ships) {
    const row = SHIP_ROLE_LATTICE[def.id];
    if (!row) continue;
    if (row.role !== def.role) {
      errors.push(def.id + ' lattice.role ' + row.role + ' != hull.role ' + def.role);
    }
    roles.add(row.role);
    for (const nextId of row.upgradeAdjacency || []) {
      const next = SHIP_BY_ID.get(nextId);
      if (!next) {
        errors.push(def.id + ' adjacency to unknown ' + nextId);
        continue;
      }
      if ((next.tier || 0) < (def.tier || 0)) {
        errors.push(def.id + ' adjacency ' + nextId + ' drops tier');
      }
    }
    for (const career of CAREER_IDS) {
      const s = row.careerFit[career];
      if (!(s >= 0 && s <= 1)) errors.push(def.id + ' careerFit.' + career + ' out of range');
    }
    for (const biasKey of ['opMassBias', 'handlingBias', 'thrustBias', 'turnBias']) {
      const v = row[biasKey];
      if (!(v >= 0.8 && v <= 1.2)) errors.push(def.id + ' ' + biasKey + ' outside safe band');
    }

    if (!FITTABLE_BY_ID.has(def.thrusterId)) {
      errors.push(def.id + ' references unknown thruster ' + def.thrusterId);
    }
    if (typeof def.driveId !== 'string' || !def.driveId) {
      errors.push(def.id + ' missing driveId');
    }
    const path = planHullRolePath(def.id);
    if (!path || !path.signatureVerb || !path.counterplay || path.items.length < 2) {
      errors.push(def.id + ' role path must name a verb, counterplay, and at least two fittings');
    }
    const freeSlots = [];
    for (const [type, entries] of Object.entries(def.slots || {})) {
      for (const entry of entries) {
        freeSlots.push({ type, size: typeof entry === 'string' ? entry : (entry && entry.size) || 'S' });
      }
    }
    for (const item of (path && path.items) || []) {
      const fitDef = FITTABLE_BY_ID.get(item.defId);
      if (!fitDef) {
        errors.push(def.id + ' role path references unknown fitting ' + item.defId);
        continue;
      }
      for (let n = 0; n < item.count; n++) {
        const slotIndex = freeSlots.findIndex((slot) => slot.type === fitDef.slotType
          && (SIZE_RANK[slot.size] || 0) >= (SIZE_RANK[fitDef.size] || 0));
        if (slotIndex < 0) errors.push(def.id + ' role path cannot fit ' + item.defId + ' x' + item.count);
        else freeSlots.splice(slotIndex, 1);
      }
    }
    // Massline heads are mutually exclusive fittings (findMasslineHeadConflict in systems/ships.js):
    // a kit is a simultaneous loadout, so it can carry at most one head.
    const headCount = ((path && path.items) || []).reduce((sum, item) => {
      const fitDef = FITTABLE_BY_ID.get(item.defId);
      const isHead = fitDef && fitDef.mods && fitDef.mods.masslineHeadId;
      return sum + (isHead ? item.count : 0);
    }, 0);
    if (headCount > 1) errors.push(def.id + ' role path carries ' + headCount + ' massline heads; only one can be fitted');
  }

  // Starter must remain the only free T0 and keep mixed slots.
  const starter = ships.find((s) => s.id === 'ship_kestrel');
  if (!starter || starter.tier !== 0 || starter.price !== 0) {
    errors.push('starter Hitch must remain free T0');
  }
  if (starter) {
    const hasMine = slotEntries(starter, 'mining').length > 0;
    const hasWpn = slotEntries(starter, 'weapon').length > 0;
    const hasCargo = (starter.cargo || 0) >= 30;
    if (!hasMine || !hasWpn || !hasCargo) errors.push('starter must keep mixed weapon/mining/cargo identity');
  }

  const dominated = findDominatedSameTierHulls(ships);
  for (const d of dominated) {
    errors.push('dominated same-tier: ' + d.dominatedId + ' by ' + d.byId + ' (T' + d.tier + ')');
  }

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    roleCount: roles.size,
    shipCount: shipIds.length,
    latticeCount: LATTICE_SHIP_IDS.length,
    dominated,
  });
}
