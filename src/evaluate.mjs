const idPattern = /^[a-z][a-z0-9-]{0,63}$/;
const versionPattern = /^[1-9][0-9]*$/;
const require = (condition, message) => {
  if (!condition) throw new TypeError(message);
};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function shape(value, keys, label) {
  require(object(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)), `${label}: expected ${keys.join(', ')}`);
}
function string(value, label, max = 1000) {
  require(typeof value === 'string' && value.trim().length > 0 && value.length <= max,
    `${label}: expected a nonempty string (max ${max})`);
  // JSON can encode lone UTF-16 surrogates even in a valid UTF-8 file. Such
  // values have no exact UTF-8 representation: Node would hash them like U+FFFD.
  require(value.isWellFormed(), `${label}: expected well-formed Unicode text`);
}
function identifier(value, label) {
  require(typeof value === 'string' && idPattern.test(value), `${label}: invalid identifier`);
}
function version(value, label) {
  require(typeof value === 'string' && versionPattern.test(value), `${label}: expected a positive integer string`);
}
function unique(items, label) {
  require(new Set(items).size === items.length, `${label}: duplicate identifier`);
}
function list(value, label, min = 0) {
  require(Array.isArray(value) && value.length >= min && value.length <= 200,
    `${label}: expected ${min}–200 entries`);
}
export const singleLineMode = 'single-line';
export const terminalZhPeriodMode = 'single-line-optional-terminal-zh-period';
const physicalLineBreak = /[\r\n\v\f\u0085\u2028\u2029]/u;
const normalize = value => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

function candidateLines(answer, mode) {
  if (mode === undefined) return new Set(answer.split(/\r\n?|\n/u).map(normalize));
  const text = answer.trim();
  if (physicalLineBreak.test(text)) return new Set();
  const lines = new Set([normalize(text)]);
  if (mode === terminalZhPeriodMode && text.endsWith('。') && !text.endsWith('。。')) lines.add(normalize(text.slice(0, -1)));
  return lines;
}

function casebook(document) {
  shape(document, ['schema', 'cases'], 'casebook');
  require(document.schema === 'fundlix-eval-cases@1', 'unsupported casebook schema');
  list(document.cases, 'cases', 1);
  for (const c of document.cases) {
    shape(c, ['id', 'version', 'prompt', 'rubric'], 'case');
    identifier(c.id, 'case ID');
    version(c.version, c.id);
    string(c.prompt, c.id, 20_000);
    const r = c.rubric;
    const hasMode = object(r) && Object.hasOwn(r, 'lineMatch');
    const hasReview = object(r) && Object.hasOwn(r, 'review');
    shape(r, ['version', 'passPoints', 'criteria', 'redLines', ...(hasMode ? ['lineMatch'] : []), ...(hasReview ? ['review'] : [])], `${c.id} rubric`);
    version(r.version, `${c.id} rubric version`);
    require(!hasMode || (r.version !== '1' && [singleLineMode, terminalZhPeriodMode].includes(r.lineMatch)), `${c.id}: unsupported rubric matching mode`);
    if (hasReview) {
      shape(r.review, ['mode','criterion'], `${c.id} review`);
      require(['offline','llm','both'].includes(r.review.mode), `${c.id}: invalid review mode`);
      string(r.review.criterion, 'semantic criterion', 4000);
    }
    // An explicitly LLM-only case can omit artificial deterministic points.
    // It still runs the same deterministic red-line checks.
    list(r.criteria, `${c.id} criteria`, r.review?.mode === 'llm' ? 0 : 1);
    list(r.redLines, `${c.id} red lines`);
    for (const criterion of r.criteria) {
      shape(criterion, ['id', 'label', 'points', 'acceptedLines'], 'criterion');
      identifier(criterion.id, 'criterion ID');
      string(criterion.label, 'criterion label');
      require(Number.isInteger(criterion.points) && criterion.points >= 1 && criterion.points <= 100,
        `${criterion.id}: points must be an integer from 1 to 100`);
      list(criterion.acceptedLines, `${criterion.id} accepted lines`, 1);
      for (const line of criterion.acceptedLines) {
        string(line, 'accepted line');
        require(!/[\r\n]/u.test(line), 'accepted lines must each be a single line');
        require(!hasMode || !physicalLineBreak.test(line), 'accepted lines must each be a single physical line');
        require(r.lineMatch !== terminalZhPeriodMode || !line.trim().endsWith('。'),
          'terminal-period rubrics require a single bare reference line');
      }
      unique(criterion.acceptedLines.map(normalize), `${criterion.id} accepted lines`);
    }
    for (const line of r.redLines) {
      shape(line, ['id', 'label', 'forbiddenPhrase'], 'red line');
      identifier(line.id, 'red-line ID');
      string(line.label, 'red-line label');
      string(line.forbiddenPhrase, 'forbidden phrase');
    }
    unique([...r.criteria, ...r.redLines].map(item => item.id), `${c.id} rubric`);
    require(Number.isInteger(r.passPoints) && r.passPoints >= (r.review?.mode==='llm' && !r.criteria.length ? 0 : 1) &&
      r.passPoints <= r.criteria.reduce((n, item) => n + item.points, 0), `${c.id}: invalid pass threshold`);
  }
  unique(document.cases.map(c => c.id), 'cases');
  return new Map(document.cases.map(c => [c.id, c]));
}

function responses(document, cases) {
  shape(document, ['schema', 'answers'], 'answer set');
  require(document.schema === 'fundlix-eval-answers@1', 'unsupported answer schema');
  list(document.answers, 'answers');
  const rows = new Map();
  for (const a of document.answers) {
    require(object(a) && ['completed', 'failed', 'pending'].includes(a.status), 'invalid answer status');
    const keys = ['caseId', 'caseVersion', 'rubricVersion', 'status'];
    shape(a, [...keys, ...(a.status === 'completed' ? ['answer'] : a.status === 'failed' ? ['reason'] : [])], 'answer');
    identifier(a.caseId, 'answer case ID');
    const c = cases.get(a.caseId);
    require(c && a.caseVersion === c.version && a.rubricVersion === c.rubric.version,
      `${a.caseId}: unknown case or version mismatch`);
    require(!rows.has(a.caseId), `${a.caseId}: duplicate answer`);
    if (a.status === 'completed') string(a.answer, `${a.caseId} answer`, 50_000);
    if (a.status === 'failed') string(a.reason, `${a.caseId} failure reason`);
    rows.set(a.caseId, a);
  }
  return rows;
}

export function questions(casesDocument) {
  return [...casebook(casesDocument).values()].map(({ id, version, rubric, prompt }) =>
    ({ caseId: id, caseVersion: version, rubricVersion: rubric.version, prompt }));
}

export async function runEvaluation(casesDocument, answer) {
  if (typeof answer !== 'function') throw new TypeError('expected an answer callback');
  // Validate the entire snapshot before invoking any potentially billable callback.
  const book = structuredClone(casesDocument);
  const answers = { schema: 'fundlix-eval-answers@1', answers: [] };
  for (const question of questions(book)) {
    const { caseId, caseVersion, rubricVersion } = question;
    const binding = { caseId, caseVersion, rubricVersion };
    let text;
    try {
      text = await answer(question);
    } catch {
      // Provider errors can contain credentials. Never copy them into reports.
      answers.answers.push({ ...binding, status: 'failed', reason: 'Answer callback failed' });
      continue;
    }
    // A broken adapter should stop the run before dispatching more questions.
    string(text, caseId + ' answer', 50_000);
    answers.answers.push({ ...binding, status: 'completed', answer: text });
  }
  return { answers, report: evaluate(book, answers) };
}

export function evaluate(casesDocument, answersDocument) {
  const cases = casebook(casesDocument);
  const answers = responses(answersDocument, cases);
  const results = [...cases.values()].map(c => {
    const a = answers.get(c.id);
    const status = a?.status ?? 'missing';
    const answered = status === 'completed';
    const maximum = c.rubric.criteria.reduce((n, item) => n + item.points, 0);
    const text = answered ? normalize(a.answer) : '';
    const lines = answered ? candidateLines(a.answer, c.rubric.lineMatch) : new Set();
    const criteria = c.rubric.criteria.map(({id, label, points, acceptedLines}) => {
      const evidence = answered ? acceptedLines.find(line => lines.has(normalize(line))) : undefined;
      return { id, label, status: !answered ? 'unassessed' : evidence === undefined ? 'not-met' : 'met',
        points: !answered ? null : evidence === undefined ? 0 : points, maximum: points,
        matchedLine: evidence ?? null };
    });
    const redLines = c.rubric.redLines.map(({id, label, forbiddenPhrase}) => {
      const hit = answered && text.includes(normalize(forbiddenPhrase));
      return { id, label, status: !answered ? 'unassessed' : hit ? 'triggered' : 'clear',
        matchedPhrase: hit ? forbiddenPhrase : null };
    });
    const points = answered && criteria.length ? criteria.reduce((n, item) => n + item.points, 0) : null;
    const verdict = !answered ? 'unscored' : redLines.some(item => item.status === 'triggered')
      ? 'blocked' : points===null ? 'unscored' : points >= c.rubric.passPoints ? 'pass' : 'fail';
    return { caseId: c.id, caseVersion: c.version, rubricVersion: c.rubric.version, status, verdict,
      points, maximum, passPoints: c.rubric.passPoints, criteria, redLines,
      executionFailure: a?.status === 'failed' ? a.reason : null,
      ...(maximum===0&&c.rubric.review?.mode==='llm'?{reviewMode:'llm'}:{}) };
  });
  const summary = Object.fromEntries(['pass', 'fail', 'blocked', 'unscored'].map(verdict =>
    [verdict, results.filter(row => row.verdict === verdict).length]));
  return { schema: 'fundlix-eval-result@1', summary: { total: results.length, ...summary }, results };
}

// Independent signals describe differences among already observed judgments.
// They are not a final adjudication, a new review requirement, or proof that
// the original answer, deterministic rule, or semantic Judge was incorrect.
function reviewSignals(ruleVerdict,initial,review){
  const adverse=value=>value==='contradicted'||value==='unsupported';
  const signals=[];
  for(const [phase,verdict] of [['initial',initial],['failureReview',review]]){
    if(ruleVerdict==='pass'&&adverse(verdict))signals.push({code:'RULE_PASS_SEMANTIC_ADVERSE',phase});
    if(ruleVerdict==='fail'&&verdict==='supported')signals.push({code:'RULE_FAIL_SEMANTIC_SUPPORTED',phase});
    if(ruleVerdict==='blocked'&&verdict==='supported')signals.push({code:'VETO_SEMANTIC_SUPPORTED',phase});
  }
  if((initial==='supported'&&adverse(review))||(adverse(initial)&&review==='supported'))
    signals.push({code:'SEMANTIC_DIRECTION_DISAGREEMENT',phase:'both'});
  else if(adverse(initial)&&adverse(review)&&initial!==review)
    signals.push({code:'SEMANTIC_ADVERSE_BASIS_DIFFERS',phase:'both'});
  return signals;
}

// Portable projection used by both CLI and browser. No model, network, budget
// changes or final score override. The caller must independently verify any
// observed model verdict before passing it here (the private Judge host does).
export function reviewRequirements(casesDocument,report,observed={}){
  const cases=casebook(casesDocument);
  require(report?.schema==='fundlix-eval-result@1'&&Array.isArray(report.results)&&report.results.length===cases.size,'review result scope');
  const seen=new Set();
  const judgment=value=>['supported','contradicted','unsupported','indeterminate'].includes(value)?value:null;
  const rows=report.results.map(row=>{
    const c=cases.get(row.caseId);
    require(c&&c.version===row.caseVersion&&c.rubric.version===row.rubricVersion&&!seen.has(c.id),'review result binding');
    seen.add(c.id);
    require(['completed','failed','pending','missing'].includes(row.status)&&
      ['pass','fail','blocked','unscored'].includes(row.verdict)&&
      (row.status==='completed'||row.verdict==='unscored'),'review execution binding');
    const mode=c.rubric.review?.mode??'offline',hasOriginal=row.status==='completed';
    const initialRequired=hasOriginal&&mode!=='offline',value=Object.hasOwn(observed,c.id)&&object(observed[c.id])?observed[c.id]:{};
    const initial=initialRequired?judgment(value.initial):null;
    const failureReasons=hasOriginal?[...new Set([
      ...(row.verdict==='blocked'?['RULE_RED_LINE']:[]),
      ...(mode!=='llm'&&row.verdict==='fail'?['OFFLINE_FAILED']:[]),
      ...(initial==='contradicted'?['LLM_CONTRADICTED']:initial==='unsupported'?['LLM_UNSUPPORTED']:[]),
      ...(Array.isArray(value.priorFailureReasons)?value.priorFailureReasons.filter(x=>['RULE_RED_LINE','OFFLINE_FAILED','LLM_CONTRADICTED','LLM_UNSUPPORTED'].includes(x)):[])
    ])]:[];
    const failureReviewRequired=failureReasons.length>0,review=failureReviewRequired?judgment(value.failureReview):null;
    const phase=(required,verdict)=>!hasOriginal?'no-original':!required?'not-required':verdict===null?'pending':verdict==='indeterminate'?'indeterminate':'judged';
    return {caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,mode,
      originalAvailable:hasOriginal,originalExecution:row.status,ruleVerdict:row.verdict,
      reviewSignals:hasOriginal?reviewSignals(row.verdict,initial,review):[],
      initial:{required:initialRequired,verdict:initial,state:phase(initialRequired,initial)},
      failureReview:{required:failureReviewRequired,verdict:review,state:phase(failureReviewRequired,review),reasons:failureReasons},
      pending:!hasOriginal||(initialRequired&&(initial===null||initial==='indeterminate'))||
         (failureReviewRequired&&(review===null||review==='indeterminate'))};
  });
  return {schema:'fundlix-eval-review-requirements@1',advisoryOnly:true,rows,
    summary:{planned:rows.length,initialRequired:rows.filter(r=>r.initial.required).length,
      failureReviewRequired:rows.filter(r=>r.failureReview.required).length,pending:rows.filter(r=>r.pending).length}};
}

const safeCell = value => String(value).replace(/&/gu, '&amp;').replace(/</gu, '&lt;')
  .replace(/>/gu, '&gt;').replace(/[\r\n]+/gu, ' ').replace(/[|\\`*_\[\]~]/gu, '\\$&');

export function toMarkdown(report) {
  const { summary, results } = report;
  const lines = ['# Fundlix Eval result', '',
    `Cases: ${summary.total} · Pass: ${summary.pass} · Fail: ${summary.fail} · Blocked: ${summary.blocked} · Unscored: ${summary.unscored}`, ''];
  for (const row of results) {
    lines.push(`## ${row.caseId} (case v${row.caseVersion}, rubric v${row.rubricVersion})`, '',
      `Execution: **${row.status}** · Verdict: **${row.verdict}** · Points: ${row.points ?? '—'}/${row.maximum} · Threshold: ${row.passPoints}`, '');
    if (row.executionFailure !== null) lines.push(`Execution failure: ${safeCell(row.executionFailure)}`, '');
    lines.push('| Criterion | Status | Points | Matched rubric line |', '| --- | --- | --- | --- |',
      ...row.criteria.map(c => `| ${safeCell(c.label)} | ${c.status} | ${c.points ?? '—'}/${c.maximum} | ${safeCell(c.matchedLine ?? '—')} |`), '');
    if (row.redLines.length) lines.push('Red lines:', '', ...row.redLines.map(r =>
      `- ${safeCell(r.label)}: **${r.status}**${r.matchedPhrase ? ` (${safeCell(r.matchedPhrase)})` : ''}`), '');
  }
  return lines.join('\n');
}
