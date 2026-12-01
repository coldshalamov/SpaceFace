// HAZARD-TOW-1 soak hook for scripts/soak-runloop.mjs (--page-hook=scripts/hazard-tow-soak-hook.js).
//
// Evaluated once at the title. Measurement only:
//   1. Turns the Arc Coil ON for this boot through the lane's settings command
//      (settings.gameplay.hazardTotems = true reaches the sim worker; nothing is saved).
//   2. Counts the coils in each new run, the latches, discharges and hits, and exposes
//      window.__blHazard.census() so the soak's sample rows carry the per-run re-seat.
// It never drives the pilot and never writes gameplay state.
(async () => {
  const S = window.SF && window.SF.state;
  const bus = window.SF && window.SF.bus;
  if (!S || !bus) return { ok: false, reason: 'no SF' };
  const lane = await import('/src/core/simLaneSharedCommands.js');
  const sinkBound = lane.simCommandSink != null;
  if (!S.settings.gameplay) S.settings.gameplay = {};
  lane.laneWriteSetting(S, 'settings.gameplay.hazardTotems', true);
  S.settings.gameplay.hazardTotems = true;
  const lastRun = { ref: S.run || null };
  const runs = [];
  const H = window.__blHazard = {
    latches: 0, discharges: 0, charged: 0, hits: 0, cards: 0, runs,
    census() {
      const st = window.SF && window.SF.state;
      let coils = 0;
      let live = 0;
      if (st && st.entities && typeof st.entities.values === 'function') {
        for (const e of st.entities.values()) {
          if (!e || !e.data || !e.data.hazardTotem) continue;
          coils++;
          if (e.alive !== false) live++;
        }
      }
      if (st && st.run && st.run !== lastRun.ref) {
        lastRun.ref = st.run;
        runs.push({ at: +performance.now().toFixed(0), seed: st.run.seed ?? null,
          arena: st.run.arenaId || null, ruleset: st.run.ruleset || null,
          maxCoils: 0, latches: 0, discharges: 0, hits: 0 });
      }
      const rec = runs[runs.length - 1];
      if (rec) {
        rec.maxCoils = Math.max(rec.maxCoils, live);
        rec.latches = H.latches;
        rec.discharges = H.discharges;
        rec.hits = H.hits;
      }
      return {
        coils, live, latches: H.latches, discharges: H.discharges, charged: H.charged,
        hits: H.hits, cards: H.cards, runs: runs.slice(-8),
        flag: !!(S.settings.gameplay && S.settings.gameplay.hazardTotems === true),
      };
    },
  };
  bus.on('hazard:arcDischarge', (p) => {
    if (!p) return;
    H.discharges++;
    if (p.charged) H.charged++;
    H.hits += Array.isArray(p.hits) ? p.hits.length : 0;
  });
  bus.on('hazard:totemMode', (p) => { if (p && p.latched) H.latches++; });
  bus.on('swarm:teach', (p) => { if (p && /hazard/.test(String(p.id || ''))) H.cards++; });
  return { ok: true, sinkBound, flag: S.settings.gameplay.hazardTotems === true };
})()
