const fs = require('fs');
const path = require('path');
const os = require('os');

const CODEX_SESSIONS_DIR = path.join(os.homedir(), '.codex', 'sessions');
const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // 10 min
const YOUR_TURN_WINDOW_MS = 2 * 60 * 1000; // 2 min highlight after task_complete

function findLatestSessionFiles(dir, limit = 5) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  function walk(currentDir, depth) {
    if (depth > 4) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try {
          const stat = fs.statSync(fullPath);
          results.push({ path: fullPath, mtimeMs: stat.mtimeMs, size: stat.size });
        } catch {
          // ignore unreadable files
        }
      }
    }
  }

  walk(dir, 0);
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, limit);
}

function readTailLines(filePath, maxBytes = 256 * 1024) {
  try {
    const stat = fs.statSync(filePath);
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, start);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    const lines = text.split('\n').filter(Boolean);
    return start > 0 ? lines.slice(1) : lines;
  } catch {
    return [];
  }
}

function extractTaskTitle(payload) {
  if (!payload) return '';
  if (typeof payload.summary === 'string' && payload.summary.trim()) {
    return payload.summary.trim().slice(0, 64);
  }
  if (typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message.trim().slice(0, 64);
  }
  if (payload.content && Array.isArray(payload.content)) {
    for (const part of payload.content) {
      if (part && typeof part.text === 'string' && part.text.trim()) {
        return part.text.trim().replace(/\s+/g, ' ').slice(0, 64);
      }
    }
  }
  return '';
}

function formatShortTime(tsMs) {
  if (!tsMs) return '';
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseSessionFile(fileInfo) {
  const lines = readTailLines(fileInfo.path);
  let state = 'idle';
  let lastTaskStartedAt = 0;
  let lastTaskCompletedAt = 0;
  let lastEventAt = fileInfo.mtimeMs;
  let lastTaskTitle = '';
  let rateLimits = null;
  let totalTokens = null;
  const activities = [];

  function pushActivity(actState, text, ts) {
    if (!text) return;
    const clean = text.trim().slice(0, 28);
    const prev = activities[activities.length - 1];
    if (prev && prev.text === clean && prev.state === actState) return;
    activities.push({ state: actState, text: clean, time: formatShortTime(ts || fileInfo.mtimeMs) });
  }

  for (const line of lines) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const ts = obj.timestamp ? Date.parse(obj.timestamp) : 0;
    if (ts && ts > lastEventAt) lastEventAt = ts;

    const payload = obj.payload || {};
    const pType = payload.type || '';

    if (pType === 'token_count') {
      if (payload.rate_limits) {
        rateLimits = payload.rate_limits;
      }
      if (payload.info && payload.info.total_token_usage) {
        totalTokens = payload.info.total_token_usage.total_tokens || null;
      }
    } else if (obj.type === 'event_msg') {
      if (pType === 'task_started') {
        state = 'working';
        lastTaskStartedAt = ts || fileInfo.mtimeMs;
        pushActivity('active', '开始执行任务', ts);
      } else if (pType === 'task_complete') {
        state = 'your_turn';
        lastTaskCompletedAt = ts || fileInfo.mtimeMs;
        pushActivity('done', '任务已完成', ts);
      } else if (pType === 'turn_aborted') {
        state = 'your_turn';
        pushActivity('warn', '任务已中止', ts);
      } else if (pType === 'exec_approval_request' || pType === 'apply_patch_approval_request') {
        state = 'your_turn';
        pushActivity('warn', '等待操作确认', ts);
      } else if (pType === 'agent_message' || pType === 'user_message') {
        const title = extractTaskTitle(payload);
        if (title) lastTaskTitle = title;
      }
    } else if (obj.type === 'response_item') {
      if (pType === 'function_call' || pType === 'custom_tool_call') {
        const toolName = payload.name || 'tool';
        pushActivity('done', `调用 ${toolName}`, ts);
      } else if (pType === 'reasoning') {
        pushActivity('done', '推理分析中', ts);
      } else if (payload.role === 'user') {
        const title = extractTaskTitle(payload);
        if (title && !title.startsWith('<environment_context>')) {
          lastTaskTitle = title;
          pushActivity('done', title, ts);
        }
      }
    }
  }

  return {
    file: path.basename(fileInfo.path),
    mtimeMs: fileInfo.mtimeMs,
    state,
    lastTaskStartedAt,
    lastTaskCompletedAt,
    lastEventAt,
    lastTaskTitle,
    rateLimits,
    totalTokens,
    activities: activities.slice(-3).reverse()
  };
}

function normalizeQuota(rateLimits) {
  if (!rateLimits) {
    return {
      available: false,
      primary: null,
      secondary: null
    };
  }

  const now = Date.now();
  const fmt = (bucket, fallbackLabel) => {
    if (!bucket) return null;
    const resetsAtSec = typeof bucket.resets_at === 'number' ? bucket.resets_at : null;
    const resetsAtMs = resetsAtSec ? resetsAtSec * 1000 : null;
    const expired = Boolean(resetsAtMs && now >= resetsAtMs);
    const windowMin = typeof bucket.window_minutes === 'number' ? bucket.window_minutes : null;
    let label = fallbackLabel;
    if (windowMin === 300) label = '5H 剩余';
    else if (windowMin === 10080) label = '7D 剩余';
    else if (windowMin) label = `${Math.round(windowMin / 60)}h 剩余`;

    const usedPercent = expired ? 0 : (typeof bucket.used_percent === 'number' ? bucket.used_percent : 0);
    const remainingPercent = Math.max(0, Math.min(100, 100 - usedPercent));

    return {
      label,
      usedPercent,
      remainingPercent,
      expired,
      windowMinutes: windowMin,
      resetsAtMs: expired ? null : resetsAtMs
    };
  };

  return {
    available: Boolean(rateLimits.primary || rateLimits.secondary),
    limitId: rateLimits.limit_id || 'codex',
    primary: fmt(rateLimits.primary, '5H 剩余'),
    secondary: fmt(rateLimits.secondary, '7D 剩余')
  };
}

function collectCodexStatus() {
  const now = Date.now();
  const files = findLatestSessionFiles(CODEX_SESSIONS_DIR, 6);

  if (files.length === 0) {
    return {
      installed: fs.existsSync(path.join(os.homedir(), '.codex')),
      status: 'idle',
      summary: '未检测到 Codex 会话日志',
      elapsedSec: 0,
      updatedAt: null,
      quota: { available: false, primary: null, secondary: null }
    };
  }

  const parsedList = files.map(parseSessionFile);
  const latest = parsedList[0];

  // Find most recent rate_limits across latest sessions
  let latestRateLimits = null;
  for (const item of parsedList) {
    if (item.rateLimits) {
      latestRateLimits = item.rateLimits;
      break;
    }
  }

  let status = latest.state;
  const ageMs = now - latest.mtimeMs;

  if (status === 'working' && ageMs > ACTIVE_WINDOW_MS) {
    status = 'idle';
  } else if (status === 'your_turn' && ageMs > YOUR_TURN_WINDOW_MS) {
    status = 'idle';
  }

  const elapsedSec =
    status === 'working' && latest.lastTaskStartedAt
      ? Math.max(0, Math.floor((now - latest.lastTaskStartedAt) / 1000))
      : 0;

  let summary = latest.lastTaskTitle || 'Codex 就绪';
  if (status === 'idle' && ageMs > 60 * 60 * 1000) {
    summary = '空闲待命中';
  }

  return {
    installed: true,
    status, // 'working' | 'your_turn' | 'idle'
    summary,
    elapsedSec,
    updatedAt: latest.mtimeMs,
    sessionFile: latest.file,
    activities: latest.activities || [],
    quota: normalizeQuota(latestRateLimits)
  };
}

module.exports = {
  collectCodexStatus
};
