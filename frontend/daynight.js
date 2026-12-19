// ---- Where is the Sun? ----
// Returns the point on Earth where the Sun is directly overhead right now.
function sunPosition(date) {
  const rad = Math.PI / 180;

  // Days since the year 2000 (a standard starting point for astronomy formulas)
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;

  // Where the Sun is along its yearly path (simplified formulas)
  const meanLon = (280.460 + 0.9856474 * d) % 360;
  const meanAnomaly = (357.528 + 0.9856003 * d) % 360;
  const eclipticLon = meanLon + 1.915 * Math.sin(meanAnomaly * rad) + 0.020 * Math.sin(2 * meanAnomaly * rad);
  const tilt = 23.439 - 0.0000004 * d;          // the tilt of the Earth's axis

  // Latitude directly under the Sun (this is what changes with the seasons)
  const lat = Math.asin(Math.sin(tilt * rad) * Math.sin(eclipticLon * rad)) / rad;

  // Longitude directly under the Sun (this is what changes with the time of day)
  const ra = Math.atan2(Math.cos(tilt * rad) * Math.sin(eclipticLon * rad), Math.cos(eclipticLon * rad)) / rad;
  const gmst = (280.46061837 + 360.98564736629 * d) % 360;   // how far the Earth has turned
  let lon = (ra - gmst) % 360;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;

  return { lat, lon };
}

// ---- Paint the night onto the map image ----
// Takes the loaded earth image and returns a new picture (as a data URL)
// with the night side darkened.
function makeDayNightTexture(img, date) {
  const rad = Math.PI / 180;
  const sun = sunPosition(date);

  // 1. A small "shadow map": one pixel per degree (360 x 180), each pixel is
  //    transparent in daylight and dark blue at night.
  const W = 360, H = 180;
  const shade = document.createElement("canvas");
  shade.width = W; shade.height = H;
  const sctx = shade.getContext("2d");
  const pixels = sctx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    const lat = 90 - (y + 0.5);
    for (let x = 0; x < W; x++) {
      const lon = (x + 0.5) - 180;

      // How high is the Sun in the sky at this spot? (1 = overhead, 0 = on the horizon, -1 = opposite side)
      const sinElevation =
        Math.sin(lat * rad) * Math.sin(sun.lat * rad) +
        Math.cos(lat * rad) * Math.cos(sun.lat * rad) * Math.cos((lon - sun.lon) * rad);

      // Smooth fade across the horizon (twilight) instead of a hard edge
      let t = (sinElevation + 0.12) / 0.24;      // 0 = full night, 1 = full day
      t = Math.min(1, Math.max(0, t));
      t = t * t * (3 - 2 * t);                    // "smoothstep" easing

      const i = (y * W + x) * 4;
      pixels.data[i]     = 3;                     // red
      pixels.data[i + 1] = 8;                     // green
      pixels.data[i + 2] = 28;                    // blue
      pixels.data[i + 3] = Math.round((1 - t) * 215);   // how dark: 0 (day) to 215 (night)
    }
  }
  sctx.putImageData(pixels, 0, 0);

  // 2. Draw the Earth, then stretch the shadow map over the top.
  //    The browser smooths the stretch, so the edge looks soft.
  const out = document.createElement("canvas");
  out.width = Math.min(img.naturalWidth, 4096);
  out.height = Math.round(out.width / 2);
  const ctx = out.getContext("2d");
  ctx.drawImage(img, 0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(shade, 0, 0, out.width, out.height);

  return out.toDataURL("image/jpeg", 0.9);
}
