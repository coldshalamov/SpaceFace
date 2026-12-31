// Keep a few useful instants from the flight in rows.json, even if it ends
// without a release. Positions are relative to the start and speeds in WU/s.
export function watchLoad({ state, pilot, bus }, result) {
  const start = state.tick, x = pilot.pos.x, z = pilot.pos.z;
  const log = result.approachLog = { line: [], losses: [] };
  const time = () => state.tick - start;
  const at = body => body?.alive
    ? [body.id, Math.round(body.pos.x - x), Math.round(body.pos.z - z),
      Math.round(body.vel.x), Math.round(body.vel.z)] : null;
  for (const name of ['latched', 'released', 'broke']) bus.on('tether:' + name, e => {
    if (log.line.length < 12) log.line.push([time(), name, e.targetId, e.reason]);
  });
  for (const name of ['shed', 'dropped']) bus.on('haul:' + name, e => {
    if (log.losses.length < 10) log.losses.push([time(), e.cause ?? name, e.count,
      Math.round(pilot.pos.x - x), Math.round(pilot.pos.z - z)]);
  });
  return (core, heavy, ready, release) => {
    const count = state.haul?.ships.length ?? 0;
    const held = state.player.tether?.active && state.player.tether.targetId === core?.id;
    const active = held && core?.alive && heavy?.alive;
    const gap = active && Math.round(Math.hypot(core.pos.x - heavy.pos.x, core.pos.z - heavy.pos.z));
    const snapshot = () => ({ tick: time(), pilot: at(pilot), core: at(core), heavy: at(heavy), count });
    if (heavy && !log.sighted) log.sighted = snapshot();
    if (ready && !log.loaded) log.loaded = snapshot();
    if (active && ready && gap < (log.closest?.gap ?? Infinity)) log.closest = { ...snapshot(), gap };
    if (release) log.letGo = snapshot();
    if (time() % 60 === 0) log.last = snapshot();
  };
}


// Time without a paid kill can be the setup for a throw or a pilot
// stuck behind cover. Keep the longest stretch and the shots it spent.
export function watchKills({ state, bus, pilot }, result) {
  const start = state.tick;
  let last = 0, shots = 0;
  function mark() {
    const now = state.tick - start, ticks = now - last;
    if (ticks >= 480 && ticks > (result.quiet?.ticks ?? 0)) {
      const gap = { from: last, ticks, shots: result.shots - shots };
      for (const e of state.entityList) {
        if (!e.alive || e.type !== 'ship' || e.data?.runCohort !== 'survival') continue;
        const range = Math.round(Math.hypot(pilot.pos.x - e.pos.x, pilot.pos.z - e.pos.z));
        if (range < (gap.range ?? Infinity)) Object.assign(gap, { range, id: e.id, enemy: e.data.lootTableId });
      }
      result.quiet = gap;
    }
    last = now;
    shots = result.shots;
  }
  bus.on('run:awarded', e => { if (e.reason === 'kill') mark(); });
  return mark;
}

// GitHub's compact view prints the start of each JSON row. Keep that
// legible and retain the raw events for replay comparisons.
export function flightRow(row) {
  const seconds = t => Math.round(t / 6) / 10 + 's';
  const fields = [row.play ? 'R4 ' + row.play : 'R' + row.wave,
    row.failure ?? (row.phase === 'cleanup' ? 'cleared' : 'observed'),
    row.kills + ' kills in ' + seconds(row.ticks)];
  const q = row.quiet;
  if (q) fields.push(seconds(q.ticks) + ' without a kill from ' + seconds(q.from) + ' (' + q.shots + ' shots)');
  if (row.impacts?.length) fields.push('first contact ' + row.impacts[0][1]);
  if (row.peak) fields.push('peak load ' + row.peak);
  if (row.release) fields.push('strength ' + row.heldStrength + ' to ' + row.release.strength);
  const cut = row.approachLog?.line.find(e => e[1] === 'broke');
  if (cut) fields.push('line broke ' + (cut[3] ?? 'at ' + seconds(cut[0])));
  const bonus = row.flourish ?? row.bonuses?.[0];
  if (bonus) fields.push('+' + bonus.credits + ' Scrap');
  return { summary: fields.join(' · '), ...row };
}
