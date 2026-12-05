import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(__dirname, '..');
export const PLUGIN_ID = 'antigravity-dock-plugins-community.agy-custom-image';
export const NATIVE_PLUGIN_DIR_NAME = 'agy-custom-image';
export const DEFAULT_HEALTH_PORT = 12536;

export const VALID_PROTOCOLS = new Set([
  'openai-auto',
  'openai-images',
  'openai-chat',
  'openai-responses',
  'gemini-generate',
  'gemini-imagen',
]);

export const VALID_ASPECT_RATIOS = new Set([
  'auto',
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '2:1',
  '1:2',
]);

export const VALID_QUALITIES = new Set(['auto', 'low', 'medium', 'high', 'standard', 'hd']);
export const VALID_MODERATIONS = new Set(['auto', 'low', 'high']);
export const VALID_CHANNELS = new Set(['custom', 'builtin']);

export const VALID_AUTH_MODES = new Set([
  'auto',
  'bearer',
  'x-goog-api-key',
  'query-key',
]);

export function resolveDataDir(pluginRoot = PLUGIN_ROOT) {
  const envDir = process.env.AGY_CUSTOM_IMAGE_DATA_DIR;
  if (envDir && envDir.trim()) {
    return path.resolve(envDir.trim());
  }
  const parentName = path.basename(path.dirname(pluginRoot)).toLowerCase();
  const baseName = path.basename(pluginRoot);
  if (parentName === 'plugins') {
    return path.join(path.dirname(path.dirname(pluginRoot)), 'plugin-data', baseName);
  }
  return path.join(pluginRoot, 'data');
}

export function resolveNativePluginDir() {
  const envDir = process.env.AGY_CUSTOM_IMAGE_NATIVE_DIR;
  if (envDir && envDir.trim()) {
    return path.resolve(envDir.trim());
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', NATIVE_PLUGIN_DIR_NAME);
}

export function resolveSettingsPath(pluginRoot = PLUGIN_ROOT) {
  const envPath = process.env.AGY_CUSTOM_IMAGE_SETTINGS_PATH;
  if (envPath && envPath.trim()) {
    return path.resolve(envPath.trim());
  }
  return path.join(pluginRoot, 'settings.json');
}

export function createDefaultProfile() {
  return {
    id: 'default-relay',
    name: '默认中转站 / OpenAI 接口',
    presetId: 'relay-auto',
    protocol: 'openai-auto',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    authMode: 'auto',
    customHeaders: {},
    models: [],
    defaultModel: 'gpt-image-1',
    lastFetchedAt: '',
  };
}

export const DEFAULT_SETTINGS = {
  enabled: true,
  interceptBuiltinImageGen: true,
  showChatModelSwitcher: true,
  activeChannel: 'custom',
  defaultProfileId: 'default-relay',
  defaultModel: 'gpt-image-1',
  defaultAspectRatio: 'auto',
  defaultSize: 'auto',
  defaultQuality: 'auto',
  defaultModeration: 'auto',
  defaultOutputDir: '',
  requestTimeoutMs: 180000,
  localBridgeKey: '',
  profiles: [createDefaultProfile()],
};

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath, data, { mode = 0o600 } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode });
    fs.renameSync(tmp, filePath);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {}
  }
}

function normalizeCustomHeaders(rawHeaders) {
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    return {};
  }
  const clean = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    const key = String(k || '').trim();
    if (!key || /[\r\n]/.test(key)) continue;
    const val = String(v ?? '').trim();
    if (!val || /[\r\n]/.test(val)) continue;
    clean[key] = val;
  }
  return clean;
}

function normalizeModelList(rawModels) {
  if (!Array.isArray(rawModels)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawModels) {
    const id = typeof item === 'string' ? item.trim() : String(item?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const endpoints = Array.isArray(item?.endpoints)
      ? Array.from(new Set(item.endpoints.map((e) => String(e || '').trim()).filter(Boolean)))
      : [];
    out.push({
      id,
      label: typeof item === 'object' && item?.label ? String(item.label).trim() : id,
      likelyImage: typeof item === 'object' ? Boolean(item?.likelyImage) : false,
      ...(endpoints.length > 0 ? { endpoints } : {}),
    });
  }
  return out;
}

export function normalizeProfile(raw, index = 0) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const id = String(src.id || `profile-${index + 1}`).trim() || `profile-${index + 1}`;
  const protocol = VALID_PROTOCOLS.has(src.protocol) ? src.protocol : 'openai-images';
  const authMode = VALID_AUTH_MODES.has(src.authMode) ? src.authMode : 'auto';
  return {
    id,
    name: String(src.name || `接口配置 ${index + 1}`).trim(),
    presetId: String(src.presetId || 'custom').trim(),
    protocol,
    baseUrl: String(src.baseUrl || '').trim(),
    apiKey: String(src.apiKey || '').trim(),
    authMode,
    customHeaders: normalizeCustomHeaders(src.customHeaders),
    models: normalizeModelList(src.models),
    defaultModel: String(src.defaultModel || '').trim(),
    lastFetchedAt: String(src.lastFetchedAt || '').trim(),
  };
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawProfiles = Array.isArray(src.profiles) && src.profiles.length > 0
    ? src.profiles
    : [createDefaultProfile()];

  const seenIds = new Set();
  const profiles = [];
  rawProfiles.forEach((p, idx) => {
    const norm = normalizeProfile(p, idx);
    let uniqueId = norm.id;
    let suffix = 2;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${norm.id}-${suffix}`;
      suffix += 1;
    }
    seenIds.add(uniqueId);
    norm.id = uniqueId;
    profiles.push(norm);
  });

  const requestedDefaultProfile = String(src.defaultProfileId || '').trim();
  const activeProfile = profiles.find((p) => p.id === requestedDefaultProfile) || profiles[0];

  const timeoutParsed = Number.parseInt(src.requestTimeoutMs, 10);
  const requestTimeoutMs = Number.isNaN(timeoutParsed)
    ? DEFAULT_SETTINGS.requestTimeoutMs
    : Math.max(10000, Math.min(360000, timeoutParsed));

  const defaultModel = String(src.defaultModel || activeProfile.defaultModel || '').trim();

  const defaultAspectRatio = VALID_ASPECT_RATIOS.has(String(src.defaultAspectRatio || '').trim())
    ? String(src.defaultAspectRatio).trim()
    : 'auto';

  const defaultQuality = VALID_QUALITIES.has(String(src.defaultQuality || '').trim().toLowerCase())
    ? String(src.defaultQuality).trim().toLowerCase()
    : 'auto';
  const defaultModeration = VALID_MODERATIONS.has(String(src.defaultModeration || '').trim().toLowerCase())
    ? String(src.defaultModeration).trim().toLowerCase()
    : 'auto';
  const activeChannel = VALID_CHANNELS.has(String(src.activeChannel || '').trim().toLowerCase())
    ? String(src.activeChannel).trim().toLowerCase()
    : 'custom';

  return {
    enabled: src.enabled === undefined ? true : Boolean(src.enabled),
    interceptBuiltinImageGen: src.interceptBuiltinImageGen === undefined
      ? true
      : Boolean(src.interceptBuiltinImageGen),
    showChatModelSwitcher: src.showChatModelSwitcher === undefined
      ? true
      : Boolean(src.showChatModelSwitcher),
    activeChannel,
    defaultProfileId: activeProfile.id,
    defaultModel,
    defaultAspectRatio,
    defaultSize: String(src.defaultSize || 'auto').trim() || 'auto',
    defaultQuality,
    defaultModeration,
    defaultOutputDir: String(src.defaultOutputDir || '').trim(),
    requestTimeoutMs,
    localBridgeKey: typeof src.localBridgeKey === 'string' ? src.localBridgeKey.trim() : '',
    profiles,
  };
}

export function loadSettings(settingsPath = resolveSettingsPath()) {
  return normalizeSettings(readJsonSafe(settingsPath, {}));
}

export function ensureLocalBridgeKey(settingsPath = resolveSettingsPath()) {
  const existing = readJsonSafe(settingsPath, {});
  const norm = normalizeSettings(existing);
  if (!norm.localBridgeKey) {
    norm.localBridgeKey = crypto.randomBytes(24).toString('hex');
    writeJsonAtomic(settingsPath, norm);
  }
  return norm;
}

export function resolveActiveConfig(settings, overrides = {}) {
  const norm = normalizeSettings(settings);
  const requestedProfileId = String(overrides.profileId || '').trim();
  const profile = requestedProfileId
    ? norm.profiles.find((p) => p.id === requestedProfileId || p.name === requestedProfileId)
    : norm.profiles.find((p) => p.id === norm.defaultProfileId) || norm.profiles[0];

  if (!profile) {
    throw new Error(`找不到指定的接口配置：${requestedProfileId}`);
  }

  const requestedModel = String(overrides.model || '').trim();
  const model = requestedModel || profile.defaultModel || norm.defaultModel || '';
  if (!model) {
    throw new Error(`配置「${profile.name}」尚未设置默认生图模型，请先在插件设置页选择或填写默认模型。`);
  }

  return {
    settings: norm,
    profile,
    model,
  };
}

export function maskSecret(secret) {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '***';
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export function sanitizeSettingsForAgent(settings) {
  const norm = normalizeSettings(settings);
  return {
    enabled: norm.enabled,
    interceptBuiltinImageGen: norm.interceptBuiltinImageGen,
    showChatModelSwitcher: norm.showChatModelSwitcher,
    activeChannel: norm.activeChannel,
    defaultProfileId: norm.defaultProfileId,
    defaultModel: norm.defaultModel,
    defaultAspectRatio: norm.defaultAspectRatio,
    defaultSize: norm.defaultSize,
    defaultQuality: norm.defaultQuality,
    defaultModeration: norm.defaultModeration,
    defaultOutputDir: norm.defaultOutputDir,
    profiles: norm.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      presetId: p.presetId,
      protocol: p.protocol,
      hasApiKey: Boolean(p.apiKey),
      defaultModel: p.defaultModel,
      modelCount: p.models.length,
      models: p.models.map((m) => ({
        id: m.id,
        likelyImage: Boolean(m.likelyImage),
      })),
      lastFetchedAt: p.lastFetchedAt,
    })),
  };
}
