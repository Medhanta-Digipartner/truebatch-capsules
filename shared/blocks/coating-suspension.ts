import type { Block } from './format.js';

// Coating suspension: as the binder solution, for a coating powder at its target solids (T17). The suspension is used
// within the hold time of its preparation stage (TC-17).
export const coatingSuspension: Block = {
  id: 'coating-suspension', version: 1, name: 'Prepare the coating suspension', checker: true,
  instruction: 'Add the solvent shown to the vessel, stir to form a vortex and add the coating powder slowly. Stir for the time shown, then pass the suspension through the screen. Use it within its hold time.',
  fields: [
    { name: 'machine', label: 'Vessel with stirrer', kind: 'machine', types: ['vessel', 'tank', 'stirrer'] },
    { name: 'solventAdded', label: 'Solvent added', kind: 'number', unit: 'kg' },
    { name: 'mixStart', label: 'Start of mixing', kind: 'timer' },
    { name: 'mixEnd', label: 'End of mixing', kind: 'timer' },
    { name: 'appearance', label: 'Suspension even, no lumps, passed through the screen', kind: 'yes-no' },
  ],
  settings: [
    { name: 'powder', label: 'Coating powder quantity', kind: 'quantity' },
    { name: 'targetSolids', label: 'Target solids (% w/w)', kind: 'quantity' },
    { name: 'tolerance', label: 'Tolerance on the solvent (± %)', kind: 'number' },
    { name: 'mixTimeLimit', label: 'Mixing time limits', kind: 'limit' },
  ],
  calcs: [
    { name: 'makeUp', label: 'Solvent to add', template: 'T17', args: { mode: 'w/w', dry: [{ name: 'coating powder', quantity: '$powder' }], targetSolids: '$targetSolids', unit: 'kg' } },
    { name: 'solventCheck', label: 'Solvent added against the make-up', template: 'C1', args: { value: '$solventAdded', around: { centre: '$makeUp', name: 'solvent to add', plusMinusPercent: '$tolerance' } } },
    { name: 'mixTime', label: 'Mixing time', template: 'T13', args: { mode: 'duration', start: '$mixStart', end: '$mixEnd', limit: '$mixTimeLimit' } },
    { name: 'appearanceCheck', label: 'Appearance', template: 'C4', args: { question: 'Suspension even, no lumps, passed through the screen', answers: ['$appearance'], expected: ['yes'] } },
  ],
};

// Loop round 2 (1 Dec 2026, CAP-DCL75): an enteric or other coating made of several materials (a polymer, its
// plasticiser such as triethyl citrate, an anti-tacking agent such as talc): the optional plasticiser and anti-tack
// quantities count in the solids with the polymer, as the drug-layering suspension's binder and other material do.
// New masters use version 2; version 1 stays for the masters and batches that use it.
export const coatingSuspension2: Block = {
  ...coatingSuspension, version: 2,
  instruction: 'Add the solvent shown to the vessel and start the stirrer. Add the plasticiser and the anti-tacking agent (if the master names them), then add the coating powder or polymer slowly. Stir for the time shown, then pass the suspension through the screen. Use it within its hold time.',
  settings: [
    { name: 'powder', label: 'Coating powder or polymer quantity', kind: 'quantity' },
    { name: 'plasticiser', label: 'Plasticiser (e.g. triethyl citrate)', kind: 'quantity', optional: true },
    { name: 'antiTack', label: 'Anti-tacking agent (e.g. talc)', kind: 'quantity', optional: true },
    ...coatingSuspension.settings.filter((s) => s.name !== 'powder'),
  ],
  calcs: coatingSuspension.calcs.map((c) => (c.name !== 'makeUp' ? c : { ...c, args: { mode: 'w/w', dry: [{ name: 'coating powder', quantity: '$powder' },
    { name: 'plasticiser', quantity: '$plasticiser?' }, { name: 'anti-tacking agent', quantity: '$antiTack?' }], targetSolids: '$targetSolids', unit: 'kg' } })),
};
