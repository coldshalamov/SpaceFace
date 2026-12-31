// Native WebGPU. Two resident history slots and reusable render bundles.
// Compare CPU instances vs in-vertex interpolation vs one compute lane per ship.
const shader = `
struct Pair { a: vec4f, b: vec4f }
struct Pose { xy: vec2f, cs: vec2f, health: f32 }
struct Vertex { @builtin(position) clip: vec4f, @location(0) tint: vec3f }
@group(0) @binding(0) var<uniform> view: vec4f;
@group(0) @binding(1) var<storage,read> pairs: array<Pair>;
@group(0) @binding(2) var<storage,read_write> outputPoses: array<f32>;
struct Snapshot { xy: vec2f, rot: f32, scale: f32, health: f32, link: f32 }
@group(0) @binding(3) var<storage,read> previous: array<Snapshot>;
@group(0) @binding(4) var<storage,read> current: array<Snapshot>;

fn samplePair(a: vec4f, b: vec4f) -> Pose {
  let r = a.z + view.x*b.z;
  return Pose(a.xy + view.x*b.xy, vec2f(cos(r), sin(r))*a.w, b.w);
}
fn storePose(i: u32, pose: Pose) {
  outputPoses[i*5u] = pose.xy.x;
  outputPoses[i*5u+1u] = pose.xy.y;
  outputPoses[i*5u+2u] = pose.cs.x;
  outputPoses[i*5u+3u] = pose.cs.y;
  outputPoses[i*5u+4u] = pose.health;
}
@compute @workgroup_size(64)
fn prepare(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i < arrayLength(&pairs)) { storePose(i, samplePair(pairs[i].a, pairs[i].b)); }
}
@compute @workgroup_size(64)
fn advancePose(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&current)) { return; }
  let b = current[i];
  var pos = b.xy;
  var rot = b.rot;
  if (b.link >= 0.0) {
    let a = previous[u32(b.link)];
    let delta = b.xy - a.xy;
    if (dot(delta, delta) <= 1600.0) {
      pos = a.xy + view.x * delta;
      var d = (b.rot - a.rot) % 6.28318530718;
      if (d > 3.14159265359) { d -= 6.28318530718; }
      if (d < -3.14159265359) { d += 6.28318530718; }
      rot = a.rot + view.x * d;
    }
  }
  storePose(i, Pose(pos, vec2f(cos(rot),sin(rot))*b.scale, b.health));
}
fn project(p: vec3f, color: vec3f, pose: Pose) -> Vertex {
  let cs = pose.cs;
  let world = pose.xy + vec2f(cs.x*p.x - cs.y*p.z, cs.y*p.x + cs.x*p.z);
  let xy = (world - view.yz) * vec2f(1.0/56.0, -view.w/56.0);
  return Vertex(vec4f(xy, 0.5 - p.y/32.0, 1.0), color * vec3f(1.0, pose.health, pose.health));
}
@vertex fn ready(@location(0) p: vec3f, @location(1) color: vec3f,
                 @location(2) a: vec4f, @location(3) health: f32) -> Vertex {
  return project(p, color, Pose(a.xy, a.zw, health));
}
@vertex fn interpolate(@location(0) p: vec3f, @location(1) color: vec3f,
                       @location(2) a: vec4f, @location(3) b: vec4f) -> Vertex {
  return project(p, color, samplePair(a, b));
}
@fragment fn paint(in: Vertex) -> @location(0) vec4f { return vec4f(in.tint, 1.0); }
`;

export async function createGPUWing(width, height, mesh, count, seed) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('No native WebGPU adapter');
  const device = await adapter.requestDevice();
  const U = GPUBufferUsage, T = GPUTextureUsage;
  const faults = [];
  device.addEventListener('uncapturederror', e => faults.push(e.error.message));
  device.lost.then(info => { if (info.reason !== 'destroyed') faults.push('Device lost ' + info.message); });
  device.pushErrorScope('validation');
  function upload(source, usage) {
    const buffer = device.createBuffer({ size: source.byteLength, usage: usage | U.COPY_DST });
    device.queue.writeBuffer(buffer, 0, source);
    return buffer;
  }
  const vertices = upload(mesh.vertices, U.VERTEX), indices = upload(mesh.indices, U.INDEX);
  const endpoints = device.createBuffer({ size: count * 32, usage: U.VERTEX | U.STORAGE | U.COPY_DST });
  const slots = [upload(seed, U.STORAGE), device.createBuffer({ size: seed.byteLength, usage: U.STORAGE | U.COPY_DST })];
  let cursor = 0;
  const view = device.createBuffer({ size: 16, usage: U.UNIFORM | U.COPY_DST });
  const instances = device.createBuffer({ size: 20 * count, usage: U.VERTEX | U.COPY_DST });
  const prepared = device.createBuffer({ size: 20 * count, usage: U.VERTEX | U.STORAGE });
  const module = device.createShaderModule({ code: shader });
  const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
  if (errors.length) throw Error(errors.map(m => m.message).join('\n'));
  const compute = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'prepare' } });
  const history = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'advancePose' } });
  function group(pipeline, buffers) {
    return device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
      entries: buffers.flatMap((buffer, binding) => buffer ? [{ binding, resource: { buffer } }] : []) });
  }
  const computeGroup = group(compute, [view, endpoints, prepared]);
  const historyGroups = slots.map((slot, i) => group(history, [view, null, prepared, slots[i ^ 1], slot]));
  const format = 'rgba8unorm', depthFormat = 'depth24plus', size = [width, height];
  const color = device.createTexture({ size, format, usage: T.RENDER_ATTACHMENT | T.COPY_SRC });
  const depth = device.createTexture({ size, format: depthFormat, usage: T.RENDER_ATTACHMENT });
  const pass = {
    colorAttachments: [{ view: color.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }],
    depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  };
  function pipeline(packed) {
    const render = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: packed ? 'interpolate' : 'ready', buffers: [
        { arrayStride: 24, attributes: [
          { shaderLocation: 0, format: 'float32x3', offset: 0 }, { shaderLocation: 1, format: 'float32x3', offset: 12 },
        ] },
        { arrayStride: packed ? 32 : 20, stepMode: 'instance', attributes: [
          { shaderLocation: 2, format: 'float32x4', offset: 0 },
          { shaderLocation: 3, format: packed ? 'float32x4' : 'float32', offset: 16 },
        ] },
      ] },
      fragment: { module, entryPoint: 'paint', targets: [{ format }] },
      depthStencil: { format: depthFormat, depthCompare: 'less', depthWriteEnabled: true },
    });
    return { render, bindings: group(render, [view]) };
  }
  const ready = pipeline(false), interpolate = pipeline(true);
  const bundles = new Map();
  for (const [mode, source] of [['cpu', instances], ['vertex', endpoints], ['compute', prepared]]) {
    const { render, bindings } = mode === 'vertex' ? interpolate : ready;
    for (const ranges of [mesh.parts, mesh.whole]) {
      const encoder = device.createRenderBundleEncoder({ colorFormats: [format], depthStencilFormat: depthFormat });
      encoder.setPipeline(render);
      encoder.setBindGroup(0, bindings);
      encoder.setVertexBuffer(0, vertices);
      encoder.setVertexBuffer(1, source);
      encoder.setIndexBuffer(indices, 'uint32');
      for (const part of ranges) encoder.drawIndexed(part.count, count, part.first);
      if (!bundles.has(ranges)) bundles.set(ranges, {});
      bundles.get(ranges)[mode] = encoder.finish();
    }
  }
  const copy = device.createBuffer({ size: width * height * 4, usage: U.COPY_DST | U.MAP_READ });
  const initError = await device.popErrorScope();
  if (initError) throw Error(initError.message);
  const info = adapter.info;
  return {
    adapter: [info.vendor, info.architecture, info.description, info.isFallbackAdapter ? 'fallback' : ''].filter(Boolean).join(' '),
    advance(pairs, next) {
      // The comparison drives independent contenders. The history pipeline
      // has no endpoints binding and the pair pipeline cannot read the slots.
      device.queue.writeBuffer(endpoints, 0, pairs);
      cursor ^= 1;
      device.queue.writeBuffer(slots[cursor], 0, next);
    },
    draw(mode, ranges, frame) {
      device.pushErrorScope('validation');
      device.queue.writeBuffer(view, 0, frame.view);
      if (mode === 'cpu') device.queue.writeBuffer(instances, 0, frame.instances);
      const encoder = device.createCommandEncoder();
      const resident = mode === 'history';
      if (resident || mode === 'compute') {
        const work = encoder.beginComputePass();
        work.setPipeline(resident ? history : compute);
        work.setBindGroup(0, resident ? historyGroups[cursor] : computeGroup);
        work.dispatchWorkgroups(Math.ceil(count / 64));
        work.end();
      }
      const render = encoder.beginRenderPass(pass);
      render.executeBundles([bundles.get(ranges)[resident ? 'compute' : mode]]);
      render.end();
      device.queue.submit([encoder.finish()]);
    },
    async read() {
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: color }, { buffer: copy, bytesPerRow: 4 * width }, size);
      device.queue.submit([encoder.finish()]);
      const error = await device.popErrorScope();
      if (error || faults.length) throw Error(error?.message ?? faults.join('\n'));
      await copy.mapAsync(GPUMapMode.READ);
      const pixels = new Uint8Array(copy.getMappedRange()).slice();
      copy.unmap();
      return pixels;
    },
    dispose() { device.destroy(); },
  };
}
