import asyncio
from datetime import datetime, timezone
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from backend.orbit import Tracker, fetch_tle

ISS_URL = "https://api.wheretheiss.at/v1/satellites/25544"

clients = set()   # the browsers connected right now
latest = None     # the most recent ISS position


async def fetch_iss():
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(ISS_URL)
        response.raise_for_status()
        data = response.json()
    return {
        "latitude": data["latitude"],
        "longitude": data["longitude"],
        "altitude": data["altitude"],
        "velocity": data["velocity"],
    }


async def broadcast(message):
    """Send a message to every connected browser."""
    for ws in list(clients):
        try:
            await ws.send_json(message)
        except Exception:
            clients.discard(ws)   # that browser has gone away


async def update_loop():
    """Runs forever in the background: fetch, remember, broadcast, wait 2 seconds."""
    global latest
    while True:
        try:
            latest = await fetch_iss()
            await broadcast(latest)
        except Exception as error:
            print("Could not fetch ISS data:", repr(error))
        await asyncio.sleep(2)


tracker = None   # knows the ISS's orbit (set once the TLE is downloaded)


async def tle_loop():
    """Download the orbit data now, then refresh it every 6 hours."""
    global tracker
    while True:
        try:
            line1, line2 = await fetch_tle()
            tracker = Tracker(line1, line2)
            print("Orbit data loaded")
            wait = 6 * 3600
        except Exception as error:
            print("Could not load orbit data:", repr(error))
            wait = 30                      # try again soon
        await asyncio.sleep(wait)


@asynccontextmanager
async def lifespan(app):
    tasks = [
        asyncio.create_task(update_loop()),     # live position, every 2 seconds
        asyncio.create_task(tle_loop()),        # orbit data, every 6 hours
    ]
    yield                                       # the server runs here
    for task in tasks:
        task.cancel()                           # stop them on shutdown


app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
)


@app.get("/api/hello")
def hello():
    return {"message": "Hello from Python!"}


@app.get("/api/iss")
async def get_iss():
    if latest is None:
        raise HTTPException(status_code=503, detail="No ISS data yet")
    return latest


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    clients.add(ws)
    try:
        if latest:
            await ws.send_json(latest)    # give the new visitor the latest position straight away
        while True:
            await ws.receive_text()       # keeps the connection open and notices when it closes
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(ws)


@app.get("/api/orbit")
async def get_orbit(minutes: int = 95, past: int = 0):
    """The ISS's predicted path for the next `minutes` (default: one full orbit)."""
    if tracker is None:
        raise HTTPException(status_code=503, detail="Orbit data not loaded yet")
    minutes = max(1, min(minutes, 360))
    past = max(0, min(past, 360))                 # also include the last `past` minutes
    now = datetime.now(timezone.utc)
    start = datetime.fromtimestamp(now.timestamp() - past * 60, timezone.utc)
    return {
        "generated_at": now.isoformat(),
        "start": start.isoformat(),               # the time of the first point
        "step_seconds": 30,                       # seconds between points
        "points": tracker.path(start, minutes + past, 30),
    }


import time as _time
from backend.passes import find_passes

_passes_cache = {}     # remembers answers for 10 minutes so we don't redo the maths


@app.get("/api/passes")
async def get_passes(lat: float = -33.87, lon: float = 151.21, days: int = 5):
    """When does the ISS fly over (lat, lon)? Defaults to Sydney."""
    if tracker is None:
        raise HTTPException(status_code=503, detail="Orbit data not loaded yet")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(status_code=422, detail="lat must be -90..90 and lon -180..180")
    days = max(1, min(days, 7))

    key = (round(lat, 2), round(lon, 2), days)
    cached = _passes_cache.get(key)
    if cached and _time.time() - cached[0] < 600 and cached[2] is tracker:
        return cached[1]

    now = datetime.now(timezone.utc)
    # The maths takes a moment, so run it in a separate thread to keep the server responsive
    passes = await asyncio.to_thread(find_passes, tracker, lat, lon, now, days)
    result = {"generated_at": now.isoformat(), "passes": passes}

    if len(_passes_cache) > 50:
        _passes_cache.clear()
    _passes_cache[key] = (_time.time(), result, tracker)
    return result


# ---- Serve the website itself (must stay at the very bottom) ----
# Any address not matched by an /api or /ws route above is looked up in the frontend/ folder.
from pathlib import Path
from fastapi.staticfiles import StaticFiles

app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent.parent / "frontend", html=True), name="site")
