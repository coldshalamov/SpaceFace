// Profile resolution over the shared, import-safe system schedule.
import {
  PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, PRESENTATION_PLATFORM_IDS, SLOT_SYSTEM_IDS,
  isWorkerLaneSystemId,
} from '../sim/schedule.js';
export * from '../sim/schedule.js';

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
