import * as T from 'three';
import {bench,round,iron,seal,brass,red} from './kit.mjs';
const s=bench('lamps'),{add,rim,wire,pin,stroke,finish}=s;
for(let i=0;i<5;i++){
  const x=3*(i-2),c=[0x786351,0x476260,0x826146,0x634039,0x74716b][i];
  rim(1,c,x,0,-.39,1,1,1.44);
  add(seal,new T.CircleGeometry(1.16,16).translate(x,0,-.009));
  add(c,new T.LatheGeometry([[.926,.06],[1.017,.158],[1.161,.089],[1.19,-.089]].map(p=>new T.Vector2(...p)),16)
    .rotateX(Math.PI/2).translate(x,0,0));
  for(const d of [-1,1]){
    for(const e of [-1,1])add(i===1?brass:iron,new T.CircleGeometry(.088,6).translate(x+.903*d,.903*e,-.012));
    wire(iron,.038,[[x+d*.49,-.904,.075],[x+d*.49,-.527,.626],[x+d*.49,.527,.626],[x+d*.49,.904,.075]],4);
    wire(brass,.024,[[x+d*.37,-.47,.029],[x+d*.37,-.11,.323]],4);
  }
  if(round>=2){
    wire(c,.033,[[x-1.04,.32,.101],[x-.47,.32,.665],[x+.47,.32,.665],[x+1.04,.32,.101]],4);
    if(i===1)for(let k=0;k<8;k++)stroke(0xc66529,x-.58+k*.145,1.169,-.011,x-.42+k*.145,1.18,.081);
  }
  if(round>=4){
    if(i===4||i===0)pin(brass,x+(i?.908:-.908),.903,.003,.098,.094,6);
    for(let j=0;j<11;j++){
      const u=(j-5)*.139,v=-1.111+.45*u*u;
      stroke(j%2?iron:brass,x+u,v,.111,x+u+.074,v+.04*u,.013);
    }
  }
  if(round>=3&&i===3)wire(0x221c1d,.019,[[x-.388,.786,.312],[x-.201,.494,.536],[x-.257,.338,.597],[x+.112,-.046,.687],[x+.047,-.351,.609],[x+.237,-.734,.392]],3);
}
finish('castings');
for(let i=0;i<5;i++){
  const x=3*(i-2);
  wire(0xc57033,.029,Array.from({length:15},(_,j)=>[x+(j-7)*.055,-.069+.092*Math.sin(j*2.32),.316+.059*Math.cos(j*2.32)]),3);
}
finish('wicks');
for(let i=0;i<5;i++){
  const lens=new T.LatheGeometry([[1,.083],[.91,.315],[.72,.469],[.697,.44],[.493,.558],[.194,.623],[0,.64]].map(p=>new T.Vector2(...p)),14);
  add(i===1?0x98c1ac:0xe1a15d,lens.rotateX(Math.PI/2).translate(3*(i-2),0,0));
}
finish('lens');
await s.save(3000);
