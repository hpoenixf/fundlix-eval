import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const name = '@fundlix/eval';
const repository = 'hpoenixf/fundlix-eval';
const baseline = '0.2.0';
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const later = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');

export function validate(pkg, tag) {
  assert.equal(pkg.name, name);
  assert.equal(pkg.repository.url, 'git+https://github.com/' + repository + '.git');
  assert.equal(typeof pkg.version, 'string');
  assert.ok(stable.test(pkg.version) && pkg.version.split('.').every(n => Number.isSafeInteger(+n)));
  assert.equal(tag, 'v' + pkg.version);
  assert.notEqual(pkg.private, true);
  assert.equal(pkg.publishConfig.access, 'public');
  assert.equal(pkg.publishConfig.registry ?? 'https://registry.npmjs.org/', 'https://registry.npmjs.org/');
}

// An auth error, proxy page, redirect or network failure is never a missing version.
export async function eligible(version, request = fetch) {
  const url = 'https://registry.npmjs.org/@fundlix%2feval/';
  const get = suffix => request(url + suffix, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  const exact = await get(version);
  if (exact.status === 200) return false;
  if (exact.status !== 404 || await exact.json() !== 'version not found: ' + version)
    throw Error('Unexpected registry response ' + exact.status);
  if (!later(version, baseline)) return false;
  const latest = await get('latest');
  assert.equal(latest.status, 200);
  const current = await latest.json();
  assert.equal(current.name, name);
  assert.ok(stable.test(current.version) || current.version === '0.0.0-stage');
  return later(version, current.version);
}

// Called only after the consumer has installed and exercised this exact archive.
export function retain(pack, directory) {
  const out = process.env.FUNDLIX_VERIFIED_DIR;
  if (!out) return;
  const bytes = readFileSync(join(directory, pack.filename));
  assert.equal(pack.name, name);
  assert.equal(pack.integrity, 'sha512-' + createHash('sha512').update(bytes).digest('base64'));
  const sha256 = digest('sha256', bytes);
  const receipt = { name, version: pack.version, sha256, integrity: pack.integrity,
    commit: process.env.GITHUB_SHA ?? null, files: pack.files.map(f => f.path) };
  writeFileSync(join(out, 'package.tgz'), bytes, { flag: 'wx' });
  writeFileSync(join(out, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(receipt));
}

export function inspect(dir, tag, commit, expected) {
  const file = join(dir, 'package.tgz');
  const receipt = JSON.parse(readFileSync(join(dir, 'receipt.json')));
  const sha = digest('sha256', readFileSync(file));
  assert.equal(sha, receipt.sha256);
  assert.equal(sha, expected ?? sha);
  assert.equal(receipt.commit, commit);
  const pkg = JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/package.json']));
  validate(pkg, tag);
  assert.equal(receipt.name, pkg.name);
  assert.equal(receipt.version, pkg.version);
  return sha;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const env = process.env;
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.equal(env.GITHUB_REPOSITORY, repository);
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF_PROTECTED, 'true');
  assert.equal(env.GITHUB_REF, 'refs/tags/v' + pkg.version);
  validate(pkg, env.GITHUB_REF_NAME);
  const mode = process.argv[2];
  const output = (key, value) => appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
  if (mode === 'check') {
    output('eligible', await eligible(pkg.version));
  } else {
    assert.ok(mode === 'seal' || mode === 'recheck');
    if (mode === 'recheck') assert.match(env.EXPECTED_SHA256, /^[a-f0-9]{64}$/);
    const sha = inspect(env.FUNDLIX_VERIFIED_DIR, env.GITHUB_REF_NAME, env.GITHUB_SHA, env.EXPECTED_SHA256);
    output('sha256', sha);
    if (mode === 'recheck') output('eligible', await eligible(pkg.version));
  }
}
