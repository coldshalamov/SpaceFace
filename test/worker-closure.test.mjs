import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Exceptions are shared rules, calculations and receipts. No screen, renderer,
// sound player or asset loader can enter through a new dependency unnoticed.
const shared = new Set([
  'audio/audioActiveSet', 'audio/commissionCues',
  // Both sides need the same projection, permitted effects and chase speeds.
  'render/entityViewSyncBand', 'render/tabletopPolicy', 'render/velocityLanguage', 'render/vfxAccessibility',
  // Launch configuration and event owners that run in the authoritative host.
  'ui/crucibleLaunch', 'ui/sandbox/sandboxSetup', 'ui/voiceArbiter', 'ui/customsPrompt', 'ui/prompts/bulkHaulTag',
  // Save fields, selection rules and plain text used by prompts and missions.
  'ui/sim/missionRecap', 'ui/sim/stableSelection', 'ui/attentionGlass', 'ui/bindings',
  'ui/commodityNames', 'ui/controlPrompts', 'ui/firstHourFelt', 'ui/hudBrackets', 'ui/lineRelation',
  'ui/navigationWaypoint', 'ui/numberFormat', 'ui/objectiveSummary', 'ui/screenMemory',
  'ui/swarmGlass', 'ui/targetKeys',
].map(name => 'src/' + name + '.js'));

test('the source simulation worker boots without browser import maps or graphics factories', async () => {
  // The dev bundle can hide an invalid bare import. Module workers do not inherit
  // the document's import map. Walk static edges even if tree shaking drops them.
  const entry = 'src/core/wholeSimBrowserWorker.js';
  const { metafile: { inputs } } = await build({
    entryPoints: [entry], format: 'esm', packages: 'external', bundle: true,
    metafile: true, write: false, logLevel: 'silent',
  });
  const paths = new Map([[entry, entry]]);
  for (const [file, route] of paths) {
    for (const edge of inputs[file].imports) {
      if (edge.kind === 'dynamic-import' || paths.has(edge.path)) continue;
      const next = route + ' -> ' + edge.path;
      assert.ok(!edge.external, next);
      if (/^src\/(?:audio|render|ui)\//.test(edge.path)) assert.ok(shared.has(edge.path), next);
      assert.ok(!/^(?:scripts|src\/testing)\//.test(edge.path), next);
      assert.ok(!/^src\/(?:systems\/(?:touch|mobile\/(?:bridge|view))|data\/arsenalPresentation)\.js$/.test(edge.path), next);
      paths.set(edge.path, next);
    }
  }
});
