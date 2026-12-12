import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parse } from '@babel/parser';
import { traverseFast } from '@babel/types';

function sourceUrlPath(root, filePath) {
  const absoluteRoot = resolve(root);
  const absoluteFile = resolve(filePath);
  const rel = relative(absoluteRoot, absoluteFile);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`) || resolve(absoluteRoot, rel) !== absoluteFile) {
    throw new Error(`Dev worker source is outside the served project root: ${filePath}`);
  }
  return `/${rel.split(sep).join('/')}`;
}

function isImportMetaUrl(node) {
  if (!node || node.type !== 'MemberExpression') return false;
  const object = node.object;
  if (!object || object.type !== 'MetaProperty'
      || object.meta?.name !== 'import' || object.property?.name !== 'meta') return false;
  if (!node.computed) return node.property?.type === 'Identifier' && node.property.name === 'url';
  return node.property?.type === 'StringLiteral' && node.property.value === 'url';
}

/** Replace source-module import.meta.url with its same-origin URL in the raw dev tree. */
export function rewriteSourceModuleUrls(sourceText, filePath, root) {
  const sourcePath = sourceUrlPath(root, filePath);
  if (!sourceText.includes('import.meta')) return { contents: sourceText, changed: false, sourcePath };

  const ast = parse(sourceText, {
    sourceType: 'module',
    sourceFilename: filePath,
    plugins: ['importMeta', 'importAttributes'],
  });
  // Only substitute AST-confirmed spans. Building scopes and regenerating whole
  // modules for one URL was doing the bundler's parsing and printing work twice.
  const spans = [];
  const used = new Set();
  traverseFast(ast, node => {
    if (isImportMetaUrl(node)) spans.push(node);
    if (node.type === 'Identifier' && node.name.startsWith('_sfSourceGlobal')) used.add(node.name);
  });
  if (!spans.length) return { contents: sourceText, changed: false, sourcePath };
  let ref = '_sfSourceGlobal';
  while (used.has(ref)) ref += '_';
  const url = '(' + ref + '.self?.location ? new ' + ref + '.URL(' + JSON.stringify(sourcePath)
    + ', ' + ref + '.self.location.href).href : import.meta.url)';
  let start = ast.program.directives.at(-1)?.end ?? ast.program.interpreter?.end ?? 0;
  let contents = sourceText.slice(0, start) + '\nconst ' + ref + ' = globalThis;\n';
  for (const node of spans.sort((a, b) => a.start - b.start)) {
    contents += sourceText.slice(start, node.start) + url;
    start = node.end;
  }
  return { contents: contents + sourceText.slice(start), changed: true, sourcePath };
}

/** esbuild onLoad transform and exact source-byte capture for the dev worker provider. */
function loaderForPath(filePath) {
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  if (['.js', '.mjs', '.cjs'].includes(extension)) return 'js';
  if (extension === '.json') return 'json';
  if (extension === '.css') return 'css';
  if (extension === '.txt') return 'text';
  if (extension === '.base64') return 'base64';
  if (extension === '.binary') return 'binary';
  if (extension === '.dataurl') return 'dataurl';
  return 'file';
}

export function createSourceModuleUrlRewritePlugin({ root, onLoadInput = null } = {}) {
  if (!root) throw new TypeError('source URL rewriter requires the project root');
  return {
    name: 'spaceface-source-module-url',
    setup(build) {
      build.onLoad({ filter: /.*/ }, async (args) => {
        if (args.namespace !== 'file') return null;
        const absolutePath = resolve(root, args.path);
        const rel = relative(resolve(root), absolutePath);
        if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) return null;
        const sourceBytes = await readFile(absolutePath);
        if (typeof onLoadInput === 'function') onLoadInput(absolutePath, sourceBytes);
        const loader = loaderForPath(absolutePath);
        if (loader !== 'js' || !sourceBytes.includes('import.meta')) {
          return {
            contents: sourceBytes,
            loader,
            resolveDir: dirname(absolutePath),
            watchFiles: [absolutePath],
          };
        }
        const sourceText = sourceBytes.toString('utf8');
        const rewritten = rewriteSourceModuleUrls(sourceText, absolutePath, root);
        return {
          contents: rewritten.contents,
          loader: 'js',
          resolveDir: dirname(absolutePath),
          watchFiles: [absolutePath],
        };
      });
    },
  };
}
