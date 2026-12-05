export const PROVIDER_PRESETS = [
  {
    id: 'relay-auto',
    name: '通用中转站（智能自动切换，推荐）',
    protocol: 'openai-auto',
    baseUrl: 'https://your-relay-domain.com/v1',
    authMode: 'auto',
    hint: '推荐首选：自动识别中转站模型支持的通道（标准生图 / 对话生图 / 新版统一接口 / Gemini 原生），不通时合规提示',
  },
  {
    id: 'meta-api',
    name: '元衡 API (Meta-API)',
    protocol: 'openai-auto',
    baseUrl: 'https://meta-api.vip/v1',
    authMode: 'auto',
    hint: '官方服务地址为 https://meta-api.vip/v1（切勿填 docs.meta-api.com）；自动读取每个模型声明的可用通道',
  },
  {
    id: 'relay-openai',
    name: '通用中转站（固定标准生图）',
    protocol: 'openai-images',
    baseUrl: 'https://your-relay-domain.com/v1',
    authMode: 'auto',
    hint: '适合大多数 NewAPI / OneAPI 中转站上的 Flux、DALL-E、GPT-Image、Seedream、Qwen-Image 等模型',
  },
  {
    id: 'relay-chat',
    name: '通用中转站（固定对话生图）',
    protocol: 'openai-chat',
    baseUrl: 'https://your-relay-domain.com/v1',
    authMode: 'auto',
    hint: '适合中转站上走聊天接口画图的模型（例如 Nano Banana、Gemini Image、GPT-4o-Image）',
  },
  {
    id: 'openai',
    name: 'OpenAI 官方',
    protocol: 'openai-images',
    baseUrl: 'https://api.openai.com/v1',
    authMode: 'bearer',
    hint: '支持 gpt-image-1、dall-e-3、dall-e-2',
  },
  {
    id: 'gemini',
    name: 'Google Gemini 原生生图',
    protocol: 'gemini-generate',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authMode: 'auto',
    hint: '支持 gemini-2.5-flash-image、gemini-3-pro-image-preview 等原生文生图与改图',
  },
  {
    id: 'imagen',
    name: 'Google Imagen 原生接口',
    protocol: 'gemini-imagen',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authMode: 'auto',
    hint: '支持 imagen-3.0 / imagen-4.0 系列文生图',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 (SiliconFlow)',
    protocol: 'openai-images',
    baseUrl: 'https://api.siliconflow.cn/v1',
    authMode: 'bearer',
    hint: '支持 Kwai-Kolors、Qwen-Image、FLUX 等国产与开源模型',
  },
  {
    id: 'ark',
    name: '火山方舟 (Seedream 即梦)',
    protocol: 'openai-images',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    authMode: 'bearer',
    hint: '支持 doubao-seedream 系列生图模型',
  },
  {
    id: 'xai',
    name: 'xAI (Grok Image)',
    protocol: 'openai-images',
    baseUrl: 'https://api.x.ai/v1',
    authMode: 'bearer',
    hint: '支持 grok-2-image / grok-imagine 系列生图模型',
  },
];

const IMAGE_MODEL_KEYWORDS = [
  'image',
  'dall-e',
  'dalle',
  'gpt-image',
  'imagen',
  'flux',
  'stable-diffusion',
  'sdxl',
  'sd3',
  'sd-3',
  'midjourney',
  'mj',
  'seedream',
  'kolors',
  'wanx',
  'qwen-image',
  'nano-banana',
  'banana',
  'ideogram',
  'recraft',
  'cogview',
  'hidream',
  'hunyuan-image',
  'playground',
  'auraflow',
  'janus',
  '4o-image',
];

export function normalizeBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请先填写接口地址（Base URL）。');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`接口地址格式无效：${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('接口地址必须以 http:// 或 https:// 开头。');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'docs.meta-api.com' || host === 'docs.meta-api.vip') {
    throw new Error('你填写的是文档网址，不能用来画图；请改填接口地址：https://meta-api.vip/v1');
  }
  return trimmed;
}

export function buildEndpointUrl(baseUrl, suffix, protocol = 'openai-images') {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const cleanSuffix = suffix.startsWith('/') ? suffix : `/${suffix}`;
  const isGemini = protocol === 'gemini-generate' || protocol === 'gemini-imagen';

  const parsed = new URL(cleanBase);
  const pathname = parsed.pathname.replace(/\/+$/, '');

  if (isGemini) {
    // If the user configured an OpenAI /v1 base URL (like https://meta-api.vip/v1) and we route to Gemini native,
    // swap trailing /v1 -> /v1beta cleanly; preserve existing /v1beta or /v1alpha.
    if (/\/v1$/i.test(pathname)) {
      const stripped = cleanBase.replace(/\/v1$/i, '');
      return `${stripped}/v1beta${cleanSuffix}`;
    }
    const hasGeminiVer = /\/v\d+(?:alpha|beta)$/i.test(pathname);
    const prefix = hasGeminiVer ? '' : '/v1beta';
    return `${cleanBase}${prefix}${cleanSuffix}`;
  }

  // OpenAI-compatible: preserve /v1, /v2, /v3, /api/v3, etc. if already present
  const hasApiVersion = /\/(?:v\d+|api\/v\d+)$/i.test(pathname);
  const prefix = hasApiVersion ? '' : '/v1';
  return `${cleanBase}${prefix}${cleanSuffix}`;
}

export function buildAuthHeaders({ protocol, apiKey, authMode = 'auto', customHeaders = {} }) {
  const headers = {
    ...(customHeaders && typeof customHeaders === 'object' ? customHeaders : {}),
  };
  const key = String(apiKey || '').trim();
  const isGemini = protocol === 'gemini-generate' || protocol === 'gemini-imagen';

  if (key) {
    if (authMode === 'x-goog-api-key' || (authMode === 'auto' && isGemini)) {
      if (!headers['x-goog-api-key']) headers['x-goog-api-key'] = key;
    } else if (authMode === 'bearer' || authMode === 'auto') {
      if (!headers.Authorization && !headers.authorization) {
        headers.Authorization = `Bearer ${key}`;
      }
    }
  }
  return headers;
}

export function appendQueryKeyIfNeeded(url, { apiKey, authMode = 'auto' }) {
  if (authMode !== 'query-key' || !apiKey) return url;
  const u = new URL(url);
  u.searchParams.set('key', apiKey);
  return u.toString();
}

export function isLikelyImageModel(modelId, meta = {}) {
  const id = String(modelId || '').toLowerCase();
  if (!id) return false;
  if (Array.isArray(meta.supportedGenerationMethods)) {
    const methods = meta.supportedGenerationMethods.map((m) => String(m).toLowerCase());
    if (methods.includes('predict')) return true;
  }
  if (IMAGE_MODEL_KEYWORDS.some((kw) => id.includes(kw))) {
    return true;
  }
  return false;
}

export function normalizeSupportedEndpoints(rawEndpoints) {
  if (!Array.isArray(rawEndpoints)) return [];
  const mapped = [];
  const seen = new Set();
  const add = (val) => {
    if (val && !seen.has(val)) {
      seen.add(val);
      mapped.push(val);
    }
  };
  for (const item of rawEndpoints) {
    const token = String(item || '').trim().toLowerCase();
    if (!token) continue;
    if (token === 'openai-response' || token === 'openai-responses' || token === 'openai responses' || token === 'responses') {
      add('openai-responses');
    } else if (token === 'openai-chat' || token === 'openai chat completions' || token === 'chat' || token === 'chat-completions') {
      add('openai-chat');
    } else if (token === 'openai' || token === 'openai-images' || token === 'openai images' || token === 'images' || token === 'image-generation') {
      add('openai-images');
    } else if (token === 'gemini' || token === 'google gemini' || token === 'google-gemini') {
      add('gemini-generate');
    } else if (token === 'imagen' || token === 'google imagen') {
      add('gemini-imagen');
    }
  }
  return mapped;
}

export function parseModelsResponse(payload, protocol = 'openai-images') {
  const rawItems = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.models)
        ? payload.models
        : [];

  const seen = new Set();
  const items = [];

  for (const entry of rawItems) {
    if (!entry) continue;
    const rawId = typeof entry === 'string'
      ? entry
      : entry.id || entry.name || entry.model || '';
    let id = String(rawId || '').trim();
    if (!id) continue;

    // Gemini /models returns names like "models/gemini-2.5-flash-image"
    if (id.startsWith('models/')) {
      id = id.slice('models/'.length);
    }
    if (seen.has(id)) continue;
    seen.add(id);

    const displayName = typeof entry === 'object' && entry.displayName
      ? String(entry.displayName).trim()
      : id;
    const endpoints = typeof entry === 'object'
      ? normalizeSupportedEndpoints(entry.supported_endpoint_types || entry.supportedEndpointTypes)
      : [];

    items.push({
      id,
      label: displayName && displayName !== id ? `${id} (${displayName})` : id,
      likelyImage: isLikelyImageModel(id, typeof entry === 'object' ? entry : {}),
      ...(endpoints.length > 0 ? { endpoints } : {}),
    });
  }

  items.sort((a, b) => {
    if (a.likelyImage !== b.likelyImage) return a.likelyImage ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  return items;
}

export async function fetchModelsFromProvider(profile, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const protocol = profile?.protocol || 'openai-images';
  const baseUrl = normalizeBaseUrl(profile?.baseUrl);
  const apiKey = String(profile?.apiKey || '').trim();
  const authMode = profile?.authMode || 'auto';
  const customHeaders = profile?.customHeaders || {};

  if (!apiKey) {
    throw new Error('请先填写 API Key 再获取模型列表。');
  }

  const rawUrl = buildEndpointUrl(baseUrl, '/models', protocol);
  const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });
  const headers = buildAuthHeaders({ protocol, apiKey, authMode, customHeaders });

  const res = await fetchImpl(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}

  if (!res.ok) {
    const reqId = res.headers?.get?.('x-oneapi-request-id') || res.headers?.get?.('x-request-id') || '';
    const detail = json?.error?.message || json?.message || text.slice(0, 240) || `HTTP ${res.status}`;
    const suffix = reqId ? ` [请求编号: ${reqId}]` : '';
    throw new Error(`获取模型列表失败 (${res.status})：${detail}${suffix}`);
  }

  const models = parseModelsResponse(json, protocol);
  if (models.length === 0) {
    throw new Error('接口已连通，但返回的模型列表为空；你可以直接在下方手动填写模型名。');
  }

  return {
    ok: true,
    url: rawUrl,
    models,
    imageModelCount: models.filter((m) => m.likelyImage).length,
    fetchedAt: new Date().toISOString(),
  };
}
