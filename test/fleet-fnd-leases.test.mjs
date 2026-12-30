import assert from 'node:assert/strict';
import test from 'node:test';
import {
  packetChangesPaths, parsePacketChanges, pathsOverlap, reservations,
} from '../plans/first-hour/fh2-status.mjs';

test('parsePacketChanges reads a realistic fnd-packet Changes line and ignores its prose tail', () => {
  const text = [
    '# FND-DEMO · BUILD: demo',
    '',
    'Budget: 90 minutes',
    'Changes: `src/a.js`, scripts/b.mjs (moved caller, also imports src/ui), src (each module in the GATE-4 orphan baseline outside src/ui, src/audio), test/ (pure-text files on the testsReadingSource list), package.json, .devshots/lock/demo/x.js; plus the focused tests for them and the owning docs/systems page.',
    'Number: node scripts/check-demo.mjs',
  ].join('\n');
  assert.deepEqual(parsePacketChanges(text), [
    'src/a.js', 'scripts/b.mjs', 'src', 'test', 'package.json',
  ]);
  assert.deepEqual(parsePacketChanges('no Changes line here'), []);
});

test('a job whose packet Changes line names a file its row omits is held by a running job packet naming that file', () => {
  const packets = new Map([
    ['design/program/fleet/packets/FND-RUN-1.md',
      '# FND-RUN-1\n\nChanges: src/run-own.js, scripts/shared-caller.mjs; plus the focused tests.\nNumber: demo\n'],
    ['design/program/fleet/packets/FND-WAIT-1.md',
      '# FND-WAIT-1\n\nChanges: test/wait.test.mjs, `scripts/shared-caller.mjs`; plus the focused tests.\nNumber: demo\n'],
  ]);
  const readPacket = (rel) => packets.get(rel) ?? null;
  const running = { id: 'RUN-1', files: ['src/run-own.js'], serialOn: [] };
  const candidate = { id: 'WAIT-1', files: ['test/wait.test.mjs'], serialOn: [] };

  // Both rows omit the shared caller file; only their packets' Changes lines name it.
  assert.equal(running.files.includes('scripts/shared-caller.mjs'), false);
  assert.equal(candidate.files.includes('scripts/shared-caller.mjs'), false);

  const runningLease = reservations(running, {
    packetPaths: packetChangesPaths(running, { readPacket }), dirtyFiles: [], narrowFolders: true,
  });
  const candidateLease = reservations(candidate, {
    packetPaths: packetChangesPaths(candidate, { readPacket }), dirtyFiles: [], narrowFolders: false,
  });
  assert.ok(runningLease.includes('scripts/shared-caller.mjs'));
  assert.ok(candidateLease.includes('scripts/shared-caller.mjs'));

  const clash = candidateLease.find((p) => runningLease.some((l) => pathsOverlap(p, l)));
  assert.equal(clash, 'scripts/shared-caller.mjs',
    'candidate is held while the running job packet leases the shared file');
});

test('a packet adds the paths its row files omit, and a wide row folder still narrows', () => {
  // GATE-17 as its row and its packet named them. Packets stay on one machine, so the line is written here.
  const row = { id: 'GATE-17', serialOn: ['package.json'], files: [
    'test/feel-bars-contract.test.mjs', 'test/feel-bars.test.mjs',
    'test/mission-log-counterweight-abandon-copy.test.mjs', 'scripts/check-asteroid-motion.mjs',
    'scripts/check-vision-assertions.mjs', 'scripts/check-perf-budget-contract.mjs',
    'scripts/check-render-hotpath-contract.mjs', 'package.json',
    'test/ (pure-text files on the testsReadingSource list)', 'design/overhaul/15_RED_TESTS.txt',
  ] };
  const readPacket = (rel) => (rel === 'design/program/fleet/packets/FND-GATE-17.md'
    ? 'Changes: test/feel-bars.test.mjs, package.json, test/ (pure-text files on the testsReadingSource list), scripts/engine/ratchets.json, scripts/lib/m6PlatformMatrix.mjs; plus the focused tests for them.\n'
    : null);
  const packetPaths = packetChangesPaths(row, { readPacket });
  assert.ok(packetPaths.includes('scripts/engine/ratchets.json'));
  assert.ok(packetPaths.includes('scripts/lib/m6PlatformMatrix.mjs'));
  const rowPaths = row.files.map((p) => p.replace(/\s*\(.*$/, '').replace(/\/+$/, ''));
  assert.equal(rowPaths.includes('scripts/engine/ratchets.json'), false,
    'the packet path is omitted from the row files list');

  // Narrowing a running GATE-17: packet named files stay leased, the wide test/ row entry does not.
  const lease = reservations(row, { packetPaths, dirtyFiles: [], narrowFolders: true });
  assert.ok(lease.includes('scripts/engine/ratchets.json'));
  assert.ok(lease.includes('scripts/lib/m6PlatformMatrix.mjs'));
  assert.ok(lease.includes('package.json'), 'exact clean row file stays leased');
  assert.equal(lease.includes('test'), false, 'wide test folder narrows when no test file is dirty');
});

test('a running row holding src/test leases only its dirty files, exact files and packet files', () => {
  const job = { id: 'STRUCT-32', files: ['src', 'test', 'package.json'], serialOn: [] };
  const dirtyFiles = ['src/changed.js', 'test/changed.test.mjs', 'docs/other.md'];
  const runningLease = reservations(job, {
    packetPaths: ['scripts/caller.mjs'], dirtyFiles, narrowFolders: true,
  });
  assert.deepEqual(runningLease, [
    'src/changed.js', 'test/changed.test.mjs', 'package.json', 'scripts/caller.mjs',
  ]);
  for (const whole of ['src', 'test', 'docs/other.md']) {
    assert.equal(runningLease.includes(whole), false, `running narrow lease must not hold ${whole}`);
  }

  const candidateLease = reservations(job, {
    packetPaths: ['scripts/caller.mjs'], dirtyFiles, narrowFolders: false,
  });
  assert.deepEqual(candidateLease, ['src', 'test', 'package.json', 'scripts/caller.mjs']);
  assert.equal(candidateLease.includes('src/changed.js'), false);
  assert.equal(candidateLease.includes('docs/other.md'), false);
});

test('parenthetical folder notes and trailing slashes normalize before narrowing', () => {
  const job = {
    id: 'STRUCT-32',
    files: [
      'src (each module in the GATE-4 orphan baseline outside src/ui, src/audio)',
      'test/ (pure-text files on the testsReadingSource list)',
    ],
    serialOn: [],
  };
  assert.deepEqual(
    reservations(job, { dirtyFiles: ['src/a.js', 'test/a.test.mjs'], narrowFolders: true }),
    ['src/a.js', 'test/a.test.mjs'],
  );
  assert.deepEqual(
    reservations(job, { dirtyFiles: [], narrowFolders: false }),
    ['src', 'test'],
  );
});

test('running narrows a wide folder from packet Changes but still leases exact packet files', () => {
  const job = { id: 'RUN-2', files: ['src/own.js'], serialOn: [] };
  assert.deepEqual(reservations(job, {
    packetPaths: ['test/', 'scripts/caller.mjs'],
    dirtyFiles: ['test/changed.test.mjs'],
    narrowFolders: true,
  }), ['src/own.js', 'test/changed.test.mjs', 'scripts/caller.mjs']);
});

test('packetChangesPaths looks up the row packetId path, else FND-<id>.md', () => {
  const seen = [];
  const readPacket = (rel) => {
    seen.push(rel);
    return rel === 'design/program/fleet/packets/LOAD-1.md' ? 'Changes: src/a.js; plus tests\n' : null;
  };
  assert.deepEqual(packetChangesPaths({ id: 'load-1', packetId: 'LOAD-1' }, { readPacket }), ['src/a.js']);
  assert.equal(seen[0], 'design/program/fleet/packets/LOAD-1.md');

  const seenFallback = [];
  const readFallback = (rel) => {
    seenFallback.push(rel);
    return rel === 'design/program/fleet/packets/FND-X-1.md' ? 'Changes: test/x.test.mjs\n' : null;
  };
  assert.deepEqual(packetChangesPaths({ id: 'X-1' }, { readPacket: readFallback }), ['test/x.test.mjs']);
  assert.deepEqual(seenFallback, ['design/program/fleet/packets/FND-X-1.md']);
  assert.deepEqual(packetChangesPaths({ id: 'MISSING' }, { readPacket: () => null }), []);
  assert.deepEqual(packetChangesPaths(null, { readPacket: () => null }), []);
});

test('pathsOverlap matches folders as path prefixes after normalization', () => {
  assert.equal(pathsOverlap('src', 'src/systems/world.js'), true);
  assert.equal(pathsOverlap('src/systems/world.js', 'src'), true);
  assert.equal(pathsOverlap('test/', 'test/feel-bars.test.mjs'), true);
  assert.equal(pathsOverlap('src\\systems\\world.js', './src/systems/world.js/'), true);
  assert.equal(pathsOverlap('src/a.js', 'src/ab.js'), false);
  assert.equal(pathsOverlap('src/systems', 'src/systems2/x.js'), false);
});
