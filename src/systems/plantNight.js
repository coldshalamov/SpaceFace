// Shared by the yard's first caller and passing traffic.
export const YARD_DAY = Object.freeze({
  dayLengthS: 240,            // the yard's sim clock: one in-world day
  nightFraction: 0.25,        // last quarter of the day is night
});

export function isNightAt(simTime, t = YARD_DAY) {
  const len = Math.max(1, t.dayLengthS);
  const phase = ((simTime % len) + len) % len;
  return phase >= len * (1 - t.nightFraction);
}
