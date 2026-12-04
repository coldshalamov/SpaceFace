// Browser stand-in for `node:fs`. Some simulation modules carry a static node:fs import for their Node-only
// paths (data readers, debug appenders). The still host never takes those paths; if one ever runs it throws.
const gone = (name) => () => { throw new Error(`node:fs ${name} called in the world-stills browser host`); };
export const readFileSync = gone('readFileSync');
export const readdirSync = gone('readdirSync');
export const appendFileSync = gone('appendFileSync');
export const writeFileSync = gone('writeFileSync');
export const existsSync = () => false;
export const statSync = gone('statSync');
export const mkdirSync = gone('mkdirSync');
export default { readFileSync, readdirSync, appendFileSync, writeFileSync, existsSync, statSync, mkdirSync };
