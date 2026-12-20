// Profile resolution over the shared, import-safe system schedule.
import {
  PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, PRESENTATION_PLATFORM_IDS, SLOT_SYSTEM_IDS,
  isWorkerLaneSystemId, SYSTEM_DECLARATIONS, canonicalSystemId, systemRegistryName, validateSystemBindings,
} from '../sim/schedule.js';
export * from '../sim/schedule.js';

// Each generated lane binds definitions in init order. Injected slots may supply
// their own registry names, but may never claim another owner's id or alias.
export function bindSystemEntries(lane, entries, aliases, overrides = {}) {
  const expected = SYSTEM_DECLARATIONS.filter(d => d.lane === lane && (!overrides.door || !d.door || d.door === overrides.door));
  validateSystemBindings(entries.map(([id]) => id), aliases, expected);
  const lookup = new Map(entries);
  if (overrides.door) lookup.door = overrides.door;
  for (const [name, id] of aliases) lookup.set(name, lookup.get(id));
  const names = new Set();
  for (const [i, [id, system]] of entries.entries()) {
    const name = claimSystemName(names, id, system);
    if (name === expected[i].registryName) continue;
    if (!expected[i].cap.slot || overrides[id] !== system) {
      throw new Error('Unexpected registry name for ' + id + ': ' + name);
    }
    lookup.set(name, system);
  }
  return lookup;
}

export function claimSystemName(names, id, system) {
  const name = system?.name;
  if (!name || typeof name !== 'string') throw new Error('Missing system name for ' + id);
  if (names.has(name) || (systemRegistryName(name) && canonicalSystemId(name) !== id)) {
    throw new Error('Duplicate system name ' + name + ' for ' + id);
  }
  names.add(name);
  return name;
}

export function isPresentationPlatformId(id) {
  return PRESENTATION_PLATFORM_IDS.includes(id);
}

/**
 * Modules with live game-world behavior that are NOT registered systems (MACH-01). Each entry
 * names the manifest system id that owns its clock — an undeclared ticker is a manifest
 * violation. `owned` means the module exports no init/update and the owning system drives its
 * entry points from its own registered tick and event handlers.
 */
export const OWNED_RUNTIME_MODULES = Object.freeze({
  // createMemorialThief(uniqueWrecks) returns { sync, killed, clear }; uniqueWrecks — an
  // event-driven registered system — drives sync() from its 'economy:tick' listener and
  // killed() from 'entity:killed'. The thief has no independent tick.
  memorialThief: Object.freeze({
    owner: 'uniqueWrecks',
    tick: 'owned',
    driven: Object.freeze(['economy:tick', 'entity:killed']),
  }),
  // createScavengerOccupationSwitch(uniqueWrecks) returns { departed, jobComplete, killed,
  // sync, clear, status }; uniqueWrecks — an event-driven registered system — drives departed
  // from 'wreckEcology:departed', jobComplete from 'npcjobs:complete', killed from
  // 'entity:killed', and sync from its 'economy:tick' listener. The switch has no own tick.
  scavengerOccupationSwitch: Object.freeze({
    owner: 'uniqueWrecks',
    tick: 'owned',
    driven: Object.freeze(['wreckEcology:departed', 'npcjobs:complete', 'entity:killed', 'economy:tick']),
  }),
});

// The host chooses the available capabilities. The same order applies to
// the player and the headless player-route harness.
export function getAuthoritativeInitOrder(_systemSet, opts = {}) {
  return opts.nodeSafeOnly ? Object.freeze(PRODUCTION_INIT_ORDER.filter(isWorkerLaneSystemId)) : PRODUCTION_INIT_ORDER;
}

export function getAuthoritativeUpdateOrder(_systemSet, opts = {}) {
  return opts.nodeSafeOnly ? Object.freeze(PRODUCTION_UPDATE_ORDER.filter(isWorkerLaneSystemId)) : PRODUCTION_UPDATE_ORDER;
}

export function getManifestIdentityPayload() {
  return {
    schema: 'spaceface.authoritativeSystemManifest.v1',
    productionInitOrder: PRODUCTION_INIT_ORDER,
    productionUpdateOrder: PRODUCTION_UPDATE_ORDER,
    presentationPlatformIds: PRESENTATION_PLATFORM_IDS,
    slotSystemIds: SLOT_SYSTEM_IDS,
  };
}
