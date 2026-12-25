import mimetypes
import sys

from fastapi import FastAPI, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

import rooms
from config import BASE_DIR, CLIENT_DIR, HOST, PORT

# Windows can have the wrong type registered for these, which breaks the page.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")

app = FastAPI(title="Game Hub", version="5.0")
app.add_middleware(GZipMiddleware, minimum_size=500)  # sends the page about four times smaller


@app.get("/healthz")
async def healthz():
    return {
        "status": "ok",
        "rooms": len(rooms.rooms),
        "players": sum(len(r.players) for r in rooms.rooms.values()),
    }


@app.get("/config.js")
async def page_config():
    """A page that came from this server plays online here too. client/config.js is for pages hosted elsewhere."""
    return Response("window.APP_CONFIG = { WS_URL: '' };\n", media_type="text/javascript", headers={"Cache-Control": "no-cache"})


class Client(StaticFiles):
    """Browsers ask if a file changed before they use their copy, so nobody gets old and new files mixed."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


app.include_router(rooms.router)

if (CLIENT_DIR / "index.html").exists():
    app.mount("/", Client(directory=str(CLIENT_DIR), html=True), name="client")


if __name__ == "__main__":
    import uvicorn

    reload = "--reload" in sys.argv
    print(f"Game Hub: http://localhost:{PORT}")
    uvicorn.run(
        "main:app",
        host=HOST,
        port=PORT,
        workers=1,  # rooms live in memory, so there can be only one copy, even if Render asks for more
        reload=reload,
        reload_dirs=[str(BASE_DIR / "backend")] if reload else None,
    )
