#!/usr/bin/env node
import { branchById, checkHandoffReload, HANDOFF_TACTICS, readScenarioContract, run47aTactic } from './lib/check-47a-common.mjs';

const scenario = readScenarioContract();
for (const tactic of HANDOFF_TACTICS) {
  const branch = branchById(scenario, tactic.branchId);
  checkHandoffReload(tactic, branch, run47aTactic(tactic, branch));
}
