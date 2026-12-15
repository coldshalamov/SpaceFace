// Run bootEntry's start() with caller-controlled font and game promises, recording every import().
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorkerRestartSession } from '../../src/core/gameStartRecovery.js';
import { presentWorkerRestartFailure } from '../../src/ui/bootStartupFailure.js';

export const BOOT_ENTRY = readFileSync(new URL('../../src/ui/bootEntry.js', import.meta.url), 'utf8');
export const TITLE_CHUNK = './titleEntry.js';
export const INTRO_REMIX = './introSignalRemixBoot.js';

function compileBootEntry() {
  const names = [];
  let body = BOOT_ENTRY.replace(/^import\s*\{([^}]*)\}\s*from\s*'[^']+';[ \t]*\r?\n/gm, (_, list) => {
    for (const name of list.split(',')) if (name.trim()) names.push(name.trim());
    return '';
  });
  assert.doesNotMatch(body, /^import\s/m, 'every static import of bootEntry is stubbed by this harness');
  assert.match(body, /\nvoid start\(\);\s*$/, 'bootEntry still ends by starting itself');
  body = body.replace(/\bimport\(/g, '__import(').replace(/\nvoid start\(\);\s*$/, '\nreturn { start, awaitBootFonts };\n');
  // eslint-disable-next-line no-new-func
  const factory = new Function('__stubs', '__import', 'window', 'document',
    `const { ${names.join(', ')} } = __stubs;\n${body}`);
  return { factory, names };
}

export function bootEntryHarness({ fonts, gameReady = Promise.resolve(true) } = {}) {
  const events = [];
  const imports = [];
  const stubs = {
    createWorkerRestartSession, presentWorkerRestartFailure,
    startBrowserFrameHost: () => ({ stop() {} }),
    bootMark: (name) => events.push(`mark:${name}`),
    getSharedLoadingDriver: () => ({
      report() {}, start() { events.push('ring-start'); }, stop() {}, ready: Promise.resolve(),
    }),
    yieldForBootPaint: async () => { events.push('yield'); },
    getBootVisualizer: () => ({ start() {}, stop() {}, playbackReady: Promise.resolve({ status: 'playing' }) }),
    annotateStartupFailure() {},
    clearStartupRetry: () => events.push('game-graph-loaded'),
    findBrokenModules: async () => [],
    presentStartupFailure: () => { events.push('startup-failure'); return 'failed'; },
    startupProbeHrefs: () => [],
    summarizeStartupError: () => '',
  };
  const { factory, names } = compileBootEntry();
  for (const name of names) assert.ok(name in stubs, `harness stubs bootEntry's import of ${name}`);
  const importModule = (specifier) => {
    imports.push(specifier);
    events.push(`import:${specifier}`);
    if (specifier === TITLE_CHUNK) return Promise.resolve({ mountTitle: async () => { events.push('title-mounted'); return { gameReady }; } });
    if (specifier === INTRO_REMIX) return Promise.resolve({ installIntroSignalRemix() {} });
    return Promise.resolve({});
  };
  const window = { sessionStorage: null, location: { reload() { events.push('reload'); } } };
  const document = { getElementById: () => null, querySelector: () => null, body: null, fonts };
  const { start, awaitBootFonts } = factory(stubs, importModule, window, document);
  return { start, awaitBootFonts, events, imports, document };
}
