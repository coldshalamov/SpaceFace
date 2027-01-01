import * as T from 'three';

// Two channels, one small max-blended target. Ten large circles take
// saturation. A string of little ones follows the plaits six metres out.
// Overlap never multiplies the darkness. Draw protected lamps afterwards.
export function createTaking() {
  const mask = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const stamps = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2, 2));
  const circles = new T.InstancedBufferAttribute(new Float32Array(4 * 320), 4);
  stamps.setAttribute('circle', circles);
  const tide = { value: 0 };
  const ink = new T.Mesh(stamps, new T.ShaderMaterial({
    uniforms: { tide },
    transparent: true, blending: T.CustomBlending, blendEquation: T.MaxEquation,
    blendSrc: T.OneFactor, blendDst: T.OneFactor, depthTest: false, depthWrite: false,
    vertexShader: `
      attribute vec4 circle;
      varying vec3 sampleAt;
      void main(){
        float radius = circle.z + circle.w;
        vec2 xy = position.xy * radius;
        sampleAt = vec3(xy, circle.z);
        vec2 p = circle.xy + xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, 0., -p.y, 1.);
      }`,
    fragmentShader: `
      varying vec3 sampleAt;
      uniform float tide;
      void main(){
        float d = length(sampleAt.xy);
        float r = sampleAt.z;
        if (r > 20.) {
          vec2 p = sampleAt.xy;
          d += 1.6*sin(.45*p.x + tide)*cos(.4*p.y - tide*.6) + .8*sin(.9*p.y+.6*p.x+tide);
        }
        gl_FragColor = r > 20. ? vec4(1.-smoothstep(r*.4,r-4.,d),0.,0.,1.)
          : vec4(0.,1.-smoothstep(r,r+6.,d),0.,1.);
      }`,
  }));
  ink.frustumCulled = false;
  const uniforms = {
    room: { value: null }, taken: { value: mask.texture },
    amount: { value: 0 }, light: { value: 1 },
  };
  const grade = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms, depthWrite: false, depthTest: false,
    vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `
      uniform sampler2D room, taken;
      uniform float amount, light;
      varying vec2 v;
      void main(){
        vec3 c = texture2D(room,v).rgb;
        vec2 m = texture2D(taken,v).rg * amount;
        // What it carries and what it holds keep their own colour: you are in there.
        m.r *= 1. - m.g;
        float grey = dot(c,vec3(.2126,.7152,.0722));
        // Keep even a pink strip in an inherited room outside the reserved gamut.
        float high = max(c.r,c.b);
        float magenta = min(c.r,c.b) - c.g;
        float reserve = smoothstep(.09,.28,magenta / max(.001,high));
        float furnace = smoothstep(.12,.68,c.r - c.g);
        // Everything close to it is one cold blue grey.
        c = mix(c,mix(vec3(grey),grey*vec3(.50,.94,1.9),m.r),max(reserve,(.88 - .5*furnace)*m.r));
        gl_FragColor = vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= light;
      }`,
  }));
  grade.frustumCulled = false;
  const clear = new T.Color();
  return {
    // Supply the finished linear room texture. Output goes to the current
    // display viewport, before the friend and HUD, after bloom.
    draw(renderer, camera, room, body, light = 1, time = 0) {
      tide.value = time * 1.27;
      const previous = renderer.getRenderTarget();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      if (body.grade) {
        mask.setSize(Math.ceil(room.image.width / 4), Math.ceil(room.image.height / 4));
        let n = 0;
        const { centre, spine } = body;
        circles.setXYZW(n++, centre.x, centre.y, 27, 1);
        circles.setXYZW(n++, centre.x, centre.y, 4, 6);
        for (let j = 0; j < body.tips.length; j++) {
          const mid = (j * 65 + 32) * 4;
          circles.setXYZW(n++, spine[mid], spine[mid+1], 21, 1);
          for (let k = 0; k <= 64; k += 2) {
            const o = (j * 65 + k) * 4;
            circles.setXYZW(n++, spine[o], spine[o+1], 3 - k * .034, 6);
          }
        }
        stamps.instanceCount = n;
        circles.needsUpdate = true;
        renderer.setRenderTarget(mask);
        renderer.getClearColor(clear);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0, 0);
        renderer.clear();
        renderer.render(ink, camera);
        renderer.setClearColor(clear, alpha);
        renderer.setRenderTarget(previous);
      }
      uniforms.room.value = room;
      uniforms.amount.value = body.grade;
      uniforms.light.value = light;
      renderer.render(grade, camera);
      renderer.autoClear = auto;
    },
    dispose() {
      mask.dispose();
      for (const m of [ink, grade]) {
        m.material.dispose();
        m.geometry.dispose();
      }
    },
  };
}
