// SAB envelope channel — stage C: the two per-tick wire envelopes (tick
// directive main→worker, tickDone reply worker→main) ride fixed cells inside
// the journal arena instead of postMessage. The postMessage wake hop measured
// ~0.85 ms p95 on worker_threads (platform wake latency, payload-independent);
// an Atomics notify hop measures ~0.10 ms. The pack columns already cross in
// shared memory — this moves the last per-tick postMessage pair.
//
// Layout: after the journal slots the arena grows two rings of envelope cells.
// Each cell has a 32-byte Int32 head, then payload bytes. A reply can use
// consecutive cells across the ring wrap for its JSON and optional binary tail.
// Only the primary becomes READY, after all continuation cells are written.
//
//   writer: fill payload -> fill head fields -> Atomics.store(status, READY)
//           -> Atomics.add(header, SEQ_INDEX, 1) -> Atomics.notify
//   reader: Atomics.wait on the seq cell (worker — blocking is legal on a
//           dedicated thread) or Atomics.waitAsync (main — non-blocking),
//           then drains status==READY cells in ring order and stores FREE.
//
// Ordering is single-channel end-to-end: every directive kind that can arrive
// post-arm rides the command ring (tick/finalize/shutdown), every reply kind
// rides the reply ring. postMessage survives only for pre-arm traffic (boot,
// init handshake) and rare out-of-band kinds (error posts) — never a payload
// the ring already claimed, so no cross-channel merge exists.
//
// Fail-closed: a payload that cannot serialize into its ring budget (oversize,
// non-JSON) throws at the writer — the lane's existing fail path reports it;
// there is no silent postMessage fallback because a parked worker cannot see
// one. A full reply ring parks the writer on the FREE counter with a stall
// bound; overflow then throws into the same fail path rather than splitting
// channels mid-stream.

// Layout constants mirror scripts/lib/simWorkerHost.mjs — the envelope module
// is imported by simWorkerHost for arena sizing, so it must not import back.
const SAB_HEADER_BYTES = 64;
const SAB_SLOT_BYTES_PER_RECORD = 18 * 8 + 1 + 2;

// Envelope head indices inside each cell's Int32 view.
export const SAB_ENV_STATUS = 0; // 0 = FREE, 1 = READY, 2 = CONTINUATION
export const SAB_ENV_SEQ = 1;
export const SAB_ENV_KIND_IDX = 2;
export const SAB_ENV_JSON_LEN = 3;
export const SAB_ENV_BIN_LEN = 4;
export const SAB_ENV_CODEC_IDX = 5;    // 0 = JSON (bigint→number), 1+ = caller codec
const SAB_ENV_SPAN = 6; // primary: span (0 = one cell), continuation: offset in span
const CONTINUATION = 2;
const SAB_ENV_HEAD_BYTES = 32; // 8 Int32 slots — payload starts f64-aligned

// Arena header cells (the journal arena's Int32 header is 16 slots; [4..12)
// are the slot busy bits).
export const SAB_CMD_SEQ_INDEX = 13;    // monotonically increasing write count
export const SAB_REPLY_SEQ_INDEX = 14;  // reply posts
export const SAB_REPLY_FREE_INDEX = 15; // replies the reader freed (writer parks on this)

export const SAB_ENV_KIND = Object.freeze({
  TICK: 1,
  TICK_DONE: 2,
  FINALIZE: 3,
  DONE: 4,
  SHUTDOWN: 5,
  BYE: 6,
  ERROR: 7,
  OTHER: 8,
});

const ENV_CMD_RING = 4;
const ENV_CMD_PAYLOAD_BYTES = 1024 * 1024; // boot/scenario directives ship whole domain packets
const ENV_REPLY_RING = 4;
// Boot/newGame RPC replies carry the full domain state as JSON — ~0.8 MB for a fresh
// sector and several MB for a restored campaign — plus the binary tail for a full
// array-backed pack. Ordinary replies use one cell; a burst can use up to the whole ring.
const ENV_REPLY_PAYLOAD_BYTES = 4 * 1024 * 1024;
const ENV_REPLY_RING_BYTES = ENV_REPLY_PAYLOAD_BYTES * ENV_REPLY_RING;
const ENV_REPLY_STALL_MS = 5000;

function alignTo(value, bytes) {
  return Math.ceil(value / bytes) * bytes;
}

// Byte offsets for the envelope region — the journal arena is laid out
// [header][slots][cmd ring][reply ring]. Version 2 of the arena layout.
export function sabEnvelopeRegionLayout({ slotCount, recordCap }) {
  const slotBytes = recordCap * SAB_SLOT_BYTES_PER_RECORD;
  const journalEnd = SAB_HEADER_BYTES + slotCount * slotBytes;
  const cmdBase = alignTo(journalEnd, 8);
  const cmdCellBytes = alignTo(SAB_ENV_HEAD_BYTES + ENV_CMD_PAYLOAD_BYTES, 8);
  const replyBase = alignTo(cmdBase + ENV_CMD_RING * cmdCellBytes, 8);
  const replyCellBytes = alignTo(SAB_ENV_HEAD_BYTES + ENV_REPLY_PAYLOAD_BYTES, 8);
  const totalBytes = alignTo(replyBase + ENV_REPLY_RING * replyCellBytes, 8);
  return {
    cmdBase, cmdCellBytes, cmdRing: ENV_CMD_RING, cmdPayloadBytes: ENV_CMD_PAYLOAD_BYTES,
    replyBase, replyCellBytes, replyRing: ENV_REPLY_RING,
    replyPayloadBytes: ENV_REPLY_PAYLOAD_BYTES,
    totalBytes,
  };
}

// Total arena bytes for layout v2 (journal slots + both envelope rings). Both
// arena creators (host + lane journal) size off this so the descriptor carries
// the envelope region end to end.
export function sabArenaTotalBytes({ slotCount, recordCap }) {
  return sabEnvelopeRegionLayout({ slotCount, recordCap }).totalBytes;
}

// Wrap a bound arena ({ sab, header, slotCount, recordCap }) with the two cell
// rings. `codec` is the writer's payload codec — the head stamps its code per
// cell and decode dispatches on the flag (JSON stays the universal read).
// Returns null when the arena predates layout v2 (no envelope region).
export function bindSabEnvelopeChannel(arena, codec = null) {
  if (!arena || !arena.sab || !arena.header) return null;
  const layout = sabEnvelopeRegionLayout(arena);
  if (arena.sab.byteLength < layout.totalBytes) return null;
  const { sab } = arena;
  const mkCell = (base) => ({
    head: new Int32Array(sab, base, 8),
    payload: new Uint8Array(sab, base + SAB_ENV_HEAD_BYTES),
  });
  const cmd = { cells: [], nextWrite: 0 };
  for (let i = 0; i < ENV_CMD_RING; i++) cmd.cells.push(mkCell(layout.cmdBase + i * layout.cmdCellBytes));
  const reply = { cells: [], nextWrite: 0 };
  for (let i = 0; i < ENV_REPLY_RING; i++) reply.cells.push(mkCell(layout.replyBase + i * layout.replyCellBytes));
  return { sab, header: arena.header, cmd, reply, layout, codec: codec || null };
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Default codec — UTF-8 JSON. The structured-clone wire carried BigInt fields
// (arrivalNs et al.); JSON has none — degrade to number, safe under 2^53 for
// nanosecond values. Callers may pass {code, into(msg,dest)=>n, from(buf)=>msg}
// to bindSabEnvelopeChannel for a faster codec (node's v8.serialize rides as
// code 1 — see scripts/lib/simSabV8Codec.mjs); the head stamps the codec so
// the reader decodes by flag, not by which side it is. An optional prepare
// method returns the encoded bytes without first reserving a destination.
// TextEncoder.encodeInto rejects shared (SharedArrayBuffer-backed) destinations —
// encode into a private grow-once scratch, then copy into the shared cell. One
// memcpy of the payload; the JSON path already allocates the string.
let encScratch = new Uint8Array(64 * 1024);
const JSON_CODEC = {
  code: 0,
  prepare(msg, budget, scope = 'cell') {
    const text = JSON.stringify(msg, (k, v) => (typeof v === 'bigint' ? Number(v) : v));
    if (text === undefined) throw new Error('sab envelope: payload not serializable');
    if (text.length > budget) {
      throw new Error(`sab envelope: payload ${text.length} chars exceeds ${budget}-byte ${scope}`);
    }
    const capacity = Math.min(text.length * 3, budget);
    if (capacity > encScratch.length) encScratch = new Uint8Array(capacity);
    const scratch = encScratch.length <= budget ? encScratch : encScratch.subarray(0, budget);
    const { read, written } = textEncoder.encodeInto(text, scratch);
    if (read < text.length) {
      throw new Error(`sab envelope: payload ${text.length} chars exceeds ${budget}-byte ${scope}`);
    }
    return encScratch.subarray(0, written);
  },
  into(msg, dest) {
    const bytes = this.prepare(msg, dest.byteLength);
    dest.set(bytes);
    return bytes.byteLength;
  },
  from(buf) {
    return JSON.parse(textDecoder.decode(buf.buffer instanceof ArrayBuffer ? buf : buf.slice()));
  },
};

function publishCells(channel, which, seqIndex, kindCode, jsonLen, binLen, codecCode, span) {
  const { cells, nextWrite } = which;
  const seq = Atomics.load(channel.header, seqIndex) + 1;
  const head = cells[nextWrite].head;
  head[SAB_ENV_SEQ] = seq;
  head[SAB_ENV_KIND_IDX] = kindCode;
  head[SAB_ENV_JSON_LEN] = jsonLen;
  head[SAB_ENV_BIN_LEN] = binLen;
  head[SAB_ENV_CODEC_IDX] = codecCode;
  head[SAB_ENV_SPAN] = span > 1 ? span : 0;
  for (let i = 1; i < span; i++) {
    const part = cells[(nextWrite + i) % cells.length].head;
    part[SAB_ENV_SEQ] = seq;
    part[SAB_ENV_SPAN] = i;
    Atomics.store(part, SAB_ENV_STATUS, CONTINUATION);
  }
  Atomics.store(head, SAB_ENV_STATUS, 1);
  Atomics.store(channel.header, seqIndex, seq);
  Atomics.notify(channel.header, seqIndex);
  which.nextWrite = (nextWrite + span) % cells.length;
  return seq;
}

// Writer-side envelope post. binTail is an optional Uint8Array/typed array
// copied after the JSON payload. Returns the assigned seq; throws fail-closed
// when the cell is occupied or the payload does not fit.
export function sabEnvelopePost(channel, ring, msg, kindCode, binTail = null) {
  const cells = ring === 'cmd' ? channel.cmd.cells : channel.reply.cells;
  const seqIndex = ring === 'cmd' ? SAB_CMD_SEQ_INDEX : SAB_REPLY_SEQ_INDEX;
  const budget = ring === 'cmd' ? channel.layout.cmdPayloadBytes : channel.layout.replyPayloadBytes;
  const which = ring === 'cmd' ? channel.cmd : channel.reply;
  const cell = cells[which.nextWrite];
  if (Atomics.load(cell.head, SAB_ENV_STATUS) !== 0) {
    throw new Error(`sab envelope: ${ring} cell ${which.nextWrite} still occupied (seq ${Atomics.load(cell.head, SAB_ENV_SEQ)})`);
  }
  // Reject an impossible tail before serializing JSON. Limit the encoder to the bytes left over.
  const binLen = binTail?.byteLength ?? 0;
  if (binLen > budget) throw new Error(`sab envelope: binary tail ${binLen} exceeds ${budget}-byte cell`);
  const codec = channel.codec || JSON_CODEC;
  const jsonLen = codec.into(msg, cell.payload.subarray(0, budget - binLen));
  if (jsonLen + binLen > budget) {
    throw new Error(`sab envelope: payload ${jsonLen} + tail ${binLen} exceeds ${budget}-byte cell`);
  }
  if (binLen > 0) {
    cell.payload.set(new Uint8Array(binTail.buffer, binTail.byteOffset, binTail.byteLength), jsonLen);
  }
  return publishCells(channel, which, seqIndex, kindCode, jsonLen, binLen, codec.code, 1);
}

function prepareReply(channel, msg, binTail) {
  const cellBudget = channel.layout.replyPayloadBytes;
  const ringBudget = cellBudget * channel.reply.cells.length;
  const parts = Array.isArray(binTail) ? binTail
    : binTail?.byteLength ? [new Uint8Array(binTail.buffer, binTail.byteOffset, binTail.byteLength)] : [];
  let binLen = 0;
  for (const bytes of parts) binLen += bytes.byteLength;
  if (binLen > ringBudget) throw new Error(`sab envelope: binary tail ${binLen} exceeds ${ringBudget}-byte reply ring`);
  const codec = channel.codec || JSON_CODEC;
  const jsonBudget = ringBudget - binLen;
  let json;
  if (typeof codec.prepare === 'function') {
    json = codec.prepare(msg, jsonBudget, 'reply ring');
  } else {
    const scratch = new Uint8Array(jsonBudget);
    json = scratch.subarray(0, codec.into(msg, scratch));
  }
  if (json.byteLength > jsonBudget) throw new Error(`sab envelope: payload exceeds ${ringBudget}-byte reply ring`);
  const span = Math.max(1, Math.ceil((json.byteLength + binLen) / cellBudget));
  return { json, parts, binLen, span, codecCode: codec.code };
}

export function sabEnvelopeReplyHasCapacity(channel, span) {
  const { cells, nextWrite } = channel.reply;
  for (let i = 0; i < span; i++) {
    if (Atomics.load(cells[(nextWrite + i) % cells.length].head, SAB_ENV_STATUS) !== 0) return false;
  }
  return true;
}

function tryWriteReply(channel, kindCode, prepared) {
  const { cells, nextWrite } = channel.reply;
  const { json, parts, binLen, span, codecCode } = prepared;
  if (!sabEnvelopeReplyHasCapacity(channel, span)) return null;
  const budget = channel.layout.replyPayloadBytes;
  if (span === 1) {
    const payload = cells[nextWrite].payload;
    payload.set(json);
    let offset = json.byteLength;
    for (const bytes of parts) {
      payload.set(bytes, offset);
      offset += bytes.byteLength;
    }
  } else {
    let offset = 0;
    for (const bytes of [json, ...parts]) {
      for (let i = 0; i < bytes.byteLength;) {
        const cell = cells[(nextWrite + Math.floor(offset / budget)) % cells.length];
        const withinCell = offset % budget;
        const count = Math.min(budget - withinCell, bytes.byteLength - i);
        cell.payload.set(bytes.subarray(i, i + count), withinCell);
        i += count;
        offset += count;
      }
    }
  }
  return publishCells(channel, channel.reply, SAB_REPLY_SEQ_INDEX, kindCode, json.byteLength, binLen, codecCode, span);
}

// A local-clock publish must not wait for presentation. A blocked result
// reports the needed span without writing any reply cell.
export function sabEnvelopeTryPostReply(channel, msg, kindCode, binTail = null) {
  if (!sabEnvelopeReplyHasCapacity(channel, 1)) return { requiredCells: 1 };
  const prepared = prepareReply(channel, msg, binTail);
  return tryWriteReply(channel, kindCode, prepared) ?? { requiredCells: prepared.span };
}

// A blocking worker waits for a whole span, with the same stall bound for
// either a single cell or several. The free counter counts logical replies.
export function sabEnvelopePostReply(channel, msg, kindCode, binTail = null) {
  const prepared = prepareReply(channel, msg, binTail);
  const deadline = Date.now() + ENV_REPLY_STALL_MS;
  for (;;) {
    const seen = Atomics.load(channel.header, SAB_REPLY_FREE_INDEX);
    const seq = tryWriteReply(channel, kindCode, prepared);
    if (seq !== null) return seq;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`sab envelope: reply ring occupied >${ENV_REPLY_STALL_MS}ms — main consume stalled`);
    }
    Atomics.wait(channel.header, SAB_REPLY_FREE_INDEX, seen, Math.min(250, remaining));
  }
}

function copyReplyBytes(cells, start, budget, offset, length) {
  const bytes = new Uint8Array(length);
  for (let written = 0; written < length;) {
    const cell = cells[(start + Math.floor(offset / budget)) % cells.length];
    const withinCell = offset % budget;
    const count = Math.min(budget - withinCell, length - written);
    bytes.set(cell.payload.subarray(withinCell, withinCell + count), written);
    written += count;
    offset += count;
  }
  return bytes;
}

// Drain the published logical replies in order. cb(msg, cell, binView) gets
// the primary cell and the entire tail. A single-cell tail is a borrowed SAB view.
export function sabEnvelopeDrain(channel, ring, cb) {
  const replyRing = ring === 'reply';
  const cells = replyRing ? channel.reply.cells : channel.cmd.cells;
  const budget = replyRing ? channel.layout.replyPayloadBytes : channel.layout.cmdPayloadBytes;
  // Snapshot the reply watermark before scanning. A producer can wrap while
  // we're scanning physical indices; don't admit a newer reply past a missed predecessor.
  const through = replyRing ? Atomics.load(channel.header, SAB_REPLY_SEQ_INDEX) : 0;
  const age = (index) => (through - cells[index].head[SAB_ENV_SEQ]) >>> 0;
  const ready = [];
  for (let i = 0; i < cells.length; i++) {
    if (Atomics.load(cells[i].head, SAB_ENV_STATUS) === 1 && (!replyRing || age(i) < 0x80000000)) ready.push(i);
  }
  ready.sort(replyRing ? (a, b) => age(b) - age(a)
    : (a, b) => cells[a].head[SAB_ENV_SEQ] - cells[b].head[SAB_ENV_SEQ]);
  let drained = 0;
  for (const index of ready) {
    const cell = cells[index];
    const seq = cell.head[SAB_ENV_SEQ];
    const jsonLen = cell.head[SAB_ENV_JSON_LEN];
    const binLen = cell.head[SAB_ENV_BIN_LEN];
    const span = replyRing ? cell.head[SAB_ENV_SPAN] || 1 : 1;
    if (jsonLen <= 0 || binLen < 0 || span < 1 || span > cells.length
        || span !== Math.ceil((jsonLen + binLen) / budget)) {
      throw new Error('sab envelope: invalid payload lengths or span');
    }
    for (let i = 1; i < span; i++) {
      const part = cells[(index + i) % cells.length].head;
      if (Atomics.load(part, SAB_ENV_STATUS) !== CONTINUATION || part[SAB_ENV_SEQ] !== seq || part[SAB_ENV_SPAN] !== i) {
        throw new Error('sab envelope: invalid reply continuation');
      }
    }
    const codecCode = cell.head[SAB_ENV_CODEC_IDX];
    const decoder = codecCode === 0 ? JSON_CODEC : channel.codec;
    if (!decoder || decoder.code !== codecCode) throw new Error('sab envelope: unknown payload codec');
    const json = span === 1 ? cell.payload.subarray(0, jsonLen)
      : copyReplyBytes(cells, index, budget, 0, jsonLen);
    const msg = decoder.from(json);
    const bin = binLen === 0 ? null : span === 1 ? cell.payload.subarray(jsonLen, jsonLen + binLen)
      : copyReplyBytes(cells, index, budget, jsonLen, binLen);
    cb(msg, cell, bin, seq, cell.head[SAB_ENV_KIND_IDX]);
    for (let i = span - 1; i >= 0; i--) {
      Atomics.store(cells[(index + i) % cells.length].head, SAB_ENV_STATUS, 0);
    }
    drained++;
    if (replyRing) {
      Atomics.add(channel.header, SAB_REPLY_FREE_INDEX, 1);
      Atomics.notify(channel.header, SAB_REPLY_FREE_INDEX);
    }
  }
  return drained;
}

// Worker park loop helper: waits on the command seq cell until it advances
// past `seen`. Returns the new counter value.
export function sabEnvelopeWaitCommand(channel, seen) {
  for (;;) {
    const current = Atomics.load(channel.header, SAB_CMD_SEQ_INDEX);
    if (current !== seen) return current;
    Atomics.wait(channel.header, SAB_CMD_SEQ_INDEX, seen);
  }
}

// ---------------------------------------------------------------------------
// Journal-pack wire codec — the tickDone reply's `pack` column views cannot
// serialize (typed arrays). SAB-backed packs ship as a descriptor the reader
// re-views over the journal slots; array-backed packs (slot-full or oversized
// fallback) copy into the envelope's binary tail — `binPack` byte lengths let the
// reader slice the three columns back out. Ordering stays single-channel:
// no pack ever splits across postMessage once the ring is armed.
// ---------------------------------------------------------------------------

// Reply writers can borrow column byte views for a synchronous scatter into
// the ring. Legacy callers may still request a contiguous binary tail.
export function encodeReplyForSab(reply, maxTailBytes = ENV_REPLY_RING_BYTES, { borrowColumns = false } = {}) {
  const pack = reply && reply.pack;
  if (!pack || typeof pack !== 'object') return { msg: reply, binTail: null };
  if (pack.sab === true) {
    const { scalars, kinds, typeIndex, ...desc } = pack;
    return { msg: { ...reply, pack: { ...desc } }, binTail: null };
  }
  const sLen = pack.scalars.byteLength;
  const kLen = pack.kinds.byteLength;
  const tLen = pack.typeIndex.byteLength;
  const tailBytes = sLen + tLen + kLen;
  if (tailBytes > maxTailBytes) {
    const scope = borrowColumns || maxTailBytes === ENV_REPLY_RING_BYTES ? 'reply ring' : 'cell';
    throw new Error(`sab envelope: binary tail ${tailBytes} exceeds ${maxTailBytes}-byte ${scope}`);
  }
  // Tail order [scalars | typeIndex | kinds] keeps the u16 column 2-aligned
  // regardless of record count.
  const columns = [pack.scalars, pack.typeIndex, pack.kinds]
    .map(column => new Uint8Array(column.buffer, column.byteOffset, column.byteLength));
  let binTail = columns;
  if (!borrowColumns) {
    binTail = new Uint8Array(tailBytes);
    let offset = 0;
    for (const column of columns) {
      binTail.set(column, offset);
      offset += column.byteLength;
    }
  }
  const { scalars, kinds, typeIndex, ...desc } = pack;
  return {
    msg: { ...reply, pack: { ...desc, binPack: [sLen, kLen, tLen] } },
    binTail,
  };
}

// Main←worker decode — the inverse of encodeReplyForSab. `packViewsFor` is the
// caller's SAB-slot view accessor ((sabSlot, count) => { scalars, kinds,
// typeIndex }) or null when the main side holds no arena binding (array-backed
// packs still decode — they need no arena). Returns a reply whose `pack` is
// the same shape postMessage used to deliver.
export function decodeReplyFromSab(msg, bin, packViewsFor) {
  const pack = msg && msg.pack;
  if (!pack || typeof pack !== 'object') return msg;
  if (pack.sab === true) {
    const views = packViewsFor && packViewsFor(pack.sabSlot, pack.count);
    if (!views) return { ...msg, pack: { ...pack, scalars: new Float64Array(0), kinds: new Uint8Array(0), typeIndex: new Uint16Array(0) } };
    return { ...msg, pack: { ...pack, ...views } };
  }
  if (Array.isArray(pack.binPack)) {
    const [sLen, kLen, tLen] = pack.binPack;
    if (sLen + kLen + tLen > 0 && (!bin || bin.byteLength < sLen + kLen + tLen)) return msg;
    // A borrowed single-cell tail recycles on release. A reassembled burst
    // already owns an aligned buffer and needs no further copy.
    const tail = !bin ? new Uint8Array(0)
      : bin.buffer instanceof ArrayBuffer && bin.byteOffset === 0 ? bin : bin.slice(0);
    const scalars = new Float64Array(tail.buffer, 0, sLen / 8);
    const typeIndex = new Uint16Array(tail.buffer, sLen, tLen / 2);
    const kinds = new Uint8Array(tail.buffer, sLen + tLen, kLen);
    const { binPack, ...rest } = pack;
    return { ...msg, pack: { ...rest, scalars, kinds, typeIndex } };
  }
  return msg;
}

// Main-side pump: Atomics.waitAsync resolves on the writer's notify without
// blocking the frame thread. Returns a promise for the next reply seq past
// `seen`, or null when waitAsync is unavailable (caller falls back to
// postMessage / periodic drain).
export function sabEnvelopeAwaitReply(channel, seen, timeoutMs = 5000) {
  if (typeof Atomics.waitAsync !== 'function') return null;
  const current = Atomics.load(channel.header, SAB_REPLY_SEQ_INDEX);
  if (current !== seen) return Promise.resolve(current);
  const r = Atomics.waitAsync(channel.header, SAB_REPLY_SEQ_INDEX, seen, timeoutMs);
  if (!r.async) return Promise.resolve(Atomics.load(channel.header, SAB_REPLY_SEQ_INDEX));
  return r.value.then(() => Atomics.load(channel.header, SAB_REPLY_SEQ_INDEX), () => Atomics.load(channel.header, SAB_REPLY_SEQ_INDEX));
}
