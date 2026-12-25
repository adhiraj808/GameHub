"""Online rooms.

Everything lives in memory. A room disappears when its last player leaves, and
nothing is ever written to disk.

The games run in the players' browsers. The server knows who is in a room,
starts and ends rounds, keeps the scores, and passes messages between players.

Browser to server                      Server to browser
  create {name, game, max}               joined {you}
  join   {name, code}                    room   {code, game, owner, playing, players}
  game   {game, max}      owner only     start  {round, seed, options, players, seconds}
  start  {rule, seconds, options}        msg    {from, d}
  msg    {d, all}                        score  {id, score}
  score  {score}                         out    {id, score}
  out    {score}                         end    {winners, results}
  leave                                  error  {message}

Each frame to the browser is a list of messages, so that ten players moving at
once don't turn into hundreds of tiny packets.
"""

import asyncio
import json
import math
import random
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from config import MAX_PLAYERS_PER_ROOM, MAX_ROOMS

router = APIRouter()

GROUP_SECONDS = 0.025      # how long movement messages wait to be sent together
MAX_MESSAGE = 8_000        # characters
MAX_WAITING = 3_000        # unsent messages before a stuck connection is dropped
MESSAGES_PER_SECOND = 80


class Player:
    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.room: Room | None = None
        self.id = 0
        self.name = ""
        self.color = 0
        self.wins = 0
        self.score = 0
        self.playing = False   # took part in the current round
        self.out = False       # finished their part of it
        self.waiting: list[str] = []
        self.wake = asyncio.Event()
        self.hurry = asyncio.Event()
        self.allowance = float(MESSAGES_PER_SECOND)
        self.last_message = time.monotonic()

    def send(self, message: dict | str, now: bool = True):
        self.waiting.append(message if isinstance(message, str) else json.dumps(message))
        self.wake.set()
        if now:
            self.hurry.set()

    async def keep_sending(self):
        while True:
            await self.wake.wait()
            try:
                await asyncio.wait_for(self.hurry.wait(), GROUP_SECONDS)
            except asyncio.TimeoutError:
                pass
            self.wake.clear()
            self.hurry.clear()
            batch, self.waiting = self.waiting, []
            await self.ws.send_text(f"[{','.join(batch)}]")

    def too_fast(self) -> bool:
        now = time.monotonic()
        refill = (now - self.last_message) * MESSAGES_PER_SECOND
        self.last_message = now
        self.allowance = min(self.allowance + refill, MESSAGES_PER_SECOND * 2)
        if self.allowance < 1:
            return True
        self.allowance -= 1
        return False


class Room:
    def __init__(self, code: str, owner: Player):
        self.code = code
        self.owner = owner
        self.game = ""
        self.limit = MAX_PLAYERS_PER_ROOM
        self.players: list[Player] = []
        self.last_id = 0
        self.round = 0
        self.playing = False
        self.rule = "score"
        self.last_out: Player | None = None
        self.timer: asyncio.TimerHandle | None = None

    # ---- Messages ----

    def tell_all(self, message: dict, now: bool = True):
        raw = json.dumps(message)
        for p in self.players:
            p.send(raw, now)

    def tell_state(self):
        self.tell_all({
            "type": "room",
            "code": self.code,
            "game": self.game,
            "limit": self.limit,
            "owner": self.owner.id,
            "playing": self.playing,
            "players": [
                {"id": p.id, "name": p.name, "color": p.color, "wins": p.wins,
                 "score": p.score, "playing": p.playing, "out": p.out}
                for p in self.players
            ],
        })

    # ---- People ----

    def add(self, player: Player, name):
        self.last_id += 1
        player.room = self
        player.id = self.last_id
        player.name = _clean_name(name) or f"Player {self.last_id}"
        taken = {p.color for p in self.players}
        player.color = next(c for c in range(MAX_PLAYERS_PER_ROOM + 1) if c not in taken)
        player.wins = player.score = 0
        player.playing = player.out = False
        self.players.append(player)
        player.send({"type": "joined", "you": player.id})
        self.tell_state()

    def remove(self, player: Player):
        player.room = None
        self.players.remove(player)
        if not self.players:
            if self.timer:
                self.timer.cancel()
            rooms.pop(self.code, None)
            return
        if player is self.owner:
            self.owner = self.players[0]
        self.tell_state()
        self.end_if_decided()

    # ---- Rounds ----

    def start(self, msg: dict):
        options = msg.get("options")
        if not isinstance(options, dict) or len(json.dumps(options)) > 500:
            options = {}
        seconds = int(_number(msg.get("seconds"), 10, 900) or 300)
        self.rule = "last" if msg.get("rule") == "last" else "score"
        self.round += 1
        self.playing = True
        self.last_out = None
        for p in self.players:
            p.playing, p.out, p.score = True, False, 0
        self.tell_state()
        self.tell_all({
            "type": "start",
            "round": self.round,
            "seed": random.getrandbits(31),
            "options": options,
            "seconds": seconds,
            "players": [p.id for p in self.players],
        })
        # Browsers end the round themselves. This is for when one of them can't.
        self.timer = asyncio.get_running_loop().call_later(seconds + 3, self.end)

    def end_if_decided(self):
        if not self.playing:
            return
        here = [p for p in self.players if p.playing]
        still_in = [p for p in here if not p.out]
        if len(here) < 2 or not still_in or (self.rule == "last" and len(still_in) == 1):
            self.end()

    def end(self):
        if self.timer:
            self.timer.cancel()
        here = [p for p in self.players if p.playing]
        still_in = [p for p in here if not p.out]
        if len(here) == 1:
            winners = here  # everyone else left
        elif self.rule == "last" and len(still_in) <= 1:
            winners = still_in or [p for p in here if p is self.last_out]
        else:
            running = still_in if self.rule == "last" else here
            best = max((p.score for p in running), default=0)
            winners = [p for p in running if p.score == best and best > 0]
        for p in winners:
            p.wins += 1
        results = [
            {"id": p.id, "name": p.name, "score": p.score}
            for p in sorted(here, key=lambda p: (p not in winners, -p.score))
        ]
        self.playing = False
        for p in self.players:
            p.playing = p.out = False
        self.tell_state()
        self.tell_all({"type": "end", "winners": [p.id for p in winners], "results": results})


rooms: dict[str, Room] = {}


def _clean_name(name) -> str:
    return "".join(ch for ch in str(name or "") if ch.isprintable()).strip()[:16]


def _number(value, low: float, high: float) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        return max(low, min(high, value))
    return None


def _set_game(room: Room, msg: dict) -> str:
    """Returns what went wrong, or an empty string."""
    game = msg.get("game")
    if not isinstance(game, str) or not game.isalnum() or len(game) > 30:
        return "That game doesn't exist"
    limit = int(_number(msg.get("max"), 2, MAX_PLAYERS_PER_ROOM) or MAX_PLAYERS_PER_ROOM)
    if len(room.players) > limit:
        return f"That game is for up to {limit} players"
    room.game, room.limit = game, limit
    return ""


def _enter(player: Player, msg: dict):
    if player.room:
        return
    if msg["type"] == "create":
        if len(rooms) >= MAX_ROOMS:
            return player.send({"type": "error", "message": "All rooms are in use. Try again in a few minutes."})
        code = next(c for c in iter(lambda: str(random.randint(1000, 9999)), None) if c not in rooms)
        room = Room(code, player)
        problem = _set_game(room, msg)
        if problem:
            return player.send({"type": "error", "message": problem})
        rooms[code] = room
    else:
        room = rooms.get(str(msg.get("code") or "").strip())
        if not room:
            return player.send({"type": "error", "message": "No room has that code. Check it and try again."})
        if len(room.players) >= room.limit:
            return player.send({"type": "error", "message": f"That room is full. It holds {room.limit} players."})
    room.add(player, msg.get("name"))


def _handle(player: Player, msg: dict):
    kind, room = msg.get("type"), player.room
    if kind in ("create", "join"):
        _enter(player, msg)
    elif not room:
        return
    elif kind == "leave":
        room.remove(player)
    elif kind == "game" and player is room.owner and not room.playing:
        problem = _set_game(room, msg)
        if problem:
            player.send({"type": "error", "message": problem})
        else:
            room.tell_state()
    elif kind == "start" and player is room.owner and not room.playing and len(room.players) >= 2:
        room.start(msg)
    elif not (room.playing and player.playing):
        return
    elif kind == "msg":
        raw = json.dumps({"type": "msg", "from": player.id, "d": msg.get("d")}, separators=(",", ":"))
        for p in room.players:
            if p.playing and (p is not player or msg.get("all") is True):
                p.send(raw, now=False)
                if len(p.waiting) > MAX_WAITING:
                    p.waiting.clear()
                    asyncio.ensure_future(p.ws.close(1013))
    elif kind in ("score", "out") and not player.out:
        score = _number(msg.get("score"), 0, 1e9)
        if score is not None:
            player.score = int(score)
        if kind == "score":
            room.tell_all({"type": "score", "id": player.id, "score": player.score}, now=False)
        else:
            player.out = True
            room.last_out = player
            room.tell_all({"type": "out", "id": player.id, "score": player.score})
            room.end_if_decided()


@router.websocket("/ws")
async def play_online(ws: WebSocket):
    await ws.accept()
    player = Player(ws)
    sender = asyncio.create_task(player.keep_sending())
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_MESSAGE or player.too_fast():
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict) and isinstance(msg.get("type"), str):
                _handle(player, msg)
    except (WebSocketDisconnect, RuntimeError):
        pass  # they closed the page
    finally:
        sender.cancel()
        if player.room:
            player.room.remove(player)
