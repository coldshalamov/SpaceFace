import { channels } from './dischargeChannels.js';
import { ActionMatter, ARC, FLOW, FRONT, SPARK } from './actionMatter.js';
import { CaptureJaws } from './captureJaws.js';
import { createMaterialContactRead } from './materialDirector.js';
import { presentPressureFront } from '../weapons/distortionField.js';

const { sin, cos, exp, floor, min, max, PI } = Math;
const TAU=2*PI;
const GOLD=[1.2,.40,.065], AMBER=[3.2,1.84,.57];
const BLUE=[.13,.68,1.4], WHITE=[2.5,3.3,3.8], JADE=[.08,1.24,.88], VIOLET=[.52,.26,1.8];

const fraction=x=>x-floor(x);
function smooth(x) {
  const u=min(1,max(0,x));
  return u*u*(3-2*u);
}

// The contact is resolved by ActionVfx, including socket motion and replacement
// of a ship with another occupant. Only numeric coordinates enter the draw stream.
export class ContactEffects extends ActionMatter {
  constructor(parent,toLocal) {
    super(parent);
    this.toLocal=toLocal;
    this.local={x:0,z:0};
    this.flowParams=[0,0,0];
    this.jaws=new CaptureJaws(parent);
    this.light=createMaterialContactRead();
  }
  begin(active){
    super.begin(active);
    this.jaws.count=0;
    this.light.active=false;
    this.light.intensity=0;
  }
  illuminate(x,y,z,color,peak,range) {
    const light=this.light, intensity=this.gain*peak;
    if(this.suppressLight||intensity<=light.intensity)return;
    light.active=true;
    light.intensity=intensity;
    light.x=x; light.y=y; light.z=z;
    light.r=color[0]; light.g=color[1]; light.b=color[2]; light.range=range;
  }
  end(){super.end();this.jaws.end();}
  reproject(dx,dz){
    super.reproject(dx,dz);this.jaws.reproject(dx,dz);
    if(this.light.active){this.light.x+=dx;this.light.z+=dz;}
  }
  dispose(){this.jaws.dispose();super.dispose();}
  random(i) {
    return fraction(sin((this.seed+i)*94.17+314.42)*13371.71);
  }
  render(s,now,since,reduced,flash) {
    const event=s.event;
    if(event!=='fields:specialistDisrupt'&&event!=='beam:transferred'&&event!=='beam:repaired'
        &&event!=='well:fling'&&event!=='well:capture')return false;
    const age=max(0,now-s.born);
    this.suppressLight=flash;
    this.gain=smooth(age/.06)*(1-smooth((since/s.recipe.life-.46)/.54))*(flash?.36:1);
    this.limit=min(this.stream.count,this.count+this.allowance);
    this.seed=s.seed*107;
    const t=reduced?.25:age;
    const r=max(2.5,s.radius);
    let x=s.x,z=s.z;
    if(this.toLocal){
      this.toLocal(x,z,this.local);
      x=this.local.x; z=this.local.z;
    }
    const y=s.y+1.1;
    switch(event){
      case 'fields:specialistDisrupt': this.discharge(x,y,z,s.angle,r,t,reduced);break;
      case 'beam:transferred': this.transfer(s,x,y,z,t,reduced);break;
      case 'beam:repaired': this.repair(x,y,z,s.angle,r,t,reduced);break;
      case 'well:fling':
        if(!s.frontLaunched){
          s.frontLaunched=true;
          if(!reduced&&!flash&&age<.12)presentPressureFront(this.mesh.parent?.parent,x,y,z,s.angle,r);
        }
        this.pressure(x,y,z,s.angle,r,t);break;
      case 'well:capture': this.capture(x,y,z,s.angle,r,t,reduced);break;
    }
    return true;
  }
  contact(x,y,z,size,color,gain) {
    this.dot(x,y,z,size*3,color,.32*gain);
    this.dot(x,y,z,size,color,1.28*gain);
    this.mark(x,y,z,0,size*1.26,size*.12,SPARK,WHITE,.86*gain);
  }
  filings(x,y,z,a,r,t,count,strength) {
    for(let i=0;i<count;i++){
      const d=a+(this.random(i+80)-.5)*2.84;
      const k=fraction(this.random(i)+t*(1.6+this.random(i+311)*2.6));
      const distance=r*(.22+this.random(i+43))*(1-(1-k)**2);
      this.mark(x+cos(d)*distance,y+sin(k*PI)*3,z+sin(d)*distance,d,
        .18+2.4*(1-k)**2*this.random(i+5),.085+.094*this.random(i+3),SPARK,i%3?GOLD:AMBER,strength*(1-k));
    }
  }

  // The bake orders segments by growth time. A second strike follows the
  // conducting channels on the way back, briefly whitening their high-current
  // trunks. Rotation is stable over a strike, never resampled per frame.
  discharge(x,y,z,a,r,t,reduced) {
    const strike=reduced?0:min(2,floor(t*4.8));
    const phase=reduced?.6:min(1,t*4.8-strike);
    const angle=a+this.seed+strike*2.4;
    const channel=channels[(floor(this.seed)+strike)%channels.length];
    const scale=r*.020,c=cos(angle)*scale,d=sin(angle)*scale;
    const stop=floor(channel.length/5*min(1,.07+phase*3.4))*5;
    const pulse=1-smooth((phase-.32)/.68);
    const constrained=this.allowance<384;
    const base=y+min(5,r*.38);
    this.illuminate(x,base+7,z,VIOLET,.17+1.05*pulse,32);
    for(let j=0;j<stop&&this.count<this.limit;j+=5){
      const current=channel[j+4]*.01;
      if(constrained&&current<.28)continue;
      const ax=channel[j]-128,az=channel[j+1]-128,bx=channel[j+2]-128,bz=channel[j+3]-128;
      const u=x+c*ax-d*az,v=z+d*ax+c*az,q=x+c*bx-d*bz,w=z+d*bx+c*bz;
      const h=base+scale*5*sin(ax*.12+az*.086),g=base+scale*5*sin(bx*.12+bz*.086);
      const returning=max(0,1-Math.abs(phase-.54+.22*j/channel.length)*6);
      const strength=(.28+.72*pulse)*(.19+.84*current+.44*returning);
      this.line(u,h,v,q,g,w,.49+.42*current,ARC,VIOLET,strength);
      if(current>.53&&!constrained){
        this.line(u,h,v,q,g,w,.41,ARC,WHITE,strength*(.28+returning*.56));
        if(j%20===0)this.dot(u,h,v,r*.126,VIOLET,strength*.33);
      }
      if(j<30)this.dot(u,h,v,r*.23,VIOLET,strength*.27);
    }
  }
  transfer(s,x,y,z,t,reduced) {
    if(!s.hasSource){
      this.contact(x,y,z,3.1,BLUE,.96);
      return;
    }
    let X=s.sx,Z=s.sz;
    if(this.toLocal){
      this.toLocal(X,Z,this.local);
      X=this.local.x;Z=this.local.z;
    }
    const Y=s.sy+1.1,dx=x-X,dy=y-Y,dz=z-Z;
    const len=Math.hypot(dx,dy,dz);
    if(len<.5){this.contact(x,y,z,3.1,BLUE,.96);return;}
    this.contact(X,Y,Z,2.5,BLUE,.68);
    this.contact(x,y,z,3.1,BLUE,.96);
    const angle=Math.atan2(dz,dx),sideX=-sin(angle),sideZ=cos(angle);
    const speed=t*1.3;
    this.illuminate(x,Y+dy+6,z,BLUE,.22+.21*cos(speed*TAU)**2,19);
    this.flowParams[0]=t%100;
    this.line(X,Y,Z,x,y,z,min(6,len*.18),FLOW,this.flowParams,1.12);
    const count=min(reduced?24:124,this.allowance-7);
    for(let i=0;i<count;i++){
      const k=fraction(this.random(i)+speed*(.89+.19*this.random(i+3)));
      const envelope=sin(k*PI)*min(3.4,len*.09);
      const pocket=.5+.5*cos((k-speed*.92)*TAU*2);
      const spread=envelope*((this.random(i+2)-.5)*1.05+.3*sin(k*6-t*5));
      const u=X+dx*k+sideX*spread,v=Z+dz*k+sideZ*spread;
      const h=Y+dy*k+envelope*cos(k*9-t*5+i*2.4)*.46;
      const f=(.26+.72*this.random(i+1))*(.26+.59*pocket*pocket);
      const b=min(.08+.40*this.random(i+7),k*len,(1-k)*len)/len;
      this.line(u-dx*b,h-dy*b,v-dz*b,u+dx*b,h+dy*b,v+dz*b,
        .067+.067*this.random(i+3),SPARK,i%12?BLUE:WHITE,f);
    }
  }
  repair(x,y,z,a,r,t,reduced) {
    const d=a+PI*.5,k=sin(t*4.1)*r*.37,u=x+cos(d)*k,v=z+sin(d)*k;
    const f=.71+.29*sin(t*26)**2;
    const h=y+min(3,r*.25);
    this.illuminate(u,h+5,v,JADE,1.15*f,21);
    if(!reduced){
      this.filings(u,h,v,a,r*.82,t,32,1.3*f);
      for(let i=0;i<24;i++){
        const g=fraction(i/24+t*1.6),w=a+(this.random(i+9)-.5)*2.7;
        this.dot(u+cos(w)*r*g*.65,h+g*2,v+sin(w)*r*g*.65,
          .54+.76*this.random(i),i%4?JADE:WHITE,(1-g)*.65);
      }
    }
    // Weld bead cools in place behind the torch.
    for(let j=0;j<10;j++){
      const o=sin((t-j*.022)*4.1)*r*.37;
      this.dot(x+cos(d)*o,h-.2,z+sin(d)*o,1.5-j*.078,j<3?WHITE:JADE,.73-j*.067);
    }
    this.contact(u,h,v,2.2,JADE,f);
    this.dot(u,h,v,1.61,WHITE,1);
  }
  pressure(x,y,z,a,r,t) {
    const radius=r*(.68+1.89*(1-exp(-t*5))),span=2.38;
    const h=y+min(2,r*.16);
    this.illuminate(x+cos(a)*r,y+9,z+sin(a)*r,BLUE,.85*exp(-t*7),r*2.5);
    this.flowParams[0]=t;this.flowParams[1]=fraction(this.seed);
    const dx=cos(a)*radius,dz=sin(a)*radius;
    this.line(x+dx*.03,h,z+dz*.03,x+dx*1.15,h,z+dz*1.15,radius*1.1,FRONT,this.flowParams,1);
    // Fast grains collect at the lip; the heavier grains trail it.
    for(let i=0;i<135&&this.count<this.limit;i++){
      const o=this.random(i)-.5,d=a+o*span,l=radius*(1-.56*this.random(i+33)**2);
      this.mark(x+cos(d)*l,h,z+sin(d)*l,d,.11+.62*this.random(i+6),.107,SPARK,
        i%8?BLUE:WHITE,(1-4*o*o)*this.random(i+2)*.84);
    }
  }
  capture(x,y,z,a,r,t,reduced) {
    this.illuminate(x,y+r*.85,z,BLUE,.38+.9*exp(-((t-.16)**2)/.003),r*2);
    for(let i=0;i<3;i++){
      const load=reduced?0:max(0,1-(t-i*.017)*4.9)**2;
      const d=a+i*TAU/3,l=r*(.92+load*.58),b=d+PI*.5;
      const u=x+cos(d)*l,v=z+sin(d)*l,h=y+min(2,r*.16);
      this.jaws.seat(u,h,v,r,d,load,this.gain);
      this.mark(u+cos(d)*r*.058,h+r*.14,v+sin(d)*r*.058,b,r*.12,r*.032,SPARK,GOLD,1);
      for(let side=-1;side<=1;side+=2){
        const q=u+side*cos(b)*r*.26;
        const w=v+side*sin(b)*r*.26;
        this.dot(q,h+r*.18,w,r*.082,BLUE,.86);
        if(!reduced&&load<.08&&t<.38){
          this.filings(q-cos(d)*r*.21,h+.3,w-sin(d)*r*.21,d+side*1.5,r*.35,t,7,.94*(1-smooth((t-.17)/.21)));
        }
      }
    }
  }
}
