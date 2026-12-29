// Build the shader variant collection from the cooked places, fitted variants and registered
// procedural effects. Group by shader interface, never by material name, object ID or traversal order.
import { readFile } from 'node:fs/promises';
import { PLACE_CATALOG } from '../lib/cookedPlaces.mjs';
import { readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { CAS_FRAG } from '../../src/render/cas.js';
import { spacefaceProgramSourceKey } from '../../vendor/three.module.js';
try {
  // Bare 'three' must resolve to the vendored patched build the game ships when a plain Node
  // command (world-stills / generated refresh) invokes the baker without the test resolver.
  register(new URL('../test-kit/resolveThree.mjs', import.meta.url).href, import.meta.url);
} catch { /* already resolved or not Node */ }

function effectFamily({ vertexShader: v, fragmentShader: f, uniforms: u }) {
  // A uniform block stays active across all branches of a linked program.
  // Only its owner binds that storage (e.g. the trail's DriveHistory ring).
  // Keep block-backed materials on their native program.
  if (/\buniform\s+\w+\s*\{/.test(v) || /\buniform\s+\w+\s*\{/.test(f)) return null;
  const has = key => u.includes(key);
  // The Cryo hull and ridges both project the bow light. Keep special
  // volume and comparison samplers out of the general VFX layout.
  if (has('uBowSource') && (has('uBaySkin') || has('uFossil'))) return 'cryo';
  if (v.includes('aStructuralPhase')) return 'radiance';
  // The arc and the pressure ring are one source under two FAMILY values.
  if (v.includes('vec3 articulate(')) return 'emergent';
  // Bolt strips and cables both use position/UV plus independent custom
  // attributes. Their union needs 14 locations (WebGL2 guarantees 16).
  if (v.includes('aBoltTopology')) return 'cable';
  if (has('uTanHalfFov')) return null;
  // Branching between the pilot's sampled fissures and the procedural jets
  // inside one program raised combined jet and wake GPU time on D3D11.
  if (has('uStationCount') && has('uFissures')) return null;
  if (has('uPathTex') || has('uStationCount')) return 'ribbon';
  if (has('uGpTime')) return 'ballistic';
  if (has('uShellTime')) return 'shield';
  if (has('uShellArc')) return 'plume';
  // Skid marks need their own vertex layout. Combining their seven attributes
  // with trail inputs, position and the instance matrix overflows 16 locations.
  if (v.includes('attribute vec4 aSkid;')) return null;
  // The launch totem's light ribbon has a stream of its own. With the radiance streams it made 17
  // locations, the shared program could not link, and no Swarm run started.
  if (has('uTrailScroll') || v.includes('attribute vec3 aRib;')) return 'trail';
  // Backdrops and their stellar layers share the sky projection. Only the
  // stars add custom attributes, leaving the combined layout at six.
  // The wormhole uses the same sky quad and already-bound L1 nebula sampler.
  if (has('uWeights') || has('uPaintedSky') || has('uRidge') || (has('uL1') && has('uLensing'))) return 'sky';
  if (has('uCellSize')) return 'dust';
  if (has('uHaze') || has('uLightDir') || has('uAtmColor')) return 'sky';
  if (has('uClock') || has('uQuiet') || has('uCol') || (v.includes('vAlong') && v.includes('vAng') && has('uOpacity'))) return 'radiance';
  // Unlit engine glow uses one additional tube attribute. Jump gate lens and portal discs use none.
  if (has('uCoreColor') || has('uColorA') || has('uColorArm')) return 'radiance';
  // Projected light footprints share the radiance pass layout. Its combined
  // streams and the instance matrix fit within the WebGL2 attribute limit.
  if (has('uFootprints') || has('uFloorY')) return 'radiance';
  // Keep the cooked effect|composite ID for the two pyramid filters.
  // The final draw keeps its native screen and offscreen programs.
  if (has('tBloom0')) return null;
  if (has('tDiffuse') && (has('uBright') || has('uScatter'))) return 'composite';
  if (has('uKlass') || has('uDpr') || v.includes('attribute vec4 fA;')) return 'target';
  if (has('uGrazeGain') || has('uResolution')) return 'refraction';
  if (has('uTension') || has('uKind') || has('uRopeOf')) return 'cable';
  if (v.includes('iPivot')) return 'action';
  // A single static write of gl_FragDepth makes the output mandatory on
  // every path in the linked shader. Keep the density marcher on its native
  // program. Flashes, shrapnel and annuli use the rasterized surface depth.
  if (/\bgl_FragDepth\b/.test(f)) return null;
  if (v.includes('aEventSection') || v.includes('aSpritePosition')) return 'rupture';
  if (/\b(?:sA|aC0|mA)\b/.test(v)) return 'spark';
  return null;
}

const withoutComments = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  .replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim();

// Both shield layouts run the same shell response. Select the inputs once
// so the driver doesn't inline the entire contact and panel code twice.
// Require the complete helpers and entry point to match after substitution.
function sharedShieldFragment(modes, bodies, declarations) {
  if (modes.length !== 2 || bodies.size !== 2) return;
  const pooled = modes.map(m => m.lanes.has('vInstanceColor'));
  if (pooled[0] === pooled[1]) return;
  const fields = ['Flash', 'Base', 'Hit0', 'Hit1', 'Hit2', 'Hit3'];
  const inputs = modes.map(({ lanes }, i) => pooled[i]
    ? ['vObjDir', 'vInstanceColor', ...fields.map(k => 'v' + k)].map(k => lanes.get(k))
    : [lanes.get('vObjDir'), 'uColor', ...fields.map(k => 'u' + k)]);
  const pairs = new Map(inputs[0].map((key, i) => [key, inputs[1][i]]));
  const type = id => /^(?:uniform|varying) (float|vec[234]) \w+;$/.exec(declarations.get(id))?.[1];
  for (const [a, b] of pairs) if (!type(a) || type(a) !== type(b)) return;
  const [first, second] = [...bodies.values()].map(body => body.text);
  const start = first.indexOf('void sf0_main() {');
  if (start < 0) return;
  const prefix = first.slice(0, start), entry = first.slice(start);
  if (/^#(?!undef )/m.test(entry)) return;
  const rewrite = select => prefix + entry.replace(/\b\w+\b/g, (id, i) =>
    entry[i - 1] !== '.' && pairs.has(id) ? select(id, pairs.get(id)) : id);
  const normalize = code => code.replace(/\n{2,}/g, '\n');
  if (normalize(rewrite((a, b) => b)) !== normalize(second.replace(/\bsf1_/g, 'sf0_'))) return;
  return rewrite((a, b) => a === b ? a : '(sfEffectMode == 0 ? ' + a + ' : ' + b + ')')
    .replace('void sf0_main() {', 'void main() {');
}

// ANGLE/D3D11 inlines the plume's entire five-octave noise chain per call.
// Sample the two warp channels and then the warped flame at one call site.
// Require the exact input expressions and dependency order. Leave the noise
// function, its octave loop and the separate fine detail sample untouched.
function sharedPlumeNoise(code, defines) {
  if (!code.includes('float pl_fbm(vec3 p) {') || code.includes('#') || Object.keys(defines || {}).length) return code;
  const x = 'sp * 1.3 + vec3(0.0, 0.0, uTime * 0.6)';
  const y = 'sp * 1.6 + vec3(5.2, 1.7, 0.0)';
  const warp = 'sp + vec3(wx - 0.5, wy - 0.5, 0.0) * (0.55 + uSwirl * 0.9)';
  const flame = 'wp * (0.85 + uNoiseScale * 0.5)';
  const block = ['float wx = pl_fbm(' + x + ');', 'float wy = pl_fbm(' + y + ');',
    'vec3 wp = ' + warp + ';', 'float flame = pl_fbm(' + flame + ');'].join('\n');
  const start = code.indexOf('void main() {');
  if (start < 0 || code.indexOf(block) < start || /\b(?:p|i|channel)\b/.test(code.slice(start))) return code;
  return code.replace(block, [
    'float wx = 0.0, wy = 0.0;', 'vec3 wp = vec3(0.0);', 'float flame = 0.0;',
    'for (int i = 0; i < 3; i++) {', 'vec3 p;',
    'if (i == 0) p = ' + x + ';', 'else if (i == 1) p = ' + y + ';',
    'else {', 'wp = ' + warp + ';', 'p = ' + flame + ';', '}',
    'float channel = pl_fbm(p);', 'if (i == 0) wx = channel;',
    'else if (i == 1) wy = channel;', 'else flame = channel;', '}',
  ].join('\n'));
}

// One coherent uniform branch per draw. Share identical stages, uniforms and
// attribute locations. Varyings can share lanes across modes since exactly one
// entry point writes the interpolator and its matching fragment reads it.
function compose(modes, stage, family) {
  const declarations = new Map(), bodies = new Map(), calls = [];
  // Ribbons upload a flat prefix of vec4s. lagCenter clamps both reads to
  // uCenterCount, so one array can serve all authored spine lengths.
  const spineCapacity = Math.max(...modes.map(m => Number(m.defines?.SF_SPINE_STATIONS || 0)));
  for (const mode of modes) {
    const code = withoutComments(mode[stage])
      .replace(/#define SF_FAMILIES (\d+)/, '').replace(/\bSF_FAMILIES\b/g,
        mode[stage].match(/#define SF_FAMILIES (\d+)/)?.[1] || 'SF_FAMILIES')
      // Every member of a grouped declaration needs its own slot. If a
      // varying escapes this step its name leaks into the next material.
      .replace(/\b((?:flat\s+)?(?:attribute|varying|uniform)\s+(?:(?:lowp|highp|mediump)\s+)?\w+)\s+([^;\n]*,[^;\n]*);/g,
        (_, head, list) => list.split(',').map(k => head+' '+k.trim()+';').join('\n'));
    // uCenters is declared once at the largest capacity below. If that's the
    // only use of the define, all lengths can call the same body. Retain the
    // mode keys, and never combine different vertex-to-fragment assignments.
    const sharedSpine = family === 'ribbon' && spineCapacity > 0 && mode.defines?.SF_SPINE_STATIONS > 0
      && Object.keys(mode.defines).length === 1
      && !/\bSF_SPINE_STATIONS\b|#\s*include\b/.test(
        code.replace(/\buniform highp vec4 uCenters\[SF_SPINE_STATIONS\];/, ''));
    const key = sharedSpine
      ? JSON.stringify(['uCenters', code, stage === 'fragmentShader' ? [...mode.lanes] : null])
      : JSON.stringify([mode.defines, code]);
    if (!bodies.has(key)) {
      const tag = 'sf' + bodies.size + '_';
      const lanes = {}, names = new Map();
      const source = family === 'radiance' && stage === 'fragmentShader' ? sharedPlumeNoise(code, mode.defines) : code;
      const body = source.replace(/\b(flat\s+)?(attribute|varying|uniform)\s+((?:(?:lowp|highp|mediump)\s+)?\w+)\s+(\w+)\s*(\[[^\]]+\])?\s*;/g,
        (line, qualifier, storage, type, id, size = '') => {
          let name = id;
          if (storage === 'varying') {
            // The vertex and fragment may list the same varyings in a different order.
            name = mode.lanes.get(id);
            if (!name) {
              name = (qualifier ? 'sfFlat_' : 'sfV_') + type.replace(/\s/g, '') + '_' + (lanes[type] || 0);
              lanes[type] = (lanes[type] || 0) + 1;
              mode.lanes.set(id, name);
            }
            names.set(id, name);
          }
          // The declarations precede the per-mode #defines in the joined shader.
          // Keep incompatible lengths distinct so the interface check rejects them.
          if (id === 'uCenters' && size === '[SF_SPINE_STATIONS]' && spineCapacity > 0) {
            size = '[' + spineCapacity + ']';
          }
          size = size.replace(/\b[A-Za-z_]\w*\b/g, key => mode.defines?.[key] ?? key);
          const decl = (qualifier || '') + storage + ' ' + type + ' ' + name + size + ';';
          if (declarations.has(name) && declarations.get(name) !== decl) throw Error('incompatible interface: ' + decl);
          declarations.set(name, decl);
          return '';
        });
      // Namespace only globals. Renaming the bolt shader's block-local
      // float "cross" throughout the file also renames earlier cross() calls.
      let depth = 0;
      for (const line of body.split('\n')) {
        if (!depth) {
          const m = /^(?:const\s+)?(?:void|float|int|bool|[ib]?vec[234]|mat[234]|struct)\s+(\w+)\s*(?:\(|[={;])/.exec(line);
          if (m) names.set(m[1], tag + m[1]);
        }
        for (const brace of line.match(/[{}]/g) || []) depth += brace === '{' ? 1 : -1;
      }
      names.set('main', tag + 'main');
      const macros = Object.keys(mode.defines || {});
      const prefix = macros.map(k => '#define ' + k + ' ' + mode.defines[k]).join('\n');
      for (const m of body.matchAll(/^#define\s+(\w+)/gm)) macros.push(m[1]);
      const text = body.replace(/\b\w+\b/g, (id, offset) => body[offset - 1] === '.' ? id : names.get(id) || id);
      bodies.set(key, { lanes: mode.lanes, text: [prefix, text, ...macros.map(k => '#undef ' + k)].join('\n'), call: tag + 'main();' });
    }
    if (stage === 'vertexShader') mode.lanes = bodies.get(key).lanes;
    calls.push(bodies.get(key).call);
  }
  // One call site, too. Repeating a shared call under each mode still
  // duplicates its inlined code on ANGLE/D3D11.
  const dispatch = bodies.size === 1 ? calls[0] : calls.map((call, i) =>
    (i === calls.length - 1 ? '' : 'if (sfEffectMode == ' + i + ') ') + call).join('\nelse ');
  const output = stage === 'fragmentShader' ? 'uniform vec2 sfEffectOutput;' : '';
  const shared = family === 'shield' && stage === 'fragmentShader' && sharedShieldFragment(modes, bodies, declarations);
  const code = shared || Array.from(bodies.values(), b => b.text).concat('void main() {', dispatch, '}').join('\n');
  return [output, 'uniform int sfEffectMode;', ...declarations.values(), code].join('\n')
    .replace(/#include <colorspace_fragment>/g, 'if (sfEffectOutput.x > 0.5) {\n#include <colorspace_fragment>\n}')
    .replace(/#include <tonemapping_fragment>/g, 'if (sfEffectOutput.y > 0.5) {\n#include <tonemapping_fragment>\n}');
}

export function effectKey(v, f, defines) {
  return spacefaceProgramSourceKey(v, f, false) + JSON.stringify(Object.entries(defines || {}).sort());
}

export function buildEffects(recipes) {
  const groups = new Map();
  for (const p of recipes) {
    if (p.shaderID) continue;
    const family = effectFamily(p);
    if (!family) continue;
    if (!groups.has(family)) groups.set(family, new Map());
    groups.get(family).set(effectKey(p.vertexShader, p.fragmentShader, p.defines), p);
  }
  const effects = [];
  for (const name of [...groups.keys()].sort()) {
    const entries = groups.get(name);
    if (entries.size === 1) continue;
    const keys = [...entries.keys()].sort();
    const modes = keys.map(k => ({ ...entries.get(k), lanes: new Map() }));
    try {
      const vertexShader = compose(modes, 'vertexShader', name);
      const fragmentShader = compose(modes, 'fragmentShader', name);
      effects.push({ name, keys, vertexShader, fragmentShader });
    } catch (e) { throw new Error(name + ': ' + e.message); }
  }
  return effects;
}


// The built-in families use stock Three chunks with authored inserts. Weave
// only the inserts into a shared body. Never duplicate the lighting loop.
// Locate matching lines around each hook (including edits to non-chunk GLSL).
function inserts(a, source) {
  const b = source.split('\n'), result = [];
  let positions;
  function compare(x, y, i, j) {
    while (x < y && i < j && a[x] === b[i]) { x++; i++; }
    while (x < y && i < j && a[y - 1] === b[j - 1]) { y--; j--; }
    if (x === y && i === j) return;
    // Index only the unmatched middle. Visit equal nonblank anchors in
    // source order so equal-length matches keep their original tie break.
    if (!positions && x < y && i < j) {
      positions = new Map();
      for (let n = i; n < j; n++) {
        if (!b[n].trim()) continue;
        if (!positions.has(b[n])) positions.set(b[n], []);
        positions.get(b[n]).push(n);
      }
    }
    let best = 0, at = 0, bt = 0;
    for (let m = x; m + best < y && best < j - i; m++) {
      const matches = positions.get(a[m]);
      if (!matches) continue;
      for (const n of matches) {
        if (n < i) continue;
        if (n + best >= j) break;
        let k = 1;
        while (m + k < y && n + k < j && a[m + k] === b[n + k]) k++;
        if (k > best) { best = k; at = m; bt = n; }
      }
    }
    if (!best) { result.push([x, y, b.slice(i, j).join('\n')]); return; }
    compare(x, at, i, bt);
    compare(at + best, y, bt + best, j);
  }
  compare(0, a.length, 0, b.length);
  return result;
}

function surfaceFamily(p) {
  const { shaderID: id, vertexShader: v, fragmentShader: f } = p;
  if (id === 'sprite') return 'sprite';
  if (id === 'basic') return v.includes('vSfMember') ? 'tool' : 'basic';
  if (id === 'lambert' && v.includes('foundrySurfaceLight')) return 'steel';
  if ((id === 'lambert' || id === 'phong') && !v.includes('foundryDeckXZ')
      && !v.includes('foundry') && v.startsWith('#define')) return 'diffuse';
  if (id !== 'physical') return null;
  if (v.includes('uParallaxWorldFocus')) return 'parallax';
  if (v.includes('sfHullPosition')) return f.includes('sfTpAlbedo') ? 'triplanar' : 'illustrated';
  if (v.includes('sfPlowRim')) return 'prism';
  if (v.includes('uGpTime') || f.includes('uShoulderPlate')
      || v.includes('bfOrigin') || v.includes('matterArrival') || v.includes('aSurface') || v.includes('iAlpha')) return null;
  return 'body';
}

function surfaceBody(p, stage) {
  let code = withoutComments(p[stage]);
  // The instance hook expands Three's two map chunks to change the factors.
  // Restore their common sampling site for both packed and separate textures.
  // The shared fragment expansion supplies the factors from the matching layout.
  if (code.includes('sfPackedOrmTexel') || code.includes('float roughnessFactor = vBodyPaint.w;')) {
    // Replace each sampler in place. A triplanar rock shapes the ridge
    // roughness between them, including when its paint arrives by instance.
    code = code.replace(/float roughnessFactor = (?:roughness|vBodyPaint\.w);\s*#ifdef USE_ROUGHNESSMAP[^#]*#endif/,
      '#include <roughnessmap_fragment>')
      .replace(/float metalnessFactor = (?:metalness|vBodyLight\.w);\s*#ifdef USE_METALNESSMAP[^#]*#endif/,
        '#include <metalnessmap_fragment>')
      .replace(/#ifdef USE_AOMAP\nfloat ambientOcclusion = \( sfPackedOrmTexel[^]*?\n#endif\n#endif/,
        '#include <aomap_fragment>');
  }
  if (code.includes('sfPackedOrmTexel')) throw Error('Unresolved packed material samples in ' + stage);
  // The common normal lookup owns the geological gain, and the lamp hook
  // replaces the entire colour operation, including its conditional.
  return code.replace(/#ifdef USE_NORMALMAP_OBJECTSPACE[^]*?vSfGeologyPbr\.a;[^]*?\n#endif\n/,
    '#include <normal_fragment_maps>\n')
    .replace('if (vColor.g >= -0.5) {\n#include <color_fragment>', 'if (vColor.g >= -0.5) {\n#include <lamp_color_fragment>')
    .replace(/\b(?:vSf(?:Iron|Spent|OpticStone|Facet)Pos|sfWreckPos)\b/g, 'sfLocalPosition');
}

// Different initializers can put the base declaration in an else block
// and its replacement in an if block. Neither local reaches the common tail.
// Check the final GLSL, where the surface-mode blocks actually exist.
function checkWovenLocals(shader) {
  const main = shader.indexOf('void main');
  const scopes = [], locals = new Set();
  const tokens = /#[^\n]*|[{}]|\b(?:float|u?int|bool|[biu]?vec[234]|mat[234])\s+(\w+)|(?<!\.)\b[A-Za-z_]\w*/g;
  for (const [word, name] of shader.slice(main).matchAll(tokens)) {
    if (word === '{') scopes.push(new Set());
    else if (word === '}') {
      scopes.pop();
      if (!scopes.length) break;
    } else if (name && scopes.length) {
      scopes.at(-1).add(name);
      locals.add(name);
    } else if (locals.has(word) && !scopes.some(scope => scope.has(word))) {
      throw Error(word + ' is read outside its block in a shared surface');
    }
  }
  return shader;
}

function weave(modes, stage) {
  const bodies = new Map();
  const sources = modes.map(p => {
    if (!bodies.has(p[stage])) bodies.set(p[stage], surfaceBody(p, stage));
    return bodies.get(p[stage]);
  });
  const base = sources.reduce((a, b) => a.length <= b.length ? a : b);
  const lines = base.split('\n');
  const main = lines.findIndex(line => line.includes('void main'));
  if (main < 0) throw Error('shader has no entry');
  const changes = new Map();
  const patches = new Map();
  for (const [mode, source] of sources.entries()) {
    if (source === base) continue;
    if (!patches.has(source)) patches.set(source, inserts(lines, source));
    for (const [start, end, text] of patches.get(source)) {
      if (!changes.has(start)) changes.set(start, { end, alternatives: new Map() });
      const slot = changes.get(start);
      if (slot.end !== end) throw Error('overlapping inserts at ' + lines[start]);
      if (!slot.alternatives.has(text)) slot.alternatives.set(text, []);
      slot.alternatives.get(text).push(mode);
    }
  }
  for (const [start, { end, alternatives }] of [...changes].sort((a,b) => b[0] - a[0])) {
    const parts = [...alternatives.keys()];
    let text;
    if (start < main) {
      if (end !== start) throw Error('unsupported declaration change at ' + lines[start]);
      text = parts.filter(part => !parts.some(other => other !== part && other.includes(part))).join('\n');
    } else {
      text = parts.map(part => 'if (' + alternatives.get(part).map(i => 'sfSurfaceMode == ' + i).join(' || ')
        + ') {\n' + part + '\n}').join(' else ');
      if (end !== start) text += ' else {\n' + lines.slice(start, end).join('\n') + '\n}';
    }
    lines.splice(start, end - start, text);
  }
  const declarations = new Set();
  const combined = lines.join('\n');
  // The soot mask is computed with the albedo and used again by roughness.
  const woven = ('uniform int sfSurfaceMode;\n' + combined)
    .replace(/float sfSoot =/g, 'sfSoot =')
    .replace('void main() {', combined.includes('float sfSoot =') ? 'void main() {\nfloat sfSoot = 0.0;' : 'void main() {')
    .replaceAll('<lamp_color_fragment>', '<color_fragment>')
    .replace(/^(?:varying|attribute|uniform) [\w ]+;$/gm, line => {
      if (declarations.has(line)) return '';
      declarations.add(line);
      return line;
    });
  return checkWovenLocals(woven);
}

export function buildSurfaces(recipes) {
  const groups = new Map();
  for (const p of recipes) {
    const family = surfaceFamily(p);
    // Instance paint, lighting and layout come from per-body varyings. A
    // uniform-backed variant cannot share those declarations or assignments.
    // Explicit and inherited environment maps share the same finish lane.
    const name = family && p.vertexShader.includes('attribute vec4 sfBodyFinish;')
      ? family + '-instance'
      : family;
    if (!name) continue;
    const key = spacefaceProgramSourceKey(p.vertexShader, p.fragmentShader, false);
    if (!groups.has(name)) groups.set(name, new Map());
    groups.get(name).set(key, p);
  }
  const result = [];
  for (const name of [...groups.keys()].sort()) {
    const entries = groups.get(name);
    const keys = [...entries.keys()].sort();
    const modes = keys.map(k => entries.get(k));
    if (name === 'diffuse') {
      // Phong with a black specular term gives Lambert diffuse lighting.
      const template = modes.find(p => p.shaderID === 'phong' && p.fragmentShader.includes('getDefaultShadow'));
      const fragmentShader = 'uniform bool sfDeckShadow;\n' + template.fragmentShader
        .replace('if (intensity <= 0.0)', 'if (!sfDeckShadow) return getDefaultShadow(map, size, intensity, bias, radius, coord);\n          if (intensity <= 0.0)');
      result.push({ name, keys, vertexShader: template.vertexShader, fragmentShader });
      continue;
    }
    try {
      result.push({ name, keys, vertexShader: weave(modes, 'vertexShader'), fragmentShader: weave(modes, 'fragmentShader') });
    } catch (e) { throw Error(name + ': ' + e.message); }
  }
  return result;
}


// ---------------------------------------------------------------------------------------------
// Recipe inputs: cooked places, fitted variants, registered procedural effects.
// The inventory is derived from these recipes, never from one pair of opening captures.
// ---------------------------------------------------------------------------------------------

export const FLIGHT_PROGRAM_ABI = 'spaceface.flightProgramTable.v3';
// Keep in sync with src/render/programTable.js (the shared table cap).
export const FLIGHT_PROGRAM_BUDGET = 64;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GENERATOR_SOURCE_SHA = sha256(
  readFileSync(fileURLToPath(import.meta.url), 'utf8').replace(/\r\n/g, '\n') + '\n'
  + readFileSync(resolve(REPO_ROOT, 'src/render/programTable.js'), 'utf8').replace(/\r\n/g, '\n'));

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function canonicalRecipeInput(recipe = {}) {
  const defines = Object.entries(recipe.defines || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const uniforms = Array.isArray(recipe.uniforms) ? [...recipe.uniforms].sort() : [];
  return [
    recipe.source ?? recipe.origin ?? '',
    recipe.shaderID ?? null,
    recipe.shaderType ?? null,
    uniforms,
    recipe.vertexShader ?? '',
    recipe.fragmentShader ?? '',
    defines,
  ];
}

/** A changed recipe, ABI, capability profile or generator invalidates this fingerprint; generated output does not feed it. */
export function recipesFingerprint(recipes = [], options = {}) {
  const rows = recipes.map(recipe => JSON.stringify(canonicalRecipeInput(recipe))).sort();
  // Stream the same canonical JSON, including the escaping of each recipe
  // string, instead of allocating another complete copy of every shader.
  const header = JSON.stringify({
    abi: options.abi || FLIGHT_PROGRAM_ABI,
    generator: options.generator || GENERATOR_SOURCE_SHA,
    profiles: options.profiles || null,
  });
  const hash = createHash('sha256').update(header.slice(0, -1)).update(',"recipes":[');
  for (let i = 0; i < rows.length; i++) {
    if (i) hash.update(',');
    hash.update(JSON.stringify(rows[i] ?? null));
  }
  return hash.update(']}').digest('hex');
}
export const flightCollectionFingerprint = recipesFingerprint;

function expandPluginChunks(THREE, code) {
  return String(code || '').replace(/^[ \t]*#include +<((?:tile|soft)_\w+)>/gm,
    (_, chunk) => THREE.ShaderChunk[chunk]);
}

export function withHeadlessCanvasDocument(run) {
  const previousDocument = globalThis.document;
  const previousImage = globalThis.Image;
  const previousSelf = globalThis.self;
  const make2dCanvas = () => {
    const canvas = { width: 256, height: 256, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} };
    const ctx = new Proxy({
      canvas,
      fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over',
      shadowColor: '', shadowBlur: 0, textAlign: 'left', textBaseline: 'alphabetic',
      getImageData: (_x, _y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0) * 4)), width: Math.max(1, w | 0), height: Math.max(1, h | 0) }),
      createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0) * 4)), width: Math.max(1, w | 0), height: Math.max(1, h | 0) }),
      measureText: () => ({ width: 10 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createPattern: () => ({}),
    }, { get(target, key) { return key in target ? target[key] : () => {}; } });
    canvas.getContext = () => ctx;
    return canvas;
  };
  if (!previousDocument) {
    globalThis.document = {
      createElement(tag) {
        if (tag === 'canvas') return make2dCanvas();
        return { style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} };
      },
      createElementNS(_ns, tag) { return this.createElement(tag); },
    };
  }
  const restore = () => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousImage === undefined) delete globalThis.Image;
    else globalThis.Image = previousImage;
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  };
  try {
    const out = run(make2dCanvas);
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
  } catch (error) {
    restore();
    throw error;
  }
}

export function createHeadlessContext(profile) {
  const listeners = new Map();
  const canvas = {
    width: 16, height: 16, style: {},
    addEventListener(type, cb) { listeners.set(type, cb); },
    removeEventListener(type) { listeners.delete(type); },
    setAttribute() {},
  };
  const constants = new Map();
  const names = new Map();
  const constant = name => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  let nextProgram = 1;
  const mediumpOnly = profile.precision === 'mediump';
  return {
    canvas,
    gl: new Proxy({
      canvas, drawingBufferWidth: 16, drawingBufferHeight: 16,
      getContextAttributes: () => ({ alpha: true, depth: true }),
      getExtension(name) {
        if (name === 'KHR_parallel_shader_compile') return profile.parallelShaderCompile ? { COMPLETION_STATUS_KHR: 0x91b1 } : null;
        if (name === 'WEBGL_multi_draw') {
          return profile.multiDraw ? {
            multiDrawArraysWEBGL() {},
            multiDrawElementsWEBGL() {},
            multiDrawArraysInstancedWEBGL() {},
            multiDrawElementsInstancedWEBGL() {},
          } : null;
        }
        // Float colour targets are universal on WebGL2 desktop and phone GPUs (HDR scene, PMREM).
        if (name === 'EXT_color_buffer_float' || name === 'EXT_color_buffer_half_float') return {};
        if (name === 'EXT_clip_control') return null;
        return null;
      },
      getParameter(value) {
        switch (names.get(value)) {
          case 'VERSION': return 'WebGL 2.0 stub';
          case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
          case 'MAX_VERTEX_ATTRIBS': return profile.maxAttributes ?? 16;
          case 'MAX_TEXTURE_SIZE': return profile.maxTextureSize ?? 16384;
          case 'MAX_CUBE_MAP_TEXTURE_SIZE': return profile.maxCubemapSize ?? 16384;
          case 'MAX_TEXTURE_IMAGE_UNITS': return profile.maxTextures ?? 16;
          case 'MAX_VERTEX_TEXTURE_IMAGE_UNITS': return profile.maxVertexTextures ?? 16;
          case 'MAX_VERTEX_UNIFORM_VECTORS': return 4096;
          case 'MAX_VARYING_VECTORS': return 30;
          case 'MAX_FRAGMENT_UNIFORM_VECTORS': return 4096;
          case 'MAX_SAMPLES': return profile.maxSamples ?? 4;
          case 'SAMPLES': return 0;
          default: return 16;
        }
      },
      getShaderPrecisionFormat(_shaderType, precisionType) {
        if (mediumpOnly && names.get(precisionType) === 'HIGH_FLOAT') {
          return { precision: 0, rangeMin: 0, rangeMax: 0 };
        }
        return { precision: 23, rangeMin: 127, rangeMax: 127 };
      },
      getProgramParameter(_p, value) {
        const n = names.get(value);
        if (n === 'ACTIVE_UNIFORMS') return 2;
        if (n === 'ACTIVE_ATTRIBUTES') return 1;
        return true;
      },
      getShaderParameter: () => true,
      getActiveUniform: (_p, i) => ([
        { name: 'sfEffectMode', type: 0x1404, size: 1 },
        { name: 'map', type: 0x8b5e, size: 1 },
      ][i] || { name: 'u', type: 0x1406, size: 1 }),
      getActiveAttrib: () => ({ name: 'position', type: 0x8b51, size: 1 }),
      getAttribLocation: () => 0,
      getUniformLocation: (_p, name) => name,
      getUniformBlockIndex: () => 0xffffffff,
      getProgramInfoLog: () => '',
      getShaderInfoLog: () => '',
      checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
      isContextLost: () => false,
      createProgram: () => ({ id: nextProgram++ }),
      createShader: type => ({ type }),
    }, {
      get(target, key) {
        if (key in target) return target[key];
        if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
        if (key.startsWith('create')) return () => ({});
        return () => {};
      },
    }),
  };
}

let captureCurrentMaterial = null;

export function createCaptureRenderer(THREE, profile, factory, options = {}) {
  const { canvas, gl } = createHeadlessContext(profile);
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.shadowMap.enabled = profile.shadowMapEnabled !== false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const state = {
    recipes: [], recipeKeys: new Set(), sources: new Map(),
    pendingRecipe: null, pass: 'screen',
    materialFamily: new Map(),
    links: 0,
  };
  // Baking only needs source hashes for descriptor passes. Recipe collection,
  // background setup and profile validation consume link counts alone. The
  // exported capture API still retains the exact shader pairs for diagnostics.
  const capture = !options.bake || options.descriptors;
  if (capture) {
    gl.shaderSource = (shader, source) => { shader.source = source; };
    gl.attachShader = (program, shader) => { program[shader.type] = shader.source; };
    gl.deleteShader = shader => { shader.source = null; };
  }
  const VERTEX = gl.VERTEX_SHADER, FRAGMENT = gl.FRAGMENT_SHADER;
  gl.linkProgram = program => {
    state.links++;
    if (!capture) return true;
    const vertex = program[VERTEX], fragment = program[FRAGMENT];
    if (options.bake) program[VERTEX] = program[FRAGMENT] = null;
    if (vertex && fragment) {
      const key = sha256(JSON.stringify([vertex, fragment]));
      const prev = state.sources.get(key);
      if (!prev) {
        const row = { key, recipe: state.pendingRecipe, pass: state.pass };
        if (!options.bake) { row.vertex = vertex; row.fragment = fragment; }
        state.sources.set(key, row);
      } else if (!prev.recipe && state.pendingRecipe) {
        prev.recipe = state.pendingRecipe;
        prev.pass = state.pass;
      }
    }
    state.pendingRecipe = null;
    return true;
  };
  // Keep the real shader strings as the map keys. Serializing the complete
  // shader pair for every material duplicates many kilobytes per binding.
  const recipeVariants = options.bake && options.recipes ? new Map() : null;
  function firstRecipe(vertex, fragment, defines) {
    if (!recipeVariants) {
      const key = JSON.stringify([vertex, fragment, defines]);
      if (state.recipeKeys.has(key)) return false;
      state.recipeKeys.add(key);
      return true;
    }
    let fragments = recipeVariants.get(vertex ?? null);
    if (!fragments) recipeVariants.set(vertex ?? null, fragments = new Map());
    let variants = fragments.get(fragment ?? null);
    if (!variants) fragments.set(fragment ?? null, variants = new Set());
    const key = JSON.stringify(defines ?? null);
    if (variants.has(key)) return false;
    variants.add(key);
    return true;
  }
  const wrapped = {
    ...factory,
    onBinding() {},
    bind(p, existing, sourceKey) {
      if (options.recipes && !existing) {
        const { vertexShader, fragmentShader, defines, shaderID, shaderType } = p;
        if (firstRecipe(vertexShader, fragmentShader, defines)) {
          state.recipes.push({
            vertexShader, fragmentShader, defines: defines || {}, shaderID, shaderType,
            uniforms: Object.keys(p.uniforms || {}),
          });
        }
      }
      const result = factory.bind(p, existing, sourceKey);
      if (options.descriptors && !existing && captureCurrentMaterial && (!options.bake || options.families)) {
        if (p.flightEffect) state.materialFamily.set(captureCurrentMaterial, { kind: 'effect', family: p.flightEffect.name });
        else if (p.flightSurface) state.materialFamily.set(captureCurrentMaterial, { kind: 'surface', family: p.flightSurface });
      }
      return result;
    },
    sourceParameters(p) {
      const recipe = factory.sourceParameters(p);
      if (options.descriptors && !p.flightDeclared) {
        const descriptor = {};
        for (const [key, value] of Object.entries(recipe)) {
          if (key === 'defines' || key === 'flatShading'
              || (value !== false && value != null && typeof value !== 'object'
                && !/^(custom|shaderName|vertexShader|fragmentShader|rendererExtension)/.test(key))) {
            descriptor[key] = value;
          }
        }
        if (p.flightEffect) descriptor.effect = p.flightEffect.name;
        else if (p.flightSurface) descriptor.surface = p.flightSurface;
        else {
          descriptor.vertexShader = expandPluginChunks(THREE, recipe.vertexShader);
          descriptor.fragmentShader = expandPluginChunks(THREE, recipe.fragmentShader);
        }
        state.pendingRecipe = descriptor;
      }
      return recipe;
    },
  };
  renderer.spacefaceProgramFactory = wrapped;
  return { renderer, gl, state };
}

export function lightingScene(THREE, profile = {}) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x000000, 0.0001);
  const env = new THREE.Texture();
  env.mapping = THREE.CubeUVReflectionMapping;
  env.image = { height: Math.min(2048, profile.maxTextureSize || 2048) };
  scene.environment = env;
  const dirCount = profile.numDirLights ?? 2;
  const pointCount = profile.numPointLights ?? 2;
  const spotCount = profile.numSpotLights ?? 2;
  const spotShadowCount = profile.shadowMapEnabled === false ? 0 : Math.min(spotCount, profile.numSpotLightShadows ?? 1);
  const hemiCount = profile.numHemiLights ?? 1;
  for (let i = 0; i < dirCount; i++) scene.add(new THREE.DirectionalLight(0xffffff, 1));
  for (let i = 0; i < pointCount; i++) scene.add(new THREE.PointLight(0xffffff, 1));
  for (let i = 0; i < spotCount; i++) {
    const spot = new THREE.SpotLight(0xffffff, 1);
    spot.castShadow = i < spotShadowCount;
    scene.add(spot);
  }
  for (let i = 0; i < hemiCount; i++) scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1));
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(0, 10, 20);
  camera.lookAt(0, 0, -5);
  camera.updateMatrixWorld();
  return { scene, camera, env };
}

function geometryForScenario(THREE, scenario, extra = {}) {
  if (scenario.geometry) return scenario.geometry;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  if (extra.normal !== false) g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  if (extra.uv !== false) g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  if (extra.tangent) g.setAttribute('tangent', new THREE.Float32BufferAttribute([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1], 4));
  if (extra.color) {
    const n = 3 * (extra.colorSize || 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill(1), extra.colorSize || 3));
  }
  return g;
}

function objectForScenario(THREE, scenario, layout, shapes) {
  const material = scenario.material;
  if (material.isSpriteMaterial || scenario.kind === 'sprite') return new THREE.Sprite(material);
  if (material.isPointsMaterial || scenario.kind === 'points') {
    const g = scenario.geometry || (shapes.points ??= geometryForScenario(THREE, {}, { normal: false }));
    return new THREE.Points(g, material);
  }
  if (scenario.kind === 'line') {
    const g = scenario.geometry || (shapes.line ??= geometryForScenario(THREE, {}, { normal: false, uv: false }));
    return new THREE.Line(g, material);
  }
  if (layout === 'batched') {
    const batchGeo = shapes.batch ??= geometryForScenario(THREE, {}, {
      tangent: true, color: true, colorSize: 4,
    }).setIndex([0, 1, 2]);
    const mesh = new THREE.BatchedMesh(1, 4, 6, material);
    // The crowd's batches carry their finish in a palette, never a batch colour.
    const coloured = scenario.layout !== 'instance';
    try {
      const gid = mesh.addGeometry(batchGeo);
      const iid = mesh.addInstance(gid);
      mesh.setMatrixAt(iid, new THREE.Matrix4());
      if (coloured) mesh.setColorAt(iid, new THREE.Color(1, 1, 1));
    } catch { /* keep a bare batch object; the program key is still exercised */ }
    if (mesh.geometry === null || mesh.geometry === undefined) mesh.geometry = batchGeo;
    if (coloured && mesh._colorsTexture === null) {
      mesh._colorsTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    }
    return mesh;
  }
  const geo = scenario.geometry || (scenario.geometryFlags
    ? geometryForScenario(THREE, scenario, scenario.geometryFlags)
    : shapes.mesh ??= geometryForScenario(THREE, {}));
  if (layout === 'instanced') {
    const mesh = new THREE.InstancedMesh(geo, material, 1);
    if (scenario.instancingColor) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    return mesh;
  }
  return new THREE.Mesh(geo, material);
}

function wrapOnBeforeCompile(scenario) {
  const material = scenario.material;
  if (!material || material.__sfBakeHookWrapped) return;
  const original = material.onBeforeCompile;
  material.onBeforeCompile = function wrappedOnBeforeCompile(shader, renderer) {
    captureCurrentMaterial = this;
    const result = typeof original === 'function' ? original.call(this, shader, renderer) : undefined;
    captureCurrentMaterial = this;
    return result;
  };
  material.__sfBakeHookWrapped = true;
}

function layoutsForScenario(scenario) {
  if (scenario.layout === 'instance') return ['instanced', 'batched'];
  if (scenario.layout === 'instanced' || scenario.layoutHint === 'instanced') return ['instanced'];
  if (scenario.layout === 'batched' || scenario.layoutHint === 'batched') return ['batched'];
  return ['native'];
}

export function runCapturePass(THREE, profile, factory, scenarios, options = {}) {
  const { renderer, state } = createCaptureRenderer(THREE, profile, factory, {
    recipes: options.recipes === true, descriptors: options.descriptors !== false,
    bake: options.bake, families: options.families,
  });
  const { scene, camera } = options.noLights
    ? { scene: new THREE.Scene(), camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) }
    : lightingScene(THREE, profile);
  const shapes = {};
  const target = options.offscreen ? new THREE.WebGLRenderTarget(4, 4) : null;
  const restoredVisibility = [];
  const addScenario = (scenario, layout) => {
    if (scenario.material && scenario.material.visible === false) {
      restoredVisibility.push(scenario.material);
      scenario.material.visible = true;
    }
    const obj = scenario.object || objectForScenario(THREE, scenario, layout, shapes);
    obj.position.set(0, 0, -5);
    obj.frustumCulled = false;
    if (obj.name === '') obj.name = scenario.label || scenario.source || '';
    scene.add(obj);
  };
  if (options.descriptors !== false) for (const scenario of scenarios) wrapOnBeforeCompile(scenario);
  for (const scenario of scenarios) {
    const layouts = options.layoutsFor ? options.layoutsFor(scenario) : layoutsForScenario(scenario);
    for (const layout of layouts) addScenario(scenario, layout);
  }
  if (target) renderer.setRenderTarget(target);
  state.pass = options.pass || (options.offscreen ? 'offscreen' : 'screen');
  try {
    const materials = renderer.compile(scene, camera);
    // Shared materials survive into the next pass. Detach only this context's
    // callbacks, without disposing them or firing application listeners.
    if (options.bake) for (const listener of renderer.properties.spacefaceDisposeListeners.materials) {
      for (const material of materials) material.removeEventListener('dispose', listener);
    }
  } catch (error) {
    state.compileError = error;
  } finally {
    for (const material of restoredVisibility) material.visible = false;
  }
  if (target) renderer.setRenderTarget(null);
  captureCurrentMaterial = null;
  if (options.bake) {
    target?.dispose();
    renderer.dispose();
    if (state.compileError) throw state.compileError;
    return { state, sources: state.sources.values() };
  }
  return { renderer, state, sources: [...state.sources.values()] };
}

// Exercise Three's real WebGLShadowMap.getDepthMaterial path on representative casters so
// the shadow depth recipes match live play (mapped, unmapped, double-sided, alpha-cutout, batched).
// Casters without a cutout share one texture-free depth material whose side changes without
// always changing its program, so whichever caster draws first in a context picks the variant.
// Draw each caster as the first in its own context to cover every first-use program.
function shadowCasters(THREE) {
  const tex = new THREE.Texture();
  const baseGeo = geometryForScenario(THREE, {}, { normal: true, uv: true, tangent: true });
  const batchGeo = geometryForScenario(THREE, {}, { normal: true, uv: true, tangent: true, color: true, colorSize: 4 });
  batchGeo.setIndex([0, 1, 2]);
  const casters = [
    new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.FrontSide })),
    new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.FrontSide, map: tex })),
    new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })),
    new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.FrontSide, map: tex, alphaTest: 0.5 })),
    new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: tex, alphaTest: 0.5 })),
  ];
  // Rigid batches carry a colour texture only for vertex-coloured groups (rigidOpaqueBatch setColorAt).
  for (const mapped of [false, true]) for (const coloured of [false, true]) {
    const batch = new THREE.BatchedMesh(1, 4, 6, new THREE.MeshStandardMaterial({
      side: THREE.FrontSide, map: mapped ? tex : null,
    }));
    const gid = batch.addGeometry(batchGeo);
    const iid = batch.addInstance(gid);
    batch.setMatrixAt(iid, new THREE.Matrix4());
    if (coloured) batch.setColorAt(iid, new THREE.Color(1, 1, 1));
    casters.push(batch);
  }
  const instanced = new THREE.InstancedMesh(baseGeo, new THREE.MeshStandardMaterial({ side: THREE.FrontSide, map: tex }), 1);
  instanced.count = 1;
  instanced.setMatrixAt(0, new THREE.Matrix4());
  casters.push(instanced);
  return casters;
}

function runShadowDepthPass(THREE, profile, factory) {
  const sources = new Map();
  let compileError = null;
  for (const caster of shadowCasters(THREE)) {
    const { renderer, state } = createCaptureRenderer(THREE, profile, factory, {
      bake: true, recipes: false, descriptors: true,
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    const { scene, camera } = lightingScene(THREE, profile);
    const shadowLight = scene.children.find(child => child.isSpotLight && child.castShadow)
      || (() => { const s = new THREE.SpotLight(0xffffff, 1); s.castShadow = true; scene.add(s); return s; })();
    shadowLight.position.set(0, 20, 10);
    shadowLight.shadow.needsUpdate = true;
    caster.position.set(0, 0, -5);
    caster.castShadow = true;
    caster.frustumCulled = false;
    scene.add(caster);
    state.pass = 'shadow';
    try {
      renderer.render(scene, camera);
    } catch (error) {
      compileError ??= error;
    }
    renderer.dispose();
    for (const source of state.sources.values()) {
      if (source.recipe?.shaderID === 'depth' && !sources.has(source.key)) sources.set(source.key, source);
    }
  }
  return { state: { compileError }, sources: [...sources.values()] };
}

// The environment owner (renderer._bakeEnv) links its PMREM chain during every load: the foundry
// HDRI equirect through a fixed-size scene capture (equirect to cube, background cube, blur and
// GGX filters), or the emissive reflection cards. Run both bakes through Three's real generator.
async function runEnvironmentPass(THREE, profile, factory) {
  const {
    createSpaceReflectionEnvironment, SPACE_REFLECTION_PMREM_CUBE_SIZE, SPACE_REFLECTION_PMREM_SIGMA_RADIANS,
  } = await import('../../src/render/spaceReflectionEnvironment.js');
  const { renderer, state } = createCaptureRenderer(THREE, profile, factory, {
    bake: true, recipes: false, descriptors: true,
  });
  state.pass = 'environment';
  const pmrem = new THREE.PMREMGenerator(renderer);
  const equirect = new THREE.DataTexture(new Uint16Array(16 * 8 * 4), 16, 8, THREE.RGBAFormat, THREE.HalfFloatType);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.magFilter = THREE.LinearFilter;
  equirect.minFilter = THREE.LinearFilter;
  equirect.generateMipmaps = false;
  equirect.flipY = false;
  equirect.needsUpdate = true;
  const bakeScene = new THREE.Scene();
  bakeScene.background = equirect;
  const reflection = createSpaceReflectionEnvironment(THREE);
  const targets = [];
  try {
    targets.push(pmrem.fromScene(bakeScene, 0, 0.1, 1000, { size: SPACE_REFLECTION_PMREM_CUBE_SIZE, depthBuffer: false }));
    targets.push(pmrem.fromScene(reflection.scene, SPACE_REFLECTION_PMREM_SIGMA_RADIANS, 0.1, 1000,
      { size: SPACE_REFLECTION_PMREM_CUBE_SIZE }));
  } catch (error) {
    state.compileError = error;
  } finally {
    for (const target of targets) target.dispose();
    reflection.dispose?.();
    pmrem.dispose();
    equirect.dispose();
    renderer.dispose();
  }
  return { state, sources: state.sources.values() };
}

// The table needs only each GLB's leading JSON chunk. Reuse one buffer
// across the sorted package scan and drop it before composing the cast.
function glbJsonReader() {
  const head = Buffer.allocUnsafe(20);
  let bytes = Buffer.allocUnsafe(16384);
  return path => {
    let fd;
    try {
      fd = openSync(path, 'r');
      if (readSync(fd, head, 0, 20, 0) !== 20 || head.toString('ascii', 0, 4) !== 'glTF') return null;
      const len = head.readUInt32LE(12);
      if (len > bytes.length) bytes = Buffer.allocUnsafe(len);
      if (readSync(fd, bytes, 0, len, 20) !== len) return null;
      return JSON.parse(bytes.toString('utf8', 0, len).trim());
    } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
  };
}

function tokenForAsset(assetId, key, rockFamily) {
  if (rockFamily) return 'rock:' + rockFamily;
  const text = `${assetId || ''} ${key || ''}`;
  if (/wasp/i.test(text)) return 'wasp';
  if (/massline.*liner/i.test(text)) return 'liner';
  if (/place_asteroid_rock_a/i.test(text)) return 'rock_a';
  if (/(?:station|helios|kestrel|maw|kraken)/i.test(text)) return 'named';
  return 'generic';
}

function gltfMaterialRecipeKey(record, flags, token) {
  const extras = record.extras || {};
  const ext = record.extensions || {};
  const pbr = record.pbrMetallicRoughness || {};
  const extFlags = Object.keys(ext).sort().map(name => {
    const value = ext[name] || {};
    if (name === 'KHR_materials_clearcoat') return name + (Number(value.clearcoatFactor) > 0 ? '1' : '0');
    if (name === 'KHR_materials_transmission') return name + (Number(value.transmissionFactor) > 0 ? '1' : '0');
    return name;
  }).join('+');
  const mapFlags = [
    pbr.baseColorTexture != null, pbr.metallicRoughnessTexture != null,
    record.normalTexture != null, record.occlusionTexture != null, record.emissiveTexture != null,
  ].map(v => v ? '1' : '0').join('');
  return [
    record.name || '', extras.spacefaceMaterialRole || '', extras.spacefaceFinish || '',
    extras.spacefaceRemasterGeometry === true ? '1' : '0',
    extraFlagValue(extras, 'spacefaceUseScalarPbr'), extFlags,
    Array.isArray(record.emissiveFactor) && record.emissiveFactor.some(v => v > 0) ? '1' : '0',
    record.doubleSided ? '1' : '0', mapFlags,
    flags.color ? '1' : '0', flags.colorSize || 3, flags.tangent ? '1' : '0', flags.uv ? '1' : '0', token,
  ].join('|');
}

function extraFlagValue(extras, key) {
  return extras[key] == null ? '' : String(extras[key]);
}

function createGltfMaterial(THREE, record, flags) {
  const extras = record.extras || {};
  const ext = record.extensions || {};
  const pbr = record.pbrMetallicRoughness || {};
  const physicalExts = ['KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_ior',
    'KHR_materials_specular', 'KHR_materials_iridescence', 'KHR_materials_sheen', 'KHR_materials_volume',
    'KHR_materials_dispersion', 'KHR_materials_anisotropy'];
  const physical = physicalExts.some(name => ext[name] && (
    name !== 'KHR_materials_clearcoat' || Number(ext[name].clearcoatFactor) > 0) && (
    name !== 'KHR_materials_transmission' || Number(ext[name].transmissionFactor) > 0));
  const base = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
  const params = {
    name: record.name || '',
    color: new THREE.Color(base[0], base[1], base[2]),
    opacity: base[3],
    roughness: pbr.roughnessFactor ?? 1,
    metalness: pbr.metallicFactor ?? 1,
    transparent: record.alphaMode === 'BLEND',
    alphaTest: record.alphaMode === 'MASK' ? (record.alphaCutoff ?? 0.5) : 0,
    side: record.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: false,
    fog: true,
  };
  const material = physical ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params);
  if (Array.isArray(record.emissiveFactor)) {
    material.emissive = new THREE.Color(record.emissiveFactor[0], record.emissiveFactor[1], record.emissiveFactor[2]);
    const strength = ext.KHR_materials_emissive_strength?.emissiveStrength;
    if (Number.isFinite(strength)) material.emissiveIntensity = strength;
  }
  if (ext.KHR_materials_clearcoat) {
    material.clearcoat = Number(ext.KHR_materials_clearcoat.clearcoatFactor) || 0;
    material.clearcoatRoughness = Number(ext.KHR_materials_clearcoat.clearcoatRoughnessFactor) || 0;
  }
  if (ext.KHR_materials_transmission) material.transmission = Number(ext.KHR_materials_transmission.transmissionFactor) || 0;
  if (ext.KHR_materials_ior) material.ior = Number(ext.KHR_materials_ior.ior) || 1.5;
  if (ext.KHR_materials_specular) {
    if (Number.isFinite(ext.KHR_materials_specular.specularIntensityFactor)) {
      material.specularIntensity = ext.KHR_materials_specular.specularIntensityFactor;
    }
    if (Array.isArray(ext.KHR_materials_specular.specularColorFactor)) {
      material.specularColor = new THREE.Color(...ext.KHR_materials_specular.specularColorFactor.slice(0, 3));
    }
  }
  material.userData = { ...extras };
  const dummy = () => new THREE.Texture();
  if (pbr.baseColorTexture != null) material.map = dummy();
  if (pbr.metallicRoughnessTexture != null) {
    const t = dummy();
    material.roughnessMap = t;
    material.metalnessMap = t;
  }
  if (record.normalTexture != null) {
    material.normalMap = dummy();
    material.normalMapType = THREE.TangentSpaceNormalMap;
    if (Number.isFinite(record.normalTexture.scale)) {
      material.normalScale = new THREE.Vector2(record.normalTexture.scale, record.normalTexture.scale);
    }
  }
  if (record.occlusionTexture != null) material.aoMap = material.roughnessMap || dummy();
  if (record.emissiveTexture != null) material.emissiveMap = dummy();
  return material;
}

// The hulls a Swarm round can field and the Foundry's rocks, from the producers that draw them: the
// release render packages through the composer, and the rock pool. A launch links a body's program
// from what it is really wearing, so no stand-in material will do. Node-side: embedded textures are
// blanks, since only their presence picks a program. Needs a canvas `document`.
export async function buildSwarmCast(repoRoot = REPO_ROOT, { enemyIds = null, starterIds = null } = {}) {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const { lookupAsset } = await import('../../src/render/assetIndex.js');
  const { prepareRenderPackageBlueprint, assembleRenderPackageRecord } = await import('../../src/render/assetLoader.js');
  const { createRenderPackageLoader } = await import('../../src/render/renderPackageLoader.js');
  const { registerEmbeddedKtx2Textures } = await import('../../src/render/embeddedKtx2Textures.js');
  const { buildComposedShip, authoredPreloadPlanForEntity } = await import('../../src/render/partsLibrary.js');
  const { swarmRunEnemyIds } = await import('../../src/render/contentManifest.js');
  const { makeEnemySpawnSpec } = await import('../../src/systems/enemySpawnSpec.js');
  const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../../src/systems/ships.js');
  const { NEW_GAME_STARTERS } = await import('../../src/data/newGameDefaults.js');
  const { createVisualFactory, deadenPackagedHulkSteps } = await import('../../src/render/visualFactory.js');
  const { createAsteroidInstancePool, registerAsteroidBaseLeaf, disposeAsteroidInstancePool } = await import(
    '../../src/render/instanceLayer/instanceLayer.js');

  const loaders = [];
  const records = new Map();
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const blank = (_source, done) => done(new THREE.CompressedTexture([], 4, 4));
  parser.setKTX2Loader({ parse: blank, load: blank });
  parser.register(registerEmbeddedKtx2Textures);
  // A package loader lives until all the captures finish. Keep the file
  // buffer local to the decode so the loader never pins the GLB as well.
  async function decode(url) {
    const bytes = await readFile(url);
    const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return parser.parseAsync(buffer, '');
  }
  const loadPackage = async file => {
    const row = lookupAsset(file);
    if (!row?.metadataUrl) throw new Error(`Swarm cast: no render package for ${file}`);
    const url = pathToFileURL(resolve(repoRoot, row.metadataUrl));
    const metadata = JSON.parse(await readFile(url, 'utf8'));
    const glb = new URL(metadata.render.uri, url);
    const loader = createRenderPackageLoader({
      loadGlb: () => decode(glb),
      prepareDecoded: (decoded, meta, _, plan) => prepareRenderPackageBlueprint(row, decoded, meta, { plan }),
    });
    loaders.push(loader);
    const pack = await loader.load(metadata, { baseUrl: new URL('.', url).href });
    return assembleRenderPackageRecord(pack, row.sourceUrl, row.assetId, row);
  };
  const record = file => {
    if (!records.has(file)) records.set(file, loadPackage(file));
    return records.get(file);
  };

  let entityId = 0;
  const alive = spec => ({ ...spec, id: ++entityId, alive: true, occupantGeneration: 1 });
  const cast = [];
  // GATE-ROOM-CENSUS: an explicit roster narrows the cast (round 6 + first starter);
  // the default bake keeps the whole run cast and every starter.
  const enemyRoster = enemyIds ? [...enemyIds] : swarmRunEnemyIds();
  for (const id of enemyRoster) {
    cast.push({ label: id, group: 'hull', entity: alive(makeEnemySpawnSpec(id, 1, { x: 0, z: 0 })) });
  }
  const starterRoster = starterIds ? NEW_GAME_STARTERS.filter(starter => starterIds.includes(starter.id)) : NEW_GAME_STARTERS;
  for (const starter of starterRoster) {
    cast.push({ label: starter.id, group: 'pilot', entity: alive(makeShipEntitySpec(starter.shipId, {
      isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
    })) });
  }

  const scene = new THREE.Scene();
  const ships = [], wrecks = [];
  const previousSelf = globalThis.self;
  globalThis.self = previousSelf || globalThis;
  try {
    for (const { label, group, entity } of cast) {
      const library = new Map();
      const plan = authoredPreloadPlanForEntity(entity, { requiredWholeShip: true });
      for (const [slot, files] of Object.entries(plan)) library.set(slot, await Promise.all(files.map(record)));
      const root = new THREE.Group();
      root.userData.kind = 'ship';
      const built = buildComposedShip(entity, library, scene, root, { requiredWholeShip: true });
      if (!built?.root) throw new Error(`Swarm cast: ${label} built no hull`);
      root.add(built.root);
      ships.push({ label, group: group || 'hull', root });
      // The same hull broken: it shares the ship's shapes and burns its own paint.
      const wreck = new THREE.Group();
      wreck.userData.kind = 'wreck';
      built.root.traverse(node => { if (node.isMesh) wreck.add(new THREE.Mesh(node.geometry, node.material)); });
      for (const _ of deadenPackagedHulkSteps(wreck)) { /* paced producer */ }
      wrecks.push({ label: label + ' wreck', group: 'wreck', root: wreck });
    }
  } finally {
    if (previousSelf === undefined) delete globalThis.self;
    records.clear();
  }

  // Every rock a round can put on the floor: each common-rock bucket, the metal and crystal stones,
  // fresh-broken chunks and the light lattice's four cells.
  const rockData = [
    ...Array.from({ length: 10 }, () => ({ typeId: 'ast_common_rock', material: 'rock' })),
    { typeId: 'ast_common_rock' },
    { typeId: 'ast_metallic', material: 'metal' },
    { typeId: 'ast_crystalline', material: 'crystal' },
    { typeId: 'ast_common_rock', isChunk: true },
    { typeId: 'ast_metallic', material: 'metal', isChunk: true },
    ...['stone', 'metal', 'diamond', 'spent'].map(opticMaterial => (
      { typeId: 'ast_common_rock', opticMaterial, opticStructureId: 'bake' })),
  ];
  const factory = createVisualFactory();
  const pool = createAsteroidInstancePool(new THREE.Scene());
  for (const data of rockData) {
    const entity = alive({ type: 'asteroid', radius: 12, data });
    registerAsteroidBaseLeaf(pool, entity, factory.build(entity));
  }

  return {
    ships,
    wrecks,
    rockPool: pool,
    /** The pool's carriers, as the pool draws them. */
    rockDraws: () => [...pool.variants, ...pool.keyed.values()].map(bucket => bucket.mesh).filter(Boolean),
    dispose() {
      disposeAsteroidInstancePool(pool);
      for (const loader of loaders) loader.dispose();
    },
  };
}

// The Foundry hall's body light as foundrySet.js tintBody hands it out, without building a hall.
function createBakeHallTint(makeFoundryBodyLightMaterial, lighting) {
  return {
    tintExemplars(roots) {
      // Cloned afresh each call: a source changes between calls when the sky is hung on it.
      const lit = new Map();
      const touched = [];
      for (const root of roots) {
        root.traverse(mesh => {
          const source = mesh.material;
          if (!mesh.isMesh || !source || source.transparent || source.wireframe
              || (!source.isMeshStandardMaterial && !source.isMeshPhongMaterial && !source.isMeshLambertMaterial)) return;
          if (!lit.has(source)) lit.set(source, makeFoundryBodyLightMaterial(source, lighting));
          mesh.material = lit.get(source);
          touched.push([mesh, source]);
        });
      }
      return () => { for (const [mesh, source] of touched) mesh.material = source; };
    },
  };
}

// The carriers a Swarm crowd and rock field are really drawn with, under the Foundry's light. They go
// to the capture pass as they are: rebuilding them would change their attributes and so their program.
export async function collectCrowdScenarios(repoRoot, { foundryLighting, disposables, cast: givenCast = null }) {
  const THREE = await import('three');
  const { makeFoundryBodyLightMaterial } = await import('../../src/render/arenaSets/foundryStoredLightMaterial.js');
  const { crowdProgramLayouts } = await import('../../src/render/instanceLayer/bodyArchetypes.js');
  const { bindEnvironmentToStandardMaterials } = await import('../../src/render/residencyManager.js');
  const cast = givenCast || await buildSwarmCast(repoRoot);
  const hall = createBakeHallTint(makeFoundryBodyLightMaterial, foundryLighting);
  // The default bake draws every ship in one crowd call, and every wreck in another. GATE-ROOM-CENSUS passes a
  // prebuilt cast with ship groups (hull/pilot) and gets one layout call per group,
  // so its scenarios carry the group; the bake's own labels and dedupe are unchanged.
  const groups = new Map();
  const bodies = givenCast ? cast.ships : [...cast.ships, ...cast.wrecks];
  for (const ship of bodies) {
    const group = givenCast ? (ship.group || 'hull') : ship.group === 'wreck' ? 'wreck' : 'hull';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(ship);
  }
  // A hull can reach the crowd before or after the renderer hangs the sky's reflection on it, and the
  // two select different shared families.
  const bareByGroup = new Map();
  for (const [group, ships] of groups) bareByGroup.set(group, crowdProgramLayouts(ships.map(ship => ship.root), { foundry: hall }));
  const sky = new THREE.Texture();
  sky.mapping = THREE.CubeUVReflectionMapping;
  sky.image = { height: 2048 };
  for (const ship of bodies) bindEnvironmentToStandardMaterials(ship.root, sky);
  const reflectiveByGroup = new Map();
  for (const [group, ships] of groups) reflectiveByGroup.set(group, crowdProgramLayouts(ships.map(ship => ship.root), { foundry: hall }));
  // Moving guns and individually damaged plates deliberately stay out of a
  // crowd carrier. Use the actual pilot assemblies for these direct draws,
  // both at the fitting bench and under the Foundry's stored light.
  const pilotDraws = [];
  if (!givenCast) {
    const hooks = new Set();
    for (const ship of cast.ships) {
      if (ship.group !== 'pilot') continue;
      ship.root.traverse(draw => {
        const material = draw.material;
        if (!draw.isMesh || !draw.userData.keepSeparate
            || !(material?.isMeshStandardMaterial || material?.isMeshBasicMaterial)) return;
        const key = materialHookKey(material);
        if (hooks.has(key)) return;
        hooks.add(key);
        const direct = { material, geometry: draw.geometry, label: `pilot:${ship.label}:${material.name}`,
          sourceKind: 'fitted', kind: 'mesh', pass: 'world' };
        pilotDraws.push(direct);
        if (material.isMeshStandardMaterial && !material.transparent && !material.wireframe && foundryLighting) {
          const lit = makeFoundryBodyLightMaterial(material, foundryLighting);
          pilotDraws.push({ ...direct, material: lit, label: 'foundry-lit:' + direct.label });
          disposables.push(() => lit.dispose());
        }
      });
    }
  }
  // The private cast has yielded both carrier sets. Only a caller-supplied
  // cast (room census) needs to keep the entire assembled ship graph.
  if (!givenCast) cast.ships.length = cast.wrecks.length = 0;
  const rocks = cast.rockDraws();
  const releaseRockLight = hall.tintExemplars(rocks);
  disposables.push(
    ...[...bareByGroup.values()].map(layouts => layouts.dispose),
    ...[...reflectiveByGroup.values()].map(layouts => layouts.dispose),
    releaseRockLight, () => cast.dispose(), () => sky.dispose());
  const scenario = (draw, label, group) => ({
    object: draw, material: draw.material, geometry: draw.geometry, label, group,
    layout: draw.isInstancedMesh ? 'instanced' : draw.isBatchedMesh ? 'batched' : 'native',
    sourceKind: 'fitted', kind: 'mesh', pass: 'world',
  });
  const hullScenarios = [];
  for (const [group, ships] of groups) {
    const draws = [...bareByGroup.get(group).draws, ...reflectiveByGroup.get(group).draws];
    hullScenarios.push(...draws.map((draw, i) => scenario(draw, `crowd:${group}:${i}`, group)));
  }
  return [
    ...hullScenarios,
    ...pilotDraws,
    ...rocks.map(draw => scenario(draw, `crowd:rock:${draw.name}`, 'rock')),
  ];
}

export function materialHookKey(material) {
  if (!material) return '';
  let custom = '';
  try { custom = typeof material.customProgramCacheKey === 'function' ? String(material.customProgramCacheKey() || '') : ''; }
  catch { custom = ''; }
  const d = material.userData || {};
  return [
    material.type || '',
    custom,
    Number(material.transmission) > 0 ? 'T' : '',
    material.transparent ? 'A' : '',
    d.spacefaceMaterialRole || '',
    d.spacefacePackedOrmSingleSample ? 'O' : '',
    d.spacefacePbrAttribute || '',
    d.spacefaceLampChannel || '',
    d.spacefaceTriplanarRock ? 'R' : '',
  ].join('|');
}

async function collectAuthoredScenarios(THREE, repoRoot, { places = null, foundryLighting, log = null } = {}) {
  const scenarios = [];
  const assetIndex = JSON.parse(await readFile(resolve(repoRoot, 'src/render/assetIndex.json'), 'utf8'));
  const placePackages = new Set();
  if (Array.isArray(places)) {
    for (const place of places) {
      for (const key of Object.keys(place?.packages || {})) placePackages.add(key);
    }
  } else {
    const catalog = JSON.parse(await readFile(resolve(repoRoot, PLACE_CATALOG), 'utf8'));
    for (const key of Object.keys(catalog.packages)) placePackages.add(key);
  }
  const fittedSlots = new Set(['hull', 'weapon', 'pod', 'greeble', 'fin', 'engine', 'cockpit', 'gear']);
  const entries = Object.entries(assetIndex.assets || {})
    .filter(([key, row]) => row?.releaseGlb && (placePackages.has(key) || fittedSlots.has(row.slot)))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const {
    configureAuthoredMaterialProfiles, applyAuthoredMaterialProfile, installWreckBurntPlate,
  } = await import('../../src/render/authoredMaterialProfiles.js');
  const { installAuthoredPackedOrmOnPrimitives } = await import('../../src/render/packedOrmShader.js');
  const { enforceCanonicalMaterialContract } = await import('../../src/render/canonicalMaterials.js');
  const { canonicalizeObjectSurfaceProgramKeys } = await import('../../src/render/illustratedSurface.js');
  const { calibrateWaspTrimEmission } = await import('../../src/render/waspTrimEmission.js');
  const { installSaucerLens } = await import('../../src/render/ships/saucerDrive.js');
  const { rockTriplanarFamilyForAsset } = await import('../../src/render/rockTriplanar.js');
  const { makeFoundryBodyLightMaterial } = await import('../../src/render/arenaSets/foundryStoredLightMaterial.js');
  const {
    FINISH_RECIPES, createLocalFinish, createSurfaceMaterial, prepareGlassCopy, resolveSharedFinish, supportsSurface,
  } = await import('../../src/render/materials/registry.js');
  const { installLampBus } = await import('../../src/render/lampBus.js');
  const { preloadRockSurfaceLibrary } = await import('../../src/render/rockSurfaceLibrary.js');
  const { createVisualFactory } = await import('../../src/render/visualFactory.js');
  const { opticCellBodyMaterial, opticCellGeometry, opticCellPoolResources } = await import('../../src/render/opticCellPresentation.js');
  const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../../src/systems/ships.js');
  const { NEW_GAME } = await import('../../src/data/newGameDefaults.js');
  const { makeEnemySpawnSpec } = await import('../../src/systems/enemySpawnSpec.js');

  const seen = new Set();
  const readGlbJson = glbJsonReader();
  for (const [key, row] of entries) {
    const gltf = readGlbJson(resolve(repoRoot, row.releaseGlb));
    if (!gltf) continue;
    const assetMeta = gltf.asset?.extras?.spacefaceAsset || {};
    if (assetMeta.lod && /^lod[1-9]/i.test(String(assetMeta.lod)) && /-lod\d+$/i.test(key)) continue;
    const assetId = assetMeta.assetId || row.assetId || row.runtimeAssetId || key;
    const slot = assetMeta.slot || row.slot || null;
    const boundsArray = Array.isArray(row.bounds) && row.bounds.length === 6 ? row.bounds : null;
    const bounds = boundsArray ? {
      center: [(boundsArray[0] + boundsArray[3]) / 2, (boundsArray[1] + boundsArray[4]) / 2, (boundsArray[2] + boundsArray[5]) / 2],
      size: [boundsArray[3] - boundsArray[0], boundsArray[4] - boundsArray[1], boundsArray[5] - boundsArray[2]],
    } : { center: [0, 0, 0], size: [1, 1, 1] };
    const rockFamily = rockTriplanarFamilyForAsset(assetId);
    const token = tokenForAsset(assetId, key, rockFamily);
    const materials = gltf.materials || [];
    if (!materials.length) continue;
    const flagsByMaterial = new Map();
    for (const mesh of gltf.meshes || []) {
      for (const primitive of mesh.primitives || []) {
        const index = primitive.material;
        if (index == null || index < 0) continue;
        const flags = flagsByMaterial.get(index) || { color: false, colorSize: 3, tangent: false, uv: false };
        const attrs = primitive.attributes || {};
        if (attrs.COLOR_0 != null) {
          flags.color = true;
          const accessor = (gltf.accessors || [])[attrs.COLOR_0];
          flags.colorSize = accessor?.type === 'VEC4' ? 4 : 3;
        }
        if (attrs.TANGENT != null) flags.tangent = true;
        if (attrs.TEXCOORD_0 != null) flags.uv = true;
        flagsByMaterial.set(index, flags);
      }
    }
    for (const [index, record] of materials.entries()) {
      if (!record) continue;
      const flags = flagsByMaterial.get(index) || { color: false, colorSize: 3, tangent: false, uv: false };
      // The package carries physical transmission on cockpit glass. The
      // composer draws its reflective alpha copy. Keep the two inputs
      // distinct if a non-cockpit part uses the same raw glTF material.
      const canopy = slot === 'cockpit' && record.extensions?.KHR_materials_transmission?.transmissionFactor > 0;
      const signature = gltfMaterialRecipeKey(record, flags, canopy ? token + ':canopy' : token);
      // The fitted disc keeps the underlying PBR maps but receives its own coating
      // after assembly. Keep both the ordinary paint and the coated variant admitted.
      const disc = key === 'saucer-production-v1' && record.name === 'Material_Hull';
      const source = disc ? 'saucer-lens:' + signature : signature;
      if (seen.has(source)) continue;
      seen.add(source);
      const material = createGltfMaterial(THREE, record, flags);
      const geometry = geometryForScenario(THREE, {}, {
        ...flags, uv: flags.uv || Object.keys(record.pbrMetallicRoughness?.baseColorTexture || {}).length > 0,
      });
      const mesh = new THREE.Mesh(geometry, material);
      const root = new THREE.Group();
      root.add(mesh);
      try {
        configureAuthoredMaterialProfiles(root, { assetId, bounds, slot });
      } catch { /* keep the authored recipe even if a profile hook fails */ }
      try { calibrateWaspTrimEmission(material, assetId); } catch { /* optional */ }
      try { installAuthoredPackedOrmOnPrimitives([mesh]); } catch { /* optional */ }
      try { enforceCanonicalMaterialContract(root); } catch { /* optional */ }
      try { canonicalizeObjectSurfaceProgramKeys(root); } catch { /* optional */ }
      if (disc) installSaucerLens(material);
      scenarios.push({
        material: canopy ? prepareGlassCopy(material, { canopy: true }) : material,
        geometry, label: `authored:${key}:${record.name || index}`,
        sourceKind: placePackages.has(key) ? 'place' : 'fitted', kind: 'mesh', pass: 'world',
      });
    }
  }

  // Live fitted entity variants (Wasp refit, bosses, salvage, common rock, optic cells, triplanar rocks, lamp bus).
  await preloadRockSurfaceLibrary({ initTexture() {} }, { loadTexture: async () => new THREE.Texture() });
  const addRoot = (root, label) => {
    if (!root) return;
    const seenMat = new Set();
    root.traverse?.(node => {
      if (!(node.isMesh || node.isPoints || node.isLine || node.isLineSegments || node.isSprite)) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material || seenMat.has(material)) continue;
        seenMat.add(material);
        scenarios.push({
          material, geometry: node.geometry || null, label: `${label}:${node.name || material.name || material.type}`,
          sourceKind: 'fitted', kind: node.isPoints ? 'points' : node.isSprite ? 'sprite' : 'mesh',
          layout: node.isInstancedMesh ? 'instanced' : undefined,
          instancingColor: node.isInstancedMesh && node.instanceColor != null,
          pass: 'world',
        });
      }
    });
  };
  try {
    const vf = createVisualFactory();
    addRoot(vf.build(makeShipEntitySpec('ship_wasp', {
      isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      fittings: fittingsFromDefaultModules('ship_wasp', NEW_GAME.fittedModules),
    })), 'fitted:wasp-refit');
    addRoot(vf.build(makeEnemySpawnSpec('dreadnought_boss', 5, { x: 0, z: 0 })), 'fitted:boss-dreadnought');
    addRoot(vf.build({ id: 'salvage-wreck', type: 'wreck', alive: true, radius: 12, team: 0, data: {} }), 'fitted:salvage-wreck');
    // Jump gate discs. The rest of a gate already shares hull programs, so only the discs are taken.
    vf.build({ id: 'gate', type: 'station', radius: 42, data: { isGate: true } }).traverse(node => {
      if (!/^Gate(Lens|Portal)/.test(node.material?.name)) return;
      scenarios.push({ material: node.material, geometry: node.geometry, label: `fitted:gate:${node.material.name}`, sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    });
    const rock = vf.build({ id: 7, type: 'asteroid', radius: 12, data: { typeId: 'ast_common_rock' } });
    addRoot(rock, 'fitted:common-rock');
    if (rock?.userData?.asteroidInstanceBody?.material) {
      scenarios.push({
        material: rock.userData.asteroidInstanceBody.material,
        geometry: rock.userData.asteroidInstanceBody.geometry || null,
        label: 'fitted:common-rock-instance', sourceKind: 'fitted', kind: 'mesh',
        layout: 'instanced', instancingColor: true, pass: 'world',
      });
    }
  } catch (error) { if (log) log('skip fitted visualFactory: ' + String(error?.message || error).slice(0, 140)); }

  // Registered procedural finishes (Iron Kraken / articulated boss surfaces & ordered glass).
  for (const name of Object.keys(FINISH_RECIPES)) {
    try {
      const material = FINISH_RECIPES[name].localOnly ? createLocalFinish(name) : resolveSharedFinish(name);
      if (material) scenarios.push({ material, geometry: null, label: `fitted:finish:${name}`, sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    } catch { /* ignore */ }
  }
  // Transmissive glass / canopy copy through the real canopy policy.
  try {
    const glass = prepareGlassCopy(new THREE.MeshPhysicalMaterial({
      name: 'SF_CanopyGlass', transmission: 0.65, roughness: 0.12, ior: 1.45, transparent: true, opacity: 0.45,
    }), { canopy: true });
    scenarios.push({ material: glass, geometry: null, label: 'fitted:canopy-glass', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
  } catch { /* ignore */ }

  // All four optic lattice cell materials (stone, metal, diamond prism with transmission, spent).
  for (const kind of ['stone', 'metal', 'diamond', 'spent']) {
    try {
      const material = opticCellBodyMaterial(kind, 2);
      const geometry = opticCellGeometry(kind);
      scenarios.push({
        material, geometry, label: `fitted:optic:${kind}`, sourceKind: 'fitted', kind: 'mesh',
        layout: 'instanced', instancingColor: true, pass: 'world',
      });
    } catch (error) { if (log) log('skip optic ' + kind + ': ' + String(error?.message || error).slice(0, 120)); }
  }

  // Triplanar rock surfacing (authored stones without UVs, including Helios rescue rock).
  for (const [familyAsset, name] of [
    ['SF_PLACE_HELIOS_ROCK_A', 'Material_Stone'],
    ['place_rock_ice_boulder', 'Material_Stone'],
    ['place_rock_cooked_boulder', 'Material_Stone'],
    ['place_asteroid_rock_a', 'Material_Stone'],
  ]) {
    try {
      const material = new THREE.MeshStandardMaterial({ name });
      material.userData = { spacefaceMaterialRole: 'geology', spacefaceFinish: 'forge-v1' };
      applyAuthoredMaterialProfile(material, 'geology', {
        assetId: familyAsset, bounds: { center: [0, 0, 0], size: [12, 8, 12] }, slot: 'place',
      });
      scenarios.push({
        material, geometry: null, label: `fitted:triplanar:${familyAsset}`, sourceKind: 'fitted',
        kind: 'mesh', layout: 'instanced', instancingColor: true, pass: 'world',
      });
    } catch { /* optional */ }
  }

  // Lamp-bus channel hooks on signal-role materials (authoredMaterialProfiles skips illustratedSurface for role === 'signal').
  try {
    const plainLamp = new THREE.MeshStandardMaterial({ name: 'SF_LampPlain' });
    installLampBus(plainLamp, 'beacon_hazard');
    scenarios.push({ material: plainLamp, geometry: null, label: 'fitted:lamp-plain', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
  } catch { /* optional */ }

  // Wreck burnt-plate hooks (sfWreckSeam) on plain, signal-lamp and illustrated hulls.
  try {
    const plainWreck = new THREE.MeshStandardMaterial({ name: 'SF_WreckPlain' });
    installWreckBurntPlate(plainWreck);
    scenarios.push({ material: plainWreck, geometry: null, label: 'fitted:wreck-plain', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    const lampWreck = new THREE.MeshStandardMaterial({ name: 'SF_WreckLamp' });
    installWreckBurntPlate(lampWreck);
    installLampBus(lampWreck, 'beacon_hazard');
    scenarios.push({ material: lampWreck, geometry: null, label: 'fitted:wreck-lamp', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    const illWreck = new THREE.MeshStandardMaterial({ name: 'SF_WreckIllustrated' });
    applyAuthoredMaterialProfile(illWreck, 'hull', { assetId: 'ship_wasp', bounds: { center: [0, 0, 0], size: [8, 4, 12] }, slot: 'hull' });
    installWreckBurntPlate(illWreck);
    scenarios.push({ material: illWreck, geometry: null, label: 'fitted:wreck-illustrated', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    // A burnt Forge hull has a single ORM sample but no synthetic breakup
    // grain. Bake that actual stack as well as the older weathered hulls.
    const packed = scenarios.find(s => s.material.userData?.spacefacePackedOrmSingleSample
      && s.material.userData?.spacefaceIllustratedSurface && !s.material.customProgramCacheKey().includes('break')
      && s.material.userData?.spacefaceMaterialRole === 'hull');
    if (packed) {
      const material = packed.material.clone();
      material.onBeforeCompile = packed.material.onBeforeCompile;
      material.customProgramCacheKey = packed.material.customProgramCacheKey;
      installWreckBurntPlate(material);
      scenarios.push({ material, geometry: packed.geometry, label: 'fitted:wreck-forge', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    }
    const breakBase = scenarios.find(s => typeof s.material?.customProgramCacheKey === 'function'
      && s.material.customProgramCacheKey().includes('break'));
    if (breakBase) {
      const illBreakWreck = breakBase.material.clone();
      illBreakWreck.onBeforeCompile = breakBase.material.onBeforeCompile;
      illBreakWreck.customProgramCacheKey = breakBase.material.customProgramCacheKey;
      installWreckBurntPlate(illBreakWreck);
      scenarios.push({ material: illBreakWreck, geometry: breakBase.geometry, label: 'fitted:wreck-illustrated-break', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });
    }
  } catch { /* optional */ }

  // Instance-layer surface carriers (body-instance / illustrated-instance)
  // built through the actual runtime material factory BEFORE Foundry wrapping (matches foundrySet.js:1296).
  try {
    const bySurfaceKey = new Map();
    for (const scenario of scenarios) {
      const m = scenario.material;
      if (!m || !supportsSurface(m)) continue;
      const key = materialHookKey(m);
      if (!bySurfaceKey.has(key)) bySurfaceKey.set(key, scenario);
    }
    for (const [surfaceKey, base] of bySurfaceKey) {
      const role = base.material.userData?.spacefaceMaterialRole || 'hull';
      const material = createSurfaceMaterial(base.material, role);
      const geometry = geometryForScenario(THREE, { geometry: base.geometry }, {
        normal: true, uv: true, tangent: true, color: false,
      });
      scenarios.push({
        material, geometry, label: `instance-surface:${role}:${surfaceKey}`,
        sourceKind: 'fitted', kind: 'mesh', layout: 'instance', pass: 'world',
      });
    }
  } catch (error) { throw new Error('Could not prepare instance finishes', { cause: error }); }

  // The spent crystal's inclusion chips. The rock pool draws them directly, so they join after the
  // crowd carriers, and before the hall light that re-wraps them in the Foundry.
  const chip = opticCellPoolResources().find(r => r.key === 'o:facet:dead');
  scenarios.push({ material: chip.material, geometry: chip.geometry, label: 'fitted:optic:spent-chip', sourceKind: 'fitted', kind: 'mesh', pass: 'world' });

  // Foundry body-light variants: wrap each distinct pre-foundry surface hook (including instance-surface
  // carriers, optic prisms, lamp-bus parts, wrecks and triplanar stones) in the exact runtime order.
  if (foundryLighting) {
    const byHook = new Map();
    for (const scenario of scenarios) {
      const m = scenario.material;
      if (!m || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) continue;
      const hk = materialHookKey(m);
      if (!byHook.has(hk)) byHook.set(hk, scenario);
    }
    for (const [hk, base] of byHook) {
      try {
        const lit = makeFoundryBodyLightMaterial(base.material, foundryLighting);
        scenarios.push({
          material: lit, geometry: base.geometry, label: `foundry-lit:${base.label}`,
          sourceKind: 'fitted', kind: 'mesh', layout: base.layout, instancingColor: base.instancingColor,
          pass: 'world',
        });
      } catch (error) { if (log) log('skip foundry-lit ' + hk + ': ' + String(error?.message || error).slice(0, 120)); }
    }
  }
  return scenarios;
}

async function collectProceduralScenarios(THREE, repoRoot, { backgroundRenderer = null, foundryLighting, make2dCanvas, disposables = [], log = null } = {}) {
  const scenarios = [];
  const addMaterial = (material, source, options = {}) => {
    if (!material) return;
    if (Array.isArray(material)) { for (const item of material) addMaterial(item, source, options); return; }
    scenarios.push({
      material, geometry: options.geometry || null, label: options.label || source,
      kind: options.kind || 'mesh',
      layout: options.layout || options.layoutHint,
      instancingColor: options.instancingColor === true,
      pass: options.pass || 'world',
      sourceKind: 'procedural',
    });
  };
  const addObject = (object, source, pass = 'world') => {
    if (!object) return;
    object.traverse?.(node => {
      if (!(node.isMesh || node.isPoints || node.isLine || node.isLineSegments || node.isSprite)) return;
      const list = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of list) {
        addMaterial(material, source, {
          geometry: node.geometry,
          kind: node.isPoints ? 'points' : node.isSprite ? 'sprite'
            : (node.isLine || node.isLineSegments ? 'line' : 'mesh'),
          label: `${source}:${node.name || material?.name || material?.type || ''}`,
          layout: node.isBatchedMesh ? 'batched' : node.isInstancedMesh ? 'instanced' : undefined,
          instancingColor: node.isInstancedMesh && node.instanceColor != null,
          pass,
        });
      }
    });
  };
  const addResult = (value, source, pass = 'world') => {
    if (!value) return;
    if (value.isMaterial) { addMaterial(value, source, { pass }); return; }
    if (value.isObject3D) { addObject(value, source, pass); return; }
    if (Array.isArray(value)) { for (const item of value) addResult(item, source, pass); return; }
    if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (v?.isMaterial) addMaterial(v, source + ':' + k, { pass });
        else if (v?.isObject3D) addObject(v, source + ':' + k, pass);
      }
    }
  };
  const use = async (source, fn, pass = 'world') => {
    try { addResult(await fn(), source, pass); }
    catch (error) { if (log) log('skip procedural ' + source + ': ' + String(error?.message || error).slice(0, 140)); }
  };
  const R = async path => import('../../src/render/' + path);

  // Production VFX precompile salvo: pooled GPU particle birth (shard, streak, puff, spark, ember +
  // physical FragmentBursts), instanced gas volume (stripped normal/uv), ExplosionRupture, flipbook
  // sprite buckets, tether cables & persistent beams, weapon discharge/ribbon/distortion/HullScorchPool
  // contact marks, ContinuousPlumeSystem, seam markers, target reticle,
  // emergent combat structures and their retained payloads.
  await use('vfxSalvo', async () => {
    // The offline baker has no window.Image. Leaving the textures undefined
    // omits every animated sheet, deferring their first link into combat.
    const { FLIPBOOK_SHEETS } = await R('combat/flipbookSprites.js');
    const flipbookTextures = Object.fromEntries(Object.keys(FLIPBOOK_SHEETS)
      .map(id => [id, new THREE.Texture()]));
    return (await R('vfx.js')).createVfxPrecompileSalvo({ vfxTextures: { flipbookTextures } });
  });

  await use('spaceArenaPrecompile', async () => (await R('arenaSets/spaceArenaKit.js')).createSpaceArenaPrecompileGroup());
  await use('arenaStagePrecompile', async () => (await R('arenaSets/arenaStageSet.js')).createArenaStagePrecompileGroup());
  await use('deckShadow', async () => (await R('arenaSets/stageDeckUtils.js')).applyDeckShadowFilter(
    new THREE.MeshPhongMaterial({ normalMap: new THREE.Texture() })));
  await use('foundrySet', async () => {
    const scene = new THREE.Scene();
    (await R('arenaSets/foundrySet.js')).createFoundrySet(scene, { gpu: { tier: 'integrated' } });
    return scene;
  });
  await use('powerFxPrecompile', async () => (await R('vfx/kit/powerFx.js')).createPowerFxPrecompileGroup());
  await use('energyBolt', async () => (await R('weapons/energyBoltPool.js')).createEnergyBoltPrecompileMesh());
  await use('actionPrimitives', async () => (await R('vfx/actionPrimitives.js')).createActionPrimitivePrecompileMesh());
  await use('forceSurface', async () => (await R('forceLanguage/sweptSurfaceBatch.js')).createForceSurfacePrecompileMesh());
  await use('plowRim', async () => (await R('forceLanguage/plowRim.js')).createPlowRimPrecompileMesh());
  await use('targetReticle', async () => (await R('targetReticle.js')).createTargetReticlePrecompile());
  await use('beaconLamp', async () => (await R('beaconLampLife.js')).createBeaconLampPrecompileMesh());
  await use('bombPresentation', async () => (await R('bombPresentation.js')).createBombPresentationPrecompileMesh());
  await use('phaseBlink', async () => (await R('phaseBlinkPresentation.js')).createPhaseBlinkWarmSubject());
  await use('openingStandIn', async () => (await R('visualOverrides.js')).createOpeningStandInWarmSubject());
  await use('shipAuxShield', async () => {
    const scene = new THREE.Scene();
    try { (await R('renderer.js')).createShipAuxPool(scene); } catch { /* renderer import optional */ }
    return scene;
  });
  await use('shieldBubble', async () => {
    const bubble = (await R('ships/shipKit.js')).createShieldBubble();
    bubble.visible = true;
    return bubble;
  });
  await use('contrail', async () => (await R('thruster/ribbon/contrailTrail.js')).createContrailMaterial(THREE));
  await use('plasmaThroat', async () => (await R('thruster/systems/plasmaStream.js')).createPlasmaThroatMesh(THREE));
  await use('saucerField', async () => (await R('ships/saucerDrive.js')).createSaucerFieldMesh());
  await use('driveForge', async () => {
    const { DriveForge } = await R('thruster/ribbon/driveForge.js');
    const forge = new DriveForge(THREE, { count: 1 });
    return forge.mesh || forge.material;
  });
  await use('pilotPlasmaRibbon', async () => {
    const { PlasmaRibbonPlume } = await R('thruster/ribbon/plasmaRibbons.js');
    const pilot = new PlasmaRibbonPlume(THREE, { pilot: true });
    disposables.push(() => pilot.dispose());
    return pilot.mesh;
  });
  await use('plasmaRibbon', async () => {
    const m = await R('thruster/ribbon/plasmaRibbons.js');
    const { OVERFLOW_JET_STATIONS } = await R('thruster/systems/overflowRibbonJets.js');
    return [
      m.createPlasmaRibbonMaterial(THREE, { stations: OVERFLOW_JET_STATIONS }),
      m.createPlasmaRibbonMaterial(THREE, { stations: 40 }),
      m.createPlasmaRibbonMaterial(THREE, { stations: m.STATION_COUNT }),
    ];
  });
  await use('flowFlipbook', async () => {
    const m = await R('thruster/materials/flowFlipbookMaterial.js');
    return [
      m.createFlowFlipbookMaterial(THREE, { role: 'core' }),
      m.createFlowFlipbookMaterial(THREE, { role: 'distortion' }),
    ];
  });
  await use('energyMaterials', async () => {
    const m = await R('energy/energyMaterials.js');
    return [m.createPlumeMaterial(), m.createEnergyMaterial(), m.createOrbitBandMaterial()];
  });
  await use('weaponRibbon', async () => {
    const { WeaponRibbonPool } = await R('weapons/ribbonPool.js');
    return new WeaponRibbonPool(new THREE.Scene());
  });
  await use('gpuParticlePool', async () => {
    const scene = new THREE.Scene();
    const pool = (await R('vfx/gpuParticlePool.js')).createGpuParticlePool(scene, {
      smokeSheet: new THREE.Texture(), fragments: true, fragmentCapacity: 1,
    });
    pool.fragments?.stageSamples?.();
    return scene;
  });
  await use('forceParticleFlow', async () => {
    const { ForceParticleFlow } = await R('vfx/forceParticleFlow.js');
    const flow = new ForceParticleFlow(null, 32);
    return flow.batch || flow.renderer;
  });
  await use('hullScorch', async () => {
    const scene = new THREE.Scene();
    const { HullScorchPool } = await R('weapons/contactMarks.js');
    new HullScorchPool(scene, { capacity: 1 });
    return scene;
  });
  await use('distortionField', async () => new (await R('weapons/distortionField.js')).DistortionField().scene, 'distortion');
  await use('forceSheets', async () => {
    const scene = new THREE.Scene();
    const m = await R('vfx/kit/forceSheets.js');
    new m.ForceSheetField(scene);
    return scene;
  });
  await use('sparkField', async () => (await R('vfx/kit/sparkLook.js')).createSparkMaterial());
  await use('shipMarkers', async () => (await R('vfx/kit/shipMarkers.js')).createMarkerMaterial());
  await use('fireHazard', async () => (await R('vfx/hazardFireVfx.js')).createFireHazardPrewarmGroup());
  await use('heatHazard', async () => (await R('vfx/hazardHeatVfx.js')).createHeatHazardPrewarmGroup());
  await use('strangeCargo', async () => (await R('vfx/strangeCargoLook.js')).createStrangeCargoPrecompileMesh());
  await use('gravityHazard', async () => (await R('vfx/hazardGravityVfx.js')).createGravityHazardPrewarmGroup());
  await use('statusMatter', async () => (await R('vfx/statusMatterVfx.js')).createStatusMatterPrewarmGroup());
  await use('foundryEventLight', async () => {
    const captured = [];
    const stubRenderer = {
      autoClear: true,
      getRenderTarget: () => null,
      setRenderTarget() {},
      render(quad) { captured.push(quad); },
    };
    const ev = (await R('arenaSets/foundryEventLight.js')).createFoundryEventLight(stubRenderer);
    ev.warm();
    return captured;
  });
  await use('trailSurfaces', async () => {
    const m = await R('engineTrailSurfaces.js');
    // Streaks are drawn by the GPU particle pool's own material, baked under 'gpuParticlePool'.
    return [m.createRibbonTrailMaterial(0xffffff), m.createBatchedRibbonTrailMaterial()];
  });
  await use('floorMarks', async () => {
    const scene = new THREE.Scene();
    (await R('floorMarks.js')).createFloorMarksSystem(scene, { renderer: null });
    return scene;
  });
  await use('wormhole', async () => (await R('spaceBackground.js')).createWormholePipelineMesh({ l1Texture: new THREE.Texture() }));
  await use('planetBake', async () => {
    await R('parallaxLayers.js');
    const { SpaceBackground } = await R('spaceBackground.js');
    return SpaceBackground.prototype._createPlanetBakeMaterial.call({});
  });
  await use('transientVfx', async () => {
    const m = await R('combat/transientVfxMaterials.js');
    return [m.createTransientVfxMaterial('additive'), m.createTransientVfxMaterial('smoke'),
      m.createStructuralSurfaceMaterial('SF_StructuralPlateMaterial')];
  });
  await use('persistentBeams', async () => (await R('combat/persistentBeams.js')).createPersistentBeamPrecompileMeshes(THREE));
  await use('harbourUnderlay', async () => {
    const handle = (await R('harbourUnderlay.js')).buildHarbourUnderlay('sector_helios_prime');
    return handle?.group || handle;
  });
  await use('ironKrakenVfx', async () => {
    const res = (await R('ironKrakenAttackVfx.js')).getIronKrakenAttackVfxResources();
    return res;
  });

  // The one cut material outside the body family: its program is declared, or it links when the crate arrives.
  await use('spillCrateStencil', async () => (await R('visualFactory.js')).buildFoundrySpillCrate({ radius: 18 }).children[1].material);

  // Post-processing render graph passes with exact play passes & output formats.
  try {
    const { SpaceRenderGraph } = await R('post/spaceRenderGraph.js');
    const graph = new SpaceRenderGraph({ isWebGLRenderer: true, capabilities: { isWebGL2: true } }, {
      ao: true, bloom: true, bloomStrength: 1,
    });
    addMaterial(graph.bloomDownsampleMaterial, 'postGraph:bloomDownsampleMaterial', { pass: 'post-offscreen' });
    addMaterial(graph.bloomUpsampleMaterial, 'postGraph:bloomUpsampleMaterial', { pass: 'post-offscreen' });
    addMaterial(graph.aoMaterial, 'postGraph:aoMaterial', { pass: 'post-offscreen' });
    addMaterial(graph.blurMaterial, 'postGraph:blurMaterial', { pass: 'post-offscreen' });
    addMaterial(graph.compositeMaterial, 'postGraph:compositeMaterial', { pass: 'post-both' });
    addMaterial(graph.casMaterial, 'postGraph:casMaterial', { pass: 'post-screen' });
  } catch (error) { if (log) log('skip procedural postGraph: ' + String(error?.message || error).slice(0, 140)); }

  // Character boss / NPC models (including all three Solstice parts).
  for (const [label, path, fn, arg] of [
    ['morrow', 'characters/morrowModel.js', 'buildMorrowVisual', undefined],
    ['ravel', 'characters/ravelModel.js', 'buildRavelVisual', undefined],
    ['vesper', 'characters/vesperModel.js', 'buildVesperVisual', undefined],
    ['solstice:core', 'characters/solsticeModel.js', 'buildSolsticeVisual', { id: 1, type: 'enemy', data: { solsticePart: 'core' } }],
    ['solstice:prism', 'characters/solsticeModel.js', 'buildSolsticeVisual', { id: 2, type: 'enemy', data: { solsticePart: 'prism', solsticeIndex: 0 } }],
    ['solstice:wisp', 'characters/solsticeModel.js', 'buildSolsticeVisual', { id: 3, type: 'enemy', data: { solsticePart: 'wisp' } }],
    ['rubric', 'characters/rubricModel.js', 'buildRubricVisual', undefined],
    ['ruud', 'characters/ruudModel.js', 'buildRuudVisual', undefined],
    ['bracket', 'characters/bracketModel.js', 'buildBracketVisual', { type: 'enemy', data: { bracketPart: 'keeper' } }],
  ]) {
    await use('character:' + label, async () => {
      const mod = await R(path);
      return arg === undefined ? mod[fn]() : mod[fn](arg);
    });
  }

  // Foundry stored-light materials (steel deck + structure + inline lambert floor).
  if (foundryLighting) {
    await use('foundryStoredLight', async () => {
      const m = await R('arenaSets/foundryStoredLightMaterial.js');
      const steelTexture = new THREE.Texture();
      const lambert = (vertexColors = false) => new THREE.MeshLambertMaterial({ map: new THREE.Texture(), vertexColors });
      return [
        m.makeFoundryStoredLightMaterial(lambert(), foundryLighting, { floor: true, floorLightResponse: 1, lambert: true }),
        // Floor paint: the one floor surface that cuts holes, so it has its own program.
        m.makeFoundryStoredLightMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), foundryLighting,
          { floor: true, floorLightResponse: 0.35, lambert: true }),
        m.makeFoundryStoredLightMaterial(lambert(true), foundryLighting, { wornSteel: steelTexture, lambert: true }),
        m.makeFoundryStoredLightMaterial(lambert(true), foundryLighting, { wornSteel: steelTexture, lambert: true, instanceTint: true }),
        m.makeFoundryStoredLightMaterial(lambert(), foundryLighting, { lambert: true }),
      ];
    });
  }

  // Tool conduit beam material (both 'core' and 'sheath' roles).
  await use('toolConduit', async () => {
    const { installToolConduitShader } = await R('toolConduit.js');
    const shared = {
      time: { value: 0 }, flow: { value: 1 }, power: { value: 0 }, motion: { value: 1 },
      verb: { value: 0 }, stop: { value: -1 }, seed: { value: 0 },
      contactRadius: { value: 5 }, targetRadius: { value: 6 }, embed: { value: 0 },
      coreRadius: { value: 0.8 }, sheathRadius: { value: 1.2 },
      start: { value: new THREE.Vector3() }, end: { value: new THREE.Vector3() },
    };
    return ['core', 'sheath'].map(role => {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#60d0ff'), transparent: true, opacity: 0.7,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
      });
      installToolConduitShader(material, shared, role);
      return material;
    });
  });

  // Parallax debris bands (parallaxLayers.js onBeforeCompile hook).
  await use('parallaxLayers', async () => {
    const parallax = await R('parallaxLayers.js');
    const { SECTOR_PALETTE_CLASSES } = await import('../../src/data/sectors.js');
    const state = {
      settings: { video: { particleQuality: 'medium', motionReduce: false } },
      render: { sectorPalette: SECTOR_PALETTE_CLASSES.core, gpu: { tier: 'integrated' } },
      world: { frameOrigin: { x: 0, z: 0 } },
      camera: { focus: new THREE.Vector3(0, 0, 0), zoom: 144 },
    };
    const scene = new THREE.Scene();
    parallax.init(scene, state, null, state.render.sectorPalette);
    return scene;
  });

  // Space background / deep-field / L0/L1/L2 nebula bakes / backdrop ridges / starfields.
  if (backgroundRenderer) {
    await use('spaceBackground', async () => {
      const { createSpaceBackground } = await R('spaceBackground.js');
      const { rebuildDeepFieldStars } = await R('deepFieldStars.js');
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
      camera.position.set(0, 10, 0);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const scene = new THREE.Scene();
      const state = { meta: { seed: 1 }, render: { gpu: { tier: 'integrated' } }, settings: { video: { particleQuality: 'medium' } } };
      const bakedMaterials = [];
      const origRender = backgroundRenderer.render.bind(backgroundRenderer);
      backgroundRenderer.render = (s, c) => {
        s?.traverse?.(node => {
          if (node.isMesh && node.material) bakedMaterials.push(node.material);
        });
        return origRender(s, c);
      };
      let bg;
      try {
        bg = createSpaceBackground(scene, state, { renderer: backgroundRenderer, camera, createCanvas: make2dCanvas });
        if (bg) {
          bg.nebulaOpacity = 1;
          bg.bakeAll?.('EMBER');
          bg.bakeAll?.('ION');
          if (typeof bg._makeRibbonMaterial === 'function') {
            bakedMaterials.push(bg._makeRibbonMaterial(new THREE.Color(0x334466), new THREE.Color(0x88aacc), 0.5, 1, 0));
          }
          try { rebuildDeepFieldStars(bg); } catch { /* optional */ }
        }
      } finally {
        backgroundRenderer.render = origRender;
        if (bg) disposables.push(() => { try { bg.dispose?.(); } catch { /* ignore */ } });
      }
      return [scene, ...bakedMaterials];
    });
  }
  return scenarios;
}

const SURFACE_LAYOUTS = Object.freeze({
  body: ['native', 'batched'],
  'body-instance': ['instanced', 'batched'],
  illustrated: ['native', 'batched'],
  'illustrated-instance': ['instanced', 'batched'],
  triplanar: ['instanced'],
  'triplanar-instance': ['instanced', 'batched'],
  prism: ['instanced'],
  parallax: ['instanced'],
  diffuse: ['instanced'],
  steel: ['native'],
  basic: ['native'],
  tool: ['native'],
  sprite: ['native'],
});
const INSTANCING_COLOR_SURFACES = new Set(['triplanar', 'prism', 'parallax', 'diffuse']);

/** The vertex layouts a surface family is baked in. A family with no row would ship without its
 *  programs and link each one mid-launch, so the bake stops and names it instead of guessing. */
export function surfaceLayouts(family) {
  if (!Object.hasOwn(SURFACE_LAYOUTS, family)) {
    throw new Error(`Flight program bake: surface family "${family}" has no row in SURFACE_LAYOUTS`);
  }
  return SURFACE_LAYOUTS[family];
}

// Rows no Swarm room and no Helios place draws, left out so the table stays inside its budget. Only the
// old rigid batcher tints a batch, and renderer.js arms it for `?rigidOpaqueBatch=1` alone: the
// crowd's batches carry no batch colour.
function drawnOnlyByRigidBench(descriptor) {
  return !!(descriptor.batching && descriptor.batchingColor)
    && (descriptor.shaderID === 'depth' || descriptor.surface === 'body' || descriptor.surface === 'illustrated');
}

function descriptorLayout(descriptor = {}) {
  if (descriptor.batching) return 'batched';
  if (descriptor.instancing) return 'instanced';
  return 'native';
}

function verifyCapabilityProfile(THREE, profile, factory) {
  const { renderer, state } = createCaptureRenderer(THREE, profile, factory, {
    bake: true, recipes: false, descriptors: false,
  });
  const recipes = factory.declaredPrograms(profile);
  const compiled = renderer.compileFlightPrograms(recipes);
  renderer.dispose();
  if (compiled.length !== recipes.length) {
    throw new Error(`Capability profile ${profile.id}: compiled ${compiled.length} of ${recipes.length} programs`);
  }
  return { profile: profile.id, declared: recipes.length, linked: state.links };
}

/**
 * A real stored light over a blank bake: the hall's own shader, registered as a hall
 * light, so a tinted hull is accepted by the crowd's surface carriers exactly as it
 * is in a round. Shared by the bake and the room census (GATE-ROOM-CENSUS).
 */
export async function createBakeFoundryLighting(disposables = []) {
  const { createFoundryStoredLight } = await import('../../src/render/arenaSets/foundryStoredLightMaterial.js');
  return createFoundryStoredLight(
    { layers: new Uint8Array(4 * 4 * 4), width: 4, height: 4, minX: -1, maxX: 1, minZ: -1, maxZ: 1 },
    resource => { disposables.push(() => resource?.dispose?.()); return resource; });
}

export async function bakeFlightPrograms({ repoRoot = REPO_ROOT, places = null, log = null, budget = FLIGHT_PROGRAM_BUDGET } = {}) {
  return withHeadlessCanvasDocument(async make2dCanvas => {
    const THREE = await import('three');
    const programTable = await import('../../src/render/programTable.js');
    const { createFlightProgramFactory } = programTable;
    const profiles = programTable.FLIGHT_CAPABILITY_PROFILES;
    const desktop = programTable.resolveFlightCapabilityProfile('desktop');
    const phone = programTable.resolveFlightCapabilityProfile('phone');
    const disposables = [];
    try {
    const foundryLighting = await createBakeFoundryLighting(disposables);
    const authored = await collectAuthoredScenarios(THREE, repoRoot, { places, foundryLighting, log });
    const preRenderer = createCaptureRenderer(THREE, desktop, programTable.flightProgramFactory, { bake: true }).renderer;
    const procedural = await collectProceduralScenarios(THREE, repoRoot, {
      backgroundRenderer: preRenderer, foundryLighting, make2dCanvas, disposables, log,
    });
    preRenderer.dispose();
    const crowd = await collectCrowdScenarios(repoRoot, { foundryLighting, disposables });
    const scenarios = [...authored, ...procedural, ...crowd];
    if (log) {
      const counts = {};
      for (const sc of scenarios) { const pfx = String(sc.label || '').split(':')[0]; counts[pfx] = (counts[pfx] || 0) + 1; }
      log(`scenario materials ${scenarios.length} (${authored.length} authored, ${procedural.length} procedural, ${crowd.length} crowd) ` + JSON.stringify(counts));
    }
    if (!scenarios.length) throw new Error('No flight program recipes were collected');

    // Pass 1: deduplicated raw recipes (post-hook) through the live factory.
    const recipes = runCapturePass(THREE, desktop, programTable.flightProgramFactory, scenarios, {
      bake: true, recipes: true, descriptors: false, layoutsFor: () => ['native'],
    }).state.recipes;
    const effects = buildEffects(recipes);
    const surfaces = buildSurfaces(recipes);
    const fingerprint = recipesFingerprint(recipes, {
      abi: programTable.FLIGHT_PROGRAM_TABLE_ABI,
      profiles,
    });
    if (log) {
      const bySid = {};
      for (const r of recipes) bySid[r.shaderID || 'custom'] = (bySid[r.shaderID || 'custom'] || 0) + 1;
      log(`recipes ${recipes.length} ` + JSON.stringify(bySid) + `; effects ${effects.map(e => e.name + ':' + e.keys.length).join(' ')}; surfaces ${surfaces.map(s => s.name + ':' + s.keys.length).join(' ')}`);
    }

    // Pass 2: descriptors and final program links through the actual runtime factory,
    // keeping each pass in its real play target format (world & distortion & AO/bloom/blur -> linear offscreen;
    // CAS -> screen sRGB; composite -> both linear offscreen and screen sRGB; shadows -> real WebGLShadowMap).
    const candidate = createFlightProgramFactory({ collection: [], effects, surfaces, fingerprint });
    const worldScenarios = scenarios.filter(s => s.pass === 'world');
    const distortionScenarios = scenarios.filter(s => s.pass === 'distortion');
    const postOffscreenScenarios = scenarios.filter(s => s.pass === 'post-offscreen' || s.pass === 'post-both');
    const postScreenScenarios = scenarios.filter(s => s.pass === 'post-screen' || s.pass === 'post-both');

    const worldPass = runCapturePass(THREE, desktop, candidate, worldScenarios, {
      bake: true, families: true, pass: 'offscreen', offscreen: true,
    });
    const familyByMaterial = worldPass.state.materialFamily;

    // Reachable layout combinations for each surface family (no Cartesian product).
    // For prism, prefer the transmissive representative (opticCellBodyMaterial('diamond')).
    const representatives = new Map();
    for (const scenario of worldScenarios) {
      const hit = familyByMaterial.get(scenario.material);
      // A cut representative would declare a cut program in every layout of its family.
      if (!hit || hit.kind !== 'surface' || Number(scenario.material.alphaTest) > 0) continue;
      const existing = representatives.get(hit.family);
      if (!existing || (existing.object && !scenario.object)
          || (hit.family === 'prism' && Number(scenario.material.transmission) > 0 && !(Number(existing.material.transmission) > 0))) {
        representatives.set(hit.family, scenario);
      }
    }
    const layoutScenarios = [];
    for (const [family, scenario] of representatives) {
      for (const layout of surfaceLayouts(family)) {
        layoutScenarios.push({
          ...scenario, object: null, layoutTarget: layout,
          instancingColor: layout === 'instanced' && INSTANCING_COLOR_SURFACES.has(family),
          label: `${scenario.label}#${layout}`,
        });
      }
    }
    const layoutPass = runCapturePass(THREE, desktop, candidate, layoutScenarios, {
      bake: true, pass: 'offscreen', offscreen: true,
      layoutsFor: scenario => [scenario.layoutTarget],
    });

    const distortionPass = runCapturePass(THREE, desktop, candidate, distortionScenarios, {
      bake: true, pass: 'offscreen', offscreen: true, noLights: true,
    });
    const postOffscreen = runCapturePass(THREE, desktop, candidate, postOffscreenScenarios, {
      bake: true, pass: 'offscreen', offscreen: true, noLights: true,
      layoutsFor: () => ['native'],
    });
    const postScreen = runCapturePass(THREE, desktop, candidate, postScreenScenarios, {
      bake: true, pass: 'screen', offscreen: false, noLights: true,
      layoutsFor: () => ['native'],
    });
    const shadowPass = runShadowDepthPass(THREE, desktop, candidate);
    if (shadowPass.state.compileError) throw shadowPass.state.compileError;
    const environmentPass = await runEnvironmentPass(THREE, desktop, candidate);
    if (environmentPass.state.compileError) throw environmentPass.state.compileError;

    // Assemble one collection entry per distinct final shader source pair, filtered to
    // reachable layout/pass/capability combinations.
    const allSources = [
      ...layoutPass.sources, ...worldPass.sources, ...distortionPass.sources,
      ...postOffscreen.sources, ...postScreen.sources, ...shadowPass.sources, ...environmentPass.sources,
    ];
    const bySourcePair = new Map();
    for (const source of allSources) {
      if (!source.recipe) continue;
      const descriptor = source.recipe;
      const family = descriptor.surface || null;
      const effect = descriptor.effect || null;
      const layout = descriptorLayout(descriptor);
      if (drawnOnlyByRigidBench(descriptor)) continue;
      if (family) {
        if (!surfaceLayouts(family).includes(layout)) continue;
        // Prism always uses transmission glass in play.
        if (family === 'prism' && !descriptor.transmission) continue;
      } else if (effect) {
        if (layout === 'batched') continue;
      } else {
        const isDepth = descriptor.shaderID === 'depth' || descriptor.shaderID === 'distance'
          || String(descriptor.vertexShader || '').includes('vHighPrecisionZW');
        if (isDepth && source.pass !== 'shadow') continue;
      }
      if (!bySourcePair.has(source.key)) bySourcePair.set(source.key, source);
    }

    const descriptors = [];
    const seenDescriptors = new Set();
    for (const source of [...bySourcePair.values()].sort((a, b) => a.key.localeCompare(b.key))) {
      const d = source.recipe;
      const descriptorKey = JSON.stringify(d);
      if (seenDescriptors.has(descriptorKey)) continue;
      seenDescriptors.add(descriptorKey);
      descriptors.push(d);
    }

    if (descriptors.length > budget) {
      throw new Error(`Flight program collection exceeds budget: ${descriptors.length} > ${budget}`);
    }

    // Verify both shipped capability profiles (desktop and phone) compile cleanly against the baked table.
    const finalFactory = createFlightProgramFactory({ collection: descriptors, effects, surfaces, fingerprint });
    const verifiedProfiles = {
      desktop: verifyCapabilityProfile(THREE, desktop, finalFactory),
      phone: verifyCapabilityProfile(THREE, phone, finalFactory),
    };

    if (log) {
      const breakdown = {};
      for (const p of descriptors) {
        const k = p.effect ? 'effect:' + p.effect : p.surface ? 'surface:' + p.surface
          : 'inline:' + (p.shaderID || p.shaderType || 'shader') + (p.depthPacking ? ':' + p.depthPacking : '');
        breakdown[k] = (breakdown[k] || 0) + 1;
      }
      log('collection ' + descriptors.length + ' programs ' + JSON.stringify(breakdown)
        + '; profiles ' + JSON.stringify(verifiedProfiles) + '; fingerprint ' + fingerprint);
    }
    return { recipes, effects, surfaces, fingerprint, programs: descriptors, profiles, verifiedProfiles };
    } finally {
      for (const dispose of disposables) dispose();
    }
  });
}

export function flightCollectionSource(recipes, programs = [], options = {}) {
  const effects = options.effects ?? buildEffects(recipes);
  const surfaces = options.surfaces ?? buildSurfaces(recipes);
  if (options.log) options.log(effects.map(r => r.name + '=' + r.keys.length).join(' '));
  const budget = options.budget ?? FLIGHT_PROGRAM_BUDGET;
  if (programs.length > budget) throw new Error('Flight program budget exceeded: ' + programs.length);
  const fingerprint = options.fingerprint || recipesFingerprint(recipes, options);
  const entries = programs.map(p => {
    if (!p) throw new Error('A driver program did not originate in the live factory');
    // Reference the existing generated FidelityFX headers instead of embedding them twice.
    if (p.fragmentShader?.includes('FfxCas') || p.fragmentShader?.includes('CasFilter(')) {
      if (p.fragmentShader !== CAS_FRAG) throw new Error('Unknown CAS entry');
      const { fragmentShader, ...fields } = p;
      return JSON.stringify(fields).slice(0, -1) + ',"fragmentShader": CAS_FRAG}';
    }
    return JSON.stringify(p);
  });
  return '// Generated from live shaders by scripts/engine/world-stills.mjs programs --bake\n'
    + "import { CAS_FRAG } from './cas.js';\n"
    + `export const fingerprint = ${JSON.stringify(fingerprint)};\n`
    + 'export const collection = [\n' + entries.map(e => '  ' + e).join(',\n') + '\n];\n'
    + 'export const effects = [\n' + effects.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n];\n'
    + 'export const surfaces = [\n' + surfaces.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n];\n';
}
