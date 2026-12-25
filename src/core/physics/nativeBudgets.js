// Hull fracture reserves the same native work the body owner can perform
// in one sync. Only real createRigidBody/removeRigidBody calls count.
// Retiring or reactivating a pooled body consumes neither budget.
export const SG02_SYNC_NATIVE_MINT_BUDGET = 12;
export const SG02_SYNC_NATIVE_REMOVE_BUDGET = 8;
