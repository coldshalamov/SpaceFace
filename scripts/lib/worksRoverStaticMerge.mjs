const STATIC_BODY_PARTS = ['Chevron', 'Livery', 'Rubble', 'Scar', 'Steel'];
const STATIC_BOOM_PARTS = ['Chevron_Boom', 'Steel_Boom'];

function accessorSignature(accessor) {
  return `${accessor.getType()}:${accessor.getComponentType()}:${accessor.getNormalized()}`;
}

function streamSignature(primitive) {
  const attributes = primitive.listSemantics().sort().map((semantic) =>
    `${semantic}:${accessorSignature(primitive.getAttribute(semantic))}`);
  return [accessorSignature(primitive.getIndices()), ...attributes].join('|');
}

export function configureWorksRoverStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups) {
  if (pilot?.key !== 'works-rover' || pilot.assetId !== 'sf.render.works-rover'
      || pilot.runtimeAssetId !== 'place_works_rover' || pilot.slot !== 'place') return;

  const recordsByName = new Map(semanticNodes.map((record) => [record.node, record]));
  const nodesByName = new Map(meshNodes.map((node) => [node.getName(), node]));
  for (const lod of [0, 1]) {
    const prefix = `LOD${lod}_Merged_Material_`;
    const parentPrefix = lod === 0 ? '' : 'LOD1_';
    for (const [label, members, parentName] of [
      ['body', STATIC_BODY_PARTS, `${parentPrefix}rover`],
      ['boom', STATIC_BOOM_PARTS, `${parentPrefix}boom_pivot`],
    ]) {
      const candidates = members.map((member) => {
        const name = prefix + member;
        return { record: recordsByName.get(name), node: nodesByName.get(name) };
      });
      const first = candidates[0];
      const parent = first.node?.getParentNode();
      if (parent?.getName() !== parentName || candidates.some(({ record, node }) =>
        !node || node.getParentNode() !== parent || node.listChildren().length > 0
          || node.getExtras().spacefaceLod !== `lod${lod}`
          || !record || record.role !== 'immutable' || record.independentlyCulled
          || record.parentId !== first.record?.parentId || record.transparency !== 'opaque'
          || record.pipelineKey !== 'opaque' || record.cullingGroup !== first.record.cullingGroup
          || record.spatialClusterId !== first.record.spatialClusterId)) continue;

      const primitiveLists = candidates.map(({ node }) => node.getMesh().listPrimitives());
      const material = primitiveLists[0][0]?.getMaterial();
      if (material?.getName() !== `Material_Atlas_LOD${lod}` || primitiveLists.some(([primitive, ...rest]) =>
        !primitive || rest.length || primitive.getMaterial() !== material || primitive.getMode() !== 4
          || !primitive.getIndices() || primitive.listTargets().length > 0)) continue;

      // The release repair is scoped to individual primitives. Keep its output
      // UVs and accessor types, including the separate LOD1 chevron stream.
      const byStream = new Map();
      for (const [i, { record }] of candidates.entries()) {
        const key = streamSignature(primitiveLists[i][0]);
        if (!byStream.has(key)) byStream.set(key, []);
        byStream.get(key).push(record);
      }
      let batchIndex = 0;
      for (const records of byStream.values()) {
        if (records.length < 2) continue;
        const boundary = `works-rover-lod${lod}-${label}-${++batchIndex}`;
        for (const record of records) record.mergeBoundary = boundary;
        mergeGroups.push({ id: `${pilot.assetId}.${boundary}`, nodeIds: records.map(({ id }) => id) });
      }
    }
  }
}
