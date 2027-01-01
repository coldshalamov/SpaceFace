import * as T from 'three';
import {bench,round,iron,brass,seal} from './kit.mjs';
const s=bench('plate'),{rim,box,pin,add,stroke,finish}=s;
const type={
  M:'0600244046',I:'0040 2026 0646',N:'06004640',U:'000516364540',F:'400006 0333',
  V:'002640',E:'40000646 0333',T:'0040 2026',O:'103041453616050110',S:'40100102133344453606',
  L:'000646',A:'060110304146 0343',D:'06003041453606',Y:'002340 2326',B:'06003041423303 3344453606',
  G:'401001051636454323',H:'0006 4046 0343',R:'06003041423303 2346','.':'2526'
};
rim(1,0x776447,0,0,-.04);
box(0x1c2b28,0,0,-.025,9.82,1.135,.147);
let seed=0;
function cast(text,y,h){
  const u=h/6;
  for(const [i,ch] of [...text].entries()){
    if(ch===' ')continue;
    const x=(i-(text.length-1)/2)*u*6.04;
    for(const path of type[ch].split(' '))for(let j=2;j<path.length;j+=2){
      const [a,b,c,d]=[...path.slice(j-2,j+2)].map(Number);
      const len=u*(Math.hypot(c-a,d-b)+.65),w=u*(round===1?.73:1.014);
      const angle=Math.atan2(b-d,c-a);
      const place=g=>g.rotateZ(angle).translate(x+u*((a+c)/2-2),y+u*(3-(b+d)/2),.082);
      add(round>=3?0x85724e:iron,place(new T.BoxGeometry(len,w,.066)));
      const t=round>=3?.03+.112*Math.sin(++seed*76)**6:0;
      add(round===1?0x509356:0x92ce86,place(new T.PlaneGeometry(len*(1-t),w*.93).translate(t*len*.5,0,.036)));
    }
  }
}
cast('MINIMUM FIVE TONNES.',.237,round===1?.35:.361);
cast('LOADS MAY BE TIED TOGETHER.',-.223,round===1?.30:.32);
for(const d of [-1,1])for(const e of [-1,1]){
  pin(iron,4.68*d,.371*e,.081,.085,.086,6);
  if(round>=3)stroke(brass,4.68*d-.048,.371*e-.021,.126,4.68*d+.049,.371*e+.021,.013);
}
if(round===4)for(let j=0;j<39;j++){
  const x=4.43*Math.cos(j*47);
  stroke(j%3?seal:brass,x,-.536,.132,x+.063+.031*Math.sin(j),-.542,.009);
}
finish('tariff');
await s.save(3000);
