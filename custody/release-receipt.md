# Independent release receipt (synthetic contract) / 独立评测签名回执

This first slice of [#282](https://github.com/hpoenixf/fundlix-eval/issues/282) extends the [custody design](https://github.com/hpoenixf/fundlix-eval/blob/main/custody/README.md) from one synthetic capture to a bounded frozen batch. It does not launch evaluations or alter a deployment gate. **Only `synthetic-fixture` is accepted. `releaseEligible` is always false**, even for a verified 30-question, 27-qualified fixture.

## SDK and CLI / SDK 与命令行

**Availability / 版本边界:** The receipt subpath and CLI command are included in the 0.9.0 package. Use it after protected npm publication, or install a tarball packed from the reviewed 0.9.0 source before publication; the earlier published `@fundlix/eval@0.8.0` tarball does not contain these exports. The existing synthetic fixture was checked on native macOS ARM64 (Node 26.11.1) at [32ff3cfb](https://github.com/hpoenixf/fundlix-eval/tree/32ff3cfb186e3924c65f5fb4f1ce88782bdf6fdc): SDK and direct CLI handler agreed (signature verified, policy satisfied, releaseEligible false). This did not check the full installed command or production signing. 0.8.0 不含签名回执接口，0.9.0 安装包包含下方离线合成示例；npm 发布前可使用已审查源码的本地包。不代表真实发版资格。

```js
import {releaseReceiptFixture,verifyReleaseReceipt} from '@fundlix/eval/receipt';
const {envelope,trust}=releaseReceiptFixture(); // disposable in-memory keys, fictional data
const report=verifyReleaseReceipt(envelope,trust);
console.log(report.signatureVerified,report.policySatisfied,report.releaseEligible);
// true, true, false
```

```sh
fundlix-eval receipt fixture
fundlix-eval receipt canonicalize STATEMENT.json
fundlix-eval receipt verify ENVELOPE.json TRUST.json
```

The fixture command emits an envelope and separate trust example in one JSON object; split them into two files to exercise the verifier. **Do not copy trust inputs out of an untrusted receipt in a real integration.** Verification takes a second independently authenticated input. A valid signature and satisfied synthetic policy yield exit 0; a verified but failed policy yields exit 2 and reasons; malformed/untrusted inputs yield exit 1 and a bounded error code. No response authorizes publishing.

The wire statement is strict versioned JSON; CLI inputs reject repeated keys (including escaped-equivalent keys) before canonicalization; all numeric counters and timestamps must be non-negative safe integers; keys are recursively sorted using the same `selectionJson` used by the frozen selection and #13, encoded as UTF-8 with two-space indent and final LF. Ed25519 signs these exact statement bytes. The SDK can build and canonicalize a statement and accepts an external synchronous signing callback; it never loads a private key, obtains provider credentials, dispatches a question or writes a ledger. The only built-in signer is a disposable fixture. No raw answer, source, token, credential or private key is emitted.

## Consumer boundary / 消费方边界

The trusted coordinator independently holds the already frozen candidate commit/tree/artifact, current Stage activation, Eval/Data/model revisions, casebook/selected-question/tasks digests, fixed case/run/rubric bindings, scoring thresholds, request cap, preceding ledger digest and true sent/unknown counts, and the allowed time window (integer Unix seconds). It independently obtains the expected terminal ledger digest and canonical rows digest from its authorized original-capture, score replay and same ledger readback, together with the enrolled issuer identity/key ID/public key and verification time. **Neither the key nor these expected digests may originate solely from the envelope.**

The verifier binds that independent context and verifies the Ed25519 signature, unique slot/attempt/capture/usage bindings, exact count projection and cumulative sent+unknown. Missing or unknown original/usage, blocked/unscored, failed flow/runtime, under-threshold or excessive exposure cannot satisfy policy. The fixture pins qualified 27 out of 30 and a configurable version cap of 150; neither threshold nor cap is a global product default. No unknown slot is made eligible to resend. Verifying the same envelope again is read-only and is not a new admission; this stateless verifier does not implement replay registration or mutate the existing ledger.

Hashes sign pointers to evidence; they do not prove a genuine provider response, actual billing, authorization, independent custody or deterministic replay without independently established source data. The trusted context contract intentionally requires terminal rows and ledger digests from outside the receipt. A future deployment integration must establish those inputs and the authorized signer identity, preserve one existing ledger and independent behavior qualification, and verify the current actual environment. The first slice does not substitute verified synthetic bytes for a live receipt or historical 2.3 gate.

中文说明：此接口只验证合成签名、冻结计划与独立提供的证据摘要，以及批次计数/门禁规则；不证明真实模型调用、费用、权限或证据保管，也不能作为发版凭据。真正接入前必须独立核对原答与账本、签发身份和当前环境；禁止从待验文件自取公钥或可信摘要，不重新派发未知请求。

## Freeze before actual activation / 实际激活前冻结

[DevOps #42](https://github.com/hpoenixf/fundlix-devops/blob/3c15fa0db47dbdecfa0280d91f90bf3ff5fc67e9/protocol/ACCEPTANCE-EVIDENCE.md) pins the evaluation plan in the deployment request *before* observing the new runtime activation. The existing signed Eval plan contains that activation, so its full receipt `planSha256` cannot serve as the pre-launch pin. Do not predict the activation hash or change a signed deployment request afterwards.

Before authorizing a **new** deployment, prepare the complete existing plan with only `environment.activationSha256: null`. The SDK's `preactivationPlanSha256(pendingPlan)` returns SHA-256 over the existing recursively ordered UTF-8 JSON encoding of `{schema:"fundlix-eval-preactivation-plan@1",plan:pendingPlan}`. All existing candidate, question/run/rubric, policy, ledger and validity fields are included; the null is allowed only here, not in a signed receipt. Put that exact digest (opaque to DevOps) in the approved deployment evaluation policy. Replacing any non-activation field changes the pin.

After launch, independently observe the actual activation, construct the complete original Eval plan and collect independently verified original-answer/usage/ledger evidence as before. Sign the existing full statement (including its unchanged, **different** full-plan digest) and retain the original registration and full trust outside the replaceable transport. The verifier callback can now normalize it for DevOps without launching Eval:

```js
import {preactivationPlanSha256, verifyDeliveryReceipt} from '@fundlix/eval/receipt';
// Before authorizing: freeze the independently prepared pending plan.
const preactivationPin = preactivationPlanSha256(pendingPlan);
// After launch: use the original pin from the approved request,
// independently observed actual activation, enrolled key and original evidence.
const report = verifyDeliveryReceipt(signedEnvelope, independentTrust, preactivationPin);
```

This report matches `deploy-evidence-verification@1`: it projects the candidate/environment, verified actual activation and pre-launch plan pin, original canonical row digest, independently expected terminal-ledger digest, exact original signed statement digest, original observation time and counts including the frozen denominator. The existing full signature, full-plan/actual activation, original rows and ledger checks all run first; the projected digest is **not** a substitute for any of them. The installed caller must also pin the original envelope bytes and registration digest, enforce their original validity window and retain them across restart as in DevOps #42. Never reconstruct the pre-launch pin or trusted registration from the supplied result, use this adapter to re-admit historical evidence, or interpret a satisfied synthetic policy as authorization. The output always has `providerExecution:"unverified"` and `releaseEligible:false`. No real issuer, new ledger, dispatch, credential or live publisher is included.

中文说明：启动前仅允许实际激活身份为空，其他冻结字段全部纳入独立域摘要；启动后仍验证原有完整签名计划、独立观察的实际激活、原答/用量及账本。新摘要只供预先批准的 DevOps 计划绑定，不替代原签名、不追认历史回执、不授权发版。

## Native original evidence adapter / 原生原件只读核对

[#284](https://github.com/hpoenixf/fundlix-eval/issues/284) adds:

```sh
fundlix-eval receipt native-bindings NATIVE_DIR INDEPENDENT_CONTEXT.json
```

The equivalent SDK call is `rebuildNativeReceiptBindings(directory, context)`. Context is an independently frozen `{plan,nativeFrozenSha256,requestSha256}` using the receipt plan above and the native candidate runner's exact freeze and request digests. It is **not** an envelope or an object extracted from an envelope. The current adapter accepts only the existing native handoff format with a `synthetic-fixture` manifest and a tiered native plan. It reads the original candidate directory (bank, plan, project fingerprint, projected casebook, task manifest, question bytes and existing slot markers/reports) without acquiring a writer, creating sidecars or dispatching a question. It rejects a visible writer or observed evidence drift during its repeated snapshot read. Frozen input reads use the existing two-MiB native file bound, require regular files and verify the opened identity against the selected path; a pipe or oversized question/project input is rejected instead of blocking the reader. The caller is responsible for independently trusted original custody; local consistency is not proof of immutable storage.

The adapter compares the native candidate commit/tree, exact native selection and tasks, frozen rubric and Run bindings against the independent plan, then invokes the existing candidate grader in its read-only synthetic mode. The casebook digest binds the original bank bytes; the selection digest binds canonical selection JSON; task digest binds the exact native task file. A changed original report, score, readback, Run ID or frozen input is rejected. A sent marker with no eligible original remains unscored; a consumed attempt without send acknowledgement remains unknown even when there is local readback. Untouched slots remain in the denominator. No answer text is exported.

The returned `rowsSha256` is derived from the independently collected native originals and the same exact canonical row validation as the signed receipt. `ledgerAfterSha256` binds a **synthetic native marker projection**, additive to the separately frozen prior ledger digest/counts. It is not a verified global or production budget ledger. Native capture deliberately does not attest provider usage, so every `usage` is null, even if a native report happens to contain a self-reported usage field. Actual runtime health, actual billing, historical global ledger, artifact/activation authority and deployment behavior are not verified here. Runtime health is represented conservatively as false in the receipt schema because affirmative evidence is unavailable, not as a claim that the application was observed to fail. The projection carries `runtimeHealthVerified:false` and `flowEvidence:"local-marker-continuity-only"`.

Use independently verified projection digests as expected inputs for a **synthetic** verification; a valid signature over these rows is still unqualified when usage or runtime evidence is unknown. Do not promote it into real release evidence, infer usage from output length, copy hashes from the receipt, release a held budget, or rerun an unknown slot. Genuine trusted provider/ledger/activation readback and any real issuer enrollment remain separate future work.

## Later or corrected usage evidence / 迟到或更正用量只读核对

[#285](https://github.com/hpoenixf/fundlix-eval/issues/285) adds a separate **synthetic, read-only report**:

```sh
fundlix-eval receipt reconcile-usage PACKET.json INDEPENDENT_TRUST.json
```

SDK: `reconcileUsageEvidence(packet, trust)` in `@fundlix/eval/receipt`. The exact typed `fundlix-eval-usage-reconciliation-packet@1` retains one original attempt/Run/request/candidate/plan/provider-request identity and its original usage/cost (possibly null) plus subsequent records. `fundlix-eval-usage-reconciliation-trust@1` separately pins the original canonical digest and the complete expected set of independently retained observation digests. The caller must obtain these from authorized original evidence; computing a new trust file from an untrusted packet is not independent authentication. The first slice only accepts synthetic fixtures.

Each unique observation has a sequence, increasing observation time, exact retained receipt-byte digest, and a link to the previous canonical original/observation digest (same `selectionJson` encoding). Successive late observations may fill gaps in the latest retained value: token totals, cached tokens and cost may arrive in separate receipts, while all already known values remain identical. Changes to a previously known value require an explicit correction. Corrections are separate records, never overwrites. The report retains the original unknown or value and the verified synthetic history; identical duplicate readbacks and input reorder do not change the result. Missing independently expected evidence, wrong identity/namespace, unbound provider request, reused or conflicting receipt, invalid sequence or unapplied correction cannot produce a current observed value. Observed times and digests establish synthetic consistency only, not trusted timestamps or genuine provider custody.

Usage uses the existing input/output/cached token fields. Cost is explicitly `unknown`, `synthetic`, or `estimated` (not actual billed USD); a known token count does not establish cost. An incomplete latest record remains unknown, not zero. CLI exit 0 is a consistent known synthetic projection or nothing newer to report for a previously known original; an originally unknown value with no later evidence remains unknown. Exit 2 is unresolved evidence, and exit 1 is malformed/unverified original input. Every output keeps actual bill/provider unverified, budget hold unreleased, ledger unchanged, no replay and release ineligible. Original scores and previous exposure remain unchanged; this is not a budget settlement policy or a reason to resend a missing response. No provider integration or signing service is added.
