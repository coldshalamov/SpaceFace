import * as T from 'three';

export function trainWireMaterial() {
  // Helical lay follows each section in local coordinates. Fade the grooves
  // before the pitch falls below a pixel.
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec2 thread;
      varying vec3 shade;
      varying float rim;
      void main(){
        thread=uv;
        shade=instanceColor;
        vec4 q=modelViewMatrix*instanceMatrix*vec4(position,1.);
        rim=max(0.,dot(normalize(mat3(modelViewMatrix*instanceMatrix)*normal),normalize(-q.xyz)));
        gl_Position=projectionMatrix*q;
      }`,
    fragmentShader: `
      varying vec2 thread;
      varying vec3 shade;
      varying float rim;
      void main(){
        float pitch=thread.x*5.-thread.y*6.;
        float twist=.5+.5*cos(pitch*6.28318)*(1.-smoothstep(.24,.63,fwidth(pitch)));
        gl_FragColor=vec4(shade*(.14+.58*rim+twist*twist*.95),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
