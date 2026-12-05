import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpUiBridge } from './lib/cdp-bridge.mjs';
import { generateImagesWithProfile } from './lib/image-client.mjs';
import { buildChatSwitcherSnapshot } from './lib/model-vendors.mjs';
import { fetchModelsFromProvider } from './lib/providers.mjs';
import {
  DEFAULT_HEALTH_PORT,
  PLUGIN_ID,
  VALID_ASPECT_RATIOS,
  VALID_QUALITIES,
  ensureLocalBridgeKey,
  loadSettings,
  normalizeProfile,
  normalizeSettings,
  readJsonSafe,
  resolveDataDir,
  resolveNativePluginDir,
  resolveSettingsPath,
  writeJsonAtomic,
} from './lib/settings-store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = __dirname;
const MANIFEST_PATH = path.join(PLUGIN_ROOT, 'agy-plugin.json');
const PID_FILE_PATH = process.env.AGY_CUSTOM_IMAGE_PID_PATH || path.join(PLUGIN_ROOT, 'plugin.pid.json');
const MANAGED_MARKER = '.agy-dock-managed.json';

function logInfo(msg) {
  console.log(`${new Date().toISOString()} [${PLUGIN_ID}] [INFO] ${msg}`);
}

function logError(msg) {
  console.error(`${new Date().toISOString()} [${PLUGIN_ID}] [ERROR] ${msg}`);
}

function loadManifest(manifestPath = MANIFEST_PATH) {
  return readJsonSafe(manifestPath, {
    id: PLUGIN_ID,
    version: '1.1.2',
    healthUrl: `http://127.0.0.1:${DEFAULT_HEALTH_PORT}/health`,
  });
}

function resolveRequestedCdpPort() {
  const idx = process.argv.indexOf('--cdp-port');
  const raw = process.env.AGY_CUSTOM_IMAGE_CDP_PORT || (idx >= 0 ? process.argv[idx + 1] : '');
  if (!raw || raw === '{CDP_PORT}') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

export function applyChatUiAction({ settingsPath = resolveSettingsPath(PLUGIN_ROOT), action = {} } = {}) {
  const current = ensureLocalBridgeKey(settingsPath);
  const draft = structuredClone(current);
  const type = String(action?.type || '').trim();
  let changed = false;

  if (type === 'select-builtin') {
    draft.activeChannel = 'builtin';
    changed = true;
  } else if (type === 'select-model') {
    const modelId = String(action?.modelId || '').trim();
    const profileId = String(action?.profileId || '').trim();
    if (modelId) {
      const targetProfile = profileId
        ? draft.profiles.find((p) => p.id === profileId)
        : draft.profiles.find((p) => p.id === draft.defaultProfileId) || draft.profiles[0];
      if (targetProfile) {
        draft.activeChannel = 'custom';
        draft.defaultProfileId = targetProfile.id;
        draft.defaultModel = modelId;
        targetProfile.defaultModel = modelId;
        changed = true;
      }
    }
  } else if (type === 'set-quality') {
    const q = String(action?.value || '').trim().toLowerCase();
    if (VALID_QUALITIES.has(q)) {
      draft.defaultQuality = q;
      changed = true;
    }
  } else if (type === 'set-size') {
    const s = String(action?.value || '').trim();
    if (s) {
      draft.defaultSize = s;
      changed = true;
    }
  } else if (type === 'set-aspect-ratio') {
    const r = String(action?.value || '').trim();
    if (VALID_ASPECT_RATIOS.has(r)) {
      draft.defaultAspectRatio = r;
      changed = true;
    }
  }

  const next = normalizeSettings(draft);
  if (changed) {
    writeJsonAtomic(settingsPath, next);
  }
  return {
    updated: changed,
    settings: next,
    snapshot: buildChatSwitcherSnapshot(next),
  };
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch {
    return false;
  }
}

function readLivePid(pidFilePath = PID_FILE_PATH) {
  const raw = readJsonSafe(pidFilePath, null);
  const pid = Number(raw?.pid || 0);
  return isPidAlive(pid) ? pid : 0;
}

function removeQuiet(filePath) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function copyDirClean(srcDir, dstDir) {
  fs.rmSync(dstDir, { recursive: true, force: true });
  fs.cpSync(srcDir, dstDir, { recursive: true });
}

export function cleanupNativeBundle(nativeDir = resolveNativePluginDir()) {
  const markerPath = path.join(nativeDir, MANAGED_MARKER);
  if (fs.existsSync(markerPath)) {
    fs.rmSync(nativeDir, { recursive: true, force: true });
    return true;
  }
  return false;
}

export function syncNativeBundle({
  pluginRoot = PLUGIN_ROOT,
  nativeDir = resolveNativePluginDir(),
  settingsPath = resolveSettingsPath(pluginRoot),
  dataDir = resolveDataDir(pluginRoot),
  settings = loadSettings(settingsPath),
  manifest = loadManifest(),
} = {}) {
  if (!settings.enabled) {
    const removed = cleanupNativeBundle(nativeDir);
    return { synced: false, removed, nativeDir, settings };
  }

  const nativeSrc = path.join(pluginRoot, 'native');
  fs.mkdirSync(nativeDir, { recursive: true });

  const pluginJsonSrc = path.join(nativeSrc, 'plugin.json');
  if (fs.existsSync(pluginJsonSrc)) {
    fs.copyFileSync(pluginJsonSrc, path.join(nativeDir, 'plugin.json'));
  }

  for (const sub of ['rules', 'skills']) {
    const src = path.join(nativeSrc, sub);
    if (fs.existsSync(src)) {
      copyDirClean(src, path.join(nativeDir, sub));
    }
  }

  const hooksSrc = path.join(pluginRoot, 'hooks', 'pre-tool-use.mjs');
  const hooksDstDir = path.join(nativeDir, 'hooks');
  if (settings.interceptBuiltinImageGen && fs.existsSync(hooksSrc)) {
    fs.mkdirSync(hooksDstDir, { recursive: true });
    fs.copyFileSync(hooksSrc, path.join(hooksDstDir, 'pre-tool-use.mjs'));
    writeJsonAtomic(
      path.join(nativeDir, 'hooks.json'),
      {
        'agy-custom-image': {
          PreToolUse: [
            {
              matcher: 'invoke_subagent',
              hooks: [
                {
                  type: 'command',
                  command: 'node ./hooks/pre-tool-use.mjs',
                  timeout: 5,
                },
              ],
            },
          ],
        },
      },
      { mode: 0o644 },
    );
  } else {
    fs.rmSync(hooksDstDir, { recursive: true, force: true });
    writeJsonAtomic(path.join(nativeDir, 'hooks.json'), { 'agy-custom-image': {} }, { mode: 0o644 });
  }

  writeJsonAtomic(
    path.join(nativeDir, 'runtime-paths.json'),
    {
      pluginRoot,
      settingsPath,
      dataDir,
      updatedAt: new Date().toISOString(),
    },
    { mode: 0o644 },
  );

  const nodeExec = process.execPath || 'node';
  const mcpServerPath = path.join(pluginRoot, 'scripts', 'mcp-server.mjs');
  writeJsonAtomic(
    path.join(nativeDir, 'mcp_config.json'),
    {
      mcpServers: {
        'agy-custom-image': {
          command: nodeExec,
          args: [mcpServerPath],
          env: {
            AGY_CUSTOM_IMAGE_ROOT: pluginRoot,
            AGY_CUSTOM_IMAGE_SETTINGS_PATH: settingsPath,
            AGY_CUSTOM_IMAGE_DATA_DIR: dataDir,
          },
          toolCallTimeoutMs: 180000,
        },
      },
    },
    { mode: 0o644 },
  );

  writeJsonAtomic(
    path.join(nativeDir, MANAGED_MARKER),
    {
      managedBy: manifest.id || PLUGIN_ID,
      version: manifest.version || '1.1.2',
      updatedAt: new Date().toISOString(),
    },
    { mode: 0o644 },
  );

  return { synced: true, removed: false, nativeDir, settings };
}

function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('请求体过大。'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('请求体 JSON 格式无效。'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-AGY-Bridge-Key',
  });
  res.end(body);
}

function getFileSignature(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return 'missing';
  }
}

async function checkAntigravityBridgeRunning() {
  const bridgeUrl = process.env.AGY_BRIDGE_URL;
  const bridgeToken = process.env.AGY_BRIDGE_TOKEN;
  if (!bridgeUrl || !bridgeToken) return true;

  const pluginId = process.env.AGY_PLUGIN_ID || PLUGIN_ID;
  try {
    const res = await fetch(`${bridgeUrl}/v1/antigravity/status`, {
      headers: {
        Authorization: `Bearer ${bridgeToken}`,
        'X-AGY-Plugin-Id': pluginId,
      },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return true;
    const data = await res.json();
    return data?.mainRunning !== false;
  } catch {
    return true;
  }
}

export async function handleStop({
  pidFilePath = PID_FILE_PATH,
  settingsPath = resolveSettingsPath(PLUGIN_ROOT),
  nativeDir = resolveNativePluginDir(),
} = {}) {
  const pidInfo = readJsonSafe(pidFilePath, null);
  const pid = Number(pidInfo?.pid || 0);
  const port = Number(process.env.AGY_CUSTOM_IMAGE_PORT || pidInfo?.port || DEFAULT_HEALTH_PORT);
  const settings = readJsonSafe(settingsPath, {});
  const bridgeKey = typeof settings?.localBridgeKey === 'string' ? settings.localBridgeKey.trim() : '';

  let gracefulStopped = false;
  if (Number.isInteger(port) && port > 0 && port <= 65535 && bridgeKey) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/shutdown`, {
        method: 'POST',
        headers: { 'X-AGY-Bridge-Key': bridgeKey },
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        gracefulStopped = true;
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline && pid && isPidAlive(pid)) {
          await new Promise((r) => setTimeout(r, 80));
        }
      }
    } catch {}
  }

  if (!gracefulStopped) {
    const livePid = isPidAlive(pid) ? pid : 0;
    if (livePid && livePid !== process.pid) {
      try {
        process.kill(livePid, 'SIGTERM');
        logInfo(`Sent SIGTERM to daemon (pid=${livePid}).`);
        const deadline = Date.now() + 4000;
        while (Date.now() < deadline && isPidAlive(livePid)) {
          await new Promise((r) => setTimeout(r, 100));
        }
      } catch (err) {
        logError(`Failed to stop pid=${livePid}: ${err?.message || err}`);
      }
    } else {
      logInfo('No active plugin daemon found.');
    }
  } else {
    logInfo(`Daemon shut down gracefully via /api/shutdown (pid=${pid || 'unknown'}).`);
  }
  removeQuiet(pidFilePath);
  cleanupNativeBundle(nativeDir);
}

export function createPluginHttpServer({
  manifest,
  settingsPath,
  getState,
  getCdpStatus = () => ({ cdpPort: null, attachedPages: 0 }),
  onShutdown = null,
} = {}) {
  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-AGY-Bridge-Key',
        });
        res.end();
        return;
      }

      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'GET' && reqUrl.pathname === '/health') {
        const current = getState();
        const cdp = getCdpStatus();
        sendJson(res, 200, {
          ok: true,
          service: manifest.id || PLUGIN_ID,
          version: manifest.version || '1.1.2',
          mode: 'node-companion',
          cdpPort: cdp.cdpPort,
          attachedPages: cdp.attachedPages,
          synced: current.synced,
          enabled: current.settings.enabled,
          activeChannel: current.settings.activeChannel,
          showChatModelSwitcher: current.settings.showChatModelSwitcher,
          interceptBuiltinImageGen: current.settings.interceptBuiltinImageGen,
          defaultProfileId: current.settings.defaultProfileId,
          defaultModel: current.settings.defaultModel,
          profileCount: current.settings.profiles.length,
        });
        return;
      }

      if (reqUrl.pathname.startsWith('/api/')) {
        const latestSettings = loadSettings(settingsPath);
        const bridgeKey = req.headers['x-agy-bridge-key'];
        if (!latestSettings.localBridgeKey || !safeEqual(bridgeKey, latestSettings.localBridgeKey)) {
          sendJson(res, 401, { ok: false, error: '本地安全校验失败，请刷新插件设置页后重试。' });
          return;
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/shutdown') {
          sendJson(res, 200, { ok: true });
          if (typeof onShutdown === 'function') {
            setTimeout(() => { void onShutdown(); }, 10);
          }
          return;
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/fetch-models') {
          const body = await readJsonBody(req);
          const profile = body?.profile
            ? normalizeProfile(body.profile)
            : latestSettings.profiles.find((p) => p.id === (body?.profileId || latestSettings.defaultProfileId));
          if (!profile) {
            sendJson(res, 400, { ok: false, error: '找不到要拉取模型的接口配置。' });
            return;
          }
          const result = await fetchModelsFromProvider(profile, {
            timeoutMs: Math.min(30000, latestSettings.requestTimeoutMs),
          });
          sendJson(res, 200, result);
          return;
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/test-generate') {
          const body = await readJsonBody(req);
          const profile = body?.profile
            ? normalizeProfile(body.profile)
            : latestSettings.profiles.find((p) => p.id === (body?.profileId || latestSettings.defaultProfileId));
          if (!profile) {
            sendJson(res, 400, { ok: false, error: '找不到要测试的接口配置。' });
            return;
          }
          const model = String(body?.model || profile.defaultModel || latestSettings.defaultModel || '').trim();
          const prompt = String(body?.prompt || '一只戴着墨镜的橘猫，简约扁平插画风格').trim();
          const result = await generateImagesWithProfile({
            profile,
            model,
            prompt,
            count: 1,
            aspectRatio: body?.aspectRatio || latestSettings.defaultAspectRatio || 'auto',
            size: body?.size || latestSettings.defaultSize || 'auto',
            quality: body?.quality || latestSettings.defaultQuality || 'auto',
            moderation: body?.moderation || latestSettings.defaultModeration || 'auto',
            saveToDisk: false,
            timeoutMs: latestSettings.requestTimeoutMs,
          });
          sendJson(res, 200, result);
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
  });
}

export async function startDaemon() {
  const existingPid = readLivePid();
  if (existingPid && existingPid !== process.pid) {
    logInfo(`Daemon already running (pid=${existingPid}); exiting cleanly.`);
    process.exit(0);
  }

  const manifest = loadManifest();
  const settingsPath = resolveSettingsPath(PLUGIN_ROOT);
  const nativeDir = resolveNativePluginDir();
  const dataDir = resolveDataDir(PLUGIN_ROOT);
  const initialSettings = ensureLocalBridgeKey(settingsPath);

  const healthPort = (() => {
    const envPort = Number(process.env.AGY_CUSTOM_IMAGE_PORT || 0);
    if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) return envPort;
    try {
      const u = new URL(manifest.healthUrl || `http://127.0.0.1:${DEFAULT_HEALTH_PORT}/health`);
      return Number(u.port) || DEFAULT_HEALTH_PORT;
    } catch {
      return DEFAULT_HEALTH_PORT;
    }
  })();

  writeJsonAtomic(PID_FILE_PATH, { pid: process.pid, port: healthPort, startedAt: new Date().toISOString() });

  let state = syncNativeBundle({
    pluginRoot: PLUGIN_ROOT,
    nativeDir,
    settingsPath,
    dataDir,
    settings: initialSettings,
    manifest,
  });
  let lastSettingsSig = getFileSignature(settingsPath);
  let shuttingDown = false;
  let cdpBridge = null;

  let pollTimer = null;
  let server = null;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (pollTimer) clearInterval(pollTimer);
    try {
      await cdpBridge?.close();
    } catch (err) {
      logError(`CDP bridge cleanup error: ${err?.message || err}`);
    }
    try {
      cleanupNativeBundle(nativeDir);
    } catch (err) {
      logError(`Cleanup error on shutdown: ${err?.message || err}`);
    }
    removeQuiet(PID_FILE_PATH);
    if (server) {
      server.close(() => process.exit(0));
    }
    setTimeout(() => process.exit(0), 500).unref();
  };

  server = createPluginHttpServer({
    manifest,
    settingsPath,
    getState: () => state,
    getCdpStatus: () => ({
      cdpPort: cdpBridge?.port ?? null,
      attachedPages: cdpBridge?.attachedPages ?? 0,
    }),
    onShutdown: shutdown,
  });

  cdpBridge = new CdpUiBridge({
    requestedPort: resolveRequestedCdpPort(),
    getSnapshot: () => buildChatSwitcherSnapshot(state.settings),
    onAction: async (action) => {
      const res = applyChatUiAction({ settingsPath, action });
      if (res.updated) {
        lastSettingsSig = getFileSignature(settingsPath);
        state = {
          ...state,
          settings: res.settings,
        };
        logInfo(`Chat switcher action "${action?.type}" applied (channel=${res.settings.activeChannel}, model=${res.settings.defaultModel}, quality=${res.settings.defaultQuality}, size=${res.settings.defaultSize}, ratio=${res.settings.defaultAspectRatio}).`);
        await cdpBridge.broadcastState(res.snapshot);
      }
    },
    onLog: logInfo,
    onError: logError,
  });
  cdpBridge.start();

  server.on('error', (err) => {
    logError(`HTTP server error on port ${healthPort}: ${err?.message || err}`);
  });
  server.listen(healthPort, '127.0.0.1', () => {
    logInfo(`HTTP endpoint ready at http://127.0.0.1:${healthPort}/health`);
  });

  pollTimer = setInterval(async () => {
    if (shuttingDown) return;
    const sig = getFileSignature(settingsPath);
    if (sig !== lastSettingsSig) {
      lastSettingsSig = sig;
      try {
        const nextSettings = ensureLocalBridgeKey(settingsPath);
        state = syncNativeBundle({
          pluginRoot: PLUGIN_ROOT,
          nativeDir,
          settingsPath,
          dataDir,
          settings: nextSettings,
          manifest,
        });
        await cdpBridge?.broadcastState(buildChatSwitcherSnapshot(state.settings));
        logInfo(`Reloaded settings and synced native bundle (enabled=${state.settings.enabled}, channel=${state.settings.activeChannel}, defaultModel=${state.settings.defaultModel}).`);
      } catch (err) {
        logError(`Settings reload failed: ${err?.message || err}`);
      }
    }

    const alive = await checkAntigravityBridgeRunning();
    if (!alive) {
      logInfo('Antigravity main process exited; shutting down companion.');
      shutdown();
    }
  }, 3000);

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  logInfo(`Started ${manifest.id} v${manifest.version} (pid=${process.pid}, nativeDir=${nativeDir})`);
}

const isMain = Boolean(
  process.argv[1] &&
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase(),
);

if (isMain) {
  if (process.argv.includes('--stop')) {
    await handleStop();
  } else {
    await startDaemon();
  }
}
