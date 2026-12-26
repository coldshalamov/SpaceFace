// One grease-stained surface set shared by every severed section.
// Six 256px fields above a guarded trim strip. Cutouts and hot apertures
// occupy their own cells so exposed machinery can remain completely dark.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';

export const HULL=0, VENT=1, STEEL=2, LIFT=3, OXIDE=4, ENAMEL=5;
export const VOID=6, GLASS=7, CAUTION=8, CHALK=9, ARC=10, HOT=11, ALARM=12, NO13=13, MARK=14, ORE=15;
const cells = [
  [0,0,256,256],[256,0,256,144],[512,0,256,256],
  [0,256,256,256],[256,256,256,256],[512,256,256,256],
  [0,512,64,64],[64,512,64,64],[128,512,128,64],[256,512,64,64],
  [320,512,64,64],[384,512,64,64],[448,512,64,64],[512,512,128,64],[640,512,128,64], [256,144,256,112],
];
const W=768, H=576;
const unit=v=>Math.max(0,Math.min(1,v));
const byte=v=>Math.min(255,Math.max(0,Math.round(v)));
const frac=x=>x-Math.floor(x);
const src = fileURLToPath(new URL('../../../art/masters/aftermath/survivors.png',import.meta.url));

export function faceMap(index,width,height,a,uv) {
  const [x,y,w,h]=cells[index];
  const pad=index<6 ? 6 : 8;
  if(!uv) {
    const ratio=height*w/(width*h);
    const s=unit(Math.abs(width*height)/3);
    const fw=Math.max(.08,Math.min(1,1/ratio)*(.58+.42*s));
    const fh=Math.max(.08,Math.min(1,ratio)*(.58+.42*s));
    const l=frac(.58*a.x-.21*a.y+.716*a.z), t=frac(-.11*a.x+.41*a.y+.36*a.z);
    // A hatch is a real part. A cross section only samples a small piece
    // of the plate. This keeps the smear from stamping every panel twice.
    uv=index>=6 || index===LIFT || (index===VENT && width>1.6 && height>.72)
      ? [0,0,1,1] : [(1-fw)*l,(1-fh)*t,fw,fh];
  }
  return [(x+pad+(w-2*pad)*uv[0])/W,(y+pad+(h-2*pad)*uv[1])/H,
    (w-2*pad)*uv[2]/W,(h-2*pad)*uv[3]/H];
}

const postal = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="64">
 <rect width="256" height="64" fill="#26292d"/>
 <path fill="#d1c8ac" fill-rule="evenodd" d="M13 21l17-9h10v40H27V26l-14 6zm38-9h58v14l-9 5 9 6v15H51v-9h42v-7H67v-8h26v-7H51z"/>
 <path fill="#b53420" d="M119 16h4v32h-4zM138 11h32l-5 42h-23z"/>
 <path fill="none" stroke="#fff0d3" stroke-width="3.8" d="m146 22 14 12m-13 1 13-13"/>
 <path fill="#e2d8bb" d="M181 14h61v7h-61zm0 11h37v4h-37zm0 8h58v2h-58zm0 6h42v2h-42zm0 6h58v4h-58z"/>
</svg>`);

const apertures=[[80,185,242],[255,115,22],[253,20,7]];
export async function paint() {
  const quartz=fileURLToPath(new URL('../../../art/masters/helios/rescue-silicate.png',import.meta.url));
  const gangue=await sharp(quartz).resize(256,112).grayscale().linear(.79,-26).png().toBuffer();
  const colour=await sharp(src).resize(W,512).removeAlpha().extend({bottom:64,background:'#000'})
    .composite([{input:postal,left:512,top:512},{input:gangue,left:256,top:144}]).png().toBuffer();
  const base=await sharp(colour).removeAlpha().raw().toBuffer();
  const orm=Buffer.alloc(base.length), light=Buffer.alloc(base.length);
  const normal=Buffer.alloc(base.length), height=new Float32Array(W*H);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
    const i=y*W+x, o=3*i;
    const grain=frac(64281.278*Math.sin(x*118.31+y*37.9));
    if(y>=512) {
      const u=x%64, v=y-512, hot=x>=320 && x<512;
      let rgb;
      if(x<64) rgb=[9,10,13];
      else if(x<128) {
        const sheen=1-v/70+.29*Math.exp(-Math.abs(v+u*.18-23)*.5);
        rgb=[11+14*sheen,21+32*sheen,23+45*sheen];
      } else if(x<256) rgb=(x+.56*y)%40<17 ? [212,135,30] : [29,27,25];
      else if(x<320) rgb=[191,186,166];
      else if(hot) {
        const t=unit((Math.min(u,v,63-u,63-v)-7)/9);
        rgb=apertures[(x>>6)-5].map(c=>c*t);
        light.set(rgb.map(byte),o);
      } else rgb=[base[o],base[o+1],base[o+2]];
      const worn=x>=128 && !hot ? grain<.07 ? .25 : .83+grain*.14 : .94+grain*.06;
      base.set(rgb.map(c=>byte(c*worn)),o);
      orm.set([255,x>=64&&x<128?46:153,x<128?102:28],o);
      height[i]=.6;
      continue;
    }
    const cell=(x>>8)+3*(y>>8);
    const r=base[o],g=base[o+1],b=base[o+2],l=(r+2*g+b)/1020;
    const rust=unit((r-b-14)/62), matte=cell===ENAMEL;
    const bare=cell===STEEL || cell===VENT;
    const grime=unit((.32-l)*2.5);
    const wear=unit((l-.24)*4)*(1-rust);
    const spot=matte ? unit((r-g-18)/53)*grime : 0;
    const metal=bare ? 207-139*rust : 25+wear*(matte?8:96);
    orm[o]=byte(252-(bare?92:41)*grime);
    orm[o+1]=byte(148+57*grime+41*rust-55*wear-109*spot);
    orm[o+2]=byte(metal);
    // Paint colours and blood change the response of the finish, not
    // the thickness of the shell. Only cuts and exposed edges get relief.
    height[i]=unit((l-.034)*(cell===HULL?5.3:2.4))*(matte?.16:bare?.93:.52)+spot*.08;
    if(cell===VENT && y>=144) {
      const ore=unit((l-.32)*7);
      base[o]=byte(r*(.84+ore*.58));
      base[o+1]=byte(g*(.83+.23*ore));
      base[o+2]=byte(b*(.89-.2*ore));
      orm[o+2]=byte(63+165*ore);
      height[i]=unit(2.85*l);
      continue;
    }
    const tint=[1.05,.87,.85,.92,1.17,.86][cell];
    for(let j=0;j<3;j++) base[o+j]=byte(base[o+j]*tint);
  }
  const at=(x,y)=>height[Math.max(0,Math.min(H-1,y))*W+Math.max(0,Math.min(W-1,x))];
  for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
    const o=(y*W+x)*3;
    const dx=(at(x-1,y)-at(x+1,y))*.84, dy=(at(x,y-1)-at(x,y+1))*.84;
    const k=127/Math.hypot(dx,dy,1);
    normal.set([byte(128+k*dx),byte(128+k*dy),byte(128+k)],o);
  }
  const pack=(buf,w)=>sharp(buf,{raw:{width:W,height:H,channels:3}})
    .resize(w,3*w/4).png({compressionLevel:9}).toBuffer();
  return Promise.all([pack(base,W),pack(normal,384),pack(orm,384),pack(light,192)]);
}

export function coat(doc,maps) {
  const [base,normal,orm,emission]=maps.map((data,i)=>doc.createTexture('Flotsam_'+['Skin','Dent','Alloy','Live'][i])
    .setImage(data).setMimeType('image/png'));
  const glow=doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(3.4);
  return doc.createMaterial('Flotsam_13_Orphans').setExtras({
    // This finish carries real roughness, metalness and abrasion in its
    // atlas. Keep the kit's Forge gunmetal response on the new geometry.
    spacefaceMaterialRole:'mechanical', spacefaceFinish:'forge-v1', forgeFinish:'gunmetal',
    textureRoleMode:'bound-base-normal-orm',
    spacefaceTextureRole:'Painted wreckage with bare breaks, salvage livery and residual lamp strips',
  }).setBaseColorTexture(base)
    .setNormalTexture(normal).setMetallicRoughnessTexture(orm).setOcclusionTexture(orm)
    .setEmissiveFactor([1,1,1]).setEmissiveTexture(emission)
    .setExtension('KHR_materials_emissive_strength',glow);
}
