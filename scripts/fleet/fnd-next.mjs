// node scripts/fleet/fnd-next.mjs [N]  (run from the repo root)
// The runtime file lease: lists up to N foundation jobs that are ready now. Ready = open, not a vision row, every
// dependsOn landed (a [FND:<id>] commit tag, or status landed), not running, and no owned file shared with a running
// FND job or with a job already picked in this list. Order: guards and salvage first, then longest remaining chain.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const N = Number(process.argv[2] || 6);
const jobs = JSON.parse(readFileSync('plans/first-hour/foundation/foundation.jobs.json', 'utf8'));
const byId = new Map(jobs.map((j) => [j.id, j]));
const log = execFileSync('git', ['log', '--format=%s', '-3000']).toString();
const landed = new Set(jobs.filter((j) => j.status === 'landed').map((j) => j.id));
for (const m of log.matchAll(/\[FND:([A-Z]+-[A-Za-z0-9-]+)\]/g)) landed.add(m[1]);
const q = existsSync('.devshots/fleet/director-queue.log') ? readFileSync('.devshots/fleet/director-queue.log', 'utf8') : '';
// A job is running while any of its top-level run folders lacks an exit record (a re-run leaves the stopped folder behind).
const runs = readdirSync(".devshots/fleet/runs");
const running = [...new Set(runs.filter((d) => d.startsWith("FND-") && !d.includes("-sub-") && !existsSync(`.devshots/fleet/runs/${d}/EXIT.json`))
  .map((d) => d.split(".")[0].replace(/^FND-/, "")))].filter((id) => byId.has(id));
const qa = [".devshots/fleet/director-queue.txt", ".devshots/fleet/director-queue.add"].filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8")).join("\n");
const queued = qa.split("\n").map((l) => l.split(" ")[0].replace(/^FND-/, "")).filter((id) => byId.has(id));
const leased = new Set([...running, ...queued].flatMap((id) => byId.get(id).owns || []));
const overlaps = (a, b) => a === b || a.startsWith(b.endsWith('/') ? b : b + '/') || b.startsWith(a.endsWith('/') ? a : a + '/');
const chain = new Map();
const rest = (id) => { if (chain.has(id)) return chain.get(id); const j = byId.get(id); const kids = jobs.filter((k) => k.status === 'open' && k.dependsOn.includes(id)); const v = (j.minutes || 0) + Math.max(0, ...kids.map((k) => rest(k.id))); chain.set(id, v); return v; };
const PRIORITY = new Set(['RENDER-ORPHANS-1', 'GATE-10', 'STRUCT-1', 'GATE-5', 'SAVE-S1', 'LIFE-15', 'GATE-16']);
// Ids in .devshots/fleet/fnd-hold.txt wait on a pending lead design call.
const held = new Set(existsSync(".devshots/fleet/fnd-hold.txt") ? readFileSync(".devshots/fleet/fnd-hold.txt", "utf8").split(/\s+/).filter(Boolean) : []);
const ready = jobs.filter((j) => j.status === 'open' && !held.has(j.id) && j.firmness !== 'vision' && !landed.has(j.id) && !running.includes(j.id) && !queued.includes(j.id)
  && j.dependsOn.every((d) => landed.has(d)))
  .sort((a, b) => (PRIORITY.has(b.id) - PRIORITY.has(a.id)) || (rest(b.id) - rest(a.id)));
const pick = []; const mine = new Set();
const blocked = [];
for (const j of ready) {
  const owns = j.owns || [];
  const clash = owns.find((p) => [...leased, ...mine].some((l) => overlaps(p, l)));
  if (clash) { blocked.push(`${j.id} (lease: ${clash})`); continue; }
  if (pick.length < N) { pick.push(j); owns.forEach((p) => mine.add(p)); }
}
console.log(`landed ${[...landed].filter((id) => byId.has(id)).length}  running ${running.join(',') || '-'}  queued ${queued.join(',') || '-'}  ready ${ready.length}`);
for (const j of pick) console.log(`${j.id}\t${j.worker}\t${j.minutes}m\tverify=${j.verify && j.verify.ok}\tchain=${rest(j.id)}\t${j.title}`);
if (blocked.length) console.log('waiting on a file lease:', blocked.slice(0, 12).join('; '));
