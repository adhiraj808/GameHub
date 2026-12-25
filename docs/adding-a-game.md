# Adding a game

A game is one JavaScript file that calls `Hub.register()`. The hub gives it a card on the home screen, the menu, pause and restart, the result screen, and online rooms.

This is a complete game: click as many dots as you can in 20 seconds. It works alone, on one device by taking turns, and online with 10 people.

## 1. Create `client/games/dots.js`

```js
(() => {
  const W = 600, H = 400, R = 30, SECONDS = 20;

  function drawDot(ctx, x, y) {
    ctx.fillStyle = '#ffcf33';
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
  }

  function play(s) {
    const random = Hub.random(s.match.seed); // online, everyone gets the same dots
    let x, y, hits = 0, time = SECONDS;

    const canvas = s.canvas(W, H, draw);
    const game = Hub.loop(1 / 60, step, draw);

    function moveDot() {
      x = R + random() * (W - 2 * R);
      y = R + random() * (H - 2 * R);
    }

    function step(dt) {
      time -= dt;
      if (time <= 0) s.finish({ title: 'Time is up', score: hits });
    }

    function draw() {
      canvas.ctx.fillStyle = '#221850';
      canvas.ctx.fillRect(0, 0, W, H);
      drawDot(canvas.ctx, x, y);
    }

    s.on(canvas.el, 'pointerdown', e => {
      const p = canvas.at(e);
      if (s.blocked || Math.hypot(p.x - x, p.y - y) > R) return;
      hits++;
      s.score(hits);
      s.info(`${hits}`);
      moveDot();
    });

    s.hint('Click the dots.', 'Tap the dots.');
    moveDot();
    game.start();
    return { start: game.start, stop: game.stop };
  }

  Hub.register({
    id: 'dots',
    name: 'Dots',
    about: 'Hit as many dots as you can in 20 seconds.',
    field: '#3b2a8c',
    scored: true,
    duo: 'turns',
    online: { max: 10, rule: 'score', seconds: 30, scoreWord: 'dots' },
    play,
    preview(ctx, w, h, t) {
      drawDot(ctx, w / 2 + Math.cos(t) * 120, h / 2 + Math.sin(t * 2) * 80);
    }
  });
})();
```

## 2. Load it

Add this line with the other games at the bottom of `client/index.html`. Their order there is their order on the home screen.

```html
<script src="games/dots.js"></script>
```

That's all. The server doesn't need to know about it.

## What you pass to `Hub.register`

| Field | What it is |
| --- | --- |
| `id` | Short name used in the address. Letters and numbers only. |
| `name`, `about` | The title and one line of text on the card |
| `field` | The game's colour. White text has to be readable on it. |
| `play(s)` | Plays one round. It is called again for every new round. |
| `preview(ctx, w, h, t)` | Draws the picture on the card. `t` is in seconds. |
| `previewStart` | Optional. The `t` to show before anyone points at the card. |
| `tile` | Optional. `'featured'` for a large card, `'wide'` for a wide one. |
| `help` | Optional. The controls, shown before you play: `{ keys: [['Space', 'Jump']], touch: [['Tap', 'Jump']] }`. |
| `levels` | Optional. Such as `{ easy: 'Easy', hard: 'Hard' }`. The choice arrives as `s.match.level`. |
| `scored` | `true` to show a best score when playing alone |
| `duo` | `'turns'` if two people on one device take turns. Leave it out if they play at the same time. |
| `options` | Optional numbers to choose, such as `{ points: { label: 'Points to win', min: 1, max: 99, value: 10 } }`. They arrive in `s.match.options`. |
| `online` | See below |

`online` has these parts:

| Part | What it is |
| --- | --- |
| `max` | Most players, up to 10 |
| `rule` | `'score'`: the highest score wins. `'last'`: the last player who isn't out wins. |
| `seconds` | The round is ended after this long if the players haven't ended it |
| `scoreWord` | Optional. Shows live scores while playing, and the word after each score at the end. |
| `timed` | Optional. `true` makes the hub show the clock and end the round for you. |

## What `play` returns

`{ start, stop }` to resume and pause the game. Without them there is no Pause button. Add `destroy` if something else has to be cleaned up. Everything you made with `s` is removed for you.

## What `s` can do

| Call | What it does |
| --- | --- |
| `s.match` | About this round: `mode` (`'solo'`, `'duo'`, `'turns'` or `'online'`), `players` (each with `id`, `name`, `color` and `you`), `round`, `seed`, `level`, `options` |
| `s.canvas(W, H, draw)` | Adds a canvas that fits any screen. Always draw in W x H units. `canvas.at(event)` gives a pointer's position in the same units. |
| `s.fullCanvas(draw)` | Adds a canvas that fills the screen, for games with a camera |
| `s.onKey(fn)` | Calls `fn(code, event)` for each key press, such as `'ArrowUp'` or `'KeyW'`. Return `true` for keys you use. |
| `s.onSwipe(fn)` | Calls `fn` with `'up'`, `'down'`, `'left'` or `'right'` |
| `s.on(target, type, fn)` | Like `addEventListener`, but removed when the round closes |
| `s.later(seconds, fn)` | Like `setTimeout`, but cancelled when the round closes |
| `s.blocked` | `true` while a menu covers the game. Ignore clicks then. |
| `s.info(text)` | Text in the top bar, usually the score |
| `s.hint(text, touchText)` | Instructions under the game, with an optional version for touch screens |
| `s.score(number)` | Your score so far |
| `s.clock(number, label)` | A big number at the top of the game, such as the time left |
| `s.board(rows)` | A scoreboard in the corner when you are not online: `[{ name, color, score, you }]`. Online, the hub shows one if you set `scoreWord`. |
| `s.finish({ title, text, score })` | Ends the round and shows the result |

`Hub.loop(1 / 60, step, draw)` runs `step(dt)` 60 times a second on every screen. Move things by speed times `dt`, and the game plays the same everywhere.

## Players who see each other online

Dots is a race, so the players don't need to know about each other. For a game where they do:

| Call | What it does |
| --- | --- |
| `s.tell(data)` | Sends to everyone else. For things that change all the time, such as positions. About 20 times a second is enough. |
| `s.emit(data)` | Sends to everyone including you, in the same order for all. For things that must agree, such as who picked something up. |
| `s.onMessage((from, data) => …)` | Receives both. `from` is a player's `id`. |
| `s.onGone(id => …)` | A player left the round or is out |
| `s.out(score)` | You are finished, but keep watching |

`s.emit` also works when you play alone or on one device, so the same code handles every mode.

Let each browser move its own player and decide when that player is hit. Then nobody is hit by something that wasn't on their screen. `client/games/snake.js` is a short example.

For games seen from above, `client/arena.js` has driving, walls, a camera, a joystick for touch screens, the 3-2-1 start and smooth movement for online players. `client/games/shooter.js` uses most of it.
