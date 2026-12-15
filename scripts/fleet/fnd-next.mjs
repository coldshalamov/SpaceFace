// node scripts/fleet/fnd-next.mjs [N]  (run from the repo root)
// The runtime file lease: lists up to N foundation jobs that are ready now. Ready = open, not a vision row, every
// dependsOn landed (including the gate's deletion checks), not running, and no owned file shared with a running
// FND job or with a job already picked in this list. Order by the player outcome each job directly serves or enables.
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
// Direct player work comes before indirect dependencies. Do not propagate
// priorities down the old wave graph: a tooling prerequisite for a release
// receipt must not outrank an available combat or loading fix.
const outcomes = [
  ['play', ['GATE-24']],
  ['combat', ['TIME-10', 'TIME-11', 'TIME-13', 'TIME-14', 'TIME-12', 'FX-8', 'TIME-27']],
  ['crowds', ['DRAW-8', 'DRAW-6', 'DRAW-14', 'LOAD-31', 'SIM-22', 'SIM-23', 'FX-14', 'FX-16', 'FX-18']],
  ['streaming', ['LOAD-9', 'LOAD-20', 'LOAD-14', 'LOAD-16', 'DRAW-5', 'LOAD-12']],
  ['simulation', ['SIM-3', 'SIM-7', 'SIM-9', 'SIM-21', 'LIFE-27', 'LIFE-28']],
  ['transitions', ['LIFE-43', 'LIFE-45', 'LIFE-46', 'LIFE-W10', 'GATE-23']],
];
const priorities = new Map();
for (const [name, ids] of outcomes) {
  for (const id of ids) priorities.set(id, { rank: priorities.size, name });
}
const other = { rank: priorities.size, name: 'foundation' };
const priority = job => priorities.get(job.id) || other;
// Ids in .devshots/fleet/fnd-hold.txt wait on a pending lead design call. Vision rows are dispatched (fnd-packet writes
// them as goal + boundary + check, the builder picks the mechanics); only the CONTENT-* contract rows wait for the
// foundation to finish.
const held = new Set(existsSync(".devshots/fleet/fnd-hold.txt") ? readFileSync(".devshots/fleet/fnd-hold.txt", "utf8").split(/\s+/).filter(Boolean) : []);
const ready = jobs.filter((j) => !held.has(j.id) && !(j.firmness === 'vision' && j.id.startsWith('CONTENT-')) && !landed.has(j.id) && !running.includes(j.id) && !queued.includes(j.id)
  && j.dependsOn.every((d) => landed.has(d)))
  .sort((a, b) => priority(a).rank - priority(b).rank);
const pick = []; const mine = new Set();
const blocked = [];
for (const j of ready) {
  const owns = leaseFor(j, false);
  const clash = owns.find((p) => [...leased, ...mine].some((l) => overlaps(p, l)));
  if (clash) { blocked.push(`${j.id} (lease: ${clash})`); continue; }
  if (pick.length < N) { pick.push(j); owns.forEach((p) => mine.add(p)); }
}
console.log(`landed ${[...landed].filter((id) => byId.has(id)).length}  running ${running.join(',') || '-'}  queued ${queued.join(',') || '-'}  ready ${ready.length}`);
for (const j of pick) console.log(`${j.id}\t${j.seat}\t${j.budgetMin}m\tverify=${j.verify && j.verify.ok}\toutcome=${priority(j).name}\t${j.title}`);
if (blocked.length) console.log('waiting on a file lease:', blocked.slice(0, 12).join('; '));
