// Operator-only adapter. No imports from Fundlix or provider SDKs in the offline core.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { renameSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { adaptManifest, readJson } from '../src/native-report-adapter.mjs';
import { evaluate } from '../src/evaluate.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx' });
const check = (ok, code) => {
  if (!ok) throw Error(code);
};
const inputs = [
  'plan.json',
  'project/project.json',
  'batch/manifest.json',
  'batch/tasks.json',
  'batch/release-casebook.json'
];

function fingerprint(dir) {
  const files = [
    ...inputs,
    ...json(join(dir, 'plan.json')).cases.map(({ caseId }) => {
      check(/^[a-z][a-z0-9-]{0,63}$/.test(caseId), 'INVALID_ID');
      return 'batch/questions/' + caseId + '.txt';
    })
  ];
  return hash(
    JSON.stringify(
      files.map((name) => {
        const path = join(dir, name);
        check(realpathSync(path) === path, 'INPUT_MOVED');
        return [name, hash(readFileSync(path))];
      })
    )
  );
}

export async function grade(dir, index, frozen) {
  check(fingerprint(dir) === frozen, 'FROZEN_INPUT_CHANGED');
  const batch = join(dir, 'batch'),
    manifest = json(join(batch, 'manifest.json'));
  const item = manifest.cases[index],
    c = json(join(batch, 'release-casebook.json')).cases[index];
  const report = 'reports/' + item.caseId + '.report.json';
  const file = join(batch, item.caseId + '.capture.json');
  const single = { ...manifest, cases: [{ ...item, report }] };
  check(manifest.sourceType === 'operator-capture', 'INVALID_SOURCE');
  if (!existsSync(join(batch, report))) return null;
  if (!existsSync(file)) save(file, single);
  const expected = hash(JSON.stringify(single) + '\n');
  const { answerJson, provenanceJson } = await adaptManifest(file);
  const provenance = JSON.parse(provenanceJson);
  check(provenance.manifestSha256 === expected, 'CAPTURE_CHANGED');
  const source = provenance.records[0];
  check(json(join(dir, item.caseId + '.readback')) === source.reportSha256, 'READBACK_CHANGED');
  if (!source.answerSha256) return null;
  const [result] = evaluate(
    { schema: 'fundlix-eval-cases@1', cases: [c] },
    JSON.parse(answerJson)
  ).results;
  check(fingerprint(dir) === frozen, 'FROZEN_INPUT_CHANGED');
  const score = {
    frozen,
    source,
    verdict: result.verdict,
    points: result.points,
    maximum: result.maximum
  };
  const path = join(dir, item.caseId + '.score.json');
  if (!existsSync(path)) save(path, score);
  check(
    JSON.stringify((await readJson(path)).doc) === JSON.stringify(score),
    'ORIGINAL_OR_SCORE_CHANGED'
  );
  return score;
}

export function counts(rows) {
  return {
    planned: 10,
    sent: rows.filter((r) => r.sent).length,
    retrieved: rows.filter((r) => r.score).length,
    passed: rows.filter((r) => r.score?.verdict === 'pass').length
  };
}

export function gateExit(summary, enabled = false) {
  return enabled &&
    (summary.planned !== 10 || summary.sent !== 10 || summary.retrieved !== 10 || summary.passed !== 10)
    ? 1
    : 0;
}

export async function main([mode, checkout, example, ...flags]) {
  check(
    ['freeze', 'first', 'next', 'all', 'status'].includes(mode) &&
      checkout &&
      example &&
      (!flags.length || (mode === 'status' && flags.length === 1 && flags[0] === '--gate')),
    'USAGE'
  );
  if (example === '--example') example = join(root, 'examples/release');
  const repo = realpathSync(checkout),
    request = resolve(example, 'request.json');
  const { candidateSha, version } = json(request);
  check(
    typeof version === 'string' &&
      /^\d+\.\d+\.\d+$/.test(version) &&
      typeof candidateSha === 'string' &&
      /^[a-f0-9]{40}$/.test(candidateSha),
    'INVALID_REQUEST'
  );
  const parent = join(homedir(), '.fundlix-eval');
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = join(realpathSync(parent), version),
    batch = join(dir, 'batch'),
    project = join(dir, 'project');
  const clean = { PATH: process.env.PATH, HOME: homedir() };
  function command(bin, args, env = clean) {
    return execFileSync(bin, args, {
      cwd: repo,
      env,
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  }
  function candidate() {
    check(
      command('git', ['rev-parse', 'HEAD']).trim() === candidateSha &&
        !command('git', ['status', '--porcelain', '--untracked-files=normal']).trim(),
      'CANDIDATE_CHANGED'
    );
  }
  const cli = (args, env) =>
    JSON.parse(command(process.execPath, ['src/research-cli.mjs', ...args], env));
  candidate();
  if (mode === 'freeze') {
    check(!existsSync(dir), 'ALREADY_RESERVED');
    const bank = json(join(root, 'examples/native/v1.4-cli-cases-v2.json'));
    bank.cases.push(...json(resolve(example, 'changes.json')));
    const book = join(dir, 'bank.json'),
      plan = join(dir, 'plan.json');
    mkdirSync(dir, { mode: 0o700 });
    try {
      save(book, bank);
      const runPlan = (action, ...tail) =>
        command(process.execPath, [
          'scripts/release-preflight-plan.mjs',
          action,
          repo,
          root,
          request,
          book,
          ...tail
        ]);
      writeFileSync(plan, runPlan('build'), { flag: 'wx', mode: 0o600 });
      runPlan('prepare-native', plan, batch, 'eval-' + randomUUID());
      const config = 'fixtures/research-cli-live-astra.json';
      const init = cli(['project', 'init', '--project', project, '--config', config]);
      check(
        init.config.gateway.model === 'gpt-6.3-astra' &&
          init.config.limits.model === 1 &&
          init.config.limits.maxRounds === 1,
        'INVALID_PROFILE'
      );
      save(join(dir, 'freeze.json'), {
        candidateSha,
        request: hash(readFileSync(request)),
        frozen: fingerprint(dir)
      });
    } catch (error) {
      // A fresh directory cannot dispatch without freeze.json. Preserve failed inputs for diagnosis.
      if (!existsSync(join(dir, 'freeze.json'))) renameSync(dir, dir + '.incomplete-' + randomUUID());
      throw error;
    }
  }
  const pin = json(join(dir, 'freeze.json'));
  const verify = () =>
    check(
      pin.candidateSha === candidateSha &&
        pin.request === hash(readFileSync(request)) &&
        fingerprint(dir) === pin.frozen,
      'FROZEN_INPUT_CHANGED'
    );
  verify();
  const { tasks } = json(join(batch, 'tasks.json'));
  check(tasks.length === 10, 'INVALID_BATCH');
  const rows = [];
  const next = tasks.findIndex((t) => !existsSync(join(dir, t.caseId + '.attempt')));
  for (const [i, t] of tasks.entries()) {
    const marker = (s) => join(dir, t.caseId + '.' + s);
    const route = ['--project', project, '--run', t.runId];
    const active =
      (mode === 'first' && i === 0) ||
      (mode === 'next' && i === next) ||
      (mode === 'all' && (i === 0 || rows.some((row) => row.score) || existsSync(marker('attempt'))));
    if (active) {
      candidate();
      verify();
      const key = process.env.ETF_OPENAI_API_KEY;
      if (!existsSync(marker('attempt'))) check(key && key.trim() === key, 'CLI_API_KEY_ENV_REQUIRED');
      if (!existsSync(marker('reserved'))) {
        save(marker('reserved'), t.runId);
        const submitted = cli([
          'run',
          'submit',
          ...route,
          '--question',
          join(batch, t.questionFile),
          '--manifest',
          'none',
          '--approve-provider',
          '--approve-data',
          '--approve-cost'
        ]);
        check(submitted.runId === t.runId, 'SUBMIT_MISMATCH');
        save(marker('submitted'), t.runId);
      }
      check(existsSync(marker('submitted')), 'SUBMISSION_UNCONFIRMED');
      if (!existsSync(marker('attempt'))) {
        candidate();
        verify();
        check(
          json(marker('submitted')) === t.runId && !existsSync(join(batch, t.reportFile)),
          'PREEXISTING_REPORT_OR_WRONG_RUN'
        );
        save(marker('attempt'), t.runId);
        // Ambiguous completion consumes the slot. Only read-only report recovery is safe.
        try {
          const work = cli(['run', 'work', ...route], { ...clean, ETF_OPENAI_API_KEY: key });
          if (work.output?.runId === t.runId && work.output.status === 'completed')
            save(marker('sent'), t.runId);
        } catch {
          console.error('WORK_UNCONFIRMED', t.caseId);
        }
      }
      if (
        existsSync(marker('attempt')) &&
        (!existsSync(marker('readback')) || !existsSync(join(batch, t.reportFile)))
      ) {
        try {
          const original = cli(['run', 'report', ...route, '--eval-batch', batch]);
          const captured = await readJson(join(batch, t.reportFile));
          check(
            original.runId === t.runId && isDeepStrictEqual(original, captured.doc),
            'READBACK_MISMATCH'
          );
          if (!existsSync(marker('readback'))) save(marker('readback'), captured.sha256);
        } catch {
          console.error('REPORT_UNAVAILABLE', t.caseId);
        }
      }
    }
    let score = null;
    if (existsSync(marker('attempt')) && existsSync(marker('readback'))) {
      try {
        score = await grade(dir, i, pin.frozen);
      } catch {
        console.error('UNSCORED', t.caseId);
      }
    }
    verify();
    rows.push({ sent: !!score || existsSync(marker('sent')), score });
    if (active && mode === 'all' && i < 9) console.log(JSON.stringify(counts(rows)));
  }
  candidate();
  verify();
  const summary = counts(rows);
  console.log(JSON.stringify(summary));
  return gateExit(summary, flags.length > 0);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    console.error(
      /^[A-Z_]+$/.test(e.message)
        ? e.message
        : e.code === 'EEXIST'
          ? 'ALREADY_RESERVED'
          : 'CANDIDATE_COMMAND_FAILED'
    );
    process.exitCode = 2;
  }
}
