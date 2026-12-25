import test from 'node:test';
import assert from 'node:assert/strict';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { createWorkshopJobs } from '../src/features/rigWorkshop/jobs.js';
import { captureRigWorkshop, restoreRigWorkshop } from '../src/features/rigWorkshop/persistence.js';
import { clone, nativeFixture } from './helpers/rigWorkshopFixture.mjs';

test('relay loads have distinct live identities, native inertia, condition sensitivity and cold-restored bodies', async () => {
  const h = await nativeFixture(), cold = await nativeFixture();
  try {
    h.physics.ensureTemplates(h.w); h.step(3);
    const jobs = createWorkshopJobs({state:h.state,bus:h.bus,physics:h.physics});
    // Unlock boundary fixture; this test does not claim prior-order traversal.
    h.w.jobs={needle:{settled:true,delivered:[1]},kiln:{settled:true,delivered:[2]}};
    assert.equal(jobs.accept(h.w,'relay').ok,true); h.step(3);
    // Only preserve real relay state in the persistence assertion below.
    delete h.w.jobs.needle; delete h.w.jobs.kiln;
    const job=h.w.jobs.relay, coil=h.state.entities.get(job.cargo[0].id), shell=h.state.entities.get(job.cargo[1].id);
    assert.match(coil.data.name,/Signal coil/); assert.match(shell.data.name,/Protective relay housing/);
    assert.equal(coil.mass,18); assert.equal(shell.mass,36);
    assert.equal(coil.hullMax,90); assert.equal(shell.hullMax,180);
    queuePhysicsImpulse(coil,{x:18,z:0}); queuePhysicsImpulse(shell,{x:18,z:0}); h.step();
    assert.ok(coil.vel.x>shell.vel.x*1.8,JSON.stringify([coil.vel,shell.vel]));
    const choices=jobs.remainingCourses(h.w);
    assert.ok(choices.some(c=>/Signal coil/.test(c.name)));
    assert.ok(choices.some(c=>/Protective relay housing/.test(c.name)));
    // Same physical hull loss removes twice the coil's relative integrity.
    coil.hull-=18; shell.hull-=18;
    assert.equal(coil.hull/coil.hullMax,0.8);assert.equal(shell.hull/shell.hullMax,0.9);
    const saved=clone(captureRigWorkshop(h.state));
    const r=restoreRigWorkshop(cold.state,saved,cold.physics);assert.equal(r.ok,true,r.reason);cold.step(3);
    const restored=cold.w.jobs.relay.cargo.map(c=>cold.state.entities.get(c.id));
    assert.deepEqual(restored.map(e=>[e.data.name,e.mass,e.hull,e.hullMax]),[coil,shell].map(e=>[e.data.name,e.mass,e.hull,e.hullMax]));
    assert.equal(cold.w.jobs.relay.cargo.length,2);assert.equal(cold.w.receipts.length,0);
  } finally {h.close();cold.close();}
});

test('accepted legacy relay saves keep their original equal loads and labels', async () => {
  const h=await nativeFixture(),cold=await nativeFixture();
  try {
    h.physics.ensureTemplates(h.w);h.step(3);
    const jobs=createWorkshopJobs({state:h.state,bus:h.bus,physics:h.physics});
    h.w.jobs={needle:{settled:true,delivered:[1]},kiln:{settled:true,delivered:[2]}};
    assert.equal(jobs.accept(h.w,'relay').ok,true);h.step(3);
    delete h.w.jobs.needle;delete h.w.jobs.kiln;
    const saved=clone(captureRigWorkshop(h.state));
    // Historical accepted snapshot: prior authored relay had two identical
    // 18t/90HP originals. New definitions must never rebuild accepted bodies.
    const legacy=saved.bodies.filter(e=>e.data?.rigWorkshopRole==='cargo');
    assert.equal(legacy.length,2);
    for(const e of legacy){
      e.mass=18;e.hullMax=90;e.hull=72;
      e.physicsBody.mass=18;e.physicsBody.inertiaY=18*e.radius*e.radius*0.5;
      e.data.name=`The Quiet Relay · ${e.data.rigWorkshopCargo.token}`;
    }
    const before=legacy.map(e=>[e.id,e.data.name,e.mass,e.hull,e.hullMax]);
    const result=restoreRigWorkshop(cold.state,saved,cold.physics);assert.equal(result.ok,true,result.reason);cold.step(3);
    const actual=cold.w.jobs.relay.cargo.map(c=>cold.state.entities.get(c.id));
    assert.deepEqual(actual.map(e=>[e.id,e.data.name,e.mass,e.hull,e.hullMax]),before);
    assert.equal(cold.w.receipts.length,0);
  }finally{h.close();cold.close();}
});
