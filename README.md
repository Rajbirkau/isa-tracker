# ORBITAL - ISS Live Tracker

A real-time International Space Station tracker with a 3D globe, a flat map, and pass predictions for Sydney.

**Live demo: https://orbital-iss-tracker.onrender.com**

> The demo runs on a free server that sleeps when idle. If the first load looks broken, wait a few seconds and refresh.

![ORBITAL screenshot](docs/screenshot.png)

## Features

- **Live position** streamed to the browser over WebSockets (latitude, longitude, altitude, speed)
- **3D globe and flat map** views with a day/night shadow that follows the real Sun
- **Orbit prediction** calculated in Python with the SGP4 propagator from real TLE data
- **Pass predictor** for Sydney: when the ISS flies over, how high, and whether it is visible to the naked eye
- **Time travel slider**: scrub 90 minutes into the past or future
- Distance from Sydney, km/mi toggle, "now over" region banner

## How it works

| Part | Tech |
|---|---|
| Backend | Python, FastAPI, uvicorn, httpx, WebSockets |
| Orbit maths | sgp4, TLE data from CelesTrak (fallback: wheretheiss.at) |
| Frontend | Vanilla JavaScript, Globe.gl (three.js), Canvas |
| Hosting | Render (free plan), deployed from GitHub |

The backend polls the live position every few seconds and pushes it to every connected browser. Separately it refreshes the ISS orbital elements every 6 hours and uses SGP4 to compute the future path and the visible passes.

A pass counts as "visible" when the ISS is more than 10 degrees above the horizon, in sunlight, while the observer is in darkness (Sun more than 6 degrees below the horizon).

## Run it locally

~~~bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload
~~~

Then open http://localhost:8000

## API

- `GET /api/iss` latest position
- `GET /api/orbit?minutes=95&past=0` predicted ground track
- `GET /api/passes?lat=-33.87&lon=151.21&days=5` upcoming passes
- `WS /ws` live position stream

## Author

Built by Rajbir as a portfolio project.
