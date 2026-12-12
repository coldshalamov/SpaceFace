import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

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
      if (edge.kind !== 'import-statement' || paths.has(edge.path)) continue;
      const next = route + ' -> ' + edge.path;
      assert.ok(!edge.external, next);
      assert.notEqual(edge.path, 'src/audio/synth.js', next);
      assert.ok(!/^src\/ui\/(?:mapAuthority|chart\/chartInput|uiPrimitives|sectorPostcard|dockDenyBanner|cargoConscience|priceForecast|securityReadout|causeLedger)\.js$/.test(edge.path), next);
      assert.ok(!/^src\/ui\/(?:watchlist|entityResolver|marketDriverPresenter|marketNews|promptDeck|alerts|targetPanel|(?:impoundPay|warrantOffer|moralTrap|wreckChoice|stuckTow)Prompt)\.js$/.test(edge.path), next);
      assert.ok(!/^(?:scripts|src\/testing)\//.test(edge.path), next);
      assert.ok(!/^src\/(?:ui\/(?:masslineHud|hudAttention|stage|orrery\/tokens)|render\/incomingMassCue|render\/(?:assetIndex|residencyManager|feel|cameraDirector|snapshotFence))\.js$/.test(edge.path), next);
      assert.ok(!/^src\/(?:systems\/(?:touch|mobile\/(?:bridge|view))|data\/arsenalPresentation)\.js$/.test(edge.path), next);
      paths.set(edge.path, next);
    }
  }
});
