import * as T from 'three';

// Split columns taper into a vault. Each triangle carries its own cleavage plane.
export function crystal(root, lamp) {
  const pos=[], uv=[], index=[];
  const n=76, rand=i=>Math.abs(Math.sin(i*73.43)*4971%1);
  for(let j=0;j<=8;j++) for(let i=0;i<=n;i++) {
    const id=i%n+j*n;
    const a=(i+.6*rand(id)+.38*j)*2*Math.PI/n;
    const r=[1,1,1,1,1,1,.88,.55,0][j];
    const cut=rand(id+300)*1.9;
    pos.push(6+(35.3-cut)*r*Math.cos(a),[-1,3,7,11,16,20,22,24,26][j]+2*rand(id+100),40+(25.3-cut)*r*Math.sin(a));
    uv.push(i/n,j/8);
    const k=pos.length/3-1;
    if(i&&j) index.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
  }
  const g=new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const slabs=g.toNonIndexed();
  slabs.computeVertexNormals();
  const edges=new Float32Array(index.length*3);
  for(let i=0;i<index.length;i++) edges[3*i+i%3]=1;
  slabs.setAttribute('edge',new T.BufferAttribute(edges,3));
  const aim=new T.Vector3(), lead=new T.Vector3();
  const m=new T.ShaderMaterial({
    uniforms:{ pool:{value:lamp.position}, flash:{value:lead} },
    vertexShader: `
      attribute vec3 edge;
      varying vec3 p,N,rim;
      void main(){
        p=position; N=normal; rim=edge;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 p,N,rim;
      uniform vec3 pool,flash;
      void main(){
        vec3 eye=normalize(cameraPosition-p);
        float edge=min(rim.x,min(rim.y,rim.z));
        float seam=1.-smoothstep(.0,.012+fwidth(edge),edge);
        float grain=.72+.28*sin(dot(p,vec3(27.,9.,-21.))+sin(5.*p.y));
        float cut=pow(1.-abs(dot(eye,N)),3.);
        float d=length(pool-p);
        float reflected=pow(max(0.,dot(reflect(normalize(p-pool),N),eye)),20.);
        float skip=1.-smoothstep(0.,12.,length(p-flash));
        vec3 cold=vec3(.51,.67,.79)*(.006+.024*abs(N.y)+cut*.09+seam*.053);
        vec3 gold=vec3(1.,.71,.35)*((.53+reflected*4.)*(1.-smoothstep(0.,6.,d))+skip*(seam*.35+cut*.22));
        gl_FragColor=vec4((cold+gold)*grain,1.);
      }`
  });
  root.add(new T.Mesh(slabs,m));
  return dt=>{
    lead.copy(lamp.position).sub(aim).clampLength(0,6).add(lamp.position);
    aim.lerp(lamp.position,1-Math.exp(-dt*9));
  };
}

export function shaft(root) {
  const cone=new T.ConeGeometry(1,1,28,1,true).translate(0,-.5,0).rotateX(-Math.PI/2);
  const beam=new T.Mesh(cone,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`varying vec2 st;
      void main(){ st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 st;
      void main(){gl_FragColor=vec4(.93,.74,.43,.056*smoothstep(0.,.35,st.y));}`
  }));
  const dust=new T.BufferGeometry(), p=new Float32Array(1200);
  for(let i=0;i<p.length;i+=3){
    const z=(i+1)/p.length, r=z*Math.sqrt((i*.618)%1);
    p.set([Math.sin(i)*r,Math.cos(i)*r,z],i);
  }
  dust.setAttribute('position',new T.BufferAttribute(p,3));
  const motes=new T.Points(dust,new T.PointsMaterial({size:.026,color:0xdab87c,transparent:true,opacity:.38,depthWrite:false}));
  beam.add(motes);
  root.add(beam);
  return (from,to,now)=>{
    beam.visible=now>5.8 && from.visible;
    from.getWorldPosition(beam.position);
    beam.lookAt(to);
    beam.scale.set(3,3,beam.position.distanceTo(to));
    motes.rotation.z=now*.12;
  };
}
