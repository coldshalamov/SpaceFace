import test from 'node:test';
import assert from 'node:assert/strict';
import * as before from './baseline/tetherFireControl.js';
import * as after from '../../src/combat/tetherFireControl.js';
import { solveLeadSolution } from '../../src/combat/leadAngle.js';
import { seeded } from '../../scripts/lib/masslineCadenceFixture.mjs';
test('all legacy fire-control exports remain available',()=>assert.deepEqual(Object.keys(before).filter(name=>!(name in after)),[]));
test('unchanged gunnery, pair kinematics and ownership match baseline in 1000 fixed-seed cases',()=>{
  const random=seeded(5150),number=()=>random()*400-200;
  for(let i=0;i<1000;i++){
    const body=id=>({id,type:i%2?'ship':'asteroid',alive:true,pos:{x:number(),z:number()},vel:{x:number(),z:number()},mass:10+random()*400,radius:3+random()*15});
    const a=body('pilot'),b=body('target'),speed=30+random()*500,angle=number(),tether={active:true,targetId:b.id};
    for(const [name,args] of [
      ['tetherPairKinematics',[a,b]],['orbitalConstraintState',[a,b]],
      ['aimTrueProjectileVelocity',[angle,speed,a.vel]],['solveTetherLeadSolution',[a,b,speed]],
      ['masslineOwnsGuns',[tether,b,i%3!==0]],['solutionToleranceRad',[b.radius,speed]],
    ]){
      if(name==='solveTetherLeadSolution'){
        // Constrained (rotating) pairs keep the frozen baseline; the unconstrained branch is the one
        // aim solver, leadAngle.solveLeadSolution (the old private two-pass loop is gone).
        const got=after[name](...args);
        if(got.constrained)assert.deepEqual(got,before[name](...args),`${name}, case ${i}`);
        else{
          const s=solveLeadSolution(a,b,speed);
          assert.deepEqual(got,{angle:s.angle,time:s.timeS,predicted:s.aimPoint,constrained:false,omega:got.omega},`${name} unconstrained, case ${i}`);
        }
        continue;
      }
      assert.deepEqual(after[name](...args),before[name](...args),`${name}, case ${i}`);
    }
  }
});
