# Game Hub

Browser games in one place: Pong, Snake, Breakout, 2048 and Tic-tac-toe.

You can play everything without an account. Signing in saves your best scores and puts you on the leaderboards. Pong can also be played online with a 4-digit room code.

The page is plain JavaScript with no build step. The server is Python (FastAPI) with MongoDB.

## Run it

You need Python 3.10 or newer and Node.js.

```bash
npm run setup    # installs the Python packages, once
npm start        # then open http://localhost:8000
```

Use `npm run dev` while working on the server. It restarts when you change a file in `backend/`.

## Turn on accounts and leaderboards

These need a MongoDB database. Without one the server still runs and every game still works.

1. Create a free database at [MongoDB Atlas](https://www.mongodb.com/atlas), or install MongoDB on your computer.
2. Copy `.env.example` to `.env` and set `MONGO_URI`.
3. Restart. The server prints `Connected to MongoDB`.

## Play Pong online

One player picks **Host online** and shares the code. The other picks **Join online**. The host's browser runs the match, so the host has to keep the game window visible. To try it alone, use two windows side by side, not two tabs.

## Add a game

1. Create `client/games/yourgame.js`:

   ```js
   Hub.register({
     id: 'yourgame',
     name: 'Your game',
     about: 'One line for the home screen.',
     field: '#3b2a8c',            // the game's colour
     scored: true,                // keep a best score
     preview(ctx, w, h, t) {},    // draw the picture on the home screen
     mount(s) {
       const canvas = s.canvas(600, 400, draw);
       const game = Hub.loop(1 / 60, step, draw);
       function step(dt) { /* move things; at the end call s.gameOver('Game over', score) */ }
       function draw() { /* draw on canvas.ctx, in 600 x 400 units */ }
       game.start();
       return {
         canPause: () => game.running,
         pause: () => game.stop(),
         resume: () => game.start(),
         restart() { /* reset everything, then s.closeOverlay() and game.start() */ },
         destroy: () => game.stop()
       };
     }
   });
   ```

2. Add a `<script>` line for it at the bottom of `client/index.html`.
3. If it keeps a score, add it to `backend/games.py` with the highest score that is possible.

`client/games/snake.js` is a good one to copy from.

## Put it online

**Everything on one server (simplest).** On Render, create a Web Service with the Python runtime:

- Build command: `pip install -r backend/requirements.txt`
- Start command: `python backend/main.py`
- Health check path: `/healthz`
- Environment variables: `MONGO_URI` and `JWT_SECRET`

**Page on Vercel, server on Render.** Set up the server as above, and add `CORS_ORIGINS` with your Vercel address. On Vercel, set `PONG_SERVER_URL` to the Render address, the build command to `npm run build:vercel` and the output directory to `.`

## Files

```text
client/
  index.html        the page
  script.js         navigation, accounts, scores, pause and game-over screens
  style.css
  games/            one file per game
backend/
  main.py           starts the server
  games.py          which games keep a high score
  routers/          accounts, scores, leaderboards, stats, online Pong
server/server.js    the old Node server, no longer used
```

## A note on scores

Single-player games run in the browser, so the server can only refuse scores that are impossible. A determined player could still send a fake one. Online Pong results are saved by the server, and only for the two players in the room.

## License

MIT
