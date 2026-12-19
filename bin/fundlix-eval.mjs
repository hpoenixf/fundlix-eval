#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [command, ...args] = process.argv.slice(2);
const routes = new Map([
  ['demo', 'score-fundlix'], ['score', 'score-fundlix'],
  ['evaluate', 'cli'], ['batch', 'cli-batch'],
  ...['prepare', 'prepare-v2', 'prepare-frozen', 'seal'].map(name => [name, 'prepare-cli-smoke'])
]);
const usage = `fundlix-eval demo
fundlix-eval evaluate CASES.json ANSWERS.json OUTPUT_DIR
fundlix-eval score CASES.json MANIFEST.json [NEW_DIR]
fundlix-eval score --regrade V1.json V2.json MANIFEST.json NEW_DIR
fundlix-eval batch demo|score DIR
fundlix-eval batch regrade DIR [MANIFEST.json]
fundlix-eval batch freeze CASEBOOK.json STRATA.json SEED
fundlix-eval batch pair LEFT_SCORE_DIR RIGHT_SCORE_DIR
fundlix-eval prepare DIR PREFIX [EXISTING_RUN_ID]
fundlix-eval prepare-v2 DIR PREFIX
fundlix-eval prepare-frozen DIR PREFIX SELECTION.json
fundlix-eval seal DIR [manifest.NAME.json]`;

if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(usage);
} else if (!routes.has(command) || (command === 'demo' && args.length) || (command === 'score' && !args.length)) {
  console.error(usage);
  process.exitCode = 2;
} else {
  const script = routes.get(command);
  if (script === 'prepare-cli-smoke') args.unshift(command);
  const path = fileURLToPath(new URL('../src/' + script + '.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [path, ...args], { stdio: 'inherit' });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}
