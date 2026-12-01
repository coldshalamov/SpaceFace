// POWERS-PHYSICS-1 capture hook for scripts/probe-owner-baseline.mjs (--page-hook).
//
// Evaluated in the page at the title, right after the recorder. Measurement + capture only:
//   1. Turns the Pull/Shove/Pin feel pass ON for this boot through the lane's settings command
//      (settings.gameplay.powersPhysicsV2 = true reaches the sim worker; nothing is saved, and
//      the process default stays OFF).
//   2. Records every Pull (well) and Shove (repulsor) cast with its wall and sim time and asks the
//      probe for a frame at the cast, so the receipt can list the frames where each power fired.
//   3. Keeps the same rows on window.__powersPhysics for a direct read.
(async () => {
  const S = window.SF && window.SF.state;
  const bus = window.SF && window.SF.bus;
  if (!S || !bus) return { ok: false, reason: 'no SF' };
  const lane = await import('/src/core/simLaneSharedCommands.js');
  if (!S.settings.gameplay) S.settings.gameplay = {};
  lane.laneWriteSetting(S, 'settings.gameplay.powersPhysicsV2', true);
  S.settings.gameplay.powersPhysicsV2 = true;
  const summary = window.__powersPhysics = { flag: true, casts: [], ends: [], requested: 0 };
  let lastShotAt = 0;
  const event = (kind, data) => {
    const row = {
      t: +performance.now().toFixed(1),
      kind,
      wave: S.run && Number.isInteger(S.run.wave) ? S.run.wave : null,
      phase: S.run ? S.run.phase || null : null,
      simTime: Number.isFinite(S.simTime) ? +S.simTime.toFixed(3) : null,
      ...data,
    };
    if (window.__bl && Array.isArray(window.__bl.events) && window.__bl.events.length < 20000) {
      window.__bl.events.push(row);
    }
    return row;
  };
  bus.on('fields:deployed', (p) => {
    if (!p || (p.kind !== 'well' && p.kind !== 'repulsor')) return;
    const power = p.kind === 'well' ? 'pull' : 'shove';
    const row = event('power:cast', { power, fieldId: p.fieldId, radius: p.radius, collector: p.collector === true });
    summary.casts.push(row);
    const now = performance.now();
    if (now - lastShotAt > 900) {
      lastShotAt = now;
      summary.requested++;
      window.__sfShotRequest = { label: `powers-${power}-${summary.requested}` };
    }
  });
  bus.on('fields:ended', (p) => {
    if (!p || (p.kind !== 'well' && p.kind !== 'repulsor')) return;
    summary.ends.push(event('power:end', { power: p.kind === 'well' ? 'pull' : 'shove', fieldId: p.fieldId, reason: p.reason }));
  });
  return { ok: true, flag: S.settings.gameplay.powersPhysicsV2, laneSink: lane.simCommandSink != null };
})();
