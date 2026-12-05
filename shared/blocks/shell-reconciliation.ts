import type { Block } from './format.js';

// P-10: reconciliation of the counted empty capsule shells (copied from printed-reconciliation, TC-P6): the shells
// issued = filled into capsules + destroyed + returned to stores (T4), within the master's accountability limits; out of
// limits needs a deviation note (TC-18 mechanism). What goes back to stores comes off what MMS books as used.
export const shellReconciliation: Block = {
  id: 'shell-reconciliation', version: 1, name: 'Reconciliation of the empty capsule shells', gmp: 'yield', checker: true, title: 'Reconcile {material}',
  instruction: 'Count the shells filled into capsules (good, rejected and sample capsules), the empty shells destroyed (damaged, split or rejected at filling) and the unused shells going back to stores.',
  fields: [
    { name: 'used', label: 'Filled into capsules (good, rejected and sample capsules)', kind: 'number', unit: 'units' },
    { name: 'destroyed', label: 'Empty shells destroyed (damaged, split, rejected at filling)', kind: 'number', unit: 'units' },
    { name: 'returned', label: 'Returned to stores unused', kind: 'number', unit: 'units' },
  ],
  settings: [
    { name: 'material', label: 'Empty capsule shells', kind: 'material' },
    { name: 'issued', label: 'Shells issued', kind: 'quantity' },
    { name: 'accountabilityLimit', label: 'Accountability limits', kind: 'limit' },
  ],
  calcs: [
    { name: 'accountability', label: 'Shells accounted for', template: 'T4', args: { input: '$issued',
      parts: [{ name: 'filled', value: '$used' }, { name: 'destroyed', value: '$destroyed' }, { name: 'returned', value: '$returned' }],
      limit: '$accountabilityLimit' } },
  ],
};
