/* Pong, on an 800 x 400 field so that it plays the same on every screen.
   Online, the first player's browser moves the ball and both see the same thing. */
(() => {
  const W = 800, H = 400;
  const PADDLE = { w: 12, h: 96, inset: 16, speed: 540 };
  const BALL = { r: 9, serve: 330, max: 860, speedUp: 1.08, maxRise: 360 };

  // miss: how far off the computer's aim can be. Past about 57 the ball gets by.
  const LEVELS = {
    easy: { speed: 0.55, miss: 95 },
    medium: { speed: 0.75, miss: 74 },
    hard: { speed: 1, miss: 63 }
  };

  const { clamp } = Hub;
  const { every } = Arena;

  function play(s) {
    const { match } = s;
    const online = match.mode === 'online', duo = match.mode === 'duo';
    const level = LEVELS[match.level];
    const matchPoint = clamp(parseInt(match.options.points, 10) || 10, 1, 99);
    const side = online && match.players[1].you ? 1 : 0;   // which paddle is mine
    const movesBall = side === 0;
    const names = level ? ['You', 'Computer'] : match.players.map(p => (online && p.you ? 'You' : p.name));

    let score = [0, 0], serveIn = 0, aim = 0, heardAt = performance.now(), ended = false;
    const paddles = [{ y: H / 2 }, { y: H / 2 }];   // y is the centre
    const ball = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
    const keys = new Set();

    const canvas = s.canvas(W, H, draw);
    const game = Hub.loop(1 / 120, step, draw);
    const send = every(40, () => s.tell(movesBall
      ? { k: 'ball', y: Math.round(paddles[0].y), b: [Math.round(ball.x), Math.round(ball.y)] }
      : { k: 'y', y: Math.round(paddles[1].y) }));

    if (duo) {
      s.hint('Player 1: W and S. Player 2: up and down arrows. Esc pauses.',
        'Each player drags up and down on their own half.');
    } else {
      const place = online ? `You are on the ${side ? 'right' : 'left'}. ` : '';
      s.hint(`${place}Move the mouse, or use W and S or the arrow keys.`, `${place}Drag up and down to move.`);
    }

    s.onMessage((from, d) => {
      if (d.k === 'y' && movesBall) paddles[1].y = clamp(Number(d.y) || 0, PADDLE.h / 2, H - PADDLE.h / 2);
      if (d.k === 'ball' && !movesBall) {
        heardAt = performance.now();
        paddles[0].y = d.y;
        [ball.x, ball.y] = d.b;
      }
      if (d.k === 'point') {
        score = d.score;
        showInfo();
        s.score(score[side]);
        if (Math.max(...score) >= matchPoint) end();
      }
    });
    // The other player gave up before the end, so you win even at 0 to 0.
    s.onGone(() => { if (!ended) s.out(Math.max(score[side], 1)); });

    function showInfo() { s.info(`${names[0]} ${score[0]}, ${names[1]} ${score[1]}. First to ${matchPoint}.`); }

    function serve(direction) {
      Object.assign(ball, { x: W / 2, y: H / 2, vx: BALL.serve * direction, vy: (Math.random() * 2 - 1) * BALL.serve * 0.8 });
      serveIn = 0.8;
      pickAim();
    }

    function point(winner) {
      const next = [...score];
      next[winner]++;
      serve(winner === 0 ? 1 : -1);
      s.emit({ k: 'point', score: next });
    }

    function end() {
      if (ended) return;
      ended = true;
      const winner = score[0] > score[1] ? 0 : 1;
      if (online) s.out(score[side]);
      else s.finish({ title: names[winner] === 'You' ? 'You win' : `${names[winner]} wins`, text: `${score[0]} to ${score[1]}.` });
      game.stop();
    }

    // ---- Moving ----

    function step(dt) {
      const wasd = keys.has('KeyS') - keys.has('KeyW'), arrows = keys.has('ArrowDown') - keys.has('ArrowUp');
      if (duo) {
        move(paddles[0], wasd * PADDLE.speed * dt);
        move(paddles[1], arrows * PADDLE.speed * dt);
      } else {
        move(paddles[side], clamp(wasd + arrows, -1, 1) * PADDLE.speed * dt);
      }
      if (online) send(dt);
      if (!movesBall) return;
      if (level) moveComputer(dt);
      if (serveIn > 0) { serveIn -= dt; return; }
      moveBall(dt);
    }

    function move(paddle, by) { paddle.y = clamp(paddle.y + by, PADDLE.h / 2, H - PADDLE.h / 2); }

    function moveBall(dt) {
      const { r } = BALL;
      const before = ball.x;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.y < r) { ball.y = 2 * r - ball.y; ball.vy = Math.abs(ball.vy); }
      if (ball.y > H - r) { ball.y = 2 * (H - r) - ball.y; ball.vy = -Math.abs(ball.vy); }

      // Compare with the last position, so a fast ball can't skip over a paddle.
      const left = PADDLE.inset + PADDLE.w + r, right = W - left;
      if (ball.vx < 0 && before >= left && ball.x < left && touches(paddles[0])) bounce(paddles[0], left);
      else if (ball.vx > 0 && before <= right && ball.x > right && touches(paddles[1])) bounce(paddles[1], right);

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
      if (!level) return;
      const rush = 0.75 + 0.25 * Math.abs(ball.vx) / BALL.max; // fast balls are harder to judge
      aim = (Math.random() * 2 - 1) * level.miss * rush * 1.1;
    }

    function moveComputer(dt) {
      const gap = (ball.vx > 0 ? landingY() + aim : H / 2) - paddles[1].y;
      const most = PADDLE.speed * level.speed * dt;
      if (Math.abs(gap) > 4) move(paddles[1], clamp(gap, -most, most));
    }

    /** Where the ball will reach the right paddle, bounces included. */
    function landingY() {
      const { r } = BALL;
      const time = (W - PADDLE.inset - PADDLE.w - r - ball.x) / ball.vx;
      const span = H - 2 * r;
      const y = (((ball.y - r + ball.vy * time) % (2 * span)) + 2 * span) % (2 * span);
      return r + (y > span ? 2 * span - y : y);
    }

    // ---- Input ----

    s.onKey(code => {
      if (!['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'].includes(code)) return false;
      keys.add(code);
      return true;
    });
    s.on(document, 'keyup', e => keys.delete(e.code));
    s.on(window, 'blur', () => keys.clear());

    // Drag anywhere. The paddle follows the movement, so a thumb resting below
    // the field never covers the ball.
    const drags = new Map();
    s.on(s.stage, 'pointerdown', e => {
      if (s.blocked) return;
      const { x, y } = canvas.at(e);
      drags.set(e.pointerId, { paddle: paddles[duo ? (x < W / 2 ? 0 : 1) : side], y });
      s.stage.setPointerCapture(e.pointerId);
    });
    s.on(s.stage, 'pointermove', e => {
      if (e.pointerType === 'mouse' && !duo) { // just move the mouse, no button needed
        if (game.running && !s.blocked) move(paddles[side], canvas.at(e).y - paddles[side].y);
        return;
      }
      const drag = drags.get(e.pointerId);
      if (!drag || !game.running) return;
      const { y } = canvas.at(e);
      move(drag.paddle, (y - drag.y) * 1.3);
      drag.y = y;
    });
    for (const type of ['pointerup', 'pointercancel']) s.on(window, type, e => drags.delete(e.pointerId));

    // ---- Drawing ----

    function draw() {
      const { ctx } = canvas;
      drawField(ctx, paddles[0].y, paddles[1].y, ball, score);
      if (!movesBall && game.running && performance.now() - heardAt > 1500) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 20px Figtree, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Waiting for the other player. Their game window has to be visible.', W / 2, H - 40);
      }
    }

    serve(Math.random() < 0.5 ? 1 : -1);
    showInfo();
    game.start();
    return { start: game.start, stop: () => { keys.clear(); game.stop(); } };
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
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(score[0], W * 0.3, 92);
      ctx.fillText(score[1], W * 0.7, 92);
    }
    ctx.fillStyle = '#7af0e4';
    ctx.fillRect(PADDLE.inset, y1 - PADDLE.h / 2, PADDLE.w, PADDLE.h);
    ctx.fillStyle = '#ff9a8a';
    ctx.fillRect(W - PADDLE.inset - PADDLE.w, y2 - PADDLE.h / 2, PADDLE.w, PADDLE.h);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL.r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Goes from a to b and back again, once every period seconds. */
  const sweep = (t, period, a, b) => a + (b - a) * (1 - Math.abs(((t / period) % 1) * 2 - 1));

  Hub.register({
    id: 'pong',
    name: 'Pong',
    about: 'The classic. First to 10, or any score you like.',
    field: '#0b5c63',
    help: { keys: [['Mouse or W S', 'Move your paddle']], touch: [['Drag anywhere', 'Move your paddle']] },
    levels: { easy: 'Easy', medium: 'Medium', hard: 'Hard' },
    options: { points: { label: 'Points to win', min: 1, max: 99, value: 10 } },
    online: { max: 2, rule: 'score', seconds: 900, scoreWord: 'points', board: false },
    previewStart: 1.1,
    play,
    preview(ctx, w, height, t) {
      const scale = w / W, tall = height / scale, middle = tall / 2;
      const x = sweep(t, 3.2, 37, W - 37), y = sweep(t, 2.3, 9, tall - 9);
      const left = clamp(y + Math.sin(t * 1.7) * 22, 48, tall - 48);
      const right = clamp(y + Math.cos(t * 1.3) * 22, 48, tall - 48);
      const near = x / W; // each paddle follows the ball while it is on that side
      ctx.scale(scale, scale);
      drawField(ctx, middle + (left - middle) * (1 - near) ** 0.5, middle + (right - middle) * near ** 0.5,
        { x, y }, null, tall);
    }
  });
})();
