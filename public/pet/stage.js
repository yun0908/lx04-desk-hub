/* The page behind stage.html (kept out of the HTML because browser extensions forbid inline scripts). */
(() => {
  const NB3 = ['motions_base.js', 'motions.js', 'rig.js', 'face.js', 'load.js'];
  const PETS = {                       // keep in step with widget.js
    deepseek: { ext: 'DEEPSEEK_EXT', loader: 'loadDeepSeek', files: NB3 }, gpt: { ext: 'GPT_EXT', loader: 'loadGPT', files: NB3 },
    claude: { ext: 'CLAUDE_EXT', loader: 'loadClaude', files: NB3 }, gemini: { ext: 'GEMINI_EXT', loader: 'loadGemini', files: NB3 } };
  const q = new URLSearchParams(location.search), here = location.href;
  let auto = q.get('auto') !== '0', follow = q.get('follow') !== '0', paused = false, app = null, cur = null, idle = 0, next = 8, look = null, lookT = 0, held = null, talk = 0, talkT = 0, last = 0, lastDraw = 0, turn = 0;
  const tell = (type, more) => { const m = Object.assign({ aiPet: type, pet: cur }, more); if (parent !== window) parent.postMessage(m, '*'); dispatchEvent(new CustomEvent('aipet', { detail: m })); };
  const loadedScripts = new Set();
  const script = src => {
    const url = new URL(src, here).href;
    if (loadedScripts.has(url)) return Promise.resolve();
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => { loadedScripts.add(url); ok(); };
      s.onerror = () => no(new Error('cannot load ' + src));
      document.head.append(s);
    });
  };
  const apps = {};
  const hideAllExcept = keepCanvas => {
    const nodes = document.body.querySelectorAll('canvas');
    for (let i = 0; i < nodes.length; i++) {
      const c = nodes[i];
      const keep = c === keepCanvas;
      c.hidden = !keep;
      c.style.display = keep ? 'block' : 'none';
    }
  };
  const boot = async key => {
    const P = PETS[key], dir = 'characters/' + key + '/';
    window[P.ext] = '.webp';
    for (const f of P.files) await script(dir + f);
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 440;
    c.hidden = true;
    c.style.display = 'none';
    document.body.append(c);
    // the graphics driver restarted or the computer woke up: build her again on a new canvas
    c.addEventListener('webglcontextlost', () => {
      delete apps[key];
      c.remove();
      if (app && app.c === c) app = null;
      if (cur === key || !cur) setTimeout(() => { if (!app) api.switchTo(key).catch(e => console.error(e)); }, 500);
    }, { once: true });
    return Object.assign({ c }, await window[P.loader](c, new URL(dir, here).href));
  };
  const api = window.aiPet = {
    get pet() { return cur; }, get pets() { return Object.keys(PETS); },
    get acts() { return app ? Object.keys(app.director.clips) : []; }, get busy() { return !!(app && app.director.busy); },
    async switchTo(key) {
      if (!PETS[key]) throw new Error('unknown pet ' + key + '; use one of ' + Object.keys(PETS));
      const n = ++turn;
      // Immediately hide previous pet so two mascots can NEVER overlap while switching or loading
      if (app && cur !== key) {
        try { app.director.stop(); } catch (e) {}
        app = null;
        hideAllExcept(null);
      }
      const a = await (apps[key] = apps[key] || boot(key));
      if (n !== turn) {
        if (a && a.c) { a.c.hidden = true; a.c.style.display = 'none'; }
        return;
      }
      if (app && app !== a) {
        try { app.director.stop(); } catch (e) {}
      }
      app = a;
      cur = key;
      hideAllExcept(a.c);
      held = null;
      tell('ready', { acts: api.acts });
    },
    play(name) { if (!app) return false; if (!app.director.clips[name]) { tell('error', { message: 'unknown act ' + name, acts: api.acts }); return false; } held = null; idle = 0; app.director.play(name); tell('act', { act: name }); return true; },
    hold(name) { if (api.play(name)) held = name; },        // repeat until play(), hold() or rest(): "she keeps typing while the job runs"
    rest() { held = null; if (app) app.director.stop(); },
    look(x, y) { look = x == null ? null : [x, y]; lookT = x == null ? 0 : 1e9; },   // -1..1 from her face; look(null) = back to the pointer
    say(ms) { talkT = (ms || 1500) / 1000; },               // moves her mouth for that long (she has no voice of her own)
    mouth(v) { talk = Math.max(0, Math.min(1, +v || 0)); }, // or drive the mouth yourself, 0..1, e.g. from audio volume
    setAuto(v) { auto = !!v; }, setFollow(v) { follow = !!v; },
    setPaused(v) { paused = !!v; if (!paused) { last = performance.now(); lastDraw = 0; } },
    async preload() { /* Disabled on 1GB RAM LX04 to keep peak WebGL/VRAM single-instance and prevent LMK kills */ } };
  addEventListener('message', e => { const m = e.data; if (!m || typeof m !== 'object' || !['switchTo', 'play', 'hold', 'rest', 'look', 'say', 'mouth', 'setAuto', 'setFollow', 'setPaused', 'preload'].includes(m.aiPet)) return;
    Promise.resolve().then(() => api[m.aiPet](...(m.args || []))).catch(err => tell('error', { message: String(err.message || err) })); });
  addEventListener('pointermove', e => { if (!follow || !app || lookT > 1e6) return; const r = app.c.getBoundingClientRect(); look = [(e.clientX - r.left - r.width * .48) / (r.width * .55), (e.clientY - r.top - r.height * .49) / (r.height * .45)]; lookT = 3; }, { passive: true });
  let swX = 0, swY = 0, swActive = false, lastSwipeAt = 0;
  addEventListener('touchstart', e => { if (!e.touches || !e.touches.length) return; swX = e.touches[0].clientX; swY = e.touches[0].clientY; swActive = true; }, { passive: true });
  addEventListener('touchend', e => {
    if (!swActive || !e.changedTouches || !e.changedTouches.length) return;
    swActive = false;
    const dx = e.changedTouches[0].clientX - swX, dy = e.changedTouches[0].clientY - swY;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      lastSwipeAt = Date.now();
      tell('swipe', { dir: dx < 0 ? 1 : -1 });
    }
  }, { passive: true });
  addEventListener('click', () => { if (!app || Date.now() - lastSwipeAt < 380) return; tell('tap'); if (!app.director.busy) app.director.play('jump'); });
  const frame = now => {
    requestAnimationFrame(frame);
    if (paused || !app) return;
    if (now - lastDraw < 48) return; // ~20fps cap: silky chibi animation with minimal MT8167 GPU load
    const dt = Math.min(.06, (now - last) / 1000 || .033); last = now; lastDraw = now;
    const { pet, director, face } = app;
    if (!director.busy) { if (held) director.play(held); else if (auto && (idle += dt) > next) { idle = 0; next = 8 + Math.random() * 10; const A = api.acts; director.play(A[Math.floor(Math.random() * A.length)]); } }
    if (face) { lookT -= dt; if (look && lookT > 0) face.look(look[0], look[1]); else face.look(null); }
    director.update(pet, dt); talkT -= dt; const m = talkT > 0 ? .35 + .35 * Math.sin(now / 55) * Math.sin(now / 130) : talk; if (m > 0) pet.P.mouth = Math.max(pet.P.mouth, m);
    pet.update(dt); pet.draw();
  };
  requestAnimationFrame(frame);
  const first = PETS[q.get('pet')] ? q.get('pet') : 'deepseek';
  api.switchTo(first).then(() => { if (q.get('act')) api.play(q.get('act')); }).catch(e => { cur = first; tell('error', { message: String(e.message || e) }); console.error(e); });
})();
