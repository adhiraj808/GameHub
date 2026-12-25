/* Snake: eat apples, grow, don't hit the walls or yourself. */
(() => {
  const N = 20, CELL = 30, SIZE = N * CELL;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const KEYS = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right'
  };

  function mount(s) {
    let snake, apple, dir, turns, score, wait, started;

    const canvas = s.canvas(SIZE, SIZE, draw);
    const game = Hub.loop(1 / 60, step, draw);

    function reset() {
      snake = [[8, 10], [7, 10], [6, 10]]; // head first
      dir = DIRS.right;
      turns = [];
      score = 0;
      wait = 0;
      started = false;
      placeApple();
      s.paused = false;
      s.closeOverlay();
      s.info('0');
      s.hint('Arrow keys or W A S D. Press any direction to start. Esc pauses.', 'Swipe in any direction to start.');
      game.start();
      s.updateButtons();
    }

    const onSnake = (x, y) => snake.some(([a, b]) => a === x && b === y);

    function placeApple() {
      const free = [];
      for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (!onSnake(x, y)) free.push([x, y]);
      apple = free.length ? free[Math.floor(Math.random() * free.length)] : null;
    }

    function turn(name) {
      if (s.blocked || !game.running) return;
      const next = DIRS[name];
      const last = turns.at(-1) || dir;
      // Remember up to two quick turns. Turning straight back is not possible.
      const straight = next[0] === last[0] && next[1] === last[1];
      const back = next[0] === -last[0] && next[1] === -last[1];
      if (!started && !back) {
        started = true;
        s.updateButtons(); // it can be paused from now on
      }
      if (!straight && !back && turns.length < 2) turns.push(next);
    }

    function step(dt) {
      if (!started) return;
      wait -= dt;
      if (wait > 0) return;
      wait += 1 / Math.min(7 + score / 6, 15); // moves per second, faster as you grow
      dir = turns.shift() || dir;

      const head = [snake[0][0] + dir[0], snake[0][1] + dir[1]];
      const eating = apple && head[0] === apple[0] && head[1] === apple[1];
      if (!eating) snake.pop(); // before the check: the tail's square is free to enter
      if (head.some(v => v < 0 || v >= N) || onSnake(...head)) return finish('Game over');
      snake.unshift(head);
      if (eating) {
        score++;
        s.info(String(score));
        placeApple();
        if (!apple) finish('You filled the board');
      }
    }

    function finish(title) {
      game.stop();
      s.gameOver(title, score);
    }

    function draw() {
      drawBoard(canvas.ctx, N, N, snake, apple, dir);
    }

    s.onKey(code => {
      if (!KEYS[code]) return false;
      turn(KEYS[code]);
      return true;
    });
    s.onSwipe(turn, true);
    reset();

    return {
      canPause: () => game.running && started,
      pause: () => game.stop(),
      resume: () => game.start(),
      restart: () => { game.stop(); reset(); },
      destroy: () => game.stop()
    };
  }

  function drawBoard(ctx, cols, rows, snake, apple, dir) {
    ctx.clearRect(0, 0, cols * CELL, rows * CELL);
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < rows; y++) {
        ctx.fillStyle = (x + y) % 2 ? 'rgba(0, 0, 0, .3)' : 'rgba(0, 0, 0, .22)';
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }
    if (apple) {
      ctx.fillStyle = '#ff6a5c';
      ctx.beginPath();
      ctx.arc((apple[0] + 0.5) * CELL, (apple[1] + 0.5) * CELL, CELL * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
    snake.forEach(([x, y], i) => {
      ctx.fillStyle = i ? '#c9f26b' : '#f0ffc2';
      ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
    });
    const [hx, hy] = snake[0];
    ctx.fillStyle = '#0d3b22';
    for (const side of [-1, 1]) {
      const ex = (hx + 0.5 + dir[0] * 0.18 + dir[1] * side * 0.22) * CELL;
      const ey = (hy + 0.5 + dir[1] * 0.18 + dir[0] * side * 0.22) * CELL;
      ctx.beginPath();
      ctx.arc(ex, ey, CELL * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The lap the snake runs on the home screen.
  const COLS = 16, ROWS = 10, lap = [];
  for (let x = 2; x < 13; x++) lap.push([x, 2]);
  for (let y = 2; y < 7; y++) lap.push([13, y]);
  for (let x = 13; x > 2; x--) lap.push([x, 7]);
  for (let y = 7; y > 2; y--) lap.push([2, y]);

  Hub.register({
    id: 'snake',
    name: 'Snake',
    about: 'Eat, grow, and stay off the walls.',
    field: '#12693b',
    scored: true,
    previewStart: 1.6,
    mount,
    preview(ctx, w, height, t) {
      const at = i => lap[((i % lap.length) + lap.length) % lap.length];
      const head = Math.floor(t * 8);
      const body = Array.from({ length: 9 }, (_, i) => at(head - i));
      const next = at(head + 1);
      const apple = at(Math.floor(head / 16) * 16 + 16);
      ctx.scale(w / (COLS * CELL), height / (ROWS * CELL));
      drawBoard(ctx, COLS, ROWS, body, apple, [next[0] - body[0][0], next[1] - body[0][1]]);
    }
  });
})();
