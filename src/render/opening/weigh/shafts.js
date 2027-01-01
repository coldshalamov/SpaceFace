import * as T from 'three';

// Open cones with a feathered foot and a hot, narrow throat.
export function shafts(root) {
  const geometry=new T.CylinderGeometry(1,.065,1,18,1,true).translate(0,.5,0);
  const mesh=new T.InstancedMesh(geometry,new T.ShaderMaterial({
    side:T.BackSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec3 eye,n;
      varying float h;
      void main(){
        mat4 m=modelViewMatrix*instanceMatrix;
        eye=(m*vec4(position,1.)).xyz;
        n=mat3(m)*vec3(position.x,0.,position.z);
        h=position.y;
        gl_Position=projectionMatrix*vec4(eye,1.);
      }`,
    fragmentShader:`
      varying vec3 eye,n;
      varying float h;
      void main(){
        float edge=abs(dot(normalize(n),normalize(eye)));
        float grit=fract(sin(dot(floor(gl_FragCoord.xy),vec2(41.23,17.37)))*4615.);
        gl_FragColor=vec4(1.,.53,.16,(.14+.68*edge)*(.7+.3*grit)*(1.-h)*(1.-h));
      }`,
  }),32);
  root.add(mesh);
  mesh.frustumCulled=false;
  const pose=new T.Object3D(),axis=new T.Vector3(0,1,0),v=new T.Vector3();
  return {
    clear(){mesh.count=0},
    cast(x,y,z,tx,ty,tz,r,length=16){
      v.set(tx-x,ty-y,tz-z);
      pose.position.set(x,y,z);
      pose.scale.set(r,Math.min(v.length(),length),r);
      pose.quaternion.setFromUnitVectors(axis,v.normalize());
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++,pose.matrix);
      mesh.instanceMatrix.needsUpdate=true;
    },
  };
}
