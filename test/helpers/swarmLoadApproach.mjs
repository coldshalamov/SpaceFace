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
