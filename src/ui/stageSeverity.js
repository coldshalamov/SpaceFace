// Severity ranking shared by the stage (title-side) and the contextual alerts (flight-side).
// A zero-import leaf so the title never pulls alerts.js and its game graph just to order a queue.
export const SEV_RANK = { countdown: 4, danger: 3, dock: 2.5, standing: 2.2, warn: 2, info: 1 };
