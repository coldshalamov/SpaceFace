// How an error is written down anywhere it may be shared: bounded, and with every
// machine-specific path collapsed. A pure leaf, so the simulation worker can use it too.

const MESSAGE_MAX = 240;
const INPUT_MAX = 20000;
const STACK_LINES = 3;
const STACK_LINE_MAX = 160;

// Strip the machine-specific part of any path or URL: a stack line from an Electron build or a
// failed fetch carries `file:///C:/Users/<name>/...`, which must never reach a pasted report.
// Each match collapses to its file name, keeping any `:line:col` tail, e.g. `main.js:12:5`.
//
// Covered: Windows drive and `\\?\` paths, UNC shares (`\\HOME-SERVER\Users\...`), file and
// http(s)/blob URLs, POSIX home trees (/Users, /home, /root, WSL /mnt/c/Users). An account or
// folder name may hold spaces ("Jane Doe"), and a JSON-escaped path doubles every backslash, so
// separators match as runs. A POSIX or file-URL folder name is up to four space-joined words that
// a slash follows directly, which keeps the sweep off the prose around a path. A home folder with
// nothing after it ("scandir '/Users/Jane Doe'") collapses to `<path>`, never to the account name.
const SEP = String.raw`[\\/]+`;
const DIR_WORD = String.raw`(?:[^\\/\s*?"<>|()']|'(?=[^\\/\s*?"<>|()']))+`; // an apostrophe only inside a name (O'Brien)
const DIR_NAME = `${DIR_WORD}(?: ${DIR_WORD}){0,3}`;
const LAST_WORD = String.raw`[^\\/\s*?"<>|()']*`;
const WIN_DIR = String.raw`(?:[^\\/:*?"<>|\r\n]+[\\/]+)*[^\\/:*?"<>|\s]*`;
const AFTER_BARE_HOME = String.raw`(?!'[^\\/\s*?"<>|()'])(?=['")\]<>,;]|$)`;
const PATH_RE = new RegExp([
  // A home folder that ends the path.
  String.raw`(?:\/mnt\/[A-Za-z])?\/(?:Users|home)\/` + DIR_NAME + AFTER_BARE_HOME,
  String.raw`[A-Za-z]:` + SEP + String.raw`(?:Users|Documents and Settings)` + SEP + DIR_NAME + AFTER_BARE_HOME,
  // Windows drive path, optionally `\\?\`-prefixed; directory segments may contain spaces.
  String.raw`(?:\\{2}\?\\)?[A-Za-z]:` + SEP + WIN_DIR,
  // UNC share: \\server\share\... (a JSON-escaped one has four leading backslashes; the bound keeps
  // a long run of backslashes from costing quadratic time).
  String.raw`\\{2,4}[^\\/\s:*?"<>|]+` + SEP + String.raw`[^\\/\s:*?"<>|]+(?:` + SEP + String.raw`(?:[^\\/:*?"<>|\r\n]+[\\/]+)*[^\\/:*?"<>|\s]*)?`,
  // file:// URLs, which can carry a raw space in a folder name.
  String.raw`file:\/\/[^\/\s()'"<>]*\/+(?:` + DIR_NAME + String.raw`[\\/]+)*` + LAST_WORD,
  // http(s):// and blob: URLs.
  String.raw`(?:https?|blob):\/\/[^\s()'"<>]*`,
  // POSIX home trees.
  String.raw`(?:\/mnt\/[A-Za-z])?\/(?:Users|home|root)\/(?:` + DIR_NAME + String.raw`\/+)*` + LAST_WORD,
].join('|'), 'g');

const BARE_HOME_RE = /^(?:(?:\/mnt\/[A-Za-z])?\/(?:Users|home)\/[^\\/]+|[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/]+)$/;

function collapsePath(token) {
  let t = token.replace(/[?#][^\s):]*/, '');
  const tail = /(?::\d+){1,2}$/.exec(t);
  const tailText = tail ? tail[0] : '';
  if (tail) t = t.slice(0, t.length - tailText.length);
  const parts = t.split(/[\\/]+/).filter(Boolean);
  const last = parts.length ? parts[parts.length - 1] : '';
  // Nothing nameable left (a bare drive root): say so rather than leave a hole.
  if (!last || /^[A-Za-z]:$/.test(last)) return '<path>' + tailText;
  // A bare share or home folder: its last word is a share or account name, not a file name.
  if (/^\\\\[^?]/.test(token) && parts.length <= 2) return '<path>' + tailText;
  if (BARE_HOME_RE.test(t)) return '<path>' + tailText;
  return last + tailText;
}

/** Remove user-specific paths from an error string. Safe on any input. */
export function sanitizeErrorText(text, max = MESSAGE_MAX) {
  let s;
  try { s = String(text == null ? '' : text); } catch (_) { s = '(unprintable)'; }
  // Only the head is ever kept, and a pasted error can be a megabyte of minified source.
  if (s.length > INPUT_MAX) s = s.slice(0, INPUT_MAX);
  s = s.replace(PATH_RE, collapsePath);
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function stackHead(stack) {
  if (typeof stack !== 'string' || !stack) return '';
  const lines = stack.split('\n').map((l) => l.trim()).filter(Boolean);
  // V8 stacks lead with "Name: message"; the message is recorded separately, so keep the frames.
  const frames = lines.filter((l) => /^at\s|@/.test(l));
  const head = (frames.length ? frames : lines.slice(1)).slice(0, STACK_LINES);
  return head.map((l) => sanitizeErrorText(l, STACK_LINE_MAX)).join(' | ');
}

/** An error as `{ message, stack }`: bounded, path-collapsed text. Never throws. */
export function describeError(err) {
  try {
    if (err && typeof err === 'object') {
      const message = err.message != null ? err.message : (err.name || err);
      return { message: sanitizeErrorText(message), stack: stackHead(err.stack) };
    }
  } catch (_) { /* fall through to the plain-string description */ }
  return { message: sanitizeErrorText(err == null ? 'unknown error' : err), stack: '' };
}
