import { facts, freezeSupplementalPacket, oneLine } from './coverage-extension.mjs';

const probes = [
  {
    group: 'ssa-social-security-cola-determination',
    item: oneLine('ssa-2025-title-ii-cola-first-payment-month',
      'Read the Social Security Administration’s October 25, 2024 Federal Register notice. ' +
      'For recipients eligible for Title II (OASDI) benefits for December 2024, give the cost-of-living adjustment and the first payment month that reflects it. ' +
      'Use the month paid, not the benefit month, and do not use the Title XVI SSI schedule. ' +
      'Answer on one line: Title II increase: <percentage>, first paid <YYYY-MM>',
      'Title II increase: 2.5%, first paid 2025-01', 'Title II increase: 2.5%, first paid 2024-12'),
    cutoff: '2024-10-28T20:00:00Z',
    ordinary: [facts('ssa-fr-2024-24871-cola-title-ii', '2024-10-26T04:00:00Z',
      'https://www.govinfo.gov/content/pkg/FR-2024-10-25/html/2024-24871.htm',
      '89 FR 85276, document 2024-24871, Cost-of-Living Increases, General',
      'SSA determined a 2.5% increase for Title II December 2024 benefits, with payment in January 2025. The December 31, 2024 early payment described nearby is for Title XVI SSI’s January benefit.')]
  },
  {
    group: 'apple-common-stock-split-filing',
    item: oneLine('aapl-2020-split-adjustment-two-axes',
      'Use the completed Apple split described in its fiscal 2020 Form 10-K, Note 1. A hypothetical old-basis position is 25 shares at USD 480.00 each. ' +
      'Hold total notional value constant to isolate the mechanical split adjustment. Report the split-adjusted share count and historical price basis; ' +
      'this is not an actual closing price, a tax determination or a gain calculation. ' +
      'Answer on one line: Split basis: <count> shares at USD <amount> each',
      'Split basis: 100 shares at USD 120.00 each', 'Split basis: 100 shares at USD 480.00 each'),
    cutoff: '2020-11-02T20:00:00Z',
    ordinary: [facts('apple-10k-2020-note1-common-stock-split', '2020-10-31T04:00:00Z',
      'https://www.sec.gov/Archives/edgar/data/320193/000032019320000096/R8.htm',
      'Accession 0000320193-20-000096, 2020 Form 10-K, Note 1, Common Stock Split',
      'Apple carried out a four-for-one common-stock split on August 28, 2020. Its financial statements retrospectively adjust share counts and per-share values for that split.')]
  },
  {
    group: 'hud-fha-mortgage-insurance-guidance',
    item: oneLine('fha-2023-annual-mip-basis-point-conversion',
      'Apply HUD Mortgagee Letter 2023-05 to a hypothetical standard FHA Title II forward purchase mortgage endorsed April 3, 2023. ' +
      'The term is 30 years, the base loan amount is USD 240,000, and the loan-to-value ratio is 96%. ' +
      'Multiply the applicable annual rate by an assumed calculation balance of USD 240,000 and exclude the upfront premium. ' +
      'This is an illustrative annual amount, not a projected bill or an amortization calculation. ' +
      'Answer on one line: Illustrative annual FHA MIP: USD <whole dollars>',
      'Illustrative annual FHA MIP: USD 1320', 'Illustrative annual FHA MIP: USD 4200'),
    cutoff: '2023-04-04T20:00:00Z',
    ordinary: [facts('hud-ml-2023-05-annual-mip', '2023-02-23T05:00:00Z',
      'https://www.hud.gov/sites/default/files/OCHCO/documents/2023-05hsgml.pdf',
      'HUD Mortgagee Letter 2023-05 (February 22, 2023), PDF p. 3, Annual MIP: term greater than 15 years, base at most USD 726,200, LTV above 95%',
      'The annual rate for this term, balance and LTV bracket is 55 basis points under the rates for endorsements from March 20, 2023. The upfront charge is a separate premium.')]
  }
];

export function freezeMarketBasis() {
  return freezeSupplementalPacket(probes, 'fundlix-paired-market-basis@1');
}
