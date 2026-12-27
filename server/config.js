const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const DEFAULT_CONFIG = {
  port: 3780,
  autoSwitch: {
    enabled: true,
    onYourTurn: true,
    onRunning: true,
    onSpotifyPlaying: true
  },
  carousel: {
    enabled: false,
    intervalSec: 20,
    pages: ['codex', 'antigravity', 'spotify', 'clock']
  },
  nightMode: {
    enabled: false,
    startHour: 23,
    endHour: 7,
    mode: 'dim' // 'dim' | 'blackout'
  },
  idleSleep: {
    enabled: true,
    timeoutSec: 300, // 5 minutes
    adbTarget: ''
  },
  pomodoro: {
    workMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15
  },
  antigravity: {
    lsAddress: '',
    csrfToken: '',
    // Per-window fallback when neither the local Gemini quota nor a webhook value is available.
    primaryRemainingPercent: null,
    primaryResetAt: null,
    secondaryRemainingPercent: null,
    secondaryResetAt: null
  },
  demoMode: {
    enabled: false,
    scenario: 'working' // 'working' | 'your_turn' | 'spotify' | 'idle'
  }
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function deepMerge(target, source) {
  const out = Object.assign({}, target);
  if (!source || typeof source !== 'object') return out;
  for (const key of Object.keys(source)) {
    const srcVal = source[key];
    const tgtVal = out[key];
    if (
      srcVal &&
      typeof srcVal === 'object' &&
      !Array.isArray(srcVal) &&
      tgtVal &&
      typeof tgtVal === 'object' &&
      !Array.isArray(tgtVal)
    ) {
      out[key] = deepMerge(tgtVal, srcVal);
    } else if (srcVal !== undefined) {
      out[key] = srcVal;
    }
  }
  return out;
}

let cachedConfig = null;

function loadConfig() {
  if (cachedConfig) return cachedConfig;
  ensureDataDir();
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
      cachedConfig = deepMerge(DEFAULT_CONFIG, JSON.parse(raw));
      return cachedConfig;
    }
  } catch (err) {
    console.warn('[config] Failed to read config.json, using defaults:', err.message);
  }
  cachedConfig = deepMerge(DEFAULT_CONFIG, {});
  saveConfig(cachedConfig);
  return cachedConfig;
}

function saveConfig(nextPartial) {
  ensureDataDir();
  const base = cachedConfig || DEFAULT_CONFIG;
  cachedConfig = deepMerge(base, nextPartial);
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cachedConfig, null, 2), 'utf8');
  return cachedConfig;
}

module.exports = {
  DATA_DIR,
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig
};
