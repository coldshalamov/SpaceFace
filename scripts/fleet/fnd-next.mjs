// node scripts/fleet/fnd-next.mjs [N]  (run from the repo root)
// The runtime file lease: lists up to N foundation jobs that are ready now. Ready = open, not a vision row, every
// dependsOn landed (including the gate's deletion checks), not running, and no owned file shared with a running
// FND job or with a job already picked in this list. Order: guards and salvage first, then longest remaining chain.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirtyFiles, landingChecker, packetChangesPaths, pathsOverlap, readFoundationJobs, reservations } from '../../plans/first-hour/fh2-status.mjs';
const N = Number(process.argv[2] || 6);
// Standalone LOAD and CAM packets already have their own dispatch ids.
const jobs = readFoundationJobs().filter(j => !j.packetId && !j.absorbedInto);
const byId = new Map(jobs.map((j) => [j.id, j]));
const checker = landingChecker(jobs);
const landed = new Set(jobs.filter(checker.isLanded).map(j => j.id));
// A job is running while any of its top-level run folders lacks an exit record (a re-run leaves the stopped folder behind).
const runs = existsSync('.devshots/fleet/runs') ? readdirSync('.devshots/fleet/runs') : [];
const running = [...new Set(runs.filter((d) => d.startsWith("FND-") && !d.includes("-sub-") && !existsSync(`.devshots/fleet/runs/${d}/EXIT.json`))
  .map((d) => d.split(".")[0].replace(/^FND-/, "")))].filter((id) => byId.has(id));
const qa = [".devshots/fleet/director-queue.txt", ".devshots/fleet/director-queue.add"].filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8")).join("\n");
const queued = qa.split("\n").map((l) => l.split(" ")[0].replace(/^FND-/, "")).filter((id) => byId.has(id));
// Leases are the union of the row's files and the dispatch packet's Changes: paths (fnd-packet adds
// caller files there). A RUNNING row that leases a whole folder holds only its dirty files under
// that folder plus its packet's exact named files, so it stops blocking every other job; a queued
// job has no in-flight edits yet and, like a candidate, still leases its full folder.
const dirty = dirtyFiles();
const packetCache = new Map();
const packetPathsOf = (job) => {
  if (!packetCache.has(job.id)) packetCache.set(job.id, packetChangesPaths(job));
  return packetCache.get(job.id);
};
const leaseFor = (job, narrowFolders) => reservations(job, { packetPaths: packetPathsOf(job), dirtyFiles: dirty, narrowFolders });
const leased = new Set([
  ...running.flatMap(id => leaseFor(byId.get(id), true)),
  ...queued.flatMap(id => leaseFor(byId.get(id), false)),
]);
const overlaps = pathsOverlap;
const chain = new Map();
function rest(id) {
  if (chain.has(id)) return chain.get(id);
  const kids = jobs.filter(k => !landed.has(k.id) && k.dependsOn.includes(id));
  const minutes = byId.get(id).budgetMin + Math.max(0, ...kids.map(k => rest(k.id)));
  chain.set(id, minutes);
  return minutes;
}
const PRIORITY = new Set(['RENDER-ORPHANS-1', 'GATE-10', 'STRUCT-1', 'GATE-5', 'SAVE-S1', 'LIFE-15', 'GATE-16']);
// Ids in .devshots/fleet/fnd-hold.txt wait on a pending lead design call. Vision rows are dispatched (fnd-packet writes
// them as goal + boundary + check, the builder picks the mechanics); only the CONTENT-* contract rows wait for the
// foundation to finish.
const held = new Set(existsSync(".devshots/fleet/fnd-hold.txt") ? readFileSync(".devshots/fleet/fnd-hold.txt", "utf8").split(/\s+/).filter(Boolean) : []);
const ready = jobs.filter((j) => !held.has(j.id) && !(j.firmness === 'vision' && j.id.startsWith('CONTENT-')) && !landed.has(j.id) && !running.includes(j.id) && !queued.includes(j.id)
  && j.dependsOn.every((d) => landed.has(d)))
  .sort((a, b) => (PRIORITY.has(b.id) - PRIORITY.has(a.id)) || (rest(b.id) - rest(a.id)));
const pick = []; const mine = new Set();
const blocked = [];
for (const j of ready) {
  const owns = leaseFor(j, false);
  const clash = owns.find((p) => [...leased, ...mine].some((l) => overlaps(p, l)));
  if (clash) { blocked.push(`${j.id} (lease: ${clash})`); continue; }
  if (pick.length < N) { pick.push(j); owns.forEach((p) => mine.add(p)); }
}
console.log(`landed ${[...landed].filter((id) => byId.has(id)).length}  running ${running.join(',') || '-'}  queued ${queued.join(',') || '-'}  ready ${ready.length}`);
for (const j of pick) console.log(`${j.id}\t${j.seat}\t${j.budgetMin}m\tverify=${j.verify && j.verify.ok}\tchain=${rest(j.id)}\t${j.title}`);
if (blocked.length) console.log('waiting on a file lease:', blocked.slice(0, 12).join('; '));
