// Inputs are closed sets. No request field becomes a shell command.
import assert from 'node:assert/strict';

export const scenes = {};
for (const full of [false, true]) {
  const suffix = full ? '-detail' : '';
  scenes['adventure' + suffix] = { scene: 'adventure', crowd: 0, full };
  for (const wave of [6, 12, 20]) {
    for (const crowd of [0, 12, 20]) {
      scenes['wave' + wave + (crowd ? '-ships' + crowd : '') + suffix] =
        { scene: 'swarm' + wave, crowd, full };
    }
  }
}
export const suites = {
  quick: ['adventure', 'wave12', 'wave12-ships20'],
  sweep: Object.keys(scenes),
  replies: ['adventure', 'adventure-detail', 'wave12-ships20', 'wave12-ships20-detail'],
  blood: [100, 300, 500].map(n => 'blood' + n),
};
for (const id of suites.blood) scenes[id] = { scene: 'swarm20', crowd: 20, light: Number(id.slice(5)), full: false };
export const modes = {
  scan: { pairs: 1, warm: 180, steps: 300 },
  profile: { pairs: 1, warm: 180, steps: 300, tail: true },
  confirm: { pairs: 3, warm: 300, steps: 600 },
};
export function matrix({ base, candidates, cases, mode, axis, tests = [] }) {
  assert(Array.isArray(candidates) && candidates.length && Array.isArray(cases) && cases.length, 'Empty request');
  assert(Array.isArray(tests) && tests.length <= 8 && tests.every(file => typeof file === 'string' &&
    /^test\/(?:[\w-]+\/)*[\w.-]+\.(?:test|spec)\.mjs$/.test(file)), 'Expected up to eight existing test paths');
  if (axis) {
    assert(candidates.length===1 && Array.isArray(axis.values) && axis.values.length, 'Use one candidate and a numeric list');
    assert(/^src\/(?:[\w-]+\/)*[\w-]+\.js$/.test(axis.file) && /^[A-Z][A-Z0-9_]*$/.test(axis.name), 'Expected a source file and uppercase constant');
    assert(new Set(axis.values).size===axis.values.length && [axis.from,...axis.values].every(
      x=>Number.isFinite(x) && x>=0 && x<=1e7), 'Invalid tuning values');
  }
  assert((axis?.values.length ?? candidates.length) * cases.length <= 20, 'Maximum 20 comparisons');
  assert(new Set(candidates).size === candidates.length && new Set(cases).size === cases.length, 'Duplicate input');
  assert(Object.hasOwn(modes,mode), 'Expected scan, profile or confirm');
  for (const sha of [base,...candidates]) assert(typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha), 'Expected full commit SHA');
  return (axis?.values ?? candidates).flatMap((choice,i) => cases.map(id => {
    assert(typeof id === 'string' && Object.hasOwn(scenes,id), 'Unknown case ' + id);
    const row = { key: 'v' + (i+1) + '-' + id, id, base, candidate:axis ? candidates[0] : choice, mode };
    if(axis) { row.value=choice; row.original=axis.from; }
    return row;
  }));
}

export function tune(source, axis, value) {
  assert(axis.values.includes(value));
  const pattern=new RegExp('^((?:export )?const '+axis.name+'[ \\t]*=[ \\t]*)([0-9]+(?:\\.[0-9]+)?);','gm');
  const matches=[...source.matchAll(pattern)];
  assert(matches.length===1 && Number(matches[0][2])===axis.from, 'Expected one matching numeric constant at the pinned value');
  if(value===axis.from) return source;
  return source.replace(pattern,(_,prefix)=>prefix+value+';');
}

export function validate(row, run) {
  const { steps } = modes[row.mode], { crowd, light } = scenes[row.id];
  for (const k of ['meanMs','p95','p99','cpuMeanMs','measuredSimS']) assert(Number.isFinite(run[k]) && run[k] > 0, 'Missing ' + k);
  assert(run.ticks === steps && run.publication?.steps === steps &&
    run.publication.tableWrites === steps && run.publication.refused === 0, 'Incomplete steps or render publication');
  assert(run.measuredSimS >= steps / 60 * .95, 'Simulation time stalled');
  assert(run.hash && run.populationHash && run.audit?.travel > 0.01 && run.audit.alive, 'Missing fingerprint or inactive pilot');
  assert(run.audit.shots > 0, 'No projectile activity');
  if (crowd) assert(run.crowd?.requested === crowd && run.crowd.effective === crowd &&
      run.crowd.meanAiShips >= crowd * .95, 'Requested crowd not sustained');
  if (light) assert(run.crowd?.light?.least >= light, 'Blood population missing');
  if (row.mode === 'profile') assert(run.tail?.ticks === steps, 'Missing system profile');
}

const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length / 2)];
const round = n => Math.round(n * 100) / 100;
export function score(row, samples) {
  const { pairs } = modes[row.mode];
  assert(samples.length === pairs * 2, 'Incomplete measurement');
  const fingerprint = r => JSON.stringify([r.hash,r.populationHash,r.audit,r.run,r.physics?.backend,r.ticks,r.measuredSimS]);
  const sides = { base:[], candidate:[] };
  for (const [i,s] of samples.entries()) {
    const side = [0,3].includes(i%4) ? 'base' : 'candidate';
    assert(s.side === side && s.sha === row[side], 'Wrong revision or order');
    validate(row,s.run);
    sides[side].push(s.run);
  }
  const a=sides.base, b=sides.candidate;
  const med = (runs,key) => median(runs.map(r=>r[key]));
  const changes = key => b.map((r,i)=>round(100*(r[key]/a[i][key]-1)));
  const p95=changes('p95'), cpu=changes('cpuMeanMs');
  const moved = new Set(samples.map(s=>fingerprint(s.run))).size !== 1;
  let verdict = 'screen';
  if (moved) verdict = 'diverged';
  else if (row.mode === 'profile') verdict = 'profile';
  else if (row.base === row.candidate && row.value===row.original) verdict = 'control';
  else if (pairs > 1) {
    // Triage only. A threshold is not a statistical confidence interval.
    verdict = p95.every(x=>x <= -5) && median(cpu) < 0 && median(changes('p99')) <= 5 ? 'promising'
      : p95.every(x=>x >= 5) && median(cpu) > 0 ? 'slower' : 'mixed';
  }
  const mean = (runs,key) => median(runs.map(r=>r.replyClocks?.[key]?.mean ?? 0));
  const profile = Object.entries(b[0].tail?.systems || {}).map(([id,v])=>({
    id, p95:v.p95, delta:round(v.p95-a[0].tail.systems[id].p95),
  })).sort((x,y)=>y.p95-x.p95).slice(0,5);
  return { ...row, verdict, p95, cpu, p95Delta:median(p95), cpuDelta:median(cpu),
    before:med(a,'p95'), after:med(b,'p95'), p99:med(b,'p99'),
    step:mean(b,'stepsMs'), pack:mean(b,'packMs'), tail:mean(b,'tailMs'),
    packDelta:round(mean(b,'packMs') - mean(a,'packMs')),
    over:round(100*med(b,'over16')/med(b,'ticks')), ships:med(b,'shipsMean'), profile };
}

// Controls estimate noise for this particular scene, never across machines.
// Screens only shortlist repeat candidates. Never elect a winner from a sweep.
export function shortlist(rows) {
  const lines=[];
  for(const id of new Set(rows.map(r=>r.id))) {
    const group=rows.filter(r=>r.id===id);
    const control=group.find(r=>r.verdict==='control');
    const band=Math.max(5,Math.abs(control?.p95Delta ?? 0));
    const best=group.filter(r=>['screen','promising'].includes(r.verdict) &&
        r.p95Delta < -band && r.cpuDelta < 0).sort((a,b)=>a.p95Delta-b.p95Delta).slice(0,3);
    const note=control ? 'control '+control.p95Delta+'%' : 'no control';
    const verdict=best.length ? 'recheck '+best.map(r=>r.key).join(', ') : 'no clear lead';
    lines.push(id+' · '+note+' · '+verdict);
  }
  return lines;
}
