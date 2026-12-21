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
VERSIONS = {'opencode': '1.19.6', 'aider': '0.86.0'}


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def capture_opencode(stdout):
    events = [json.loads(line) for line in stdout.splitlines() if line.strip()]
    if any(event.get('type') == 'error' for event in events):
        raise RuntimeError('OpenCode emitted an error event')
    text = [event['part']['text'] for event in events if event.get('type') == 'text']
    finishes = [event['part'].get('reason') for event in events if event.get('type') == 'step_finish']
    if len(text) != 1 or finishes != ['stop'] or not ANSWER.fullmatch(text[0]):
        raise RuntimeError('OpenCode text/terminal event contract did not match')
    return text[0]


def capture_aider(stdout):
    # Noninteractive ask mode prints banners too. Accept only its one complete answer line.
    matches = [line.strip() for line in stdout.splitlines() if ANSWER.fullmatch(line.strip())]
    if len(matches) != 1:
        raise RuntimeError('Aider did not produce exactly one answer line')
    return matches[0]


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
            'answerSha256': None, 'eval': {'verdict': 'unscored', 'points': None, 'maximum': None}}


def failed(row, code):
    row['failureCode'] = code
    return row


def score_result(stdout):
    result = json.loads(stdout)
    if (not isinstance(result, dict) or set(result) != {'verdict', 'points', 'maximum'} or
            result['verdict'] not in ('pass', 'fail', 'blocked') or
            type(result['points']) is not int or type(result['maximum']) is not int or
            not 0 <= result['points'] <= result['maximum'] or result['maximum'] < 1):
        raise ValueError('unexpected scoring result')
    return result


def execute(mode, binary, which_case, reply, native_home, node):
    row = unscored_row(mode, which_case)
    server, hits = mock_server(reply)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    phase = 'SETUP'
    try:
        endpoint = f'http://127.0.0.1:{server.server_port}/v1'
        blocked_proxy = 'http://127.0.0.1:1'
        env = {
            'HOME': str(native_home), 'PATH': str(node.parent) + ':/usr/bin:/bin',
            'LANG': 'C.UTF-8', 'NO_COLOR': '1',
            'HTTP_PROXY': blocked_proxy, 'HTTPS_PROXY': blocked_proxy, 'ALL_PROXY': blocked_proxy,
            'NO_PROXY': '127.0.0.1,localhost',
        }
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
        version = subprocess.run([str(binary), '--version'], cwd=native_home, env=env,
                                 capture_output=True, encoding='utf-8', timeout=30, check=True).stdout
        expected = VERSIONS[mode]
        if not re.search(r'(?<!\d)' + re.escape(expected) + r'(?![\d.])', version):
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
        row['eval'] = score_result(score.stdout)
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
    parser.add_argument('--aider', type=Path, required=True)
    parser.add_argument('--work-dir', type=Path, required=True)
    args = parser.parse_args()
    plan = [(mode, which_case, reply, expected) for mode in VERSIONS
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
