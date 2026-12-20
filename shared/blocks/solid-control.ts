import { capsuleFill } from './capsule-fill.js';
import { dry } from './dry.js';
import { dryMix } from './dry-mix.js';
import type { Block, BlockField } from './format.js';
import { granulate } from './granulate.js';
import { lubricate } from './lubricate.js';
import { pelletCoat } from './pellet-coat.js';
import { sprayCoat } from './spray-coat.js';

// Client review, 20 Dec 2026: the critical process parameters (CPP) of the capsule steps, always read and always against
// limits. A step of a master made before keeps its version 1; a new master picks version 2.

const time = (name: string, label: string) => ({ name, label, kind: 'timer' as const });
const num = (name: string, label: string, unit: string, optional = false) => ({ name, label, kind: 'number' as const, unit, ...(optional ? { optional: true } : {}) });
const cpp = <T extends object>(x: T) => ({ ...x, cpp: true as const });
const limit = (name: string, label: string, optional = false) => ({ name, label, kind: 'limit' as const, ...(optional ? { optional: true } : {}) });
const within = (name: string, label: string, value: string, lim: string) => ({ name, label, template: 'C1', args: { value: `$${value}`, limit: `$${lim}` } });
const duration = (name: string, label: string, start: string, end: string, lim: string) => ({ name, label, template: 'T13', args: { mode: 'duration', start: `$${start}`, end: `$${end}`, limit: `$${lim}` } });
/** The fields, settings or calculations named, marked critical; a critical one is never left out (not optional). */
const critical = <T extends { name: string }>(xs: readonly T[], names: readonly string[]): T[] => xs.map((x) => {
  if (!names.includes(x.name)) return x;
  const { optional: _, ...rest } = x as T & { optional?: boolean };
  return cpp(rest) as unknown as T;
});
/** The limits named are asked for, no longer optional. */
const asked = <T extends { name: string }>(xs: readonly T[], names: readonly string[]): T[] => xs.map((x) => {
  if (!names.includes(x.name)) return x;
  const { optional: _, ...rest } = x as T & { optional?: boolean };
  return rest as unknown as T;
});

/** Dry mix, version 2: the speed and the time are critical. */
export const dryMix2: Block = {
  ...dryMix, version: 2, name: 'Dry mix for a time (critical parameters)',
  fields: critical(dryMix.fields, ['speed', 'mixStart', 'mixEnd']), settings: asked(dryMix.settings, ['speedLimit']), calcs: critical(dryMix.calcs, ['speedCheck', 'mixTime']),
};

/** Wet granulation, version 2: binder addition, impeller and chopper, kneading time, product temperature and the end point. */
export const granulate2: Block = {
  ...granulate, version: 2, name: 'Granulate to an end point (critical parameters)', checker: true,
  instruction: 'Add the binder over the time shown with the impeller and the chopper at the speeds shown. Knead until the end point is reached, then record the readings of the granulator.',
  fields: [
    granulate.fields[0]!, cpp(num('binderAdded', 'Binder solution added', 'kg')), cpp(time('addStart', 'Binder addition start')), cpp(time('addEnd', 'Binder addition end')),
    cpp(num('impeller', 'Impeller speed', 'rpm')), cpp(num('chopper', 'Chopper speed', 'rpm')), cpp(num('endPoint', 'End-point reading', 'kW')), cpp(time('endPointAt', 'End point reached at')),
    cpp(num('temperature', 'Product temperature at the end point', '°C')), { name: 'appearance', label: 'Granules even, no large lumps, no dry powder', kind: 'yes-no' } satisfies BlockField,
  ],
  settings: [limit('binderLimit', 'Binder solution limits'), limit('addTimeLimit', 'Binder addition time limits'), limit('impellerLimit', 'Impeller speed limits'), limit('chopperLimit', 'Chopper speed limits'),
    limit('kneadTimeLimit', 'Kneading time limits (from the end of the addition)'), ...granulate.settings, limit('temperatureLimit', 'Product temperature limits')],
  calcs: [
    cpp(within('binderCheck', 'Binder solution added', 'binderAdded', 'binderLimit')), cpp(duration('addTime', 'Binder addition time', 'addStart', 'addEnd', 'addTimeLimit')),
    cpp(within('impellerCheck', 'Impeller speed', 'impeller', 'impellerLimit')), cpp(within('chopperCheck', 'Chopper speed', 'chopper', 'chopperLimit')),
    cpp(duration('kneadTime', 'Kneading time', 'addEnd', 'endPointAt', 'kneadTimeLimit')), ...critical(granulate.calcs, ['endPointCheck']),
    cpp(within('temperatureCheck', 'Product temperature', 'temperature', 'temperatureLimit')),
    { name: 'appearanceCheck', label: 'Granules', template: 'C4', args: { question: 'Granules even, no large lumps, no dry powder', answers: ['$appearance'], expected: ['yes'] } },
  ],
};

/** Drying, version 2: inlet air, product temperature, air flow and time are critical, as the loss on drying is. */
export const dry2: Block = {
  ...dry, version: 2, name: 'Dry to an LOD limit (critical parameters)',
  instruction: 'Dry at the inlet temperature and air flow shown. Record the readings of the dryer, take a sample and record the loss on drying.',
  fields: [
    dry.fields.find((f) => f.name === 'machine')!, cpp(time('dryStart', 'Drying start')), cpp(num('inletTemp', 'Inlet temperature', '°C')), cpp(num('bedTemp', 'Product temperature', '°C')),
    cpp(num('airFlow', 'Inlet air flow', 'm³/h')), cpp(time('dryEnd', 'Drying end')), cpp(num('lod', 'Loss on drying', '%')),
  ],
  settings: [limit('inletLimit', 'Inlet temperature limits'), limit('bedLimit', 'Product temperature limits'), limit('airFlowLimit', 'Inlet air flow limits'), limit('timeLimit', 'Drying time limits'), ...dry.settings],
  calcs: [
    cpp(within('inletCheck', 'Inlet temperature', 'inletTemp', 'inletLimit')), cpp(within('bedCheck', 'Product temperature', 'bedTemp', 'bedLimit')), cpp(within('airFlowCheck', 'Inlet air flow', 'airFlow', 'airFlowLimit')),
    cpp(duration('dryTime', 'Drying time', 'dryStart', 'dryEnd', 'timeLimit')), ...critical(dry.calcs, ['lodCheck']),
  ],
};

/** Lubrication, version 2: the blender's speed and the time are critical (over-lubrication slows the dissolution). */
export const lubricate2: Block = {
  ...lubricate, version: 2, name: 'Lubricate (critical parameters)',
  fields: critical(lubricate.fields, ['mixStart', 'mixEnd']).flatMap((f) => (f.name === 'mixStart' ? [cpp(num('speed', 'Blender speed', 'rpm')) as BlockField, f] : [f])),
  settings: [...lubricate.settings, limit('speedLimit', 'Blender speed limits')],
  calcs: [...critical(lubricate.calcs, ['mixTime']), cpp(within('speedCheck', 'Blender speed', 'speed', 'speedLimit'))],
};

/** Pellets layered or coated, version 2: every parameter of the spray is critical and against limits, in every round. */
export const pelletCoat2: Block = {
  ...pelletCoat, version: 2, name: 'Layer or coat pellets (critical parameters)',
  fields: critical(pelletCoat.fields, ['inletTemp', 'bedTemp', 'sprayRate', 'airPressure', 'airVolume']),
  settings: [...asked(pelletCoat.settings, ['inletLimit', 'bedLimit', 'sprayRateLimit']), limit('airPressureLimit', 'Atomising air pressure limits'), limit('airVolumeLimit', 'Fluidising air volume limits')],
  calcs: [...critical(pelletCoat.calcs, ['inletCheck', 'bedCheck', 'sprayRateCheck']).filter((c) => c.name !== 'gain'), cpp(within('airPressureCheck', 'Atomising air pressure', 'airPressure', 'airPressureLimit')),
    cpp(within('airVolumeCheck', 'Fluidising air volume', 'airVolume', 'airVolumeLimit')), ...pelletCoat.calcs.filter((c) => c.name === 'gain')],
};

/** Capsule filling, version 2: the filler's speed and the vacuum that opens the shells are read in every round, beside the capsules' weight and length. */
export const capsuleFill2: Block = {
  ...capsuleFill, version: 2, name: 'Fill capsules with periodic checks (critical parameters)',
  instruction: 'Read the speed and the vacuum on the filling machine. Take 20 filled capsules and record their weights, then the closed length of 5 capsules. Look at the capsules: closed and locked, no dents or splits.',
  fields: capsuleFill.fields.flatMap((f): BlockField[] => (f.name === 'machine' ? [f, cpp(num('speed', 'Filling speed', 'capsules/min')), cpp(num('vacuum', 'Vacuum that opens the shells', 'bar'))] : [f])),
  settings: [limit('speedLimit', 'Filling speed limits'), limit('vacuumLimit', 'Vacuum limits'), ...capsuleFill.settings],
  calcs: [cpp(within('speedCheck', 'Filling speed', 'speed', 'speedLimit')), cpp(within('vacuumCheck', 'Vacuum', 'vacuum', 'vacuumLimit')), ...capsuleFill.calcs],
};

/** Film coating, version 2: every parameter of the spray is critical and against limits. */
export const sprayCoat2: Block = {
  ...sprayCoat, version: 2, name: 'Coat with periodic spray checks (critical parameters)',
  fields: critical(sprayCoat.fields, ['inletTemp', 'bedTemp', 'sprayRate', 'airPressure', 'speed']),
  settings: [...asked(sprayCoat.settings, ['inletLimit', 'bedLimit', 'sprayRateLimit']), limit('airPressureLimit', 'Atomising air pressure limits'), limit('speedLimit', 'Pan speed limits')],
  calcs: [...critical(sprayCoat.calcs, ['inletCheck', 'bedCheck', 'sprayRateCheck']).filter((c) => c.name !== 'gain'), cpp(within('airPressureCheck', 'Atomising air pressure', 'airPressure', 'airPressureLimit')),
    cpp(within('speedCheck', 'Pan speed', 'speed', 'speedLimit')), ...sprayCoat.calcs.filter((c) => c.name === 'gain')],
};

export const SOLID_CONTROL_BLOCKS: readonly Block[] = [dryMix2, granulate2, dry2, lubricate2, pelletCoat2, capsuleFill2, sprayCoat2];
