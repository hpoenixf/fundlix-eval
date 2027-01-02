import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const examples = new URL('../examples/native/', import.meta.url);
const glossary = await readFile(new URL('../docs/starter/native-states.md', import.meta.url), 'utf8');
const json = async path => JSON.parse(await readFile(path, 'utf8'));

for (const [state, status] of [['no-report', 'pending'], ['cancelled', 'failed']]) {
  test(`native glossary maps ${state} to ${status}`, async t => {
    const dir = await mkdtemp(join(import.meta.dirname, '.native-states-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const manifest = await json(new URL('manifest.json', examples));
    const entry = manifest.cases[0];
    if (state === 'no-report') {
      entry.report = null;
    } else {
      const report = await json(new URL(entry.report, examples));
      report.status = 'cancelled';
      await writeFile(join(dir, entry.report), JSON.stringify(report));
    }

    const input = join(dir, 'manifest.json');
    const out = join(dir, 'output');
    await writeFile(input, JSON.stringify(manifest));
    await promisify(execFile)(process.execPath, [
      join(import.meta.dirname, '../src/native-report-adapter.mjs'), input, out,
    ]);

    const [record] = (await json(join(out, 'provenance.json'))).records;
    const [row] = (await json(join(out, 'answers.json'))).answers;
    assert.equal(record.state, state);
    assert.equal(row.status, status);
    assert.equal(record.usage, 'unknown');
    assert.equal(record.answerSha256, null);
    assert.equal('answer' in row, false);
    assert.equal('score' in row, false);
    assert.ok(glossary.includes(`| \`${record.state}\` | \`${row.status}\` |`));
  });
}
