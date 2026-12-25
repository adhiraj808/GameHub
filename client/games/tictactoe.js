/* Tic-tac-toe: against the computer or two players on one device. */
(() => {
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const COLORS = { X: '#ffffff', O: '#ffcf33' };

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

  function mount(s) {
    let board, turn, first, over, tally, computer, mistakes, timer;

    const cells = Array.from({ length: 9 }, (_, i) =>
      h('button', { class: 'ttt-cell', type: 'button', onclick: () => pick(i) }));
    const grid = h('div', { class: 'ttt', role: 'group', 'aria-label': 'Board' }, ...cells);
    s.stage.append(grid);

    function showMenu() {
      clearTimeout(timer);
      board = Array(9).fill(null);
      over = true;
      render();
      s.info('');
      s.hint('');
      const start = (vsComputer, chance) => () => {
        computer = vsComputer;
        mistakes = chance;
        tally = { X: 0, O: 0, draws: 0 };
        first = 'X';
        newRound();
      };
      s.overlay({
        title: 'Tic-tac-toe',
        content: h('div', { class: 'stack' },
          h('p', { class: 'group-label' }, 'Play the computer'),
          h('div', { class: 'choices' },
            h('button', { class: 'btn-coin', type: 'button', onclick: start(true, 0.45) }, 'Easy'),
            h('button', { class: 'btn-coin', type: 'button', onclick: start(true, 0) }, 'Unbeatable')),
          h('p', { class: 'group-label' }, 'Play a friend'),
          h('button', { class: 'btn-plain', type: 'button', onclick: start(false, 0) }, 'Same device'))
      });
    }

    const nameOf = mark => (computer ? (mark === 'X' ? 'You' : 'Computer') : mark);

    function newRound() {
      clearTimeout(timer);
      board = Array(9).fill(null);
      over = false;
      turn = first;
      s.closeOverlay();
      nextTurn();
    }

    function nextTurn() {
      render();
      showTally();
      if (computer) {
        s.hint(turn === 'X' ? 'Your turn. You are X.' : 'The computer is thinking.');
        if (turn === 'O') timer = setTimeout(() => place(chooseMove(board, mistakes)), 450);
      } else {
        s.hint(`${turn} to play.`);
      }
    }

    function pick(i) {
      if (over || board[i] || (computer && turn === 'O')) return;
      place(i);
    }

    function place(i) {
      board[i] = turn;
      const line = winningLine(board);
      if (!line && free(board).length) {
        turn = turn === 'X' ? 'O' : 'X';
        return nextTurn();
      }
      over = true;
      if (line) tally[turn]++; else tally.draws++;
      first = first === 'X' ? 'O' : 'X'; // take turns starting
      const winner = turn;
      showTally();
      s.hint('');
      s.updateButtons();
      render(line);
      // A moment to see the winning line before the card covers it.
      timer = setTimeout(() => s.overlay({
        title: !line ? 'Draw' : computer ? (winner === 'X' ? 'You win' : 'Computer wins') : `${winner} wins`,
        buttons: [
          { label: 'Next round', onClick: newRound },
          { label: 'Change mode', onClick: showMenu }
        ]
      }), 900);
    }

    function showTally() {
      s.info(`${nameOf('X')} ${tally.X}, ${nameOf('O')} ${tally.O}, ${tally.draws} drawn`);
    }

    function render(line = []) {
      cells.forEach((cell, i) => {
        const mark = board[i];
        cell.textContent = mark || '';
        cell.style.color = mark ? COLORS[mark] : '';
        cell.classList.toggle('won', line.includes(i));
        cell.disabled = over;
        cell.setAttribute('aria-label',
          `Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}: ${mark || 'empty'}`);
      });
    }

    showMenu();

    return {
      canRestart: () => !over,
      restart: newRound,
      destroy: () => clearTimeout(timer)
    };
  }

  const DEMO = [[4, 'X'], [0, 'O'], [2, 'X'], [6, 'O'], [3, 'X'], [5, 'O'], [8, 'X'], [1, 'O'], [7, 'X']];

  Hub.register({
    id: 'tictactoe',
    name: 'Tic-tac-toe',
    about: 'Three in a row against a friend or the computer.',
    field: '#a3245f',
    previewStart: 3,
    mount,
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
