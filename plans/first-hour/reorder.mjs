// Wave scheduler v2. Reads jobs-v2.json (+ jobs-merged.json for the old order), writes waves-v2.json and schedule-v2.md.
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const REPO = execSync('git rev-parse --show-toplevel', { cwd: here }).toString().trim()
const rd = f => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'))
const allJobs = rd('jobs-v2.json').jobs
const landed = allJobs.filter(j => j.status === 'landed') // landed jobs leave the schedule; edges to them are satisfied
const jobs = allJobs.filter(j => j.status !== 'landed')
const byId = new Map(jobs.map(j => [j.id, j]))
const tracked = execSync('git ls-files', { cwd: REPO, maxBuffer: 1 << 28 }).toString().split('\n').filter(Boolean)

// ---- file normalisation ----
const globRe = g => new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '[^/]') + '$')
const isGlob = s => /[*?]/.test(s)
const cache = new Map()
function normFiles(list) {
  const out = new Set(); const pats = []
  for (let f of list || []) {
    f = String(f).replace(/\s*\([^)]*\)\s*$/, '').replace(/\s*\([^)]*\)\s*/g, ' ').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!f) continue
    if (isGlob(f)) {
      if (!cache.has(f)) { const re = globRe(f); cache.set(f, tracked.filter(t => re.test(t))) }
      const m = cache.get(f); m.forEach(x => out.add(x)); if (!m.length) pats.push(globRe(f)) // new file matching a glob: keep as pattern
    } else out.add(f)
  }
  return { paths: [...out], pats }
}
const pre = (x, y) => x === y || y.startsWith(x + '/') || x.startsWith(y + '/')
function collide(a, b) {
  for (const x of a.paths) for (const y of b.paths) if (pre(x, y)) return true
  for (const re of a.pats) for (const y of b.paths) if (re.test(y)) return true
  for (const re of b.pats) for (const x of a.paths) if (re.test(x)) return true
  return false
}
const nf = new Map(jobs.map(j => [j.id, normFiles(j.files)]))

// ---- graph ----
const deps = id => (byId.get(id).dependsOn || []).filter(d => byId.has(d)) // W1-*/W2-* are landed packets, not jobs
const external = new Set(jobs.flatMap(j => (j.dependsOn || []).filter(d => !byId.has(d))))
const kids = new Map(jobs.map(j => [j.id, []])); jobs.forEach(j => deps(j.id).forEach(d => kids.get(d).push(j.id)))
function closure(ids, next) { const s = new Set(); const st = [...ids]; while (st.length) { const x = st.pop(); for (const y of next(x)) if (!s.has(y)) { s.add(y); st.push(y) } } return s }
const hrs = j => j.hours || 1
// cycle check over everything
{ const col = new Map(); const bad = []
  const visit = id => { col.set(id, 1); for (const d of deps(id)) { if (col.get(d) === 1) bad.push(id + '->' + d); else if (!col.get(d)) visit(d) } col.set(id, 2) }
  jobs.forEach(j => { if (!col.get(j.id)) visit(j.id) })
  if (bad.length) throw new Error('dependency cycle: ' + bad.slice(0, 10).join(', ')) }

// ---- first-hour set: first-hour jobs + all their ancestors ----
const fhBase = jobs.filter(j => j.firstHour).map(j => j.id)
const fhSet = new Set(fhBase); closure(fhBase, deps).forEach(x => fhSet.add(x))
const pulled = new Set([...fhSet].filter(id => !byId.get(id).firstHour))

// ---- rank ----
const prio = j => ({ P1: 1, P2: 2, P3: 3 })[j.priority] || 9
const pjobs = [...fhSet].filter(id => ['P1', 'P2', 'P3'].includes(byId.get(id).priority))
const r0 = new Set(pjobs); closure(pjobs, deps).forEach(x => r0.add(x))
const rank = new Map()
for (const id of fhSet) { const j = byId.get(id)
  rank.set(id, r0.has(id) ? 0 : (j.lane === 'AUDIO' || j.priority === 'last') ? 3 : 1) }
// chores: del/cut jobs with no rank-0/1 dependent (fixpoint)
let chores = new Set([...fhSet].filter(id => /\.(del|cut)-/.test(id) && rank.get(id) === 1))
for (let ch = true; ch;) { ch = false
  for (const id of [...chores]) if (kids.get(id).some(k => fhSet.has(k) && !chores.has(k) && [0, 1].includes(rank.get(k)))) { chores.delete(id); ch = true } }
chores.forEach(id => rank.set(id, 2))
// rank-3 jobs that something earlier needs are held by that need, not by rank
const needed3 = closure([...fhSet].filter(id => rank.get(id) < 3), deps)
// urgency: a job serves the most urgent P-job that needs it; among equal priorities the P-job with the smaller prerequisite set goes first
// (it can finish sooner). Key = prio * 1e4 + closure size of that P-job; jobs no P-job needs get Infinity.
const urgency = new Map(); for (const id of [...fhSet, ...jobs.map(j => j.id)]) if (!urgency.has(id)) urgency.set(id, Infinity)
jobs.filter(j => j.status === 'building').forEach(j => urgency.set(j.id, -1)) // a job a builder is on now goes as early as its deps allow
for (const p of jobs.filter(j => ['P1', 'P2', 'P3'].includes(j.priority)).map(j => j.id)) { const c = closure([p], deps); c.add(p); const key = prio(byId.get(p)) * 1e4 + c.size; c.forEach(x => { if (key < urgency.get(x)) urgency.set(x, key) }) }

// ---- longest remaining path (hours) ----
function pathHours(set) { const memo = new Map()
  const f = id => { if (memo.has(id)) return memo.get(id); let m = 0; for (const k of kids.get(id)) if (set.has(k)) m = Math.max(m, f(k)); const v = hrs(byId.get(id)) + m; memo.set(id, v); return v }
  set.forEach(f); return memo }
const rem = pathHours(fhSet)

// ---- list scheduler ----
function schedule(set, { simCap = 1, rankOf, holdRank3 }) {
  const done = new Set(), waves = []; let left = new Set(set)
  const remL = pathHours(set)
  while (left.size) {
    let ready = [...left].filter(id => deps(id).every(d => done.has(d) || !set.has(d)))
    if (!ready.length) throw new Error(`unready jobs, no ready job among ${left.size}: ${[...left].slice(0, 8).join(', ')}`)
    const tail = holdRank3 && [...left].some(id => rankOf(id) < 3) // audio waits until all earlier ranks are scheduled
    if (tail) { const r = ready.filter(id => rankOf(id) < 3 || needed3.has(id)); if (r.length) ready = r }
    ready.sort((a, b) => rankOf(a) - rankOf(b) || (urgency.get(a) - urgency.get(b) || 0) || remL.get(b) - remL.get(a) || prio(byId.get(a)) - prio(byId.get(b)) || a.localeCompare(b))
    const wave = [], laneN = new Map(); let sim = false
    for (const id of ready) { const j = byId.get(id)
      const cap = j.lane === 'SIM' ? simCap : 1
      if ((laneN.get(j.lane) || 0) >= cap) continue
      if (j.movesSim && sim) continue
      if (wave.some(w => collide(nf.get(w), nf.get(id)))) continue
      wave.push(id); laneN.set(j.lane, (laneN.get(j.lane) || 0) + 1); if (j.movesSim) sim = true }
    if (!wave.length) throw new Error('empty wave with ready jobs: ' + ready.slice(0, 5))
    waves.push(wave); wave.forEach(id => { done.add(id); left.delete(id) })
  }
  return waves
}
const holdIt = id => rank.get(id)
const fh = schedule(fhSet, { simCap: 1, rankOf: holdIt, holdRank3: true })
const fh2 = schedule(fhSet, { simCap: 2, rankOf: holdIt, holdRank3: true })
const extSet = new Set(jobs.filter(j => !fhSet.has(j.id)).map(j => j.id))
const extRank = new Map(); { const ps = [...extSet].filter(id => ['P1', 'P2', 'P3'].includes(byId.get(id).priority)); const e0 = new Set(ps); closure(ps, deps).forEach(x => e0.add(x)); extSet.forEach(id => extRank.set(id, e0.has(id) ? 0 : 1)) }
const ext = extSet.size ? schedule(extSet, { simCap: 1, rankOf: id => extRank.get(id), holdRank3: false }) : []

// ---- verify ----
const waveOf = new Map(); [...fh, ...ext].forEach((w, i) => w.forEach(id => waveOf.set(id, i + 1)))
for (const j of jobs) { if (!waveOf.has(j.id)) throw new Error('unscheduled ' + j.id); for (const d of deps(j.id)) if (waveOf.get(d) >= waveOf.get(j.id)) throw new Error(`dep order ${d} -> ${j.id}`) }
if (fh.length && ext.length) { /* ext waves come after fh by construction */ }

// ---- old order (old waves() on jobs-merged FH jobs, verbatim logic) ----
function oldWaves(list) {
  const overlap = (a, b) => a.some(x => b.some(y => x === y || x.startsWith(y.replace(/\/?$/, '/')) || y.startsWith(x.replace(/\/?$/, '/'))))
  const done = new Set(), out = []; let left = list.slice(); let guard = 0
  while (left.length && guard++ < 5000) {
    const inList = new Set(list.map(x => x.id))
    const ready = left.filter(j => (j.dependsOn || []).every(d => done.has(d) || !inList.has(d)))
    if (!ready.length) { out.push(left.map(j => j.id)); break }
    ready.sort((a, b) => (a.stage - b.stage) || ((b.hours || 1) - (a.hours || 1)))
    const wave = [], files = []; const lanes = new Set(); let sim = false
    for (const j of ready) { if (wave.length >= 6) break; if (lanes.has(j.lane)) continue; if (j.movesSim && sim) continue; if (overlap(j.files || [], files)) continue
      wave.push(j); files.push(...(j.files || [])); lanes.add(j.lane); if (j.movesSim) sim = true }
    if (!wave.length) wave.push(ready[0])
    out.push(wave.map(j => j.id)); wave.forEach(j => done.add(j.id)); left = left.filter(j => !done.has(j.id))
  }
  return out }
const oldIdx = list => { const m = new Map(); oldWaves(list.filter(j => j.firstHour)).forEach((w, i) => w.forEach(id => m.set(id, i + 1))); return m }
const mergedJobs = rd('jobs-merged.json').jobs
const oldM = oldIdx(mergedJobs), oldV = oldIdx(jobs)

// ---- report ----
const KEY = ['render-frame.title-dwell-runner', 'F3-READINESS', 'engine.adventure-sim-budget', 'audio-save.save-physics-slice', 'F9-ONE-BRAIN', 'F8-PHYSICS-CONTACT', 'engine.phys-batched-pass', 'F2-GRID']
const keyRows = KEY.map(id => ({ id, old: oldM.get(id) ?? (oldV.has(id) ? oldV.get(id) + '*' : 'n/a'), new: waveOf.get(id), two: (fh2.findIndex(w => w.includes(id)) + 1) }))
const lanes = [...new Set(jobs.map(j => j.lane))]
const laneStats = lanes.map(l => { const ids = [...fhSet].filter(id => byId.get(id).lane === l)
  const hours = ids.reduce((s, id) => s + hrs(byId.get(id)), 0)
  const chain = ids.length ? Math.max(...ids.map(id => rem.get(id))) : 0 // longest dependency path (any lane) starting at a job of this lane
  const rk = [0, 1, 2, 3].map(r => ids.filter(id => rank.get(id) === r).length)
  return { lane: l, jobs: ids.length, hours, chain, rk } })
const fhHours = [...fhSet].reduce((s, id) => s + hrs(byId.get(id)), 0)
const critical = Math.max(...[...fhSet].map(id => rem.get(id)))
const simMoves = [...fhSet].filter(id => byId.get(id).movesSim).length
const one = j => `${j.id} | ${j.lane} | ${hrs(j)}h | ${j.priority || '-'}/r${rank.get(j.id)}${pulled.has(j.id) ? ' (pulled)' : ''} | ${j.title}`
const out = { generated: new Date().toISOString(), counts: { jobs: jobs.length, firstHour: fhSet.size, pulledIn: pulled.size, ext: extSet.size, externalDepsIgnored: [...external] },
  rankCounts: [0, 1, 2, 3].map(r => [...fhSet].filter(id => rank.get(id) === r).length), firstHourWaves: fh.length, firstHourWavesTwoSim: fh2.length, extWaves: ext.length,
  waves: [...fh, ...ext].map((w, i) => ({ wave: i + 1, ext: i >= fh.length, jobs: w })),
  jobs: Object.fromEntries(jobs.map(j => [j.id, { lane: j.lane, hours: hrs(j), priority: j.priority || null, rank: fhSet.has(j.id) ? rank.get(j.id) : null, pulledIn: pulled.has(j.id) || undefined, wave: waveOf.get(j.id), ext: !fhSet.has(j.id) }])),
  laneStats, keyRows }
fs.writeFileSync(path.join(here, 'waves-v2.json'), JSON.stringify(out, null, 1))
const md = `# Schedule v2 (reorder.mjs)

${jobs.length} jobs left (${landed.length} landed and dropped: ${landed.map(j => j.id + ' ' + j.landedIn).join(', ')}); building now: ${jobs.filter(j => j.status === 'building').map(j => j.id).join(', ')}; first hour ${fhSet.size} (${fhBase.length} marked + ${pulled.size} pulled in), EXT ${extSet.size}. Ranks 0/1/2/3: ${out.rankCounts.join('/')}. First-hour waves: **${fh.length}**; EXT waves: ${ext.length}.
Rules: one job per lane per wave, one movesSim per wave (${simMoves} movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): ${[...external].join(', ') || 'none'}.

## First 15 waves
${fh.slice(0, 15).map((w, i) => `**Wave ${i + 1}**\n${w.map(id => '- ' + one(byId.get(id))).join('\n')}`).join('\n\n')}

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
${keyRows.map(r => `| ${r.id} | ${r.old} | ${r.new} | ${r.two} |`).join('\n')}

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
${laneStats.map(s => `| ${s.lane} | ${s.jobs} | ${s.hours} | ${s.chain} | ${s.rk.join('/')} |`).join('\n')}

Total first-hour work ${fhHours}h; longest single dependency chain overall ${critical}h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
${pulled.size} non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): ${[...pulled].join(', ') || 'none'}.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **${fh.length}** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **${fh2.length}** waves.
`
fs.writeFileSync(path.join(here, 'schedule-v2.md'), md)
console.log(JSON.stringify({ fh: fh.length, fh2: fh2.length, ext: ext.length, pulled: pulled.size, ranks: out.rankCounts, keyRows, laneStats, first3: fh.slice(0, 3).map(w => w.map(id => byId.get(id).lane + ':' + id + ' (' + (byId.get(id).priority||'-') + ')')) }, null, 1))
