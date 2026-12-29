// Offline look development for fuel and vented soot. Run with node scripts/bake-breach-film.mjs.
// One expanding plume in material coordinates. Project the SAME rolling lobes at
// all sixteen ages, including the transition from hot channels to dark cinders.
// No runtime noise passes or per-sprite textures. The GPU already decodes RG/BA flow.
import { PNG } from 'pngjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../assets/fx/sprites/', import.meta.url));
mkdirSync(out, { recursive: true });
let seed = 0x358afb;
const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const table = Float32Array.from({length: 256*256}, () => random() * 2 - 1);
const sat = a => Math.max(0,Math.min(1,a));
const s = a => a*a*(3-2*a);
const curve = (a,b,x) => s(sat((x-a)/(b-a)));
const lerp = (a,b,t) => a+(b-a)*t;
function noise(x,y){
  const i=Math.floor(x), j=Math.floor(y), k=i+j*256;
  const a=s(x-i),b=s(y-j);
  return lerp(lerp(table[k&65535],table[(k+1)&65535],a),
    lerp(table[(k+256)&65535],table[(k+257)&65535],a),b);
}
function folds(x,y){
  let sum=0, gain=.53;
  for(let i=0;i<6;i++){
    sum+=gain*noise(x,y);
    const u=1.71*x-1.23*y;
    y=1.23*x+1.71*y+11.28;x=u-9.37;gain*=.54;
  }
  return sum;
}
// Uneven leading jets and pockets inside the escaping shell. Their
// centers and rotation rates persist through all frames.
const lobes=Array.from({length:23},(_,i)=>{
  const angle=i*2.399963+.48*random();
  const r=i===0?0:(.28+random()*.49);
  return {x:r*Math.cos(angle),y:r*Math.sin(angle),r:i===0?.61:.23+.21*random(),
    spin:(random()-.5)*1.6,roll:.38+random()*.56,height:.35+random()*.65};
});
const expansion=(t,soot)=>soot?.22+.56*(1-Math.exp(-2.64*t)):.085+.62*(1-Math.exp(-4.49*t));
const square=n=>new PNG({width:n*4,height:n*4});
const fire=square(256),smoke=square(256),flow=square(128);
function offset(f,n,x,y){return (((f>>2)*n+y)*4*n+(f&3)*n+x)*4;}
const byte=x=>Math.round(255*sat(x));
function paint(f,soot){
  const t=f/15, age=soot?.21+.85*t:t;
  const plate=soot?smoke.data:fire.data;
  const scale=expansion(t,soot);
  const field=lobes.map(l=>{
    const theta=age*l.spin*.33, c=Math.cos(theta),sn=Math.sin(theta);
    const carry=.56+.53*curve(-.1,.7,age);
    return {x:(l.x*c-l.y*sn)*carry,y:(l.x*sn+l.y*c)*carry,
      inv:1/((l.r*(.85+.27*age))**2),height:l.height,roll:l.roll,spin:l.spin};
  });
  for(let j=0;j<256;j++)for(let i=0;i<256;i++){
    const x=(i-127.5)/128, y=(127.5-j)/128;
    const at=offset(f,256,i,j);
    // Bleed a dark warm color into zero alpha for mip sampling.
    plate[at]=56;plate[at+1]=42;plate[at+2]=37;
    if(Math.max(Math.abs(x),Math.abs(y))>.955)continue;
    const a=x/scale,b=y/scale;
    if(a*a+b*b>2.09)continue;
    const turn=age*(.43-.42*(a*a+b*b));
    const u=a-turn*b+.105*noise(a*3.3+13,b*3.3+age);
    const v=b+turn*a+.097*noise(a*3.3-age,b*3.3+23);
    const warp=folds(u*6.6+age*.84,v*6.6+3-age*.71);
    const q=u+.067*warp, z=v+.084*folds(v*6.2+age,q*6.2-7);
    let height=-1, rim=0, roll=0;
    for(const l of field){
      const dx=q-l.x,dy=z-l.y;
      const d=1-(dx*dx+dy*dy)*l.inv;
      if(d*l.height>height){
        height=d*l.height;
        rim=dy*.85-dx*.73;
        roll=age*l.roll+dx*l.spin;
      }
    }
    if(height<-.24)continue;
    const vein=folds(q*14-2*roll+warp,z*14+2.2*height+roll);
    const ash=folds((q+vein*.046)*37+age*2,(z-warp*.063)*37+height*2);
    const cut=height+.19*vein+.11*ash;
    const body=curve(-.12,.24,cut)*curve(.951,.76,Math.hypot(x,y));
    const fissure=1-curve(.025,.27,Math.abs(vein+.24*ash-.14*height));
    const edge=curve(.13,.64,height);
    const temp=1.36-1.62*age+.28*warp+.51*vein+.18*ash+.27*fissure
      -.31*edge-.21*(a*a+b*b);
    const sootValue=sat(.29+.21*cut+.48*rim+.12*warp+.10*ash);
    const k=soot?0:curve(.12,.59,temp);
    const yellow=curve(.25,1.10,temp),white=curve(.83,1.40,temp);
    plate[at]=byte(lerp(.118+.63*sootValue,.62+.38*curve(.04,.67,temp),k));
    plate[at+1]=byte(lerp(.108+.615*sootValue,.16+.81*yellow,k));
    plate[at+2]=byte(lerp(.105+.62*sootValue,.042+.17*yellow+.77*white,k));
    plate[at+3]=byte(body*(.87+.13*edge)*(1-.964*curve(.44,1.06,t)));
  }
  const next=expansion(Math.min(1,(f+1)/15),soot);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const a=(x-63.5)/64,b=(63.5-y)/64;
    const k=offset(f,128,x,y)+(soot?2:0);
    const radial=(next-scale)/(next+scale);
    const spin=f===15?0:(.42*(a*a+b*b)/(scale*scale)-.43)/30*curve(1.4,.64,Math.hypot(a,b)/scale);
    flow.data[k]=128+Math.round(127*Math.max(-1,Math.min(1,(a*radial-b*spin)/.16)));
    flow.data[k+1]=128+Math.round(127*Math.max(-1,Math.min(1,(b*radial+a*spin)/.16)));
  }
}
for(let i=0;i<16;i++){paint(i,false);paint(i,true);}
for(const [name,map] of [['fire_burst_sheet',fire],['smoke_billow_sheet',smoke],['thermal_motion',flow]]){
  // Six bits of pigment, full precision for coverage and transport.
  if(map!==flow)for(let i=0;i<map.data.length;i+=4)for(let c=0;c<3;c++){
    const v=map.data[i+c]>>2;
    map.data[i+c]=(v<<2)|(v>>4);
  }
  const bytes=PNG.sync.write(map,{deflateLevel:9});
  writeFileSync(resolve(out,name+'.png'),bytes);
  console.log(name,bytes.length);
}
