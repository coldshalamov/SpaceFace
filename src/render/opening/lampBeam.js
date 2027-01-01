import * as T from 'three';

// Local +Z runs from the bulb to the centre of its pool. The apparent
// thickness of the dust goes to zero where the sightline grazes the cone.
export function lampBeamMaterial(color=0xffdfac) {
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{tint:{value:new T.Color(color)}},
    vertexShader:`
      varying float run,chord;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec3 axis=normalize(modelViewMatrix[2].xyz);
        vec3 eye=axis*dot(p.xyz,axis)-p.xyz;
        vec3 radial=mat3(modelViewMatrix)*vec3(position.xy,0.);
        chord=dot(radial,eye)/max(.00001,length(radial)*length(eye));
        run=position.z;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform vec3 tint;
      varying float run,chord;
      void main(){
        float depth=smoothstep(.04,.99,chord);
        float air=(1.-smoothstep(.34,.92,run))/(1.+4.2*run);
        gl_FragColor=vec4(tint,.16*depth*depth*air);
      }`
  });
}

// One reusable beam and its suspended dust. Parent in world space.
export function lampBeam(root,radius=3,color=0xffdfac) {
  const cone=new T.CylinderGeometry(.032,1,1,32,10,true)
    .translate(0,-.5,0).rotateX(-Math.PI/2);
  const beam=new T.Mesh(cone,lampBeamMaterial(color));
  const dust=new T.BufferGeometry(), p=new Float32Array(3*320);
  for(let i=0;i<p.length;i+=3){
    const z=.03+.82*((i*.7317)%1), r=.79*z*Math.sqrt((i*.618)%1);
    p.set([Math.sin(i)*r,Math.cos(i)*r,z],i);
  }
  dust.setAttribute('position',new T.BufferAttribute(p,3));
  const motes=new T.Points(dust,new T.PointsMaterial({size:.023,color,transparent:true,
    opacity:.29,blending:T.AdditiveBlending,depthWrite:false}));
  beam.add(motes);
  root.add(beam);
  return (from,to,now,visible=true)=>{
    beam.visible=visible && from.visible;
    if(!beam.visible) return;
    from.getWorldPosition(beam.position);
    const length=beam.position.distanceTo(to);
    if(length<.05){beam.visible=false;return;}
    beam.lookAt(to);
    const width=Math.min(radius,length*.31);
    beam.scale.set(width,width,length);
    motes.rotation.z=now*.19;
    motes.position.z=.024*Math.sin(now*.73);
    motes.position.x=.012*Math.sin(now*.46);
  };
}
