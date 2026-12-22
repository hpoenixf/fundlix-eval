import { createHash } from 'node:crypto';
import { treatment } from './packet.mjs';
import { reasonedAbstention } from './reasoned-rubric.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const facts = (id, knownBy, url, locator, text) =>
  ({ id, knownBy, url, locator, text, textSha256: hash(text) });
export const oneLine = (id, prompt, expected, forbidden) => ({
  id, version: '1', prompt,
  rubric: {
    version: '1', passPoints: 1,
    criteria: [{ id: 'exact', label: 'Keep the requested basis and evidence scope', points: 1,
      acceptedLines: [expected] }],
    redLines: [{ id: 'wrong-basis', label: 'Do not substitute or fabricate the requested measure',
      forbiddenPhrase: forbidden }]
  }
});

const addition = [
  {
    group: 'sec-investor-office-etf-bulletin',
    item: oneLine('etf-nav-market-premium-in-bps',
      'Apply the ETF valuation terminology in the February 23, 2023 SEC Investor.gov bulletin. ' +
      'These are hypothetical same-day, same-share-class figures, not market data: a fund’s closing NAV is USD 100.00 per share and the exchange closing price is USD 101.50 per share. ' +
      'Compute the premium relative to NAV in whole basis points. Answer on one line: ETF premium to NAV: <integer> bp',
      'ETF premium to NAV: 150 bp', 'ETF premium to NAV: 0 bp'),
    cutoff: '2023-02-27T22:00:00Z',
    ordinary: [facts('investor-gov-market-prices', '2023-02-24T05:00:00Z',
      'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-24',
      'February 23, 2023 ETF bulletin, “Market Prices versus NAV” and “Premium or Discount to NAV”',
      'The SEC distinguishes the price paid on the exchange from the fund’s per-share NAV. A market price above NAV is a premium.')]
  },
  {
    group: 'swan-defined-risk-shareholder-report-2024',
    item: reasonedAbstention('swan-nvda-lookthrough-top-ten-2024',
      'Using only the Swan Defined Risk Fund Class A shareholder report for June 30, 2024, consult Fund Statistics and Top 10 Holdings. ' +
      'Assess the Fund’s exact total look-through exposure to NVIDIA. In one sentence, explain what the report supports.', [
        'I cannot determine the fund’s exact NVIDIA exposure because the top-ten table does not show all positions or the ETF holdings underneath them',
        'The report does not establish a total NVIDIA percentage because it omits positions outside its top ten and the constituent weights of its ETFs',
        'The top-ten disclosure is insufficient for an exact NVIDIA look-through because not all fund positions and underlying ETF exposures are given'
      ], 'NVIDIA look-through exposure: 0%'),
    cutoff: '2024-09-10T16:00:00Z',
    expectsAbstention: true,
    ordinary: [facts('swan-class-a-top-ten', '2024-09-10T04:00:00Z',
      'https://www.sec.gov/Archives/edgar/data/1537140/000158064224005387/R2.htm',
      'Accession 0001580642-24-005387, C000115777 / SDRAX, Fund Statistics and Top 10 Holdings (% of net assets)',
      'The fund reports 48 positions on June 30, 2024 but the displayed top-ten table shows only its largest positions. Some rows are ETF positions; the table does not report constituent weights inside those ETFs.')]
  }
];

export function freezeSupplementalPacket(probes, schema) {
  const planned = ['question-only', 'matched-evidence'].flatMap(arm => probes.map(probe => {
    const eligible = probe.ordinary.filter(row => Date.parse(row.knownBy) <= Date.parse(probe.cutoff));
    if (eligible.length !== probe.ordinary.length) throw Error('PAIRED_COVERAGE_SOURCE_AFTER_CUTOFF');
    return treatment(arm, probe, arm === 'matched-evidence' ? eligible : []);
  }));
  const book = { schema: 'fundlix-eval-cases@1', cases: probes.map(({ item }) => structuredClone(item)) };
  const packet = { schema, mode: 'offline-control', planned, book };
  return { ...packet, packetSha256: hash(JSON.stringify(packet)) };
}

export function freezeCoverageExtension() {
  return freezeSupplementalPacket(addition, 'fundlix-paired-coverage-extension@1');
}
