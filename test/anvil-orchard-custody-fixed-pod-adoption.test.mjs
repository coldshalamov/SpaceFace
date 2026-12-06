import test from 'node:test';import assert from 'node:assert/strict';import {setup} from './fixtures/anvil-orchard-custody-source.mjs';
import {orchardFixedPodRootMatches} from '../src/core/anvilOrchardNative.js';
// New rule (schema-5 body-record save): there is no Rapier snapshot to adopt or refuse. The owner exports plain
// body records and load rebuilds the world from entities, so the old per-mismatch adoption-refusal tests are gone.
test('fixed source capsule at exact authored f32 yaw exports body records',async()=>{const h=await setup();try{assert.equal(h.accept(),4);const pod=h.sim.state.entityList.find(e=>e.data?.orchardKind==='pod'),record=h.owner.records.get(pod.id);assert.equal(orchardFixedPodRootMatches(h.owner,record.body,pod),true);const records=h.owner.exportBodyRecords();assert.ok(records);assert.equal(records.schema,5);assert.equal(h.owner.readOrchardFramePose(h.frame).progress[1],0);}finally{h.close();}});
