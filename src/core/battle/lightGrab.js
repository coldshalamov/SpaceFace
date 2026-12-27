// Where the Rope, telekinesis and the kill owner find the light rows they can take hold of. The battle system
// binds its own answerer per run state; this file imports nothing, so anyone may ask without a cycle.
const BOUND = new WeakMap();

export function bindLightGrab(state, bodies) { if (state) BOUND.set(state, bodies); }

/** null until the battle system has started on this state (menus, the page side of the worker, unit fixtures). */
export function lightGrabOf(state) { return (state && BOUND.get(state)) || null; }
