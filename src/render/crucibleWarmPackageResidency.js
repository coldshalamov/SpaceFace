// Ledger D21 / PQ-210.00 — the bounded roster warm instantiates every decoded render package once
// so its program families link behind the loading shell. Census records are only
// cache/bootstrap-owned, so a package can be released or evicted between listDecodedAuthoredParts
// and createInstance ("must be retained before creating an instance"). This helper owns the
// dedicated warm retain, re-acquires a stale record through the normal loader path, and drains
// package + instance leases with one releaseOwner when the warm roster tears down.
// Pure bookkeeping — injected residency and loadPart keep it free of renderer/THREE imports.
//
// L03 single-flight ownership: one helper instance serves one warm roster. Duplicate
// retainForInstance calls for the same package (title focus re-armed, Start adopting the
// in-flight warm, Again re-cooking the same roster) share one retain / one reload and reuse
// the immutable completed record handle — no second decode, no second lease. release() is
// terminal for the instance: a reload that settles after release (roster replaced, device
// invalidated) never publishes — it does not flip `retained`, does not populate the completed
// handle, returns the caller's original record, and drops the late lease through releaseOwner
// so outstanding refs return to zero. A rejected or null reload evicts its in-flight entry so
// the next call retries through the normal loader, exactly as a lone failed call did.

export function createCrucibleWarmPackageResidency({ residency = null, profile = 'crucible' } = {}) {
  const owner = { type: 'crucible-roster-warm', profile };
  let retained = false;
  let released = false;
  let releaseReason = 'crucible-roster-warm-released';
  let lateLeaseReleased = false;
  // Completed immutable handles by package identity: pkg -> record to hand back. WeakMap so a
  // package the loader evicts cannot pin this helper (and the helper cannot pin the package);
  // entries also stop publishing the moment release() lands.
  const completedByPackage = new WeakMap();
  // In-flight reloads by decode identity (url + slot + sector + role). One entry per decode,
  // shared by every concurrent waiter; evicted on settle (success moves to completedByPackage,
  // failure/null leaves no trace so the next call retries).
  const inFlightReloads = new Map();
  const reloadKey = (url, slot, sectorId, role) =>
    `${url ?? ''}\u0000${slot ?? ''}\u0000${sectorId ?? ''}\u0000${role ?? ''}`;
  const releaseOwner = (reason) => {
    if (residency && typeof residency.releaseOwner === 'function') {
      residency.releaseOwner(owner, reason);
    }
  };
  return Object.freeze({
    owner,
    get retained() { return retained; },
    // Retain the record's render package under the warm owner before instantiation; the caller
    // instantiates whatever record this returns. When the stale package cannot be retained,
    // loadPart — the normal authored loader bound to the renderer — re-acquires it (a cache hit
    // re-establishes the package owner, an eviction decodes fresh).
    async retainForInstance({ record, url, slot }, { loadPart, sectorId = null, role = 'crucible-roster-warm' } = {}) {
      const pkg = record && record.renderPackage;
      if (!pkg || typeof pkg.retain !== 'function') return record;
      // A released warm owns nothing: never retain, never decode, never resurrect the owner.
      if (released) return record;
      const completed = completedByPackage.get(pkg);
      if (completed) return completed;
      if (pkg.retain(owner, { role, sectorId })) {
        retained = true;
        completedByPackage.set(pkg, record);
        return record;
      }
      const normalizedSlot = slot === '*' ? null : slot;
      const key = reloadKey(url, normalizedSlot, sectorId, role);
      let entry = inFlightReloads.get(key);
      if (!entry) {
        entry = { promise: null };
        inFlightReloads.set(key, entry);
        entry.promise = (async () => {
          try {
            return typeof loadPart === 'function'
              ? await loadPart(url, {
                slot: normalizedSlot,
                residencyOwner: owner,
                residencyRole: role,
                sectorId,
              })
              : null;
          } finally {
            if (inFlightReloads.get(key) === entry) inFlightReloads.delete(key);
          }
        })();
      }
      // A rejection propagates to every waiter exactly as a lone reload's did (the census
      // caller warns and keeps its record); the finally above already evicted the entry, so
      // the next call retries instead of joining a settled failure.
      const fresh = await entry.promise;
      if (released) {
        // Superseded while the decode was in flight: publish nothing. The loader retained the
        // fresh package under this (now dead) owner during the load, so drain that late lease
        // instead of leaking it past the warm's teardown count. Every waiter shares one drain;
        // a real registry already marked the owner released at release(), so skip the duplicate.
        const alreadyReleased = !!(residency && typeof residency.isOwnerReleased === 'function'
          && residency.isOwnerReleased(owner));
        if (fresh && fresh.renderPackage && !lateLeaseReleased && !alreadyReleased) {
          lateLeaseReleased = true;
          try { releaseOwner(releaseReason); } catch (_) { /* teardown is best-effort */ }
        }
        return record;
      }
      if (fresh && fresh.renderPackage) {
        retained = true;
        completedByPackage.set(pkg, fresh);
        completedByPackage.set(fresh.renderPackage, fresh);
        return fresh;
      }
      return record;
    },
    // Instances retain under the same warm owner, so the single release at teardown drains
    // package and instance leases together instead of leaking per-instance owners.
    instanceOptions(options = {}) {
      return { ...options, residencyOwner: owner };
    },
    release(reason = 'crucible-roster-warm-released') {
      if (released) return;
      released = true;
      releaseReason = reason;
      retained = false;
      inFlightReloads.clear();
      releaseOwner(reason);
    },
  });
}
