/* Game Hub: the shell around the games.

   Handles navigation, accounts, leaderboards, and the pause, restart and
   game-over screens. Each file in games/ adds one game with Hub.register().
   README.md explains how to add another. */

const Hub = (() => {
  const { API_URL, WS_URL } = window.APP_CONFIG || {};
  const ORIGIN = location.protocol === 'file:' ? 'http://localhost:8000' : location.origin;
  const API = API_URL || `${ORIGIN}/api`;
  const wsUrl = WS_URL || `${ORIGIN.replace(/^http/, 'ws')}/ws`;

  const $ = id => document.getElementById(id);
  const touch = matchMedia('(pointer: coarse)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const games = [];
  let user = null;          // the reply from /stats/me while signed in
  let session = null;       // the game being played
  let unsavedScore = null;  // a guest's last score, saved if they sign in

  // ---- Small helpers ----

  // Browsers can block localStorage entirely. The hub should still work then.
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* not saved */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* nothing to do */ } }
  };
  let token = store.get('pong_token') || '';

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const number = n => Number(n).toLocaleString();

  /** Build an element. Text always goes in as text, so player names can't inject HTML. */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key in el) el[key] = value;
      else el.setAttribute(key, value);
    }
    el.append(...children.filter(c => c !== null && c !== undefined));
    return el;
  }

  // ---- Server ----

  class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }

  const FIELD_HELP = {
    username: 'Usernames are 3 to 20 letters, numbers or underscores.',
    password: 'Passwords are 6 to 72 characters.',
    display_name: 'Enter a name of up to 30 characters.'
  };

  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          ...(body && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` })
        },
        body: body && JSON.stringify(body)
      });
    } catch {
      throw new ApiError("Can't reach the server. Check that it is running.", 0);
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    // A rejected field comes back as a list of problems instead of a sentence.
    const detail = Array.isArray(data.detail)
      ? FIELD_HELP[data.detail[0]?.loc?.at(-1)] || data.detail[0]?.msg
      : data.detail;
    throw new ApiError(detail || `The server had a problem (${res.status}).`, res.status);
  }

  // ---- Accounts ----

  async function loadUser() {
    if (!token) return;
    try {
      user = await api('GET', '/stats/me');
    } catch (err) {
      // Only a rejected session signs you out. A server that is down does not.
      if (err.status === 401) signOut();
      else throw err;
    }
    renderAccount();
  }

  function signOut() {
    token = '';
    user = null;
    store.remove('pong_token');
    renderAccount();
  }

  function renderAccount() {
    const signedIn = Boolean(token);
    $('signInBtn').hidden = signedIn;
    $('signOutBtn').hidden = !signedIn;
    $('statsLink').hidden = !signedIn;
    renderBests();
  }

  let registering = false;

  function openAuth(note = '') {
    setAuthMode(false);
    $('authNote').textContent = note;
    $('authNote').hidden = !note;
    $('authDialog').showModal();
  }

  function setAuthMode(register) {
    registering = register;
    const form = $('authForm');
    const label = register ? 'Create account' : 'Sign in';
    $('authTitle').textContent = $('authSubmit').textContent = label;
    $('authSwitch').textContent = register ? 'I have an account' : 'Create an account';
    $('displayNameField').hidden = !register;
    form.display_name.required = register;
    form.password.autocomplete = register ? 'new-password' : 'current-password';
    $('authError').hidden = true;
  }

  async function submitAuth(e) {
    e.preventDefault();
    const form = $('authForm');
    const body = { username: form.username.value.trim(), password: form.password.value };
    if (registering) body.display_name = form.display_name.value.trim();
    $('authSubmit').disabled = true;
    $('authError').hidden = true;
    try {
      const data = await api('POST', registering ? '/auth/register' : '/auth/login', body);
      token = data.token;
      store.set('pong_token', token);
      form.reset();
      $('authDialog').close();
      renderAccount();
      if (unsavedScore) {
        const saved = await submitScore(unsavedScore.game, unsavedScore.score).then(() => true, () => false);
        session?.scoreNote?.replaceChildren(saved ? 'Score saved.' : 'Your score could not be saved.');
        if (saved) document.querySelector('.save-score')?.remove();
      }
      await loadUser().catch(() => {});
    } catch (err) {
      $('authError').textContent = err.message;
      $('authError').hidden = false;
    } finally {
      $('authSubmit').disabled = false;
    }
  }

  // ---- Scores ----

  const bestOf = id => (user
    ? user.scores[id]?.best
    : Number(store.get(`hub_best_${id}`))) || 0;

  async function submitScore(game, score) {
    const result = await api('POST', '/scores', { game, score });
    unsavedScore = null;
    if (user) user.scores[game] = { ...user.scores[game], best: result.best };
    renderBests();
    return result;
  }

  /** Keep a finished score. Returns what to tell the player about it. */
  async function saveScore(game, score) {
    if (score <= 0) return '';
    const previous = bestOf(game);
    if (score > Number(store.get(`hub_best_${game}`))) store.set(`hub_best_${game}`, score);
    const beaten = score > previous ? 'New best!' : `Your best is ${number(previous)}.`;
    if (!token) {
      unsavedScore = { game, score };
      renderBests();
      return beaten;
    }
    try {
      const result = await submitScore(game, score);
      return result.improved ? 'New best!' : `Your best is ${number(result.best)}.`;
    } catch (err) {
      if (err.status === 401) signOut();
      return `${beaten} It was not saved: ${err.message}`;
    }
  }

  // ---- Home screen ----

  const previews = [];

  function renderTiles() {
    $('tiles').replaceChildren(...games.map(game => {
      const canvas = h('canvas', { width: 640, height: game.featured ? 460 : 400, 'aria-hidden': 'true' });
      const best = h('span', { class: 'tile-best' });
      const tile = h('a', { class: `tile${game.featured ? ' featured' : ''}`, href: `#/play/${game.id}` },
        canvas,
        h('span', { class: 'tile-name' }, game.name),
        h('span', { class: 'tile-about' }, game.about),
        best);
      tile.style.setProperty('--field', game.field);
      const preview = { game, ctx: canvas.getContext('2d'), best, time: 0, active: false };
      for (const type of ['pointerenter', 'focus']) tile.addEventListener(type, () => { preview.active = true; });
      for (const type of ['pointerleave', 'blur']) tile.addEventListener(type, () => { preview.active = false; });
      previews.push(preview);
      return tile;
    }));
    renderBests();
  }

  function renderBests() {
    for (const { game, best } of previews) {
      const score = game.scored ? bestOf(game.id) : 0;
      const wins = game.id === 'pong' && user?.pong.wins;
      best.textContent = score ? `Best ${number(score)}` : wins ? `${wins} online ${wins === 1 ? 'win' : 'wins'}` : '';
    }
  }

  function drawPreview(p) {
    p.ctx.save();
    const { width, height } = p.ctx.canvas;
    p.ctx.clearRect(0, 0, width, height);
    p.game.preview(p.ctx, width, height, p.time);
    p.ctx.restore();
  }

  // Like a cabinet waiting for a coin, the featured game plays itself.
  // The others start when you point at them.
  const previewLoop = loop(1 / 60, dt => {
    for (const p of previews) if (p.active || p.game.featured) p.time += dt;
  }, () => {
    for (const p of previews) if (p.active || p.game.featured) drawPreview(p);
  });

  function showPreviews(on) {
    previewLoop.stop();
    if (!on) return;
    for (const p of previews) {
      p.active = false;
      p.time = p.time || p.game.previewStart || 0;
      drawPreview(p);
    }
    if (!reducedMotion.matches) previewLoop.start();
  }

  // ---- Leaderboard and stats ----

  function table(headings, rows) {
    return h('table', {},
      h('thead', {}, h('tr', {}, ...headings.map(text => h('th', { scope: 'col' }, text)))),
      h('tbody', {}, ...rows.map(row => h('tr', {}, ...row.map(cell => h('td', {}, String(cell)))))));
  }

  async function showLeaderboard(id) {
    const ranked = games.filter(g => g.scored || g.id === 'pong');
    const game = ranked.find(g => g.id === id) || ranked[0];
    $('boardTabs').replaceChildren(...ranked.map(g =>
      h('a', { class: 'tab', href: `#/leaderboard/${g.id}`, ...(g === game && { 'aria-current': 'page' }) }, g.name)));
    const board = $('board');
    board.replaceChildren(h('p', { class: 'note' }, 'Loading…'));
    const route = location.hash;
    let content;
    try {
      const { leaderboard } = await api('GET', `/leaderboard?game=${game.id}`);
      if (!leaderboard.length) {
        content = h('p', { class: 'note' }, game.id === 'pong'
          ? 'No online matches yet. Sign in and win one to take first place.'
          : `No scores yet. Sign in and play ${game.name} to take first place.`);
      } else if (game.id === 'pong') {
        content = table(['Rank', 'Player', 'Online wins', 'Played', 'Win rate'],
          leaderboard.map((r, i) => [i + 1, r.display_name, r.value, r.plays, `${r.win_rate}%`]));
      } else {
        content = table(['Rank', 'Player', 'Best score', 'Played'],
          leaderboard.map((r, i) => [i + 1, r.display_name, number(r.value), r.plays]));
      }
    } catch (err) {
      content = h('p', { class: 'note' }, err.message);
    }
    if (location.hash === route) board.replaceChildren(content);
  }

  async function showStats() {
    const box = $('stats');
    $('statsName').textContent = user?.display_name || 'My stats';
    if (!token) {
      box.replaceChildren(
        h('p', { class: 'note' }, 'Sign in to see your best scores and online matches.'),
        h('button', { class: 'btn-coin', type: 'button', onclick: () => openAuth() }, 'Sign in'));
      return;
    }
    box.replaceChildren(h('p', { class: 'note' }, 'Loading…'));
    try {
      await loadUser();
    } catch (err) {
      box.replaceChildren(h('p', { class: 'note' }, err.message));
      return;
    }
    if (!user) return showStats(); // the session had expired

    $('statsName').textContent = user.display_name;
    const { pong } = user;
    const played = games.filter(g => user.scores[g.id]);
    box.replaceChildren(
      h('h2', {}, 'Best scores'),
      played.length
        ? table(['Game', 'Best', 'Played'], played.map(g => [g.name, number(user.scores[g.id].best), user.scores[g.id].plays]))
        : h('p', { class: 'note' }, 'Finish a game of Snake, Breakout or 2048 and your best score appears here.'),
      h('h2', {}, 'Online Pong'),
      h('p', { class: 'note' }, pong.games_played
        ? `${pong.wins} won, ${pong.losses} lost. That is a ${pong.win_rate}% win rate.`
        : 'No online matches yet. Open Pong and host a room to play a friend.'),
      ...(pong.recent_matches.length
        ? [table(['Opponent', 'Result', 'Score', 'Date'], pong.recent_matches.map(m => [
          m.opponent, m.won ? 'Won' : 'Lost', `${m.my_score} to ${m.opponent_score}`,
          new Date(m.played_at).toLocaleDateString()]))]
        : []));
  }

  // ---- Playing a game ----

  /** Run step(dt) at a fixed rate, whatever the screen's refresh rate, then draw(). */
  function loop(dt, step, draw) {
    let raf = 0, last = 0, owed = 0, running = false;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      owed += Math.min((now - last) / 1000, 0.1); // after a stall, don't fast-forward
      last = now;
      while (owed >= dt && running) { owed -= dt; step(dt); }
      draw();
    }
    return {
      start() {
        if (running) return; // a second start must not run the game twice as fast
        running = true;
        owed = 0;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      },
      stop() { running = false; cancelAnimationFrame(raf); },
      get running() { return running; }
    };
  }

  /** What a game gets to work with. Everything here is cleaned up when it closes. */
  function createSession(game) {
    const stage = $('stage');
    const ending = new AbortController();
    const cleanups = [];
    let overlay = null;

    const s = {
      game, stage, instance: null, paused: false, scoreNote: null,

      on(target, type, handler, options) {
        target.addEventListener(type, handler, { ...options, signal: ending.signal });
      },

      /** A canvas with W x H game units that always fits the stage and stays sharp. */
      canvas(W, H, draw) {
        const el = h('canvas', { class: 'field', 'aria-label': `${game.name} board` });
        const ctx = el.getContext('2d');
        stage.append(el);
        const fit = () => {
          const scale = Math.min(stage.clientWidth / W, stage.clientHeight / H);
          if (scale <= 0) return;
          const pixels = scale * (window.devicePixelRatio || 1);
          el.style.width = `${W * scale}px`;
          el.style.height = `${H * scale}px`;
          el.width = Math.round(W * pixels);
          el.height = Math.round(H * pixels);
          ctx.setTransform(pixels, 0, 0, pixels, 0, 0);
          draw();
        };
        const observer = new ResizeObserver(fit);
        observer.observe(stage);
        cleanups.push(() => observer.disconnect());
        document.fonts?.ready.then(() => { if (!ending.signal.aborted) draw(); });
        return {
          el, ctx,
          at(e) {
            const box = el.getBoundingClientRect();
            return { x: (e.clientX - box.left) / box.width * W, y: (e.clientY - box.top) / box.height * H };
          }
        };
      },

      /** Keys go to the game only while it is actually being played. */
      onKey(handler) {
        s.on(document, 'keydown', e => {
          if (overlay || e.ctrlKey || e.metaKey || e.altKey || $('authDialog').open) return;
          if (handler(e.code, e) === true) e.preventDefault();
        });
      },

      /** Calls back with 'up', 'down', 'left' or 'right' for swipes on the stage. */
      onSwipe(handler, repeat = false) {
        let from = null;
        s.on(stage, 'pointerdown', e => { from = overlay ? null : { x: e.clientX, y: e.clientY }; });
        s.on(stage, 'pointermove', e => {
          if (!from) return;
          const dx = e.clientX - from.x, dy = e.clientY - from.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          handler(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
          from = repeat ? { x: e.clientX, y: e.clientY } : null;
        });
        for (const type of ['pointerup', 'pointercancel']) s.on(window, type, () => { from = null; });
      },

      info(text) { $('gameInfo').textContent = text ? `${game.name}: ${text}` : game.name; },
      /** touchText replaces text on phones and tablets, where there are no keys. */
      hint(text, touchText = text) { $('gameHint').textContent = touch.matches ? touchText : text; },

      get blocked() { return Boolean(overlay); },

      /** Show a card over the game. buttons: [{ label, onClick }], main action first. */
      overlay({ title, text, content, buttons = [] }) {
        s.closeOverlay();
        overlay = h('div', { class: 'overlay' }, h('div', { class: 'card', role: 'group', 'aria-label': title },
          h('h2', {}, title),
          text ? h('p', { class: 'note' }, text) : null,
          content,
          h('div', { class: 'stack' }, ...buttons.map((b, i) =>
            h('button', { class: `${i ? 'btn-plain' : 'btn-coin'} ${b.class || ''}`, type: 'button', onclick: b.onClick }, b.label)))));
        stage.append(overlay);
        overlay.querySelector('input, button')?.focus({ preventScroll: true });
        updateGameButtons();
        return overlay;
      },
      closeOverlay() {
        overlay?.remove();
        overlay = null;
        s.scoreNote = null;
        updateGameButtons();
      },

      /** End of a scored game: save the score and offer another go. */
      gameOver(title, score) {
        const note = h('p', { class: 'note' });
        s.overlay({
          title,
          content: h('div', {}, h('p', { class: 'big-score' }, number(score)), note),
          buttons: [
            { label: 'Play again', onClick: () => s.instance.restart() },
            ...(token || !score ? [] : [{
              label: 'Sign in to save this score',
              class: 'save-score',
              onClick: () => openAuth('Your score is added to the leaderboard once you sign in.')
            }]),
            { label: 'All games', onClick: () => { location.hash = '#/'; } }
          ]
        });
        s.scoreNote = note;
        saveScore(game.id, score).then(text => { note.textContent = text; });
      },

      saveScore: score => saveScore(game.id, score),

      setPaused(paused) {
        if (!s.instance?.pause || paused === s.paused) return;
        if (paused && (overlay || !s.instance.canPause())) return;
        s.paused = paused;
        if (paused) {
          s.instance.pause();
          s.overlay({ title: 'Paused', buttons: [
            { label: 'Resume', onClick: () => s.setPaused(false) },
            { label: 'Restart', onClick: () => { s.paused = false; s.instance.restart(); } }
          ] });
        } else {
          s.closeOverlay();
          s.instance.resume();
        }
      },

      close() {
        s.instance?.destroy?.();
        ending.abort();
        cleanups.forEach(fn => fn());
        stage.replaceChildren();
        s.info('');
        s.hint('');
      }
    };

    function updateGameButtons() {
      const g = s.instance;
      $('pauseBtn').hidden = !g?.pause || Boolean(overlay) || !g.canPause();
      $('restartBtn').hidden = !g?.restart || Boolean(overlay) || g.canRestart?.() === false;
    }
    s.updateButtons = updateGameButtons;
    return s;
  }

  function openGame(id) {
    const game = games.find(g => g.id === id);
    if (!game) { location.replace('#/'); return; }
    session = createSession(game);
    session.info('');
    session.instance = game.mount(session);
    session.updateButtons();
  }

  // ---- Navigation ----

  function navigate() {
    const [, view = '', id] = location.hash.split('/');
    session?.close();
    session = null;
    const name = { play: 'play', leaderboard: 'leaderboard', stats: 'stats' }[view] || 'home';
    for (const v of ['home', 'play', 'leaderboard', 'stats']) $(`${v}View`).hidden = v !== name;

    const playing = name === 'play';
    $('siteNav').hidden = playing;
    $('gameActions').hidden = !playing;
    $('gameInfo').hidden = !playing;
    document.body.classList.toggle('playing', playing);
    const game = playing && games.find(g => g.id === id);
    document.body.style.setProperty('--field', game ? game.field : '');
    document.title = game ? `${game.name} | Game Hub` : 'Game Hub';
    showPreviews(name === 'home');
    scrollTo(0, 0);

    if (playing) openGame(id);
    if (name === 'leaderboard') showLeaderboard(id);
    if (name === 'stats') showStats();
  }

  function start() {
    renderTiles();
    renderAccount();
    document.fonts?.load('40px Bungee').then(() => previews.forEach(drawPreview), () => {});

    $('signInBtn').addEventListener('click', () => openAuth());
    $('signOutBtn').addEventListener('click', () => { signOut(); navigate(); });
    $('authForm').addEventListener('submit', submitAuth);
    $('authSwitch').addEventListener('click', () => setAuthMode(!registering));
    $('authClose').addEventListener('click', () => $('authDialog').close());
    $('authDialog').addEventListener('close', () => { if ($('statsView').hidden === false) showStats(); });

    // Blur after a click, or the next Space press would press the button again.
    $('pauseBtn').addEventListener('click', e => { e.currentTarget.blur(); session?.setPaused(true); });
    $('restartBtn').addEventListener('click', e => { e.currentTarget.blur(); session?.instance.restart(); });
    document.addEventListener('keydown', e => {
      if (e.repeat || $('authDialog').open) return;
      if (e.code === 'Escape' && session) session.setPaused(!session.paused);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) session?.setPaused(true); });
    window.addEventListener('blur', () => session?.setPaused(true));

    window.addEventListener('hashchange', navigate);
    reducedMotion.addEventListener('change', () => showPreviews(!$('homeView').hidden));
    navigate();
    loadUser().catch(() => {}); // offline: the games still work
  }

  document.addEventListener('DOMContentLoaded', start);

  return {
    register: game => games.push(game),
    h, clamp, loop, wsUrl,
    get token() { return token; }
  };
})();
