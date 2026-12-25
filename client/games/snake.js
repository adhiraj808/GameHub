/* Snake: alone, two on one device, or up to 10 online on a bigger board.
   With others, the last snake alive wins. Each device moves its own snakes. */
(() => {
  const CELL = 30;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const WASD = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
  const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

  const same = (a, b) => a[0] === b[0] && a[1] === b[1];

  function play(s) {
    const { match } = s;
    const alone = match.mode === 'solo', duo = match.mode === 'duo';
    const [cols, rows] = alone ? [20, 20] : duo ? [30, 20] : [44, 28];
    const count = match.players.length;
    const snakes = match.players.map((p, i) => {
      const fromLeft = i % 2 === 0;
      const y = alone ? 10 : Math.floor((i + 1) * rows / (count + 1));
      const x = alone ? 8 : fromLeft ? 5 : cols - 6, back = fromLeft ? -1 : 1;
      return { ...p, color: alone ? '#c9f26b' : p.color, alive: true, dir: [-back, 0], turns: [], cells: [[x, y], [x + back, y], [x + 2 * back, y]] };
    });
    const me = snakes.find(p => p.you), mine = snakes.filter(p => p.you);
    const rand = Hub.random(match.seed);
    const apples = [];
    for (let i = alone ? 1 : 1 + Math.ceil(count / 2); i > 0; i--) apples.push(freeCell(rand));
    let started = !alone, wait = alone ? 0 : 2, ended = false;

    const canvas = s.canvas(cols * CELL, rows * CELL, draw);
    const game = Hub.loop(1 / 60, step, draw);

    if (alone) {
      s.hint('Arrow keys or W A S D. Press any direction to start. Esc pauses.', 'Swipe in any direction to start.');
    } else if (duo) {
      s.hint('Player 1: W A S D. Player 2: arrow keys. Make the other snake crash.', 'Each player swipes on their own half. Make the other snake crash.');
    } else {
      s.hint('Arrow keys or W A S D. The last snake alive wins.', 'Swipe to turn. The last snake alive wins.');
    }

    function taken(cell) { return snakes.some(p => p.alive && p.cells.some(c => same(c, cell))); }
    function freeCell(random = Math.random) {
      const free = [];
      for (let x = 0; x < cols; x++) {
        for (let y = 0; y < rows; y++) if (!taken([x, y]) && !apples.some(a => a && same(a, [x, y]))) free.push([x, y]);
      }
      return free.length ? free[Math.floor(random() * free.length)] : null;
    }

    function turn(snake, name) {
      if (s.blocked || !game.running || !snake.alive) return;
      const next = DIRS[name], last = snake.turns.at(-1) || snake.dir;
      // Remember up to two quick turns. Turning straight back is not possible.
      const back = next[0] === -last[0] && next[1] === -last[1];
      if (!back) started = true;
      if (!back && !same(next, last) && snake.turns.length < 2) snake.turns.push(next);
    }

    function step(dt) {
      if (!started || ended || (wait -= dt) > 0) return;
      wait += 1 / (alone ? Math.min(7 + (me.cells.length - 3) / 6, 15) : 8); // moves per second
      const moving = mine.filter(p => p.alive);
      for (const p of moving) {
        p.dir = p.turns.shift() || p.dir;
        p.head = [p.cells[0][0] + p.dir[0], p.cells[0][1] + p.dir[1]];
        p.eats = apples.findIndex(a => a && same(a, p.head));
        if (p.eats < 0) p.cells.pop(); // before the check: the tail's square is free to enter
      }
      const crashed = moving.filter(p => p.head[0] < 0 || p.head[1] < 0 || p.head[0] >= cols || p.head[1] >= rows
        || taken(p.head) || moving.some(o => o !== p && same(o.head, p.head)));
      for (const p of moving) {
        if (crashed.includes(p)) continue;
        p.cells.unshift(p.head);
        s.tell({ k: 'move', h: p.head, g: p.eats >= 0 ? 1 : 0 });
        if (p.eats >= 0) s.emit({ k: 'eat', i: p.eats, at: p.head, next: freeCell() });
      }
      for (const p of crashed) s.emit({ k: 'dead', id: p.id });
      if (me.alive) s.score(alone ? me.cells.length - 3 : me.cells.length);
      showInfo();
      if (alone) {
        if (!me.alive) finish('Game over');
        else if (!apples[0]) finish('You filled the board');
      } else if (duo && crashed.length) {
        const left = snakes.filter(p => p.alive);
        ended = true;
        s.finish({ title: left.length ? `${left[0].name} wins` : 'Draw' });
      }
    }

    function finish(title) {
      ended = true;
      s.finish({ title, score: me.cells.length - 3 });
    }

    s.onMessage((from, d) => {
      if (d.k === 'move') {
        const p = snakes.find(o => o.id === from);
        if (!p.alive) return;
        p.dir = [d.h[0] - p.cells[0][0], d.h[1] - p.cells[0][1]];
        p.cells.unshift(d.h);
        if (!d.g) p.cells.pop();
      } else if (d.k === 'eat') {
        if (apples[d.i] && same(apples[d.i], d.at)) apples[d.i] = d.next; // or somebody else was first
      } else if (d.k === 'dead') {
        const p = snakes.find(o => o.id === d.id);
        p.alive = false;
        if (p === me && match.mode === 'online') {
          s.out(me.cells.length);
          s.hint('You crashed. The round ends when one snake is left.');
        }
      }
    });
    s.onGone(id => { snakes.find(p => p.id === id).alive = false; showInfo(); });

    function showInfo() {
      s.info(alone ? `${me.cells.length - 3}` : `${snakes.filter(p => p.alive).length} snakes left. You are ${me.cells.length} long.`);
      if (duo) s.info(snakes.map(p => `${p.name} ${p.cells.length}`).join(', '));
    }

    function draw() {
      const { ctx } = canvas;
      drawBoard(ctx, cols, rows);
      for (const a of apples) if (a) drawApple(ctx, a);
      for (const p of snakes) if (p.alive || alone) drawSnake(ctx, p.cells, p.dir, p.color);
      if (!alone && wait > 0.3 && started) {
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '60px Bungee, sans-serif';
        ctx.fillText('Get ready', cols * CELL / 2, rows * CELL / 2);
        if (!duo) {
          ctx.font = '800 24px Figtree, sans-serif';
          ctx.fillText('You', (me.cells[0][0] + 0.5) * CELL, (me.cells[0][1] - 0.6) * CELL);
        }
      }
    }

    s.onKey(code => {
      if (WASD[code]) turn(me, WASD[code]);
      else if (ARROWS[code]) turn(duo ? snakes[1] : me, ARROWS[code]);
      else return false;
      return true;
    });
    s.onSwipe((name, start) => {
      if (!duo) return turn(me, name);
      const box = s.stage.getBoundingClientRect();
      const second = box.width >= box.height ? start.clientX > box.left + box.width / 2 : start.clientY > box.top + box.height / 2;
      turn(snakes[second ? 1 : 0], name);
    }, true);

    if (!alone) s.score(me.cells.length);
    showInfo();
    game.start();
    return { start: game.start, stop: game.stop };
  }

  function drawBoard(ctx, cols, rows) {
    ctx.clearRect(0, 0, cols * CELL, rows * CELL);
    ctx.fillStyle = 'rgba(0, 0, 0, .22)';
    ctx.fillRect(0, 0, cols * CELL, rows * CELL);
    ctx.fillStyle = 'rgba(0, 0, 0, .1)';
    for (let x = 0; x < cols; x++) for (let y = x % 2; y < rows; y += 2) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
  }
  function drawApple(ctx, [x, y]) {
    ctx.fillStyle = '#ff6a5c';
    ctx.beginPath();
    ctx.arc((x + 0.5) * CELL, (y + 0.54) * CELL, CELL * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c9f26b';
    ctx.beginPath();
    ctx.ellipse((x + 0.62) * CELL, (y + 0.14) * CELL, CELL * 0.17, CELL * 0.08, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  function drawSnake(ctx, cells, dir, color) {
    const at = ([x, y]) => [(x + 0.5) * CELL, (y + 0.5) * CELL];
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const [width, paint] of [[CELL * 0.86, 'rgba(0, 0, 0, .35)'], [CELL * 0.72, color]]) {
      ctx.strokeStyle = paint;
      ctx.lineWidth = width;
      ctx.beginPath();
      cells.forEach((c, i) => (i ? ctx.lineTo(...at(c)) : ctx.moveTo(...at(c))));
      ctx.stroke();
    }
    const [hx, hy] = at(cells[0]);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(hx, hy, CELL * 0.46, 0, Math.PI * 2); ctx.fill();
    for (const side of [-1, 1]) {
      const ex = hx + (dir[0] * 0.14 + dir[1] * side * 0.21) * CELL, ey = hy + (dir[1] * 0.14 + dir[0] * side * 0.21) * CELL;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(ex, ey, CELL * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0d3b22';
      ctx.beginPath(); ctx.arc(ex + dir[0] * 2, ey + dir[1] * 2, CELL * 0.08, 0, Math.PI * 2); ctx.fill();
    }
  }

  // The lap the snake runs on the home screen.
  const lap = [];
  for (let x = 2; x < 13; x++) lap.push([x, 2]);
  for (let y = 2; y < 7; y++) lap.push([13, y]);
  for (let x = 13; x > 2; x--) lap.push([x, 7]);
  for (let y = 7; y > 2; y--) lap.push([2, y]);

  Hub.register({
    id: 'snake',
    name: 'Snake',
    about: 'Eat and grow, or make other snakes crash.',
    field: '#12693b',
    help: { keys: [['Arrows or W A S D', 'Turn']], touch: [['Swipe', 'Turn']] },
    scored: true,
    online: { max: 10, rule: 'last', seconds: 240, scoreWord: 'long' },
    previewStart: 1.6,
    play,
    preview(ctx, w, height, t) {
      const at = i => lap[((i % lap.length) + lap.length) % lap.length];
      const head = Math.floor(t * 8);
      const body = Array.from({ length: 9 }, (_, i) => at(head - i)), next = at(head + 1);
      ctx.scale(w / (16 * CELL), height / (10 * CELL));
      drawBoard(ctx, 16, 10);
      drawApple(ctx, at(Math.floor(head / 16) * 16 + 16));
      drawSnake(ctx, body, [next[0] - body[0][0], next[1] - body[0][1]], '#c9f26b');
    }
  });
})();
