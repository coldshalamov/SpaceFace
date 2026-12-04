import { configureRootPartDetailMerge } from './rootPartDetailMerge.mjs';

const SPEC = {
  key: 'cockpit-dome', runtimeAssetId: 'SF_COCKPIT_DOME', slot: 'cockpit',
  batches: [{ label: 'static-mechanical-details', materialName: 'Material_Mechanical', names: [
    'DET_frame_rib_L', 'DET_frame_rib_R', 'DET_mount_bolt', 'DET_mount_bolt.001',
  ] }],
};

export function configureCockpitDomeStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups) {
  return configureRootPartDetailMerge(pilot, semanticNodes, meshNodes, mergeGroups, SPEC);
}
