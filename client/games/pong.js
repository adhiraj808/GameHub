/* Pong: against the computer, two players on one keyboard, or online.

   Everything is measured on an 800 x 400 field and in units per second, so the
   game plays the same on every screen and both online players see the same thing. */
(() => {
  const W = 800, H = 400;
  const PADDLE = { w: 12, h: 96, inset: 16, speed: 540 };
  const BALL = { r: 9, serve: 330, max: 860, speedUp: 1.08, maxRise: 360 };
  const LEFT = '#7af0e4', RIGHT = '#ff9a8a', WHITE = '#ffffff';

  // miss: how far off the computer's aim can be. Past about 57 the ball gets by.
  const LEVELS = {
    easy: { label: 'Easy', speed: 0.55, miss: 95 },
    medium: { label: 'Medium', speed: 0.75, miss: 74 },
    hard: { label: 'Hard', speed: 1, miss: 63 }
  };

  const { h, clamp } = Hub;

  function mount(s) {
    let mode = '';               // 'ai', 'local' or 'online'
    let level = 'medium';
    let matchPoint = 10;
    let names = ['', ''];
    let score = [0, 0];
    let playing = false;
    let serveIn = 0;
    let aim = 0;
    let net = null;              // { ws, side, lastState } while online
    const keys = new Set();
    const p1 = { y: H / 2 }, p2 = { y: H / 2 };   // y is the paddle's centre
    const ball = { x: W / 2, y: H / 2, vx: 0, vy: 0 };

    const canvas = s.canvas(W, H, draw);
    const game = Hub.loop(1 / 120, step, () => {
      draw();
      if (playing && net) sendPosition();
    });

    // ---- Menus ----

    function button(label, onClick, main) {
      return h('button', { class: main ? 'btn-coin' : 'btn-plain', type: 'button', onclick: onClick }, label);
    }

    function showMenu() {
      disconnect();
      game.stop();
      playing = false;
      mode = '';
      s.info('');
      s.hint('');
      const points = h('input', { type: 'number', min: 1, max: 99, value: matchPoint, inputMode: 'numeric' });
      const read = () => { matchPoint = clamp(parseInt(points.value, 10) || 10, 1, 99); };
      s.overlay({
        title: 'Pong',
        content: h('div', { class: 'stack' },
          h('p', { class: 'group-label' }, 'Play the computer'),
          h('div', { class: 'choices' }, ...Object.entries(LEVELS).map(([id, l]) =>
            button(l.label, () => { read(); level = id; startLocal('ai'); }, true))),
          h('p', { class: 'group-label' }, 'Play a friend'),
          h('div', { class: 'choices' },
            button('Host online', () => { read(); hostOnline(); }),
            button('Join online', joinOnline)),
          button('Same device', () => { read(); startLocal('local'); }),
          h('label', { class: 'inline' }, 'Points to win', points))
      });
    }

    function startLocal(newMode) {
      mode = newMode;
      names = mode === 'ai' ? ['You', 'Computer'] : ['Left', 'Right'];
      if (mode === 'ai') {
        s.hint('Move with W and S, the arrow keys, or by dragging. Esc pauses.',
          'Drag up and down to move. Turn your phone sideways for a bigger field.');
      } else {
        s.hint('Left player: W and S. Right player: up and down arrows. Esc pauses.',
          'Each player drags up and down on their own half of the screen.');
      }
      begin();
    }

    // ---- Match ----

    function begin() {
      score = [0, 0];
      p1.y = p2.y = H / 2;
      keys.clear();
      playing = true;
      s.paused = false;
      serve(Math.random() < 0.5 ? 1 : -1);
      s.closeOverlay();
      showInfo();
      game.start();
      s.updateButtons();
    }

    function serve(direction) {
      ball.x = W / 2;
      ball.y = H / 2;
      ball.vx = BALL.serve * direction;
      ball.vy = (Math.random() * 2 - 1) * BALL.serve * 0.8;
      serveIn = 0.8;
      pickAim();
    }

    function showInfo() {
      s.info(`${names[0]} ${score[0]}, ${names[1]} ${score[1]}. First to ${matchPoint}.`);
    }

    function point(side) {
      score[side]++;
      showInfo();
      if (score[side] < matchPoint) return serve(side === 0 ? 1 : -1);
      playing = false;
      game.stop();
      if (net) {
        sendPosition();
        send({ type: 'gameOver', score }); // the server saves it and tells both players
      } else {
        const title = mode === 'ai' ? (side === 0 ? 'You win' : 'Computer wins') : `${names[side]} player wins`;
        s.overlay({
          title, text: `${score[0]} to ${score[1]}`,
          buttons: [
            { label: 'Play again', onClick: begin },
            { label: 'Change mode', onClick: showMenu }
          ]
        });
      }
    }

    function step(dt) {
      const up = keys.has('ArrowUp'), down = keys.has('ArrowDown');
      const w = keys.has('KeyW'), sKey = keys.has('KeyS');
      if (mode === 'local') {
        move(p1, (sKey - w) * PADDLE.speed * dt);
        move(p2, (down - up) * PADDLE.speed * dt);
      } else {
        const mine = net?.side === 'guest' ? p2 : p1;
        move(mine, ((down || sKey) - (up || w)) * PADDLE.speed * dt);
      }
      if (net?.side === 'guest') return; // the host's browser moves the ball
      if (mode === 'ai') moveComputer(dt);
      if (serveIn > 0) { serveIn -= dt; return; }
      moveBall(dt);
    }

    function move(paddle, by) {
      paddle.y = clamp(paddle.y + by, PADDLE.h / 2, H - PADDLE.h / 2);
    }

    function moveBall(dt) {
      const { r } = BALL;
      const before = ball.x;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y < r) { ball.y = 2 * r - ball.y; ball.vy = Math.abs(ball.vy); }
      if (ball.y > H - r) { ball.y = 2 * (H - r) - ball.y; ball.vy = -Math.abs(ball.vy); }

      // Compare with the last position, so a fast ball can't skip over a paddle.
      const faceL = PADDLE.inset + PADDLE.w + r, faceR = W - faceL;
      if (ball.vx < 0 && before >= faceL && ball.x < faceL && touches(p1)) bounce(p1, faceL);
      else if (ball.vx > 0 && before <= faceR && ball.x > faceR && touches(p2)) bounce(p2, faceR);

      if (ball.x < -r) point(1);
      else if (ball.x > W + r) point(0);
    }

    const touches = paddle => Math.abs(ball.y - paddle.y) < PADDLE.h / 2 + BALL.r;

    function bounce(paddle, x) {
      ball.x = x;
      ball.vx = -Math.sign(ball.vx) * Math.min(Math.abs(ball.vx) * BALL.speedUp, BALL.max);
      ball.vy = clamp((ball.y - paddle.y) / (PADDLE.h / 2), -1, 1) * BALL.maxRise;
      pickAim();
    }

    // ---- Computer player ----

    function pickAim() {
      const rush = 0.75 + 0.25 * Math.abs(ball.vx) / BALL.max; // fast balls are harder to judge
      aim = (Math.random() * 2 - 1) * LEVELS[level].miss * rush * 1.1;
    }

    function moveComputer(dt) {
      const target = ball.vx > 0 ? landingY() + aim : H / 2;
      const gap = target - p2.y;
      const most = PADDLE.speed * LEVELS[level].speed * dt;
      if (Math.abs(gap) > 4) move(p2, clamp(gap, -most, most));
    }

    /** Where the ball will reach the right paddle, bounces included. */
    function landingY() {
      const { r } = BALL;
      const time = (W - PADDLE.inset - PADDLE.w - r - ball.x) / ball.vx;
      const span = H - 2 * r;
      const y = (((ball.y - r + ball.vy * time) % (2 * span)) + 2 * span) % (2 * span);
      return r + (y > span ? 2 * span - y : y);
    }

    // ---- Online ----

    function send(msg) {
      if (net?.ws.readyState === WebSocket.OPEN) net.ws.send(JSON.stringify(msg));
    }

    function sendPosition() {
      if (net.side === 'guest') send({ type: 'input', y: Math.round(p2.y) });
      else send({ type: 'state', y: Math.round(p1.y), ball: [Math.round(ball.x), Math.round(ball.y)], score });
    }

    function disconnect() {
      if (!net) return;
      const { ws } = net;
      net = null; // first, so the close event below is ignored
      ws.close();
    }

    function connect(firstMessage) {
      disconnect();
      const ws = new WebSocket(Hub.wsUrl);
      const mine = net = { ws, side: '', lastState: 0 };
      ws.onopen = () => {
        if (Hub.token) send({ type: 'auth', token: Hub.token });
        send(firstMessage);
      };
      ws.onmessage = e => { if (net === mine) receive(JSON.parse(e.data)); };
      ws.onclose = () => {
        if (net !== mine) return;
        net = null;
        endOnline('Connection lost', "Can't reach the game server. Check that it is running, then try again.");
      };
    }

    function endOnline(title, text) {
      disconnect();
      playing = false;
      game.stop();
      s.overlay({ title, text, buttons: [{ label: 'Back to Pong menu', onClick: showMenu }] });
    }

    function hostOnline() {
      s.overlay({ title: 'Host online', text: 'Getting a room code…', buttons: [{ label: 'Cancel', onClick: showMenu }] });
      connect({ type: 'host', matchPoint });
    }

    function joinOnline() {
      const code = h('input', {
        class: 'code', inputMode: 'numeric', maxLength: 4, pattern: '[0-9]{4}', required: true,
        autocomplete: 'off', placeholder: '0000', 'aria-label': 'Room code'
      });
      s.overlay({
        title: 'Join online',
        text: 'Enter the 4-digit code from your friend.',
        content: h('form', {
          class: 'stack',
          onsubmit: e => {
            e.preventDefault();
            connect({ type: 'join', code: code.value });
          }
        }, code, h('button', { class: 'btn-coin', type: 'submit' }, 'Join room'), button('Back', showMenu))
      });
    }

    function receive(msg) {
      switch (msg.type) {
        case 'hosted':
          s.overlay({
            title: 'Your room code',
            content: h('p', { class: 'code' }, msg.code),
            text: 'Give this code to a friend. The game starts when they join.',
            buttons: [{ label: 'Cancel', onClick: showMenu }]
          });
          break;
        case 'start': {
          mode = 'online';
          net.side = msg.side;
          net.lastState = performance.now();
          matchPoint = msg.matchPoint;
          names = msg.side === 'host' ? ['You', msg.names[1]] : [msg.names[0], 'You'];
          const place = `You are on the ${msg.side === 'host' ? 'left' : 'right'}.`;
          s.hint(`${place} Move with W and S, the arrow keys, or by dragging.`,
            `${place} Drag up and down to move.`);
          begin();
          break;
        }
        case 'state': {
          net.lastState = performance.now();
          p1.y = msg.y;
          [ball.x, ball.y] = msg.ball;
          const changed = msg.score[0] !== score[0] || msg.score[1] !== score[1];
          score = msg.score;
          if (changed) showInfo();
          break;
        }
        case 'input':
          if (Number.isFinite(msg.y)) p2.y = clamp(msg.y, PADDLE.h / 2, H - PADDLE.h / 2);
          break;
        case 'gameOver': {
          playing = false;
          game.stop();
          score = msg.score;
          draw();
          showInfo();
          const won = (score[0] > score[1]) === (net.side === 'host');
          s.overlay({
            title: won ? 'You win' : `${names[net.side === 'host' ? 1 : 0]} wins`,
            text: `${score[0]} to ${score[1]}. ${msg.saved ? 'Saved to your stats.' : 'This match was not added to your stats.'}`,
            buttons: [
              { label: 'Play again', onClick: offerRematch },
              { label: 'Leave', onClick: showMenu }
            ]
          });
          break;
        }
        case 'rematchOffered': {
          const note = s.stage.querySelector('.overlay .note');
          if (note) note.textContent = 'Your opponent wants to play again.';
          break;
        }
        case 'opponentLeft':
          endOnline('Your opponent left', 'Host a new room or join another one to keep playing.');
          break;
        case 'error':
          endOnline("Couldn't join", msg.message);
          break;
      }
    }

    function offerRematch() {
      s.overlay({
        title: 'Play again', text: 'Waiting for your opponent…',
        buttons: [{ label: 'Leave', onClick: showMenu }]
      });
      send({ type: 'rematch' });
    }

    // ---- Input ----

    s.onKey(code => {
      if (!['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'].includes(code)) return false;
      keys.add(code);
      return true;
    });
    s.on(document, 'keyup', e => keys.delete(e.code));
    s.on(window, 'blur', () => keys.clear());

    // Drag anywhere on the stage. The paddle follows the movement, so a thumb
    // resting below the field never covers the ball.
    const drags = new Map();
    s.on(s.stage, 'pointerdown', e => {
      if (!playing || s.blocked) return;
      const { x, y } = canvas.at(e);
      const paddle = mode === 'local' ? (x < W / 2 ? p1 : p2) : net?.side === 'guest' ? p2 : p1;
      drags.set(e.pointerId, { paddle, y });
      s.stage.setPointerCapture(e.pointerId);
    });
    s.on(s.stage, 'pointermove', e => {
      const drag = drags.get(e.pointerId);
      if (!drag || !playing || s.paused) return;
      const { y } = canvas.at(e);
      move(drag.paddle, (y - drag.y) * 1.3);
      drag.y = y;
    });
    for (const type of ['pointerup', 'pointercancel']) s.on(s.stage, type, e => drags.delete(e.pointerId));

    // ---- Drawing ----

    function draw() {
      const { ctx } = canvas;
      drawField(ctx, p1.y, p2.y, playing || score[0] || score[1] ? ball : null, score);
      if (playing && net?.side === 'guest' && performance.now() - net.lastState > 1500) {
        ctx.fillStyle = WHITE;
        ctx.font = '600 20px Figtree, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Waiting for the host. Their game window needs to stay visible.', W / 2, H - 40);
      }
    }

    showMenu();

    return {
      canPause: () => playing && mode !== 'online',
      canRestart: () => playing && mode !== 'online',
      pause: () => { keys.clear(); game.stop(); },
      resume: () => game.start(),
      restart: () => { game.stop(); begin(); },
      destroy: () => { game.stop(); disconnect(); }
    };
  }

  function drawField(ctx, y1, y2, ball, score, height = H) {
    ctx.clearRect(0, 0, W, height);
    ctx.fillStyle = 'rgba(0, 0, 0, .28)';
    ctx.fillRect(0, 0, W, height);
    ctx.fillStyle = 'rgba(255, 255, 255, .22)';
    for (let y = 10; y < height; y += 32) ctx.fillRect(W / 2 - 3, y, 6, 16);
    if (score) {
      ctx.font = '72px Bungee, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(score[0], W * 0.3, 92);
      ctx.fillText(score[1], W * 0.7, 92);
    }
    ctx.fillStyle = LEFT;
    ctx.fillRect(PADDLE.inset, y1 - PADDLE.h / 2, PADDLE.w, PADDLE.h);
    ctx.fillStyle = RIGHT;
    ctx.fillRect(W - PADDLE.inset - PADDLE.w, y2 - PADDLE.h / 2, PADDLE.w, PADDLE.h);
    if (!ball) return;
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL.r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Goes from a to b and back again, once every period seconds. */
  const sweep = (t, period, a, b) => a + (b - a) * (1 - Math.abs(((t / period) % 1) * 2 - 1));

  Hub.register({
    id: 'pong',
    name: 'Pong',
    about: 'Play the computer, a friend beside you, or someone online.',
    field: '#0b5c63',
    featured: true,
    previewStart: 1.1,
    mount,
    preview(ctx, w, height, t) {
      const scale = w / W, tall = height / scale, middle = tall / 2;
      const x = sweep(t, 3.2, 37, W - 37), y = sweep(t, 2.3, 9, tall - 9);
      const left = clamp(y + Math.sin(t * 1.7) * 22, 48, tall - 48);
      const right = clamp(y + Math.cos(t * 1.3) * 22, 48, tall - 48);
      // Each paddle only follows the ball while it is on that player's side.
      const near = x / W;
      ctx.scale(scale, scale);
      drawField(ctx, middle + (left - middle) * (1 - near) ** 0.5, middle + (right - middle) * near ** 0.5,
        { x, y }, null, tall);
    }
  });
})();
