// A stopped core says which pass, why and when, and keeps the wasm frames: the worker posts only message and stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WASM, load, crowd, L } from './host.mjs';

function stopped(run) {
  try { run(); } catch (error) { return error; }
  return assert.fail('the core did not stop');
}

test('a failed check names its pass, tick and rows', () => {
  const w = crowd(load(WASM), 5, { rocks: 0 });
  w.h[L.H_TICK] = 42;
  const error = stopped(() => w.fly.run(w.fly.capacity + 1, 1, 1, 1 / 60));
  assert.ok(error instanceof WebAssembly.RuntimeError);
  assert.match(error.message, /fb_fly stopped at tick 42 with 5 live rows: assertion failed \(expression \d+ of function [0-9a-f]+\)/);
  assert.match(error.stack, /fb_fly stopped at tick 42[^]*wasm-function\[\d+\]/);
});

test('the next stop reports its own reason', () => {
  const w = crowd(load(WASM), 5, { rocks: 0 });
  stopped(() => w.fly.run(w.fly.capacity + 1, 1, 1, 1 / 60));
  w.h[L.H_BHIGH] = 0xffffffff;
  assert.match(stopped(() => w.call.move()).message, /bt_move stopped .*: index out of bounds/);
  // The record is wiped once read: a fault the engine finds itself writes none and must not borrow the last one.
  assert.deepEqual([...new Uint32Array(w.memory.buffer, w.exports.__blood_last_trap_ptr(), 4)], [0, 0, 0, 0]);
});
