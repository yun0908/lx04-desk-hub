const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const RUNNING_WINDOW_MS = 25 * 1000; // recent transcript write within 25s
const YOUR_TURN_WINDOW_MS = 2 * 60 * 1000; // 2 min after agent finishes

let lastKnownRunningIds = new Set();
let recentCompletedAt = 0;
let recentCompletedTitle = '';
let manualPushState = null;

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

function collectFromBrainFilesystem(config) {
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
      updatedAt: null,
      quota: buildQuotaInfo(config, 0)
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
      updatedAt: null,
      quota: buildQuotaInfo(config, todayCount)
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
    updatedAt: latestConv.mtimeMs,
    quota: buildQuotaInfo(config, todayCount)
  };
}

function buildQuotaInfo(config, todayConversations) {
  const agCfg = (config && config.antigravity) || {};
  const hasManualQuota = typeof agCfg.quotaUsedPercent === 'number' && !Number.isNaN(agCfg.quotaUsedPercent);
  const resetAtMs = agCfg.quotaResetAt ? Date.parse(agCfg.quotaResetAt) : null;

  if (hasManualQuota) {
    return {
      available: true,
      mode: 'configured',
      label: agCfg.quotaWindowLabel || '自定义额度',
      usedPercent: Math.max(0, Math.min(100, agCfg.quotaUsedPercent)),
      resetsAtMs: Number.isNaN(resetAtMs) ? null : resetAtMs
    };
  }

  // Fallback: show daily session activity & next midnight reset countdown
  const nextMidnight = new Date();
  nextMidnight.setHours(24, 0, 0, 0);

  return {
    available: true,
    mode: 'local_activity',
    label: `今日会话 (${todayConversations})`,
    usedPercent: Math.min(100, todayConversations * 5),
    resetsAtMs: nextMidnight.getTime(),
    note: '官方未公开本地额度接口，显示今日会话活跃度（可在 /settings 手动校准）'
  };
}

function pushAntigravityState(payload) {
  manualPushState = {
    status: payload.status || 'idle',
    summary: payload.summary || 'Antigravity',
    updatedAt: Date.now(),
    expiresAt: Date.now() + (payload.ttlSec ? payload.ttlSec * 1000 : 120000)
  };
}

async function collectAntigravityStatus(config) {
  const now = Date.now();
  if (manualPushState && now < manualPushState.expiresAt) {
    return {
      installed: true,
      source: 'webhook',
      status: manualPushState.status,
      summary: manualPushState.summary,
      activeCount: manualPushState.status === 'working' ? 1 : 0,
      elapsedSec: Math.floor((now - manualPushState.updatedAt) / 1000),
      updatedAt: manualPushState.updatedAt,
      quota: buildQuotaInfo(config, 0)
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
          activities,
          quota: buildQuotaInfo(config, todayCount)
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
          activities,
          quota: buildQuotaInfo(config, todayCount)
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
        activities,
        quota: buildQuotaInfo(config, todayCount)
      };
    } catch {
      // Fallback to local filesystem inspection
    }
  }

  return collectFromBrainFilesystem(config);
}

module.exports = {
  collectAntigravityStatus,
  pushAntigravityState
};
