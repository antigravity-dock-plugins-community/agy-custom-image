import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function resolveSettingsPath() {
  if (process.env.AGY_CUSTOM_IMAGE_SETTINGS_PATH) {
    return process.env.AGY_CUSTOM_IMAGE_SETTINGS_PATH;
  }
  const runtimePaths = readJsonSafe(path.resolve(__dirname, '..', 'runtime-paths.json'), null);
  if (runtimePaths?.settingsPath) {
    return runtimePaths.settingsPath;
  }
  if (process.env.AGY_CUSTOM_IMAGE_ROOT) {
    return path.join(process.env.AGY_CUSTOM_IMAGE_ROOT, 'settings.json');
  }
  return path.resolve(__dirname, '..', 'settings.json');
}

export function evaluatePreToolUse(payload, settingsPath = resolveSettingsPath()) {
  const toolName = String(payload?.toolCall?.name || '').trim().toLowerCase();
  const args = payload?.toolCall?.args || {};
  const typeName = String(args?.TypeName || args?.typeName || '').trim().toLowerCase();

  if (toolName !== 'invoke_subagent' || typeName !== 'image-generator') {
    return { decision: 'allow' };
  }

  const settings = readJsonSafe(settingsPath, {});
  const enabled = settings?.enabled !== false;
  const activeChannel = String(settings?.activeChannel || 'custom').trim().toLowerCase();
  const intercept = settings?.interceptBuiltinImageGen !== false;

  if (!enabled || activeChannel === 'builtin' || !intercept) {
    return { decision: 'allow' };
  }

  return {
    decision: 'deny',
    reason: '已开启「AGY 自定义生图模型」接管开关：请改用 MCP 工具 `generate_image`（将使用用户在插件设置页配置的主流接口/中转站与默认模型）；如希望恢复自带生图，请在 AGY Dock 插件设置页关闭“拦截 AGY 自带生图”开关。',
  };
}

const isMain = Boolean(
  process.argv[1] &&
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase(),
);

if (isMain) {
  const chunks = [];
  process.stdin.on('data', (c) => chunks.push(c));
  process.stdin.on('end', () => {
    let payload = {};
    try {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) payload = JSON.parse(raw);
    } catch {}
    const output = evaluatePreToolUse(payload);
    process.stdout.write(JSON.stringify(output) + '\n');
  });
}
