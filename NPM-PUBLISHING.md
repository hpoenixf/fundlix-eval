# Publishing @fundlix/eval

Tencent Cloud can keep building, testing and verifying packages. Its optional stage-only credential stays there for manual staging. Do not copy it into GitHub. Direct publishing uses the GitHub-hosted runner and npm Trusted Publishing only.

## One-time configuration

- GitHub repository `hpoenixf/fundlix-eval`, workflow `publish.yml`, environment `npm-production`.
- In npm package settings, select GitHub Actions, enter those exact values and enable **Allow npm publish**. No dist-tag management permission is needed.
- Keep the production environment restricted to tag deployments matching `v[0-9]*.[0-9]*.[0-9]*`. The workflow separately requires canonical stable versions. Keep rulesets limiting creation of `v*.*.*` to repository administrators and preventing all updates and deletions. Do not configure a required human reviewer or a long-lived npm publish token.

## Release

Merge the real version change and tests to main first. An authorized release process pushes a new protected `vMAJOR.MINOR.PATCH` tag pointing to the reviewed commit on main. Ordinary pushes, PRs, tag edits and manual dispatch cannot start this publisher. The baseline 0.2.0 and earlier versions are excluded. An existing version is skipped. Only npm's exact version-not-found HTTP 404 qualifies for the next check. Other errors stop the run.

The unprivileged job tests the exact commit and installs the packed archive in an empty consumer. To keep the same archive and JSON receipt on Tencent Cloud or locally, set `FUNDLIX_VERIFIED_DIR` to an empty directory outside the checkout for the verification command.

```sh
npm test
out=$(mktemp -d)
FUNDLIX_VERIFIED_DIR="$out" npm run verify:package
npm_config_userconfig=/dev/null npm_config_cache="$(mktemp -d)" npm publish "$out/package.tgz" --access public --offline --dry-run --ignore-scripts
```

Only the publish job obtains OIDC permission. It rechecks the tested artifact, package identity, version and registry before publishing with provenance. The artifact contains `package.tgz` and `receipt.json` (commit, file list, SHA-256, SHA-512 integrity) for 30 days. Rerun a failed job for the same tag only after checking npm state. Never move a tag or publish a dummy version. Record the Actions URL, registry version, digest and clean consumer results with each real release.
