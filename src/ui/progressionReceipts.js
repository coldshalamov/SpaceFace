// T11: progression milestone receipts. Ships, modules, faction standing and pilot levels are the
// long game's rungs — but ship purchases and module fits used to pass in silence, and a fall into
// Hostile spoke nowhere. This binder listens to the live events and speaks ONE plain-English toast
// per genuine milestone, never duplicating what an emitter already says:
//   - module:purchased already toasts itself (ships.js), so a Buy & Fit's module:equipped echo
//     inside 0.25 s stays quiet;
//   - faction rank crossings are already announced through comms:log/news:publish, so a tier
//     crossing that coincides with a rank crossing does not double up;
//   - adventure-door pilot:levelUp already toasts in runSession, so only the swarm door speaks here.
import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';
import { shipDisplayName } from '../data/ships.js';
import { FACTION_META } from '../data/factions.js';

// Mirror of the faction ladder in systems/factions.js (9 bands, high→low). Replicated here because
// the sim-side table is not exported; the wsb test pins the bands against the live arithmetic.
const STANDING_TIERS = [
  { name: 'Hero', min: 700 },
  { name: 'Allied', min: 400 },
  { name: 'Trusted', min: 150 },
  { name: 'Accepted', min: 30 },
  { name: 'Neutral', min: -29 },
  { name: 'Disliked', min: -149 },
  { name: 'Hostile', min: -399 },
  { name: 'Hated', min: -699 },
  { name: 'Sworn Enemy', min: -1000 },
];

/** First tier (high→low) whose threshold `rep` satisfies — same arithmetic as systems/factions. */
export function factionStandingTier(rep) {
  const value = Number(rep);
  for (const t of STANDING_TIERS) if (value >= t.min) return t.name;
  return STANDING_TIERS[STANDING_TIERS.length - 1].name;
}

const MODULE_NAME_BY_ID = (() => {
  const map = new Map();
  for (const m of MODULES || []) if (m && m.id) map.set(m.id, m.name || m.id);
  for (const w of WEAPONS || []) if (w && w.id && !map.has(w.id)) map.set(w.id, w.name || w.id);
  return map;
})();

function moduleDisplayName(defId) {
  return MODULE_NAME_BY_ID.get(defId) || null;
}

function factionDisplayName(factionId) {
  const meta = FACTION_META && FACTION_META[factionId];
  return String((meta && (meta.short || meta.name)) || factionId || 'unknown');
}

function shipName(payload) {
  if (payload && typeof payload.name === 'string' && payload.name) return payload.name;
  if (payload && typeof payload.hullName === 'string' && payload.hullName) return payload.hullName;
  const id = payload && payload.defId;
  if (!id) return null;
  try {
    const named = shipDisplayName(id);
    if (named && typeof named === 'string') return named;
  } catch { /* catalog miss falls through */ }
  return null;
}

/**
 * Pure receipt resolver: given one live bus event, return the toast spec it deserves
 * (`{ text, kind, ttl }`) or null when the milestone is already spoken for, or is no milestone.
 * Dedupe against module:purchased is the binder's job (it needs the clock); everything else
 * is decidable from the payload alone.
 */
export function progressionReceiptFor(eventName, payload, state) {
  if (!payload || typeof payload !== 'object') return null;
  switch (eventName) {
    case 'ship:purchased': {
      const name = shipName(payload);
      if (!name) return null;
      const gifted = !(Number(payload.price) > 0);
      return {
        text: gifted ? `${name} joins your fleet` : `Purchased ${name}`,
        kind: 'success',
        ttl: 4,
      };
    }
    case 'module:equipped': {
      const name = moduleDisplayName(payload.defId);
      if (!name) return null;
      return { text: `Equipped ${name}`, kind: 'success', ttl: 3 };
    }
    case 'faction:repChanged': {
      if (payload.tierChanged !== true) return null;
      // A rank crossing is already announced through comms:log + news:publish by the emitter.
      if (payload.rankChanged === true) return null;
      if (typeof payload.newTier !== 'string' || !payload.newTier) return null;
      const label = factionDisplayName(payload.factionId);
      return {
        text: `${label} now regards you as ${payload.newTier}`,
        kind: 'info',
        ttl: 4,
      };
    }
    case 'pilot:levelUp': {
      // The adventure door already toasts its own level-ups in runSession — never twice.
      if (payload.door !== 'swarm') return null;
      const level = Number(payload.level);
      if (!Number.isFinite(level) || level <= 0) return null;
      const banked = Number(payload.banked);
      const points = banked === 1 ? 'a point' : (banked > 1 ? `${banked} points` : null);
      return {
        text: points ? `Level ${level}: ${points} to spend` : `Pilot level ${level}`,
        kind: 'good',
        ttl: 4,
      };
    }
    default:
      return null;
  }
}

export const PROGRESSION_EQUIP_DEDUPE_WINDOW_S = 0.25;

/**
 * Bind the receipt listener set. Returns a handle with destroy(); hud owns the lifecycle.
 * The only stateful dedupe: a module:purchased (which toasts itself) suppresses the matching
 * module:equipped echo inside the window, so Buy & Fit speaks exactly once.
 */
export function bindProgressionReceipts({ bus, state } = {}) {
  if (!bus || typeof bus.on !== 'function' || typeof bus.emit !== 'function') {
    return { destroy() {} };
  }
  const nowS = () => {
    const t = state && Number(state.simTime);
    if (Number.isFinite(t)) return t;
    return Date.now() / 1000;
  };
  const recentPurchases = new Map(); // defId -> simTime of the self-toasting purchase
  const lastTierByFaction = new Map();
  const unsubs = [];

  const listen = (eventName, handler) => {
    const off = bus.on(eventName, handler);
    if (typeof off === 'function') unsubs.push(off);
  };

  listen('ship:purchased', (payload) => {
    const spec = progressionReceiptFor('ship:purchased', payload, state);
    if (spec) bus.emit('toast', spec);
  });

  listen('module:purchased', (payload) => {
    if (payload && typeof payload.defId === 'string') recentPurchases.set(payload.defId, nowS());
  });

  listen('module:equipped', (payload) => {
    const spec = progressionReceiptFor('module:equipped', payload, state);
    if (!spec) return;
    const boughtAt = payload && typeof payload.defId === 'string' ? recentPurchases.get(payload.defId) : undefined;
    if (boughtAt != null && Math.abs(nowS() - boughtAt) <= PROGRESSION_EQUIP_DEDUPE_WINDOW_S) return;
    bus.emit('toast', spec);
  });

  listen('faction:repChanged', (payload) => {
    if (!payload || typeof payload.factionId !== 'string') return;
    // Small rep ticks never carry tierChanged, but track the last spoken tier per faction so a
    // repeated crossing event (spillover echo, reload) never speaks twice for the same band.
    if (payload.tierChanged === true && typeof payload.newTier === 'string') {
      if (lastTierByFaction.get(payload.factionId) === payload.newTier) return;
      lastTierByFaction.set(payload.factionId, payload.newTier);
      const spec = progressionReceiptFor('faction:repChanged', payload, state);
      if (spec) bus.emit('toast', spec);
    }
  });

  listen('pilot:levelUp', (payload) => {
    const spec = progressionReceiptFor('pilot:levelUp', payload, state);
    if (spec) bus.emit('toast', spec);
  });

  return {
    destroy() {
      for (const off of unsubs.splice(0)) {
        try { off(); } catch { /* listener teardown must never throw into destroy */ }
      }
      recentPurchases.clear();
      lastTierByFaction.clear();
    },
  };
}
