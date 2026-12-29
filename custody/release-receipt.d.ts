export type Sha256 = string;
export interface ReceiptSigner { id:string; keyId:string; algorithm:'Ed25519' }
export interface FrozenReleaseSlot { caseId:string; runId:string; rubricSha256:Sha256; passPoints:number; maximum:number }
export interface ReleaseLedger { sha256:Sha256; sent:number; unknown:number }
export interface SyntheticReleasePlan {
  schema:'fundlix-eval-release-plan@1'; namespace:'synthetic-fixture'; batchId:string; version:string;
  candidate:{commit:string;tree:string;artifactSha256:Sha256}; environment:{id:'stage';activationSha256:Sha256};
  casebookSha256:Sha256;selectionSha256:Sha256;tasksSha256:Sha256;
  evalRevision:string;dataRevision:string;modelRevision:string;
  policy:{questionCount:number;minimumQualified:number;maxRequestsPerVersion:number};
  ledgerBefore:ReleaseLedger;validFrom:number;validUntil:number;slots:FrozenReleaseSlot[];
}
export interface ReleaseSlotEvidence {
  caseId:string;runId:string;rubricSha256:Sha256;
  dispatch:'sent'|'unknown'|'not_sent';attemptSha256:Sha256|null;
  captureSha256:Sha256|null;answerSha256:Sha256|null;evidenceSha256:Sha256|null;
  score:{verdict:'pass'|'fail'|'blocked';points:number}|null;
  usage:{receiptSha256:Sha256;inputTokens:number;outputTokens:number;costMicrosUsd:number}|null;
  runtimeHealthy:boolean;flowHealthy:boolean;
}
export interface ReleaseCounts {
  sent:number;originals:number;qualified:number;unknown:number;redline:number;
  unscored:number;runtimeFaults:number;flowFaults:number;usageUnknown:number;
}
export interface ReceiptStatement {
  schema:'fundlix-eval-release-receipt@1';namespace:'synthetic-fixture';signer:ReceiptSigner;
  plan:SyntheticReleasePlan;planSha256:Sha256;observedAt:number;rows:ReleaseSlotEvidence[];
  counts:ReleaseCounts;ledgerAfter:ReleaseLedger;
}
export interface SignedReleaseReceipt {schema:'fundlix-eval-signed-release-receipt@1';statement:ReceiptStatement;signature:string}
export interface IndependentReceiptTrust {
  schema:'fundlix-eval-release-trust@1';namespace:'synthetic-fixture';signer:ReceiptSigner;publicKeyPem:string;
  plan:SyntheticReleasePlan;currentActivationSha256:Sha256;ledgerAfterSha256:Sha256;rowsSha256:Sha256;verificationTime:number;
}
export interface ReleaseReceiptVerification {
  schema:'fundlix-eval-release-receipt-verification@1';namespace:'synthetic-fixture';
  signatureVerified:true;bindingsVerified:true;statementSha256:Sha256;counts:ReleaseCounts;
  policySatisfied:boolean;reasons:string[];providerExecution:'unverified';releaseEligible:false;
}
export function canonicalReleaseReceipt(statement:ReceiptStatement):Uint8Array;
export function buildReleaseReceipt(input:Pick<ReceiptStatement,'plan'|'signer'|'observedAt'|'rows'|'ledgerAfter'>):ReceiptStatement;
export function signReleaseReceipt(statement:ReceiptStatement, signBytes:(bytes:Uint8Array)=>Uint8Array):SignedReleaseReceipt;
export function verifyReleaseReceipt(envelope:SignedReleaseReceipt,trust:IndependentReceiptTrust):ReleaseReceiptVerification;
export function releaseReceiptFixture():{envelope:SignedReleaseReceipt;trust:IndependentReceiptTrust};

/** Freeze before deployment; activation identity is the only intentionally unresolved field. */
export type PreactivationReleasePlan = Omit<SyntheticReleasePlan,'environment'> & {environment:{id:'stage';activationSha256:null}};
export function preactivationPlanSha256(plan:PreactivationReleasePlan):Sha256;
/** Read-only synthetic projection for the DevOps independent evidence contract. */
export interface DeliveryReceiptVerification {
  schema:'deploy-evidence-verification@1';
  binding:{namespace:'synthetic-fixture';issuer:{id:string;keyId:string};
    candidate:{revision:string;tree:string;artifactSha256:Sha256};environment:'stage';
    activationSha256:Sha256;planSha256:Sha256;rowsSha256:Sha256;ledgerSha256:Sha256;statementSha256:Sha256};
  observedAt:number;signatureVerified:true;bindingsVerified:true;policySatisfied:boolean;
  providerExecution:'unverified';releaseEligible:false;counts:ReleaseCounts & {total:number};
}
export function verifyDeliveryReceipt(envelope:SignedReleaseReceipt,trust:IndependentReceiptTrust,expectedPreactivationSha256:Sha256):DeliveryReceiptVerification;

export function releaseRowsDigest(plan:SyntheticReleasePlan,rows:ReleaseSlotEvidence[]):Sha256;
export interface NativeReceiptContext {
  plan:SyntheticReleasePlan; nativeFrozenSha256:Sha256; requestSha256:Sha256;
}
export interface NativeReceiptBindings {
  schema:'fundlix-eval-native-release-bindings@1';namespace:'synthetic-fixture';nativeFrozenSha256:Sha256;planSha256:Sha256;
  rows:ReleaseSlotEvidence[];rowsSha256:Sha256;ledgerAfter:ReleaseLedger;ledgerAfterSha256:Sha256;
  ledgerScope:'synthetic-native-marker-projection';historicalLedgerVerified:false;providerExecution:'unverified';
  usageVerified:false;runtimeHealthVerified:false;flowEvidence:'local-marker-continuity-only';
  externalArtifactActivationVerified:false;releaseEligible:false;
}
export function rebuildNativeReceiptBindings(directory:string,context:NativeReceiptContext):Promise<NativeReceiptBindings>;

/** Synthetic retained usage identity; hashes are not provider authentication. */
export interface UsageIdentity {
  candidateSha:string;planSha256:Sha256;runId:string;attemptSha256:Sha256;requestSha256:Sha256;providerRequestSha256:Sha256|null;
}
export interface UsageValue {
  usage:{input:number;output:number;cached:number|null}|null;
  costEvidence:'unknown'|'synthetic'|'estimated';costMicrosUsd:number|null;
}
export interface OriginalUsage extends UsageValue {
  schema:'fundlix-eval-usage-original@1';namespace:'synthetic-fixture';identity:UsageIdentity;observedAtMs:number;receiptSha256:Sha256|null;
}
export interface UsageObservation extends UsageValue {
  schema:'fundlix-eval-usage-observation@1';namespace:'synthetic-fixture';identity:UsageIdentity;
  sequence:number;previousSha256:Sha256;observedAtMs:number;receiptSha256:Sha256;kind:'late-observation'|'correction';
}
export interface UsageReconciliationPacket {
  schema:'fundlix-eval-usage-reconciliation-packet@1';namespace:'synthetic-fixture';original:OriginalUsage;observations:UsageObservation[];
}
export interface IndependentUsageTrust {
  schema:'fundlix-eval-usage-reconciliation-trust@1';namespace:'synthetic-fixture';originalSha256:Sha256;observationSha256s:Sha256[];
}
export interface UsageEvidenceSummary extends UsageValue {sha256:Sha256;observedAtMs:number;receiptSha256:Sha256|null}
export interface UsageHistoryRow extends UsageEvidenceSummary {sequence:number;kind:'late-observation'|'correction';previousSha256:Sha256}
export interface UsageReconciliation {
  schema:'fundlix-eval-usage-reconciliation@1';namespace:'synthetic-fixture';identity:UsageIdentity;
  original:UsageEvidenceSummary;history:UsageHistoryRow[];latest:UsageHistoryRow|null;status:'unknown'|'no-later-evidence'|'later-evidence-observed';reason:string|null;
  sourceAuthentication:'synthetic-digest-consistency-only';providerExecution:'unverified';actualBillVerified:false;
  budgetHoldReleased:false;ledgerChanged:false;replayedRequests:0;releaseEligible:false;
}
export function reconcileUsageEvidence(packet:UsageReconciliationPacket,trust:IndependentUsageTrust):UsageReconciliation;
