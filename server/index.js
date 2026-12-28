const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadConfig, saveConfig } = require('./config');
const { collectCodexStatus } = require('./collectors/codex');
const { collectAntigravityStatus, pushAntigravityState } = require('./collectors/antigravity');
const { collectSpotifyStatus, controlSpotify } = require('./collectors/spotify');
const { syncIdleScreen, setScreenPower, setHardwareKeyHandler } = require('./collectors/idle');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const sseClients = new Set();
let manualPageLock = null; // { page: 'ai'|'spotify'|'clock', expiresAt: number }
let latestState = null;

// In-memory LRU cache for proxied album artwork (enables CORS-free WebGL Kawarp textures over USB reverse)
const artworkCache = new Map();
const MAX_ARTWORK_CACHE = 8;

function fetchBinaryWithRedirects(urlStr, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 4) return reject(new Error('Too many redirects'));
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return reject(new Error('Invalid URL'));
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return reject(new Error('Unsupported protocol'));
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      urlStr,
      {
        timeout: 6000,
        headers: { 'User-Agent': 'lx04-desk-hub/1.0' }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          fetchBinaryWithRedirects(nextUrl, depth + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > 4 * 1024 * 1024) {
            req.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          resolve({
            contentType: res.headers['content-type'] || 'image/jpeg',
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Timeout'));
    });
  });
}

function getLocalIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    // Skip virtual/tunnel/AirDrop/direct-ethernet links
    if (/^(lo|utun|awdl|llw|bridge|gif|stf|anpi|ap|docker|veth|vmnet)/i.test(name)) continue;
    for (const net of nets[name]) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const addr = net.address;
      if (addr.startsWith('169.254.') || addr.startsWith('198.18.') || addr.startsWith('10.10.10.')) continue;
      let score = 0;
      if (name === 'en1') score += 50; // macOS Wi-Fi primary
      if (addr.startsWith('192.168.')) score += 30;
      else if (addr.startsWith('172.')) score += 20;
      else if (addr.startsWith('10.')) score += 10;
      candidates.push({ addr, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.length > 0 ? candidates[0].addr : '127.0.0.1';
}

function buildDemoState(config) {
  const now = Date.now();
  const scenario = (config.demoMode && config.demoMode.scenario) || 'working';
  const isYourTurn = scenario === 'your_turn';
  const isWorking = scenario === 'working';
  const isSpotify = scenario === 'spotify';

  const codex = {
    installed: true,
    status: isYourTurn ? 'your_turn' : isWorking ? 'working' : 'idle',
    summary: isYourTurn
      ? '重构已完成，等待你确认是否应用 diff'
      : isWorking
      ? '正在编写 LX04 WebView 适配与单元测试...'
      : '空闲待命中',
    elapsedSec: isWorking ? 42 : 0,
    updatedAt: now,
    activities: [
      { state: isYourTurn ? 'warn' : isWorking ? 'active' : 'done', text: isYourTurn ? '等待确认应用补丁' : isWorking ? '编辑 styles.css' : '任务已完成', time: '16:34' },
      { state: 'done', text: '运行语法与接口检查', time: '16:33' },
      { state: 'done', text: '读取本地会话日志', time: '16:31' }
    ],
    quota: {
      available: true,
      limitId: 'codex',
      primary: {
        label: '5H 剩余',
        usedPercent: 28,
        remainingPercent: 72,
        windowMinutes: 300,
        resetsAtMs: now + 3 * 3600 * 1000 + 24 * 60 * 1000
      },
      secondary: {
        label: '7D 剩余',
        usedPercent: 46,
        remainingPercent: 54,
        windowMinutes: 10080,
        resetsAtMs: now + 3 * 86400 * 1000 + 7 * 3600 * 1000
      }
    }
  };

  const antigravity = {
    installed: true,
    source: 'demo',
    status: isWorking ? 'working' : isYourTurn ? 'your_turn' : 'idle',
    summary: isYourTurn
      ? '等待你的确认：是否开始部署脚本？'
      : isWorking
      ? '正在分析跨平台 Spotify SMTC 采集逻辑'
      : '今日已完成 6 个会话',
    activeCount: isWorking ? 1 : 0,
    todayConversations: 6,
    elapsedSec: isWorking ? 19 : 0,
    updatedAt: now,
    activities: [
      { state: isYourTurn ? 'warn' : isWorking ? 'active' : 'done', text: isYourTurn ? '等待确认下一步' : isWorking ? '优化液态玻璃排版' : 'LX04 桌搭项目', time: '16:34' },
      { state: 'done', text: '对接 Spotify SMTC', time: '16:28' },
      { state: 'done', text: '验证 Codex 额度接口', time: '16:12' }
    ],
    quota: {
      available: true,
      primary: {
        label: '5H 剩余',
        remainingPercent: 72,
        resetsAtMs: now + 3 * 3600 * 1000 + 24 * 60 * 1000
      },
      secondary: {
        label: '7D 剩余',
        remainingPercent: 64,
        resetsAtMs: now + 4 * 86400 * 1000 + 6 * 3600 * 1000
      }
    }
  };

  const secInSong = Math.floor((now / 1000) % 45);
  const spotify = {
    running: true,
    playing: isSpotify || isWorking,
    state: isSpotify || isWorking ? 'playing' : 'paused',
    title: 'Midnight City (Demo)',
    artist: 'M83',
    album: "Hurry Up, We're Dreaming",
    artworkUrl: '',
    durationSec: 243,
    positionSec: secInSong,
    lyrics: {
      loading: false,
      synced: [
        { time: 0, text: 'Waiting in a car' },
        { time: 6, text: 'Waiting for a ride in the dark' },
        { time: 12, text: 'The night city grows' },
        { time: 18, text: 'Look and see her eyes, they glow' },
        { time: 24, text: 'Waiting in a car' },
        { time: 30, text: 'Waiting for a ride in the dark' },
        { time: 36, text: 'Drinking in the lounge' },
        { time: 41, text: 'Following the neon signs' }
      ],
      plain: []
    }
  };

  return { codex, antigravity, spotify };
}

function decideActivePage(config, codex, antigravity, spotify) {
  const now = Date.now();
  if (manualPageLock && now < manualPageLock.expiresAt) {
    return { page: manualPageLock.page, reason: 'manual_lock' };
  }
  manualPageLock = null;

  const sw = config.autoSwitch || {};
  if (sw.enabled) {
    if (sw.onYourTurn) {
      if (codex.status === 'your_turn') return { page: 'codex', reason: 'your_turn' };
      if (antigravity.status === 'your_turn') return { page: 'antigravity', reason: 'your_turn' };
    }
    if (sw.onRunning) {
      if (codex.status === 'working') return { page: 'codex', reason: 'ai_working' };
      if (antigravity.status === 'working') return { page: 'antigravity', reason: 'ai_working' };
    }
    if (sw.onSpotifyPlaying && spotify.playing) {
      return { page: 'spotify', reason: 'spotify_playing' };
    }
  }

  return { page: 'clock', reason: 'idle_default' };
}

function isNightNow(config) {
  const nm = config.nightMode || {};
  if (!nm.enabled) return { active: false, mode: 'none' };
  const hour = new Date().getHours();
  const start = Number(nm.startHour);
  const end = Number(nm.endHour);
  const inRange = start > end ? hour >= start || hour < end : hour >= start && hour < end;
  return { active: inRange, mode: inRange ? nm.mode || 'dim' : 'none' };
}

async function pollAll() {
  const config = loadConfig();
  let codex;
  let antigravity;
  let spotify;

  if (config.demoMode && config.demoMode.enabled) {
    const demo = buildDemoState(config);
    codex = demo.codex;
    antigravity = demo.antigravity;
    spotify = demo.spotify;
  } else {
    const [agRes, spRes] = await Promise.all([
      collectAntigravityStatus(config),
      collectSpotifyStatus()
    ]);
    codex = collectCodexStatus();
    antigravity = agRes;
    spotify = spRes;
  }

  const night = isNightNow(config);
  const localIp = getLocalIp();
  const idleSleep = await syncIdleScreen(config, { localIp, port: config.port });
  // Compute routing AFTER all async awaits so a hardware key press or /api/page during pollAll is never overwritten
  const routing = decideActivePage(config, codex, antigravity, spotify);

  latestState = {
    serverTimeMs: Date.now(),
    platform: process.platform,
    localIp,
    port: config.port,
    activePage: routing.page,
    pageReason: routing.reason,
    nightMode: night,
    idleSleep,
    config,
    codex,
    antigravity,
    spotify
  };

  broadcast(latestState);
}

function broadcast(payload) {
  const msg = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 256 * 1024) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function serveStatic(res, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(fullPath);
  const isImmutableAsset = safePath.startsWith('pet/characters/') && (ext === '.webp' || ext === '.json' || ext === '.js');
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
  });
  fs.createReadStream(fullPath).pipe(res);
}

const PAGE_ORDER = ['codex', 'antigravity', 'spotify', 'clock', 'pomo'];

function stepActivePage(dir, lockSec = 600) {
  const cur = (latestState && latestState.activePage) || (manualPageLock && manualPageLock.page) || 'codex';
  const idx = PAGE_ORDER.indexOf(cur);
  const nextIdx = ((idx < 0 ? 0 : idx) + (dir > 0 ? 1 : -1) + PAGE_ORDER.length) % PAGE_ORDER.length;
  const nextPage = PAGE_ORDER[nextIdx];
  manualPageLock = { page: nextPage, expiresAt: Date.now() + lockSec * 1000 };
  if (latestState) {
    latestState.activePage = nextPage;
    latestState.pageReason = 'manual_lock';
    broadcast(latestState);
  }
  return nextPage;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    sseClients.add(res);
    if (latestState) {
      res.write(`data: ${JSON.stringify(latestState)}\n\n`);
    }
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    if (!latestState) await pollAll();
    sendJson(res, 200, latestState);
    return;
  }

  if (pathname === '/api/config' && req.method === 'GET') {
    sendJson(res, 200, loadConfig());
    return;
  }

  if (pathname === '/api/config' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const updated = saveConfig(body);
      await pollAll();
      sendJson(res, 200, { ok: true, config: updated });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/api/page/step' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const dir = Number(body.dir) < 0 ? -1 : 1;
      const lockSec = Number(body.lockSec) || 600;
      const page = stepActivePage(dir, lockSec);
      sendJson(res, 200, { ok: true, page, manualPageLock });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/api/page' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (body.page === 'auto') {
        manualPageLock = null;
      } else if (['codex', 'antigravity', 'spotify', 'clock', 'pomo'].includes(body.page)) {
        const lockSec = Number(body.lockSec) || 600;
        manualPageLock = { page: body.page, expiresAt: Date.now() + lockSec * 1000 };
      }
      // Instant broadcast without blocking on slow collectors (osascript/etc.)
      if (latestState) {
        const routing = decideActivePage(loadConfig(), latestState.codex, latestState.antigravity, latestState.spotify);
        latestState.activePage = routing.page;
        latestState.pageReason = routing.reason;
        broadcast(latestState);
      }
      sendJson(res, 200, { ok: true, manualPageLock });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/api/artwork' && req.method === 'GET') {
    const rawUrl = urlObj.searchParams.get('url') || '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.writeHead(400);
      res.end('Bad URL');
      return;
    }
    const cached = artworkCache.get(rawUrl);
    if (cached) {
      res.writeHead(200, {
        'Content-Type': cached.contentType,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(cached.buffer);
      return;
    }
    try {
      const fetched = await fetchBinaryWithRedirects(rawUrl);
      if (artworkCache.size >= MAX_ARTWORK_CACHE) {
        const firstKey = artworkCache.keys().next().value;
        artworkCache.delete(firstKey);
      }
      artworkCache.set(rawUrl, fetched);
      res.writeHead(200, {
        'Content-Type': fetched.contentType,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(fetched.buffer);
    } catch {
      res.writeHead(502);
      res.end('Artwork fetch failed');
    }
    return;
  }

  if (pathname === '/api/spotify/control' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const ok = await controlSpotify(body.action);
      setTimeout(() => pollAll().catch(() => {}), 300);
      sendJson(res, 200, { ok });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/api/screen' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cfg = loadConfig();
      const target = (cfg.idleSleep && cfg.idleSleep.adbTarget) || '192.168.1.90:5555';
      const action = body.action === 'sleep' ? 'sleep' : body.action === 'foreground' ? 'foreground' : 'wake';
      const ok = await setScreenPower(target, action, cfg);
      sendJson(res, 200, { ok });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/api/hook/antigravity' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      pushAntigravityState(body);
      await pollAll();
      sendJson(res, 200, { ok: true });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    serveStatic(res, 'index.html');
    return;
  }

  if (pathname === '/settings' || pathname === '/settings.html') {
    serveStatic(res, 'settings.html');
    return;
  }

  serveStatic(res, pathname.slice(1));
});

const config = loadConfig();
const PORT = Number(process.env.PORT) || config.port || 3780;

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log('');
  console.log('======================================================');
  console.log('  LX04 Desk Hub 已启动 (macOS / Windows 跨平台版)');
  console.log('------------------------------------------------------');
  console.log(`  触屏工作台 (800x480): http://127.0.0.1:${PORT}/`);
  console.log(`  电脑控制中心 & 预览 : http://127.0.0.1:${PORT}/settings`);
  console.log(`  局域网音箱访问地址  : http://${ip}:${PORT}/`);
  console.log('======================================================');
  console.log('');
  setHardwareKeyHandler((keyName) => {
    const dir = keyName === 'volume_up' ? 1 : -1;
    const nextPage = stepActivePage(dir, 600);
    console.log(`[keys] LX04 ${keyName} -> ${nextPage}`);
  });
  pollAll().catch(() => {});
  setInterval(() => {
    setHardwareKeyHandler((keyName) => {
    const dir = keyName === 'volume_up' ? 1 : -1;
    const nextPage = stepActivePage(dir, 600);
    console.log(`[keys] LX04 ${keyName} -> ${nextPage}`);
  });
  pollAll().catch(() => {});
  }, 1500);
});
