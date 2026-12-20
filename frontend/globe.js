const WS_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";

// ---- Your city (change these numbers to your own city) ----
const MY_CITY = { name: "Sydney", lat: -33.87, lon: 151.21 };

const $ = (id) => document.getElementById(id);
const statusChip = $("status");
const followBox = document.getElementById("follow");

// 1. Create the globe and wrap your map around it like a skin
const globe = Globe()(document.getElementById("globe"))
  .globeImageUrl("earth.jpg")
  .backgroundColor("rgba(0,0,0,0)")
  .atmosphereColor("#6fb6ff")
  .atmosphereAltitude(0.2);

// 2. Markers: the ISS (red, floating above the surface) and you (blue, on the ground)
const iss = { lat: 0, lng: 0, alt: 0.02, radius: 0.7, color: "rgba(0,0,0,0)", label: "ISS" };
const me = { lat: MY_CITY.lat, lng: MY_CITY.lon, alt: 0.01, radius: 0.6, color: "#4fd8ff", label: MY_CITY.name };

globe
  .pointsData([me, iss])
  .pointLat((d) => d.lat)
  .pointLng((d) => d.lng)
  .pointAltitude((d) => d.alt)
  .pointRadius((d) => d.radius)
  .pointColor((d) => d.color)
  .pointLabel((d) => d.label);

// 3. A pulsing ring on the ground under the ISS
globe
  .ringsData([iss])
  .ringLat((d) => d.lat)
  .ringLng((d) => d.lng)
  .ringMaxRadius(6)
  .ringPropagationSpeed(2)
  .ringRepeatPeriod(1500)
  .ringColor(() => (t) => "rgba(255, 176, 46, " + Math.max(0, 1 - t).toFixed(3) + ")");

// 4. The orbit trail. It's a list of separate lines ("segments").
//    We start a new segment whenever the ISS crosses the left/right edge of the map,
//    otherwise the line would streak all the way round the globe.
const MAX_TRAIL_POINTS = 300;
const segments = [[]];

function addTrailPoint(lat, lng) {
  let current = segments[segments.length - 1];
  const previous = current[current.length - 1];

  if (previous && Math.abs(lng - previous[1]) > 180) {
    current = [];
    segments.push(current);
  }
  current.push([lat, lng, 0.012]);   // draw the trail just above the ground, like on a map

  // Keep only the newest points
  let total = segments.reduce((sum, s) => sum + s.length, 0);
  while (total > MAX_TRAIL_POINTS) {
    segments[0].shift();
    if (segments[0].length === 0 && segments.length > 1) segments.shift();
    total--;
  }

  redrawPaths();
}

globe
  .pathPoints("points")
  .pathPointLat((p) => p[0])
  .pathPointLng((p) => p[1])
  .pathPointAlt((p) => p[2])
  .pathColor((d) => d.color)
  .pathDashLength((d) => (d.dashed ? 0.008 : 1))
  .pathDashGap((d) => (d.dashed ? 0.006 : 0))
  .pathStroke(0.35)
  .pathTransitionDuration(0);

// ---- Telemetry card ----
let lastData = null;       // the newest reading from the server
let lastUpdate = 0;        // when it arrived (milliseconds)
let unit = "km";           // "km" or "mi"

const KM_TO_MI = 0.621371;
$("cityName").textContent = MY_CITY.name;

function setStatus(kind, text) {
  statusChip.className = "chip " + kind;
  statusChip.textContent = text;
}

// Distance over the Earth's surface between two lat/lon points (haversine formula)
function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

// Turn a number into text with thousands separators, e.g. 27580 -> "27,580"
const fmt = (n, digits = 0) => n.toLocaleString("en-AU", { maximumFractionDigits: digits });

function renderTelemetry() {
  if (!lastData) return;
  const k = unit === "km" ? 1 : KM_TO_MI;
  const short = unit === "km" ? "km" : "mi";

  $("lat").innerHTML = Math.abs(lastData.latitude).toFixed(2) + "°<small>" + (lastData.latitude >= 0 ? "N" : "S") + "</small>";
  $("lon").innerHTML = Math.abs(lastData.longitude).toFixed(2) + "°<small>" + (lastData.longitude >= 0 ? "E" : "W") + "</small>";
  $("alt").innerHTML = fmt(lastData.altitude * k) + "<small>" + short + "</small>";
  $("speed").innerHTML = fmt(lastData.velocity * k) + "<small>" + short + "/h</small>";

  const d = distanceKm(lastData.latitude, lastData.longitude, MY_CITY.lat, MY_CITY.lon);
  $("dist").textContent = fmt(d * k) + " " + short;
}

// The km / miles buttons
document.querySelectorAll(".units button").forEach((btn) => {
  btn.addEventListener("click", () => {
    unit = btn.dataset.unit;
    document.querySelectorAll(".units button").forEach((b) => b.classList.toggle("on", b === btn));
    renderTelemetry();
  });
});

// If no data has arrived for 6 seconds, the chip stops claiming to be live
setInterval(() => {
  if (lastUpdate && Date.now() - lastUpdate > 6000) setStatus("lost", "Stale");
}, 1000);

// 5. Called every time the server pushes a new position
let firstUpdate = true;

function showISS(data) {
  iss.lat = data.latitude;
  iss.lng = data.longitude;

  refreshPoints();   // re-draw the markers with the new position
  globe.ringsData([iss]);
  addTrailPoint(data.latitude, data.longitude);

  if (firstUpdate || followBox.checked) {
    globe.pointOfView({ lat: iss.lat, lng: iss.lng, altitude: 2.2 }, firstUpdate ? 0 : 1500);
    firstUpdate = false;
  }

  lastData = data;
  lastUpdate = Date.now();
  setStatus("live", "Live");
  renderTelemetry();
}

// 6. Connect to the server (same code as the flat map)
function connect() {
  const socket = new WebSocket(WS_URL);

  socket.onopen = () => setStatus("", "Waiting");
  socket.onmessage = (event) => { showISS(JSON.parse(event.data)); };
  socket.onclose = () => {
    setStatus("lost", "Reconnecting");
    setTimeout(connect, 2000);
  };
  socket.onerror = () => socket.close();
}

connect();

// Keep the globe the right size if the window changes
window.addEventListener("resize", () => {
  globe.width(window.innerWidth).height(window.innerHeight);
});

// ---- Day / night shading ----
const dayNightBox = $("daynight");
const earthImg = new Image();
let earthReady = false;

function applyTexture() {
  if (!earthReady) return;
  globe.globeImageUrl(
    dayNightBox.checked ? makeDayNightTexture(earthImg, viewDate()) : "earth.jpg"
  );
}

earthImg.onload = () => { earthReady = true; applyTexture(); };
earthImg.src = "earth.jpg";

dayNightBox.addEventListener("change", applyTexture);
setInterval(applyTexture, 60000);     // the terminator moves, so repaint every minute

// ---- Predicted path (calculated by the Python backend with SGP4) ----
const API_ORBIT = location.origin + "/api/orbit";
let predicted = [];

const GROUND = 0.012;        // lines are drawn just above the ground, like on a map

// A colour like "rgba(79,216,255,0.50)": alpha is how see-through it is
const fade = (rgb, alpha) => "rgba(" + rgb + "," + alpha.toFixed(2) + ")";

// The backend sends [lat, lon, altitude_km]. We cut the line wherever it crosses the
// left/right edge of the map, and give each point a colour that fades with distance.
function splitAtDateline(points) {
  const pieces = [{ points: [], colors: [] }];
  let previous = null;
  points.forEach(([lat, lng], i) => {
    if (previous !== null && Math.abs(lng - previous) > 180) pieces.push({ points: [], colors: [] });
    const piece = pieces[pieces.length - 1];
    piece.points.push([lat, lng, GROUND]);
    piece.colors.push(fade("79,216,255", 0.9 - 0.85 * (i / (points.length - 1))));
    previous = lng;
  });
  return pieces;
}

async function loadPrediction() {
  try {
    // 92 minutes is about one lap, so the line never overlaps itself
    const response = await fetch(API_ORBIT + "?minutes=92");
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    predicted = splitAtDateline(data.points)
      .filter((piece) => piece.points.length > 1)
      .map((piece) => ({ points: piece.points, color: piece.colors }));
    redrawPaths();
  } catch (error) {
    console.warn("Could not load the predicted path:", error);
  }
}

// Draw the predicted path and the trail together. The trail fades out towards its oldest end.
function redrawPaths() {
  const lines = segments.filter((points) => points.length > 1);
  const total = lines.reduce((sum, points) => sum + points.length, 0);
  let index = 0;
  const trail = lines.map((points) => ({
    points,
    color: points.map(() => fade("255,176,46", 0.1 + 0.85 * (index++ / Math.max(1, total - 1)))),
  }));
  globe.pathsData([...predicted, ...trail]);
}

loadPrediction();
setInterval(loadPrediction, 5 * 60 * 1000);   // refresh every 5 minutes

// ---- Pass predictor: when does the ISS fly over my city? ----
const MY_TZ = "Australia/Sydney";     // times are shown in your city's time zone
const API_PASSES = location.origin + "/api/passes?lat=" + MY_CITY.lat + "&lon=" + MY_CITY.lon + "&days=5";

let passes = [];

$("passCity").textContent = MY_CITY.name;
$("tzLabel").textContent = "Times in " +
  new Date().toLocaleTimeString("en-AU", { timeZone: MY_TZ, timeZoneName: "short" }).split(" ").pop();

// 0-360 degrees -> a compass word. 0 = N, 90 = E, 180 = S, 270 = W
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (deg) => COMPASS[Math.round(deg / 22.5) % 16];

const dayText = (date) => date.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: MY_TZ });
const timeText = (date) => date.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: MY_TZ });

function renderPasses() {
  const list = $("passList");
  list.innerHTML = "";

  if (passes.length === 0) {
    list.innerHTML = '<li class="empty">No passes found in the next 5 days.</li>';
    return;
  }

  for (const p of passes) {
    const start = new Date(p.start);
    const minutes = Math.max(1, Math.round(p.duration_s / 60));
    const item = document.createElement("li");
    item.className = "pass";
    item.innerHTML =
      '<div class="when">' + dayText(start) + "<span>" + timeText(start) + "</span></div>" +
      '<div class="meta">' + minutes + " min · max " + Math.round(p.max_elevation) + "° · " +
        compass(p.start_az) + " → " + compass(p.end_az) + "</div>" +
      '<span class="tag ' + (p.visible ? "visible" : "") + '">' + (p.visible ? "Visible" : "Not visible") + "</span>";
    list.appendChild(item);
  }
}

// "Next pass in 3 h 12 min", updated every 30 seconds
function updateCountdown() {
  const box = $("nextPass");
  const now = Date.now();
  const upcoming = passes.find((p) => new Date(p.end).getTime() > now);
  if (!upcoming) { box.className = "next"; box.textContent = passes.length ? "No more passes soon" : "No passes found"; return; }

  const start = new Date(upcoming.start).getTime();
  if (start <= now) { box.className = "next now"; box.textContent = "Overhead right now!"; return; }

  const mins = Math.round((start - now) / 60000);
  const text = mins >= 60 ? Math.floor(mins / 60) + " h " + (mins % 60) + " min" : mins + " min";
  box.className = "next";
  box.textContent = "Next pass in " + text;
}

async function loadPasses() {
  try {
    const response = await fetch(API_PASSES);
    if (!response.ok) throw new Error("HTTP " + response.status);
    passes = (await response.json()).passes;
    renderPasses();
    updateCountdown();
  } catch (error) {
    console.warn("Could not load passes:", error);
    $("nextPass").textContent = "Passes unavailable";
    $("passList").innerHTML = '<li class="empty">Could not reach the server. Is uvicorn running?</li>';
    setTimeout(loadPasses, 5000);       // try again in a few seconds
  }
}

loadPasses();
setInterval(loadPasses, 10 * 60 * 1000);
setInterval(updateCountdown, 30000);

// ---- Time travel: drag the slider to see where the ISS was / will be ----
const API_TIMELINE = API_ORBIT + "?minutes=100&past=95";   // 95 min back, 100 min ahead

let timeline = null;       // { start: ms, step: ms, points: [[lat, lon, altKm], ...] }
let offsetMin = 0;         // slider position: minutes from now (negative = past)

const scrub = $("scrub");
const scrubTime = $("scrubTime");

// A second ISS marker (white) that shows where the ISS is at the slider's time
const ghost = { lat: 0, lng: 0, alt: 0.02, radius: 0.7, color: "#ffffff", label: "ISS at this time", active: false };

function refreshPoints() {
  const markers = ghost.active ? [me, iss, ghost] : [me, iss];
  globe.pointsData(markers);
  globe.labelsData(markers.filter((d) => d !== iss));   // the satellite icon replaces the ISS text
  globe.htmlElementsData(ghost.active ? [iss, ghost] : [iss]);   // the satellite emoji
}

// "Now", moved by the slider
function viewDate() {
  return new Date(Date.now() + offsetMin * 60000);
}

// Position at any moment between two known points (a straight-line blend)
function positionAt(timeMs) {
  const f = (timeMs - timeline.start) / timeline.step;
  const i = Math.max(0, Math.min(timeline.points.length - 2, Math.floor(f)));
  const t = Math.max(0, Math.min(1, f - i));
  const a = timeline.points[i];
  const b = timeline.points[i + 1];

  let dLon = b[1] - a[1];                  // handle the jump across the dateline
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  let lng = a[1] + dLon * t;
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;

  return { lat: a[0] + (b[0] - a[0]) * t, lng };
}

function offsetText(min) {
  const abs = Math.abs(min);
  const amount = abs >= 60 ? Math.floor(abs / 60) + " h " + String(abs % 60).padStart(2, "0") + " min" : abs + " min";
  return (min > 0 ? "+" : "−") + amount;
}

function placeGhost() {
  const when = viewDate();
  const p = positionAt(when.getTime());
  ghost.lat = p.lat;
  ghost.lng = p.lng;
  scrubTime.textContent = dayText(when) + " · " + timeText(when) + " (" + offsetText(offsetMin) + ")";
  return p;
}

// Wait a moment between redraws: repainting the Earth for every pixel of dragging would be slow
let textureTimer = null;
function scheduleTexture() {
  if (textureTimer) return;
  textureTimer = setTimeout(() => { textureTimer = null; applyTexture(); }, 150);
}

function onScrub() {
  offsetMin = Number(scrub.value);

  if (offsetMin === 0) {                   // back to the present
    ghost.active = false;
    scrubTime.textContent = "Now (live)";
    refreshPoints();
    globe.pointOfView({ lat: iss.lat, lng: iss.lng, altitude: 2.2 }, 600);
    scheduleTexture();
    return;
  }

  followBox.checked = false;               // otherwise the camera keeps jumping back to the live ISS
  ghost.active = true;
  const p = placeGhost();
  refreshPoints();
  globe.pointOfView({ lat: p.lat, lng: p.lng, altitude: 2.2 }, 300);
  scheduleTexture();
}

scrub.addEventListener("input", onScrub);
$("scrubNow").addEventListener("click", () => { scrub.value = 0; onScrub(); });

// Keep the white marker and the clock correct as real time passes
setInterval(() => {
  if (offsetMin !== 0 && timeline) { placeGhost(); refreshPoints(); }
}, 1000);

async function loadTimeline() {
  try {
    const response = await fetch(API_TIMELINE);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    timeline = { start: Date.parse(data.start), step: data.step_seconds * 1000, points: data.points };
    scrub.disabled = false;
    if (offsetMin === 0) scrubTime.textContent = "Now (live)";
  } catch (error) {
    console.warn("Could not load the time-travel data:", error);
    setTimeout(loadTimeline, 5000);
  }
}

loadTimeline();
setInterval(loadTimeline, 5 * 60 * 1000);

// ---- Text labels on the globe ----
globe
  .labelLat((d) => d.lat)
  .labelLng((d) => d.lng)
  .labelText((d) => (d === ghost ? "ISS then" : d.label))
  .labelSize(1.6)
  .labelDotRadius(0)
  .labelAltitude((d) => d.alt + 0.02)
  .labelColor((d) => (d === me ? "#4fd8ff" : d === ghost ? "#ffffff" : "#ffb02e"))
  .labelResolution(2)
  .labelsTransitionDuration(0);        // move labels instantly (no gliding)
globe.pointsTransitionDuration(0);     // same for the markers, so they are always exactly where the data says
refreshPoints();

// ---- Top banner: what is the ISS flying over? ----
let isLandAt = () => false;
earthImg.addEventListener("load", () => { isLandAt = makeLandSampler(earthImg); updateBanner(); });

const fmtCoord = (value, plus, minus) => Math.abs(value).toFixed(2) + "° " + (value >= 0 ? plus : minus);

function updateBanner() {
  const spot = ghost.active ? ghost : iss;
  if (!ghost.active && iss.lat === 0 && iss.lng === 0) return;     // no data yet
  $("bannerKicker").textContent = ghost.active ? (offsetMin < 0 ? "Was over" : "Will be over") : "Now over";
  $("bannerPlace").textContent = regionName(spot.lat, spot.lng, isLandAt(spot.lat, spot.lng));
  $("bannerCoords").textContent = fmtCoord(spot.lat, "N", "S") + "  ·  " + fmtCoord(spot.lng, "E", "W");
}
setInterval(updateBanner, 1000);


// ---- Satellite icon instead of a dot ----
// An "HTML element" is an ordinary web page element that globe.gl pins to a spot on the globe.
function makeIcon(extraClass) {
  const el = document.createElement("div");
  el.className = "iss-icon " + extraClass;
  el.textContent = "\u{1F6F0}\uFE0F";            // the satellite emoji
  return el;
}
const issIcon = makeIcon("");
const ghostIcon = makeIcon("ghost");

globe
  .htmlLat((d) => d.lat)
  .htmlLng((d) => d.lng)
  .htmlAltitude(0.03)
  .htmlElement((d) => (d === ghost ? ghostIcon : issIcon))
  .htmlTransitionDuration(0)
  // hide the icon while the ISS is on the far side of the Earth
  .htmlElementVisibilityModifier((el, visible) => { el.style.opacity = visible ? (el.classList.contains("ghost") ? 0.6 : 1) : 0; });
refreshPoints();
