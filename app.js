// Orbe's screen for the TV: a Cast Web Receiver that plays the station like Google's Default
// Media Receiver and shows the station, the song and where it is on the globe.
//
// What it receives from the phone:
//  - LOAD: the stream and, in media.customData, the station (name, place, logo, lat/lon, …).
//  - On the "urn:x-cast:app.orbe" channel, JSON messages:
//      {type: "station", tz, flag, place, lat, lon, view}  when a station starts (its time zone;
//                                                     view {lat, lon}: its country, when only that is known);
//      {type: "song", title, artist, cover}           whenever the song changes (title null: none);
//      {type: "city", id, city, photo, weather}       the station's town (all null: none, or switched off);
//                                                     id is the station's uuid, to drop late answers.
//      {type: "backdrop", id, key, part, parts, data}  the listener's own photo for the station, in
//                                                     parts (backdrop.js); it comes before the town's.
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
  city: null, // {city, photo, weather}
  backdrop: null, // the listener's photo for the station, as a data address
};

/** The photo behind everything: the listener's own first, else the town's. */
function photoToShow() {
  return state.backdrop || (state.city && state.city.photo) || null;
}

const backdrops = new OrbeBackdrop.Assembler();

/** The photo on screen (only once fully loaded) and the one being loaded. */
let shownPhoto = null;
let pendingPhoto = null;
let frontLayer = 0;

let globe = null;
let facing = null;

// ---------- Drawing ----------

function httpsUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) return trimmed;
  // An http logo would be blocked on this https page; most hosts serve the same file over https.
  if (trimmed.startsWith('http://')) return 'https://' + trimmed.slice(7);
  // A picture the phone sent (checked in logo.js).
  if (trimmed.startsWith('data:image/')) return trimmed;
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
  document.body.classList.toggle('with-photo', active && shownPhoto !== null);
  // The credit is for the town's photo, never for the listener's own.
  $('credit').hidden = !(active && shownPhoto !== null && shownPhoto !== state.backdrop);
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

  const target = OrbeCity.globeTarget(station);
  if (target) faceGlobe(target.lat, target.lon, target.dot);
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
  const layout = OrbeCity.cityLayout({ station, city: state.city, photoReady: state.city !== null && shownPhoto === state.city.photo });
  const parts = [];
  const where = [flagOf(station.cc), layout.placeText || ''].filter(Boolean).join(' ');
  if (where) parts.push(where);
  const time = localTime(station.tz);
  if (time) {
    const night = Number.isFinite(station.lat) && Number.isFinite(station.lon) && Globe.isNight(station.lat, station.lon, Date.now());
    parts.push(time + (night ? ' 🌙' : ''));
  }
  const place = $('place');
  place.textContent = parts.join(' · ');
  if (layout.weather) {
    const weather = document.createElement('span');
    weather.className = 'weather';
    weather.textContent = layout.weather;
    place.append(parts.length ? ' · ' : '', weather);
  }
}

/** Loads [url] out of sight and fades it in only once it is complete; null fades the photo out. */
function loadPhoto(url) {
  pendingPhoto = url;
  if (url === shownPhoto) return;
  if (!url) {
    showPhoto(null);
    return;
  }
  const img = new Image();
  img.onload = () => {
    if (pendingPhoto !== url) return;
    showPhoto(url);
    render();
  };
  // A photo that will not load: the screen stays as it is.
  img.onerror = () => {
    if (pendingPhoto === url && shownPhoto !== null) {
      showPhoto(null);
      render();
    }
  };
  img.src = url;
}

function showPhoto(url) {
  const layers = document.querySelectorAll('#photos .photo');
  shownPhoto = url;
  if (!url) {
    layers.forEach((layer) => layer.classList.remove('shown'));
    return;
  }
  frontLayer = 1 - frontLayer;
  const front = layers[frontLayer];
  front.style.backgroundImage = `url("${url.replace(/["\\]/g, encodeURIComponent)}")`;
  front.classList.add('shown');
  layers[1 - frontLayer].classList.remove('shown');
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
    view: previous && previous.id === id ? previous.view : null,
    logo: OrbeLogo.keepLogo(previous, id, text(custom.favicon, 2000) || (meta.images && meta.images[0] && meta.images[0].url)),
    tags: text(custom.tags),
    quality: text(custom.album),
  };
  if (!previous || previous.id !== id) {
    state.song = null;
    state.city = null;
    state.backdrop = null;
    backdrops.reset();
    loadPhoto(null);
  }
  render();
}

/** Lets go of a station still connecting when the phone says so (see cancel.js); set once Cast starts. */
let canceller = null;

function onMessage(data) {
  const message = typeof data === 'string' ? safeJson(data) : data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'cancel') {
    if (canceller) canceller.cancel(state.player);
  } else if (message.type === 'song') {
    const title = text(message.title);
    state.song = title ? { title, artist: text(message.artist), cover: text(message.cover, 2000) } : null;
    render();
  } else if (message.type === 'city' && state.station) {
    if (!OrbeCity.belongsTo(state.station.id, text(message.id, 200))) return;
    const city = OrbeCity.readCity(message);
    if (!city) return;
    state.city = city;
    loadPhoto(photoToShow());
    render();
  } else if (message.type === 'backdrop' && state.station) {
    const photo = backdrops.add(message, state.station.id);
    if (photo === undefined) return;
    state.backdrop = photo;
    loadPhoto(photoToShow());
    render();
  } else if (message.type === 'logo' && state.station) {
    // The listener's own logo, sent as a picture: the file it lives in stays on the phone.
    const logo = OrbeLogo.readLogo(message, state.station.id);
    if (!logo) return;
    state.station.logo = logo;
    render();
  } else if (message.type === 'station' && state.station) {
    const s = state.station;
    s.tz = text(message.tz, 64) || s.tz;
    s.cc = text(message.cc, 2) || s.cc;
    s.place = text(message.place) || s.place;
    s.country = text(message.country) || s.country;
    s.lat = num(message.lat) ?? s.lat;
    s.lon = num(message.lon) ?? s.lon;
    const view = message.view && typeof message.view === 'object' ? message.view : null;
    s.view = view && num(view.lat) !== null && num(view.lon) !== null ? { lat: num(view.lat), lon: num(view.lon) } : s.view;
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

const startClock = new OrbeStart.StartClock();

/** Shows where the time went when a station was slow to sound, for as long as it takes to read. */
function followStart(audio) {
  let hide;
  ['loadstart', 'loadedmetadata', 'playing'].forEach((step) => audio.addEventListener(step, () => {
    const line = startClock.mark(step, OrbeStart.ahead(audio));
    if (!line) return;
    $('timing').textContent = line;
    clearTimeout(hide);
    hide = setTimeout(() => { $('timing').textContent = ''; }, 30000);
  }));
}

function startReceiver() {
  const context = cast.framework.CastReceiverContext.getInstance();
  const manager = context.getPlayerManager();
  manager.setMediaElement($('audio'));

  followStart($('audio'));

  // A station that takes long to answer must not hold up the next one (see streams.js).
  const cutter = new OrbeStreams.Cutter();
  // The framework brings Shaka on its own; this hears its script load before the framework does.
  document.addEventListener('load', () => { if (window.shaka) cutter.install(window.shaka); }, true);
  canceller = new OrbeCancel.Canceller($('audio'), cutter);
  $('audio').addEventListener('loadstart', () => canceller.started());

  manager.setMessageInterceptor(cast.framework.messages.MessageType.LOAD, (request) => {
    cutter.cut();
    canceller.loading();
    startClock.chosen();
    $('timing').textContent = '';
    onLoad(request.media);
    setPlayer('BUFFERING');
    return request;
  });
  // Asked once the old station is unloaded, right before the new one connects.
  manager.setMediaPlaybackInfoHandler(async (request, config) => {
    await cutter.open(OrbeStreams.inPieces(request.media.contentType));
    // Seconds of audio a station in pieces puts aside before it sounds. The framework's 10 made
    // stations whose pieces come slowly start seconds later than on the phone.
    config.autoResumeDuration = 2;
    return config;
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
  if (kind === 'photo' || kind === 'nophoto' || kind === 'backdrop') {
    startCityDemo(kind === 'photo' || kind === 'backdrop');
    if (kind === 'backdrop') sendDemoBackdrop();
    return;
  }
  if (kind === 'country') return startCountryDemo();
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

/** ?demo=photo and ?demo=nophoto: a station in Marseille, with and without its town's photo. */
function startCityDemo(withPhoto) {
  onLoad({
    contentId: 'demo-city',
    customData: {
      id: 'demo-city', title: 'Soul Radio', place: 'Bouches-du-Rhône, Francia', cc: 'FR',
      lat: 43.3, lon: 5.37, tz: 'Europe/Paris', album: 'AAC+ · 194 kbps', favicon: 'logo.svg',
    },
  });
  state.player = 'PLAYING';
  onMessage({ type: 'song', title: 'Chain gang', artist: 'Sam Cooke', cover: '' });
  onMessage({
    type: 'city',
    city: 'Marsella',
    photo: withPhoto ? 'https://commons.wikimedia.org/wiki/Special:FilePath/View%20of%20Marseille%20from%20Notre-Dame%20de%20la%20Garde%204.jpg?width=1920' : null,
    weather: '14° 🌦️ Llovizna',
  });
  render();
}

/** ?demo=backdrop: the town's photo, then the listener's own one, made here and sent in parts. */
function sendDemoBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const g = canvas.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 1280, 720);
  sky.addColorStop(0, '#f59e0b');
  sky.addColorStop(1, '#7c2d12');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1280, 720);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = 'bold 120px sans-serif';
  g.fillText('Mi foto', 640, 400);
  const data = canvas.toDataURL('image/jpeg', 0.8);
  const parts = data.match(/.{1,48000}/g);
  setTimeout(() => parts.forEach((chunk, part) =>
    onMessage({ type: 'backdrop', id: 'demo-city', key: 'demo', part, parts: parts.length, data: chunk })), 2500);
}

/** ?demo=country: a station that only says its country (Germany): the globe faces it, no dot. */
function startCountryDemo() {
  onLoad({
    contentId: 'demo-country',
    customData: { id: 'demo-country', title: 'EuroDance 90', place: 'Alemania', cc: 'DE', tz: 'Europe/Berlin', favicon: 'logo.svg' },
  });
  state.player = 'PLAYING';
  onMessage({ type: 'station', tz: 'Europe/Berlin', view: { lat: 52.52, lon: 13.4 } });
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
