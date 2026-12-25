from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

from database import get_db
from dependencies import get_current_user
from routers.matches import matches_for

router = APIRouter(prefix="/api/stats", tags=["stats"])


@router.get("/me")
async def get_my_stats(user: dict = Depends(get_current_user)):
    db = get_db()
    u = await db.users.find_one({"_id": ObjectId(user["id"])})
    if not u:
        raise HTTPException(status_code=401, detail="That account no longer exists")

    played = u.get("games_played", 0)
    wins = u.get("wins", 0)
    scores = {
        s["game"]: {"best": s["best"], "plays": s["plays"]}
        async for s in db.scores.find({"user_id": user["id"]})
    }
    return {
        "username": u["username"],
        "display_name": u["display_name"],
        "scores": scores,
        "pong": {
            "games_played": played,
            "wins": wins,
            "losses": u.get("losses", 0),
            "win_rate": round(wins / played * 100, 1) if played else 0,
            "recent_matches": await matches_for(user["id"], 10),
        },
    }
