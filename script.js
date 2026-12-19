// Turns a latitude/longitude into a position on the map, as percentages
function project(lat, lon) {
  const x = ((lon + 180) / 360) * 100;
  const y = ((90 - lat) / 180) * 100;
  return { x, y };
}

const map = document.getElementById("map");
const dot = document.getElementById("dot");
const me = document.getElementById("me");
const readout = document.getElementById("readout");

// ---- Your city (change these numbers to your own city) ----
const MY_CITY = { name: "Sydney", lat: -33.87, lon: 151.21 };

const mine = project(MY_CITY.lat, MY_CITY.lon);
me.style.left = mine.x + "%";
me.style.top = mine.y + "%";
me.title = MY_CITY.name;

// ---- The ISS ----
const WS_URL = "ws://127.0.0.1:8000/ws";
const MAX_TRAIL_DOTS = 300;   // 300 dots x 2 seconds = the last 10 minutes

let lastX = null;
const trailDots = [];

function addTrailDot(x, y) {
  const spot = document.createElement("div");
  spot.className = "trail";
  spot.style.left = x + "%";
  spot.style.top = y + "%";
  map.appendChild(spot);
  trailDots.push(spot);

  if (trailDots.length > MAX_TRAIL_DOTS) {
    trailDots.shift().remove();
  }
}

// Called every time the server pushes a new position
function showISS(data) {
  const { x, y } = project(data.latitude, data.longitude);

  const crossedEdge = lastX !== null && Math.abs(x - lastX) > 50;
  dot.style.transition = crossedEdge ? "none" : "";
  lastX = x;

  addTrailDot(x, y);
  dot.style.left = x + "%";
  dot.style.top = y + "%";

  readout.textContent =
    "Lat " + data.latitude.toFixed(2) + "°  " +
    "Lon " + data.longitude.toFixed(2) + "°  " +
    "Altitude " + data.altitude.toFixed(0) + " km  " +
    "Speed " + data.velocity.toFixed(0) + " km/h";
}

// Open the "phone line" to the server, and call again if it drops
function connect() {
  const socket = new WebSocket(WS_URL);

  socket.onopen = () => {
    readout.textContent = "Connected. Waiting for data…";
  };

  socket.onmessage = (event) => {
    showISS(JSON.parse(event.data));   // turn the text back into an object
  };

  socket.onclose = () => {
    readout.textContent = "Connection lost. Reconnecting…";
    setTimeout(connect, 2000);         // try again in 2 seconds
  };

  socket.onerror = () => socket.close();
}

connect();
