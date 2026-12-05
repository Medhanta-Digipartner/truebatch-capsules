/**
 * Master checks: pure checks over one master document. Each problem is an error (⛔, the version cannot be approved)
 * or a warning (⚠️), with the path to the item; an info line (ℹ️, round 45) only tells the author something to know. Template settings are checked by the templates library itself.
 * The calculation checks (calculationChecks below) are error-proofing of the calculations, not GMP rules.
 */
import { findBlock, type Block } from '../blocks/index.js';
import { Dec, c1WithinLimits, findUnit, t10Compensating, t11SaltFactor, t2Total, t8BatchScaling, type Q } from '../templates/index.js';
import { decimalsOf } from '../templates/core.js';
import { evaluate, lineField, lineQuantity, QUANTITY } from '../engine/values.js';
import { materialLines, PER_TABLET_HEADERS, type Answer, type FormulaLine, type Limit, type MasterDoc, type SettingValue, type Step } from './schema.js';
import { packingChecks } from './packing.js';
import { neededKind, unitKindProblem, what as kindWords } from './kinds.js';
import { isBalance } from '../engine/picks.js';
import { ipcCodes } from '../engine/lims.js';
import { lineWords, refWords, stageWords, stepWords } from './refs.js';

/** A warning the author answers: one of the options, with a reason when `needsReason`. */
export interface Question { key: string; options: string[]; needsReason: boolean; answer?: Answer }
export interface Problem { level: 'error' | 'warning' | 'info'; path: string; message: string; rule?: string; question?: Question }

/**
 * A message in plain words for the people who read it: without the internal codes of the rules (TC-11), templates
 * (T9) and failure cases (F0204) the code comments use. The rule stays in `rule` for the tests.
 */
export const plainWords = (m: string) => m
  .replace(/\s*\((?:TC-P?\d+|T\d+)\)/g, '')
  .replace(/\bF0\d{3}:\s*/g, '')
  .replace(/\s*\(F0\d{3}\)/g, '');

/** What stops "Send for review" and approval: an error, or a warning that needs an answer and has none. */
export const blocking = (p: Problem) => p.level === 'error' || (p.question !== undefined && !p.question.answer);

const DECIMAL = /^\d+(\.\d+)?$/;
// Neutral certificate values for checking a formula line's adjustment settings with the templates themselves.
const SAMPLE = { assay: { value: '100.0', unit: '%' }, water: { value: '0', unit: '%' }, lod: { value: '0', unit: '%' } };
const HERE = { stage: 0, sub: 1, step: 0, round: 1 };

export function masterChecks(doc: MasterDoc): Problem[] {
  const out: Problem[] = [];
  const error = (path: string, message: string, rule?: string) => out.push({ level: 'error', path, message, ...(rule ? { rule } : {}) });
  const warn = (path: string, message: string) => out.push({ level: 'warning', path, message });
  const twice = (keys: string[], path: string) => keys.forEach((k, i) => keys.indexOf(k) !== i && error(`${path}[${i}]`, `The key ${k} is used twice`));

  // A packing master (it has a pack) has its own checks instead of the formula and calculation checks.
  if (doc.pack) out.push(...packingChecks(doc));
  else { formulaChecks(doc, out, error); capsuleChecks(doc, error); fillLimitChecks(doc, warn); }

  twice(doc.stages.map((s) => s.key), 'stages');
  // TC-11: a master that weighs names the rooms its materials are weighed in (its balances are offered there).
  const weighs = doc.stages.some((s) => s.steps.some((t) => findBlock(t.block)?.fields.some((f) => f.kind === 'machine' && isBalance(f))));
  if (weighs && !doc.header.dispensingRooms?.length) error('header.dispensingRooms', 'The master weighs but names no dispensing rooms: choose them in the header (rooms of master data)', 'TC-11');
  doc.stages.forEach((s, si) => {
    const path = `stages[${si}]`;
    twice(s.steps.map((t) => t.key), `${path}.steps`);
    if (s.kind === 'sub-batch' && !s.count) error(path, 'A sub-batch stage needs the number of sub-batches');
    if (s.produces && !s.produces.holdHours) error(`${path}.produces`, `The intermediate ${s.produces.name} has no hold time`, 'TC-01');
    // Everything the plain view would show as "(not set)" is reported here (the plain view's sentences, describe.ts).
    if (!s.role.trim()) warn(path, `Stage ${s.name} names no responsible role`);
    if (!doc.pack && s.kind !== 'preparation' && !s.steps.some((t) => findBlock(t.block)?.gmp === 'yield')) error(path, `Stage ${s.name} has no yield step`);
    if (s.kind === 'preparation' && !doc.stages.some((x) => x.uses.includes(s.key))) warn(path, `No stage uses the preparation ${s.name}`);
    // TC-10: a stage worked in a room starts with line clearance.
    const clearance = s.steps.findIndex((t) => findBlock(t.block)?.gmp === 'line-clearance');
    if (s.roomTypes.length && clearance < 0) error(path, `Stage ${s.name} is worked in a room but has no line clearance step`, 'TC-10');
    if (clearance > 0 && !doc.pack) warn(`${path}.steps[${clearance}]`, `Line clearance is not the first step of ${s.name}`);
    // TC-11: a stage that works machines (not balances, nor the line a packing batch is issued to) or names a room
    // runs only in the rooms it allows (shared/engine/picks.ts).
    const placed = s.steps.some((t) => { const b = findBlock(t.block); return !b?.atIssue && b?.fields.some((f) => f.kind === 'room' || (f.kind === 'machine' && !isBalance(f))); });
    if (placed && !s.roomTypes.length) error(`${path}.roomTypes`, `Stage ${s.name}: choose the rooms this stage may run in (an area or a room of master data, in the stage settings)`, 'TC-11');
    for (const u of s.uses) {
      const pi = doc.stages.findIndex((x) => x.key === u);
      if (pi < 0) error(`${path}.uses`, `${stageWords(doc, u)} is no longer a stage: untick it under "Uses the intermediate of"`);
      else if (pi >= si) error(`${path}.uses`, `${stageWords(doc, u)} is not an earlier stage`);
      else if (!doc.stages[pi]!.produces) error(`${path}.uses`, `Stage ${doc.stages[pi]!.name} produces no intermediate`);
    }
    s.steps.forEach((st, ti) => {
      const p = `${path}.steps[${ti}]`;
      const block = findBlock(st.block);
      if (!block) return void error(`${p}.block`, `No block ${st.block.id} version ${st.block.version}`);
      if (block.packing && !doc.pack) error(p, `${block.name} is a packing step: a capsule master cannot use it`);
      if (!st.checker && (block.gmp || st.critical)) error(p, `${block.gmp ? `A ${block.gmp.replace('line-clearance', 'line clearance')} step` : 'A critical step'} needs a second-person check`, 'TC-08');
      if (st.critical && st.flow.kind === 'optional-with-reason') error(`${p}.flow`, 'A critical step cannot be optional');
      if (st.waitForCheck && !st.checker) warn(p, 'The next step waits for a check this step does not have');
      for (const bs of block.settings) if (!bs.optional && st.settings[bs.name] === undefined) error(`${p}.settings.${bs.name}`, `${bs.label} is not set`);
      for (const [name, v] of Object.entries(st.settings)) {
        const bs = block.settings.find((x) => x.name === name);
        const listed = !bs?.options || (typeof v === 'string' && bs.options.includes(v));
        const why = !bs ? `The block ${block.name} has no setting ${name}` : listed ? settingProblem(doc, si, ti, block, bs, st.settings, v) : `${bs.label}: choose one of ${bs.options!.join(', ')}`;
        if (why) error(`${p}.settings.${name}`, why);
        // TC-01: a limit (or a typed target) in a unit of another kind than the value it checks.
        const unit = typeof v === 'object' && 'unit' in v ? v.unit : typeof v === 'string' && bs?.kind === 'quantity' ? QUANTITY.exec(v)?.[3] : undefined;
        const wrong = !why && unit !== undefined ? unitKindProblem(block, name, st.settings, unit) : null;
        if (wrong) error(`${p}.settings.${name}`, wrong, 'TC-01');
      }
      // Loop round 4 (F7, TC-13): a step other than the weighing (a solution or suspension) that takes a line adjusted at
      // dispensing as written records the standard quantity, not what was weighed and charged: take the weighed quantity.
      if (block.gmp !== 'weighing') for (const bs of block.settings) {
        const v = st.settings[bs.name];
        const line = bs.kind === 'quantity' && !bs.formulaField && typeof v === 'object' && 'formula' in v && !v.adjusted ? doc.formula.find((l) => l.key === v.formula) : undefined;
        const a = line?.adjust;
        const how = a && [a.potency && 'potency', a.content && 'content', a.salt && 'salt factor', a.overage && 'overage', a.compensates?.length && 'compensating'].filter(Boolean).join(', ');
        if (how) out.push({ level: 'warning', path: `${p}.settings.${bs.name}`, rule: 'TC-13', message: `${bs.label} takes ${line!.name} as written in the formula, but ${line!.name} is adjusted when it is weighed (${how}): the record would show the standard quantity, not the quantity weighed and charged. Take the weighed quantity instead: under "An earlier step", the net weight of its weighing` });
      }
      // Screen round part 3 (port of Tablets, 2 Dec 2026): a weighing of a line adjusted for the lot (or compensated by a
      // filler) takes its adjusted quantity: the plain batch quantity would weigh it unadjusted, and its filler would
      // make up for an adjustment that was never weighed.
      if (WEIGHED_BLOCKS.includes(block.id) && !doc.pack) for (const bs of block.settings.filter((x) => x.kind === 'quantity' && !x.formulaField)) {
        const v = st.settings[bs.name];
        const line = typeof v === 'object' && v !== null && 'formula' in v && !v.adjusted ? doc.formula.find((l) => l.key === v.formula) : undefined;
        const why = line && plainWhy(doc, line);
        if (line && why) {
          const where = `${s.name} › ${stepWords(doc, s, st.key)}`;
          error(`${p}.settings.${bs.name}`, `${where}: the ${bs.label.toLowerCase()} is the plain batch quantity of ${line.name}, but ${why}: pick "${line.name}, adjusted for the lot" in ${where}`, 'TC-13');
        }
      }
      // A temperature recorded with optional limits left empty is recorded without a check (the disintegration
      // medium at 37 ± 2 °C, an inlet or forming temperature): a warning, so the author sets them or leaves them knowingly.
      for (const c of block.calcs) {
        const a = c.args as { value?: unknown; limit?: unknown };
        const lim = c.template === 'C1' && typeof a.limit === 'string' ? block.settings.find((x) => x.name === a.limit!.toString().slice(1) && x.optional) : undefined;
        const f = typeof a.value === 'string' ? block.fields.find((x) => x.name === (a.value as string).slice(1)) : undefined;
        // Screen round 2 Dec 2026 (D5): a cold-formed blister (alu-alu) has no forming heater: no forming temperature.
        if (block.id === 'forming-check' && lim?.name === 'formLimit' && coldFormOnly(doc)) continue;
        if (lim && f && findUnit(f.unit ?? '')?.kind === 'temperature' && st.settings[lim.name] === undefined) warn(`${p}.settings.${lim.name}`, `${f.label} is recorded but not checked: set the ${lim.label.toLowerCase()}`);
      }
      // A stage's yield (by mass) on an earlier stage's output while this stage adds formula materials (extragranular materials,
      // the lubricant): the base leaves out what the stage adds, so the yield reads above 100 %.
      const base = block.id === 'stage-yield' ? st.settings.theoretical : undefined;
      const from = base && typeof base === 'object' && 'ref' in base ? doc.stages.find((x) => x.key === base.ref.split('/')[0]) : undefined;
      if (from && from !== s && !doc.pack) {
        // A setting that reads a line's label claim (formulaField) adds nothing.
        const reads = (x: (typeof s.steps)[number], n: string) => !!findBlock(x.block)?.settings.find((b) => b.name === n)?.formulaField;
        const added = [...new Set(s.steps.flatMap((x) => Object.entries(x.settings).filter(([n]) => !reads(x, n)).map(([, v]) => v)).flatMap((v) => (typeof v === 'object' && 'formula' in v ? [v.formula] : [])))]
          .map((k) => doc.formula.find((l) => l.key === k)?.name).filter((n): n is string => !!n);
        if (added.length) error(`${p}.settings.theoretical`, `The yield of ${s.name} is worked out on the output of ${from.name} only, but ${s.name} adds ${added.join(' and ')}: the yield would read above 100 %. Take the theoretical fill batch weight (or a quantity that includes what this stage adds) as the theoretical quantity`);
      }
      // A calculation that needs no recorded value is worked out now (e.g. a liquid make-up, T17): a refusal must be fixed.
      const now = evaluate(doc, [], { stage: si, sub: 1, step: ti, round: 1 }, {});
      for (const c of block.calcs) { const r = now[c.name]; if (r && !r.ok) error(p, `${c.label}: ${r.message}`); }
      if (st.flow.kind === 'repeat-until') {
        if (!st.flow.maxRounds) error(`${p}.flow`, 'A repeat-until step needs the most rounds allowed');
        const stopName = st.flow.stop ?? block.stop;
        const stopCalc = block.calcs.find((c) => c.name === stopName);
        if (!stopCalc) error(`${p}.flow`, 'A repeat-until step needs a stop check (a calculation of its block)');
        // A limit check (C1) on an optional setting ("$name?") left unset is left out at run time (values.ts), so it never
        // passes and the rounds end only at the most allowed (port of Tablets rounds 37 and 37b). Other templates run
        // without the optional value and can pass.
        else if (stopCalc.template === 'C1') for (const [, name] of JSON.stringify({ value: (stopCalc.args as { value?: unknown }).value, limit: (stopCalc.args as { limit?: unknown }).limit }).matchAll(/"\$([a-zA-Z0-9]+)\?"/g)) {
          const setting = block.settings.find((x) => x.name === name);
          if (setting && st.settings[name!] === undefined) error(`${p}.flow`, `${stopCalc.label} stops the rounds, but ${setting.label} is not set, so it never passes: set it, or pick the check that stops the rounds under More options`);
        }
      }
      if (st.everyMinutes && st.flow.kind !== 'repeat-until') error(`${p}.everyMinutes`, 'Checks every N minutes need a repeat-until step');
      const later = st.everyMinutesLater;
      if (later && !st.everyMinutes) error(`${p}.everyMinutesLater`, 'A later interval needs the interval of the first checks');
      if (later && block.periodic && later.everyMinutes > block.periodic.maxMinutes) error(`${p}.everyMinutesLater`, `Periodic checks every ${later.everyMinutes} min: they must be at least every ${block.periodic.maxMinutes} min`, 'TC-15');
      if (st.onlyIf) {
        const r = c1WithinLimits({ value: { value: '0', unit: st.onlyIf.header === 'batchSize' ? 'capsules' : 'kg' }, limit: st.onlyIf.limit });
        if (!r.ok) error(`${p}.onlyIf`, `The rule for leaving the step out: ${r.message}`);
      }
      // A spray of a liquid made in excess: the amount to apply per charge, or all of it would be sprayed (F0339).
      const excess = /^(coat|spray-coat|pellet-coat)$/.test(st.block.id) && s.uses.some((u) => doc.stages.find((x) => x.key === u && x.kind === 'preparation')?.steps
        .some((t) => Object.values(t.settings).some((v) => typeof v === 'object' && 'formula' in v && v.adjusted && doc.formula.find((f) => f.key === v.formula)?.adjust?.overage)));
      if (excess && !st.applyPerCharge) error(p, 'The liquid is made with an overage: state the amount to apply per charge, and stop at that net weight (F0339: spraying all of it gives about 4.5 % more drug); the rest goes to the reconciliation');
      if (st.applyPerCharge) for (const [k, v] of Object.entries(st.applyPerCharge)) if (!isMass(v)) error(`${p}.applyPerCharge.${k}`, `"${v}" is not a mass with a unit, e.g. "971 g"`);
      if (block.periodic && !st.everyMinutes) error(`${p}.everyMinutes`, `${block.name} needs the interval of its periodic checks`, 'TC-15');
      if (block.periodic && st.everyMinutes && st.everyMinutes > block.periodic.maxMinutes) {
        error(`${p}.everyMinutes`, `Periodic checks every ${st.everyMinutes} min: they must be at least every ${block.periodic.maxMinutes} min`, 'TC-15');
      }
      // Round 45: an in-process block in the master more than once (blend uniformity after pre-blend and after
      // lubrication) has a code for each occurrence ('@1', '@2'), which LIMS's in-process specification maps one by one.
      const times = doc.stages.reduce((n, x) => n + x.steps.filter((y) => y.block.id === st.block.id).length, 0);
      // Loop round 1 (30 Nov 2026): said with the test's label and the occurrence, never the internal code.
      const coded = ipcCodes(doc, si, ti, block.fields);
      const tests = block.fields.filter((f) => coded[f.name]).map((f) => f.label);
      const nth = doc.stages.flatMap((x) => x.steps).filter((y) => y.block.id === st.block.id).indexOf(st) + 1;
      if (times > 1 && tests.length) out.push({ level: 'info', path: p, message: `${block.name} is in this master ${times} times: this step is occurrence ${nth} (in-process test: ${tests.join(', ')}). The QLIMS specification must map each occurrence.` });
    });
  });
  return out.map((p) => ({ ...p, message: plainWords(p.message) }));
}

/** Screen round 2 Dec 2026 (D5): every forming film of the pack is a cold-form laminate (alu-alu): no forming heater. */
export function coldFormOnly(doc: MasterDoc): boolean {
  const films = doc.pack?.materials.filter((m) => m.kind === 'forming film') ?? [];
  return films.length > 0 && films.every((m) => /\bcold[- ]?form|\balu[- ]?alu\b/i.test(m.name));
}

/**
 * Screen round 2 Dec 2026 (D7): a fill step's mean weight limits that still hold the header's nominal (the fill weight,
 * plus the shell for a filled-capsule weight) but only at their edge, e.g. after the header's fill weight changed: a
 * warning, so the author sets them again. The limits are never changed for the author. Around: the nominal within the
 * middle half of the limits.
 */
function fillLimitChecks(doc: MasterDoc, warn: (path: string, message: string) => void): void {
  const { fillWeightMg: fill, shellWeightMg: shell } = doc.header;
  if (!fill || !DECIMAL.test(fill)) return;
  doc.stages.forEach((s, si) => s.steps.forEach((t, ti) => {
    if (!FILL_CHECKS.includes(t.block.id)) return;
    const set = t.settings.meanLimit;
    const l = set && typeof set === 'object' && 'unit' in set ? set : undefined;
    const u = l ? findUnit(l.unit) : undefined;
    if (!l || !u || u.kind !== 'mass' || !l.low || !l.high || !DECIMAL.test(l.low) || !DECIMAL.test(l.high)) return;
    const filled = t.block.id === 'capsule-fill';
    if (filled && (!shell || !DECIMAL.test(shell))) return;
    const nominal = filled ? new Dec(fill).plus(shell!) : new Dec(fill);
    const mg = (v: string) => new Dec(v).times(u.factor).times(1000);
    const [low, high] = [mg(l.low), mg(l.high)];
    const centre = low.plus(high).div(2);
    // Outside the limits: the weight-stage question asks already (calculationChecks).
    if (high.lte(low) || nominal.lt(low) || nominal.gt(high) || nominal.minus(centre).abs().lte(high.minus(low).div(4))) return;
    const what = filled ? `the theoretical filled capsule weight ${nominal.toFixed(Math.max(decimalsOf(fill), decimalsOf(shell!)))} mg (fill ${fill} mg + shell ${shell} mg)` : `the theoretical fill weight ${fill} mg`;
    const label = findBlock(t.block)?.settings.find((x) => x.name === 'meanLimit')?.label ?? 'Mean weight limits';
    warn(`stages[${si}].steps[${ti}].settings.meanLimit`, `${label}: ${what} sits at the edge of ${l.low} to ${l.high} ${l.unit}, not around the middle. Were they set for another fill weight (the header changed)? Set them again around the header's weights`);
  }));
}

/**
 * TC-01, TC-14, TC-24: the capsule process. Fill weights are checked while filling or encapsulating (TC-15); a soft gel
 * is encapsulated and dried to an end point (hardness or shell water); a US OTC two-piece hard capsule is sealed
 * (211.132(b)(2)); weight variation uses the dosage unit of the shell (a suspension soft gel uses content uniformity).
 */
const FILL_CHECKS = ['capsule-fill', 'capsule-fill-net', 'softgel-encapsulate'];
function capsuleChecks(doc: MasterDoc, error: (path: string, message: string, rule?: string) => void): void {
  const steps = doc.stages.flatMap((s, si) => s.steps.map((t, ti) => ({ t, path: `stages[${si}].steps[${ti}]` })));
  const has = (...ids: string[]) => steps.some(({ t }) => ids.includes(t.block.id));
  const soft = doc.header.shellType === 'soft gelatin';
  if (!has(...FILL_CHECKS)) error('stages', 'The master has no capsule filling or encapsulation step with fill-weight checks', 'TC-01');
  if (soft && !has('softgel-encapsulate')) error('stages', 'A soft gel master needs an encapsulation step', 'TC-01');
  if (soft && !has('softgel-dry', 'softgel-dry-water')) error('stages', 'A soft gel master needs a drying step with its end point (hardness or shell water content)', 'TC-01');
  if (doc.header.usOtc && doc.header.shellType && !soft && !has('capsule-band')) {
    error('stages', 'A US OTC hard capsule product must be sealed: add a banding or sealing step', 'TC-24');
  }
  for (const { t, path } of steps.filter(({ t }) => t.block.id === 'uniformity-by-weight')) {
    const unit = t.settings.coating;
    if (unit === 'hard capsule' && soft) error(`${path}.settings.coating`, 'The dosage unit "hard capsule" does not fit a soft gelatin shell', 'TC-14');
    if (unit === 'soft capsule, solution fill' && doc.header.shellType && !soft) error(`${path}.settings.coating`, 'The dosage unit "soft capsule, solution fill" does not fit a hard shell', 'TC-14');
    // Loop round 3 (B5): weight variation needs at least 25 mg of drug making up at least 25 % of the unit (Ph. Eur.
    // 2.9.40 / USP <905>), the same rule T14 applies on the floor; said here, before a master no batch can sign.
    if (unit === 'hard capsule') {
      const v = t.settings.labelClaim;
      const line = v && typeof v === 'object' && 'formula' in v ? doc.formula.find((l) => l.key === v.formula) : undefined;
      const units = [{ name: '', claim: typeof v === 'string' ? v : line?.labelClaim, fill: doc.header.fillWeightMg },
        ...(line ? (doc.header.otherStrengths ?? []).map((s) => ({ name: ` (${s.name})`, claim: s.labelClaim, fill: s.fillWeightMg })) : [])];
      for (const s of units) {
        const q = quantityOf(s.claim);
        if (!q || q.u.kind !== 'mass' || !s.fill || !new Dec(s.fill).isPositive()) continue;
        const mg = q.v.times(q.u.factor).times(1000);
        const share = mg.div(s.fill).times(100);
        if (mg.lt(25) || share.lt(25)) {
          error(`${path}.settings.coating`, `Uniformity by weight variation is not allowed here${s.name}: it needs at least 25 mg of drug making up at least 25 % of the capsule fill (Ph. Eur. 2.9.40, USP <905>); here ${s.claim} in ${s.fill} mg (${share.toFixed(1, Dec.ROUND_HALF_UP)} %). Use content uniformity on individual capsules instead`, 'TC-14');
        }
      }
    }
  }
}

/** The formula: the fill materials (not coating, not a solvent removed in processing) make the fill weight. */
function formulaChecks(doc: MasterDoc, out: Problem[], error: (path: string, message: string, rule?: string) => void): void {
  const twice = (keys: string[], path: string) => keys.forEach((k, i) => keys.indexOf(k) !== i && error(`${path}[${i}]`, `The key ${k} is used twice`));
  twice(doc.formula.map((l) => l.key), 'formula');
  const core = doc.formula.filter((l) => l.place !== 'coating' && l.place !== 'shell' && l.role !== 'solvent');
  const total = t2Total({ values: core.map((l) => `${l.mgPerCapsule} mg`), unit: 'mg' });
  if (!core.length) error('formula', 'The formula has no fill materials');
  else if (total.ok && !total.value.eq(new Dec(doc.header.fillWeightMg))) {
    error('formula', `The fill materials add up to ${total.value.toString()} mg per capsule, not the theoretical fill weight ${doc.header.fillWeightMg} mg`);
  }
  // TC-01: the shell: its type and weight; the shell lines (an empty hard shell at its mean weight, or a soft gel's gel
  // mass lines with their water) add up to the shell weight per capsule.
  const h = doc.header;
  if (!h.shellType) error('header.shellType', 'The master names no shell type (hard gelatin, HPMC or soft gelatin)', 'TC-01');
  if (!h.shellWeightMg) error('header.shellWeightMg', h.shellType === 'soft gelatin' ? 'The master has no wet gel mass per capsule' : 'The master has no mean empty shell weight', 'TC-01');
  const shell = doc.formula.filter((l) => l.place === 'shell');
  if (!shell.length) error('formula', h.shellType === 'soft gelatin' ? 'The formula has no gel mass lines (place: shell)' : 'The formula has no empty shell line (place: shell)', 'TC-01');
  else if (h.shellWeightMg) {
    const sum = shell.reduce((t, l) => t.plus(l.mgPerCapsule), new Dec(0));
    if (!sum.eq(h.shellWeightMg)) error('formula', `The shell lines add up to ${sum.toString()} mg per capsule, not the shell weight ${h.shellWeightMg} mg`, 'TC-01');
  }
  if (h.shellType && h.shellType !== 'soft gelatin' && shell.length > 1) error('formula', 'A hard capsule has one empty shell line', 'TC-01');
  shellCountChecks(doc, error);
  if (doc.header.coatedWeightMg && new Dec(doc.header.coatedWeightMg).lt(doc.header.fillWeightMg)) error('header.coatedWeightMg', 'The coated weight is below the fill weight');
  if (doc.formula.some((l) => l.place === 'coating') && !doc.header.coatedWeightMg) error('header.coatedWeightMg', 'A coated product needs the theoretical coated weight');
  doc.formula.forEach((l, i) => {
    const a = l.adjust;
    if (!a) return;
    if (a.potency && a.content) error(`formula[${i}].adjust`, 'A line is adjusted for potency (T9) or for content (T18), not both');
    for (const k of a.compensates ?? []) {
      if (k === l.key) error(`formula[${i}].adjust.compensates`, `${l.name} cannot compensate itself`);
      else if (!doc.formula.some((x) => x.key === k)) error(`formula[${i}].adjust.compensates`, `${lineWords(doc, k)} is no longer in the formula: untick it under Compensating filler`);
    }
    // Loop round 1 (30 Nov 2026, TC260012): a filler weighed before a line it makes up for works its target out from
    // that line's target only, and must be signed again once that line is weighed: weigh it after.
    const filler = adjustedStep(doc, l.key);
    for (const k of a.compensates ?? []) {
      const other = adjustedStep(doc, k);
      if (filler && other && filler.at < other.at) {
        out.push({ level: 'warning', path: `formula[${i}].adjust.compensates`, message: `${l.name} is weighed (${filler.where}) before ${doc.formula.find((x) => x.key === k)?.name ?? k} (${other.where}), whose adjusted quantity it makes up for: weigh it after that line` });
      }
    }
    const values = { ...SAMPLE, content: nominal(l) };
    if (a.content?.contentSource === 'in-process result' && !a.content.resultType) {
      error(`formula[${i}].adjust`, `State what the in-process result for ${l.name} is: the content (% w/w) or a relative assay in % of theoretical (F0205: a % of theoretical read as the content gives about a third of the dose)`);
    }
    const r = lineQuantity(doc, [], HERE, { ...l, adjust: { ...a, compensates: undefined } }, true, values);
    if (!r.ok) error(`formula[${i}].adjust`, r.message, a.potency ? 'TC-13' : undefined);
    // A compensating filler that would go below zero even at the nominal certificate values (salt factor, overage).
    const others = (a.compensates ?? []).map((k) => doc.formula.find((x) => x.key === k)).filter((x): x is FormulaLine => !!x && x.key !== l.key);
    const quantity = (x: FormulaLine, adjusted: boolean) => {
      const r = lineQuantity(doc, [], HERE, x, adjusted, { ...SAMPLE, content: nominal(x) });
      return r.ok ? { value: r.value, unit: r.unit } : undefined;
    };
    const std = quantity(l, false);
    const adj = others.map((x) => ({ name: x.name, standard: quantity(x, false), adjusted: quantity(x, true) }));
    if (std && adj.length && adj.every((x) => x.standard && x.adjusted)) {
      const t10 = t10Compensating({ fillers: [{ name: l.name, standard: std }], adjusted: adj as { name: string; standard: Q; adjusted: Q }[] });
      if (!t10.ok) error(`formula[${i}].adjust.compensates`, `At the nominal certificate values: ${t10.message.replace(/; raise a deviation$/, '')}`, 'TC-13');
    }
  });
  formulaSums(doc, error);
  calculationChecks(doc, out);
}

// The weighing blocks (MMS dispenses for them, shared/engine/dispense.ts WEIGHED).
const WEIGHED_BLOCKS = ['weigh', 'lubricate'];

interface At { si: number; t: Step; path: string }
const settingLines = (t: Step) => Object.values(t.settings).flatMap((v) => (typeof v === 'object' && v !== null && 'formula' in v ? [v.formula] : []));
const materialOf = (t: Step) => { const m = t.settings.material; return typeof m === 'object' && m !== null && 'formula' in m ? m.formula : undefined; };

/**
 * P-10 (demo plant, 5 Dec 2026): empty hard capsule shells are counted, as they are bought, issued and reconciled
 * (shell-issue, then shell-reconciliation of that issue), or weighed (weigh) when master data keeps them by weight. Only
 * the empty hard shell line is issued by count; a counted issue is reconciled from its own issue; never both ways.
 */
function shellCountChecks(doc: MasterDoc, error: (path: string, message: string, rule?: string) => void): void {
  const steps: At[] = doc.stages.flatMap((s, si) => s.steps.map((t, ti) => ({ si, t, path: `stages[${si}].steps[${ti}]` })));
  const of = (id: string) => steps.filter((x) => x.t.block.id === id);
  const soft = doc.header.shellType === 'soft gelatin';
  for (const x of [...of('shell-issue'), ...of('shell-reconciliation')]) {
    const line = doc.formula.find((l) => l.key === materialOf(x.t));
    if (line && (line.place !== 'shell' || soft)) {
      error(`${x.path}.settings.material`, soft ? 'A soft gel has no empty shells to count: its gel mass lines are weighed'
        : `${line.name} is not the empty shell line: only the empty capsule shells are issued by count; the other materials are weighed`, 'TC-01');
    }
  }
  for (const l of doc.formula.filter((f) => f.place === 'shell' && !soft)) {
    const issues = of('shell-issue').filter((x) => materialOf(x.t) === l.key);
    const weighed = steps.filter((x) => WEIGHED_BLOCKS.includes(x.t.block.id) && settingLines(x.t).includes(l.key));
    if (issues.length && weighed.length) error(weighed[0]!.path, `${l.name} is issued by count and weighed too: count the shells (Issue the empty capsule shells) or weigh them, not both`, 'TC-01');
    if (issues.length > 1) error(issues[1]!.path, `${l.name} is issued by count twice: one issue step, reconciled once`, 'TC-01');
    if (issues.length && !of('shell-reconciliation').some((x) => materialOf(x.t) === l.key)) {
      error(issues[0]!.path, `${l.name} is issued by count but has no reconciliation: add "Reconciliation of the empty capsule shells" after the filling`, 'TC-01');
    }
  }
  for (const x of of('shell-reconciliation')) {
    const v = x.t.settings.issued;
    const [sk, tk, name] = (typeof v === 'object' && v !== null && 'ref' in v ? v.ref : '').split('/');
    const at = steps.find((y) => doc.stages[y.si]!.key === sk && y.t.key === tk);
    if (!at || at.t.block.id !== 'shell-issue' || name !== 'issued' || materialOf(at.t) !== materialOf(x.t)) {
      error(`${x.path}.settings.issued`, 'The shells issued come from the issue step of the same shells (Issue the empty capsule shells: shells issued)', 'TC-01');
    }
  }
}

const MASS = ['kg', 'g', 'mg'];
const COUNTS = ['nos', 'no', 'nos.', 'no.', 'units', 'unit', 'pcs', 'pc', 'pieces', 'each', 'ea', 'numbers'];
/**
 * P-10 (demo plant, 5 Dec 2026: shells PM-S001 kept in nos, weighed here in kg; MMS refused every weighing and the unit
 * cannot change once MMS has the material): checked against master data's unit of each material, as the server reads
 * it (server/routes/masters.ts masterDataChecks): a material kept as a count is never weighed (count the shells), and
 * the counted shells are a material kept as a count. A material without a unit in master data is not judged.
 */
export function materialUnitChecks(doc: MasterDoc, materials: readonly { itemId: string; code: string; unit: string | null }[]): Problem[] {
  if (doc.pack) return [];
  const out: Problem[] = [];
  const unitOf = (key: string) => {
    const line = doc.formula.find((l) => l.key === key);
    const m = line && materials.find((x) => x.itemId === line.materialItemId);
    return line && m?.unit?.trim() ? { line, code: m.code, unit: m.unit.trim() } : undefined;
  };
  doc.stages.forEach((s, si) => s.steps.forEach((t, ti) => {
    const path = `stages[${si}].steps[${ti}]`;
    if (WEIGHED_BLOCKS.includes(t.block.id)) {
      for (const key of new Set(settingLines(t))) {
        const u = unitOf(key);
        if (!u || !COUNTS.includes(u.unit.toLowerCase())) continue;
        const shell = u.line.place === 'shell' && doc.header.shellType !== 'soft gelatin';
        out.push({ level: 'error', path, rule: 'TC-01', message: `${u.code} ${u.line.name} is kept in ${u.unit} in master data (MMS counts its lots), but ${s.name} › ${stepWords(doc, s, t.key)} weighs it: `
          + (shell ? 'count the shells instead, with "Issue the empty capsule shells (counted)" and "Reconciliation of the empty capsule shells"' : 'weigh a material kept by weight, or ask for its unit in master data to be a weight') });
      }
    }
    if (t.block.id === 'shell-issue') {
      const key = materialOf(t);
      const u = key ? unitOf(key) : undefined;
      if (u && MASS.includes(u.unit.toLowerCase())) {
        out.push({ level: 'error', path, rule: 'TC-01', message: `${u.code} ${u.line.name} is kept in ${u.unit} in master data, but ${s.name} › ${stepWords(doc, s, t.key)} counts it: weigh the shells (Weigh a material), or keep them as a count (nos) in master data` });
      }
    }
  }));
  return out;
}
/** Why a formula line is weighed adjusted for the lot, in words; undefined when it has no adjustment. */
function plainWhy(doc: MasterDoc, l: FormulaLine): string | undefined {
  const a = l.adjust;
  const own = !a ? undefined : a.potency ? "the line is adjusted for the lot's assay" : a.content ? "the line is adjusted for the lot's content"
    : a.salt ? 'the line is adjusted by its salt factor' : a.overage ? 'the line has an overage'
    : a.compensates?.length ? `the line compensates ${a.compensates.map((k) => lineWords(doc, k)).join(' and ')} (it makes up for the adjusted quantity)` : undefined;
  const fillers = doc.formula.filter((f) => f.key !== l.key && f.adjust?.compensates?.includes(l.key)).map((f) => f.name);
  const by = fillers.length ? `${fillers.join(' and ')} ${fillers.length > 1 ? 'compensate' : 'compensates'} its adjusted quantity` : undefined;
  return own && by ? `${own} and ${by}` : own ?? by;
}

/** The first step that takes a line's adjusted quantity (its weighing), in master order, and where it is in words. */
function adjustedStep(doc: MasterDoc, key: string): { at: number; where: string } | undefined {
  let n = 0;
  for (const s of doc.stages) {
    for (const [ti, st] of s.steps.entries()) {
      n++;
      if (Object.values(st.settings).some((v) => typeof v === 'object' && v !== null && 'formula' in v && v.formula === key && v.adjusted)) return { at: n, where: `${s.name}, step ${ti + 1}` };
    }
  }
  return undefined;
}
const nominal = (l: FormulaLine) => (l.adjust?.content?.resultType === 'percent of theoretical' ? SAMPLE.assay : l.adjust?.content?.nominalContent ?? SAMPLE.assay);
const quantityOf = (text: string | undefined) => { const m = QUANTITY.exec(text ?? ''); const u = m && findUnit(m[3] ?? ''); return m && u ? { v: new Dec(m[1]!), u, text: text! } : undefined; };
const isMass = (text: string) => quantityOf(text)?.u.kind === 'mass';
const off = (a: Dec, b: Dec) => a.minus(b).abs().div(b).times(100);

/**
 * Calculation checks on the formula's own numbers (refusals): a batch quantity written that per capsule × batch size
 * does not give (F0303, F0388), one material twice in one place with two quantities (F0250), and the coating lines
 * against the coated − fill weight (F0159, F0042; the core lines are checked above).
 */
function formulaSums(doc: MasterDoc, error: (path: string, message: string) => void): void {
  doc.formula.forEach((l, i) => {
    if (l.batchQuantity !== undefined) {
      const w = quantityOf(l.batchQuantity);
      const t8 = w && t8BatchScaling({ mode: 'per unit', perUnit: `${l.mgPerCapsule} mg`, count: `${doc.header.batchSize} capsules`, unit: w.u.symbol });
      if (!w || !t8?.ok) error(`formula[${i}].batchQuantity`, `"${l.batchQuantity}" is not a mass with a unit, e.g. "120.000 kg"`);
      else if (!t8.value.toDecimalPlaces(decimalsOf(l.batchQuantity.split(/\s/)[0]!), Dec.ROUND_HALF_UP).eq(w.v)) {
        error(`formula[${i}].batchQuantity`, `The batch quantity ${l.batchQuantity} written for ${l.name} is not ${t8.shown}: every batch quantity comes from the quantity per capsule × the batch size (T8). Correct the batch column or the mg per capsule`);
      }
    }
    const twin = doc.formula.findIndex((x, j) => j < i && x.materialItemId === l.materialItemId && x.place === l.place && x.layer === l.layer);
    if (twin >= 0 && !new Dec(doc.formula[twin]!.mgPerCapsule).eq(l.mgPerCapsule)) {
      error(`formula[${i}]`, `${l.name} appears twice in the ${l.place} part with two quantities (${doc.formula[twin]!.mgPerCapsule} and ${l.mgPerCapsule} mg per capsule): keep one line with the quantity that is charged`);
    }
  });
  const coat = doc.formula.filter((l) => l.place === 'coating' && l.role !== 'solvent');
  if (coat.length && doc.header.coatedWeightMg) {
    const sum = coat.reduce((t, l) => t.plus(l.mgPerCapsule), new Dec(0));
    const gain = new Dec(doc.header.coatedWeightMg).minus(doc.header.fillWeightMg);
    if (!sum.eq(gain)) error('formula', `The coating materials add up to ${sum.toString()} mg per capsule, not the coated − fill weight ${gain.toString()} mg`);
  }
}

// Calculation checks (owner decision of 15 November 2026). Not GMP rules: error-proofing of the calculations while the
// master is built. The refusals (water counted twice, potency as parent or element with a salt factor, molecules per
// salt unit, negative filler, IU or CFU as a mass) come from the templates through the formula checks above. These
// warnings need an answer, kept in the master document under their key; the answer counts while the warning reads the
// same as when it was answered.
const SALT_WORD = /\b(hydrochloride|hcl|hydrobromide|sodium|potassium|calcium|magnesium|zinc|maleate|fumarate|hemifumarate|succinate|tartrate|besylate|besilate|mesylate|mesilate|citrate|phosphate|sulfate|sulphate|acetate|bromide|chloride|nitrate|lactate|gluconate|tosylate|oxalate|malate|carbonate|oxide)\b/i;
const HERBAL = /\b(extracts?|herbs?|herbal|botanical|churna|tincture|oleoresin)\b|\b(leaf|leaves|roots?|rhizomes?|bark|seeds?|fruits?|flowers?)\s+powder\b/i;
const WET = /\b(wet|cake|damp|solvent-wet)\b/i;
const AID = /\b(polyethylene(?!\s*(glycol|oxide))|camphor|menthol|thymol|ammonium (bi)?carbonate|processing aid)\b/i;
const SIZE = /\b(d\s?\(?0?\.?[159]0?\)?|d10|d50|d90|dv\d+|particle size|surface area|polymorph|crystal form)\b/i;
const RATIO = /\d+(\.\d+)?\s*(:\s*\d+(\.\d+)?|%(\s*w\/w)?)/;

function calculationChecks(doc: MasterDoc, out: Problem[]): void {
  // `was`: the warning's earlier wording, whose answers still count (screen round 2 Dec 2026, D6).
  const ask = (path: string, key: string, message: string, options: string[], needsReason = false, was?: string) => {
    const a = doc.answers?.[key];
    const ok = a && [message, was].some((m) => m !== undefined && (a.about === m || a.about === plainWords(m))) && options.includes(a.choice) && (!needsReason || a.reason.trim() !== '');
    out.push({ level: 'warning', path, message, question: { key, options, needsReason, ...(ok ? { answer: a } : {}) } });
    return ok ? a.choice : undefined;
  };
  const refuse = (path: string, message: string) => out.push({ level: 'error', path, message });
  const apis = doc.formula.filter((l) => l.role === 'api');
  // (d) the API adjusted for potency at dispensing, then set again from an in-process granule or blend assay
  const atDispensing = apis.find((l) => l.adjust?.potency || (l.adjust?.content && l.adjust.content.contentSource !== 'in-process result'));
  doc.formula.forEach((l, i) => {
    const salt = l.adjust?.salt;
    // (a) the label basis for this master's market
    if (l.role === 'api' && (salt || SALT_WORD.test(l.name))) {
      const formulaForm = salt?.from.name || l.name;
      const other = salt ? salt.to.name || 'the dispensed form' : 'the base, acid or element';
      // Screen round 2 Dec 2026 (D6): a line without a salt factor is named once (its long name read three times).
      const asWritten = formulaForm === l.name;
      const was = `Label claim for this master's market: is the strength of ${l.name} stated as ${formulaForm} or as ${other}? The formula gives ${l.mgPerCapsule} mg of ${formulaForm} per capsule.`;
      const basis = ask(`formula[${i}]`, `label-basis/${l.key}`, asWritten
        ? `Label claim for this master's market: is the strength of ${l.name} stated as the salt, as written in the formula, or as ${other}? The formula gives ${l.mgPerCapsule} mg per capsule.`
        : was, [`as ${formulaForm}`, `as ${other}`], false, was);
      if (l.labelClaim) labelClaim(`formula[${i}].labelClaim`, l, l.labelClaim, new Dec(l.mgPerCapsule), basis, l.name);
      // The same basis question for each strength from the same blend (F0225: a strength's claim may be on another basis).
      (doc.header.otherStrengths ?? []).forEach((st, n) => {
        const mg = new Dec(l.mgPerCapsule).times(st.fillWeightMg).div(doc.header.fillWeightMg);
        const wasN = `Label claim of ${st.name}: is the strength of ${l.name} stated as ${formulaForm} or as ${other}? Its ${st.fillWeightMg} mg capsules hold ${mg.toFixed(3, Dec.ROUND_HALF_UP)} mg of ${formulaForm}.`;
        const b = ask(`header.otherStrengths[${n}]`, `label-basis/${l.key}/${st.name}`, asWritten
          ? `Label claim of ${st.name}: is the strength of ${l.name} stated as the salt, as written in the formula, or as ${other}? Its ${st.fillWeightMg} mg capsules hold ${mg.toFixed(3, Dec.ROUND_HALF_UP)} mg of it.`
          : wasN, [`as ${formulaForm}`, `as ${other}`], false, wasN);
        labelClaim(`header.otherStrengths[${n}]`, l, st.labelClaim, mg, b, `${l.name} in ${st.name}`);
      });
    } else if (l.role === 'api') {
      if (l.labelClaim) labelClaim(`formula[${i}].labelClaim`, l, l.labelClaim, new Dec(l.mgPerCapsule), `as ${l.name}`, l.name);
      (doc.header.otherStrengths ?? []).forEach((st, n) => labelClaim(`header.otherStrengths[${n}]`, l, st.labelClaim,
        new Dec(l.mgPerCapsule).times(st.fillWeightMg).div(doc.header.fillWeightMg), `as ${l.name}`, `${l.name} in ${st.name}`));
    }
    // A solvent-wet API weighed as if dry (F0204: about 23 % too little); answered, or corrected with the lot's solvent.
    const corrected = l.adjust?.potency?.basis === 'dried' || l.adjust?.potency?.basis === 'anhydrous and solvent-free' || l.adjust?.content?.formulaQuantityIs === 'wet';
    if (l.role === 'api' && WET.test(l.name) && !corrected) {
      ask(`formula[${i}]`, `solvent-wet/${l.key}`, `${l.name} looks solvent-wet: its quantity needs the lot's measured solvent content (an assay adjustment on the dried or solvent-free basis, or a content adjustment). Weighed as dry API it gives too little drug (F0204: about 23 %). Is it weighed dry?`, ['weighed dry'], true);
    }
    // A processing aid that is removed (rinsed out, sublimed) but counted in the capsule (F0476: about 12.5 % too much drug).
    if (l.role !== 'solvent' && AID.test(l.name)) {
      ask(`formula[${i}]`, `removed/${l.key}`, `${l.name} is often a processing aid removed in processing (rinsed out, sublimed). If it is removed, set its role to removed so the fill weight, content, yield and reconciliation use only the solids that stay. Does it stay in the capsule?`, ['stays in the capsule'], true);
    }
    // (b) a herbal or extract line
    if (l.role !== 'solvent' && HERBAL.test(l.name)) {
      ask(`formula[${i}]`, `herbal/${l.key}`, `${l.name} is a herbal or extract line: is ${l.mgPerCapsule} mg per capsule the raw-herb equivalent or the weight of the extract?`, ['raw-herb equivalent', 'extract weight']);
    }
    if (atDispensing && l.adjust?.content?.contentSource === 'in-process result') {
      ask(`formula[${i}].adjust`, `double-adjustment/${l.key}`, `${atDispensing.name} is adjusted for its potency at dispensing, and ${l.name} is set again from an in-process granule or blend assay (T18): the potency would be corrected twice. Confirm that this is intended, with a reason, or remove one of the adjustments.`, ['intended'], true);
    }
    // (e) a salt factor written in the formula that differs from the molecular weights by more than 0.5 %
    const t11 = salt?.factor ? t11SaltFactor({ quantity: '1 kg', from: salt.from, to: salt.to }) : undefined;
    if (salt?.factor && t11?.ok) {
      const off = new Dec(salt.factor).minus(t11.factor).abs().div(t11.factor).times(100);
      if (off.gt('0.5')) {
        ask(`formula[${i}].adjust.salt`, `salt-factor/${l.key}`, `The salt factor ${salt.factor} written for ${l.name} differs by ${off.toFixed(1, Dec.ROUND_HALF_UP)} % from the molecular weights of ${salt.from.name} and ${salt.to.name} (factor ${t11.factor.toFixed(4, Dec.ROUND_HALF_UP)}), which the batch quantity uses. Confirm with a reason, or correct the factor or the molecular weights.`, ['confirmed'], true);
      }
    }
  });
  // (c) a ratio or % in a step instruction that involves the API
  doc.stages.forEach((s, si) => s.steps.forEach((t, ti) => {
    const m = RATIO.exec(t.instruction ?? '');
    const text = (t.instruction ?? '').toLowerCase();
    const api = m && apis.find((l) => Object.values(t.settings).some((v) => typeof v === 'object' && 'formula' in v && v.formula === l.key) || text.includes(l.name.toLowerCase()));
    if (m && api) {
      ask(`stages[${si}].steps[${ti}]`, `ratio-basis/${s.key}/${t.key}`, `The instruction gives "${m[0]}" with ${api.name}: on which basis is the ${api.name} quantity taken?`, ['as weighed', 'as base', 'as anhydrous']);
    }
    const p = `stages[${si}].steps[${ti}]`;
    const block = findBlock(t.block);
    const limits = Object.entries(t.settings).filter((e): e is [string, Limit] => typeof e[1] === 'object' && 'unit' in e[1]);
    const { fillWeightMg: core, coatedWeightMg: coated } = doc.header;
    // A weight target must name its stage (F0175: a sublimation capsule compressed to its weight after sublimation).
    for (const [name, lim] of limits) {
      if (lim.unit !== 'mg' || !/mean|weight/i.test(name)) continue;
      const inside = (w?: string) => { const r = w === undefined ? undefined : c1WithinLimits({ value: { value: w, unit: 'mg' }, limit: lim }); return r?.ok === true && r.check?.pass === true; };
      // Capsules: a gross fill-weight check is on the filled capsule (fill + mean empty shell).
      const filled = doc.header.shellWeightMg && DECIMAL.test(core) ? new Dec(core).plus(doc.header.shellWeightMg).toString() : undefined;
      if (!inside(core) && !inside(coated) && !inside(filled)) {
        ask(`${p}.settings.${name}`, `weight-stage/${s.key}/${t.key}/${name}`, `The limits ${lim.low ?? ''}-${lim.high ?? ''} mg of this step contain neither the theoretical fill weight ${core} mg, the filled capsule weight${filled ? ` ${filled} mg` : ''} nor the coated weight${coated ? ` ${coated} mg` : ''}: at which stage is this weight? A weight taken after a later loss or gain doses wrong (F0175: about 10 %). Confirm that it is the weight at this step, with the reason, or correct it.`, ['weight at this step'], true);
      }
    }
    // An API lot test of particle size, surface area or crystal form needs both limits (F0490: Cmax 67.5-130 %).
    const words = Object.values(t.settings).filter((v): v is string => typeof v === 'string').join(' ') + ` ${t.instruction ?? ''}`;
    const oneSide = limits.find(([, l]) => (l.low === undefined) !== (l.high === undefined));
    if (oneSide && SIZE.test(words)) {
      const twoSided = (who: string) => `${who} tests particle size, surface area or crystal form with only ${oneSide[1].low === undefined ? 'an upper' : 'a lower'} limit: both sides can change the dose taken up (F0490: Cmax 67.5-130 % with the API's surface area). Confirm that one side is enough, with the reason, or add the other limit.`;
      // Fix S5 (D5): the step by its title, not its key; an answer to the earlier wording still counts.
      ask(`${p}.settings.${oneSide[0]}`, `two-sided/${s.key}/${t.key}`, twoSided(`Step ${stepWords(doc, s, t.key)}`), ['one side is enough'], true, twoSided(`Step ${t.key}`));
    }
    // An order-critical step stays after the step it must follow (F0318: 37 % of the drug converted in the wrong order).
    if (t.orderAfter && !s.steps.slice(0, ti).some((x) => x.key === t.orderAfter)) {
      const order = (who: string, after: string) => `${who} is order-critical: it must come after step ${after} in ${s.name}, and it no longer does. Put it back, or confirm the new order with the reason.`;
      ask(p, `order/${s.key}/${t.key}`, order(`Step ${stepWords(doc, s, t.key)}`, stepWords(doc, s, t.orderAfter)), ['new order confirmed'], true, order(`Step ${t.key}`, t.orderAfter));
    }
  }));

  /** The API per capsule against a label claim (refusal), on the basis answered: the formula form, or the other form by the MWs. */
  function labelClaim(path: string, l: FormulaLine, claim: string, mg: Dec, basis: string | undefined, what: string): void {
    const q = quantityOf(claim);
    const salt = l.adjust?.salt;
    const form = salt?.from.name || l.name;
    if (!q || (q.u.kind !== 'mass' && q.u.kind !== 'charge' && q.u.kind !== 'IU')) return void refuse(path, `"${claim}" is not a label claim with a unit, e.g. "20 mg", "10 mEq" or "60000 IU"`);
    let expected: Dec | undefined;
    // A claim in IU (vitamin D3 60000 IU) has no mass to compare with the mg per capsule: the lot's content gives it (T18).
    if (q.u.kind === 'IU') return;
    if (q.u.kind === 'charge') {
      if (!salt?.from.charge) return void refuse(path, `The label claim ${claim} is in mEq: give the salt form from the ion with its charge from the material record (F0393: 10 mEq K read as mmol of the salt is 3 times the potassium)`);
      expected = q.v.div(salt.from.charge).times(salt.from.mw);
    } else {
      const claimMg = q.v.times(q.u.factor).times(1000);
      if (basis === `as ${form}`) expected = claimMg;
      else if (salt && basis === `as ${salt.to.name || 'the dispensed form'}`) expected = claimMg.times(new Dec(salt.from.mw).div(salt.from.moleculesPerUnit ?? 1)).div(new Dec(salt.to.mw).div(salt.to.moleculesPerUnit ?? 1));
    }
    if (expected && !expected.isZero() && off(mg, expected).gt('0.5')) {
      refuse(path, `${what}: ${mg.toFixed(3, Dec.ROUND_HALF_UP)} mg of ${form} per capsule does not give the label claim ${claim} (${expected.toFixed(3, Dec.ROUND_HALF_UP)} mg of ${form}). Write the label quantity in the formula; an excess is an overage (T16), which the batch quantity adds (F0122: 22 mg in a 20 mg capsule)`);
    }
  }
}

const HEADER_WORDS: Record<string, string> = { batchSize: 'the batch size', fillWeight: 'the theoretical fill weight', coatedWeight: 'the theoretical coated weight',
  fillBatch: 'the theoretical fill batch weight', coatedBatch: 'the theoretical coated batch weight', shellWeight: 'the shell weight', filledWeight: 'the theoretical filled capsule weight' };

/** Whether a step setting fits its kind, and a reference points at something earlier that exists. */
function settingProblem(doc: MasterDoc, si: number, ti: number, block: Block, bs: Block['settings'][number], settings: Record<string, SettingValue>, v: SettingValue): string | null {
  const kind = bs.kind;
  // A value per capsule read from a formula line (the label claim, shared/blocks/format.ts formulaField): typed, or the
  // line's own field; a header value or an earlier step is not a label claim, nor is a line's batch quantity adjusted.
  if (bs.formulaField && typeof v === 'object' && !('unit' in v)) {
    if (!('formula' in v)) return `${bs.label}: pick the label claim of a formula line, or type it; ${'header' in v ? 'a header value' : 'an earlier step'} is not a label claim per capsule`;
    const line = doc.formula.find((l) => l.key === v.formula);
    if (!line) return `${bs.label}: ${lineWords(doc, v.formula)} is no longer in the formula: pick another line, or type the value`;
    if (v.adjusted) return `${bs.label}: the label claim of ${line.name} is never adjusted for the lot`;
    const r = lineField(line, bs.formulaField, bs.label);
    if (!r.ok) return r.message;
    const need = neededKind(block, bs.name, settings);
    const has = findUnit(r.unit)?.kind;
    return need && has !== need ? `${bs.label}: the label claim of ${line.name} is ${line.labelClaim}, but this step needs a ${need} per capsule` : null;
  }
  // Not a batch quantity (notBatch): a formula line gives its batch quantity and the batch values of the header are per
  // batch, so a fill target of 15 kg would refuse every capsule, and a largest change of 25 kg would let every round of
  // drying pass. A weight per capsule also takes the header's capsule weights and an earlier step; a
  // tolerance is typed only. What is left is checked as any quantity below.
  const notTablet = (x: SettingValue) => typeof x === 'object' && ('formula' in x || ('header' in x && !PER_TABLET_HEADERS.includes(x.header)));
  if (bs.notBatch && typeof v === 'object' && !('unit' in v) && (bs.notBatch === 'tolerance' || notTablet(v))) {
    const what = 'formula' in v ? `the batch quantity of ${lineWords(doc, v.formula)}` : 'header' in v ? HEADER_WORDS[v.header] : `${refWords(doc, v.ref)} (an earlier step)`;
    return bs.notBatch === 'tablet'
      ? `${bs.label} is a weight per capsule: pick the fill, shell or filled capsule weight from the header, an earlier step's result, or type it (${what} is per batch)`
      : `${bs.label} is a tolerance: type it (${what} is not a tolerance)`;
  }
  if (typeof v === 'string') {
    if (kind === 'number') return DECIMAL.test(v) ? null : `"${v}" is not a plain decimal`;
    if (kind === 'quantity') {
      const m = QUANTITY.exec(v);
      const u = m && findUnit(m[3] ?? '');
      if (!u) return `"${v}" is not a number with a unit from the unit list`;
      // A label claim typed in a unit of another kind (60000 IU where T14 needs a mass) would be refused at batch time.
      const need = bs.formulaField ? neededKind(block, bs.name, settings) : undefined;
      return need && u.kind !== need ? `${bs.label}: ${v} is not a ${need} per capsule, which this step needs` : null;
    }
    return kind === 'text' ? null : `A ${kind} cannot be written as text`;
  }
  if ('unit' in v) {
    if (kind !== 'limit') return `A limit is given where a ${kind} is wanted`;
    const r = c1WithinLimits({ value: { value: '0', unit: v.unit }, limit: v });
    return r.ok ? null : r.message;
  }
  if ('formula' in v) {
    if (kind !== 'material' && kind !== 'quantity') return `A formula line is given where a ${kind} is wanted`;
    if (!materialLines(doc).some((l) => l.key === v.formula)) {
      return kind === 'material' ? `${lineWords(doc, v.formula)} is no longer ${doc.pack ? 'a packing material' : 'in the formula'}: pick another material, or remove this step`
        : `${bs.label}: ${lineWords(doc, v.formula)} is no longer in the formula: pick another quantity`;
    }
    // A formula line gives its batch quantity, a mass: a setting of another known kind (a number of tablets, a sieve
    // aperture, a percentage) never takes one (as Liquids' and Injectables' rule).
    const need = kind === 'quantity' ? neededKind(block, bs.name, settings) : undefined;
    return need && need !== 'mass' ? `${bs.label}: a formula line gives its batch quantity (a mass), but this step needs ${kindWords(need)}: type the value` : null;
  }
  if ('header' in v) {
    if (kind !== 'quantity') return `A header value is given where a ${kind} is wanted`;
    return v.header.startsWith('coated') && !doc.header.coatedWeightMg ? 'The header has no coated weight' : null;
  }
  const [sk, tk, name] = v.ref.split('/') as [string, string, string];
  const ri = doc.stages.findIndex((x) => x.key === sk);
  const target = doc.stages[ri];
  const rt = target?.steps.findIndex((t) => t.key === tk) ?? -1;
  if (!target || rt < 0) return `${refWords(doc, v.ref)} is no longer in the master: pick another value`;
  if (ri > si || (ri === si && rt >= ti)) return `${refWords(doc, v.ref)} comes later than this step`;
  if (ri !== si && target.kind === 'sub-batch') return `${v.ref} is inside the sub-batch stage ${target.name}: refer to it from that stage only`;
  const b = findBlock(target.steps[rt]!.block);
  const names = b ? [...b.fields, ...b.calcs].map((x) => x.name) : [];
  if (!names.includes(name)) return `${target.name} › ${stepWords(doc, target, tk)} has no field or calculation ${name}`;
  return null;
}
