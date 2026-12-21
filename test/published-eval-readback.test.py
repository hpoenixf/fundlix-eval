"""Synthetic public responses; the real npm package is exercised only from an offline local tarball."""

import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CHECKER = runpy.run_path(str(ROOT / "scripts" / "verify-published-eval.py"))
verify_release = CHECKER["verify_release"]
NotVerified = CHECKER["NotVerified"]
VERSION = "3.7.15"
COMMIT = "560bf21a1a3b86a564fe709f892ee9f22e2b5287"
RUN_ID = "18"
TAG_A, TAG_B = "a" * 40, "b" * 40
PUBLISH_STEP = 'Run npm publish "$RUNNER_TEMP/verified/package.tgz"'


def archive_of(receipt, package):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as zip_result:
        zip_result.writestr("receipt.json", json.dumps(receipt))
        zip_result.writestr("package.tgz", package)
    return data.getvalue()


class Fixture:
    def __init__(self, version=VERSION, package=b"synthetic tarball bytes"):
        self.version = version
        repo = "https://api.github.com/repos/hpoenixf/fundlix-eval"
        self.tag_url = f"{repo}/git/ref/tags/v{version}"
        self.tag_objects_url = repo + "/git/tags/"
        self.tag = {"ref": f"refs/tags/v{version}", "object": {"type": "commit", "sha": COMMIT}}
        self.annotations = {}
        self.run_url = repo + "/actions/runs/" + RUN_ID
        self.jobs_url = self.run_url + "/jobs"
        self.artifacts_url = self.run_url + "/artifacts?name=verified-" + COMMIT
        self.exact_url = f"https://registry.npmjs.org/@fundlix%2feval/{version}"
        self.tar_url = f"https://registry.npmjs.org/@fundlix/eval/-/eval-{version}.tgz"
        self.package = package
        self.receipt = {"name": "@fundlix/eval", "version": version, "commit": COMMIT,
                        "sha256": CHECKER["sha256"](package), "integrity": CHECKER["integrity"](package),
                        "files": ["package.json", CHECKER["EXAMPLE"]]}
        self.artifact = archive_of(self.receipt, package)
        self.artifact_info = {"id": 41, "name": "verified-" + COMMIT, "expired": False,
                              "workflow_run": {"id": int(RUN_ID), "head_sha": COMMIT}}
        self.bind_zip()
        self.run = {"id": int(RUN_ID), "event": "push", "path": ".github/workflows/publish.yml",
                    "head_branch": "v" + version, "head_sha": COMMIT, "status": "completed", "conclusion": "success"}
        self.step = {"name": PUBLISH_STEP + " --access public", "conclusion": "success"}
        self.jobs = {"jobs": [{"name": "publish", "conclusion": "success", "steps": [self.step]}]}
        self.published = {"name": "@fundlix/eval", "version": version,
                          "dist": {"integrity": self.receipt["integrity"], "tarball": self.tar_url}}
        self.registry_bytes = package
        self.hit = []
        self.consume_count = 0

    def bind_zip(self):
        self.artifact_info.update(size_in_bytes=len(self.artifact),
                                  digest="sha256:" + CHECKER["sha256"](self.artifact))

    def fetch(self, url, limit, code):
        self.hit.append(url)
        meta = {self.tag_url: self.tag, self.run_url: self.run, self.jobs_url: self.jobs,
                self.artifacts_url: {"artifacts": [self.artifact_info]}, self.exact_url: self.published}
        if url.startswith(self.tag_objects_url):
            return json.dumps(self.annotations[url.removeprefix(self.tag_objects_url)]).encode()
        if url == self.tar_url:
            return self.registry_bytes
        return json.dumps(meta[url]).encode()

    def consume(self, package, version):
        assert package == self.package and version == self.version
        self.consume_count += 1
        return {"schema": "fundlix-paired-calibration-result@1", "evidence": "authored-synthetic-controls",
                "planned": 6, "plannedPairs": 3, "comparablePairs": 1,
                "rows": [{"status": "completed", "correct": True}] * 4 +
                        [{"status": "failed", "correct": None}, {"status": "missing", "correct": None}]}

    def verify(self, **kwargs):
        args = dict(version=self.version, commit=COMMIT, run_id=RUN_ID, artifact=self.artifact,
                    fetch=self.fetch, consume=self.consume)
        return verify_release(**(args | kwargs))


class ReleaseReadbackTests(unittest.TestCase):
    def test_synthetic_sources_agree(self):
        f = Fixture()
        result = f.verify()
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["demo"], dict(planned=6, pairs=3, comparable=1, failed=1, missing=1, synthetic=True))
        self.assertEqual(result["tagTarget"], COMMIT)
        self.assertEqual(f.hit, [f.tag_url, f.run_url, f.jobs_url, f.artifacts_url, f.exact_url, f.tar_url])

    def test_annotated_tags_peel_to_the_exact_commit(self):
        f = Fixture()
        f.tag["object"] = {"type": "tag", "sha": TAG_A}
        f.annotations[TAG_A] = {"sha": TAG_A, "object": {"type": "tag", "sha": TAG_B}}
        f.annotations[TAG_B] = {"sha": TAG_B, "object": {"type": "commit", "sha": COMMIT}}
        toggled = f.verify()
        self.assertEqual(toggled["tagTarget"], COMMIT)
        self.assertEqual(f.hit[:4], [f.tag_url, f.tag_objects_url + TAG_A, f.tag_objects_url + TAG_B, f.run_url])

    def test_missing_current_tag_cannot_fall_back_to_historical_run(self):
        f = Fixture()

        def missing(url, limit, code):
            self.assertEqual((url, code), (f.tag_url, "GITHUB_TAG_REF"))
            raise NotVerified("GITHUB_TAG_REF_HTTP_404")

        with self.assertRaisesRegex(NotVerified, "GITHUB_TAG_REF_HTTP_404"):
            f.verify(fetch=missing)
        self.assertEqual(f.consume_count, 0)

    def test_moved_current_tag_does_not_accept_a_successful_old_run(self):
        f = Fixture()
        f.tag["object"]["sha"] = TAG_A
        with self.assertRaisesRegex(NotVerified, "TAG_COMMIT_MISMATCH"):
            f.verify()
        self.assertEqual(f.hit, [f.tag_url])

    def test_malformed_tag_object_fails_closed(self):
        f = Fixture()
        f.tag["object"] = {"type": "tree", "sha": TAG_A}
        with self.assertRaisesRegex(NotVerified, "TAG_TARGET_INVALID"):
            f.verify()
        f.tag["object"] = {"type": "tag", "sha": TAG_A}
        f.annotations[TAG_A] = {"sha": TAG_B, "object": {"type": "commit", "sha": COMMIT}}
        with self.assertRaisesRegex(NotVerified, "TAG_OBJECT_MISMATCH"):
            f.verify()

    def test_annotated_tag_cycles_are_rejected(self):
        f = Fixture()
        f.tag["object"] = {"type": "tag", "sha": TAG_A}
        f.annotations[TAG_A] = {"sha": TAG_A, "object": {"type": "tag", "sha": TAG_A}}
        with self.assertRaisesRegex(NotVerified, "TAG_CHAIN_CYCLE"):
            f.verify()
        self.assertEqual(f.hit, [f.tag_url, f.tag_objects_url + TAG_A])

    def test_annotated_tag_peeling_is_bounded(self):
        f = Fixture()
        limit = CHECKER["MAX_ANNOTATED_TAGS"]
        hops = [f"{i:040x}" for i in range(1, limit + 2)]
        f.tag["object"] = {"type": "tag", "sha": hops[0]}
        for sha, target in zip(hops, hops[1:]):
            f.annotations[sha] = {"sha": sha, "object": {"type": "tag", "sha": target}}
        with self.assertRaisesRegex(NotVerified, "TAG_CHAIN_LIMIT"):
            f.verify()
        self.assertEqual(len(f.hit), 1 + limit)
        last = hops[limit - 1]
        f.annotations[last] = {"sha": last, "object": {"type": "commit", "sha": COMMIT}}
        self.assertEqual(f.verify()["tagTarget"], COMMIT)

    def test_noncanonical_inputs_do_not_issue_requests(self):
        for key, val in (("version", "latest"), ("version", "03.7.15"), ("version", "3.7.15-rc.1"),
                         ("commit", "560bf21"), ("run_id", "18?different")):
            f = Fixture()
            with self.subTest(key=key, val=val), self.assertRaisesRegex(NotVerified, "_INVALID"):
                f.verify(**{key: val})
            self.assertEqual(f.hit, [])

    def test_wrong_run_or_publish_step_does_not_query_npm(self):
        f = Fixture()
        f.run["head_branch"] = "main"
        with self.assertRaisesRegex(NotVerified, "PUBLISH_RUN_NOT_VERIFIED"):
            f.verify()
        f.run["head_branch"] = "v" + VERSION
        f.step["conclusion"] = "skipped"
        with self.assertRaisesRegex(NotVerified, "PUBLISH_JOB_NOT_VERIFIED"):
            f.verify()
        self.assertNotIn(f.exact_url, f.hit)

    def test_missing_or_wrong_zip_digest_stops(self):
        f = Fixture()
        f.artifact_info.pop("digest")
        with self.assertRaisesRegex(NotVerified, "ARTIFACT_NOT_VERIFIED"):
            f.verify()
        f.bind_zip()
        with self.assertRaisesRegex(NotVerified, "ARTIFACT_NOT_VERIFIED"):
            f.verify(artifact=b"x" + f.artifact[1:])

    def test_wrong_or_incomplete_sealed_receipt_stops(self):
        for key in ("commit", "sha256", "files"):
            f = Fixture()
            f.receipt.pop(key)
            f.artifact = archive_of(f.receipt, f.package)
            f.bind_zip()
            with self.subTest(missing=key), self.assertRaisesRegex(NotVerified, "RECEIPT_NOT_VERIFIED"):
                f.verify()

    def test_unreadable_verified_zip_stops(self):
        f = Fixture()
        f.artifact = b"not a zip"
        f.bind_zip()
        with self.assertRaisesRegex(NotVerified, "ARTIFACT_ZIP"):
            f.verify()

    def test_registry_metadata_mismatch_stops_before_tarball(self):
        for key in ("integrity", "tarball"):
            f = Fixture()
            f.published["dist"].pop(key)
            with self.subTest(missing=key), self.assertRaisesRegex(NotVerified, "NPM_METADATA_MISMATCH"):
                f.verify()
            self.assertNotIn(f.tar_url, f.hit)
            self.assertEqual(f.consume_count, 0)

    def test_wrong_registry_bytes_do_not_install(self):
        f = Fixture()
        f.registry_bytes = b"wrong"
        with self.assertRaisesRegex(NotVerified, "NPM_TARBALL_MISMATCH"):
            f.verify()
        self.assertEqual(f.consume_count, 0)

    def test_demo_denominator_and_unknown_are_required(self):
        f = Fixture()
        observation = f.consume(f.package, VERSION)
        observation["rows"].pop()
        with self.assertRaisesRegex(NotVerified, "DEMO_NOT_VERIFIED"):
            f.verify(consume=lambda *_, **kw: observation)
        observation = f.consume(f.package, VERSION)
        observation["rows"][-1]["correct"] = False
        with self.assertRaisesRegex(NotVerified, "DEMO_NOT_VERIFIED"):
            f.verify(consume=lambda *_, **kw: observation)

    def test_checkout_package_installs_and_runs_inside_synthetic_transport(self):
        version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        with tempfile.TemporaryDirectory(prefix="eval-postrelease-test-") as directory:
            result = subprocess.run(
                ["npm", "pack", "--offline", "--ignore-scripts", "--json", "--pack-destination", directory],
                cwd=ROOT, check=True, capture_output=True, timeout=45,
                env=CHECKER["clean_npm_env"](Path(directory)),
            )
            package = (Path(directory) / json.loads(result.stdout)[0]["filename"]).read_bytes()
        f = Fixture(version=version, package=package)
        readback = f.verify(consume=CHECKER["install_and_demo"])
        self.assertEqual(readback["version"], version)
        self.assertEqual(readback["demo"]["planned"], 6)


if __name__ == "__main__":
    unittest.main()
