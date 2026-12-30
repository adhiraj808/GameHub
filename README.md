# Game Hub

Eight free browser games. Play alone, with a friend on the same device, or online with up to 10 people. No sign-up, and nothing about you is saved.

![The Game Hub home screen, with a card for each game](docs/home.webp)

| Game | Alone | Same device | Online |
| --- | --- | --- | --- |
| **Kart Clash**: grab items, hit the other karts | 5 computer karts | 2 players | Up to 10 |
| **Truck Chase**: get away from the police, or be the police | As long as you can last | Truck against police | Up to 10 |
| **Last Shot**: stay in the ring, be the last one standing | 5 computer players | 2 players | Up to 10 |
| **Pong** | 3 levels | 2 players | 2 |
| **Snake** | Classic | 2 snakes | Up to 10 |
| **Breakout** | Classic | Take turns | Race, up to 10 |
| **2048** | Classic | Take turns | Race, up to 10 |
| **Tic-tac-toe** | Easy or unbeatable | 2 players | 2 |

It works on phones, tablets and computers, with touch or a keyboard.

## Run it on your computer

You need [Python](https://www.python.org/downloads/) 3.10 to 3.13 and [Node.js](https://nodejs.org).

```bash
git clone https://github.com/adhiraj808/GameHub.git
cd GameHub
npm run setup
npm start
```

Then open http://localhost:8000.

`npm run setup` installs the Python packages, so you only run it once. While working on the server, use `npm run dev` instead of `npm start`: it restarts when you change a file in `backend/`.

## Playing online

1. Click **Host a room** below the games on the home page, pick a game and type a name. **Host online** in a game's own menu does the same.
2. Send your friends the 4-digit code, or use **Copy link**.
3. Press **Start** when everyone is in.

The host can change the game between rounds without anyone leaving. If the host leaves, the next player takes over. The room disappears when the last person leaves.

Keep the game on screen while you play. If you switch away for more than 8 seconds, you are out of that round, because browsers freeze hidden tabs. To try it on your own, use two windows side by side, not two tabs.

## Controls

| Game | Keyboard and mouse | Touch |
| --- | --- | --- |
| Kart Clash | W A S D or arrows to drive that way, Space to use an item | Joystick to drive, round button to use an item |
| Truck Chase | W A S D or arrows to drive that way | Joystick |
| Last Shot | W A S D to move, mouse to aim and shoot. Without a mouse, Space shoots whoever is in front of you. | Joystick to move. You shoot by yourself when someone is in sight. The round button shoots faster, and you can drag it to aim. |
| Pong | Mouse, W and S, or the up and down arrows | Drag up and down |
| Snake | Arrows or W A S D | Swipe |
| Breakout | Mouse, or the left and right arrows. Click or Space launches the ball. | Drag, then tap to launch |
| 2048 | Arrows or W A S D | Swipe |
| Tic-tac-toe | Click a square | Tap a square |

With two players on one keyboard, player 1 uses W A S D and Space, and player 2 uses the arrows and Enter. On a touch screen, each player has their own half. Kart Clash, Truck Chase and Last Shot split the screen. Esc pauses, except online.

## Put it online

### Everything on Render

This is the simplest way, and the free plan is enough. Create a new Web Service from this repository:

| Setting | Value |
| --- | --- |
| Language | Python 3 |
| Build command | `pip install -r backend/requirements.txt` |
| Start command | `python backend/main.py` |
| Health check path | `/healthz` |

Render may choose Node by itself, so check the language before you create it. There is nothing else to set. On the free plan the server sleeps when nobody is playing, so the first visitor waits for it to wake up.

Run only one copy of the server. Rooms live in its memory, so two copies would not see each other's rooms.

### The page on Cloudflare Pages

While the free Render server sleeps, its page takes about a minute to open. You can put the page on [Cloudflare Pages](https://pages.cloudflare.com) too. It opens at once there, and only the online rooms wait for Render.

1. Set up the server on Render as above.
2. Put its address in `client/config.js`. It starts with `wss://` and ends with `/ws`. Only pages hosted elsewhere use it. On your computer and on Render, the Python server always uses itself.
3. Create a Cloudflare Pages project from this repository:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Build command | Leave it empty |
| Build output directory | `client` |

Any other host for plain files works too. If you don't want to edit `client/config.js`, set the environment variable `PONG_SERVER_URL` to your Render address and use `npm run build:vercel` as the build command.

### Settings

All are optional. On your computer they go in a file called `.env`. Copy `.env.example` to start one.

| Name | What it does | If you leave it out |
| --- | --- | --- |
| `PORT` | Where the server listens | `8000` |
| `MAX_PLAYERS_PER_ROOM` | Most people in one room | `10` |
| `MAX_ROOMS` | Most rooms open at once | `200` |

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `No module named 'fastapi'` | Run `npm run setup`. If you see it on Render, change the runtime to Python 3. |
| The port is already in use | Another program is using port 8000. Put `PORT=8001` in `.env` and open http://localhost:8001. |
| "Can't reach the game server" | The server has stopped, or `client/config.js` has the wrong address. |
| "No room has that code" | The code is wrong, or everyone left and the room is gone. |
| "Waiting for the other player" in Pong | Their game window is hidden or minimised. |

## How it is organised

```text
client/                 the page
  index.html
  script.js             home screen, menus, rounds, online rooms
  online.js             the connection to the server
  arena.js              driving, walls and controls for the games seen from above
  style.css
  config.js             where the online rooms are, if the page is hosted elsewhere
  games/                one file per game
backend/                the server
  main.py               starts it
  rooms.py              online rooms
  config.py             reads the settings
docs/adding-a-game.md   how to add your own game
scripts/                sets the server address during a build, if you need that
server/server.js        the old Node server, no longer used
```

There is no build step and no database.

### Add your own game

Each game is one file. [Adding a game](docs/adding-a-game.md) walks through a complete example that also works online.

### Can players cheat?

Yes. The games run in the players' browsers, and the server only passes messages along, so someone determined could send a fake score. That is fine for playing with friends. Don't use it for prizes.

## License

[MIT](LICENSE). You can use, change and share this project, as long as you keep the copyright notice.
