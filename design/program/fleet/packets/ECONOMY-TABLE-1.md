# ECONOMY-TABLE-1 — what an hour of each activity pays

Seat: DeepSeek

The goal is a measured comparison and a pricing proposal. Live prices and pay stay
unchanged. The headless [balance tools](../../../../scripts/lib/balance/AGENTS.md)
cover courier, hunter and prospector routes without a game boot.

For each supported ladder phase and activity, measure one simulated hour with
three fixed seeds. A small driver under `scripts/` may help. If the balance
harness changes, cover it with a focused test. Simulation behavior and replay
baselines should stay unchanged.

Section 5 of [Progression and economy](../../../overhaul/06_PROGRESSION_AND_ECONOMY.md)
is the home for two tables.

- Activity and phase, median credits per hour and range, XP per hour and risk events per hour.
- Prices of all hulls and gear, with hours to purchase through each activity.
  Flag purchases taking under ten minutes or over fifteen hours at the relevant phase.

In the runner's receipt, suggest prices and pay that would bring each activity's
income within a third of the others at its phase, as described in ruling R21.
Commit only the assigned document and supporting code on local `master`.
The integration queue handles pushes.
