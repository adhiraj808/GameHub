from bson import ObjectId
from fastapi import APIRouter, HTTPException, Query

from database import get_db
from games import SCORE_GAMES
from models import LeaderboardEntry

router = APIRouter(prefix="/api/leaderboard", tags=["leaderboard"])


@router.get("")
async def get_leaderboard(game: str = "pong", limit: int = Query(50, ge=1, le=200)):
    db = get_db()
    if game == "pong":
        entries = await _pong_wins(db, limit)
    elif game in SCORE_GAMES:
        entries = await _high_scores(db, game, limit)
    else:
        raise HTTPException(status_code=404, detail="That game has no leaderboard")
    return {"game": game, "leaderboard": entries}


async def _pong_wins(db, limit: int) -> list[LeaderboardEntry]:
    cursor = (
        db.users.find({"games_played": {"$gt": 0}})
        .sort([("wins", -1), ("games_played", 1)])
        .limit(limit)
    )
    return [
        LeaderboardEntry(
            display_name=u["display_name"],
            value=u["wins"],
            plays=u["games_played"],
            win_rate=round(u["wins"] / u["games_played"] * 100, 1),
        )
        async for u in cursor
    ]


async def _high_scores(db, game: str, limit: int) -> list[LeaderboardEntry]:
    cursor = db.scores.find({"game": game, "best": {"$gt": 0}}).sort([("best", -1), ("last_played", 1)])
    rows = await cursor.limit(limit).to_list(limit)
    ids = [ObjectId(r["user_id"]) for r in rows]
    names = {str(u["_id"]): u["display_name"] async for u in db.users.find({"_id": {"$in": ids}})}
    return [
        LeaderboardEntry(display_name=names[r["user_id"]], value=r["best"], plays=r["plays"])
        for r in rows
        if r["user_id"] in names
    ]
