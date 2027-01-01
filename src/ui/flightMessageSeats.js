// The one place that decides where words sit on the flight screen.
//
// Every message has a fixed seat. A seat depends on the window, the device in hand, the mode, the
// HUD size and whether a card is open, never on what another message measured. Seats that can
// be up together do not touch, and none crosses the middle of the glass, where the pilot's ship
// and the next hit are (test/flight-message-seats.test.mjs lays the whole table out).
//
//   alert     warnings and standing lamps, and the arrival line     top
//   feed      receipts                                               under the alert seat
//   caption   spoken words, the law's notice, writing on a wall      bottom centre
//   dock      the Dock tag when its station is off the glass         above the caption seat
//   decision  a question with answers, a hail                        right column; phone: top centre
//   speaker   a named person's card                                  left column; phone: top centre
//   kills     who went down (killFeed.js)                            right column; hidden while a card is up
//
// Who speaks when two want to: hudAttention.resolveVoiceSeat ranks decision > doctrine tell > danger >
// speaker > notice > receipt. The loser is hidden and its clock is held. A lamp is never hidden.
// Three speakers share the caption seat; captionRank picks one and the others wait.

/** Sideways-phone geometry, shared with the phone sheet (orrery/mobileFlightLayouts.js). The
    status strip and objective fill the left 244 px, the power keys and MENU the right 244. */
export const PHONE_SIDE = 252;
export const PHONE_COLUMN_MIN = 200;
export const PHONE_TOP = 6;
export const PHONE_CARD_MAX = 160;
/** Clear glass kept above the middle of the screen, where the ship is. */
export const PHONE_SHIP_ROOM = 28;

const px = Math.round;
const seat = (side, x, edge, y, width, height, align = 'center') => ({ side, x: px(x), edge, y: px(y), width: px(width), height: px(height), align });

function landscapePhone(w, h, { swarm, lefty, card }) {
  const here = lefty ? 'right' : 'left';
  const column = Math.max(PHONE_COLUMN_MIN, w - PHONE_SIDE * 2);
  const inner = Math.min(PHONE_SIDE, w - PHONE_SIDE - column);
  // Swarm's purse stands inboard of MORE, so the top row is shorter there.
  const top = swarm ? Math.max(PHONE_COLUMN_MIN, column - 42) : column;
  // Between the objective (or the round) and BOOST, which starts at 48% of the height.
  const above = h / 2 - PHONE_SHIP_ROOM;
  const cardMax = Math.min(PHONE_CARD_MAX, above - PHONE_TOP);
  // MINE stands further in for the left hand.
  const caption = Math.max(200, w - (lefty ? 600 : 580));
  const aside = seat(here, 8, 'top', Math.min(swarm ? 146 : 104, h * .48 - 40), 236, 38, lefty ? 'flex-end' : 'flex-start');
  return {
    alert: card ? aside : seat(here, inner, 'top', PHONE_TOP, top, swarm ? 56 : 74),
    feed: swarm ? aside : seat(here, inner, 'top', 84, column, Math.min(72, above - 84)),
    caption: seat('left', (w - caption) / 2, 'bottom', 52, caption, 100),
    dock: null,
    decision: seat(here, inner, 'top', PHONE_TOP, column, cardMax),
    speaker: seat(here, inner, 'top', PHONE_TOP, column, cardMax),
  };
}

function portraitPhone(w, h, { lefty }) {
  const here = lefty ? 'right' : 'left';
  const width = w - 144;
  return {
    alert: seat(here, 8, 'top', 146, width, 58),
    feed: seat(here, 8, 'top', 208, width, 72),
    caption: seat(here, 8, 'top', 284, width, 72),
    dock: null, decision: null, speaker: null,
  };
}

function desktop(w, h, { swarm, card, size }) {
  // A 21:9 window keeps its words inside a centred 16:9 frame, like the instruments.
  const inset = Math.max(0, (w - h * 16 / 9) / 2);
  const left = inset + 372 * size;
  const right = w - inset - 350 * size;
  const half = Math.min(w / 2 - left, right - w / 2);
  const centred = half >= 120;
  const width = centred ? Math.min(520, half * 2) : Math.max(200, w - inset - 16 - (w > 760 ? left : 16));
  const x = centred ? (w - width) / 2 : w - inset - 16 - width;
  // The buttons at the top right (Field Build, COMMS, HAIL, RADIO) are 652 px long.
  const top = centred && x + width <= w - inset - 660 ? 22 : 76;
  const caption = Math.max(200, Math.min(520, 2 * Math.min(w / 2 - inset - 412 * size, right - w / 2)));
  const seats = {
    alert: seat('left', x, 'top', top, width, 84),
    feed: seat('left', x, 'top', top + 88, width, 96),
    caption: seat('left', (w - caption) / 2, 'bottom', 20, caption, 104),
    dock: seat('left', (w - 280) / 2, 'bottom', 152, 280, 32),
    decision: null, speaker: null,
  };
  if (swarm) {
    // The Pit keeps its round and its event plate top centre; warnings take the right column under
    // the purse, and cross to the left while a decision holds the right.
    const side = card ? 'left' : 'right';
    const align = card ? 'flex-start' : 'flex-end';
    const roomy = w >= 1100 && h >= 580;
    const y = roomy ? 102 * size : 84;
    const column = Math.min(300, w * .3);
    seats.alert = seat(side, inset + 18, 'top', y, column, roomy ? 122 : 76, align);
    seats.feed = seat(side, inset + 18, 'top', y + (roomy ? 126 : 80), column, 100, align);
  }
  return seats;
}

/**
 * Every flight seat for one window. Pure: the same inputs always give the same table.
 * `card` is true while a decision, a hail or (on a phone) a speaker's card is up.
 * `side`/`x` and `edge`/`y` say which screen edges a seat hangs from; `height` is the most it may take.
 */
export function flightMessageSeats({
  width = 1280, height = 720, phone = false, lefty = false, swarm = false, card = false, size = 1,
} = {}) {
  const how = { swarm, lefty, card, size };
  if (phone) return width > height ? landscapePhone(width, height, how) : portraitPhone(width, height, how);
  return desktop(width, height, how);
}

/** A seat as plain screen edges. */
export function seatRect(place, width, height) {
  if (!place) return null;
  const left = place.side === 'left' ? place.x : width - place.x - place.width;
  const top = place.edge === 'top' ? place.y : height - place.y - place.height;
  return { left, top, right: left + place.width, bottom: top + place.height, width: place.width, height: place.height };
}

const SAFE = { left: 'var(--sf-safe-left,0px)', right: 'var(--sf-safe-right,0px)', top: 'var(--sf-safe-top,0px)', bottom: 'var(--sf-safe-bottom,0px)' };

/** Put an element in its seat. `!important`, because no style sheet has a say in this. */
export function takeFlightSeat(el, place, { phone = false } = {}) {
  if (!el?.style?.setProperty || !place) return false;
  const set = (name, value) => el.style.setProperty(name, value, 'important');
  const from = (edge, value) => (phone ? `calc(${value}px + ${SAFE[edge]})` : `${value}px`);
  set('position', 'fixed');
  set(place.side, from(place.side, place.x));
  set(place.side === 'left' ? 'right' : 'left', 'auto');
  set(place.edge, from(place.edge, place.y));
  set(place.edge === 'top' ? 'bottom' : 'top', 'auto');
  // A notch takes from the seats that span the space between the thumbs, not from the side column.
  set('width', phone && place.align === 'center' ? `calc(${place.width}px - ${SAFE.left} - ${SAFE.right})` : `${place.width}px`);
  set('max-width', 'none');
  set('max-height', `${place.height}px`);
  set('box-sizing', 'border-box');
  set('transform', 'none');
  set('justify-content', place.align);
  return true;
}

const SEAT_PROPERTIES = ['position', 'left', 'right', 'top', 'bottom', 'width', 'max-width', 'max-height',
  'box-sizing', 'transform', 'justify-content', 'visibility'];

export function leaveFlightSeat(el) {
  for (const name of SEAT_PROPERTIES) el?.style?.removeProperty?.(name);
}

/** The caption seat holds one speaker: the law's timed notice, then the spoken line, then writing on a wall. */
export function captionRank(el) {
  if (el?.dataset?.flightCritical === 'true') return 3;
  if (el?.classList?.contains('sf-caption')) return 2;
  return 1;
}
