// One coordinate table for spatial views with different publication phases or domains.
// Views own their accepted memberships and bucket order; cells and exact live-pose spans
// belong here. Reading a newer span never changes another view's accepted membership.
// Physics admits the canonical storage/span reader once per checksum call. Only
// its private spans reach this helper; foreign providers retain the original path.
export function spatialMembershipGeometryMix(span, r) {
  if (typeof r !== 'number') return null;
  const radiusWord = (r * 1024) | 0;
  if (span.membershipMix !== null && span.membershipRadiusWord === radiusWord) return span.membershipMix;
  const mix = Math.imul(span.x0, 73856093) ^ Math.imul(span.x1, 19349663)
    ^ Math.imul(span.z0, 83492791) ^ Math.imul(span.z1, -1640531527)
    ^ Math.imul(radiusWord, -1028477387);
  span.membershipRadiusWord = radiusWord;
  span.membershipMix = mix;
  return mix;
}

export class SpatialGridStorage {
  constructor(cell) {
    this.cell = cell;
    this.invCell = (cell > 0 && (cell | 0) === cell && (cell & (cell - 1)) === 0)
      ? 1 / cell : 0;
    this.rows = new Map();
    this._rowPool = [];
    this._cellPool = [];
    this._nextSlot = 0;
    this._freeSlots = [];
    this._spans = new WeakMap();
  }

  createLayer() {
    const slot = this._freeSlots.length ? this._freeSlots.pop() : this._nextSlot++;
    return new SpatialGridLayer(this, slot);
  }

  releaseLayer(layer) {
    if (!layer || layer.storage !== this || layer.released) return;
    layer.clear();
    layer.released = true;
    this._freeSlots.push(layer.slot);
  }

  spanFor(entity) {
    const x = entity.pos.x;
    const z = entity.pos.z;
    const r = entity.radius || 0;
    let span = this._spans.get(entity);
    if (span && Object.is(span.x, x) && Object.is(span.z, z) && span.r === r) return span;
    if (!span) {
      span = { x, z, r, x0: 0, x1: 0, z0: 0, z1: 0,
        membershipMix: null, membershipRadiusWord: 0 };
      this._spans.set(entity, span);
    }
    const inv = this.invCell;
    const cell = this.cell;
    span.x = x; span.z = z; span.r = r;
    if (typeof x !== 'number' || typeof z !== 'number' || typeof r !== 'number') {
      // Retain assignment and coercion order for unusual caller-owned values,
      // including the partially updated span if a conversion throws.
      span.membershipMix = null;
      span.x0 = inv ? Math.floor((x - r) * inv) : Math.floor((x - r) / cell);
      span.x1 = inv ? Math.floor((x + r) * inv) : Math.floor((x + r) / cell);
      span.z0 = inv ? Math.floor((z - r) * inv) : Math.floor((z - r) / cell);
      span.z1 = inv ? Math.floor((z + r) * inv) : Math.floor((z + r) / cell);
      return span;
    }
    const x0 = inv ? Math.floor((x - r) * inv) : Math.floor((x - r) / cell);
    const x1 = inv ? Math.floor((x + r) * inv) : Math.floor((x + r) / cell);
    const z0 = inv ? Math.floor((z - r) * inv) : Math.floor((z - r) / cell);
    const z1 = inv ? Math.floor((z + r) * inv) : Math.floor((z + r) / cell);
    if (span.x0 !== x0 || span.x1 !== x1 || span.z0 !== z0 || span.z1 !== z1) span.membershipMix = null;
    span.x0 = x0; span.x1 = x1; span.z0 = z0; span.z1 = z1;
    return span;
  }

  _row(x) {
    let row = this.rows.get(x);
    if (!row) {
      row = this._rowPool.pop() || { x, cells: new Map(), views: [] };
      row.x = x;
      this.rows.set(x, row);
    }
    return row;
  }

  _releaseRow(row) {
    if (row.cells.size !== 0 || this.rows.get(row.x) !== row) return;
    this.rows.delete(row.x);
    this._rowPool.push(row);
  }

  _cell(row, z) {
    let cell = row.cells.get(z);
    if (!cell) {
      cell = this._cellPool.pop() || { buckets: [], count: 0 };
      row.cells.set(z, cell);
    }
    return cell;
  }

  _releaseCell(row, z, cell) {
    if (cell.count !== 0) return;
    row.cells.delete(z);
    this._cellPool.push(cell);
  }
}

// A Map-shaped projection over one layer of the coordinate table. Query traversal still
// uses the owner's existing active-cell arrays, so creation/insertion order is unchanged.
class SpatialGridLayer {
  constructor(storage, slot) {
    this.storage = storage;
    this.slot = slot;
    this.size = 0;
    this.released = false;
  }

  get(x) {
    const row = this.storage.rows.get(x);
    const view = row && row.views[this.slot];
    return view && view.layer === this && view.size > 0 ? view : undefined;
  }

  createRow(x) {
    const row = this.storage._row(x);
    let view = row.views[this.slot];
    if (!view) {
      view = new SpatialGridRow(this, row);
      row.views[this.slot] = view;
    } else if (view.layer !== this) {
      view.layer = this;
    }
    return view;
  }

  delete(x) {
    const row = this.storage.rows.get(x);
    if (!row) return false;
    const view = row.views[this.slot];
    const present = !!(view && view.layer === this && view.size > 0);
    if (present) this._clearRow(row, view);
    this.storage._releaseRow(row);
    return present;
  }

  clear() {
    if (this.released) return;
    for (const row of this.storage.rows.values()) {
      const view = row.views[this.slot];
      if (view && view.layer === this && view.size > 0) this._clearRow(row, view);
      this.storage._releaseRow(row);
    }
  }

  _clearRow(row, view) {
    const slot = this.slot;
    for (const [z, cell] of row.cells) {
      if (cell.buckets[slot] === undefined) continue;
      // Do not clear the bucket itself: active arrays and cached results can still hold it.
      cell.buckets[slot] = undefined;
      cell.count--;
      this.storage._releaseCell(row, z, cell);
    }
    view.size = 0;
    this.size--;
  }
}

class SpatialGridRow {
  constructor(layer, row) {
    this.layer = layer;
    this.row = row;
    this.size = 0;
  }

  get(z) {
    const cell = this.row.cells.get(z);
    return cell && cell.buckets[this.layer.slot];
  }

  set(z, bucket) {
    const layer = this.layer;
    const cell = layer.storage._cell(this.row, z);
    if (cell.buckets[layer.slot] === undefined) {
      if (this.size === 0) layer.size++;
      this.size++;
      cell.count++;
    }
    cell.buckets[layer.slot] = bucket;
    return this;
  }

  delete(z) {
    const layer = this.layer;
    const cell = this.row.cells.get(z);
    if (!cell || cell.buckets[layer.slot] === undefined) return false;
    cell.buckets[layer.slot] = undefined;
    cell.count--;
    this.size--;
    if (this.size === 0) layer.size--;
    layer.storage._releaseCell(this.row, z, cell);
    return true;
  }
}
