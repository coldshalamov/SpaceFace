import { wallNowMs } from '../core/wallNow.js';

// The first draw with each linked program, made while the loading screen is up.
//
// A linked program is not a finished one: the graphics driver builds the last part when something is first
// drawn with it, and builds it again for each depth mode (test and write, test only, neither). On the owner's
// laptop that froze the picture for 2.4 s on the first turn toward a rock, with no slow JavaScript and no
// shader compile to see; 65 programs drawn cold cost 27 s between them. Colour format, vertex layout,
// culling and blending start no second build, so one triangle with no area, on a private one-pixel surface
// in each depth mode the game uses, is the whole bill. Nothing here can change the picture.

// What a sampler reads. A draw is refused when two kinds share a unit, or when a unit holds the wrong kind.
const SAMPLER_KINDS = new Map([
  [0x8B5E, 'flat'], [0x8B60, 'cube'], [0x8B5F, 'volume'], [0x8DC1, 'layers'],
  [0x8B62, 'flatShadow'], [0x8DC5, 'cubeShadow'], [0x8DC4, 'layersShadow'],
  [0x8DCA, 'flatInt'], [0x8DCF, 'layersInt'], [0x8DD2, 'flatUint'], [0x8DD7, 'layersUint'],
]);
const FIRST_UNIT = 4;

// The depth modes the game's own materials use with each kind of program: 'write' tests and writes, 'test'
// only tests, 'off' does neither. Read off the materials the shader bake collects, plus the ones play
// changes or builds later, named below. A mode left out is a freeze in play; one too many is a longer load.
const WRITE = Object.freeze(['write']), TEST = Object.freeze(['test']), OFF = Object.freeze(['off']);
const FAMILY_MODES = Object.freeze({
  basic: ['test', 'write', 'off'], // telekinesis and specialist marks are laid over everything (verbMarks.js)
  tool: TEST, sprite: TEST,
  body: ['write', 'test'], // canopy glass only tests
  diffuse: ['write', 'test'], // stencils on the hall floor
  action: TEST, ballistic: TEST, cable: ['test', 'off'], composite: OFF, cryo: WRITE, dust: TEST, emergent: TEST,
  plume: TEST, radiance: ['test', 'write'], refraction: ['test', 'off'], ribbon: TEST, rupture: TEST, shield: TEST,
  sky: ['test', 'write', 'off'], spark: TEST, target: TEST, trail: TEST,
});
const FULL_SCREEN = /gl_Position\s*=\s*vec4\s*\(\s*position(?:\.xy\s*,\s*0\.0)?\s*,\s*1\.0\s*\)/;

/** Every depth mode this declared program is drawn in. */
export function recipeDepthModes(recipe) {
  const known = FAMILY_MODES[recipe.effect || recipe.surface];
  if (known) return known;
  // The rival ghost is the player's hull made see-through (crucibleGhost.js). Cut hulls are solid crates.
  if (recipe.surface === 'illustrated') return recipe.alphaTest ? WRITE : ['write', 'test'];
  // Vertex-painted hall floors share their program with the stencils sprayed on them (foundrySet.js).
  if (recipe.shaderID === 'lambert' && recipe.vertexColors && !recipe.surface) return ['write', 'test'];
  const { shaderID, vertexShader = '', fragmentShader = '' } = recipe;
  if (shaderID === 'physical' && vertexShader.includes('bfOrigin')) return TEST; // the bomb's glowing ring of matter
  if (shaderID) return shaderID === 'sprite' ? TEST : WRITE;
  // Full-screen passes and the sky box behind a reflection capture have no depth to test.
  if (FULL_SCREEN.test(vertexShader) || fragmentShader.includes('uniform float backgroundBlurriness;')) return OFF;
  return fragmentShader.includes('uniform sampler2D tEquirect;') ? WRITE : TEST;
}

/** A one-pixel surface with depth, blank textures of every kind, a zeroed uniform block, an empty layout. */
export function createWarmDrawKit(gl) {
  const flat = gl.TEXTURE_2D, cube = gl.TEXTURE_CUBE_MAP, volume = gl.TEXTURE_3D, layers = gl.TEXTURE_2D_ARRAY;
  const colour = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], depth = [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT];
  const int = [gl.R32I, gl.RED_INTEGER, gl.INT], uint = [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT];
  const recipes = { flat: [flat, colour], cube: [cube, colour], volume: [volume, colour], layers: [layers, colour],
    flatShadow: [flat, depth, true], cubeShadow: [cube, depth, true], layersShadow: [layers, depth, true],
    flatInt: [flat, int], layersInt: [layers, int], flatUint: [flat, uint], layersUint: [layers, uint] };
  const units = new Map(), textures = [];
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); // an upload reads from it when one is left bound
  for (const [kind, [target, [inside, format, type], compare]] of Object.entries(recipes)) {
    const unit = FIRST_UNIT + units.size, texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, texture);
    if (target === flat) gl.texImage2D(flat, 0, inside, 1, 1, 0, format, type, null);
    else if (target === cube) for (let face = 0; face < 6; face++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, inside, 1, 1, 0, format, type, null);
    else gl.texImage3D(target, 0, inside, 1, 1, 1, 0, format, type, null);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    if (compare) gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    units.set(kind, { unit, target, texture });
    textures.push(texture);
  }
  const block = gl.createBuffer(), layout = gl.createVertexArray();
  gl.bindBuffer(gl.UNIFORM_BUFFER, block);
  gl.bufferData(gl.UNIFORM_BUFFER, gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE), gl.STATIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  const surface = gl.createFramebuffer(), parts = [];
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface);
  for (const [at, format] of [[gl.COLOR_ATTACHMENT0, gl.RGBA8], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]]) {
    const part = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, part);
    gl.renderbufferStorage(gl.RENDERBUFFER, format, 1, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, part);
    parts.push(part);
  }
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  return { units, block, layout, surface, dispose() {
    for (const texture of textures) gl.deleteTexture(texture);
    for (const part of parts) gl.deleteRenderbuffer(part);
    gl.deleteFramebuffer(surface);
    gl.deleteBuffer(block);
    gl.deleteVertexArray(layout);
  } };
}

/**
 * Draw one empty triangle with `program` on the kit's own surface. The program's own values are put back;
 * bindings and switches are not, so the caller resets Three's state afterwards.
 */
export function drawProgramOnce(gl, program, kit, depth) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, kit.surface);
  gl.disable(gl.SCISSOR_TEST);
  if (depth === 'off') gl.disable(gl.DEPTH_TEST); else gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(depth === 'write');
  gl.useProgram(program);
  gl.bindVertexArray(kit.layout);
  const moved = [], blocks = [];
  const uniforms = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < uniforms; i++) {
    const uniform = gl.getActiveUniform(program, i), blank = uniform && kit.units.get(SAMPLER_KINDS.get(uniform.type));
    if (!blank) continue;
    gl.activeTexture(gl.TEXTURE0 + blank.unit);
    gl.bindTexture(blank.target, blank.texture);
    gl.bindSampler(blank.unit, null);
    for (let n = 0; n < uniform.size; n++) {
      const at = gl.getUniformLocation(program, uniform.name.replace(/\[0\]$/, `[${n}]`));
      if (!at) continue;
      moved.push(at, gl.getUniform(program, at));
      gl.uniform1i(at, blank.unit);
    }
  }
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS) || 0;
  for (let i = 0; i < count; i++) {
    const point = gl.getActiveUniformBlockParameter(program, i, gl.UNIFORM_BLOCK_BINDING);
    blocks.push(point, gl.getIndexedParameter(gl.UNIFORM_BUFFER_BINDING, point),
      gl.getIndexedParameter(gl.UNIFORM_BUFFER_START, point), gl.getIndexedParameter(gl.UNIFORM_BUFFER_SIZE, point));
    gl.bindBufferBase(gl.UNIFORM_BUFFER, point, kit.block);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null); // Three's own reset skips this when it believes nothing is bound
  for (let i = 0; i < moved.length; i += 2) gl.uniform1i(moved[i], moved[i + 1]);
  // Two blocks can share a point: undo in reverse so the first reading wins.
  for (let i = blocks.length - 4; i >= 0; i -= 4) {
    if (blocks[i + 1] && blocks[i + 3]) gl.bindBufferRange(gl.UNIFORM_BUFFER, blocks[i], blocks[i + 1], blocks[i + 2], blocks[i + 3]);
    else gl.bindBufferBase(gl.UNIFORM_BUFFER, blocks[i], blocks[i + 1]);
  }
}

const nextTask = (ms) => new Promise(resolve => setTimeout(resolve, ms));
// Longer than any one program should take on a slow machine, shorter than the 45 s after which a still load is failed.
const FENCE_GIVEN_UP_MS = 30_000;

/** Wait for the graphics process to reach this point, without holding up the page. False if it never did. */
async function reached(gl, isActive) {
  const fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return true;
  gl.flush();
  let done = false;
  for (const since = wallNowMs(); !done && isActive() && wallNowMs() - since < FENCE_GIVEN_UP_MS;) {
    await nextTask(8);
    done = !isActive() || gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED;
  }
  gl.deleteSync(fence);
  return done || !isActive();
}

/** Run `work`, then hand Three a clean slate with its own target and clear colour back in place. */
function keepingThreeState(renderer, work) {
  const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
  try { work(); } finally {
    renderer.resetState();
    renderer.setRenderTarget(target, face, mip);
    renderer.setClearAlpha(renderer.getClearAlpha()); // the reset blanks the clear colour as well
  }
}

/**
 * Take rows of { program, depth } off `linked` as programs finish linking and draw each once. The next waits
 * until the driver is done with the last, so uploads and the loading picture get their turns between two slow
 * ones. Whatever is left when `isActive` ends stays on the list for the next load. Resolves false when the
 * driver stopped answering: asking it for more would only freeze the page.
 */
export async function drawLinkedPrograms(renderer, linked, { isActive, isPending, isDead, onDrawn, onError }) {
  const gl = renderer.getContext();
  let kit = null;
  try {
    while (isActive()) {
      const next = linked.shift();
      if (!next) {
        if (!isPending()) break;
        await nextTask(40);
        continue;
      }
      if (isDead(next.program)) continue;
      try {
        keepingThreeState(renderer, () => {
          kit ??= createWarmDrawKit(gl);
          drawProgramOnce(gl, next.program.program, kit, next.depth);
        });
      } catch (error) {
        onError?.(error);
      }
      if (!await reached(gl, isActive)) return false;
      onDrawn?.(next.program);
    }
    return true;
  } finally {
    if (kit && !gl.isContextLost?.()) keepingThreeState(renderer, kit.dispose);
  }
}
