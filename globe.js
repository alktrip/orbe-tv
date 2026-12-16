// The globe of the TV screen: Orbe's own land and border outlines (assets/earth/*.bin, Natural
// Earth, public domain), drawn in orthographic projection with the night side shaded.
'use strict';

const Globe = (() => {
  const RAD = Math.PI / 180;

  /** Orbe's compact outline format: "OEG1", ring count, then per ring a point count and int16 pairs. */
  function parse(buffer) {
    const view = new DataView(buffer);
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== 'OEG1') throw new Error('Not an Orbe outline file');
    let at = 4;
    const count = view.getInt32(at, true); at += 4;
    const rings = [];
    for (let r = 0; r < count; r++) {
      const points = view.getInt32(at, true); at += 4;
      const ring = new Float32Array(points * 2);
      for (let i = 0; i < points; i++) {
        ring[i * 2] = view.getInt16(at, true) * 180 / 32767; at += 2;
        ring[i * 2 + 1] = view.getInt16(at, true) * 90 / 32767; at += 2;
      }
      rings.push(ring);
    }
    return rings;
  }

  async function load(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return parse(await response.arrayBuffer());
  }

  /** Same low-precision almanac formula as the app (data/Sun.kt): latitude, longitude in degrees. */
  function subsolar(epochMs) {
    const days = epochMs / 86400000 - 10957.5;
    const meanLongitude = 280.460 + 0.9856474 * days;
    const meanAnomaly = (357.528 + 0.9856003 * days) * RAD;
    const ecliptic = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.020 * Math.sin(2 * meanAnomaly)) * RAD;
    const obliquity = (23.439 - 0.0000004 * days) * RAD;
    const declination = Math.asin(Math.sin(obliquity) * Math.sin(ecliptic));
    const ascension = Math.atan2(Math.cos(obliquity) * Math.sin(ecliptic), Math.cos(ecliptic));
    const sidereal = (18.697374558 + 24.06570982441908 * days) * 15;
    return [declination / RAD, wrap(ascension / RAD - sidereal)];
  }

  function wrap(deg) { return ((deg + 180) % 360 + 360) % 360 - 180; }

  /** The sun's height at a place, in degrees; night below -0.833° (the usual sunset rule). */
  function isNight(lat, lon, epochMs) {
    const [sLat, sLon] = subsolar(epochMs);
    const c = Math.sin(lat * RAD) * Math.sin(sLat * RAD) + Math.cos(lat * RAD) * Math.cos(sLat * RAD) * Math.cos((lon - sLon) * RAD);
    return Math.asin(Math.max(-1, Math.min(1, c))) / RAD < -0.833;
  }

  /** Land filled into a plain longitude/latitude picture, sampled pixel by pixel when drawing the sphere. */
  function landMask(rings, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.beginPath();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const x = (ring[i] + 180) / 360 * width;
        const y = (90 - ring[i + 1]) / 180 * height;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
    }
    g.fill('evenodd');
    const data = g.getImageData(0, 0, width, height).data;
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 127 ? 1 : 0;
    return { mask, width, height };
  }

  class View {
    constructor(canvas, land, borders) {
      this.canvas = canvas;
      this.land = landMask(land, 2048, 1024);
      this.borders = borders;
    }

    /** Draws the Earth facing [lat, lon] at [epochMs]: blue oceans, pale land, night shaded. */
    draw(lat, lon, epochMs) {
      const canvas = this.canvas;
      const size = canvas.width;
      const r = size / 2 - 2;
      const c = size / 2;
      const g = canvas.getContext('2d');
      const image = g.createImageData(size, size);
      const px = image.data;
      const lat0 = lat * RAD, lon0 = lon * RAD;
      const sinLat0 = Math.sin(lat0), cosLat0 = Math.cos(lat0);
      const [sLat, sLon] = subsolar(epochMs);
      const sx = Math.cos(sLat * RAD) * Math.cos(sLon * RAD);
      const sy = Math.cos(sLat * RAD) * Math.sin(sLon * RAD);
      const sz = Math.sin(sLat * RAD);
      const { mask, width: mw, height: mh } = this.land;
      for (let j = 0; j < size; j++) {
        const y = (c - j) / r;
        for (let i = 0; i < size; i++) {
          const x = (i - c) / r;
          const rho2 = x * x + y * y;
          if (rho2 > 1) continue;
          // Inverse orthographic projection.
          const cz = Math.sqrt(1 - rho2);
          const phi = Math.asin(Math.max(-1, Math.min(1, cz * sinLat0 + y * cosLat0)));
          const lam = lon0 + Math.atan2(x, cz * cosLat0 - y * sinLat0);
          const cosPhi = Math.cos(phi);
          const lonDeg = wrap(lam / RAD);
          const latDeg = phi / RAD;
          const mx = Math.min(mw - 1, Math.floor((lonDeg + 180) / 360 * mw));
          const my = Math.min(mh - 1, Math.floor((90 - latDeg) / 180 * mh));
          const isLand = mask[my * mw + mx] === 1;
          // Sunlight: 1 in full day, 0 at night, a soft band at twilight.
          const sun = cosPhi * Math.cos(lam) * sx + cosPhi * Math.sin(lam) * sy + Math.sin(phi) * sz;
          const day = Math.max(0, Math.min(1, (sun + 0.1) / 0.2));
          // Limb darkening, for a round look.
          const limb = 0.55 + 0.45 * cz;
          let red, green, blue;
          if (isLand) {
            red = 44 + 84 * day; green = 58 + 96 * day; blue = 96 + 92 * day;
          } else {
            red = 8 + 14 * day; green = 14 + 44 * day; blue = 34 + 86 * day;
          }
          const k = (j * size + i) * 4;
          px[k] = red * limb; px[k + 1] = green * limb; px[k + 2] = blue * limb; px[k + 3] = 255;
        }
      }
      g.clearRect(0, 0, size, size);
      g.putImageData(image, 0, 0);
      this.strokeBorders(g, c, r, lat0, lon0);
      // A thin atmosphere ring.
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(127,200,248,0.35)';
      g.lineWidth = Math.max(1.5, size / 300);
      g.stroke();
    }

    strokeBorders(g, c, r, lat0, lon0) {
      const sinLat0 = Math.sin(lat0), cosLat0 = Math.cos(lat0);
      g.strokeStyle = 'rgba(228,232,245,0.22)';
      g.lineWidth = Math.max(1, this.canvas.width / 900);
      g.beginPath();
      for (const ring of this.borders) {
        let pen = false;
        for (let i = 0; i < ring.length; i += 2) {
          const phi = ring[i + 1] * RAD, lam = ring[i] * RAD - lon0;
          const cosPhi = Math.cos(phi);
          const visible = sinLat0 * Math.sin(phi) + cosLat0 * cosPhi * Math.cos(lam) > 0;
          if (!visible) { pen = false; continue; }
          const x = c + r * cosPhi * Math.sin(lam);
          const y = c - r * (cosLat0 * Math.sin(phi) - sinLat0 * cosPhi * Math.cos(lam));
          if (pen) g.lineTo(x, y); else g.moveTo(x, y);
          pen = true;
        }
      }
      g.stroke();
    }

    /** Where [lat, lon] lands on the canvas when facing [lat0, lon0] (in canvas pixels), or null behind. */
    project(lat, lon, lat0, lon0) {
      const size = this.canvas.width, r = size / 2 - 2, c = size / 2;
      const phi = lat * RAD, lam = (lon - lon0) * RAD, p0 = lat0 * RAD;
      const cosPhi = Math.cos(phi);
      if (Math.sin(p0) * Math.sin(phi) + Math.cos(p0) * cosPhi * Math.cos(lam) <= 0) return null;
      return [c + r * cosPhi * Math.sin(lam), c - r * (Math.cos(p0) * Math.sin(phi) - Math.sin(p0) * cosPhi * Math.cos(lam))];
    }
  }

  return { load, View, isNight, subsolar };
})();
