// src/data/rowIndex.js — one frozen id→row index per content table (I27, I28).
// frozenIndex is the only builder for shared lookup tables: insertion order equals the
// array order (a duplicate id keeps the last row, exactly like `new Map`), `get` returns
// undefined on a miss, and the index itself cannot be mutated at runtime. The rows are
// NOT frozen — runtime code may stamp fields on them.
export function frozenIndex(rows, keyOf = (row) => row.id, valueOf = (row) => row) {
  const index = new Map(rows.map((row) => [keyOf(row), valueOf(row)]));
  const refuse = (op) => {
    throw new Error(`rowIndex: shared indexes are frozen — ${op}() on a shared lookup table is not allowed; own the change in the data module instead`);
  };
  index.set = () => refuse('set');
  index.delete = () => refuse('delete');
  index.clear = () => refuse('clear');
  return index;
}
