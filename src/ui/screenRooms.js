// Which painted room each back-of-house screen stands in. The screen manager hangs it: a screen's own
// module knows nothing about its room, so a new screen gets one by adding a line here and a painting to
// placeBackdrop's PLACES. The rooms dress desktop windows; phones and short windows never load them.
import { mountPlace, warmPlace } from './placeBackdrop.js';
import { reducedMotion } from './orrery/motion.js';
import { injectBackRoomLayouts } from './orrery/backRoomLayouts.js';
import { injectSideRoomLayouts } from './orrery/sideRoomLayouts.js';

export const SCREEN_ROOMS = Object.freeze({
  settings: 'signal-room',
  help: 'training-rig',
  statistics: 'trophy-wall',
  achievements: 'mint-press',
  codex: 'tape-archive',
  missionLog: 'briefing-room',
  pilotTree: 'clock-heart',
  techTree: 'prototype-lab',
  credits: 'locker-row',
  crucibleRefit: 'refit-bay',
  automation: 'drone-nest',
  base: 'claim-office',
  crucibleDraft: 'scrap-stall',
  footprint: 'wanted-room',
  manifest: 'card-table',
  physicsVenues: 'swing-yard',
  raceBoard: 'race-garage',
  ship: 'own-berth',
  range: 'drill-board',
});

const WIDE = '(min-width:1100px) and (min-height:640px)';
const wide = () => {
  try { return globalThis.matchMedia?.(WIDE).matches === true && globalThis.document?.documentElement?.dataset?.sfMobile !== '1'; } catch { return false; }
};

// Longer than the 200 ms a closing screen takes to fade out.
const LEAVE_MS = 320;

/** `leave` lets the room go once the screen has faded: a closed screen holds no picture.
 *  @returns {{ enter(): void, leave(): void, dispose(): void } | null} */
export function hangRoom(screenId, el) {
  const id = SCREEN_ROOMS[screenId];
  if (!id || !el?.dataset || typeof el.prepend !== 'function') return null;
  injectBackRoomLayouts(el.ownerDocument);
  injectSideRoomLayouts(el.ownerDocument);
  el.dataset.room = id;
  if (wide()) warmPlace(id, el.ownerDocument);
  let place = null, going = 0;
  // Some screens redraw by emptying their root: put the room back behind whatever they drew.
  const keep = typeof MutationObserver === 'function'
    ? new MutationObserver(() => { if (place && place.el.parentNode !== el) el.prepend(place.el); }) : null;
  const drop = () => { clearTimeout(going); keep?.disconnect(); place?.dispose(); place = null; };
  return {
    enter() {
      clearTimeout(going);
      if (place) { place.strike(); return; }
      if (!wide()) return;
      place = mountPlace(el, id);
      keep?.observe(el, { childList: true });
    },
    leave() { clearTimeout(going); if (reducedMotion()) drop(); else going = setTimeout(drop, LEAVE_MS); },
    dispose: drop,
  };
}
