// Which pictures a finished GLSL stage really reads: conditionals resolved, declared but unread samplers left out,
// as a graphics driver does when it hands out texture units.
function resolveConditionals(source) {
  const defines = new Map();
  const lines = [];
  const open = [];
  const live = () => open.every(branch => branch.on);
  const evaluate = text => {
    let expression = text.replace(/\/\/.*$/, '')
      .replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (defines.has(a || b) ? '1' : '0'));
    for (let pass = 0; pass < 8 && /[A-Za-z_]/.test(expression); pass++) {
      expression = expression.replace(/[A-Za-z_]\w*/g, name => (defines.has(name) ? `(${defines.get(name) || 1})` : '0'));
    }
    return !!Function('return (' + expression + ')')();
  };
  for (const line of source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\\\r?\n/g, '').split('\n')) {
    const [, word, rest = ''] = /^\s*#\s*(\w+)\s*(.*)$/.exec(line) || [];
    const name = rest.trim().split(/\W/)[0];
    const branch = open.at(-1);
    if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
      const on = live() && (word === 'if' ? evaluate(rest) : defines.has(name) === (word === 'ifdef'));
      open.push({ on, taken: on || !live() });
    } else if (word === 'elif') {
      branch.on = !branch.taken && evaluate(rest);
      branch.taken ||= branch.on;
    } else if (word === 'else') { branch.on = !branch.taken; branch.taken = true; }
    else if (word === 'endif') open.pop();
    else if (!live()) continue;
    else if (word === 'define') {
      const [, id, call, body] = /^(\w+)(\([^)]*\))?\s*(.*)$/.exec(rest);
      defines.set(id, call ? '1' : body.replace(/\/\/.*$/, '').trim());
      lines.push(body);
    } else if (word === 'undef') defines.delete(name);
    else if (!word) lines.push(line.replace(/\/\/.*$/, ''));
  }
  return { text: lines.join('\n'), defines };
}

// Count after Three adds its own inputs and resolves instance vs batch layouts.
export function vertexSlots(source) {
  const { text } = resolveConditionals(source);
  let slots = 0;
  for (const [, type, names] of text.matchAll(/\b(?:attribute|in)\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+(?:\s*,\s*\w+)*)\s*;/g)) {
    slots += Number(/^mat([234])/.exec(type)?.[1] ?? 1) * names.split(',').length;
  }
  return slots;
}

export function readSamplers(source) {
  const { text, defines } = resolveConditionals(source);
  const samplers = [];
  for (const [, list] of text.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?[iu]?sampler\w+\s+([^;]+);/g)) {
    for (const declaration of list.split(',')) {
      const [, name, size] = /(\w+)\s*(?:\[\s*(\w+)\s*\])?/.exec(declaration.trim());
      if (text.match(new RegExp('\\b' + name + '\\b', 'g')).length < 2) continue;
      const count = size ? Number(size) || Number(defines.get(size)) : 1;
      if (!count) throw new Error(`${name}[${size}] has no size`);
      for (let i = 0; i < count; i++) samplers.push(size ? `${name}[${i}]` : name);
    }
  }
  return samplers;
}
