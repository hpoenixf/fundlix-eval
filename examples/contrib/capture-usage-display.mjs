// Format the provider fields in a fundlix-cli-batch-summary@1 summary.json.
// A saved report alone cannot tell us how many model requests produced it.
export function displayCaptureUsage({ sourceType, provider }) {
  const { realRequests, usage } = provider ?? {};
  if (sourceType === 'synthetic-fixture' && realRequests === 0 && usage === 'not-applicable') {
    return 'synthetic-fixture: no model called (synthetic)';
  }
  if (sourceType === 'operator-capture' && realRequests === null && usage === 'unknown') {
    return 'operator-capture: not observed';
  }
  throw new TypeError('Expected matching batch source, request count and usage status');
}
