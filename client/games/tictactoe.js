/* Tic-tac-toe: against the computer, on one device, or online. */
(() => {
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const COLORS = { X: '#ffffff', O: '#ffcf33' };
  const MISTAKES = { easy: 0.45, unbeatable: 0 };

  const { h } = Hub;
  const winningLine = b => LINES.find(([i, j, k]) => b[i] && b[i] === b[j] && b[i] === b[k]);
  const free = b => b.flatMap((v, i) => (v ? [] : [i]));

  /** Best result O can force from here: 1 win, 0 draw, -1 loss. */
  function outlook(b, turn) {
    if (winningLine(b)) return turn === 'O' ? -1 : 1; // the other player just won
    const moves = free(b);
    if (!moves.length) return 0;
    const results = moves.map(i => {
      b[i] = turn;
      const result = outlook(b, turn === 'O' ? 'X' : 'O');
      b[i] = null;
      return result;
    });
    return turn === 'O' ? Math.max(...results) : Math.min(...results);
  }

  function chooseMove(b, mistakes) {
    const moves = free(b);
    const any = list => list[Math.floor(Math.random() * list.length)];
    if (Math.random() < mistakes) return any(moves);
    const rated = moves.map(i => {
      b[i] = 'O';
      const result = outlook(b, 'X');
      b[i] = null;
      return { i, result };
    });
    const best = Math.max(...rated.map(m => m.result));
    return any(rated.filter(m => m.result === best)).i;
  }

  function play(s) {
    const { match } = s;
    const solo = match.mode === 'solo', online = match.mode === 'online';
    const people = { X: match.players[0], O: solo ? { name: 'Computer' } : match.players[1] };
    const board = Array(9).fill(null);
    let turn = match.round % 2 ? 'X' : 'O'; // take turns starting
    let over = false;

    const cells = board.map((_, i) => h('button', { class: 'ttt-cell', type: 'button', onclick: () => pick(i) }));
    s.stage.append(h('div', { class: 'ttt', role: 'group', 'aria-label': 'Board' }, cells));

    const myTurn = () => (solo ? turn === 'X' : !online || people[turn].you);

    function nextTurn() {
      render();
      const mark = `You are ${people.X.you ? 'X' : 'O'}.`;
      if (match.mode === 'duo') s.hint(`${people[turn].name} (${turn}) to play.`);
      else s.hint(myTurn() ? `Your turn. ${mark}` : `${people[turn].name} is thinking. ${mark}`);
      if (solo && turn === 'O') s.later(0.45, () => s.emit({ k: 'mark', i: chooseMove(board, MISTAKES[match.level]) }));
    }

    function pick(i) {
      if (!s.blocked && !over && !board[i] && myTurn()) s.emit({ k: 'mark', i });
    }

    s.onMessage((from, d) => {
      if (d.k !== 'mark' || over || board[d.i] !== null || (online && from !== people[turn].id)) return;
      board[d.i] = turn;
      const line = winningLine(board);
      if (!line && free(board).length) {
        turn = turn === 'X' ? 'O' : 'X';
        return nextTurn();
      }
      over = true;
      s.hint();
      render(line);
      // A moment to see the winning line before the card covers it.
      const winner = line && people[turn];
      s.later(0.9, () => (online
        ? s.out(winner?.you ? 1 : 0)
        : s.finish({ title: !line ? 'Draw' : solo && turn === 'X' ? 'You win' : `${winner.name} wins` })));
    });
    s.onGone(() => { if (!over) s.out(1); });

    function render(line = []) {
      cells.forEach((cell, i) => {
        const mark = board[i];
        cell.textContent = mark || '';
        cell.style.color = mark ? COLORS[mark] : '';
        cell.classList.toggle('won', line.includes(i));
        cell.disabled = over;
        cell.setAttribute('aria-label', `Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}: ${mark || 'empty'}`);
      });
    }

    nextTurn();
    return {};
  }

  const DEMO = [[4, 'X'], [0, 'O'], [2, 'X'], [6, 'O'], [3, 'X'], [5, 'O'], [8, 'X'], [1, 'O'], [7, 'X']];

  Hub.register({
    id: 'tictactoe',
    name: 'Tic-tac-toe',
    about: 'Three in a row wins. Quick to play with a friend.',
    field: '#a3245f',
    levels: { easy: 'Easy', unbeatable: 'Unbeatable' },
    online: { max: 2, rule: 'score', seconds: 600 },
    previewStart: 3,
    play,
    preview(ctx, w, height, t) {
      ctx.fillStyle = 'rgba(0, 0, 0, .25)';
      ctx.fillRect(0, 0, w, height);
      const cell = height / 3.4, left = w / 2 - cell * 1.5, top = height / 2 - cell * 1.5;
      ctx.fillStyle = 'rgba(255, 255, 255, .3)';
      for (const i of [1, 2]) {
        ctx.fillRect(left + cell * i - 3, top, 6, cell * 3);
        ctx.fillRect(left, top + cell * i - 3, cell * 3, 6);
      }
      ctx.lineWidth = 14;
      for (const [i, mark] of DEMO.slice(0, Math.floor((t * 1.7) % (DEMO.length + 3)))) {
        const x = left + cell * ((i % 3) + 0.5), y = top + cell * (Math.floor(i / 3) + 0.5), r = cell * 0.25;
        ctx.strokeStyle = COLORS[mark];
        ctx.beginPath();
        if (mark === 'O') {
          ctx.arc(x, y, r, 0, Math.PI * 2);
        } else {
          ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
          ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
        }
        ctx.stroke();
      }
    }
  });
})();
