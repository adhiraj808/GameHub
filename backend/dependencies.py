from fastapi import Header, HTTPException
from jose import JWTError, jwt

from config import JWT_ALGORITHM, JWT_SECRET


def read_token(token: str) -> dict | None:
    """Return {"id", "username"} for a valid token, otherwise None."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except JWTError:
        return None
    user_id, username = payload.get("sub"), payload.get("username")
    if not user_id or not username:
        return None
    return {"id": user_id, "username": username}


async def get_current_user(authorization: str | None = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Sign in first")
    user = read_token(authorization[7:])
    if not user:
        raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
    return user
