import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { spacefaceProgramSourceKey } from '../vendor/three.module.js';

const vertex = `#version 300 es
#define SHADER_TYPE MeshStandardMaterial
#define SHADER_NAME Material_Canopy
#define USE_MAP
void main() { gl_Position = vec4(0.0); }
`;
const fragment = `#version 300 es
#define SHADER_TYPE MeshStandardMaterial
#define SHADER_NAME Material_Canopy
#define USE_MAP
void main() { pc_fragColor = vec4(1.0); }
`;

test('built-in shader debug names do not split an otherwise byte-identical program', () => {
  const renamedVertex = vertex
    .replace('SHADER_TYPE MeshStandardMaterial', 'SHADER_TYPE MeshPhysicalMaterial')
    .replace('SHADER_NAME Material_Canopy', 'SHADER_NAME Other authored material');
  const renamedFragment = fragment
    .replace('SHADER_TYPE MeshStandardMaterial', 'SHADER_TYPE MeshPhysicalMaterial')
    .replace('SHADER_NAME Material_Canopy', 'SHADER_NAME Other authored material');
  assert.equal(
    spacefaceProgramSourceKey(renamedVertex, renamedFragment, true),
    spacefaceProgramSourceKey(vertex, fragment, true),
  );
  assert.notEqual(
    spacefaceProgramSourceKey(vertex.replace('#define USE_MAP', '#define USE_NORMALMAP'), fragment, true),
    spacefaceProgramSourceKey(vertex, fragment, true),
    'real compiled-feature differences still compile separate programs',
  );
});

test('custom shader sources remain exact because user code may read those macros', () => {
  const renamed = vertex.replace('MeshStandardMaterial', 'CustomMaterial');
  assert.notEqual(
    spacefaceProgramSourceKey(renamed, fragment, false),
    spacefaceProgramSourceKey(vertex, fragment, false),
  );
});

test('acquireProgram resolves final-source duplicates before creating GL shader objects', () => {
  const three = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
  const constructor = three.indexOf('function WebGLProgram(');
  const key = three.indexOf('spacefaceProgramSourceKey( vertexGlsl, fragmentGlsl', constructor);
  const lookup = three.indexOf('spacefaceDedupe.lookup( shaderSourceKey )', key);
  const compile = three.indexOf('const glVertexShader = WebGLShader', lookup);
  assert.ok(key > constructor && lookup > key && compile > lookup,
    'the canonical lookup runs before shader creation, so a duplicate costs no GL program at all');
  const acquire = three.indexOf('function acquireProgram(', constructor);
  assert.ok(three.indexOf('dedupe.hit', acquire) > acquire, 'acquire adopts a canonical hit');
  assert.ok(three.indexOf('programKeyAliases.set( cacheKey, program.cacheKey )', acquire) > acquire,
    'the accidental cache-key spelling stays aliased for later idle reuse');
  const release = three.indexOf('function releaseProgram(', acquire);
  assert.ok(three.indexOf('removeProgramCacheKeys( program )', release) > release,
    'release removes every alias spelling instead of leaking a dead canonical program');
});
