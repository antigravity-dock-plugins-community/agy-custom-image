import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import { applyChatUiAction, createPluginHttpServer, cleanupNativeBundle, syncNativeBundle } from '../index.mjs';
import { evaluatePreToolUse } from '../hooks/pre-tool-use.mjs';
import { isAntigravityChatPageUrl, isValidLocalDebuggerUrl } from '../lib/cdp-bridge.mjs';
import { buildInjectedScriptSource } from '../lib/chat-switcher-ui.mjs';
import {
  appendAspectRatioHintToPrompt,
  generateImagesWithProfile,
  readImageDimensions,
  resolveLinkedPixelSize,
  stepDownOpenAISize,
} from '../lib/image-client.mjs';
import { buildChatSwitcherSnapshot, classifyModelVendor, resolveSliderDescriptor } from '../lib/model-vendors.mjs';
import { buildEndpointUrl, fetchModelsFromProvider, normalizeBaseUrl, parseModelsResponse } from '../lib/providers.mjs';
import {
  normalizeSettings,
  resolveActiveConfig,
  sanitizeSettingsForAgent,
  writeJsonAtomic,
} from '../lib/settings-store.mjs';
import { createZipBuffer, normalizeZipEntryName } from '../lib/zip.mjs';
import { executeTool } from '../scripts/mcp-server.mjs';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const TINY_PNG_BUF = Buffer.from(TINY_PNG_BASE64, 'base64');

let mockServer;
let mockBaseUrl;
let tempDir;

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-custom-image-test-'));

  mockServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    let bodyJson = null;
    try { bodyJson = JSON.parse(bodyText); } catch {}

    if (req.method === 'GET' && url.pathname === '/tiny.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(TINY_PNG_BUF);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/models') {
      if (req.headers.authorization !== 'Bearer test-key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [
          { id: 'gpt-4o-mini', supported_endpoint_types: ['OpenAI Chat Completions'] },
          { id: 'flux-pro', supported_endpoint_types: ['OpenAI Images'] },
          { id: 'gpt-image-1', supported_endpoint_types: ['OpenAI Images', 'OpenAI Chat Completions'] },
          { id: 'grok-imagine-image', supported_endpoint_types: ['OpenAI Responses'] },
        ],
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1beta/models') {
      // Simulate a Gemini relay that requires Bearer instead of x-goog-api-key
      if (req.headers.authorization !== 'Bearer gemini-bearer-key' && req.headers['x-goog-api-key'] !== 'gemini-native-key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unauthorized' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-image', displayName: 'Nano Banana', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/imagen-3.0-generate-002', supportedGenerationMethods: ['predict'] },
        ],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/images/generations') {
      if (bodyJson?.size === '1440x2560' && bodyJson?.model === 'strict-openai-size-model') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unsupported size: 1440x2560' } }));
        return;
      }
      if (bodyJson?.size === '1024x1536' && bodyJson?.model === 'strict-openai-size-model') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ b64_json: TINY_PNG_BASE64, revised_prompt: `used:${bodyJson.size};prompt:${bodyJson.prompt}` }],
        }));
        return;
      }
      if (bodyJson?.size === '4K' && bodyJson?.model === 'gpt-image-2.6-sunburst') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid size: 4K' } }));
        return;
      }
      if (bodyJson?.response_format && bodyJson?.model === 'no-response-format-model') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unknown parameter: response_format' } }));
        return;
      }
      if (bodyJson?.model === 'legacy-dalle-quality-model' && bodyJson?.quality === 'high') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unsupported quality: high' } }));
        return;
      }
      if (bodyJson?.model === 'legacy-dalle-quality-model' && bodyJson?.quality === 'hd') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ b64_json: TINY_PNG_BASE64, revised_prompt: `legacyQuality:${bodyJson.quality}` }],
        }));
        return;
      }
      if (bodyJson?.model === 'no-moderation-model' && bodyJson?.moderation) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unknown parameter: moderation' } }));
        return;
      }
      if (bodyJson?.model === 'echo-params-model') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ b64_json: TINY_PNG_BASE64, revised_prompt: `quality:${bodyJson.quality || ''};moderation:${bodyJson.moderation || ''}` }],
        }));
        return;
      }
      if (bodyJson?.model === 'url-return-model') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ url: `${mockBaseUrl}/tiny.png`, revised_prompt: 'mock revised' }],
        }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [{ b64_json: TINY_PNG_BASE64 }],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/images/edits') {
      const hasHighQuality = bodyText.includes('name="quality"\r\n\r\nhigh');
      const hasLowMod = bodyText.includes('name="moderation"\r\n\r\nlow');
      const hasLinkedSize = bodyText.includes('name="size"\r\n\r\n1440x2560');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        data: [{
          b64_json: TINY_PNG_BASE64,
          revised_prompt: `editParams:${hasHighQuality}:${hasLowMod}:${hasLinkedSize}`,
        }],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/responses') {
      if (bodyJson?.model === 'gpt-5.5') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end([
          `data: ${JSON.stringify({ type: 'response.image_generation_call.partial_image', partial_image_b64: TINY_PNG_BASE64 })}`,
          '',
          `data: ${JSON.stringify({ type: 'response.output_item.done', item: { type: 'image_generation_call', result: TINY_PNG_BASE64 } })}`,
          '',
          'data: [DONE]',
          '',
        ].join('\n'));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        output: [{ type: 'image_generation_call', result: TINY_PNG_BASE64 }],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      if (bodyJson?.model === 'safety-blocked-model') {
        res.writeHead(400, {
          'Content-Type': 'application/json',
          'X-Oneapi-Request-Id': 'req-safety-999',
        });
        res.end(JSON.stringify({ error: { message: 'Request blocked by content_policy_violation safety filter' } }));
        return;
      }
      if (bodyJson?.model === 'rate-limited-model') {
        res.writeHead(429, {
          'Content-Type': 'application/json',
          'Retry-After': '12',
          'X-Oneapi-Request-Id': 'req-429-888',
        });
        res.end(JSON.stringify({ error: { message: 'Rate limit exceeded' } }));
        return;
      }
      if (bodyJson?.model === 'gpt-image-2.6-sunburst') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'This model is not supported on the Chat Completions endpoint' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [
          {
            message: {
              content: `已为您绘制完成：\n![result](data:image/png;base64,${TINY_PNG_BASE64})`,
            },
          },
        ],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1beta/models/gemini-2.5-flash-image:generateContent') {
      if (bodyJson?.generationConfig?.imageConfig && bodyJson?.contents?.[0]?.parts?.some((p) => p.text?.includes('no-config'))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'imageConfig is not supported' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                { text: '生成完成' },
                { inlineData: { mimeType: 'image/png', data: TINY_PNG_BASE64 } },
              ],
            },
          },
        ],
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1beta/models/imagen-3.0-generate-002:predict') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        predictions: [
          { bytesBase64Encoded: TINY_PNG_BASE64, mimeType: 'image/png' },
        ],
      }));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => {
    mockServer.listen(0, '127.0.0.1', () => {
      const addr = mockServer.address();
      mockBaseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => mockServer.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('settings normalization and agent sanitization never leak secrets', () => {
  const settings = normalizeSettings({
    defaultProfileId: 'p1',
    defaultModel: 'flux-pro',
    localBridgeKey: 'super-secret-bridge-key',
    profiles: [
      {
        id: 'p1',
        name: '我的中转站',
        protocol: 'openai-images',
        baseUrl: 'https://relay.example.com/v1',
        apiKey: 'sk-super-secret-key-12345',
        defaultModel: 'flux-pro',
        models: [{ id: 'flux-pro', likelyImage: true }],
      },
    ],
  });

  const safe = sanitizeSettingsForAgent(settings);
  const jsonText = JSON.stringify(safe);
  assert.equal(jsonText.includes('sk-super-secret'), false);
  assert.equal(jsonText.includes('super-secret-bridge-key'), false);
  assert.equal(safe.profiles[0].hasApiKey, true);
  assert.equal(safe.defaultModel, 'flux-pro');

  const resolved = resolveActiveConfig(settings);
  assert.equal(resolved.profile.id, 'p1');
  assert.equal(resolved.model, 'flux-pro');
});

test('URL builder handles bare domains and versioned URLs cleanly', () => {
  assert.equal(
    buildEndpointUrl('https://relay.example.com', '/models', 'openai-images'),
    'https://relay.example.com/v1/models',
  );
  assert.equal(
    buildEndpointUrl('https://relay.example.com/v1/', '/images/generations', 'openai-images'),
    'https://relay.example.com/v1/images/generations',
  );
  assert.equal(
    buildEndpointUrl('https://ark.cn-beijing.volces.com/api/v3', '/images/generations', 'openai-images'),
    'https://ark.cn-beijing.volces.com/api/v3/images/generations',
  );
  assert.equal(
    buildEndpointUrl('https://generativelanguage.googleapis.com', '/models', 'gemini-generate'),
    'https://generativelanguage.googleapis.com/v1beta/models',
  );
  assert.equal(
    buildEndpointUrl('https://generativelanguage.googleapis.com/v1beta', '/models', 'gemini-generate'),
    'https://generativelanguage.googleapis.com/v1beta/models',
  );
  assert.equal(
    buildEndpointUrl('https://meta-api.vip/v1', '/models/gemini-3-pro-image-preview:generateContent', 'gemini-generate'),
    'https://meta-api.vip/v1beta/models/gemini-3-pro-image-preview:generateContent',
  );
  assert.throws(() => normalizeBaseUrl('https://docs.meta-api.com/reference/overview'), /文档网址/);
});

test('fetchModelsFromProvider fetches, parses supported_endpoint_types, and sorts image models first', async () => {
  const openaiRes = await fetchModelsFromProvider({
    protocol: 'openai-images',
    baseUrl: mockBaseUrl,
    apiKey: 'test-key',
  });
  assert.equal(openaiRes.models.length, 4);
  assert.equal(openaiRes.models[0].likelyImage, true);
  assert.equal(openaiRes.models[3].id, 'gpt-4o-mini');
  const grokModel = openaiRes.models.find((m) => m.id === 'grok-imagine-image');
  assert.deepEqual(grokModel.endpoints, ['openai-responses']);

  const geminiRes = await fetchModelsFromProvider({
    protocol: 'gemini-generate',
    baseUrl: `${mockBaseUrl}/v1beta`,
    apiKey: 'gemini-bearer-key',
    authMode: 'bearer',
  });
  assert.equal(geminiRes.models.length, 3);
  assert.ok(geminiRes.models.some((m) => m.id === 'gemini-2.5-flash-image' && m.likelyImage));
  assert.ok(geminiRes.models.some((m) => m.id === 'imagen-3.0-generate-002' && m.likelyImage));
});

test('parseModelsResponse handles Gemini models/ prefix cleanly', () => {
  const parsed = parseModelsResponse({
    models: [{ name: 'models/imagen-4.0-generate-001', supportedGenerationMethods: ['predict'] }],
  }, 'gemini-imagen');
  assert.equal(parsed[0].id, 'imagen-4.0-generate-001');
  assert.equal(parsed[0].likelyImage, true);
});

test('image generation works across all 4 protocols + image editing + disk output', async () => {
  const outDir = path.join(tempDir, 'outputs');
  const refImgPath = path.join(tempDir, 'ref.png');
  fs.writeFileSync(refImgPath, TINY_PNG_BUF);

  // 1. OpenAI standard + URL download + response_format fallback
  const r1 = await generateImagesWithProfile({
    profile: { id: 'p1', name: 'OpenAI', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'no-response-format-model',
    prompt: 'a cute cat',
    outputPath: path.join(outDir, 'cat.png'),
  });
  assert.equal(fs.existsSync(r1.images[0].filePath), true);

  const r1Url = await generateImagesWithProfile({
    profile: { id: 'p1', name: 'OpenAI', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'url-return-model',
    prompt: 'a cat from url',
    outputDir: outDir,
  });
  assert.equal(fs.existsSync(r1Url.images[0].filePath), true);

  // 2. OpenAI edit with reference image
  const rEdit = await generateImagesWithProfile({
    profile: { id: 'p1', name: 'OpenAI', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gpt-image-1',
    prompt: 'add sunglasses',
    imagePaths: [refImgPath],
    outputDir: outDir,
  });
  assert.equal(fs.existsSync(rEdit.images[0].filePath), true);

  // 3. OpenAI chat image mode
  const rChat = await generateImagesWithProfile({
    profile: { id: 'p2', name: 'ChatRelay', protocol: 'openai-chat', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'nano-banana',
    prompt: 'cyberpunk city',
    imagePaths: [refImgPath],
    outputDir: outDir,
  });
  assert.equal(fs.existsSync(rChat.images[0].filePath), true);

  // 4. Gemini generateContent (with imageConfig 400 fallback)
  const rGemini = await generateImagesWithProfile({
    profile: { id: 'p3', name: 'Gemini', protocol: 'gemini-generate', baseUrl: mockBaseUrl, apiKey: 'gemini-native-key' },
    model: 'gemini-2.5-flash-image',
    prompt: 'no-config test sunset',
    aspectRatio: '16:9',
    imagePaths: [refImgPath],
    outputDir: outDir,
  });
  assert.equal(fs.existsSync(rGemini.images[0].filePath), true);
  assert.equal(rGemini.textNote, '生成完成');

  // 5. Imagen predict
  const rImagen = await generateImagesWithProfile({
    profile: { id: 'p4', name: 'Imagen', protocol: 'gemini-imagen', baseUrl: mockBaseUrl, apiKey: 'gemini-native-key' },
    model: 'imagen-3.0-generate-002',
    prompt: 'mountain lake',
    aspectRatio: '16:9',
    outputDir: outDir,
  });
  assert.equal(fs.existsSync(rImagen.images[0].filePath), true);
});

test('PreToolUse hook intercepts built-in image-generator only when enabled', () => {
  const settingsPath = path.join(tempDir, 'hook-settings.json');
  writeJsonAtomic(settingsPath, { enabled: true, interceptBuiltinImageGen: true });

  const denyRes = evaluatePreToolUse(
    { toolCall: { name: 'invoke_subagent', args: { TypeName: 'image-generator' } } },
    settingsPath,
  );
  assert.equal(denyRes.decision, 'deny');

  const allowOther = evaluatePreToolUse(
    { toolCall: { name: 'invoke_subagent', args: { TypeName: 'research' } } },
    settingsPath,
  );
  assert.equal(allowOther.decision, 'allow');

  writeJsonAtomic(settingsPath, { enabled: true, interceptBuiltinImageGen: false });
  const allowWhenDisabled = evaluatePreToolUse(
    { toolCall: { name: 'invoke_subagent', args: { TypeName: 'image-generator' } } },
    settingsPath,
  );
  assert.equal(allowWhenDisabled.decision, 'allow');
});

test('MCP executeTool lists models safely and generates image', async () => {
  const settingsPath = path.join(tempDir, 'mcp-settings.json');
  const outDir = path.join(tempDir, 'mcp-out');
  writeJsonAtomic(settingsPath, {
    enabled: true,
    interceptBuiltinImageGen: true,
    defaultProfileId: 'relay',
    defaultModel: 'gpt-image-1',
    defaultOutputDir: outDir,
    profiles: [
      {
        id: 'relay',
        name: '中转站',
        protocol: 'openai-images',
        baseUrl: mockBaseUrl,
        apiKey: 'test-key',
        defaultModel: 'gpt-image-1',
        models: [{ id: 'gpt-image-1', likelyImage: true }],
      },
    ],
  });

  const listRes = await executeTool('list_image_models', {}, { settingsPath });
  const listText = listRes.content[0].text;
  assert.equal(listText.includes('test-key'), false);
  assert.ok(listText.includes('gpt-image-1'));

  const genRes = await executeTool('generate_image', { prompt: 'hello world' }, { settingsPath });
  assert.equal(genRes.isError, false);
  assert.equal(genRes.content[1].type, 'image');
  const parsedSummary = JSON.parse(genRes.content[0].text);
  assert.equal(fs.existsSync(parsedSummary.savedFiles[0].filePath), true);
});

test('HTTP server auth + endpoints + native sync/cleanup', async () => {
  const settingsPath = path.join(tempDir, 'daemon-settings.json');
  const nativeDir = path.join(tempDir, 'native-out');
  const dataDir = path.join(tempDir, 'data-out');

  const settings = normalizeSettings({
    enabled: true,
    interceptBuiltinImageGen: true,
    localBridgeKey: 'bridge-key-123',
    defaultProfileId: 'relay',
    defaultModel: 'flux-pro',
    profiles: [
      {
        id: 'relay',
        name: 'Relay',
        protocol: 'openai-images',
        baseUrl: mockBaseUrl,
        apiKey: 'test-key',
        defaultModel: 'flux-pro',
      },
    ],
  });
  writeJsonAtomic(settingsPath, settings);

  const state = syncNativeBundle({ nativeDir, settingsPath, dataDir, settings });
  assert.equal(state.synced, true);
  assert.equal(fs.existsSync(path.join(nativeDir, 'mcp_config.json')), true);
  assert.equal(fs.existsSync(path.join(nativeDir, 'hooks.json')), true);
  assert.equal(fs.existsSync(path.join(nativeDir, 'rules', 'AGENTS.md')), true);

  const server = createPluginHttpServer({
    manifest: { id: 'antigravity-dock-plugins-community.agy-custom-image', version: '1.0.0' },
    settingsPath,
    getState: () => state,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.defaultModel, 'flux-pro');

    const unauthRes = await fetch(`http://127.0.0.1:${port}/api/fetch-models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(unauthRes.status, 401);

    const modelsRes = await fetch(`http://127.0.0.1:${port}/api/fetch-models`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AGY-Bridge-Key': 'bridge-key-123',
      },
      body: JSON.stringify({}),
    });
    assert.equal(modelsRes.status, 200);
    const modelsJson = await modelsRes.json();
    assert.equal(modelsJson.models.length, 4);

    const previewRes = await fetch(`http://127.0.0.1:${port}/api/test-generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AGY-Bridge-Key': 'bridge-key-123',
      },
      body: JSON.stringify({ prompt: 'preview cat' }),
    });
    assert.equal(previewRes.status, 200);
    const previewJson = await previewRes.json();
    assert.equal(previewJson.images[0].base64, TINY_PNG_BASE64);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  assert.equal(cleanupNativeBundle(nativeDir), true);
  assert.equal(fs.existsSync(nativeDir), false);
});

test('zip helper blocks Zip-Slip paths and creates valid archive', () => {
  assert.throws(() => normalizeZipEntryName('../evil.js'));
  assert.throws(() => normalizeZipEntryName('/etc/passwd'));
  assert.throws(() => normalizeZipEntryName('C:\\evil.txt'));

  const zip = createZipBuffer([{ name: 'agy-plugin.json', data: '{"schemaVersion":1}' }]);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
});

test('endpoint mismatch auto-fallback and openai-auto routing handle gpt-image and 4K size cleanly', async () => {
  const fallbackRes = await generateImagesWithProfile({
    profile: { id: 'p-chat', name: 'RelayChat', protocol: 'openai-chat', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gpt-image-2.6-sunburst',
    prompt: 'sunglasses cat',
    size: '4K',
    saveToDisk: false,
  });
  assert.equal(fallbackRes.protocol, 'openai-images');
  assert.equal(fallbackRes.images[0].base64, TINY_PNG_BASE64);

  const autoGpt = await generateImagesWithProfile({
    profile: { id: 'p-auto', name: 'RelayAuto', protocol: 'openai-auto', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gpt-image-2.6-sunburst',
    prompt: 'sunglasses cat',
    size: '4K',
    saveToDisk: false,
  });
  assert.equal(autoGpt.protocol, 'openai-images');

  const autoBanana = await generateImagesWithProfile({
    profile: { id: 'p-auto', name: 'RelayAuto', protocol: 'openai-auto', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gemini-nano-banana-2.1',
    prompt: 'sunglasses cat',
    saveToDisk: false,
  });
  assert.equal(autoBanana.protocol, 'openai-chat');
});

test('openai-responses supports JSON and SSE, declared endpoints guide routing, and safety/429 errors never bypass', async () => {
  // Declared endpoint routing sends grok-imagine-image directly to /v1/responses
  const grokRes = await generateImagesWithProfile({
    profile: {
      id: 'p-meta',
      name: 'MetaAPI',
      protocol: 'openai-auto',
      baseUrl: mockBaseUrl,
      apiKey: 'test-key',
      models: [{ id: 'grok-imagine-image', likelyImage: true, endpoints: ['openai-responses'] }],
    },
    model: 'grok-imagine-image',
    prompt: 'a futuristic robot',
    saveToDisk: false,
  });
  assert.equal(grokRes.protocol, 'openai-responses');
  assert.equal(grokRes.images[0].base64, TINY_PNG_BASE64);

  // SSE streaming response parsing for gpt-5.5
  const sseRes = await generateImagesWithProfile({
    profile: { id: 'p-resp', name: 'Resp', protocol: 'openai-responses', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gpt-5.5',
    prompt: 'a minimalist studio',
    saveToDisk: false,
  });
  assert.equal(sseRes.protocol, 'openai-responses');
  assert.equal(sseRes.images[0].base64, TINY_PNG_BASE64);

  // Safety block must NOT switch endpoints and must include request ID
  await assert.rejects(
    () => generateImagesWithProfile({
      profile: { id: 'p-safe', name: 'Safe', protocol: 'openai-chat', baseUrl: mockBaseUrl, apiKey: 'test-key' },
      model: 'safety-blocked-model',
      prompt: 'test',
      saveToDisk: false,
    }),
    /req-safety-999/,
  );

  // 429 rate limit must surface Retry-After and request ID without switching
  await assert.rejects(
    () => generateImagesWithProfile({
      profile: { id: 'p-rate', name: 'Rate', protocol: 'openai-chat', baseUrl: mockBaseUrl, apiKey: 'test-key' },
      model: 'rate-limited-model',
      prompt: 'test',
      saveToDisk: false,
    }),
    /req-429-888.*12 秒/,
  );
});

test('aspect ratio and resolution linkage calculates exact pixels, steps down cleanly, and appends English ratio hint', async () => {
  assert.equal(resolveLinkedPixelSize('1:1', '2K'), '2048x2048');
  assert.equal(resolveLinkedPixelSize('1:2', '2K'), '2048x4096');
  assert.equal(resolveLinkedPixelSize('9:16', '2K'), '1440x2560');
  assert.equal(resolveLinkedPixelSize('1:1', '4K'), '2880x2880');
  assert.equal(resolveLinkedPixelSize('16:9', '4K'), '3840x2160');
  assert.equal(resolveLinkedPixelSize('9:16', '4K'), '2160x3840');
  assert.equal(resolveLinkedPixelSize('16:9', '1K'), '1280x720');
  assert.equal(resolveLinkedPixelSize('9:16', '1080x1920'), '1080x1920');

  // Step-down order: 4K -> 2K -> OpenAI standard -> empty
  assert.equal(stepDownOpenAISize('2160x3840', '9:16'), '1440x2560');
  assert.equal(stepDownOpenAISize('1440x2560', '9:16'), '1024x1536');
  assert.equal(stepDownOpenAISize('1024x1536', '9:16'), '');
  assert.equal(stepDownOpenAISize('3840x2160', '16:9'), '2560x1440');
  assert.equal(stepDownOpenAISize('2560x1440', '16:9'), '1536x1024');
  assert.deepEqual(readImageDimensions(TINY_PNG_BUF), { width: 1, height: 1 });

  assert.equal(
    appendAspectRatioHintToPrompt('A fresh poster with Chinese title "最美安医er"', '9:16'),
    'A fresh poster with Chinese title "最美安医er", vertical 9:16 aspect ratio composition',
  );
  assert.equal(
    appendAspectRatioHintToPrompt('Vertical 9:16 poster with "最美安医er"', '9:16'),
    'Vertical 9:16 poster with "最美安医er"',
  );

  // Strict model rejecting 1440x2560 steps down to standard 1024x1536 portrait and keeps ratio hint
  const res = await generateImagesWithProfile({
    profile: { id: 'p-strict', name: 'Strict', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'strict-openai-size-model',
    prompt: 'A bright flat campus poster with Chinese title "最美安医er"',
    aspectRatio: '9:16',
    size: '2K',
    saveToDisk: false,
  });
  assert.ok(res.textNote.includes('used:1024x1536'));
  assert.ok(res.textNote.includes('vertical 9:16 aspect ratio composition'));
});

test('quality and moderation work on generations and edits with legacy and unsupported-param fallback', async () => {
  // Generations sends quality & moderation
  const genEcho = await generateImagesWithProfile({
    profile: { id: 'p-q', name: 'Q', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'echo-params-model',
    prompt: 'A sleek tech poster',
    quality: 'high',
    moderation: 'low',
    saveToDisk: false,
  });
  assert.equal(genEcho.textNote, 'quality:high;moderation:low');

  // Legacy model maps high -> hd cleanly
  const legacyRes = await generateImagesWithProfile({
    profile: { id: 'p-legacy', name: 'L', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'legacy-dalle-quality-model',
    prompt: 'A retro poster',
    quality: 'high',
    saveToDisk: false,
  });
  assert.equal(legacyRes.textNote, 'legacyQuality:hd');

  // Unsupported moderation falls back cleanly without breaking generation
  const noModRes = await generateImagesWithProfile({
    profile: { id: 'p-nm', name: 'NM', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'no-moderation-model',
    prompt: 'A flat icon',
    moderation: 'high',
    saveToDisk: false,
  });
  assert.equal(noModRes.images[0].base64, TINY_PNG_BASE64);

  // Image edits also sends quality, moderation, and linked 9:16 + 2K -> 1440x2560
  const refImgPath = path.join(tempDir, 'edit-ref.png');
  fs.writeFileSync(refImgPath, TINY_PNG_BUF);
  const editRes = await generateImagesWithProfile({
    profile: { id: 'p-edit', name: 'E', protocol: 'openai-images', baseUrl: mockBaseUrl, apiKey: 'test-key' },
    model: 'gpt-image-2.6-sunburst',
    prompt: 'Change subtitle font',
    imagePaths: [refImgPath],
    aspectRatio: '9:16',
    size: '2K',
    quality: 'high',
    moderation: 'low',
    saveToDisk: false,
  });
  assert.equal(editRes.textNote, 'editParams:true:true:true');
});

test('vendor grouping, linked slider descriptor, and chat switcher snapshot classify and sanitize properly', () => {
  assert.equal(classifyModelVendor('gpt-image-2.6-sunburst').id, 'openai');
  assert.equal(classifyModelVendor('openai/dall-e-3').id, 'openai');
  assert.equal(classifyModelVendor('gemini-3-pro-image-preview').id, 'google');
  assert.equal(classifyModelVendor('nano-banana-pro').id, 'google');
  assert.equal(classifyModelVendor('flux-1.1-pro').id, 'flux');
  assert.equal(classifyModelVendor('doubao-seedream-4-0').id, 'bytedance');
  assert.equal(classifyModelVendor('qwen-image-plus').id, 'alibaba');
  assert.equal(classifyModelVendor('grok-imagine-image').id, 'xai');

  const snapshot = buildChatSwitcherSnapshot({
    enabled: true,
    activeChannel: 'custom',
    defaultProfileId: 'relay-1',
    defaultModel: 'gpt-image-2.6-sunburst',
    defaultQuality: 'high',
    defaultSize: '2K',
    defaultAspectRatio: '9:16',
    profiles: [
      {
        id: 'relay-1',
        name: '我的中转站',
        protocol: 'openai-auto',
        baseUrl: 'https://relay.example.com/v1',
        apiKey: 'secret-never-leak',
        defaultModel: 'gpt-image-2.6-sunburst',
        models: [
          { id: 'gpt-4o', likelyImage: false },
          { id: 'claude-opus-4-5', likelyImage: false },
          { id: 'deepseek-v4', likelyImage: false },
          { id: 'gpt-image-2.6-sunburst', likelyImage: true },
          { id: 'gemini-3-pro-image', likelyImage: true },
          { id: 'flux-kontext-pro', likelyImage: true },
        ],
      },
    ],
  });

  const serialized = JSON.stringify(snapshot);
  assert.ok(!serialized.includes('secret-never-leak'));
  assert.ok(!serialized.includes('claude-opus-4-5'));
  assert.ok(!serialized.includes('deepseek-v4'));
  assert.equal(snapshot.shortLabel, 'gpt-image-2.6-sunburst');
  assert.equal(snapshot.activeVendorId, 'openai');
  assert.equal(snapshot.slider.recommendedKind, 'quality');
  assert.equal(snapshot.slider.quality.value, 'high');
  assert.equal(snapshot.slider.size.value, '2K');
  assert.ok(snapshot.vendorGroups.some((g) => g.id === 'openai' && g.hasActive && g.models.length === 1));
  assert.ok(!snapshot.vendorGroups.some((g) => g.id === 'anthropic' || g.id === 'deepseek'));
  assert.ok(snapshot.vendorGroups.some((g) => g.id === 'google' && g.models[0].id === 'gemini-3-pro-image'));

  // Gemini image model recommends resolution slider; builtin disables slider
  const geminiSlider = resolveSliderDescriptor({
    activeChannel: 'custom',
    defaultModel: 'gemini-3-pro-image',
    defaultSize: '2K',
  });
  assert.equal(geminiSlider.recommendedKind, 'size');

  const builtinSlider = resolveSliderDescriptor({ activeChannel: 'builtin' });
  assert.equal(builtinSlider.recommendedKind, 'builtin');
  assert.equal(builtinSlider.disabled, true);
});

test('chat switcher actions update activeChannel, pre-tool-use, and mcp-server live without leaking UI syntax errors', async () => {
  const settingsPath = path.join(tempDir, 'switcher-settings.json');
  writeJsonAtomic(settingsPath, {
    enabled: true,
    interceptBuiltinImageGen: true,
    showChatModelSwitcher: true,
    activeChannel: 'custom',
    defaultProfileId: 'p1',
    defaultModel: 'gpt-image-2.6-sunburst',
    profiles: [
      {
        id: 'p1',
        name: 'Meta-API',
        protocol: 'openai-images',
        baseUrl: mockBaseUrl,
        apiKey: 'test-key',
        defaultModel: 'gpt-image-2.6-sunburst',
        models: [
          { id: 'gpt-image-2.6-sunburst', likelyImage: true },
          { id: 'nano-banana-pro', likelyImage: true },
        ],
      },
    ],
  });

  // 1. Custom mode intercepts built-in image-generator
  assert.equal(
    evaluatePreToolUse({ toolCall: { name: 'invoke_subagent', args: { TypeName: 'image-generator' } } }, settingsPath).decision,
    'deny',
  );

  // 2. Switching to AGY built-in Nano Banana 2.1 allows image-generator & redirects generate_image
  const toBuiltin = applyChatUiAction({ settingsPath, action: { type: 'select-builtin' } });
  assert.equal(toBuiltin.settings.activeChannel, 'builtin');
  assert.equal(toBuiltin.snapshot.shortLabel, 'Nano Banana 2.1');
  assert.equal(
    evaluatePreToolUse({ toolCall: { name: 'invoke_subagent', args: { TypeName: 'image-generator' } } }, settingsPath).decision,
    'allow',
  );
  await assert.rejects(
    () => executeTool('generate_image', { prompt: 'cute cat' }, { settingsPath }),
    /Nano Banana 2\.1/,
  );

  // 3. Selecting a vendor model switches back to custom immediately + updates slider settings
  const toModel = applyChatUiAction({
    settingsPath,
    action: { type: 'select-model', profileId: 'p1', modelId: 'gpt-image-2.6-sunburst' },
  });
  assert.equal(toModel.settings.activeChannel, 'custom');
  assert.equal(
    evaluatePreToolUse({ toolCall: { name: 'invoke_subagent', args: { TypeName: 'image-generator' } } }, settingsPath).decision,
    'deny',
  );
  applyChatUiAction({ settingsPath, action: { type: 'set-quality', value: 'high' } });
  applyChatUiAction({ settingsPath, action: { type: 'set-size', value: '2K' } });
  const ratioRes = applyChatUiAction({ settingsPath, action: { type: 'set-aspect-ratio', value: '9:16' } });
  assert.equal(ratioRes.settings.defaultQuality, 'high');
  assert.equal(ratioRes.settings.defaultSize, '2K');
  assert.equal(ratioRes.settings.defaultAspectRatio, '9:16');

  // 4. Generated browser script must parse cleanly as valid JS & CDP URL checks stay strict
  const scriptSource = buildInjectedScriptSource(ratioRes.snapshot);
  assert.doesNotThrow(() => new vm.Script(scriptSource));
  assert.equal(isValidLocalDebuggerUrl('ws://127.0.0.1:10605/devtools/page/ABC', 10605), true);
  assert.equal(isValidLocalDebuggerUrl('ws://evil.com:10605/devtools/page/ABC', 10605), false);
  assert.equal(isAntigravityChatPageUrl('https://127.0.0.1:10608/c/123'), true);
  assert.equal(isAntigravityChatPageUrl(['http:', '//127.0.0.1:10608/c/123'].join('')), true);
  assert.equal(isAntigravityChatPageUrl('https://example.com/c/123'), false);

  // 5. Antigravity 44.9.1 bottom toolbar & mode-pill DOM anchors mount cleanly even without .flex-1 or wide viewport
  function runMountCheck(htmlKind) {
    const inserted = [];
    const toolbarLeft = {
      tagName: 'DIV',
      classList: { contains: () => false },
      parentElement: null,
      getBoundingClientRect: () => ({ width: 220, left: 10, top: 600 }),
    };
    const triggerWrapper = {
      tagName: 'DIV',
      classList: { contains: () => false },
      parentElement: toolbarLeft,
      nextElementSibling: null,
      insertAdjacentElement(pos, node) {
        if (pos === 'afterend') {
          inserted.push(node);
          this.nextElementSibling = node;
          node.parentElement = toolbarLeft;
        }
      },
      getBoundingClientRect: () => ({ width: 120, left: 20, top: 600 }),
    };
    const triggerEl = {
      tagName: 'BUTTON',
      parentElement: htmlKind === 'wrapped' ? triggerWrapper : toolbarLeft,
      nextElementSibling: null,
      insertAdjacentElement(pos, node) {
        if (pos === 'afterend') {
          inserted.push(node);
          this.nextElementSibling = node;
          node.parentElement = toolbarLeft;
        }
      },
      getBoundingClientRect: () => ({ width: 110, left: 20, top: 600 }),
    };
    const docEl = {
      style: { colorScheme: 'dark' },
      classList: { contains: () => true },
    };
    const sandbox = {
      window: { innerWidth: 800, innerHeight: 700, addEventListener() {} },
      document: {
        hidden: false,
        documentElement: docEl,
        body: { style: { backgroundColor: 'rgb(18, 22, 30)' } },
        getElementById() { return null; },
        querySelector(sel) {
          if (htmlKind === 'mode-pill' && sel.includes('model-selector-mode-pill')) return triggerEl;
          if (htmlKind === 'wrapped' && sel.includes('model-selector-trigger')) return triggerEl;
          return null;
        },
        querySelectorAll(sel) {
          if (htmlKind === 'mode-pill' && sel.includes('model-selector-mode-pill')) return [triggerEl];
          return [];
        },
        createElement(tag) {
          const attrs = new Map();
          const children = [];
          const el = {
            tagName: tag.toUpperCase(),
            style: { setProperty() {} },
            children,
            parentElement: null,
            isConnected: true,
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.get(k) ?? null; },
            append(...nodes) { children.push(...nodes); },
            appendChild(n) { children.push(n); return n; },
            replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
            addEventListener() {},
            remove() { this.isConnected = false; },
            attachShadow() {
              return { append(...nodes) { children.push(...nodes); } };
            },
          };
          return el;
        },
        createElementNS() {
          return { setAttribute() {}, appendChild() {} };
        },
        addEventListener() {},
      },
      getComputedStyle(el) {
        if (el === toolbarLeft) return { display: 'flex', flexDirection: 'row', getPropertyValue() { return ''; } };
        return { display: 'block', colorScheme: 'dark', backgroundColor: 'rgb(18, 22, 30)', fontFamily: 'sans-serif', getPropertyValue() { return ''; } };
      },
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      AbortController,
      requestAnimationFrame: (fn) => fn(),
      setTimeout,
      clearTimeout,
    };
    sandbox.window.document = sandbox.document;
    sandbox.window.getComputedStyle = sandbox.getComputedStyle;
    vm.runInNewContext(scriptSource, sandbox);
    assert.equal(inserted.length, 1, `Expected trigger host mounted for ${htmlKind}`);
    assert.equal(inserted[0].getAttribute('data-agy-custom-image-trigger'), '');
    sandbox.window.__agyCustomImageUI.dispose();
  }

  runMountCheck('wrapped');
  runMountCheck('mode-pill');
});

test('MCP executeTool omits huge base64 frames (>1.5MB) so stdio JSON-RPC never overflows on 4K images', async () => {
  const settingsPath = path.join(tempDir, 'big-mcp-settings.json');
  const outDir = path.join(tempDir, 'big-mcp-out');
  writeJsonAtomic(settingsPath, {
    enabled: true,
    interceptBuiltinImageGen: false,
    defaultProfileId: 'relay',
    defaultModel: 'big-4k-model',
    defaultOutputDir: outDir,
    profiles: [
      {
        id: 'relay',
        name: 'BigRelay',
        protocol: 'openai-images',
        baseUrl: 'https://big.local/v1',
        apiKey: 'test-key',
        defaultModel: 'big-4k-model',
      },
    ],
  });

  // Construct valid 3840x2160 PNG signature header padded with >1.2MB bytes (~1.6MB base64)
  const fake4kPng = Buffer.alloc(1_250_000, 0);
  TINY_PNG_BUF.copy(fake4kPng, 0);
  fake4kPng.writeUInt32BE(3840, 16);
  fake4kPng.writeUInt32BE(2160, 20);
  const bigB64 = fake4kPng.toString('base64');

  const bigFetch = async () => new Response(
    JSON.stringify({ data: [{ b64_json: bigB64 }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

  const res = await executeTool('generate_image', { prompt: '4k test' }, { settingsPath, fetchImpl: bigFetch });
  assert.equal(res.isError, false);
  assert.equal(res.content.length, 1);
  assert.equal(res.content[0].type, 'text');
  const summary = JSON.parse(res.content[0].text);
  assert.equal(summary.inlinePreviewOmitted, true);
  assert.equal(summary.savedFiles[0].width, 3840);
  assert.equal(summary.savedFiles[0].height, 2160);
  assert.equal(fs.existsSync(summary.savedFiles[0].filePath), true);
});
