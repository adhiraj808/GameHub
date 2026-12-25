import asyncio

from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import PyMongoError

from config import DB_NAME, MONGO_URI

RETRY_SECONDS = 15

_client: AsyncIOMotorClient | None = None
_db = None
_connect_task: asyncio.Task | None = None


async def _create_indexes(db):
    await db.users.create_index("username", unique=True)
    await db.matches.create_index([("player1_id", 1), ("played_at", -1)])
    await db.matches.create_index([("player2_id", 1), ("played_at", -1)])
    await db.scores.create_index([("user_id", 1), ("game", 1)], unique=True)
    await db.scores.create_index([("game", 1), ("best", -1)])


async def _connect_until_ready():
    """Keep trying in the background, so the games still run without a database."""
    global _client, _db
    warned = False
    while True:
        client = None
        try:
            client = AsyncIOMotorClient(MONGO_URI, serverSelectionTimeoutMS=3000, tz_aware=True)
            await client.admin.command("ping")
            await _create_indexes(client[DB_NAME])
            _client, _db = client, client[DB_NAME]
            print(f"Connected to MongoDB: {DB_NAME}")
            return
        except PyMongoError as err:
            if client:
                client.close()
            if not warned:
                warned = True
                print(
                    f"MongoDB is not available ({type(err).__name__}). Games work, but accounts and "
                    f"leaderboards are off. Set MONGO_URI in .env. Retrying every {RETRY_SECONDS}s."
                )
        await asyncio.sleep(RETRY_SECONDS)


async def connect_db():
    global _connect_task
    _connect_task = asyncio.create_task(_connect_until_ready())


async def close_db():
    if _connect_task:
        _connect_task.cancel()
    if _client:
        _client.close()


def is_ready() -> bool:
    return _db is not None


def get_db():
    if _db is None:
        raise HTTPException(
            status_code=503,
            detail="Accounts and leaderboards are offline right now. You can still play.",
        )
    return _db
