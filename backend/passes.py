"""
passes.py - finds when the ISS flies over a place on Earth.

Every 10 seconds for the next few days we ask: where is the ISS in the sky,
as seen from this spot? When it is above the horizon, that's a "pass".
"""
import math
from datetime import timedelta

from sgp4.api import jday

from backend.orbit import EARTH_RADIUS_KM, ECC2, RAD, spin_angle

STEP_SECONDS = 10          # how often we check the sky
MIN_PEAK_ELEVATION = 10    # ignore passes that never get higher than this (degrees)


def observer_position(lat, lon):
    """A spot on the ground (lat/lon in degrees) -> x, y, z in km (Earth-fixed)."""
    la, lo = lat * RAD, lon * RAD
    n = EARTH_RADIUS_KM / math.sqrt(1 - ECC2 * math.sin(la) ** 2)
    return (n * math.cos(la) * math.cos(lo),
            n * math.cos(la) * math.sin(lo),
            n * (1 - ECC2) * math.sin(la))


def sun_direction(jd):
    """Where is the Sun in the sky of space? -> (right ascension, declination) in radians."""
    d = jd - 2451545.0
    mean_lon = (280.460 + 0.9856474 * d) % 360
    anomaly = (357.528 + 0.9856003 * d) % 360
    ecliptic = mean_lon + 1.915 * math.sin(anomaly * RAD) + 0.020 * math.sin(2 * anomaly * RAD)
    tilt = 23.439 - 0.0000004 * d
    dec = math.asin(math.sin(tilt * RAD) * math.sin(ecliptic * RAD))
    ra = math.atan2(math.cos(tilt * RAD) * math.sin(ecliptic * RAD), math.cos(ecliptic * RAD))
    return ra, dec


def look(sat, when, lat, lon, observer):
    """
    Look up at the ISS from (lat, lon) at time `when`.
    Returns (elevation, azimuth, iss_in_sunlight, sun_elevation) or None.
      elevation: degrees above the horizon (0 = on the horizon, 90 = straight up)
      azimuth:   compass direction in degrees (0 = north, 90 = east, 180 = south)
    """
    jd, fr = jday(when.year, when.month, when.day, when.hour, when.minute,
                  when.second + when.microsecond / 1e6)
    error, r, _ = sat.sgp4(jd, fr)
    if error != 0:
        return None

    # Rotate from space coordinates to ground coordinates (the Earth spins)
    gmst = spin_angle(jd + fr)
    c, s = math.cos(gmst), math.sin(gmst)
    x = r[0] * c + r[1] * s
    y = -r[0] * s + r[1] * c
    z = r[2]

    # Arrow from you to the ISS
    dx, dy, dz = x - observer[0], y - observer[1], z - observer[2]

    # Split that arrow into east / north / up as seen from where you stand
    la, lo = lat * RAD, lon * RAD
    east = -math.sin(lo) * dx + math.cos(lo) * dy
    north = (-math.sin(la) * math.cos(lo) * dx - math.sin(la) * math.sin(lo) * dy
             + math.cos(la) * dz)
    up = (math.cos(la) * math.cos(lo) * dx + math.cos(la) * math.sin(lo) * dy
          + math.sin(la) * dz)
    distance = math.sqrt(dx * dx + dy * dy + dz * dz)

    elevation = math.asin(up / distance) / RAD
    azimuth = (math.atan2(east, north) / RAD) % 360

    # Is the ISS in sunlight, or in the Earth's shadow?
    ra, dec = sun_direction(jd + fr)
    sun = (math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec))
    along = r[0] * sun[0] + r[1] * sun[1] + r[2] * sun[2]
    off_axis = math.sqrt(max(0.0, r[0] ** 2 + r[1] ** 2 + r[2] ** 2 - along ** 2))
    in_sunlight = along > 0 or off_axis > EARTH_RADIUS_KM

    # How high is the Sun for the person on the ground? (negative = below the horizon)
    hour_angle = gmst + lo - ra
    sun_elevation = math.asin(math.sin(la) * math.sin(dec)
                              + math.cos(la) * math.cos(dec) * math.cos(hour_angle)) / RAD

    return elevation, azimuth, in_sunlight, sun_elevation


def find_passes(tracker, lat, lon, start, days=5):
    """List every pass over (lat, lon) in the next `days` days."""
    observer = observer_position(lat, lon)
    passes = []
    current = None                       # the pass we are in the middle of, if any

    def finish(p):
        if p["peak_el"] >= MIN_PEAK_ELEVATION:
            passes.append({
                "start": p["start"].isoformat().replace("+00:00", "Z"),
                "peak": p["peak_time"].isoformat().replace("+00:00", "Z"),
                "end": p["end"].isoformat().replace("+00:00", "Z"),
                "duration_s": int((p["end"] - p["start"]).total_seconds()),
                "max_elevation": round(p["peak_el"], 1),
                "start_az": round(p["start_az"], 1),
                "peak_az": round(p["peak_az"], 1),
                "end_az": round(p["end_az"], 1),
                "visible": p["visible"],
            })

    for i in range(int(days * 86400 / STEP_SECONDS) + 1):
        when = start + timedelta(seconds=i * STEP_SECONDS)
        result = look(tracker.sat, when, lat, lon, observer)
        if result is None:
            continue
        elevation, azimuth, in_sunlight, sun_elevation = result

        if elevation > 0:                # the ISS is above the horizon
            if current is None:
                current = {"start": when, "start_az": azimuth, "peak_el": elevation,
                           "peak_time": when, "peak_az": azimuth, "visible": False}
            if elevation > current["peak_el"]:
                current["peak_el"] = elevation
                current["peak_time"] = when
                current["peak_az"] = azimuth
            # You can only SEE it if it's high enough, lit by the Sun,
            # and the sky where you are is dark (Sun more than 6 degrees down)
            if elevation >= 10 and in_sunlight and sun_elevation <= -6:
                current["visible"] = True
            current["end"] = when
            current["end_az"] = azimuth
        elif current is not None:        # it just dropped below the horizon
            finish(current)
            current = None

    if current is not None:
        finish(current)
    return passes
