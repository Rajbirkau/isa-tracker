// region.js - "What is the ISS flying over?"
// A rough guess is good enough for a live caption.

const inBox = (lat, lon, [la0, la1, lo0, lo1]) =>
  lat >= la0 && lat <= la1 && lon >= lo0 && lon <= lo1;

function regionName(lat, lon, isLand) {
  if (lat < -60) return isLand ? "Antarctica" : "Southern Ocean";

  if (isLand) {
    if (inBox(lat, lon, [59, 84, -75, -10])) return "Greenland";
    if (inBox(lat, lon, [-50, -8, 110, 180])) return "Australia & Oceania";
    if (inBox(lat, lon, [-36, 37, -20, 52])) return "Africa";
    if (inBox(lat, lon, [35, 72, -25, 45])) return "Europe";
    if (inBox(lat, lon, [-12, 80, 25, 180])) return "Asia";
    if (inBox(lat, lon, [7, 84, -170, -50])) return "North America";
    if (inBox(lat, lon, [-58, 13, -82, -34])) return "South America";
    return "Land";
  }

  if (inBox(lat, lon, [-47, -30, 148, 176])) return "Tasman Sea";
  if (inBox(lat, lon, [-25, -10, 147, 166])) return "Coral Sea";
  if (inBox(lat, lon, [-17, -8, 124, 142])) return "Arafura & Timor Seas";
  if (inBox(lat, lon, [-39, -31, 115, 140])) return "Southern Ocean (Great Australian Bight)";
  if (inBox(lat, lon, [5, 23, 80, 100])) return "Bay of Bengal";
  if (inBox(lat, lon, [5, 25, 50, 75])) return "Arabian Sea";
  if (inBox(lat, lon, [0, 23, 105, 121])) return "South China Sea";
  if (inBox(lat, lon, [41, 47, 27, 42])) return "Black Sea";
  if (inBox(lat, lon, [36, 47, 46, 55])) return "Caspian Sea";
  if (inBox(lat, lon, [30, 46, -6, 36])) return "Mediterranean Sea";
  if (inBox(lat, lon, [8, 31, -98, -78])) return "Gulf of Mexico & Caribbean";
  if (lat > 66) return "Arctic Ocean";
  if (lon >= -70 && lon < 20) return "Atlantic Ocean";
  if (lon >= 20 && lon < 100) return "Indian Ocean";
  if (lon >= 100 && lon < 147 && lat < -10) return "Indian Ocean";
  return "Pacific Ocean";
}

// Is this lat/lon land or water? We look at the colour of that spot on the map picture:
// blue = water, green / brown / white = land and ice.
function makeLandSampler(img) {
  const w = 720, h = 360;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  let data;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch (error) {
    return () => false;                       // the browser wouldn't let us read the picture
  }

  return (lat, lon) => {
    const x = Math.min(w - 1, Math.max(0, Math.floor(((lon + 180) / 360) * w)));
    const y = Math.min(h - 1, Math.max(0, Math.floor(((90 - lat) / 180) * h)));
    const i = (y * w + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 185 && mx - mn < 60) return true;     // ice and snow
    return g > b || r > b;                         // green / brown land vs. blue water
  };
}
