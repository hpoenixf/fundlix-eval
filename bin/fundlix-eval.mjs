#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [command = 'offline', ...args] = process.argv.slice(2);
const routes = new Map([
  ['offline', 'cli'], ['--example', 'cli'], ['questions', 'cli'],
  ['judge', 'judge'], ['receipt','receipt'], ['agents', 'agents'], ['candidate', 'candidate'], ['observe', 'observe'], ['pilot', 'pilot'], ['memory', 'memory'],
  ['demo', 'score-fundlix'], ['score', 'score-fundlix'],
  ['evaluate', 'cli'], ['batch', 'cli-batch'], ['report-ci', 'report-ci'],
  ['native-data', 'native-data'], ['native-data-temporal', 'native-data-temporal'],
  ...['prepare', 'prepare-v2', 'prepare-frozen', 'seal'].map(name => [name, 'prepare-cli-smoke'])
]);
const usage = `Standalone (offline):
fundlix-eval                         Run the six-case example
fundlix-eval --example cases|answers
fundlix-eval questions CASES.json [FROZEN_SELECTION.json]
fundlix-eval evaluate CASES.json ANSWERS.json NEW_DIR [FROZEN_SELECTION.json]   (must not already exist)
fundlix-eval report-ci RESULT.json junit|summary

Offline native Data evidence (no model or network):
fundlix-eval native-data --empty|--fixture
fundlix-eval native-data FILE.json [CAPTURE_SHA256]
fundlix-eval native-data --diagnose FILE.json [CAPTURE_SHA256]
fundlix-eval native-data --compare-source lookup|missing FILE.json SOURCE_VIEW.json [CAPTURE_SHA256]
fundlix-eval native-data-temporal FILE.json [CAPTURE_SHA256]

Offline memory evaluation (fictional profiles, no model calls):
fundlix-eval memory demo                  Compare recall and correct use in ten scripted cases
fundlix-eval memory example               Export the synthetic pair for offline re-scoring
fundlix-eval memory compare PAIR.json
fundlix-eval memory retrieval RUNTIME.json
fundlix-eval memory freeze CONFIG.json
fundlix-eval memory grade PLAN.json CAPTURE.json

Finance pilot:
fundlix-eval pilot demo|freeze
fundlix-eval pilot fixture single|multi plan|evidence  (synthetic, no model)
fundlix-eval pilot readback export PLAN.json EVIDENCE.json
fundlix-eval pilot readback verify PLAN.json EVIDENCE.json READBACK.json
fundlix-eval pilot history luna [SNAPSHOT.json]
fundlix-eval pilot plan CANDIDATE.json
fundlix-eval pilot questions PLAN.json
fundlix-eval pilot report PLAN.json EVIDENCE.json
fundlix-eval pilot pair LEFT_PLAN.json LEFT_EVIDENCE.json RIGHT_PLAN.json RIGHT_EVIDENCE.json

Synthetic signed release evidence (offline only; never release-eligible):
fundlix-eval receipt fixture
fundlix-eval receipt canonicalize STATEMENT.json
fundlix-eval receipt native-bindings NATIVE_DIR INDEPENDENT_CONTEXT.json
fundlix-eval receipt reconcile-usage PACKET.json INDEPENDENT_TRUST.json
fundlix-eval receipt verify ENVELOPE.json TRUST.json

Optional semantic Judge (advisory only; explicit live admission):
fundlix-eval judge prompt|preview|inspect|run-one|workflow|prepare-reviews|run-review
fundlix-eval judge --help

Optional Agent comparison (disabled by default):
fundlix-eval agents enable|doctor|check|compare|disable|uninstall
fundlix-eval agents --help

Optional Fundlix integration:
fundlix-eval demo
fundlix-eval score CASES.json MANIFEST.json [NEW_DIR]
fundlix-eval score --regrade V1.json V2.json MANIFEST.json NEW_DIR
fundlix-eval batch demo|score DIR
fundlix-eval batch regrade DIR [MANIFEST.json]
fundlix-eval batch freeze CASEBOOK.json STRATA.json SEED
fundlix-eval batch matrix CASEBOOK.json SELECTION.json MATRIX.json [--markdown]
fundlix-eval batch pair LEFT_SCORE_DIR RIGHT_SCORE_DIR
fundlix-eval batch environment --example|--example-packet|PACKET.json   (offline)
fundlix-eval prepare DIR PREFIX [EXISTING_RUN_ID]
fundlix-eval prepare-v2 DIR PREFIX
fundlix-eval prepare-frozen DIR PREFIX SELECTION.json
fundlix-eval seal DIR [manifest.NAME.json]
fundlix-eval observe once|watch DIR [--casebook BASENAME.json]
fundlix-eval candidate freeze|status CHECKOUT PLAN_DIR [--gate (status only)]
fundlix-eval candidate inspect CHECKOUT PLAN_DIR (read-only original Run IDs and progress)
fundlix-eval candidate evidence CHECKOUT PLAN_DIR CASE_ID (read-only, private verified original text)
fundlix-eval candidate archive-inspect ARCHIVE_DIR REQUEST.json CANDIDATE_SHA REQUEST_SHA256 FROZEN_SHA256
fundlix-eval candidate archive-evidence ARCHIVE_DIR REQUEST.json CANDIDATE_SHA REQUEST_SHA256 FROZEN_SHA256 CASE_ID
  (offline historical read only; requires independently registered digests, no gate)
fundlix-eval candidate first|next|all CHECKOUT PLAN_DIR (live, may incur charges)
Use --example instead of PLAN_DIR for the bundled b79f836 plan.`;

if (['help', '-h', '--help'].includes(command)) {
  console.log(usage);
} else if ((command === 'evaluate' && ![3, 4].includes(args.length)) ||
  (command === 'offline' && args.length !== 0) ||
  (command === '--example' && args.length !== 1) ||
  (command === 'questions' && ![1, 2].includes(args.length)) ||
  !routes.has(command) || (command === 'demo' && args.length) || (command === 'score' && !args.length)) {
  console.error(usage);
  process.exitCode = 2;
} else if (command === 'receipt') {
  const {releaseReceiptCli}=await import('../custody/release-receipt.mjs');
  await releaseReceiptCli(args);
} else if (command === 'judge') {
  const { judgeCli } = await import('../advisory/judge-execute.mjs');
  await judgeCli(args);
} else if (command === 'agents') {
  // A live comparison already owns shutdown/abort handling. Run in-process
  // so a stop signal reaches it instead of abandoning the gateway owner.
  const { agentsCli } = await import('../src/agents.mjs');
  await agentsCli(args);
} else if (command === 'candidate' && ['archive-inspect','archive-evidence'].includes(args[0])) {
  const { archiveCli } = await import('../integrations/candidate-archive.mjs');
  await archiveCli(args);
} else if (command === 'candidate') {
  const { candidateCli } = await import('../integrations/candidate.mjs');
  await candidateCli(args);
} else if (command === 'observe') {
  // The long-running observer must receive supervisor signals in this process.
  const { observeCli } = await import('../integrations/observe.mjs');
  await observeCli(args);
} else {
  const script = routes.get(command);
  if (script === 'prepare-cli-smoke' || script === 'cli') args.unshift(command);
  const entry = script === 'pilot' ? '../pilot/cli.mjs'
    : script === 'memory' ? '../memory/compare.mjs'
    : ['native-data', 'native-data-temporal'].includes(script) ? '../rules/' + script + '.mjs'
    : '../src/' + script + '.mjs';
  const path = fileURLToPath(new URL(entry, import.meta.url));
  const child = spawnSync(process.execPath, [path, ...args], { stdio: 'inherit' });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}
