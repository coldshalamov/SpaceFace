// PL-20 J.C. — Juno Castellane got everywhere first, and the scorch marks to prove it are still
// on the rocks. Finish one job alongside her and the marks stop being a rebuke: they read
// J.C. + you. Get to the third site before she does and the tag is yours to leave.
// Invariants: plaques are real physical props; the upgrade fires once off a real completion
// receipt or the world stamp; nothing here writes a wallet or a hull.
import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL20_SEEN_EVENT = 'plants:pl20:markSeen';
export const PL20_UPDATED_EVENT = 'plants:pl20:markUpdated';
export const PL20_FIRST_EVENT = 'plants:pl20:gotThereFirst';
// fh2-u-juno-rival — missions emits this when Juno Castellane is credited with
// an expired-unclaimed board job in one of her three towns. PL-20 owns Juno's
// voice surfaces, so the town hail is spoken here. This is NOT a shared job:
// the player did not fly it with her, so it must never set junoJobTogether
// (that is juno:jobCompleted's/_onCompletion's alone).
export const PL20_JUNO_TOOK_EVENT = 'plants:pl20:junoTookJob';
export const PL20_RIVAL_IN_EVENT = 'juno:tookExpiredJob';

export const PL20_RIVAL_HAILS = Object.freeze({
  station_ceres: 'Ceres Refinery desk: Juno Castellane took the \u201C{title}\u201D you left to expire.',
  station_drift: 'Drift Market clerk: Juno Castellane cleared the \u201C{title}\u201D you skipped.',
  station_reach: 'Reach Station: Juno Castellane filed the \u201C{title}\u201D you left posted.',
});
export const PL20_RIVAL_HAIL_FALLBACK = 'Juno Castellane took the \u201C{title}\u201D you left to expire.';

export function pl20RivalHailFor(payload, previous = null) {
  const template = PL20_RIVAL_HAILS[payload && payload.stationId] || PL20_RIVAL_HAIL_FALLBACK;
  const title = payload && payload.title ? String(payload.title) : 'posted job';
  let hail = template.replace('{title}', title);
  // The town's NEXT hail after a first credit reads the record: it names the
  // job she took before this one, so the second hail is earned history, not
  // a repeated line (which the bark director would refuse anyway).
  if (previous && typeof previous.offerId === 'string' && previous.offerId
    && previous.offerId !== (payload && payload.offerId) && previous.title) {
    const where = previous.town ? ` at ${previous.town}` : '';
    hail += ` She had already taken \u201C${String(previous.title)}\u201D${where} before that.`;
  }
  return hail;
}

export const PL20_MARKS = Object.freeze({
  sector_ceres_belt: Object.freeze(sectorLocalToGlobalForSector({ x: 2900, z: -2400 }, 'sector_ceres_belt')),
  sector_pallas_drift: Object.freeze(sectorLocalToGlobalForSector({ x: -1240, z: 880 }, 'sector_pallas_drift')),
  sector_io_reach: Object.freeze(sectorLocalToGlobalForSector({ x: 960, z: 1340 }, 'sector_io_reach')),
});

export const PL20_TUNING = Object.freeze({
  plId: 'pl20',
  inspectRangeWu: 180,
});

function payloadMentionsJuno(p) {
  if (!p || typeof p !== 'object') return false;
  const hay = [p.partnerId, p.partnerName, p.crewId, p.withId, p.withName, p.escortId, p.npcId, p.name]
    .filter((v) => v != null).map((v) => String(v).toLowerCase()).join(' ');
  return hay.includes('juno');
}

export const pl20JC = {
  modes: ['flight'],
  name: 'plants20',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.registry = ctx.registry;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._markIds = new Map();
    this._seenThisSector = new Set();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('mission:completed', (p) => this._onCompletion(p));
    on('contract:completed', (p) => this._onCompletion(p));
    on('juno:jobCompleted', (p) => this._onCompletion(p || {}));
    on(PL20_RIVAL_IN_EVENT, (p) => this._onJunoTookExpiredJob(p || {}));
  },

  _onJunoTookExpiredJob(p) {
    if (!p || typeof p.offerId !== 'string' || !p.offerId) return;
    const s = this.state;
    if (!s) return;
    const world = this._world(s);
    // Read the previous hail record BEFORE overwriting it: the next hail
    // names the job she took before this one.
    const previous = world.junoRivalLastHail && typeof world.junoRivalLastHail === 'object'
      ? world.junoRivalLastHail : null;
    const hail = pl20RivalHailFor(p, previous);
    world.junoRivalLastHail = {
      stationId: p.stationId || null,
      town: p.town || null,
      offerId: p.offerId,
      title: p.title || null,
      atSimTime: Number.isFinite(s.simTime) ? s.simTime : (Number.isFinite(p.atSimTime) ? p.atSimTime : null),
    };
    if (!this.bus) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this.bus.emit(PL20_JUNO_TOOK_EVENT, {
      stationId: p.stationId || null, offerId: p.offerId, title: p.title || null, text: hail, t: now,
    });
    this.bus.emit('toast', { text: hail, kind: 'info', ttl: 4.2 });
    // Her bark line, spoken through the bark director's admission gate
    // (traffic-radio pattern: _admitBark with this run's state — mode tag,
    // ten-minute line memory, per-town speaker gap, telegraph lull). The
    // toast above always lands; a refused bark simply stays text.
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      const request = {
        channel: 'bark',
        id: `plants:pl20:junoRival:${p.offerId}`,
        text: hail,
        kind: 'barkDirector',
        situation: 'station-pa',
        mode: 'adventure',
        ttl: 4.2,
        speakerKey: `juno-rival:${p.stationId || 'town'}`,
        event: `juno-rival:${p.offerId}`,
      };
      const director = this.registry?.get?.('barkDirector');
      const admit = (req) => director?._admitBark ? director._admitBark(req, voice) : voice.say(req);
      try { admit(request); } catch { /* flavour voice never breaks the hail */ }
    }
  },

  _world(state) {
    return (state.world = state.world && typeof state.world === 'object' ? state.world : {});
  },

  _withJuno(state) {
    return this._world(state).junoJobTogether === true;
  },

  _onCompletion(p) {
    const s = this.state;
    if (!s) return;
    if (!payloadMentionsJuno(p) && !(p && p.juno === true)) return;
    const world = this._world(s);
    if (world.junoJobTogether === true) return;
    world.junoJobTogether = true;
    this._relabelMarks();
  },

  _relabelMarks() {
    const s = this.state;
    if (!s || !this.bus) return;
    this._junoRelabeled = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    for (const id of this._markIds.values()) {
      const mark = s.entities && s.entities.get(id);
      if (mark?.data?.pl20JCMark === true) mark.data.scanLabel = 'J.C. + you';
    }
    this.bus.emit(PL20_UPDATED_EVENT, { t: now });
    this.bus.emit('toast', { text: 'The scorch mark reads: J.C. + you.', kind: 'info', ttl: 3.6 });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const pos = PL20_MARKS[sectorId];
    if (!pos) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const world = this._world(state);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    // World-stamp path: another writer may record the shared job directly.
    if (world.junoJobTogether === true && !this._junoRelabeled) {
      this._junoRelabeled = true;
      this._relabelMarks();
    } else if (world.junoJobTogether !== true) {
      this._junoRelabeled = false;
    }

    let mark = this._markIds.get(sectorId) != null ? state.entities.get(this._markIds.get(sectorId)) : null;
    // The mark goes when its sector does, and its id is then handed to something else.
    if (mark && (mark.data?.pl20JCMark !== true || mark.homeSectorId !== sectorId)) mark = null;
    if ((!mark || mark.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      mark = this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 6, collides: false, physicsBody: false, homeSectorId: sectorId,
        pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 },
        data: {
          pl20JCMark: true, nonHostile: true,
          scanLabel: this._withJuno(state) ? 'J.C. + you' : 'J.C.',
        },
      });
      if (mark && mark.id != null) this._markIds.set(sectorId, mark.id);
    }
    if (!mark || !mark.pos) return;
    if (this._seenThisSector.has(sectorId)) return;
    if (Math.hypot(player.pos.x - mark.pos.x, player.pos.z - mark.pos.z) > PL20_TUNING.inspectRangeWu) return;
    this._seenThisSector.add(sectorId);
    if (this.bus) {
      this.bus.emit(PL20_SEEN_EVENT, { sectorId, t: now });
      this.bus.emit('toast', { text: 'Scorch mark on the rock: J.C.', kind: 'info', ttl: 3.2 });
    }

    // The third site, before Juno: the tag is yours. (io_reach is the authored third landmark.)
    if (sectorId === 'sector_io_reach' && world.junoReachedThird !== true && world.pl20GotThereFirst !== true) {
      world.pl20GotThereFirst = true;
      this.bus.emit(PL20_FIRST_EVENT, { sectorId, t: now });
      this.bus.emit('toast', { text: 'Fresh rock. No scorch. You sign it first.', kind: 'good', ttl: 3.6 });
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.registry = null;
    this.bus = null;
    if (this._markIds) this._markIds.clear();
    if (this._seenThisSector) this._seenThisSector.clear();
  },
};
