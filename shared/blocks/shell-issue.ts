import type { Block } from './format.js';

// P-10 (demo plant, 5 Dec 2026: shells kept in nos in master data and MMS, weighed in kg here): empty hard capsule shells
// are COUNTED, as they are bought, issued and reconciled. Issue of the master's shell line by count from a released lot
// (TC-12, TC-16), as a packing material is issued (pack-material-issue): the lot, the number of shells issued and the
// label. MMS books the shells issued less those its reconciliation returns (material_use_v1, in master data's count name).
// A shell kept by weight is weighed instead (weigh).
export const shellIssue: Block = {
  id: 'shell-issue', version: 1, name: 'Issue the empty capsule shells (counted)', gmp: 'weighing', checker: true, title: 'Issue {material}',
  instruction: 'Issue the empty capsule shells from a released lot. Count the shells issued (full boxes as labelled, plus the loose shells counted).',
  fields: [
    { name: 'lot', label: 'Lot', kind: 'lot' },
    { name: 'issued', label: 'Shells issued', kind: 'number', unit: 'units' },
    { name: 'matches', label: 'Label matches the master: material code, shell size, colour and print', kind: 'yes-no' },
  ],
  settings: [
    { name: 'material', label: 'Empty capsule shells', kind: 'material' },
  ],
  calcs: [
    { name: 'matchesCheck', label: 'Shells as in the master', template: 'C4', args: { question: 'Material code, shell size, colour and print as in the master', answers: ['$matches'], expected: ['yes'] } },
  ],
};
