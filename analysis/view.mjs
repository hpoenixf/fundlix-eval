import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { agentHistory } from './agents.mjs';
import { study } from './paired.mjs';
import { check, digest, suite, suiteSha256 } from '../pilot/freeze.mjs';
const source = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const names = {
  sales: '年度销售额',
  cash: '合并现金余额',
  eps: '稀释每股收益',
  yield: 'B 类净收益率',
  debt: '一年内到期债务',
  expense: '年度总费用',
  loss: '净亏损符号',
  shares: '加权平均股数',
  nav: '单位净值',
  segment: '海外分部收入',
  margin: '营业利润率',
  growth: '年度收入增速',
  'net-debt': '净债务',
  spread: '超额收益',
  fx: '结算汇率换算',
  'free-cash': '扣除资本开支后的现金流',
  amendment: '收入修订额',
  exposure: '穿透持仓占比',
  'current-ratio': '流动比率',
  pnl: '净投资损益',
  late: '截止日后才可得的材料',
  period: '缺少全年口径',
  currency: '缺少换算汇率',
  truncated: '部分返回的持仓',
  scope: '合并范围不足',
  conflict: '披露冲突',
  unit: '计量单位不明',
  definition: '净回报定义不清',
  denominator: '分母缺失',
  identity: '份额类别不符'
};
const booleanOrNull = (v) => v === null || typeof v === 'boolean';

// Select only validated public columns. Never inline a whole capture or control object.
export function project(doc) {
  const stats = study(doc);
  const cohorts = doc.reports ?? { single: doc.report.left, team: doc.report.right };
  const series = {};
  for (const key of [...new Set(stats.pairs.flatMap((p) => [p.left, p.right]))]) {
    series[key] = projectRows(cohorts[key].rows);
  }
  return { series, studySha256: stats.studySha256 };
}

function projectRows(rows) {
  check(rows.length === suite.book.cases.length, 'INCOMPLETE_PLAN');
  return rows.map(
    ({ caseId, verdict, status, latencyMs, value, basis, references, abstained }, i) => {
      check(
        caseId === suite.book.cases[i].id &&
          ['completed', 'failed', 'timeout', 'missing'].includes(status) &&
          ['pass', 'fail', 'unscored'].includes(verdict) &&
          (latencyMs === null || Number.isSafeInteger(latencyMs)) &&
          [value, basis, references, abstained].every(booleanOrNull),
        'INVALID_FIELD'
      );
      return { verdict, status, latencyMs, value, basis, references, abstained };
    }
  );
}

function page(studies, { publicReport = false } = {}) {
  const tasks = suite.evidence.map(({ caseId, group }) => {
    check(Object.hasOwn(names, caseId), 'UNLABELED_TASK');
    return { id: caseId, group, name: names[caseId] };
  });
  const json = JSON.stringify({ suiteSha256, tasks, studies }).replaceAll('<', '\\u003c');
  // The public evidence summary comes only from the approved, projected
  // historical results. Local snapshots never contribute to page metadata.
  const metadata = publicReport
    ? '<meta name="description" content="基于 30 道同题与虚构财务资料，查看不同模型和 Agent 的严格评分、未评分题与耗时；公开历史批次的评分边界和数据来源可回查。">'
    : '<meta name="robots" content="noindex">';
  const title = publicReport ? '金融研究横评' : '本地横评';
  const lede = publicReport
    ? '30 道同题实测 · 虚构财务资料 · 原始严格评分'
    : '本地快照 · 每组计划 30 题 · 原始严格评分';
  let context = '此报告来自当前本地快照，仅供本地复核；不是公开历史试验。';
  if (publicReport) {
    const { fundlix, opencode } = studies.agents.series;
    const passed = rows => rows.filter(row => row.verdict === 'pass').length;
    const planned = tasks.length;
    context = '公开历史对照：Fundlix 通过 ' + passed(fundlix) + '/' + planned +
      ' 题，OpenCode 通过 ' + passed(opencode) + '/' + planned +
      ' 题；双方指定 Luna，但系统提示、默认设置和采集时间不同，不能据此排名模型或推断总体表现。' +
      ' 未评分题仍计入计划分母，实付成本未知。';
  }
  return source('./viewer.html')
    .replace('<!--PAGE_METADATA-->', () => metadata)
    .replaceAll('<!--PAGE_TITLE-->', () => title)
    .replace('<!--PAGE_LEDE-->', () => lede)
    .replace('<!--STATIC_CONTEXT-->', () => context)
    .replace('<!--STUDIES-->', () => json);
}

export function render() {
  const studies = Object.fromEntries(
    ['models', 'terra', 'phase1', 'astra-stopped'].map((key) => [
      key,
      project(JSON.parse(source('../pilot/results/' + key + '.json')))
    ])
  );
  const history = agentHistory();
  studies.agents = {
    series: Object.fromEntries(
      Object.entries(history.rows).map(([role, rows]) => [role, projectRows(rows)])
    ),
    studySha256: history.studySha256
  };
  return page(studies, { publicReport: true });
}

// Reuse the collector's read-only path. Never load arbitrary report JSON as trusted HTML.
export async function localView(dir, pin, left, right) {
  const { main } = await import('../integrations/study.mjs');
  const result = await main(['pair', dir, pin, left, right]);
  check(result.axis === 'model', 'MODEL_PAIR_REQUIRED');
  return page({
    local: {
      studySha256: digest(result),
      series: { [left]: projectRows(result.left.rows), [right]: projectRows(result.right.rows) }
    }
  });
}

if (isMain(import.meta))
  process.stdout.write(render());
