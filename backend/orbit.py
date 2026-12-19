"""
orbit.py - predicts where the ISS will be, using real orbit maths (SGP4).

A satellite's orbit is described by a "TLE": two lines of numbers published
for every satellite. The SGP4 algorithm turns a TLE and a time into a position
in space. We then convert that position into latitude / longitude.
"""
import math
from datetime import datetime, timedelta, timezone

import httpx
from sgp4.api import Satrec, jday

# Where to download the ISS's TLE (tried in order)
TLE_URLS = [
    "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=tle",
    "https://api.wheretheiss.at/v1/satellites/25544/tles?format=text",
]

# The Earth's shape (WGS-84 ellipsoid: slightly squashed at the poles)
EARTH_RADIUS_KM = 6378.137
FLATTENING = 1 / 298.257223563
ECC2 = FLATTENING * (2 - FLATTENING)
RAD = math.pi / 180


async def fetch_tle():
    """Download the ISS's two TLE lines. Raises an error if every source fails."""
    async with httpx.AsyncClient(timeout=10) as client:
        for url in TLE_URLS:
            try:
                response = await client.get(url)
                response.raise_for_status()
                lines = [line.strip() for line in response.text.splitlines()]
                line1 = next(l for l in lines if l.startswith("1 25544"))
                line2 = next(l for l in lines if l.startswith("2 25544"))
                return line1, line2
            except Exception as error:
                print("TLE source failed:", url, repr(error))
    raise RuntimeError("Could not download the ISS orbit data")


def spin_angle(jd):
    """How far the Earth has rotated since the year 2000 reference (radians)."""
    t = (jd - 2451545.0) / 36525.0
    seconds = (-6.2e-6 * t**3 + 0.093104 * t**2
               + (876600 * 3600 + 8640184.812866) * t + 67310.54841)
    return (seconds * RAD / 240.0) % (2 * math.pi)


def to_lat_lon_alt(x, y, z):
    """Earth-fixed x, y, z (km) -> latitude, longitude (degrees), altitude (km)."""
    lon = math.atan2(y, x)
    p = math.hypot(x, y)
    lat = math.atan2(z, p * (1 - ECC2))
    for _ in range(5):                       # a few loops is enough to settle
        n = EARTH_RADIUS_KM / math.sqrt(1 - ECC2 * math.sin(lat) ** 2)
        alt = p / math.cos(lat) - n
        lat = math.atan2(z, p * (1 - ECC2 * n / (n + alt)))
    return lat / RAD, lon / RAD, alt


class Tracker:
    def __init__(self, line1, line2):
        self.sat = Satrec.twoline2rv(line1, line2)

    def position(self, when):
        """Where is the ISS at this moment? -> (lat, lon, altitude_km)."""
        when = when.astimezone(timezone.utc)
        jd, fr = jday(when.year, when.month, when.day, when.hour, when.minute,
                      when.second + when.microsecond / 1e6)

        error, r, velocity = self.sat.sgp4(jd, fr)   # r = position in space (km)
        if error != 0:
            raise ValueError("SGP4 failed with code " + str(error))

        # Space coordinates don't rotate with the Earth, so turn them by the
        # Earth's spin to get coordinates fixed to the ground.
        angle = spin_angle(jd + fr)
        x = r[0] * math.cos(angle) + r[1] * math.sin(angle)
        y = -r[0] * math.sin(angle) + r[1] * math.cos(angle)
        return to_lat_lon_alt(x, y, r[2])

    def path(self, start, minutes=95, step_seconds=30):
        """Positions from `start` for the next `minutes`. -> [[lat, lon, alt_km], ...]"""
        points = []
        for i in range(int(minutes * 60 / step_seconds) + 1):
            lat, lon, alt = self.position(start + timedelta(seconds=i * step_seconds))
            points.append([round(lat, 3), round(lon, 3), round(alt, 1)])
        return points
