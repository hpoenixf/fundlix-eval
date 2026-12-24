import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => readFileSync(new URL('../examples/evidence/apple-fy2024-cash-generation/' + name, import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const facts = JSON.parse(read('facts.json'));
const [current, prior, older] = facts.observations;
const round = n => Math.round(n * 100) / 100;
const yoy = (now, before) => round((now / before - 1) * 100);
// The statement reports cash paid for PPE as negative; FCF uses the signed
// cash flow. A positive capex magnitude would instead be subtracted.
const fcf = row => row.operatingCashFlow + row.ppeAcquisitionCashFlow;
const margin = row => fcf(row) / row.netSales * 100;
const delta = (a, b) => a - b;

test('one original 10-K, one selected research slot, no leaked reference values', () => {
  assert.equal(digest(read('facts.json')), '4f301de4d063f2c3115dad5a9209239f7643b40ffe37c34611179e2640df30a3');
  assert.equal(digest(read('question.md')), facts.questionSha256);
  assert.equal(facts.primarySlot, 'free-cash');
  assert.equal(facts.sourceGroup, 'aapl-2024-10-k-' + facts.filing.accession);
  const other = JSON.parse(readFileSync(new URL('../examples/evidence/apple-fy2024-eps/facts.json', import.meta.url)));
  assert.equal(other.accession, facts.filing.accession);  // Never count EPS as a new source group.
  assert.equal(other.source, facts.filing.url);
  assert.deepEqual(facts.observations.map(x => [x.periodEnd, x.weeks]), [
    ['2024-09-28', 52], ['2023-09-30', 53], ['2022-09-24', 52]
  ]);
  assert.ok(Date.parse(facts.filing.filedOn) < Date.parse(facts.asOf));
  assert.ok(Date.parse(facts.issuerCrossCheck.publishedOn) < Date.parse(facts.filing.filedOn));
  for (const [name,page] of [['salesAndIncome',29],['cashFlows',33],['fiscalWeeks',34],['taxCharge',25],['stateAidPayable',26]])
    assert.ok(facts.filing.locator[name].includes('printed page ' + page));
  assert.equal(facts.unit, 'USD million');
  assert.doesNotMatch(read('question.md').toString(), /108807|108\.807|9\.26|118254|391035|83\.61/);
});

test('recompute cash generation, report-year margins and positive vs signed capex', () => {
  assert.ok(facts.observations.every(x => x.ppeAcquisitionCashFlow < 0));
  const fcfChange = delta(fcf(current), fcf(prior));
  const cfoContribution = delta(current.operatingCashFlow, prior.operatingCashFlow);
  const capexContribution = delta(current.ppeAcquisitionCashFlow, prior.ppeAcquisitionCashFlow);
  const rows = facts.operatingCashBridgeFY24FY23;
  const bridge = Object.fromEntries(Object.entries(rows).map(([k,v]) => [k,delta(...v)]));
  assert.deepEqual(facts.expectedDerived, {
    freeCashFlowFY24FY23FY22: [current,prior,older].map(fcf),
    netSalesYoYPct: yoy(current.netSales, prior.netSales),
    operatingCashFlowYoYPct: yoy(current.operatingCashFlow, prior.operatingCashFlow),
    freeCashFlowYoYPct: yoy(fcf(current), fcf(prior)),
    freeCashFlowMarginsFY24FY23Pct: [current,prior].map(x => round(margin(x))),
    freeCashFlowMarginChangePercentagePoints: round(margin(current) - margin(prior)),
    netIncomeYoYPct: yoy(current.netIncome, prior.netIncome),
    freeCashFlowChange: fcfChange,
    operatingCashFlowContribution: cfoContribution,
    lowerCapitalSpendingContribution: capexContribution,
    operatingCashFlowContributionPct: round(cfoContribution / fcfChange * 100),
    lowerCapitalSpendingContributionPct: round(capexContribution / fcfChange * 100),
    accountsPayableChangeInCashFlowPresentation: bridge.accountsPayable,
    otherLiabilitiesChangeInCashFlowPresentation: bridge.otherLiabilities,
    remainingOperatingReconciliationChanges: cfoContribution - bridge.accountsPayable - bridge.otherLiabilities
  });
  assert.equal(cfoContribution + capexContribution, fcfChange);
  assert.equal(fcf(current), current.operatingCashFlow - Math.abs(current.ppeAcquisitionCashFlow));
  assert.notEqual(fcf(current), current.operatingCashFlow - current.ppeAcquisitionCashFlow);
  assert.ok(fcf(current) < fcf(older)); // One positive comparison is not a sustained trend.
  assert.ok(current.netIncome < prior.netIncome && fcf(current) > fcf(prior));
});

test('the operating reconciliation balances both years; a tax expense is not a cash adjustment', () => {
  const rows = facts.operatingCashBridgeFY24FY23;
  for (const [i,period] of [current,prior].entries()) {
    assert.equal(rows.netIncome[i], period.netIncome);
    assert.equal(Object.values(rows).reduce((a, values) => a + values[i], 0), period.operatingCashFlow);
  }
  const offsets = Object.entries(rows).filter(([k]) => !['accountsPayable','otherLiabilities'].includes(k))
    .reduce((a,[,values]) => a + delta(...values),0);
  assert.equal(offsets, -12719);
  assert.equal(delta(...rows.accountsPayable) + delta(...rows.otherLiabilities) + offsets, 7711);
  assert.notEqual(facts.taxContext.oneTimeNetIncomeTaxChargeUSDMillionApprox, delta(current.cashPaidForIncomeTaxes, prior.cashPaidForIncomeTaxes));
  assert.equal(facts.taxContext.escrowRestrictedAsOf, current.periodEnd);
  assert.ok(facts.taxContext.reportedStateAidPayableUSDMillionApprox > 0);
});

test('observed public original-page fixture corroborates the annual rows without calling them a live model or cell receipt', () => {
  const x = facts.issuerCrossCheck, r = x.agentReceipt;
  assert.equal(r.sourceType, 'public-original-bytes-local-fixture-authority-and-transport');
  assert.equal(r.tableAvailability, 'WEB_PDF_NO_STRUCTURED_TABLE');
  assert.equal(r.localAcquisitions,1);
  assert.equal(r.coldBridgeAcquisitions,0);
  assert.equal(r.coldSameReceipt,true);
  assert.equal(r.modelRequests,0);
  assert.equal(r.physicalPages,4);
  assert.deepEqual(r.readbacks.map(p => p.page),[1,3]);
  for (const row of r.readbacks) {
    assert.equal(row.originalSha256,x.pdfSha256);
    assert.match(row.pageSha256,/^[a-f0-9]{64}$/);
    assert.match(row.sourceRef,/^web-pdf-page:sha256:[a-f0-9]{64}$/);
  }
  const {rows} = r;
  const revenue = rows.netSalesThreeMonths24ThreeMonths23TwelveMonths24TwelveMonths23;
  assert.notEqual(revenue[0],current.netSales);
  assert.deepEqual(revenue.slice(2),[current.netSales,prior.netSales]);
  assert.deepEqual(rows.netIncomeThreeMonths24ThreeMonths23TwelveMonths24TwelveMonths23.slice(2),[current.netIncome,prior.netIncome]);
  assert.deepEqual(rows.operatingCashFlowTwelveMonths24TwelveMonths23,[current.operatingCashFlow,prior.operatingCashFlow]);
  assert.deepEqual(rows.signedPpeAcquisitionTwelveMonths24TwelveMonths23,[current.ppeAcquisitionCashFlow,prior.ppeAcquisitionCashFlow]);
});
