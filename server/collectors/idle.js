const { execFile, spawn } = require('child_process');
const fs = require('fs');

const WALLPANEL_PKG = 'xyz.wallpanel.app';
const WALLPANEL_ACTIVITY = 'xyz.wallpanel.app/.ui.activities.BrowserActivityNative';
const DEFAULT_LX04_MAC = '3c:cd:57:03:a6:12';

let hardwareKeyHandler = null;
let keyListenerProcs = [];
let keyListenerSerial = '';
let lastHardwareKeyAt = 0;
let nextKeyRetryAt = 0;

let lastScreenState = null; // 'awake' | 'asleep' | null
let lastAdbActionAt = 0;
let prevIdleSec = 0;
let adbBusy = false;

let activeTarget = '';
let transportMode = 'none'; // 'usb' | 'wifi' | 'none'
let adbStatus = 'init'; // 'connected_usb' | 'connected_wifi' | 'unauthorized' | 'disconnected' | 'disabled'
let adbMessage = '等待检测音箱 ADB 连接...';
let lastLoggedStatusKey = '';
let nextRetryAt = 0;
let failStreak = 0;

let lastReverseSerial = '';
let lastReverseAt = 0;
let lastSyncedWallpanelUrl = '';
let lastWatchdogAt = 0;

function resolveAdbBin() {
  if (process.platform === 'darwin') {
    const candidates = ['/opt/homebrew/bin/adb', '/usr/local/bin/adb'];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
  }
  return 'adb';
}

function execAsync(cmd, args, timeout = 3500) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderrText = (stderr || '').trim();
        err.stdoutText = (stdout || '').trim();
        reject(err);
      } else {
        resolve((stdout || '').trim());
      }
    });
  });
}

function normalizeMac(mac) {
  if (!mac) return '';
  return String(mac)
    .toLowerCase()
    .replace(/-/g, ':')
    .split(':')
    .map((part) => part.padStart(2, '0'))
    .join(':');
}

function setStatus(status, message, mode = transportMode, target = activeTarget) {
  adbStatus = status;
  adbMessage = message;
  transportMode = mode;
  activeTarget = target;
  const key = `${status}|${mode}|${target}|${message}`;
  if (key !== lastLoggedStatusKey) {
    lastLoggedStatusKey = key;
    const prefix = status.startsWith('connected') ? '[idle]' : '[idle][warn]';
    console.log(`${prefix} ${status} (${mode}${target ? ':' + target : ''}) - ${message}`);
  }
}

async function getSystemIdleSec() {
  if (process.platform === 'darwin') {
    const ioregBin = fs.existsSync('/usr/sbin/ioreg') ? '/usr/sbin/ioreg' : 'ioreg';
    const out = await execAsync(ioregBin, ['-c', 'IOHIDSystem', '-d', '4'], 1500);
    const match = out.match(/"HIDIdleTime"\s*=\s*(\d+)/);
    if (match) {
      return Math.floor(Number(match[1]) / 1e9);
    }
    return 0;
  }

  if (process.platform === 'win32') {
    const ps = `
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; } public class IdleTime { [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii); public static uint Get() { LASTINPUTINFO lii = new LASTINPUTINFO(); lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)); GetLastInputInfo(ref lii); return ((uint)Environment.TickCount - lii.dwTime) / 1000; } }'
[IdleTime]::Get()
`;
    const out = await execAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 2500);
    return Number(out) || 0;
  }

  return 0;
}

async function findIpByMac(targetMac) {
  const want = normalizeMac(targetMac || DEFAULT_LX04_MAC);
  if (!want) return null;
  try {
    const arpBin = process.platform === 'darwin' && fs.existsSync('/usr/sbin/arp') ? '/usr/sbin/arp' : 'arp';
    const out = await execAsync(arpBin, ['-a'], 2000);
    for (const line of out.split(/\r?\n/)) {
      const ipMatch = line.match(/\((\d+\.\d+\.\d+\.\d+)\)/) || line.match(/(\d+\.\d+\.\d+\.\d+)/);
      const macMatch = line.match(/([0-9a-fA-F]{1,2}(?:[:-][0-9a-fA-F]{1,2}){5})/);
      if (ipMatch && macMatch && normalizeMac(macMatch[1]) === want) {
        return ipMatch[1];
      }
    }
  } catch {
    // ignore arp failure
  }
  return null;
}

async function listAdbDevices(adb) {
  const out = await execAsync(adb, ['devices'], 2500);
  const rows = [];
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      rows.push({
        serial: parts[0],
        state: parts[1],
        isWifi: parts[0].includes(':')
      });
    }
  }
  return rows;
}

async function resolveConnection(cfg) {
  const adb = resolveAdbBin();
  const configuredTarget = (cfg && cfg.adbTarget ? String(cfg.adbTarget).trim() : '') || '192.168.1.90:5555';
  const deviceMac = (cfg && cfg.deviceMac ? String(cfg.deviceMac).trim() : '') || DEFAULT_LX04_MAC;

  let devices = [];
  try {
    devices = await listAdbDevices(adb);
  } catch (err) {
    setStatus('disconnected', `ADB 服务异常: ${err.message}`, 'none', '');
    return null;
  }

  // 1. Prefer USB ADB (100% immune to Wi-Fi switching & IP changes)
  const usbReady = devices.find((d) => !d.isWifi && d.state === 'device');
  if (usbReady) {
    failStreak = 0;
    nextRetryAt = 0;
    setStatus('connected_usb', 'USB 有线直连（无视 Wi-Fi 切换）', 'usb', usbReady.serial);
    return { adb, serial: usbReady.serial, mode: 'usb' };
  }

  const usbUnauth = devices.find((d) => !d.isWifi && d.state === 'unauthorized');
  if (usbUnauth) {
    failStreak += 1;
    nextRetryAt = Date.now() + 30000;
    setStatus('unauthorized', 'USB 音箱未授权，请在音箱屏幕上点允许调试或刷入 adb_keys', 'usb', usbUnauth.serial);
    return null;
  }

  // 2. Check already-connected Wi-Fi ADB device
  const wifiReady = devices.find((d) => d.isWifi && d.state === 'device');
  if (wifiReady) {
    failStreak = 0;
    nextRetryAt = 0;
    setStatus('connected_wifi', `无线 ADB 已连接 (${wifiReady.serial})`, 'wifi', wifiReady.serial);
    return { adb, serial: wifiReady.serial, mode: 'wifi' };
  }

  // Respect retry backoff when offline/unauthorized to prevent log spam
  if (Date.now() < nextRetryAt) {
    return null;
  }

  // 3. Auto-discover LX04 IP via MAC on current Wi-Fi, fallback to configuredTarget
  const discoveredIp = await findIpByMac(deviceMac);
  const candidate = discoveredIp ? `${discoveredIp}:5555` : configuredTarget;
  if (!candidate) {
    nextRetryAt = Date.now() + 30000;
    setStatus('disconnected', '未配置无线 ADB 且未检测到 USB 音箱', 'none', '');
    return null;
  }

  try {
    const connOut = await execAsync(adb, ['connect', candidate], 3500);
    if (/failed to authenticate|unauthorized/i.test(connOut)) {
      failStreak += 1;
      nextRetryAt = Date.now() + 60000;
      setStatus(
        'unauthorized',
        `无线 ADB (${candidate}) 未授权：请插一次 USB 运行 scripts/deploy-lx04.sh 持久化授权`,
        'wifi',
        candidate
      );
      return null;
    }

    const after = await listAdbDevices(adb);
    const matched = after.find((d) => d.serial === candidate);
    if (matched && matched.state === 'device') {
      failStreak = 0;
      nextRetryAt = 0;
      setStatus('connected_wifi', `无线 ADB 已连接 (${candidate})`, 'wifi', candidate);
      return { adb, serial: candidate, mode: 'wifi' };
    }
    if (matched && matched.state === 'unauthorized') {
      failStreak += 1;
      nextRetryAt = Date.now() + 60000;
      setStatus(
        'unauthorized',
        `无线 ADB (${candidate}) 未授权：请插一次 USB 运行 scripts/deploy-lx04.sh 持久化授权`,
        'wifi',
        candidate
      );
      return null;
    }

    failStreak += 1;
    const backoffMs = Math.min(60000, 10000 * Math.pow(2, Math.min(failStreak - 1, 3)));
    nextRetryAt = Date.now() + backoffMs;
    const reason = connOut || '无法连接（可能电脑已切换 Wi-Fi，建议插 USB 线直连）';
    setStatus('disconnected', `${candidate}: ${reason}`, 'wifi', candidate);
    return null;
  } catch (err) {
    failStreak += 1;
    const backoffMs = Math.min(60000, 10000 * Math.pow(2, Math.min(failStreak - 1, 3)));
    nextRetryAt = Date.now() + backoffMs;
    const detail = err.stderrText || err.stdoutText || err.message;
    setStatus('disconnected', `${candidate}: ${detail}`, 'wifi', candidate);
    return null;
  }
}

async function ensureTransportAndUrl(conn, runtimeCtx) {
  const port = (runtimeCtx && runtimeCtx.port) || 3780;
  const localIp = (runtimeCtx && runtimeCtx.localIp) || '';

  let desiredUrl = '';
  if (conn.mode === 'usb') {
    desiredUrl = `http://127.0.0.1:${port}/`;
    const now = Date.now();
    if (lastReverseSerial !== conn.serial || now - lastReverseAt > 60000) {
      try {
        await execAsync(conn.adb, ['-s', conn.serial, 'reverse', `tcp:${port}`, `tcp:${port}`], 3000);
        lastReverseSerial = conn.serial;
        lastReverseAt = now;
      } catch {
        // ignore reverse transient error
      }
    }
  } else if (localIp && localIp !== '127.0.0.1') {
    desiredUrl = `http://${localIp}:${port}/`;
  }

  if (!desiredUrl || lastSyncedWallpanelUrl === `${conn.serial}|${desiredUrl}`) {
    return;
  }

  // Auto-sync WallPanel launch URL if Mac switched Wi-Fi/IP or switched between USB and Wi-Fi
  const prefPath = `/data/data/${WALLPANEL_PKG}/shared_prefs/${WALLPANEL_PKG}_preferences.xml`;
  const syncCmd = `
PREF="${prefPath}"
WANT="${desiredUrl}"
if [ -f "$PREF" ]; then
  if ! grep -qF ">$WANT<" "$PREF"; then
    OWNER=$(stat -c '%u:%g' "$PREF" 2>/dev/null || echo "u0_a44:u0_a44")
    am force-stop ${WALLPANEL_PKG}
    cat << EOF > "$PREF"
<?xml version="1.0" encoding="utf-8" standalone="yes" ?>
<map>
    <string name="setting_app_launchurl">$WANT</string>
    <boolean name="setting_app_preventsleep" value="true" />
    <boolean name="setting_android_startonboot" value="true" />
    <boolean name="pref_browser_settings_updated" value="true" />
    <boolean name="pref_dark_theme" value="true" />
    <boolean name="pref_full_screen" value="true" />
    <boolean name="pref_settings_disable" value="true" />
    <boolean name="pref_settings_transparent" value="true" />
</map>
EOF
    chown "$OWNER" "$PREF" 2>/dev/null || true
    chmod 0660 "$PREF" 2>/dev/null || true
    am start -n ${WALLPANEL_ACTIVITY} >/dev/null 2>&1
    echo "URL_UPDATED"
  else
    echo "URL_OK"
  fi
fi
`;
  try {
    const out = await execAsync(conn.adb, ['-s', conn.serial, 'shell', syncCmd], 5000);
    lastSyncedWallpanelUrl = `${conn.serial}|${desiredUrl}`;
    if (out.includes('URL_UPDATED')) {
      console.log(`[idle] Auto-updated LX04 WallPanel URL -> ${desiredUrl}`);
    }
  } catch {
    // will retry on next cycle
  }
}

async function bringWallpanelForeground(conn, force = false) {
  const checkAndLaunch = force
    ? `am start -n ${WALLPANEL_ACTIVITY} >/dev/null 2>&1 && echo "LAUNCHED"`
    : `
DISP=$(dumpsys power 2>/dev/null | grep -E "Display Power: state=|mWakefulness=" | tr '\\n' ' ')
case "$DISP" in
  *"state=OFF"*|*"Asleep"*) echo "SCREEN_OFF"; exit 0 ;;
esac
FOCUS=$(dumpsys window windows 2>/dev/null | grep -E "mCurrentFocus|mFocusedApp" | tr '\\n' ' ')
case "$FOCUS" in
  *"${WALLPANEL_PKG}"*) echo "OK_WALLPANEL"; exit 0 ;;
  *"Voice"*|*"Speech"*|*"Settings"*|*"Alarm"*|*"Alert"*|*"Dialog"*|*"Permission"*) echo "SKIP_USER_UI"; exit 0 ;;
esac
am start -n ${WALLPANEL_ACTIVITY} >/dev/null 2>&1
echo "RECOVERED:$FOCUS"
`;
  try {
    const out = await execAsync(conn.adb, ['-s', conn.serial, 'shell', checkAndLaunch], 4000);
    if (out.startsWith('RECOVERED:')) {
      console.log(`[idle] WallPanel returned to foreground (was: ${out.slice(10, 120)})`);
    }
    return true;
  } catch {
    return false;
  }
}

async function sendPowerAction(conn, action) {
  if (action === 'sleep') {
    await execAsync(conn.adb, ['-s', conn.serial, 'shell', 'input', 'keyevent', '223'], 3500);
    lastScreenState = 'asleep';
    lastAdbActionAt = Date.now();
    return true;
  }
  if (action === 'foreground') {
    await bringWallpanelForeground(conn, true);
    lastAdbActionAt = Date.now();
    return true;
  }
  // Wake + immediately ensure WallPanel stays on top instead of Xiaomi stock desktop
  await execAsync(
    conn.adb,
    [
      '-s',
      conn.serial,
      'shell',
      `input keyevent 224 && sleep 0.6 && am start -n ${WALLPANEL_ACTIVITY} >/dev/null 2>&1`
    ],
    5000
  );
  lastScreenState = 'awake';
  lastAdbActionAt = Date.now();
  return true;
}

async function setScreenPower(target, action, fullConfig) {
  if (adbBusy) return false;
  adbBusy = true;
  try {
    nextRetryAt = 0; // manual trigger bypasses backoff
    const cfg = Object.assign({}, (fullConfig && fullConfig.idleSleep) || {}, target ? { adbTarget: target } : {});
    const conn = await resolveConnection(cfg);
    if (!conn) return false;
    return await sendPowerAction(conn, action);
  } catch (err) {
    console.warn(`[idle] Manual screen action "${action}" failed:`, err.message);
    return false;
  } finally {
    adbBusy = false;
  }
}

function stopHardwareKeyListener() {
  for (const proc of keyListenerProcs) {
    try { proc.kill('SIGTERM'); } catch {}
  }
  keyListenerProcs = [];
  keyListenerSerial = '';
}

function setHardwareKeyHandler(fn) {
  hardwareKeyHandler = typeof fn === 'function' ? fn : null;
}

function spawnEvdevReader(conn, devPath) {
  // Use `adb exec-out cat /dev/input/eventX` for 100% raw unbuffered binary stream (0% CPU kernel read, <1ms latency, zero stdio buffering or CRLF mangling)
  const proc = spawn(conn.adb, ['-s', conn.serial, 'exec-out', `cat ${devPath}`], {
    stdio: ['ignore', 'pipe', 'ignore']
  });
  let buf = Buffer.alloc(0);

  proc.stdout.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    // ARMv7 32-bit Linux struct input_event = 16 bytes: tv_sec(4) + tv_usec(4) + type(2) + code(2) + value(4)
    while (buf.length >= 16) {
      const type = buf.readUInt16LE(8);
      const code = buf.readUInt16LE(10);
      const val = buf.readInt32LE(12);
      buf = buf.subarray(16);

      if (type !== 1 || val !== 1) continue; // EV_KEY (1) + KEY_DOWN (1) only
      let keyName = null;
      if (code === 115) keyName = 'volume_up';
      else if (code === 114) keyName = 'volume_down';
      if (!keyName) continue;

      const now = Date.now();
      if (now - lastHardwareKeyAt < 220) continue;
      lastHardwareKeyAt = now;
      try {
        if (hardwareKeyHandler) hardwareKeyHandler(keyName);
      } catch (err) {
        console.warn('[keys] Handler error:', err.message);
      }
    }
  });

  const onDead = () => {
    const idx = keyListenerProcs.indexOf(proc);
    if (idx !== -1) keyListenerProcs.splice(idx, 1);
    if (keyListenerProcs.length === 0) {
      keyListenerSerial = '';
      nextKeyRetryAt = Date.now() + 3000;
    }
  };
  proc.on('exit', onDead);
  proc.on('error', onDead);
  return proc;
}

function ensureHardwareKeyListener(conn) {
  if (!hardwareKeyHandler || !conn || !conn.serial) return;
  if (keyListenerProcs.length > 0 && keyListenerSerial === conn.serial) return;
  if (Date.now() < nextKeyRetryAt) return;

  stopHardwareKeyListener();
  keyListenerSerial = conn.serial;

  try {
    // Watch both event0 (mtk-kpd: Volume+/Volume-) and event1 (mtk-pmic-keys: Volume-/Power), never touchscreen event4
    keyListenerProcs = [
      spawnEvdevReader(conn, '/dev/input/event0'),
      spawnEvdevReader(conn, '/dev/input/event1')
    ];
    console.log(`[keys] Attached unbuffered LX04 volume key listener (${conn.mode}:${conn.serial})`);
  } catch (err) {
    stopHardwareKeyListener();
    nextKeyRetryAt = Date.now() + 5000;
    console.warn('[keys] Failed to spawn hardware key listener:', err.message);
  }
}

process.once('exit', stopHardwareKeyListener);
process.once('SIGTERM', () => { stopHardwareKeyListener(); process.exit(0); });
process.once('SIGINT', () => { stopHardwareKeyListener(); process.exit(0); });

async function syncIdleScreen(config, runtimeCtx) {
  const cfg = (config && config.idleSleep) || {};
  const enabled = Boolean(cfg.enabled);
  const timeoutSec = Math.max(15, Number(cfg.timeoutSec) || 300);
  const configuredTarget = cfg.adbTarget || '';

  let idleSec = 0;
  try {
    idleSec = await getSystemIdleSec();
  } catch (err) {
    console.warn('[idle] Failed to read system idle time:', err.message);
    idleSec = 0;
  }

  const shouldSleep = enabled && idleSec >= timeoutSec;
  const mouseJustMovedAfterPause = prevIdleSec >= 10 && idleSec < 2;
  prevIdleSec = idleSec;

  if (!enabled) {
    setStatus('disabled', '自动息屏/亮屏已关闭', 'none', configuredTarget);
  } else if (!adbBusy) {
    adbBusy = true;
    resolveConnection(cfg)
      .then(async (conn) => {
        if (!conn) return;
        await ensureTransportAndUrl(conn, runtimeCtx);
        ensureHardwareKeyListener(conn);

        const now = Date.now();
        if (shouldSleep && lastScreenState !== 'asleep') {
          await sendPowerAction(conn, 'sleep');
          console.log(`[idle] Host idle ${idleSec}s >= ${timeoutSec}s -> LX04 screen SLEEP (${conn.mode})`);
        } else if (!shouldSleep && lastScreenState !== 'awake') {
          if (now - lastAdbActionAt > 2500) {
            await sendPowerAction(conn, 'wake');
            console.log(`[idle] Host active (${idleSec}s) -> LX04 screen WAKE + WallPanel (${conn.mode})`);
          }
        } else if (!shouldSleep && lastScreenState === 'awake' && now - lastWatchdogAt > 20000) {
          lastWatchdogAt = now;
          await bringWallpanelForeground(conn, false);
        }
      })
      .catch((err) => {
        // Avoid spamming logs; handled by backoff
        failStreak += 1;
        nextRetryAt = Date.now() + Math.min(60000, 10000 * failStreak);
        setStatus('disconnected', err.message, transportMode, activeTarget);
      })
      .finally(() => {
        adbBusy = false;
      });
  }

  return {
    enabled,
    idleSec,
    timeoutSec,
    asleep: shouldSleep,
    adbTarget: activeTarget || configuredTarget,
    transportMode,
    adbStatus,
    adbMessage
  };
}

module.exports = {
  syncIdleScreen,
  setScreenPower,
  setHardwareKeyHandler
};
