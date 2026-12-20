/** The block library: each block is a description file; a new block (or a new version of one) is a new file here. */
import type { Block } from './format.js';
import { binderSolution } from './binder-solution.js';
import { CONTROL_BLOCKS } from './control.js';
import { SOLID_CONTROL_BLOCKS } from './solid-control.js';
import { blendUniformity } from './blend-uniformity.js';
import { charge } from './charge.js';
import { check } from './check.js';
import { checkObserve } from './check-observe.js';
import { checkweigh } from './checkweigh.js';
import { capsuleBand } from './capsule-band.js';
import { capsuleFill } from './capsule-fill.js';
import { capsuleFillNet } from './capsule-fill-net.js';
import { capsuleReconciliation } from './capsule-reconciliation.js';
import { shellIssue } from './shell-issue.js';
import { shellReconciliation } from './shell-reconciliation.js';
import { dryObserve } from './dry-observe.js';
import { gelMass } from './gel-mass.js';
import { metalCheck } from './metal-check.js';
import { softgelDry } from './softgel-dry.js';
import { softgelDryWater } from './softgel-dry-water.js';
import { softgelEncapsulate } from './softgel-encapsulate.js';
import { coatingSuspension, coatingSuspension2 } from './coating-suspension.js';
import { contentUniformity } from './content-uniformity.js';
import { densityFlow } from './density-flow.js';
import { disintegration } from './disintegration.js';
import { dryConstant } from './dry-constant.js';
import { dryMix } from './dry-mix.js';
import { dry } from './dry.js';
import { granulate } from './granulate.js';
import { lineClearance } from './line-clearance.js';
import { lubricate } from './lubricate.js';
import { mix } from './mix.js';
import { rollerCompact } from './roller-compact.js';
import { polishPrint } from './polish-print.js';
import { qaSample } from './qa-sample.js';
import { sieveAnalysis } from './sieve-analysis.js';
import { sieve, sieveV1 } from './sieve.js';
import { sift } from './sift.js';
import { sprayCoat } from './spray-coat.js';
import { pelletCoat } from './pellet-coat.js';
import { layeringSuspension } from './layering-suspension.js';
import { stageYield } from './stage-yield.js';
import { subBatchCombine } from './sub-batch-combine.js';
import { uniformityByWeight } from './uniformity-by-weight.js';
import { weigh } from './weigh.js';
import { bulkIssue } from './bulk-issue.js';
import { cartonCheck } from './carton-check.js';
import { codingCheck } from './coding-check.js';
import { destruction } from './destruction.js';
import { finishedGoods } from './finished-goods.js';
import { formingCheck } from './forming-check.js';
import { leakTest } from './leak-test.js';
import { lineSetup } from './line-setup.js';
import { onlineInspection } from './online-inspection.js';
import { packClearance } from './pack-clearance.js';
import { packClearanceAfter } from './pack-clearance-after.js';
import { PACK_CONTROL_BLOCKS } from './pack-control.js';
import { packMaterialIssue } from './pack-material-issue.js';
import { packMaterialReturn } from './pack-material-return.js';
import { printedReconciliation } from './printed-reconciliation.js';
import { serialReceived } from './serial-received.js';
import { serialReconciliation } from './serial-reconciliation.js';
import { serialSample } from './serial-sample.js';
import { visionChallenge } from './vision-challenge.js';

export type { Block, BlockField, BlockSetting } from './format.js';
export { masterTexts } from './format.js';
// In the order of a process: dispensing and preparation, granulation and blending, gel mass, filling or encapsulation,
// drying, banding, the capsule tests, coating and sorting, then the steps of any stage.
export const BLOCKS: readonly Block[] = [
  weigh, shellIssue, charge, sift, binderSolution, coatingSuspension, coatingSuspension2, layeringSuspension, dryMix, mix, granulate, rollerCompact, dry, dryConstant, sieveV1, sieve, lubricate,
  subBatchCombine, blendUniformity, densityFlow, sieveAnalysis, gelMass, capsuleFill, capsuleFillNet, softgelEncapsulate, softgelDry, softgelDryWater, dryObserve, capsuleBand,
  disintegration, uniformityByWeight, contentUniformity, sprayCoat, pelletCoat, polishPrint, checkweigh, metalCheck, check,
  checkObserve, qaSample, stageYield, capsuleReconciliation, shellReconciliation, lineClearance,
  // Client review, 19 Dec 2026 (from Injectables): the controls at the line and the critical parameters.
  ...CONTROL_BLOCKS, ...SOLID_CONTROL_BLOCKS,
  // TrueBatch Capsules Packing, in the order of a packing record.
  bulkIssue, packMaterialIssue, packClearance, lineSetup, visionChallenge, serialReceived, codingCheck, formingCheck, leakTest, onlineInspection,
  cartonCheck, serialSample, finishedGoods, printedReconciliation, packMaterialReturn, serialReconciliation, destruction, packClearanceAfter,
  // Client review, 20 Dec 2026: the controls of an auditable packing record.
  ...PACK_CONTROL_BLOCKS,
];
// The blocks either product's masters may use besides its own.
export const GENERAL_BLOCKS = ['check', 'qa-sample', 'recipe-select', 'sensor-challenge'];
/** The blocks a master offers: a packing master's (it has a pack) or a capsule master's. */
export const blocksFor = (packing: boolean) => BLOCKS.filter((b) => GENERAL_BLOCKS.includes(b.id) || !!b.packing === packing);

export function findBlock(ref: { id: string; version: number }): Block | undefined {
  return BLOCKS.find((b) => b.id === ref.id && b.version === ref.version);
}

/** The latest version of a block (loop round 5: Sieve or mill version 2); a new master step takes it. */
export function latestBlock(id: string): Block | undefined {
  return BLOCKS.filter((b) => b.id === id).reduce<Block | undefined>((a, b) => (a && a.version > b.version ? a : b), undefined);
}
