#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateImagesWithProfile } from '../lib/image-client.mjs';
import {
  PLUGIN_ROOT,
  loadSettings,
  resolveActiveConfig,
  resolveSettingsPath,
  sanitizeSettingsForAgent,
} from '../lib/settings-store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EFFECTIVE_ROOT = process.env.AGY_CUSTOM_IMAGE_ROOT || path.resolve(__dirname, '..');
const SETTINGS_PATH = process.env.AGY_CUSTOM_IMAGE_SETTINGS_PATH || resolveSettingsPath(EFFECTIVE_ROOT || PLUGIN_ROOT);

export const TOOLS = [
  {
    name: 'generate_image',
    description: '使用用户在 AGY 自定义生图插件中配置的官方接口或中转站模型生成或修改图片，并保存到本地文件。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: '请使用清晰详细的英文编写画面描述，并在其中明确写出比例要求（如 vertical 9:16 aspect ratio composition）；若图片内需要显示文字，文字本身请保留用户的语言（如中文标题用引号写出 "最美安医er"）。',
        },
        imagePaths: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：参考图片或待修改图片的本地绝对路径列表（用于以图生图或改图）。',
        },
        model: {
          type: 'string',
          description: '可选：指定本次使用的模型 ID；不填则自动使用用户在设置页选定的默认模型。',
        },
        profileId: {
          type: 'string',
          description: '可选：指定使用的接口配置 ID 或名称；不填则使用默认配置方案。',
        },
        aspectRatio: {
          type: 'string',
          enum: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2'],
          description: '可选：画面比例（会自动与清晰度联动换算为像素尺寸并写入提示词）；不填则沿用设置页默认配置。',
        },
        size: {
          type: 'string',
          description: '可选：清晰度档位（1K、2K、4K）或精确像素尺寸（如 1440x2560、2048x4096）。',
        },
        quality: {
          type: 'string',
          enum: ['auto', 'low', 'medium', 'high', 'standard', 'hd'],
          description: '可选：画质档位（推荐 low / medium / high，默认沿用设置页配置；老模型会自动兼容 standard / hd）。',
        },
        moderation: {
          type: 'string',
          enum: ['auto', 'low', 'high'],
          description: '可选：内容审查等级（auto 不传参、low 宽松、high 严格，默认沿用设置页配置）。',
        },
        count: {
          type: 'number',
          description: '可选：生成图片张数（1-4，默认 1）。',
        },
        outputPath: {
          type: 'string',
          description: '可选：指定保存图片的完整文件路径（例如 D:\\Desktop\\cat.png）。',
        },
        outputDir: {
          type: 'string',
          description: '可选：指定保存图片的文件夹路径（未指定 outputPath 时生效）。',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'list_image_models',
    description: '查看用户当前在 AGY 自定义生图插件中配置的站点方案、可用生图模型列表及默认模型设置（不含任何密钥）。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export async function executeTool(name, args = {}, { settingsPath = SETTINGS_PATH, fetchImpl = fetch } = {}) {
  const settings = loadSettings(settingsPath);
  if (!settings.enabled) {
    throw new Error('AGY 自定义生图插件当前处于停用状态，请在 AGY Dock 设置页启用。');
  }

  if (name === 'list_image_models') {
    return {
      isError: false,
      content: [
        {
          type: 'text',
          text: JSON.stringify(sanitizeSettingsForAgent(settings), null, 2),
        },
      ],
    };
  }

  if (name === 'generate_image') {
    const explicitModel = String(args.model || '').trim();
    const explicitProfile = String(args.profileId || '').trim();
    if (settings.activeChannel === 'builtin' && !explicitModel && !explicitProfile) {
      throw new Error(
        '用户当前已在快捷切换栏将默认生图通道设为「AGY 自带 · Nano Banana 2.1」。请不要调用外部自定义生图，立即改用内置 image-generator 子代理完成本次生图。',
      );
    }

    const { profile, model } = resolveActiveConfig(settings, {
      profileId: args.profileId,
      model: args.model,
    });

    const outputDir = args.outputDir || settings.defaultOutputDir || '';
    const result = await generateImagesWithProfile({
      profile,
      model,
      prompt: args.prompt,
      imagePaths: args.imagePaths || [],
      count: args.count || 1,
      aspectRatio: args.aspectRatio || settings.defaultAspectRatio || 'auto',
      size: args.size || settings.defaultSize || 'auto',
      quality: args.quality || settings.defaultQuality || 'auto',
      moderation: args.moderation || settings.defaultModeration || 'auto',
      outputDir,
      outputPath: args.outputPath || '',
      saveToDisk: true,
      timeoutMs: settings.requestTimeoutMs,
      fetchImpl,
    });

const MAX_INLINE_MCP_IMAGE_BASE64_CHARS = 1_500_000;

    let inlineChars = 0;
    const content = [
      {
        type: 'text',
        text: '',
      },
    ];
    let omittedInlinePreview = false;

    for (const img of result.images) {
      const b64Len = img.base64 ? img.base64.length : 0;
      if (b64Len > 0 && inlineChars + b64Len <= MAX_INLINE_MCP_IMAGE_BASE64_CHARS) {
        inlineChars += b64Len;
        content.push({
          type: 'image',
          data: img.base64,
          mimeType: img.mimeType,
        });
      } else if (b64Len > 0) {
        omittedInlinePreview = true;
      }
    }

    const summary = {
      ok: true,
      profileId: result.profileId,
      profileName: result.profileName,
      protocol: result.protocol,
      model: result.model,
      textNote: result.textNote || undefined,
      inlinePreviewOmitted: omittedInlinePreview || undefined,
      savedFiles: result.images.map((img) => ({
        filePath: img.filePath,
        mimeType: img.mimeType,
        bytes: img.bytes,
        width: img.width || undefined,
        height: img.height || undefined,
      })),
    };
    content[0].text = JSON.stringify(summary, null, 2);

    return {
      isError: false,
      content,
    };
  }

  throw new Error(`未知工具：${name}`);
}

let useContentLength = false;
function sendRpc(obj) {
  const payload = JSON.stringify(obj);
  if (useContentLength) {
    const bytes = Buffer.from(payload, 'utf8');
    process.stdout.write(`Content-Length: ${bytes.length}\r\n\r\n`);
    process.stdout.write(bytes);
  } else {
    process.stdout.write(payload + '\n');
  }
}

async function processMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      sendRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'agy-custom-image', version: '1.1.2' },
        },
      });
      return;
    }
    if (method === 'ping') {
      sendRpc({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'tools/list') {
      sendRpc({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (method === 'tools/call') {
      try {
        const res = await executeTool(params?.name, params?.arguments || {});
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: res,
        });
      } catch (err) {
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: err?.message || String(err) }],
          },
        });
      }
      return;
    }
    sendRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    sendRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) },
    });
  }
}

const isMain = Boolean(
  process.argv[1] &&
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase(),
);

if (isMain) {
  let buffer = Buffer.alloc(0);
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
    while (buffer.length > 0) {
      const preview = buffer.subarray(0, Math.min(buffer.length, 64)).toString('utf8');
      if (/^Content-Length:\s*\d+/i.test(preview)) {
        useContentLength = true;
        const sepIdx = buffer.indexOf('\r\n\r\n');
        if (sepIdx < 0) break;
        const header = buffer.subarray(0, sepIdx).toString('utf8');
        const m = /Content-Length:\s*(\d+)/i.exec(header);
        if (!m) break;
        const len = Number(m[1]);
        if (buffer.length < sepIdx + 4 + len) break;
        const body = buffer.subarray(sepIdx + 4, sepIdx + 4 + len).toString('utf8');
        buffer = buffer.subarray(sepIdx + 4 + len);
        try { void processMessage(JSON.parse(body)); } catch {}
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx < 0) break;
        const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;
        try { void processMessage(JSON.parse(line)); } catch {}
      }
    }
  });
}
