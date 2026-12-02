import assert from 'node:assert/strict';
import test from 'node:test';
import { fleetMemoryPressure } from '../scripts/fleet/host-admission.mjs';

test('fleet admission leaves room for pending starts without limiting settled workers', () => {
  const GiB = 1024 ** 3;
  const now = 120_000;
  const starting = Array.from({ length: 9 }, () => ({ at: now - 8_000 }));
  const settled = [{ at: now - 30_000 }, { at: now - 60_000 }];

  assert.equal(fleetMemoryPressure({ ram: 14 * GiB, commit: 24 * GiB }, [...starting, ...settled], now), null);
  assert.match(fleetMemoryPressure({ ram: 13 * GiB, commit: 24 * GiB }, starting, now), /needs 14\.0 GiB RAM/);
  assert.match(fleetMemoryPressure({ ram: 14 * GiB, commit: 23 * GiB }, starting, now), /24\.0 GiB commit/);
  assert.equal(fleetMemoryPressure({ ram: 5 * GiB, commit: 10.5 * GiB }, settled, now), null);
  assert.match(fleetMemoryPressure({ ram: 5 * GiB, commit: 10 * GiB }, settled, now), /10\.5 GiB commit/);
  const resumed = { at: now - 60_000, startingAt: now - 1_000 };
  assert.match(fleetMemoryPressure({ ram: 5 * GiB, commit: 10.5 * GiB }, [resumed], now), /needs 6\.0 GiB RAM and 12\.0 GiB commit/);
});
