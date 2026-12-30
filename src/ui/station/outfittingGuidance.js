// Pure purchase, fit, and engineering guidance shared by Station tooling and checks.
// This module intentionally has no panel factory or DOM lifecycle.
import {
  buildSlotList,
  exclusivityLockLabel,
  exclusivityRepMet,
  findMasslineHeadConflict,
  fits,
  outfitBudgetBlocker,
  stationShopOffer,
} from '../../systems/ships.js';
import { ownsStationGear } from '../../systems/stationGear.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { MODULE_BY_ID } from '../../data/modules.js';
import { TECH_NODES } from '../../data/tech.js';
import { FACTION_BY_ID } from '../../data/factions.js';
import { HULL_BURST_TYPES } from '../../data/hullBurst.js';
import { ACCELERATOR_NO_GUN, acceleratorHasGun } from '../ship/fitReadout.js';
import { formatCount } from '../numberFormat.js';

const TECH_BY_ID = new Map(TECH_NODES.map((t) => [t.id, t]));
function techName(id) {
  const node = TECH_BY_ID.get(id);
  return (node && node.name) || String(id || 'required tech').replace(/^tech_/, '').replace(/_/g, ' ');
}
function factionDisplayName(factionId) {
  const meta = FACTION_BY_ID.get(factionId);
  return (meta && (meta.name || meta.short)) || String(factionId || 'its faction');
}

function fitBlockerForSlot(shipDef, fittings, slotIndex, def) {
  const conflict = findMasslineHeadConflict(fittings, slotIndex, def);
  if (conflict) return { reason: 'massline_head_conflict', text: 'Unfit ' + conflict.name + ' before fitting another head' };
  if (!shipDef) return null;
  const prospective = Array.isArray(fittings) ? fittings.slice() : [];
  prospective[slotIndex] = def.id;
  return outfitBudgetBlocker(shipDef, prospective);
}

// One quote pass per open shelf. The dock's existing refresh cadence only reads balances and
// the few standing gates present in this slot. Do not rebuild a focused list every frame.
export function quoteRigParts(state, parts, slots, fittings, hull, stationId) {
  const player = state.player || {};
  const credits = player.credits;
  const gates = [];
  const byId = new Map();
  const opts = { state, stationId, factions: state.factions };
  for (const part of parts) {
    const quote = describeOutfittingPurchase(part, player, slots, fittings, hull, opts);
    byId.set(part.id, quote);
    if (part.exclusivity) gates.push({ gate: part.exclusivity, open: quote.state !== 'standing' });
  }
  return {
    byId,
    stale() {
      if (credits !== state.player?.credits) return true;
      for (const { gate, open } of gates) {
        if (open !== exclusivityRepMet(gate, state.factions)) return true;
      }
      return false;
    },
  };
}

export function rigPurchaseLine(quote, refusal = '') {
  if (refusal) return refusal;
  if (quote.state === 'funding') return formatCount(quote.price) + ' cr · ' + quote.label + ' more';
  if (quote.disabled) return quote.label;
  return formatCount(quote.price) + ' cr';
}

export function describeOutfittingPurchase(def, player = {}, slots = [], fittings = [], shipDef = null, opts = {}) {
  if (!def) {
    return {
      state: 'missing',
      unlocked: false,
      afford: false,
      hasSlot: false,
      fitSlotIndex: -1,
      disabled: true,
      label: 'Unavailable',
      title: 'Select a module to inspect purchase options.',
      price: 0,
    };
  }
  const researched = new Set(player.researchedNodes || player.researched || []);
  const credits = Math.max(0, Number(player.credits) || 0);
  const offer = stationShopOffer(def, opts.stationId, opts.state);
  const price = offer ? offer.price : Math.max(0, Number(def.price) || 0);
  // REP-EXCLUSIVE — the standing lock, parallel to the research lock below. The faction rep
  // record rides in as opts.factions (state.factions); without it a rep-gated def fails closed.
  // No station-rack exception: a faction exclusive never unlocks off a shop offer.
  const standingLocked = !!def.exclusivity
    && !exclusivityRepMet(def.exclusivity, opts.factions);
  const unlocked = !standingLocked
    && (!def.requiresTech || researched.has(def.requiresTech) || (!def.exclusivity && !!offer));
  const afford = credits >= price;
  const safeSlots = Array.isArray(slots) ? slots : [];
  const safeFittings = Array.isArray(fittings) ? fittings : [];
  // One fit rule (PQ-176.02): a launcher on a ring-only hull has no slot, not a full one.
  const hasSlot = safeSlots.some((s) => fits(s, def));
  const emptyCompatibleSlots = safeSlots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot, index }) => !safeFittings[index] && fits(slot, def));
  const fitSlotIndex = emptyCompatibleSlots.find(({ index }) =>
    !fitBlockerForSlot(shipDef, safeFittings, index, def))?.index ?? -1;
  const fitBlocker = fitSlotIndex < 0 && emptyCompatibleSlots.length
    ? fitBlockerForSlot(shipDef, safeFittings, emptyCompatibleSlots[0].index, def)
    : null;

  if (ownsStationGear(player, def.id)) {
    return {
      state: 'owned', unlocked: true, afford: true, hasSlot, fitSlotIndex, disabled: true,
      label: 'Owned', price: 0,
      title: 'Select a compatible slot in Shipworks to fit ' + def.name + ' for free.',
    };
  }
  if (standingLocked) {
    const factionName = factionDisplayName(def.exclusivity.factionId);
    return {
      state: 'standing',
      unlocked: false,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: true,
      label: exclusivityLockLabel(def.exclusivity) || ('Requires Allied — ' + factionName),
      title: def.name + ' is fitted only for captains ' + factionName + ' trusts at Allied standing.',
      price,
    };
  }
  if (!unlocked) {
    const req = techName(def.requiresTech);
    return {
      state: 'locked',
      unlocked,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: true,
      label: 'Research ' + req,
      title: def.name + ' requires ' + req + ' before purchase.',
      price,
    };
  }
  if (!afford) {
    const missing = Math.max(0, price - credits);
    const earnHint = opts.state ? outfittingWorkDirection(opts.state, missing, opts) : '';
    return {
      state: 'funding',
      unlocked,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: true,
      label: 'Need ' + formatCount(missing) + ' cr',
      title: def.name + ' costs ' + formatCount(price) + ' cr. You need ' + formatCount(missing) + ' more credits.'
        + (earnHint ? ' ' + earnHint : ''),
      earnHint,
      price,
    };
  }
  if (fitSlotIndex >= 0) {
    const slot = safeSlots[fitSlotIndex] || {};
    return {
      state: 'fit',
      unlocked,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: false,
      label: 'Buy & Fit',
      title: 'Buy ' + def.name + ' and fit it to the ' + (slot.type || def.slotType) + ' ' + (slot.size || def.size) + ' slot.',
      price,
    };
  }
  if (hasSlot) {
    return {
      state: 'inventory',
      unlocked,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: false,
      label: 'Buy once',
      title: fitBlocker && fitBlocker.text
        ? def.name + ' cannot fit now: ' + fitBlocker.text + '. Add it to your collection or lighten the build first.'
        : def.name + ' fits this hull, but every compatible slot is full. Add it to your collection or remove a module first.',
      fitBlocker,
      price,
    };
  }
  const ownedHulls = Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const berthOnAnyOwnedHull = !ownedHulls.length || ownedHulls.some((owned) => {
    const hull = owned && SHIP_BY_ID.get(typeof owned === 'string' ? owned : owned.defId);
    return hull && buildSlotList(hull).some((slot) => fits(slot, def));
  });
  if (!berthOnAnyOwnedHull) {
    // A dead-end purchase: no hull the pilot owns could ever carry it, so it is not offered.
    return {
      state: 'noberth',
      unlocked,
      afford,
      hasSlot,
      fitSlotIndex,
      disabled: true,
      label: 'No berth on your hull can take this',
      title: def.name + ' needs a ' + def.slotType + ' ' + def.size + ' slot that none of your hulls has. Buy a hull with one first.',
      price,
    };
  }
  return {
    state: 'inventory',
    unlocked,
    afford,
    hasSlot,
    fitSlotIndex,
    disabled: false,
    label: 'Buy once',
    title: 'No compatible ' + def.slotType + ' ' + def.size + ' slot on this hull. Add it to your collection for another ship.',
    price,
  };
}

function activeFittings(state) {
  const player = state && state.player;
  const owned = player && Array.isArray(player.ownedShips)
    ? player.ownedShips[player.activeShipIndex || 0] : null;
  return (owned && typeof owned === 'object' && Array.isArray(owned.fittings)) ? owned.fittings : [];
}

function jobRequiredModule(job) {
  return (job && job.params && job.params.requiredModule) || null;
}

function jobReward(job) {
  return Math.max(0, Math.round(Number(job && job.reward_cr) || 0));
}

function boardJobs(state, stationId) {
  const board = stationId && state && state.missions && state.missions.boards
    ? state.missions.boards[stationId] : null;
  return board && Array.isArray(board.slots) ? board.slots.filter(Boolean) : [];
}

/**
 * Starter-progression: a concrete earning direction for an unaffordable buy, drawn from work that
 * actually exists — the tracked or active job first, then a row on this station's board the
 * active ship can take today (the hull's starter job leads). Never a generic "get more money".
 */
export function outfittingWorkDirection(state, shortfall, opts = {}) {
  if (!state) return '';
  const need = Math.max(0, Math.round(Number(shortfall) || 0));
  const carried = new Set(activeFittings(state).filter(Boolean));
  const canRun = (job) => !jobRequiredModule(job) || carried.has(jobRequiredModule(job));
  const active = (state.missions && Array.isArray(state.missions.active) ? state.missions.active : [])
    .filter((m) => m && jobReward(m) > 0 && m.status !== 'failed' && m.status !== 'completed');
  const trackedId = state.ui && state.ui.trackedMissionId;
  const running = active.find((m) => m.id === trackedId) || active.find(canRun);
  if (running) {
    return 'Finish ' + (running.title || 'your active job') + ' (+' + formatCount(jobReward(running)) + ' cr)'
      + (jobReward(running) >= need ? ' to cover it.' : ' toward it.');
  }
  const stationId = opts.stationId || (state.ui && state.ui.dockedStationId) || null;
  const offers = boardJobs(state, stationId).filter((o) => jobReward(o) > 0 && canRun(o)
    && !(Number(o.riskTier) > 1));
  if (offers.length) {
    const starter = offers.find((o) => o.source === 'starterJob');
    const covering = offers.filter((o) => jobReward(o) >= need)
      .sort((a, b) => jobReward(a) - jobReward(b))[0];
    const pick = starter || covering || offers.slice().sort((a, b) => jobReward(b) - jobReward(a))[0];
    return 'Earn it here: ' + (pick.title || 'a board job') + ' pays ' + formatCount(jobReward(pick)) + ' cr on this board'
      + (jobReward(pick) >= need ? '.' : ', or sell salvage and ore at the Market.');
  }
  return 'Sell salvage and ore at the Market, or take a haul, bounty or survey from the board.';
}

/** The line for an Accelerator bought for a flown hull that carries nothing it can change. */
function acceleratorNoGunNote(state, def) {
  if (!(Number(def.mods && def.mods.weaponProjSpeedPct) > 0)) return '';
  const player = state.player;
  const owned = player && Array.isArray(player.ownedShips)
    ? player.ownedShips[player.activeShipIndex || 0] : null;
  const shipDef = owned && SHIP_BY_ID.get(owned.defId);
  return shipDef && !acceleratorHasGun(shipDef, activeFittings(state)) ? ACCELERATOR_NO_GUN : '';
}

/**
 * What the price does not say about fitting `def` (replacing `replacedDefId`, if any): an
 * Accelerator with no gun to speed up, and what the fit does to the jobs the player holds or is
 * offered here. Jobs gate on params.requiredModule; this names the job that pauses when its tool
 * leaves the hull, and the job this fit qualifies for. Shipworks shows a non-empty answer in the
 * part's reading and asks again before the purchase.
 */
export function outfittingJobImpact(state, def, replacedDefId = null, opts = {}) {
  if (!state || !def) return '';
  const stationId = opts.stationId || (state.ui && state.ui.dockedStationId) || null;
  const active = state.missions && Array.isArray(state.missions.active) ? state.missions.active : [];
  const jobs = [
    ...active.filter((m) => m && m.status !== 'failed' && m.status !== 'completed'),
    ...boardJobs(state, stationId).filter((o) => o.source === 'starterJob'),
  ];
  const seen = new Set();
  const lines = [];
  for (const job of jobs) {
    const need = jobRequiredModule(job);
    if (!need || seen.has(need + ':' + (job.title || job.id))) continue;
    seen.add(need + ':' + (job.title || job.id));
    const isActive = active.includes(job);
    if (replacedDefId && need === replacedDefId && def.id !== need) {
      const toolName = (MODULE_BY_ID.get(need) || {}).name || 'its tool';
      lines.push((job.title || 'That job') + ' needs ' + toolName + (isActive
        ? '; it stops progressing until you refit it from inventory.'
        : '; the board will refuse it until you refit it from inventory.'));
    } else if (need === def.id) {
      lines.push((job.title || 'That job') + ' needs this fit.');
    }
    if (lines.length >= 2) break;
  }
  return [acceleratorNoGunNote(state, def), ...lines].filter(Boolean).join(' ');
}

export function masslineHeadOutcome(def) {
  const headId = def && def.mods && def.mods.masslineHeadId;
  const outcomes = {
    tractor: 'Pick up, spin, throw',
    elastic_whip: 'Massline spring-energy head',
    frame_coupler: 'Massline separation-damping head',
    monofilament_sweep: 'Massline hostile-cut sweep head',
    transverse_snare: 'Massline free-target crossing snare',
    twin_bridle: 'Massline two-endpoint world tether',
  };
  return outcomes[headId] || '';
}

export function statSnippet(def) {
  const parts = [];
  if (def.dps != null) parts.push(Math.round(def.dps) + ' dps');
  if (def.range != null) parts.push(def.range + ' rng');
  if (def.dmg != null && def.rof != null) parts.push(def.dmg + 'x' + def.rof.toFixed(1));
  const m = def.mods;
  if (m) {
    if (m.shieldFlat) parts.push('+' + m.shieldFlat + ' shd');
    if (m.shieldRegenFlat) parts.push('+' + m.shieldRegenFlat + ' regen');
    if (m.topSpeed) parts.push(m.topSpeed + ' spd');
    if (m.accelMult != null) parts.push(m.accelMult.toFixed(1) + 'x accel');
    if (m.cargoFlat) parts.push('+' + m.cargoFlat + ' cargo');
    if (m.cargoCapPct) parts.push('+' + Math.round(m.cargoCapPct * 100) + '% cap');
    if (m.damageReductionPct) parts.push('-' + Math.round(m.damageReductionPct * 100) + '% dmg');
    if (m.ramDamageDealtMult) parts.push('+' + Math.round((m.ramDamageDealtMult - 1) * 100) + '% ram dmg');
    if (m.boostTopSpeedPct) parts.push('+' + Math.round(m.boostTopSpeedPct * 100) + '% boost');
    if (Number.isFinite(m.magnetRange) && m.magnetRange > 0) parts.push(Math.round(m.magnetRange) + ' u ore magnet');
    const masslineOutcome = masslineHeadOutcome(def);
    if (masslineOutcome) parts.push(masslineOutcome.replace(/^Massline\s+/i, ''));
    if (m.swingDrive) parts.push('dash swings around a taut line');
    if (m.phaseBlink) parts.push('hold shift, release to step');
    if (m.hullBurst) parts.push(`burst key: ${(HULL_BURST_TYPES[m.hullBurst] && HULL_BURST_TYPES[m.hullBurst].blurb) || 'lights the nose'}`);
    if (m.cloakBaseRadius) parts.push(m.cloakBaseRadius + ' detection ring');
    if (m.cloakDrainPerS) parts.push(Math.round(m.cloakDrainPerS * 100) + '% cloak drain/s');
    if (m.cloakRechargePerS) parts.push(Math.round(m.cloakRechargePerS * 100) + '% cloak recharge/s');
    if (m.impulseChargeCapacity) parts.push(m.impulseChargeCapacity + ' charges');
    if (m.bombPropulsion) parts.push('aft-drop enabled');
    if (m.weaponRangePct) parts.push('+' + Math.round(m.weaponRangePct * 100) + '% wpn rng');
    if (m.weaponDmgPct) parts.push('+' + Math.round(m.weaponDmgPct * 100) + '% wpn dmg');
    if (m.weaponProjSpeedPct) parts.push('+' + Math.round(m.weaponProjSpeedPct * 100) + '% shot speed');
    if (m.radarRangePct) parts.push('+' + Math.round(m.radarRangePct * 100) + '% radar');
    if (m.hullRepairOOC) parts.push('+' + m.hullRepairOOC + ' hull/s');
    if (m.droneBay) parts.push('drone bay');
    if (m.jumpDriveTier) parts.push('jump T' + m.jumpDriveTier);
    if (m.revealCargo) parts.push('scan cargo');
    if (m.marketIntel) parts.push('live market feed');
  }
  if (def.dps != null && def.slotType === 'mining') {
    parts.length = 0;
    parts.push(def.dps + ' ore/s');
    if (def.range) parts.push(def.range + ' rng');
    if (def.rareOreChance) parts.push(Math.round(def.rareOreChance * 100) + '% rare');
    if (def.directToCargo) parts.push('direct');
  }
  return parts.join(' · ');
}
