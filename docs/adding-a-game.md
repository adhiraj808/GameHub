# Adding a game

A game is one JavaScript file that calls `Hub.register()`. The hub gives it a card on the home screen, the pause and restart buttons, the game-over screen, and score saving.

This is a complete game: click as many dots as you can in 20 seconds.

## 1. Create `client/games/dots.js`

```js
(() => {
  const W = 600, H = 400, R = 30;

  function drawDot(ctx, x, y) {
    ctx.fillStyle = '#ffcf33';
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
  }

  function mount(s) {
    let x = W / 2, y = H / 2, score, time;
    const canvas = s.canvas(W, H, draw);
    const game = Hub.loop(1 / 60, step, draw);

    function start() {
      score = 0;
      time = 20;
      s.paused = false;
      s.closeOverlay();
      s.info('0');
      s.hint('Click the dots.', 'Tap the dots.');
      game.start();
      s.updateButtons();
    }

    function step(dt) {
      time -= dt;
      if (time > 0) return;
      game.stop();
      s.gameOver('Time is up', score);
    }

    function draw() {
      canvas.ctx.fillStyle = '#221850';
      canvas.ctx.fillRect(0, 0, W, H);
      drawDot(canvas.ctx, x, y);
    }

    s.on(canvas.el, 'pointerdown', e => {
      const p = canvas.at(e);
      if (!game.running || Math.hypot(p.x - x, p.y - y) > R) return;
      s.info(String(++score));
      x = R + Math.random() * (W - 2 * R);
      y = R + Math.random() * (H - 2 * R);
    });

    start();

    return {
      canPause: () => game.running,
      pause: () => game.stop(),
      resume: () => game.start(),
      restart: () => { game.stop(); start(); },
      destroy: () => game.stop()
    };
  }

  Hub.register({
    id: 'dots',
    name: 'Dots',
    about: 'Hit as many dots as you can in 20 seconds.',
    field: '#3b2a8c',
    scored: true,
    mount,
    preview(ctx, w, h, t) {
      drawDot(ctx, w / 2 + Math.cos(t) * 120, h / 2 + Math.sin(t * 2) * 80);
    }
  });
})();
```

## 2. Load it

Add this line with the other games at the bottom of `client/index.html`. Their order is the order on the home screen.

```html
<script src="games/dots.js"></script>
```

## 3. Give it a leaderboard

Add the game's `id` to `SCORE_GAMES` in `backend/games.py`, with the highest score that is really possible. The server refuses anything above it.

```python
"dots": 200,
```

Skip this step, and leave out `scored: true`, if the game has no score.

## What you pass to `Hub.register`

| Field | What it is |
| --- | --- |
| `id` | Short name used in the address and the database. Don't change it later, or saved scores are lost. |
| `name`, `about` | The title and one line of text on the card |
| `field` | The game's colour. White text has to be readable on it. |
| `scored` | `true` to keep a best score |
| `preview(ctx, w, h, t)` | Draws the picture on the card. `t` is in seconds. |
| `previewStart` | Optional. The `t` to show before anyone points at the card. |
| `featured` | Optional. Makes the card large. |
| `mount(s)` | Starts the game and returns its controls |

## What `mount` returns

Everything is optional. A button only appears if the game supports it.

| Function | When it is called |
| --- | --- |
| `pause()`, `resume()`, `canPause()` | The Pause button, Esc, or switching to another window. Provide all three, or none. |
| `restart()`, `canRestart()` | The Restart and Play again buttons. A game that calls `s.gameOver` needs `restart`. |
| `destroy()` | The player leaves. Stop your loops and timers here. |

Call `s.updateButtons()` when the answer from `canPause` or `canRestart` changes.

## What `s` can do

| Call | What it does |
| --- | --- |
| `s.canvas(W, H, draw)` | Adds a canvas that fits any screen. Always draw in W x H units. `canvas.at(event)` gives a pointer's position in the same units. |
| `s.onKey(fn)` | Calls `fn(code, event)` for each key press, such as `'ArrowUp'` or `'KeyW'`. Return `true` for keys you use. |
| `s.onSwipe(fn)` | Calls `fn` with `'up'`, `'down'`, `'left'` or `'right'` |
| `s.on(target, type, fn)` | Like `addEventListener`, but removed when the game closes |
| `s.info(text)` | Text in the top bar, usually the score |
| `s.hint(text, touchText)` | Instructions under the game, with an optional version for touch screens |
| `s.overlay({ title, text, content, buttons })` | Shows a card over the game. `s.closeOverlay()` removes it. |
| `s.gameOver(title, score)` | Shows the final score and saves it |
| `s.saveScore(score)` | Saves a score without showing anything |

`Hub.loop(1 / 60, step, draw)` runs `step(dt)` 60 times a second on every screen. Move things by speed times `dt`, and the game plays the same everywhere.
