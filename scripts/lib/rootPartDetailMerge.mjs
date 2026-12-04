function streamSignature(primitive) {
  const indices = primitive.getIndices();
  const attributes = primitive.listSemantics().sort().map((semantic) => {
    const accessor = primitive.getAttribute(semantic);
    return [semantic, accessor.getType(), accessor.getComponentType(), accessor.getNormalized()];
  });
  return JSON.stringify([[indices.getComponentType(), indices.getNormalized()], attributes]);
}

// Join known static root siblings after release UV repair. Keep named hooks, the canopy and the
// primary detail tiers independent. A source layout change can invalidate any one batch alone.
export function configureRootPartDetailMerge(pilot, semanticNodes, meshNodes, mergeGroups, spec) {
  if (pilot?.key !== spec.key || pilot.assetId !== `sf.render.${spec.key}`
      || pilot.runtimeAssetId !== spec.runtimeAssetId || pilot.slot !== spec.slot) return false;
  let configured = false;
  for (const { label, materialName, names } of spec.batches) {
    const records = names.map(name => semanticNodes.filter(node => node.node === name));
    const nodes = names.map(name => meshNodes.filter(node => node.getName() === name));
    if (records.some(list => list.length !== 1) || nodes.some(list => list.length !== 1)) continue;
    const selected = records.map(([record]) => record);
    const source = nodes.map(([node]) => node);
    const first = selected[0];
    if (selected.some(record => record.role !== 'immutable' || record.parentId !== null
        || record.pipelineKey !== 'opaque' || record.transparency !== 'opaque' || record.independentlyCulled
        || record.cullingGroup !== first.cullingGroup || record.spatialClusterId !== first.spatialClusterId)) continue;
    if (source.some(node => node.getParentNode() || node.listChildren().length || node.getWeights().length
        || node.getSkin?.() || JSON.stringify(node.getExtras()) !== '{"spaceface_chamfered":true}')) continue;
    const primitiveLists = source.map(node => node.getMesh()?.listPrimitives());
    if (primitiveLists.some(list => list?.length !== 1)) continue;
    const primitives = primitiveLists.map(([primitive]) => primitive);
    const material = primitives[0].getMaterial();
    if (material?.getName() !== materialName || primitives.some(primitive => primitive.getMaterial() !== material
        || primitive.getMode() !== 4 || !primitive.getIndices() || primitive.listTargets().length)) continue;
    const signature = streamSignature(primitives[0]);
    if (primitives.some(primitive => streamSignature(primitive) !== signature)) continue;
    const boundary = `${spec.key}-${label}`;
    for (const record of selected) record.mergeBoundary = boundary;
    mergeGroups.push({ id: `${pilot.assetId}.${label}`, nodeIds: selected.map(record => record.id) });
    configured = true;
  }
  return configured;
}

const ADDITIONAL_PARTS = {
  'cockpit-slab': {
    key: 'cockpit-slab', runtimeAssetId: 'SF_COCKPIT_SLAB', slot: 'cockpit',
    batches: [{ label: 'static-mechanical-details', materialName: 'Material_Mechanical', names: [
      'DET_laminate_scratch', 'DET_wiper_scar', 'DET_panel_seam_L', 'DET_panel_seam_R', 'DET_rust_streak',
      'DET_mount_bolt', 'DET_mount_bolt.001', 'DET_vent_grille_detail',
    ] }],
  },
  'engine-ion-twin': {
    key: 'engine-ion-twin', runtimeAssetId: 'SF_ENGINE_ION_TWIN', slot: 'engine',
    batches: [
      { label: 'static-markings', materialName: 'Material_Accent', names: ['DET_cyan_nav_stripe', 'DET_inspection_stencil', 'DET_maintenance_tick'] },
      { label: 'static-mechanical-details', materialName: 'Material_Mechanical', names: ['DET_torque_witness', 'DET_torque_witness.001', 'DET_sync_ring_bridge'] },
      { label: 'static-hull-details', materialName: 'Material_Hull', names: ['DET_dock_collar_scuff', 'DET_panel_respray_edge'] },
    ],
  },
};

export function configureModularTrimStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups) {
  const spec = Object.hasOwn(ADDITIONAL_PARTS, pilot?.key) ? ADDITIONAL_PARTS[pilot.key] : null;
  return spec ? configureRootPartDetailMerge(pilot, semanticNodes, meshNodes, mergeGroups, spec) : false;
}
