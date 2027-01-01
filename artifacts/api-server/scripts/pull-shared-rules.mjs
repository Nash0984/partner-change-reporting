// Copies one named release of the shared benefit and tax rules (Nash0984/rules-jawn) into this repository.
//
//   node scripts/pull-shared-rules.mjs <40-character release commit>
//
// It downloads the rules listed below, every rule they read, and the rules engine of that same release. Each rule is
// checked against the release manifest, and the manifest and engine against the fingerprints the service gives for the
// release. Nothing is written unless every check passes. RULES_API_ORIGIN points it at another copy of the service.
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ORIGIN =
  process.env.RULES_API_ORIGIN || 'https://rules.appliedpolicysystems.com';
const OUTPUT = new URL('../src/eligibility/shared-rules/', import.meta.url);

const PERCENTAGE_EITC = 'dc in mi nm pa va'.split(' ');

// The jurisdictions with a SNAP limit of their own that this portal decides cases for.
const SNAP_LIMITS = 'ak ca dc gu hi md mi nm ny pa va'.split(' ');

const PREFIXES = [
  'pa.peco-matching-energy-assistance-fund.',
  'medicaid.magi-income-standards.',
  'pregnancy.coverage-beyond-medicaid.',
  'medicaid.aged-blind-disabled-standards.',
  'fpl.annual.first-person.',
  'fpl.annual.each-additional-person.',
  'snap.param.',
  'snap.state.opt.bbce-gross-pct.',
  'register.snap-gross-limit-bps.tier-',
  'workbook.caleitc.',
  'workbook.phl-bsrp-ami-80pct.',
  'medicaid.community-engagement.start-date.',
  'drive.parameters-json.medicaid-community-engagement-start-date.',
  'drive.parameters-json.medicaid-community-engagement-response-days.',
  'register.phl-loop-income-limit-cents.',
];

// Whether coverage can be denied or ended only for the Medicaid work requirement, where a jurisdiction has paused that.
const WORK_REQUIREMENT_PAUSES = ['dc', 'md', 'nm', 'pa', 'va'];

const ROOTS = [
  'snap.hearing.request-window-days',
  'workbook.hearing-program-config.medicaid.hearing-request-window-days.us',
  ...WORK_REQUIREMENT_PAUSES.map(
    code => `ontology.${code}-medicaid-work-req-adverse-action-4001`,
  ),
  'medicaid.magi.family-size',
  'snap.exp.entitled',
  'snap.exp.issue-days',
  'snap.standard-utility-allowance',
  'snap.standard-utility-allowance.published',
  'snap.sua.lua-min-utilities',
  'snap.sua.liheap-requires-elderly-disabled',
  'snap.msfw.new-source-income-threshold-cents',
  'snap.msfw.new-source-lookback-days',
  'snap.msfw.new-source-days-after-application',
  'drive.fact-register.ssi-federal-benefit-rate-individual-monthly.us',
  'drive.fact-register.ssi-federal-benefit-rate-couple-monthly.us',
  'workbook.constants.ssi-resource-limit-individual.us',
  'workbook.constants.ssi-resource-limit-couple.us',
  'ssi.countable-income-after-exclusions',
  'wic.monthly-income-eligibility-guideline-for-family-size',
  'free-and-reduced-price-meals.free-meals-income-eligibility-guideline-for-household-size.monthly',
  'free-and-reduced-price-meals.reduced-price-meals-income-eligibility-guideline-for-household-size.monthly',
  'workbook.program-parameters.lifeline.income-limit-fpl-pct.pct.us',
  'workbook.constants.vita-income-threshold-annual.us',
  'federal.eitc.agi-limit.joint',
  'federal.eitc.agi-limit.nonjoint',
  'federal.eitc.investment-income-limit',
  'federal.income-tax.ctc-parameters',
  'register.actc-earned-income-floor-cents.default.us',
  'federal.income-tax.education-credit-phaseout',
  'drive.fact-register.american-opportunity-credit-identification-rule.us',
  'federal.lifetime-learning-credit.identification-rule',
  'dc.eitc.childless-income-limit',
  ...PERCENTAGE_EITC.flatMap(code => [
    `workbook.state-eitc.2025.pct-of-federal.${code}`,
    `workbook.state-eitc.2025.refundable.${code}`,
    `workbook.national-state-eitc.pct-of-federal.${code}`,
    `workbook.national-state-eitc.refundable.${code}`,
  ]),
  ...SNAP_LIMITS.map(code => `snap.categorical-eligibility-limits.${code}`),
  // Whether income exactly at the SNAP gross limit passes, where the jurisdiction's own rule says it must be under.
  'fr-nj-snap-gross-income-185fpl',
  'fr-nm-snap-gross-income-165fpl',
  'fr-or-snap-gross-income-185fpl',
  'workbook.yaml.phl-homestead-exemption-amount-cents.phl',
  'phl.longtime-owner-occupants-program.income-limit-enrolled-before-2023',
  'phl.tiered-assistance-program.bill-share-of-income',
  'phl.utility-emergency-services-fund.largest-grant',
  'phl.utility-emergency-services-fund.months-between-grants',
  'phl.basic-systems-repair-program.income-limit-each-person-above-8',
  'phl.low-income-tax-freeze.standards',
  'register.phl-wage-tax-reduced-rate-bps.default.phl',
  'workbook.chip-income-limit.fpl-pct.ca',
  'state-eitc.credit-without-a-qualifying-child.dc',
  'phl.business-income-and-receipts-tax.receipts-left-out',
  'pa.pace-and-pacenet.standards',
  'register.phl-loop-min-tenure-years.default.phl',
  'register.phl-loop-spike-1yr-bps.default.phl',
  'register.phl-loop-spike-5yr-bps.default.phl',
  // How often Medicaid renews, and the pause CMS lets a jurisdiction choose.
  'drive.parameters-json.medicaid-renewal-frequency.us',
  'drive.parameters-json.medicaid-community-engagement-hold-harmless.us',
  // The hours a month in the SNAP and Medicaid work rules, and the federal minimum wage.
  'snap.abawd.hours-per-month',
  'drive.parameters-json.medicaid-community-engagement-hours.us',
  'drive.parameters-json.flsa-minimum-wage-hourly.us',
  // Yes or no tests the portal reads a limit out of.
  'ontology.phl-city-id-residency',
  'fr-phl-tax-freeze-age',
  'fr-phl-tax-freeze-income',
  'fr-phl-uesf-income-175fpl',
  'fr-phl-uesf-shutoff-emergency',
];

const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

async function read(path) {
  const response = await fetch(`${ORIGIN}/v1/releases/${path}`);
  if (!response.ok) {
    throw new Error(`${path} answered ${response.status}.`);
  }
  return response.text();
}

export async function pullSharedRules(commit) {
  if (!/^[0-9a-f]{40}$/.test(commit || '')) {
    throw new Error('Give the 40-character commit of a published release.');
  }
  const query = new URLSearchParams({
    roots: ROOTS.join(','),
    prefixes: PREFIXES.join(','),
    view: 'running',
  });
  const [release, manifest, engine, packText] = await Promise.all([
    read(commit),
    read(`${commit}/manifest`),
    read(`${commit}/engine.js`),
    read(`${commit}/pack?${query}`),
  ]);
  const {version, repository, manifestSha256, engineSha256} =
    JSON.parse(release);
  if (sha256(manifest) !== manifestSha256) {
    throw new Error('The manifest does not match the release.');
  }
  if (sha256(engine) !== engineSha256) {
    throw new Error('The engine does not match the release.');
  }
  // Each manifest line is "<full fingerprint> <running fingerprint> <rule id>".
  const published = new Map(
    manifest
      .trim()
      .split('\n')
      .map(line => line.split(' '))
      .map(([, running, id]) => [id, running]),
  );
  const pack = JSON.parse(packText);
  const rules = pack.rules.map(({id, record}) => {
    const fingerprint = sha256(JSON.stringify(record));
    if (published.get(id) !== fingerprint) {
      throw new Error(`${id} does not match the release manifest.`);
    }
    return {sha256: fingerprint, record};
  });
  return {
    engine,
    pack: {
      release: {version, commit, repository, manifestSha256, engineSha256},
      rules,
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {engine, pack} = await pullSharedRules(process.argv[2]);
  writeFileSync(new URL('rule-book.js', OUTPUT), engine);
  // One rule on each line, so a new release shows as changed lines in review.
  writeFileSync(
    new URL('release.json', OUTPUT),
    `{"release":${JSON.stringify(pack.release)},"rules":[\n${pack.rules.map(rule => JSON.stringify(rule)).join(',\n')}\n]}\n`,
  );
  console.log(
    `Release ${pack.release.version} (${pack.release.commit}): ${pack.rules.length} rules.`,
  );
}
