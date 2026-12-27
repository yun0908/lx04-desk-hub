const { execFile } = require('child_process');

let lastScreenState = null; // 'awake' | 'asleep' | null
let lastAdbActionAt = 0;
let adbBusy = false;

function execAsync(cmd, args, timeout = 3000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 512 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve((stdout || '').trim());
    });
  });
}

async function getSystemIdleSec() {
  if (process.platform === 'darwin') {
    const out = await execAsync('ioreg', ['-c', 'IOHIDSystem'], 1500);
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

async function sendAdbKeyevent(target, keycode) {
  if (!target || adbBusy) return false;
  adbBusy = true;
  try {
    try {
      await execAsync('adb', ['-s', target, 'shell', 'input', 'keyevent', String(keycode)], 3000);
      return true;
    } catch {
      // Reconnect wireless ADB and retry once
      await execAsync('adb', ['connect', target], 4000);
      await execAsync('adb', ['-s', target, 'shell', 'input', 'keyevent', String(keycode)], 3000);
      return true;
    }
  } catch (err) {
    console.warn(`[idle] ADB keyevent ${keycode} failed (${target}):`, err.message);
    return false;
  } finally {
    adbBusy = false;
  }
}

async function setScreenPower(target, action) {
  const keycode = action === 'sleep' ? 223 : 224;
  const ok = await sendAdbKeyevent(target, keycode);
  if (ok) {
    lastScreenState = action === 'sleep' ? 'asleep' : 'awake';
    lastAdbActionAt = Date.now();
  }
  return ok;
}

async function syncIdleScreen(config) {
  const cfg = (config && config.idleSleep) || {};
  const enabled = Boolean(cfg.enabled);
  const timeoutSec = Math.max(15, Number(cfg.timeoutSec) || 300);
  const adbTarget = cfg.adbTarget || '';

  let idleSec = 0;
  try {
    idleSec = await getSystemIdleSec();
  } catch {
    idleSec = 0;
  }

  const shouldSleep = enabled && idleSec >= timeoutSec;
  const now = Date.now();

  if (enabled && adbTarget) {
    if (shouldSleep && lastScreenState !== 'asleep') {
      // Turn off LX04 screen via hardware KEYCODE_SLEEP (223)
      sendAdbKeyevent(adbTarget, 223).then((ok) => {
        if (ok) {
          lastScreenState = 'asleep';
          lastAdbActionAt = Date.now();
          console.log(`[idle] Mac idle ${idleSec}s >= ${timeoutSec}s -> LX04 screen SLEEP`);
        }
      });
    } else if (!shouldSleep && lastScreenState !== 'awake') {
      // Wake LX04 screen immediately via hardware KEYCODE_WAKEUP (224)
      if (now - lastAdbActionAt > 1500) {
        sendAdbKeyevent(adbTarget, 224).then((ok) => {
          if (ok) {
            lastScreenState = 'awake';
            lastAdbActionAt = Date.now();
            console.log(`[idle] Mac active (${idleSec}s) -> LX04 screen WAKE`);
          }
        });
      }
    }
  }

  return {
    enabled,
    idleSec,
    timeoutSec,
    asleep: shouldSleep,
    adbTarget
  };
}

module.exports = {
  syncIdleScreen,
  setScreenPower
};
