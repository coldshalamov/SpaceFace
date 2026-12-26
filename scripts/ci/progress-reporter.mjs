// node --test reporter: names each test file as it starts and ends. A runner that dies uploads
// nothing, but its job log survives, so the files started and never ended name what killed it.
import path from 'node:path';

export default async function* progress(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:dequeue' && type !== 'test:complete') continue;
    // The entry for a whole file is the top-level one named after it.
    if (data?.nesting !== 0 || !data.file || !String(data.name).endsWith('.test.mjs')) continue;
    const file = path.relative(process.cwd(), data.file).replace(/\\/g, '/');
    yield `${type === 'test:dequeue' ? 'start' : 'end'} ${file}\n`;
  }
}
