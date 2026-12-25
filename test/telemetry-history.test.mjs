import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { installPageProfile } from '../src/save/store/saveFileStore.js';
import { createTelemetry } from '../src/systems/telemetry.js';

test('wrapped telemetry keeps event chronology and the first equal-tick cue', t => {
  const bus = createBus();
  const telemetry = createTelemetry(bus, {});
  t.after(() => telemetry.dispose());
  bus.emit('escalation:seeded', { cause: 'expired', beat: 'raid', seededAt: 0 });
  for (let i = 1; i < 2000; i++) bus.emit('rhythm:phase', { phase: 'travel' });
  bus.emit('escalation:arrived', { cause: 'cargo', beat: 'patrol', arrivedAt: 8 });
  bus.emit('escalation:seeded', { cause: 'work', beat: 'ambush', seededAt: 3 });
  assert.equal(telemetry.getRecentEvents()[0].seq, 2);
  assert.deepEqual(telemetry.getRecentEvents(3).map(e => e.seq), [1999, 2000, 2001]);
  assert.equal(telemetry.getStorySoFar().cause, 'work');

  for (let i = 0; i < 256; i++) bus.emit('ai:telegraph', { entityId: i, tick: 10, kind: 'engine_flare' });
  bus.emit('ai:telegraph', { entityId: 1, tick: 10, kind: 'weapon_charge' });
  bus.emit('player:death', { killerId: 1, tick: 55 });
  assert.equal(telemetry.getSessionStats().deathLog[0].telegraphKind, 'engine_flare');
  telemetry.reset();
  assert.deepEqual(telemetry.getRecentEvents(), []);
  bus.emit('player:death', { killerId: 1, tick: 55 });
  assert.equal(telemetry.getSessionStats().deathLog[0].telegraphed, false);
});

test('telemetry updates one live session, rotates older ones and honors a profile replacement', t => {
  const sessions = Array.from({ length: 25 }, (_, i) => ({ sessionId: String(i) }));
  let raw = JSON.stringify({ schema: 1, sessions });
  const previous = installPageProfile({
    getItem: () => raw,
    setItem: (_, value) => { raw = value; },
  });
  const bus = createBus();
  const telemetry = createTelemetry(bus, {});
  t.after(() => { telemetry.dispose(); installPageProfile(previous); });
  bus.emit('player:death', {});
  bus.emit('player:death', {});
  const saved = JSON.parse(raw).sessions;
  assert.deepEqual(saved.slice(0, -1), sessions.slice(1));
  assert.equal(saved.at(-1).deaths.total, 2);
  raw = JSON.stringify({ schema: 1, sessions: [{ sessionId: 'other' }] });
  bus.emit('player:death', {});
  const active = telemetry.sessionId;
  assert.deepEqual(JSON.parse(raw).sessions.map(s => s.sessionId), ['other', active]);
  telemetry.reset();
  bus.emit('player:death', {});
  assert.deepEqual(JSON.parse(raw).sessions.map(s => s.sessionId), ['other', active, telemetry.sessionId]);
});
