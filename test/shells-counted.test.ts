import { describe, expect, it } from 'vitest';
import { evaluate, materialUses, usedQuantity, type StepView } from '../shared/engine/index.js';
import { masterChecks, materialUnitChecks } from '../shared/master/checks.js';
import { masterSchema, type MasterDoc, type Step } from '../shared/master/schema.js';
import { capsule, unplaced } from './engine-fixture.js';

// P-10 (demo plant, 5 Dec 2026): capsule shells kept in nos in master data and MMS; TrueBatch Capsules weighed them in
// kg and MMS refused every weighing. Empty hard shells are now counted: issued by count, reconciled in nos.
const issue: Step = { key: 'issue-shells', block: { id: 'shell-issue', version: 1 }, checker: true, settings: { material: { formula: 'shell' } } } as unknown as Step;
const reconcile = (ref = 'filling/issue-shells/issued'): Step => ({ key: 'reconcile-shells', block: { id: 'shell-reconciliation', version: 1 }, checker: true,
  settings: { material: { formula: 'shell' }, issued: { ref }, accountabilityLimit: { low: '99.5', high: '100.0', unit: '%' } } }) as unknown as Step;
const weighShells: Step = { key: 'weigh-shells', block: { id: 'weigh', version: 1 }, checker: true, settings: { target: { formula: 'shell' }, tolerance: '0.5' } } as unknown as Step;
/** The fixture with the shells counted in the filling stage: issued first, reconciled before the stage yield. */
function counted(change?: (d: MasterDoc) => void): MasterDoc {
  const d = capsule();
  const fill = d.stages.find((s) => s.key === 'filling')!;
  fill.steps.unshift(structuredClone(issue));
  fill.steps.splice(fill.steps.length - 1, 0, reconcile());
  change?.(d);
  return masterSchema.parse(d);
}
const shellProblems = (d: MasterDoc) => unplaced(masterChecks(masterSchema.parse(d))).filter((p) => p.level === 'error' && /shell/i.test(p.message)).map((p) => `${p.path}: ${p.message}`);
const filling = (d: MasterDoc) => d.stages.find((s) => s.key === 'filling')!;

describe('P-10 master check: counted shells', () => {
  it('TC-01 shells issued by count and reconciled from that issue: no problem', () => {
    expect(shellProblems(counted())).toEqual([]);
  });
  it('TC-01 a counted issue without its reconciliation, or one reconciled from another quantity, is refused', () => {
    expect(shellProblems(counted((d) => { filling(d).steps.splice(filling(d).steps.findIndex((t) => t.key === 'reconcile-shells'), 1); })))
      .toEqual([expect.stringMatching(/steps\[0\]: .*issued by count but has no reconciliation/)]);
    expect(shellProblems(counted((d) => { filling(d).steps.find((t) => t.key === 'reconcile-shells')!.settings.issued = { ref: 'filling/fill/meanWeight' }; })))
      .toEqual([expect.stringMatching(/settings\.issued: The shells issued come from the issue step of the same shells/)]);
  });
  it('TC-01 the shells are counted or weighed, never both; only the empty hard shell line is counted', () => {
    expect(shellProblems(counted((d) => { d.stages[1]!.steps.unshift(structuredClone(weighShells)); }))).toEqual([expect.stringMatching(/issued by count and weighed too/)]);
    expect(shellProblems(counted((d) => { filling(d).steps[0]!.settings.material = { formula: 'mcc' }; })).some((p) => /Microcrystalline cellulose is not the empty shell line/.test(p))).toBe(true);
    expect(shellProblems(counted((d) => { d.header.shellType = 'soft gelatin'; })).some((p) => /A soft gel has no empty shells to count/.test(p))).toBe(true);
  });
  it('TC-01 master data\'s unit: a material kept in nos is never weighed (count the shells); counted shells are kept as a count', () => {
    const weighed = capsule();
    weighed.stages[1]!.steps.unshift(weighShells);
    expect(materialUnitChecks(weighed, [{ itemId: 'mat-shl', code: 'PM-S001', unit: 'nos' }]).map((p) => p.message))
      .toEqual([expect.stringMatching(/^PM-S001 Empty hard gelatin capsule size 1 is kept in nos in master data \(MMS counts its lots\), but Granulation › 1\. .* weighs it: count the shells instead, with "Issue the empty capsule shells \(counted\)"/)]);
    expect(materialUnitChecks(weighed, [{ itemId: 'mat-shl', code: 'PM-S001', unit: 'kg' }])).toEqual([]);
    expect(materialUnitChecks(weighed, [{ itemId: 'mat-shl', code: 'PM-S001', unit: null }])).toEqual([]);
    // Another material kept as a count and weighed: refused too, without the shell advice.
    expect(materialUnitChecks(capsule(), [{ itemId: 'mat-api', code: 'MAT-001', unit: 'Nos' }]).map((p) => p.message))
      .toEqual([expect.stringMatching(/kept in Nos in master data .* weighs it: weigh a material kept by weight, or ask for its unit in master data to be a weight$/)]);
    expect(materialUnitChecks(counted(), [{ itemId: 'mat-shl', code: 'PM-S001', unit: 'nos' }])).toEqual([]);
    expect(materialUnitChecks(counted(), [{ itemId: 'mat-shl', code: 'PM-S001', unit: 'kg' }]).map((p) => p.message))
      .toEqual([expect.stringMatching(/is kept in kg in master data, but Filling › 1\. .* counts it: weigh the shells/)]);
  });
});

describe('P-10 the counted shells in the batch', () => {
  const doc = counted();
  const si = doc.stages.findIndex((s) => s.key === 'filling');
  const ti = (key: string) => doc.stages[si]!.steps.findIndex((t) => t.key === key);
  const view = (key: string, values: Record<string, unknown>, o: { done?: boolean; stockUnit?: string } = {}) => ({ key: { stage: si, sub: 1, step: ti(key), round: 1 }, id: `${si}.1.${ti(key)}.1`,
    values, results: {}, events: o.done === false ? [] : [{ kind: 'done', payload: o.stockUnit ? { stockUnit: o.stockUnit } : {} }] }) as unknown as StepView;

  it('the reconciliation: issued = filled + destroyed + returned, in nos, against the accountability limits', () => {
    const key = { stage: si, sub: 1, step: ti('reconcile-shells'), round: 1 };
    const events = [{ kind: 'value', stage: si, sub: 1, step: ti('issue-shells'), round: 1, person: 1, at: new Date('2026-11-15T08:00:00Z'), payload: { values: { issued: { value: '102000', unit: 'units' } } } },
      { kind: 'done', stage: si, sub: 1, step: ti('issue-shells'), round: 1, person: 1, at: new Date('2026-11-15T08:01:00Z'), payload: {} }] as never;
    const n = (value: string) => ({ value, unit: 'units' });
    const ok = evaluate(doc, events, key, { used: n('100900'), destroyed: n('300'), returned: n('750') }).accountability!;
    expect(ok.ok && ok.shown).toMatch(/^\(100900 units filled \+ 300 units destroyed \+ 750 units returned\) ÷ 102000 units × 100 = 99\.95 %; unaccounted 102000 units − 101950 units = 50 units/);
    expect(ok.ok && ok.check?.pass).toBe(true);
    const short = evaluate(doc, events, key, { used: n('100000'), destroyed: n('300'), returned: n('750') }).accountability!;
    expect(short.ok && short.check?.pass).toBe(false);
  });

  it('MMS books the shells issued less those returned once the reconciliation is signed, in master data\'s count name', () => {
    const issued = view('issue-shells', { lot: 'NV/23/0021', issued: { value: '102000', unit: 'units' } }, { stockUnit: 'nos' });
    const st = doc.stages[si]!.steps[ti('issue-shells')]!;
    const rec = (done: boolean) => view('reconcile-shells', { used: { value: '100900', unit: 'units' }, destroyed: { value: '300', unit: 'units' }, returned: { value: '750', unit: 'units' } }, { done });
    expect(usedQuantity(doc, st, issued.values, {}, [issued, rec(false)])).toEqual({ value: '102000', unit: 'units' });
    expect(usedQuantity(doc, st, issued.values, {}, [issued, rec(true)])).toEqual({ value: '101250', unit: 'units' });
    expect(materialUses(doc, [issued, rec(true)]).map((u) => `${u.lot} ${u.quantity.value} ${u.quantity.unit}`)).toEqual(['NV/23/0021 101250 nos']);
  });
});
