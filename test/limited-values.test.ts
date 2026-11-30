// End-to-end run 29 Nov 2026 (found in TrueBatch Injectables, the same engine in every edition): an in-process bulk test
// with pH and assay limits in the master was signed, checked and its QA hold released with no result at all (every
// result field is optional), and the release review still said "Every value was within its limits". A value the
// master gives limits is now recorded before the step is signed; one left empty by an earlier signature is listed.
import { describe, expect, it } from 'vitest';
import { findBlock } from '../shared/blocks/index.js';
import { doneProblems, limitedFields, limitedMissing, openSteps, review, type StepEvent } from '../shared/engine/index.js';
import { at, ev, small } from './engine-fixture.js';

const SETTINGS = { tempLimit: { low: '55', high: '65', unit: '°C' }, viscosityLimit: { low: '1000', high: '3000', unit: 'mPa·s' }, waterLimit: { low: '38', high: '42', unit: '%' } };
const BASE = { temperature: { value: '60', unit: '°C' }, viscosity: { value: '2000', unit: 'mPa·s' }, output: { value: '100', unit: 'kg' } };
const FILLED = { ...BASE, water: { value: '40', unit: '%' } };
const doc = small([{ steps: [{ block: { id: 'gel-mass', version: 1 }, checker: true, settings: SETTINGS }] }]);
const started = ev('started', '0.1.0.1', { min: 0 });
const value = (values: object, min = 1) => ev('value', '0.1.0.1', { min, payload: { values: values as never } });
const view = (events: StepEvent[]) => openSteps(doc, events, at(30)).steps.find((s) => s.id === '0.1.0.1')!;
const said = (problems: string[]) => problems.filter((p) => p.endsWith('is not recorded: the master sets its limits'));
const v = (events: StepEvent[]) => doneProblems(doc, view(events), at(30));

describe('a value the master gives limits is recorded before the step is signed (the gel mass water content with its limits set)', () => {
  it('left empty: signing is refused, naming it', () => {
    expect(said(v([started, value(BASE)]))).toEqual(['Water content is not recorded: the master sets its limits']);
  });

  it('recorded: nothing is missing', () => {
    expect(said(v([started, value(FILLED)]))).toEqual([]);
    expect(limitedMissing(doc, view([started, value(FILLED)]))).toEqual([]);
  });

  it('its limits not set: the value stays optional', () => {
    const { waterLimit: _, ...rest } = SETTINGS;
    const d = small([{ steps: [{ block: { id: 'gel-mass', version: 1 }, checker: true, settings: rest }] }]);
    expect(said(doneProblems(d, openSteps(d, [started, value(BASE)], at(30)).steps[0]!, at(30)))).toEqual([]);
  });

  it('a step signed with it empty (before this rule) is listed by the release review, never as within its limits', () => {
    const r = review(doc, [started, value(BASE), ev('done', '0.1.0.1', { min: 2 })], [], at(30));
    expect(r.notRecorded).toEqual([{ step: '0.1.0.1', label: 'Water content' }]);
    expect(r.outOfLimits).toEqual([]);
    // Not signed yet: nothing to list (the step itself says what is missing).
    expect(review(doc, [started, value(BASE)], [], at(30)).notRecorded).toEqual([]);
  });
  it('the floor does not call such a value "(if it applies)": it is one of the fields the master gives limits (display 1 Dec 2026)', () => {
    const st = doc.stages[0]!.steps[0]!;
    const block = findBlock(st.block)!;
    const limited = limitedFields(block, block.fields, st.settings);
    expect(limited.length).toBeGreaterThan(0);
    // The same values the step asks for before it is signed (all empty here).
    expect(limited.map((f) => f.label).sort()).toEqual([...limitedMissing(doc, view([started]))].sort());
  });
});
