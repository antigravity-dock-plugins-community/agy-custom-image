/**
 * Generates the self-contained browser script injected via CDP into Antigravity pages.
 * Renders a pill-bordered image-model trigger beside the native model selector and a
 * theme-adaptive popover with vendor brand icons, hover submenus, and the
 * Obsidian Prism Lite nebula/starfield slider (GPL-3.0, adapted from obsidian-prism-lite).
 */
export function buildInjectedScriptSource(initialState) {
  const serializedInitial = JSON.stringify(initialState || null);

  return `(() => {
  'use strict';

  const INSTANCE_KEY = '__agyCustomImageUI';
  if (window[INSTANCE_KEY] && typeof window[INSTANCE_KEY].dispose === 'function') {
    try { window[INSTANCE_KEY].dispose(); } catch {}
  }

  let state = ${serializedInitial};
  let isOpen = false;
  let searchQuery = '';
  let activeSliderKindOverride = '';
  let hoveredVendorId = '';
  let hoverCloseTimer = null;
  let hoverOpenTimer = null;
  let mountQueued = false;
  let suppressEchoUntil = 0;

  let triggerHost = null;
  let triggerShadow = null;
  let triggerBtn = null;
  let popoverHost = null;
  let popoverShadow = null;
  let activeTriggerEl = null;

  // Persistent in-place references while popover is open (prevents flash on updates)
  let uiRefs = null;

  const abort = new AbortController();
  const { signal } = abort;

  function dispatchAction(payload) {
    suppressEchoUntil = Date.now() + 260;
    try {
      if (typeof window.__agyCustomImageDispatch === 'function') {
        window.__agyCustomImageDispatch(JSON.stringify(payload));
      }
    } catch {}
  }

  function svgEl(tag, attrs = {}, children = []) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    for (const child of children) el.appendChild(child);
    return el;
  }

  // Official brand SVG paths (adapted from Obsidian Prism Lite / model-glyph-crystal.js & animated-icons.js, GPL-3.0)
  const GEMINI_SPARK_PATH = 'M12 1.2c.25 0 .47.17.53.41c.21.79.48 1.56.8 2.31c1.23 2.86 3.39 5.02 6.25 6.25c.75.32 1.52.59 2.31.8c.24.06.41.28.41.53s-.17.47-.41.53a16 16 0 0 0-2.31.8c-2.86 1.23-5.02 3.39-6.25 6.25c-.32.75-.59 1.52-.8 2.31a.55.55 0 0 1-.53.41a.55.55 0 0 1-.53-.41a16 16 0 0 0-.8-2.31c-1.23-2.86-3.39-5.02-6.25-6.25a16 16 0 0 0-2.31-.8A.55.55 0 0 1 1.2 12c0-.25.17-.47.41-.53c.79-.21 1.56-.48 2.31-.8c2.86-1.23 5.02-3.39 6.25-6.25c.32-.75.59-1.52.8-2.31c.06-.24.28-.41.53-.41Z';
  const OPENAI_PATH = 'M20.562 10.188c.25-.688.313-1.376.25-2.063c-.062-.687-.312-1.375-.625-2c-.562-.937-1.375-1.687-2.312-2.125c-1-.437-2.063-.562-3.125-.312c-.5-.5-1.063-.938-1.688-1.25S11.687 2 11 2a5.17 5.17 0 0 0-3 .938c-.875.624-1.5 1.5-1.813 2.5c-.75.187-1.375.5-2 .875c-.562.437-1 1-1.375 1.562c-.562.938-.75 2-.625 3.063a5.44 5.44 0 0 0 1.25 2.874a4.7 4.7 0 0 0-.25 2.063c.063.688.313 1.375.625 2c.563.938 1.375 1.688 2.313 2.125c1 .438 2.062.563 3.125.313c.5.5 1.062.937 1.687 1.25S12.312 22 13 22a5.17 5.17 0 0 0 3-.937c.875-.625 1.5-1.5 1.812-2.5a4.54 4.54 0 0 0 1.938-.875c.562-.438 1.062-.938 1.375-1.563c.562-.937.75-2 .625-3.062c-.125-1.063-.5-2.063-1.188-2.876m-7.5 10.5c-1 0-1.75-.313-2.437-.875c0 0 .062-.063.125-.063l4-2.312a.5.5 0 0 0 .25-.25a.57.57 0 0 0 .062-.313V11.25l1.688 1v4.625a3.685 3.685 0 0 1-3.688 3.813M5 17.25c-.438-.75-.625-1.625-.438-2.5c0 0 .063.063.125.063l4 2.312a.56.56 0 0 0 .313.063c.125 0 .25 0 .312-.063l4.875-2.812v1.937l-4.062 2.375A3.7 3.7 0 0 1 7.312 19c-1-.25-1.812-.875-2.312-1.75M3.937 8.563a3.8 3.8 0 0 1 1.938-1.626v4.751c0 .124 0 .25.062.312a.5.5 0 0 0 .25.25l4.875 2.813l-1.687 1l-4-2.313a3.7 3.7 0 0 1-1.75-2.25c-.25-.937-.188-2.062.312-2.937M17.75 11.75l-4.875-2.812l1.687-1l4 2.312c.625.375 1.125.875 1.438 1.5s.5 1.313.437 2.063a3.7 3.7 0 0 1-.75 1.937c-.437.563-1 1-1.687 1.25v-4.75c0-.125 0-.25-.063-.312c0 0-.062-.126-.187-.188m1.687-2.5s-.062-.062-.125-.062l-4-2.313c-.125-.062-.187-.062-.312-.062s-.25 0-.313.062L9.812 9.688V7.75l4.063-2.375c.625-.375 1.312-.5 2.062-.5c.688 0 1.375.25 2 .688c.563.437 1.063 1 1.313 1.625s.312 1.375.187 2.062m-10.5 3.5l-1.687-1V7.063c0-.688.187-1.438.562-2C8.187 4.438 8.75 4 9.375 3.688a3.37 3.37 0 0 1 2.062-.313c.688.063 1.375.375 1.938.813c0 0-.063.062-.125.062l-4 2.313a.5.5 0 0 0-.25.25c-.063.125-.063.187-.063.312zm.875-2L12 9.5l2.187 1.25v2.5L12 14.5l-2.188-1.25z';

  function makeVendorIcon(vendorId, size = 15, isDark = false) {
    if (vendorId === 'google' || vendorId === 'builtin') {
      const clipGroup = svgEl('g', { style: "clip-path:path('" + GEMINI_SPARK_PATH + "')" }, [
        svgEl('g', { style: 'filter:blur(2.6px)' }, [
          svgEl('ellipse', { cx: '9.4', cy: '4.4', rx: '7.0', ry: '6.0', fill: '#EA4335' }),
          svgEl('ellipse', { cx: '4.6', cy: '13.2', rx: '6.2', ry: '5.6', fill: '#FBBC04' }),
          svgEl('ellipse', { cx: '10.4', cy: '20.2', rx: '6.6', ry: '5.6', fill: '#34A853' }),
          svgEl('ellipse', { cx: '18.0', cy: '10.8', rx: '6.8', ry: '6.4', fill: '#3B82F6' }),
        ]),
      ]);
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('path', { d: GEMINI_SPARK_PATH, fill: '#4285F4' }),
        clipGroup,
      ]);
    }

    if (vendorId === 'openai') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('path', {
          d: OPENAI_PATH,
          fill: isDark ? '#34d399' : '#10a37f',
          'fill-rule': 'evenodd',
        }),
      ]);
    }

    if (vendorId === 'alibaba') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('path', {
          d: 'M12 2.4L20.6 7.4v9.2L12 21.6l-8.6-5V7.4L12 2.4z',
          stroke: isDark ? '#818cf8' : '#615ced',
          'stroke-width': '2',
          'stroke-linejoin': 'round',
        }),
        svgEl('path', {
          d: 'M12 7.2c.4 2.4 2.2 4.2 4.8 4.8c-2.6.6-4.4 2.4-4.8 4.8c-.4-2.4-2.2-4.2-4.8-4.8c2.6-.6 4.4-2.4 4.8-4.8z',
          fill: isDark ? '#a5b4fc' : '#615ced',
        }),
      ]);
    }

    if (vendorId === 'xai') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('path', { d: 'M4.5 19.5L15.2 4.5h3.2L7.7 19.5H4.5z', fill: 'currentColor' }),
        svgEl('path', { d: 'M15.4 19.5l-3.6-5.2l1.8-2.5l5.4 7.7h-3.6zM5.6 4.5h3.5l3 4.3l-1.8 2.4L5.6 4.5z', fill: 'currentColor', opacity: '0.82' }),
      ]);
    }

    if (vendorId === 'flux' || vendorId === 'stability') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('path', { d: 'M12 3.2L20.5 18.8H3.5L12 3.2z', stroke: isDark ? '#c084fc' : '#7c3aed', 'stroke-width': '2', 'stroke-linejoin': 'round' }),
        svgEl('path', { d: 'M12 9.4l4.1 7.2H7.9L12 9.4z', fill: isDark ? '#c084fc' : '#7c3aed' }),
      ]);
    }

    if (vendorId === 'bytedance') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
        svgEl('rect', { x: '4', y: '6', width: '3.2', height: '12', rx: '1.6', fill: '#3c8ce7' }),
        svgEl('rect', { x: '9.5', y: '9.5', width: '3.2', height: '8.5', rx: '1.6', fill: '#00c6ff' }),
        svgEl('rect', { x: '15', y: '4.5', width: '3.2', height: '14.5', rx: '1.6', fill: '#38bdf8' }),
      ]);
    }

    if (vendorId === 'midjourney') {
      return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'stroke': 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
        svgEl('path', { d: 'M5 16c4-3.5 4.8-8.5 3.5-11.5c3.8 1.5 7 5.5 7.5 11.5' }),
        svgEl('path', { d: 'M12.5 16c2.5-2.5 3.2-6 2.5-8.5c2.2 1.2 4 4.2 4.2 8.5' }),
        svgEl('path', { d: 'M3.5 19c4.5-1.2 12.5-1.2 17 0' }),
      ]);
    }

    return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, [
      svgEl('path', { d: GEMINI_SPARK_PATH, fill: isDark ? '#93c5fd' : '#4f46e5' }),
    ]);
  }

  function inferVendorIdFromModel(modelId) {
    const s = String(modelId || '').toLowerCase();
    if (!s) return 'other';
    if (s.includes('gpt') || s.includes('dall-e') || s.includes('dalle') || s.includes('openai')) return 'openai';
    if (s.includes('gemini') || s.includes('imagen') || s.includes('nano-banana') || s.includes('nanobanana')) return 'google';
    if (s.includes('qwen') || s.includes('wan')) return 'alibaba';
    if (s.includes('grok')) return 'xai';
    if (s.includes('flux') || s.includes('kontext')) return 'flux';
    if (s.includes('seedream') || s.includes('doubao') || s.includes('jimeng')) return 'bytedance';
    if (s.includes('midjourney') || /^mj[-_]/.test(s)) return 'midjourney';
    return 'other';
  }

  function makeChevronDown(size = 12) {
    return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
      svgEl('path', { d: 'M4.5 6.2L8 9.7l3.5-3.5' }),
    ]);
  }

  function makeChevronRight(size = 12) {
    return svgEl('svg', { width: String(size), height: String(size), viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
      svgEl('path', { d: 'M6 4.2L9.8 8 6 11.8' }),
    ]);
  }

  function makeSearchIcon() {
    return svgEl('svg', { width: '13', height: '13', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
      svgEl('circle', { cx: '11', cy: '11', r: '7' }),
      svgEl('path', { d: 'M20 20l-3.5-3.5' }),
    ]);
  }

  function makeCheckIcon() {
    return svgEl('svg', { width: '14', height: '14', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
      svgEl('path', { d: 'M3.5 8.3l3 3 6-6.3' }),
    ]);
  }

  // ── Obsidian Prism Lite Slider Math & Deterministic Starfield (GPL-3.0) ───
  const PARTICLE_COUNT = 22;
  const GOLDEN_RATIO = 0.6180339887498949;
  const STARFIELD_MIN = 0.5;
  const MAX_SPEED_FACTOR = 2;
  const _SF_MEAN = 1.5;
  const _SF_SPR = 0.08;

  function clamp01(v) {
    const n = Number(v);
    return !Number.isFinite(n) || n <= 0 ? 0 : n >= 1 ? 1 : n;
  }

  function starHash01(index, salt) {
    const value = ((index + 1) * (salt || 1) * 2654435761) % 4294967296;
    return ((value >>> 8) % 1000) / 1000;
  }

  const STAR_SLOTS = [10, 21, 1, 8, 19, 6, 17, 4, 15, 2, 13, 20, 0, 11, 18, 9, 16, 7, 14, 5, 12, 3];
  const PARTICLES = (() => {
    const out = [];
    const byPhase = [];
    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const b = STARFIELD_MIN + (1 - STARFIELD_MIN) * starHash01(i, 61);
      out.push({
        id: i,
        y: 0,
        phase: ((i + 1) * GOLDEN_RATIO) % 1,
        brightness: Math.round(b * 1000) / 1000,
      });
      byPhase.push(i);
    }
    byPhase.sort((a, b) => out[a].phase - out[b].phase);
    for (let r = 0; r < PARTICLE_COUNT; r += 1) {
      out[byPhase[r]].y = Math.round((8 + (STAR_SLOTS[r] / (PARTICLE_COUNT - 1)) * 84) * 100) / 100;
    }
    return out;
  })();

  function parseHexRgb(hex) {
    const clean = String(hex || '').replace(/^#/, '');
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function mixHex(hexA, hexB, t) {
    const ratio = clamp01(t);
    const a = parseHexRgb(hexA);
    const b = parseHexRgb(hexB);
    const r = Math.round(a[0] + (b[0] - a[0]) * ratio);
    const g = Math.round(a[1] + (b[1] - a[1]) * ratio);
    const bl = Math.round(a[2] + (b[2] - a[2]) * ratio);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
  }

  function cesEnergyForPct(pct) {
    const p = clamp01(pct);
    return p <= 0 ? 0 : p;
  }

  function cesFillColorFor(pct) {
    const p = clamp01(pct);
    if (p <= 0) return '#4d93f8';
    if (p <= 0.5) return mixHex('#4d93f8', '#9333ea', p / 0.5);
    return mixHex('#9333ea', '#4c1d95', (p - 0.5) / 0.5);
  }

  function cesFillBackgroundFor(pct) {
    const p = clamp01(pct);
    if (p <= 1e-6) return '#4d93f8';
    const endColor = cesFillColorFor(p);
    if (p <= 0.5 + 1e-6) {
      return 'linear-gradient(90deg, #4d93f8 0%, ' + endColor + ' 100%)';
    }
    const stopMid = Math.round((0.5 / p) * 100);
    return 'linear-gradient(90deg, #4d93f8 0%, #9333ea ' + stopMid + '%, ' + endColor + ' 100%)';
  }

  function cesValueColorFor(idx, count) {
    if (count <= 1 || idx <= 0) return '#4d93f8';
    if (idx >= count - 1) return '#8b5cf6';
    return mixHex('#4d93f8', '#8b5cf6', idx / Math.max(1, count - 1));
  }

  function cesStarDurationFor(idx, speedFactor) {
    const speed = Math.min(MAX_SPEED_FACTOR, Math.max(0.35, speedFactor));
    const spread = 1 - _SF_SPR + 2 * _SF_SPR * starHash01(idx, 29);
    return (_SF_MEAN * MAX_SPEED_FACTOR) / speed * spread;
  }

  function cesStarDelayFor(idx, duration) {
    const phase = PARTICLES[idx].phase;
    const jitter = starHash01(idx, 53) * 0.03;
    return -((phase + jitter) % 1) * duration;
  }

  function cesDetentTargetIndex(currentIndex, ptrPct, count) {
    if (count <= 1) return 0;
    const p = clamp01(ptrPct);
    if (typeof currentIndex !== 'number' || currentIndex < 0 || currentIndex >= count) {
      return Math.max(0, Math.min(count - 1, Math.round(p * (count - 1))));
    }
    const step = 1 / (count - 1);
    const thr = 1 / 3;
    let idx = currentIndex;
    const curCenter = idx * step;
    if (p >= curCenter) {
      while (idx < count - 1 && p >= (idx + thr) * step - 1e-9) idx += 1;
    } else {
      while (idx > 0 && p <= (idx - thr) * step + 1e-9) idx -= 1;
    }
    return idx;
  }

  function findChatModelTrigger() {
    const toolbarTrigger = document.querySelector('[data-testid="input-box-bottom-toolbar"] [data-testid="model-selector-trigger"]');
    if (toolbarTrigger) return toolbarTrigger;
    const directTrigger = document.querySelector('[data-testid="model-selector-trigger"]');
    if (directTrigger) return directTrigger;
    const toolbarPills = document.querySelectorAll('[data-testid="input-box-bottom-toolbar"] [data-testid="model-selector-mode-pill"]');
    if (toolbarPills.length > 0) return toolbarPills[toolbarPills.length - 1];
    const anyPills = document.querySelectorAll('[data-testid="model-selector-mode-pill"]');
    if (anyPills.length > 0) return anyPills[anyPills.length - 1];
    return null;
  }

  function detectThemeTokens() {
    const rootStyle = getComputedStyle(document.documentElement);
    const bodyStyle = document.body ? getComputedStyle(document.body) : rootStyle;
    const bgStr = bodyStyle.backgroundColor || rootStyle.getPropertyValue('--background').trim() || '';
    const colorScheme = (rootStyle.colorScheme || bodyStyle.colorScheme || '').toLowerCase();

    let isDark = colorScheme === 'dark' ||
      (colorScheme.includes('dark') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    const nums = bgStr.match(/[\\d.]+/g)?.map(Number);
    if (nums && nums.length >= 3 && (nums[3] ?? 1) > 0.15) {
      const lum = (0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2]) / 255;
      isDark = lum < 0.48;
    } else if (document.documentElement.classList.contains('dark')) {
      isDark = true;
    }

    const hasGlassPlugin = Boolean(
      document.getElementById('ag-prism-lite-style') ||
      document.querySelector('[data-ag-lite-owned]') ||
      document.querySelector('[id*="agy-beautify"], [data-agy-beautify]')
    );

    const modelTrigger = findChatModelTrigger();
    const triggerCs = modelTrigger ? getComputedStyle(modelTrigger) : null;
    const primaryVar = rootStyle.getPropertyValue('--primary').trim();
    const secondaryVar = rootStyle.getPropertyValue('--secondary').trim();
    const fgVar = rootStyle.getPropertyValue('--foreground').trim();
    const mutedFgVar = rootStyle.getPropertyValue('--muted-foreground').trim();
    const popoverVar = rootStyle.getPropertyValue('--popover').trim();
    const borderVar = rootStyle.getPropertyValue('--border').trim();

    const accent = primaryVar || (isDark ? '#60a5fa' : '#2563eb');
    const textPrimary = (triggerCs && triggerCs.color) || fgVar || (isDark ? '#e8edf7' : '#0f172a');
    const textMuted = mutedFgVar || (isDark ? '#9aa6bf' : '#5b6b82');
    const fontFamily = (triggerCs && triggerCs.fontFamily) || bodyStyle.fontFamily || 'system-ui, -apple-system, sans-serif';

    const pillBorder = isDark ? 'rgba(255, 255, 255, 0.17)' : 'rgba(15, 23, 42, 0.14)';
    const pillBg = isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.62)';
    const pillHoverBg = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(255, 255, 255, 0.92)';
    const pillHoverBorder = isDark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(37, 99, 235, 0.36)';
    const pillShadow = isDark
      ? '0 1px 2px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.06)'
      : '0 1px 2px rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.72)';

    let surface;
    let subSurface;
    let cardInner;
    let hoverBg;
    let activeBg;
    let border;
    let shadow;
    let backdrop;

    if (hasGlassPlugin) {
      backdrop = 'blur(24px) saturate(168%)';
      if (isDark) {
        surface = 'rgba(22, 26, 36, 0.80)';
        subSurface = 'rgba(26, 30, 42, 0.90)';
        cardInner = 'rgba(255, 255, 255, 0.045)';
        hoverBg = 'rgba(255, 255, 255, 0.08)';
        activeBg = 'rgba(96, 165, 250, 0.16)';
        border = 'rgba(255, 255, 255, 0.12)';
        shadow = '0 22px 52px -12px rgba(0, 0, 0, 0.56), 0 0 0 1px rgba(255, 255, 255, 0.07) inset';
      } else {
        surface = 'rgba(255, 255, 255, 0.84)';
        subSurface = 'rgba(252, 253, 255, 0.92)';
        cardInner = 'rgba(241, 245, 252, 0.72)';
        hoverBg = 'rgba(15, 23, 42, 0.055)';
        activeBg = 'rgba(37, 99, 235, 0.10)';
        border = 'rgba(15, 23, 42, 0.10)';
        shadow = '0 20px 48px -12px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(255, 255, 255, 0.62) inset';
      }
    } else {
      backdrop = 'none';
      if (isDark) {
        surface = popoverVar || '#181c24';
        subSurface = popoverVar || '#1d222c';
        cardInner = 'rgba(255, 255, 255, 0.045)';
        hoverBg = secondaryVar || 'rgba(255, 255, 255, 0.07)';
        activeBg = 'rgba(96, 165, 250, 0.15)';
        border = borderVar || 'rgba(255, 255, 255, 0.12)';
        shadow = '0 16px 40px -10px rgba(0, 0, 0, 0.52)';
      } else {
        surface = popoverVar || '#ffffff';
        subSurface = popoverVar || '#ffffff';
        cardInner = '#f4f7fb';
        hoverBg = secondaryVar || '#eef3fa';
        activeBg = 'rgba(37, 99, 235, 0.09)';
        border = borderVar || 'rgba(15, 23, 42, 0.11)';
        shadow = '0 16px 38px -10px rgba(15, 23, 42, 0.16)';
      }
    }

    return {
      isDark,
      hasGlassPlugin,
      accent,
      textPrimary,
      textMuted,
      fontFamily,
      pillBorder,
      pillBg,
      pillHoverBg,
      pillHoverBorder,
      pillShadow,
      surface,
      subSurface,
      cardInner,
      hoverBg,
      activeBg,
      border,
      shadow,
      backdrop,
      builtinAccent: isDark ? '#fbbf24' : '#d97706',
      builtinSoft: isDark ? 'rgba(251, 191, 36, 0.15)' : 'rgba(217, 119, 6, 0.11)',
    };
  }

  function applyHostVars(host, tokens) {
    if (!host) return;
    host.style.setProperty('--ci-font', tokens.fontFamily);
    host.style.setProperty('--ci-text', tokens.textPrimary);
    host.style.setProperty('--ci-muted', tokens.textMuted);
    host.style.setProperty('--ci-accent', tokens.accent);
    host.style.setProperty('--ci-pill-border', tokens.pillBorder);
    host.style.setProperty('--ci-pill-bg', tokens.pillBg);
    host.style.setProperty('--ci-pill-hover-bg', tokens.pillHoverBg);
    host.style.setProperty('--ci-pill-hover-border', tokens.pillHoverBorder);
    host.style.setProperty('--ci-pill-shadow', tokens.pillShadow);
    host.style.setProperty('--ci-surface', tokens.surface);
    host.style.setProperty('--ci-sub-surface', tokens.subSurface);
    host.style.setProperty('--ci-card-inner', tokens.cardInner);
    host.style.setProperty('--ci-hover', tokens.hoverBg);
    host.style.setProperty('--ci-active-bg', tokens.activeBg);
    host.style.setProperty('--ci-border', tokens.border);
    host.style.setProperty('--ci-shadow', tokens.shadow);
    host.style.setProperty('--ci-blur', tokens.backdrop);
    host.style.setProperty('--ci-builtin', tokens.builtinAccent);
    host.style.setProperty('--ci-builtin-soft', tokens.builtinSoft);
  }

  const TRIGGER_CSS = \`
    :host {
      display: inline-flex;
      align-items: center;
      min-width: 0;
      flex: 0 1 auto;
      margin-left: 4px;
      font-family: var(--ci-font, system-ui, -apple-system, sans-serif);
    }
    .ci-trigger {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      max-width: 162px;
      padding: 0 8px 0 7px;
      border: 1px solid var(--ci-pill-border);
      border-radius: 9999px;
      background: var(--ci-pill-bg);
      box-shadow: var(--ci-pill-shadow);
      color: var(--ci-text);
      font-family: inherit;
      font-size: 12.5px;
      line-height: 1;
      cursor: pointer;
      user-select: none;
      outline: none;
      transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, color 140ms ease;
      min-width: 0;
    }
    .ci-trigger:hover,
    .ci-trigger[aria-expanded="true"] {
      background: var(--ci-pill-hover-bg);
      border-color: var(--ci-pill-hover-border);
    }
    .ci-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ci-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 500;
      opacity: 0.94;
    }
    .ci-chev {
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      opacity: 0.65;
      transition: transform 150ms ease;
    }
    .ci-trigger[aria-expanded="true"] .ci-chev {
      transform: rotate(180deg);
    }
  \`;

  const POPOVER_CSS = \`
    :host {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      pointer-events: none;
      font-family: var(--ci-font, system-ui, -apple-system, sans-serif);
      color: var(--ci-text);
      font-size: 13px;
    }
    * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
    .ci-backdrop {
      position: fixed;
      inset: 0;
      pointer-events: auto;
      background: transparent;
    }
    .ci-card {
      position: fixed;
      width: 294px;
      border-radius: 16px;
      background: var(--ci-surface);
      backdrop-filter: var(--ci-blur);
      -webkit-backdrop-filter: var(--ci-blur);
      border: 1px solid var(--ci-border);
      box-shadow: var(--ci-shadow);
      padding: 8px;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      animation: ciPopIn 130ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes ciPopIn {
      from { opacity: 0; transform: translateY(4px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .ci-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 6px 0;
      gap: 8px;
    }
    .ci-title {
      font-size: 12px;
      font-weight: 500;
      color: var(--ci-muted);
    }
    .ci-badge {
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--ci-card-inner);
      color: var(--ci-muted);
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      border: 1px solid var(--ci-border);
    }
    .ci-badge[data-channel="builtin"] {
      background: var(--ci-builtin-soft);
      color: var(--ci-builtin);
      border-color: transparent;
    }
    .ci-search-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 29px;
      padding: 0 9px;
      border-radius: 9px;
      background: var(--ci-card-inner);
      border: 1px solid var(--ci-border);
      color: var(--ci-muted);
    }
    .ci-search-wrap:focus-within {
      border-color: var(--ci-accent);
    }
    .ci-search-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      color: var(--ci-text);
      font-family: inherit;
      font-size: 12.5px;
      user-select: text;
      -webkit-user-select: text;
    }
    .ci-search-input::placeholder {
      color: var(--ci-muted);
      opacity: 0.78;
    }
    .ci-search-clear {
      border: none;
      background: transparent;
      color: var(--ci-muted);
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
      padding: 0 2px;
    }
    .ci-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 32px;
      padding: 5px 8px;
      border: none;
      border-radius: 10px;
      background: transparent;
      color: var(--ci-text);
      font-family: inherit;
      font-size: 13px;
      text-align: left;
      cursor: pointer;
      transition: background-color 110ms ease;
    }
    .ci-row:hover,
    .ci-row[data-hovered="true"] {
      background: var(--ci-hover);
    }
    .ci-row[data-selected="true"] {
      background: var(--ci-active-bg);
    }
    .ci-row-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }
    .ci-brand-slot {
      width: 16px;
      height: 16px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ci-row-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 450;
    }
    .ci-row-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      color: var(--ci-muted);
    }
    .ci-pill {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--ci-border);
      color: var(--ci-muted);
      line-height: 1.45;
    }
    .ci-pill-builtin {
      background: var(--ci-builtin-soft);
      color: var(--ci-builtin);
      border-color: transparent;
      font-weight: 500;
    }
    .ci-active-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ci-accent);
      flex-shrink: 0;
    }
    .ci-divider {
      height: 1px;
      background: var(--ci-border);
      margin: 1px 4px;
    }
    .ci-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 214px;
      overflow-y: auto;
      padding-right: 1px;
    }
    .ci-list::-webkit-scrollbar,
    .ci-sub-list::-webkit-scrollbar {
      width: 5px;
    }
    .ci-list::-webkit-scrollbar-thumb,
    .ci-sub-list::-webkit-scrollbar-thumb {
      background: var(--ci-border);
      border-radius: 999px;
    }
    .ci-empty {
      padding: 14px 8px;
      text-align: center;
      font-size: 12px;
      color: var(--ci-muted);
      line-height: 1.5;
    }

    /* ── Obsidian Prism Lite Nebula/Starfield Effort Slider CSS (GPL-3.0) ── */
    .ci-slider-card {
      border-radius: 12px;
      background: var(--ci-card-inner);
      border: 1px solid var(--ci-border);
      padding: 8px 10px 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: box-shadow 0.2s ease, background-color 0.2s ease, border-color 0.2s ease;
    }
    .ci-slider-card[data-max="true"] {
      box-shadow: inset 0 0 0 1px rgba(139, 92, 246, 0.42), 0 0 14px -4px rgba(139, 92, 246, 0.42);
      background: rgba(139, 92, 246, 0.06);
    }
    .ci-slider-card[data-disabled="true"] {
      opacity: 0.72;
    }
    .ci-slider-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      line-height: 16px;
    }
    .ci-slider-title-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .ci-slider-title {
      font-size: 12px;
      font-weight: 500;
      color: var(--ci-text);
      opacity: 0.92;
    }
    .ci-kind-toggle {
      border: 1px solid var(--ci-border);
      background: transparent;
      color: var(--ci-muted);
      font-family: inherit;
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      cursor: pointer;
    }
    .ci-kind-toggle:hover {
      color: var(--ci-text);
      background: var(--ci-hover);
    }
    .ces-ag-effort-value {
      position: relative;
      z-index: 1;
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      transition: color 0.15s ease;
    }
    .ces-ag-effort-value::before {
      content: '';
      position: absolute;
      inset: -4px -8px;
      border-radius: 999px;
      background: radial-gradient(ellipse at center, rgba(255, 255, 255, 0.78) 0%, var(--ces-glow-color, rgba(192, 132, 252, 0.7)) 42%, rgba(192, 132, 252, 0) 76%);
      filter: blur(5px);
      transform: scale(0.85) translateZ(0);
      pointer-events: none;
      opacity: 0;
      z-index: -1;
    }
    .ces-ag-effort-value::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 52px;
      height: 26px;
      border-radius: 999px;
      transform: translate3d(-50%, -50%, 0) scale(0.6);
      background: radial-gradient(ellipse at center, var(--ces-glow-color, rgba(168, 85, 247, 0.85)) 0%, var(--ces-glow-color, rgba(168, 85, 247, 0.45)) 45%, rgba(168, 85, 247, 0) 75%);
      filter: blur(9px);
      pointer-events: none;
      opacity: 0;
      z-index: -1;
    }
    @keyframes ces-glow-flash {
      0% { opacity: 0.95; transform: translate3d(-50%, -50%, 0) scale(0.65); }
      25% { opacity: 1; transform: translate3d(-50%, -50%, 0) scale(1.15); }
      100% { opacity: 0; transform: translate3d(-50%, -50%, 0) scale(1.5); }
    }
    @keyframes ces-text-bloom {
      0% { opacity: 0.85; transform: scale(0.9); }
      30% { opacity: 1; transform: scale(1.12); }
      100% { opacity: 0; transform: scale(1.25); }
    }
    .ces-ag-effort-value.is-glowing::before {
      animation: ces-text-bloom 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .ces-ag-effort-value.is-glowing::after {
      animation: ces-glow-flash 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    @keyframes ces-sweep {
      0% { transform: translate3d(100%, 0, 0); }
      100% { transform: translate3d(-100%, 0, 0); }
    }
    @keyframes ces-star-sweep {
      0% { transform: translate3d(var(--ces-fill, 14px), 0, 0); opacity: 0; }
      6% { opacity: 1; }
      94% { opacity: 1; }
      100% { transform: translate3d(0, 0, 0); opacity: 0; }
    }
    .ces-inline {
      width: 100%;
      padding-top: 2px;
    }
    .ces-track {
      position: relative;
      width: 100%;
      height: 28px;
      border-radius: 999px;
      background: rgba(128, 128, 145, 0.18);
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.24), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
      cursor: pointer;
      touch-action: none;
      transition: opacity 0.15s ease, box-shadow 0.2s ease;
    }
    .ces-inline[data-energy="1"] .ces-track {
      box-shadow: 0 0 12px rgba(168, 85, 247, 0.46), inset 0 1px 2px rgba(0, 0, 0, 0.24);
    }
    .ces-inline[data-energy="0"] .ces-star,
    .ces-inline[data-energy="0"] .ces-energy__sweep,
    .ces-star:not([data-star-live="1"]) {
      animation-play-state: paused;
    }
    .ces-track-clip {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      overflow: hidden;
      pointer-events: none;
    }
    .ces-fill-clip {
      position: absolute;
      inset: 0;
      overflow: hidden;
      transform: translate3d(calc(var(--ces-fill, 14px) - 100%), 0, 0);
      pointer-events: none;
      will-change: transform;
      transition: transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-inline.is-dragging .ces-fill-clip,
    .ces-inline.is-dragging .ces-stars-clip,
    .ces-inline.is-dragging .ces-knob-rail {
      transition: none;
    }
    .ces-fill {
      position: absolute;
      inset: 0;
      background: var(--ces-fill-bg, #4d93f8);
      transform: translate3d(calc(100% - var(--ces-fill, 14px)), 0, 0);
      pointer-events: none;
      will-change: transform;
      transition: transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-inline.is-dragging .ces-fill,
    .ces-inline.is-dragging .ces-stars {
      transition: none;
    }
    .ces-energy {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      pointer-events: none;
      opacity: var(--ces-energy, 0);
      background: linear-gradient(90deg, #3b1178 0%, #6d28d9 30%, #9333ea 62%, #c084fc 100%);
      transform-origin: left center;
      transform: scaleX(var(--ces-fill-scale, 0.05)) translateZ(0);
      will-change: transform, opacity;
      transition: opacity 0.18s ease, transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-energy__sweep {
      position: absolute;
      inset: 0;
      background: linear-gradient(100deg, transparent 18%, rgba(255, 255, 255, 0.3) 50%, transparent 82%);
      transform: translate3d(100%, 0, 0);
      animation: ces-sweep 2.4s linear infinite;
      pointer-events: none;
      will-change: transform;
    }
    .ces-stars-clip {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
      transform: translate3d(calc(var(--ces-fill, 14px) - 100%), 0, 0);
      will-change: transform;
      transition: transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-stars {
      position: absolute;
      inset: 0;
      opacity: var(--ces-star-opacity, 0);
      pointer-events: none;
      transform: translate3d(calc(100% - var(--ces-fill, 14px)), 0, 0);
      will-change: transform, opacity;
      transition: opacity 0.18s ease, transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-star {
      position: absolute;
      left: 0;
      width: 100%;
      height: 3px;
      margin-top: -1.5px;
      pointer-events: none;
      will-change: transform, opacity;
      animation-name: ces-star-sweep;
      animation-timing-function: linear;
      animation-iteration-count: infinite;
    }
    .ces-star__dot {
      position: absolute;
      left: 0;
      top: 0;
      width: 3px;
      height: 3px;
      margin-left: -1.5px;
      border-radius: 50%;
      background: #f5f3ff;
      box-shadow: 0 0 5px rgba(216, 180, 254, 0.95);
      opacity: var(--ces-b, 1);
      transform: scale(var(--ces-b, 1));
    }
    .ces-ticks {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .ces-tick {
      position: absolute;
      top: 50%;
      width: 3px;
      height: 3px;
      margin: -1.5px 0 0 -1.5px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.28);
      pointer-events: none;
      transition: background-color 0.12s ease;
    }
    .ces-tick.is-on {
      background: rgba(255, 255, 255, 0.72);
    }
    .ces-knob-rail {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 14px;
      right: 14px;
      pointer-events: none;
      transform: translate3d(calc(var(--ces-pct, 0) * 100%), 0, 0);
      will-change: transform;
      transition: transform 0.14s cubic-bezier(0.2, 0.85, 0.25, 1);
    }
    .ces-knob {
      position: absolute;
      top: 50%;
      left: 0;
      width: 28px;
      height: 28px;
      margin: -14px 0 0 -14px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 5px rgba(0, 0, 0, 0.34), 0 0 0 0.5px rgba(0, 0, 0, 0.06);
      pointer-events: none;
    }
    .ci-steps {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
    }
    .ci-step-btn {
      border: none;
      background: transparent;
      color: var(--ci-muted);
      font-family: inherit;
      font-size: 11px;
      padding: 2px 0;
      border-radius: 6px;
      cursor: pointer;
      text-align: center;
      transition: color 110ms ease, background-color 110ms ease;
    }
    .ci-step-btn:hover:not(:disabled) {
      color: var(--ci-text);
      background: var(--ci-hover);
    }
    .ci-step-btn[data-active="true"] {
      color: var(--ci-accent);
      font-weight: 600;
    }
    .ci-builtin-note {
      font-size: 11.5px;
      color: var(--ci-muted);
      line-height: 1.45;
    }
    .ci-ratio-row {
      display: flex;
      align-items: center;
      gap: 4px;
      padding-top: 2px;
      flex-wrap: wrap;
    }
    .ci-ratio-label {
      font-size: 11px;
      color: var(--ci-muted);
      margin-right: 2px;
    }
    .ci-ratio-chip {
      border: 1px solid var(--ci-border);
      background: transparent;
      color: var(--ci-muted);
      font-family: inherit;
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      cursor: pointer;
      line-height: 1.35;
    }
    .ci-ratio-chip:hover {
      background: var(--ci-hover);
      color: var(--ci-text);
    }
    .ci-ratio-chip[data-active="true"] {
      background: var(--ci-active-bg);
      color: var(--ci-accent);
      border-color: var(--ci-accent);
      font-weight: 600;
    }
    .ci-submenu {
      position: fixed;
      width: 268px;
      border-radius: 14px;
      background: var(--ci-sub-surface);
      backdrop-filter: var(--ci-blur);
      -webkit-backdrop-filter: var(--ci-blur);
      border: 1px solid var(--ci-border);
      box-shadow: var(--ci-shadow);
      padding: 8px;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 5px;
      animation: ciPopIn 110ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .ci-sub-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 2px 6px 5px;
      border-bottom: 1px solid var(--ci-border);
    }
    .ci-sub-title-wrap {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .ci-sub-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--ci-text);
    }
    .ci-sub-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 292px;
      overflow-y: auto;
      padding-right: 1px;
    }
  \`;

  function ensureTriggerMounted() {
    mountQueued = false;
    if (signal.aborted) return;

    if (!state || state.enabled === false || state.showChatModelSwitcher === false) {
      if (triggerHost && triggerHost.isConnected) triggerHost.remove();
      closePopover();
      return;
    }

    const modelTrigger = findChatModelTrigger();
    if (!modelTrigger) return;

    let anchorContainer = null;
    let insertAfterNode = null;
    let cursor = modelTrigger;
    for (let depth = 0; depth < 8 && cursor; depth += 1, cursor = cursor.parentElement) {
      const parent = cursor.parentElement;
      if (!parent) break;
      const pcs = getComputedStyle(parent);
      if (
        (pcs.display === 'flex' || pcs.display === 'inline-flex') &&
        pcs.flexDirection === 'row'
      ) {
        if (parent.classList.contains('agy-composer-footer')) {
          anchorContainer = cursor === modelTrigger ? parent : cursor;
          insertAfterNode = cursor === modelTrigger ? modelTrigger : null;
        } else {
          anchorContainer = parent;
          insertAfterNode = cursor;
        }
        break;
      }
    }
    if (!anchorContainer) return;

    if (!triggerHost) {
      triggerHost = document.createElement('span');
      triggerHost.setAttribute('data-agy-custom-image-trigger', '');
      triggerShadow = triggerHost.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = TRIGGER_CSS;
      triggerBtn = document.createElement('button');
      triggerBtn.type = 'button';
      triggerBtn.className = 'ci-trigger';
      triggerBtn.setAttribute('aria-haspopup', 'dialog');
      triggerBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isOpen) closePopover();
        else openPopover(triggerBtn);
      }, { signal });
      triggerShadow.append(style, triggerBtn);
    }

    if (insertAfterNode && insertAfterNode.parentElement === anchorContainer) {
      if (insertAfterNode.nextElementSibling !== triggerHost) {
        insertAfterNode.insertAdjacentElement('afterend', triggerHost);
      }
    } else if (triggerHost.parentElement !== anchorContainer) {
      anchorContainer.appendChild(triggerHost);
    }
    updateTriggerAppearance();
  }

  function updateTriggerAppearance() {
    if (!triggerHost || !triggerBtn || !state) return;
    const tokens = detectThemeTokens();
    applyHostVars(triggerHost, tokens);

    const isBuiltin = state.activeChannel === 'builtin';
    const label = state.shortLabel || (isBuiltin ? 'Nano Banana 2.1' : '生图模型');
    const vendorId = isBuiltin
      ? 'builtin'
      : (state.activeVendorId || inferVendorIdFromModel(state.defaultModel));

    triggerBtn.setAttribute('data-channel', isBuiltin ? 'builtin' : 'custom');
    triggerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    triggerBtn.title = isBuiltin
      ? '当前生图通道：AGY 自带 Nano Banana 2.1（点击切换）'
      : '当前生图模型：' + (state.defaultModel || label) + '（点击切换）';

    triggerBtn.replaceChildren();
    const iconWrap = document.createElement('span');
    iconWrap.className = 'ci-icon';
    iconWrap.appendChild(makeVendorIcon(vendorId, 14, tokens.isDark));

    const labelSpan = document.createElement('span');
    labelSpan.className = 'ci-label';
    labelSpan.textContent = label;

    const chevWrap = document.createElement('span');
    chevWrap.className = 'ci-chev';
    chevWrap.appendChild(makeChevronDown(11));

    triggerBtn.append(iconWrap, labelSpan, chevWrap);
  }

  function closePopover() {
    isOpen = false;
    hoveredVendorId = '';
    searchQuery = '';
    uiRefs = null;
    if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
    if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
    if (popoverHost && popoverHost.isConnected) {
      popoverHost.remove();
    }
    if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'false');
  }

  function openPopover(btn) {
    activeTriggerEl = btn;
    isOpen = true;
    hoveredVendorId = '';
    searchQuery = '';
    activeSliderKindOverride = '';
    if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'true');
    renderPopover();
  }

  function selectBuiltinInPlace() {
    if (state) {
      const nextVendors = (state.vendorGroups || []).map((g) => ({
        ...g,
        hasActive: false,
        models: g.models.map((m) => ({ ...m, selected: false })),
      }));
      state = {
        ...state,
        activeChannel: 'builtin',
        activeVendorId: 'google',
        shortLabel: 'Nano Banana 2.1',
        slider: {
          ...(state.slider || {}),
          recommendedKind: 'builtin',
          disabled: true,
        },
        vendorGroups: nextVendors,
      };
    }
    dispatchAction({ type: 'select-builtin' });
    updateTriggerAppearance();
    syncPopoverInPlace();
  }

  function selectModelInPlace(profileId, modelId) {
    const lower = String(modelId || '').toLowerCase();
    const isQuality = lower.includes('gpt-image') || lower.includes('chatgpt-image') || lower.includes('dall-e') || lower.includes('dalle');
    const vendorId = inferVendorIdFromModel(modelId);
    if (state) {
      const stripped = modelId.includes('/') ? modelId.slice(modelId.lastIndexOf('/') + 1) : modelId;
      const nextVendors = (state.vendorGroups || []).map((g) => {
        let hasActive = false;
        const models = g.models.map((m) => {
          const sel = m.id === modelId && m.profileId === profileId;
          if (sel) hasActive = true;
          return { ...m, selected: sel };
        });
        return { ...g, hasActive, models };
      });
      state = {
        ...state,
        activeChannel: 'custom',
        defaultProfileId: profileId,
        defaultModel: modelId,
        activeVendorId: vendorId,
        shortLabel: stripped,
        slider: {
          ...(state.slider || {}),
          recommendedKind: isQuality ? 'quality' : 'size',
          disabled: false,
        },
        vendorGroups: nextVendors,
      };
      activeSliderKindOverride = '';
    }
    dispatchAction({ type: 'select-model', profileId, modelId });
    updateTriggerAppearance();
    syncPopoverInPlace();
  }

  function renderPopover() {
    if (!isOpen || !state) return;

    if (!popoverHost) {
      popoverHost = document.createElement('div');
      popoverHost.setAttribute('data-agy-custom-image-popover', '');
      popoverShadow = popoverHost.attachShadow({ mode: 'open' });
    }

    const tokens = detectThemeTokens();
    applyHostVars(popoverHost, tokens);

    if (!popoverHost.isConnected) {
      document.body.appendChild(popoverHost);
    }

    popoverShadow.replaceChildren();
    const styleEl = document.createElement('style');
    styleEl.textContent = POPOVER_CSS;

    const backdrop = document.createElement('div');
    backdrop.className = 'ci-backdrop';
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) {
        e.preventDefault();
        closePopover();
      }
    });

    const card = document.createElement('div');
    card.className = 'ci-card';
    card.addEventListener('mousedown', (e) => e.stopPropagation());

    // Header
    const header = document.createElement('div');
    header.className = 'ci-header';
    const title = document.createElement('span');
    title.className = 'ci-title';
    title.textContent = '生图模型';
    const badge = document.createElement('span');
    badge.className = 'ci-badge';
    header.append(title, badge);
    card.appendChild(header);

    // Search input
    const searchWrap = document.createElement('div');
    searchWrap.className = 'ci-search-wrap';
    searchWrap.appendChild(makeSearchIcon());
    const searchInput = document.createElement('input');
    searchInput.className = 'ci-search-input';
    searchInput.type = 'text';
    searchInput.placeholder = '搜索生图厂商或模型...';
    searchInput.value = searchQuery;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ci-search-clear';
    clearBtn.textContent = '×';
    clearBtn.style.display = searchQuery ? '' : 'none';
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.style.display = searchQuery ? '' : 'none';
      hoveredVendorId = '';
      renderBodyList();
    });
    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      searchInput.value = '';
      clearBtn.style.display = 'none';
      renderBodyList();
      searchInput.focus();
    });
    searchWrap.append(searchInput, clearBtn);
    card.appendChild(searchWrap);

    // Built-in Nano Banana 2.1 pinned row
    const builtinBtn = document.createElement('button');
    builtinBtn.type = 'button';
    builtinBtn.className = 'ci-row';
    const bLeft = document.createElement('span');
    bLeft.className = 'ci-row-left';
    const bIconSlot = document.createElement('span');
    bIconSlot.className = 'ci-brand-slot';
    bIconSlot.appendChild(makeVendorIcon('builtin', 15, tokens.isDark));
    const bText = document.createElement('span');
    bText.className = 'ci-row-text';
    bText.textContent = 'Nano Banana 2.1';
    bLeft.append(bIconSlot, bText);
    const bRight = document.createElement('span');
    bRight.className = 'ci-row-right';
    const bPill = document.createElement('span');
    bPill.className = 'ci-pill ci-pill-builtin';
    bPill.textContent = 'AGY 自带';
    const bCheckWrap = document.createElement('span');
    bCheckWrap.style.color = tokens.builtinAccent;
    bCheckWrap.style.display = 'inline-flex';
    bCheckWrap.appendChild(makeCheckIcon());
    bRight.append(bPill, bCheckWrap);
    builtinBtn.append(bLeft, bRight);
    builtinBtn.addEventListener('click', () => selectBuiltinInPlace());
    builtinBtn.addEventListener('mouseenter', () => scheduleClearHover());
    card.appendChild(builtinBtn);

    const divider = document.createElement('div');
    divider.className = 'ci-divider';
    card.appendChild(divider);

    const bodyList = document.createElement('div');
    bodyList.className = 'ci-list';
    card.appendChild(bodyList);

    // Persistent Slider Card container (never torn down during drags/clicks)
    const sliderCard = document.createElement('div');
    sliderCard.className = 'ci-slider-card';
    card.appendChild(sliderCard);

    // Submenu container
    const submenu = document.createElement('div');
    submenu.className = 'ci-submenu';
    submenu.style.display = 'none';
    submenu.addEventListener('mouseenter', () => {
      if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
    });
    submenu.addEventListener('mouseleave', () => scheduleClearHover());
    submenu.addEventListener('mousedown', (e) => e.stopPropagation());

    popoverShadow.append(styleEl, backdrop, card, submenu);

    // Build Slider inner structure ONCE so animations & stars never reset/flash
    const sHead = document.createElement('div');
    sHead.className = 'ci-slider-head';
    const sTitleGroup = document.createElement('span');
    sTitleGroup.className = 'ci-slider-title-group';
    const sTitle = document.createElement('span');
    sTitle.className = 'ci-slider-title';
    const sToggle = document.createElement('button');
    sToggle.type = 'button';
    sToggle.className = 'ci-kind-toggle';
    sToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const curKind = getActiveSliderKind();
      activeSliderKindOverride = curKind === 'quality' ? 'size' : 'quality';
      syncSliderInPlace(false);
    });
    sTitleGroup.append(sTitle, sToggle);

    const sVal = document.createElement('span');
    sVal.className = 'ces-ag-effort-value';
    sHead.append(sTitleGroup, sVal);

    const sNote = document.createElement('div');
    sNote.className = 'ci-builtin-note';
    sNote.textContent = 'AGY 自带 Nano Banana 2.1 由系统自动控制画质与尺寸';

    const cesInline = document.createElement('div');
    cesInline.className = 'ces-inline';
    const cesTrack = document.createElement('div');
    cesTrack.className = 'ces-track';
    const cesClip = document.createElement('div');
    cesClip.className = 'ces-track-clip';
    const cesFillClip = document.createElement('div');
    cesFillClip.className = 'ces-fill-clip';
    const cesFill = document.createElement('div');
    cesFill.className = 'ces-fill';
    cesFillClip.appendChild(cesFill);
    const cesEnergy = document.createElement('div');
    cesEnergy.className = 'ces-energy';
    const cesSweep = document.createElement('div');
    cesSweep.className = 'ces-energy__sweep';
    cesEnergy.appendChild(cesSweep);
    const cesStarsClip = document.createElement('div');
    cesStarsClip.className = 'ces-stars-clip';
    const cesStars = document.createElement('div');
    cesStars.className = 'ces-stars';
    const starNodes = PARTICLES.map((p) => {
      const starEl = document.createElement('span');
      starEl.className = 'ces-star';
      starEl.style.top = p.y + '%';
      const dotEl = document.createElement('span');
      dotEl.className = 'ces-star__dot';
      dotEl.style.setProperty('--ces-b', p.brightness.toFixed(3));
      starEl.appendChild(dotEl);
      cesStars.appendChild(starEl);
      return { el: starEl, meta: p };
    });
    cesStarsClip.appendChild(cesStars);
    cesClip.append(cesFillClip, cesEnergy, cesStarsClip);

    const cesTicks = document.createElement('div');
    cesTicks.className = 'ces-ticks';
    const cesKnobRail = document.createElement('div');
    cesKnobRail.className = 'ces-knob-rail';
    const cesKnob = document.createElement('div');
    cesKnob.className = 'ces-knob';
    cesKnobRail.appendChild(cesKnob);
    cesTrack.append(cesClip, cesTicks, cesKnobRail);
    cesInline.appendChild(cesTrack);

    const sStepsRow = document.createElement('div');
    sStepsRow.className = 'ci-steps';

    const sRatioRow = document.createElement('div');
    sRatioRow.className = 'ci-ratio-row';

    sliderCard.append(sHead, sNote, cesInline, sStepsRow, sRatioRow);

    uiRefs = {
      tokens,
      card,
      badge,
      builtinBtn,
      bCheckWrap,
      bodyList,
      submenu,
      sliderCard,
      sTitle,
      sToggle,
      sVal,
      sNote,
      cesInline,
      cesTrack,
      cesFill,
      cesEnergy,
      cesStars,
      starNodes,
      cesTicks,
      cesKnobRail,
      sStepsRow,
      sRatioRow,
      lastAnchoredRow: null,
      lastSliderRenderKey: '',
    };

    // Smooth pointer dragging physics on cesTrack
    let dragging = false;
    let dragActiveIdx = 0;

    function getPctFromPointer(clientX) {
      const rect = cesTrack.getBoundingClientRect();
      const usable = Math.max(1, rect.width - 28);
      return clamp01((clientX - (rect.left + 14)) / usable);
    }

    function applyVisualSliderPct(pct, idx, steps, animateGlow) {
      const rectWidth = cesTrack.getBoundingClientRect().width || 256;
      const usable = Math.max(1, rectWidth - 28);
      const fillPx = 14 + pct * usable;
      const energy = cesEnergyForPct(pct);
      const scale = Math.max(0.05, Math.min(1, fillPx / Math.max(1, rectWidth)));

      cesInline.style.setProperty('--ces-fill', fillPx.toFixed(1) + 'px');
      cesInline.style.setProperty('--ces-pct', String(pct));
      cesInline.style.setProperty('--ces-energy', String(energy > 0 ? Math.min(1, energy * 0.96) : 0));
      cesInline.style.setProperty('--ces-fill-scale', scale.toFixed(4));
      cesInline.style.setProperty('--ces-fill-bg', cesFillBackgroundFor(pct));
      cesInline.setAttribute('data-energy', energy > 0.01 ? '1' : '0');

      const isMax = steps.length > 1 && idx >= steps.length - 1;
      sliderCard.setAttribute('data-max', isMax ? 'true' : 'false');

      const starOpacity = energy > 0 ? Math.round((0.55 + 0.45 * energy) * 1000) / 1000 : 0;
      cesInline.style.setProperty('--ces-star-opacity', String(starOpacity));
      const speedFactor = Math.min(MAX_SPEED_FACTOR, Math.max(0.35, 2 * energy));
      const visibleStars = Math.round(energy * PARTICLE_COUNT);
      for (let i = 0; i < starNodes.length; i += 1) {
        const sn = starNodes[i];
        if (i < visibleStars) {
          sn.el.setAttribute('data-star-live', '1');
          sn.el.style.opacity = '1';
          const dur = cesStarDurationFor(i, speedFactor);
          const delay = cesStarDelayFor(i, dur);
          sn.el.style.animationDuration = dur.toFixed(3) + 's';
          sn.el.style.animationDelay = delay.toFixed(3) + 's';
        } else {
          sn.el.removeAttribute('data-star-live');
          sn.el.style.opacity = '0';
        }
      }

      const tickChildren = cesTicks.children;
      for (let i = 0; i < tickChildren.length; i += 1) {
        tickChildren[i].classList.toggle('is-on', i <= idx);
      }

      const valCol = cesValueColorFor(idx, steps.length);
      sVal.style.color = valCol;
      sVal.style.setProperty('--ces-glow-color', valCol);
      const stepBtns = sStepsRow.children;
      for (let i = 0; i < stepBtns.length; i += 1) {
        const active = i === idx;
        stepBtns[i].setAttribute('data-active', active ? 'true' : 'false');
        stepBtns[i].style.color = active ? valCol : '';
      }
      if (animateGlow) {
        sVal.classList.remove('is-glowing');
        void sVal.offsetWidth;
        sVal.classList.add('is-glowing');
      }
    }

    function commitStep(stepIndex, animateGlow) {
      const { kind, spec } = getActiveSliderDescriptor();
      const steps = spec?.steps || [];
      const chosen = steps[stepIndex];
      if (!chosen) return;
      const pct = steps.length > 1 ? stepIndex / (steps.length - 1) : 0;
      const changed = spec.value !== chosen.value;
      sVal.textContent = chosen.label;
      if (kind === 'quality') {
        if (state.slider?.quality) state.slider.quality.value = chosen.value;
        state.defaultQuality = chosen.value;
        if (changed) dispatchAction({ type: 'set-quality', value: chosen.value });
      } else {
        if (state.slider?.size) state.slider.size.value = chosen.value;
        state.defaultSize = chosen.value;
        if (changed) dispatchAction({ type: 'set-size', value: chosen.value });
      }
      applyVisualSliderPct(pct, stepIndex, steps, animateGlow && changed);
    }

    cesTrack.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.activeChannel === 'builtin' || state.slider?.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      const { spec } = getActiveSliderDescriptor();
      const steps = spec?.steps || [];
      if (steps.length <= 1) return;

      dragging = true;
      cesInline.classList.add('is-dragging');
      try { cesTrack.setPointerCapture(e.pointerId); } catch {}
      dragActiveIdx = Math.max(0, steps.findIndex((s) => s.value === spec.value));

      const p0 = getPctFromPointer(e.clientX);
      const nextIdx = cesDetentTargetIndex(dragActiveIdx, p0, steps.length);
      dragActiveIdx = nextIdx;
      sVal.textContent = steps[nextIdx].label;
      applyVisualSliderPct(p0, nextIdx, steps, false);
    });

    cesTrack.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const { spec } = getActiveSliderDescriptor();
      const steps = spec?.steps || [];
      const p = getPctFromPointer(e.clientX);
      const nextIdx = cesDetentTargetIndex(dragActiveIdx, p, steps.length);
      if (nextIdx !== dragActiveIdx) {
        dragActiveIdx = nextIdx;
        commitStep(nextIdx, true);
      }
      applyVisualSliderPct(p, dragActiveIdx, steps, false);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      cesInline.classList.remove('is-dragging');
      try { cesTrack.releasePointerCapture(e.pointerId); } catch {}
      commitStep(dragActiveIdx, true);
    };
    cesTrack.addEventListener('pointerup', endDrag);
    cesTrack.addEventListener('pointercancel', endDrag);

    uiRefs.applyVisualSliderPct = applyVisualSliderPct;
    uiRefs.commitStep = commitStep;

    syncPopoverInPlace();
    positionCard();
  }

  function getActiveSliderKind() {
    const sliderInfo = state?.slider || {};
    if (state?.activeChannel === 'builtin' || sliderInfo.disabled) return 'builtin';
    return activeSliderKindOverride || (sliderInfo.recommendedKind === 'quality' ? 'quality' : 'size');
  }

  function getActiveSliderDescriptor() {
    const sliderInfo = state?.slider || {};
    const kind = getActiveSliderKind();
    return {
      kind,
      spec: kind === 'quality' ? sliderInfo.quality : sliderInfo.size,
    };
  }

  function scheduleClearHover() {
    if (hoverOpenTimer) { clearTimeout(hoverOpenTimer); hoverOpenTimer = null; }
    if (hoverCloseTimer) clearTimeout(hoverCloseTimer);
    hoverCloseTimer = setTimeout(() => {
      hoveredVendorId = '';
      if (uiRefs?.submenu) uiRefs.submenu.style.display = 'none';
      if (uiRefs?.bodyList) {
        for (const el of uiRefs.bodyList.querySelectorAll('.ci-row')) {
          el.removeAttribute('data-hovered');
        }
      }
    }, 150);
  }

  function positionCard() {
    if (!uiRefs?.card) return;
    const card = uiRefs.card;
    const rect = (activeTriggerEl || triggerBtn)?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardRect = card.getBoundingClientRect();
    let left = rect ? rect.left : 24;
    if (left + cardRect.width > vw - 12) left = Math.max(12, vw - cardRect.width - 12);
    if (left < 12) left = 12;

    let top = rect ? rect.top - cardRect.height - 8 : vh - cardRect.height - 72;
    if (top < 12) {
      top = rect ? Math.min(vh - cardRect.height - 12, rect.bottom + 8) : 12;
    }
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(Math.max(12, top)) + 'px';
  }

  function renderSubmenu(vendorGroup, anchorRow) {
    if (!uiRefs) return;
    const { submenu, card, tokens } = uiRefs;
    if (!vendorGroup) {
      submenu.style.display = 'none';
      return;
    }
    uiRefs.lastAnchoredRow = anchorRow || uiRefs.lastAnchoredRow;
    submenu.replaceChildren();

    const subHead = document.createElement('div');
    subHead.className = 'ci-sub-head';
    const subTitleWrap = document.createElement('span');
    subTitleWrap.className = 'ci-sub-title-wrap';
    const iconSlot = document.createElement('span');
    iconSlot.className = 'ci-brand-slot';
    iconSlot.appendChild(makeVendorIcon(vendorGroup.id, 14, tokens.isDark));
    const subTitle = document.createElement('span');
    subTitle.className = 'ci-sub-title';
    subTitle.textContent = vendorGroup.name + ' (' + vendorGroup.models.length + ')';
    subTitleWrap.append(iconSlot, subTitle);
    subHead.appendChild(subTitleWrap);
    submenu.appendChild(subHead);

    const subList = document.createElement('div');
    subList.className = 'ci-sub-list';

    for (const m of vendorGroup.models) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ci-row';
      row.setAttribute('data-selected', m.selected ? 'true' : 'false');

      const left = document.createElement('span');
      left.className = 'ci-row-left';
      const mIcon = document.createElement('span');
      mIcon.className = 'ci-brand-slot';
      mIcon.appendChild(makeVendorIcon(m.vendorId || vendorGroup.id, 14, tokens.isDark));
      const txt = document.createElement('span');
      txt.className = 'ci-row-text';
      txt.textContent = m.id;
      txt.title = m.id;
      left.append(mIcon, txt);

      const right = document.createElement('span');
      right.className = 'ci-row-right';
      if ((state.profileCount || 1) > 1 && m.profileName) {
        const pTag = document.createElement('span');
        pTag.className = 'ci-pill';
        pTag.textContent = m.profileName;
        right.appendChild(pTag);
      }
      if (m.selected) {
        const chk = document.createElement('span');
        chk.style.color = tokens.accent;
        chk.style.display = 'inline-flex';
        chk.appendChild(makeCheckIcon());
        right.appendChild(chk);
      }

      row.append(left, right);
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        selectModelInPlace(m.profileId, m.id);
      });
      subList.appendChild(row);
    }

    submenu.appendChild(subList);
    submenu.style.display = 'flex';

    const cardRect = card.getBoundingClientRect();
    const refRow = anchorRow || uiRefs.lastAnchoredRow || card;
    const rowRect = refRow.getBoundingClientRect();
    const subRect = submenu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let subLeft = cardRect.right + 6;
    if (subLeft + subRect.width > vw - 12) {
      subLeft = Math.max(12, cardRect.left - subRect.width - 6);
    }
    let subTop = rowRect.top - 8;
    if (subTop + subRect.height > vh - 12) {
      subTop = Math.max(12, vh - subRect.height - 12);
    }
    submenu.style.left = Math.round(subLeft) + 'px';
    submenu.style.top = Math.round(Math.max(12, subTop)) + 'px';
  }

  function renderBodyList() {
    if (!uiRefs || !state) return;
    const { bodyList, submenu, tokens } = uiRefs;
    bodyList.replaceChildren();
    const q = searchQuery.trim().toLowerCase();
    const groups = Array.isArray(state.vendorGroups) ? state.vendorGroups : [];

    if (groups.length === 0) {
      submenu.style.display = 'none';
      const empty = document.createElement('div');
      empty.className = 'ci-empty';
      empty.textContent = '接口列表里暂未检测到生图模型，请在设置页点击「自动获取模型列表」';
      bodyList.appendChild(empty);
      return;
    }

    if (q) {
      submenu.style.display = 'none';
      const matches = [];
      for (const g of groups) {
        const vendorHit = g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q);
        for (const m of g.models) {
          if (vendorHit || m.id.toLowerCase().includes(q) || (m.profileName || '').toLowerCase().includes(q)) {
            matches.push({ vendorId: g.id, vendor: g.name, model: m });
          }
        }
      }
      if (matches.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ci-empty';
        empty.textContent = '没有找到匹配「' + searchQuery.trim() + '」的生图模型';
        bodyList.appendChild(empty);
        return;
      }
      for (const item of matches.slice(0, 40)) {
        const m = item.model;
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'ci-row';
        row.setAttribute('data-selected', m.selected ? 'true' : 'false');
        const left = document.createElement('span');
        left.className = 'ci-row-left';
        const mIcon = document.createElement('span');
        mIcon.className = 'ci-brand-slot';
        mIcon.appendChild(makeVendorIcon(item.vendorId, 14, tokens.isDark));
        const txt = document.createElement('span');
        txt.className = 'ci-row-text';
        txt.textContent = m.id;
        txt.title = m.id;
        left.append(mIcon, txt);
        const right = document.createElement('span');
        right.className = 'ci-row-right';
        const vPill = document.createElement('span');
        vPill.className = 'ci-pill';
        vPill.textContent = item.vendor;
        right.appendChild(vPill);
        if (m.selected) {
          const chk = document.createElement('span');
          chk.style.color = tokens.accent;
          chk.style.display = 'inline-flex';
          chk.appendChild(makeCheckIcon());
          right.appendChild(chk);
        }
        row.append(left, right);
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          selectModelInPlace(m.profileId, m.id);
        });
        bodyList.appendChild(row);
      }
      return;
    }

    for (const g of groups) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ci-row';
      row.dataset.vendorId = g.id;
      row.setAttribute('data-hovered', hoveredVendorId === g.id ? 'true' : 'false');

      const left = document.createElement('span');
      left.className = 'ci-row-left';
      const iconSlot = document.createElement('span');
      iconSlot.className = 'ci-brand-slot';
      iconSlot.appendChild(makeVendorIcon(g.id, 15, tokens.isDark));
      const nameSpan = document.createElement('span');
      nameSpan.className = 'ci-row-text';
      nameSpan.textContent = g.name;
      left.append(iconSlot, nameSpan);
      if (g.hasActive) {
        const dot = document.createElement('span');
        dot.className = 'ci-active-dot';
        left.appendChild(dot);
      }

      const right = document.createElement('span');
      right.className = 'ci-row-right';
      const countPill = document.createElement('span');
      countPill.className = 'ci-pill';
      countPill.textContent = String(g.totalCount);
      right.append(countPill, makeChevronRight(12));

      row.append(left, right);

      const openVendor = () => {
        if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
        hoveredVendorId = g.id;
        for (const el of bodyList.querySelectorAll('.ci-row')) {
          el.setAttribute('data-hovered', el === row ? 'true' : 'false');
        }
        renderSubmenu(g, row);
      };

      row.addEventListener('mouseenter', () => {
        if (hoverCloseTimer) { clearTimeout(hoverCloseTimer); hoverCloseTimer = null; }
        if (hoverOpenTimer) clearTimeout(hoverOpenTimer);
        hoverOpenTimer = setTimeout(openVendor, hoveredVendorId ? 40 : 65);
      });
      row.addEventListener('mouseleave', () => scheduleClearHover());
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        openVendor();
      });

      bodyList.appendChild(row);
    }

    if (hoveredVendorId) {
      const activeGroup = groups.find((x) => x.id === hoveredVendorId);
      const anchor = [...bodyList.querySelectorAll('.ci-row')].find((el) => el.dataset.vendorId === hoveredVendorId);
      if (activeGroup && anchor) renderSubmenu(activeGroup, anchor);
      else submenu.style.display = 'none';
    }
  }

  function syncSliderInPlace(animateGlow) {
    if (!uiRefs || !state) return;
    const {
      sliderCard,
      sTitle,
      sToggle,
      sVal,
      sNote,
      cesInline,
      cesTicks,
      sStepsRow,
      sRatioRow,
      applyVisualSliderPct,
      commitStep,
    } = uiRefs;

    const { kind, spec } = getActiveSliderDescriptor();
    const isBuiltin = kind === 'builtin';
    sliderCard.setAttribute('data-disabled', isBuiltin ? 'true' : 'false');

    if (isBuiltin) {
      sliderCard.setAttribute('data-max', 'false');
      sTitle.textContent = '内置通道参数';
      sToggle.style.display = 'none';
      sVal.textContent = '自动';
      sVal.style.color = uiRefs.tokens.builtinAccent;
      sNote.style.display = '';
      cesInline.style.display = 'none';
      sStepsRow.style.display = 'none';
      sRatioRow.style.display = 'none';
      uiRefs.lastSliderRenderKey = 'builtin';
      return;
    }

    sNote.style.display = 'none';
    sToggle.style.display = '';
    cesInline.style.display = '';
    sStepsRow.style.display = 'grid';
    sRatioRow.style.display = 'flex';

    sTitle.textContent = spec?.title || '生成参数';
    sToggle.textContent = kind === 'quality' ? '切清晰度' : '切质量';

    const steps = spec?.steps || [];
    const idx = Math.max(0, steps.findIndex((s) => s.value === spec?.value));
    const cur = steps[idx] || steps[0];
    sVal.textContent = cur ? cur.label : String(spec?.value || '自动');

    const renderKey = kind + ':' + steps.map((s) => s.value).join(',');
    if (uiRefs.lastSliderRenderKey !== renderKey) {
      uiRefs.lastSliderRenderKey = renderKey;
      cesTicks.replaceChildren();
      sStepsRow.replaceChildren();
      steps.forEach((s, i) => {
        const tick = document.createElement('div');
        tick.className = 'ces-tick';
        const pctStep = steps.length > 1 ? i / (steps.length - 1) : 0;
        tick.style.left = 'calc(14px + (100% - 28px) * ' + pctStep + ')';
        cesTicks.appendChild(tick);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ci-step-btn';
        btn.textContent = s.label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          commitStep(i, true);
        });
        sStepsRow.appendChild(btn);
      });
    }

    const pct = steps.length > 1 ? idx / (steps.length - 1) : 0;
    requestAnimationFrame(() => {
      if (uiRefs) applyVisualSliderPct(pct, idx, steps, animateGlow);
    });

    // Sync aspect ratio pills
    const ratios = ['auto', '1:1', '3:4', '9:16', '16:9'];
    const curRatio = state.defaultAspectRatio || 'auto';
    if (!ratios.includes(curRatio)) ratios.push(curRatio);
    sRatioRow.replaceChildren();
    const rLabel = document.createElement('span');
    rLabel.className = 'ci-ratio-label';
    rLabel.textContent = '比例';
    sRatioRow.appendChild(rLabel);
    for (const r of ratios) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ci-ratio-chip';
      chip.setAttribute('data-active', curRatio === r ? 'true' : 'false');
      chip.textContent = r === 'auto' ? '自动' : r;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        state.defaultAspectRatio = r;
        dispatchAction({ type: 'set-aspect-ratio', value: r });
        for (const c of sRatioRow.querySelectorAll('.ci-ratio-chip')) {
          c.setAttribute('data-active', c === chip ? 'true' : 'false');
        }
      });
      sRatioRow.appendChild(chip);
    }
  }

  function syncPopoverInPlace() {
    if (!uiRefs || !state || !isOpen) return;
    const isBuiltin = state.activeChannel === 'builtin';
    uiRefs.badge.setAttribute('data-channel', isBuiltin ? 'builtin' : 'custom');
    uiRefs.badge.textContent = isBuiltin
      ? 'AGY 内置'
      : (state.shortLabel || state.activeProfileName || '自定义接口');

    uiRefs.builtinBtn.setAttribute('data-selected', isBuiltin ? 'true' : 'false');
    uiRefs.bCheckWrap.style.visibility = isBuiltin ? 'visible' : 'hidden';

    renderBodyList();
    syncSliderInPlace(false);
    positionCard();
  }

  function queueMount() {
    if (mountQueued || signal.aborted) return;
    mountQueued = true;
    if (document.hidden) setTimeout(ensureTriggerMounted, 0);
    else requestAnimationFrame(ensureTriggerMounted);
  }

  const observer = new MutationObserver(() => {
    if (!document.hidden) queueMount();
  });

  function start() {
    if (signal.aborted || !document.documentElement) return;
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    ensureTriggerMounted();
  }

  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true, signal });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) closePopover();
  }, { signal });

  window.addEventListener('resize', () => {
    if (isOpen) positionCard();
  }, { signal });

  window[INSTANCE_KEY] = {
    updateState(nextState) {
      state = nextState;
      ensureTriggerMounted();
      if (isOpen && Date.now() >= suppressEchoUntil) {
        syncPopoverInPlace();
      }
    },
    dispose() {
      abort.abort();
      observer.disconnect();
      closePopover();
      if (triggerHost && triggerHost.isConnected) triggerHost.remove();
      if (popoverHost && popoverHost.isConnected) popoverHost.remove();
      delete window[INSTANCE_KEY];
    },
  };
})();`;
}
