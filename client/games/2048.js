/* 2048: slide the tiles, join equal ones, reach 2048 and keep going. */
(() => {
  const N = 4, SIZE = 500, GAP = 12;
  const CELL = (SIZE - GAP * (N + 1)) / N;
  const SLIDE = 0.11; // seconds
  const KEYS = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right'
  };
  // Tile colour and text colour. Tiles get darker and stronger as they grow.
  const TILES = {
    2: ['#fff3dc', '#5b2c00'], 4: ['#ffe3ae', '#5b2c00'], 8: ['#ffcc6b', '#5b2c00'],
    16: ['#ffb02e', '#4a2300'], 32: ['#ff9180', '#4a1200'], 64: ['#ff6a5c', '#3d0a05'],
    128: ['#f0578f', '#38001a'], 256: ['#c77dff', '#2a0045'], 512: ['#8f86ff', '#120a4d'],
    1024: ['#5fdcf0', '#00323b'], 2048: ['#c9f26b', '#1f3300']
  };
  const TOP_TILE = ['#1b1642', '#ffffff'];

  /** Move every tile one way. Returns where each tile goes and the points won. */
  function slide(tiles, direction) {
    const vertical = direction === 'up' || direction === 'down';
    const forward = direction === 'down' || direction === 'right';
    const moves = [];
    let points = 0, changed = false;
    for (let line = 0; line < N; line++) {
      const inLine = tiles
        .filter(t => (vertical ? t.c : t.r) === line)
        .sort((a, b) => (vertical ? a.r - b.r : a.c - b.c) * (forward ? -1 : 1));
      let slot = 0, last = null;
      for (const t of inLine) {
        const joins = last && !last.joined && last.v === t.v;
        const index = joins ? slot - 1 : slot++;
        const at = forward ? N - 1 - index : index;
        const move = { v: t.v, fromR: t.r, fromC: t.c, r: vertical ? at : line, c: vertical ? line : at };
        if (move.r !== t.r || move.c !== t.c) changed = true;
        if (joins) {
          last.joined = move.gone = true;
          points += t.v * 2;
        } else {
          last = move;
        }
        moves.push(move);
      }
    }
    return { moves, points, changed };
  }

  function mount(s) {
    let tiles, moves, progress, score, reached, over;

    const canvas = s.canvas(SIZE, SIZE, draw);
    const animation = Hub.loop(1 / 120, dt => {
      progress = Math.min(1, progress + dt / SLIDE);
      if (progress === 1) land();
    }, draw);

    function reset() {
      saveUnfinished();
      animation.stop();
      tiles = [];
      moves = null;
      score = 0;
      reached = over = false;
      addTile();
      addTile();
      s.closeOverlay();
      s.info('0');
      s.hint('Slide with the arrow keys or W A S D. Equal tiles join together.', 'Swipe to slide. Equal tiles join together.');
      draw();
      s.updateButtons();
    }

    /** Leaving or restarting halfway still counts what you scored. */
    function saveUnfinished() {
      if (score && !over) s.saveScore(score);
    }

    function addTile() {
      const free = [];
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) if (!tiles.some(t => t.r === r && t.c === c)) free.push({ r, c });
      }
      tiles.push({ ...free[Math.floor(Math.random() * free.length)], v: Math.random() < 0.9 ? 2 : 4 });
    }

    function play(direction) {
      if (s.blocked || over) return;
      if (moves) land(); // a fast player shouldn't have to wait for the animation
      if (s.blocked || over) return;
      const result = slide(tiles, direction);
      if (!result.changed) return;
      moves = result.moves;
      score += result.points;
      s.info(score.toLocaleString());
      progress = 0;
      animation.start();
    }

    function land() {
      animation.stop();
      tiles = moves.filter(m => !m.gone).map(m => ({ r: m.r, c: m.c, v: m.joined ? m.v * 2 : m.v }));
      moves = null;
      addTile();
      draw();
      if (!['up', 'down', 'left', 'right'].some(d => slide(tiles, d).changed)) {
        over = true;
        s.gameOver('No moves left', score);
      } else if (!reached && tiles.some(t => t.v >= 2048)) {
        reached = true;
        s.overlay({
          title: 'You made 2048',
          text: 'Keep going to raise your score, or start again.',
          buttons: [
            { label: 'Keep going', onClick: () => s.closeOverlay() },
            { label: 'New game', onClick: reset }
          ]
        });
      }
    }

    function draw() {
      const { ctx } = canvas;
      drawBoard(ctx);
      if (!moves) return tiles?.forEach(t => drawTile(ctx, t.r, t.c, t.v));
      const p = 1 - (1 - progress) ** 2;
      for (const m of moves) drawTile(ctx, m.fromR + (m.r - m.fromR) * p, m.fromC + (m.c - m.fromC) * p, m.v);
    }

    s.onKey((code, e) => {
      if (!KEYS[code]) return false;
      if (!e.repeat) play(KEYS[code]);
      return true;
    });
    s.onSwipe(play);
    reset();

    return {
      restart: reset,
      destroy: () => { animation.stop(); saveUnfinished(); }
    };
  }

  function drawBoard(ctx) {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(0, 0, 0, .3)';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(255, 255, 255, .08)';
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) ctx.fillRect(at(c), at(r), CELL, CELL);
  }
  const at = i => GAP + i * (CELL + GAP);

  function drawTile(ctx, r, c, value) {
    const [fill, text] = TILES[value] || TOP_TILE;
    ctx.fillStyle = fill;
    ctx.fillRect(at(c), at(r), CELL, CELL);
    ctx.fillStyle = text;
    ctx.font = `${[0, 50, 46, 38, 30, 25, 21][String(value).length]}px Bungee, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, at(c) + CELL / 2, at(r) + CELL / 2 + 3);
  }

  Hub.register({
    id: '2048',
    name: '2048',
    about: 'Slide and join tiles to reach 2048.',
    field: '#b04a0c',
    scored: true,
    previewStart: 0.2,
    mount,
    preview(ctx, w, height, t) {
      // Two rows of the board: the top pair slides together, waits, and starts over.
      const p = Math.min(1, Math.max(0, (t % 2.4) - 0.5) / 0.25);
      const scale = w / SIZE;
      ctx.scale(scale, scale);
      ctx.translate(0, (height / scale - SIZE) / 2);
      drawBoard(ctx);
      const still = [[0, 1, 4], [0, 3, 2], [1, 0, 1024], [2, 0, 256], [2, 1, 64], [2, 2, 16], [3, 1, 8], [3, 3, 2]];
      for (const tile of still) drawTile(ctx, ...tile);
      if (p < 1) {
        drawTile(ctx, 1, 1, 512);
        drawTile(ctx, 1, 3 - 2 * p, 512);
      } else {
        drawTile(ctx, 1, 1, 1024);
      }
    }
  });
})();
