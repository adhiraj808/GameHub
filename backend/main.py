import mimetypes
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import PyMongoError

from config import BASE_DIR, CLIENT_DIR, CORS_ORIGINS, HOST, PORT
from database import close_db, connect_db, is_ready
from routers import auth, leaderboard, matches, scores, stats, ws

# Windows can have the wrong type registered for these, which breaks the page.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_db()
    yield
    await close_db()


app = FastAPI(title="Game Hub", version="4.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(PyMongoError)
async def database_error(request: Request, exc: PyMongoError):
    print(f"Database error on {request.url.path}: {type(exc).__name__}: {exc}")
    return JSONResponse(
        status_code=503,
        content={"detail": "The database is not responding. Try again in a moment."},
    )


@app.get("/healthz")
async def healthz():
    return {"status": "ok", "database": is_ready()}


app.include_router(auth.router)
app.include_router(scores.router)
app.include_router(matches.router)
app.include_router(leaderboard.router)
app.include_router(stats.router)
app.include_router(ws.router)

if (CLIENT_DIR / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(CLIENT_DIR), html=True), name="client")


if __name__ == "__main__":
    import uvicorn

    reload = "--reload" in sys.argv
    print(f"Game Hub: http://localhost:{PORT}")
    uvicorn.run(
        "main:app",
        host=HOST,
        port=PORT,
        reload=reload,
        reload_dirs=[str(BASE_DIR / "backend")] if reload else None,
    )
