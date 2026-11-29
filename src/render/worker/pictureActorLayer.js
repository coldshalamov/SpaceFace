import { isAdventurePlayerRecipeKey, matchesAdventurePlayerRecipe } from '../../runtime/adventurePlayerPictureRecipe.js';

const DEFAULT_MAX_ACTORS = 4096;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;

/** Identity within a single admission and lifecycle. */
export function pictureActorLifeKey(actor) {
  return `${actor.worldEpoch}/${actor.id}/${actor.occupantGeneration}/${actor.birthTick}/${actor.visualRecipe.key}/${actor.appearanceRevision}`;
}

function sameLife(entry, actor, epoch) {
  return entry?.epoch === epoch && entry.generation === actor.occupantGeneration
    && entry.birthTick === actor.birthTick && entry.appearanceRevision === actor.appearanceRevision
    && (entry.recipe === actor.visualRecipe
      // A renewed ingress decodes its own immutable, validated player recipe.
      || (entry.recipe.key === actor.visualRecipe.key && isAdventurePlayerRecipeKey(entry.recipe.key)
        && matchesAdventurePlayerRecipe(actor.visualRecipe, entry.recipe)));
}

/**
 * Own roots for one picture admission. The ingress hands this layer only complete,
 * committed actor views. An unsuccessful selection must not be submitted.
 * prepare returns a detached owned root, null while pending, or false on rejection.
 * release accepts both detached and attached roots.
 */
export function createPictureActorLayer({
  admissionGeneration, lifecycleGeneration, beginRoster, prepare, attach, pose, release, observe, canRebind, rebind,
  readPrepareRefusal,
  maxActors = DEFAULT_MAX_ACTORS,
}) {
  let resident = new Map();
  let staged = new Map();
  let nextStaged = new Map();
  const ownedRoots = new Set();
  let epoch = 0;
  let sequence = 0;
  let residencyRevision = 0;
  let stagedActorView = null;
  let pending = false;
  let rejected = false;
  let rejectedRefusal = null;
  let lastRefusal = null;
  let waitingForAssets = false;
  let selected = false;
  let disposed = false;

  function drop(entry) {
    if (entry.root != null) {
      ownedRoots.delete(entry.root);
      release(entry.root);
      entry.root = null;
    }
  }

  function clearStaged() {
    for (const [id, entry] of staged) {
      if (resident.get(id) !== entry) drop(entry);
    }
    staged.clear();
  }

  function refuse(observation, phase, reason, actor, detail) {
    lastRefusal = { phase, reason, epoch: observation?.epoch, sequence: observation?.sequence,
      coverageTick: observation?.coverageTick,
      ...(actor ? { life: { epoch: actor.worldEpoch, id: actor.id, generation: actor.occupantGeneration,
        birthTick: actor.birthTick, recipe: actor.visualRecipe?.key, appearanceRevision: actor.appearanceRevision } } : null),
      ...(detail ? { detail } : null),
    };
    return false;
  }

  function stage(actors, observation) {
    const { epoch: nextEpoch, sequence: nextSequence } = observation;
    const entities = actors.entities;
    if (!Array.isArray(entities) || entities.length > maxActors || actors.byId?.size !== entities.length) {
      return refuse(observation, 'stage', 'invalid-roster-size');
    }
    for (const actor of entities) {
      if (!actor || actors.byId.get(actor.id) !== actor || actor.worldEpoch !== nextEpoch
          || !positiveInteger(actor.id) || !positiveInteger(actor.occupantGeneration)
          || !nonnegativeInteger(actor.birthTick) || !nonnegativeInteger(actor.appearanceRevision)
          || !positiveInteger(actor.visualRecipe?.key)) return refuse(observation, 'stage', 'invalid-actor-row', actor);
    }

    for (const actor of entities) {
      const previous = resident.get(actor.id);
      const waiting = staged.get(actor.id);
      let entry = previous;
      if (!sameLife(entry, actor, nextEpoch)) {
        entry = sameLife(waiting, actor, nextEpoch) ? waiting : {
          epoch: nextEpoch, generation: actor.occupantGeneration, birthTick: actor.birthTick,
          recipe: actor.visualRecipe, appearanceRevision: actor.appearanceRevision, root: null,
          rebindFrom: previous?.root && previous.epoch === nextEpoch && canRebind?.(previous.actor, actor)
            ? previous : null,
        };
      }
      entry.actor = actor;
      nextStaged.set(actor.id, entry);
    }
    if (nextStaged.size !== entities.length) {
      nextStaged.clear();
      return refuse(observation, 'stage', 'duplicate-actor-id');
    }
    for (const [id, entry] of staged) {
      if (resident.get(id) !== entry && nextStaged.get(id) !== entry) drop(entry);
    }
    staged.clear();
    const previousStaged = staged;
    staged = nextStaged;
    nextStaged = previousStaged;
    beginRoster?.(actors, observation);
    epoch = nextEpoch;
    sequence = nextSequence;
    residencyRevision = actors.residencyRevision ?? 0;
    stagedActorView = actors;
    pending = true;
    rejected = false;
    rejectedRefusal = null;
    return true;
  }

  function reject(observation, phase, reason, actor, detail) {
    refuse(observation, phase, reason, actor, detail);
    rejected = true;
    rejectedRefusal = lastRefusal;
    clearStaged();
    return false;
  }

  function activate(observation) {
    let ready = true;
    for (const entry of staged.values()) {
      if (entry.root != null || entry.rebindFrom) continue;
      const root = prepare(entry.actor);
      if (root === false) return reject(observation, 'prepare', 'actor-prepare-refused', entry.actor, readPrepareRefusal?.(entry.actor));
      if (ownedRoots.has(root)) return reject(observation, 'prepare', 'actor-root-already-owned', entry.actor);
      if (root == null) {
        ready = false;
        continue;
      }
      ownedRoots.add(root);
      entry.root = root;
    }
    if (!ready) return false;

    for (const [id, entry] of staged) {
      if (resident.get(id) !== entry && !entry.rebindFrom && attach(entry.root, entry.actor) === false) {
        return reject(observation, 'attach', 'actor-attach-refused', entry.actor);
      }
    }
    for (const entry of staged.values()) {
      const previous = entry.rebindFrom;
      if (!previous) continue;
      // The native promotion receives the same owned root only after every
      // member of the new picture has prepared. No old-generation draw can
      // take that root again after the ownership transfer.
      rebind(previous.root, entry.actor);
      entry.root = previous.root;
      previous.root = null;
      entry.rebindFrom = null;
    }
    for (const [id, entry] of resident) {
      if (staged.get(id) !== entry) drop(entry);
    }
    resident.clear();
    const previous = resident;
    resident = staged;
    staged = previous;
    pending = false;
    return true;
  }

  function entryFor(id, generation) {
    const entry = selected ? resident.get(id) : null;
    return entry?.generation === generation ? entry : null;
  }

  return {
    select(snapshot) {
      selected = false;
      waitingForAssets = false;
      lastRefusal = null;
      const observation = snapshot?.observation;
      const actors = snapshot?.actors;
      if (disposed || observation?.admissionGeneration !== admissionGeneration
          || observation?.lifecycleGeneration !== lifecycleGeneration || observation?.complete === false
          || !positiveInteger(observation?.epoch) || !positiveInteger(observation?.sequence)
          || actors?.active !== true || actors.epoch !== observation.epoch
          || actors.coverageTick !== observation.coverageTick) return refuse(observation, 'select', 'invalid-actor-observation');
      const { epoch: nextEpoch, sequence: nextSequence } = observation;
      if (nextEpoch < epoch || (nextEpoch === epoch && nextSequence < sequence)) {
        return refuse(observation, 'select', 'stale-actor-observation');
      }
      if ((actors !== stagedActorView || nextEpoch !== epoch || nextSequence !== sequence
          || (actors.residencyRevision ?? 0) !== residencyRevision)
          && !stage(actors, observation)) return false;
      if (rejected) {
        lastRefusal = rejectedRefusal;
        return false;
      }
      if (pending && !activate(observation)) {
        waitingForAssets = !rejected;
        return false;
      }

      // The ingress updates the retained actor poses on every selection.
      for (const entry of resident.values()) {
        if (pose(entry.root, entry.actor) === false) return refuse(observation, 'pose', 'actor-pose-refused', entry.actor);
      }
      selected = true;
      return true;
    },
    get waitingForAssets() { return waitingForAssets; },
    get lastRefusal() { return lastRefusal; },
    rootFor(id, generation) { return entryFor(id, generation)?.root ?? null; },
    observe(id, generation) {
      const entry = entryFor(id, generation);
      return entry ? observe?.(entry.root, entry.actor) ?? null : null;
    },
    dispose() {
      disposed = true;
      selected = false;
      stagedActorView = null;
      clearStaged();
      for (const entry of resident.values()) drop(entry);
      resident.clear();
    },
  };
}
