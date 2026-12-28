// A sheet for one to six models at a time. Cache by actual inputs, including the viewer.
// Run sweep.mjs first. Leave the browser free for the director.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const range = /^(\d+)(?:-(\d+))?$/.exec(process.argv[2] || '');
const root = '.devshots/graphics-finish';
const inventory = JSON.parse(fs.readFileSync(root + '/live.json'));
const first = Number(range?.[1]), last = Number(range?.[2] ?? first);
if (!first || last < first || last > inventory.rows.at(-1).page || process.argv.length !== 3)
  throw Error('Choose a page or range such as 2 or 3-5 from sweep.mjs');
const viewer = fileURLToPath(new URL('./proof.mjs',import.meta.url));
const digest = data => createHash('sha256').update(data).digest('hex');
const version = digest(fs.readFileSync(viewer));
const folder = root + '/strips';
fs.mkdirSync(folder,{ recursive:true });
let made = 0, reused = 0, failures = 0;
for (let page=first; page<=last; page++) {
  const members = inventory.rows.filter(r=>r.page===page);
  for (let i=0; i<members.length; i+=6) {
    const batch = members.slice(i,i+6);
    for (const r of batch) {
      if (r.error || digest(fs.readFileSync(r.file)) !== r.sha256)
        throw Error('Refresh sweep before viewing ' + r.id);
    }
    const stamp = digest(JSON.stringify([version,...batch.map(r=>[r.id,r.sha256])])).slice(0,16);
    const base = folder + '/p' + page + (i ? 'b-' : 'a-') + stamp;
    const png = base + '.png', log = base + '.txt';
    if (fs.existsSync(log) && fs.existsSync(png) && fs.statSync(png).size > 0) {
      console.log('reused',png); reused++; continue;
    }
    const tmp = base + '-' + process.pid;
    const res = spawnSync(process.execPath,['--max-old-space-size=448',viewer,'--out='+tmp+'.png',
      ...batch.map(r=>r.file)],{encoding:'utf8', windowsHide:true});
    if (res.status !== 0) {
      failures++; console.error('Inspect separately:',batch.map(r=>r.id),res.error || res.stderr);
      continue;
    }
    // A promotion during a bake invalidates this batch. Never label a mixed batch complete.
    if (batch.some(r=>digest(fs.readFileSync(r.file)) !== r.sha256)) throw Error('Inputs moved. Refresh sweep.');
    fs.writeFileSync(tmp+'.txt',res.stdout.replaceAll(tmp+'.png',png));
    fs.renameSync(tmp+'.png',png);
    fs.renameSync(tmp+'.txt',log);
    console.log('made',png); made++;
  }
}
console.log({made,reused,failures,seconds:Number(process.uptime().toFixed(2))});
if (failures) process.exitCode=1;
