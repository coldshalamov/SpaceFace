import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { collectSelectable } from '../src/combat/targetSelect.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { BotInputBridge } from '../src/testing/bots/harness.js';

const root = resolve(import.meta.dirname, '..');
const fixture = join(root, 'test/fixtures/landing-profile');

test('Continue and F9 restore the Helios flight with a course, a Tab lock and a working rope', async t => {
  const manifest = JSON.parse(await readFile(join(fixture, 'manifest.json'), 'utf8'));
  assert.equal(manifest.saveVersion, CURRENT_VERSION);
  const { request } = createSaveFileHost(fixture);
  const store = createSaveFileStore(call => {
    assert.ok(['campaignIds', 'list', 'read'].includes(call.op), 'fixture must stay read-only');
    return request(call);
  });
  const settings = await store.profile().read('settings');
  const defaults = JSON.parse(new TextDecoder().decode(settings.payload)).settings;
  assert.equal(defaults.gameplay.gameSpeed, 1);
  const host = await createSimTestHost({ boot: null });
  t.after(() => host.dispose());
  const { state, registry, bus } = host;
  const save = registry.get('save');
  save.helpers.saveFileStore = store;
  let committed;
  bus.on('save:restoreCommitted', receipt => { committed = receipt; });
  for (const [slot, fileSlot] of [['latest', 'auto'], ['quick', 'quick']]) {
    const entry = await store.campaign(manifest.campaignId).read(fileSlot);
    const raw = new TextDecoder().decode(entry.payload);
    assert.doesNotMatch(raw, /behaviour-lock|simhost-reload|ghost:ordinary|adv-sector-traffic|__SPACEFACE_DEV__|testOnly/);
    assert.equal(JSON.parse(raw).slot, fileSlot);
    committed = null;
    const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: slot, op: 'saveLoad', args: { slot } });
    const ack = reply.rpcAcks.find(row => row.id === slot);
    assert.ok(ack?.result?.ok, JSON.stringify(ack));
    assert.equal(committed?.fileSlot, fileSlot);
    assert.equal(committed.campaignId, manifest.campaignId);
    assert.equal(state.tick, manifest.tick);
    assert.equal(state.meta.seed, manifest.seed);
    await host.send(0, { kind: 'rpc', id: 'prep', op: 'physicsPrep', args: { backend: 'rapier-dynamic' } });
    await host.send(0, { kind: 'mode', mode: 'flight' });
    assert.equal(state.physicsRuntime?.diagnostics?.sg02Ready, true);
    assert.ok(state.entities.get(state.playerId)?.alive && !state.ui.dockedStationId);
    assert.equal(state.nav.waypoint?.kind, 'nav');
    assert.equal(state.nav.autopilot.active, false);
    assert.ok(Number.isFinite(state.nav.waypoint?.pos?.x) && Number.isFinite(state.nav.waypoint.pos.z));
    assert.ok(collectSelectable(state, 'hostile').length, 'hostile in lock range');
    const bridge = new BotInputBridge({ state, getSystem: name => registry.get(name) });
    bridge.apply({ keys: new Set(['Tab']) });
    await host.step(1);
    assert.equal(state.player.targetKind, 'hostile');
    const rock = collectSelectable(state, 'object').find(({ e }) => e.type === 'asteroid')?.e;
    assert.ok(rock, 'a rock to aim at');
    bridge.apply({ aim: rock.pos });
    await host.step(1);
    bridge.pressOneShot('KeyF');
    bridge.apply({ aim: rock.pos });
    await host.step(2);
    assert.ok(state.player.tether?.active, 'F attached the rope');
  }
});

test('a save-version bump fails the fresh check and names the profile repair', () => {
  // Copy the landing-profile row into a temp tree and bump the version on disk there.
  // No shared source or fixture writes.
  const tmp = mkdtempSync(join(tmpdir(), 'sf-landing-fresh-'));
  try {
    for (const rel of ['scripts/fresh.mjs', 'scripts/fresh-manifest.json', 'src/data/saveVersion.js',
      'src/save/store/sfsCodec.js', 'scripts/make-landing-profile.mjs',
      'test/fixtures/landing-profile/manifest.json',
      'test/fixtures/landing-profile/campaigns/helios/auto.sfs',
      'test/fixtures/landing-profile/campaigns/helios/quick.sfs',
      'test/fixtures/landing-profile/profile/settings.sfs']) {
      const from = join(root, rel);
      assert.ok(existsSync(from), rel + ' must exist to copy');
      mkdirSync(join(tmp, ...rel.split('/').slice(0, -1)), { recursive: true });
      copyFileSync(from, join(tmp, rel));
    }
    const versionPath = join(tmp, 'src/data/saveVersion.js');
    const bumped = readFileSync(versionPath, 'utf8')
      .replace(/CURRENT_VERSION\s*=\s*\d+/, 'CURRENT_VERSION = ' + (CURRENT_VERSION + 1));
    assert.notEqual(bumped, readFileSync(versionPath, 'utf8'), 'temp copy must actually bump the version');
    writeFileSync(versionPath, bumped);
    const result = spawnSync(process.execPath, ['scripts/fresh.mjs', '--check', '--only=landing-profile'], {
      cwd: tmp, windowsHide: true, encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /\[fresh\] landing-profile \(/);
    assert.match(result.stderr, /node scripts\/fresh\.mjs --write --only=landing-profile/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
