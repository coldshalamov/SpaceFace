// Owner-private entity-keyed scratch storage for one field force pass. Public/saved Maps
// and the mass-state read-model Maps keep their native containers.
const LAST_GENERATION = 0x3fffffff;

export class FieldScratchIndex {
  constructor() {
    this._rows = new WeakMap();
    this._keys = [];
    this._values = [];
    this._generation = 0;
    this._count = 0;
  }

  get size() { return this._count; }

  get(key) {
    const row = this._rows.get(key);
    return row && row.generation === this._generation ? this._values[row.index] : undefined;
  }

  has(key) {
    const row = this._rows.get(key);
    return !!row && row.generation === this._generation;
  }

  set(key, value) {
    let row = this._rows.get(key);
    if (!row) {
      row = { generation: -1, index: 0 };
      this._rows.set(key, row);
    }
    if (row.generation !== this._generation) {
      row.generation = this._generation;
      row.index = this._count++;
      this._keys[row.index] = key;
    }
    this._values[row.index] = value;
    return this;
  }

  clear() {
    // Keep backing-array capacity while releasing every occupied strong reference.
    // Value objects belong to the existing profile/membership pools, so do not mutate them.
    for (let i = 0; i < this._count; i++) {
      this._keys[i] = null;
      this._values[i] = undefined;
    }
    this._count = 0;
    if (this._generation === LAST_GENERATION) {
      this._rows = new WeakMap();
      this._generation = 0;
    } else {
      this._generation++;
    }
  }

  keys() { return new FieldScratchKeys(this); }
}

// Compatible diagnostics keep one iterator per traversal. Hot force loops read dense slots.
// A clear followed by insertion restarts the live cursor; a completed cursor stays done.
class FieldScratchKeys {
  constructor(owner) {
    this._owner = owner;
    this._rows = owner._rows;
    this._generation = owner._generation;
    this._index = 0;
  }

  next() {
    const owner = this._owner;
    if (!owner) return { value: undefined, done: true };
    if (this._generation !== owner._generation || this._rows !== owner._rows) {
      this._generation = owner._generation;
      this._rows = owner._rows;
      this._index = 0;
    }
    if (this._index >= owner._count) {
      this._owner = null;
      this._rows = null;
      return { value: undefined, done: true };
    }
    return { value: owner._keys[this._index++], done: false };
  }

  [Symbol.iterator]() { return this; }
}
