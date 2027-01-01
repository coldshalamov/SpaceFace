import * as T from 'three';
import {V} from './cast.mjs';

// One lattice shared by both owners of a fracture. Split every quad on
// the same diagonal and reverse only the winding on the opposite face.
export function cutFace(s,round){
  const hash=k=>Math.sin(k*73.3+18.8)*Math.cos(k*9.8);
  function point(i,j,k){
    const h=i+23*j+433*k;
    const rough=round>=2?1:.15;
    const x=i*14/16-7+(i===0||i===16?0:rough*(.32*hash(h)+.29*Math.sin(j*.88+k)));
    const y=j*8/12+(j===0||j===12?0:rough*(.21*hash(h+3)+.26*Math.sin(i*.99+k)));
    const z=(k-3)*1.04+rough*(.31*hash(h+8)+.24*Math.cos(i*.93-j));
    return new V(x,y,z);
  }
  for(let row=0;row<3;row++)for(let col=0;col<4;col++){
    const id=row*4+col;
    for(let axis=0;axis<3;axis++)for(let end=0;end<2;end++){
      const u=(axis+1)%3,v=(axis+2)%3,dims=[4,4,3];
      const spot=(a,b)=>{
        const q=[];q[axis]=dims[axis]*end;q[u]=a;q[v]=b;
        const p=point(q[0]+4*col,q[1]+4*row,q[2]);
        if(round>=4&&q[2]===3){
          const edge=q[0]===0||q[0]===4||q[1]===0||q[1]===4;
          if(edge)p.z-=.34;
          p.x+=(2-q[0])*.018;
          p.y+=(2-q[1])*.018;
        }
        return p;
      };
      for(let i=0;i<dims[u];i++)for(let j=0;j<dims[v];j++){
        const a=spot(i,j),b=spot(i+1,j),c=spot(i+1,j+1),d=spot(i,j+1);
        const outside=axis===2&&end;
        for(const vertices of [[a,b,c],[a,c,d]]){
          const f=hash(i*51+13*j+id*43+axis+vertices[1].y);
          const color=outside?new T.Color(0x403733).multiplyScalar(.9+.53*f):
            new T.Color(round>=3&&f>.67?0xd68c4a:0x766252).multiplyScalar(.77+.42*f);
          s.add(color,new T.BufferGeometry().setFromPoints(end?vertices:vertices.reverse()));
        }
        if(outside&&round>=3&&i===1+id%2&&j===1+(id%3===1?1:0)){
          const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          const rot=new T.Quaternion().setFromUnitVectors(new V(0,0,1),normal);
          const center=a.clone().lerp(c,.46).add(normal.clone().multiplyScalar(.012));
          if(round>=4){
            const pit=new T.CylinderGeometry(.171,.171,.036,13).rotateX(Math.PI/2).applyQuaternion(rot);
            s.add(0x181311,pit.translate(...center));
          }
          for(let t=0;t<3;t++){
            const g=new T.TorusGeometry(.087+t*.056,.014,3,13).applyQuaternion(rot);
            s.add(t===0?0x201b1b:0x978375,g.translate(...center));
          }
        }
      }
    }
    s.finish('lump'+id,[-5.25+3.5*col,(row+.5)*8/3,-1.5],undefined,.26,.83);
  }
}
