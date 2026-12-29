import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { checkGeneratedUpdate, eventSurfaceInput, graphDocumentInput, mergeGeneratedRows, overlaySources, products, shaderText } from '../scripts/fresh.mjs';

const ROOT = resolve(import.meta.dirname, '..');

function freshIn(cwd, ...args) {
  const result = spawnSync(process.execPath, ['scripts/fresh.mjs', ...args], {
    cwd, windowsHide: true, encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

test('editing a declared source in a temp copy is reported stale and repairs with --write', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sf-fresh-cas-'));
  try {
    // Mirror just the cas-headers row: the checker, its manifest, the generator,
    // the vendored shader headers it reads and the generated module.
    for (const rel of ['scripts/fresh.mjs', 'scripts/fresh-manifest.json', 'scripts/build-cas-shader.mjs',
      'vendor/fidelityfx-cas/ffx_a.h', 'vendor/fidelityfx-cas/ffx_cas.h', 'src/render/casHeaders.generated.js']) {
      cpSync(join(ROOT, rel), join(tmp, rel), { recursive: true });
    }

    // Baseline the temp copy first (the shared tree may have moved since the manifest).
    const baseline = freshIn(tmp, '--write', '--only=cas-headers');
    assert.equal(baseline.status, 0, baseline.stderr);
    const clean = freshIn(tmp, '--check', '--only=cas-headers');
    assert.equal(clean.status, 0, clean.stderr);

    const source = join(tmp, 'vendor/fidelityfx-cas/ffx_cas.h');
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// fresh-test edit\n');

    const stale = freshIn(tmp, '--check', '--only=cas-headers');
    assert.equal(stale.status, 1, stale.stdout);
    assert.match(stale.stderr, /\[fresh\] cas-headers \(src\/render\/casHeaders\.generated\.js\) stale/);
    assert.match(stale.stderr, /node scripts\/fresh\.mjs --write --only=cas-headers/);

    const touched = freshIn(tmp, '--stale-for=vendor/fidelityfx-cas/ffx_cas.h');
    assert.equal(touched.status, 0);
    assert.equal(touched.stdout.trim(), 'cas-headers');

    const repair = freshIn(tmp, '--write', '--only=cas-headers');
    assert.equal(repair.status, 0, repair.stderr);
    const after = freshIn(tmp, '--check', '--only=cas-headers');
    assert.equal(after.status, 0, after.stderr);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('a catalogue change and new load hints settle in one generation pass', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sf-fresh-waves-'));
  const put = (file, text) => {
    mkdirSync(dirname(join(tmp, file)), { recursive: true });
    writeFileSync(join(tmp, file), text);
  };
  try {
    put('scripts/fresh.mjs', readFileSync(join(ROOT, 'scripts/fresh.mjs')));
    const ids = ['localization', 'event-surface', 'game-graph', 'modulepreload'];
    const only = '--only=' + ids.join(',');
    for (const row of products.filter(p => ids.includes(p.id))) {
      for (const file of [...row.inputs, ...row.outputs]) {
        if (!file.includes('*')) put(file, '');
      }
    }
    // Use the real dependency hashes with tiny, deterministic generators.
    const write = "import { writeFileSync as put } from 'node:fs';\n";
    put('scripts/extract-localization.mjs', write +
      "put('src/localization/catalogs/en-US.generated.json', '{}');put('src/localization/catalogs/readiness.generated.js', 'ready');");
    put('scripts/lib/eventSurfaceCensus.mjs', "export function renderForwardSetModule() { return 'events'; }");
    put('scripts/gen-game-graph-waves.mjs', write +
      "put('src/ui/gameGraphWaves.js','// <generated:waves>new imports// </generated:waves>');put('src/ui/gameGraphModules.js','list');");
    const page = text => '<title>Play</title><!-- modulepreload:registry:begin -->' + text + '<!-- modulepreload:registry:end -->';
    put('index.html', page('before'));
    put('scripts/sync-modulepreload.mjs', write + "put('index.html'," + JSON.stringify(page('after')) + ");");
    const run = freshIn(tmp, '--write', only);
    assert.equal(run.status, 0, run.stderr);
    const clean = freshIn(tmp, '--check', only);
    assert.equal(clean.status, 0, clean.stderr);
    put('index.html', page('after').replace('Play', 'Resume'));
    assert.equal(freshIn(tmp, '--check', '--only=localization').status, 1, 'authored copy still invalidates');
    put('src/localization/catalogs/readiness.generated.js', 'edited');
    assert.equal(freshIn(tmp, '--check', '--only=event-surface').status, 1, 'generated source still invalidates downstream');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('source overlays isolate edits, additions and deletions and detect races', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'sf-fresh-own-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const work = join(tmp, 'work'), out = join(tmp, 'out');
  for (const root of [work, out]) {
    mkdirSync(join(root, 'src'), { recursive: true });
    for (const name of ['mine.js', 'other.js']) writeFileSync(join(root, 'src', name), root);
  }
  writeFileSync(join(work, 'src/new.js'), 'new');
  writeFileSync(join(out, 'src/old.js'), 'old');
  const verify = overlaySources(work, out, ['src/mine.js', 'src/new.js', 'src/old.js']);
  const files = globSync('src/*.js', { cwd: out }).sort();
  assert.deepEqual(files.map(path => readFileSync(join(out, path), 'utf8')), [work, 'new', out]);
  verify();
  writeFileSync(join(work, 'src/new.js'), 'later');
  assert.throws(verify, /changed during rebuild/);
  assert.throws(() => overlaySources(work, out, ['src/../../mine.js']), /exact source/);
});

test('a committed export preserves a different concurrent file or manifest record', () => {
  const old = { inputs: 'a', outputs: '1' }, next = { inputs: 'b', outputs: '2' };
  checkGeneratedUpdate('catalog', old, { ...old }, next);
  checkGeneratedUpdate('catalog', old, { ...next }, next);
  assert.throws(() => checkGeneratedUpdate('catalog', old, { ...old, inputs: 'c' }, next), /catalog/);
  assert.throws(() => checkGeneratedUpdate('index.html', 'old', 'edited', 'built'), /index.html/);
  assert.throws(() => checkGeneratedUpdate('new.js', null, 'created', 'built'), /new.js/);
  assert.throws(() => checkGeneratedUpdate('deleted.js', 'old', null, 'built'), /deleted.js/);
  const base = { catalog: old, graph: old };
  const late = { inputs: 'c', outputs: '3' };
  assert.deepEqual(mergeGeneratedRows(base, { ...base, graph: late }, { catalog: next }), { graph: late, catalog: next });
  assert.throws(() => mergeGeneratedRows(base, { ...base, catalog: late }, { catalog: next }), /catalog/);
});

test('every declared output exists', () => {
  for (const row of products) {
    for (const pattern of row.outputs) {
      const found = globSync(pattern, { cwd: ROOT });
      assert.ok(found.length > 0, `${row.id}: declared output ${pattern} matches nothing`);
      if (!pattern.includes('*')) {
        assert.ok(existsSync(join(ROOT, pattern)), `${row.id}: declared output ${pattern} is missing`);
      }
    }
    assert.ok(row.inputs.length > 0, `${row.id}: no declared inputs`);
  }
});

test('the loading shader table goes stale when a shader or a material changes, and not for an ordinary edit', () => {
  const owners = products.filter(row => row.outputs.includes('src/render/flightPrograms.generated.js'));
  assert.deepEqual(owners.map(row => row.id), ['archetypes'], 'one generator writes the table');
  assert.ok(owners[0].generator && owners[0].shaders.includes('src/render/**/*.js'));
  assert.ok(owners[0].inputs.includes('src/render/contentManifest.js'), 'procedural admissions also change the name table');
  const pad = Array.from({ length: 12 }, (_, i) => `const n${i} = ${i};`).join('\n');
  const source = `${pad}\nconst FRAG = 'void main(){\\n' +\nuniform vec3 uTint;\n  k += 0.3;\n${pad}\nconst m = new THREE.MeshBasicMaterial({ color: 1 });\n`;
  const base = shaderText(source);
  assert.equal(shaderText(source.replace('const n0 = 0', 'const n0 = 9')), base);
  assert.notEqual(shaderText(source.replace('0.3', '0.4')), base, 'plain arithmetic inside a shader counts');
  assert.notEqual(shaderText(source.replace('MeshBasicMaterial', 'MeshLambertMaterial')), base);
});

test('title hint regeneration leaves the graph fresh but an import map change invalidates it', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const hint = html.replace('<!-- modulepreload:registry:begin -->', '$&\n<link rel="modulepreload" href="./next.js" />');
  const map = html.replace('"three":', '"three-alternate":');
  assert.notEqual(hint, html);
  assert.equal(graphDocumentInput(hint), graphDocumentInput(html));
  assert.notEqual(graphDocumentInput(map), graphDocumentInput(html));
});

test('regenerating wave imports leaves event discovery fresh but editing the loader invalidates it', () => {
  const source = '// <generated:waves>\nimport("./first.js");\n// </generated:waves>\non("game:new", launch);'
  const next = source.replace('// <generated:waves>', '$&\nimport("./another.js");');
  assert.notEqual(next, source);
  assert.equal(eventSurfaceInput(next), eventSurfaceInput(source));
  assert.notEqual(eventSurfaceInput(source.replace('game:new', 'game:changed')), eventSurfaceInput(source));
});
