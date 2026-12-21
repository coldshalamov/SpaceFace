// Flight exhaust is transparent. Resolve it after opaque submission, while
// the same world target, camera and temporary crowd slots are still bound.
export function createPropulsionVisibility(hasHull, counts, player) {
  function driveOwner(group) {
    return group.__sfPlayerDrive ? player() : group.__sfDriveOwner;
  }
  const selected = [], ranges = [], compacted = [];
  let rangeCount = 0;

  // One index range per contiguous set of live ribbon lanes. Leave the trail
  // history and its GPU buffers intact, including during a held sim frame.
  function ribbons(item, slots) {
    const stride = item.object.__sfRibbonStride;
    let first = -1;
    for (let i = 0; i <= slots.length; ++i) {
      const lane = slots[i];
      const hull = lane?.occupied && lane.wantsVisible && lane.api.hull;
      if (hull && hasHull(hull.id, hull.occupantGeneration)) {
        if (first < 0) first = i;
      } else if (first >= 0) {
        const span = ranges[rangeCount++] ??= { group: {} };
        span.object = item.object;
        span.geometry = item.geometry;
        span.material = item.material;
        span.group.start = first * stride;
        span.group.count = (i - first) * stride;
        selected.push(span);
        first = -1;
      }
    }
  }

  // A family layer normally keeps its entire instance prefix. On a mixed
  // layer only, pack the submitted hulls into the existing GPU buffer. The
  // producer's interleaved CPU stream remains unchanged for subsequent views.
  function layer(mesh, slots, attributes, target) {
    let n = 0;
    const indices = mesh.__sfDriveIndices ??= new Uint16Array(slots.length);
    for (let i = 0; i < mesh.count; i++) {
      const slot = slots[i];
      if (!slot || !hasHull(slot.hullId, slot.hullLife)) continue;
      indices[n++] = i;
    }
    if (n === 0) return false;
    if (n === mesh.count) return true;
    const stream = mesh.geometry.attributes.instanceOffset.data;
    const { array, stride } = stream;
    const scratch = mesh.__sfDriveScratch ??= new Float32Array(array.length);
    let write = 0;
    for (let row = 0; row < n; row++) {
      const i = indices[row];
      for (let j = 0; j < stride; ++j) scratch[write++] = array[i * stride + j];
    }
    try {
      stream.array = scratch;
      stream.clearUpdateRanges();
      // Upload only the packed prefix this draw reads (mesh.count = n rows),
      // not the producer's whole-capacity backing store. The range record is
      // reused per mesh; attributes.update clears the list after uploading.
      if (Array.isArray(stream.updateRanges)) {
        const range = mesh.__sfDrivePackedRange ??= { start: 0, count: 0 };
        range.start = 0;
        range.count = n * stride;
        stream.updateRanges.push(range);
      }
      stream.needsUpdate = true;
      attributes.update(stream, target);
    } finally {
      stream.array = array;
      stream.needsUpdate = true;
    }
    mesh.__sfFullDriveCount = mesh.count;
    mesh.count = n;
    compacted.push(mesh);
    return true;
  }

  function select(items, attributes, target) {
    selected.length = rangeCount = 0;
    for (let i = 0; i < items.length; ++i) {
      const item = items[i], mesh = item.object;
      if (mesh.__sfDriveGroup) {
        const hull = driveOwner(mesh.__sfDriveGroup);
        if (!hull || !hasHull(hull.id, hull.occupantGeneration)) continue;
      } else if (mesh.__sfDriveSlot) {
        if (!hasHull(mesh.__sfDriveSlot.entityId)) continue;
      } else if (mesh.__sfDriveSlots) {
        if (!layer(mesh, mesh.__sfDriveSlots, attributes, target)) continue;
      } else if (mesh.__sfRibbonLanes) {
        ribbons(item, mesh.__sfRibbonLanes);
        continue;
      }
      selected.push(item);
    }
    return selected;
  }

  function measurePlumes(items, refused) {
    let orphan = false, submitted = false;
    for (let i = 0; i < items.length; i++) {
      const { object, group } = items[i];
      if (refused?.has(object)) continue;
      if (object.__sfDriveGroup) {
        submitted = true;
        const hull = driveOwner(object.__sfDriveGroup);
        if (!hasHull(hull?.id, hull?.occupantGeneration)) orphan = true;
      } else if (object.__sfDriveSlot) {
        submitted = true;
        if (!hasHull(object.__sfDriveSlot.entityId)) orphan = true;
      } else if (object.__sfDriveSlots) {
        submitted = true;
        for (let j = 0; j < object.count; ++j) {
          const k = object.__sfFullDriveCount ? object.__sfDriveIndices[j] : j;
          const slot = object.__sfDriveSlots[k];
          if (!hasHull(slot?.hullId, slot?.hullLife)) orphan = true;
        }
      } else if (object.__sfRibbonLanes) {
        submitted = true;
        const stride = object.__sfRibbonStride;
        for (let j = group.start; j < group.start + group.count; j += stride) {
          const hull = object.__sfRibbonLanes[j / stride].api.hull;
          if (!hasHull(hull?.id, hull?.occupantGeneration)) orphan = true;
        }
      }
    }
    if (submitted) counts.plumeFrames++;
    if (orphan) counts.plumeWithoutHull++;
  }

  function finish(items, refused) {
    if (counts) measurePlumes(items, refused);
    for (let i = 0; i < compacted.length; ++i) {
      const mesh = compacted[i];
      mesh.count = mesh.__sfFullDriveCount;
      mesh.__sfFullDriveCount = 0;
    }
    compacted.length = 0;
  }
  return { select, finish };
}
