import { normalizeSettings } from './settings-store.mjs';

const VENDOR_DEFS = [
  { id: 'openai', name: 'OpenAI', priority: 10 },
  { id: 'google', name: 'Google', priority: 20 },
  { id: 'flux', name: 'Flux / 黑森林', priority: 30 },
  { id: 'bytedance', name: '字节跳动', priority: 40 },
  { id: 'alibaba', name: '阿里 / 通义', priority: 50 },
  { id: 'xai', name: 'xAI / Grok', priority: 60 },
  { id: 'midjourney', name: 'Midjourney', priority: 70 },
  { id: 'ideogram', name: 'Ideogram / 设计', priority: 80 },
  { id: 'tencent', name: '腾讯混元', priority: 85 },
  { id: 'zhipu', name: '智谱 / 可灵', priority: 88 },
  { id: 'anthropic', name: 'Anthropic', priority: 90 },
  { id: 'deepseek', name: 'DeepSeek', priority: 92 },
  { id: 'stability', name: 'Stability AI', priority: 94 },
  { id: 'other', name: '其他厂商', priority: 999 },
];

const VENDOR_MAP = new Map(VENDOR_DEFS.map((v) => [v.id, v]));

const PREFIX_VENDOR_ALIASES = [
  [/^(?:openai|azure-openai)$/i, 'openai'],
  [/^(?:google|gemini|vertex|google-deepmind)$/i, 'google'],
  [/^(?:black-forest-labs|bfl|flux)$/i, 'flux'],
  [/^(?:bytedance|doubao|volcengine|ark|seedream)$/i, 'bytedance'],
  [/^(?:alibaba|aliyun|qwen|tongyi|wanx|dashscope)$/i, 'alibaba'],
  [/^(?:x-ai|xai|grok)$/i, 'xai'],
  [/^(?:midjourney|mj)$/i, 'midjourney'],
  [/^(?:ideogram|recraft)$/i, 'ideogram'],
  [/^(?:tencent|hunyuan)$/i, 'tencent'],
  [/^(?:zhipu|zai|kling|kwai|kolors)$/i, 'zhipu'],
  [/^(?:anthropic|claude)$/i, 'anthropic'],
  [/^(?:deepseek)$/i, 'deepseek'],
  [/^(?:stability|stabilityai)$/i, 'stability'],
];

/**
 * Classify a model ID into a clean vendor group for hover-submenu browsing.
 */
export function classifyModelVendor(modelId) {
  const raw = String(modelId || '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('/')) {
    const prefix = lower.split('/')[0].trim();
    for (const [re, vendorId] of PREFIX_VENDOR_ALIASES) {
      if (re.test(prefix)) {
        return VENDOR_MAP.get(vendorId);
      }
    }
  }

  const tail = lower.includes('/') ? lower.slice(lower.indexOf('/') + 1) : lower;

  if (
    /^(?:gpt-|chatgpt|dall-e|dalle|sora|o[134](?:-|$)|text-embedding|whisper|tts-)/.test(tail) ||
    tail.includes('gpt-image') ||
    tail.includes('dall-e')
  ) {
    return VENDOR_MAP.get('openai');
  }
  if (
    tail.includes('gemini') ||
    tail.includes('imagen') ||
    tail.includes('nano-banana') ||
    tail.includes('nanobanana') ||
    tail.includes('veo') ||
    tail.includes('gemma')
  ) {
    return VENDOR_MAP.get('google');
  }
  if (tail.includes('flux') || tail.includes('kontext')) {
    return VENDOR_MAP.get('flux');
  }
  if (
    tail.includes('seedream') ||
    tail.includes('doubao') ||
    tail.includes('jimeng') ||
    tail.includes('seedance')
  ) {
    return VENDOR_MAP.get('bytedance');
  }
  if (
    tail.includes('qwen') ||
    tail.includes('wanx') ||
    /(?:^|[-_])wan[-_0-9]/.test(tail)
  ) {
    return VENDOR_MAP.get('alibaba');
  }
  if (tail.includes('grok')) {
    return VENDOR_MAP.get('xai');
  }
  if (tail.includes('midjourney') || /^mj[-_0-9]/.test(tail)) {
    return VENDOR_MAP.get('midjourney');
  }
  if (tail.includes('ideogram') || tail.includes('recraft')) {
    return VENDOR_MAP.get('ideogram');
  }
  if (tail.includes('hunyuan')) {
    return VENDOR_MAP.get('tencent');
  }
  if (tail.includes('cogview') || tail.includes('glm') || /(?:^|[-_/.])kling(?:[-_/.0-9]|$)/.test(tail) || tail.includes('kolors')) {
    return VENDOR_MAP.get('zhipu');
  }
  if (tail.includes('claude')) {
    return VENDOR_MAP.get('anthropic');
  }
  if (tail.includes('deepseek')) {
    return VENDOR_MAP.get('deepseek');
  }
  if (tail.includes('stable-diffusion') || /(?:^|[-_])sd(?:xl|3|1\.5)?(?:[-_]|$)/.test(tail)) {
    return VENDOR_MAP.get('stability');
  }

  return VENDOR_MAP.get('other');
}

export function isQualityDrivenImageModel(modelId) {
  const lower = String(modelId || '').toLowerCase();
  return (
    lower.includes('gpt-image') ||
    lower.includes('chatgpt-image') ||
    lower.includes('dall-e') ||
    lower.includes('dalle')
  );
}

export function normalizeSliderQualityValue(quality) {
  const q = String(quality || '').trim().toLowerCase();
  if (q === 'hd') return 'high';
  if (q === 'standard') return 'medium';
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  return 'auto';
}

export function normalizeSliderSizeValue(size) {
  const s = String(size || '').trim().toUpperCase();
  if (s === '1K' || s === '2K' || s === '4K') return s;
  return 'auto';
}

export function resolveSliderDescriptor(settings) {
  const norm = normalizeSettings(settings);
  const qualityValue = normalizeSliderQualityValue(norm.defaultQuality);
  const sizeValue = normalizeSliderSizeValue(norm.defaultSize);
  const sizeCustom = sizeValue === 'auto' && norm.defaultSize && norm.defaultSize.toLowerCase() !== 'auto'
    ? norm.defaultSize
    : '';

  const qualitySpec = {
    kind: 'quality',
    title: '生成质量',
    value: qualityValue,
    steps: [
      { value: 'auto', label: '自动' },
      { value: 'low', label: '低' },
      { value: 'medium', label: '中' },
      { value: 'high', label: '高' },
    ],
  };

  const sizeSpec = {
    kind: 'size',
    title: '清晰度档位',
    value: sizeValue,
    customLabel: sizeCustom,
    steps: [
      { value: 'auto', label: sizeCustom ? sizeCustom : '自动' },
      { value: '1K', label: '1K' },
      { value: '2K', label: '2K' },
      { value: '4K', label: '4K' },
    ],
  };

  if (norm.activeChannel === 'builtin') {
    return {
      recommendedKind: 'builtin',
      disabled: true,
      note: 'AGY 自带 Nano Banana 2.1 由内置通道自动调控参数',
      quality: qualitySpec,
      size: sizeSpec,
    };
  }

  return {
    recommendedKind: isQualityDrivenImageModel(norm.defaultModel) ? 'quality' : 'size',
    disabled: false,
    note: '',
    quality: qualitySpec,
    size: sizeSpec,
  };
}

export function isImageCatalogEntry(entry) {
  if (!entry) return false;
  if (entry.likelyImage) return true;
  if (Array.isArray(entry.endpoints)) {
    return entry.endpoints.includes('openai-images') || entry.endpoints.includes('gemini-imagen');
  }
  return false;
}

/**
 * Group fetched image models from configured profiles by vendor.
 * Excludes text/language-only models and placeholder entries outside the fetched API list.
 */
export function buildVendorCatalog(settings) {
  const norm = normalizeSettings(settings);
  const buckets = new Map();
  let totalModels = 0;
  let imageModelCount = 0;

  for (const profile of norm.profiles) {
    const entries = [];
    const seenInProfile = new Set();

    for (const m of profile.models) {
      if (!m?.id || seenInProfile.has(m.id)) continue;
      const isActiveCustom =
        norm.activeChannel === 'custom' &&
        profile.id === norm.defaultProfileId &&
        m.id === norm.defaultModel;
      if (!isImageCatalogEntry(m) && !isActiveCustom) continue;
      seenInProfile.add(m.id);
      entries.push({
        id: m.id,
        label: m.label || m.id,
        likelyImage: Boolean(m.likelyImage || isImageCatalogEntry(m)),
        endpoints: Array.isArray(m.endpoints) ? m.endpoints : [],
      });
    }

    // Only use configured default model fallback when this profile hasn't fetched a model list yet
    // or when it's the currently active selected custom model.
    const activeFallback = profile.id === norm.defaultProfileId
      ? (norm.defaultModel || profile.defaultModel)
      : (profile.models.length === 0 ? profile.defaultModel : '');
    if (
      activeFallback &&
      !seenInProfile.has(activeFallback) &&
      (profile.models.length === 0 || (profile.id === norm.defaultProfileId && activeFallback === norm.defaultModel))
    ) {
      seenInProfile.add(activeFallback);
      entries.unshift({
        id: activeFallback,
        label: activeFallback,
        likelyImage: true,
        endpoints: [],
      });
    }

    for (const entry of entries) {
      const vendor = classifyModelVendor(entry.id);
      if (!buckets.has(vendor.id)) {
        buckets.set(vendor.id, {
          id: vendor.id,
          name: vendor.name,
          priority: vendor.priority,
          hasActive: false,
          imageCount: 0,
          models: [],
        });
      }
      const bucket = buckets.get(vendor.id);
      const isSelected =
        norm.activeChannel === 'custom' &&
        profile.id === norm.defaultProfileId &&
        entry.id === norm.defaultModel;

      if (isSelected) bucket.hasActive = true;
      if (entry.likelyImage) {
        bucket.imageCount += 1;
        imageModelCount += 1;
      }
      totalModels += 1;

      bucket.models.push({
        id: entry.id,
        label: entry.label,
        vendorId: vendor.id,
        profileId: profile.id,
        profileName: profile.name,
        likelyImage: entry.likelyImage,
        selected: isSelected,
      });
    }
  }

  const vendorGroups = Array.from(buckets.values())
    .sort((a, b) => {
      const aOther = a.id === 'other' ? 1 : 0;
      const bOther = b.id === 'other' ? 1 : 0;
      const aHasImg = a.imageCount > 0 ? 0 : 1;
      const bHasImg = b.imageCount > 0 ? 0 : 1;
      if (aHasImg !== bHasImg) return aHasImg - bHasImg;
      if (aOther !== bOther) return aOther - bOther;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.name.localeCompare(b.name, 'zh-CN');
    })
    .map((group) => {
      group.models.sort((a, b) => {
        if (a.selected !== b.selected) return a.selected ? -1 : 1;
        if (a.likelyImage !== b.likelyImage) return a.likelyImage ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
      return {
        id: group.id,
        name: group.name,
        hasActive: group.hasActive,
        imageCount: group.imageCount,
        totalCount: group.models.length,
        models: group.models,
      };
    });

  return {
    vendorGroups,
    totalModels,
    imageModelCount,
  };
}

export function formatShortModelLabel(settings) {
  const norm = normalizeSettings(settings);
  if (norm.activeChannel === 'builtin') {
    return 'Nano Banana 2.1';
  }
  const raw = String(norm.defaultModel || '').trim();
  if (!raw) return '未选生图模型';
  const stripped = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  return stripped;
}

export function buildChatSwitcherSnapshot(settings) {
  const norm = normalizeSettings(settings);
  const catalog = buildVendorCatalog(norm);
  const activeProfile = norm.profiles.find((p) => p.id === norm.defaultProfileId) || norm.profiles[0];

  return {
    enabled: norm.enabled,
    showChatModelSwitcher: norm.showChatModelSwitcher,
    activeChannel: norm.activeChannel,
    defaultProfileId: norm.defaultProfileId,
    activeProfileName: activeProfile?.name || '',
    defaultModel: norm.defaultModel,
    activeVendorId: norm.activeChannel === 'builtin' ? 'google' : classifyModelVendor(norm.defaultModel).id,
    shortLabel: formatShortModelLabel(norm),
    defaultQuality: norm.defaultQuality,
    defaultSize: norm.defaultSize,
    defaultAspectRatio: norm.defaultAspectRatio,
    defaultModeration: norm.defaultModeration,
    profileCount: norm.profiles.length,
    slider: resolveSliderDescriptor(norm),
    vendorGroups: catalog.vendorGroups,
    totalModels: catalog.totalModels,
    imageModelCount: catalog.imageModelCount,
  };
}
