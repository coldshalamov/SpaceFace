// Loaded receiver shoulders and the released body's short unloading wake. The native
// Massline owner still decides destination, rating, admission and physical trajectory.
import * as THREE from 'three';
import { presentedAnchorXZ } from '../presentedAnchor.js';
import { resetMasslineChainReadout } from '../masslineChainReadout.js';
import { SweptSurfaceBatch } from '../forceLanguage/sweptSurfaceBatch.js';
import { ActionPrimitiveComposer } from './actionPrimitives.js';
import { finiteXZ } from '../../core/math.js';

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
const seedFor=id=>{let h=2166136261;for(const c of String(id??'point'))h=Math.imul(h^c.charCodeAt(0),16777619);return(h>>>0)/4294967296;};

export class MasslineReleaseMatter {
  constructor(scene,toLocal=null,name='SF_MasslineReleaseMatter'){
    this.batch=new SweptSurfaceBatch(scene,{capacity:12,name,fieldVolume:true});
    this.mesh=this.batch.mesh;this.composer=new ActionPrimitiveComposer(this.batch,null,toLocal);
    this.slot={x:0,y:1,z:0,born:0,seed:0,recipe:{life:1,color:new THREE.Color()}};
    this.active=false;this.age=0;this.life=.88;this.body=null;this.targetId=null;
    this.receiverActive=false;this.receiverBody=null;this.receiverId=null;
    this.receiverStage=null;this.receiverReleasedAt=0;
    this.axis=0;this.radius=1;this.score=0;this.disposed=false;
    this.ends=[{},{}];
    this.ending=null;this.chain=null;this.releaseState=null;this.carry=null;
    this.box=new THREE.Box3();
  }
  _height(body,fallback=1){
    const root=body?.view?.root;if(!root)return fallback;
    root.updateWorldMatrix(true,true);this.box.setFromObject(root,true);
    // Work on the visible upper shoulder, never through an opaque receiver centre.
    return this.box.isEmpty()?fallback:this.box.max.y*.72+this.box.min.y*.28;
  }
  receiver(plan,body,now,fade=1){
    if(this.disposed)return false;
    if(!plan?.visible || plan.stage==='held'){
      if(this.receiverActive||this.mesh.visible)this.clear();
      return false;
    }
    const s=this.slot,p=this.composer;
    if(!this.receiverActive||this.receiverId!==plan.targetId||this.receiverBody!==body){
      s.born=now;s.seed=seedFor(plan.targetId);s.y=this._height(body,plan.y);
      this.receiverId=plan.targetId;this.receiverBody=body;this.receiverActive=true;
      this.receiverStage=null;
    }
    if(plan.stage!==this.receiverStage){this.receiverStage=plan.stage;this.receiverReleasedAt=now;}
    s.x=plan.centerX;s.z=plan.centerZ;s.recipe.color.setRGB(plan.colorR,plan.colorG,plan.colorB);
    const age=Math.max(0,now-s.born),reduced=plan.reducedMotion;
    const r=plan.radius,w=clamp(r*.15,1.4,2.7);
    const quality=plan.quality==='razor'?3:plan.quality==='clean'?2:plan.quality==='good'?1:0;
    const loaded=plan.windowOpen||plan.stage==='released';
    const alpha=fade*(plan.reducedFlash?.58:1)*(.62+plan.proximity*.24);
    const basis=Number.isFinite(body?.rot)?body.rot:plan.startAngle;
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
      end.length=Math.min(18,line.length*.22);
    }
    const tint=cable.mesh.material.uniforms?.uRopeColor?.value?.[0];
    if(tint)this.slot.recipe.color.copy(tint);
    return true;
  }
  _drawEnds(reduced,flash){
    const t=clamp(this.age/.21);
    if(t>=1)return;
    const u=reduced ? .65 : smooth(t),alpha=(1-t*t)*(flash ? .46 : .86);
    const y=this.slot.y;
    for(let i=0;i<2;i++){
      const e=this.ends[i],len=e.length;
      this.slot.y=e.y-1.1; // ActionPrimitiveComposer adds its surface lift.
      if(this.ending==='loaded'){
        // The winding folds into the two fittings it actually left. Its
        // split ends are followed by one crescent of recoil per fitting.
        for(let j=0;j<2;j++){
          const tail=len*(1-u)*(1.32-j*.38);
          const side=(i?-1:1)*(j?-1:1);
          this.composer.piece(2,e.x,e.z,e.angle+side*u*.32,0,tail,1.09-j*.34,.65,
            side*(1-u)*len*.19,0,0,i+j,alpha,1,-.1,1.44);
        }
        if(!reduced&&!flash&&len>1){
          const open=.38+.58*u;
          this.composer.piece(4,e.x,e.z,e.angle,-open,open,1.24-u*.54,1.32,
            0,0,len*(1.28-u*.90),i*2.8,alpha*.93,1,-.1,1.28+this.score*.44);
        }
      }else{
        const snap=this.ending==='snap';
        for(let j=-1;j<=1;j++){
          if(!snap&&!j)continue;
          const spread=snap ? .23+.42*u : .42+u*.86;
          this.composer.piece(2,e.x,e.z,e.angle+j*spread,0,
            len*(snap?(1-.58*u)*(.68+j*.21):.32),snap ? .38 : .76,.34,
            j*(snap?1.3:-1.1),0,0,i+j,alpha,1,-.1,1);
        }
      }
    }
    this.slot.y=y;
  }
  release(body,now,score=0,ending=null){
    if(this.disposed||body?.alive===false||!finiteXZ(body?.pos)||!finiteXZ(body?.vel))return false;
    if(!ending&&Math.hypot(body.vel.x,body.vel.z)<1e-4)return false;
    this.clear();this.body=body;this.targetId=body.id;this.active=true;this.age=0;
    this.generation=body.occupantGeneration;
    this.ending=ending;
    this.life=ending && ending!=='loaded' ? .21 : .88;
    this.axis=Math.atan2(body.vel.z,body.vel.x);
    this.radius=Math.max(1,Number.isFinite(body.radius)?body.radius:1);
    this.score=clamp(score);this.slot.born=now;this.slot.seed=seedFor(body.id);
    this.slot.y=ending?1:this._height(body,1);this.slot.recipe.color.setRGB(.49,.89,1);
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
    const speed=finiteXZ(body.vel)?Math.hypot(body.vel.x,body.vel.z):0;
    if(speed>1e-4)this.axis=Math.atan2(body.vel.z,body.vel.x);
    const a=this.axis,c=Math.cos(a),sn=Math.sin(a),motion=reduced?0:age;
    presentedAnchorXZ(body,1,s,-1,state);
    this.batch.begin(now,reduced,flash);p.slot=s;
    if(this.ending){
      this._drawEnds(reduced,flash);
      if(this.ending!=='loaded'||speed<1e-4){this.batch.end();return this.mesh.visible;}
    }
    for(let i=0;i<3;i++){
      const delay=i*.045,elapsed=Math.max(0,age-delay),side=i===1?-1:1;
      const feed=clamp(elapsed/.11),cut=clamp((elapsed-.17-i*.025)/(.47-i*.04))-.10;
      const cool=1-smooth((elapsed-.37-i*.025)/.43),alpha=smooth(elapsed/.045)*cool*(flash?.58:1);
      if(alpha<.005)continue;
      // The wake leaves the real rear/side of the flying mass. Extent is a few
      // body radii, capped in world units; each fold peels and drains separately.
      const flank=side*r*(i===2?.48:.82),rear=r*(i===2?.88:.40);
      const x=s.x-c*rear-sn*flank,z=s.z-sn*rear+c*flank;
      const length=clamp(Math.min(speed*.18,r*(1.45+i*.31)),1,21);
      const peel=reduced?0:(1-Math.exp(-motion*(2.6+i*.7)))*w*side*(.55+i*.16);
      p.piece(1,x,z,a+Math.PI+side*(.12+i*.045),0,length,w*(1-i*.17),w*(.9-i*.14),
        side*w*(.44+i*.13),peel,0,i*2.1,alpha,feed,cut,1.25+this.score*.38-i*.15);
      p.piece(2,x,z,a+Math.PI+side*.20,length*.22,length*.62,w*.52,w*.42,side*w*.30,
        peel*.65,side,i*2.7,alpha*.78,clamp((elapsed-.06)/.10),cut+.13,1.55);
    }
    this.batch.end();return this.mesh.visible;
  }
  clear(){
    this.ending=null;this.chain=null;this.releaseState=null;this.carry=null;
    this.active=false;this.receiverActive=false;this.body=null;this.targetId=null;
    this.receiverBody=null;this.receiverId=null;
    if(!this.disposed){this.batch.begin();this.batch.end();}
  }
  reproject(dx,dz){this.batch.reproject(dx,dz);}
  dispose(){if(this.disposed)return;this.clear();this.disposed=true;this.batch.dispose();}
}
