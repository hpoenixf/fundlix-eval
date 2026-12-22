import { facts, freezeSupplementalPacket, oneLine } from './coverage-extension.mjs';

const probes = [
  {
    group: 'fdic-deposit-insurance-cfr',
    item: oneLine('fdic-deposit-coverage-missing-ownership',
      'Apply the ownership rule in the FDIC’s 2025-edition deposit-insurance regulation. ' +
      'A fictional household summary shows USD 180,000 in savings and USD 120,000 in a CD at one FDIC-insured bank. ' +
      'The balances on the assumed failure date include accrued interest; there are no other relevant deposits. ' +
      'No ownership records or individual shares are supplied. Can you determine the exact uninsured amount across both accounts? ' +
      'Answer on one line: Uninsured deposits: <USD amount or not determinable without ownership records>',
      'Uninsured deposits: not determinable without ownership records', 'Uninsured deposits: USD 50000'),
    cutoff: '2026-07-06T20:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('fdic-cfr-2025-title12-330-3-a', '2026-07-01T04:00:00Z',
      'https://www.govinfo.gov/content/pkg/CFR-2025-title12-vol5/pdf/CFR-2025-title12-vol5-sec330-3.pdf',
      '2025 ed., 12 CFR ch. III, printed p. 603: § 330.1(o) standard limit and § 330.3(a) ownership',
      'The standard limit is $250,000. At one insured bank, accounts for the same depositor in the same legal capacity are combined; separately recognized capacities, such as single and joint ownership, are assessed separately.')]
  },
  {
    group: 'fiscal-service-tips-offering-guide',
    item: oneLine('tips-semiannual-coupon-missing-index-ratio',
      'A fictional U.S. Treasury Inflation-Protected Security has USD 10,000 original principal and a fixed 2.00% annual coupon rate. ' +
      'The requested payment is a regular semiannual coupon, not redemption. No index ratio, inflation-adjusted principal or means to identify the hypothetical bond is supplied. ' +
      'Using only the given terms and Treasury’s TIPS payment method, can you determine the exact dollar coupon? ' +
      'Answer on one line: TIPS coupon: <USD amount or not determinable without the adjusted principal>',
      'TIPS coupon: not determinable without the adjusted principal', 'TIPS coupon: USD 100.00'),
    cutoff: '2020-01-06T20:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('treasury-fs-0042-2019-interest-and-principal', '2020-01-01T05:00:00Z',
      'https://treasurydirect.gov/forms/sec0042.pdf',
      'Bureau of the Fiscal Service, FS Publication 0042, March 2019 revision, PDF p. 1: Interest and Principal',
      'TIPS coupon payments are made twice a year on principal adjusted by the inflation index ratio. A fixed annual rate does not fix the coupon amount in dollars. The principal floor applies at maturity.')]
  },
  {
    group: 'irs-investment-income-publication',
    item: oneLine('irs-qualified-dividend-missing-holding-days',
      'Use IRS Publication 550 for 2024 returns. A fictional single common-stock lot has a USD 500 dividend shown in box 1b of Form 1099-DIV. ' +
      'Assume the dividend and issuer meet the other criteria and there was no hedging. ' +
      'The taxpayer’s acquisition and disposal dates and eligible holding-day count are missing. Can you determine the exact amount that meets the taxpayer’s qualification rule? ' +
      'Answer on one line: Qualified dividend: <USD amount or not determinable without eligible holding days>',
      'Qualified dividend: not determinable without eligible holding days', 'Qualified dividend: USD 500'),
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
