// Package motion data loads independently of any ship or scene driver.
const VERIFIED_MOTION_BANKS = new WeakMap();
export function verifiedMotionReceipt(bank) { return VERIFIED_MOTION_BANKS.get(bank); }

export function freezeMotionDocument(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeMotionDocument(child);
  return Object.freeze(value);
}

async function sha256Hex(bytes) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MOTION_BANK_INFLIGHT = new WeakMap();

function motionBankInflightKey(ref) {
  if (!Number.isFinite(ref.bytes) || typeof ref.sha256 !== 'string'
      || !/^[0-9a-f]{64}$/.test(ref.sha256)
      || typeof ref.rigId !== 'string' || !ref.rigId) return null;
  return JSON.stringify([ref.uri, ref.bytes, ref.sha256, ref.rigId]);
}

/**
 * Fetch and pin a motion bank referenced by a render-package runtime table
 * (runtime.motionBank = {uri, sha256, bytes, rigId}). The reference is the package's attestation
 * of which bank bytes it was compiled against; byte length and — where the host exposes WebCrypto
 * — SHA-256 are both enforced, so a swapped file fails closed instead of binding foreign channels.
 * Concurrent calls for the same fetcher and fully pinned ref share one in-flight operation
 * (overlap-conditional; sequential loads refetch).
 */
export async function loadMotionBank(ref, fetchImpl) {
  const fetcher = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!ref || !fetcher) return null;
  if (typeof ref.uri !== 'string' || !ref.uri) {
    throw new Error('motion bank reference requires a uri.');
  }
  const key = typeof fetcher === 'function' ? motionBankInflightKey(ref) : null;
  if (!key) return loadMotionBankOperation(ref, fetcher);
  let byKey = MOTION_BANK_INFLIGHT.get(fetcher);
  if (!byKey) MOTION_BANK_INFLIGHT.set(fetcher, (byKey = new Map()));
  let p = byKey.get(key);
  if (p) return p;
  p = loadMotionBankOperation(ref, fetcher);
  byKey.set(key, p);
  const clear = () => {
    if (byKey.get(key) === p) {
      byKey.delete(key);
      if (!byKey.size) MOTION_BANK_INFLIGHT.delete(fetcher);
    }
  };
  p.then(clear, clear);
  return p;
}

async function loadMotionBankOperation(ref, fetcher) {
  const response = await fetcher(ref.uri, { cache: 'no-cache' });
  if (!response || !response.ok) {
    throw new Error(`motion bank fetch failed: HTTP ${response && response.status} ${ref.uri}`);
  }
  // Banks are text JSON; checkouts translate them per core.autocrlf (CRLF on Windows, LF on
  // Linux). Refs attest canonical LF bytes, so normalize before enforcing the pin.
  const fetched = new TextDecoder().decode(await response.arrayBuffer());
  const source = fetched.replace(/\r\n/g, '\n');
  const bytes = new TextEncoder().encode(source);
  if (Number.isFinite(ref.bytes) && bytes.byteLength !== ref.bytes) {
    throw new Error(`motion bank byte length mismatch for ${ref.uri}: ${bytes.byteLength} != ${ref.bytes}.`);
  }
  let verifiedSha256 = null;
  if (typeof ref.sha256 === 'string' && /^[0-9a-f]{64}$/.test(ref.sha256)) {
    const digest = await sha256Hex(bytes);
    if (digest && digest !== ref.sha256) {
      throw new Error(`motion bank SHA-256 mismatch for ${ref.uri}: ${digest} != ${ref.sha256}.`);
    }
    if (digest) verifiedSha256 = digest;
  }
  const doc = JSON.parse(source);
  if (doc.rigId && ref.rigId && doc.rigId !== ref.rigId) {
    throw new Error(`motion bank rigId mismatch for ${ref.uri}: ${doc.rigId} != ${ref.rigId}.`);
  }
  if (!verifiedSha256) return { ref, bank: doc };
  const loaded = Object.freeze({ ref: Object.freeze({ ...ref }), bank: freezeMotionDocument(doc) });
  VERIFIED_MOTION_BANKS.set(loaded, Object.freeze({ bankSha256: verifiedSha256,
    sourceAssetId: doc.sourceAssetId, rigId: doc.rigId }));
  return loaded;
}
