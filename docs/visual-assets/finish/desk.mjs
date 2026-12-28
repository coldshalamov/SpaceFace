// Director only. Quick receipts, with no game, network, credentials or new service.
// Run at repo root. See COVERAGE.md for the difference between evidence and a verdict.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = '.devshots/graphics-finish', file = root+'/desk.json';
const read = p => fs.readFileSync(p, 'utf8');
const json = p => JSON.parse(read(p));
const book = import.meta.dirname;
const say = console.log;
const must = (ok, why) => { if (!ok) throw Error(why); };
const hash = b => createHash('sha256').update(b).digest('hex');
const long = s => typeof s === 'string' && s.trim().length >= 12;
const today = () => new Date().toISOString();
const git = (...args) => execFileSync('git',args,{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
const head = () => git('rev-parse','HEAD').trim();
const chapters = ['COVERAGE','WORLD','FIGHT','PICTURE','FEEL','MOTION'];
const briefs = new Map();
for (const k of chapters) {
  const str = read(path.join(book,k+'.md')).replaceAll('\r','');
  const parts = str.split(/^## (?=[A-Z]\d\d · )/m).slice(1);
  for (const part of parts) {
    const id = part.slice(0,3);
    must(!briefs.has(id),'Duplicate '+id);
    briefs.set(id,{book:k,title:part.split('\n')[0],body:part.trimEnd()});
  }
}
const all = [];
for (const [prefix,n] of Object.entries({A:10,B:10,C:10,D:12,E:8,R:4})) {
  for (let i='ABC'.includes(prefix)?0:1;i<=n;i++) all.push(prefix+String(i).padStart(2,'0'));
}
must(briefs.size===all.length && all.every(k=>briefs.has(k)),'The handoff needs its complete, unique set of '+all.length+' briefs');
const help = [
  'next | brief ID [ID ...] | list | matrix [A|B|C] | freeze | check',
  'mark A|B|C p1-5,g3,g5-8 seen|scan|play "specific result" evidence...',
  'flag short-key "problem to resolve" | resolve short-key "what happened" evidence...',
  'close ID fixed|kept "what changed or why keep" "check and cost" evidence...',
  'For R01–R04 give a clip interval such as 00:12-00:38 in the result as well as the film and timing file.',
  'reopen ID "reason for another pass"',
].join('\n');

function run() {
  const [cmd='next', ...args] = process.argv.slice(2);
  if (cmd==='help' || cmd==='--help') return say(help);
  if (cmd==='brief') {
    must(args.length,help);
    for (const id of args) {
      const b=briefs.get(id);
      must(b,'Unknown brief '+id);
      say('\n'+b.book+'.md\n## '+b.body+'\n');
    }
    return;
  }
  if (cmd==='list') return all.forEach(k=>say(briefs.get(k).book,briefs.get(k).title));
  const state = fs.existsSync(file) ? json(file) : {version:1, marks:{A:{},B:{},C:{}}, orders:{}, flags:{}};
  must(state.version===1 && state.marks && state.flags && state.orders,'Incompatible desk. Preserve it before migrating.');
  const write = () => {
    fs.mkdirSync(root,{recursive:true});
    const tmp=file+'.'+process.pid;
    fs.writeFileSync(tmp,JSON.stringify(state,null,1)+'\n',{flag:'wx'});
    fs.renameSync(tmp,file);
  };
  const rev = () => ({at:today(),head:head()});
  const stamp = new Map();
  function witness(p) {
    const a = path.resolve(p);
    must(a!==path.resolve(file),'The desk cannot be its own evidence');
    if (!stamp.has(a)) {
      const st=fs.statSync(a);
      must(st.isFile() && st.size>0,'Need a nonempty file at '+a);
      // Stream with bounded storage, including for long movies.
      const fd=fs.openSync(a,'r'), h=createHash('sha256'), b=Buffer.allocUnsafe(128*1024);
      try { for (let n;(n=fs.readSync(fd,b,0,b.length,null))>0;) h.update(b.subarray(0,n)); }
      finally { fs.closeSync(fd); }
      stamp.set(a,{path:path.relative('.',a).replaceAll('\\','/'),bytes:st.size,sha:h.digest('hex')});
    }
    return stamp.get(a);
  }
  const evidence = list => {
    must(list.length,'Supply a file you inspected. Freeze it before reusing a capture path.');
    return [...new Set(list)].map(witness);
  };
  const valid = rec => {
    if (!rec?.proof?.length) return false;
    try {
      return rec.proof.every(p => fs.statSync(p.path).size===p.bytes &&
        (cmd==='next' || cmd==='matrix' || witness(p.path).sha===p.sha));
    } catch { return false; }
  };
  const id=args[0];
  if (cmd==='reopen') {
    must(briefs.has(id) && long(args[1]),help);
    state.orders[id]={...rev(),reopen:args[1]};
    say('Reopened',id); return write();
  }
  if (cmd==='flag' || cmd==='resolve') {
    must(/^[a-z0-9][a-z0-9_.-]*$/i.test(id||'') && !Object.hasOwn(Object.prototype,id) && long(args[1]),help);
    const previous=state.flags[id];
    if (cmd==='flag') state.flags[id]={...rev(),problem:args[1]};
    else {
      must(previous,'No open question '+id);
      state.flags[id]={...previous,...rev(),result:args[1],proof:evidence(args.slice(2))};
    }
    say(cmd,id); return write();
  }

  const missing=['scope','live'].filter(p=>!fs.existsSync(root+'/'+p+'.json'));
  if (missing.length) {
    say('Director first runs',missing.map(k=>'node docs/visual-assets/finish/'+(k==='live'?'sweep':k)+'.mjs').join(' then '));
    if (cmd==='next') return say('Read briefs E01 D07 A01 and issue scoped probes while the inventory runs.');
    throw Error('Missing current inventory');
  }
  const live=json(root+'/live.json'),scope=json(root+'/scope.json');
  must(live.schema==='pilot-sweep-1' && live.rows?.length && scope.roster && Object.keys(scope.groups||{}).length,'Invalid scope');
  if (cmd==='freeze') {
    if (state.opening) {
      must(valid(state.opening),'Opening files changed or missing. Restore the originals. Do not overwrite them.');
      return say('Reusing opening',state.opening.path);
    }
    must(!Object.keys(state.orders).length && Object.values(state.marks).every(m=>!Object.keys(m).length),
      'Work already recorded. Locate the original comparison before freezing another one.');
    must(live.rows.every(r=>r.sha256 && !r.error),'Repair the unreadable packages before freezing');
    const start=rev(), base=root+'/opening-'+start.at.replace(/[:.]/g,'-');
    fs.mkdirSync(base);
    const paths=['live','scope'].map(k=>{
      const dest=base+'/'+k+'.json';
      fs.copyFileSync(root+'/'+k+'.json',dest,fs.constants.COPYFILE_EXCL);
      return dest;
    });
    state.opening={...start,path:base,proof:evidence(paths)};
    write();
    return say('Opening frozen',base);
  }
  if (cmd==='mark' || cmd==='close') must(valid(state.opening),
    'Run desk.mjs freeze before the first edit, or restore the original opening files.');
  const pages=new Map(), groups=new Map(), stamps=new Map();
  for (const r of live.rows) {
    const key='p'+r.page;
    if (!pages.has(key)) pages.set(key,[]);
    pages.get(key).push(r);
  }
  for (const [k,rows] of pages)
    stamps.set(k,hash(JSON.stringify(rows.map(r=>[r.id,r.sha256]))));
  Object.entries(scope.groups).forEach(([name,g],i)=>{
    const key='g'+(i+1);
    groups.set(key,name+' '+g.count);
    stamps.set(key,hash(JSON.stringify([name,g])));
  });
  const invalid=live.rows.filter(r=>r.error || !r.sha256).map(r=>r.id);
  const edition=hash(live.edition+scope.roster);
  const keys=[...stamps.keys()];
  const lens=x=>{must(['A','B','C'].includes(x),'Choose lens A, B or C');return state.marks[x];};
  const missingFor=x=>keys.filter(k=>{
    const row=lens(x)[k];
    return row?.input!==stamps.get(k) || !valid(row) || (x==='A' && pages.has(k) &&
      row.kind==='scan' && pages.get(k).some(r=>!r.scope));
  });
  if (cmd==='matrix') {
    const lanes=id?[id]:['A','B','C'];
    const holes=lanes.map(x=>new Set(missingFor(x)));
    for (const key of keys) {
      const use=lanes.map((x,i)=>x+'='+(holes[i].has(key)?'open':lens(x)[key].kind));
      say(key,use.join(' '),groups.get(key) ?? pages.get(key).map(r=>r.id).join(' '));
    }
    return;
  }
  if (cmd==='mark') {
    const [which,ranges,kind,result,...proof]=args;
    const marks=lens(which), batch=new Set();
    must(['seen','scan','play'].includes(kind) && long(result),help);
    for (const range of ranges.split(',')) {
      const m=/^([pg])([1-9]\d*)(?:-([1-9]\d*))?$/.exec(range);
      must(m,'Unknown range '+range);
      const a=Number(m[2]), b=Number(m[3]||m[2]);
      must(a<=b && b<=keys.length,'Invalid range '+range);
      for (let i=a;i<=b;i++) {
        const k=m[1]+i;
        must(stamps.has(k),'No row '+k);
        must(!(which==='A' && kind==='scan' && pages.get(k)?.some(r=>!r.scope)),
          'Open the indexed images before marking an A page');
        batch.add(k);
      }
    }
    const rec={...rev(),result,kind,proof:evidence(proof)};
    for (const k of batch) marks[k]={...rec,input:stamps.get(k)};
    say('Recorded',which,batch.size,'slices',kind);return write();
  }
  // Fingerprint the shipped paths at route acceptance. Include uncommitted tracked
  // content and new source files. Never stage, clean, check out, boot or run tests.
  let runtime;
  function runtimeStamp() {
    if (runtime) return runtime;
    const zones=['src','assets','styles','vendor','index.html','package.json','package-lock.json','server.js'];
    const list=(...a)=>git(...a,'-z','--',...zones).split('\0').filter(Boolean);
    const staged=list('ls-files','--stage');
    const changed=new Set([...list('diff','--name-only'),...list('ls-files','--others','--exclude-standard')]);
    const pending=[...changed].sort().map(f=>[f,fs.existsSync(f)?witness(f).sha:null]);
    runtime=hash(JSON.stringify([staged,pending]));
    return runtime;
  }
  const flags=Object.entries(state.flags).filter(([,r])=>!r.result||!valid(r)).map(([k])=>k);
  const gaps=Object.fromEntries(['A','B','C'].map(k=>[k,missingFor(k)]));
  const first=all.filter(k=>!k.startsWith('R'));
  const routes=all.filter(k=>k.startsWith('R'));
  const lensStamp=x=>hash(JSON.stringify(keys.map(k=>lens(x)[k])));
  const predecessors=()=>hash(JSON.stringify([first.map(f=>state.orders[f]),state.flags]));
  const hasClip=s=>{
    const m=/\b(\d+):([0-5]\d(?:\.\d+)?)\s*[-–]\s*(\d+):([0-5]\d(?:\.\d+)?)\b/.exec(s);
    return m && Number(m[1])*60+Number(m[2]) < Number(m[3])*60+Number(m[4]);
  };
  function accepted(k) {
    const r=state.orders[k];
    if (!r || r.reopen || !['fixed','kept'].includes(r.outcome) || !valid(r)) return false;
    if (k.endsWith('00')) return !gaps[k[0]].length && r.edition===edition && r.lens===lensStamp(k[0]);
    if (k.startsWith('R')) return r.edition===edition && r.runtime===runtimeStamp() &&
      hasClip(r.result) && r.prerequisites===predecessors();
    return true;
  }
  const work=first.filter(k=>!accepted(k));
  const openingValid=valid(state.opening);
  const green=openingValid && !work.length && !flags.length && !invalid.length;
  const remaining=green ? routes.filter(k=>!accepted(k)) : routes;
  if (cmd==='close') {
    const [,outcome,result,cost,...paths]=args;
    must(briefs.has(id) && ['fixed','kept'].includes(outcome) && long(result) && long(cost),help);
    must(!accepted(id),'Already recorded. Reopen deliberately to change the decision.');
    const record={...rev(),outcome,result,cost,edition,proof:evidence(paths)};
    if (id.endsWith('00')) {
      must(!invalid.length,'Uninspected packages '+invalid.join(', '));
      must(!gaps[id[0]].length,'Missing or stale lens slices '+gaps[id[0]].join(', '));
      record.lens=lensStamp(id[0]);
    }
    if (routes.includes(id)) {
      must(green,'Finish open work, evidence and flags before final routes.');
      must(paths.some(p=>/\.(mp4|webm|mov|mkv)$/i.test(p)) && paths.some(p=>/\.(jsonl?|csv|log|trace)$/i.test(p)),
        'Route needs actual motion and a separate measured trace. Give the time range in the result.');
      must(hasClip(result),'Give a positive clip interval such as 00:12-00:38 in the result.');
      record.runtime=runtimeStamp();
      record.prerequisites=predecessors();
    }
    state.orders[id]=record;
    say('Recorded',id,outcome);return write();
  }
  must(cmd==='next' || cmd==='check',help);
  if (state.opening) say(openingValid?'Opening':'Restore the original opening',state.opening.path);
  else say('No opening yet. On a new run refresh scope and sweep, then run desk.mjs freeze before edits.');
  say(live.rows.length,'packages',pages.size,'pages',groups.size,'groups',live.edition.slice(0,12),scope.roster.slice(0,12));
  for (const x of ['A','B','C']) say(x,'slices',keys.length-gaps[x].length+'/'+keys.length,
    'need review',gaps[x].slice(0,9).join(' '),gaps[x].length>9?'...':'');
  if (invalid.length) say('Read errors',invalid.join(' '));
  if (flags.length) for (const k of flags) say('FLAG',k,state.flags[k].problem);
  for (const k of [...work,...remaining]) if (state.orders[k]) say(k,state.orders[k].reopen||'stale or invalidated evidence');
  say('Open work',work.join(' ')||'none');
  say(green?'Final routes':'Routes waiting for work',remaining.join(' ')||'none');
  say('Receipts current',all.length-work.length-remaining.length+'/'+all.length);
  const choices=['E01','D07','A01','C02','E02','E06','A02','E05','E03','A00','B00','C00',...work,...remaining];
  const todo=new Set(green?remaining:work);
  say('First open candidates',[...new Set(choices)].filter(k=>todo.has(k)).slice(0,6).join(' '));
  if (cmd==='check') {
    // Refresh on final check even when a user forgot to run the two inventories.
    // Keep live.json's delta when only the comparison baseline would change.
    function liveStamp(name) {
      const output=execFileSync(process.execPath,[path.join(book,name+'.mjs'),'--stamp'],{encoding:'utf8',windowsHide:true});
      return JSON.parse(output.trim().split('\n').at(-1));
    }
    const current=liveStamp('sweep'), currentScope=liveStamp('scope');
    must(current.edition===live.edition && current.roster===live.roster && currentScope.roster===scope.roster,
      'Inventory moved. Refresh scope and sweep, inspect the delta and re-mark changed slices.');
    if (!green || remaining.length) { say('INCOMPLETE. Continue the open work.'); process.exitCode=1; }
    else say('All receipts are present and match. The director still judges the actual shots, controls and remaining risk.');
  } else if (green && !remaining.length) say('Run check, then inspect the final evidence.');
}
try { run(); } catch (err) { console.error(err.message); process.exitCode=2; }
