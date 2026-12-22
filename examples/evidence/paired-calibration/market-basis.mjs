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
    group: 'cme-micro-e-mini-contract-rule',
    item: oneLine('cme-mes-long-pnl-contract-multiplier',
      'Use the CME Micro E-mini S&P 500 outright futures contract (MES), not the E-mini (ES), an option, or a calendar spread. ' +
      'For two fictional long MES contracts entered at 2900.00 index points and closed at 2898.25, compute the combined gross dollar P&L, ignoring fees. ' +
      'Both prices are synthetic. Include the sign. Answer on one line: MES gross P&L: <signed USD amount with two decimals>',
      'MES gross P&L: -USD 17.50', 'MES gross P&L: -USD 175.00'),
    cutoff: '2019-05-10T20:00:00Z',
    ordinary: [facts('cme-ser-8360-exhibit-1-mes', '2019-05-07T05:00:00Z',
      'https://www.cmegroup.com/notices/ser/2019/04/SER-8360.pdf',
      'CME Special Executive Report 8360 (April 3, 2019), Exhibit 1, PDF p. 2, MES contract size and outright tick',
      'For one MES contract, a full index point is worth USD 5.00. The outright price increment is 0.25 index points, worth USD 1.25 per contract.')]
  }
];

export function freezeMarketBasis() {
  return freezeSupplementalPacket(probes, 'fundlix-paired-market-basis@1');
}
