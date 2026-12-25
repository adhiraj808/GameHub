import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
CLIENT_DIR = BASE_DIR / "client"

load_dotenv(BASE_DIR / ".env")


def _load_jwt_secret() -> str:
    """Use JWT_SECRET if set. Otherwise create one for this machine and reuse it."""
    secret = os.getenv("JWT_SECRET")
    if secret:
        return secret
    path = BASE_DIR / "backend" / ".jwt_secret"
    if path.exists():
        saved = path.read_text(encoding="utf-8").strip()
        if saved:
            return saved
    secret = secrets.token_hex(32)
    try:
        path.write_text(secret, encoding="utf-8")
    except OSError:
        print("JWT_SECRET is not set and could not be saved: everyone is signed out on restart.")
    return secret


MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "pong_db")
JWT_SECRET = _load_jwt_secret()
JWT_ALGORITHM = "HS256"
JWT_EXPIRY_HOURS = 24
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8000"))

# Other sites allowed to call the API, comma separated. Only needed when the
# frontend is hosted somewhere other than this server (for example on Vercel).
CORS_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
