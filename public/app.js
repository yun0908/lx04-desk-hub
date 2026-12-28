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

  // Kawarp + Xiaomi YU7 Skyline Lyrics state
  var kawarp = null;
  var lastKawarpArtUrl = '';
  var lastLyricIdx = -999;
  var lastReelSig = '';
  var reelItems = [];
  var reelCenters = [];
  var skyControlsTimer = null;
  var skyRafId = null;
  var lastSkyRafTick = 0;

  // Pomodoro state
  var pomoTotalSec = 25 * 60;
  var pomoRemainSec = 25 * 60;
  var pomoRunning = false;
  var POMO_CIRCUMFERENCE = 2 * Math.PI * 112;

  // 3D Mechanical Flip Clock & Page Navigation state
  var PAGE_ORDER = ['codex', 'antigravity', 'spotify', 'clock', 'pomo'];
  var lastFlipH = '';
  var lastFlipM = '';
  var pageDotsTimer = null;
  var lastSwipeAt = 0;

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

  function flashPageDots() {
    var dots = $('pageDots');
    if (!dots) return;
    var spans = dots.getElementsByTagName('span');
    var idx = PAGE_ORDER.indexOf(currentPage);
    for (var i = 0; i < spans.length; i++) {
      spans[i].className = i === idx ? 'active' : '';
    }
    dots.className = 'page-dots visible';
    if (pageDotsTimer) clearTimeout(pageDotsTimer);
    pageDotsTimer = setTimeout(function () {
      dots.className = 'page-dots';
    }, 1450);
  }

  function stepPage(dir) {
    var idx = PAGE_ORDER.indexOf(currentPage);
    if (idx < 0) idx = 0;
    var nextIdx = (idx + (dir > 0 ? 1 : -1) + PAGE_ORDER.length) % PAGE_ORDER.length;
    var target = PAGE_ORDER[nextIdx];
    localSwitchUntil = Date.now() + 1800;
    setActivePage(target, true);
    postJson('/api/page', { page: target, lockSec: 600 });
  }

  function setActivePage(page, showIndicator) {
    if (currentPage === page) return;
    currentPage = page;
    for (var i = 0; i < PAGE_ORDER.length; i++) {
      var p = PAGE_ORDER[i];
      var el = $('page-' + p);
      if (el) {
        var baseCls = p === 'spotify' ? 'page page-skyline' : 'page';
        el.className = p === page ? baseCls + ' active' : baseCls;
      }
    }
    syncSharedPetPage();
    syncKawarpPage();
    if (showIndicator) flashPageDots();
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

  function updateFlipDigit(prefix, oldVal, newVal) {
    var topEl = $(prefix + 'Top');
    var botEl = $(prefix + 'Bot');
    var leafTop = $(prefix + 'LeafTop');
    var leafBot = $(prefix + 'LeafBot');
    var card = $(prefix === 'flipH' ? 'flipCardH' : 'flipCardM');
    if (!topEl || !botEl) return;

    if (!oldVal || oldVal === newVal || !card || !leafTop || !leafBot) {
      topEl.textContent = newVal;
      botEl.textContent = newVal;
      if (leafTop) leafTop.textContent = newVal;
      if (leafBot) leafBot.textContent = newVal;
      return;
    }

    // True 3D split-flap sequence: top static shows newVal, leafTop folds oldVal down, leafBot unfolds newVal
    topEl.textContent = newVal;
    botEl.textContent = oldVal;
    leafTop.textContent = oldVal;
    leafBot.textContent = newVal;

    card.className = 'flip-card lg-surface';
    void card.offsetWidth;
    card.className = 'flip-card lg-surface flipping';

    setTimeout(function () {
      botEl.textContent = newVal;
      card.className = 'flip-card lg-surface';
    }, 540);
  }

  function renderClock() {
    var now = new Date();
    var hh = pad2(now.getHours());
    var mm = pad2(now.getMinutes());
    var ss = pad2(now.getSeconds());
    var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var dateStr = (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekdays[now.getDay()];

    var miniClock = $('miniClock');
    if (miniClock) miniClock.textContent = hh + ':' + mm;
    $('nightClock').textContent = hh + ':' + mm;
    if ($('nightDate')) $('nightDate').textContent = dateStr;
    $('dateLine').textContent = dateStr;
    $('flipS').textContent = ss;

    if (hh !== lastFlipH) {
      updateFlipDigit('flipH', lastFlipH, hh);
      lastFlipH = hh;
    }
    if (mm !== lastFlipM) {
      updateFlipDigit('flipM', lastFlipM, mm);
      lastFlipM = mm;
    }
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
      // Single-pet memory mode for 1GB RAM LX04: do not preload a second WebGL rig in background
    } else if (msg.aiPet === 'swipe') {
      lastSwipeAt = Date.now();
      stepPage(msg.dir > 0 ? 1 : -1);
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

  /* ================= KAWARP + XIAOMI YU7 SKYLINE LYRICS ENGINE ================= */
  function initKawarp() {
    if (kawarp || !window.Kawarp) return;
    var canvas = $('kawarpCanvas');
    if (!canvas) return;
    try {
      kawarp = new window.Kawarp(canvas, {
        warpIntensity: 0.96,
        blurPasses: 8,
        animationSpeed: 1.15,
        transitionDuration: 1100,
        saturation: 1.75,
        tintColor: [0.05, 0.07, 0.14],
        tintIntensity: 0.22,
        dithering: 0.01,
        scale: 1.08,
        fpsCap: 16
      });
      kawarp.loadGradient(['#0b1535', '#1f3b7c', '#2b1d5e', '#0d1b3e'], 135);
    } catch (e) {
      kawarp = null;
    }
  }

  function applySkyAccent(rgb) {
    var val = (rgb && rgb.length === 3) ? (rgb[0] + ', ' + rgb[1] + ', ' + rgb[2]) : '120, 185, 255';
    var st = $('skyStage');
    if (st) st.style.setProperty('--sky-accent', val);
    var glow = $('skyHorizonGlow');
    if (glow) glow.style.setProperty('--sky-accent', val);
  }

  function startSkyRafLoop() {
    if (skyRafId != null) return;
    lastSkyRafTick = 0;
    function tick(now) {
      if (currentPage !== 'spotify') {
        skyRafId = null;
        return;
      }
      skyRafId = requestAnimationFrame(tick);
      if (now - lastSkyRafTick < 60) return; // smooth ~16Hz timeline check synced to vsync
      lastSkyRafTick = now;
      renderSpotifyTimeline();
    }
    skyRafId = requestAnimationFrame(tick);
  }

  function stopSkyRafLoop() {
    if (skyRafId != null) {
      cancelAnimationFrame(skyRafId);
      skyRafId = null;
    }
  }

  function syncKawarpPage() {
    var bgLayer = $('kawarpBgLayer');
    var ambBg = $('ambientRoom') || document.querySelector('.ambient-bg');
    var isMusic = currentPage === 'spotify';
    if (bgLayer) {
      bgLayer.className = isMusic ? 'kawarp-bg-layer active' : 'kawarp-bg-layer';
    }
    if (ambBg) {
      var themeCls = 'theme-' + (currentPage || 'codex');
      ambBg.className = isMusic ? 'ambient-bg music-hidden' : ('ambient-bg ' + themeCls);
    }
    if (isMusic) {
      initKawarp();
      if (kawarp) {
        kawarp.start();
        kawarp.renderFrame();
      }
      startSkyRafLoop();
      // Re-measure reel once visible so centering is exact
      if (reelItems.length && lastLyricIdx >= 0) {
        measureReelCenters();
        scrollReelTo(lastLyricIdx, true);
      }
    } else {
      if (kawarp) kawarp.stop();
      stopSkyRafLoop();
    }
  }

  function showSkyControlsTemp() {
    var ctrl = $('skyControls');
    if (!ctrl) return;
    ctrl.className = 'sky-controls-float lg-pill visible';
    if (skyControlsTimer) clearTimeout(skyControlsTimer);
    skyControlsTimer = setTimeout(function () {
      ctrl.className = 'sky-controls-float lg-pill';
    }, 3600);
  }

  function hashSeed(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function splitAmbientUnits(text) {
    if (!text) return [];
    var cleaned = String(text).replace(/[，。！？、,.!?;:'"()（）\[\]【】~～\-—·]/g, ' ').trim();
    if (!cleaned) return [];
    // If mostly CJK, split into 1~2 char aesthetic echoes; otherwise words
    var hasSpaces = cleaned.indexOf(' ') !== -1;
    if (hasSpaces && /^[A-Za-z0-9\s']+$/.test(cleaned)) {
      var words = cleaned.split(/\s+/).filter(function (w) { return w.length >= 2; });
      return words.slice(0, 6);
    }
    var compact = cleaned.replace(/\s+/g, '');
    var out = [];
    for (var i = 0; i < compact.length && out.length < 6; i += 2) {
      out.push(compact.slice(i, i + 2));
    }
    return out;
  }

  function spawnSkyAmbientEchoes(text, lineKey, clearFirst) {
    var leftWing = $('skyAmbientLeft');
    var rightWing = $('skyAmbientRight');
    if (!leftWing || !rightWing) return;

    if (clearFirst) {
      leftWing.innerHTML = '';
      rightWing.innerHTML = '';
    }

    var units = splitAmbientUnits(text);
    if (!units.length) return;

    var seed = hashSeed(lineKey || text);
    var slotsLeft = [
      { lane: 'l0', top: 14, left: 14, size: 42, op: 0.14, rot: -5 },
      { lane: 'l1', top: 48, left: 22, size: 32, op: 0.18, rot: 4 },
      { lane: 'l2', top: 76, left: 14, size: 38, op: 0.12, rot: -4 }
    ];
    var slotsRight = [
      { lane: 'r0', top: 16, right: 16, size: 40, op: 0.14, rot: 5 },
      { lane: 'r1', top: 48, right: 20, size: 44, op: 0.12, rot: -5 },
      { lane: 'r2', top: 74, right: 16, size: 32, op: 0.18, rot: 5 }
    ];

    function mountOne(container, unit, slot, idx, isRight) {
      // Replace any existing echo in the same lane so glyphs never overlap!
      var prev = container.querySelector('[data-lane="' + slot.lane + '"]');
      if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

      var el = document.createElement('span');
      el.className = 'sky-echo-glyph';
      el.setAttribute('data-lane', slot.lane);
      el.textContent = unit;
      var jitterTop = ((seed >> (idx * 3)) % 7) - 3;
      var jitterRot = ((seed >> (idx * 2 + 1)) % 5) - 2;
      el.style.top = Math.max(6, Math.min(80, slot.top + jitterTop)) + '%';
      if (isRight) el.style.right = slot.right + 'px';
      else el.style.left = slot.left + 'px';
      el.style.fontSize = slot.size + 'px';
      el.style.setProperty('--op', String(slot.op));
      el.style.setProperty('--rot', (slot.rot + jitterRot) + 'deg');
      el.style.setProperty('--delay', (idx * 0.14) + 's');
      el.style.setProperty('--dur', (4.4 + (idx % 3) * 0.6) + 's');
      el.style.setProperty('--dx', (isRight ? -8 : 8) + 'px');
      el.style.setProperty('--dx2', (isRight ? -15 : 15) + 'px');
      container.appendChild(el);
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 6000);
    }

    // Spawn at most 2 left + 2 right non-overlapping echoes per line
    var count = Math.min(units.length, 4);
    var laneOffset = seed % 3;
    for (var i = 0; i < count; i++) {
      var laneIdx = (Math.floor(i / 2) + laneOffset) % 3;
      if (i % 2 === 0) {
        mountOne(leftWing, units[i], slotsLeft[laneIdx], i, false);
      } else {
        mountOne(rightWing, units[i], slotsRight[laneIdx], i, true);
      }
    }
  }

  function fontClassForLine(text) {
    var len = (text || '').length;
    var isAscii = /^[\x00-\x7F]+$/.test(text || '');
    var effLen = isAscii ? Math.round(len * 0.56) : len;
    if (effLen <= 12) return 'sky-reel-main';
    if (effLen <= 22) return 'sky-reel-main sz-md';
    return 'sky-reel-main sz-sm';
  }

  function buildLyricReel(lines, sig) {
    var track = $('skyReelTrack');
    if (!track) return;
    lastReelSig = sig;
    lastLyricIdx = -999;
    track.innerHTML = '';
    reelItems = [];
    reelCenters = [];

    var frag = document.createDocumentFragment();
    for (var i = 0; i < lines.length; i++) {
      var item = lines[i];
      var row = document.createElement('div');
      row.className = 'sky-reel-item is-far';
      var mainEl = document.createElement('div');
      mainEl.className = fontClassForLine(item.text);
      mainEl.textContent = item.text;
      row.appendChild(mainEl);
      if (item.trans) {
        var transEl = document.createElement('div');
        transEl.className = 'sky-reel-trans';
        transEl.textContent = item.trans;
        row.appendChild(transEl);
      }
      frag.appendChild(row);
      reelItems.push(row);
    }
    track.appendChild(frag);
    measureReelCenters();
  }

  function measureReelCenters() {
    reelCenters = [];
    for (var i = 0; i < reelItems.length; i++) {
      var el = reelItems[i];
      reelCenters.push(el.offsetTop + el.offsetHeight * 0.5);
    }
  }

  function scrollReelTo(idx, instant) {
    var track = $('skyReelTrack');
    var viewport = $('skyReelViewport');
    if (!track || !viewport || idx < 0 || idx >= reelItems.length) return;
    if (!reelCenters.length || reelCenters[idx] === 0) {
      measureReelCenters();
    }
    var vpH = viewport.clientHeight || 344;
    var targetY = Math.round(vpH * 0.5 - (reelCenters[idx] || 0));

    for (var i = 0; i < reelItems.length; i++) {
      var cls = 'sky-reel-item is-far';
      if (i === idx) cls = 'sky-reel-item is-active';
      else if (i === idx - 1) cls = 'sky-reel-item is-prev';
      else if (i === idx + 1) cls = 'sky-reel-item is-next';
      if (reelItems[i].className !== cls) reelItems[i].className = cls;
    }

    if (instant) {
      track.className = 'sky-reel-track instant';
      track.style.transform = 'translate3d(0,' + targetY + 'px,0)';
      track.style.webkitTransform = 'translate3d(0,' + targetY + 'px,0)';
      void track.offsetHeight;
      track.className = 'sky-reel-track';
    } else {
      track.style.transform = 'translate3d(0,' + targetY + 'px,0)';
      track.style.webkitTransform = 'translate3d(0,' + targetY + 'px,0)';
    }
  }

  function renderSpotify(data) {
    var sp = data.spotify || {};
    spotifyPlaying = Boolean(sp.playing);
    spotifyPosBase = Number(sp.positionSec) || 0;
    spotifyPosAt = Date.now();

    var dotSpotify = $('dotSpotify');
    if (dotSpotify) dotSpotify.className = spotifyPlaying ? 'dot playing' : 'dot';
    $('btnPlayPause').innerHTML = spotifyPlaying ? '&#10074;&#10074;' : '&#9654;';
    var eq = $('skyEq');
    if (eq) eq.className = spotifyPlaying ? 'sky-eq playing' : 'sky-eq';

    var title = sp.title || '未播放';
    var artist = sp.artist || 'Spotify';
    $('trackTitle').textContent = title;
    $('trackArtist').textContent = artist;
    if ($('introTitle')) $('introTitle').textContent = sp.title ? title : '等待播放';
    if ($('introArtist')) $('introArtist').textContent = sp.title ? artist : 'Spotify · YU7 天际歌词';

    var key = title + '|' + artist;
    if (key !== lastTrackKey) {
      lastTrackKey = key;
      lastLyricIdx = -999;
      lastReelSig = '';
      reelItems = [];
      reelCenters = [];
      var track = $('skyReelTrack');
      if (track) track.innerHTML = '';

      var proxiedArt = sp.artworkUrl ? ('/api/artwork?url=' + encodeURIComponent(sp.artworkUrl)) : '';
      var miniImg = $('albumArt');
      var miniFb = $('vinylFallback');
      var introImg = $('introAlbumArt');
      var introFb = $('introArtFallback');

      if (proxiedArt) {
        var onOk = function () {
          miniImg.className = 'sky-mini-art loaded';
          miniFb.style.display = 'none';
          if (introImg) introImg.className = 'sky-intro-art loaded';
          if (introFb) introFb.style.display = 'none';
        };
        var onErr = function () {
          miniImg.className = 'sky-mini-art';
          miniFb.style.display = 'block';
          if (introImg) introImg.className = 'sky-intro-art';
          if (introFb) introFb.style.display = 'block';
        };
        miniImg.onload = onOk;
        miniImg.onerror = onErr;
        miniImg.src = proxiedArt;
        if (introImg) introImg.src = proxiedArt;

        if (proxiedArt !== lastKawarpArtUrl) {
          lastKawarpArtUrl = proxiedArt;
          initKawarp();
          if (kawarp) {
            kawarp.loadImage(proxiedArt, function (err, accent) {
              if (!err && accent) applySkyAccent(accent);
            });
          }
        }
      } else {
        miniImg.className = 'sky-mini-art';
        miniFb.style.display = 'block';
        if (introImg) introImg.className = 'sky-intro-art';
        if (introFb) introFb.style.display = 'block';
        if (lastKawarpArtUrl !== '__gradient__') {
          lastKawarpArtUrl = '__gradient__';
          initKawarp();
          if (kawarp) kawarp.loadGradient(['#0b1535', '#1f3b7c', '#2b1d5e', '#0d1b3e'], 135);
          applySkyAccent([120, 185, 255]);
        }
      }

      if (sp.title) {
        spawnSkyAmbientEchoes(title + ' ' + artist, 'track|' + key, true);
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

    var introHero = $('skyIntroHero');
    var stack = $('skyLyricsStack');
    if (!introHero || !stack) return;

    var lyrics = sp.lyrics || {};
    var synced = lyrics.synced || [];
    var plain = lyrics.plain || [];

    if (!sp.title) {
      introHero.className = 'sky-intro-hero';
      stack.className = 'sky-lyrics-stack';
      return;
    }

    if (synced.length > 0) {
      var firstTime = synced[0].time || 0;
      if (pos + 0.35 < firstTime) {
        introHero.className = 'sky-intro-hero';
        stack.className = 'sky-lyrics-stack';
        lastLyricIdx = -1;
        return;
      }

      var idx = 0;
      for (var i = 0; i < synced.length; i++) {
        if (synced[i].time <= pos + 0.35) idx = i;
        else break;
      }

      var wasHidden = stack.className.indexOf('visible') === -1;
      introHero.className = 'sky-intro-hero hidden';
      stack.className = 'sky-lyrics-stack visible';

      var sig = lastTrackKey + '|S|' + synced.length + '|' + (synced[0].text || '');
      var rebuilt = false;
      if (sig !== lastReelSig) {
        buildLyricReel(synced, sig);
        rebuilt = true;
      } else if (wasHidden) {
        measureReelCenters();
      }

      if (idx !== lastLyricIdx) {
        var instant = rebuilt || wasHidden || lastLyricIdx < 0 || Math.abs(idx - lastLyricIdx) > 3;
        lastLyricIdx = idx;
        scrollReelTo(idx, instant);
        var echoText = synced[idx].text;
        var echoKey = lastTrackKey + '|' + idx;
        // Stagger ambient glyph spawn 320ms after slide start so GPU stays 100% dedicated to 60fps lyric glide
        setTimeout(function () {
          if (currentPage === 'spotify' && lastLyricIdx === idx) {
            spawnSkyAmbientEchoes(echoText, echoKey, false);
          }
        }, 320);
      }
      return;
    }

    if (plain.length > 0) {
      introHero.className = 'sky-intro-hero hidden';
      stack.className = 'sky-lyrics-stack visible';
      var plainSig = lastTrackKey + '|P|' + plain.length;
      if (plainSig !== lastReelSig) {
        var mapped = [];
        for (var k = 0; k < Math.min(plain.length, 30); k++) {
          mapped.push({ text: plain[k] });
        }
        buildLyricReel(mapped, plainSig);
        lastLyricIdx = 0;
        scrollReelTo(0, true);
      }
      return;
    }

    introHero.className = 'sky-intro-hero';
    stack.className = 'sky-lyrics-stack';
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
      var mode = nm.mode === 'blackout' ? 'blackout' : (nm.mode === 'standby_red' ? 'standby_red' : 'dim');
      ov.className = 'night-overlay ' + mode;
    } else {
      ov.className = 'night-overlay';
    }
  }

  function renderState(data) {
    latestData = data;
    renderAI(data);
    renderSpotify(data);
    renderNightMode(data);

    var routePill = $('routePill');
    if (routePill) routePill.textContent = data.pageReason === 'manual_lock' ? '锁定' : '自动';

    var carouselOn = data.config && data.config.carousel && data.config.carousel.enabled;
    if (Date.now() > localSwitchUntil) {
      if (data.pageReason === 'manual_lock' || data.pageReason === 'your_turn' || data.pageReason === 'ai_working' || !carouselOn) {
        var nextPage = data.activePage || 'clock';
        if (nextPage !== currentPage) {
          setActivePage(nextPage, data.pageReason === 'manual_lock');
        }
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

  function initPomoDialTicks() {
    var g = $('pomoTicks');
    if (!g || g.children.length > 0) return;
    var ns = 'http://www.w3.org/2000/svg';
    for (var i = 0; i < 60; i++) {
      var angle = (i * 6) * Math.PI / 180;
      var isMajor = i % 5 === 0;
      var rOuter = 132;
      var rInner = isMajor ? 123 : 127;
      var line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', (140 + Math.cos(angle) * rInner).toFixed(1));
      line.setAttribute('y1', (140 + Math.sin(angle) * rInner).toFixed(1));
      line.setAttribute('x2', (140 + Math.cos(angle) * rOuter).toFixed(1));
      line.setAttribute('y2', (140 + Math.sin(angle) * rOuter).toFixed(1));
      line.setAttribute('class', isMajor ? 'pomo-tick major' : 'pomo-tick');
      g.appendChild(line);
    }
  }

  function renderPomodoro() {
    $('pomoTimer').textContent = formatDuration(pomoRemainSec);
    var ratio = pomoTotalSec > 0 ? Math.max(0, Math.min(1, pomoRemainSec / pomoTotalSec)) : 0;
    var arc = $('pomoRingArc');
    if (arc) {
      arc.style.strokeDasharray = POMO_CIRCUMFERENCE.toFixed(2);
      arc.style.strokeDashoffset = (POMO_CIRCUMFERENCE * (1 - ratio)).toFixed(2);
      arc.setAttribute('class', pomoRunning ? 'pomo-ring-arc running' : 'pomo-ring-arc');
    }
    var tag = $('pomoStatusTag');
    if (tag) {
      tag.textContent = pomoRunning ? 'RUNNING' : (pomoRemainSec < pomoTotalSec ? 'PAUSED' : 'FOCUS');
      tag.className = pomoRunning ? 'pomo-status-tag running' : 'pomo-status-tag';
    }
    var btn = $('pomoToggle');
    btn.textContent = pomoRunning ? '暂停专注' : '开始专注';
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
    onFastTap($('btnPrev'), function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      showSkyControlsTemp();
      postJson('/api/spotify/control', { action: 'prev' });
    });
    onFastTap($('btnPlayPause'), function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      showSkyControlsTemp();
      spotifyPlaying = !spotifyPlaying;
      $('btnPlayPause').innerHTML = spotifyPlaying ? '&#10074;&#10074;' : '&#9654;';
      postJson('/api/spotify/control', { action: 'playpause' });
    });
    onFastTap($('btnNext'), function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      showSkyControlsTemp();
      postJson('/api/spotify/control', { action: 'next' });
    });

    // Music tap-to-reveal transport bar (only on genuine tap, never during horizontal swipe)
    function bindMusicTapReveal(el) {
      if (!el) return;
      el.addEventListener('click', function () {
        if (Date.now() - lastSwipeAt < 380) return;
        showSkyControlsTemp();
      });
    }
    bindMusicTapReveal($('skyCenterStage'));
    bindMusicTapReveal($('skyHud'));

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

    // Global horizontal touch swipe (left = next page, right = prev page) across entire 800x480 stage
    var stageEl = $('stage') || $('pages');
    var swX = 0;
    var swY = 0;
    var swActive = false;

    stageEl.addEventListener('touchstart', function (e) {
      if (!e.touches || !e.touches.length) return;
      swX = e.touches[0].clientX;
      swY = e.touches[0].clientY;
      swActive = true;
    }, { passive: true });

    stageEl.addEventListener('touchend', function (e) {
      if (!swActive || !e.changedTouches || !e.changedTouches.length) return;
      swActive = false;
      var dx = e.changedTouches[0].clientX - swX;
      var dy = e.changedTouches[0].clientY - swY;
      if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        lastSwipeAt = Date.now();
        stepPage(dx < 0 ? 1 : -1);
      } else if (currentPage === 'spotify' && Math.abs(dx) < 16 && Math.abs(dy) < 16) {
        var t = e.target;
        if (!t || !t.closest || !t.closest('.sky-controls-float')) {
          showSkyControlsTemp();
        }
      }
    }, { passive: true });

    // Mouse horizontal drag support (convenient inside /settings preview)
    var mouseDown = false;
    var mX = 0;
    var mY = 0;
    stageEl.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      mouseDown = true;
      mX = e.clientX;
      mY = e.clientY;
    });
    stageEl.addEventListener('mouseup', function (e) {
      if (!mouseDown) return;
      mouseDown = false;
      var dx = e.clientX - mX;
      var dy = e.clientY - mY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        lastSwipeAt = Date.now();
        stepPage(dx < 0 ? 1 : -1);
      }
    });

    // Keyboard & remapped hardware Volume +/- keys fallback
    window.addEventListener('keydown', function (e) {
      var k = e.key || '';
      var code = e.keyCode || 0;
      if (k === 'ArrowRight' || k === 'PageDown' || k === 'AudioVolumeUp' || k === 'F11' || code === 39 || code === 34 || code === 122) {
        e.preventDefault();
        stepPage(1);
      } else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'AudioVolumeDown' || k === 'F12' || code === 37 || code === 33 || code === 123) {
        e.preventDefault();
        stepPage(-1);
      }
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

  // Skipped unused SVG displacement canvas generation (saves RAM & boot CPU on LX04)
  initPomoDialTicks();
  bindEvents();
  renderClock();
  renderPomodoro();
  connectSSE();

  setInterval(function () {
    if (currentPage === 'spotify') {
      return;
    }
    renderClock();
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
