// PL-174 The witness — a civilian saw it, and the Berth Board chalks your hull in the wrong colour.
// Row: design/program/INFERENCE_PLANTS.md §H. Its second half (the witness docks and corrects the
// chalk) is not built: civilian witnesses run their own jobs and routes, and this plant steers nobody.
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; no Math.random() or Date.now();
//   variety via hash32(seed, label, key) from src/core/rng.js.
// - No Three.js or DOM imports.
// - Holds no session state: one incident, one chalk line.

import { finite } from '../plantSupport.js';
import { hash32 } from '../../core/rng.js';
import { queryTypes } from '../../core/entityQuery.js';
import { plantOwnsBody, plantStations } from '../plantEntityViews.js';

export const PLANTS_WITNESS_CHALK_EVENT = 'plants:witnessChalk';

export const WITNESS_TUNING = Object.freeze({
  witnessRangeWu: 300,        // a civilian within this of the incident saw it
  boardRangeWu: 600,          // the nearest station inside this gets the chalk
});

const WRONG_COLOURS = Object.freeze(['grey', 'ochre', 'pale green', 'washed blue', 'rust']);

export const witnessChalkLine = (colour) => `Berth Board: chalked. Your hull, it says, is ${colour}.`;

/** A civilian hull able to witness (alive, near, not the player, not hostile). */
function isWitnessCandidate(entity, state) {
  if (!entity || entity.alive === false || entity.type !== 'ship' || !entity.pos) return false;
  if (entity.id === state.playerId) return false;
  const data = entity.data || {};
  if (data.playerOwned || data.wingman || data.isGate || data.isWormhole) return false;
  if (data.disabled || data.derelict) return false;
  if (data.ai && data.ai.pirate === true) return false;
  return true;
}

export const witnessOps = {
  _initWitness() {
    if (this.bus && typeof this.bus.on === 'function' && this._witnessInstalledListening !== (this._unsubs ||= [])) {
      this._witnessInstalledListening = this._unsubs;
      const on = (event, fn) => {
        const off = this.bus.on(event, fn);
        this._unsubs.push(typeof off === 'function' ? off : () => this.bus.off(event, fn));
      };
      on('law:incidentOpened', (p) => this._onWitnessIncident(p));
    }
  },

  /** law:incidentOpened receipt ({attackerId, victimId, victimAnchor, ...}): a civilian saw it. */
  _onWitnessIncident(payload) {
    if (!payload || !this.state || (this.state.mode && this.state.mode !== 'flight')) return;
    // Only incidents attributed to the player get chalked.
    if (payload.attackerId !== this.state.playerId) return;
    // An incident opens while its victim is alive: victimAnchor is still null then (it marks
    // the wreck later), so the place is the victim's own.
    const at = payload.victimAnchor || this.state.entities?.get?.(payload.victimId)?.pos;
    const pos = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: at.x, z: at.z } : null;
    if (!pos) return;

    // Nearest witnessing civilian; a tie goes to the earlier in Map order. Every ship on the floor
    // is looked at: civilians arrive after the sector's rocks and structures, far down that order.
    // The one you hit is no bystander (and sits at distance zero), so it never counts.
    let witness = null;
    let witnessD = Infinity;
    for (const ent of queryTypes(this.state, 'ship', [], 'map')) {
      if (!plantOwnsBody(this.state, ent)) continue;
      if (ent.id === payload.victimId || !isWitnessCandidate(ent, this.state)) continue;
      const d = Math.hypot(finite(ent.pos.x) - finite(pos.x), finite(ent.pos.z) - finite(pos.z));
      if (d <= WITNESS_TUNING.witnessRangeWu && d < witnessD) {
        witness = ent;
        witnessD = d;
      }
    }
    if (!witness) return;

    // Nearest station to chalk the Berth Board.
    let boardStation = null;
    let boardD = Infinity;
    for (const station of plantStations(this.state)) {
      if (!station || station.alive === false || !station.pos || !plantOwnsBody(this.state, station)) continue;
      if (station.type !== 'station') continue;
      const sd = station.data || {};
      if (sd.isGate || sd.isWormhole) continue;
      const d = Math.hypot(finite(station.pos.x) - finite(pos.x), finite(station.pos.z) - finite(pos.z));
      if (d <= WITNESS_TUNING.boardRangeWu && d < boardD) {
        boardStation = station;
        boardD = d;
      }
    }
    if (!boardStation) return;

    const stationId = (boardStation.data && boardStation.data.stationId) || boardStation.id;
    const colour = WRONG_COLOURS[hash32(String(witness.id), 'witnessColour', 'c') % WRONG_COLOURS.length];
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(PLANTS_WITNESS_CHALK_EVENT, {
        stationId,
        witnessId: witness.id,
        colour,
        t: finite(this.state.simTime, 0),
      });
      this.bus.emit('comms:popup', {
        id: 'plants:pl174:chalk',
        sender: 'BERTH BOARD',
        category: 'traffic',
        text: witnessChalkLine(colour),
        ttl: 5,
      });
    }
  },
};
