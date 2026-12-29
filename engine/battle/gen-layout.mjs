// Writes battleLayout.js from layout.blood, so JavaScript and Blood can never disagree about a column.
export function layoutSource(blood) {
  const rows = [], offsets = new Map();
  for (const raw of blood.split('\n')) {
    const line = raw.split('//', 1)[0].trim();
    if (!/^pub\s+const\b/.test(line)) continue;
    const field = /^pub\s+const\s+(\w+)\s*:\s*(\w+)\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(line);
    if (!field) throw new Error(`layout.blood: expected a numeric literal in ${line}`);
    const [, name, type, literal] = field;
    const value = Number(literal);
    if (!Number.isFinite(value) || (type === 'u64' && (!Number.isSafeInteger(value) || value < 0))) {
      throw new Error(`layout.blood: invalid ${type} value for ${name}`);
    }
    if (type === 'u64') {
      if (offsets.has(name)) throw new Error(`layout.blood: duplicate offset ${name}`);
      offsets.set(name, value);
    }
    rows.push(`export const ${name} = ${value};`);
  }
  checkLanes(offsets);
  return `// Generated from engine/battle/layout.blood. Do not edit; run node scripts/engine/build-battle.mjs.\n${rows.join('\n')}\n`;
}

// Check storage independently. Codes such as C_NONE are u32 and may share a number with C_X.
function checkLanes(offsets) {
  function check(limit, fields) {
    let previous, end = 0;
    for (const name of fields.sort((a, b) => offsets.get(a) - offsets.get(b))) {
      const start = offsets.get(name);
      const width = name === 'F_LINE' ? offsets.get('LINE_MAX')
        : name === 'F_TOLD' ? offsets.get('TOLD_W') * offsets.get('TOLD_MAX')
        : limit === 'FULL_W_LEN' ? offsets.get('FULL_FLY_CAP') : 1;
      if (start < end) throw new Error(`layout.blood: ${previous} overlaps ${name}`);
      end = start + width;
      if (!(width > 0 && end <= offsets.get(limit))) throw new Error(`layout.blood: ${name} outside ${limit}`);
      previous = name;
    }
  }

  const names = [...offsets.keys()];
  for (const limit of ['H_LEN', 'F_LEN', 'K_W', 'O_COLS', 'Q_COLS', 'Z_W', 'C_COLS', 'FULL_W_LEN']) {
    const prefix = limit === 'FULL_W_LEN' ? 'FULL_W_FLY_' : limit[0] + '_';
    check(limit, names.filter(name => name !== limit && name.startsWith(prefix)));
  }
  // Only the unprefixed fields inside the two body tables share their storage.
  for (const [first, limit] of [['X', 'B_COLS'], ['KIND', 'U_COLS']]) {
    const start = names.indexOf(first), end = names.indexOf(limit);
    if (start < 0 && end < 0) continue;
    if (start < 0 || end <= start) throw new Error(`layout.blood: missing table boundary ${first} .. ${limit}`);
    check(limit, names.slice(start, end).filter(name => !name.includes('_')));
  }
}
