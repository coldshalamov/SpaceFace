// A two-finger contact pair is a floating stick. Translation moves its
// centre, twist changes its angle. Neither writes the pointer or fires.
const DEAD_MM = 1.25, FULL_MM = 13, ROLL_RAD = Math.PI / 6;

export function createChaseTrackpad(send, bridge = globalThis.window?.spacefaceTrackpad, onFallback) {
  let mode = 'off', off, origin, rolled, generation = 0;
  let fallback = false, warned = false;
  let turn = 0, pitch = 0, changed = false, scrollAt = -Infinity;
  const set = (x, y, roll = 0) => {
    const radius = Math.hypot(x, y);
    const gain = radius > DEAD_MM ? Math.min(1, (radius - DEAD_MM) / (FULL_MM - DEAD_MM)) / radius : 0;
    x *= gain;
    y *= gain;
    changed ||= turn !== x || pitch !== y;
    turn = x;
    pitch = y;
    if (roll) flush(roll);
  };
  function flush(roll = 0, cancel = false) {
    if (!changed && !roll && !cancel) return;
    send({ type: 'chaseStick', turn, pitch, roll, edge: !!roll || cancel, cancel });
    changed = false;
  }
  function release() {
    // A frozen lane may have rejected the twist that centred both axes.
    // Send the physical lift once, without cancelling an accepted roll.
    if (origin) changed = true;
    origin = null;
    rolled = false;
    set(0, 0);
    flush();
  }
  function contacts(points) {
    if (points === null) {
      release();
      fallback = true;
      if (!warned) onFallback?.();
      warned = true;
      return;
    }
    if (points?.length !== 2) return release();
    let [a, b] = points;
    if (!a || !b || a.id === b.id || ![a.id,b.id,a.x,a.y,b.x,b.y].every(Number.isFinite)) return release();
    if (a.id > b.id) [a, b] = [b, a];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (dx * dx + dy * dy < 25) return release();
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    if (!origin || a.id !== origin.a || b.id !== origin.b) {
      release();
      // The desktop can retry capture on focus without a new subscription.
      fallback = false;
      scrollAt = -Infinity;
      origin = { a: a.id, b: b.id, x, y, dx, dy };
      return;
    }
    const angle = Math.atan2(origin.dx * dy - origin.dy * dx, origin.dx * dx + origin.dy * dy);
    const roll = !rolled && Math.abs(angle) >= ROLL_RAD ? Math.sign(angle) : 0;
    if (roll) rolled = true;
    set(x - origin.x, y - origin.y, roll);
  }
  function stop() {
    if (mode === 'off') return;
    generation++;
    mode = 'off';
    fallback = false;
    try { off?.(); } catch { /* A disconnected desktop must still centre the helm. */ }
    off = null;
    origin = null;
    scrollAt = -Infinity;
    turn = pitch = 0;
    flush(0, true);
  }
  return {
    stop,
    tick(next, now) {
      if (next !== mode) {
        stop();
        mode = next;
        if (mode === 'precision') {
          const token = ++generation;
          if (!bridge?.subscribe) contacts(null);
          else {
            try {
              off = bridge.subscribe(points => { if (token === generation) contacts(points); });
            } catch {
              generation++; // Ignore a listener installed before the bridge failed.
              contacts(null);
            }
          }
        }
      }
      if ((mode === 'scroll' || fallback) && now - scrollAt > 90) set(0, 0);
      flush();
    },
    wheel(e, now) {
      if (origin) return true; // Ignore the OS's copy of a native gesture.
      if ((mode !== 'scroll' && !fallback) || e.ctrlKey || e.metaKey || e.altKey || e.deltaMode !== 0) return false;
      const { deltaX: x, deltaY: y } = e;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      // Shift boosts a swipe already in progress. A fresh Shift-wheel
      // gesture still belongs to the ordinary wheel bindings.
      if (now - scrollAt > 90 && (e.shiftKey || Math.max(Math.abs(x), Math.abs(y)) >= 90)) return false;
      // Scroll events expose motion but no contact IDs or lift. Ignore the
      // momentum tail and let the stick centre when the stream ends.
      if (Math.hypot(x, y) * 0.55 > DEAD_MM) {
        scrollAt = now;
        set(-x * 0.55, -y * 0.55);
      }
      return true;
    },
  };
}
