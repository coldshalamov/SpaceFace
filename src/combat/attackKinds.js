// This order is part of the combat receipt. Presentation may rank the tags
// differently when picking a single visual effect.
export function causalKindsFromSpec(spec) {
  if (!spec || typeof spec !== 'object') return [];
  const kinds = [];
  const propagation = spec.propagation;
  if (spec.emitter?.rootCount > 1) kinds.push('VOLLEY');
  if (spec.trajectory?.bounces > 0) kinds.push('BANK');
  if (propagation?.chain?.count > 0) kinds.push('CHAIN');
  if (propagation?.split?.count > 0) kinds.push('SPLIT');
  if (propagation?.pierce > 0) kinds.push('PIERCE');
  if (propagation?.orbit?.count > 0) kinds.push('ORBIT');
  if (Array.isArray(spec.payload) && spec.payload.some(item => item?.kind === 'status')) kinds.push('STATUS');
  if (!kinds.length) kinds.push('DIRECT');
  return kinds;
}
