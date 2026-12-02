import { describe, expect, it } from 'vitest';
import { findBlock } from '../shared/blocks/index.js';
import { masterChecks } from '../shared/master/checks.js';
import type { MasterDoc } from '../shared/master/schema.js';
import { workedExample } from '../web/src/designer/example.js';
import { answerDoc, packingMaterials, qtyText, typedClaim, unitOptions, workedText } from '../web/src/designer/model.js';
import { capsule } from './engine-fixture.js';
import { packing, pack } from './packing-fixture.js';

// Screen round 2 Dec 2026 (Capsules, display items D1-D7).

/** The fixture with a uniformity by weight step after filling, its label claim from the API line. */
function withUbw(claim?: string): { d: MasterDoc; si: number; ti: number } {
  const d = capsule();
  if (claim) d.formula[0]!.labelClaim = claim;
  const si = d.stages.findIndex((s) => s.key === 'filling');
  d.stages[si]!.steps.splice(1, 0, { key: 'ubw', block: { id: 'uniformity-by-weight', version: 1 }, checker: true, waitForCheck: false, critical: false, flow: { kind: 'none' },
    settings: { coating: 'hard capsule', labelClaim: { formula: 'api' } } });
  return { d, si, ti: 1 };
}

describe('screen round 2 Dec 2026 (Capsules)', () => {
  it('D1: the worked example of uniformity by weight starts from the master\'s weights and gives a result, not an error', () => {
    const { d, si, ti } = withUbw('100 mg');
    const ex = workedExample(d, si, ti);
    const c1 = ex.values.c1 as { value: string; unit: string }[];
    // Full = the fill (250.0 mg, a little spread) + the shell (75.0 mg); then the shell.
    expect(c1.map((x) => x.value)).toEqual(['323.8', '75.0']);
    expect(ex.values.assay).toEqual({ value: '99.0', unit: '%' });
    expect(ex.results.acceptance).toMatchObject({ ok: true });
    // A label claim the author types starts at the API line's claim, never "0 µg".
    expect(typedClaim(d, 'mass')).toBe('100 mg');
    expect(typedClaim(capsule(), 'mass')).toBe('0 mg');
  });

  it('D2: the calculation preview: no trailing zeros, thousands separators, no material name at the end of a line', () => {
    expect(['0.52', '0.04', '0.06', '0.02014', '1.2625'].map((value) => qtyText({ ok: true, value, unit: 'kg', shown: '' })))
      .toEqual(['0.520 kg', '0.040 kg', '0.060 kg', '0.02014 kg', '1.263 kg']);
    expect(workedText('69.0 mg × 20000 capsules = 1.380 kg; then 1.380 kg − [(4.0607… kg − 4.000 kg)] = 1.319 kg Lactose monohydrate', 'Lactose monohydrate'))
      .toBe('69.0 mg × 20,000 capsules = 1.380 kg; then 1.380 kg − [(4.0607… kg − 4.000 kg)] = 1.319 kg');
  });

  it('D3: a packing master offers packaging items, and its material steps count or weigh as packing materials do', () => {
    const md = [{ code: 'API-1', category: 'starting' }, { code: 'PKG-ALU', category: 'packaging' }, { code: 'MAT-X', category: null }];
    expect(packingMaterials(md, false).map((m) => m.code)).toEqual(['PKG-ALU']);
    expect(packingMaterials(md, true)).toHaveLength(3);
    const issue = findBlock({ id: 'pack-material-issue', version: 1 })!;
    expect(unitOptions(packing(), issue)).toEqual(['units', 'm', 'g']);
    expect(unitOptions(packing(), issue, 'kg')).toEqual(['units', 'm', 'g', 'kg']);
    expect(unitOptions(capsule(), findBlock({ id: 'check', version: 1 })!)).toContain('mL');
  });

  it('D5: a cold-form (alu-alu) blister is not asked for forming temperature limits; a thermoformed one is', () => {
    const form = (d: MasterDoc) => masterChecks(d).filter((p) => p.path.endsWith('.settings.formLimit'));
    expect(form(packing())).toHaveLength(1);
    const cold = pack().materials.map((m) => (m.kind === 'forming film' ? { ...m, name: 'Cold-form aluminium laminate (alu-alu)' } : m));
    expect(form(packing({ materials: cold }))).toEqual([]);
  });

  it('D6: an answered label-claim question names the item once and no longer counts as to look at; an answer to the earlier wording still counts', () => {
    const d = capsule();
    d.formula[0]!.name = 'Examplol hydrobromide (hygroscopic; invented supplier lot)';
    const q = masterChecks(d).find((p) => p.question?.key === 'label-basis/api')!;
    expect(q.message.split('Examplol hydrobromide').length - 1).toBe(1);
    expect(q.question!.answer).toBeUndefined();
    const answered = answerDoc(d, q, `as ${d.formula[0]!.name}`, '');
    expect(masterChecks(answered).find((p) => p.question?.key === 'label-basis/api')!.question!.answer).toMatchObject({ choice: `as ${d.formula[0]!.name}` });
    const n = d.formula[0]!.name;
    const old = `Label claim for this master's market: is the strength of ${n} stated as ${n} or as the base, acid or element? The formula gives 100.0 mg of ${n} per capsule.`;
    const legacy = { ...d, answers: { 'label-basis/api': { about: old, choice: `as ${n}`, reason: '' } } };
    expect(masterChecks(legacy).find((p) => p.question?.key === 'label-basis/api')!.question!.answer).toBeDefined();
  });

  it('D7: fill limits that no longer sit around the header\'s nominal are named (never changed)', () => {
    const fill = (d: MasterDoc) => masterChecks(d).filter((p) => p.path === 'stages[2].steps[0].settings.meanLimit');
    expect(fill(capsule())).toEqual([]);   // 317.0-333.0 mg around 250.0 + 75.0 = 325.0 mg
    const edge = capsule();
    edge.header.fillWeightMg = '243.0';    // 318.0 mg: inside, at the low edge
    expect(fill(edge)).toEqual([expect.objectContaining({ level: 'warning', message: expect.stringContaining('318.0 mg (fill 243.0 mg + shell 75.0 mg) sits at the edge of 317.0 to 333.0 mg') })]);
    expect(edge.stages[2]!.steps[0]!.settings.meanLimit).toEqual({ low: '317.0', high: '333.0', unit: 'mg' });
    // Outside the limits: the weight-stage question only (asked before this round), not a second warning.
    const lower = capsule();
    lower.header.fillWeightMg = '230.0';
    expect(fill(lower).map((p) => p.question?.key)).toEqual(['weight-stage/filling/fill/meanLimit']);
  });
});
