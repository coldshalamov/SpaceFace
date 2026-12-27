// Native bomb handoffs. The bomb presenter owns live fields and true force boundaries;
// this owner only carries the short material release, received contacts and cooling residue.
import * as THREE from 'three';
import { BOMB_DEFS } from '../../data/bombs.js';
import { SweptSurfaceBatch } from '../forceLanguage/sweptSurfaceBatch.js';
import { powerBody } from './kit/powerVisualShared.js';
import { ForceParticleFlow } from './forceParticleFlow.js';
import { ActionPrimitiveComposer, createActionPrimitivePrecompileMesh } from './actionPrimitives.js';
import { worldNowFor } from '../worldFrame.js';
import { finite, finiteXZ } from '../../core/math.js';
import { motionReducedFromSettings } from '../vfxAccessibility.js';

const TAU=Math.PI*2, CONTACTS=6, PIECES_PER_EVENT=24;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
function seedOf(id,payload,mode){
  let h=2166136261;const value=String(id)+payload+mode;
  for(let i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619);
  return (h>>>0)/4294967296;
}
// The solver chooses the horizontal surface point. Pitch the material
// between the two elevations, including a target directly above the shell.
function span(from,to,out){
  const dx=to.x-from.x,dz=to.z-from.z,dy=to.y-from.y;
  const run=Math.hypot(dx,dz),length=dy?Math.hypot(run,dy):run;
  out.angle=Math.atan2(dz,dx);
  out.cos=length?run/length:1;
  out.sin=length?dy/length:0;
  return length;
}
function recipe(color,life){return Object.freeze({color:new THREE.Color(color),life});}
const RECIPES=Object.freeze({
  bomb_frag:recipe(0xffa354,1.05),bomb_concussion:recipe(0x8cd4ef,1.15),
  bomb_singularity:recipe(0x72bde8,.74),bomb_goo:recipe(0x99bc43,.88),
  bomb_emp:recipe(0xa092ec,.75),bomb_thermite:recipe(0xff8034,1.45),
  bomb_scrambler:recipe(0xdb7cbd,1.12),bomb_anchor:recipe(0x74cab9,1.02),
});
export const BOMB_TRANSIENT_EVENTS=Object.freeze(['bombs:detonated','bombs:fieldEnded','bombs:destroyed']);

export class BombDetonationVfx {
  constructor(scene,{toLocal=null,capacity=24}={}){
    this.capacity=clamp(Math.floor(finite(capacity,24)),1,48);
    this.batch=new SweptSurfaceBatch(scene,{capacity:this.capacity*PIECES_PER_EVENT,
      name:'SF_BombReleaseMatter',fieldVolume:true});
    this.mesh=this.batch.mesh;this.particles=new ForceParticleFlow(this.mesh,{capacity:256});
    this.composer=new ActionPrimitiveComposer(this.batch,this.particles,toLocal);
    this.toLocal=toLocal;this.local={x:0,z:0};this.pose={pos:{}};
    this.span={angle:0,cos:1,sin:0};
    this.options={reducedMotion:false,reducedFlash:false,deferUpload:true};
    this.burst={kind:'heat',x:0,y:.8,z:0,dx:1,dz:0,radius:10,seed:0,count:6,life:.6,strength:1,deferUpload:true};
    this.slots=Array.from({length:this.capacity},()=>({alive:false,id:null,event:null,mode:null,payload:null,
      x:0,y:0,z:0,angle:0,radius:1,born:0,life:1,seed:0,recipe:null,particlePulse:-1,
      targetCount:0,directionCount:0,
      targets:Array.from({length:CONTACTS},()=>({id:null,entity:null,generation:null,x:0,y:0,z:0,ox:0,oz:0,radius:1})),
      directions:Array.from({length:CONTACTS},()=>({id:null,angle:0,weight:1})),
    }));
    this.delivered=new WeakSet();
    this.time=0;this.live=0;this.disposed=false;this.roots=[this.mesh];
    this.stats={live:0,surfaces:0,particles:0,contacts:0,dropped:0};
  }
  emit(event,p={},state={}){
    if(this.disposed||!BOMB_TRANSIENT_EVENTS.includes(event))return false;
    const payload=p.payloadId,base=Object.hasOwn(RECIPES,payload) && RECIPES[payload];
    if(!base||!finiteXZ(p.pos))return false;
    const now=finite(worldNowFor(state),this.time);
    if(now<this.time){this.clear();this.time=now;}
    if(this.delivered.has(p))return true;
    this.delivered.add(p);
    // Expiry of a singularity already publishes a separate collapse detonation. Never
    // manufacture a second release from the subsequent fieldEnded receipt.
    if(event==='bombs:fieldEnded'&&payload==='bomb_singularity'&&p.trigger==='collapse')return true;
    const mode=event==='bombs:destroyed'?'interrupt':event==='bombs:fieldEnded'?'settle':
      payload==='bomb_singularity'?(p.trigger==='collapse'?'collapse':'open'):'burst';
    for(const s of this.slots)if(s.id===p.bombId&&s.event===event&&s.mode===mode&&
      s.payload===payload&&now-s.born<3&&s.recipe)return true;
    // Retiring a field publishes destroyed immediately after its end.
    if(event==='bombs:destroyed' && this.slots.some(item=>item.alive && item.id===p.bombId &&
      item.event==='bombs:fieldEnded' && item.payload===payload))return true;
    let s=null;for(const item of this.slots)if(!item.alive){s=item;break;}
    if(!s){this.stats.dropped++;return true;}
    s.alive=true;s.id=p.bombId;s.event=event;s.mode=mode;s.payload=payload;s.recipe=base;
    s.born=now;s.life=mode==='interrupt'?.52:mode==='settle'?.75:mode==='collapse'?1.12:base.life;
    s.x=p.pos.x;s.y=finite(p.pos.y);s.z=p.pos.z;s.seed=seedOf(p.bombId??now,payload,mode);s.particlePulse=-1;
    s.radius=clamp(Math.sqrt(Math.max(1,finite(p.radius,BOMB_DEFS[payload].radius)))*1.8,7,24);
    const vx=finite(p.vel?.x),vz=finite(p.vel?.z);
    s.vx=vx;s.vz=vz;
    s.angle=Math.hypot(vx,vz)>.01?Math.atan2(vz,vx):s.seed*TAU;
    s.parent=null;
    if(p.trigger==='chain' && p.chainFrom!=null){
      const parent=this.slots.find(item=>item.alive && item.id===p.chainFrom && item.event==='bombs:detonated' && now-item.born<item.life);
      if(parent)s.parent={x:parent.x,y:parent.y,z:parent.z};
    }
    s.targetCount=0;s.directionCount=0;
    const hits=Array.isArray(p.hits)?p.hits:[];
    for(let i=0;i<hits.length&&s.targetCount<CONTACTS;i++){
      const id=hits[i],body=powerBody(state,id,this.pose);if(!finiteXZ(body?.pos))continue;
      if(payload==='bomb_emp' && !['ship','drone','station'].includes(body.source.type))continue;
      let duplicate=false;for(let j=0;j<s.targetCount;j++)if(s.targets[j].id===id)duplicate=true;
      if(duplicate)continue;
      const t=s.targets[s.targetCount++],dx=s.x-body.pos.x,dz=s.z-body.pos.z;
      const distance=Math.hypot(dx,dz),radius=Math.max(.1,finite(body.radius,1));
      // Receipt names a body, not a mesh triangle. Use its known facing surface; retain
      // the local offset so the short deposition remains attached while that body turns.
      const reach=Math.min(radius,distance*.8),nx=distance>.001?dx/distance:1,nz=distance>.001?dz/distance:0;
      const angle=finite(body.rot),c=Math.cos(angle),sn=Math.sin(angle);
      t.id=id;t.entity=body.source;t.generation=body.generation;t.radius=radius;
      t.ox=(nx*c+nz*sn)*reach;t.oz=(-nx*sn+nz*c)*reach;
      t.x=body.pos.x+nx*reach;t.y=finite(body.pos.y);t.z=body.pos.z+nz*reach;
    }
    const shoves=Array.isArray(p.shoves)?p.shoves:[];
    for(let i=0;i<shoves.length&&s.directionCount<CONTACTS;i++){
      const row=shoves[i],dx=finite(row?.dx),dz=finite(row?.dz),length=Math.hypot(dx,dz);
      if(length<.001||!(row.mag>0))continue;
      const d=s.directions[s.directionCount++];d.id=row.id;d.angle=Math.atan2(dz,dx);
      d.weight=clamp(Math.sqrt(row.mag)/35,.45,1.4);
    }
    this.live++;return true;
  }
  _piece(kind,x,z,angle,start,end,width,height,bow,side,reach,phase,opacity,arrival=1,cutoff=-.1,heat=1,
    y=this.composer.slot.y,pitch=null){
    // Keep the existing clearance off the deck at both ends of a span.
    this.composer._piece(kind,x,z,angle,start,end,width,height,bow,side,reach,phase,opacity,arrival,cutoff,heat,
      y+.15,pitch?.cos,pitch?.sin);
  }
  _contacts(s,state){
    let live=0;
    for(let i=0;i<s.targetCount;i++){
      const t=s.targets[i],body=powerBody(state,t.id,this.pose);
      if(!finiteXZ(body?.pos)||(t.generation==null?body.source!==t.entity:body.generation!==t.generation))continue;
      const a=finite(body.rot),c=Math.cos(a),sn=Math.sin(a);
      t.x=body.pos.x+c*t.ox-sn*t.oz;t.y=finite(body.pos.y);t.z=body.pos.z+sn*t.ox+c*t.oz;
      // Retire the link itself, including its last coordinates, when a contact's life ends.
      if(live!==i){s.targets[i]=s.targets[live];s.targets[live]=t;}
      live++;
    }
    s.targetCount=live;
  }
  _parcels(s,age,reduced,kind,angle,reach,source=s){
    if(reduced||age<.045||age>s.life*.42||s.mode==='settle'||s.mode==='interrupt')return;
    const pulse=Math.floor(age/.18);if(pulse<=s.particlePulse)return;s.particlePulse=pulse;
    const p=this.burst;if(this.toLocal)this.toLocal(source.x,source.z,this.local);else{this.local.x=source.x;this.local.z=source.z;}
    p.x=this.local.x;p.y=source.y+.8;p.z=this.local.z;p.dx=Math.cos(angle);p.dz=Math.sin(angle);p.radius=reach;
    p.kind=kind;p.seed=s.seed+pulse*.381966;p.count=s.payload==='bomb_frag'?9:6;p.life=Math.min(.78,s.life*.65);
    p.strength=s.payload==='bomb_goo'?.7:1;this.particles.emit(p);
  }
  _front(s,angle,radius,width,height,phase,alpha,arrival=1,cutoff=-.1,arc=.78){
    this._piece(4,s.x,s.z,angle,-arc,arc*.82,width,height,0,0,radius,phase,alpha,arrival,cutoff,1.05);
  }
  _draw(s,now,reduced,flash){
    this.composer.slot=s;
    const age=Math.max(0,now-s.born),progress=clamp(age/s.life),r=s.radius;
    const clock=reduced?.19:age,seed=s.seed*TAU,a=s.angle;
    const opacity=smooth(age/.045)*(1-smooth((progress-.52)/.48))*(flash?.62:1);
    const cut=clamp((progress-.54)/.45)*1.16-.1;
    if(s.mode==='interrupt'||s.mode==='settle'){
      // A shot-down canister and a spent field do not perform a fresh powered detonation.
      // Two unequal remnants lose material from opposite edges at the existing origin.
      for(let k=0;k<2;k++)this._piece(s.payload==='bomb_goo'?3:6,s.x,s.z,a+k*.91,
        -r*.25,r*.34,r*(k?.12:.22),r*.07,r*.09*(k?1:-1),0,0,seed+k*2.2,
        opacity*.7,1,clamp(progress*(1.25+k*.18))-.1,.23);
      return;
    }
    if(s.parent && age<.32){
      const length=span(s.parent,s,this.span);
      if(length>.1)this._piece(2,s.parent.x,s.parent.z,this.span.angle,0,length,
        1.5,1.2,0,0,0,seed,opacity*(1-age/.32),1,age/.32,.7,s.parent.y,this.span);
    }
    if(s.payload==='bomb_frag'){
      const travel=1-Math.exp(-clock*4.8);
      for(let k=0;k<9;k++){
        const dir=a+k*2.4,tip=r*(.3+travel*(1.45+(k%4)*.4));
        const tail=r*(.13+.46*(1-progress));
        this._piece(6,s.x+s.vx*clock,s.z+s.vz*clock,dir,tip-tail,tip,r*.068,r*.095,
          r*.025,0,0,seed+k,opacity,1,cut,.18+1.45*(1-progress)**3);
      }
      this._parcels(s,age,reduced,'kinetic',a,r*2.4);
    }else if(s.payload==='bomb_concussion'){
      // Broad bowed compression walls carry signed shove directions. In empty space,
      // three unequal open sectors form an interrupted pressure shell, not repeated spokes.
      const count=s.directionCount||3;
      for(let k=0;k<count;k++){
        const dir=s.directionCount?s.directions[k].angle:a+k*2.17;
        const weight=s.directionCount?s.directions[k].weight:.9+k*.11;
        for(let layer=0;layer<2;layer++){
          const delay=k*.026+layer*.10,t=Math.max(0,clock-delay),front=r*(.28+(1-Math.exp(-t*(4.1-layer)))*(2+layer*.6))*weight;
          this._front(s,dir+(layer?.13:0),front,r*(layer?.18:.26),r*(layer?.24:.34),seed+k*1.9+layer,
            opacity*smooth((age-delay)/.075)*(layer?.65:1),1,cut+k*.018,layer?.59:.84);
        }
      }
      this._parcels(s,age,reduced,'repulsor',a,r*2.7);
    }else if(s.payload==='bomb_singularity'){
      const collapse=s.mode==='collapse';
      // Opening is only an unequal inlet handoff, leaving the persistent throat to
      // BombPresentation. Collapse pinches separate reaches before the real shove escapes.
      for(let k=0;k<3;k++){
        const dir=a+k*2.13,delay=k*.048,travel=smooth((age-delay)/.32);
        const x=s.x+Math.cos(dir)*r*.75,z=s.z+Math.sin(dir)*r*.75;
        this._piece(1,x,z,dir+Math.PI,0,r*.78,r*.22,r*.18,r*(k%2?.31:-.23),0,0,
          seed+k*1.8,opacity*smooth((age-delay)/.065),travel,collapse?cut:clamp((progress-.30)*1.65)-.1,.78);
      }
      if(collapse)for(let k=0;k<Math.min(3,s.directionCount);k++){
        const t=Math.max(0,clock-.19-k*.05);
        this._front(s,s.directions[k].angle,r*(.2+(1-Math.exp(-t*4))*2.3),r*.19,r*.25,seed+k*2,
          opacity*smooth((age-.19-k*.05)/.07),1,cut,.66);
      }
      this._parcels(s,age,reduced,'well',a,r*1.2);
    }else if(s.payload==='bomb_goo'){
      // Local wet lobes land at different times; actual victims receive a small deposit.
      // No second full-area goo basin is layered on the persistent field.
      for(let k=0;k<3;k++){
        const dir=a+k*2.26,delay=k*.047;
        this._piece(3,s.x+Math.cos(dir)*r*.17,s.z+Math.sin(dir)*r*.17,dir,-r*.12,r*.55,
          r*(.28-k*.035),r*.09,0,0,0,seed+k*2.5,opacity*.84,clamp((age-delay)/.22),cut+k*.1,.25);
      }
      for(let k=0;k<s.targetCount;k++){
        const t=s.targets[k],dir=Math.atan2(t.z-s.z,t.x-s.x),w=clamp(t.radius*.27,1.3,4);
        this._piece(3,t.x,t.z,dir+Math.PI/2,-w,w*1.2,w,w*.26,0,0,0,seed+k,
          opacity*.78,clamp((age-.07-k*.028)/.20),cut,.28,t.y);
      }
      this._parcels(s,age,reduced,'goo',a,r*.9);
    }else if(s.payload==='bomb_emp'){
      // A miss leaves just the terminals. Both branches end on one routed hit.
      for(let side=-1;side<=1;side+=2)this._piece(6,s.x,s.z,a,-r*.23,r*.19,
        r*.095,r*.14,0,side*r*.18,0,seed,opacity,1,cut,.95);
      for(let k=0;k<s.targetCount;k++){
        const t=s.targets[k],length=span(s,t,this.span);
        if(length<.01)continue;
        const dir=this.span.angle,width=clamp(r*.11,1,2.6);
        const fill=clamp((age-k*.019)/.11);
        this._piece(5,s.x,s.z,dir,0,length,width,width*.8,length*.065,0,0,seed+k,opacity,fill,cut,1.2,s.y,this.span);
        const fork=(reduced||flash) ? .55 : smooth((Math.sin(age*32+k*2)+.2)*1.4);
        if(fork>0)this._piece(5,s.x,s.z,dir,0,length,width*.6,width*.5,-length*.085,0,0,
          seed+k+1.2,opacity*fork,fill,cut,.95,s.y,this.span);
      }
    }else if(s.payload==='bomb_thermite'){
      for(let k=0;k<3;k++){
        const roll=clock*(1.8+k*.34),reach=r*(.42+k*.23+progress*.45);
        this._piece(1,s.x,s.z,a+2.55+k*.32+roll,0,reach,r*(.36-.07*k),r*.28,
          r*.32,0,0,seed+k,opacity,clamp(age/.09),cut,.25+2.4*(1-progress)**2);
      }
      const count=s.directionCount||2;
      for(let k=0;k<count;k++){
        const dir=s.directionCount?s.directions[k].angle:a+(k?1.13:-.28),delay=k*.039;
        const t=Math.max(0,clock-delay),run=r*(.24+1.38*(1-Math.exp(-t*3.6)));
        this._piece(1,s.x,s.z,dir,run*.16,run,r*.19,r*.15,r*.18*(k%2?1:-1),0,0,
          seed+k*2.2,opacity,clamp((age-delay)/.15),cut,.95);
      }
      for(let k=0;k<s.targetCount;k++){
        const t=s.targets[k],dir=Math.atan2(t.z-s.z,t.x-s.x)+Math.PI/2,w=clamp(t.radius*.24,1.1,4.2);
        this._piece(3,t.x,t.z,dir,-w,w*1.1,w,w*.3,0,0,0,seed+k*2.3,
          opacity*smooth((age-.12-k*.025)/.10),1,cut+k*.06,1.4,t.y);
      }
      this._parcels(s,age,reduced,'heat',a,r*1.9);
    }else if(s.payload==='bomb_scrambler'){
      // Sheared sectors fold sideways at different rates. Their late counterfolds
      // develop after the first fronts arrive, rather than spinning the entire object.
      const count=s.directionCount||3;
      for(let k=0;k<count;k++){
        const base=s.directionCount?s.directions[k].angle:a+k*2.09,delay=k*.043;
        const t=Math.max(0,clock-delay),travel=1-Math.exp(-t*(3.6-k*.13));
        const dir=base+(k%2?-1:1)*.39*Math.sin(travel*Math.PI*.82),front=r*(.38+travel*(1.7+k*.09));
        this._front(s,dir,front,r*.22,r*.29,seed+k*2.5,opacity*smooth((age-delay)/.09),1,cut,.64);
        this._piece(1,s.x,s.z,dir+.73,r*.4,r*1.5,r*.17,r*.22,-r*.57,0,0,seed+k,
          opacity*.7*smooth((age-.15-delay)/.10),1,cut+.12,.65);
      }
      this._parcels(s,age,reduced,'skim',a,r*2.1);
    }else if(s.payload==='bomb_anchor'){
      // Every strand terminates on a real p.hits body. No hits means no claimed
      // recipient: only the local source unloading remains visible.
      for(let k=0;k<s.targetCount;k++){
        const t=s.targets[k],length=span(s,t,this.span),dir=this.span.angle;
        const width=clamp(t.radius*.22,1.15,3.2),delay=k*.025,feed=clamp((age-delay)/.23);
        if(length>.01)this._piece(2,s.x,s.z,dir,0,length,width,width*.73,length*.028,0,0,seed+k*1.9,
          opacity*.82,feed,clamp((progress-.36)*1.85)-.1,.73,s.y,this.span);
        const arrive=smooth((age-.19-delay)/.09);
        for(let side=-1;side<=1;side+=2)this._piece(6,t.x,t.z,dir+Math.PI/2,-width*1.6,width*1.4,
          width*.54,width*.6,width*.58,side*width*(.62+(1-arrive)*.7),0,seed+k+side,
          opacity*arrive,1,cut+side*.045,.75,t.y);
      }
      this._piece(6,s.x,s.z,a,-r*.21,r*.18,r*.14,r*.14,r*.09,0,0,seed,
        opacity*.72,clamp(age/.13),cut,.45);
      // No directionless radial spark spray: anchor receivers carry the consequence.
    }
  }
  update(state={}){
    if(this.disposed)return 0;
    const now=finite(worldNowFor(state),this.time);if(now<this.time)this.clear();
    const dt=Math.max(0,now-this.time);this.time=now;
    if(!this.live&&!this.particles.live)return 0;
    const video=state.settings?.video,a11y=state.settings?.accessibility;
    const reduced=!!(motionReducedFromSettings(state.settings)||a11y?.reducedMotion||a11y?.motionReduce);
    const flash=!!(video?.flashReduce||a11y?.flashReduce||a11y?.reducedFlash);
    this.options.reducedMotion=reduced;this.options.reducedFlash=flash;
    if(reduced)this.particles.clear();else this.particles.update(dt,this.options);
    this.batch.begin(now,reduced,flash);this.live=0;this.stats.contacts=0;
    for(const s of this.slots){
      if(!s.alive)continue;
      if(now-s.born>=s.life){
        s.alive=false;s.parent=null;
        for(const t of s.targets)t.entity=null;
        s.targetCount=0;continue;
      }
      this.live++;this._contacts(s,state);this.stats.contacts+=s.targetCount;this._draw(s,now,reduced,flash);
    }
    this.composer.endFrame();
    this.stats.live=this.live;this.stats.surfaces=this.batch.count;this.stats.particles=this.particles.live;
    return this.live;
  }
  reproject(dx,dz){if(this.disposed)return;this.batch.reproject(dx,dz);this.particles.reproject(dx,dz);}
  clear(){
    if(this.disposed)return;
    for(const s of this.slots){
      s.alive=false;s.recipe=null;s.targetCount=0;s.parent=null;
      for(const t of s.targets)t.entity=null;
    }
    this.mesh.visible=false;
    this.delivered=new WeakSet();
    this.live=0;this.particles.clear();this.batch.begin(this.time);this.batch.end();
    this.stats.live=this.stats.surfaces=this.stats.particles=this.stats.contacts=0;
  }
  dispose(){if(this.disposed)return;this.clear();this.particles.dispose();this.batch.dispose();this.disposed=true;}
}

// The action and bomb owners deliberately use the exact same linked program.
export function createBombDetonationPrecompileMesh(){
  const mesh=createActionPrimitivePrecompileMesh();mesh.name='SF_Precompile_BombReleaseMatter';return mesh;
}
