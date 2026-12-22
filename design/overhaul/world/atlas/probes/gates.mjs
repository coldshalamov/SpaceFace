// How near each gate can come while staying 450 clear of everything in its place. Last argument: where to save the answer.
// node design/overhaul/world/atlas/probes/gates.mjs . design/overhaul/world - moved.json
import {readFileSync,readdirSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [repo,world]=process.argv.slice(2);const {SECTORS}=await import(pathToFileURL(repo+'/src/data/sectors.js'));
const nums=s=>[...s.matchAll(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
function pts(w){const n=(w.match(/(\d+) of them/)||[])[1]|0;let m;if(/^anywhere/.test(w))return[];if(m=w.match(/^(ring|spread) (\d+) round (.*)/)){const c=nums(m[3])[0];return [[c[0],c[1],+m[2]]]}
 const p=nums(w);if(/^line/.test(w)&&p.length>1){const k=n||2;return Array.from({length:k},(_,i)=>[p[0][0]+(p[1][0]-p[0][0])*i/(k-1||1),p[0][1]+(p[1][1]-p[0][1])*i/(k-1||1),0])}
 if(/^path/.test(w)){const o=[];for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],L=Math.hypot(b[0]-a[0],b[1]-a[1]),k=Math.ceil(L/60);for(let t=0;t<=k;t++)o.push([a[0]+(b[0]-a[0])*t/k,a[1]+(b[1]-a[1])*t/k,0])}return o}return p.slice(0,1).map(q=>[...q,0])}
const sz=s=>{let m;if(m=s.match(/r (\d+)/))return +m[1];if(m=s.match(/(\d+) x (\d+)/))return Math.max(+m[1],+m[2])/2;return 10};
const pages={},kind={};for(const f of readdirSync(world+'/blocks')){const t=readFileSync(world+'/blocks/'+f,'utf8').replace(/\r/g,'');const s=(t.match(/^sector: (\S+)/m)||[])[1];if(!s||s==='none'||/kind: room/.test(t))continue;const k=(t.match(/^kind: (\S+)/m)||[])[1];
 const sec=t.split(/\n(?=## )/).find(x=>x.startsWith("## What it's made of"))||'';const rows=sec.split('\n').filter(l=>/^\|/.test(l)).slice(2).map(l=>l.slice(1).split('|').map(x=>x.trim())).filter(r=>r.length>=6&&!/gate/i.test(r[0]));
 kind[s]=k;(pages[s]??=[]).push(...rows.flatMap(r=>pts(r[1]||'').map(p=>[p[0],p[1],p[2]+sz(r[3]||'')])).filter(p=>p[2]<2000))}
const OUT={};const KEEP={sector_pallas_drift:['sector_ceres_belt'],sector_helios_prime:[]};
const HX=119.7,HZ=71.1;const P=o=>o.pos||o.position;const sum=[];
for(const s of SECTORS){const pg=pages[s.id]||[];const st=(s.stations||[]).map(P).filter(Boolean).map(p=>[p.x,p.z,90]);const ob=[...pg,...st];if(!ob.length||kind[s.id]==='road'){console.log(s.id.slice(7).padEnd(18),'road, gates stay');continue}
 const cx=ob.reduce((a,p)=>a+p[0],0)/ob.length,cz=ob.reduce((a,p)=>a+p[1],0)/ob.length;const line=[];
 for(const g of s.gates||[]){const p=P(g);if(!p)continue;const to=g.to.slice(7);if((KEEP[s.id]||[]).includes(g.to)){line.push(`${to} stays`);sum.push([1,1]);continue}
  let best=1;for(let k=1;k>=.3;k-=.02){const x=cx+(p.x-cx)*k,z=cz+(p.z-cz)*k;const clear=Math.min(...ob.map(o=>Math.hypot(o[0]-x,o[1]-z)-o[2]));if(clear<450)break;best=k}
  const x=Math.round((cx+(p.x-cx)*best)/10)*10,z=Math.round((cz+(p.z-cz)*best)/10)*10;const d=(a,b)=>Math.hypot(a-cx,b-cz);(OUT[s.id]??={})[g.to]={x,z};line.push(`${to} ${p.x},${p.z} > ${x},${z} (${Math.round(d(p.x,p.z))}>${Math.round(d(x,z))})`);sum.push([d(p.x,p.z),d(x,z)])}
 console.log(s.id.slice(7).padEnd(18),line.join(' | '))}

import {writeFileSync} from 'node:fs';writeFileSync(process.argv[5],JSON.stringify(OUT))
