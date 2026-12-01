// STRAGGLERS-1 page hook: per-round time with no hostile inside 900 WU.
//
// Evaluated once by scripts/probe-owner-baseline.mjs --page-hook=... after the recorder is
// installed. It samples the live Swarm state at 4 Hz and rides the recorder's own drain/final
// payloads, so the numbers land in raw.ndjson (stragglers: [...]) and report.json
// (final.stragglers: [...]). Measurement only: no gameplay state is read back into the sim.
(() => {
  const samples = [];
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const stateOf = () => {
    try { return window.SF && window.SF.state ? window.SF.state : null; } catch (_) { return null; }
  };
  const sample = () => {
    try {
      const state = stateOf();
      const run = state && state.run;
      if (!state || !run || run.kind !== 'survival') return;
      const me = state.playerId != null && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(state.playerId) : null;
      if (!me || !me.pos) return;
      let nearest = null;
      let hostiles = 0;
      let hunting = 0;
      for (const entity of state.entities.values()) {
        if (!entity || entity.id === state.playerId || entity.alive === false || !entity.pos) continue;
        if (entity.type !== 'ship' && entity.type !== 'drone') continue;
        const data = entity.data || {};
        // The player's own deployed craft and any same-team escort are not the hunted tail.
        const sameTeam = me.team != null && entity.team != null && entity.team === me.team;
        const playerOwned = data.ownerId === state.playerId || data.ownerId === me.id
          || data.playerOwned === true || data.friendly === true;
        if (sameTeam || playerOwned) continue;
        hostiles += 1;
        if (data.ai && data.ai.swarmHunt === true) hunting += 1;
        const d = Math.hypot(entity.pos.x - me.pos.x, entity.pos.z - me.pos.z);
        if (nearest == null || d < nearest) nearest = d;
      }
      samples.push({
        t: now(),
        sim: Number.isFinite(state.simTime) ? state.simTime : null,
        wave: Number.isInteger(run.wave) ? run.wave : null,
        phase: run.phase || null,
        hostiles,
        hunting,
        nearest: nearest == null ? null : +nearest.toFixed(1),
      });
      if (samples.length > 200000) samples.splice(0, 10000);
    } catch (_) { /* measurement only */ }
  };
  const timer = setInterval(sample, 250);
  timer.unref?.();
  // Ride the recorder's existing payloads instead of adding a second drain path.
  const wrap = (name) => {
    try {
      const recorder = window.__bl;
      if (!recorder || typeof recorder[name] !== 'function') return;
      const original = recorder[name];
      recorder[name] = (...args) => {
        const out = original(...args);
        if (out && typeof out === 'object') out.stragglers = samples.splice(0);
        return out;
      };
    } catch (_) { /* recorder not installed */ }
  };
  wrap('drain');
  wrap('final');
  window.__SF_STRAGGLERS_HOOK__ = { version: 1 };
  return 'stragglers-hook-v1';
})();
