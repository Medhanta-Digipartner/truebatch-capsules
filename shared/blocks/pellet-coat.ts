import type { Block } from './format.js';

// Loop round 1 (30 Nov 2026, CAP-ITZ100): drug layering or a coat on pellets in a fluid-bed coater (Wurster, bottom
// spray) or a rotor processor, with pellet words: no pan, no capsules (the pellets are layered before any capsule
// exists). As the spray coat (F6): a round every N minutes, at most 30, the spray conditions against their limits (C1)
// and the weight gain of a counted pellet sample on the base the master chooses (T5); the rounds stop when the gain
// is within its limits.
export const pelletCoat: Block = {
  id: 'pellet-coat', version: 1, name: 'Layer or coat pellets (Wurster or rotor)', checker: false, stop: 'gain',
  periodic: { maxMinutes: 30 },
  instruction: 'Record the inlet and product temperatures, the spray rate, the atomising air pressure and the fluidising air volume (a rotor processor: its rotor speed too). Count and weigh 100 pellets and record their weight.',
  fields: [
    { name: 'machine', label: 'Wurster coater or rotor processor', kind: 'machine', types: ['wurster', 'rotor', 'fluid bed', 'fbd'] },
    { name: 'inletTemp', label: 'Inlet temperature', kind: 'number', unit: '°C' },
    { name: 'bedTemp', label: 'Product temperature', kind: 'number', unit: '°C' },
    { name: 'sprayRate', label: 'Spray rate', kind: 'number', unit: 'g/min' },
    { name: 'airPressure', label: 'Atomising air pressure', kind: 'number', unit: 'bar' },
    { name: 'airVolume', label: 'Fluidising air volume', kind: 'number', unit: 'm³/h' },
    { name: 'rotorSpeed', label: 'Rotor speed (rotor processor only)', kind: 'number', unit: 'rpm', optional: true },
    { name: 'pelletWeight', label: 'Weight of 100 pellets', kind: 'number', unit: 'mg' },
  ],
  settings: [
    // The weight of 100 pellets before this layer or coat: typed (from the starter cores' specification) or an
    // earlier round's or step's weight, never a batch quantity.
    { name: 'startWeight', label: 'Weight of 100 pellets before this layer or coat', kind: 'quantity', notBatch: 'tablet' },
    { name: 'base', label: 'Weight gain on (start: before this layer or coat; final: after it)', kind: 'text', options: ['start', 'final'] },
    { name: 'gainLimit', label: 'Weight gain limits', kind: 'limit' },
    { name: 'inletLimit', label: 'Inlet temperature limits', kind: 'limit', optional: true },
    { name: 'bedLimit', label: 'Product temperature limits', kind: 'limit', optional: true },
    { name: 'sprayRateLimit', label: 'Spray rate limits', kind: 'limit', optional: true },
  ],
  calcs: [
    { name: 'inletCheck', label: 'Inlet temperature', template: 'C1', args: { value: '$inletTemp', limit: '$inletLimit' } },
    { name: 'bedCheck', label: 'Product temperature', template: 'C1', args: { value: '$bedTemp', limit: '$bedLimit' } },
    { name: 'sprayRateCheck', label: 'Spray rate', template: 'C1', args: { value: '$sprayRate', limit: '$sprayRateLimit' } },
    { name: 'gain', label: 'Weight gain', template: 'T5', args: { before: '$startWeight', after: '$pelletWeight', mode: 'gain', base: '$base', limit: '$gainLimit' } },
  ],
};
