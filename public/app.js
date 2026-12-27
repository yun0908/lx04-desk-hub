/* Strictly ES5-safe for Xiaomi LX04 Android 8.1 WebView */
(function () {
  var currentPage = 'codex';
  var latestData = null;
  var localSwitchUntil = 0;
  var nightWakeUntil = 0;
  var carouselTimer = null;
  var lastTrackKey = '';
  var spotifyPosBase = 0;
  var spotifyPosAt = 0;
  var spotifyPlaying = false;

  // Pomodoro state
  var pomoTotalSec = 25 * 60;
  var pomoRemainSec = 25 * 60;
  var pomoRunning = false;

  function $(id) {
    return document.getElementById(id);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function formatTimerMMSS(sec) {
    if (!sec || sec < 0) return '00:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return pad2(m) + ':' + pad2(s);
  }

  function formatDuration(sec) {
    if (!sec || sec < 0) return '0:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + pad2(s);
  }

  function formatCompactCountdown(targetMs) {
    if (!targetMs) return '--';
    var diff = Math.floor((targetMs - Date.now()) / 1000);
    if (diff <= 0) return '已重置';
    var days = Math.floor(diff / 86400);
    var hours = Math.floor((diff % 86400) / 3600);
    var mins = Math.floor((diff % 3600) / 60);
    if (days > 0) return days + 'd ' + hours + 'h';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    return mins + 'm';
  }

  function statusLabel(st) {
    if (st === 'working') return '运行中';
    if (st === 'your_turn') return '待确认';
    return '空闲';
  }

  function setActivePage(page) {
    if (currentPage === page) return;
    currentPage = page;
    var pages = ['codex', 'antigravity', 'spotify', 'clock', 'pomo'];
    for (var i = 0; i < pages.length; i++) {
      var p = pages[i];
      var el = $('page-' + p);
      if (el) el.className = p === page ? 'page active' : 'page';
    }
    var btns = document.querySelectorAll('.tab-btn');
    for (var j = 0; j < btns.length; j++) {
      var bp = btns[j].getAttribute('data-page');
      btns[j].className = bp === page ? 'tab-btn active' : 'tab-btn';
    }
    syncSharedPetPage();
  }

  function postJson(url, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4 && cb) cb(xhr.status);
    };
    xhr.send(JSON.stringify(body || {}));
  }

  function renderClock() {
    var now = new Date();
    var hh = pad2(now.getHours());
    var mm = pad2(now.getMinutes());
    var ss = pad2(now.getSeconds());
    var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    $('miniClock').textContent = hh + ':' + mm;
    $('nightClock').textContent = hh + ':' + mm;
    $('flipH').textContent = hh;
    $('flipM').textContent = mm;
    $('flipS').textContent = ss;
    $('dateLine').textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekdays[now.getDay()];
  }

  function formatRefreshTime(targetMs) {
    if (!targetMs) return '--';
    var diff = Math.floor((targetMs - Date.now()) / 1000);
    if (diff <= 0) return '已刷新';
    var d = new Date(targetMs);
    var hhmm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    var days = Math.floor(diff / 86400);
    var hours = Math.floor((diff % 86400) / 3600);
    var mins = Math.floor((diff % 3600) / 60);
    if (days > 0) return days + 'd ' + hours + 'h · ' + (d.getMonth() + 1) + '/' + d.getDate();
    if (hours > 0) return hours + 'h ' + mins + 'm · ' + hhmm;
    return mins + 'm · ' + hhmm;
  }

  function renderRemainingBar(labelEl, valEl, barEl, resetEl, bucket, shortTag, colorClass) {
    labelEl.textContent = shortTag;
    if (!bucket || typeof bucket.remainingPercent !== 'number') {
      valEl.textContent = '--';
      barEl.style.width = '0%';
      resetEl.textContent = bucket && bucket.resetsAtMs ? formatRefreshTime(bucket.resetsAtMs) : '待校准';
      return;
    }
    var pct = Math.round(bucket.remainingPercent);
    valEl.textContent = pct + '%';
    barEl.style.width = Math.max(0, Math.min(100, pct)) + '%';
    barEl.className = pct <= 15 ? 'bar-fill warn' : 'bar-fill ' + (colorClass || '');
    resetEl.textContent = bucket.expired ? '满额' : formatRefreshTime(bucket.resetsAtMs);
  }

  function renderQuotaBar(labelEl, valEl, barEl, resetEl, bucket, shortTag, colorClass) {
    labelEl.textContent = shortTag;
    if (!bucket) {
      valEl.textContent = '--';
      barEl.style.width = '0%';
      resetEl.textContent = '--';
      return;
    }
    var pct = typeof bucket.usedPercent === 'number' ? Math.round(bucket.usedPercent) : 0;
    valEl.textContent = pct + '%';
    barEl.style.width = Math.max(0, Math.min(100, pct)) + '%';
    barEl.className = pct >= 85 ? 'bar-fill warn' : 'bar-fill ' + (colorClass || '');
    resetEl.textContent = formatRefreshTime(bucket.resetsAtMs);
  }

  var sharedPet = {
    ready: false,
    pet: null,
    targetPet: 'gpt',
    acts: [],
    lastStatus: null,
    lastWaveAt: 0,
    preloadedOther: false
  };

  function postPetCmd(method, args) {
    var frameEl = $('sharedPetFrame');
    if (!frameEl || !frameEl.contentWindow) return;
    try {
      frameEl.contentWindow.postMessage({ aiPet: method, args: args || [] }, window.location.origin);
    } catch (e) {}
  }

  function pickAct(acts, preferred) {
    for (var i = 0; i < preferred.length; i++) {
      if (acts.indexOf(preferred[i]) !== -1) return preferred[i];
    }
    return null;
  }

  function syncSharedPetPage() {
    var stageEl = $('sharedPetStage');
    if (!stageEl) return;
    var isAiPage = currentPage === 'codex' || currentPage === 'antigravity';
    stageEl.className = isAiPage ? 'pet-stage' : 'pet-stage pet-hidden';
    if (sharedPet.ready) {
      postPetCmd('setPaused', [!isAiPage]);
    }
    if (!isAiPage) return;

    var wantPet = currentPage === 'antigravity' ? 'gemini' : 'gpt';
    sharedPet.targetPet = wantPet;
    if (sharedPet.ready && sharedPet.pet !== wantPet) {
      sharedPet.lastStatus = null;
      postPetCmd('switchTo', [wantPet]);
    } else if (sharedPet.ready && latestData) {
      syncSharedPetStatus(latestData);
    }
  }

  function syncSharedPetStatus(data) {
    if (!sharedPet.ready) return;
    var isAiPage = currentPage === 'codex' || currentPage === 'antigravity';
    if (!isAiPage) return;
    var wantPet = currentPage === 'antigravity' ? 'gemini' : 'gpt';
    if (sharedPet.pet !== wantPet) return;

    var aiStatus = currentPage === 'antigravity'
      ? ((data.antigravity && data.antigravity.status) || 'idle')
      : ((data.codex && data.codex.status) || 'idle');

    var now = Date.now();
    if (aiStatus === 'working') {
      if (sharedPet.lastStatus !== 'working') {
        var workAct = pickAct(sharedPet.acts, ['laptop', 'screen', 'notes', 'think']);
        if (workAct) postPetCmd('hold', [workAct]);
        sharedPet.lastStatus = 'working';
      }
      return;
    }

    if (aiStatus === 'your_turn') {
      if (sharedPet.lastStatus !== 'your_turn' || now - sharedPet.lastWaveAt > 18000) {
        var waitAct = pickAct(sharedPet.acts, ['wave', 'happy', 'jump']);
        if (waitAct) postPetCmd('play', [waitAct]);
        sharedPet.lastStatus = 'your_turn';
        sharedPet.lastWaveAt = now;
      }
      return;
    }

    if (sharedPet.lastStatus !== 'idle') {
      postPetCmd('rest', []);
      sharedPet.lastStatus = 'idle';
    }
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== window.location.origin) return;
    var msg = e.data;
    if (!msg || typeof msg !== 'object' || !msg.aiPet) return;
    var frameEl = $('sharedPetFrame');
    if (!frameEl || e.source !== frameEl.contentWindow) return;

    if (msg.aiPet === 'ready') {
      sharedPet.ready = true;
      sharedPet.pet = msg.pet || sharedPet.targetPet;
      sharedPet.acts = Array.isArray(msg.acts) ? msg.acts : [];
      sharedPet.lastStatus = null;
      var isAiPage = currentPage === 'codex' || currentPage === 'antigravity';
      postPetCmd('setPaused', [!isAiPage]);
      if (sharedPet.pet !== sharedPet.targetPet) {
        postPetCmd('switchTo', [sharedPet.targetPet]);
      } else if (latestData) {
        syncSharedPetStatus(latestData);
      }
      if (!sharedPet.preloadedOther) {
        sharedPet.preloadedOther = true;
        var other = sharedPet.pet === 'gpt' ? 'gemini' : 'gpt';
        setTimeout(function () {
          postPetCmd('preload', [other]);
        }, 2200);
      }
    } else if (msg.aiPet === 'tap') {
      var acts = sharedPet.acts || [];
      if (acts.length > 0) {
        var act = acts[Math.floor(Math.random() * acts.length)];
        postPetCmd('play', [act]);
      }
    }
  });

  function renderAI(data) {
    var codex = data.codex || {};
    var ag = data.antigravity || {};
    var cSt = codex.status || 'idle';
    var aSt = ag.status || 'idle';

    var dotCodex = $('dotCodex');
    if (dotCodex) dotCodex.className = cSt === 'idle' ? 'dot' : 'dot ' + cSt;
    var dotAg = $('dotAg');
    if (dotAg) dotAg.className = aSt === 'idle' ? 'dot' : 'dot ' + aSt;

    var now = new Date();
    var nowTimeStr = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var nowDateStr = (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekdays[now.getDay()];

    // Codex
    $('cardCodex').className = 'split-left lg-surface state-' + cSt;
    $('codexPill').className = 'status-pill ' + cSt;
    $('codexPill').textContent = statusLabel(cSt);
    if (cSt === 'working') {
      $('codexTimerLabel').textContent = 'ELAPSED';
      $('codexTimerLabel').className = 'hero-label active-run';
      $('codexElapsed').textContent = formatTimerMMSS(codex.elapsedSec || 0);
    } else {
      $('codexTimerLabel').textContent = nowDateStr;
      $('codexTimerLabel').className = 'hero-label';
      $('codexElapsed').textContent = nowTimeStr;
    }

    var cQuota = codex.quota || {};
    renderRemainingBar($('codexP1Label'), $('codexP1Val'), $('codexP1Bar'), $('codexP1Reset'), cQuota.primary, '5H 剩余', 'codex-bar');
    renderRemainingBar($('codexP2Label'), $('codexP2Val'), $('codexP2Bar'), $('codexP2Reset'), cQuota.secondary, '7D 剩余', 'codex-bar-soft');

    // Antigravity
    $('cardAg').className = 'split-left lg-surface state-' + aSt;
    $('agPill').className = 'status-pill ' + aSt;
    $('agPill').textContent = statusLabel(aSt);
    if (aSt === 'working') {
      $('agTimerLabel').textContent = 'ELAPSED';
      $('agTimerLabel').className = 'hero-label active-run';
      $('agElapsed').textContent = formatTimerMMSS(ag.elapsedSec || 0);
    } else {
      $('agTimerLabel').textContent = nowDateStr;
      $('agTimerLabel').className = 'hero-label';
      $('agElapsed').textContent = nowTimeStr;
    }
    var aQuota = ag.quota || {};
    renderRemainingBar($('agP1Label'), $('agP1Val'), $('agP1Bar'), $('agP1Reset'), aQuota.primary, '5H 剩余', 'ag-bar');
    renderRemainingBar($('agP2Label'), $('agP2Val'), $('agP2Bar'), $('agP2Reset'), aQuota.secondary, '7D 剩余', 'ag-bar');
    syncSharedPetStatus(data);
  }

  function renderSpotify(data) {
    var sp = data.spotify || {};
    spotifyPlaying = Boolean(sp.playing);
    spotifyPosBase = Number(sp.positionSec) || 0;
    spotifyPosAt = Date.now();

    $('dotSpotify').className = spotifyPlaying ? 'dot playing' : 'dot';
    $('vinylDisc').className = spotifyPlaying ? 'vinyl-disc playing' : 'vinyl-disc';
    $('tonearm').className = spotifyPlaying ? 'tonearm playing' : 'tonearm';
    $('btnPlayPause').innerHTML = spotifyPlaying ? '&#10074;&#10074;' : '&#9654;';

    var title = sp.title || '未播放';
    var artist = sp.artist || 'Spotify';
    $('trackTitle').textContent = title;
    $('trackArtist').textContent = artist;

    var key = title + '|' + artist;
    if (key !== lastTrackKey) {
      lastTrackKey = key;
      var img = $('albumArt');
      var fb = $('vinylFallback');
      if (sp.artworkUrl) {
        img.onload = function () {
          img.className = 'album-art loaded';
          fb.style.display = 'none';
        };
        img.onerror = function () {
          img.className = 'album-art';
          fb.style.display = 'block';
        };
        img.src = sp.artworkUrl;
      } else {
        img.className = 'album-art';
        fb.style.display = 'block';
      }
    }

    renderSpotifyTimeline();
  }

  function renderSpotifyTimeline() {
    if (!latestData || !latestData.spotify) return;
    var sp = latestData.spotify;
    var dur = Number(sp.durationSec) || 0;
    var pos = spotifyPosBase;
    if (spotifyPlaying) {
      pos = spotifyPosBase + (Date.now() - spotifyPosAt) / 1000;
      if (dur > 0 && pos > dur) pos = dur;
    }

    $('spCurTime').textContent = formatDuration(pos);
    $('spDurTime').textContent = formatDuration(dur);
    $('spBarFill').style.width = dur > 0 ? Math.min(100, (pos / dur) * 100) + '%' : '0%';

    var box = $('lyricsBox');
    var lyrics = sp.lyrics || {};
    var synced = lyrics.synced || [];
    var plain = lyrics.plain || [];

    if (!sp.title) {
      box.innerHTML = '<div class="lyric-line near">等待播放</div>';
      return;
    }
    if (lyrics.loading) {
      box.innerHTML = '<div class="lyric-line near">匹配歌词...</div>';
      return;
    }
    // Only 3 large lines for crisp readability on 4-inch screen
    if (synced.length > 0) {
      var idx = 0;
      for (var i = 0; i < synced.length; i++) {
        if (synced[i].time <= pos + 0.35) idx = i;
        else break;
      }
      var start = Math.max(0, idx - 1);
      var end = Math.min(synced.length, start + 3);
      var html = '';
      for (var j = start; j < end; j++) {
        var cls = j === idx ? 'lyric-line active' : 'lyric-line near';
        html += '<div class="' + cls + '">' + escapeHtml(synced[j].text) + '</div>';
      }
      box.innerHTML = html;
      return;
    }
    if (plain.length > 0) {
      var pHtml = '';
      for (var k = 0; k < Math.min(3, plain.length); k++) {
        pHtml += '<div class="lyric-line ' + (k === 1 ? 'active' : 'near') + '">' + escapeHtml(plain[k]) + '</div>';
      }
      box.innerHTML = pHtml;
      return;
    }
    box.innerHTML = '<div class="lyric-line near">暂无同步歌词</div>';
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderNightMode(data) {
    var nm = data.nightMode || {};
    var ov = $('nightOverlay');
    if (nm.active && Date.now() > nightWakeUntil) {
      ov.className = nm.mode === 'blackout' ? 'night-overlay blackout' : 'night-overlay dim';
    } else {
      ov.className = 'night-overlay';
    }
  }

  function renderState(data) {
    latestData = data;
    renderAI(data);
    renderSpotify(data);
    renderNightMode(data);

    $('routePill').textContent = data.pageReason === 'manual_lock' ? '锁定' : '自动';

    var carouselOn = data.config && data.config.carousel && data.config.carousel.enabled;
    if (Date.now() > localSwitchUntil) {
      if (data.pageReason === 'manual_lock' || data.pageReason === 'your_turn' || data.pageReason === 'ai_working' || !carouselOn) {
        setActivePage(data.activePage || 'clock');
      }
    }
    syncCarouselTimer(data.config);
  }

  function syncCarouselTimer(cfg) {
    if (carouselTimer) {
      clearInterval(carouselTimer);
      carouselTimer = null;
    }
    if (!cfg || !cfg.carousel || !cfg.carousel.enabled) return;
    var sec = Math.max(5, Number(cfg.carousel.intervalSec) || 20);
    var list = cfg.carousel.pages && cfg.carousel.pages.length ? cfg.carousel.pages : ['codex', 'antigravity', 'spotify', 'clock'];
    carouselTimer = setInterval(function () {
      if (!latestData) return;
      if (latestData.pageReason === 'your_turn' || latestData.pageReason === 'ai_working' || latestData.pageReason === 'manual_lock') {
        return;
      }
      var idx = list.indexOf(currentPage);
      setActivePage(list[(idx + 1) % list.length]);
    }, sec * 1000);
  }

  function renderPomodoro() {
    $('pomoTimer').textContent = formatDuration(pomoRemainSec);
    var pct = pomoTotalSec > 0 ? (pomoRemainSec / pomoTotalSec) * 100 : 0;
    $('pomoBarFill').style.width = pct + '%';
    var btn = $('pomoToggle');
    btn.textContent = pomoRunning ? '暂停' : '开始专注';
    btn.className = pomoRunning ? 'pomo-btn start running' : 'pomo-btn start';
  }

  function onFastTap(el, fn) {
    if (!el) return;
    var touched = false;
    el.addEventListener('touchstart', function (e) {
      touched = true;
      e.preventDefault();
      fn.call(el, e);
    });
    el.addEventListener('click', function (e) {
      if (touched) {
        touched = false;
        return;
      }
      fn.call(el, e);
    });
  }

  function bindEvents() {
    var tabs = document.querySelectorAll('.tab-btn');
    for (var i = 0; i < tabs.length; i++) {
      onFastTap(tabs[i], function () {
        var page = this.getAttribute('data-page');
        localSwitchUntil = Date.now() + 1800;
        setActivePage(page);
        $('routePill').textContent = '锁定';
        postJson('/api/page', { page: page, lockSec: 180 });
      });
    }

    onFastTap($('routePill'), function () {
      localSwitchUntil = 0;
      $('routePill').textContent = '自动';
      postJson('/api/page', { page: 'auto' });
    });

    onFastTap($('btnPrev'), function () {
      postJson('/api/spotify/control', { action: 'prev' });
    });
    onFastTap($('btnPlayPause'), function () {
      spotifyPlaying = !spotifyPlaying;
      $('btnPlayPause').innerHTML = spotifyPlaying ? '&#10074;&#10074;' : '&#9654;';
      postJson('/api/spotify/control', { action: 'playpause' });
    });
    onFastTap($('btnNext'), function () {
      postJson('/api/spotify/control', { action: 'next' });
    });

    var presets = document.querySelectorAll('.preset-btn');
    for (var j = 0; j < presets.length; j++) {
      onFastTap(presets[j], function () {
        var mins = parseInt(this.getAttribute('data-min'), 10) || 25;
        pomoRunning = false;
        pomoTotalSec = mins * 60;
        pomoRemainSec = pomoTotalSec;
        for (var k = 0; k < presets.length; k++) presets[k].className = 'preset-btn';
        this.className = 'preset-btn active';
        renderPomodoro();
      });
    }
    onFastTap($('pomoToggle'), function () {
      pomoRunning = !pomoRunning;
      renderPomodoro();
    });
    onFastTap($('pomoReset'), function () {
      pomoRunning = false;
      pomoRemainSec = pomoTotalSec;
      renderPomodoro();
    });

    onFastTap($('nightOverlay'), function () {
      nightWakeUntil = Date.now() + 20000;
      $('nightOverlay').className = 'night-overlay';
    });

    var touchStartX = 0;
    $('pages').addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length) touchStartX = e.touches[0].clientX;
    });
    $('pages').addEventListener('touchend', function (e) {
      if (!e.changedTouches || !e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) < 60) return;
      var order = ['codex', 'antigravity', 'spotify', 'clock', 'pomo'];
      var idx = order.indexOf(currentPage);
      var nextIdx = dx < 0 ? (idx + 1) % order.length : (idx + order.length - 1) % order.length;
      setActivePage(order[nextIdx]);
      postJson('/api/page', { page: order[nextIdx], lockSec: 180 });
    });
  }

  function connectSSE() {
    if (window.EventSource) {
      var es = new EventSource('/api/events');
      es.onmessage = function (ev) {
        try {
          renderState(JSON.parse(ev.data));
        } catch (e) {}
      };
      es.onerror = function () {
        es.close();
        setTimeout(connectSSE, 3000);
      };
    } else {
      setInterval(function () {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/api/state', true);
        xhr.onreadystatechange = function () {
          if (xhr.readyState === 4 && xhr.status === 200) {
            try {
              renderState(JSON.parse(xhr.responseText));
            } catch (e) {}
          }
        };
        xhr.send();
      }, 2000);
    }
  }

  /* Generate true SDF Rounded-Rect Bevel Lens Displacement Map (Kyant0/AndroidLiquidGlass algorithm) */
  function initLiquidLensFilter() {
    var imgEl = document.getElementById('lensMapImg');
    if (!imgEl || !document.createElement) return;
    try {
      var size = 256;
      var canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext('2d');
      var imgData = ctx.createImageData(size, size);
      var data = imgData.data;

      var radius = 0.24;     // normalized rounded corner radius
      var bevel = 0.22;      // outer refractive lens bevel width

      for (var y = 0; y < size; y++) {
        var ny = (y / (size - 1)) * 2 - 1;
        for (var x = 0; x < size; x++) {
          var nx = (x / (size - 1)) * 2 - 1;
          var ax = Math.abs(nx);
          var ay = Math.abs(ny);
          var bx = 1 - radius;
          var by = 1 - radius;
          var qx = ax - bx;
          var qy = ay - by;
          var ox = qx > 0 ? qx : 0;
          var oy = qy > 0 ? qy : 0;
          var outLen = Math.sqrt(ox * ox + oy * oy);
          var inDist = Math.min(Math.max(qx, qy), 0);
          var sdf = outLen + inDist - radius;

          var r = 128;
          var g = 128;

          if (sdf < 0 && -sdf < bevel) {
            // Smooth convex lens edge slope: 0 at inner bevel boundary -> 1 at glass rim
            var t = 1 - (-sdf / bevel);
            var slope = t * t * (3 - 2 * t); // smoothstep

            // Outward SDF normal
            var gx = 0;
            var gy = 0;
            if (outLen > 0.0001) {
              gx = (ox / outLen) * (nx >= 0 ? 1 : -1);
              gy = (oy / outLen) * (ny >= 0 ? 1 : -1);
            } else if (qx > qy) {
              gx = nx >= 0 ? 1 : -1;
            } else {
              gy = ny >= 0 ? 1 : -1;
            }

            // Bend light inward like a real convex liquid glass edge
            r = Math.max(0, Math.min(255, Math.round(128 - gx * slope * 124)));
            g = Math.max(0, Math.min(255, Math.round(128 - gy * slope * 124)));
          }

          var idx = (y * size + x) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = 128;
          data[idx + 3] = 255;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      var dataUrl = canvas.toDataURL('image/png');
      imgEl.setAttribute('href', dataUrl);
      imgEl.setAttributeNS('http://www.w3.org/1999/xlink', 'href', dataUrl);
    } catch (e) {
      // Graceful fallback if canvas unavailable
    }
  }

  initLiquidLensFilter();
  bindEvents();
  renderClock();
  renderPomodoro();
  connectSSE();

  setInterval(function () {
    renderClock();
    renderSpotifyTimeline();
    if (pomoRunning) {
      pomoRemainSec -= 1;
      if (pomoRemainSec <= 0) {
        pomoRunning = false;
        pomoRemainSec = pomoTotalSec;
      }
      renderPomodoro();
    }
    if (latestData) {
      renderAI(latestData);
    }
  }, 1000);
})();
