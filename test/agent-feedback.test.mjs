import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  AGENT_FEEDBACK_HOTKEY,
  collectAgentTelemetrySnapshot,
  enrichAnnotationsWithWorld,
  matchesAgentFeedbackHotkey,
  projectScreenPointToWorld,
  screenToNdc,
} from '../src/ui/agentFeedback.js';
import {
  shouldFreezeFlightSubmit,
  shouldSkipFullTickSystems,
} from '../src/core/presentationFreeze.js';

const require = createRequire(import.meta.url);
const { createGameServer } = require('../scripts/lib/gameServer.cjs');

const ONE_PIXEL_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+f0kAAAAASUVORK5CYII=';
const ONE_PIXEL_PNG_BUF = Buffer.from(ONE_PIXEL_PNG_B64, 'base64');
const ONE_PIXEL_PNG_URL = `data:image/png;base64,${ONE_PIXEL_PNG_B64}`;

function request(port, { urlPath, method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method,
      headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

async function listenServer(t, opts) {
  const server = createGameServer(opts);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return server.address().port;
}

test('matchesAgentFeedbackHotkey matches bare ] outside text entry only', () => {
  assert.equal(AGENT_FEEDBACK_HOTKEY.code, 'BracketRight');
  assert.equal(matchesAgentFeedbackHotkey({ code: 'BracketRight', key: ']', target: null }), true);
  assert.equal(matchesAgentFeedbackHotkey({ code: 'BracketRight', key: ']', repeat: true, target: null }), false);
  assert.equal(matchesAgentFeedbackHotkey({ code: 'BracketRight', key: ']', ctrlKey: true, target: null }), false);
  assert.equal(matchesAgentFeedbackHotkey({ code: 'BracketRight', key: ']', shiftKey: true, target: null }), false);
  assert.equal(matchesAgentFeedbackHotkey({ code: 'KeyP', key: 'p', target: null }), false);
  const inputTarget = { closest: (sel) => (sel.includes('input') ? {} : null) };
  assert.equal(matchesAgentFeedbackHotkey({ code: 'BracketRight', key: ']', target: inputTarget }), false);
});

test('screenToNdc and projectScreenPointToWorld map screen points to world XZ', () => {
  assert.deepEqual(screenToNdc(640, 360, 1280, 720), { x: 0, y: 0 });
  assert.deepEqual(screenToNdc(0, 0, 1280, 720), { x: -1, y: 1 });

  const helpers = {
    raycastToPlane: (ndc) => ({ x: 1000 + ndc.x * 500, z: 2000 - ndc.y * 300 }),
  };
  const world = projectScreenPointToWorld(960, 180, { width: 1280, height: 720 }, helpers);
  assert.deepEqual(world, { x: 1250, z: 1850 });
});

test('presentationFreeze freezes flight submit and sim ticks while agentFeedbackActive is true', () => {
  const state = { mode: 'flight', ui: { docked: false, screenStack: [], agentFeedbackActive: false } };
  assert.equal(shouldFreezeFlightSubmit(state), false);
  assert.equal(shouldSkipFullTickSystems(state), false);

  state.ui.agentFeedbackActive = true;
  assert.equal(shouldFreezeFlightSubmit(state), true);
  assert.equal(shouldSkipFullTickSystems(state), true);

  state.ui.agentFeedbackActive = false;
  assert.equal(shouldFreezeFlightSubmit(state), false);
  assert.equal(shouldSkipFullTickSystems(state), false);
});

test('collectAgentTelemetrySnapshot and enrichAnnotationsWithWorld capture full context', () => {
  const entities = new Map([
    [1, { id: 1, type: 'player', defId: 'ship_starter', name: 'Player', pos: { x: 100, z: 200 }, vel: { x: 12, z: -5 }, rot: 0.4, hp: 90, maxHp: 100 }],
    [2, { id: 2, type: 'ship', defId: 'raider_s1', factionId: 'pirates', name: 'Scavenger', pos: { x: 340, z: 140 }, vel: { x: 0, z: 0 }, hp: 40, maxHp: 60 }],
  ]);
  const state = {
    mode: 'flight',
    tick: 1200,
    simTime: 20,
    days: 1,
    timeScale: 1,
    playerId: 1,
    entities,
    player: { credits: 4500, bounty: 0, heat: 0, targetId: 2 },
    fuel: { current: 82 },
    camera: { tilt: 60, zoom: 144, obj: { position: { x: 100, y: 144, z: 260 }, fov: 50 } },
    bounds: { radius: 2600, hardRadius: 3000, center: { x: 0, z: 0 } },
    world: {
      currentSectorId: 'helios_prime',
      coordinateSchema: 'global_v1',
      frameOrigin: { x: 0, z: 0 },
      sectors: { helios_prime: { name: 'Helios Prime' } },
      activeSector: {
        stations: [{ id: 'helios_station', name: 'Helios Station', pos: { x: 500, z: 100 } }],
        gates: [],
        fields: [],
        hazards: [],
        pois: [],
      },
    },
    ui: { screenStack: [], docked: false },
    missions: { active: [{ id: 'm1', type: 'bounty_hunt', title: 'Clear Scavenger' }] },
    settings: { gameplay: { controlScheme: 'helm-assist' }, video: { fov: 50 } },
  };
  const helpers = {
    worldToScreen: (v) => ({ x: 640 + (v.x - 100), y: 360 + (v.z - 200), onScreen: true, behind: false }),
    raycastToPlane: (ndc) => ({ x: 100 + ndc.x * 640, z: 200 - ndc.y * 360 }),
  };
  const ctx = {
    state,
    helpers,
    simLane: 'worker',
    telemetry: { getRecentEvents: () => [{ simTime: 19.5, type: 'combat:damage', data: { amount: 15 } }] },
  };

  const snap = collectAgentTelemetrySnapshot(ctx, {
    viewport: { width: 1280, height: 720, dpr: 1 },
    timeScaleBeforeFreeze: 1,
    passiveEvents: [{ simTime: 19.8, type: 'alert', data: { text: 'Contact' } }],
    recentConsole: [{ level: 'warn', text: 'test warning' }],
  });

  assert.equal(snap.sector.id, 'helios_prime');
  assert.equal(snap.player.pos.x, 100);
  assert.equal(snap.visibleEntities.length, 2);
  assert.ok(snap.codePointers.includes('src/data/sectors.js'));
  assert.equal(snap.recentEvents.length, 2);

  const enriched = enrichAnnotationsWithWorld({
    notes: [{ x: 880, y: 300, text: 'Put a planet right here' }],
    strokes: [{ points: [{ x: 860, y: 280 }, { x: 900, y: 320 }] }],
  }, snap, helpers);

  assert.equal(enriched.notes.length, 1);
  assert.deepEqual(enriched.notes[0].world, { x: 340, z: 140 });
  assert.equal(enriched.notes[0].nearestEntities[0].id, 2);
  assert.equal(enriched.notes[0].nearestFeatures[0].id, 'helios_station');
  assert.equal(enriched.strokes.length, 1);
  assert.deepEqual(enriched.strokes[0].centerWorld, { x: 340, z: 140 });
});

test('gameServer exposes dev capture and save endpoints only when devDiagnostics is enabled', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'spaceface-af-server-'));
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>SpaceFace</title>');
  t.after(() => rm(root, { recursive: true, force: true }));

  const devPort = await listenServer(t, {
    root,
    async: true,
    devDiagnostics: true,
    devCapturePage: async () => ONE_PIXEL_PNG_BUF,
  });

  const blockedCapture = await request(devPort, {
    urlPath: '/__agent_feedback/capture',
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(blockedCapture.status, 403);

  const okCapture = await request(devPort, {
    urlPath: '/__agent_feedback/capture',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(okCapture.status, 200);
  const capJson = JSON.parse(okCapture.body);
  assert.equal(capJson.ok, true);
  assert.equal(capJson.source, 'electron-capturePage');
  assert.equal(capJson.dataUrl, ONE_PIXEL_PNG_URL);

  const savePayload = {
    kind: 'feature',
    summary: 'Add planet near Helios',
    annotatedPngDataUrl: ONE_PIXEL_PNG_URL,
    annotations: {
      notes: [{
        index: 1,
        text: 'hey we should have a planet right here',
        x: 640,
        y: 360,
        nx: 0.5,
        ny: 0.5,
        world: { x: 420, z: -180 },
        fromPlayer: { dx: 320, dz: -380, distance: 496.8, bearingDeg: 40.1 },
        nearestEntities: [{ id: 2, type: 'ship', name: 'Scavenger', pos: { x: 340, z: 140 }, distanceWorld: 329.8 }],
        nearestFeatures: [{ kind: 'station', id: 'helios_station', name: 'Helios Station', distanceWorld: 291.2 }],
      }],
      strokes: [],
    },
    telemetry: {
      capturedAt: '2026-11-25T23:50:00.000Z',
      mode: 'flight',
      sim: { tick: 1200, simTime: 20, simLane: 'worker', timeScaleBeforeFreeze: 1 },
      ui: { screenStack: [], activeScreen: null, docked: false },
      sector: { id: 'helios_prime', name: 'Helios Prime', coordinateSchema: 'global_v1' },
      player: { entityId: 1, defId: 'ship_starter', pos: { x: 100, z: 200 }, speed: 13 },
      codePointers: ['src/data/sectors.js', 'src/data/authoredPlaces.js'],
      recentEvents: [{ simTime: 19.8, type: 'alert', data: { text: 'Contact' } }],
    },
  };

  const okSave = await request(devPort, {
    urlPath: '/__agent_feedback/save',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(savePayload),
  });
  assert.equal(okSave.status, 200);
  const saveJson = JSON.parse(okSave.body);
  assert.equal(saveJson.ok, true);
  assert.ok(saveJson.relDir.startsWith('agent-feedback/'));
  assert.equal(existsSync(path.join(root, saveJson.imagePath)), true);
  assert.equal(existsSync(path.join(root, saveJson.telemetryPath)), true);
  assert.equal(existsSync(path.join(root, saveJson.briefPath)), true);
  assert.equal(existsSync(path.join(root, 'agent-feedback', 'latest.png')), true);
  assert.equal(existsSync(path.join(root, 'agent-feedback', 'latest.json')), true);
  assert.equal(existsSync(path.join(root, 'agent-feedback', 'latest.md')), true);
  assert.equal(existsSync(path.join(root, 'agent-feedback', 'index.jsonl')), true);

  const brief = await readFile(path.join(root, saveJson.briefPath), 'utf8');
  assert.match(brief, /hey we should have a planet right here/);
  assert.match(brief, /\(420, -180\)/);
  assert.match(brief, /Scavenger/);
  assert.match(brief, /src\/data\/sectors\.js/);

  const prodPort = await listenServer(t, {
    root,
    async: true,
    devDiagnostics: false,
    devCapturePage: async () => ONE_PIXEL_PNG_BUF,
  });
  const prodCapture = await request(prodPort, { urlPath: '/__agent_feedback/capture', method: 'POST' });
  const prodSave = await request(prodPort, { urlPath: '/__agent_feedback/save', method: 'POST', body: '{}' });
  assert.equal(prodCapture.status, 404);
  assert.equal(prodSave.status, 404);
});
