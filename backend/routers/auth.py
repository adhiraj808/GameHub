from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from jose import jwt
from passlib.hash import bcrypt
from pymongo.errors import DuplicateKeyError

from config import JWT_ALGORITHM, JWT_EXPIRY_HOURS, JWT_SECRET
from database import get_db
from models import TokenResponse, UserCreate, UserLogin, UserPublic

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse)
async def register(body: UserCreate):
    db = get_db()
    # Hashing is slow on purpose. Off the event loop, it can't stall online games.
    hashed = await run_in_threadpool(bcrypt.hash, body.password)
    user = {
        "username": body.username.lower(),
        "display_name": body.display_name,
        "hashed_password": hashed,
        "created_at": datetime.now(timezone.utc),
        "games_played": 0,
        "wins": 0,
        "losses": 0,
        "total_score": 0,
    }
    try:
        result = await db.users.insert_one(user)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="That username is taken. Try another one.")
    return _token_response(str(result.inserted_id), user)


@router.post("/login", response_model=TokenResponse)
async def login(body: UserLogin):
    db = get_db()
    user = await db.users.find_one({"username": body.username.strip().lower()})
    if not user or not await run_in_threadpool(bcrypt.verify, body.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Wrong username or password")
    return _token_response(str(user["_id"]), user)


def _token_response(user_id: str, user: dict) -> TokenResponse:
    expires = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRY_HOURS)
    payload = {"sub": user_id, "username": user["username"], "exp": expires}
    return TokenResponse(
        token=jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM),
        user=UserPublic(
            id=user_id,
            username=user["username"],
            display_name=user["display_name"],
            created_at=user["created_at"],
        ),
    )
