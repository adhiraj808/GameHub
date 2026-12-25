/* Breakout: clear the bricks with three balls. Each new level is faster. */
(() => {
  const W = 560, H = 620;
  const COLS = 8, ROWS = 6, GAP = 6, TOP = 70, SIDE = 14, BRICK_H = 22;
  const BRICK_W = (W - SIDE * 2 - GAP * (COLS - 1)) / COLS;
  const ROW_COLORS = ['#ff7d6e', '#ffab4a', '#ffd84a', '#8fe36b', '#5fdcf0', '#d3b2ff'];
  const PADDLE = { w: 96, h: 14, y: H - 40, speed: 640 };
  const R = 8;

  const { clamp } = Hub;

  const brickAt = (row, col) => ({
    x: SIDE + col * (BRICK_W + GAP), y: TOP + row * (BRICK_H + GAP), row
  });

  function mount(s) {
    let bricks, ball, paddleX, balls, level, score, held;
    const keys = new Set();

    const canvas = s.canvas(W, H, draw);
    const game = Hub.loop(1 / 120, step, draw);

    function reset() {
      paddleX = W / 2;
      balls = 3;
      level = 1;
      score = 0;
      keys.clear();
      s.paused = false;
      buildLevel();
      s.closeOverlay();
      s.hint('Move with the mouse or arrow keys. Click or press Space to launch. Esc pauses.', 'Drag to move. Tap to launch the ball.');
      game.start();
      s.updateButtons();
    }

    function buildLevel() {
      bricks = [];
      for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) bricks.push(brickAt(row, col));
      holdBall();
    }

    function holdBall() {
      held = true;
      ball = { x: paddleX, y: PADDLE.y - R, vx: 0, vy: 0 };
      showInfo();
    }

    function showInfo() {
      s.info(`${score.toLocaleString()}. Level ${level}, ${balls} ${balls === 1 ? 'ball' : 'balls'} left.`);
    }

    const speed = () => Math.min(360 + level * 40, 680);

    function launch() {
      if (!held || !game.running || s.blocked) return;
      held = false;
      aimBall((Math.random() - 0.5) * 0.8);
    }

    /** Send the ball upwards. lean goes from -1 (hard left) to 1 (hard right). */
    function aimBall(lean) {
      const angle = lean * 1.05;
      ball.vx = Math.sin(angle) * speed();
      ball.vy = -Math.cos(angle) * speed();
    }

    function movePaddle(x) {
      paddleX = clamp(x, PADDLE.w / 2, W - PADDLE.w / 2);
    }

    function step(dt) {
      const right = keys.has('ArrowRight') || keys.has('KeyD');
      const left = keys.has('ArrowLeft') || keys.has('KeyA');
      movePaddle(paddleX + (right - left) * PADDLE.speed * dt);
      if (held) { ball.x = paddleX; return; }

      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      if (ball.x < R) { ball.x = R; ball.vx = Math.abs(ball.vx); }
      if (ball.x > W - R) { ball.x = W - R; ball.vx = -Math.abs(ball.vx); }
      if (ball.y < R) { ball.y = R; ball.vy = Math.abs(ball.vy); }

      const onPaddle = ball.vy > 0 && ball.y + R >= PADDLE.y && ball.y < PADDLE.y + PADDLE.h
        && Math.abs(ball.x - paddleX) < PADDLE.w / 2 + R;
      if (onPaddle) {
        ball.y = PADDLE.y - R;
        aimBall(clamp((ball.x - paddleX) / (PADDLE.w / 2), -1, 1));
      }
      hitBrick();

      if (ball.y > H + R) {
        balls--;
        if (balls) return holdBall();
        showInfo();
        game.stop();
        s.gameOver('Game over', score);
      }
    }

    function hitBrick() {
      const i = bricks.findIndex(b => {
        const dx = ball.x - clamp(ball.x, b.x, b.x + BRICK_W);
        const dy = ball.y - clamp(ball.y, b.y, b.y + BRICK_H);
        return dx * dx + dy * dy < R * R;
      });
      if (i < 0) return;
      const [b] = bricks.splice(i, 1);

      // Bounce off whichever side the ball has gone into the least.
      const cx = b.x + BRICK_W / 2, cy = b.y + BRICK_H / 2;
      const inX = BRICK_W / 2 + R - Math.abs(ball.x - cx);
      const inY = BRICK_H / 2 + R - Math.abs(ball.y - cy);
      if (inX < inY) ball.vx = Math.sign(ball.x - cx) * Math.abs(ball.vx);
      else ball.vy = Math.sign(ball.y - cy) * Math.abs(ball.vy);

      score += (ROWS - b.row) * 10;
      showInfo();
      if (!bricks.length) {
        level++;
        buildLevel();
      }
    }

    function draw() {
      drawField(canvas.ctx, W, H);
      for (const b of bricks) drawBrick(canvas.ctx, b);
      drawPaddle(canvas.ctx, paddleX, PADDLE.y);
      drawBall(canvas.ctx, ball.x, ball.y);
    }

    s.onKey(code => {
      if (code === 'Space') { launch(); return true; }
      if (!['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(code)) return false;
      keys.add(code);
      return true;
    });
    s.on(document, 'keyup', e => keys.delete(e.code));
    s.on(window, 'blur', () => keys.clear());
    s.on(s.stage, 'pointermove', e => { if (game.running && !s.blocked) movePaddle(canvas.at(e).x); });
    s.on(s.stage, 'pointerdown', e => { if (game.running && !s.blocked) movePaddle(canvas.at(e).x); });
    s.on(s.stage, 'click', launch);

    reset();

    return {
      canPause: () => game.running,
      pause: () => { keys.clear(); game.stop(); },
      resume: () => game.start(),
      restart: () => { game.stop(); reset(); },
      destroy: () => game.stop()
    };
  }

  function drawField(ctx, w, height) {
    ctx.clearRect(0, 0, w, height);
    ctx.fillStyle = 'rgba(0, 0, 0, .3)';
    ctx.fillRect(0, 0, w, height);
  }
  function drawBrick(ctx, b) {
    ctx.fillStyle = ROW_COLORS[b.row];
    ctx.fillRect(b.x, b.y, BRICK_W, BRICK_H);
  }
  function drawPaddle(ctx, x, y) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - PADDLE.w / 2, y, PADDLE.w, PADDLE.h);
  }
  function drawBall(ctx, x, y) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
  }

  const sweep = (t, period, a, b) => a + (b - a) * (1 - Math.abs(((t / period) % 1) * 2 - 1));
  const KNOCKED_OUT = new Set(['5-2', '5-3', '4-3', '5-6', '4-2', '3-3', '5-4']);

  Hub.register({
    id: 'breakout',
    name: 'Breakout',
    about: 'Clear every brick with three balls.',
    field: '#1c4fb0',
    scored: true,
    previewStart: 0.7,
    mount,
    preview(ctx, w, height, t) {
      const scale = w / W, floor = height / scale;
      ctx.scale(scale, scale);
      drawField(ctx, W, floor);
      ctx.save();
      ctx.translate(0, -TOP + 16);
      for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) if (!KNOCKED_OUT.has(`${row}-${col}`)) drawBrick(ctx, brickAt(row, col));
      }
      ctx.restore();
      const x = sweep(t, 4.1, 60, W - 60);
      drawPaddle(ctx, clamp(x, 48, W - 48), floor - 30);
      drawBall(ctx, x, sweep(t, 1.9, floor - 38, 196));
    }
  });
})();
