import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import traversal from '@babel/traverse';

const traverse = traversal.default ?? traversal;
const resources = new Set(['hp', 'hull', 'shield', 'armor', 'cap']);

// Saved observation and radio records report a 0..1 fraction. Neither owns
// entity hit points. Only plain writes to these two local hull fields qualify.
const hullFractions = [
  { file: 'src/ai/enemyMind/runtime.js', receiver: 'obs' },
  { file: 'src/ai/enemyMind/runtime.js', receiver: 'msg' },
];

function keyName(node) {
  const key = node.property ?? node.key;
  return key?.type === 'StringLiteral' ? key.value : !node.computed && key?.name;
}

// Read the syntax so equality tests stay reads and Object.assign cannot hide
// the same mutation under an object literal or a shorthand property.
function scanWrites(source, visit) {
  function member(node, op) {
    if (node.type === 'MemberExpression') visit(node.object, keyName(node), op, node.loc.start.line);
  }
  traverse(parse(source, { sourceType: 'module' }), {
    noScope: true,
    AssignmentExpression({ node }) { member(node.left, node.operator); },
    UpdateExpression({ node }) { member(node.argument, node.operator); },
    UnaryExpression({ node }) { if (node.operator === 'delete') member(node.argument, node.operator); },
    CallExpression({ node }) {
      const { callee, arguments: [target, ...sources] } = node;
      if (callee.object?.name !== 'Object' || keyName(callee) !== 'assign') return;
      for (const src of sources) {
        for (const field of src.properties ?? []) {
          visit(target, keyName(field), 'Object.assign', field.loc.start.line);
        }
      }
    },
  });
}

// Both firing and disarming belong to src/systems/aiFireIntent.js.
function fireField(receiver, field) {
  return (field === 'fire' || field === 'fireGroup')
    && (receiver.name === 'intent' || keyName(receiver) === 'intent');
}

export function hasLegacyFireIntentMutation(source) {
  let found = false;
  scanWrites(source, (receiver, field) => { if (fireField(receiver, field)) found = true; });
  return found;
}

export function assertAIIntentOwnership(files) {
  const unused = new Set(hullFractions);
  for (const [file, source] of files) {
    scanWrites(source, (receiver, field, op, line) => {
      assert(!fireField(receiver, field), `${file}:${line} must not use legacy intent fire shortcuts`);
      if (!resources.has(field)) return;
      // The this.cap exclusion is specific to the brain's array capacity.
      if (file === 'src/ai/core/brain.js' && receiver.type === 'ThisExpression' && field === 'cap') return;
      const allowed = field === 'hull' && op === '=' && receiver.type === 'Identifier'
        && hullFractions.find(row => row.file === file && row.receiver === receiver.name);
      assert(allowed, `${file}:${line} must not mutate combat resources directly (${field})`);
      unused.delete(allowed);
    });
  }
  for (const { file, receiver } of unused) assert.fail(`Stale hull fraction exception: ${file} ${receiver}.hull`);
}
