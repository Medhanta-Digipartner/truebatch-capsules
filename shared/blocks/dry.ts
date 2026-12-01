import type { Block } from './format.js';

// Dry to an LOD limit: used as repeat-until, a new round of drying until the LOD is within the limit. Pellets are dried
// in the machine that layered them (loop round 1, 30 Nov 2026): a Wurster coater or a rotor processor is a dryer too.
export const dry: Block = {
  id: 'dry', version: 1, name: 'Dry to an LOD limit', checker: false, stop: 'lodCheck',
  instruction: 'Dry the granules, take a sample and record the loss on drying.',
  fields: [
    { name: 'machine', label: 'Dryer', kind: 'machine', types: ['dryer', 'drier', 'fbd', 'fluid bed', 'wurster', 'rotor'] },
    { name: 'inletTemp', label: 'Inlet temperature', kind: 'number', unit: '°C' },
    { name: 'lod', label: 'Loss on drying', kind: 'number', unit: '%' },
  ],
  settings: [{ name: 'lodLimit', label: 'LOD limit', kind: 'limit' }],
  calcs: [{ name: 'lodCheck', label: 'LOD against limit', template: 'C1', args: { value: '$lod', limit: '$lodLimit' } }],
};

/**
 * Loop round 2 (1 Dec 2026, TC260013): the words of a drying step follow its machine. Pellets (a stage that layers or
 * coats pellets, or a Wurster coater or rotor processor picked) are dried in the Wurster: "Dry the pellets in the
 * Wurster …", and the machine is called what was picked (before a pick: "Wurster or rotor processor"). Display only.
 */
export function dryWords(b: Block, stage: { steps: readonly { block: { id: string } }[] }, machine?: unknown): Block {
  if (b.id !== 'dry') return b;
  const type = machine && typeof machine === 'object' && 'type' in machine && typeof machine.type === 'string' ? machine.type.toLowerCase() : null;
  const pellets = /wurster|rotor/.test(type ?? '') || stage.steps.some((t) => ['pellet-coat', 'layering-suspension'].includes(t.block.id));
  if (!pellets) return b;
  const [label, inThe] = type === null ? ['Wurster or rotor processor', 'Wurster (or rotor processor)'] : type.includes('wurster') ? ['Wurster', 'Wurster']
    : type.includes('rotor') ? ['Rotor processor', 'rotor processor'] : ['Dryer', 'dryer'];
  // Loop round 4 (B8): the same words give the same block object, so the step screen's effects keyed on it run once.
  const of = worded.get(b) ?? new Map<string, Block>();
  worded.set(b, of);
  const known = of.get(label);
  if (known) return known;
  const out: Block = {
    ...b,
    instruction: `Dry the pellets in the ${inThe}, take a sample and record the loss on drying.`,
    fields: b.fields.map((f) => (f.name === 'machine' ? { ...f, label } : f)),
  };
  of.set(label, out);
  return out;
}
const worded = new WeakMap<Block, Map<string, Block>>();
