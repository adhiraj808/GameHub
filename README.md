# Game Hub

Five browser games in one place: Pong, Snake, Breakout, 2048 and Tic-tac-toe. They work on computers and phones.

![The Game Hub home screen, with a card for each game](docs/home.png)

- **Play straight away.** No account needed.
- **Save your scores.** Sign in to keep your best scores and join the leaderboards.
- **Play Pong online.** Host a room and share its 4-digit code.

The page is plain JavaScript with no build step. The server is Python (FastAPI) with MongoDB.

## Run it on your computer

You need [Python](https://www.python.org/downloads/) 3.10 to 3.13 and [Node.js](https://nodejs.org). Python 3.14 does not work yet, because one of the packages doesn't support it.

```bash
git clone https://github.com/adhiraj808/ping-pong-game.git
cd ping-pong-game
npm run setup
npm start
```

Then open http://localhost:8000.

`npm run setup` installs the Python packages, so you only run it once. While working on the server, use `npm run dev` instead of `npm start`: it restarts when you change a file in `backend/`.

## Turn on accounts and leaderboards

These need a MongoDB database. Without one, the server still runs and every game still works.

1. Create a free database at [MongoDB Atlas](https://www.mongodb.com/atlas), or install MongoDB on your computer.
2. Copy `.env.example` to `.env` and set `MONGO_URI` to your database address.
3. Restart the server. It prints `Connected to MongoDB`.

### Settings

All of these go in `.env`, and all are optional.

| Name | What it does | If you leave it out |
| --- | --- | --- |
| `MONGO_URI` | Address of your MongoDB database | `mongodb://localhost:27017` |
| `DB_NAME` | Database name | `pong_db` |
| `JWT_SECRET` | Keeps sign-ins secure. Use a long random text. | One is created and kept in `backend/.jwt_secret` |
| `CORS_ORIGINS` | Other websites that may use this server, separated by commas | Only pages on this computer |
| `HOST`, `PORT` | Where the server listens | `0.0.0.0`, `8000` |

## Controls

| Game | Keyboard and mouse | Touch |
| --- | --- | --- |
| Pong | W and S, or the up and down arrows. With two players, left uses W and S and right uses the arrows. | Drag up and down |
| Snake | Arrow keys or W A S D | Swipe |
| Breakout | Mouse, or the left and right arrows. Click or Space launches the ball. | Drag, then tap to launch |
| 2048 | Arrow keys or W A S D | Swipe |
| Tic-tac-toe | Click a square | Tap a square |

Esc pauses Pong, Snake and Breakout. Online Pong can't be paused.

### Playing Pong online

One player picks **Host online** and shares the code. The other picks **Join online** and types it in. Both need to have the same server open.

The host's browser runs the match, so the host has to keep the game window visible. To try it on your own, use two windows side by side, not two tabs.

## Put it online

### Everything on Render

This is the simplest way. Create a new Web Service from this repository:

| Setting | Value |
| --- | --- |
| Language | Python 3 |
| Build command | `pip install -r backend/requirements.txt` |
| Start command | `python backend/main.py` |
| Health check path | `/healthz` |
| Environment variables | `MONGO_URI` and `JWT_SECRET` |

The `.python-version` file makes Render use Python 3.12. Keep it: Render's own default is 3.14, which doesn't work yet.

Always set `JWT_SECRET` here. Without it, everyone is signed out each time the server is redeployed.

### Page on Vercel, server on Render

1. Set up the server on Render as above, and also set `CORS_ORIGINS` to your Vercel address, such as `https://my-hub.vercel.app`.
2. On Vercel, set the environment variable `PONG_SERVER_URL` to your Render address.
3. Set the build command to `npm run build:vercel` and the output directory to `.`

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `No module named 'fastapi'` | Run `npm run setup`. |
| `MongoDB is not available` | The games still work. For accounts, check `MONGO_URI` in `.env`. On Atlas, also allow your IP address under Network Access. |
| The port is already in use | Another program is using port 8000. Put `PORT=8001` in `.env` and open http://localhost:8001. |
| `Can't reach the server` on the page | The server has stopped, or `client/config.js` points to the wrong address. |
| Online Pong says it is waiting for the host | The host's game window is hidden or minimised. |

## How it is organised

```text
client/                 the page
  index.html
  script.js             navigation, accounts, scores, pause and game-over screens
  style.css
  config.js             the server's address, only needed if it is hosted elsewhere
  games/                one file per game
backend/                the server
  main.py               starts it
  config.py             reads the settings
  database.py           connects to MongoDB
  games.py              which games keep a high score
  routers/              accounts, scores, leaderboards, stats, online Pong
docs/adding-a-game.md   how to add your own game
scripts/                sets the server address for Vercel
server/server.js        the old Node server, no longer used
```

### Add your own game

Each game is one file. [Adding a game](docs/adding-a-game.md) walks through a complete example.

### API

The server lists every request it accepts at http://localhost:8000/docs.

| Request | What it does | Sign-in needed |
| --- | --- | --- |
| `POST /api/auth/register` | Create an account | No |
| `POST /api/auth/login` | Sign in | No |
| `GET /api/leaderboard?game=snake` | Top players of a game | No |
| `POST /api/scores` | Save a score | Yes |
| `GET /api/stats/me` | Your best scores and Pong record | Yes |
| `GET /api/matches/history` | Your online Pong matches | Yes |
| `GET /healthz` | Whether the server and database are up | No |
| `/ws` | WebSocket for online Pong | No |

### Can players cheat?

Snake, Breakout and 2048 run in the player's browser, so the server can only refuse scores that are impossible. Someone determined could still send a fake one. In online Pong, the server saves the result, and only for the two players in the room, but it trusts the score the host's browser reports.

## License

[MIT](LICENSE). You can use, change and share this project, as long as you keep the copyright notice.
