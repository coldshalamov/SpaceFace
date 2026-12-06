// FH1-DEV-FLAG-BUILD-TIME: the player bundle ships no dev-only code. The bundled build rewrites
// src/core/devMode.js at load time so SF_DEV is the literal `false`, and folds the flag binding
// inside every module that imports it, making the gate a parse-time literal — esbuild's own
// dead-code elimination then removes the dev-gated branches AND their dynamic imports (esbuild
// assigns chunks before DCE, so folding the imported value alone would still ship the dev screen
// chunks). Fast unit tests of both transforms: real repo text in, folded source out. No build runs
// here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { playerDevModeStubSource, foldDevFlagImports, SF_DEV_STUB_DECLARATION } from '../scripts/lib/playerDevModeStub.mjs';

const DEV_MODE_URL = new URL('../src/core/devMode.js', import.meta.url);
const REAL_TEXT = readFileSync(DEV_MODE_URL, 'utf8');

async function importStubbed() {
  const stubbed = playerDevModeStubSource(REAL_TEXT, 'src/core/devMode.js');
  return { stubbed, mod: await import('data:text/javascript;base64,' + Buffer.from(stubbed, 'utf8').toString('base64')) };
}

test('the stub pins SF_DEV to the literal false and keeps every export name', async () => {
  const real = await import(DEV_MODE_URL.href + '?fh1-real-module');
  const { stubbed, mod } = await importStubbed();
  assert.equal(mod.SF_DEV, false, 'SF_DEV reads false in the player build');
  assert.equal(mod.IS_DEV, false, 'IS_DEV stays the alias and reads false');
  assert.deepEqual(Object.keys(mod).sort(), Object.keys(real).sort(),
    'the stubbed module exports exactly the names the real devMode.js exports');
  const askingHost = { location: { search: '?titleLab=1' }, localStorage: { getItem: () => '1' } };
  assert.equal(mod.devSurfacesOpen(askingHost), false,
    'devSurfacesOpen returns false in the player build even with the ask');
  assert.ok(stubbed.includes(SF_DEV_STUB_DECLARATION), 'the declaration is the literal `false` form');
});

test('the stub refuses a devMode.js it does not recognize', () => {
  assert.throws(() => playerDevModeStubSource('export const SF_DEV = true;\n'),
    /SF_DEV/, 'a drifted module must fail the build loudly, not pin a stale stub');
  assert.throws(() => playerDevModeStubSource(''),
    /SF_DEV/, 'an empty module must fail the build loudly');
});

test('the fold removes the flag import and replaces the binding with the literal', () => {
  const uiRootShape = [
    "import { SF_DEV } from '../core/devMode.js';",
    "import { screenBus } from './screens/raceBoard.js';",
    "if (SF_DEV) SCREEN_MODULES.push(",
    "  { path: './screens/sandbox.js', load: () => import('./screens/sandbox.js'), name: 'sandboxScreen' },",
    "  { path: './screens/physicsVenues.js', load: () => import('./screens/physicsVenues.js'), name: 'physicsVenuesScreen' },",
    ");",
  ].join('\n');
  const folded = foldDevFlagImports(uiRootShape, 'src/ui/uiRoot.js');
  assert.ok(!/SF_DEV/.test(folded), 'the flag binding is gone from the folded module');
  assert.ok(!folded.includes('devMode.js'), 'the flag import is gone');
  assert.ok(folded.includes('if (false) SCREEN_MODULES.push('),
    'the gate is a parse-time literal so esbuild removes the branch and its dynamic imports');
  assert.ok(folded.includes("import { screenBus } from './screens/raceBoard.js';"),
    'unrelated imports stay');
});

test('the fold keeps co-imported names and honours aliases', () => {
  const mixed = "import { SF_DEV, devSurfacesOpen } from '../../core/devMode.js';\nexport const open = () => devSurfacesOpen() || SF_DEV;\n";
  const foldedMixed = foldDevFlagImports(mixed, 'src/ui/screens/mainMenu.js');
  assert.ok(foldedMixed.includes("import { devSurfacesOpen } from '../../core/devMode.js';"),
    'the co-imported predicate stays imported');
  assert.ok(foldedMixed.includes('devSurfacesOpen() || false'), 'the flag binding folds to the literal');

  const aliased = "import { IS_DEV as DEV } from '../core/devMode.js';\nexport const out = DEV ? 1 : 2;\n";
  const foldedAliased = foldDevFlagImports(aliased, 'src/localization/sourceText.js');
  assert.ok(!/DEV\b/.test(foldedAliased), 'the aliased local folds too');
  assert.ok(foldedAliased.includes('false ? 1 : 2'), 'the aliased gate folds to the literal');
});

test('a module that does not import the flag passes through byte-for-byte', () => {
  const plain = "import { raceBoardScreen } from './screens/raceBoard.js';\nexport const x = SF_DEVISH;\n";
  assert.equal(foldDevFlagImports(plain, 'elsewhere.js'), plain, 'no devMode import, no rewrite');
  // A false-positive-shaped specifier (a module literally named notdevMode.js) must not fold.
  const near = "import { SF_DEV } from './notdevMode.js';\nexport const y = SF_DEV;\n";
  assert.equal(foldDevFlagImports(near, 'elsewhere.js'), near, 'only the real devMode.js specifier folds');
});

test('the real importers fold to literal gates', () => {
  for (const [file, expectLiteral] of [
    ['src/ui/uiRoot.js', 'if (false)'],
    ['src/ui/screens/mainMenu.js', null],
    ['src/ui/screens/pause.js', null],
    ['src/localization/sourceText.js', null],
  ]) {
    const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const folded = foldDevFlagImports(text, file);
    assert.ok(!/SF_DEV|IS_DEV/.test(folded), `${file}: the flag binding is gone after the fold`);
    assert.ok(!/devMode\.js/.test(folded) || folded.includes('devSurfacesOpen'),
      `${file}: only the devSurfacesOpen import may keep pointing at devMode.js`);
    if (expectLiteral) assert.ok(folded.includes(expectLiteral), `${file}: the gate is a parse-time literal`);
  }
});

test('the bundled build registers the flag plugin for the devMode module', () => {
  const script = readFileSync(new URL('../scripts/build-bundle.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('playerDevModeStubSource'), 'the build imports the stub transform');
  assert.ok(script.includes('foldDevFlagImports'), 'the build imports the importer-side fold');
  assert.ok(script.includes('playerDevFlagPlugin'), 'the build registers the flag plugin');
  assert.ok(script.includes('devMode'), 'the plugin targets the devMode module');
});
