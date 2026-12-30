/* Game Hub: everything around the games.

   Shows the home screen, asks how you want to play, runs rounds, and handles
   online rooms. Each file in games/ adds one game with Hub.register().
   docs/adding-a-game.md explains how to write one.

   Nothing is kept: names and best scores are forgotten when the tab closes. */

const Hub = (() => {
  const $ = id => document.getElementById(id);
  const touch = matchMedia('(pointer: coarse)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /** Player colours, in the order people join a room. */
  const COLORS = ['#ffcf33', '#5fdcf0', '#ff7d6e', '#8fe36b', '#d3b2ff', '#ff9f43', '#ffffff', '#ff8fc4', '#7aa7ff', '#3fe0b0'];

  const games = [];
  const chosen = {};   // options picked for each game, such as points to win
  let run = null;      // the round being played
  let card = null;     // the card shown over the game

  // ---- Small helpers ----

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const number = n => Number(n).toLocaleString();
  const newSeed = () => Math.floor(Math.random() * 2 ** 31);

  /** Random numbers that come out the same for everyone who uses the same seed. */
  function random(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
  }

  // Forgotten when the tab closes. Browsers can also block it entirely.
  const tab = {
    get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, value); } catch { /* not kept */ } }
  };

  /** Build an element. Text always goes in as text, so player names can't inject HTML. */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key in el) el[key] = value;
      else el.setAttribute(key, value);
    }
    el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
    return el;
  }

  const button = (label, onclick, look = 'btn-plain') => h('button', { class: look, type: 'button', onclick }, label);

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

  // ---- Home screen ----

  const previews = [];

  function renderTiles() {
    $('tiles').replaceChildren(...games.map(game => {
      const size = { featured: [640, 450], wide: [1310, 400] }[game.tile] || [640, 400];
      const canvas = h('canvas', { width: size[0], height: size[1], 'aria-hidden': 'true' });
      const best = h('span', { class: 'tile-best' });
      const tile = h('a', { class: `tile ${game.tile || ''}`, href: `#/play/${game.id}` },
        canvas,
        h('span', { class: 'tile-name' }, game.name),
        h('span', { class: 'tile-about' }, game.about),
        best);
      tile.style.setProperty('--field', game.field);
      const preview = { game, ctx: canvas.getContext('2d'), best, time: game.previewStart || 0, active: false };
      for (const type of ['pointerenter', 'focus']) tile.addEventListener(type, () => { preview.active = true; });
      for (const type of ['pointerleave', 'blur']) tile.addEventListener(type, () => { preview.active = false; });
      previews.push(preview);
      return tile;
    }));
  }

  function drawPreview(p) {
    const { width, height } = p.ctx.canvas;
    p.ctx.save();
    p.ctx.clearRect(0, 0, width, height);
    p.game.preview(p.ctx, width, height, p.time);
    p.ctx.restore();
  }

  // Like a cabinet waiting for a coin, the big game plays itself.
  // The others start when you point at them.
  const moving = p => p.active || p.game.tile === 'featured';
  const previewLoop = loop(1 / 60,
    dt => { for (const p of previews) if (moving(p)) p.time += dt; },
    () => { for (const p of previews) if (moving(p)) drawPreview(p); });

  function showPreviews(on) {
    previewLoop.stop();
    if (!on) return;
    for (const p of previews) {
      p.active = false;
      p.best.textContent = bestOf(p.game) ? `Your best: ${number(bestOf(p.game))}` : '';
      drawPreview(p);
    }
    if (!reducedMotion.matches) previewLoop.start();
  }

  const bestOf = game => Number(tab.get(`best_${game.id}`)) || 0;

  // ---- The card over the game ----

  /** buttons: [[label, onClick], ...], main action first. */
  function showCard({ title, text, content, buttons = [] }) {
    card?.remove();
    card = h('div', { class: 'overlay' }, h('div', { class: 'card', role: 'group', 'aria-label': title },
      h('h2', {}, title),
      text && h('p', { class: 'note' }, text),
      content,
      buttons.length > 0 && h('div', { class: 'stack' },
        buttons.map(([label, onClick], i) => button(label, onClick, i ? 'btn-plain' : 'btn-coin')))));
    $('stage').append(card);
    card.querySelector('input, button:not(:disabled)')?.focus({ preventScroll: true });
    updateButtons();
  }

  function closeCard() {
    card?.remove();
    card = null;
    updateButtons();
  }

  function updateButtons() {
    const local = run && !run.over && !card && run.match.mode !== 'online';
    $('pauseBtn').hidden = !local || !run.instance?.start;
    $('restartBtn').hidden = !local;
  }

  function setInfo(game, text = '') {
    $('gameInfo').textContent = text ? `${game.name}: ${text}` : game.name;
    $('gameInfo').classList.toggle('plain', !text);
  }
  function setHint(text = '', touchText = text) { $('gameHint').textContent = touch.matches ? touchText : text; }

  // ---- Choosing how to play ----

  /** The controls, shown before you play and while it is paused. */
  function helpList(game) {
    const lines = (touch.matches ? game.help?.touch : game.help?.keys) || [];
    return lines.length > 0 && h('dl', { class: 'help' }, lines.map(([key, does]) => [h('dt', {}, key), h('dd', {}, does)]));
  }

  function optionFields(game) {
    return Object.entries(game.options || {}).map(([key, o]) => h('label', { class: 'inline' }, o.label,
      h('input', {
        type: 'number', min: o.min, max: o.max, value: optionsFor(game)[key], inputMode: 'numeric',
        oninput: e => { chosen[game.id][key] = clamp(parseInt(e.target.value, 10) || o.value, o.min, o.max); }
      })));
  }
  function optionsFor(game) {
    return chosen[game.id] ??= Object.fromEntries(Object.entries(game.options || {}).map(([key, o]) => [key, o.value]));
  }

  function showMenu(game) {
    closeRun();
    setInfo(game);
    setHint();
    showCard({
      title: game.name,
      content: h('div', { class: 'stack split' },
        h('div', { class: 'stack' },
          helpList(game),
          h('p', { class: 'group-label' }, game.levelsLabel || (game.levels ? 'Play the computer' : 'Play alone')),
          game.levels
            ? h('div', { class: 'choices' }, Object.entries(game.levels).map(([id, label]) =>
              button(label, () => startLocal(game, 'solo', id), 'btn-coin')))
            : button('Start', () => startLocal(game, 'solo'), 'btn-coin'),
          optionFields(game)),
        h('div', { class: 'stack' },
          h('p', { class: 'group-label' }, 'Play with friends'),
          h('div', { class: 'choices' },
            button('Host online', () => hostRoom(game)),
            button('Join online', () => askForCode(game))),
          button(game.duo === 'turns' ? 'Take turns on this device' : 'Two players on this device',
            () => startLocal(game, game.duo === 'turns' ? 'turns' : 'duo'))))
    });
  }

  function startLocal(game, mode, level) {
    const names = mode === 'solo' ? ['You'] : ['Player 1', 'Player 2'];
    play(game, {
      mode, level, round: 1, seed: newSeed(), options: { ...optionsFor(game) }, turn: 0, turnScores: [],
      players: names.map((name, i) => ({ id: i + 1, name, color: COLORS[i], you: true }))
    });
  }

  function playAgain() {
    const { game, match } = run;
    play(game, { ...match, round: match.round + 1, seed: newSeed(), turn: 0, turnScores: [] });
  }

  // ---- Playing a round ----

  function play(game, match) {
    closeRun();
    closeCard();
    setInfo(game);
    setHint();
    run = createRun(game, match);
    if (match.mode === 'online') startBoard();
    run.instance = game.play(run) || {};
    if (match.mode === 'turns') {
      run.instance.stop?.();
      showCard({
        title: `${match.players[match.turn].name}, your turn`,
        text: match.turn ? `${match.players[0].name} scored ${number(match.turnScores[0])}.` : 'Highest score wins.',
        buttons: [['Start', () => { closeCard(); run.instance.start?.(); }]]
      });
    }
    updateButtons();
  }

  function closeRun() {
    run?.close();
    run = null;
    $('stage').replaceChildren(...(card ? [card] : []));
  }

  /** What a game gets to work with (called s in the games). It is all cleaned up when the round closes. */
  function createRun(game, match) {
    const stage = $('stage');
    const ending = new AbortController();
    const cleanups = [];
    const receivers = [], goneHandlers = [];
    const online = match.mode === 'online';
    let points = 0, sentPoints = 0, sending = false, wide = false, clock = null;

    const s = {
      game, match, stage, instance: null, paused: false,
      over: false,   // your part of the round is finished

      /** True while a card covers the game, so it should ignore input. */
      get blocked() { return Boolean(card); },
      get points() { return points; },
      later(seconds, fn) {
        const timer = setTimeout(() => { if (!ending.signal.aborted) fn(); }, seconds * 1000);
        cleanups.push(() => clearTimeout(timer));
      },

      on(target, type, handler, options) {
        target.addEventListener(type, handler, { ...options, signal: ending.signal });
      },

      /** A canvas with W x H game units that always fits the stage. */
      canvas(W, H, draw) {
        wide = W / H > 1.4;
        return makeCanvas(draw, (width, height) => {
          const scale = Math.min(width / W, height / H);
          return { width: W * scale, height: H * scale, scale };
        });
      },
      /** A canvas that fills the stage, measured in screen pixels. */
      fullCanvas: draw => makeCanvas(draw, (width, height) => ({ width, height, scale: 1 })),

      /** Keys go to the game only while it is being played. Return true for keys you use. */
      onKey(handler) {
        s.on(document, 'keydown', e => {
          if (card || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, select')) return;
          if (handler(e.code, e) === true) e.preventDefault();
        });
      },

      /** Calls back with 'up', 'down', 'left' or 'right', and where the swipe began. */
      onSwipe(handler, repeat = false) {
        const swipes = new Map();
        s.on(stage, 'pointerdown', e => { if (!card) swipes.set(e.pointerId, { x: e.clientX, y: e.clientY, start: e }); });
        s.on(stage, 'pointermove', e => {
          const from = swipes.get(e.pointerId);
          if (!from) return;
          const dx = e.clientX - from.x, dy = e.clientY - from.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          handler(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'), from.start);
          if (repeat) Object.assign(from, { x: e.clientX, y: e.clientY });
          else swipes.delete(e.pointerId);
        });
        for (const type of ['pointerup', 'pointercancel']) s.on(window, type, e => swipes.delete(e.pointerId));
      },

      info: text => setInfo(game, text),
      /** The big number at the top of the game, such as the time left. */
      clock(number, label = '') {
        if (!clock) stage.append(clock = h('p', { class: 'clock' }, h('b'), h('span')));
        if (clock.firstChild.textContent !== `${number}`) clock.firstChild.textContent = number;
        if (clock.lastChild.textContent !== label) clock.lastChild.textContent = label;
      },
      /** Everyone's score in the corner. Online the hub does this for you. rows: [{ name, color, score, you, out }] */
      board(rows) {
        if (online) return;
        if (!board?.isConnected) stage.append(board = h('div', { class: 'board' }));
        fillBoard(rows);
      },
      hint(text, touchText = text) {
        const small = wide && stage.clientHeight > stage.clientWidth;
        setHint(text, small && touchText ? `${touchText} Turn your phone sideways for a bigger view.` : touchText);
      },

      // ---- Talking to the other players. Offline, emit still reaches your own onMessage. ----

      /** To everyone else. For things that change all the time, like positions. */
      tell(d) { if (online) Online.send({ type: 'msg', d }); },
      /** To everyone including you, in the same order for all. For things that must agree. */
      emit(d) {
        if (online) Online.send({ type: 'msg', d, all: true });
        else receivers.forEach(fn => fn(match.players[0].id, d));
      },
      onMessage(fn) { receivers.push(fn); },
      /** A player left the round, or finished their part of it. */
      onGone(fn) { goneHandlers.push(fn); },

      // ---- Scores and endings ----

      /** Your score so far. */
      score(value) {
        points = value;
        if (!online || sending) return;
        sending = true; // at most 5 times a second, and always the latest score
        s.later(0.2, () => {
          sending = false;
          if (s.over || points === sentPoints) return;
          sentPoints = points;
          Online.send({ type: 'score', score: points });
        });
      },

      /** Online: your part is over, but you can keep watching. */
      out(value = points) {
        if (s.over || !online) return;
        points = value;
        s.over = true;
        Online.send({ type: 'out', score: value });
      },

      /** The game has ended on this device. */
      finish({ title, text = '', score }) {
        if (s.over) return;
        if (online) {
          s.out(score ?? points);
          s.instance.stop?.();
          showCard({ title, text: `${score === undefined ? text : `You scored ${number(score)}.`} Waiting for the others to finish…` });
          return;
        }
        s.over = true;
        s.instance.stop?.();
        if (match.mode === 'turns') return finishTurn(s, score);
        let best = '';
        if (match.mode === 'solo' && game.scored) {
          best = score > bestOf(game) ? 'Your best so far!' : `Your best is ${number(bestOf(game))}.`;
          if (score > bestOf(game)) tab.set(`best_${game.id}`, score);
        }
        showCard({
          title,
          text: [text, best].filter(Boolean).join(' '),
          content: game.scored && score !== undefined && h('p', { class: 'big-score' }, number(score)),
          buttons: [['Play again', playAgain], ['Change mode', () => showMenu(game)], ['All games', () => go('#/')]]
        });
      },

      setPaused(paused) {
        if (!s.instance?.start || paused === s.paused || online || s.over) return;
        if (paused && card) return;
        s.paused = paused;
        if (paused) {
          s.instance.stop();
          showCard({ title: 'Paused', content: helpList(game), buttons: [
            ['Resume', () => s.setPaused(false)], ['Restart', playAgain], ['Change mode', () => showMenu(game)]
          ] });
        } else {
          closeCard();
          s.instance.start();
        }
      },

      // ---- Used by the hub, not by games ----

      receive(from, d) { receivers.forEach(fn => fn(from, d)); },
      gone(id) { goneHandlers.forEach(fn => fn(id)); },
      cleanup(fn) { cleanups.push(fn); },
      close() {
        s.instance?.stop?.();
        s.instance?.destroy?.();
        ending.abort();
        cleanups.forEach(fn => fn());
      }
    };

    function makeCanvas(draw, measure) {
      const el = h('canvas', { class: 'field', 'aria-label': `${game.name} board` });
      const ctx = el.getContext('2d');
      const canvas = {
        el, ctx, width: 0, height: 0, scale: 1,
        /** A pointer's position, in the same units you draw with. */
        at(e) {
          const box = el.getBoundingClientRect();
          return { x: (e.clientX - box.left) / canvas.scale, y: (e.clientY - box.top) / canvas.scale };
        }
      };
      stage.append(el);
      const fit = () => {
        const size = measure(stage.clientWidth, stage.clientHeight);
        if (!(size.width > 0 && size.height > 0)) return;
        Object.assign(canvas, size);
        const pixels = window.devicePixelRatio || 1;
        el.style.width = `${size.width}px`;
        el.style.height = `${size.height}px`;
        el.width = Math.round(size.width * pixels);
        el.height = Math.round(size.height * pixels);
        ctx.setTransform(size.scale * pixels, 0, 0, size.scale * pixels, 0, 0);
        draw();
      };
      const observer = new ResizeObserver(fit);
      observer.observe(stage);
      cleanups.push(() => observer.disconnect());
      if (document.fonts) s.on(document.fonts, 'loadingdone', () => { if (canvas.width) draw(); });
      return canvas;
    }

    return s;
  }

  function finishTurn(s, score) {
    const { game, match } = s;
    const turnScores = [...match.turnScores, score];
    if (match.turn === 0) return play(game, { ...match, turn: 1, turnScores });
    const [a, b] = turnScores;
    showCard({
      title: a === b ? 'Draw' : `${match.players[a > b ? 0 : 1].name} wins`,
      text: `${match.players[0].name} scored ${number(a)}. ${match.players[1].name} scored ${number(b)}.`,
      buttons: [['Play again', playAgain], ['Change mode', () => showMenu(game)], ['All games', () => go('#/')]]
    });
  }

  // ---- Online rooms ----

  const gameOf = id => games.find(g => g.id === id);
  const listNames = names => new Intl.ListFormat('en').format(names);

  /** Ask for a name once, then carry on. */
  function withName(title, then, back, text, ...fields) {
    const name = h('input', { value: tab.get('name') || '', maxLength: 16, required: true, autocomplete: 'nickname', placeholder: 'Your name' });
    showCard({
      title,
      text,
      content: h('form', {
        class: 'stack',
        onsubmit: e => { e.preventDefault(); tab.set('name', name.value.trim()); then(name.value.trim()); }
      }, ...fields, h('label', {}, 'Name other players will see', name),
      h('button', { class: 'btn-coin', type: 'submit' }, 'Continue'), button('Back', back))
    });
  }

  function connect(first, back) {
    const cancel = () => { Online.leave(); back(); };
    showCard({
      title: 'Connecting…',
      text: "If nobody has played for a while, the server can take up to a minute to wake up.",
      buttons: [['Cancel', cancel]]
    });
    const fail = text => {
      Online.leave();
      closeRun();
      showCard({ title: "Couldn't connect", text, buttons: [['Try again', () => connect(first, back)], ['Back', back]] });
    };
    Online.on.error = m => { if (!Online.room) fail(m.message); };
    Online.on.lost = wasInRoom => {
      if (!wasInRoom) return fail("Can't reach the game server. Check your internet connection and try again.");
      closeRun();
      showCard({ title: 'Connection lost', text: 'You have left the room.', buttons: [['Back', back]] });
    };
    Online.connect(first);
  }

  function hostRoom(game) {
    const back = () => showMenu(game);
    withName('Host online', name => connect({ type: 'create', name, game: game.id, max: game.online.max }, back), back);
  }

  /** "Host a room" on the home screen: pick the game here instead of opening it first. */
  function hostAnyGame(chosen = games[0].id) {
    const pick = h('select', {}, games.map(g =>
      h('option', { value: g.id, selected: g.id === chosen }, `${g.name} (up to ${g.online.max} players)`)));
    withName('Host a room', name => {
      const game = gameOf(pick.value);
      connect({ type: 'create', name, game: game.id, max: game.online.max }, () => hostAnyGame(game.id));
    }, () => go('#/'), 'You get a code to send to your friends.', h('label', {}, 'Game', pick));
  }

  function joinRoom(code, back) {
    withName(`Join room ${code}`, name => connect({ type: 'join', name, code }, back), back);
  }

  function askForCode(game) {
    const code = h('input', {
      class: 'code', inputMode: 'numeric', maxLength: 4, pattern: '[0-9]{4}', required: true,
      autocomplete: 'off', placeholder: '0000', 'aria-label': 'Room code'
    });
    showCard({
      title: 'Join online',
      text: 'Enter the 4-digit code from your friend.',
      content: h('form', {
        class: 'stack', onsubmit: e => { e.preventDefault(); joinRoom(code.value, () => showMenu(game)); }
      }, code, h('button', { class: 'btn-coin', type: 'submit' }, 'Continue'), button('Back', () => showMenu(game)))
    });
  }

  /** The waiting room. After a round it also shows the result. */
  function showLobby(result) {
    const { room, you, isOwner } = Online;
    const game = gameOf(room.game);
    const owner = Online.player(room.owner);
    const link = `${location.origin}${location.pathname}#/join/${room.code}`;
    const invite = h('p', { class: 'note' }, isOwner && room.players.length < 2
      ? 'Send friends the code or the link. You can start when someone joins.' : '');

    const copy = button('Copy link', async () => {
      try {
        await navigator.clipboard.writeText(link);
        copy.textContent = 'Copied';
      } catch {
        invite.textContent = link; // copying is blocked, so show it instead
      }
    });

    const scores = new Map(result?.results.map(r => [r.id, r.score]));
    const people = [...room.players].sort((a, b) => (scores.get(b.id) ?? -1) - (scores.get(a.id) ?? -1));
    const list = h('ul', { class: `people ${room.players.length > 5 && !result ? 'many' : ''}` }, (result ? people : room.players).map(p => {
      const dot = h('span', { class: 'dot' });
      dot.style.background = COLORS[p.color];
      return h('li', {}, dot,
        h('span', { class: 'person' }, p.id === you ? `${p.name} (you)` : p.name),
        result && scores.has(p.id) && game.online.scoreWord && h('span', {}, `${number(scores.get(p.id))} ${game.online.scoreWord}`),
        p.wins > 0 && h('span', { class: 'wins' }, `${p.wins} won`));
    }));

    const others = games.filter(g => g.online.max >= room.players.length || g === game);
    let title = game.name;
    if (result) {
      const names = result.winners.map(id => (id === you ? 'You' : result.results.find(r => r.id === id).name));
      title = !names.length ? 'Draw' : names.length === 1 && names[0] !== 'You' ? `${names[0]} wins` : `${listNames(names)} win`;
    }

    showCard({
      title,
      content: h('div', { class: 'stack split' },
        h('div', { class: 'stack' },
          h('div', { class: 'invite' }, h('p', { class: 'code', 'aria-label': `Room code ${room.code}` }, room.code), copy),
          list),
        h('div', { class: 'stack' }, room.playing
          ? h('p', { class: 'note' }, 'A round is being played. You join in the next one.')
          : isOwner
            ? [invite,
              h('button', { class: 'btn-coin', type: 'button', disabled: room.players.length < 2, onclick: () => startRound(game) },
                result ? 'Play again' : 'Start'),
              optionFields(game),
              h('label', { class: 'inline' }, 'Game', h('select', {
                onchange: e => {
                  const next = gameOf(e.target.value);
                  Online.send({ type: 'game', game: next.id, max: next.online.max });
                }
              }, others.map(g => h('option', { value: g.id, selected: g === game }, g.name))))]
            : h('p', { class: 'note' }, `Waiting for ${owner.name} to start.`),
        button('Leave room', () => { Online.leave(); showMenu(game); })))
    });
  }

  function startRound(game) {
    Online.send({ type: 'start', rule: game.online.rule, seconds: game.online.seconds, options: optionsFor(game) });
  }

  let lastResult = null;

  Online.on.room = (room, before) => {
    if (!before || before.game !== room.game) {
      lastResult = null;
      shown = null; // show the lobby even if this game's page is already open
      go(`#/play/${room.game}`);
      return;
    }
    if (run) {
      for (const p of before.players) if (p.playing && !Online.player(p.id)) run.gone(p.id);
      renderBoard();
    }
    if (!room.players.find(p => p.id === Online.you).playing && (!before.playing || !run)) showLobby(lastResult);
  };

  Online.on.start = m => {
    lastResult = null;
    play(gameOf(Online.room.game), {
      mode: 'online', round: m.round, seed: m.seed, options: m.options, seconds: m.seconds,
      players: m.players.map(id => {
        const p = Online.player(id);
        return { id, name: p.name, color: COLORS[p.color], you: id === Online.you };
      })
    });
  };

  Online.on.msg = m => run?.receive(m.from, m.d);
  Online.on.score = m => {
    Online.player(m.id).score = m.score;
    renderBoard();
  };
  Online.on.out = m => {
    Object.assign(Online.player(m.id), { out: true, score: m.score });
    renderBoard();
    if (m.id !== Online.you) run?.gone(m.id);
  };
  Online.on.end = m => {
    lastResult = m;
    if (run) {
      run.over = true;
      run.instance.stop?.();
      run.stage.querySelector('.board')?.remove();
    }
    showLobby(m);
  };

  /** Who is doing how well, in the corner while you play online. */
  let board = null;

  function startBoard() {
    const { game, match } = run;
    board = null;
    if (game.online.scoreWord && game.online.board !== false) {
      board = h('div', { class: 'board' });
      $('stage').append(board);
    }
    if (game.online.timed) {
      const ends = performance.now() + match.seconds * 1000;
      const current = run;
      const timer = setInterval(() => {
        current.timeLeft = Math.max(0, Math.ceil((ends - performance.now()) / 1000));
        renderBoard();
        if (current.timeLeft === 0) {
          clearInterval(timer);
          current.finish({ title: 'Time is up', score: current.points });
        }
      }, 250);
      current.cleanup(() => clearInterval(timer));
    }
    renderBoard();
  }

  function renderBoard() {
    if (!board?.isConnected || !Online.room) return;
    fillBoard(Online.room.players.filter(p => p.playing).map(p => (
      { name: p.id === Online.you ? 'You' : p.name, color: COLORS[p.color], score: p.score, out: p.out, you: p.id === Online.you }
    )), run.timeLeft);
  }

  function fillBoard(rows, timeLeft) {
    const { clientWidth, clientHeight } = $('stage');
    const room = clientWidth < 620 || clientHeight < 420 ? 3 : 10; // small screens show the top three, and you
    const sorted = [...rows].sort((a, b) => b.score - a.score);
    const shownRows = sorted.slice(0, room), you = sorted.find(p => p.you);
    if (you && !shownRows.includes(you)) shownRows[room - 1] = you;
    const state = JSON.stringify([shownRows, timeLeft]);
    if (board.dataset.state === state) return;
    board.dataset.state = state;
    board.replaceChildren(
      ...(timeLeft === undefined ? [] : [h('p', { class: 'time' }, `${timeLeft}s left`)]),
      ...shownRows.map(p => {
        const dot = h('span', { class: 'dot' });
        dot.style.background = p.color;
        return h('p', { class: `${p.out ? 'gone' : ''} ${p.you ? 'you' : ''}` }, dot, h('span', { class: 'person' }, p.name), h('b', {}, number(p.score)));
      }));
  }

  // ---- Navigation ----

  let shown = null;

  function go(hash) {
    location.hash = hash;
    navigate();
  }

  function navigate() {
    const hash = location.hash || '#/';
    if (hash === shown) return; // go() has already shown it
    shown = hash;
    const [, view, id] = hash.split('/');
    const game = view === 'play' ? gameOf(id) : null;
    const joining = view === 'join' && /^\d{4}$/.test(id || '');
    const hosting = view === 'host';
    if (!game && !joining && !hosting && hash !== '#/') return go('#/');

    const inRoom = game && Online.room?.game === game.id;
    if (!inRoom) Online.leave();
    closeRun();
    closeCard();

    const playing = Boolean(game || joining || hosting);
    $('homeView').hidden = playing;
    $('playView').hidden = !playing;
    $('joinForm').hidden = playing;
    $('gameActions').hidden = !playing;
    $('gameInfo').hidden = !playing;
    document.body.classList.toggle('playing', playing);
    document.body.style.setProperty('--field', game ? game.field : '');
    document.title = game ? `${game.name} | Game Hub` : 'Game Hub';
    showPreviews(!playing);
    scrollTo(0, 0);

    if (game) {
      setInfo(game);
      setHint();
      if (inRoom) showLobby();
      else showMenu(game);
    } else if (joining || hosting) {
      $('gameInfo').textContent = '';
      setHint();
      if (hosting) hostAnyGame();
      else joinRoom(id, () => go('#/'));
    }
  }

  function start() {
    renderTiles();
    document.fonts?.addEventListener('loadingdone', () => previews.forEach(drawPreview));

    // The code box is in the top bar and below the games.
    document.querySelectorAll('.join-form').forEach(form => form.addEventListener('submit', e => {
      e.preventDefault();
      const code = form.querySelector('input');
      go(`#/join/${code.value}`);
      code.value = '';
    }));

    // Blur after a click, or the next Space press would press the button again.
    $('pauseBtn').addEventListener('click', e => { e.currentTarget.blur(); run?.setPaused(true); });
    $('restartBtn').addEventListener('click', e => { e.currentTarget.blur(); if (run) playAgain(); });
    document.addEventListener('keydown', e => { if (e.code === 'Escape' && !e.repeat) run?.setPaused(!run.paused); });
    window.addEventListener('blur', () => run?.setPaused(true));

    // Browsers freeze hidden tabs. Online, that would keep everyone else waiting.
    let hiddenTimer;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(hiddenTimer);
      if (!document.hidden || !run) return;
      run.setPaused(true);
      if (run.match.mode !== 'online') return;
      hiddenTimer = setTimeout(() => { if (run && !run.over) run.finish({ title: 'You left the game window', score: 0 }); }, 8000);
    });

    window.addEventListener('hashchange', navigate);
    reducedMotion.addEventListener('change', () => showPreviews(!$('homeView').hidden));
    navigate();
  }

  document.addEventListener('DOMContentLoaded', start);

  return { register: game => games.push(game), h, clamp, loop, random };
})();
