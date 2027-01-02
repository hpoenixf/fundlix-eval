// A value that appears in both stages is observable. Its causal source is not.
import { isMain } from '../src/is-main.mjs';
import { answerRevision, compare, gradeCapture } from './compare.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

function summarize(mode, scored, observations) {
  const rows = scored.rows.map(r => {
    const obs = observations.get(r.id);
    const revision = answerRevision(obs?.answer);
    return {
      id: r.id, needsMemory: r.needsMemory, hit: r.hit,
      correct: r.answered ? r.correct : null,
      answerInRetrieval: revision && r.knownRetrieval ? obs.retrieved.includes(revision) : null,
      inappropriateRetrieval: r.inappropriateRetrieval, foreignRetrieval: r.foreignRetrieval,
      staleAnswer: r.staleAnswer, futureAnswer: r.futureAnswer, foreignAnswer: r.foreignAnswer
    };
  });
  function errors(key) {
    const subset = rows.filter(r => r[key]);
    return {
      observed: subset.length,
      retrieved: subset.filter(r => r.answerInRetrieval === true).length,
      absent: subset.filter(r => r.answerInRetrieval === false).length,
      unknown: subset.filter(r => r.answerInRetrieval === null).length
    };
  }
  const need = rows.filter(r => r.needsMemory);
  const both = need.filter(r => r.hit && r.correct);
  return {
    planned: rows.length,
    answered: scored.summary.answered,
    unclassified: rows.filter(r => r.correct !== null && r.foreignAnswer === null).length,
    hitAndCorrect: {
      planned: need.length,
      onlyExpected: both.filter(r => !r.inappropriateRetrieval).length,
      withOtherRecords: mode === 'on' ? both.filter(r => r.inappropriateRetrieval).length : 0,
      whileOff: mode === 'off' ? both.length : 0,
      notBoth: need.filter(r => r.hit !== null && r.correct !== null && !(r.hit && r.correct)).length,
      unknown: need.filter(r => r.hit === null || r.correct === null).length
    },
    correctWithInappropriateRetrieval: rows.filter(r => r.correct && r.inappropriateRetrieval).length,
    correctWithUnknownRetrieval: rows.filter(r => r.correct && r.inappropriateRetrieval === null).length,
    staleAnswer: errors('staleAnswer'),
    futureAnswer: errors('futureAnswer'),
    foreignAnswer: errors('foreignAnswer'),
    rows
  };
}

export function overlap(input, capture) {
  const scripted = capture === undefined;
  const report = scripted ? compare(input) : gradeCapture(input, capture);
  const observations = { off: new Map(), on: new Map() };
  if (scripted) {
    for (const mode of ['off', 'on'])
      for (const row of input[mode].observations) observations[mode].set(row.id, row);
  } else {
    const tickets = new Map(input.tickets.map(t => [t.runId, t]));
    for (const attempt of capture.attempts) {
      const { mode, id } = tickets.get(attempt.runId);
      observations[mode].set(id, attempt);
    }
  }
  return {
    schema: 'fundlix-memory-overlap@1', population: report.population,
    suiteSha256: report.suiteSha256, sourceReportSha256: digest(report),
    off: summarize('off', report.off, observations.off),
    on: summarize('on', report.on, observations.on)
  };
}

if (isMain(import.meta)) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length === 1 || paths.length === 2, 'USAGE');
    const docs = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(overlap(...docs)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_OVERLAP_INPUT');
    process.exitCode = 2;
  }
}
