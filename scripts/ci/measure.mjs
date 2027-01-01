#!/usr/bin/env node
// Optional GitHub comparison board. Only the validated request leaves this checkout.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import { matrix, suites, scenes, shortlist } from './board/model.mjs';
import { branch, gh, resolvePublic, submit } from './board/submit.mjs';
import { confirmation, handoffs } from './board/follow.mjs';

const usage = `node scripts/ci/measure.mjs commands
  tune <published-ref> <src/path.js:CONSTANT=original> <value,value,...> [cases]
  compare <published-base> <published-candidate,...> [cases]
  refine <run-id> <value,value,...> [cases]
  read [run-id or request commit]
  pending
  confirm <scan-id> [--preview]
  close <request-sha> kept|rejected|superseded <receipt>
  list
Use --owner=name --job=ID to assign a handoff. Unassigned requests return to the director.
Cases are quick, sweep, replies, blood, or comma-separated scene IDs.
Flags: --mode=scan|profile|confirm --tests=test/a.test.mjs,test/b.test.mjs --preview
One job per variant per case, up to 20 total. Default tune case is wave12-ships20.
Only the QA branch receives a request. Never submits a local game commit.`;

function numbers(raw) {
  assert(/^(?:\d+(?:\.\d+)?)(?:,\d+(?:\.\d+)?)*$/.test(raw),'Use comma-separated decimal numbers');
  return raw.split(',').map(Number);
}

export function request(args,lookup,prior) {
  const [op,a,b,c,d,...extras]=args.filter(x=>!x.startsWith('--'));
  const flags=args.filter(x=>x.startsWith('--'));
  assert(!extras.length && flags.every(x=>/^--(mode|tests)=.+$/.test(x)||x==='--preview'),usage);
  const option=key=>flags.find(x=>x.startsWith('--'+key+'='))?.slice(key.length+3);
  const cases=raw=>Object.hasOwn(suites,raw)?suites[raw]:raw.split(',');
  const mode=option('mode')||'scan', tests=option('tests')?.split(',')??prior?.tests??[];
  let req;
  if(op==='refine') {
    assert(prior?.axis && b && !d, 'Expected a tuning run ID and a new list of values');
    req={...prior,tests,mode,cases:c?cases(c):prior.cases,axis:{...prior.axis,values:numbers(b)}};
  } else if(op==='tune') {
    const m=/^([^:]+):([A-Z][A-Z0-9_]*)=(\d+(?:\.\d+)?)$/.exec(b);
    assert(m && a && c,usage);
    const base=lookup(a);
    req={base,candidates:[base],cases:cases(d||'wave12-ships20'),mode,tests,
      axis:{file:m[1],name:m[2],from:Number(m[3]),values:numbers(c)}};
  } else {
    assert(op==='compare'&&a&&b&&!d,usage);
    req={base:lookup(a),candidates:b.split(',').map(lookup),cases:cases(c||'quick'),mode,tests};
  }
  matrix(req);
  return req;
}

function getRun(id) {
  if (/^[a-f0-9]{40}$/.test(id)) {
    const items=JSON.parse(gh('run','list','--branch',branch,'--commit',id,'--json','databaseId'));
    assert(items.length,'Request is not listed yet. Retry in a moment.');
    id=String(items[0].databaseId);
  }
  assert(/^\d+$/.test(id),'Expected a GitHub run ID or full QA request SHA');
  const run=JSON.parse(gh('run','view',id,'--json','headBranch,status,conclusion,url,jobs'));
  assert.equal(run.headBranch,branch);
  const done=run.jobs.filter(j=>j.status==='completed').length;
  console.log(run.url,run.conclusion||run.status,done+'/'+run.jobs.length+' jobs finished');
  if(run.status!=='completed')return;
  const dir=mkdtempSync(join(tmpdir(),'spaceface-board-'));
  try {
    gh('run','download',id,'--name','board','--dir',dir);
    return JSON.parse(readFileSync(join(dir,'board.json'),'utf8'));
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

function readBoard({req,report}) {
  console.log(req.mode,'base',req.base,'candidates',req.candidates.join(', '));
  if(req.axis)console.log(req.axis.file,req.axis.name,'original',req.axis.from);
  console.log('case / setting / verdict / worker p95 ms / delta / CPU delta / p99 ms / steps >16.7 ms');
  for(const r of report) {
    const fields=r.error ? [r.error] : [r.before+' -> '+r.after,
      ...(r.verdict==='diverged'?['unmatched workload']:[r.p95Delta+'%',r.cpuDelta+'%']),r.p99,r.over+'%'];
    console.log(r.key,r.value??'',r.verdict,...fields);
    if(r.profile?.length) console.log('  profile',r.profile.map(p=>p.id+' '+p.p95+' ('+p.delta+')').join(', '));
    for(const p of r.cpuSites?.slice(0,6) || []) console.log('  CPU self',p.percent+'%',p.site);
    if(req.mode==='confirm'&&r.p95)console.log('  pair changes',r.p95.join(', '));
  }
  if(req.mode!=='profile')console.log(shortlist(report).join('\n'));
  if(report.some(r=>['diverged','incomplete'].includes(r.verdict)))process.exitCode=1;
}

function main(args) {
  const [op,id]=args;
  if(!op||op==='--help')return console.log(usage);
  if(op==='pending') {
    const rows=handoffs().pending();
    if(!rows.length) console.log('No outstanding local measurement handoffs.');
    for(const r of rows) console.log(r.created,r.owner,r.job,r.mode,r.axis??'compare',
      r.cases.join(','),'base',r.base,'\n  node scripts/ci/measure.mjs read '+r.id);
    return;
  }
  if(op==='close') return handoffs().close(id,args[2],args.slice(3).join(' '));
  if(op==='list')return console.log(usage+'\n'+Object.keys(scenes).join(', '));
  if(op==='read'&&!id) return console.log(gh('run','list','--branch',branch,'--limit','8',
    '--json','databaseId,displayTitle,status,conclusion','--jq','.[]|[.databaseId,.displayTitle,.status,.conclusion]|@tsv'));
  if(op==='read') {
    const data=getRun(id);
    if(data)readBoard(data);
    else process.exitCode=2;
    return;
  }
  const owner=args.find(x=>x.startsWith('--owner='))?.slice(8);
  const job=args.find(x=>x.startsWith('--job='))?.slice(6);
  if(owner!==undefined || job!==undefined) {
    assert([owner,job].every(x=>x && /^[\w.-]{1,80}$/.test(x)), 'Supply both --owner=name and --job=ID');
    args=args.filter(x=>!/^--(owner|job)=/.test(x));
  }
  const prior=['refine','confirm'].includes(op)?getRun(id):null;
  const preview=args.includes('--preview');
  if(op==='confirm') assert(args.length===(preview?3:2) && args[1]===id,usage);
  const req=op==='confirm'?confirmation(prior??assert.fail('Scan still running')):
    request(args,ref=>preview&&/^[a-f0-9]{40}$/.test(ref)?ref:resolvePublic(ref),prior?.req);
  if(!req)return console.log('No clear cross-scene lead. Keep the control. No jobs submitted.');
  console.log(JSON.stringify(req),matrix(req).length+' comparison jobs');
  if(preview)return;
  if(op==='confirm')assert(owner && job, 'Give the confirmation an --owner=name and --job=ID');
  const sha=submit(req);
  console.log('node scripts/ci/measure.mjs read '+sha);
  handoffs().record(sha,req,owner??'director',job??req.axis?.name??op);
}
if(process.argv[1] && resolve(process.argv[1])===import.meta.filename) {
  try {main(process.argv.slice(2));}
  catch(e){console.error(String(e.message).slice(0,750));process.exitCode=1;}
}
