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

    if (cfg.antigravity && typeof cfg.antigravity.quotaUsedPercent === 'number') {
      $('agQuotaPct').value = cfg.antigravity.quotaUsedPercent;
    }
    if (cfg.antigravity && cfg.antigravity.quotaResetAt) {
      $('agQuotaReset').value = cfg.antigravity.quotaResetAt.slice(0, 16);
    }
  }

  async function saveSettings() {
    const pctRaw = $('agQuotaPct').value.trim();
    const resetRaw = $('agQuotaReset').value.trim();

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
        quotaUsedPercent: pctRaw === '' ? null : Number(pctRaw),
        quotaResetAt: resetRaw ? new Date(resetRaw).toISOString() : null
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
