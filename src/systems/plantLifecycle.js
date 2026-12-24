// A plant can be initialized again on Continue. Release the old world's
// listeners and bodies before installing the new context.
export function beginEncounter(plant, ctx, { nullableBus = false } = {}) {
  plant.destroy();
  plant.state = ctx.state;
  plant.bus = nullableBus ? ctx.bus || null : ctx.bus;
  plant.helpers = ctx.helpers || {};
  plant._unsubs = [];
}

export function beginOwned(plant, ctx) {
  beginEncounter(plant, ctx);
  plant._owned = new Map();
  plant._memory = new Map();
  plant._accum = 0;
}

// Keep event names, order, and cleanup decisions at the encounter. Some
// plants also support a standalone context without an event bus.
export function listen(plant) {
  return (event, fn) => {
    const off = plant.bus.on(event, fn);
    if (typeof off === 'function') plant._unsubs.push(off);
  };
}

export function listenIfPresent(plant) {
  return (event, fn) => {
    const off = plant.bus?.on?.(event, fn);
    if (typeof off === 'function') plant._unsubs.push(off);
  };
}

export function unsubscribe(plant) {
  for (const off of plant._unsubs || []) if (typeof off === 'function') off();
  plant._unsubs = [];
}

export function unsubscribeSafely(plant) {
  for (const off of plant._unsubs || []) {
    try { off(); } catch { /* One failed cleanup must not prevent the others. */ }
  }
  plant._unsubs = [];
}
