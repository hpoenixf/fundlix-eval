import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

test('a Windows checkout keeps the exact bytes of fixtures, sources and documents', () => {
  const repo = mkdtempSync(join(tmpdir(), 'fundlix-line-endings-'));
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=true', ...args], { cwd: repo, stdio: 'pipe' });
  try {
    const sources = ['examples/cases.json', 'index.mjs', 'README.md'].map(path => new URL('../' + path, import.meta.url));
    copyFileSync(new URL('../.gitattributes', import.meta.url), join(repo, '.gitattributes'));
    git('init', '-q');
    for (const source of sources) {
      const file = basename(source.pathname);
      copyFileSync(source, join(repo, file));
      git('add', '.gitattributes', file);
      rmSync(join(repo, file));
      git('checkout-index', file);
      assert.ok(readFileSync(join(repo, file)).equals(readFileSync(source)), file);
    }
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
