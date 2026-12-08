# fh2-engine-sim-41: Per-ship forces, give and recoil use raw body calls too

- **Player gets:** Ship control, the structural give and the throw/tumble ricochet stop making wasm wrapper garbage.
- **Feel / skill / environment:** Feel: ships stay responsive under load. Skill: precise flying keeps its exact feel (bit-identical). Environment: ricochets off the hall's walls cost the same as free flight.
- **Design call:**
  - plans/first-hour/briefs/rebuild.B-body-authority.md critic defect 6: the done criterion "no step code calls a Rapier vector accessor" cannot be met by stage 1-2 work: these calls remain: `_applyCommand` addForce, bodyAngvel, addTorque and impulses (sg02DynamicBodyOwner.js:4799-4838, about 3 per commanded ship); the give's setBodyLinvel/setBodyAngvel (3307-3311) and the tumble ricochet's bodyTranslation x2 (3285-3286); `_canonicalizeManualSpringBody` (2512-2524); `_applyProjectileContinuation` (4869-4877); `_stepAnchoredRecoil` (2326-2336); the journal reader (2209, 2215); `_maybeResyncBodyPose` (4697-4713).
  - Convert them to raw single-body calls in rapierBatchIO (add `readBody`, `writeLinvel`, `writeAngvel`, `addForce`, `addTorque`, `applyImpulse` that use the same raw exports and keep f32 rounding). Critic defect 5: every threshold in the candidate filters stays in the negated `<=` form so NaN rows are still caught (`!(|dvx|+|dvz| <= 39)` and `!rawDvFinite`), and a NaN-row unit test is added. Critic defect 3: `_planeRow` is NOT deleted (it publishes `table.setKinematics`, `_setBodyPose`, yaw and `markPreStepYawAuthoritative`).
  - Replay-exact.
- **Build:**
1. Add the raw single-body helpers and move the listed call sites in record order.
2. NaN-row unit test; bit-identity test for each helper against its accessor.
- **Files:** src/core/rapierBatchIO.js, src/core/rapierBodyIO.js, src/core/sg02DynamicBodyOwner.js, test/rapier-raw-single-body.test.mjs (new). **Lane:** sim
- **Deletes:** Class-accessor calls in the listed step paths.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/rapier-raw-single-body.test.mjs test/rapier-batch-io.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-40
- **Wave:** 2
