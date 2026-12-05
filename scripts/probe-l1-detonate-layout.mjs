// Targeted L1-8 visual check: real route, real Digit4 input, measure the armed Bomb tile.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './lib/load-playwright.mjs';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, '.devshots/l1-detonate-layout'); mkdirSync(OUT,{recursive:true});
const { chromium } = await loadPlaywright();
const port = 9700+Math.floor(Math.random()*100); const url=`http://127.0.0.1:${port}/`;
const server=spawn(process.execPath,['server.js',String(port)],{cwd:ROOT,stdio:'ignore',env:{...process.env,SPACEFACE_PLAYER_STORE_DIR:'',SPACEFACE_USER_CONTENT_DIR:''},windowsHide:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<160;i++){try{if((await fetch(url)).ok)break}catch{};await sleep(250)}
const exe=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser=await chromium.launch({headless:true,executablePath:exe,args:['--ignore-gpu-blocklist','--use-gl=angle','--use-angle=d3d11','--enable-gpu','--disable-software-rasterizer','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
const errors=[];page.on('pageerror',e=>errors.push(String(e.message||e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
let failure=null;
try{
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
 await page.waitForFunction(()=>window.SF?.state&&document.querySelector('[data-screen="mainMenu"] [data-action="swarm"]')?.getClientRects().length,null,{timeout:180000});
 await page.locator('[data-screen="mainMenu"] [data-action="swarm"]:visible').first().click({timeout:30000});
 await page.getByRole('button',{name:/Launch round 1/}).click({timeout:90000});
 await page.waitForFunction(()=>window.SF.state.mode==='flight'&&window.SF.state.run?.phase==='active'&&!document.querySelector('#boot-overlay')?.checkVisibility?.(),null,{timeout:180000});
 await sleep(1200);
 // Aim at the first real attacker, then use the ordinary Bomb key. The charge arms when it sticks;
 // waiting on the DOM state avoids guessing a fixed fuze/flight time.
 await sleep(2500);
 const target=await page.evaluate(()=>{
  const g=window.SF,s=g?.state,me=s?.entities?.get(s.playerId),rect=document.getElementById('gl-canvas')?.getBoundingClientRect();
  if(!s||!me||!rect)return null;
  let best=null;
  for(const e of s.entities.values()){
   if(!e||e===me||e.alive===false||!e.pos)continue;
   if(e.type!=='ship'&&e.type!=='drone')continue;
   const hostile=me.team!=null&&e.team!=null?e.team!==me.team:e.data?.hostile===true;
   if(!hostile)continue;
   const d=Math.hypot(e.pos.x-me.pos.x,e.pos.z-me.pos.z);if(!best||d<best.d)best={pos:e.pos,d,vx:e.vel?.x||0,vz:e.vel?.z||0};
  }
  if(!best)return null;
  const lead=Math.min(1.1,best.d/420), pos={x:best.pos.x+best.vx*lead,z:best.pos.z+best.vz*lead};
  const p=g.ctx?.helpers?.worldToScreen?g.ctx.helpers.worldToScreen(pos):null;
  if(!p||p.onScreen===false||p.behind)return null;
  const x=rect.left+p.x,y=rect.top+p.y;
  return x>=0&&y>=0&&x<rect.width&&y<rect.height?{x,y,d:best.d}:null;
 });
 if(target)await page.mouse.move(Math.max(0,Math.min(1279,target.x)),Math.max(0,Math.min(719,target.y)),{steps:4});
 await page.keyboard.press('Digit4');
 await page.waitForFunction(()=>document.querySelector('.orr-cluster--visor .orr-cluster__key.is-detonate'),null,{timeout:14000}).catch(()=>{});
 await sleep(500);
 const result=await page.evaluate(()=>{
  const el=document.querySelector('.orr-cluster--visor .orr-cluster__key.is-detonate, .orr-cluster--visor .orr-cluster__key.is-armed[data-power="bomb"]');
  const word=el?.querySelector('.orr-cluster__keyword');
  const r=el?.getBoundingClientRect(), wr=word?.getBoundingClientRect(), kr=el?.querySelector('b')?.getBoundingClientRect();
  return {found:!!el,text:word?.textContent||null,className:el?.className||null,tileWidth:r?.width||0,wordClientWidth:word?.clientWidth||0,wordScrollWidth:word?.scrollWidth||0,wordRectWidth:wr?.width||0,keyWidth:kr?.width||0,overflow:word?word.scrollWidth-word.clientWidth:null,computed:word?{fontSize:getComputedStyle(word).fontSize,overflow:getComputedStyle(word).overflow,textOverflow:getComputedStyle(word).textOverflow}:null};
 });
 await page.screenshot({path:path.join(OUT,'armed.png')});
 console.log(JSON.stringify({result,errors},null,2));
 if(!result.found)throw new Error('armed Detonate tile not found');
 if(result.text!=='Detonate')throw new Error(`tile text ${result.text}`);
 if(result.overflow>0)throw new Error(`Detonate still clipped by ${result.overflow}px`);
 if(errors.length)throw new Error(`page errors: ${errors.join('; ')}`);
}catch(e){
 failure=e;console.error(e.stack||e);
 try{
  await page.screenshot({path:path.join(OUT,'timeout.png')});
  const diag=await page.evaluate(()=>({mode:window.SF?.state?.mode,phase:window.SF?.state?.run?.phase,boot:document.querySelector('#boot-overlay')?.checkVisibility?.()??null,text:(document.body.innerText||'').slice(0,1200)})).catch(err=>({evalError:String(err)}));
  console.log('TIMEOUT DIAG',JSON.stringify({diag,errors},null,2));
 }catch{}
}
await browser.close().catch(()=>{});server.kill();if(failure)process.exitCode=1;
