import { WORLD_EVENT_SECTORS, worldEventOccurrence, worldEventsForSector } from '../../data/worldEvents.js';
import { makeWorldEventKit } from '../worldEvents/kit.js';

// The timetable owns the radio, even for rows without a physical scene yet.
export const WORLD_EVENT_STAGERS = Object.freeze({});

export const worldEventsPlant = {
  modes: ['flight'],
  sectors: WORLD_EVENT_SECTORS,
  name: 'worldEvents',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.kit = makeWorldEventKit(this);
    this.stagers = WORLD_EVENT_STAGERS;
    this._sector = null;
    this._live = null;
    this._spoke = new Set();
    this._unsubs = [];
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('sector:exit', () => this._leave());
    on('save:loaded', () => this._leave());
    on('game:new', () => {
      this._leave();
      this._spoke.clear();
    });
    on('physics:impact', p => this._live?.stager?.onImpact?.(this.kit, this._live.occ, p));
    on('mill:ground', p => {
      // A resident watch can respond even outside its own change of shift.
      for (const row of worldEventsForSector(this.state.world?.currentSectorId)) {
        const occ = this._live?.row === row ? this._live.occ : null;
        this.stagers[row.id]?.onEvent?.(this.kit, occ, 'mill:ground', p);
      }
    });
  },

  update(dt, state) {
    if (state?.mode !== 'flight' || state.run?.kind === 'survival') return;
    const sector = state.world?.currentSectorId;
    if (!WORLD_EVENT_SECTORS.includes(sector) || !state.entities?.get(state.playerId)) return;
    const kit = this.kit;
    kit.dt = dt;
    if (this._sector !== sector) {
      this._leave();
      kit.sweepOrphans();
      this._sector = sector;
      kit.sectorId = sector;
    }

    const now = state.simTime;
    for (const row of worldEventsForSector(sector)) {
      const stager = this.stagers[row.id];
      stager?.resident?.(kit, row, dt);
      const occ = worldEventOccurrence(row, now);
      if (!occ) continue;
      if (now >= occ.liveStartT - row.announceS && now < occ.liveEndT && this._first(occ.key + ':a')) {
        kit.say(row.sender, row.announce);
        kit.cue(row.cue, kit.at(row.path ? row.path[0] : row.anchor));
      }
      if (occ.phase === 'live') {
        if (this._live?.key !== occ.key) {
          this._end(false);
          this._start(row, occ, stager);
        }
        const live = this._live.occ;
        live.elapsedS = now - live.liveStartT;
        stager?.update(kit, live, dt);
      } else if (occ.phase === 'after' && this._live?.key === occ.key) {
        this._end(true);
      }
    }
  },

  _first(key) {
    if (this._spoke.has(key)) return false;
    // Keep the current line marked even when rolling over the history.
    if (this._spoke.size >= 64) this._spoke.clear();
    this._spoke.add(key);
    return true;
  },

  _start(row, occ, stager) {
    this.kit.begin(row.id, occ.key, row.sectorId);
    const { key, day, liveStartT, liveEndT, elapsedS } = occ;
    this._live = {
      key, row, stager,
      occ: { row, day, key, liveStartT, liveEndT, elapsedS, mem: {} },
    };
    stager?.start(this.kit, this._live.occ);
  },

  _end(finished) {
    if (!this._live) return;
    const { key, row, stager, occ } = this._live;
    stager?.stop?.(this.kit, occ);
    this.kit.retireAll();
    if (finished && this._first(key + ':z')) this.kit.say(row.sender, row.after);
    this._live = null;
  },

  _leave() {
    this._end(false);
    this.kit?.retireResidents();
    this._sector = null;
  },

  destroy() {
    for (const off of this._unsubs || []) off();
    this._unsubs = [];
    this._leave();
    this.kit = this.state = this.bus = this.helpers = null;
  },
};
