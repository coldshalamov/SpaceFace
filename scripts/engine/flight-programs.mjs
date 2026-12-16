// Build the shader variant collection from the two live openings. Group by
// shader interface, never by material name, object ID or traversal order.
import { CAS_FRAG } from '../../src/render/cas.js';
import { spacefaceProgramSourceKey } from '../../vendor/three.module.js';

function effectFamily({ vertexShader: v, fragmentShader: f, uniforms: u }) {
  // A uniform block stays active across all branches of a linked program.
  // Only its owner binds that storage (e.g. the trail's DriveHistory ring).
  // Keep block-backed materials on their native program.
  if (/\buniform\s+\w+\s*\{/.test(v) || /\buniform\s+\w+\s*\{/.test(f)) return null;
  const has = key => u.includes(key);
  if (v.includes('aStructuralPhase')) return 'radiance';
  // Bolt strips and cables both use position/UV plus independent custom
  // attributes. Their union needs 14 locations (WebGL2 guarantees 16).
  if (v.includes('aBoltTopology')) return 'cable';
  if (has('uTanHalfFov')) return null;
  if (has('uPathTex') || has('uStationCount')) return 'ribbon';
  if (has('uGpTime')) return 'ballistic';
  if (has('uShellTime')) return 'shield';
  if (has('uShellArc')) return 'plume';
  // Contact skids and force sheets use the same unlit projection and
  // output paths as trails and targets, with room in each vertex layout.
  if (has('uTrailScroll') || v.includes('attribute vec4 aSkid;')) return 'trail';
  // Backdrops and their stellar layers share the sky projection. Only the
  // stars add custom attributes, leaving the combined layout at six.
  // The wormhole uses the same sky quad and already-bound L1 nebula sampler.
  if (has('uWeights') || has('uPaintedSky') || has('uRidge') || (has('uL1') && has('uLensing'))) return 'sky';
  if (has('uCellSize')) return 'dust';
  if (has('uHaze') || has('uLightDir') || has('uAtmColor')) return 'sky';
  if (has('uClock') || has('uQuiet') || has('uCol')) return 'radiance';
  // Unlit engine glow uses one additional tube attribute.
  if (has('uCoreColor') || has('uColorA')) return 'radiance';
  // Projected light footprints share the radiance pass layout. Its combined
  // streams and the instance matrix fit within the WebGL2 attribute limit.
  if (has('uFootprints') || has('uFloorY')) return 'radiance';
  // Keep the cooked effect|composite ID for the two pyramid filters.
  // The final draw keeps its native screen and offscreen programs.
  if (has('tBloom0')) return null;
  if (has('uUvScale')) return 'composite';
  if (has('uKlass') || has('uDpr') || v.includes('attribute vec4 fA;')) return 'target';
  if (has('uGrazeGain') || has('uResolution')) return 'refraction';
  if (has('uTension') || has('uKind')) return 'cable';
  if (v.includes('iPivot')) return 'action';
  // Smoke uses the same sprite streams already bound by rupture events.
  if (v.includes('aEventSection') || v.includes('aSpritePosition')) return 'rupture';
  if (/\b(?:sA|aC0|mA)\b/.test(v)) return 'spark';
  return null;
}

const withoutComments = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  .replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim();

// One coherent uniform branch per draw. Share identical stages, uniforms and
// attribute locations. Varyings can share lanes across modes since exactly one
// entry point writes the interpolator and its matching fragment reads it.
function compose(modes, stage) {
  const declarations = new Map(), bodies = new Map(), calls = [];
  // Ribbons upload a flat prefix of vec4s. lagCenter clamps both reads to
  // uCenterCount, so one array can serve all authored spine lengths.
  const spineCapacity = Math.max(...modes.map(m => Number(m.defines?.SF_SPINE_STATIONS || 0)));
  for (const mode of modes) {
    const code = withoutComments(mode[stage])
      .replace(/#define SF_FAMILIES (\d+)/, '').replace(/\bSF_FAMILIES\b/g,
        mode[stage].match(/#define SF_FAMILIES (\d+)/)?.[1] || 'SF_FAMILIES')
      .replace(/uniform (\w+) ([^;\n]*,[^;\n]*);/g, (_, type, list) =>
        list.split(',').map(k => 'uniform ' + type + ' ' + k.trim() + ';').join('\n'));
    const key = JSON.stringify([mode.defines, code]);
    if (!bodies.has(key)) {
      const tag = 'sf' + bodies.size + '_';
      const lanes = {}, names = new Map();
      const body = code.replace(/\b(flat\s+)?(attribute|varying|uniform)\s+((?:(?:lowp|highp|mediump)\s+)?\w+)\s+(\w+)\s*(\[[^\]]+\])?\s*;/g,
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
  const dispatch = calls.map((call, i) => (i === calls.length - 1 ? '' : 'if (sfEffectMode == ' + i + ') ') + call).join('\nelse ');
  const output = stage === 'fragmentShader' ? 'uniform vec2 sfEffectOutput;' : '';
  return [output, 'uniform int sfEffectMode;', ...declarations.values(), ...[...bodies.values()].map(b => b.text),
    'void main() {', dispatch, '}'].join('\n')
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
      const vertexShader = compose(modes, 'vertexShader');
      const fragmentShader = compose(modes, 'fragmentShader');
      effects.push({ name, keys, vertexShader, fragmentShader });
    } catch (e) { throw new Error(name + ': ' + e.message); }
  }
  return effects;
}


// The built-in families use stock Three chunks with authored inserts. Weave
// only the inserts into a shared body. Never duplicate the lighting loop.
// Locate matching lines around each hook (including edits to non-chunk GLSL).
function inserts(before,after) {
  const a=before.split('\n'), b=after.split('\n'), result=[];
  function compare(x,y,i,j) {
    while(x<y&&i<j&&a[x]===b[i]){x++;i++}
    while(x<y&&i<j&&a[y-1]===b[j-1]){y--;j--}
    if(x===y&&i===j)return;
    let best=0,at=0,bt=0;
    for(let m=x;m<y;m++)for(let n=i;n<j;n++)if(a[m]===b[n]&&a[m].trim()){
      let k=1;while(m+k<y&&n+k<j&&a[m+k]===b[n+k])k++;
      if(k>best){best=k;at=m;bt=n}
    }
    if(!best){result.push([x,y,b.slice(i,j).join('\n')]);return}
    compare(x,at,i,bt);compare(at+best,y,bt+best,j)
  }
  compare(0,a.length,0,b.length);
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
  if (v.includes('uGpTime') || f.includes('uShoulderPlate')) return null;
  return 'body';
}

function surfaceBody(p, stage) {
  let code = withoutComments(p[stage]);
  // The instance hook expands Three's two map chunks to change the factors.
  // Restore their common sampling site for both packed and separate textures.
  // The shared fragment expansion supplies the factors from the matching layout.
  if (code.includes('sfPackedOrmTexel') || code.includes('float roughnessFactor = vBodyPaint.w;')) {
    code = code.replace(/float roughnessFactor = (?:roughness|vBodyPaint\.w);[\s\S]*?#ifdef USE_METALNESSMAP[^]*?#endif/,
      '#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>')
      .replace(/#ifdef USE_AOMAP\nfloat ambientOcclusion = \( sfPackedOrmTexel[^]*?\n#endif\n#endif/,
        '#include <aomap_fragment>');
  }
  if (code.includes('sfPackedOrmTexel')) throw Error('Unresolved packed material samples in ' + stage);
  // The common normal lookup owns the geological gain, and the lamp hook
  // replaces the entire colour operation, including its conditional.
  return code.replace(/#ifdef USE_NORMALMAP_OBJECTSPACE[^]*?vSfGeologyPbr\.a;[^]*?\n#endif\n/,
    '#include <normal_fragment_maps>\n')
    .replace('if (vColor.g >= -0.5) {\n#include <color_fragment>', 'if (vColor.g >= -0.5) {\n#include <lamp_color_fragment>')
    .replace(/\b(?:vSf(?:Iron|Spent|OpticStone|Facet)Pos|sfWreckPos)\b/g, 'sfLocalPosition')
    .replace(/(sfWreckSeam\( sfLocalPosition \) \* emissive \* )[\d.]+;/, '$1sfWreckGain;');
}

function weave(modes, stage) {
  const sources = modes.map(p => surfaceBody(p, stage));
  const base = sources.reduce((a, b) => a.length <= b.length ? a : b);
  const lines = base.split('\n');
  const main = lines.findIndex(line => line.includes('void main'));
  if (main < 0) throw Error('shader has no entry');
  const changes = new Map();
  for (const [mode, source] of sources.entries()) {
    for (const [start, end, text] of inserts(base, source)) {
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
  return ('uniform int sfSurfaceMode;\nuniform float sfWreckGain;\n' + combined)
    .replace(/float sfSoot =/g, 'sfSoot =')
    .replace('void main() {', combined.includes('float sfSoot =') ? 'void main() {\nfloat sfSoot = 0.0;' : 'void main() {')
    .replaceAll('<lamp_color_fragment>', '<color_fragment>')
    .replace(/^(?:varying|attribute|uniform) [\w ]+;$/gm, line => {
      if (declarations.has(line)) return '';
      declarations.add(line);
      return line;
    });
}

function buildSurfaces(recipes) {
  const groups = new Map();
  for (const p of recipes) {
    const family = surfaceFamily(p);
    // Instance paint, lighting and layout come from per-body varyings. A
    // uniform-backed variant cannot share those declarations or assignments.
    // In particular the environment lookup runs outside main(), before the
    // per-surface mode branch. Keep that source contract separate as well.
    const name = family && p.vertexShader.includes('attribute vec4 sfBodyFinish;')
      ? family + (p.fragmentShader.includes('vBodyFinish.z *') ? '-instance-env' : '-instance')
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

export function flightCollectionSource(recipes, programs = []) {
  const effects = buildEffects(recipes);
  const surfaces = buildSurfaces(recipes);
  console.log(effects.map(r => r.name + '=' + r.keys.length).join(' '));
  if (programs.length > 48) throw new Error('Opening variant budget exceeded: ' + programs.length);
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
    + 'export const collection = [\n' + entries.map(e => '  ' + e).join(',\n') + '\n];\n'
    + 'export const effects = [\n' + effects.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n];\n'
    + 'export const surfaces = [\n' + surfaces.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n];\n';
}
