// Which bodies this pass's pin facts name, against the pass before. One retained row per named id:
// its pin bits and its two damage-pin expiries, now and last pass. Rows leave when no fact names
// them any more, so a steady fight allocates nothing here.

export class ActivityFactLedger {
  constructor() {
    this.rows = new Map();
    this.list = [];
    this.pass = 0;
    this.entries = 0;
    this.priorEntries = 0;
    this._bit = 0;
    this._addBit = (id) => this.add(id, this._bit);
    this._addUntilBy = (until, id) => { const row = this.add(id, this._bit); if (row) { row.by = until; this.entries++; } };
    this._addUntilPlayer = (until, id) => { const row = this.add(id, this._bit); if (row) { row.player = until; this.entries++; } };
  }

  clear() {
    this.rows.clear();
    this.list.length = 0;
    this.entries = this.priorEntries = 0;
  }

  begin() {
    this.pass++;
    this.priorEntries = this.entries;
    this.entries = 0;
  }

  add(id, bit) {
    if (id == null) return null;
    let row = this.rows.get(id);
    if (row === undefined) {
      row = { id, pass: 0, bits: 0, by: undefined, player: undefined, priorBits: 0, priorBy: undefined, priorPlayer: undefined };
      this.rows.set(id, row);
      this.list.push(row);
    }
    if (row.pass !== this.pass) {
      row.pass = this.pass;
      row.priorBits = row.bits;
      row.priorBy = row.by;
      row.priorPlayer = row.player;
      row.bits = 0;
      row.by = row.player = undefined;
      this.entries++;
    }
    row.bits |= bit;
    return row;
  }

  addSet(ids, bit) {
    if (ids.size === 0) return;
    this._bit = bit;
    ids.forEach(this._addBit);
  }

  addDamagedByPlayer(untils, bit) {
    if (untils.size === 0) return;
    this._bit = bit;
    untils.forEach(this._addUntilBy);
  }

  addDamagedPlayer(untils, bit) {
    if (untils.size === 0) return;
    this._bit = bit;
    untils.forEach(this._addUntilPlayer);
  }

  /** Name every id whose facts appeared, vanished or changed since the last pass, and drop the vanished. */
  markChanged(dirty) {
    const list = this.list;
    let write = 0;
    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      if (row.pass !== this.pass) {
        dirty.add(row.id);
        this.rows.delete(row.id);
        continue;
      }
      if (row.bits !== row.priorBits || row.by !== row.priorBy || row.player !== row.priorPlayer) dirty.add(row.id);
      list[write++] = row;
    }
    list.length = write;
  }
}
