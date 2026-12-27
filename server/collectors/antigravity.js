const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const AG_DIR = path.join(os.homedir(), '.gemini', 'antigravity');
const BRAIN_DIR = path.join(AG_DIR, 'brain');
const DAEMON_DIR = path.join(AG_DIR, 'daemon');
const QUOTA_INTERVAL_MS = 60_000;
const QUOTA_TIMEOUT_MS = 12_000;
const PRIMARY_LABEL = '5H 剩余';
const SECONDARY_LABEL = '7D 剩余';
const RUNNING_WINDOW_MS = 25 * 1000; // recent transcript write within 25s
const YOUR_TURN_WINDOW_MS = 2 * 60 * 1000; // 2 min after agent finishes

let lastKnownRunningIds = new Set();
let recentCompletedAt = 0;
let recentCompletedTitle = '';
let manualPushState = null;
let manualPushQuota = null;
let liveQuota = null;
let nextQuotaCheckAt = 0;
let quotaRefreshing = false;

function formatShortTime(tsMs) {
  if (!tsMs) return '';
  const d = new Date(tsMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildAgActivitiesFromConvs(convs) {
  return convs.slice(0, 3).map((c) => {
    const title = ((c.annotations && c.annotations.title) || (c.state && c.state.summary) || 'Antigravity 对话').slice(0, 26);
    const rs = c.state && c.state.runState;
    const tMs = c.state && c.state.updateTime ? Date.parse(c.state.updateTime) : 0;
    return {
      state: rs === 'RUN_STATE_RUNNING' ? 'active' : 'done',
      text: title,
      time: formatShortTime(tMs)
    };
  });
}

function postJson(address, csrfToken, method, body) {
  return new Promise((resolve, reject) => {
    const [host, portStr] = address.split(':');
    const port = Number(portStr) || 80;
    const payload = JSON.stringify(body || {});

    const req = http.request(
      {
        hostname: host,
        port,
        path: `/product.v1.ConversationService/${method}`,
        method: 'POST',
        timeout: 1500,
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken || '',
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
            } catch (e) {
              reject(e);
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}`));
          }
        });
      }
    );

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.write(payload);
    req.end();
  });
}

function collectFromBrainFilesystem() {
  const now = Date.now();
  if (!fs.existsSync(BRAIN_DIR)) {
    return {
      installed: false,
      source: 'filesystem',
      status: 'idle',
      summary: '未检测到 Antigravity 本地目录',
      activeCount: 0,
      todayConversations: 0,
      elapsedSec: 0,
      updatedAt: null
    };
  }

  let dirs;
  try {
    dirs = fs.readdirSync(BRAIN_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    dirs = [];
  }

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfDayMs = startOfDay.getTime();

  let latestConv = null;
  let todayCount = 0;

  for (const dir of dirs) {
    const transcriptPath = path.join(BRAIN_DIR, dir.name, '.system_generated', 'logs', 'transcript.jsonl');
    let stat;
    try {
      stat = fs.statSync(transcriptPath);
    } catch {
      continue;
    }
    if (stat.mtimeMs >= startOfDayMs) {
      todayCount += 1;
    }
    if (!latestConv || stat.mtimeMs > latestConv.mtimeMs) {
      latestConv = {
        id: dir.name,
        path: transcriptPath,
        mtimeMs: stat.mtimeMs
      };
    }
  }

  if (!latestConv) {
    return {
      installed: true,
      source: 'filesystem',
      status: 'idle',
      summary: '空闲待命中',
      activeCount: 0,
      todayConversations: todayCount,
      elapsedSec: 0,
      updatedAt: null
    };
  }

  const ageMs = now - latestConv.mtimeMs;
  let status = 'idle';
  let summary = 'Antigravity 对话中';

  // Read last line to infer role / state without heavy I/O
  try {
    const stat = fs.statSync(latestConv.path);
    const start = Math.max(0, stat.size - 16384);
    const fd = fs.openSync(latestConv.path, 'r');
    const buf = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').trim().split('\n').filter(Boolean);
    const lastLine = lines[lines.length - 1];
    if (lastLine) {
      const parsed = JSON.parse(lastLine);
      const role = parsed.role || parsed.type || '';
      if (ageMs < RUNNING_WINDOW_MS) {
        status = role === 'assistant' || role === 'model' ? 'your_turn' : 'working';
      } else if (ageMs < YOUR_TURN_WINDOW_MS && (role === 'assistant' || role === 'model')) {
        status = 'your_turn';
      }
      if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
        summary = parsed.summary.trim().slice(0, 60);
      }
    }
  } catch {
    if (ageMs < RUNNING_WINDOW_MS) status = 'working';
  }

  if (status === 'idle') {
    summary = todayCount > 0 ? `今日已完成 ${todayCount} 个会话` : '空闲待命中';
  }

  return {
    installed: true,
    source: 'filesystem',
    status,
    summary,
    activeCount: status === 'working' ? 1 : 0,
    todayConversations: todayCount,
    elapsedSec: status === 'working' ? Math.floor(ageMs / 1000) : 0,
    updatedAt: latestConv.mtimeMs
  };
}

function findLocalHub() {
  // Antigravity can leave old hub files behind after restarting.
  let newest = null;
  for (const entry of fs.readdirSync(DAEMON_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !/^hub_\d+\.json$/.test(entry.name)) continue;
    const file = path.join(DAEMON_DIR, entry.name);
    try {
      const mtime = fs.statSync(file).mtimeMs;
      if (newest && newest.mtime >= mtime) continue;
      const { pid, httpPort, csrfToken } = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Number.isInteger(pid) || pid <= 0 || entry.name !== `hub_${httpPort}.json`) continue;
      if (!Number.isInteger(httpPort) || httpPort < 1 || httpPort > 65535) continue;
      if (typeof csrfToken !== 'string' || !/^[!-~]+$/.test(csrfToken)) continue;
      process.kill(pid, 0); // Check liveness without sending a signal.
      newest = { httpPort, csrfToken, mtime };
    } catch {
      // Ignore stale or partially written discovery records.
    }
  }
  if (!newest) throw new Error('未找到运行中的 Antigravity Hub');
  return newest;
}

function readGeminiBucket(buckets, window, label) {
  const bucket = buckets.find((b) => b?.bucketId === `gemini-${window}` && b.window === window);
  if (!bucket || bucket.disabled) return null;
  const { remainingFraction, resetTime } = bucket;
  if (!Number.isFinite(remainingFraction) || remainingFraction < 0 || remainingFraction > 1) return null;
  // A full bucket may have no active reset timer.
  const resetsAtMs = typeof resetTime === 'string' ? Date.parse(resetTime) : NaN;
  if (!Number.isFinite(resetsAtMs) && (resetTime != null || remainingFraction !== 1)) return null;
  return {
    label,
    remainingPercent: Math.round(remainingFraction * 10000) / 100,
    resetsAtMs: Number.isFinite(resetsAtMs) ? resetsAtMs : null
  };
}

async function refreshQuota() {
  if (quotaRefreshing || Date.now() < nextQuotaCheckAt) return;
  quotaRefreshing = true;
  try {
    // Keep the daemon token out of config, which is sent to LAN clients.
    const { httpPort, csrfToken } = findLocalHub();
    const url = `http://127.0.0.1:${httpPort}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary`;
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(QUOTA_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-codeium-csrf-token': csrfToken
      },
      body: JSON.stringify({ request: {} })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { response } = await res.json();
    const groups = Array.isArray(response?.groups) ? response.groups : [];
    const buckets = groups.flatMap((group) => Array.isArray(group?.buckets) ? group.buckets : []);
    const primary = readGeminiBucket(buckets, '5h', PRIMARY_LABEL);
    const secondary = readGeminiBucket(buckets, 'weekly', SECONDARY_LABEL);
    if (!primary && !secondary) throw new Error('未返回有效的 Gemini 额度');
    if ((!primary && liveQuota?.primary !== null) || (!secondary && liveQuota?.secondary !== null)) {
      console.warn('[antigravity] 该周期自动额度无效，改用推送或手动校准:', primary ? '7D' : '5H');
    }
    liveQuota = { primary, secondary };
  } catch (err) {
    if (liveQuota || !nextQuotaCheckAt) {
      const reason = err instanceof SyntaxError ? '无效的 JSON' : err.message;
      console.warn('[antigravity] 自动额度不可用，改用推送或手动校准:', reason);
    }
    liveQuota = null;
  } finally {
    nextQuotaCheckAt = Date.now() + QUOTA_INTERVAL_MS;
    quotaRefreshing = false;
  }
}

function buildQuotaInfo(config) {
  const agCfg = (config && config.antigravity) || {};
  const pushed = manualPushQuota || {};

  const parseBucket = (pctVal, resetVal, label) => {
    const hasPct = typeof pctVal === 'number' && !Number.isNaN(pctVal);
    const resetMs =
      typeof resetVal === 'number'
        ? resetVal
        : typeof resetVal === 'string' && resetVal
        ? Date.parse(resetVal)
        : null;
    const validResetMs = resetMs && !Number.isNaN(resetMs) ? resetMs : null;

    if (!hasPct && !validResetMs) return null;
    return {
      label,
      remainingPercent: hasPct ? Math.max(0, Math.min(100, pctVal)) : null,
      resetsAtMs: validResetMs
    };
  };

  const pPct = typeof pushed.primaryRemainingPercent === 'number' ? pushed.primaryRemainingPercent : agCfg.primaryRemainingPercent;
  const pReset = pushed.primaryResetAt || agCfg.primaryResetAt;
  const sPct = typeof pushed.secondaryRemainingPercent === 'number' ? pushed.secondaryRemainingPercent : agCfg.secondaryRemainingPercent;
  const sReset = pushed.secondaryResetAt || agCfg.secondaryResetAt;

  const primary = liveQuota?.primary || parseBucket(pPct, pReset, PRIMARY_LABEL);
  const secondary = liveQuota?.secondary || parseBucket(sPct, sReset, SECONDARY_LABEL);

  return {
    available: Boolean(primary || secondary),
    primary,
    secondary
  };
}

function pushAntigravityState(payload) {
  if (payload.status || payload.summary) {
    manualPushState = {
      status: payload.status || 'idle',
      summary: payload.summary || 'Antigravity',
      updatedAt: Date.now(),
      expiresAt: Date.now() + (payload.ttlSec ? payload.ttlSec * 1000 : 120000)
    };
  }
  if (
    typeof payload.primaryRemainingPercent === 'number' ||
    typeof payload.secondaryRemainingPercent === 'number' ||
    payload.primaryResetAt ||
    payload.secondaryResetAt
  ) {
    manualPushQuota = Object.assign({}, manualPushQuota || {}, {
      primaryRemainingPercent:
        typeof payload.primaryRemainingPercent === 'number'
          ? payload.primaryRemainingPercent
          : manualPushQuota && manualPushQuota.primaryRemainingPercent,
      primaryResetAt: payload.primaryResetAt || (manualPushQuota && manualPushQuota.primaryResetAt),
      secondaryRemainingPercent:
        typeof payload.secondaryRemainingPercent === 'number'
          ? payload.secondaryRemainingPercent
          : manualPushQuota && manualPushQuota.secondaryRemainingPercent,
      secondaryResetAt: payload.secondaryResetAt || (manualPushQuota && manualPushQuota.secondaryResetAt)
    });
  }
}

async function collectAntigravityStatus(config) {
  // Quota requests can take several seconds. Keep the 1.5s activity poll responsive.
  void refreshQuota();
  const activity = await collectActivity(config);
  return { ...activity, quota: buildQuotaInfo(config) };
}

async function collectActivity(config) {
  const now = Date.now();
  if (manualPushState && now < manualPushState.expiresAt) {
    return {
      installed: true,
      source: 'webhook',
      status: manualPushState.status,
      summary: manualPushState.summary,
      activeCount: manualPushState.status === 'working' ? 1 : 0,
      elapsedSec: Math.floor((now - manualPushState.updatedAt) / 1000),
      updatedAt: manualPushState.updatedAt
    };
  }

  const lsAddress = (config && config.antigravity && config.antigravity.lsAddress) || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrfToken = (config && config.antigravity && config.antigravity.csrfToken) || process.env.ANTIGRAVITY_CSRF_TOKEN || '';

  if (lsAddress && csrfToken) {
    try {
      const data = await postJson(lsAddress, csrfToken, 'ListConversations', {
        pageSize: 15,
        includeArchived: false
      });
      const convs = Array.isArray(data.conversations) ? data.conversations : [];
      const running = convs.filter((c) => c.state && c.state.runState === 'RUN_STATE_RUNNING');
      const currentRunningIds = new Set(running.map((c) => c.id));

      // Detect transition from RUNNING -> IDLE as "your_turn"
      for (const prevId of lastKnownRunningIds) {
        if (!currentRunningIds.has(prevId)) {
          const finished = convs.find((c) => c.id === prevId);
          recentCompletedAt = now;
          recentCompletedTitle =
            (finished && ((finished.annotations && finished.annotations.title) || (finished.state && finished.state.summary))) ||
            '任务已完成，等待你的回复';
        }
      }
      lastKnownRunningIds = currentRunningIds;

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const todayCount = convs.filter((c) => {
        const t = c.state && c.state.updateTime ? Date.parse(c.state.updateTime) : 0;
        return t >= startOfDay.getTime();
      }).length;

      const activities = buildAgActivitiesFromConvs(convs);

      if (running.length > 0) {
        const top = running[0];
        const title = (top.annotations && top.annotations.title) || (top.state && top.state.summary) || '正在执行任务';
        const updatedMs = top.state && top.state.updateTime ? Date.parse(top.state.updateTime) : now;
        return {
          installed: true,
          source: 'conversation_service',
          status: 'working',
          summary: title.slice(0, 60),
          activeCount: running.length,
          todayConversations: todayCount,
          elapsedSec: Math.max(0, Math.floor((now - updatedMs) / 1000)),
          updatedAt: updatedMs,
          activities
        };
      }

      if (recentCompletedAt && now - recentCompletedAt < YOUR_TURN_WINDOW_MS) {
        if (activities[0]) activities[0].state = 'warn';
        return {
          installed: true,
          source: 'conversation_service',
          status: 'your_turn',
          summary: recentCompletedTitle.slice(0, 60),
          activeCount: 0,
          todayConversations: todayCount,
          elapsedSec: 0,
          updatedAt: recentCompletedAt,
          activities
        };
      }

      const latest = convs[0];
      const latestTitle =
        (latest && ((latest.annotations && latest.annotations.title) || (latest.state && latest.state.summary))) || '空闲待命中';
      return {
        installed: true,
        source: 'conversation_service',
        status: 'idle',
        summary: latestTitle.slice(0, 60),
        activeCount: 0,
        todayConversations: todayCount,
        elapsedSec: 0,
        updatedAt: latest && latest.state && latest.state.updateTime ? Date.parse(latest.state.updateTime) : null,
        activities
      };
    } catch {
      // Fallback to local filesystem inspection
    }
  }

  return collectFromBrainFilesystem();
}

module.exports = {
  collectAntigravityStatus,
  pushAntigravityState
};
