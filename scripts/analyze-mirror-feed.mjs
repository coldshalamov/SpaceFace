#!/usr/bin/env node
// Reads the mirrorFeed rows that scripts/probe-mirror-feed-hook.js adds to an owner-baseline
// capture's raw.ndjson and prints (and saves as mirror-feed.json):
//   - where the reliable reply was on every sampled frame the main mirror was stale;
//   - how late timers and posted messages were on the main thread, stale versus fresh;
//   - drawn-versus-pose episodes (frozen, blip, orphan, identity, unborn) by entity type.
//
//   node scripts/analyze-mirror-feed.mjs <capture dir>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || '.');
const lines = readFileSync(path.join(dir, 'raw.ndjson'), 'utf8').split('\n').filter(Boolean);
const W = 22;
const lane = []; const eps = []; const census = []; let poseModule = null; let frames = 0;
for (const line of lines) {
  let d; try { d = JSON.parse(line); } catch (_) { continue; }
  const m = d.mirrorFeed; if (!m || m.error) continue;
  const w = m.laneW || W;
  for (let i = 0; i + w <= m.lane.length; i += w) {
    const r = m.lane.slice(i, i + w);
    lane.push({ t: r[0], presented: r[1], mirrorSim: r[2], poseSim: r[3], poseTick: r[4], mirrorTick: r[5], pub: r[6], applied: r[7], acked: r[8],
      queue: r[9], held: r[10], parked: r[11], wUnacked: r[12], wRetained: r[13], gapMs: r[14], staleAck: r[15], timerLate: r[16], pingWait: r[17],
      brood: r[18], rows: r[19], deferred: r[20], dtMs: r[21], packetAgeMs: r[22] ?? -1, packetShared: r[23] ?? -1 });
  }
  eps.push(...m.ep); census.push(...m.census); poseModule = m.poseModule; frames = m.frames;
}
if (!lane.length) { console.log('no mirrorFeed rows in this capture (was --page-hook passed?)'); process.exit(1); }
const q = (a, f) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : null; };
const dist = (a) => ({ n: a.length, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: q(a, 1) });
for (const r of lane) {
  r.age = r.presented >= 0 ? (r.presented - r.mirrorSim) * 1000 : 0;
  r.ageVsPose = r.poseSim >= 0 ? (r.poseSim - r.mirrorSim) * 1000 : 0;
  r.transit = r.pub >= 0 && r.applied >= 0 ? r.pub - r.applied - Math.max(0, r.queue) - Math.max(0, r.held) - r.parked : 0;
  // Where the next piece of news is, in the order a reply travels.
  r.where = r.parked ? 'half applied on main (parked slice)'
    : r.queue > 0 || r.held > 0 ? 'on main, waiting for a frame to apply it'
      : r.transit > 0 ? 'posted by the worker, not yet delivered to main JS'
        : r.wRetained > 0 && r.wUnacked >= 2 ? 'retained in the worker: both credits out, ACK not back'
          : r.wRetained > 0 && r.acked < r.applied ? 'retained in the worker: main has not sent the ACK'
            : r.wRetained > 0 ? 'retained in the worker with a credit free'
              : 'nothing outstanding (worker has not produced a newer reply)';
}
const out = { dir, frames, poseModule, laneRows: lane.length };
const stale = lane.filter((r) => r.age > 500); const fresh = lane.filter((r) => r.age <= 100);
out.mirrorAge = dist(lane.map((r) => r.age));
out.mirrorBehindPoseTable = dist(lane.map((r) => r.ageVsPose));
const tally = (rows) => { const t = {}; for (const r of rows) t[r.where] = (t[r.where] || 0) + 1; return Object.fromEntries(Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} (${(100 * v / Math.max(1, rows.length)).toFixed(0)}%)`])); };
out.whereWhenStale = { rows: stale.length, by: tally(stale) };
out.whereWhenFresh = { rows: fresh.length, by: tally(fresh) };
const side = (rows) => ({ timerLateMs: dist(rows.map((r) => r.timerLate)), pingWaitMs: dist(rows.map((r) => r.pingWait)), replyGapMs: dist(rows.map((r) => r.gapMs)),
  inTransit: dist(rows.map((r) => r.transit)), workerUnacked: dist(rows.map((r) => r.wUnacked)), workerRetainedRows: dist(rows.map((r) => r.wRetained)),
  queue: dist(rows.map((r) => r.queue)), heldUndecoded: dist(rows.map((r) => r.held)), parked: rows.filter((r) => r.parked).length, frameMs: dist(rows.map((r) => r.dtMs)) });
out.whenStale = side(stale); out.whenFresh = side(fresh);
out.combatPacket = { sharedMemory: lane.some((r) => r.packetShared === 1), ageMsWhenStale: dist(stale.map((r) => r.packetAgeMs).filter((x) => x >= 0)), ageMsWhenFresh: dist(fresh.map((r) => r.packetAgeMs).filter((x) => x >= 0)) };
out.staleAckRecoveries = lane[lane.length - 1].staleAck - lane[0].staleAck;
out.repliesPublished = lane[lane.length - 1].pub - lane[0].pub;
out.repliesApplied = lane[lane.length - 1].applied - lane[0].applied;
out.seconds = +((lane[lane.length - 1].t - lane[0].t) / 1000).toFixed(1);
out.broodOnMain = { present: lane.filter((r) => r.brood >= 0).length, aliveMax: Math.max(...lane.map((r) => r.brood)) };
// stale episodes with the trace at their worst moment
const episodes = []; let open = null;
for (const r of lane) {
  if (r.age > 250) { if (!open) open = { from: r.t, rows: [] }; open.rows.push(r); } else if (open) { episodes.push(open); open = null; }
}
if (open) episodes.push(open);
out.staleEpisodes = episodes.map((e) => {
  const worst = e.rows.reduce((a, b) => (b.age > a.age ? b : a));
  const first = e.rows[0]; const last = e.rows[e.rows.length - 1];
  return { atS: +(e.from / 1000).toFixed(1), ms: Math.round(last.t - first.t), maxAgeMs: Math.round(worst.age), published: last.pub - first.pub, applied: last.applied - first.applied,
    staleAckFires: last.staleAck - first.staleAck, timerLateMax: Math.max(...e.rows.map((r) => r.timerLate)), pingWaitMax: Math.max(...e.rows.map((r) => r.pingWait)),
    replyGapMax: Math.max(...e.rows.map((r) => r.gapMs)), where: tally(e.rows), frameMsP50: q(e.rows.map((r) => r.dtMs), 0.5) };
}).sort((a, b) => b.maxAgeMs - a.maxAgeMs);
out.staleEpisodeCount = out.staleEpisodes.length;
// drawn versus pose
const byKind = {};
for (const e of eps) {
  const k = byKind[e.k] || (byKind[e.k] = {});
  const t = k[e.ty] || (k[e.ty] = { n: 0, ms: [], jump: [], worst: null });
  t.n++; if (Number.isFinite(e.ms)) t.ms.push(e.ms); if (Number.isFinite(e.jump)) t.jump.push(e.jump);
  const score = Number.isFinite(e.ms) ? e.ms : e.jump; if (!t.worst || score > (Number.isFinite(t.worst.ms) ? t.worst.ms : t.worst.jump)) t.worst = e;
}
out.drawnVersusPose = {};
for (const [k, types] of Object.entries(byKind)) {
  out.drawnVersusPose[k] = Object.fromEntries(Object.entries(types).sort((a, b) => b[1].n - a[1].n).map(([ty, t]) => [ty, { episodes: t.n,
    ...(t.ms.length ? { msP50: q(t.ms, 0.5), msP95: q(t.ms, 0.95), msMax: q(t.ms, 1), totalS: +(t.ms.reduce((a, b) => a + b, 0) / 1000).toFixed(1) } : {}),
    ...(t.jump.length ? { jumpP50: q(t.jump, 0.5), jumpMax: q(t.jump, 1) } : {}), worst: t.worst }]));
}
const movingOrphans = eps.filter((e) => (e.k === 'orphan' || e.k === 'identity') && e.speed > 3);
out.movingBodiesThatStoodStill = { episodes: movingOrphans.length, ms: dist(movingOrphans.map((e) => e.ms)), mirrorAgeAtTheTime: dist(movingOrphans.map((e) => e.mirrorAgeMax)) };
const blipsAfterHold = eps.filter((e) => e.k === 'blip' && e.heldMs >= 150);
out.blipsAfterAHold = { episodes: blipsAfterHold.length, heldMs: dist(blipsAfterHold.map((e) => e.heldMs)), jump: dist(blipsAfterHold.map((e) => e.jump)) };
// which types are drawn from which source, on glass
const cen = {};
for (const c of census) for (const [ty, r] of Object.entries(c.by)) { const t = cen[ty] || (cen[ty] = { meshRow: 0, meshPacket: 0, meshNoRow: 0, fenceRow: 0, rowNoDraw: 0 }); for (const k of Object.keys(t)) t[k] += r[k] || 0; }
out.onGlassCensus = { samples: census.length, by: cen };
writeFileSync(path.join(dir, 'mirror-feed.json'), JSON.stringify(out, null, 1));
const brief = { ...out, staleEpisodes: out.staleEpisodes.slice(0, 8) };
console.log(JSON.stringify(brief, null, 1));
