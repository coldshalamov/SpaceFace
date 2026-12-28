import test from 'node:test';
import assert from 'node:assert/strict';
import '../scripts/test-kit/register.mjs';

const { buildEffects, effectKey } = await import('../scripts/engine/flight-programs.mjs');
const { createEnergyMaterial, createPlumeMaterial } = await import('../src/render/energy/energyMaterials.js');

function radianceInputs(t) {
  return [createEnergyMaterial(), createPlumeMaterial()].map(material => {
    t.after(() => material.dispose());
    const { vertexShader, fragmentShader, uniforms, defines } = material;
    return { vertexShader, fragmentShader, uniforms: Object.keys(uniforms), defines };
  });
}

test('radiance samples both warp channels before the flame through one noise call site', t => {
  const recipes = radianceInputs(t);
  const [family] = buildEffects(recipes);
  assert.equal(family.name, 'radiance');
  const keys = recipes.map(r => effectKey(r.vertexShader, r.fragmentShader, r.defines));
  assert.deepEqual(family.keys, [...keys].sort());
  assert.deepEqual(buildEffects([...recipes].reverse()), [family]);
  const code = family.fragmentShader;
  const tag = 'sf' + family.keys.indexOf(keys[1]) + '_';
  assert.equal(code.split(tag + 'pl_fbm(').length - 1, 2, 'definition plus one call');
  assert.ok(code.includes('for (int i = 0; i < 5; i++) {\nsum += ' + tag + 'pl_noise3(p) * amp;'));
  const authored = recipes[1].fragmentShader;
  const [, x] = authored.match(/float wx = pl_fbm\((.*)\);/);
  const [, y] = authored.match(/float wy = pl_fbm\((.*)\);/);
  const [, warp] = authored.match(/vec3 wp = (.*);/);
  const [, flame] = authored.match(/float flame = pl_fbm\((.*)\);/);
  const loop = [
    'for (int i = 0; i < 3; i++) {', 'vec3 p;',
    'if (i == 0) p = ' + x + ';', 'else if (i == 1) p = ' + y + ';',
    'else {', 'wp = ' + warp + ';', 'p = ' + flame + ';', '}',
    'float channel = ' + tag + 'pl_fbm(p);', 'if (i == 0) wx = channel;',
    'else if (i == 1) wy = channel;', 'else flame = channel;', '}',
  ].join('\n');
  assert.ok(code.includes(loop + '\nfloat fine = ' + tag + 'pl_noise3(wp * 3.4'));
});

test('changed plume inputs keep the authored calls and the same interface, masks and output', t => {
  const [energy, plume] = radianceInputs(t);
  const [shared] = buildEffects([energy, plume]);
  const altered = { ...plume, fragmentShader: plume.fragmentShader.replace('sp * 1.3', 'sp * 1.4') };
  const [fallback] = buildEffects([energy, altered]);
  assert.equal(fallback.fragmentShader.split('pl_fbm(').length - 1, 4);
  assert.ok(fallback.fragmentShader.includes('pl_fbm(sp * 1.4'));
  assert.equal(fallback.vertexShader, shared.vertexShader);
  const outside = code => {
    const start = code.indexOf('float wx = ');
    const end = code.indexOf('float fine = ', start);
    assert.ok(start > 0 && end > start);
    return code.slice(0, start) + code.slice(end);
  };
  assert.ok(outside(fallback.fragmentShader) === outside(shared.fragmentShader));
});

test('radiance skips the shared loop if a macro or local name could change its meaning', t => {
  const [energy, plume] = radianceInputs(t);
  for (const variant of [
    { ...plume, defines: { channel: 'wx' } },
    { ...plume, fragmentShader: plume.fragmentShader.replace('float wx =', 'float channel = 0.0;\nfloat wx =') },
  ]) {
    const [family] = buildEffects([energy, variant]);
    assert.equal(family.fragmentShader.split('pl_fbm(').length - 1, 4);
  }
});
