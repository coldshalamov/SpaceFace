// A motion record can outlive its Object3D, and a pooled Object3D can change
// occupants before the old id is pruned. Each layer owns one binding per mesh.
export function createMotionMeshBindings(field, detach) {
  const byMesh = new WeakMap();

  function release(record) {
    if (!record) return;
    const mesh = record[field];
    // Station arms and pose offsets still need the old root during teardown.
    detach(record);
    if (mesh && byMesh.get(mesh) === record) byMesh.delete(mesh);
    record[field] = null;
  }

  function releaseMesh(mesh) {
    release(byMesh.get(mesh));
  }

  function bind(record, mesh) {
    if (record[field] === mesh) return;
    if (record[field]) release(record);
    releaseMesh(mesh);
    record[field] = mesh;
    byMesh.set(mesh, record);
  }

  return { bind, release, releaseMesh };
}

export function pruneMotionRecords(records, active, dispose) {
  if (typeof active?.has !== 'function') return;
  for (const id of records.keys()) {
    if (active.has(id)) continue;
    dispose(records.get(id), id);
    records.delete(id);
  }
}
