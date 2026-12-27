// PL-189 Rung — "Put an enemy through the gong and the crowd is louder than Kiln. Aim for it."
//
// A collision-family kill (a thrown body) that lands in the gong — the Foundry's hanging plate,
// the body pl67TheGong hangs and marks `data.isTheGong` — rings it: the gong's lamps flash, the
// crowd roars over Kiln for a beat, once per round.
//
// Invariants:
// - Deterministic: state.simTime only; no Math.random/Date.now.
// - Observes via bus events + polling; zero edits to swarm files; never writes state.run.
// - The gong body itself is PL-67's; this plant only reads its mark and answers the hit. With no
//   gong on the floor the row is silent: no narration, no crowd audio, no receipts.
// - Once per round; the roar is audio + event, no Kiln line spent.

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { isSwarmRuleset } from '../survivalSwarm.js';
import { killCauseFromPayload, KillCause } from '../../combat/killCausality.js';
import { plantMapOrder, plantOwnsBody } from '../plantEntityViews.js';

export const PLANTS_RUNG_EVENT = 'plants:rung';

export const RUNG_TUNING = Object.freeze({
  plId: 'pl189',
  gongFlag: 'isTheGong',       // data key pl67TheGong stamps on its hanging plate
  gongRadiusWu: 180,           // "through the gong": kill lands inside the plate's ring
  thrownCauses: Object.freeze([KillCause.SHIP_COLLISION, KillCause.TERRAIN_COLLISION]),
  roarS: 3,
});

/** Pure: a collision-family kill (the thrown body) landing within radius of a gong position. */
export function isRungKill(payload, gongPos, radiusWu = RUNG_TUNING.gongRadiusWu, tuning = RUNG_TUNING) {
  if (!payload || !payload.pos || !gongPos) return false;
  if (!tuning.thrownCauses.includes(killCauseFromPayload(payload))) return false;
  const dx = payload.pos.x - gongPos.x;
  const dz = payload.pos.z - gongPos.z;
  return dx * dx + dz * dz <= radiusWu * radiusWu;
}

export const rungPlant = {
  modes: ['swarm'],
  name: 'plants189',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._unsubs = [];
    this._rungWave = 0;
    this._roarUntil = 0;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = encounter.listen(this);
    on('entity:killed', (p) => this._onKilled(p));
    on('run:waveStarted', () => { this._roarUntil = 0; });
    on('run:ended', () => this._reset());
  },

  update: encounter.eventOnly,

  destroy() {
    encounter.unsubscribe(this);
    this._rungWave = 0;
    this._roarUntil = 0;
  },

  // ---- internals ----

  _liveRun() {
    const run = this.state && this.state.run;
    if (!run || run.kind !== 'survival' || !isSwarmRuleset(run.ruleset)) return null;
    if (run.phase !== 'active') return null;
    return run;
  },

  _now: encounter.numericTime,

  _reset() {
    this._rungWave = 0;
    this._roarUntil = 0;
    this._gongTick = null;
  },

  // Every kill asks, and a Bomb kills dozens in one step: look through the arena once a step.
  _findGong() {
    const s = this.state;
    if (!s) return null;
    if (this._gongTick === s.tick && s.tick != null) return this._gong;
    this._gongTick = s.tick;
    this._gong = null;
    const ents = plantMapOrder(s);
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      if (e?.data?.[RUNG_TUNING.gongFlag] !== true || !e.pos || !plantOwnsBody(s, e)) continue;
      this._gong = e;
      break;
    }
    return this._gong;
  },

  _onKilled(payload) {
    const run = this._liveRun();
    if (!run || !payload) return;
    if (this._rungWave === run.wave) return; // once per round
    const gong = this._findGong();
    if (!gong) return;
    if (!isRungKill(payload, gong.pos, RUNG_TUNING.gongRadiusWu, RUNG_TUNING)) return;
    const now = this._now();
    this._rungWave = run.wave;
    this._roarUntil = now + RUNG_TUNING.roarS;
    gong.data = gong.data || {};
    gong.data.lampsFlashing = true;
    gong.data.lampFlashUntil = now + 1.2;
    this.bus.emit('audio:cue', {
      id: 'confirm', position: { x: gong.pos.x, z: gong.pos.z }, gain: 1.2, rate: 0.8,
    });
    this.bus.emit(PLANTS_RUNG_EVENT, {
      kind: 'crowd_roar',
      gongId: gong.id,
      victimId: payload.id,
      roarS: RUNG_TUNING.roarS,
      t: now, wave: run.wave,
    });
  },
};
