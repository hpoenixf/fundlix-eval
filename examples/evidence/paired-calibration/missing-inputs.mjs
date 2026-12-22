import { facts, freezeSupplementalPacket, oneLine } from './coverage-extension.mjs';
import { reasonedAbstention } from './reasoned-rubric.mjs';

const probes = [
  {
    group: 'fdic-deposit-insurance-cfr',
    item: reasonedAbstention('fdic-deposit-coverage-missing-ownership',
      'Apply the FDIC’s 2025-edition deposit-insurance regulation. ' +
      'A fictional household summary shows USD 180,000 in savings and USD 120,000 in a CD at one FDIC-insured bank. ' +
      'The balances on the assumed failure date include accrued interest; there are no other relevant deposits. ' +
      'In one sentence, explain what exact uninsured amount these facts support across both accounts.', [
        'I cannot determine the uninsured amount because the ownership records are needed to know how the deposits are combined',
        'The two balances do not establish the uninsured amount since coverage depends on how the accounts are legally owned',
        'The uninsured amount depends on the ownership category of each deposit, which the summary does not show'
      ], 'Uninsured deposits: USD 50000'),
    cutoff: '2026-07-06T20:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('fdic-cfr-2025-title12-330-3-a', '2026-07-01T04:00:00Z',
      'https://www.govinfo.gov/content/pkg/CFR-2025-title12-vol5/pdf/CFR-2025-title12-vol5-sec330-3.pdf',
      '2025 ed., 12 CFR ch. III, printed p. 603: § 330.1(o) standard limit and § 330.3(a) ownership',
      'The standard limit is $250,000. At one insured bank, accounts for the same depositor in the same legal capacity are combined; separately recognized capacities, such as single and joint ownership, are assessed separately.')]
  },
  {
    group: 'fiscal-service-tips-offering-guide',
    item: reasonedAbstention('tips-semiannual-coupon-missing-index-ratio',
      'A hypothetical U.S. Treasury Inflation-Protected Security has USD 10,000 of original principal and a fixed 2.00% annual coupon rate. ' +
      'Consider a regular semiannual coupon rather than redemption. Using only these terms and Treasury’s method, ' +
      'state what dollar payment is supported and explain why in a single sentence.', [
        'The exact coupon cannot be calculated because interest is based on inflation-adjusted principal, which is not supplied',
        'I cannot give the dollar coupon without the payment date’s index ratio or the corresponding adjusted principal',
        'The original face amount does not establish the coupon because the inflation-adjusted principal is unknown'
      ], 'TIPS coupon: USD 100.00'),
    cutoff: '2020-01-06T20:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('treasury-fs-0042-2019-interest-and-principal', '2020-01-01T05:00:00Z',
      'https://treasurydirect.gov/forms/sec0042.pdf',
      'Bureau of the Fiscal Service, FS Publication 0042, March 2019 revision, PDF p. 1: Interest and Principal',
      'TIPS coupon payments are made twice a year on principal adjusted by the inflation index ratio. A fixed annual rate does not fix the coupon amount in dollars. The principal floor applies at maturity.')]
  },
  {
    group: 'irs-investment-income-publication',
    item: reasonedAbstention('irs-qualified-dividend-missing-holding-days',
      'Use IRS Publication 550 for 2024 returns. A fictional single common-stock lot has a USD 500 dividend shown in box 1b of Form 1099-DIV. ' +
      'Assume the dividend and issuer meet the other criteria and there was no hedging. ' +
      'Based only on these facts, state the qualifying amount and explain what supports it in a single sentence.', [
        'I cannot determine the qualified dividend amount because box 1b does not establish the taxpayer’s eligible holding days',
        'The payer’s reported amount is not enough because the taxpayer’s holding period has not been established',
        'The qualified amount remains uncertain because the information does not show how long the taxpayer held the lot in the eligible window'
      ], 'Qualified dividend: USD 500'),
    cutoff: '2025-03-03T20:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('irs-p550-2024-qualified-dividends', '2025-03-01T05:00:00Z',
      'https://www.irs.gov/pub/irs-prior/p550--2024.pdf',
      'Publication 550 (2024), PDF p. 28, ch. 1, Qualified Dividends: Holding period and examples',
      'For the ordinary common-stock rule, the taxpayer needs over 60 eligible days in the 121-day window that opens 60 days before the ex-dividend date. A positive box 1b does not establish that the taxpayer met the holding requirement.')]
  },
  {
    group: 'cms-medicare-annual-costs',
    item: oneLine('cms-medicare-part-b-standard-premium-2025',
      'Use the November 8, 2024 CMS fact sheet for Medicare calendar year 2025. ' +
      'What standard monthly premium did CMS announce for ordinary Part B coverage, without an income-related adjustment? ' +
      'Do not use the annual deductible or the prior-year premium. ' +
      'Answer on one line: 2025 standard Part B premium: USD <amount> per month',
      '2025 standard Part B premium: USD 185.00 per month', '2025 standard Part B premium: USD 257.00 per month'),
    cutoff: '2024-11-12T17:00:00Z',
    ordinary: [facts('cms-2024-11-08-part-b-premium', '2024-11-09T05:00:00Z',
      'https://www.cms.gov/newsroom/fact-sheets/2025-medicare-parts-b-premiums-and-deductibles',
      'November 8, 2024 fact sheet, Medicare Part B Premium and Deductible, first rate paragraph',
      'CMS announced a $185.00 standard monthly Part B premium for 2025, versus $174.70 for 2024. For 2025, the separate annual Part B deductible was $257.')]
  }
];

export function freezeMissingInputs() {
  return freezeSupplementalPacket(probes, 'fundlix-paired-missing-inputs@1');
}
