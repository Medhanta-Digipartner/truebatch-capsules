import { describe, expect, it } from 'vitest';
import { rollerCompact } from '../shared/blocks/roller-compact.js';
import { evaluate } from '../shared/engine/values.js';
import { headline } from '../shared/engine/plain.js';
import { masterChecks } from '../shared/master/checks.js';
import { batchQuantityText, dispensedText, inCalcOrder } from '../server/batch-record.js';
import { capsule, ev } from './engine-fixture.js';

// Loop round 3 (Capsules, 1 Dec 2026): display items of TC260016 / TC260018.
describe('loop round 3 (Capsules): display', () => {
  it('macrogol (polyethylene glycol) is no processing aid; polyethylene still asks', () => {
    const asks = (name: string) => { const d = capsule(); d.formula[4]!.name = name; return masterChecks(d).some((p) => p.question?.key === 'removed/mcc'); };
    expect(asks('Macrogol 400 (polyethylene glycol 400)')).toBe(false);
    expect(asks('Polyethylene oxide')).toBe(false);
    expect(asks('Polyethylene')).toBe(true);
  });

  it('one weighing in one style: the target, its check and the formula table at the decimals weighed (0.120000 kg from 120.000 g)', () => {
    const d = capsule();
    d.formula.find((l) => l.key === 'pvp')!.mgPerCapsule = '1.2';
    const w = { gross: { value: '0.170000', unit: 'kg' }, tare: { value: '0.050000', unit: 'kg' } };
    const r = evaluate(d, [ev('started', '0.1.0.1'), ev('value', '0.1.0.1', { payload: { values: w } })], { stage: 0, sub: 1, step: 0, round: 1 }, w);
    expect(headline(r.net!)).toBe('0.120000 kg');
    expect(headline(r.target!)).toBe('0.120000 kg');
    expect(r.netCheck).toMatchObject({ check: { shown: expect.stringMatching(/^0\.120000 kg is 0\.0 % from 0\.120000 kg \(target\)/) } });
    expect(dispensedText(r.net!, r.target)).toBe('0.120000 kg (target 0.120000 kg)');
    // The formula table's batch quantity to the decimals of the weighing target (port of Tablets, round 3 Liquids item 16; before weighing at least 4 significant figures).
    expect(batchQuantityText({ ok: true, value: '0.12', unit: 'kg', shown: '' } as never, 6)).toBe('0.120000 kg');
    expect(batchQuantityText({ ok: true, value: '0.12', unit: 'kg', shown: '' } as never)).toBe('0.1200 kg');
    // A non-weighed solvent line shows fixed decimals (no sub-one significant-figure bump): 0.850, not 0.8500 (loop round 6, formula table).
    expect(batchQuantityText({ ok: true, value: '0.85', unit: 'kg', shown: '' } as never, 3, true)).toBe('0.850 kg');
  });

  it('roller compaction results in the order of the block, whatever order the record keeps them in', () => {
    const stored = Object.fromEntries(['finished', 'gapCheck', 'finesCheck', 'forceCheck', 'screenCheck', 'densityCheck', 'meanThickness', 'feedSpeedCheck', 'rollSpeedCheck'].map((n) => [n, n]));
    expect(inCalcOrder(rollerCompact, stored).map(([n]) => n)).toEqual(['forceCheck', 'gapCheck', 'rollSpeedCheck', 'feedSpeedCheck', 'meanThickness', 'densityCheck', 'finesCheck', 'screenCheck', 'finished']);
  });
});
