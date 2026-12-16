// Orbe's screen for the TV: a Cast Web Receiver that plays the station like Google's Default
// Media Receiver and shows the station, the song and where it is on the globe.
//
// What it receives from the phone:
//  - LOAD: the stream and, in media.customData, the station (name, place, logo, lat/lon, …).
//  - On the "urn:x-cast:app.orbe" channel, JSON messages:
//      {type: "station", tz, flag, place, lat, lon}   when a station starts (its time zone);
//      {type: "song", title, artist, cover}           whenever the song changes (title null: none).
// Everything shown comes from those messages and goes in as plain text (never as HTML).
'use strict';

const NAMESPACE = 'urn:x-cast:app.orbe';
const DEFAULT_VIEW = [20, -40];
/** Every few minutes the whole layout drifts a little, so nothing stays burnt into a TV panel. */
const DRIFT_MS = 3 * 60 * 1000;
/** Night creeps across the globe: redraw it now and then. */
const GLOBE_REFRESH_MS = 5 * 60 * 1000;

const $ = (id) => document.getElementById(id);

const state = {
  station: null, // {id, name, place, country, cc, lat, lon, tz, logo, tags, quality}
  song: null, // {title, artist, cover}
  player: 'IDLE', // IDLE, BUFFERING, PLAYING, PAUSED
};

let globe = null;
let facing = null;

// ---------- Drawing ----------

function httpsUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) return trimmed;
  // An http logo would be blocked on this https page; most hosts serve the same file over https.
  if (trimmed.startsWith('http://')) return 'https://' + trimmed.slice(7);
  // A file of this page (the demo's logo).
  if (/^[\w./-]+$/.test(trimmed) && !trimmed.includes('..')) return trimmed;
  return null;
}

function flagOf(cc) {
  if (typeof cc !== 'string' || !/^[A-Za-z]{2}$/.test(cc)) return '';
  const base = 0x1F1E6;
  return String.fromCodePoint(...cc.toUpperCase().split('').map((ch) => base + ch.charCodeAt(0) - 65));
}

function localTime(tz) {
  if (!tz) return null;
  try {
    return new Intl.DateTimeFormat('es-MX', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date());
  } catch (e) {
    return null;
  }
}

function setImage(img, url, onMissing) {
  const src = httpsUrl(url);
  img.onerror = () => { img.removeAttribute('src'); onMissing(); };
  if (src) {
    if (img.getAttribute('src') !== src) img.src = src;
    return true;
  }
  img.removeAttribute('src');
  onMissing();
  return false;
}

function render() {
  const { station, song, player } = state;
  const active = station !== null && player !== 'IDLE';
  $('idle').hidden = active;
  $('brand').hidden = !active;
  $('now').hidden = !active;
  $('station').hidden = !active;
  if (!active) {
    faceGlobe(DEFAULT_VIEW[0], DEFAULT_VIEW[1], false);
    return;
  }

  // The song when the station announces one; otherwise the station itself.
  const art = $('art');
  art.className = '';
  if (song && song.title) {
    $('title').textContent = song.title;
    $('subtitle').textContent = song.artist || station.name || '';
    if (!setImage($('cover'), song.cover, () => showLogoAsArt())) showLogoAsArt();
  } else {
    $('title').textContent = station.name || '';
    $('subtitle').textContent = [station.tags, station.quality].filter(Boolean).join(' · ');
    showLogoAsArt();
  }

  $('status').textContent = player === 'BUFFERING' ? 'Conectando con la emisora…' : player === 'PAUSED' ? 'En pausa' : '';

  $('name').textContent = station.name || '';
  renderPlace();
  const logo = $('logo');
  logo.classList.remove('missing');
  setImage(logo, station.logo, () => logo.classList.add('missing'));
  $('live').classList.toggle('off', player !== 'PLAYING');

  const hasPlace = Number.isFinite(station.lat) && Number.isFinite(station.lon);
  if (hasPlace) faceGlobe(station.lat, station.lon, true);
  else faceGlobe(DEFAULT_VIEW[0], DEFAULT_VIEW[1], false);
}

function showLogoAsArt() {
  const art = $('art');
  const station = state.station;
  if (station && setImage($('cover'), station.logo, () => { art.className = 'empty'; })) {
    art.className = 'logo';
  } else {
    art.className = 'empty';
  }
}

/** "🇲🇽 Ciudad de México, Mexico · 10:41 p. m. 🌙" */
function renderPlace() {
  const station = state.station;
  if (!station) return;
  const parts = [];
  const where = [flagOf(station.cc), station.place || station.country || ''].filter(Boolean).join(' ');
  if (where) parts.push(where);
  const time = localTime(station.tz);
  if (time) {
    const night = Number.isFinite(station.lat) && Number.isFinite(station.lon) && Globe.isNight(station.lat, station.lon, Date.now());
    parts.push(time + (night ? ' 🌙' : ''));
  }
  $('place').textContent = parts.join(' · ');
}

function faceGlobe(lat, lon, showDot) {
  const dot = $('dot');
  dot.hidden = !showDot;
  if (!globe) return;
  const key = lat.toFixed(2) + ',' + lon.toFixed(2);
  if (facing === key) return;
  const first = facing === null;
  facing = key;
  const canvas = $('globe');
  const redraw = () => {
    globe.draw(lat, lon, Date.now());
    canvas.classList.remove('fading');
  };
  if (first) redraw();
  else {
    canvas.classList.add('fading');
    setTimeout(redraw, 700);
  }
  // Facing the station puts it in the middle of the globe.
  dot.style.left = '50%';
  dot.style.top = '50%';
}

function redrawGlobe() {
  if (!globe || facing === null) return;
  const [lat, lon] = facing.split(',').map(Number);
  globe.draw(lat, lon, Date.now());
}

// ---------- What the phone sends ----------

function num(value) {
  const n = typeof value === 'string' ? parseFloat(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function text(value, max = 300) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/** A LOAD: a new station (or the same one again, after a transfer from the phone). */
function onLoad(media) {
  const custom = (media && media.customData) || {};
  const meta = (media && media.metadata) || {};
  const id = text(custom.id) || text(media && media.contentId);
  const previous = state.station;
  state.station = {
    id,
    name: text(custom.title) || text(meta.title) || '',
    place: text(custom.place) || text(custom.artist) || text(meta.artist),
    country: text(custom.country),
    cc: text(custom.cc, 2),
    lat: num(custom.lat),
    lon: num(custom.lon),
    tz: text(custom.tz, 64) || (previous && previous.id === id ? previous.tz : null),
    logo: text(custom.favicon, 2000) || (meta.images && meta.images[0] && meta.images[0].url),
    tags: text(custom.tags),
    quality: text(custom.album),
  };
  if (!previous || previous.id !== id) state.song = null;
  render();
}

function onMessage(data) {
  const message = typeof data === 'string' ? safeJson(data) : data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'song') {
    const title = text(message.title);
    state.song = title ? { title, artist: text(message.artist), cover: text(message.cover, 2000) } : null;
    render();
  } else if (message.type === 'station' && state.station) {
    const s = state.station;
    s.tz = text(message.tz, 64) || s.tz;
    s.cc = text(message.cc, 2) || s.cc;
    s.place = text(message.place) || s.place;
    s.country = text(message.country) || s.country;
    s.lat = num(message.lat) ?? s.lat;
    s.lon = num(message.lon) ?? s.lon;
    s.tags = text(message.tags) || s.tags;
    render();
  }
}

function safeJson(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

function setPlayer(value) {
  if (state.player === value) return;
  state.player = value;
  render();
}

// ---------- Cast ----------

function startReceiver() {
  const context = cast.framework.CastReceiverContext.getInstance();
  const manager = context.getPlayerManager();
  manager.setMediaElement($('audio'));

  manager.setMessageInterceptor(cast.framework.messages.MessageType.LOAD, (request) => {
    onLoad(request.media);
    setPlayer('BUFFERING');
    return request;
  });

  const E = cast.framework.events.EventType;
  const follow = () => {
    const s = manager.getPlayerState();
    setPlayer(s === 'PLAYING' ? 'PLAYING' : s === 'PAUSED' ? 'PAUSED' : s === 'BUFFERING' ? 'BUFFERING' : 'IDLE');
  };
  [E.PLAYING, E.PAUSE, E.BUFFERING, E.ENDED, E.ERROR, E.MEDIA_FINISHED, E.ABORT, E.EMPTIED, E.PLAY, E.REQUEST_STOP]
    .filter(Boolean)
    .forEach((type) => manager.addEventListener(type, () => setTimeout(follow, 0)));

  context.addCustomMessageListener(NAMESPACE, (event) => onMessage(event.data));

  const options = new cast.framework.CastReceiverOptions();
  options.customNamespaces = { [NAMESPACE]: cast.framework.system.MessageType.JSON };
  options.supportedCommands = cast.framework.messages.Command.ALL_BASIC_MEDIA;
  options.maxInactivity = 3600;
  context.start(options);
}

/** Opened in a browser with ?demo: plays nothing, shows made-up data, to check the layout. */
function startDemo(kind) {
  const tokyo = kind === 'day';
  onLoad({
    contentId: 'demo',
    customData: {
      id: 'demo', title: tokyo ? 'J-Pop Powerplay Kawaii' : 'ALFA 91.3 FM: Donde todo nace',
      place: tokyo ? 'Tokio, Japan' : 'Ciudad de México, Mexico', cc: tokyo ? 'JP' : 'MX',
      lat: tokyo ? 35.68 : 19.43, lon: tokyo ? 139.69 : -99.13, tz: tokyo ? 'Asia/Tokyo' : 'America/Mexico_City',
      tags: 'Pop · Rock', album: 'AAC+ · 128 kbps',
      favicon: kind === 'nologo' ? '' : 'logo.svg',
    },
  });
  state.player = kind === 'buffering' ? 'BUFFERING' : kind === 'paused' ? 'PAUSED' : 'PLAYING';
  if (kind === 'idle') state.player = 'IDLE';
  if (kind === 'song' || kind === 'paused') onMessage({ type: 'song', title: 'Triste Canción', artist: 'El Tri', cover: '' });
  if (kind === 'long') onMessage({ type: 'song', title: 'Boom Boom Boom (Don\'t Break My Balls Mix) [Extended Radio Edit Remastered 2024]', artist: 'The Outhere Brothers' });
  render();
}

async function main() {
  try {
    const [land, borders] = await Promise.all([Globe.load('earth/land.bin'), Globe.load('earth/borders.bin')]);
    globe = new Globe.View($('globe'), land, borders);
  } catch (e) {
    console.warn('Globe unavailable', e);
  }
  render();
  setInterval(() => { renderPlace(); }, 20 * 1000);
  setInterval(redrawGlobe, GLOBE_REFRESH_MS);
  let drift = 0;
  setInterval(() => {
    drift = (drift + 1) % 4;
    const offsets = [[0, 0], [0.8, -0.6], [-0.6, 0.8], [0.6, 0.6]];
    $('stage').style.transform = `translate(${offsets[drift][0]}vh, ${offsets[drift][1]}vh)`;
  }, DRIFT_MS);

  const demo = new URLSearchParams(location.search).get('demo');
  if (demo !== null) startDemo(demo || 'song');
  else if (window.cast && cast.framework) startReceiver();
}

main();
