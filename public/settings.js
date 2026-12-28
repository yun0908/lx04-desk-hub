(async function () {
  const $ = (id) => document.getElementById(id);

  async function loadInitial() {
    const res = await fetch('/api/state');
    const state = await res.json();
    const cfg = state.config || {};

    $('liveBadge').textContent = `在线 · ${state.platform} · 当前页: ${state.activePage}`;
    $('lanUrl').textContent = `http://${state.localIp}:${state.port}/`;

    $('demoEnabled').checked = Boolean(cfg.demoMode && cfg.demoMode.enabled);
    $('demoScenario').value = (cfg.demoMode && cfg.demoMode.scenario) || 'working';

    $('swEnabled').checked = Boolean(cfg.autoSwitch && cfg.autoSwitch.enabled);
    $('swYourTurn').checked = Boolean(cfg.autoSwitch && cfg.autoSwitch.onYourTurn);
    $('swRunning').checked = Boolean(cfg.autoSwitch && cfg.autoSwitch.onRunning);
    $('swSpotify').checked = Boolean(cfg.autoSwitch && cfg.autoSwitch.onSpotifyPlaying);

    $('carouselEnabled').checked = Boolean(cfg.carousel && cfg.carousel.enabled);
    $('carouselSec').value = (cfg.carousel && cfg.carousel.intervalSec) || 20;

    $('nightEnabled').checked = Boolean(cfg.nightMode && cfg.nightMode.enabled);
    $('nightStart').value = (cfg.nightMode && cfg.nightMode.startHour) ?? 23;
    $('nightEnd').value = (cfg.nightMode && cfg.nightMode.endHour) ?? 7;
    $('nightMode').value = (cfg.nightMode && cfg.nightMode.mode) || 'dim';

    $('idleEnabled').checked = cfg.idleSleep ? Boolean(cfg.idleSleep.enabled) : true;
    $('idleMin').value = cfg.idleSleep && cfg.idleSleep.timeoutSec ? Math.round(cfg.idleSleep.timeoutSec / 60) : 5;
    $('idleAdbTarget').value = (cfg.idleSleep && cfg.idleSleep.adbTarget) || '192.168.1.90:5555';
    if (state.idleSleep && $('adbStatusText')) {
      $('adbStatusText').textContent = `连接状态：${state.idleSleep.adbMessage || state.idleSleep.adbStatus || '未知'}`;
    }

    const toLocalInput = (iso) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    if (cfg.antigravity) {
      if (typeof cfg.antigravity.primaryRemainingPercent === 'number') $('agP1Pct').value = cfg.antigravity.primaryRemainingPercent;
      if (cfg.antigravity.primaryResetAt) $('agP1Reset').value = toLocalInput(cfg.antigravity.primaryResetAt);
      if (typeof cfg.antigravity.secondaryRemainingPercent === 'number') $('agP2Pct').value = cfg.antigravity.secondaryRemainingPercent;
      if (cfg.antigravity.secondaryResetAt) $('agP2Reset').value = toLocalInput(cfg.antigravity.secondaryResetAt);
    }
  }

  async function saveSettings() {
    const p1PctRaw = $('agP1Pct').value.trim();
    const p1ResetRaw = $('agP1Reset').value.trim();
    const p2PctRaw = $('agP2Pct').value.trim();
    const p2ResetRaw = $('agP2Reset').value.trim();

    const payload = {
      demoMode: {
        enabled: $('demoEnabled').checked,
        scenario: $('demoScenario').value
      },
      autoSwitch: {
        enabled: $('swEnabled').checked,
        onYourTurn: $('swYourTurn').checked,
        onRunning: $('swRunning').checked,
        onSpotifyPlaying: $('swSpotify').checked
      },
      carousel: {
        enabled: $('carouselEnabled').checked,
        intervalSec: Number($('carouselSec').value) || 20
      },
      nightMode: {
        enabled: $('nightEnabled').checked,
        startHour: Number($('nightStart').value),
        endHour: Number($('nightEnd').value),
        mode: $('nightMode').value
      },
      idleSleep: {
        enabled: $('idleEnabled').checked,
        timeoutSec: Math.max(1, Number($('idleMin').value) || 5) * 60,
        adbTarget: $('idleAdbTarget').value.trim() || '192.168.1.90:5555'
      },
      antigravity: {
        primaryRemainingPercent: p1PctRaw === '' ? null : Number(p1PctRaw),
        primaryResetAt: p1ResetRaw ? new Date(p1ResetRaw).toISOString() : null,
        secondaryRemainingPercent: p2PctRaw === '' ? null : Number(p2PctRaw),
        secondaryResetAt: p2ResetRaw ? new Date(p2ResetRaw).toISOString() : null
      }
    };

    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      $('saveMsg').textContent = '已保存并实时同步！';
      setTimeout(() => ($('saveMsg').textContent = ''), 2500);
    }
  }

  $('btnSave').addEventListener('click', saveSettings);

  $('btnScreenWake').addEventListener('click', async () => {
    await fetch('/api/screen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'wake' })
    });
  });
  $('btnScreenSleep').addEventListener('click', async () => {
    await fetch('/api/screen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sleep' })
    });
  });
  if ($('btnBringFront')) {
    $('btnBringFront').addEventListener('click', async () => {
      await fetch('/api/screen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'foreground' })
      });
    });
  }

  // Instant toggle for demo mode & scenario
  $('demoEnabled').addEventListener('change', saveSettings);
  $('demoScenario').addEventListener('change', saveSettings);

  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const page = btn.getAttribute('data-jump');
      await fetch('/api/page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page, lockSec: 600 })
      });
    });
  });

  await loadInitial();
})();
