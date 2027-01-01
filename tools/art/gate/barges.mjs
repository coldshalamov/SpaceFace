import * as T from 'three';
import {bench,round,iron,seal,brass,red,ivory} from './kit.mjs';
const s=bench('barges');
const {box,pin,add,finish,wire,stroke}=s;
const names=['RUTH','SALT','GRIT'];
// A pressed punt with flared cheeks. Keep the cut at zero in both tiers.
// The flat midship bulkhead carries the two hold doors after separation.
function shell(c,sign,far){
  const contour=far?[[-7,-8],[7,-8],[12,1],[-12,1]]:
    [[-6,-8],[6,-8],[10,-5],[12,.5],[11,1.32],[-11,1.32],[-12,.5],[-10,-5]];
  const levels=far?[[0,1,0],[42,.72,1]]:[[0,1,0],[31,1,0],[39,.87,1],[42,.7,1.6]];
  const rings=levels.map(([z,k,h])=>contour.map(([x,y])=>[x*k,y+h,z*sign]));
  const face=(a,b,c,tint)=>{
    const g=new T.BufferGeometry().setFromPoints((sign>0?[a,b,c]:[c,b,a]).map(q=>new T.Vector3(...q)));
    add(tint,g);
  };
  const n=contour.length;
  for(let j=1;j<rings.length;j++)for(let i=0;i<n;i++){
    const a=rings[j-1],b=rings[j],k=(i+1)%n;
    const paint=i===0?seal:i===3||i===5?brass:c;
    face(a[i],a[k],b[k],paint);
    face(b[k],b[i],a[i],paint);
  }
  for(let i=1;i<n-1;i++){
    const a=rings[0],b=rings.at(-1);
    face(a[0],a[i+1],a[i],iron);
    face(b[0],b[i],b[i+1],c);
  }
}
for(const far of [false,true])for(let id=0;id<3;id++){
  const start=s.count(),paint=[0x914128,0x506764,0x9c6a36][id];
  for(const sign of [-1,1]){
    const stern=sign>0,part=stern?'Stern':'Bow';
    shell(paint,sign,far);
    if(far){
      box(iron,0,2.7,sign*16,17,4.4,28);
      box(paint,id*3-3,5.42,sign*33,12,6,8);
      for(const z of [8,22])box(brass,0,5,sign*z,18,.63,.86);
      for(const d of [-1,1])box(seal,d*5,-.3,sign*41,5,4,4);
      if(stern)box(ivory,0,8.64,33,2,1,1);
    }else{
      for(const d of [-1,1]){
        box(iron,d*10.45,1.53,sign*17,1.18,1.08,34);
        box(brass,d*10.45,2.08,sign*17,.36,.16,34);
        for(let j=0;j<7;j++){
          const z=sign*(2+j*4.93);
          box(j===id?brass:iron,d*11,-2.1,z,.74,7.95,.73,-d*.367);
          box(paint,d*10.41,2.17,z,1.33,.72,1.18);
        }
        pin(seal,d*4.6,-1.24,sign*40.66,2.72,3.88,10);
        pin(iron,d*4.6,-1.24,sign*42.56,2.28,.34,10);
        add(stern?0x735248:seal,new T.CircleGeometry(1.76,10).rotateY(stern?0:Math.PI).translate(d*4.6,-1.24,sign*42.77));
      }
      box(seal,0,1.514,sign*15,19,.44,29);
      for(let j=0;j<3;j++){
        const x=(j-1)*5.56;
        if(id===0){
          pin(j===1?0xa98058:0x55483f,x,4.12,sign*15,2.659,27,9);
          pin(iron,x,4.12,sign*28.5,1.78,.15,8);
        }else if(id===1){
          for(let k=0;k<4;k++)box((k+j)%3?0x766858:0x484746,x,4.02+.29*Math.sin(j+7*k),sign*(4+7*k),5.49,5.44+Math.cos(k+j),6.81,.072*Math.cos(k));
        }else{
          for(let k=0;k<3;k++)add((j+k)%2?0x514543:0x685447,new T.IcosahedronGeometry(1)
            .rotateY(j+3*k).rotateX(k*4-j).scale(3.84,3.16+1.21*Math.cos(k+6*j),5.12).translate(x+.71*Math.sin(k+3*j),3.363,sign*(5+9*k)));
        }
      }
      for(const z of [4,14,25]){
        wire(z===4?brass:seal,.24,[[-10.45,2,sign*z],[-8.47,6.74,sign*(z+.69)],[0,7.23,sign*z],[8.38,6.77,sign*(z-.83)],[10.45,2,sign*z]],4);
      }
      if(round>=3){
        wire(0x948161,.16,[[-10.5,2,sign*4],[-8.45,6.59,sign*6],[8.5,6.96,sign*22],[10.5,2,sign*25]],4);
        for(const d of [-1,1])box(iron,9.62*d,2.13,sign,1.64,2.18,1.59);
      }
      const x=id*3-3;
      if(!stern&&round>=2&&id!==1){
        box(iron,0,2.65,-34,18,1.48,7);
        for(const d of [-1,1]){
          box(paint,6.32*d,4.12,-34,1.29,4.82,6);
          pin(iron,6.94*d,5.15,-34,1.16,1.24,8,'x');
        }
        pin(seal,0,5.12,-34,2.49,11.77,10,'x');
        for(let j=-2;j<=2;j++){
          const r=id===1?2.71:2.58+.48*Math.abs(j/2);
          add(j===0?brass:iron,new T.CylinderGeometry(r,r,1.26,9,1,true).rotateZ(Math.PI/2).translate(j*2.22,5.12,-34));
        }
      }else{
        box(iron,x,4.52,sign*33,12,6.41,7.15);
        box(paint,x,7.84,sign*33,12.81,.61,7.86);
        box(seal,x,6.24,sign*33,12.18,1.71,7.34);
        for(let j=-2;j<=2;j++)box(j===id?0xc48449:0x455052,x+j*2.24,6.24,sign*36.72,1.97,1.31,.12);
      }
      if(stern){
        pin(iron,x,8.51,34,.24,1.11,6,'y');
        pin(0xffde85,x,9.19,34,.71,.71,8,'y');
        box(iron,x,9.62,34,1.74,.19,1.57);
        box(seal,x,3.68,36.62,10.54,2.606,.14);
        for(const [k,ch] of [...names[id]].entries()){
          s.text(ivory,ch,x+(k-1.5)*1.92,3.64+.104*Math.cos(k*3+id),36.73,1.98+.15*Math.sin(k*7+id));
        }
        if(round===4){
          for(let k=0;k<13;k++){
            const u=x-4.5+k*.713;
            stroke(k%2?brass:iron,u,2.54,36.739,u+.53,2.51+.066*Math.cos(k),.043);
          }
          wire(iron,.083,[[x+.86,8.1,34],[x+.86,9.78,34],[x-.86,9.78,34],[x-.86,8.1,34]],4);
          if(id===1)for(const d of [-1,1]){
            box(iron,x+5.4*d,8.89,33,.17,1.74,.17);
            box(brass,x+5.4*d,9.77,33,.19,.18,7.2);
            wire(iron,.135,[[x+5.4*d,9.69,36],[x+6*d,8,38],[x+6*d,1.3,38]],4);
          }
        }
      }
    }
    finish((far?'far':'near')+id+part);
  }
  console.log(names[id],s.count()-start);
  if(round===4&&s.count()-start>(far?200:2500))throw Error(names[id]);
}
await s.save(8100);
