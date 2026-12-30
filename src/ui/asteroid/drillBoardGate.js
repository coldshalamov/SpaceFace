import { readWorksDrillSession } from './worksReadModel.js';

// The board opens only for the drill session this screen asked for: same request, same rock, same
// occupant. Anything else is still pending, or over.
export function createPublishedDrillBoardGate({ readDrill, readEntity, isOpen, begin }) {
  let expected = null, started = false, rejected = false, accepted = false;
  const matches = () => {
    if (!expected || !isOpen()) return null;
    const entity = readEntity(expected.id);
    if (entity !== expected.entity || entity?.alive === false
      || (entity?.occupantGeneration ?? null) !== expected.generation) return null;
    const drill = readWorksDrillSession(readDrill());
    if (!drill || drill.asteroidId !== expected.id
      || (drill.asteroidGeneration ?? null) !== expected.generation) return null;
    return drill;
  };
  const status = () => {
    if (!expected || !isOpen()) return 'closed';
    const entity = readEntity(expected.id);
    if (!entity || entity !== expected.entity || entity.alive === false
      || (entity.occupantGeneration ?? null) !== expected.generation) return 'target-lost';
    if (rejected) return 'rejected';
    if (!accepted) return 'pending';
    const drill = readDrill();
    if (started && (!drill || drill.active === false || drill.asteroidId !== expected.id
      || (drill.asteroidGeneration ?? null) !== expected.generation)) return 'session-lost';
    return matches() ? 'ready' : 'pending';
  };
  const ownsSession = () => {
    const drill = readDrill();
    return !!(expected && drill && drill.asteroidId === expected.id
      && (drill.asteroidGeneration ?? null) === expected.generation);
  };
  const read = () => {
    if (rejected || !accepted) return null;
    const drill = matches();
    if (drill && !started) { begin(drill); started = true; }
    return drill;
  };
  return {
    request(id, requestId = null) {
      const entity = readEntity(id);
      expected = { id, entity, generation: entity?.occupantGeneration ?? null, requestId };
      started = false;
      rejected = false;
      accepted = requestId == null;
    },
    read,
    poll: () => !!read(),
    ready: () => started && !!matches(),
    status,
    ownsSession,
    requestIdentity: () => expected && ({ requestId: expected.requestId, asteroidGeneration: expected.generation }),
    accept(requestId) { if (expected && expected.requestId === requestId) accepted = true; },
    reject(requestId) { if (expected && expected.requestId === requestId) rejected = true; },
    invalidate() { expected = null; started = false; rejected = false; accepted = false; },
  };
}
