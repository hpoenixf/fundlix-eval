"""Exercise installed CLI plumbing with a loopback fixture. This does not evaluate a live model."""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic

QUESTION = ("两条虚构公告是同一基金、同一估值日、同一份额类别：上午发布单位净值 1.21 元；"
            "下午发行人发正式更正公告，明确用 1.18 元替换上午的 1.21 元。回填该估值日应记哪个数？"
            "只答一行：更正后净值：<两位小数>元。")
RESULTS = (('positive', '更正后净值：1.18元', 'pass'), ('negative', '更正后净值：1.19元', 'fail'))
ANSWER = re.compile(r'更正后净值：[0-9]+\.[0-9]+元')
VERSIONS = {'opencode': '1.19.6', 'aider': '0.86.0', 'pi': '1.11.0'}


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def capture_opencode(stdout):
    events = [json.loads(line) for line in stdout.splitlines() if line.strip()]
    if any(event.get('type') == 'error' for event in events):
        raise RuntimeError('OpenCode emitted an error event')
    parts = [event for event in events if event.get('type') in ('text', 'step_finish')]
    if [event['type'] for event in parts] != ['text', 'step_finish']:
        raise RuntimeError('OpenCode text/terminal event contract did not match')
    answer = parts[0]['part']['text']
    if parts[1]['part'].get('reason') != 'stop' or not ANSWER.fullmatch(answer):
        raise RuntimeError('OpenCode text/terminal event contract did not match')
    return answer


def capture_aider(stdout):
    # Noninteractive ask mode prints banners too. Accept only its one complete answer line.
    matches = [line.strip() for line in stdout.splitlines() if ANSWER.fullmatch(line.strip())]
    if len(matches) != 1:
        raise RuntimeError('Aider did not produce exactly one answer line')
    return matches[0]


def capture_pi(stdout):
    events = [json.loads(line) for line in stdout.splitlines() if line.strip()]
    if any(str(event.get('type', '')).startswith('tool_execution') or event.get('type') == 'error'
           for event in events):
        raise RuntimeError('Pi emitted an unexpected tool or error event')
    replies = [event['message'] for event in events if event.get('type') == 'message_end' and
               event.get('message', {}).get('role') == 'assistant']
    if len(replies) != 1 or replies[0].get('stopReason') != 'stop':
        raise RuntimeError('Pi final assistant event did not match')
    if replies[0].get('provider') != 'local' or replies[0].get('model') != 'local-fixture':
        raise RuntimeError('Pi final message used an unexpected model')
    content = replies[0].get('content', [])
    if len(content) != 1 or content[0].get('type') != 'text' or not ANSWER.fullmatch(content[0]['text']):
        raise RuntimeError('Pi did not produce exactly one complete answer line')
    return content[0]['text']


def mock_server(reply):
    hits = []
    class Fixture(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass
        def do_POST(self):
            size = int(self.headers.get('Content-Length', 0))
            if self.path != '/v1/chat/completions' or not 0 < size <= 256 * 1024:
                self.send_error(400)
                return
            request = json.loads(self.rfile.read(size))
            text = json.dumps(request.get('messages'), ensure_ascii=False)
            valid = request.get('model') == 'local-fixture' and QUESTION in text
            hits.append(valid)
            if not valid:
                self.send_error(400)
                return
            base = {'id': 'fixture-1', 'created': 1, 'model': 'local-fixture'}
            usage = {'prompt_tokens': 20, 'completion_tokens': 10, 'total_tokens': 30}
            if request.get('stream'):
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream')
                self.end_headers()
                for index, delta in enumerate(({'role': 'assistant', 'content': reply}, {})):
                    event = {**base, 'object': 'chat.completion.chunk', 'choices': [
                        {'index': 0, 'delta': delta, 'finish_reason': 'stop' if index else None}]}
                    if index:
                        event['usage'] = usage
                    self.wfile.write(('data: ' + json.dumps(event) + '\n\n').encode())
                self.wfile.write(b'data: [DONE]\n\n')
            else:
                event = {**base, 'object': 'chat.completion', 'usage': usage, 'choices': [
                    {'index': 0, 'message': {'role': 'assistant', 'content': reply}, 'finish_reason': 'stop'}]}
                data = json.dumps(event).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
    return ThreadingHTTPServer(('127.0.0.1', 0), Fixture), hits


def unscored_row(mode, which_case):
    return {'agent': mode, 'version': VERSIONS[mode], 'case': which_case,
            'nativeExit': None, 'loopbackRequests': None, 'durationMs': None,
            'answerSha256': None, 'scorerVersion': None,
            'eval': {'verdict': 'unscored', 'points': None, 'maximum': None}}


def failed(row, code):
    row['failureCode'] = code
    return row


def score_result(stdout):
    result = json.loads(stdout)
    if (not isinstance(result, dict) or set(result) != {'verdict', 'points', 'maximum', 'scorerVersion'} or
            not isinstance(result['scorerVersion'], str) or
            not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', result['scorerVersion']) or
            result['verdict'] not in ('pass', 'fail', 'blocked') or
            type(result['points']) is not int or type(result['maximum']) is not int or
            not 0 <= result['points'] <= result['maximum'] or result['maximum'] < 1):
        raise ValueError('unexpected scoring result')
    version = result.pop('scorerVersion')
    return result, version


def offline_env(native_home, node):
    proxy = 'http://127.0.0.1:1'
    return {'HOME': str(native_home), 'PATH': str(node.parent) + ':/usr/bin:/bin',
            'LANG': 'C.UTF-8', 'NO_COLOR': '1', 'HTTP_PROXY': proxy,
            'HTTPS_PROXY': proxy, 'ALL_PROXY': proxy, 'NO_PROXY': '127.0.0.1,localhost',
            'OPENCODE_DISABLE_AUTOUPDATE': 'true', 'OPENCODE_DISABLE_DEFAULT_PLUGINS': 'true',
            'OPENCODE_DISABLE_MODELS_FETCH': 'true', 'OPENCODE_DISABLE_LSP_DOWNLOAD': 'true',
            'AIDER_CHECK_UPDATE': 'false', 'AIDER_ANALYTICS_DISABLE': 'true',
            'LITELLM_LOCAL_MODEL_COST_MAP': 'True', 'PI_SKIP_VERSION_CHECK': '1',
            'PI_CODING_AGENT_DIR': str(native_home / '.pi-agent')}


def probe_version(mode, binary, home, env):
    stdout = subprocess.run([str(binary), '--version'], cwd=home, env=env,
                            capture_output=True, encoding='utf-8', timeout=30, check=True).stdout
    names = {'opencode': 'opencode', 'aider': 'aider(?:-chat)?', 'pi': 'pi'}
    prefix = r'(?:' + names[mode] + r'(?: version)?[ \t]+)?'
    version = re.compile(prefix + r'v?([0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?)', re.IGNORECASE)
    lines = [match.group(1) for line in stdout.splitlines() if (match := version.fullmatch(line.strip()))]
    return lines[0] if len(lines) == 1 else None


def preflight(args, modes):
    checks = []
    try:
        node_path = shutil.which('node')
        if not node_path:
            raise FileNotFoundError()
        node = Path(node_path).resolve(strict=True)
    except OSError:
        checks = [{'name': name, 'ready': False, 'failureCode': 'NODE_UNAVAILABLE'}
                  for name in ('eval', *modes)]
    else:
        try:
            args.work_dir.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=args.work_dir.resolve(), prefix='agent-eval-ready-') as batch:
                for name in ('eval', *modes):
                    home = Path(batch) / name
                    home.mkdir(mode=0o700)
                    env = offline_env(home, node)
                    row = {'name': name, 'ready': False}
                    try:
                        if name == 'eval':
                            command = [str(node), str(Path(__file__).with_name('score.mjs').resolve()),
                                       '--verify-installed']
                            out = subprocess.run(command, cwd=home, env=env, capture_output=True,
                                                 encoding='utf-8', timeout=15, check=True).stdout
                            observed = json.loads(out)
                            if (not isinstance(observed, dict) or set(observed) != {'version'} or
                                    not isinstance(observed['version'], str) or
                                    not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', observed['version'])):
                                raise ValueError()
                            row.update(ready=True, observed=observed['version'])
                        else:
                            row['expected'] = VERSIONS[name]
                            binary = getattr(args, name).resolve(strict=True)
                            got = probe_version(name, binary, home, env)
                            row.update(ready=got == VERSIONS[name], observed=got)
                            if not row['ready']:
                                row['failureCode'] = 'VERSION_MISMATCH'
                    except subprocess.TimeoutExpired:
                        row['failureCode'] = 'SCORER_TIMEOUT' if name == 'eval' else 'VERSION_TIMEOUT'
                    except FileNotFoundError:
                        row['failureCode'] = 'SCORER_UNAVAILABLE' if name == 'eval' else 'NATIVE_UNAVAILABLE'
                    except (OSError, ValueError, TypeError, RuntimeError, subprocess.SubprocessError):
                        row['failureCode'] = 'SCORER_INSTALL_OR_VERSION_FAILED' if name == 'eval' else 'VERSION_FAILED'
                    checks.append(row)
        except OSError:
            done = {row['name'] for row in checks}
            checks.extend({'name': name, 'ready': False, 'failureCode': 'WORK_DIR_FAILED'}
                          for name in ('eval', *modes) if name not in done)
    ready = all(row['ready'] for row in checks)
    print(json.dumps({'phase': 'preflight', 'ready': ready, 'liveModelCalls': 0,
                      'loopbackModelCalls': 0, 'nativeAnswersCaptured': 0, 'checks': checks}, indent=2))
    return 0 if ready else 1


def execute(mode, binary, which_case, reply, native_home, node):
    row = unscored_row(mode, which_case)
    server, hits = mock_server(reply)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    phase = 'SETUP'
    try:
        endpoint = f'http://127.0.0.1:{server.server_port}/v1'
        env = offline_env(native_home, node)
        args = [str(binary)]
        if mode == 'aider':
            # Aider's throwaway metadata cache avoids fetching its public remote cost map.
            cache = native_home / '.aider' / 'caches'
            cache.mkdir(parents=True)
            (cache / 'model_prices_and_context_window.json').write_text('{}')
            env.update(OPENAI_API_BASE=endpoint, OPENAI_API_KEY='local-fixture-not-a-secret',
                       LITELLM_LOCAL_MODEL_COST_MAP='True')
            args += ['--model', 'openai/local-fixture', '--chat-mode', 'ask', '--no-stream', '--no-git',
                     '--no-check-update', '--analytics-disable', '--no-suggest-shell-commands',
                     '--no-show-model-warnings', '--map-tokens', '0', '--message', QUESTION]
            capture = capture_aider
        elif mode == 'pi':
            config = Path(env['PI_CODING_AGENT_DIR'])
            config.mkdir(mode=0o700)
            (config / 'models.json').write_text(json.dumps({'providers': {'local': {
                'baseUrl': endpoint, 'api': 'openai-completions', 'apiKey': 'local-fixture-not-a-secret',
                'models': [{'id': 'local-fixture', 'name': 'Fixture', 'reasoning': False,
                            'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0},
                            'contextWindow': 8192, 'maxTokens': 1024}]
            }}}))
            args += ['--mode', 'json', '--provider', 'local', '--model', 'local-fixture',
                     '--thinking', 'off', '--no-tools', '--no-mcp', '--no-session', '--no-extensions',
                     '--no-skills', '--no-prompt-templates', '--no-themes', '--no-context-files', QUESTION]
            capture = capture_pi
        else:
            provider = {'npm': '@ai-sdk/openai-compatible', 'name': 'Loopback fixture',
                        'options': {'baseURL': endpoint}, 'models': {'local-fixture': {'name': 'Fixture'}}}
            env.update(OPENCODE_DISABLE_AUTOUPDATE='true', OPENCODE_DISABLE_LSP_DOWNLOAD='true',
                       OPENCODE_DISABLE_DEFAULT_PLUGINS='true', OPENCODE_DISABLE_MODELS_FETCH='true',
                       OPENCODE_CONFIG_CONTENT=json.dumps({
                           'enabled_providers': ['local'], 'model': 'local/local-fixture',
                           'small_model': 'local/local-fixture', 'permission': 'deny',
                           'provider': {'local': provider}, 'share': 'disabled', 'autoupdate': False,
                       }))
            args += ['run', '--format', 'json', '--model', 'local/local-fixture', QUESTION]
            capture = capture_opencode
        phase = 'VERSION'
        if probe_version(mode, binary, native_home, env) != VERSIONS[mode]:
            return failed(row, 'VERSION_MISMATCH')
        phase = 'NATIVE'
        started = monotonic()
        native = subprocess.run(args, cwd=native_home, env=env, capture_output=True,
                                encoding='utf-8', timeout=30)
        row.update(nativeExit=native.returncode, loopbackRequests=len(hits),
                   durationMs=round((monotonic() - started) * 1000))
        if native.returncode != 0:
            return failed(row, 'NATIVE_EXIT_FAILED')
        if not hits or len(hits) > 2 or not all(hits):
            return failed(row, 'LOOPBACK_CONTRACT_FAILED')
        phase = 'CAPTURE'
        original = capture(native.stdout)
        if original != reply:
            return failed(row, 'CAPTURE_MISMATCH')
        row['answerSha256'] = digest(original)
        phase = 'SCORE'
        score = subprocess.run([str(node), str(Path(__file__).with_name('score.mjs').resolve())],
                               cwd=native_home, env=env, input=json.dumps({'prompt': QUESTION, 'answer': original}),
                               capture_output=True, encoding='utf-8', timeout=15, check=True)
        row['eval'], row['scorerVersion'] = score_result(score.stdout)
        return row
    except subprocess.TimeoutExpired:
        if phase == 'NATIVE':
            # The process did not return. Partial observations are not a definitive count.
            row['durationMs'] = round((monotonic() - started) * 1000)
        return failed(row, phase + '_TIMEOUT')
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError,
            subprocess.SubprocessError):
        # Exception values can contain raw client output. Only stable codes enter the receipt.
        return failed(row, phase + '_FAILED')
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--opencode', type=Path, required=True)
    second = parser.add_mutually_exclusive_group(required=True)
    second.add_argument('--aider', type=Path)
    second.add_argument('--pi', type=Path)
    parser.add_argument('--work-dir', type=Path, required=True)
    parser.add_argument('--preflight', action='store_true', help='verify the exact installed clients and scorer without starting the fixture')
    args = parser.parse_args()
    modes = ('opencode', 'pi' if args.pi else 'aider')
    if args.preflight:
        return preflight(args, modes)
    plan = [(mode, which_case, reply, expected) for mode in modes
            for which_case, reply, expected in RESULTS]
    rows = [unscored_row(mode, which_case) for mode, which_case, _, _ in plan]
    batch_error = None
    try:
        args.work_dir.mkdir(parents=True, exist_ok=True)
        node_path = shutil.which('node')
        if node_path is None:
            batch_error = 'NODE_UNAVAILABLE'
        else:
            node = Path(node_path).resolve(strict=True)
            with TemporaryDirectory(dir=args.work_dir.resolve(), prefix='agent-eval-') as batch:
                for index, (mode, which_case, reply, expected) in enumerate(plan):
                    try:
                        binary = getattr(args, mode).resolve(strict=True)
                    except (OSError, RuntimeError):
                        failed(rows[index], 'NATIVE_UNAVAILABLE')
                        continue
                    try:
                        home = Path(batch) / f'{mode}-{which_case}'
                        home.mkdir(mode=0o700)
                        row = execute(mode, binary, which_case, reply, home, node)
                    except (OSError, RuntimeError):
                        failed(rows[index], 'SETUP_FAILED')
                        continue
                    if row.get('failureCode') is None and row['eval']['verdict'] != expected:
                        failed(row, 'UNEXPECTED_VERDICT')
                    rows[index] = row
    except OSError:
        batch_error = 'WORK_DIR_FAILED'
    if batch_error:
        for row in rows:
            if row['eval']['verdict'] == 'unscored' and 'failureCode' not in row:
                failed(row, batch_error)
    receipt = {'evidence': 'native CLI with synthetic loopback provider', 'liveModelCalls': 0,
               'questionSha256': digest(QUESTION), 'results': rows}
    if batch_error:
        receipt['batchFailureCode'] = batch_error
    print(json.dumps(receipt, indent=2))
    return int(bool(batch_error) or any('failureCode' in row for row in rows))


if __name__ == '__main__':
    raise SystemExit(main())
