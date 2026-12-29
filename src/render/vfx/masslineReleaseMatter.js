// Loaded receiver shoulders and the released body's short unloading wake. The native
// Massline owner still decides destination, rating, admission and physical trajectory.
import * as THREE from 'three';
import { MASSLINE_CABLE_SEGMENT_CAPACITY } from '../masslinePresentation.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { resetMasslineChainReadout } from '../masslineChainReadout.js';
import { createActionSurfaceBatch, ActionPrimitiveComposer } from './actionPrimitives.js';
import { finite, finiteXZ } from '../../core/math.js';

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
const seedFor=id=>{let h=2166136261;for(const c of String(id??'point'))h=Math.imul(h^c.charCodeAt(0),16777619);return(h>>>0)/4294967296;};

export class MasslineReleaseMatter {
  constructor(scene,toLocal=null,name='SF_MasslineReleaseMatter'){
    this.batch=createActionSurfaceBatch(scene,{capacity:12,name});
    this.mesh=this.batch.mesh;this.composer=new ActionPrimitiveComposer(this.batch,null,toLocal);
    this.slot={x:0,y:1,z:0,born:0,seed:0,recipe:{life:1,color:new THREE.Color()}};
    this.active=false;this.age=0;this.life=.88;this.body=null;this.targetId=null;
    this.receiverActive=false;this.receiverBody=null;this.receiverId=null;
    this.receiverStage=null;this.receiverReleasedAt=0;
    this.axis=0;this.radius=1;this.score=0;this.disposed=false;
    this.ends=[{},{}];
    this.ending=null;this.chain=null;this.releaseState=null;this.carry=null;
    this.lift=1;this.last=0;
    this.path=new Float64Array(3*(MASSLINE_CABLE_SEGMENT_CAPACITY+1));
    this.tail=new THREE.Vector3();this.head=new THREE.Vector3();
  }
  _height(body,fallback=1){
    // A local offset survives a climb. Use the mounted hull, excluding large
    // transient plumes and shields, without walking vertices on a cut.
    const data=body?.view?.root?.userData;
    const box=data?.hull?.userData?.visualBounds||data?.visualBounds;
    return box?.size?.[1]>0 ? finite(box.center?.[1])+box.size[1]*.22 : fallback;
  }
  receiver(plan,body,now,fade=1){
    if(this.disposed)return false;
    if(!plan?.visible || plan.stage==='held'){
      if(this.receiverActive||this.mesh.visible)this.clear();
      return false;
    }
    const s=this.slot,p=this.composer;
    if(!this.receiverActive||this.receiverId!==plan.targetId
      ||(plan.stage!=='released'&&(this.receiverBody!==body||this.generation!==body?.occupantGeneration))){
      s.born=now;s.seed=seedFor(plan.targetId);this.lift=this._height(body,1.5);
      this.receiverId=plan.targetId;this.receiverBody=body;this.receiverActive=true;
      this.generation=body?.occupantGeneration;
      this.receiverStage=null;
    }
    if(plan.stage!==this.receiverStage){this.receiverStage=plan.stage;this.receiverReleasedAt=now;}
    s.y=plan.y+this.lift-1.5;
    s.x=plan.centerX;s.z=plan.centerZ;s.recipe.color.setRGB(plan.colorR,plan.colorG,plan.colorB);
    const age=Math.max(0,now-s.born),reduced=plan.reducedMotion;
    const r=plan.radius,w=clamp(r*.15,1.4,2.7);
    const quality=plan.quality==='razor'?3:plan.quality==='clean'?2:plan.quality==='good'?1:0;
    const loaded=plan.windowOpen||plan.stage==='released';
    const alpha=fade*(plan.reducedFlash?.58:1)*(.62+plan.proximity*.24);
    const basis=plan.startAngle;
    // No circular arcs around latched/held bodies (owner 2026-11-23): while merely held,
    // keep the receiver clean; when an aiming window or release rating is active, paint a
    // pair of short straight tangent flanking ticks along the body's heading rather than a ring.
    this.batch.begin(now,reduced,plan.reducedFlash);p.slot=s;
    // Keep all four ratings legible even on a receiver larger than the screen cap.
    const len=clamp(r*.65,4,10)+quality*1.4,lift=w*.55;
    const cutoff=plan.stage==='released'?clamp((now-this.receiverReleasedAt-.06)/.27)-.1:-.1;
    const feed=clamp(age/.16);
    const c=Math.cos(basis),sn=Math.sin(basis);
    for(let side=-1;side<=1;side+=2){
      const ox=s.x-sn*side*(r+w*.45),oz=s.z+c*side*(r+w*.45);
      p.piece(2,ox,oz,basis,-len*.45,len*.55,w*.48,lift,w*.18*side,0,0,
        side>0?1.7:3.1,alpha*(loaded?1:.78),feed,cutoff,loaded?1.35:.85);
    }
    this.batch.end();return this.mesh.visible;
  }
  // Capture only the two terminal folds. The centreline is frame-local and
  // reused on the next draw, so translate each tangent at its own world socket.
  unload(cable,body,now,ending){
    const line=cable.centerline,e=cable.endpointScratch;
    if(!line?.segments||!e||!this.release(body,now,0,ending))return false;
    for(let i=0;i<2;i++){
      const end=this.ends[i],k=i?line.segments:0,j=k+(i?-1:1);
      end.x=i?e.bx:e.ax;end.z=i?e.bz:e.az;end.y=(i?e.by:e.ay)??1;
      end.angle=Math.atan2(line.z[j]-line.z[k],line.x[j]-line.x[k]);
      const rise=finite(line.dy),span=Math.hypot(line.length,rise)||1;
      end.pitchCos=line.length/span;end.pitchSin=(i?-rise:rise)/span;
      end.length=Math.min(18,span*.22);
    }
    if(ending==='loaded' && !cable.ropeFrame?.plain && Math.hypot(line.length,finite(line.dy))>0){
      // Take the last drawn bend with us. World positions survive a camera
      // rebase and a new latch reusing the cable before this packet arrives.
      const n=this.last=line.segments;
      this.load=clamp(finite(cable.ropeFrame?.load));
      for(let i=0;i<=n;i++){
        this.path[3*i]=e.bx+line.x[i]-line.x[n];
        this.path[3*i+1]=line.ay+line.dy*line.along[i];
        this.path[3*i+2]=e.bz+line.z[i]-line.z[n];
      }
    }
    const tint=cable.mesh.material.uniforms?.uRopeColor?.value?.[0];
    if(tint)this.slot.recipe.color.copy(tint);
    return true;
  }
  _point(out,u){
    const i=Math.min(this.last-1,Math.floor(this.last*u)),k=i*3,t=this.last*u-i,p=this.path;
    return out.set(p[k]+(p[k+3]-p[k])*t,p[k+1]+(p[k+4]-p[k+1])*t,p[k+2]+(p[k+5]-p[k+2])*t);
  }
  _kick(){
    // A white-hot head and a thinner aftercurrent briefly outrun the unravelling
    // ends. Only the short loaded section lights up, leaving the firing lane clear.
    const t=this.age/(.145-.036*this.load);
    if(!this.last||t<=0||t>=1)return;
    const head=t*1.28,charge=.44+.34*this.load+.22*this.score;
    for(let part=0;part<2;part++){
      const u=clamp(head-(part?.28:.10)),v=clamp(head-(part?.10:0));
      if(v<=u)continue;
      const a=this._point(this.tail,u),b=this._point(this.head,v);
      const dx=b.x-a.x,dz=b.z-a.z,dy=b.y-a.y,d=Math.hypot(dx,dz),len=Math.hypot(d,dy);
      if(len<.15)continue;
      const w=(part?.64:1.3)*charge;
      this.composer.piece(2,a.x,a.z,Math.atan2(dz,dx),0,len,w,w,0,0,0,part*2.7,
        (part?.66:1)*charge,1,-.1,part?1.35:2.3,a.y-1.1,d/len,dy/len);
    }
  }
  _drawEnds(reduced,flash){
    const t=clamp(this.age/.21);
    if(t>=.999)return;
    const u=reduced ? .65 : smooth(t),alpha=(1-t*t)*(flash ? .46 : .86);
    if(!reduced&&!flash)this._kick();
    const y=this.slot.y;
    for(let i=0;i<2;i++){
      const e=this.ends[i],len=e.length;
      this.slot.y=e.y-1.1; // ActionPrimitiveComposer adds its surface lift.
      if(this.ending==='loaded'){
        // The winding folds into the two fittings it actually left. Its
        // split ends are followed by one crescent of recoil per fitting.
        for(let j=0;j<2;j++){
          // The short split ends recoil before the third wake peels off.
          // Their two slots then belong to that wake, even on a slow frame.
          const split=j&&!reduced ? 1-smooth((this.age-.034)/.056) : 1;
          if(split<=0)continue;
          const tail=len*(1-u)*(1.32-j*.38)*split;
          const side=(i?-1:1)*(j?-1:1);
          this.composer.piece(2,e.x,e.z,e.angle+side*u*.32,0,tail,1.09-j*.34,.65,
            side*(1-u)*len*.19,0,0,i+j,alpha*split,1,-.1,1.44,this.slot.y,e.pitchCos,e.pitchSin);
        }
        if(!reduced&&!flash&&len>1){
          const open=.38+.58*u;
          this.composer.piece(4,e.x,e.z,e.angle,-open,open,1.24-u*.54,1.32,
            0,0,len*(1.28-u*.90),i*2.8,alpha*.93,1,-.1,1.28+this.score*.44,this.slot.y,e.pitchCos,e.pitchSin);
        }
      }else{
        const snap=this.ending==='snap';
        for(let j=-1;j<=1;j++){
          if(!snap&&!j)continue;
          const spread=snap ? .23+.42*u : .42+u*.86;
          this.composer.piece(2,e.x,e.z,e.angle+j*spread,0,
            len*(snap?(1-.58*u)*(.68+j*.21):.32),snap ? .38 : .76,.34,
            j*(snap?1.3:-1.1),0,0,i+j,alpha,1,-.1,1,this.slot.y,e.pitchCos,e.pitchSin);
        }
      }
    }
    this.slot.y=y;
  }
  release(body,now,score=0,ending=null){
    if(this.disposed||body?.alive===false||!finiteXZ(body?.pos)||!finiteXZ(body?.vel))return false;
    if(!ending&&Math.hypot(body.vel.x,finite(body.vel.y),body.vel.z)<1e-4)return false;
    this.clear();this.body=body;this.targetId=body.id;this.active=true;this.age=0;
    this.generation=body.occupantGeneration;
    this.ending=ending;
    this.life=ending && ending!=='loaded' ? .21 : .88;
    this.axis=Math.atan2(body.vel.z,body.vel.x);
    this.radius=Math.max(1,Number.isFinite(body.radius)?body.radius:1);
    this.score=clamp(score);this.slot.born=now;this.slot.seed=seedFor(body.id);
    this.lift=ending?1:this._height(body,1);
    this.slot.y=finite(body.pos.y)+this.lift;this.slot.recipe.color.setRGB(.49,.89,1);
    return true;
  }
  updateRelease(now,body,reduced=false,flash=false){
    if(this.disposed||!this.active)return false;
    const s=this.slot;this.age=now-s.born;
    const chain=this.chain,state=this.releaseState;
    const stale=this.age<0||body!==this.body||body?.id!==this.targetId
      ||body?.occupantGeneration!==this.generation||body?.alive===false||!finiteXZ(body?.pos);
    if(chain){
      if(!chain.active||chain.thrownId!==this.targetId||chain.phase!=='flying'){
        this.clear();return false;
      }
      // Keep the accepted contact and its aftermath available to the readout,
      // but retire the id before another collision can claim the throw.
      if(chain.nodeCount>1&&!stale){
        chain.thrownId=null;
        this.clear();return false;
      }
      if(stale||(this.carry&&(body.carry!==this.carry||state.tick>=this.carry.expiresTick))){
        resetMasslineChainReadout(chain);
        this.clear();return false;
      }
    }
    if(stale){this.clear();return false;}
    if(this.age>=this.life){
      // The wake is short. While the release node is waiting for contact,
      // retain only the life check on the same scheduled owner, no draw.
      if(!chain){this.clear();return false;}
      if(this.mesh.visible){this.batch.begin();this.batch.end();}
      return false;
    }
    const p=this.composer,age=this.age,r=this.radius,w=clamp(r*.23,1.05,3.0);
    const run=finiteXZ(body.vel)?Math.hypot(body.vel.x,body.vel.z):0;
    const vy=finite(body.vel?.y),speed=Math.hypot(run,vy);
    const cp=speed>1e-4?run/speed:1,sp=speed>1e-4?-vy/speed:0;
    if(run>1e-4)this.axis=Math.atan2(body.vel.z,body.vel.x);
    const a=this.axis,c=Math.cos(a),sn=Math.sin(a),motion=reduced?0:age;
    readPresentedPose(body,state,s);s.y+=this.lift;
    this.batch.begin(now,reduced,flash);p.slot=s;
    if(this.ending){
      this._drawEnds(reduced,flash);
      if(this.ending!=='loaded'||speed<1e-4){this.batch.end();return this.mesh.visible;}
    }
    for(let i=0;i<3;i++){
      // The last pair takes the two slots released by the split ends at 90 ms.
      const delay=i===2?.092:i*.029,elapsed=Math.max(0,age-delay),side=i===1?-1:1;
      const feed=clamp(elapsed/.11),cut=clamp((elapsed-.17-i*.025)/(.47-i*.04))-.10;
      const cool=1-smooth((elapsed-.37-i*.025)/.43),alpha=smooth(elapsed/.045)*cool*(flash?.58:1);
      if(alpha<.005)continue;
      // The wake leaves the real rear/side of the flying mass. Extent is a few
      // body radii, capped in world units; each fold peels and drains separately.
      const flank=side*r*(i===2?.48:.82),rear=r*(i===2?.88:.40);
      const x=s.x-c*rear*cp-sn*flank,z=s.z-sn*rear*cp+c*flank,y=s.y+rear*sp;
      // After the kick each stream necks down and leaves a clear
      // approach to the next collision. Heavy throws keep the leading edge.
      const runOut=reduced?1:1-.55*smooth((elapsed-.16)/.36);
      const length=clamp(Math.min(speed*.18,r*(1.84-i*.37+.26*this.score))*runOut,1,21);
      const peel=reduced?0:(1-Math.exp(-motion*(4.2+i*.7)))*w*side*(.42+i*.28);
      p.piece(1,x,z,a+Math.PI+side*(.12+i*.045),0,length,w*(1-i*.17),w*(.9-i*.14),
        side*w*(.44+i*.13),peel,0,i*2.1,alpha,feed,cut,1.25+this.score*.38-i*.15,y,cp,sp);
      p.piece(2,x,z,a+Math.PI+side*.20,length*.22,length*.62,w*.52,w*.42,side*w*.30,
        peel*.65,side,i*2.7,alpha*.78,clamp((elapsed-.06)/.10),cut+.13,1.55,y,cp,sp);
    }
    this.batch.end();return this.mesh.visible;
  }
  clear(){
    this.last=0;this.ending=null;this.chain=null;this.releaseState=null;this.carry=null;
    this.active=false;this.receiverActive=false;this.body=null;this.targetId=null;
    this.receiverBody=null;this.receiverId=null;
    if(!this.disposed){this.batch.begin();this.batch.end();}
  }
  reproject(dx,dz){this.batch.reproject(dx,dz);}
  dispose(){if(this.disposed)return;this.clear();this.disposed=true;this.batch.dispose();}
}
