"""Online Pong.

The host's browser runs the game and the server passes messages between the two
players. The server decides who the players are (from their sign-in tokens) and
saves the result itself, so a browser can't write results for someone else.
"""

import json
import random
from dataclasses import dataclass, field

from bson import ObjectId
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pymongo.errors import PyMongoError
from starlette.websockets import WebSocketState

from database import get_db, is_ready
from dependencies import read_token
from routers.matches import record_match

router = APIRouter()

MAX_ROOMS = 2000


@dataclass(eq=False)
class Player:
    ws: WebSocket
    id: str | None = None
    name: str = "Guest"
    room: "Room | None" = None

    async def send(self, data: dict):
        await self.send_raw(json.dumps(data))

    async def send_raw(self, raw: str):
        if self.ws.client_state == WebSocketState.CONNECTED:
            try:
                await self.ws.send_text(raw)
            except (RuntimeError, WebSocketDisconnect):
                pass  # they just left; their own handler cleans up


@dataclass(eq=False)
class Room:
    code: str
    host: Player
    match_point: int
    guest: Player | None = None
    playing: bool = False
    rematch: set[Player] = field(default_factory=set)

    def other(self, player: Player) -> Player | None:
        return self.guest if player is self.host else self.host

    async def start(self):
        self.playing = True
        self.rematch.clear()
        for player, side in ((self.host, "host"), (self.guest, "guest")):
            await player.send({
                "type": "start",
                "side": side,
                "code": self.code,
                "matchPoint": self.match_point,
                "names": [self.host.name, self.guest.name],
            })


rooms: dict[str, Room] = {}


def _whole_number(value, low: int, high: int) -> int | None:
    if isinstance(value, int) and not isinstance(value, bool) and low <= value <= high:
        return value
    return None


def _new_code() -> str:
    while True:
        code = str(random.randint(1000, 9999))
        if code not in rooms:
            return code


async def _sign_in(player: Player, msg: dict):
    user = read_token(str(msg.get("token") or ""))
    if not user or not is_ready():
        return
    try:
        account = await get_db().users.find_one({"_id": ObjectId(user["id"])})
    except PyMongoError:
        return
    if account:
        player.id, player.name = user["id"], account["display_name"]


async def _host(player: Player, msg: dict):
    if player.room:
        return await player.send({"type": "error", "message": "You are already in a room"})
    if len(rooms) >= MAX_ROOMS:
        return await player.send({"type": "error", "message": "The server is full. Try again soon."})
    match_point = _whole_number(msg.get("matchPoint"), 1, 99) or 10
    room = Room(code=_new_code(), host=player, match_point=match_point)
    rooms[room.code] = player.room = room
    await player.send({"type": "hosted", "code": room.code})


async def _join(player: Player, msg: dict):
    if player.room:
        return await player.send({"type": "error", "message": "You are already in a room"})
    room = rooms.get(str(msg.get("code") or "").strip())
    if not room:
        return await player.send({"type": "error", "message": "No room has that code. Check it and try again."})
    if room.guest:
        return await player.send({"type": "error", "message": "That room is already full"})
    room.guest = player
    player.room = room
    await room.start()


async def _game_over(player: Player, msg: dict):
    room = player.room
    if not room or player is not room.host or not room.guest or not room.playing:
        return
    score = msg.get("score")
    if not isinstance(score, list) or len(score) != 2:
        return
    p1, p2 = (_whole_number(s, 0, room.match_point) for s in score)
    if p1 is None or p2 is None or p1 == p2 or max(p1, p2) != room.match_point:
        return

    room.playing = False
    host, guest = room.host, room.guest
    saved = False
    try:
        saved = await record_match(
            {"id": host.id, "name": host.name}, {"id": guest.id, "name": guest.name}, p1, p2
        )
    except (PyMongoError, HTTPException) as err:
        print(f"Could not save an online match: {type(err).__name__}")
    for p in (host, guest):
        await p.send({"type": "gameOver", "score": [p1, p2], "saved": saved and p.id is not None})


async def _rematch(player: Player):
    room = player.room
    if not room or not room.guest or room.playing:
        return
    room.rematch.add(player)
    if len(room.rematch) == 2:
        await room.start()
    else:
        await room.other(player).send({"type": "rematchOffered"})


async def _leave(player: Player):
    room, player.room = player.room, None
    if not room:
        return
    rooms.pop(room.code, None)
    other = room.other(player)
    if other:
        other.room = None
        await other.send({"type": "opponentLeft"})


@router.websocket("/ws")
async def game_websocket(ws: WebSocket):
    await ws.accept()
    player = Player(ws)
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue

            room = player.room
            match msg.get("type"):
                case "state" if room and room.playing and player is room.host:
                    await room.guest.send_raw(raw)
                case "input" if room and room.playing and player is room.guest:
                    await room.host.send_raw(raw)
                case "auth":
                    await _sign_in(player, msg)
                case "host":
                    await _host(player, msg)
                case "join":
                    await _join(player, msg)
                case "gameOver":
                    await _game_over(player, msg)
                case "rematch":
                    await _rematch(player)
                case "leave":
                    await _leave(player)
    except WebSocketDisconnect:
        pass
    finally:
        await _leave(player)
