import * as T from 'three';

// Split columns taper into a vault. Each triangle carries its own cleavage plane.
export function crystal(root, lamp, stone) {
  const pos=[], uv=[], index=[];
  const sinTilt=j=>Math.sin(j*1.7);
  const n=76, rand=i=>Math.abs(Math.sin(i*73.43)*4971%1);
  for(let j=0;j<=8;j++) for(let i=0;i<=n;i++) {
    const id=i%n+j*n;
    const a=(i+.6*rand(id)+.32*sinTilt(j))*2*Math.PI/n;
    const r=[1,1,1,1,1,1,.88,.55,0][j];
    const cut=rand(id+300)*.86;
    pos.push(6+(35.3-cut)*r*Math.cos(a),[-1,3,7,11,16,20,22,24,26][j]+2*rand(id+100),40+(25.3-cut)*r*Math.sin(a));
    uv.push(i/n,j/8);
    const k=pos.length/3-1;
    if(i&&j) index.push(k-n-2,k-n-1,k,k-n-2,k,k-1);
  }
  const g=new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  const aim=new T.Vector3(), lead=new T.Vector3();
  const m=new T.ShaderMaterial({
    uniforms:{ pool:{value:lamp.position}, flash:{value:lead}, power:{value:1}, reach:{value:9},
      pigment:{value:stone.map}, relief:{value:stone.normalMap} },
    vertexShader: `
      varying vec3 p,N;
      varying vec2 st;
      void main(){
        p=position; N=normal; st=uv*vec2(24.,4.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 p,N;
      varying vec2 st;
      uniform sampler2D pigment,relief;
      uniform vec3 pool,flash;
      uniform float power,reach;
      void main(){
        vec3 eye=normalize(cameraPosition-p);
        vec3 facet=normalize(cross(dFdx(p),dFdy(p)));
        vec3 plane=normalize(mix(N,facet,.19));
        vec3 vein=texture2D(relief,st).xyz*2.-1.;
        vec3 n=normalize(plane+.16*vein.xzy);
        float layer=texture2D(pigment,st+.042*eye.xy).g;
        float fleck=texture2D(pigment,st).r;
        float glaze=.5+.5*sin(dot(plane,vec3(7.,9.,4.))+layer*4.);
        float face=.13+.87*max(0.,dot(n,normalize(vec3(.6,.8,-.35))));
        vec3 fog=vec3(.008,.011,.014)*smoothstep(9.,62.,distance(cameraPosition,p));
        vec3 dark=vec3(.044,.05,.056)*face*(.22+layer*2.);
        float d=distance(pool,p);
        vec3 L=normalize(pool-p);
        float gloss=pow(max(0.,dot(reflect(-L,n),eye)),8.+76.*glaze);
        float reflection=(.13+fleck*1.7+layer*.55)*(.53+.47*abs(dot(n,L)))+.78*gloss;
        float poolFall=1.-smoothstep(.4,reach,d);
        vec3 light=vec3(1.,.68,.32)*power*reflection*poolFall*poolFall;
        // Transmitted light travels along the beds and bleeds out through
        // the next three faces. Keep the falloff continuous across cuts.
        vec3 tangent=normalize(vec3(p.z-40.,0.,6.-p.x)+vec3(.001));
        vec3 path=pool-p;
        float scatter=0.;
        for(int i=1;i<=3;i++){
          float k=float(i);
          vec3 delta=path+tangent*(k*3.)+vec3(0.,sin(k*4.)*2.,0.);
          scatter+=exp(-dot(delta,delta)*.079)/(k+.4);
        }
        float depth=texture2D(pigment,st*.72+vein.xy*.052+eye.xy*.08).g;
        scatter+=.19*(1.-smoothstep(0.,11.,distance(flash,p)));
        vec3 inside=vec3(.018,.18,.83)*scatter*power*(.16+depth+layer);
        gl_FragColor=vec4(dark+fog+light+inside,1.);
      }`
  });
  root.add(new T.Mesh(g,m));
  return dt=>{
    m.uniforms.power.value=Math.min(1.38,lamp.intensity/55);
    m.uniforms.reach.value=Math.max(9,lamp.distance);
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

export function lampDust(root,light){
  const g=new T.BufferGeometry(),p=[];
  for(let i=0;i<224;i++){
    const r=4.5*Math.sqrt((i*.719)%1);
    p.push(Math.cos(i)*r,4.1*((i*.873)%1)-2.05,Math.sin(i)*r);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  const m=new T.PointsMaterial({color:0x649be2,size:.019,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending});
  const cloud=new T.Points(g,m);
  root.add(cloud);
  return now=>{
    cloud.position.copy(light.position);
    cloud.rotation.y=.083*now;
    m.opacity=Math.min(.46,light.intensity*.021);
  };
}
