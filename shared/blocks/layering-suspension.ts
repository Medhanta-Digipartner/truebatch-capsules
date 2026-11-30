import type { Block } from './format.js';

// Loop round 1 (30 Nov 2026, CAP-ITZ100): the drug-layering suspension of pellets, as the binder solution (T17 for the
// solvent at the target solids, ± tolerance C1, mixing time T13, appearance C4), with the drug named as the drug: it is
// suspended, not dissolved (the binder solution called it "Second material dissolved (e.g. polysorbate)").
export const layeringSuspension: Block = {
  id: 'layering-suspension', version: 1, name: 'Prepare the drug-layering suspension', checker: true,
  instruction: 'Add the solvent shown to the vessel and start the stirrer. Dissolve the binder (and any other material), then add the drug slowly and stir for the time shown. Pass the suspension through the screen and keep it stirred until it is sprayed.',
  fields: [
    { name: 'machine', label: 'Vessel with stirrer', kind: 'machine', types: ['vessel', 'tank', 'stirrer'] },
    { name: 'solventAdded', label: 'Solvent added', kind: 'number', unit: 'kg' },
    { name: 'mixStart', label: 'Start of mixing', kind: 'timer' },
    { name: 'mixEnd', label: 'End of mixing', kind: 'timer' },
    { name: 'appearance', label: 'Suspension even, no lumps, passed through the screen', kind: 'yes-no' },
  ],
  settings: [
    { name: 'drug', label: 'Drug (API) suspended', kind: 'quantity' },
    { name: 'binder', label: 'Binder dissolved (e.g. hypromellose)', kind: 'quantity', optional: true },
    { name: 'other', label: 'Other material dissolved (e.g. polysorbate)', kind: 'quantity', optional: true },
    { name: 'targetSolids', label: 'Target solids (% w/w)', kind: 'quantity' },
    { name: 'tolerance', label: 'Tolerance on the solvent (± %)', kind: 'number' },
    { name: 'mixTimeLimit', label: 'Mixing time limits', kind: 'limit' },
  ],
  calcs: [
    { name: 'makeUp', label: 'Solvent to add', template: 'T17', args: { mode: 'w/w', dry: [{ name: 'drug', quantity: '$drug' },
      { name: 'binder', quantity: '$binder?' }, { name: 'other material', quantity: '$other?' }], targetSolids: '$targetSolids', unit: 'kg' } },
    { name: 'solventCheck', label: 'Solvent added against the make-up', template: 'C1', args: { value: '$solventAdded', around: { centre: '$makeUp', name: 'solvent to add', plusMinusPercent: '$tolerance' } } },
    { name: 'mixTime', label: 'Mixing time', template: 'T13', args: { mode: 'duration', start: '$mixStart', end: '$mixEnd', limit: '$mixTimeLimit' } },
    { name: 'appearanceCheck', label: 'Appearance', template: 'C4', args: { question: 'Suspension even, no lumps, passed through the screen', answers: ['$appearance'], expected: ['yes'] } },
  ],
};
