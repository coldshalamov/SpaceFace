// The renderer needs the cast, not the simulation's routes, jobs or rock fields.
// Order in Helios also defines the stable visual recipe keys on the worker link.
export const HELIOS_ACTIVITY_SECTOR_ID = 'sector_helios_prime';
export const CERES_ACTIVITY_SECTOR_ID = 'sector_ceres_belt';

const slot = (id, presentationRole) => Object.freeze({ id, presentationRole });

export const HELIOS_SLOTS = Object.freeze({
  seamMiner: slot('helios_seam_miner', 'miner'),
  seamFence: slot('helios_seam_fence', 'salvor'),
  freightHauler: slot('helios_freight_hauler', 'hauler'),
  customsPatrol: slot('helios_customs_patrol', 'patrol'),
});

export const CERES_SLOTS = Object.freeze({
  refineryHauler: slot('ceres_refinery_hauler', 'hauler'),
  refineryTender: slot('ceres_refinery_tender', 'tender'),
  seamMiner: slot('ceres_seam_miner', 'ore_carrier'),
  seamSurveyor: slot('ceres_seam_surveyor', 'surveyor'),
  loadedHauler: slot('ceres_ambush_loaded_hauler', 'hauler'),
  ambushEscort: slot('ceres_ambush_escort', 'escort'),
  cathedralSalvor: slot('ceres_cathedral_salvor', 'salvor'),
  cathedralPatrol: slot('ceres_cathedral_patrol', 'patrol'),
  serviceHauler: slot('ceres_cinder_service_hauler', 'hauler'),
});
