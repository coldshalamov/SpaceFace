import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fnv1a } from '../src/save/checksum.js';
import { decodeSaveEnvelopeText, encodeSavePayload, encodeSavePayloadFinal,
  stringifySaveEnvelope } from '../src/save/saveWorker.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

test('old Adventure bytes survive the single-pass encoder and late slot labels', () => {
  const root = new URL('./fixtures/saves/', import.meta.url);
  const files = readdirSync(root).filter(name => /^(frozen-|ladder-|adventure-rig-|continue-.*-free).*\.json$/.test(name));
  for (const name of [...files, 'machine/v11-primary.json', 'machine/v14-primary.json']) {
    const { data, checksum: unused, ...descriptor } = JSON.parse(readFileSync(new URL(name, root), 'utf8'));
    const raw = JSON.stringify(data);
    const checksum = fnv1a(raw);
    const env = { ...descriptor, checksum, data };
    assert.deepEqual(encodeSavePayload({ descriptor, data }), { json: JSON.stringify(env), checksum }, name);
    env.label = 'Fée / 🚀 "quoted"';
    assert.equal(stringifySaveEnvelope(env, raw), JSON.stringify(env), name);
  }
});

test('both the worker and the manual writer serialize the payload once', async t => {
  const { save } = await campaignFlight(t);
  const { data, checksum, ...descriptor } = save.serialize('quick');
  const original = JSON.stringify({ ...descriptor, checksum, data });
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  let visits = 0;
  let reparses = 0;
  let encoded;
  try {
    JSON.stringify = (value, ...args) => {
      if (value === data || value?.data === data) visits++;
      return stringify(value, ...args);
    };
    JSON.parse = (text, ...args) => {
      if (text === original) reparses++;
      return parse(text, ...args);
    };
    encoded = await encodeSavePayloadFinal({ descriptor, data });
    assert.equal(encoded.ok, true, encoded.reason);
    assert.equal(visits, 1);
    assert.equal(reparses, 0);
    const write = save._writeSnapshot.bind(save);
    let captured;
    save._writeSnapshot = (header, snapshot, options) => {
      captured = snapshot;
      return write(header, snapshot, options);
    };
    JSON.stringify = (value, ...args) => {
      if (captured && (value === captured || value?.data === captured)) visits++;
      return stringify(value, ...args);
    };
    assert.equal(await save.saveAsync('quick', { label: 'Outbound' }), true);
    assert.equal(visits, 2);
  } finally {
    JSON.stringify = stringify;
    JSON.parse = parse;
  }
  assert.equal((await decodeSaveEnvelopeText(encoded.json)).text, original);
});
