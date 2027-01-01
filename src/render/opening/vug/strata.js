import * as T from 'three';

// Follow the spiral left by the bit. Each bed breaks at a different height
// around the bore, exposing the unglazed stone between the two cuts.
export function strata(material){
  const pos=[],uv=[],rgb=[],idx=[];
  const n=144;
  for(let j=0;j<=96;j++) for(let i=0;i<=n;i++){
    const f=i/n, a=f*Math.PI*2, bed=Math.floor(j/8);
    const lip=j%8===0;
    const y=j*.44-6+Math.sin(a*3+bed)*.24+.53*Math.sin(a*2)+.18*Math.sin(17*a);
    const r=7.8+.41*Math.cos(a*5+bed)+.39*Math.sin(11*a+y*.4)
      +.31*Math.pow(.5+.5*Math.cos(a*23-y*3.6),4)+(lip?.77:0);
    pos.push(r*Math.cos(a),y,r*Math.sin(a));
    uv.push(8*f-y*.031,y*.16);
    const fresh=j%8===1 && Math.sin(a*7+bed)>.18;
    const value=fresh?2.45:lip?.36:.87+.21*Math.sin(bed*17);
    rgb.push(value,value*.95,value*.89);
    const k=j*(n+1)+i;
    // The chase camera rides outside the bore on the -Z side. Leave
    // that sector open so the backs of overhanging beds cannot cross it.
    if(i&&j&&Math.sin((i-.5)*2*Math.PI/n)>-.42)idx.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
  }
  const g=new T.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  const broken=g.toNonIndexed();
  broken.computeVertexNormals();
  const m=material.clone();
  m.vertexColors=true;
  return new T.Mesh(broken,m);
}
