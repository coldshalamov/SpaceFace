import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlertBoard } from '../src/ui/asteroid/alertBoard.js';

function board() {
  const drawn = [];
  const alerts = createAlertBoard((alert) => drawn.push(alert));
  return { alerts, drawn, shown: () => drawn.at(-1)?.kind ?? null };
}

test('a played-out rock still says the claim is unanchored', () => {
  const { alerts, shown } = board();
  alerts.show('depleted', 'Played out');
  alerts.show('unanchored', 'Unanchored');
  assert.equal(shown(), 'unanchored');
  alerts.show('depleted', 'Played out');
  assert.equal(shown(), 'unanchored');
  alerts.clear('unanchored');
  assert.equal(shown(), 'depleted');
  alerts.clear('depleted');
  assert.equal(shown(), null);
});

test('a finished route message runs out and gives the line back', () => {
  const { alerts, shown } = board();
  alerts.show('unanchored', 'Unanchored');
  alerts.show('factory-route', 'Power cable laid.', 'good');
  alerts.tick(5);
  assert.equal(shown(), 'factory-route');
  alerts.tick(1.1);
  assert.equal(shown(), 'unanchored');
});

test('a paid job shows over a full hold, then gives way', () => {
  const { alerts, shown } = board();
  alerts.show('cargo', 'Hold full', 'bad');
  alerts.show('job', 'Job done', 'good');
  alerts.show('cargo', 'Hold full', 'bad'); // the HUD restates standing conditions every pass
  assert.equal(shown(), 'job');
  alerts.tick(5);
  assert.equal(shown(), 'cargo');
});

test('a prompt waiting for a second press is never covered, and the newest reply wins', () => {
  const { alerts, shown } = board();
  alerts.show('cargo', 'Hold full', 'bad');
  alerts.show('gas', 'Gas ahead');
  alerts.show('job', 'Job done', 'good');
  assert.equal(shown(), 'gas');
  alerts.clear('gas');
  alerts.show('starter-bay', 'Cut a side bay');
  assert.equal(shown(), 'starter-bay');
  alerts.show('return-tunnel', 'Press again');
  alerts.tick(60);
  assert.equal(shown(), 'return-tunnel');
});

test('an unchanged line is drawn once, and a new visit starts empty', () => {
  const { alerts, drawn, shown } = board();
  for (let i = 0; i < 5; i++) alerts.show('cargo', 'Hold full', 'bad');
  assert.equal(drawn.length, 1);
  alerts.reset();
  assert.equal(shown(), null);
});
