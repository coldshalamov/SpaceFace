import {execFileSync} from 'node:child_process';
import {job} from '../tessera/cast.mjs';
import {writeFileSync} from 'node:fs';
const outlines={
 booth:[8,3.65,.38],lamps:[2.6,2.6,.26],plate:[10,1.32,.16],barges:[17,84,3]
};
for(const [name,[w,h,t]] of Object.entries(outlines)){
  for(let i=0;i<3;i++){
    const path=job+'rounds/'+name+i;
    const ring=(d)=>{
      const a=w/2-d,b=h/2-d,u=Math.min(a,b)*[.09,.34,.55][i];
      return [[-a+u,-b],[a-u,-b],[a,-b+u],[a,b-u],[a-u,b],[-a+u,b],[-a,b-u],[-a,-b+u]].map(([x,y])=>'('+[x*(i===2&&y>0?.76:1),y]+')').join();
    };
    const s='extrude2d(['+ring(0)+'],0,'+t+',holes=[['+ring(t)+']]) | bevel(top_rim,'+t*.16+')';
    writeFileSync(path+'.sculta',s);
    execFileSync('sculta',['eval',path+'.sculta','-o',path+'.obj','--render',path+'.png','--size','200','--view','top']);
  }
}
