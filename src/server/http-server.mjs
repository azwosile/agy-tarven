import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { TavernStore } from '../engine/store.mjs';
import { matchLorebook } from '../engine/lore-matcher.mjs';
import { rollDice } from '../engine/dice.mjs';
import { buildTurnContext } from '../engine/prompt-builder.mjs';
import { renderStageCardHtml } from '../engine/stage-html.mjs';
import { REPO_ROOT } from '../shared/paths.mjs';
import { writeJsonAtomic } from '../shared/fs-atomic.mjs';

const MAX_BODY_BYTES = 18 * 1024 * 1024; // 18 MiB for PNG cards / custom wallpapers

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return true;
  if (/^(vscode-webview|plugin|antigravity):\/\//i.test(origin)) return true;
  if (/^https:\/\/([a-z0-9-]+\.)?antigravity\.google(\.com)?$/i.test(origin)) return true;
  return false;
}

function tokensEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return timingSafeEqual(ba, bb);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('请求体超过 18 MB 上限'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (total === 0) {
        resolvePromise({});
        return;
      }
      try {
        resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('JSON 解析失败'));
      }
    });
    req.on('error', reject);
  });
}

function serveMediaFile(res, baseDir, encodedFileName) {
  const decoded = decodeURIComponent(encodedFileName || '');
  if (!decoded || decoded.includes('/') || decoded.includes('\\') || decoded.includes('..')) {
    sendJson(res, 400, { ok: false, error: '非法文件名' });
    return;
  }
  const abs = resolve(baseDir, decoded);
  if (!abs.startsWith(resolve(baseDir))) {
    sendJson(res, 403, { ok: false, error: '路径越界' });
    return;
  }
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    sendJson(res, 404, { ok: false, error: '文件不存在' });
    return;
  }
  const ext = extname(abs).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const buf = readFileSync(abs);
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': buf.length,
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(buf);
}

export function createTavernServer({ dataDir, repoRoot = REPO_ROOT, csrfToken = '' } = {}) {
  const store = new TavernStore({ dataDir, repoRoot });
  const token = csrfToken || randomBytes(24).toString('hex');
  const indexHtmlPath = join(REPO_ROOT, 'src', 'web', 'index.html');

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const origin = req.headers.origin;

    if (!isAllowedOrigin(origin)) {
      sendJson(res, 403, { ok: false, error: 'Origin 不在允许列表' });
      return;
    }

    // Serve primary HTML UI (pure HTTP, zero WS/SSE)
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      if (!existsSync(indexHtmlPath)) {
        sendJson(res, 500, { ok: false, error: '前端页面文件缺失' });
        return;
      }
      const html = readFileSync(indexHtmlPath, 'utf8')
        .replace('__AGY_TAVERN_CSRF__', token);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(html);
      return;
    }

    // Media serving (cards portraits & uploaded wallpapers)
    if (method === 'GET' && pathname.startsWith('/api/media/cards/')) {
      serveMediaFile(res, store.paths.cardsDir, pathname.slice('/api/media/cards/'.length));
      return;
    }
    if (method === 'GET' && pathname.startsWith('/api/media/wallpapers/')) {
      serveMediaFile(res, store.paths.wallpapersDir, pathname.slice('/api/media/wallpapers/'.length));
      return;
    }

    // Health check (no CSRF required)
    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        version: '0.1.0',
        dataDir: store.paths.dataDir,
      });
      return;
    }

    // CSRF guard for mutating /api/* routes
    if (pathname.startsWith('/api/') && method !== 'GET' && method !== 'HEAD') {
      const hdr = req.headers['x-tavern-csrf'] || req.headers['x-sidecar-token'];
      if (!tokensEqual(hdr, token)) {
        sendJson(res, 403, { ok: false, error: 'CSRF 校验失败' });
        return;
      }
    }

    try {
      // GET /api/state
      if (method === 'GET' && pathname === '/api/state') {
        sendJson(res, 200, { ok: true, data: store.getFullState() });
        return;
      }

      // PUT /api/config
      if (method === 'PUT' && pathname === '/api/config') {
        const body = await readJsonBody(req);
        const config = store.updateConfig(body);
        sendJson(res, 200, { ok: true, config, state: store.getFullState() });
        return;
      }

      // POST /api/personas
      if (method === 'POST' && pathname === '/api/personas') {
        const body = await readJsonBody(req);
        const persona = store.addPersona(body);
        sendJson(res, 201, { ok: true, persona, state: store.getFullState() });
        return;
      }

      // POST /api/cards
      if (method === 'POST' && pathname === '/api/cards') {
        const body = await readJsonBody(req);
        const resObj = store.createCard(body);
        store.updateConfig({ activeCharId: resObj.card.id, playMode: resObj.card.defaultMode });
        sendJson(res, 201, { ok: true, ...resObj, state: store.getFullState() });
        return;
      }

      // POST /api/cards/import (ST V1/V2/V3 PNG base64 or JSON)
      if (method === 'POST' && pathname === '/api/cards/import') {
        const body = await readJsonBody(req);
        let rawBuffer = null;
        if (body.fileBase64) {
          const cleanB64 = String(body.fileBase64).replace(/^data:[^;]+;base64,/, '');
          rawBuffer = Buffer.from(cleanB64, 'base64');
        }
        const imported = store.importStCard({
          filename: body.filename || 'card.png',
          rawBuffer,
          jsonObj: body.jsonObj || null,
          defaultMode: body.defaultMode || 'text',
        });
        store.updateConfig({ activeCharId: imported.card.id, playMode: imported.card.defaultMode });
        sendJson(res, 201, { ok: true, ...imported, state: store.getFullState() });
        return;
      }

      // DELETE /api/cards/:id
      if (method === 'DELETE' && pathname.startsWith('/api/cards/')) {
        const cid = decodeURIComponent(pathname.slice('/api/cards/'.length));
        const deleted = store.deleteCard(cid);
        sendJson(res, 200, { ok: true, ...deleted, state: store.getFullState() });
        return;
      }

      // POST /api/chat/turn
      if (method === 'POST' && pathname === '/api/chat/turn') {
        const body = await readJsonBody(req);
        const result = store.recordTurn(body);
        sendJson(res, 200, { ok: true, ...result, state: store.getFullState() });
        return;
      }

      // POST /api/chat/swipe
      if (method === 'POST' && pathname === '/api/chat/swipe') {
        const body = await readJsonBody(req);
        const cfg = store.getConfig();
        const msg = store.setSwipeIndex({
          charId: body.charId || cfg.activeCharId,
          messageIndex: Number(body.messageIndex),
          delta: body.delta,
          index: body.index,
        });
        sendJson(res, 200, { ok: true, message: msg, state: store.getFullState() });
        return;
      }

      // POST /api/chat/context
      if (method === 'POST' && pathname === '/api/chat/context') {
        const body = await readJsonBody(req);
        const context = buildTurnContext(store, {
          inputText: body.inputText || '',
          charId: body.charId || '',
        });
        sendJson(res, 200, { ok: true, context });
        return;
      }

      // POST /api/dice/roll
      if (method === 'POST' && pathname === '/api/dice/roll') {
        const body = await readJsonBody(req);
        const result = rollDice(body);
        sendJson(res, 200, { ok: true, result });
        return;
      }

      // PUT /api/lorebook (update advanced settings or full lorebook)
      if (method === 'PUT' && pathname === '/api/lorebook') {
        const body = await readJsonBody(req);
        const cur = store.getLorebook();
        const saved = store.saveLorebook({
          advanced: body.advanced ? { ...cur.advanced, ...body.advanced } : cur.advanced,
          entries: Array.isArray(body.entries) ? body.entries : cur.entries,
        });
        sendJson(res, 200, { ok: true, lorebook: saved, state: store.getFullState() });
        return;
      }

      // POST /api/lorebook/entry (add or edit)
      if (method === 'POST' && pathname === '/api/lorebook/entry') {
        const body = await readJsonBody(req);
        const entry = store.upsertLoreEntry(body);
        sendJson(res, 200, { ok: true, entry, state: store.getFullState() });
        return;
      }

      // POST /api/lorebook/toggle
      if (method === 'POST' && pathname === '/api/lorebook/toggle') {
        const body = await readJsonBody(req);
        const entry = store.toggleLoreEntry(body.id);
        sendJson(res, 200, { ok: true, entry, state: store.getFullState() });
        return;
      }

      // DELETE /api/lorebook/entry/:id
      if (method === 'DELETE' && pathname.startsWith('/api/lorebook/entry/')) {
        const id = decodeURIComponent(pathname.slice('/api/lorebook/entry/'.length));
        const resDel = store.deleteLoreEntry(id);
        sendJson(res, 200, { ok: true, ...resDel, state: store.getFullState() });
        return;
      }

      // POST /api/lorebook/test
      if (method === 'POST' && pathname === '/api/lorebook/test') {
        const body = await readJsonBody(req);
        const lb = store.getLorebook();
        const match = matchLorebook(lb, {
          inputText: body.inputText || '',
          recentTexts: Array.isArray(body.recentTexts) ? body.recentTexts : [],
        });
        sendJson(res, 200, { ok: true, match });
        return;
      }

      // POST /api/memories
      if (method === 'POST' && pathname === '/api/memories') {
        const body = await readJsonBody(req);
        const cfg = store.getConfig();
        const item = store.addMemory({
          charId: body.charId || cfg.activeCharId,
          text: body.text,
          tag: body.tag || '手动记录',
          pin: body.pin !== false,
        });
        sendJson(res, 201, { ok: true, item, state: store.getFullState() });
        return;
      }

      // POST /api/memories/toggle
      if (method === 'POST' && pathname === '/api/memories/toggle') {
        const body = await readJsonBody(req);
        const cfg = store.getConfig();
        const item = store.toggleMemoryPin({
          charId: body.charId || cfg.activeCharId,
          memId: body.id,
        });
        sendJson(res, 200, { ok: true, item, state: store.getFullState() });
        return;
      }

      // DELETE /api/memories/:id
      if (method === 'DELETE' && pathname.startsWith('/api/memories/')) {
        const id = decodeURIComponent(pathname.slice('/api/memories/'.length));
        const cfg = store.getConfig();
        const resDel = store.deleteMemory({ charId: cfg.activeCharId, memId: id });
        sendJson(res, 200, { ok: true, ...resDel, state: store.getFullState() });
        return;
      }

      // POST /api/branches/checkout
      if (method === 'POST' && pathname === '/api/branches/checkout') {
        const body = await readJsonBody(req);
        const cfg = store.getConfig();
        const save = store.checkoutBranch({
          charId: body.charId || cfg.activeCharId,
          branchId: body.branchId,
        });
        sendJson(res, 200, { ok: true, save, state: store.getFullState() });
        return;
      }

      // POST /api/branches/fork
      if (method === 'POST' && pathname === '/api/branches/fork') {
        const body = await readJsonBody(req);
        const cfg = store.getConfig();
        const result = store.forkBranch({
          charId: body.charId || cfg.activeCharId,
          fromBranchId: body.fromBranchId,
          title: body.title || '',
        });
        sendJson(res, 201, { ok: true, ...result, state: store.getFullState() });
        return;
      }

      // POST /api/wallpapers/upload
      if (method === 'POST' && pathname === '/api/wallpapers/upload') {
        const body = await readJsonBody(req);
        const uploaded = store.saveUploadedWallpaper(body);
        sendJson(res, 201, { ok: true, ...uploaded, state: store.getFullState() });
        return;
      }

      // POST /api/stage/render
      if (method === 'POST' && pathname === '/api/stage/render') {
        const body = await readJsonBody(req);
        const out = renderStageCardHtml(store, { charId: body.charId || '' });
        sendJson(res, 200, { ok: true, ...out });
        return;
      }

      sendJson(res, 404, { ok: false, error: `未知接口: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || '请求处理失败' });
    }
  });

  return {
    server,
    store,
    csrfToken: token,
    async listen(preferredPort = 3721, { strictPort = false } = {}) {
      const bindOn = (port) =>
        new Promise((resolveBind, rejectBind) => {
          const onError = (err) => {
            server.off('listening', onListen);
            rejectBind(err);
          };
          const onListen = () => {
            server.off('error', onError);
            const addr = server.address();
            const actualPort = typeof addr === 'object' && addr ? addr.port : port;
            const info = {
              pid: process.pid,
              port: actualPort,
              url: `http://localhost:${actualPort}`,
              startedAt: new Date().toISOString(),
            };
            try {
              writeJsonAtomic(store.paths.runtimeFile, info);
            } catch {}
            resolveBind(info);
          };
          server.once('error', onError);
          server.once('listening', onListen);
          server.listen(port, '127.0.0.1');
        });

      try {
        return await bindOn(preferredPort);
      } catch (err) {
        if (!strictPort && err && err.code === 'EADDRINUSE') {
          return await bindOn(0);
        }
        throw err;
      }
    },
  };
}
