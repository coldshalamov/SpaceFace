// Local handoff across builders. Only measure.mjs submits requests to the QA branch.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { matrix } from './model.mjs';

export function confirmation({req, report}) {
  assert(req.mode === 'scan' && req.axis && req.candidates[0] === req.base, 'Expected a numeric scan');
  const expected = matrix(req);
  assert.equal(report.length, expected.length, 'Partial report');
  const byKey = new Map(report.map(r => [r.key, r]));
  for (const row of expected) {
    const r = byKey.get(row.key);
    assert(r && Object.entries(row).every(([k,v]) => r[k] === v), 'Missing or mismatched comparison');
    assert(!r.error && r.verdict === (row.value === row.original ? 'control' : 'screen') &&
      [r.p95Delta,r.cpuDelta].every(Number.isFinite), 'Incomplete or divergent comparison');
  }
  const {from, values} = req.axis;
  assert(values.includes(from), 'Repeat the scan with the original setting as control');
  const band = new Map(report.filter(r => r.value === from).map(r => [r.id, Math.max(5, Math.abs(r.p95Delta))]));
  // Require a lead in one scene and no clear loss in a second. Preserve every case and test.
  const leads = values.filter(v => v !== from).map(value => {
    const rows = report.filter(r => r.value === value);
    if (rows.some(r => r.p95Delta > band.get(r.id) || r.cpuDelta > 5)) return null;
    const gains = rows.filter(r => r.p95Delta < -band.get(r.id) && r.cpuDelta < 0);
    return gains.length ? {value, delta: Math.min(...gains.map(r => r.p95Delta))} : null;
  }).filter(Boolean).sort((a,b) => a.delta - b.delta).slice(0,3);
  if (!leads.length) return null;
  const next = {...req, mode:'confirm', axis:{...req.axis, values:[from,...leads.map(r => r.value)]}};
  matrix(next);
  return next;
}

export function handoffs(dir = execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],
  {encoding:'utf8'}).trim() + '/sf-measurements') {
  const path = id => {
    assert(/^[a-f0-9]{40}$/.test(id), 'Use the full QA request SHA');
    return join(dir,id+'.json');
  };
  return {
    record(id, req, owner, job) {
      const file = path(id);
      mkdirSync(dir,{recursive:true});
      writeFileSync(file,JSON.stringify({id,owner,job,base:req.base,mode:req.mode,
        cases:req.cases,axis:req.axis?.name,created:new Date().toISOString()}),{flag:'wx'});
    },
    pending() {
      return existsSync(dir) ? readdirSync(dir).filter(f => /^[a-f0-9]{40}\.json$/.test(f) && !existsSync(join(dir,f+'.closed')))
        .map(f => JSON.parse(readFileSync(join(dir,f),'utf8'))).sort((a,b)=>a.created.localeCompare(b.created)) : [];
    },
    close(id, verdict, receipt) {
      assert(['kept','rejected','superseded'].includes(verdict) && receipt?.trim().length >= 8,
        'Give kept, rejected or superseded and a durable evidence reference');
      const file = path(id);
      const row = JSON.parse(readFileSync(file,'utf8'));
      writeFileSync(file+'.closed',JSON.stringify({...row,verdict,receipt,closed:new Date().toISOString()}),{flag:'wx'});
      unlinkSync(file);
    }
  };
}
