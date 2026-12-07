// One entry, one flight: the first call runs the body and stores its promise; every later
// call returns that same promise. The body never runs twice — boot() in main.js is wrapped
// in this so a fast click re-driving the boot path cannot duplicate listeners, hand-over
// sinks or title wiring (design call 2026-12-06 23:45).
export function createSingleFlightEntry(body) {
  let flight = null;
  return function singleFlightEntry(...args) {
    if (!flight) flight = Promise.resolve().then(() => body(...args));
    return flight;
  };
}
