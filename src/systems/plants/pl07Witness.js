// PL-07 Witness — Late Benny's bus is on the lane when you do the thing. You have eighteen
// seconds of bus leg to make sure the story never reaches the dock: hold the bus on the Line,
// or disable its drive. Otherwise Benny calls it in on open radio and the fine is waiting at
// the next berth.
// Invariants: deterministic on state.simTime; the bus is a real hull already in the world
// (this plant never spawns one); the fine settles only through economy:chargeCredits on the
// player's next dock — never a direct wallet write.

export const PL07_WITNESSED_EVENT = 'plants:pl07:witnessed';
export const PL07_STOPPED_EVENT = 'plants:pl07:stopped';
export const PL07_REPORTED_EVENT = 'plants:pl07:reported';

export const PL07_TUNING = Object.freeze({
  plId: 'pl07',
  busRangeWu: 900,
  reportWindowS: 18,
  fineCr: 140,
});

function isBennysBus(e) {
  if (!e || e.alive === false || !e.data) return false;
  const d = e.data;
  if (d.benny === true || d.lateBenny === true || d.transitBus === true) return true;
  const wid = String(d.worldRecordId || d.scanLabel || d.name || '').toLowerCase();
  return wid.includes('benny') || wid.includes('transit_bus') || wid.includes('transit bus');
}

function busHeldOrDisabled(state, bus, now) {
  const d = bus.data || {};
  if (d.driveDisabled === true || d.disabled === true) return true;
  if ((d.thrownByPlayerUntil || 0) >= now) return true;
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (attachments && typeof attachments === 'object') {
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (!att) continue;
      const playerHolds = (String(att.ownerId) === String(state.playerId) && String(att.targetId) === String(bus.id))
        || (String(att.targetId) === String(state.playerId) && String(att.ownerId) === String(bus.id));
      if (playerHolds) return true;
    }
  }
  return false;
}

export const pl07Witness = {
  modes: ['flight'],
  name: 'plants7',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._pending = null; // { busId, reportAtS }
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('crime:recorded', (p) => this._onCrime(p));
    on('law:offense', (p) => this._onCrime(p));
    on('law:crimeWitnessed', (p) => this._onCrime(p));
    on('heat:changed', (p) => this._onHeat(p));
    on('dock:docked', () => this._settleFine());
    on('sector:exit', () => { this._pending = null; });
  },

  _findBus(state) {
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return null;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    let best = null;
    let bestD = Infinity;
    for (const e of list) {
      if (!isBennysBus(e) || !e.pos) continue;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (d <= PL07_TUNING.busRangeWu && d < bestD) { best = e; bestD = d; }
    }
    return best;
  },

  _onCrime(p) {
    const s = this.state;
    if (!s || s.mode !== 'flight') return;
    if (s.run && s.run.kind === 'survival') return;
    if (this._pending) return; // one open report at a time
    this._witnessNow();
  },

  _onHeat(p) {
    const s = this.state;
    if (!s || s.mode !== 'flight') return;
    if (s.run && s.run.kind === 'survival') return;
    if (!p || !(Number(p.delta) > 0 || Number(p.to) > Number(p.from || 0))) return;
    if (s.ui && (s.ui.docked === true || s.ui.dockedStationId != null)) return;
    if (this._pending) return;
    this._witnessNow();
  },

  _witnessNow() {
    const s = this.state;
    const bus = this._findBus(s);
    if (!bus) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this._pending = { busId: bus.id, reportAtS: now + PL07_TUNING.reportWindowS };
    this.bus.emit(PL07_WITNESSED_EVENT, { busId: bus.id, windowS: PL07_TUNING.reportWindowS, t: now });
    this.bus.emit('toast', {
      text: "Benny's bus saw that. It is still on the lane.", kind: 'warn', ttl: 3.4,
    });
  },

  update(dt, state) {
    if (!state || !this._pending) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const bus = state.entities && state.entities.get(this._pending.busId);
    if (!bus || bus.alive === false) {
      // No bus, no story — the window closes itself.
      this._pending = null;
      this.bus.emit(PL07_STOPPED_EVENT, { reason: 'bus_gone', t: now });
      return;
    }
    if (busHeldOrDisabled(state, bus, now)) {
      const busId = this._pending.busId;
      this._pending = null;
      this.bus.emit(PL07_STOPPED_EVENT, { busId, reason: 'held', t: now });
      return;
    }
    if (now >= this._pending.reportAtS) {
      const busId = this._pending.busId;
      this._pending = null;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      const pending = Number(world.pl07PendingFine) || 0;
      world.pl07PendingFine = Math.min(2000, pending + PL07_TUNING.fineCr);
      this.bus.emit(PL07_REPORTED_EVENT, { busId, fineCr: PL07_TUNING.fineCr, t: now });
      this.bus.emit('comms:popup', {
        id: `plants:pl07:report:${Math.floor(now)}`, sender: 'LATE BENNY', category: 'traffic',
        text: 'Saw that from the lane — dock knows.', ttl: 5, persist: false,
      });
    }
  },

  _settleFine() {
    const s = this.state;
    if (!s || !this.bus) return;
    const world = s.world;
    const fine = world && Number(world.pl07PendingFine) || 0;
    if (!(fine > 0)) return;
    world.pl07PendingFine = 0;
    this.bus.emit('economy:chargeCredits', {
      amount: fine, reason: 'witness_fine', label: 'WITNESS REPORT',
    });
    this.bus.emit('toast', {
      text: `The dock had a witness report waiting. Fine: ${fine} credits.`, kind: 'bad', ttl: 4.0,
    });
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._pending = null;
  },
};
