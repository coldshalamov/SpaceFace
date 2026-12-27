// Match renderPackageLoader.buildInstancePlan's preorder after GLTFLoader
// expands the glTF. The scene occupies slot zero. A multi-primitive mesh
// becomes a group whose mesh children precede any authored child nodes.
export function resolveRenderPackageScene(scene, pack) {
  const { runtime, assetId } = pack;
  const fail = reason => { throw new Error(`${assetId}: ${reason}`); };
  if (!scene) fail('missing default scene');
  const records = new Map([...pack.nodes, ...pack.anchors].map(r => [r.id, r.nodeName]));
  const plan = [null];
  scene.traverse(node => {
    // Unmarked pivots still consume slots. Reject swapped packages and lost
    // locators using the same node and anchor IDs as the runtime loader.
    const locator = node.getExtras().spacefaceRenderPackageSemantic;
    for (const id of locator?.recordIds ?? []) {
      if (!records.has(id) || records.get(id) !== locator.rawNodeName) fail(`unexpected locator ${id}`);
      records.delete(id);
    }
    const primitives = node.getMesh()?.listPrimitives() ?? [];
    const primitive = primitives.length === 1 ? primitives[0] : null;
    plan.push({ node, primitive, parent: node.getParentNode() });
    // Shared meshes produce a fresh set of entries at each placement.
    if (primitives.length > 1) {
      for (const primitive of primitives) plan.push({ node, primitive, parent: node });
    }
  });
  if (records.size) fail(`missing locator ${records.keys().next().value}`);
  if (plan.length !== runtime.nodeCount) fail(`plan has ${plan.length} nodes, expected ${runtime.nodeCount}`);
  const seen = new Set();
  for (const p of runtime.primitives) {
    const entry = plan[p.planIndex];
    if (!Number.isInteger(p.planIndex) || !entry?.primitive || seen.has(p.planIndex)) {
      fail(`invalid primitive ${p.name} at plan index ${p.planIndex}`);
    }
    seen.add(p.planIndex);
    const world = entry.node.getWorldMatrix();
    if (p.matrix?.length !== 16 || world.some((x, i) => !Number.isFinite(x) ||
        !Number.isFinite(p.matrix[i]) || Math.abs(x - p.matrix[i]) > 1e-6 * Math.max(1, Math.abs(x)))) {
      fail(`transform mismatch for ${p.name} at plan index ${p.planIndex}`);
    }
  }
  return plan;
}
