// The mine's one alert line. Every live message is held here; the line shows the most pressing.
// Standing conditions stay until cleared. Replies to something that just happened run out on
// their own, so a finished message never hides a current one.
const ALERTS = {
  equipment: { rank: 7 },
  'return-tunnel': { rank: 6 }, // a second press is pending: lives exactly as long as it is armed
  charge: { rank: 5 },
  gas: { rank: 4 },
  job: { rank: 3, lifeS: 5 },
  'factory-route': { rank: 3, lifeS: 6 },
  'factory-bay': { rank: 3, lifeS: 6 },
  'starter-bay': { rank: 3, lifeS: 6 },
  cargo: { rank: 2 },
  unanchored: { rank: 1 },
  depleted: { rank: 0 },
};

/** `draw(alert)` runs only when the line changes; alert is { kind, text, severity } or null. */
export function createAlertBoard(draw) {
  const live = new Map();
  let drawn = null;
  const refresh = () => {
    let top = null;
    // Later entries win a tie, so the newest of two replies is the one shown.
    for (const alert of live.values()) if (!top || ALERTS[alert.kind].rank >= ALERTS[top.kind].rank) top = alert;
    if (top?.kind === drawn?.kind && top?.text === drawn?.text && top?.severity === drawn?.severity) return;
    drawn = top && { kind: top.kind, text: top.text, severity: top.severity };
    draw(drawn);
  };
  return {
    show(kind, text, severity = 'warn') {
      live.delete(kind);
      live.set(kind, { kind, text, severity, leftS: ALERTS[kind].lifeS ?? Infinity });
      refresh();
    },
    clear(kind) { if (live.delete(kind)) refresh(); },
    tick(dt) {
      for (const alert of live.values()) if ((alert.leftS -= dt) <= 0) live.delete(alert.kind);
      refresh();
    },
    reset() { live.clear(); refresh(); },
  };
}
