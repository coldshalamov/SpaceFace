import * as T from 'three';

// The torn section cuts across the bedding. Map the top in floor metres
// and expose the cross section on the inside of the break.
export function collar(material){
  const pos=[],uv=[],color=[],index=[];
  const n=96;
  for(let j=0;j<5;j++) for(let i=0;i<=n;i++){
    const a=i*2*Math.PI/n,x=Math.cos(a),z=Math.sin(a);
    const fault=.43*Math.sin(5*a)+.34*Math.sin(19*a)+.117*Math.cos(37*a);
    const r=[6.7,5.55,5.28,7.2,32][j]+fault;
    const y=[-3.7,-1.24,.24,.04,0][j]+(j===2?.58*fault:j===3?.12*fault:0);
    pos.push(x*r,y,z*r);
    const scale=j===1?2.1:j===2?1.74:.79;
    // The exposed seam crosses the upper shoulder in broken streaks.
    const vein=j===2 ? Math.max(0,Math.sin(5*a+.78*Math.sin(12*a))) : 0;
    color.push(scale*(1-.27*vein),scale*(.95+2.45*vein),scale*.87);
    uv.push((x*r+y)/5,(z*r+y*.54)/5);
    const k=pos.length/3-1;
    if(i&&j) index.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
  }
  const g=new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new T.Float32BufferAttribute(color,3));
  const broken=g.toNonIndexed();
  broken.computeVertexNormals();
  const face=material.clone();
  face.vertexColors=true;
  face.color.setHex(0xc9b6a7);
  return new T.Mesh(broken,face);
}
