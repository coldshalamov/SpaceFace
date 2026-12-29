// Two independent full source checkouts. Both execute the same instrumented
// driver. No production module, replay reference or player profile is modified.
import { readFileSync, writeFileSync, appendFileSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { matrix, modes, scenes, score, tune, shortlist } from './model.mjs';
import assert from 'node:assert/strict';

const read = path => JSON.parse(readFileSync(path,'utf8'));
export function driver(text) {
  const inject = (anchor, replacement) => {
    assert(text.split(anchor).length === 2,'Unsupported bench version at ' + anchor.slice(0,48));
    text=text.replace(anchor,()=>replacement);
  };
  // Earlier versions sent keydown without the pressed field.
  text=text.replace('d: { type, code, key: code.replace', "d: { type, code, pressed: type === 'keydown', key: code.replace");
  assert(text.includes("pressed: type === 'keydown'"),'Unrecognized input driver');
  inject('if (SOURCE_ARM) {\n        const fullCensus', 'if (HASH) {\n        const fullCensus');
  inject('const times = [];\n    // Process CPU', `let prev, travel=0, shots=0;
    lane.host.bus.on('entity:spawned', ({entity}) => { if (entity?.type === 'projectile') shots++; });
    const times = [];
    // Process CPU`);
  inject('times.push(dt);\n        cpuTimes.push', `const pos = player()?.pos;
        if (pos && prev) travel += Math.hypot(pos.x-prev[0],pos.z-prev[1]);
        if (pos) prev=[pos.x,pos.z];
        times.push(dt);
        cpuTimes.push`);
  inject('out.ticks = times.length;', `out.audit = { travel: Math.round(travel*1000)/1000, shots, alive: !!player()?.alive };
    out.ticks = times.length;`);
  return text;
}

// Run one script byte for byte in both disposable trees. A newer candidate
// may add a benchmark mode (e.g. light enemies) that the base never had.
// Profiles depend on matching instrumentation and light fixtures on both rigs.
export function pairedDriver(base,candidate,{light,tail}={}) {
  const code=driver(base);
  const same=code===driver(candidate);
  if (light) assert(code.includes('lightHeld'), 'No Blood support in the base driver');
  if (light || tail) assert(same, 'Profiles and light fixtures need matching benchmark versions');
  return {code,same};
}

function runCase(row,{axis,tests=[]}) {
  const samples=[];
  const packet={ row, samples, cpu:cpus()[0]?.model, node:process.version };
  const file='result.json';
  try {
    const config=scenes[row.id], budget=modes[row.mode];
    const arms=['base','candidate'];
    for (const cwd of arms) {
      assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim(),row[cwd]);
    }
    const source=cwd=>readFileSync(cwd+'/scripts/bench-sim-fight.mjs','utf8');
    const {code,same}=pairedDriver(source('base'),source('candidate'),{light:config.light,tail:budget.tail});
    packet.driver=row.base;
    if (!same) console.log('Using the base benchmark for both arms',row.base);
    for (const cwd of arms) {
      writeFileSync(cwd+'/scripts/.measure-worker.mjs',code,{flag:'wx'});
    }
    if(axis) {
      const file=resolve('candidate',axis.file);
      assert.equal(realpathSync(file),file,'Refuse symlink');
      writeFileSync(file,tune(readFileSync(file,'utf8'),axis,row.value));
    }
    if(tests.length) {
      execFileSync(process.execPath,['--test','--test-concurrency=1',...tests],
        {cwd:'candidate',stdio:'inherit',timeout:180000,env:{...process.env,SPACEFACE_PLAYER_STORE_DIR:''}});
      packet.passed=tests;
    }
    const flags=['--scene='+config.scene,'--crowd='+config.crowd,'--warm='+budget.warm,
      '--steps='+budget.steps,'--hash','--out=.devshots/board.json'];
    if (config.light) flags.push('--light='+config.light);
    if (config.full) flags.push('--full-replies');
    if (budget.tail) flags.push('--tail');
    for(let n=0;n<budget.pairs;n++) {
      for(const side of n%2 ? ['candidate','base'] : ['base','candidate']) {
        console.log(row.key, n+1, side, row[side]);
        execFileSync(process.execPath,['scripts/.measure-worker.mjs',...flags],{cwd:side,stdio:'inherit',
          timeout:300000, env:{...process.env,SPACEFACE_PLAYER_STORE_DIR:''}});
        const [run]=read(side+'/.devshots/board.json');
        samples.push({side,sha:row[side],run});
      }
    }
    const result=score(row,samples);
    console.log(JSON.stringify(result));
    if(result.verdict==='diverged') process.exitCode=1;
  } catch(e) {
    packet.error=String(e.message).split('\n')[0].slice(0,240);
    console.error(e);
    process.exitCode=1;
  } finally { writeFileSync(file,JSON.stringify(packet)); }
}

export function collect(req, load) {
  return matrix(req).map(row=>{
    try {
      const p=load(row);
      assert.deepEqual(p.row,row);
      if(p.error) throw Error(p.error);
      if(req.tests?.length) assert.deepEqual(p.passed,req.tests,'Missing focused test results');
      return score(row,p.samples);
    } catch(e) {
      return {...row,verdict:'incomplete',error:String(e.message).split('\n')[0].slice(0,200)};
    }
  });
}
export function markdown(req,rows) {
  const lines=['## SpaceFace · simulation worker · '+req.mode,'',
    'Base `'+req.base+'`', ...req.candidates.map((sha,i)=>'  \n'+(req.axis?'Candidate':'V'+(i+1))+' `'+sha+'`'),'',
    req.axis ? '`'+req.axis.file+'` · '+req.axis.name+' from '+req.axis.from+' · '+req.axis.values.map((v,i)=>'v'+(i+1)+'='+v).join(' · ') : '','',
    'Compare changes **within each row**. Times in ms. Negative changes are cheaper. Each row has its own machine. No GPU, displayed FPS or save acceptance is measured.','',
    '| Case | Verdict | p95 before → after | Δ p95 | Δ CPU | p99 | >16.7 ms | Step / pack / tail means | Ships |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|'];
  for(const r of rows) {
    if(r.error) lines.push('| '+r.key+' | incomplete | — | — | — | — | — | — | — |');
    else lines.push('| '+[r.key,r.verdict,r.before+' → '+r.after,r.verdict==='diverged'?'—':r.p95Delta+'%',
      r.verdict==='diverged'?'—':r.cpuDelta+'%',r.p99,r.over+'%',r.step+' / '+r.pack+' / '+r.tail,r.ships].join(' | ')+' |');
  }
  lines.push('','A screen suggests where to look. Confirm with three alternating pairs. A control compares a commit with itself. Diverged or incomplete cases cannot rank. Profiles add overhead.','');
  if(req.tests?.length) lines.push('Required candidate tests · '+req.tests.join(', '),'');
  if(req.mode!=='profile') lines.push(...shortlist(rows).map(s=>'- '+s),'');
  for(const r of rows) {
    if(r.error) lines.push('- '+r.key+' · '+r.error.replace(/[^a-zA-Z0-9 _.,:()/-]/g,' '));
    if(r.profile?.length) lines.push('- '+r.key+' · subsystem p95 (change) · '+r.profile.map(p=>p.id+' '+p.p95+' ('+p.delta+')').join(', '));
    if(req.mode==='confirm' && r.p95) lines.push('- '+r.key+' · pair changes '+r.p95.join('%, ')+'%');
  }
  return lines.join('\n')+'\n';
}

if (process.argv[1] && resolve(process.argv[1])===import.meta.filename) {
  const req=read('measurement.json'), rows=matrix(req);
  switch(process.argv[2]) {
    case 'matrix': appendFileSync(process.env.GITHUB_OUTPUT,'jobs='+JSON.stringify({include:rows})+'\n');break;
    case 'run': runCase(rows.find(r=>r.key===process.argv[3]),req);break;
    case 'report': {
      const report=collect(req,r=>read('results/'+r.key+'/result.json'));
      const output=markdown(req,report);
      writeFileSync('board.json',JSON.stringify({req,report},null,2));
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,output);
      console.log(output);
      if(report.some(r=>['diverged','incomplete'].includes(r.verdict))) process.exitCode=1;
      break;
    }
    default: throw Error('Expected matrix, run or report');
  }
}
