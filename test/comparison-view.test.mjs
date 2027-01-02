import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, render } from '../analysis/view.mjs';
import { suiteSha256 } from '../pilot/freeze.mjs';

const load = (key) =>
  JSON.parse(readFileSync(new URL('../pilot/results/' + key + '.json', import.meta.url)));
test('offline report is deterministic, separates all five populations and counts actual misses', () => {
  const html = render();
  assert.equal(render(), html);
  const data = JSON.parse(html.match(/id="data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.suiteSha256, suiteSha256);
  assert.equal(data.tasks.length, 30);
  const { studies } = data;
  const passes = (key) =>
    Object.values(studies[key].series).map(
      (rows) => rows.filter((x) => x.verdict === 'pass').length
    );
  assert.deepEqual(passes('models'), [15, 27, 28]);
  assert.deepEqual(passes('agents'), [15, 19]);
  assert.deepEqual(passes('terra'), [24, 25]);
  assert.deepEqual(passes('phase1'), [8, 10]);
  assert.deepEqual(passes('astra-stopped'), [9, 8]);
  for (const [key, missing] of [
    ['models', 0],
    ['terra', 2],
    ['phase1', 5],
    ['astra-stopped', 22]
  ]) {
    const series = Object.values(studies[key].series);
    assert.equal(
      data.tasks.filter((_, i) => series.some((rows) => rows[i].verdict === 'unscored')).length,
      missing
    );
  }
  const star='<a class="github-star" href="https://github.com/hpoenixf/fundlix-eval" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="在 GitHub 给 Fundlix Eval 点亮 Star（新标签页）"><span aria-hidden="true">★</span> GitHub Star</a>';
  assert.equal(html.split('</header>')[0].split(star).length,2);
  assert.doesNotMatch(
    html.replace(star,''),
    /<script src|fetch\(|innerHTML|localStorage|https?:\/\/|sk-proj-|\/Users\//i
  );
});
test('public report exposes a factual stand-alone summary without JavaScript or a host', () => {
  const html = render();
  const visible = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  assert.match(visible, /<meta name="description" content="[^"]+虚构财务资料[^"]+">/);
  assert.match(visible, /<p id="lede">30 道同题实测 · 虚构财务资料 · 原始严格评分<\/p>/);
  assert.match(visible, /Fundlix 通过 15\/30 题，OpenCode 通过 19\/30 题/);
  assert.match(visible, /系统提示、默认设置和采集时间不同/);
  assert.match(visible, /未评分题仍计入计划分母/);
  assert.match(visible, /实付成本未知/);
  assert.doesNotMatch(html, /rel="canonical"|fundlix\.net|name="robots"/);
});
test('projection drops private fields, rejects changed row types and mixed experiments', () => {
  const source = load('terra');
  const row = source.report.left.rows[0];
  row.answer = 'private content';
  row.runId = 'sensitive identifier';
  source.controlsCopy = { trace: 'not for export' };
  assert.doesNotMatch(
    JSON.stringify(project(source)),
    /private content|sensitive identifier|not for export/
  );
  row.abstained = '<script>';
  assert.throws(() => project(source), /INVALID_FIELD/);
  source.report.left = load('phase1').report.left;
  assert.throws(() => project(source), /COHORT_BINDING/);
});
