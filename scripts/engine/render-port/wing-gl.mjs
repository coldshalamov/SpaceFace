// Native instancing control. A single program and VAO per pose format.
// Readback is only for the picture comparison, outside the drawing path.
export function createGLWing(width, height, mesh, count) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw Error('WebGL2 unavailable');
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.DITHER);
  gl.clearColor(0, 0, 0, 1);
  function buffer(target, source, usage = gl.STATIC_DRAW) {
    const value = gl.createBuffer();
    gl.bindBuffer(target, value);
    gl.bufferData(target, source, usage);
    return value;
  }
  const geometry = buffer(gl.ARRAY_BUFFER, mesh.vertices);
  const index = buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
  const endpoints = buffer(gl.ARRAY_BUFFER, count * 32, gl.DYNAMIC_DRAW);
  const instances = buffer(gl.ARRAY_BUFFER, 20 * count, gl.DYNAMIC_DRAW);
  function shader(type, code) {
    const value = gl.createShader(type);
    gl.shaderSource(value, '#version 300 es\nprecision highp float;\n' + code);
    gl.compileShader(value);
    if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(value));
    return value;
  }
  function pipeline(packed) {
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, (packed ? '#define PAIRS\n' : '') + `
      layout(location=0) in vec3 p;
      layout(location=1) in vec3 color;
      layout(location=2) in vec4 a;
      layout(location=3) in vec4 b;
      uniform vec4 view;
      out vec3 tint;
      void main() {
        vec2 pos = a.xy;
        vec2 cs = a.zw;
        float health = b.x;
        #ifdef PAIRS
          pos += view.x * b.xy;
          float r = a.z + view.x * b.z;
          cs = vec2(cos(r),sin(r)) * a.w;
          health = b.w;
        #endif
        vec2 world = pos + vec2(cs.x*p.x - cs.y*p.z, cs.y*p.x + cs.x*p.z);
        gl_Position = vec4((world-view.yz) * vec2(1.0/56.0, -view.w/56.0), -p.y/16.0, 1.0);
        tint = color * vec3(1.0, health, health);
      }`));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
      in vec3 tint;
      out vec4 pixel;
      void main() { pixel = vec4(tint, 1.0); }`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attr = (i, size, stride, offset, divisor) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(i, divisor);
    };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
    attr(0, 3, 24, 0, 0);
    attr(1, 3, 24, 12, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, packed ? endpoints : instances);
    attr(2, 4, packed ? 32 : 20, 0, 1);
    attr(3, packed ? 4 : 1, packed ? 32 : 20, 16, 1);
    return { program, vao, view: gl.getUniformLocation(program, 'view') };
  }
  const pipelines = { cpu: pipeline(false), vertex: pipeline(true) };
  return {
    adapter,
    advance(pairs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, endpoints);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pairs);
    },
    draw(mode, ranges, frame) {
      const { program, vao, view } = pipelines[mode];
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform4fv(view, frame.view);
      if (mode === 'cpu') {
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.instances);
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const part of ranges) gl.drawElementsInstanced(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, part.first * 4, count);
    },
    read() {
      const raw = new Uint8Array(width * height * 4), pixels = new Uint8Array(raw.length);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const error = gl.getError();
      if (error || gl.isContextLost()) throw Error('WebGL2 readback failed ' + error);
      for (let y = 0; y < height; y++) {
        pixels.set(raw.subarray(y * width * 4, (y + 1) * width * 4), (height - y - 1) * width * 4);
      }
      return pixels;
    },
  };
}
