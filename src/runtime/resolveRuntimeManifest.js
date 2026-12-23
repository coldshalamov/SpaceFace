// Resolves a runtime profile into a structured manifest result (directive §5).
// Returns a frozen object — never a bare system array — so callers can inspect
// profileId, hashes, orders, slots, capabilities, and evidence classification.

import {
  canonicalSystemId,
  claimSystemName,
  SYSTEM_ALIASES, SYSTEM_DECLARATIONS,
  getAuthoritativeInitOrder,
  getAuthoritativeUpdateOrder,
  getManifestIdentityPayload,
  getSystemCapability,
  isNodeSafeSystemId,
  isPresentationPlatformId,
  PRESENTATION_PLATFORM_IDS,
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
} from './authoritativeSystemManifest.js';
import { fingerprintPayload } from './runtimeFingerprint.js';
import {
  DEFAULT_RUNTIME_PROFILE_ID,
  getRuntimeProfile,
} from './runtimeProfiles.js';

/**
 * @typedef {object} ResolveRuntimeManifestOptions
 * @property {string} [profileId]
 * @property {Map<string, object>|Record<string, object>} [systemLookup] materialize system objects
 * @property {{ aiSlot?: object, flightSlot?: object }} [slots]
 * @property {boolean} [nodeSafeOnly]
 * @property {boolean} [tacticalAI] AI slot selection for explicit system sets
 * @property {object[]} [explicitSystems] focused-lab path — honest evidence, not production claim
 * @property {string[]} [exclusions]
 */

/**
 * @param {ResolveRuntimeManifestOptions} [options]
 */
export function resolveRuntimeManifest(options = {}) {
  const explicitSystems = Array.isArray(options.explicitSystems) ? options.explicitSystems : null;
  const profileId = options.profileId || DEFAULT_RUNTIME_PROFILE_ID;
  const profile = getRuntimeProfile(profileId);
  const nodeSafeOnly = options.nodeSafeOnly === true;
  const tacticalAI = options.tacticalAI === true;

  let authoritativeSystemIds;
  let authoritativeUpdateOrderIds;
  let evidenceClass;
  let exclusions = Array.isArray(options.exclusions) ? options.exclusions.slice() : [];

  if (explicitSystems) {
    // Focused lab / harness path: caller-supplied systems. May NOT claim production-manifest evidence.
    authoritativeSystemIds = Object.freeze(
      explicitSystems.map((s) => (s && typeof s.name === 'string' ? s.name : String(s))),
    );
    authoritativeUpdateOrderIds = authoritativeSystemIds;
    evidenceClass = 'focused-explicit';
    exclusions.push('production-manifest-claim');
    exclusions.push('profile-full-system-set');
  } else {
    authoritativeSystemIds = getAuthoritativeInitOrder(profile.systemSet, {
      nodeSafeOnly,
      tacticalAI,
      includeCore: true,
    });
    authoritativeUpdateOrderIds = getAuthoritativeUpdateOrder(profile.systemSet, {
      nodeSafeOnly,
      tacticalAI,
      includeCore: false,
    });
    const door = options.systemLookup?.door;
    // The door filter applies to every lane (worker, browser/deck prompts, HUD,
    // platform): a row declared for the other door never enters either manifest.
    if (door) {
      const excluded = new Set(SYSTEM_DECLARATIONS.filter(d => d.door && d.door !== door).map(d => d.id));
      const selected = id => !excluded.has(id);
      authoritativeSystemIds = Object.freeze(authoritativeSystemIds.filter(selected));
      authoritativeUpdateOrderIds = Object.freeze(authoritativeUpdateOrderIds.filter(selected));
      exclusions.push(...[...excluded].map(id => 'door-excluded:' + id));
    }
    evidenceClass = profile.systemSet === 'production' ? 'production-manifest' : 'profile-manifest';
    if (nodeSafeOnly) {
      exclusions.push(...PRESENTATION_PLATFORM_IDS.map((id) => `node-excluded:${id}`));
    }
  }

  // Resolve each definition once, in subscription order. The update list and
  // fingerprint must use those same objects even for a host-provided lookup.
  let authoritativeSystems = null;
  let authoritativeUpdateOrder = null;
  const slots = { ...options.slots };
  if (explicitSystems) {
    authoritativeSystems = Object.freeze(explicitSystems.slice());
    authoritativeUpdateOrder = authoritativeSystems;
    for (const system of explicitSystems) {
      const id = canonicalSystemId(system?.name);
      if (getSystemCapability(id).slot) slots[id] = system;
    }
  } else if (options.systemLookup) {
    const byId = materializeSystems(authoritativeSystemIds, options.systemLookup, slots);
    authoritativeSystems = Object.freeze([...byId.values()]);
    authoritativeUpdateOrder = Object.freeze(authoritativeUpdateOrderIds.map(id => {
      if (!byId.has(id)) throw new Error(`resolveRuntimeManifest: uninitialized update owner "${id}"`);
      return byId.get(id);
    }));
    slots.aiSlot = byId.get('aiSlot');
    slots.flightSlot = byId.get('flightSlot');
  }
  const selectedSlots = resolveSelectedSlots(slots);

  const profileHash = fingerprintPayload({
    schema: 'spaceface.runtimeProfile.v1',
    profileId: profile.id,
    systemSet: profile.systemSet,
  });

  const manifestHash = fingerprintPayload({
    schema: 'spaceface.resolvedManifest.v1',
    profileId: profile.id,
    systemSet: profile.systemSet,
    authoritativeSystemIds,
    authoritativeUpdateOrderIds,
    evidenceClass,
    nodeSafeOnly,
    tacticalAI,
    selectedSlots: {
      aiSlot: selectedSlots.aiSlot,
      flightSlot: selectedSlots.flightSlot,
      aiBackend: selectedSlots.aiBackend,
    },
    manifest: getManifestIdentityPayload(),
  });

  const capabilities = Object.freeze(
    Object.fromEntries(
      [...new Set([...authoritativeSystemIds, ...authoritativeUpdateOrderIds])].map((id) => [
        id,
        getSystemCapability(id),
      ]),
    ),
  );

  return Object.freeze({
    schema: 'spaceface.resolvedRuntimeManifest.v1',
    profileId: profile.id,
    profileHash,
    manifestHash,
    systemSet: profile.systemSet,
    authoritativeSystemIds,
    authoritativeUpdateOrderIds,
    authoritativeSystems,
    authoritativeUpdateOrder,
    selectedSlots,
    capabilities,
    evidenceClass,
    exclusions: Object.freeze(exclusions),
    nodeSafeOnly,
    // Convenience mirrors for tests/docs
    productionInitOrderReference: PRODUCTION_INIT_ORDER,
    productionUpdateOrderReference: PRODUCTION_UPDATE_ORDER,
  });
}

function resolveSelectedSlots({ aiSlot, flightSlot, aiBackend }) {
  const aiName = aiSlot?.name;
  if (!aiBackend && aiName) {
    if (aiName === 'tacticalAI') aiBackend = 'sg06-tactical';
    else if (aiName === 'ai') aiBackend = 'legacy';
    else aiBackend = aiName;
  }
  return Object.freeze({
    aiSlot: aiName || 'aiSlot',
    flightSlot: flightSlot?.name || 'flightSlot',
    aiBackend: aiBackend || 'unbound',
  });
}

function materializeSystems(ids, lookup, slots) {
  const read = typeof lookup.get === 'function' ? id => lookup.get(id) : id => lookup[id];
  const byId = new Map();
  const names = new Set();
  for (const id of ids) {
    const system = (getSystemCapability(id).slot && slots[id]) || read(id);
    if (!system) throw new Error(`resolveRuntimeManifest: missing system "${id}" for init order`);
    claimSystemName(names, id, system);
    byId.set(id, system);
  }
  // A host may provide canonical ids alone. Any supplied aliases must agree.
  // Explicit slot overrides replace the entire binding, including its aliases.
  for (const [name, id] of SYSTEM_ALIASES) {
    if (!byId.has(id) || (getSystemCapability(id).slot && slots[id])) continue;
    const alias = read(name);
    if (alias !== undefined && alias !== byId.get(id)) {
      throw new Error('Misdirected system alias ' + name + ' -> ' + id);
    }
  }
  return byId;
}

/**
 * Compare two resolve results for authoritative identity (IDs + order + slots).
 * Used by parity tests (Node vs browser-path materialization).
 * F11: selectedSlots (and manifestHash when present) are required — otherwise tactical/legacy
 * or flight-backend drift can be certified as identical.
 */
export function authoritativeIdentityEqual(a, b) {
  if (!a || !b) return false;
  if (a.profileId !== b.profileId) return false;
  if (!arrayEqual(a.authoritativeSystemIds, b.authoritativeSystemIds)) return false;
  if (!arrayEqual(a.authoritativeUpdateOrderIds, b.authoritativeUpdateOrderIds)) return false;
  // F11: compare selectedSlots explicitly (manifest hash includes them when present).
  if (JSON.stringify(normalizeSlots(a.selectedSlots)) !== JSON.stringify(normalizeSlots(b.selectedSlots))) {
    return false;
  }
  if (a.manifestHash && b.manifestHash && a.manifestHash !== b.manifestHash) return false;
  return true;
}

function normalizeSlots(slots) {
  if (!slots || typeof slots !== 'object') return {};
  return {
    aiSlot: slots.aiSlot ?? null,
    flightSlot: slots.flightSlot ?? null,
    aiBackend: slots.aiBackend ?? null,
  };
}

function arrayEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export { isNodeSafeSystemId, isPresentationPlatformId };
