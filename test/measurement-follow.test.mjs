import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confirmation, handoffs } from '../scripts/ci/board/follow.mjs';
import { matrix } from '../scripts/ci/board/model.mjs';

const base = 'a'.repeat(40);
const req = {base, candidates:[base], cases:['wave12','adventure'], mode:'scan',
  tests:['test/spatial-hash-coherence.test.mjs'],
  axis:{file:'src/core/spatialQuery.js',name:'MAX_RELOCATED_ROWS',from:8,values:[8,4,6,10,12,14]}};
const rows = () => matrix(req).map(r => ({...r,verdict:r.value===8?'control':'screen',
  p95Delta:r.value===8?6:-r.value, cpuDelta:-3}));

test('confirmation preserves the pinned workload and control, cuts noise and cross-scene losses',()=>{
  const report=rows();
  assert.deepEqual(confirmation({req,report}),{...req,mode:'confirm',axis:{...req.axis,values:[8,14,12,10]}});
  report.find(r=>r.value===14 && r.id==='adventure').cpuDelta=9;
  assert.deepEqual(confirmation({req,report}).axis.values,[8,12,10]);
  for(const r of report)r.p95Delta=-4;
  assert.equal(confirmation({req,report}),null);
});

test('a partial, divergent, mismatched or uncontrolled report cannot advance',()=>{
  for(const change of [r=>r.pop(),r=>r[1].verdict='diverged',r=>r[0].base='wrong',r=>r[1].cpuDelta=NaN]){
    const report=rows();
    change(report);
    assert.throws(()=>confirmation({req,report}));
  }
  const uncontrolled={...req,axis:{...req.axis,values:[4]}};
  const report=matrix(uncontrolled).map(r=>({...r,verdict:'screen',p95Delta:-10,cpuDelta:-3}));
  assert.throws(()=>confirmation({req:uncontrolled,report}),/original/);
});

test('shared local queue survives another builder and requires a decision receipt',t=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-handoff-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const q=handoffs(dir);
  q.record(base,req,'pilot','DRAW');
  assert.equal(handoffs(dir).pending()[0].owner,'pilot');
  assert.throws(()=>q.close(base,'kept',''));
  assert.throws(()=>q.close('../other','rejected','run 123456'));
  q.close(base,'rejected','run 123456');
  assert.deepEqual(q.pending(),[]);
});
