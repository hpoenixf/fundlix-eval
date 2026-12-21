# Read back a published Eval package

Run this after the protected-tag publisher has finished. This is independent of publishing: it uses public GitHub and npm reads, runs the checked package in a temporary empty directory, and does not use credentials for npm. It makes no release, tag, or repository changes. No Fundlix checkout or service is needed when running a trusted copy of the script, just Python 3.10+, Node.js 22+, and npm (macOS or Linux).

1. Open the successful **Publish protected npm tag** run for the exact version. Note its run ID and full commit shown by GitHub. Download its original **verified-$commit** artifact ZIP while it is available. Do not extract or re-zip it. If GitHub requires login to download it, use your existing repository access; the script itself does not retrieve credentials.
2. Run from a directory of your choice, using the verified version, full commit, run ID and local ZIP path:

   ```sh
   python3 /path/to/verify-published-eval.py \
     --version "$version" --commit "$commit" --run-id "$run_id" --artifact "$zip"
   ```

3. Only JSON status `verified` (exit 0) means accepted. The receipt records the current GitHub tag target, exact publish Run, artifact ZIP digest, npm URL, package digest and six demo counts. The checker confirms the current tag resolves to the specified commit (directly or through GitHub annotated tag objects), requires an actual successful publish step, binds the artifact ZIP to that Run, and checks the exact registry-reported integrity and downloaded public tarball against the sealed release receipt. The temporary npm install then runs the packaged `packet.mjs demo` offline with npm lifecycle scripts disabled. The demo is synthetic, not real model, retrieval or cross-agent evidence.

Exit 2 and status `not_verified` mean acceptance is still incomplete. A missing or moved tag, invalid tag chain, skipped publish job, expired artifact, missing exact version, registry or network error, mismatch, failed install, or invalid demo never passes. If GitHub no longer exposes the original successful job and ZIP, report missing evidence rather than replacing it with a local pack or newer run. Versions without the paired-calibration demo are not covered by this check.

To rehearse without any external request, run `python3 -B test/published-eval-readback.test.py` from a trusted checkout. The tests use synthetic GitHub/npm responses and a real local tarball for the clean consumer; they do not produce a publish receipt.
