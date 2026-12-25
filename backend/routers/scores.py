from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument

from database import get_db
from dependencies import get_current_user
from games import SCORE_GAMES
from models import ScoreSubmit

router = APIRouter(prefix="/api/scores", tags=["scores"])


@router.post("")
async def submit_score(body: ScoreSubmit, user: dict = Depends(get_current_user)):
    limit = SCORE_GAMES.get(body.game)
    if limit is None:
        raise HTTPException(status_code=404, detail="That game has no leaderboard")
    if body.score > limit:
        raise HTTPException(status_code=400, detail="That score is not possible in this game")

    before = await get_db().scores.find_one_and_update(
        {"user_id": user["id"], "game": body.game},
        {
            "$max": {"best": body.score},
            "$inc": {"plays": 1},
            "$set": {"last_played": datetime.now(timezone.utc)},
        },
        upsert=True,
        return_document=ReturnDocument.BEFORE,
    )
    previous = before["best"] if before else 0
    return {"best": max(previous, body.score), "improved": body.score > previous}
