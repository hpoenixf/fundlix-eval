import { modelId } from './comparison-matrix.mjs';

// Only the parent process may exchange a provider credential for a response.
// Keep the destination, auth scheme and wire protocol together, outside the input matrix.
const providers = {
  openai: ['responses', 'https://api.openai.com/v1/responses'],
  'openai-chat': ['chat', 'https://api.openai.com/v1/chat/completions', 'OPENAI'],
  anthropic: ['anthropic', 'https://api.anthropic.com/v1/messages'],
  gemini: ['gemini', 'https://generativelanguage.googleapis.com/v1beta/models/'],
  openrouter: ['chat', 'https://openrouter.ai/api/v1/chat/completions'],
  siliconflow: ['chat', 'https://api.siliconflow.cn/v1/chat/completions'],
  deepseek: ['chat', 'https://api.deepseek.com/chat/completions'],
  mistral: ['chat', 'https://api.mistral.ai/v1/chat/completions'],
  groq: ['chat', 'https://api.groq.com/openai/v1/chat/completions'],
  xai: ['chat', 'https://api.x.ai/v1/chat/completions'],
  moonshot: ['chat', 'https://api.moonshot.cn/v1/chat/completions'],
  dashscope: ['chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'],
  zhipu: ['chat', 'https://open.bigmodel.cn/api/paas/v4/chat/completions']
};

function profile(provider) {
  if (!Object.hasOwn(providers, provider)) throw Error('UNSUPPORTED_PROVIDER');
  const [protocol, endpoint, name = provider.toUpperCase()] = providers[provider];
  return {
    provider,
    protocol,
    endpoint,
    keyEnv: 'FUNDLIX_EVAL_' + name + '_KEY',
    providerEnv: name + '_API_KEY'
  };
}

export function providerStatus(env, useProviderEnv = false) {
  return Object.keys(providers).map((id) => {
    const p = profile(id);
    const selectedEnv = useProviderEnv ? p.providerEnv : p.keyEnv;
    const key = env[selectedEnv];
    return { ...p, selectedEnv, credentialPresent: Boolean(key && !/\s/.test(key)) };
  });
}

export function liveRoute(candidates) {
  const target = candidates[0]?.model;
  if (!target || candidates.some((c) => c.model !== target)) throw Error('ONE_MODEL_REQUIRED');
  if (!modelId(target)) throw Error('INVALID_MODEL');
  const [provider, ...parts] = target.split('/');
  const model = parts.join('/');
  const route = profile(provider);
  if (route.protocol === 'gemini') route.endpoint += model + ':generateContent';
  return { ...route, model };
}

export function credential(route, useProviderEnv, env) {
  const name = useProviderEnv ? route.providerEnv : route.keyEnv;
  const key = env[name];
  if (!key || /\s/.test(key)) throw Error(name + '_REQUIRED');
  return key;
}

export function adapterEnv(protocol, origin, key, model) {
  const env = { EVAL_MODEL: model, EVAL_PROTOCOL: protocol };
  if (protocol === 'anthropic')
    return { ...env, ANTHROPIC_BASE_URL: origin, ANTHROPIC_API_KEY: key };
  if (protocol === 'gemini') return { ...env, GOOGLE_GEMINI_BASE_URL: origin, GEMINI_API_KEY: key };
  return { ...env, OPENAI_BASE_URL: origin + '/v1', OPENAI_API_KEY: key };
}

export function upstreamSender({ protocol, endpoint }, key, request = fetch, { captureResponse = false } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (protocol === 'anthropic') {
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
  } else if (protocol === 'gemini') headers['x-goog-api-key'] = key;
  else headers.authorization = 'Bearer ' + key;
  return async (body, signal) => {
    const response = await request(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(75000)]),
      headers,
      body: JSON.stringify(body)
    });
    if (!response.ok) throw Error('UPSTREAM_FAILED');
    if (!captureResponse) return response.json();
    // Opt-in metadata for one actual Judge request. Other Agent callers keep
    // the original JSON-only result. A provider response ID is not a request ID.
    const reader = response.body?.getReader();
    if (!reader) throw Error('UPSTREAM_RESPONSE_MISSING');
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2 * 1024 * 1024) throw Error('UPSTREAM_RESPONSE_TOO_LARGE');
        chunks.push(Buffer.from(value));
      }
    } finally {
      // A completed response has no more data; cancellation is also safe on
      // the over-limit path, and must not replace the original error.
      await reader.cancel().catch(() => {});
    }
    const raw = Buffer.concat(chunks);
    let result = null;
    try { result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch {}
    return { result, raw, providerRequestId: response.headers.get('x-request-id') };
  };
}

export function authorized(req, protocol, model, token) {
  if (req.method !== 'POST') return false;
  if (protocol === 'gemini')
    return (
      req.url === '/v1beta/models/' + model + ':streamGenerateContent?alt=sse' &&
      req.headers['x-goog-api-key'] === token
    );
  if (protocol === 'anthropic')
    return req.url === '/v1/messages' && req.headers['x-api-key'] === token;
  return (
    req.url === (protocol === 'chat' ? '/v1/chat/completions' : '/v1/responses') &&
    req.headers.authorization === 'Bearer ' + token
  );
}

export function payload(body, protocol, model) {
  if (
    body?.model !== model ||
    body.stream ||
    body.background ||
    body.previous_response_id ||
    body.conversation ||
    body.functions ||
    body.toolConfig ||
    body.tool_choice ||
    (body.tools != null && (!Array.isArray(body.tools) || body.tools.length)) ||
    (body.n != null && body.n !== 1) ||
    (body.generationConfig?.candidateCount != null && body.generationConfig.candidateCount !== 1)
  )
    return null;
  if (protocol === 'responses') return { ...body, store: false };
  if (protocol === 'gemini') {
    // The Gemini REST API binds the model in the path, not in GenerateContentRequest.
    const { model: omitted, ...data } = body;
    return data;
  }
  if (protocol === 'chat') {
    // Magpie adds a cache hint that most compatible providers do not understand.
    const { prompt_cache_key, store, ...data } = body;
    return data;
  }
  return body;
}

export function confirmed(result, protocol, model) {
  if (!result || result.error) return false;
  if (protocol === 'gemini')
    return (
      result.modelVersion === model &&
      result.candidates?.length === 1 &&
      result.candidates[0].finishReason === 'STOP'
    );
  if (result?.model !== model) return false;
  if (protocol === 'anthropic')
    return result.type === 'message' && ['end_turn', 'stop_sequence'].includes(result.stop_reason);
  if (protocol === 'chat')
    return result.choices?.length === 1 && result.choices[0].finish_reason === 'stop';
  return result.status === 'completed';
}
