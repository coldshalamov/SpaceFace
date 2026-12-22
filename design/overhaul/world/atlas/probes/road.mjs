// How much of a gate-to-dock leg has nothing authored in view. Add: 1 show moved.json   to see it with the gates moved.
// node design/overhaul/world/atlas/probes/road.mjs . design/overhaul/world 1 show moved.json
// How much of a real gate<->dock leg has anything authored in the glass: today, and with the PR's own pieces added.
import {readFileSync,readdirSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [repo,world]=process.argv.slice(2);const imp=p=>import(pathToFileURL(repo+'/'+p));
const {SECTORS}=await imp('src/data/sectors.js');
const HX=119.7,HZ=71.1,V=195,V2=80;
const nums=s=>[...s.matchAll(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
function pts(w){const n=(w.match(/(\d+) of them/)||[])[1]|0;let m;
 if(/^anywhere/.test(w))return[];
 if(m=w.match(/^(ring|spread) (\d+) round (.*)/)){const c=nums(m[3])[0];if(!c)return[];const k=n||8;return Array.from({length:k},(_,i)=>[c[0]+m[2]*Math.cos(6.283*i/k),c[1]+m[2]*Math.sin(6.283*i/k)])}
 const p=nums(w);if(/^line/.test(w)&&p.length>1){const k=n||2;return Array.from({length:k},(_,i)=>[p[0][0]+(p[1][0]-p[0][0])*i/(k-1||1),p[0][1]+(p[1][1]-p[0][1])*i/(k-1||1)])}
 if(/^path/.test(w)){const o=[];for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],L=Math.hypot(b[0]-a[0],b[1]-a[1]),k=Math.ceil(L/60);for(let t=0;t<=k;t++)o.push([a[0]+(b[0]-a[0])*t/k,a[1]+(b[1]-a[1])*t/k])}return o}
 return p.slice(0,1)}
const sz=s=>{let m;if(m=s.match(/r (\d+)/))return +m[1];if(m=s.match(/(\d+) x (\d+)/))return Math.max(+m[1],+m[2])/2;return 10};
const pages={};for(const f of readdirSync(world+'/blocks')){const t=readFileSync(world+'/blocks/'+f,'utf8').replace(/\r/g,'');const s=(t.match(/^sector: (\S+)/m)||[])[1];if(!s||s==='none'||/kind: room/.test(t))continue;
 const sec=t.split(/\n(?=## )/).find(x=>x.startsWith("## What it's made of"))||'';const rows=sec.split('\n').filter(l=>/^\|/.test(l)).slice(2).map(l=>l.slice(1).split('|').map(x=>x.trim()));
 (pages[s]??=[]).push(...rows.filter(r=>r[4]!=='takes it').flatMap(r=>pts(r[1]||'').map(p=>[...p,sz(r[3]||'')])))}
const Z=await imp('src/data/sectorZones.js');const zoneRows=Object.values(Z).flatMap(v=>Array.isArray(v)?v:(v&&typeof v==='object'&&!(v instanceof Function)?Object.entries(v).flatMap(([k,r])=>Array.isArray(r)?r.map(o=>({...o,sectorId:o.sectorId||k})):[]):[]));
const K=+(process.argv[4]||1);const ROADS=new Set(['sector_phoebe_echo','sector_sedna_dark','sector_triton_wake','sector_the_bolus','sector_nyx_march','sector_eunomia_gulf','sector_eris_margin']);
const MV=process.argv[6]?JSON.parse(readFileSync(process.argv[6],'utf8')):{};const out=[];
for(const s of SECTORS){const P=o=>o.pos||o.position||o.center||(o.x!=null?o:null);
 const base=[];for(const k of ['stations','gates','pois','fields'])for(const o of s[k]||[]){const p=P(o);if(p)base.push([p.x,p.z,o.radius||o.clusterRadius||10])}
 for(const o of zoneRows)if(o.sectorId===s.id){const p=P(o);if(p&&p.x!=null)base.push([p.x,p.z,Math.min(o.radius||10,400)])}
 const pg=pages[s.id]||[];const c=pg.length?[pg.reduce((a,p)=>a+p[0],0)/pg.length,pg.reduce((a,p)=>a+p[1],0)/pg.length]:[(s.stations||[]).map(P)[0]?.x||0,(s.stations||[]).map(P)[0]?.z||0];
 const k=ROADS.has(s.id)?1:K;const pull=p=>({x:c[0]+(p.x-c[0])*k,z:c[1]+(p.z-c[1])*k});
 const G=(s.gates||[]).map(g=>MV[s.id]?.[g.to]||P(g)).filter(Boolean),D=(s.stations||[]).map(P).filter(Boolean);if(!G.length)continue;const legs=[];
 for(let i=0;i<G.length;i++){for(const d of D)legs.push([G[i],d]);for(let j=i+1;j<G.length;j++)legs.push([G[i],G[j]])}
 const run=set=>{let e=0,T=0,mx=0;for(const[a,b]of legs){const L=Math.hypot(b.x-a.x,b.z-a.z),n=Math.ceil(L/20);let r=0;for(let i=0;i<=n;i++){const x=a.x+(b.x-a.x)*i/n,z=a.z+(b.z-a.z)*i/n;const hit=set.some(q=>Math.abs(q[0]-x)<HX+q[2]&&Math.abs(q[1]-z)<HZ+q[2]);T++;if(hit)r=0;else{e++;r+=L/n;mx=Math.max(mx,r)}}}return[e/T,mx]};
 const A=run(base),B=run(base.concat(pages[s.id]||[]));const ls=legs.map(([a,b])=>Math.hypot(b.x-a.x,b.z-a.z)).sort((a,b)=>a-b);
 out.push({sector:s.id.replace('sector_',''),pr:!!pages[s.id],leg:Math.round(ls[ls.length>>1]),nowEmpty:Math.round(A[0]*100),prEmpty:Math.round(B[0]*100),longest_s:+(B[1]/V).toFixed(1),towed_s:+(B[1]/V2).toFixed(0)})}
if(process.argv[5])console.table(out);const med=k=>out.map(o=>o[k]).sort((a,b)=>a-b)[out.length>>1];console.log('median',med('leg'),med('nowEmpty'),med('prEmpty'),med('longest_s'),med('towed_s'));
