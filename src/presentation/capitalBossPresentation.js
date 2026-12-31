// Renderer-only adapter: no simulation writes, private animation loop, or Three.js dependency.
// A transparent overlay canvas and the host camera's XZ->pixel projection are the only ports.
import {requireCapitalBossEncounter} from '../data/encounters/capital-boss.js';
import {IRON_MAW} from '../data/encounters/capital-boss/iron-maw.js';
import {capitalPlatePull,capitalPlateUnderLine} from '../combat/capitalPlates.js';
import {buildCapitalBossRecord,capitalBossMeterFraction} from '../systems/capitalBossRecord.js';
import {ironMawRecoveryInstruction,readIronMawMouth} from '../combat/capitalBossGeometry.js';
import {capitalDrawClock} from '../runtime/capitalDrawClocks.js';
const TAU=Math.PI*2;
/** Closed outlines, error <= 0.5 WU for authored dimensions. Lane ends remain rounded. */
export function capitalShapeOutlines(shape) {
 const circleArc=(x,z,r,start,span)=>{
  const n=Math.max(4,Math.ceil(Math.abs(span)*Math.sqrt(Math.max(1,r)/1)));const points=[];
  for(let i=0;i<=n;i++){const a=start+span*i/n;points.push({x:x+r*Math.cos(a),z:z+r*Math.sin(a)});}return points;
 };
 if(shape.kind==='lane'){
  const a=Math.atan2(shape.b.z-shape.a.z,shape.b.x-shape.a.x);
  return [circleArc(shape.a.x,shape.a.z,shape.radius,a+Math.PI/2,Math.PI)
    .concat(circleArc(shape.b.x,shape.b.z,shape.radius,a-Math.PI/2,Math.PI))];
 }
 const lo=shape.heading-shape.halfAngle,span=2*shape.halfAngle;
 if(shape.halfAngle>=Math.PI-1e-8)return [circleArc(shape.x,shape.z,shape.outer,0,TAU),circleArc(shape.x,shape.z,shape.inner,0,-TAU)];
 return [circleArc(shape.x,shape.z,shape.outer,lo,span)
  .concat(circleArc(shape.x,shape.z,shape.inner,lo+span,-span))];
}
function path(ctx,outlines,project){ctx.beginPath();for(const points of outlines){points.forEach((p,i)=>{const q=project(p);if(i===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y);});ctx.closePath();}}
// One short telegraph per attack: the lit lane or cone appears on the floor this many ticks
// (0.6 s at 60 Hz) before the hit, brightens to the hit, then goes. The boss's own tell (its turn,
// its bark) carries the earlier warning; the floor does not sit painted through the whole wind-up.
export const CAPITAL_WARNING_LEAD_TICKS=36;
// CX-113 — a swallowed body lights the firebox and runs fire down the keel seam for 0.4 s.
export const MAW_SEAM_FIRE_TICKS=24;
export const MAW_DEATH_SEAM_TICKS=48;
export const MAW_FIREBOX_FLARE_RADIUS=26;
const outlineCache=new WeakMap();
export function drawCapitalWarning(ctx,warning,clock,project,{reducedMotion=false}={}) {
 const shownAt=Math.max(warning.startedAt,warning.fireAt-CAPITAL_WARNING_LEAD_TICKS);
 if(clock<shownAt||clock>=warning.endAt)return;
 const active=clock>=warning.fireAt;
 const phase=Math.min(1,(clock-shownAt)/Math.max(1,warning.fireAt-shownAt));
 const colour=active?'#ff755e':'#edba72';
 for(const shape of warning.shapes){
  let outlines=outlineCache.get(shape);if(!outlines){outlines=capitalShapeOutlines(shape);outlineCache.set(shape,outlines);}ctx.save();path(ctx,outlines,project);
  ctx.fillStyle=colour;ctx.globalAlpha=active?.22:.06+.1*phase;ctx.fill('evenodd');
  ctx.globalAlpha=active?.95:.5+.4*phase;ctx.strokeStyle=colour;ctx.lineWidth=active?2.5:1.5;
  ctx.stroke();
  ctx.restore();
 }
}
const clamp01=(v)=>v<=0?0:v>=1?1:v;
const byFightId=(a,b)=>a.fightId<b.fightId?-1:a.fightId>b.fightId?1:0;
/**
 * Pure readout projection of the live capital fights (row 463): existing fight records,
 * the encounter catalog's authored name/act/move data, and the boss entity's own hull.
 * No state writes, no RNG, no persistent fields. The mount redraws this every frame, so it
 * passes its own `out` array: the array and its readout/move objects are reused in place
 * (length trimmed to the live count), and a frame with no live fight allocates nothing.
 * Callers that pass nothing get a fresh array, as before.
 */
export function capitalBossReadouts(state,out,mouth=readIronMawMouth(state)) {
 const list=Array.isArray(out)?out:[];
 let n=0;
 const fights=state&&state.capitalBossEncounters&&state.capitalBossEncounters.fights;
 if(fights&&typeof fights==='object'){
  const entities=state.entities;
  for(const key in fights){
   const r=fights[key];
   if(!r||r.started!==true||r.suspended===true||r.terminal!=null)continue;
   if(r.targetId!==state.playerId)continue;
   const boss=entities&&typeof entities.get==='function'?entities.get(r.bossId):null;
   if(!boss||boss.alive===false)continue;
   let spec=null;
   try{spec=requireCapitalBossEncounter(r.encounterId);}catch{spec=null;}
   const score=spec&&spec.score||null;
   const acts=score&&Array.isArray(score.acts)?score.acts:null;
   const act=acts&&Number.isInteger(r.actIndex)&&r.actIndex>=0&&r.actIndex<acts.length?acts[r.actIndex]:null;
   const hullMax=Number.isFinite(boss.hullMax)?boss.hullMax:NaN;
   // One sanitized hull feeds both the published figure and the fraction — a missing or
   // non-finite hull reads 0, so the gauge's aria-valuenow can never print NaN.
   const hull=Math.max(0,Number.isFinite(boss.hull)?boss.hull:0);
   let readout=list[n];
   if(!readout||typeof readout!=='object'){
    readout={fightId:null,encounterId:null,bossId:null,name:'',actId:null,actTitle:'',
     hull:0,hullMax:0,hullFraction:0,phase:null,clock:0,move:null,plates:null,plateHold:null,
     winMeter:'hull',meterFraction:0,pips:null};
    // The pooled move record rides a hidden slot so a readout still reads as plain data.
    Object.defineProperty(readout,'_move',{value:null,writable:true,enumerable:false});
    list[n]=readout;
   }
   n+=1;
   readout.fightId=r.fightId;readout.encounterId=r.encounterId;readout.bossId=r.bossId;
   readout.name=boss.data?.boss?.name||score?.name||'';readout.actId=act?act.id:null;readout.actTitle=act?act.title:'';
   readout.hull=hull;
   readout.hullMax=Number.isFinite(hullMax)?hullMax:0;
   readout.hullFraction=Number.isFinite(hullMax)&&hullMax>0?clamp01(hull/hullMax):0;
   readout.phase=r.phase;readout.clock=capitalDrawClock(state,r);readout.move=null;
   // GOLD-COLOSSI: attached plate anchors ride the readout so the overlay can paint them in
   // warning style and the latched player gets a PLATE/HOLD read without a second pass.
   const platesOut=readout._plates||(readout._plates=[]);
   let cellN=0;
   let plateHold=readout._hold;
   if(!plateHold){plateHold={strainTicks:0,holdTension:0,tension:0,label:'',x:0,z:0};readout._hold=plateHold;}
   readout.plateHold=null;
   const plateSpecs=spec&&Array.isArray(spec.plates)?spec.plates:null;
   const plateRecs=Array.isArray(r.plates)?r.plates:null;
   if(plateSpecs&&plateRecs){
    const br=Math.max(1,Number(boss.radius)||20);
    const rot=Number(boss.rot)||0;
    const cosR=Math.cos(rot),sinR=Math.sin(rot);
    // The plate-under-line bearing + raw line pull are the fight owner's own tear read
    // (src/combat/capitalPlates.js), so the readout never disagrees with the rope.
    const attachments=state.combat&&state.combat.attachments&&state.combat.attachments.byId;
    let latch=null;
    if(attachments){
     for(const aid in attachments){const a=attachments[aid];
      if(a&&a.state==='active'&&a.ownerId===state.playerId&&a.targetId===boss.id){latch=a;break;}}
    }
    const tension=capitalPlatePull(latch);
    const latchOwner=latch&&state.entities&&state.entities.get?state.entities.get(latch.ownerId):null;
    for(let pi=0;pi<plateSpecs.length;pi+=1){
     const pspec=plateSpecs[pi];
     if(!pspec)continue;
     let rec=null; // plain scan: no per-frame closure
     for(let ri=0;ri<plateRecs.length;ri+=1){const q=plateRecs[ri];if(q&&q.id===pspec.id){rec=q;break;}}
     if(!rec||rec.attached!==true)continue;
     const lx=pspec.anchor.x*br,lz=pspec.anchor.z*br;
     const px=boss.pos.x+lx*cosR-lz*sinR,pz=boss.pos.z+lx*sinR+lz*cosR;
     let cell=platesOut[cellN];
     if(!cell){cell={id:null,label:'',x:0,z:0,radius:0};platesOut[cellN]=cell;}
     cellN+=1;
     cell.id=pspec.id;cell.label=pspec.label||pspec.id;cell.x=px;cell.z=pz;cell.radius=pspec.radius;
     if(latch&&!readout.plateHold&&capitalPlateUnderLine(pspec,boss,latchOwner)){
      plateHold.strainTicks=rec.strainTicks|0;plateHold.holdTension=pspec.holdTension;
      plateHold.tension=tension;plateHold.label=cell.label;plateHold.x=px;plateHold.z=pz;
      readout.plateHold=plateHold;
     }
    }
   }
   platesOut.length=cellN;
   readout.plates=platesOut;
   // The bar is the boss's own meter, read from the one boss record (systems/capitalBossRecord):
   // hull for a hull boss, attached plates only when the score says the fight ends on parts.
   // Plates ride along as `pips`. A record that cannot account for every authored plate is a
   // broken fight, not a stripped one, so it reports no pips rather than a silent 0%.
   const record=buildCapitalBossRecord(state,r,readout._record||(readout._record={id:null,name:'',hull:0,hullMax:0,plates:[],winMeter:'hull'}));
   readout.winMeter=record?record.winMeter:'hull';
   const meter=capitalBossMeterFraction(record);
   readout.meterFraction=meter==null?readout.hullFraction:clamp01(meter);
   readout.pips=record&&record.plates.length?record.plates:null;
   const cast=r.cast;
   const mouthOpen=mouth?.fight===r?mouth:null;
   const recovery=mouthOpen?.jawOpen?r.recovery:null;
   const activeBeat=recovery||cast;
   if(mouthOpen&&!recovery){
    const move=readout._move||(readout._move={castId:null,beatId:null,title:'',counter:'',
     startedAt:0,fireAt:0,endAt:0,locked:false,mouth:false});
    move.castId=mouthOpen.stuckOpen?'stuck-open':'stunned-open';move.beatId='maw_open';
    move.title=IRON_MAW.swarmMouth.recoveryTitle;
    move.counter=ironMawRecoveryInstruction(state);
    move.startedAt=0;move.fireAt=0;move.endAt=Infinity;
    move.locked=true;move.mouth=true;
    readout.move=move;
   } else if(activeBeat&&score&&Array.isArray(score.beats)){
    let beat=null;
    for(let i=0;i<score.beats.length;i+=1){const b=score.beats[i];if(b&&b.id===activeBeat.beatId){beat=b;break;}}
    if(beat){
     const startedAt=activeBeat.startedAt;
     const fireAt=recovery?startedAt:startedAt+beat.tellTicks;
     const endAt=recovery?startedAt+recovery.durationTicks:fireAt+beat.activeTicks;
     if(startedAt<=readout.clock&&readout.clock<endAt){
      const move=readout._move||(readout._move={castId:null,beatId:null,title:'',counter:'',
       startedAt:0,fireAt:0,endAt:0,locked:false,mouth:false});
      move.castId=recovery?startedAt:cast.id;move.beatId=beat.id;
      move.title=recovery?IRON_MAW.swarmMouth.recoveryTitle:beat.title;
      move.counter=recovery?(recovery.mawCounter??ironMawRecoveryInstruction(state)):beat.counter;
      move.startedAt=startedAt;move.fireAt=fireAt;move.endAt=endAt;
      move.locked=!!recovery||cast.locked===true;move.mouth=!!recovery;
      readout.move=move;
     }
    }
   }
  }
 }
 list.length=n;
 if(n>1)list.sort(byFightId);
 return list;
}
export function createCapitalBossOverlay({canvas,bus,worldToScreen,clockForFight,simulationTick=clockForFight,reducedMotion=false}) {
 if(!canvas?.getContext||!bus?.on||typeof worldToScreen!=='function'||typeof clockForFight!=='function')throw new TypeError('Capital overlay ports missing');
 const ctx=canvas.getContext('2d'),warnings=new Map(),off=[];
 // The overlay is empty through nearly all of flight; a fullscreen clearRect every frame is pure
 // cost, so once the canvas is known-blank an empty draw() is a no-op. A canvas resize clears to
 // blank anyway, so the flag stays honest.
 let blank=false;
 let mouth=null;
 let mawFlare=null;
 let mawDeathSeam=null;
 // GOLD-COLOSSI: attached-plate anchors and the PLATE/HOLD read ride the same canvas in
 // warning style — fed per frame from capitalBossReadouts, never allocating here.
 const anchors=[];
 const listen=(name,fn)=>{const remove=bus.on(name,fn);if(typeof remove==='function')off.push(remove);else if(bus.off)off.push(()=>bus.off(name,fn));};
 const remember=c=>{
  if(!warnings.has(c.castId)&&warnings.size>=3)throw new Error('Capital overlay exceeds three live fights');
  warnings.set(c.castId,c);
 };
 listen('capitalBoss:telegraph',remember);listen('capitalBoss:attack',remember);
 listen('capitalBoss:telegraphEnd',c=>warnings.delete(c.castId));
 // Intake and death fire are scene transients. They expire after the boss stops advancing its score.
 listen('capitalBoss:mawSwallowed',p=>{
  if(!p||!p.pos||!p.bossPos)return;
  mawFlare={ fightId:p.fightId,
    x:p.pos.x,z:p.pos.z,
    bossX:p.bossPos.x,bossZ:p.bossPos.z,
    rot:Number(p.bossRot)||0,radius:Math.max(10,Number(p.bossRadius)||60),
    until:simulationTick(p.fightId)+MAW_SEAM_FIRE_TICKS };
 });
 // CX-113 death: fire runs bow to stern along the keel seam for 0.8 s. Light on the body and
 // the floor under it, never a screen effect.
 listen('capitalBoss:mawDeath',p=>{
  if(!p||!p.pos)return;
  mawDeathSeam={ fightId:p.fightId,
    x:p.pos.x,z:p.pos.z,
    rot:Number(p.bossRot)||0,radius:Math.max(10,Number(p.bossRadius)||60),
    until:simulationTick(p.fightId)+MAW_DEATH_SEAM_TICKS };
 });
 const _platePt={x:0,z:0};
 const rim={x:0,y:0,z:0},bowScreen={},flareScreen={};
 // The mounted projector reuses one result, so hold earlier points across the stern sample.
 function retainProjection(point,out){
  const screen=worldToScreen(point);
  if(!screen)return null;
  out.x=screen.x;out.y=screen.y;
  return out;
 }
 let _holdText='',_holdT10=NaN,_holdH10=NaN;
 const drawPlateAnchor=(p)=>{
  // A short arc segment, not a ring — the plate is an edge, not an outline. Painted as a
  // projected polyline so it rides the same beginPath/moveTo/lineTo/stroke call set the
  // warnings use (no new ctx verbs, no per-frame allocation).
  const steps=6,a0=-Math.PI*0.72,span=Math.PI*0.44;
  ctx.strokeStyle='rgba(255,196,96,0.85)';ctx.lineWidth=2;
  ctx.beginPath();
  for(let i=0;i<=steps;i+=1){
    const a=a0+span*i/steps;
    _platePt.x=p.x+Math.cos(a)*p.radius;_platePt.z=p.z+Math.sin(a)*p.radius;
    const screen=worldToScreen(_platePt);
    if(!screen)continue;
    if(i===0)ctx.moveTo(screen.x,screen.y);else ctx.lineTo(screen.x,screen.y);
  }
  ctx.stroke();
 };
 const flareLive=()=>!!mawFlare&&simulationTick(mawFlare.fightId)<mawFlare.until;
 const deathSeamLive=()=>!!mawDeathSeam&&simulationTick(mawDeathSeam.fightId)<mawDeathSeam.until;
 return {
  hasActiveCues(){return warnings.size>0||anchors.length>0||mouth!=null||flareLive()||deathSeamLive();},
  mouthAperture(aperture){mouth=aperture;},
  plateAnchors(list){
   anchors.length=0;
   if(Array.isArray(list))for(let i=0;i<list.length;i++)anchors.push(list[i]);
   // The live PLATE/HOLD record rides the feed list; without this the read never drew.
   anchors.hold=list&&list.hold||null;
  },
  draw(cameraWorld){
  if(warnings.size===0&&anchors.length===0&&!mouth&&!flareLive()&&!deathSeamLive()){if(!blank){ctx.clearRect(0,0,canvas.width,canvas.height);blank=true;}return;}
  ctx.clearRect(0,0,canvas.width,canvas.height);blank=false;
  if(deathSeamLive()){
   const clock=simulationTick(mawDeathSeam.fightId);
   const age=clock-(mawDeathSeam.until-MAW_DEATH_SEAM_TICKS);
   const k=Math.max(0,Math.min(1,age/MAW_DEATH_SEAM_TICKS));
   const fx=Math.cos(mawDeathSeam.rot),fz=Math.sin(mawDeathSeam.rot);
   _platePt.x=mawDeathSeam.x+fx*mawDeathSeam.radius;_platePt.z=mawDeathSeam.z+fz*mawDeathSeam.radius;
   const bow=retainProjection(_platePt,bowScreen);
   _platePt.x=mawDeathSeam.x-fx*mawDeathSeam.radius;_platePt.z=mawDeathSeam.z-fz*mawDeathSeam.radius;
   const stern=worldToScreen(_platePt);
   if(bow&&stern){
    const dx=bow.x-stern.x,dz=bow.y-stern.y;
    const len=Math.hypot(dx,dz)||1;
    const nx=-dz/len,nz=dx/len;
    ctx.save();
    ctx.globalAlpha=0.55+0.4*(1-k);
    ctx.strokeStyle='#ff9a4d';ctx.lineWidth=3.2;
    ctx.beginPath();ctx.moveTo(bow.x,bow.y);ctx.lineTo(stern.x,stern.y);ctx.stroke();
    ctx.globalAlpha=0.35+0.5*(1-k);
    ctx.strokeStyle='#ffe3b8';ctx.lineWidth=1.4;
    ctx.beginPath();
    ctx.moveTo(bow.x+nx*4,bow.y+nz*4);ctx.lineTo(stern.x+nx*4,stern.y+nz*4);
    ctx.moveTo(bow.x-nx*4,bow.y-nz*4);ctx.lineTo(stern.x-nx*4,stern.y-nz*4);
    ctx.stroke();
    ctx.restore();
   }
  }
  if(flareLive()){
   const clock=simulationTick(mawFlare.fightId);
   const age=clock-(mawFlare.until-MAW_SEAM_FIRE_TICKS);
   const k=Math.max(0,Math.min(1,age/MAW_SEAM_FIRE_TICKS));
   const fade=1-k;
   const fx=Math.cos(mawFlare.rot),fz=Math.sin(mawFlare.rot);
   _platePt.x=mawFlare.x;_platePt.z=mawFlare.z;
   const flare=retainProjection(_platePt,flareScreen);
   _platePt.x=mawFlare.bossX+fx*mawFlare.radius;_platePt.z=mawFlare.bossZ+fz*mawFlare.radius;
   const bow=retainProjection(_platePt,bowScreen);
   _platePt.x=mawFlare.bossX-fx*mawFlare.radius;_platePt.z=mawFlare.bossZ-fz*mawFlare.radius;
   const stern=worldToScreen(_platePt);
   ctx.save();
   // Firebox flare: four short rays at the mouth — light on the body, never a screen flash.
   if(flare){
    ctx.strokeStyle='#ffd9a0';ctx.lineWidth=2.4;ctx.globalAlpha=0.4+0.55*fade;
    ctx.beginPath();
    for(let i=0;i<4;i+=1){
     const a=mawFlare.rot+Math.PI*0.25+i*Math.PI*0.5;
     ctx.moveTo(flare.x+Math.cos(a)*MAW_FIREBOX_FLARE_RADIUS*0.35,flare.y+Math.sin(a)*MAW_FIREBOX_FLARE_RADIUS*0.35);
     ctx.lineTo(flare.x+Math.cos(a)*MAW_FIREBOX_FLARE_RADIUS,flare.y+Math.sin(a)*MAW_FIREBOX_FLARE_RADIUS);
    }
    ctx.stroke();
   }
   // Seam fire: one line down the keel, bow to stern, brightening then dying over 0.4 s.
   if(bow&&stern){
    const dx=bow.x-stern.x,dz=bow.y-stern.y;
    const len=Math.hypot(dx,dz)||1;
    const nx=-dz/len,nz=dx/len;
    ctx.globalAlpha=0.3+0.6*fade;
    ctx.strokeStyle='#ff9a4d';ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(bow.x,bow.y);ctx.lineTo(stern.x,stern.y);ctx.stroke();
    ctx.globalAlpha=0.25+0.5*fade;
    ctx.strokeStyle='#ffe3b8';ctx.lineWidth=1.2;
    ctx.beginPath();
    ctx.moveTo(bow.x+nx*3,bow.y+nz*3);ctx.lineTo(stern.x+nx*3,stern.y+nz*3);
    ctx.moveTo(bow.x-nx*3,bow.y-nz*3);ctx.lineTo(stern.x-nx*3,stern.y-nz*3);
    ctx.stroke();
   }
   ctx.restore();
  }
  for(const c of warnings.values())drawCapitalWarning(ctx,c,clockForFight(c.fightId,c),worldToScreen,{reducedMotion});
  if(mouth) {
   // Twin open intake caliper brackets instead of a closed circle around the boss mouth
   // (no rings around things, owner 2026-11-23). Keeps the exact spatial throw target.
   rim.x=mouth.x;rim.y=mouth.y||0;rim.z=mouth.z;
   const c=worldToScreen(rim);
   // The HUD projector reuses its result for the edge sample.
   const centerX=c?.x,centerY=c?.y;
   // Camera right stays at the mouth's depth even when the pilot looks straight along X.
   const length=cameraWorld&&Math.hypot(cameraWorld[0],cameraWorld[1],cameraWorld[2]);
   let radiusPx=-1;
   if(length>0){
    const scale=mouth.radius/length;
    rim.x+=cameraWorld[0]*scale;rim.y+=cameraWorld[1]*scale;rim.z+=cameraWorld[2]*scale;
    const edge=worldToScreen(rim);
    if(edge)radiusPx=Math.hypot(edge.x-centerX,edge.y-centerY);
   }else{
    rim.x+=mouth.radius;
    const edgeX=worldToScreen(rim);
    if(edgeX)radiusPx=Math.hypot(edgeX.x-centerX,edgeX.y-centerY);
    rim.x=mouth.x;rim.z+=mouth.radius;
    const edgeZ=worldToScreen(rim);
    if(edgeZ)radiusPx=Math.max(radiusPx,Math.hypot(edgeZ.x-centerX,edgeZ.y-centerY));
   }
   if(c&&radiusPx>=0&&Number.isFinite(radiusPx)) {
    const rPx=Math.max(10,radiusPx);
    const arm=Math.max(6,rPx*0.42);
    ctx.save();
    ctx.globalAlpha=0.4;
    ctx.strokeStyle='#9df1dd';ctx.lineWidth=2.2;
    ctx.beginPath();
    ctx.moveTo(centerX-rPx+arm,centerY-rPx*0.72);ctx.lineTo(centerX-rPx,centerY-rPx*0.72);ctx.lineTo(centerX-rPx,centerY+rPx*0.72);ctx.lineTo(centerX-rPx+arm,centerY+rPx*0.72);
    ctx.moveTo(centerX+rPx-arm,centerY-rPx*0.72);ctx.lineTo(centerX+rPx,centerY-rPx*0.72);ctx.lineTo(centerX+rPx,centerY+rPx*0.72);ctx.lineTo(centerX+rPx-arm,centerY+rPx*0.72);
    ctx.moveTo(centerX-5,centerY);ctx.lineTo(centerX+5,centerY);ctx.moveTo(centerX,centerY-5);ctx.lineTo(centerX,centerY+5);
    ctx.stroke();
    // The brackets stay on the physical aperture. Their lit stems drain on
    // the encounter clock, so a pause holds them and a live Dart buys time.
    const fight=mouth.fight, opening=fight?.recovery;
    if(opening&&!mouth.stuckOpen&&(mouth.jawOpen||mouth.stunnedOpen)){
     const end=mouth.stunnedOpen?fight.mawStunUntil:opening.startedAt+opening.durationTicks;
     const left=end-clockForFight(fight.fightId), duration=end-opening.startedAt;
     if(left>0&&duration>0){
      const bottom=centerY+rPx*0.72, top=bottom-1.44*rPx*clamp01(left/duration);
      ctx.globalAlpha=0.94;ctx.lineWidth=3.5;
      ctx.strokeStyle=left<=60?'#edba72':'#9df1dd';
      ctx.beginPath();
      ctx.moveTo(centerX-rPx,bottom);ctx.lineTo(centerX-rPx,top);
      ctx.moveTo(centerX+rPx,bottom);ctx.lineTo(centerX+rPx,top);
      ctx.stroke();
     }
    }
    ctx.restore();
   }
  }
  for(let i=0;i<anchors.length;i++)drawPlateAnchor(anchors[i]);
  const hold=anchors.hold;
  if(hold){
   _platePt.x=hold.x;_platePt.z=hold.z;
   const screen=worldToScreen(_platePt);
   if(screen){
    ctx.font='11px system-ui, sans-serif';
    ctx.fillStyle='rgba(255,220,140,0.92)';
    // The label string is rebuilt only when a shown tenth changes — not every frame.
    const t10=Math.round(hold.tension*10),h10=Math.round(hold.holdTension*10);
    if(t10!==_holdT10||h10!==_holdH10){_holdT10=t10;_holdH10=h10;
     _holdText=`PLATE ${hold.tension.toFixed(1)} t / HOLD ${hold.holdTension.toFixed(1)} t`;}
    ctx.fillText(_holdText,screen.x+10,screen.y-10);
   }
  }
 },
  restore(fights){anchors.length=0;anchors.hold=null;mouth=null;mawFlare=null;mawDeathSeam=null;warnings.clear();for(const r of Object.values(fights||{}))if(r.cast&&!r.suspended&&!r.terminal){
   const spec=requireCapitalBossEncounter(r.encounterId);
   const b=spec&&spec.score&&spec.score.beats&&spec.score.beats.find(b=>b.id===r.cast.beatId);
   if(!b) continue;
   remember({fightId:r.fightId,castId:r.cast.id,shapes:r.cast.shapes,locked:r.cast.locked,startedAt:r.cast.startedAt,
    fireAt:r.cast.startedAt+b.tellTicks,endAt:r.cast.startedAt+b.tellTicks+b.activeTicks});
  }},
  inspect(){return [...warnings.values()].map(c=>({castId:c.castId,fightId:c.fightId,shapeCount:c.shapes.length}));},
  destroy(){off.splice(0).forEach(fn=>fn());warnings.clear();mawFlare=null;mawDeathSeam=null;ctx.clearRect(0,0,canvas.width,canvas.height);},
 };
}
