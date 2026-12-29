import { spawn } from 'node:child_process';

const NEWLINE = 0x0a;
export const DEFAULT_MAX_BLOB_BYTES = 16 * 1024 * 1024;

// Git can split any byte across stdout chunks, including a header or a
// separator. Only the declared byte count delimits a (possibly binary) blob.
export class BatchReader {
  index = 0;
  header = '';
  body = null;
  written = 0;

  constructor(paths, maxBlobBytes = DEFAULT_MAX_BLOB_BYTES) {
    this.paths = paths;
    this.maxBlobBytes = maxBlobBytes;
  }

  *push(chunk) {
    let offset = 0;
    while (offset < chunk.length) {
      const file = this.paths[this.index];
      if (this.index === this.paths.length) throw new Error('git cat-file --batch returned trailing bytes');
      if (!this.body) {
        const end = chunk.indexOf(NEWLINE, offset);
        // The path can contain spaces and non-ASCII bytes. Only the suffix matters.
        this.header += chunk.toString('latin1', offset, end < 0 ? chunk.length : end);
        if (end < 0) return;
        offset = end + 1;
        const header = this.header;
        this.header = '';
        if (header.endsWith(' missing')) {
          this.index++;
          yield null;
          continue;
        }
        const match = header.match(/ blob (\d+)$/);
        if (!match) throw new Error(`git cat-file --batch returned an invalid frame for ${file}`);
        const size = Number(match[1]);
        if (!Number.isSafeInteger(size) || size > this.maxBlobBytes) {
          throw new Error(`git cat-file blob exceeds the ${this.maxBlobBytes}-byte limit for ${file}`);
        }
        this.body = Buffer.allocUnsafe(size);
        this.written = 0;
      }
      const count = Math.min(chunk.length - offset, this.body.length - this.written);
      chunk.copy(this.body, this.written, offset, offset + count);
      this.written += count;
      offset += count;
      if (offset === chunk.length) return;
      if (chunk[offset++] !== NEWLINE) throw new Error(`git cat-file --batch body separator is missing for ${file}`);
      this.index++;
      yield this.body;
      this.body = null;
    }
  }

  finish() {
    if (this.body) throw new Error(`git cat-file --batch returned a truncated body for ${this.paths[this.index]}`);
    if (this.index < this.paths.length) throw new Error('git cat-file --batch returned an incomplete header');
  }
}

export function parseGitCatFileBatch(output, paths, { maxBlobBytes = DEFAULT_MAX_BLOB_BYTES } = {}) {
  if (!Buffer.isBuffer(output)) throw new TypeError('git cat-file output must be a Buffer');
  const reader = new BatchReader(paths ?? [], maxBlobBytes);
  const bodies = [...reader.push(output)];
  reader.finish();
  return bodies;
}

/** Read one blob at a time through one process, with backpressure from the consumer. */
export async function* streamGitCatFileBatch(commit, paths, {
  cwd, maxBlobBytes = DEFAULT_MAX_BLOB_BYTES, maxOutputBytes = Infinity, windowsHide = true,
} = {}) {
  if (!paths?.length) return;
  for (const file of paths) {
    if (/[\n\0]/.test(file)) throw new Error(`git cat-file path contains a line terminator: ${file}`);
  }
  const reader = new BatchReader(paths, maxBlobBytes);
  const child = spawn('git', ['cat-file', '--batch'], { cwd, windowsHide });
  const stderr = [];
  child.stderr.on('data', chunk => stderr.push(chunk));
  let failure;
  const closed = new Promise(resolve => {
    child.once('error', error => { failure = error; });
    child.stdin.once('error', error => { failure ??= error; });
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  try {
    child.stdin.end(paths.map(file => `${commit}:${file}\n`).join(''));
    let bytes = 0;
    for await (const chunk of child.stdout) {
      bytes += chunk.length;
      if (bytes > maxOutputBytes) throw new Error(`git cat-file --batch output exceeds the ${maxOutputBytes}-byte limit`);
      yield* reader.push(chunk);
    }
    const { code, signal } = await closed;
    if (failure) throw failure;
    if (code !== 0) {
      const detail = Buffer.concat(stderr).toString('utf8').trim();
      throw new Error(`git cat-file --batch failed${signal ? ' (' + signal + ')' : ''}: ${detail}`);
    }
    reader.finish();
  } finally {
    if (child.exitCode == null && child.signalCode == null) child.kill();
  }
}

export function readGitCatFileBatch(...args) {
  return Array.fromAsync(streamGitCatFileBatch(...args));
}
