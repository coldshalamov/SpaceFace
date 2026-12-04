import { configureRootPartDetailMerge } from './rootPartDetailMerge.mjs';

const SPEC = {
  key: 'cockpit-recessed', runtimeAssetId: 'SF_COCKPIT_RECESSED', slot: 'cockpit',
  batches: [{ label: 'static-mechanical-details', materialName: 'Material_Mechanical', names: [
    'DET_armor_brow', 'DET_sensor_cluster', 'DET_mount_collar', 'DET_dash_panel', 'DET_mount_bolt',
  ] }],
};

export function configureCockpitRecessedStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups) {
  return configureRootPartDetailMerge(pilot, semanticNodes, meshNodes, mergeGroups, SPEC);
}
