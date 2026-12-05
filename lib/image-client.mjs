import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendQueryKeyIfNeeded,
  buildAuthHeaders,
  buildEndpointUrl,
  normalizeBaseUrl,
} from './providers.mjs';

const MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export function detectImageMime(buffer, filePath = '') {
  if (Buffer.isBuffer(buffer) && buffer.length >= 12) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png';
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
      return 'image/gif';
    }
  }
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

export function readImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return { width: null, height: null };
  // PNG: IHDR starts at byte 12, width at 16, height at 20
  if (buffer.length >= 24 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  // GIF: width LE at 6, height LE at 8
  if (buffer.length >= 10 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  // JPEG: scan SOF markers (0xFFC0..0xFFC3, 0xFFC5..0xFFC7, 0xFFC9..0xFFCB, 0xFFCD..0xFFCF)
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buffer.readUInt16BE(offset + 2);
      if (len < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 9 < buffer.length) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      }
      offset += 2 + len;
    }
  }
  // WebP: RIFF....WEBP + VP8 / VP8L / VP8X
  if (buffer.length >= 30 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    const chunk = buffer.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      const w = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
      const h = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
      return { width: w, height: h };
    }
    if (chunk === 'VP8 ' && buffer.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L' && buffer[20] === 0x2f) {
      const b0 = buffer[21], b1 = buffer[22], b2 = buffer[23], b3 = buffer[24];
      return {
        width: 1 + (b0 | ((b1 & 0x3f) << 8)),
        height: 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)),
      };
    }
  }
  return { width: null, height: null };
}

function readReferenceImages(imagePaths = []) {
  if (!Array.isArray(imagePaths) || imagePaths.length === 0) return [];
  const results = [];
  for (const rawPath of imagePaths) {
    const resolved = path.resolve(String(rawPath || '').trim());
    if (!resolved || !fs.existsSync(resolved)) {
      throw new Error(`找不到参考图片：${rawPath}`);
    }
    const buf = fs.readFileSync(resolved);
    const mimeType = detectImageMime(buf, resolved);
    results.push({
      filePath: resolved,
      fileName: path.basename(resolved),
      mimeType,
      buffer: buf,
      base64: buf.toString('base64'),
    });
  }
  return results;
}

export const LINKED_SIZE_MATRIX = {
  '1:1': { '1K': '1024x1024', '2K': '2048x2048', '4K': '2880x2880' },
  '16:9': { '1K': '1280x720', '2K': '2560x1440', '4K': '3840x2160' },
  '9:16': { '1K': '720x1280', '2K': '1440x2560', '4K': '2160x3840' },
  '4:3': { '1K': '1024x768', '2K': '2048x1536', '4K': '3328x2496' },
  '3:4': { '1K': '768x1024', '2K': '1536x2048', '4K': '2496x3328' },
  '3:2': { '1K': '1536x1024', '2K': '2304x1536', '4K': '3528x2352' },
  '2:3': { '1K': '1024x1536', '2K': '1536x2304', '4K': '2352x3528' },
  '2:1': { '1K': '2048x1024', '2K': '4096x2048', '4K': '4096x2048' },
  '1:2': { '1K': '1024x2048', '2K': '2048x4096', '4K': '2048x4096' },
};

export function stepDownOpenAISize(currentSize, aspectRatio) {
  const cur = String(currentSize || '').trim().toLowerCase();
  const ratioKey = aspectRatio && aspectRatio !== 'auto' ? aspectRatio : '1:1';
  const size2K = LINKED_SIZE_MATRIX[ratioKey]?.['2K'] || LINKED_SIZE_MATRIX['1:1']['2K'];
  const standardSize = aspectRatioToOpenAISize(aspectRatio) || '1024x1024';

  const match = cur.match(/^(\d{3,4})x(\d{3,4})$/);
  if (match) {
    const pixels = Number(match[1]) * Number(match[2]);
    // 4K (>5.5M px) -> try 2K first when 2K has fewer pixels
    const m2k = size2K.match(/^(\d+)x(\d+)$/);
    const px2k = m2k ? Number(m2k[1]) * Number(m2k[2]) : 0;
    if (pixels > 5500000 && px2k > 0 && px2k < pixels && cur !== size2K) {
      return size2K;
    }
  }
  if (standardSize && cur !== standardSize) {
    return standardSize;
  }
  return '';
}

export function aspectRatioToOpenAISize(aspectRatio) {
  switch (String(aspectRatio || '').trim()) {
    case '1:1':
      return '1024x1024';
    case '16:9':
    case '4:3':
    case '3:2':
    case '2:1':
      return '1536x1024';
    case '9:16':
    case '3:4':
    case '2:3':
    case '1:2':
      return '1024x1536';
    default:
      return '';
  }
}

export function resolveLinkedPixelSize(aspectRatio, size) {
  const cleanSize = String(size || '').trim();
  const cleanRatio = String(aspectRatio || 'auto').trim();
  if (/^\d{3,4}x\d{3,4}$/i.test(cleanSize)) {
    return cleanSize.toLowerCase();
  }
  const tier = cleanSize.toUpperCase();
  if (tier === '1K' || tier === '2K' || tier === '4K') {
    const ratioKey = cleanRatio === 'auto' ? '1:1' : cleanRatio;
    return LINKED_SIZE_MATRIX[ratioKey]?.[tier] || LINKED_SIZE_MATRIX['1:1'][tier];
  }
  return aspectRatioToOpenAISize(cleanRatio);
}

export function appendAspectRatioHintToPrompt(prompt, aspectRatio) {
  const cleanPrompt = String(prompt || '').trim();
  const ratio = String(aspectRatio || '').trim();
  if (!cleanPrompt || !ratio || ratio === 'auto') return cleanPrompt;
  if (cleanPrompt.includes(ratio)) return cleanPrompt;
  let orientation = 'balanced';
  if (['9:16', '3:4', '2:3', '1:2'].includes(ratio)) orientation = 'vertical';
  else if (['16:9', '4:3', '3:2', '2:1'].includes(ratio)) orientation = 'horizontal';
  else if (ratio === '1:1') orientation = 'square';
  return `${cleanPrompt}, ${orientation} ${ratio} aspect ratio composition`;
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(String(dataUrl || '').trim());
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');
  return { mimeType, base64 };
}

async function resolveImageUrlToItem(url, { fetchImpl = fetch, timeoutMs = 45000 } = {}) {
  const parsedData = parseDataUrl(url);
  if (parsedData) return parsedData;

  const res = await fetchImpl(url, {
    method: 'GET',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`下载生成结果图片失败 (${res.status}): ${url}`);
  }
  const arrBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrBuf);
  const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const mimeType = MIME_TO_EXT[headerMime] ? headerMime : detectImageMime(buf, url);
  return {
    mimeType,
    base64: buf.toString('base64'),
  };
}

export function extractImagesFromChatContent(content) {
  const found = [];
  if (Array.isArray(content)) {
    for (const part of content) {
      if (!part) continue;
      if (part.type === 'image_url' && part.image_url?.url) {
        found.push({ url: String(part.image_url.url) });
      } else if (typeof part.text === 'string') {
        found.push(...extractImagesFromChatContent(part.text));
      } else if (part.inlineData?.data) {
        found.push({
          base64: part.inlineData.data,
          mimeType: part.inlineData.mimeType || 'image/png',
        });
      }
    }
    return found;
  }

  const text = String(content || '');
  if (!text) return found;

  // Match Markdown image syntax: ![alt](data:image/... or https://...)
  const mdRe = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  let m;
  const seen = new Set();
  while ((m = mdRe.exec(text)) !== null) {
    const target = m[1].trim();
    if (target && !seen.has(target)) {
      seen.add(target);
      found.push({ url: target });
    }
  }

  // Fallback: raw data:image/... URL in text
  const dataRe = /(data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+)/g;
  while ((m = dataRe.exec(text)) !== null) {
    const target = m[1].trim();
    if (target && !seen.has(target)) {
      seen.add(target);
      found.push({ url: target });
    }
  }

  // Fallback: direct image URL if nothing matched yet
  if (found.length === 0) {
    const urlRe = /(https?:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s"'<>)]*)?)/gi;
    while ((m = urlRe.exec(text)) !== null) {
      const target = m[1].trim();
      if (target && !seen.has(target)) {
        seen.add(target);
        found.push({ url: target });
      }
    }
  }

  return found;
}

function extractRequestId(res) {
  return (
    res?.headers?.get?.('x-oneapi-request-id') ||
    res?.headers?.get?.('x-request-id') ||
    res?.headers?.get?.('cf-ray') ||
    ''
  );
}

function buildErrorSuffix(res) {
  const parts = [];
  const reqId = extractRequestId(res);
  if (reqId) parts.push(`请求编号: ${reqId}`);
  if (res?.status === 429) {
    const retryAfter = res?.headers?.get?.('retry-after');
    if (retryAfter) parts.push(`建议等待 ${retryAfter} 秒后再试`);
  }
  return parts.length > 0 ? ` [${parts.join('，')}]` : '';
}

function isTimeoutError(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('aborted')
  );
}

function wrapFetchError(err) {
  if (isTimeoutError(err)) {
    return new Error('请求等待超时：画图耗时较长，后台可能仍在处理或已扣费，请先到平台「使用日志」核对后再决定是否重试，以免重复扣费。');
  }
  return err instanceof Error ? err : new Error(String(err));
}

function isNonRetryableError(err) {
  if (isTimeoutError(err)) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  if (
    msg.includes('unknown parameter') ||
    msg.includes('unsupported parameter') ||
    msg.includes('invalid parameter') ||
    msg.includes('unrecognized field')
  ) {
    return false;
  }
  return (
    msg.includes('(401)') ||
    msg.includes('(402)') ||
    msg.includes('(403)') ||
    msg.includes('(413)') ||
    msg.includes('(429)') ||
    msg.includes('insufficient') ||
    msg.includes('balance') ||
    msg.includes('quota') ||
    msg.includes('余额') ||
    msg.includes('额度') ||
    msg.includes('safety') ||
    msg.includes('moderation_blocked') ||
    msg.includes('blocked by moderation') ||
    msg.includes('content_policy') ||
    msg.includes('policy_violation') ||
    msg.includes('prohibited') ||
    msg.includes('blocked') ||
    msg.includes('violat') ||
    msg.includes('安全') ||
    msg.includes('违规') ||
    msg.includes('敏感')
  );
}

function mapQualityForLegacyOpenAI(quality) {
  const q = String(quality || '').trim().toLowerCase();
  if (q === 'high') return 'hd';
  if (q === 'low' || q === 'medium') return 'standard';
  return '';
}

async function callOpenAIImages({
  profile,
  model,
  prompt,
  refImages,
  count,
  aspectRatio,
  size,
  quality,
  moderation,
  timeoutMs,
  fetchImpl,
}) {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey;
  const authMode = profile.authMode || 'auto';
  const customHeaders = profile.customHeaders || {};

  const primarySize = resolveLinkedPixelSize(aspectRatio, size);

  let json;
  if (refImages.length > 0) {
    const rawUrl = buildEndpointUrl(baseUrl, '/images/edits', 'openai-images');
    const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });
    const headers = buildAuthHeaders({
      protocol: 'openai-images',
      apiKey,
      authMode,
      customHeaders,
    });

    const buildEditForm = ({ sizeVal, qualityVal, moderationVal }) => {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', prompt);
      form.append('n', String(count));
      if (sizeVal) form.append('size', sizeVal);
      if (qualityVal && qualityVal !== 'auto') form.append('quality', qualityVal);
      if (moderationVal && moderationVal !== 'auto') form.append('moderation', moderationVal);

      if (refImages.length === 1) {
        form.append('image', new Blob([refImages[0].buffer], { type: refImages[0].mimeType }), refImages[0].fileName);
      } else {
        for (const img of refImages) {
          form.append('image[]', new Blob([img.buffer], { type: img.mimeType }), img.fileName);
        }
      }
      return form;
    };

    const sendEdit = async (opts) => {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: buildEditForm(opts),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      return { res, text, parsed };
    };

    let editOpts = { sizeVal: primarySize, qualityVal: quality, moderationVal: moderation };
    let editAttempt = await sendEdit(editOpts);
    if (editAttempt.res.status === 400) {
      const errText = (editAttempt.parsed?.error?.message || editAttempt.text || '').toLowerCase();
      if (!isNonRetryableError({ message: errText }) && !isEndpointMismatchError({ message: errText })) {
        const rejectQuality = errText.includes('quality');
        const rejectModeration = errText.includes('moderation');
        const rejectSize = errText.includes('size') || errText.includes('4k') || errText.includes('2k') || errText.includes('1k') || /\d{3,4}x\d{3,4}/.test(errText);
        const genericReject = errText.includes('unknown parameter') || errText.includes('unsupported') || errText.includes('invalid parameter');
        if (rejectQuality || rejectModeration || rejectSize || genericReject) {
          editOpts = {
            sizeVal: rejectSize ? stepDownOpenAISize(editOpts.sizeVal, aspectRatio) : editOpts.sizeVal,
            qualityVal: rejectQuality || genericReject ? 'auto' : editOpts.qualityVal,
            moderationVal: rejectModeration || genericReject ? 'auto' : editOpts.moderationVal,
          };
          editAttempt = await sendEdit(editOpts);
          if (editAttempt.res.status === 400) {
            const err2 = (editAttempt.parsed?.error?.message || editAttempt.text || '').toLowerCase();
            if (!isNonRetryableError({ message: err2 }) && !isEndpointMismatchError({ message: err2 }) && err2.includes('size') && editOpts.sizeVal) {
              editOpts = {
                ...editOpts,
                sizeVal: stepDownOpenAISize(editOpts.sizeVal, aspectRatio),
              };
              editAttempt = await sendEdit(editOpts);
            }
          }
        }
      }
    }

    if (!editAttempt.res.ok) {
      const msg = editAttempt.parsed?.error?.message || editAttempt.parsed?.message || editAttempt.text.slice(0, 260) || `HTTP ${editAttempt.res.status}`;
      throw new Error(`改图请求失败 (${editAttempt.res.status})：${msg}${buildErrorSuffix(editAttempt.res)}`);
    }
    json = editAttempt.parsed;
  } else {
    const rawUrl = buildEndpointUrl(baseUrl, '/images/generations', 'openai-images');
    const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });
    const headers = {
      'Content-Type': 'application/json',
      ...buildAuthHeaders({
        protocol: 'openai-images',
        apiKey,
        authMode,
        customHeaders,
      }),
    };

    const makeBody = ({ includeResponseFormat = true, qualityOverride = quality, includeModeration = true, sizeOverride = undefined } = {}) => {
      const body = {
        model,
        prompt,
        n: count,
      };
      const effectiveSize = sizeOverride !== undefined
        ? sizeOverride
        : primarySize;
      if (effectiveSize) body.size = effectiveSize;
      if (qualityOverride && qualityOverride !== 'auto') body.quality = qualityOverride;
      if (includeModeration && moderation && moderation !== 'auto') body.moderation = moderation;
      if (includeResponseFormat) body.response_format = 'b64_json';
      return body;
    };

    const sendReq = async (bodyObj) => {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      return { res, text, parsed };
    };

    let attempt = await sendReq(makeBody({ includeResponseFormat: true, qualityOverride: quality, includeModeration: true, sizeOverride: primarySize }));
    if (attempt.res.status === 400) {
      const errText = (attempt.parsed?.error?.message || attempt.text || '').toLowerCase();
      if (!isNonRetryableError({ message: errText }) && !isEndpointMismatchError({ message: errText })) {
        const rejectResponseFormat = errText.includes('response_format');
        const rejectQuality = errText.includes('quality');
        const rejectModeration = errText.includes('moderation');
        const rejectSize = errText.includes('size') || errText.includes('4k') || errText.includes('2k') || errText.includes('1k') || /\d{3,4}x\d{3,4}/.test(errText);
        const genericParamReject = errText.includes('unknown parameter') || errText.includes('unsupported') || errText.includes('invalid parameter');
        if (rejectResponseFormat || rejectQuality || rejectModeration || rejectSize || genericParamReject) {
          let nextSize = rejectSize
            ? stepDownOpenAISize(primarySize, aspectRatio)
            : primarySize;
          const legacyQuality = rejectQuality ? mapQualityForLegacyOpenAI(quality) : quality;
          let nextQuality = rejectQuality
            ? (legacyQuality && legacyQuality !== quality ? legacyQuality : 'auto')
            : (genericParamReject ? 'auto' : quality);
          attempt = await sendReq(makeBody({
            includeResponseFormat: !rejectResponseFormat && !genericParamReject,
            qualityOverride: nextQuality,
            includeModeration: !rejectModeration && !genericParamReject,
            sizeOverride: nextSize,
          }));
          // Second step: if stepped size or legacyQuality was still rejected, step down once more cleanly
          if (attempt.res.status === 400) {
            const err2 = (attempt.parsed?.error?.message || attempt.text || '').toLowerCase();
            if (!isNonRetryableError({ message: err2 }) && !isEndpointMismatchError({ message: err2 }) && (err2.includes('size') || err2.includes('quality'))) {
              nextSize = err2.includes('size') ? stepDownOpenAISize(nextSize, aspectRatio) : nextSize;
              nextQuality = err2.includes('quality') ? 'auto' : nextQuality;
              attempt = await sendReq(makeBody({
                includeResponseFormat: !rejectResponseFormat && !genericParamReject,
                qualityOverride: nextQuality,
                includeModeration: !rejectModeration && !genericParamReject,
                sizeOverride: nextSize,
              }));
              // Third step: if standard size fallback from 4K->2K->standard still needed stripping
              if (attempt.res.status === 400 && nextSize) {
                const err3 = (attempt.parsed?.error?.message || attempt.text || '').toLowerCase();
                if (!isNonRetryableError({ message: err3 }) && !isEndpointMismatchError({ message: err3 }) && err3.includes('size')) {
                  attempt = await sendReq(makeBody({
                    includeResponseFormat: !rejectResponseFormat && !genericParamReject,
                    qualityOverride: nextQuality,
                    includeModeration: !rejectModeration && !genericParamReject,
                    sizeOverride: '',
                  }));
                }
              }
            }
          }
        }
      }
    }

    if (!attempt.res.ok) {
      const msg = attempt.parsed?.error?.message || attempt.parsed?.message || attempt.text.slice(0, 260) || `HTTP ${attempt.res.status}`;
      throw new Error(`生图请求失败 (${attempt.res.status})：${msg}${buildErrorSuffix(attempt.res)}`);
    }
    json = attempt.parsed;
  }

  const items = Array.isArray(json?.data) ? json.data : [];
  if (items.length === 0) {
    throw new Error('接口返回成功，但没有包含任何图片数据。');
  }

  const outputImages = [];
  for (const entry of items) {
    if (entry?.b64_json) {
      const buf = Buffer.from(entry.b64_json, 'base64');
      outputImages.push({
        base64: entry.b64_json,
        mimeType: detectImageMime(buf),
      });
    } else if (entry?.url) {
      outputImages.push(await resolveImageUrlToItem(entry.url, { fetchImpl, timeoutMs }));
    }
  }

  if (outputImages.length === 0) {
    throw new Error('接口返回的数据中未找到可用的图片编码或链接。');
  }

  const textNote = items.map((x) => x?.revised_prompt).filter(Boolean).join('\n');
  return { images: outputImages, textNote };
}

async function callOpenAIChatImage({
  profile,
  model,
  prompt,
  refImages,
  aspectRatio,
  timeoutMs,
  fetchImpl,
}) {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey;
  const authMode = profile.authMode || 'auto';
  const customHeaders = profile.customHeaders || {};

  const rawUrl = buildEndpointUrl(baseUrl, '/chat/completions', 'openai-chat');
  const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });
  const headers = {
    'Content-Type': 'application/json',
    ...buildAuthHeaders({
      protocol: 'openai-chat',
      apiKey,
      authMode,
      customHeaders,
    }),
  };

  const userContent = refImages.length > 0
    ? [
        { type: 'text', text: prompt },
        ...refImages.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        })),
      ]
    : prompt;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: userContent }],
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || text.slice(0, 260) || `HTTP ${res.status}`;
    throw new Error(`对话生图接口请求失败 (${res.status})：${msg}${buildErrorSuffix(res)}`);
  }

  const msgObj = json?.choices?.[0]?.message || {};
  const candidates = [];

  if (Array.isArray(msgObj.images)) {
    for (const img of msgObj.images) {
      if (img?.b64_json) {
        const buf = Buffer.from(img.b64_json, 'base64');
        candidates.push({ base64: img.b64_json, mimeType: detectImageMime(buf) });
      } else if (img?.image_url?.url) {
        candidates.push({ url: img.image_url.url });
      } else if (img?.url) {
        candidates.push({ url: img.url });
      }
    }
  }

  candidates.push(...extractImagesFromChatContent(msgObj.content));

  const outputImages = [];
  for (const item of candidates) {
    if (item.base64) {
      outputImages.push({ base64: item.base64, mimeType: item.mimeType || 'image/png' });
    } else if (item.url) {
      outputImages.push(await resolveImageUrlToItem(item.url, { fetchImpl, timeoutMs }));
    }
  }

  const textNote = typeof msgObj.content === 'string'
    ? msgObj.content.replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/g, '[image]').slice(0, 500)
    : '';

  if (outputImages.length === 0) {
    throw new Error(`模型返回了回复但未包含图片。返回片段：${textNote || text.slice(0, 180)}`);
  }

  return { images: outputImages, textNote };
}

async function callGeminiGenerateContent({
  profile,
  model,
  prompt,
  refImages,
  aspectRatio,
  size,
  timeoutMs,
  fetchImpl,
}) {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey;
  const authMode = profile.authMode || 'auto';
  const customHeaders = profile.customHeaders || {};

  const cleanModel = model.startsWith('models/') ? model.slice('models/'.length) : model;
  const rawUrl = buildEndpointUrl(baseUrl, `/models/${encodeURIComponent(cleanModel)}:generateContent`, 'gemini-generate');
  const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });

  const parts = [
    ...refImages.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    })),
    { text: prompt },
  ];

  const makePayload = (includeImageConfig = true) => {
    const generationConfig = {
      responseModalities: ['TEXT', 'IMAGE'],
    };
    if (includeImageConfig) {
      const imageConfig = {};
      if (aspectRatio && aspectRatio !== 'auto') imageConfig.aspectRatio = aspectRatio;
      if (size && ['1K', '2K', '4K'].includes(String(size).toUpperCase())) {
        imageConfig.imageSize = String(size).toUpperCase();
      }
      if (Object.keys(imageConfig).length > 0) {
        generationConfig.imageConfig = imageConfig;
      }
    }
    return {
      contents: [{ role: 'user', parts }],
      generationConfig,
    };
  };

  const sendReq = async (hdrs, bodyObj) => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return { res, text, parsed };
  };

  const headers = {
    'Content-Type': 'application/json',
    ...buildAuthHeaders({ protocol: 'gemini-generate', apiKey, authMode, customHeaders }),
  };

  let attempt = await sendReq(headers, makePayload(true));
  if (attempt.res.status === 400 && attempt.text.toLowerCase().includes('imageconfig')) {
    attempt = await sendReq(headers, makePayload(false));
  }

  if (!attempt.res.ok) {
    const msg = attempt.parsed?.error?.message || attempt.text.slice(0, 260) || `HTTP ${attempt.res.status}`;
    throw new Error(`Gemini 生图请求失败 (${attempt.res.status})：${msg}${buildErrorSuffix(attempt.res)}`);
  }

  const outParts = attempt.parsed?.candidates?.[0]?.content?.parts || [];
  const images = [];
  const texts = [];
  for (const part of outParts) {
    const inline = part?.inlineData || part?.inline_data;
    if (inline?.data) {
      const mimeType = inline.mimeType || inline.mime_type || 'image/png';
      images.push({ base64: inline.data, mimeType });
    } else if (typeof part?.text === 'string' && part.text.trim()) {
      texts.push(part.text.trim());
    }
  }

  if (images.length === 0) {
    throw new Error(`Gemini 接口已响应，但未返回图片内容。${texts.join(' ')}`);
  }

  return { images, textNote: texts.join('\n') };
}

async function callGeminiImagenPredict({
  profile,
  model,
  prompt,
  count,
  aspectRatio,
  timeoutMs,
  fetchImpl,
}) {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey;
  const authMode = profile.authMode || 'auto';
  const customHeaders = profile.customHeaders || {};

  const cleanModel = model.startsWith('models/') ? model.slice('models/'.length) : model;
  const rawUrl = buildEndpointUrl(baseUrl, `/models/${encodeURIComponent(cleanModel)}:predict`, 'gemini-imagen');
  const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });

  const parameters = { sampleCount: count };
  if (aspectRatio && aspectRatio !== 'auto') {
    parameters.aspectRatio = aspectRatio;
  }

  const sendReq = async (hdrs) => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return { res, text, parsed };
  };

  const headers = {
    'Content-Type': 'application/json',
    ...buildAuthHeaders({ protocol: 'gemini-imagen', apiKey, authMode, customHeaders }),
  };
  const attempt = await sendReq(headers);

  if (!attempt.res.ok) {
    const msg = attempt.parsed?.error?.message || attempt.text.slice(0, 260) || `HTTP ${attempt.res.status}`;
    throw new Error(`Imagen 生图请求失败 (${attempt.res.status})：${msg}${buildErrorSuffix(attempt.res)}`);
  }

  const preds = Array.isArray(attempt.parsed?.predictions) ? attempt.parsed.predictions : [];
  const images = preds
    .filter((p) => p?.bytesBase64Encoded)
    .map((p) => ({
      base64: p.bytesBase64Encoded,
      mimeType: p.mimeType || 'image/png',
    }));

  if (images.length === 0) {
    throw new Error('Imagen 接口返回成功，但未包含图片数据。');
  }

  return { images, textNote: '' };
}

function parseSseEvents(rawText) {
  const events = [];
  const blocks = String(rawText || '').split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;
    const payload = dataLines.join('\n');
    if (payload === '[DONE]') continue;
    try {
      events.push(JSON.parse(payload));
    } catch {}
  }
  return events;
}

async function callOpenAIResponsesImage({
  profile,
  model,
  prompt,
  refImages,
  aspectRatio,
  size,
  quality,
  moderation,
  timeoutMs,
  fetchImpl,
}) {
  const baseUrl = normalizeBaseUrl(profile.baseUrl);
  const apiKey = profile.apiKey;
  const authMode = profile.authMode || 'auto';
  const customHeaders = profile.customHeaders || {};

  const rawUrl = buildEndpointUrl(baseUrl, '/responses', 'openai-responses');
  const url = appendQueryKeyIfNeeded(rawUrl, { apiKey, authMode });
  const headers = {
    'Content-Type': 'application/json',
    ...buildAuthHeaders({
      protocol: 'openai-responses',
      apiKey,
      authMode,
      customHeaders,
    }),
  };

  const input = refImages.length > 0
    ? [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            ...refImages.map((img) => ({
              type: 'input_image',
              image_url: `data:${img.mimeType};base64,${img.base64}`,
            })),
          ],
        },
      ]
    : prompt;

  const isDirectImageModel = /image|imagine|flux|sd|dall-e|seedream|kolors|wan/i.test(model);
  const bodyObj = { model, input };
  if (!isDirectImageModel) {
    const toolDef = { type: 'image_generation' };
    const resolvedSize = resolveLinkedPixelSize(aspectRatio, size);
    if (resolvedSize) toolDef.size = resolvedSize;
    if (quality && quality !== 'auto') toolDef.quality = quality;
    if (moderation && moderation !== 'auto') toolDef.moderation = moderation;
    bodyObj.tools = [toolDef];
    bodyObj.tool_choice = { type: 'image_generation' };
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyObj),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || text.slice(0, 260) || `HTTP ${res.status}`;
    throw new Error(`Responses 生图请求失败 (${res.status})：${msg}${buildErrorSuffix(res)}`);
  }

  const outputImages = [];
  const textNotes = [];

  if (json && typeof json === 'object') {
    const outputs = Array.isArray(json.output) ? json.output : [];
    for (const item of outputs) {
      if (item?.type === 'image_generation_call') {
        if (item.result) {
          const buf = Buffer.from(item.result, 'base64');
          outputImages.push({ base64: item.result, mimeType: detectImageMime(buf) });
        } else if (item.url) {
          outputImages.push(await resolveImageUrlToItem(item.url, { fetchImpl, timeoutMs }));
        }
      } else if (Array.isArray(item?.content)) {
        for (const c of item.content) {
          if (c?.type === 'output_image' && c?.image_url) {
            outputImages.push(await resolveImageUrlToItem(c.image_url, { fetchImpl, timeoutMs }));
          } else if (typeof c?.text === 'string') {
            for (const found of extractImagesFromChatContent(c.text)) {
              if (found.url) outputImages.push(await resolveImageUrlToItem(found.url, { fetchImpl, timeoutMs }));
            }
            textNotes.push(c.text);
          }
        }
      }
    }
    if (outputImages.length === 0 && typeof json.output_text === 'string') {
      for (const found of extractImagesFromChatContent(json.output_text)) {
        if (found.url) outputImages.push(await resolveImageUrlToItem(found.url, { fetchImpl, timeoutMs }));
      }
      textNotes.push(json.output_text);
    }
  } else {
    // Handle SSE stream output: prefer final image_generation_call.result, fall back to last partial_image_b64
    const events = parseSseEvents(text);
    let finalResultB64 = '';
    let lastPartialB64 = '';
    for (const ev of events) {
      if (ev?.type === 'response.image_generation_call.partial_image' && ev?.partial_image_b64) {
        lastPartialB64 = ev.partial_image_b64;
      } else if (ev?.item?.type === 'image_generation_call' && ev?.item?.result) {
        finalResultB64 = ev.item.result;
      } else if (ev?.result && typeof ev.result === 'string' && ev.type?.includes('image_generation_call')) {
        finalResultB64 = ev.result;
      } else if (Array.isArray(ev?.response?.output)) {
        for (const out of ev.response.output) {
          if (out?.type === 'image_generation_call' && out?.result) {
            finalResultB64 = out.result;
          }
        }
      }
    }
    const chosen = finalResultB64 || lastPartialB64;
    if (chosen) {
      const buf = Buffer.from(chosen, 'base64');
      outputImages.push({ base64: chosen, mimeType: detectImageMime(buf) });
    }
  }

  if (outputImages.length === 0) {
    throw new Error(`Responses 接口已响应，但未包含图片数据。${textNotes.join(' ').slice(0, 180)}`);
  }

  return { images: outputImages, textNote: textNotes.join('\n').slice(0, 400) };
}

function buildTargetPaths(images, { outputPath, outputDir }) {
  const defaultDir = outputDir && outputDir.trim()
    ? path.resolve(outputDir.trim())
    : path.join(os.homedir(), 'Desktop');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rand = crypto.randomBytes(3).toString('hex');

  if (outputPath && outputPath.trim()) {
    const resolved = path.resolve(outputPath.trim());
    const parsed = path.parse(resolved);
    return images.map((img, idx) => {
      const ext = parsed.ext || MIME_TO_EXT[img.mimeType] || '.png';
      const suffix = images.length > 1 ? `-${idx + 1}` : '';
      return path.join(parsed.dir, `${parsed.name}${suffix}${ext}`);
    });
  }

  return images.map((img, idx) => {
    const ext = MIME_TO_EXT[img.mimeType] || '.png';
    const suffix = images.length > 1 ? `-${idx + 1}` : '';
    return path.join(defaultDir, `agy-image-${stamp}-${rand}${suffix}${ext}`);
  });
}

function isEndpointMismatchError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('not supported on the chat completions endpoint') ||
    msg.includes('not supported on the images') ||
    msg.includes('not supported on this endpoint') ||
    msg.includes('unsupported endpoint') ||
    msg.includes('use /v1/images') ||
    msg.includes('use /v1/chat') ||
    msg.includes('does not support chat') ||
    msg.includes('(404)') ||
    msg.includes('(405)') ||
    msg.includes('(501)')
  );
}

function getProtocolExecutionPlan(protocol, modelName, modelMeta = null, baseUrl = '') {
  if (protocol === 'gemini-generate' || protocol === 'gemini-imagen' || protocol === 'openai-responses') {
    return [protocol];
  }
  if (protocol === 'openai-auto') {
    const declared = Array.isArray(modelMeta?.endpoints) ? modelMeta.endpoints : [];
    if (declared.length > 0) {
      const preferGeminiFirst = /\/v1beta$/i.test(String(baseUrl || '').trim().replace(/\/+$/, ''));
      const priority = preferGeminiFirst
        ? ['gemini-generate', 'gemini-imagen', 'openai-images', 'openai-chat', 'openai-responses']
        : ['openai-images', 'openai-chat', 'openai-responses', 'gemini-generate', 'gemini-imagen'];
      const sorted = priority.filter((p) => declared.includes(p));
      if (sorted.length > 0) return sorted;
    }
    const preferChat = /gemini|nano-banana|banana|4o-image|midjourney|^mj\b/i.test(String(modelName || ''));
    return preferChat ? ['openai-chat', 'openai-images'] : ['openai-images', 'openai-chat'];
  }
  if (protocol === 'openai-chat') {
    return ['openai-chat', 'openai-images'];
  }
  return ['openai-images', 'openai-chat'];
}

export async function generateImagesWithProfile({
  profile,
  model,
  prompt,
  imagePaths = [],
  count = 1,
  aspectRatio = 'auto',
  size = 'auto',
  quality = 'auto',
  moderation = 'auto',
  outputDir = '',
  outputPath = '',
  saveToDisk = true,
  timeoutMs = 180000,
  fetchImpl = fetch,
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    throw new Error('请提供生图画面描述（prompt）。');
  }
  if (!profile?.apiKey) {
    throw new Error(`配置「${profile?.name || '默认配置'}」尚未填写 API Key，请先到插件设置页填写。`);
  }
  const cleanModel = String(model || profile?.defaultModel || '').trim();
  if (!cleanModel) {
    throw new Error(`配置「${profile?.name || '默认配置'}」尚未设置默认生图模型。`);
  }

  const finalPrompt = appendAspectRatioHintToPrompt(cleanPrompt, aspectRatio);
  const refImages = readReferenceImages(imagePaths);
  const safeCount = Math.max(1, Math.min(4, Number.parseInt(count, 10) || 1));
  const modelMeta = Array.isArray(profile?.models)
    ? profile.models.find((m) => m?.id === cleanModel)
    : null;

  const runByProtocol = async (proto) => {
    try {
      switch (proto) {
        case 'openai-chat':
          return await callOpenAIChatImage({
            profile,
            model: cleanModel,
            prompt: finalPrompt,
            refImages,
            aspectRatio,
            timeoutMs,
            fetchImpl,
          });
        case 'openai-responses':
          return await callOpenAIResponsesImage({
            profile,
            model: cleanModel,
            prompt: finalPrompt,
            refImages,
            aspectRatio,
            size,
            quality,
            moderation,
            timeoutMs,
            fetchImpl,
          });
        case 'gemini-generate':
          return await callGeminiGenerateContent({
            profile,
            model: cleanModel,
            prompt: finalPrompt,
            refImages,
            aspectRatio,
            size,
            timeoutMs,
            fetchImpl,
          });
        case 'gemini-imagen':
          if (refImages.length > 0) {
            throw new Error('Imagen 原生接口暂不支持传参考图改图，请改用 Gemini 原生或对话生图接口。');
          }
          return await callGeminiImagenPredict({
            profile,
            model: cleanModel,
            prompt: finalPrompt,
            count: safeCount,
            aspectRatio,
            timeoutMs,
            fetchImpl,
          });
        case 'openai-images':
        default:
          return await callOpenAIImages({
            profile,
            model: cleanModel,
            prompt: finalPrompt,
            refImages,
            count: safeCount,
            aspectRatio,
            size,
            quality,
            moderation,
            timeoutMs,
            fetchImpl,
          });
      }
    } catch (err) {
      throw wrapFetchError(err);
    }
  };

  const plan = getProtocolExecutionPlan(profile.protocol, cleanModel, modelMeta, profile.baseUrl);
  let usedProtocol = plan[0];
  let result;
  let primaryErr = null;

  for (let i = 0; i < plan.length; i += 1) {
    const candidateProto = plan[i];
    try {
      result = await runByProtocol(candidateProto);
      usedProtocol = candidateProto;
      break;
    } catch (err) {
      if (i === 0) primaryErr = err;
      const canFallback = i + 1 < plan.length &&
        !isNonRetryableError(err) &&
        (profile.protocol === 'openai-auto' || isEndpointMismatchError(err));
      if (!canFallback) {
        throw primaryErr || err;
      }
    }
  }

  const targetPaths = saveToDisk
    ? buildTargetPaths(result.images, { outputPath, outputDir })
    : [];

  const savedImages = result.images.map((img, idx) => {
    const buffer = Buffer.from(img.base64, 'base64');
    const dims = readImageDimensions(buffer);
    let filePath = '';
    if (saveToDisk && targetPaths[idx]) {
      fs.mkdirSync(path.dirname(targetPaths[idx]), { recursive: true });
      fs.writeFileSync(targetPaths[idx], buffer);
      filePath = targetPaths[idx];
    }
    return {
      filePath,
      mimeType: img.mimeType,
      bytes: buffer.length,
      width: dims.width,
      height: dims.height,
      base64: img.base64,
    };
  });

  return {
    ok: true,
    profileId: profile.id,
    profileName: profile.name,
    protocol: usedProtocol,
    model: cleanModel,
    textNote: result.textNote || '',
    images: savedImages,
  };
}
