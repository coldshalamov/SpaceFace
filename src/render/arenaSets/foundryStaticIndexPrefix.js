import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Frustum, Matrix4 } from 'three';

/**
 * Own one newly merged material geometry before its first upload. Its index data contains
 * consecutive triangle blocks in hall sector order. A missing sector has a zero count.
 * The existing index attribute and its capacity stay fixed. Visible sectors can reuse a
 * resident span, or the owner compacts them into the index prefix for a single draw.
 */
export function createFoundryStaticIndexPrefix(geometry, sectorIndexCounts, packedIndex = null) {
  const index = geometry.getIndex();
  const active = index?.array;
  if (index?.itemSize !== 1 || !(active instanceof Uint16Array || active instanceof Uint32Array)) {
    throw new TypeError('Foundry sector indices require a Uint16 or Uint32 index attribute');
  }
  const sectorCount = sectorIndexCounts.length;
  if (!sectorCount || sectorCount > 31) throw new RangeError('Foundry sectors must fit a positive bit mask');

  const canonical = packedIndex ?? active.slice();
  if (canonical.constructor !== active.constructor || canonical.length !== active.length
      || canonical.buffer === active.buffer) throw new RangeError('Foundry requires a separate complete index');
  const blocks = new Array(sectorCount);
  let populatedMask = 0;
  let end = 0;
  for (let sector = 0; sector < sectorCount; sector++) {
    const count = sectorIndexCounts[sector];
    if (!Number.isSafeInteger(count) || count < 0 || count % 3 !== 0 || end + count > canonical.length) {
      throw new RangeError('Foundry sector counts must partition complete triangles');
    }
    blocks[sector] = canonical.subarray(end, end + count);
    end += count;
    if (count > 0) populatedMask |= 1 << sector;
  }
  if (end !== canonical.length) throw new RangeError('Foundry sector counts must cover the entire index');

  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  geometry.setDrawRange(0, end);
  index.setUsage(DynamicDrawUsage);

  let visibleMask = populatedMask;
  let residentMask = populatedMask;
  const updateRange = { start: 0, count: 0 };
  function setVisibleRange(start, count) {
    const range = geometry.drawRange;
    if (range.start === start && range.count === count) return false;
    geometry.setDrawRange(start, count);
    return true;
  }
  return {
    applyMask(mask) {
      const nextMask = mask & populatedMask;
      if (nextMask === visibleMask) return false;
      visibleMask = nextMask;
      if (nextMask === 0) return setVisibleRange(0, 0);

      const firstSector = nextMask & -nextMask;
      const precedingSectors = firstSector - 1;
      const throughLastSector = (1 << (32 - Math.clz32(nextMask))) - 1;
      const span = throughLastSector & ~precedingSectors;
      if ((residentMask & span) === nextMask) {
        // A contiguous span of resident blocks needs only a change to the draw range.
        let start = 0;
        let count = 0;
        for (let sector = 0; sector < sectorCount; sector++) {
          const bit = 1 << sector;
          if (!(residentMask & bit)) continue;
          if (precedingSectors & bit) start += blocks[sector].length;
          else if (nextMask & bit) count += blocks[sector].length;
        }
        return setVisibleRange(start, count);
      }

      let oldOffset = 0;
      let nextOffset = 0;
      let dirtyStart = active.length;
      let dirtyEnd = 0;
      for (let sector = 0; sector < sectorCount; sector++) {
        const bit = 1 << sector;
        const block = blocks[sector];
        const wasResident = (residentMask & bit) !== 0;
        if (nextMask & bit) {
          if (!wasResident || nextOffset !== oldOffset) {
            // A shrink can leave this block at exactly the right position in the unused tail.
            let first = 0;
            while (first < block.length && active[nextOffset + first] === block[first]) first++;
            if (first < block.length) {
              let last = block.length - 1;
              while (last > first && active[nextOffset + last] === block[last]) last--;
              active.set(block, nextOffset);
              dirtyStart = Math.min(dirtyStart, nextOffset + first);
              dirtyEnd = Math.max(dirtyEnd, nextOffset + last + 1);
            }
          }
          nextOffset += block.length;
        }
        if (wasResident) oldOffset += block.length;
      }

      residentMask = nextMask;
      const rangeChanged = setVisibleRange(0, nextOffset);
      if (dirtyEnd === 0) return rangeChanged;

      // Several cameras can publish before Three uploads. Keep the pending dirty span until
      // its updateRanges array is cleared by the renderer. The range record is reused.
      if (index.updateRanges.length !== 0) {
        dirtyStart = Math.min(dirtyStart, updateRange.start);
        dirtyEnd = Math.max(dirtyEnd, updateRange.start + updateRange.count);
      }
      updateRange.start = dirtyStart;
      updateRange.count = dirtyEnd - dirtyStart;
      index.updateRanges[0] = updateRange;
      index.needsUpdate = true;
      return true;
    },
  };
}

/** The reusable room owns only bounds and counts. No scene object or source package stays pinned. */
export function foundryStaticSectorRanges(sectors) {
  return sectors.map(({ bounds, chunks }) => ({
    bounds,
    count: chunks.reduce((sum, { geometry }) =>
      sum + (geometry.index?.count ?? geometry.getAttribute('position').count), 0),
  }));
}

/** Borrow immutable vertex data. Each room owns its GPU handles, index publication and draw range. */
export function bindFoundryStaticGeometry(product) {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(product.attributes)) {
    geometry.setAttribute(name, new BufferAttribute(attribute.array, attribute.itemSize, attribute.normalized));
  }
  geometry.setIndex(new BufferAttribute(product.index.array.slice(), 1));
  geometry.boundingBox = product.boundingBox.clone();
  geometry.boundingSphere = product.boundingSphere.clone();
  return geometry;
}

/** Select the whole hall-local envelopes before a camera's scene traversal uploads the index. */
export function createFoundryStaticSectorVisibility(mesh, ranges, packedIndex) {
  const boxes = ranges.map(range => range.bounds);
  const counts = ranges.map(range => range.count);
  if (counts.filter(count => count > 0).length < 2 || counts.some(count => count % 3 !== 0)) return null;

  const prefix = createFoundryStaticIndexPrefix(mesh.geometry, counts, packedIndex);
  const frustum = new Frustum();
  const clipFromHall = new Matrix4();
  return camera => {
    if (!camera) return prefix.applyMask(-1);
    camera.updateWorldMatrix(true, false);
    clipFromHall.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(clipFromHall, camera.coordinateSystem, camera.reversedDepth);
    let mask = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (counts[i] > 0 && frustum.intersectsBox(boxes[i])) mask |= 1 << i;
    }
    return prefix.applyMask(mask);
  };
}
