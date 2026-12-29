import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matrix,suites,score,tune,shortlist} from '../scripts/ci/board/model.mjs';
import {collect,cpuSites,driver,markdown,pairedDriver} from '../scripts/ci/board/run.mjs';
import {request} from '../scripts/ci/measure.mjs';

const req={base:'a'.repeat(40), candidates:['b'.repeat(40)],cases:['adventure'],mode:'confirm'};
const row=matrix(req)[0];
function samples(){
  return ['base','candidate','candidate','base','base','candidate'].map(side=>({side,sha:row[side],
    run:{ticks:600,measuredSimS:10,meanMs:10,cpuMeanMs:side==='base'?11:9,
      p95:side==='base'?20:16,p99:23,over16:5,shipsMean:6,hash:'pose',populationHash:'pop',
      audit:{travel:70,alive:true,shots:15},publication:{steps:600,tableWrites:600,refused:0}}}));
}
const axis={file:'src/core/spatialQuery.js',name:'MAX_RELOCATED_ROWS',from:8,values:[4,8,12]};
test('documented sweep and refinement pin the original game and focused tests',()=>{
  const lookup=name=>{assert.equal(name,'master');return req.base;};
  const initial=request(['tune','master','src/core/spatialQuery.js:MAX_RELOCATED_ROWS=8',
    '2,4,6,8,10,12,16,20,24,32','wave12-ships20','--tests=test/spatial-hash-coherence.test.mjs'],lookup);
  assert.equal(matrix(initial).length,10);
  assert.equal(matrix(initial)[3].value,8);
  const repeat=request(['refine','123','4,6,8','wave12-ships20,adventure','--mode=confirm'],null,initial);
  assert.deepEqual(repeat.tests,initial.tests);
  assert.deepEqual(repeat.candidates,[req.base]);
  assert.equal(repeat.base,initial.base);
  assert.equal(matrix(repeat).length,6);
  assert.equal(repeat.mode,'confirm');
  assert.throws(()=>request(['tune','master','src/core/a.js:C=1','1,,3'],lookup));
  assert.throws(()=>request(['compare','master','master','quick','--unrecognized'],lookup));
});
test('the GitHub configuration allows only explicit QA submissions and no write permission',()=>{
  const yml=readFileSync(new URL('../scripts/ci/board/measure.yml',import.meta.url),'utf8');
  assert.match(yml,/push:\s+branches: \[qa\/measurement-board\]/);
  assert.match(yml,/permissions:\s+contents: read/);
  assert.doesNotMatch(yml,/contents: write|secrets\.|pull_request_target|self-hosted/);
});
test('profiling counts self samples across stacks and never instruments timing comparisons',()=>{
  const hit=(url,functionName,hitCount)=>({callFrame:{url,functionName,lineNumber:8},hitCount});
  const root='file:///home/runner/work/SpaceFace/SpaceFace/candidate/';
  const game=hit(root+'src/core/physics.js','step',3);
  assert.deepEqual(cpuSites([game,game,hit('','(idle)',90),hit('','(garbage collector)',1),
    hit('node:internal','overhead',3)]),[
    {site:'src/core/physics.js:9 step',hits:6,percent:60},
    {site:'v8 (garbage collector)',hits:1,percent:10},
  ]);
  const base=readFileSync(new URL('../scripts/bench-sim-fight.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(driver(base),/cpuSession/);
  const {code}=pairedDriver(base,base,{tail:true});
  assert.match(code,/if \(i === WARM\) \{\s+await cpuSession\.post\('Profiler.start'\)/);
  assert.ok(code.indexOf('Profiler.stop')>code.indexOf('times.push(dt)'));
});
test('twenty workloads or ten configurations twice, no arbitrary commands or traversal',()=>{
  assert.equal(matrix({...req,cases:suites.sweep}).length,20);
  assert.equal(matrix({...req,cases:['adventure','wave12'],axis:{...axis,values:Array.from({length:10},(_,i)=>i)}}).length,20);
  for(const patch of [{base:'HEAD'}, {cases:['__proto__']},{cases:suites.sweep,axis},{axis:{...axis,file:'src/../foo.js'}},
      {axis:{...axis,name:'X;exit'}},{axis:{...axis,values:['4']}}]) assert.throws(()=>matrix({...req,...patch}));
});
test('a tuning patch only changes one known value in a disposable checkout',()=>{
  const line='const MAX_RELOCATED_ROWS = 8;';
  assert.equal(tune(line,axis,4),'const MAX_RELOCATED_ROWS = 4;');
  assert.equal(tune(line,axis,8),line);
  for(const bad of [line+'\n'+line,line.replace('8','9'),line.replace('8','8+1')]) assert.throws(()=>tune(bad,axis,4));
});
test('production bench instrumentation requires explicit input and full population evidence',()=>{
  const text=readFileSync(new URL('../scripts/bench-sim-fight.mjs',import.meta.url),'utf8');
  const normalized=driver(text);
  assert.match(normalized,/pressed: type === 'keydown'/);
  assert.match(normalized,/out.audit/);
  assert.throws(()=>driver(''));
});
test('both ordinary runs use the base driver even across a new benchmark version',()=>{
  const base=readFileSync(new URL('../scripts/bench-sim-fight.mjs',import.meta.url),'utf8');
  const newer=base+'\n// different benchmark version';
  assert.deepEqual(pairedDriver(base,newer),{code:driver(base),same:false});
  assert.equal(pairedDriver(base,base,{light:500,tail:true}).same,true);
  assert.throws(()=>pairedDriver(base,newer,{light:100}),/matching/);
  assert.throws(()=>pairedDriver(base,newer,{tail:true}),/matching/);
  assert.throws(()=>pairedDriver(base,''));
});
test('screening, reversed order, ambiguous runs and self-controls cannot manufacture a win',()=>{
  const s=samples();
  assert.equal(score(row,s).verdict,'promising');
  assert.equal(score({...row,mode:'scan'},s.slice(0,2).map(x=>({...x,run:{...x.run,ticks:300,measuredSimS:5,publication:{steps:300,tableWrites:300,refused:0}}}))).verdict,'screen');
  s[2].run.p95=21;
  assert.equal(score(row,s).verdict,'mixed');
  assert.equal(score({...row,candidate:row.base},samples().map(s=>({...s,sha:row.base}))).verdict,'control');
  assert.throws(()=>score(row,s.reverse()));
});
test('missing rows, failed publication, missing activity, undersized Blood crowd and different gameplay fail closed',()=>{
  for(const key of ['hash','populationHash']) {
    const s=samples();s[1].run[key]='changed';
    assert.equal(score(row,s).verdict,'diverged');
  }
  for (const edit of [s=>s.pop(),s=>s[0].run.audit.shots=0,s=>s[0].run.audit.travel=0,
    s=>s[0].run.measuredSimS=0,s=>s[1].run.publication.tableWrites--]) {
    const s=samples();edit(s);assert.throws(()=>score(row,s));
  }
  assert.throws(()=>score({...row,id:'blood500'},samples()));
  const report=collect(req,()=>{throw Error('missing')});
  assert.equal(report[0].verdict,'incomplete');
  assert.match(markdown(req,report),/missing/);
});
test('candidate tests are explicit and cannot be omitted from the result',()=>{
  const tests=['test/spatial-hash-coherence.test.mjs'];
  const load=()=>({row,samples:samples()});
  assert.equal(collect({...req,tests},load)[0].verdict,'incomplete');
  assert.equal(collect({...req,tests},()=>({...load(),passed:tests}))[0].verdict,'promising');
  for(const name of ['../run.mjs','test/../x.test.mjs','--help','test/a.test.mjs;hi']) {
    assert.throws(()=>matrix({...req,tests:[name]}));
  }
});
test('a noisy control and changed behavior both exclude apparent winners',()=>{
  const r=score(row,samples());
  const list=shortlist([{...r,verdict:'control',p95Delta:-24},r,{...r,verdict:'diverged',p95Delta:-55}]);
  assert.match(list[0],/no clear lead/);
  assert.match(shortlist([r])[0],/recheck v1-adventure/);
});
