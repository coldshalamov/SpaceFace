import test from 'node:test';
import assert from 'node:assert/strict';

import { fieldHud } from '../src/ui/fieldHud.js';
import { massSeedHud } from '../src/ui/massSeedHud.js';
import { planetHud } from '../src/ui/planetHud.js';
import { fakeDocument } from './helpers/flightHudDocument.mjs';

test('stable physics HUD states do not rewrite DOM attributes every frame', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  try {
    const cases = [
      {
        name: 'Field',
        prototype: fieldHud,
        state: {
          mode: 'flight',
          ui: { docked: false },
          simTime: 1,
          fields: {
            active: [{ kind: 'well', engaged: false, expireAt: 8 }],
            cooldowns: {},
            lastDenial: null,
          },
        },
      },
      {
        name: 'Planet',
        prototype: planetHud,
        state: {
          mode: 'flight',
          ui: { docked: false },
          planet: {
            active: true,
            player: { region: 'skim', stage: null, heat: 0.2, collectorOn: false },
          },
        },
      },
      {
        name: 'Mass Seed',
        prototype: massSeedHud,
        state: {
          mode: 'flight',
          ui: { docked: false },
          settings: { video: { motionReduce: false }, accessibility: {} },
          simTime: 1,
          playerId: 'player',
          player: { massSeed: { cooldownUntil: 0 } },
          entities: new Map(),
          massSeed: { phase: 'active', expireAt: 8 },
        },
      },
    ];

    for (const entry of cases) {
      const hud = Object.create(entry.prototype);
      hud.init({ state: entry.state, helpers: {} });
      hud.update(1 / 60, entry.state);
      const writes = trackDomWriteCalls([hud._dom.root, hud._dom.pill]);
      hud.update(1 / 60, entry.state);
      assert.equal(writes.count(), 0,
        `${entry.name} HUD must not rewrite stable styles, classes, or attributes`);
      hud.destroy();
    }
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

function trackDomWriteCalls(nodes) {
  let calls = 0;
  for (const node of nodes) {
    node.style = new Proxy(node.style, {
      set(target, name, value) {
        calls += 1;
        target[name] = value;
        return true;
      },
    });
    const setAttribute = node.setAttribute.bind(node);
    node.setAttribute = (...args) => {
      calls += 1;
      return setAttribute(...args);
    };
    const toggle = node.classList.toggle.bind(node.classList);
    node.classList.toggle = (...args) => {
      calls += 1;
      return toggle(...args);
    };
  }
  return { count: () => calls };
}
