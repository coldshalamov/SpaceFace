# src/careers/

System page: `docs/systems/careers.md`.

Owners are declared in `src/sim/schedule.js` and generated into `src/runtime/nodeSystemFactoryTable.js` as `careerOrigins`, `careerLadders`, and `liveCareerLadderBranches`. The hauler, hunter, and prospector FSM objects are not registered by themselves. `careerLadders` is the ladder and save authority. Origins stay non-binding and must not lock each other out.

- Rewards are intents only: `economy:grantCredits`, `economy:chargeCredits`, `faction:repDelta`, `ships:grantModule`. Credits, cargo, heat, reputation, and `story.beatIndex` are not written here. Ladder validation rejects `heat:*`.
- A save normalizer must not put back a `stepId` that decline or abandon cleared. Completed hunter chains stay at `stepIndex === STEPS.length` so `stepDefAt` does not invent a step.
- Step missions go through the missions authored-offer port; there is no second mission board.
