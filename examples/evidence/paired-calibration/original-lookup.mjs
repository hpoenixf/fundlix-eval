import { facts, freezeSupplementalPacket, oneLine } from './coverage-extension.mjs';

const probes = [
  {
    group: 'bea-gdp-advance-release',
    item: oneLine('bea-2024-q4-gdp-advance-annualized',
      'Read the January 30, 2025 BEA advance estimate for 2024 Q4 GDP. ' +
      'What was the seasonally adjusted annual rate of real U.S. GDP growth from Q3 to Q4 in that release? ' +
      'Use the advance vintage, not a later revision, and not the full-year growth number. ' +
      'Answer on one line: Advance real GDP growth (annualized): <percentage>',
      'Advance real GDP growth (annualized): 2.3%', 'Advance real GDP growth (annualized): 2.4%'),
    cutoff: '2025-01-31T16:00:00Z',
    ordinary: [facts('bea-25-02-p1', '2025-01-30T13:30:00Z',
      'https://www.bea.gov/sites/default/files/2025-01/gdp4q24-adv.pdf',
      'BEA 25–02, PDF page 1, headline real GDP paragraph and chart basis',
      'The BEA advance release put the Q4 2024 real GDP increase from Q3 at 2.3% on a seasonally adjusted annual-rate basis.')]
  },
  {
    group: 'ecb-governing-council-monetary-policy',
    item: oneLine('ecb-deposit-facility-2025-04-decision',
      'Use the ECB Governing Council decision published on April 17, 2025. ' +
      'What new rate did it announce for the deposit facility and on which date was that rate scheduled to take effect? ' +
      'Do not report the rate of another facility or assume the announcement date is the effective date. ' +
      'Answer on one line: Deposit facility: <percentage> effective <YYYY-MM-DD>',
      'Deposit facility: 2.25% effective 2025-04-23', 'Deposit facility: 2.25% effective 2025-04-17'),
    cutoff: '2025-04-22T16:00:00Z',
    ordinary: [facts('ecb-2025-04-17-key-rates', '2025-04-17T22:00:00Z',
      'https://www.ecb.europa.eu/press/pr/date/2025/html/ecb.mp250417~42727d0735.en.html',
      'April 17, 2025 monetary policy decisions, Key ECB interest rates',
      'The ECB announced that its deposit rate would become 2.25% on April 23, 2025. The same decision set main refinancing at 2.40% and marginal lending at 2.65%, effective that day.')]
  },
  {
    group: 'vanguard-vti-summary-prospectus',
    item: oneLine('vti-2025-one-year-nav-minus-market-return',
      'Use the April 28, 2026 VTI summary prospectus, printed page 5. In the one-year column ending December 31, 2025, ' +
      'subtract VTI ETF Shares’ published market-price before-tax total return from their published NAV before-tax total return. ' +
      'Express the difference in whole basis points with an explicit sign. This is a difference of historical returns, not a spot NAV premium or an index comparison. ' +
      'Answer on one line: VTI NAV minus market total return: <signed integer> bp',
      'VTI NAV minus market total return: +4 bp', 'VTI NAV minus market total return: -4 bp'),
    cutoff: '2026-04-29T20:00:00Z',
    ordinary: [facts('vanguard-vti-497k-2026-p5', '2026-04-29T04:00:00Z',
      'https://www.sec.gov/Archives/edgar/data/36405/000003640526000197/f44849d1.htm',
      'Accession 0000036405-26-000197, C000007808 / VTI, printed p. 5, one-year before-tax total-return rows ended Dec 31, 2025',
      'For the year ended Dec 31, 2025, Vanguard reported 17.14% on a NAV basis and 17.10% on a market-price basis for VTI ETF Shares before taxes.')]
  }
];

export function freezeOriginalLookup() {
  return freezeSupplementalPacket(probes, 'fundlix-paired-original-lookup@1');
}
