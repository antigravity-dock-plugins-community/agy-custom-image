import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildInjectedScriptSource } from './chat-switcher-ui.mjs';

export function readDevToolsActivePort(appDataDir = process.env.APPDATA || '') {
  if (!appDataDir) return null;
  const activeFile = path.join(appDataDir, 'Antigravity', 'DevToolsActivePort');
  try {
    if (!fs.existsSync(activeFile)) return null;
    const lines = fs.readFileSync(activeFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const port = Number.parseInt(lines[0], 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { port, browserPath: lines[1] || '' };
  } catch {
    return null;
  }
}

export function isValidLocalDebuggerUrl(value, expectedPort) {
  try {
    const u = new URL(String(value || ''));
    if (u.protocol !== 'ws:') return false;
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return false;
    if (expectedPort && Number(u.port) !== Number(expectedPort)) return false;
    return u.pathname.startsWith('/devtools/');
  } catch {
    return false;
  }
}

export function isAntigravityChatPageUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    return (u.protocol === 'https:' || u.protocol === 'http:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

export function fetchLocalJson(port, route, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    const req = http.get({ hostname: '127.0.0.1', port, path: route }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        done(null);
        return;
      }
      let body = '';
      res.on('error', () => done(null));
      res.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2 * 1024 * 1024) {
          req.destroy();
          done(null);
        }
      });
      res.on('end', () => {
        try {
          done(JSON.parse(body));
        } catch {
          done(null);
        }
      });
    });
    req.on('error', () => done(null));
    const timer = setTimeout(() => {
      req.destroy();
      done(null);
    }, timeoutMs);
    req.on('close', () => clearTimeout(timer));
  });
}

export class CdpUiBridge {
  constructor({ requestedPort = null, getSnapshot, onAction, onLog = () => {}, onError = () => {} }) {
    this.requestedPort = requestedPort;
    this.getSnapshot = getSnapshot;
    this.onAction = onAction;
    this.onLog = onLog;
    this.onError = onError;
    this.port = null;
    this.sessions = new Map();
    this.stopped = false;
    this.syncTimer = null;
    this.syncBusy = false;
  }

  get attachedPages() {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.ready && !s.closed) count += 1;
    }
    return count;
  }

  start() {
    if (this.stopped || typeof WebSocket !== 'function') return;
    void this.tick();
    this.syncTimer = setInterval(() => {
      void this.tick();
    }, 4000);
    if (this.syncTimer.unref) this.syncTimer.unref();
  }

  resolveCandidatePort() {
    if (Number.isInteger(this.requestedPort) && this.requestedPort > 0 && this.requestedPort <= 65535) {
      return this.requestedPort;
    }
    const active = readDevToolsActivePort();
    return active?.port || null;
  }

  async tick() {
    if (this.stopped || this.syncBusy) return;
    this.syncBusy = true;
    try {
      const candidatePort = this.resolveCandidatePort();
      if (!candidatePort) {
        this.port = null;
        return;
      }
      const targets = await fetchLocalJson(candidatePort, '/json/list', 1500);
      if (!Array.isArray(targets)) {
        if (this.sessions.size === 0) this.port = null;
        return;
      }
      this.port = candidatePort;

      const wanted = new Map();
      for (const t of targets) {
        if (
          t &&
          t.type === 'page' &&
          t.id &&
          isAntigravityChatPageUrl(t.url) &&
          isValidLocalDebuggerUrl(t.webSocketDebuggerUrl, candidatePort)
        ) {
          wanted.set(t.id, t);
        }
      }

      for (const [id, session] of this.sessions.entries()) {
        if (!wanted.has(id) || session.closed) {
          this.disposeSession(id);
        }
      }

      for (const [id, target] of wanted.entries()) {
        if (!this.sessions.has(id)) {
          void this.attachTarget(target);
        }
      }
    } catch (err) {
      this.onError(`CDP sync tick error: ${err?.message || err}`);
    } finally {
      this.syncBusy = false;
    }
  }

  async attachTarget(target) {
    if (this.stopped || this.sessions.has(target.id)) return;
    let ws;
    try {
      ws = new WebSocket(target.webSocketDebuggerUrl);
    } catch {
      return;
    }

    const session = {
      id: target.id,
      ws,
      nextMsgId: 1,
      pending: new Map(),
      ready: false,
      closed: false,
      docScriptId: '',
    };
    this.sessions.set(target.id, session);

    const call = (method, params = {}) => new Promise((resolve, reject) => {
      if (session.closed || ws.readyState !== WebSocket.OPEN) {
        reject(new Error('CDP socket not open'));
        return;
      }
      const id = session.nextMsgId++;
      const timer = setTimeout(() => {
        session.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 4000);
      session.pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        session.pending.delete(id);
        reject(err);
      }
    });

    session.call = call;

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (typeof msg.id === 'number' && session.pending.has(msg.id)) {
        const waiter = session.pending.get(msg.id);
        session.pending.delete(msg.id);
        clearTimeout(waiter.timer);
        if (msg.error) waiter.reject(new Error(msg.error.message || 'CDP error'));
        else waiter.resolve(msg.result);
        return;
      }
      if (
        msg.method === 'Runtime.bindingCalled' &&
        msg.params?.name === '__agyCustomImageDispatch'
      ) {
        try {
          const payload = JSON.parse(String(msg.params.payload || '{}'));
          Promise.resolve(this.onAction(payload)).catch((err) => {
            this.onError(`Action handler failed: ${err?.message || err}`);
          });
        } catch {}
      } else if (msg.method === 'Page.frameNavigated' && !msg.params?.frame?.parentId) {
        const snapshot = this.getSnapshot();
        const script = buildInjectedScriptSource(snapshot);
        void call('Runtime.evaluate', { expression: script }).catch(() => {});
      }
    });

    const cleanup = () => {
      session.closed = true;
      session.ready = false;
      for (const waiter of session.pending.values()) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('CDP session closed'));
      }
      session.pending.clear();
      if (this.sessions.get(target.id) === session) {
        this.sessions.delete(target.id);
      }
    };

    ws.addEventListener('close', cleanup);
    ws.addEventListener('error', cleanup);

    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS open timeout')), 3000);
        ws.addEventListener('open', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('WS open error'));
        }, { once: true });
      });

      if (this.stopped || session.closed) {
        ws.close();
        return;
      }

      await call('Runtime.enable');
      await call('Page.enable');
      await call('Runtime.addBinding', { name: '__agyCustomImageDispatch' });

      const script = buildInjectedScriptSource(this.getSnapshot());
      const docRes = await call('Page.addScriptToEvaluateOnNewDocument', { source: script });
      session.docScriptId = docRes?.identifier || '';
      await call('Runtime.evaluate', { expression: script });
      session.ready = true;
      this.onLog(`Attached chat model switcher UI to page=${target.id} (port=${this.port}).`);
    } catch {
      this.disposeSession(target.id);
    }
  }

  disposeSession(id) {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    session.closed = true;
    session.ready = false;
    try {
      if (session.ws && session.ws.readyState === WebSocket.OPEN) {
        session.ws.close();
      }
    } catch {}
  }

  async broadcastState(snapshot) {
    const script = buildInjectedScriptSource(snapshot);
    const expr = `window.__agyCustomImageUI && window.__agyCustomImageUI.updateState && window.__agyCustomImageUI.updateState(${JSON.stringify(snapshot)})`;

    for (const session of this.sessions.values()) {
      if (!session.ready || session.closed) continue;
      try {
        if (session.docScriptId) {
          await session.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: session.docScriptId }).catch(() => {});
        }
        const res = await session.call('Page.addScriptToEvaluateOnNewDocument', { source: script }).catch(() => null);
        session.docScriptId = res?.identifier || '';
        await session.call('Runtime.evaluate', { expression: expr }).catch(() => {});
      } catch {}
    }
  }

  async close() {
    this.stopped = true;
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    const active = Array.from(this.sessions.values());
    await Promise.allSettled(
      active.map(async (session) => {
        if (session.ready && !session.closed && session.ws?.readyState === WebSocket.OPEN) {
          if (session.docScriptId) {
            await session.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: session.docScriptId }).catch(() => {});
          }
          await session.call('Runtime.evaluate', {
            expression: 'window.__agyCustomImageUI && window.__agyCustomImageUI.dispose && window.__agyCustomImageUI.dispose()',
          }).catch(() => {});
        }
        this.disposeSession(session.id);
      }),
    );
  }
}
