"""Read back one published Eval tarball. Never publishes or obtains credentials."""

import argparse
import base64
import datetime
import hashlib
from http.client import HTTPException
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile
import zlib

REPO = "hpoenixf/fundlix-eval"
NAME = "@fundlix/eval"
GITHUB = f"https://api.github.com/repos/{REPO}"
NPM = "https://registry.npmjs.org"
EXAMPLE = "examples/evidence/paired-calibration/packet.mjs"
BINARY_LIMIT = 16 * 1024 * 1024
METADATA_LIMIT = 256 * 1024
MAX_ANNOTATED_TAGS = 4


class NotVerified(Exception):
    pass


def require(condition, code):
    if not condition:
        raise NotVerified(code)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch_public(url, limit, code):
    request = Request(url, headers={"Accept": "application/json" if limit == METADATA_LIMIT else
                                    "application/octet-stream", "User-Agent": "fundlix-eval-readback"})
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as stream:
            require(stream.status == 200, f"{code}_HTTP_{stream.status}")
            data = stream.read(limit + 1)
    except HTTPError as error:
        raise NotVerified(f"{code}_HTTP_{error.code}") from None
    except (URLError, OSError, HTTPException):
        raise NotVerified(f"{code}_NETWORK") from None
    require(len(data) <= limit, f"{code}_TOO_LARGE")
    return data


def object_json(data, error):
    try:
        item = json.loads(data)
    except (UnicodeError, ValueError):
        raise NotVerified(error) from None
    require(isinstance(item, dict), error)
    return item


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def integrity(data):
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode("ascii")


def read_verified_zip(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            require(sorted(archive.namelist()) == ["package.tgz", "receipt.json"], "ARTIFACT_LAYOUT")
            require(archive.getinfo("receipt.json").file_size <= METADATA_LIMIT
                    and archive.getinfo("package.tgz").file_size <= BINARY_LIMIT, "ARTIFACT_TOO_LARGE")
            return object_json(archive.read("receipt.json"), "RECEIPT_JSON"), archive.read("package.tgz")
    except (OSError, EOFError, ValueError, RuntimeError, zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error):
        raise NotVerified("ARTIFACT_ZIP") from None


def clean_npm_env(root):
    return {
        "PATH": os.environ.get("PATH", os.defpath), "HOME": str(root), "USERPROFILE": str(root),
        "npm_config_userconfig": str(root / "user.npmrc"),
        "npm_config_globalconfig": str(root / "global.npmrc"),
        "npm_config_cache": str(root / "cache"), "npm_config_update_notifier": "false",
    }


def install_and_demo(data, version):
    with tempfile.TemporaryDirectory(prefix="fundlix-eval-consumer-") as directory:
        root = Path(directory)
        archive = root / "verified-public.tgz"
        archive.write_bytes(data)
        (root / "package.json").write_text('{"private":true}\n', encoding="utf-8")
        env = clean_npm_env(root)

        def run(args, code):
            try:
                return subprocess.run(args, cwd=root, env=env, stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL, check=True, timeout=60).stdout
            except (OSError, subprocess.SubprocessError):
                raise NotVerified(code) from None

        run(["npm", "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
             "--package-lock=false", str(archive)], "CLEAN_INSTALL")
        installed = root / "node_modules" / "@fundlix" / "eval"
        try:
            package = object_json((installed / "package.json").read_bytes(), "INSTALLED_PACKAGE")
        except OSError:
            raise NotVerified("INSTALLED_PACKAGE") from None
        require(package.get("name") == NAME and package.get("version") == version, "INSTALLED_PACKAGE")
        return object_json(run(["node", str(installed / EXAMPLE), "demo"], "DEMO_EXECUTION"), "DEMO_JSON")


def verify_current_tag(tag, commit, metadata):
    ref = metadata(f"{GITHUB}/git/ref/tags/{tag}", "GITHUB_TAG_REF")
    require(ref.get("ref") == f"refs/tags/{tag}", "TAG_REF_INVALID")
    target = ref.get("object")
    visited = set()
    while True:
        require(isinstance(target, dict), "TAG_TARGET_INVALID")
        sha, kind = target.get("sha"), target.get("type")
        require(isinstance(sha, str) and bool(re.fullmatch(r"[a-f0-9]{40}", sha)), "TAG_TARGET_INVALID")
        if kind == "commit":
            require(sha == commit, "TAG_COMMIT_MISMATCH")
            return sha
        require(kind == "tag", "TAG_TARGET_INVALID")
        require(sha not in visited, "TAG_CHAIN_CYCLE")
        require(len(visited) < MAX_ANNOTATED_TAGS, "TAG_CHAIN_LIMIT")
        visited.add(sha)
        annotated = metadata(f"{GITHUB}/git/tags/{sha}", "GITHUB_TAG_OBJECT")
        require(annotated.get("sha") == sha, "TAG_OBJECT_MISMATCH")
        target = annotated.get("object")


def verify_release(version, commit, run_id, artifact, fetch=fetch_public, consume=install_and_demo):
    require(bool(re.fullmatch(r"(0|[1-9][0-9]{0,15})\.(0|[1-9][0-9]{0,15})\.(0|[1-9][0-9]{0,15})", version))
            and all(int(part) <= 9007199254740991 for part in version.split(".")), "VERSION_INVALID")
    require(bool(re.fullmatch(r"[a-f0-9]{40}", commit)), "COMMIT_INVALID")
    require(bool(re.fullmatch(r"[1-9][0-9]{0,15}", run_id)), "RUN_ID_INVALID")
    tag = f"v{version}"
    run_api = f"{GITHUB}/actions/runs/{run_id}"
    run_url = f"https://github.com/{REPO}/actions/runs/{run_id}"
    exact = f"{NPM}/@fundlix%2feval/{version}"
    tarball = f"{NPM}/@fundlix/eval/-/eval-{version}.tgz"

    def metadata(url, code):
        return object_json(fetch(url, METADATA_LIMIT, code), f"{code}_JSON")

    tag_target = verify_current_tag(tag, commit, metadata)
    run = metadata(run_api, "GITHUB_RUN")
    require(run.get("id") == int(run_id) and run.get("head_sha") == commit
            and run.get("head_branch") == tag and run.get("event") == "push"
            and str(run.get("path", "")).split("@", 1)[0] == ".github/workflows/publish.yml"
            and run.get("status") == "completed" and run.get("conclusion") == "success",
            "PUBLISH_RUN_NOT_VERIFIED")
    jobs = metadata(run_api + "/jobs", "GITHUB_JOBS").get("jobs")
    require(isinstance(jobs, list), "PUBLISH_JOB_NOT_VERIFIED")

    def did_publish(job):
        return (isinstance(job, dict) and job.get("name") == "publish" and job.get("conclusion") == "success"
                and isinstance(job.get("steps"), list)
                and any(isinstance(step, dict) and step.get("conclusion") == "success"
                        and str(step.get("name", "")).startswith('Run npm publish "$RUNNER_TEMP/verified/package.tgz"')
                        for step in job["steps"]))

    require(sum(did_publish(job) for job in jobs) == 1, "PUBLISH_JOB_NOT_VERIFIED")

    artifact_name = f"verified-{commit}"
    listing = metadata(run_api + "/artifacts?name=" + artifact_name, "GITHUB_ARTIFACTS").get("artifacts")
    require(isinstance(listing, list), "ARTIFACT_NOT_VERIFIED")
    candidates = [item for item in listing if isinstance(item, dict) and item.get("name") == artifact_name]
    require(len(candidates) == 1, "ARTIFACT_NOT_VERIFIED")
    record = candidates[0]
    run_record = record.get("workflow_run")
    require(isinstance(run_record, dict) and run_record.get("id") == int(run_id)
            and run_record.get("head_sha") == commit and record.get("expired") is False
            and type(record.get("id")) is int and record["id"] > 0
            and record.get("size_in_bytes") == len(artifact)
            and record.get("digest") == "sha256:" + sha256(artifact), "ARTIFACT_NOT_VERIFIED")

    receipt, sealed = read_verified_zip(artifact)
    files = receipt.get("files")
    require(receipt.get("name") == NAME and receipt.get("version") == version
            and receipt.get("commit") == commit and receipt.get("sha256") == sha256(sealed)
            and receipt.get("integrity") == integrity(sealed)
            and isinstance(files, list) and "package.json" in files and EXAMPLE in files, "RECEIPT_NOT_VERIFIED")

    published = metadata(exact, "NPM_VERSION")
    dist = published.get("dist")
    require(published.get("name") == NAME and published.get("version") == version
            and isinstance(dist, dict) and dist.get("integrity") == receipt["integrity"]
            and dist.get("tarball") == tarball, "NPM_METADATA_MISMATCH")
    payload = fetch(tarball, BINARY_LIMIT, "NPM_TARBALL")
    require(sha256(payload) == receipt["sha256"] and integrity(payload) == dist["integrity"],
            "NPM_TARBALL_MISMATCH")
    probe = consume(payload, version)
    rows = probe.get("rows")
    require(probe.get("schema") == "fundlix-paired-calibration-result@1"
            and probe.get("evidence") == "authored-synthetic-controls"
            and type(probe.get("planned")) is int and probe["planned"] == 6
            and type(probe.get("plannedPairs")) is int and probe["plannedPairs"] == 3
            and type(probe.get("comparablePairs")) is int and probe["comparablePairs"] == 1
            and isinstance(rows, list) and len(rows) == 6
            and all(isinstance(row, dict) and row.get("status") in ("completed", "failed", "missing")
                    and (row["status"] == "completed" or "correct" in row and row["correct"] is None)
                    for row in rows)
            and sum(row["status"] == "failed" for row in rows) == 1
            and sum(row["status"] == "missing" for row in rows) == 1, "DEMO_NOT_VERIFIED")

    return {"status": "verified", "version": version, "tag": tag, "tagTarget": tag_target,
            "commit": commit, "publishRun": run_url,
            "artifactId": record["id"], "artifactDigest": record["digest"], "npmVersion": exact,
            "tarball": tarball, "sha256": receipt["sha256"], "integrity": receipt["integrity"],
            "demo": {"planned": 6, "pairs": 3, "comparable": 1, "failed": 1, "missing": 1, "synthetic": True}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--artifact", type=Path, required=True, help="Original, unopened verified ZIP from this Run")
    args = parser.parse_args()
    try:
        try:
            with args.artifact.open("rb") as source:
                artifact = source.read(BINARY_LIMIT + 1)
        except OSError:
            raise NotVerified("ARTIFACT_UNREADABLE") from None
        require(len(artifact) <= BINARY_LIMIT, "ARTIFACT_TOO_LARGE")
        result = verify_release(args.version, args.commit, args.run_id, artifact)
    except NotVerified as error:
        result = {"status": "not_verified", "reason": str(error)}
    result["checkedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    print(json.dumps(result))
    return 0 if result["status"] == "verified" else 2


if __name__ == "__main__":
    raise SystemExit(main())
