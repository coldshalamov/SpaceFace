// Seats that follow a measured neighbour (the right dock, the Swarm centre column). Fixed message
// seats are in flightMessageSeats.js.

// A measured seat (`--sf-…`) is written on the one element that sits in it. The same value on <html>
// is inherited by every node on the page, so each kill receipt restyled the whole HUD: 370 elements
// and 14 to 19 ms a time. The sitter may mount after the measurement, so the last value is kept.
const measuredSeats = new Map();
const seatOf = (name) => measuredSeats.get(name)
  || measuredSeats.set(name, { el: null, value: '' }).get(name);
function writeSeat(name, { el, value }) {
  if (value) el?.style?.setProperty?.(name, value);
  else el?.style?.removeProperty?.(name);
}

/** `el` is what sits at the measured seat `name`; a rebuilt panel simply takes it again. */
export function takeSeat(name, el) {
  const seat = seatOf(name);
  if (seat.el === el) return;
  seat.el = el;
  if (seat.value) writeSeat(name, seat);
}

/** Publish a measured seat ('' returns the sitter to its authored fallback). Writes on change only. */
export function publishSeat(name, value) {
  const seat = seatOf(name);
  if (seat.value === value) return;
  seat.value = value;
  writeSeat(name, seat);
}
