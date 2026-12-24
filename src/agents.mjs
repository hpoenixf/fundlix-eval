import { createInterface } from 'node:readline/promises';
import { realpathSync, statSync } from 'node:fs';
import { isMain } from './is-main.mjs';
import { enable, installation, remove, status, version } from './agents-install.mjs';
import { planMatrix } from './comparison-matrix.mjs';
import { readJson } from './native-report-adapter.mjs';
import { compareCandidates } from '../integrations/agent-matrix.mjs';
import { credential, liveRoute, providerStatus, upstreamSender } from './agents-providers.mjs';
import { runComparison } from './agents-run.mjs';

const usage = `fundlix-eval agents enable|disable|uninstall
fundlix-eval agents doctor [--provider-env]
fundlix-eval agents check [PROVIDER]   (local fixtures, requires enabled Magpie)
fundlix-eval agents compare BOOK SELECTION MATRIX [CAPTURE...]   (offline)
fundlix-eval agents compare --live BOOK SELECTION MATRIX ADAPTERS MAX_CALLS [--provider-env]
Live runs need trusted local Node adapters, a provider key and separate confirmation.
See agents doctor for supported providers and key names. One non-streaming request per slot. The call limit is not a currency limit.`;

async function confirm(message) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try { return /^y(es)?$/i.test((await rl.question(message + ' [y/N] ')).trim()); }
  finally { rl.close(); }
}

async function read(path) { return (await readJson(path)).doc; }

export async function agents([command, ...args], ask = confirm) {
  if (!command || ['help', '--help', '-h'].includes(command)) return usage;
  if (command === 'compare' && args.length && args[0] !== '--live') {
    if (args.length < 3) throw Error('USAGE');
    const [book, selection, config, ...captures] = await Promise.all(args.map(read));
    return compareCandidates(book, selection, config, captures);
  }
  const pin = installation();
  if (command === 'check') {
    if (args.length > 1) throw Error('USAGE');
    if (!status(pin).enabled) throw Error('AGENTS_DISABLED: fundlix-eval agents enable');
    const { checkProtocols } = await import('./agents-check.mjs');
    return checkProtocols(pin, args[0]);
  }
  const standardDoctor = command === 'doctor' && args.length === 1 && args[0] === '--provider-env';
  const doctor = () => {
    const providers = providerStatus(process.env, standardDoctor);
    return { ...status(pin), platform: process.platform, arch: process.arch,
      providers, credentialPresent: providers.some(p => p.credentialPresent), model: 'specified by live matrix', upstreamVerified: false };
  };
  if (command !== 'compare') {
    if (args.length && !standardDoctor) throw Error('USAGE');
    if (command === 'enable') await enable(pin);
    else if (command === 'disable' || command === 'uninstall') remove(pin, command === 'uninstall');
    else if (command !== 'doctor') throw Error('USAGE');
    return doctor();
  }

  let live;
  if (args.length) {
    const useProviderEnv = args.length === 7 && args[6] === '--provider-env';
    if ((!useProviderEnv && args.length !== 6) || args[0] !== '--live') throw Error('USAGE');
    const [book, selection, config, adapters] = await Promise.all(args.slice(1, 5).map(read));
    const plan = planMatrix(book, selection, config);
    const model = plan.candidates[0].model;
    const route = liveRoute(plan.candidates);
    if (String(plan.plannedResultSlots) !== args[5]) throw Error('MAX_CALLS_MUST_EQUAL_' + plan.plannedResultSlots);
    const scripts = {};
    for (const { id } of plan.candidates) {
      const file = realpathSync(adapters[id]);
      if (!statSync(file).isFile() || !file.endsWith('.mjs')) throw Error('INVALID_ADAPTER');
      scripts[id] = file;
    }
    live = { book, selection, config, scripts, plan, model, route, useProviderEnv };
  }

  const state = status(pin);
  if (!state.enabled) {
    const action = state.installed ? '启用已校验的' : '下载并启用约 ' + Math.ceil(pin.size / 1e6) + ' MB 的';
    console.error('Agent 横评默认关闭。安装使用独立目录，不读取已有登录、不修改日常 Agent 配置、不调用模型。');
    if (!await ask(action + ' Magpie ' + version + '？'))
      throw Error('AGENTS_DISABLED: fundlix-eval agents enable');
    await enable(pin);
  }
  if (!live) return 'Magpie ' + version + ' 已启用。尚未调用模型。\n' + usage;
  const key = credential(live.route, live.useProviderEnv, process.env);
  const { book, selection, config, scripts, plan, model, route } = live;
  console.error('将执行本地脚本，请仅使用可信适配器。', scripts);
  if (!await ask(model + ' (' + route.protocol + ', ' + new URL(route.endpoint).host + ', ' + (live.useProviderEnv ? route.providerEnv : route.keyEnv) + ')，' + plan.caseIds.length + ' 题 × ' + plan.candidates.length +
    ' 个 Agent，最多 ' + plan.plannedResultSlots + ' 次请求，按量付费，无金额上限。确认运行？'))
    throw Error('LIVE_NOT_AUTHORIZED');
  return runComparison(pin, book, selection, config, scripts, upstreamSender(route, key));
}

export async function agentsCli(args) {
  try {
    const result = await agents(args);
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    const message = String(error?.message ?? 'AGENTS_FAILED');
    console.error(message === 'USAGE' ? usage :
      /^[A-Z_0-9]+$/.test(message) || message.startsWith('AGENTS_DISABLED:') ? message : 'AGENTS_FAILED');
    process.exitCode = 2;
  }
}

if (isMain(import.meta)) await agentsCli(process.argv.slice(2));
