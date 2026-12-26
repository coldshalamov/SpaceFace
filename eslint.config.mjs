// `npm run lint`. Only rules whose failure means broken behaviour or a broken boundary; no style rules.
import globals from 'globals';

const shared = {
  // Build-time defines, and the Node names that shared modules read behind a `typeof` guard.
  __SPACEFACE_DEV__: 'readonly',
  __SPACEFACE_PRODUCTION__: 'readonly',
  __SPACEFACE_RELEASE_BASE__: 'readonly',
  process: 'readonly',
  Buffer: 'readonly',
};

const bugs = {
  'no-undef': 'error',
  'no-const-assign': 'error',
  'no-import-assign': 'error',
  'no-func-assign': 'error',
  'no-class-assign': 'error',
  'no-dupe-args': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-class-members': 'error',
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-self-assign': 'error',
  'no-unreachable': 'error',
  'no-unsafe-negation': 'error',
  'no-loss-of-precision': 'error',
  'no-this-before-super': 'error',
  'constructor-super': 'error',
  'getter-return': 'error',
  'no-setter-return': 'error',
  'valid-typeof': 'error',
  'use-isnan': 'error',
};

// Simulation code that already breaks a boundary below. The list only shrinks: fix the file and
// delete its line. Never add one.
const IMPORTS_PRESENTATION = [
  'src/ai/core/brain.js', 'src/systems/aiPorts.js', 'src/systems/barkDirector.js', 'src/systems/economy.js',
  'src/systems/faction_choir.js', 'src/systems/missions.js', 'src/systems/mobile/instrument.js',
  'src/systems/mobile/view.js', 'src/systems/mobile/wheel.js', 'src/systems/onboarding.js',
  'src/systems/presentationOrchestrator.js', 'src/systems/scanner.js', 'src/systems/stationSideEventDirector.js',
  'src/systems/tetherAcquisition.js', 'src/systems/traffic.js', 'src/systems/world.js',
];
// These run on the page, not in the worker, or only time-stamp diagnostics.
const PAGE_SIDE = [
  'src/systems/achievements.js', 'src/systems/devSectorJump.js', 'src/systems/gamepad.js',
  'src/systems/mobile/laneTouchSurface.js', 'src/systems/mobile/view.js', 'src/systems/telemetry.js',
  'src/systems/touch.js', 'src/sim/runtime/simRealm.js',
];

export default [
  // `eslint .` must not walk the local piles (.dev alone held a million files) or the asset tree.
  { ignores: [
    '.dev/**', '.devshots/**', '.worktrees/**', '.campaign/**', '.vercel/**', '.tmp*/**', 'scratch/**',
    'agent-tools/**', 'assets/**', 'build/**', 'dist/**', 'vendor/**',
  ] },
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['src/**/*.{js,mjs}', 'server.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser, ...globals.worker, ...shared } },
    rules: bugs,
  },
  {
    files: ['src/audio/*Worklet*.js'],
    languageOptions: { globals: { ...globals.audioWorklet } },
  },
  {
    files: ['electron/**/*.{js,cjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: bugs,
  },
  {
    // Simulation is deterministic and headless: it draws nothing, has no page and reads no wall clock.
    files: ['src/systems/**/*.js', 'src/combat/**/*.js', 'src/ai/**/*.js', 'src/sim/**/*.js'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [
        { group: ['three', 'three/*'], message: 'Simulation code does not use Three.js; send an event to the renderer.' },
        { group: ['**/render/**', '**/ui/**'], message: 'Simulation code does not import presentation code; send an event.' },
      ] }],
      'no-restricted-properties': ['error',
        { object: 'Math', property: 'random', message: 'Use state.rng so replays match.' },
        { object: 'Date', property: 'now', message: 'Use state.simTime so replays match.' },
      ],
      'no-restricted-globals': ['error',
        { name: 'document', message: 'Simulation runs in a worker with no page; send an event.' },
        { name: 'window', message: 'Simulation runs in a worker with no page; send an event.' },
      ],
    },
  },
  { files: IMPORTS_PRESENTATION, rules: { 'no-restricted-imports': 'off' } },
  { files: PAGE_SIDE, rules: { 'no-restricted-properties': 'off', 'no-restricted-globals': 'off' } },
];
