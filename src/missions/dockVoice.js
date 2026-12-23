// Each time a pilot docks, one person speaks. This decides who, once, before a turn-in or a sale changes the
// facts: every listener of dock:docked that has something to say asks here first, and whoever runs first fixes
// the answer for that dock.
import { openingTicketSettled } from '../data/starterJobs.js';
import { claimOfferUnspoken } from './worksContractRuntime.js';

const KEPT = new WeakMap();

/** The voice of the dock that opens now: 'ticket', 'haul', 'claim' or 'pointer', which is anybody else. */
export function openDockVoice(state, stationId, registry) {
  const kept = KEPT.get(state);
  if (kept && kept.tick === state.tick && kept.stationId === stationId) return kept.voice;
  const voice = registry?.get?.('haul')?.willSell?.() === true ? 'haul'
    : state.story && !openingTicketSettled(state) ? 'ticket'
      : claimOfferUnspoken(state, stationId) ? 'claim' : 'pointer';
  KEPT.set(state, { tick: state.tick, stationId, voice });
  return voice;
}

/** The voice of the dock the pilot is in, for whatever is paid or traded later in the same visit. It never decides. */
export function dockVoiceNow(state) {
  return KEPT.get(state)?.voice || 'pointer';
}
