from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, Query

from database import get_db
from dependencies import get_current_user

router = APIRouter(prefix="/api/matches", tags=["matches"])


@router.get("/history")
async def get_match_history(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: dict = Depends(get_current_user),
):
    return {"matches": await matches_for(user["id"], limit, offset)}


async def matches_for(user_id: str, limit: int, offset: int = 0) -> list[dict]:
    """A player's matches, newest first, told from that player's side."""
    cursor = (
        get_db()
        .matches.find({"$or": [{"player1_id": user_id}, {"player2_id": user_id}]})
        .sort("played_at", -1)
        .skip(offset)
        .limit(limit)
    )
    matches = []
    async for m in cursor:
        mine, theirs = ("1", "2") if m["player1_id"] == user_id else ("2", "1")
        matches.append({
            "opponent": m.get(f"player{theirs}_name") or "Guest",
            "my_score": m[f"score_p{mine}"],
            "opponent_score": m[f"score_p{theirs}"],
            "won": m[f"score_p{mine}"] > m[f"score_p{theirs}"],
            "played_at": m["played_at"].isoformat(),
        })
    return matches


async def record_match(host: dict, guest: dict, score_p1: int, score_p2: int) -> bool:
    """Save an online Pong match. Called by the game server only, never by a browser.

    host and guest are {"id": str | None, "name": str}. A player without an id is
    not signed in. Returns False when there was nothing to save.
    """
    if not (host["id"] or guest["id"]) or host["id"] == guest["id"]:
        return False

    db = get_db()
    host_won = score_p1 > score_p2
    await db.matches.insert_one({
        "player1_id": host["id"],
        "player1_name": host["name"],
        "player2_id": guest["id"],
        "player2_name": guest["name"],
        "winner_id": host["id"] if host_won else guest["id"],
        "score_p1": score_p1,
        "score_p2": score_p2,
        "mode": "Online",
        "played_at": datetime.now(timezone.utc),
    })
    for player, own_score, won in ((host, score_p1, host_won), (guest, score_p2, not host_won)):
        if player["id"]:
            await db.users.update_one(
                {"_id": ObjectId(player["id"])},
                {"$inc": {"games_played": 1, "wins" if won else "losses": 1, "total_score": own_score}},
            )
    return True
