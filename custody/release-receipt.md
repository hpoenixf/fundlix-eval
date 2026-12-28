# Independent release receipt (synthetic contract) / 独立评测签名回执

This first slice of [#282](https://github.com/hpoenixf/fundlix-eval/issues/282) extends the [custody design](https://github.com/hpoenixf/fundlix-eval/blob/main/custody/README.md) from one synthetic capture to a bounded frozen batch. It does not launch evaluations or alter a deployment gate. **Only `synthetic-fixture` is accepted. `releaseEligible` is always false**, even for a verified 30-question, 27-qualified fixture.

## SDK and CLI / SDK 与命令行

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
