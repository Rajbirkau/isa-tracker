// flat.js - the flat map view (a second way to look at the same data)
// It reuses what globe.js already knows: iss, me, ghost, segments, predicted, earthImg ...

const flat = document.createElement("canvas");
flat.id = "flat";
document.body.insertBefore(flat, $("globe"));
const fctx = flat.getContext("2d");

// Two buttons at the top of the Telemetry card: "3D globe" / "Flat map"
const switcher = document.createElement("div");
switcher.className = "viewswitch";
switcher.innerHTML = '<button type="button" data-view="globe" class="on">3D globe</button>' +
                     '<button type="button" data-view="flat">Flat map</button>';
document.querySelector(".card").appendChild(switcher);

let flatOn = false;
switcher.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", () => {
    flatOn = btn.dataset.view === "flat";
    document.body.classList.toggle("flat-mode", flatOn);
    switcher.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    window.dispatchEvent(new Event("resize"));      // tell the globe to re-measure itself
    if (flatOn) requestAnimationFrame(drawFlat);
  });
});

// The map picture (with night shading) for the time being shown
let flatTexture = null;
let flatTextureKey = "";
function refreshFlatTexture() {
  const key = Math.floor(viewDate().getTime() / 60000) + "|" + dayNightBox.checked;
  if (key === flatTextureKey || !earthImg.complete || !earthImg.naturalWidth) return;
  flatTextureKey = key;
  if (!dayNightBox.checked) { flatTexture = earthImg; return; }
  const img = new Image();
  img.onload = () => { flatTexture = img; };
  img.src = makeDayNightTexture(earthImg, viewDate());
}

// Fit a 2:1 map into the window, leaving room for the top banner and the bottom slider.
// On a phone the map goes underneath the Telemetry card instead.
function mapRect() {
  const w = flat.clientWidth, h = flat.clientHeight;
  const small = w < 700;
  const top = small ? document.querySelector(".card").getBoundingClientRect().bottom + 14 : 100;
  const bottom = small ? 20 : 110;
  const mh = Math.max(60, Math.min((w - 24) / 2, h - top - bottom));
  return { x: (w - mh * 2) / 2, y: top, w: mh * 2, h: mh };
}

function drawFlat() {
  if (!flatOn) return;

  const dpr = window.devicePixelRatio || 1;
  if (flat.width !== Math.round(flat.clientWidth * dpr) || flat.height !== Math.round(flat.clientHeight * dpr)) {
    flat.width = Math.round(flat.clientWidth * dpr);
    flat.height = Math.round(flat.clientHeight * dpr);
  }
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fctx.clearRect(0, 0, flat.clientWidth, flat.clientHeight);

  refreshFlatTexture();
  const m = mapRect();
  const X = (lng) => m.x + ((lng + 180) / 360) * m.w;
  const Y = (lat) => m.y + ((90 - lat) / 180) * m.h;

  // The map itself, with a thin frame
  const picture = flatTexture || (earthImg.complete && earthImg.naturalWidth ? earthImg : null);
  if (picture) fctx.drawImage(picture, m.x, m.y, m.w, m.h);
  fctx.strokeStyle = "rgba(255,255,255,0.18)";
  fctx.lineWidth = 1;
  fctx.strokeRect(m.x, m.y, m.w, m.h);

  // Faint grid every 30 degrees
  fctx.strokeStyle = "rgba(255,255,255,0.07)";
  fctx.beginPath();
  for (let lng = -150; lng <= 150; lng += 30) { fctx.moveTo(X(lng), m.y); fctx.lineTo(X(lng), m.y + m.h); }
  for (let lat = -60; lat <= 60; lat += 30) { fctx.moveTo(m.x, Y(lat)); fctx.lineTo(m.x + m.w, Y(lat)); }
  fctx.stroke();

  // Draw a line one little piece at a time so each piece can have its own colour (the fade)
  const fadedLine = (points, colorAt) => {
    fctx.lineWidth = 2;
    fctx.lineCap = "round";
    for (let i = 0; i < points.length - 1; i++) {
      fctx.strokeStyle = colorAt(i);
      fctx.beginPath();
      fctx.moveTo(X(points[i][1]), Y(points[i][0]));
      fctx.lineTo(X(points[i + 1][1]), Y(points[i + 1][0]));
      fctx.stroke();
    }
  };

  // Where it is going (cyan, fading out)
  predicted.forEach((piece) => fadedLine(piece.points, (i) => piece.color[i]));

  // Where it has been (orange, fading in towards the ISS)
  const lines = segments.filter((points) => points.length > 1);
  const total = lines.reduce((sum, points) => sum + points.length, 0);
  let n = 0;
  lines.forEach((points) => {
    const start = n;
    n += points.length;
    fadedLine(points, (i) => fade("255,176,46", 0.1 + 0.85 * ((start + i) / Math.max(1, total - 1))));
  });

  // A dot with a label
  const dot = (lat, lng, color, label, radius) => {
    const x = X(lng), y = Y(lat);
    fctx.fillStyle = color;
    fctx.beginPath(); fctx.arc(x, y, radius, 0, Math.PI * 2); fctx.fill();
    fctx.strokeStyle = "rgba(255,255,255,0.85)";
    fctx.lineWidth = 1.5;
    fctx.stroke();
    fctx.font = "600 12px 'JetBrains Mono', monospace";
    fctx.fillStyle = color;
    fctx.textBaseline = "middle";
    // put the label on the left if it would run off the right edge of the window
    const room = flat.clientWidth - x - radius - 10;
    if (fctx.measureText(label).width > room) {
      fctx.textAlign = "right";
      fctx.fillText(label, x - radius - 6, y);
      fctx.textAlign = "left";
    } else {
      fctx.fillText(label, x + radius + 6, y);
    }
  };

  dot(me.lat, me.lng, "#4fd8ff", me.label, 5);
  if (ghost.active) dot(ghost.lat, ghost.lng, "#ffffff", "ISS then", 6);
  if (!(iss.lat === 0 && iss.lng === 0)) {
    // a pulsing ring so the ISS is easy to find
    const pulse = (Date.now() % 1600) / 1600;
    fctx.strokeStyle = "rgba(255,60,60," + (0.7 * (1 - pulse)).toFixed(2) + ")";
    fctx.lineWidth = 2;
    fctx.beginPath(); fctx.arc(X(iss.lng), Y(iss.lat), 8 + 16 * pulse, 0, Math.PI * 2); fctx.stroke();
    fctx.font = "26px sans-serif";                 // the satellite emoji
    fctx.textAlign = "center";
    fctx.textBaseline = "middle";
    fctx.fillStyle = "#fff";
    fctx.fillText("\u{1F6F0}\uFE0F", X(iss.lng), Y(iss.lat));
    fctx.textAlign = "left";
    fctx.font = "600 12px 'JetBrains Mono', monospace";
    fctx.fillStyle = "#ff6b6b";
    fctx.fillText("ISS", X(iss.lng) + 18, Y(iss.lat));
  }

  requestAnimationFrame(drawFlat);
}
