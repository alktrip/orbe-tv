// The station's town on the TV: what the phone sends and what the screen shows of it.
// Plain functions, so they can be tested with `node --test tv/`.
(function () {
  function clip(value, max) {
    if (typeof value !== 'string') return null;
    const s = value.trim();
    return s ? s.slice(0, max) : null;
  }

  /** {type: "city", city, photo, weather} from the phone, checked; null when it is not one. */
  function readCity(message) {
    if (!message || typeof message !== 'object') return null;
    const photo = clip(message.photo, 2000);
    return {
      city: clip(message.city, 80),
      photo: photo && photo.startsWith('https://') ? photo : null,
      weather: clip(message.weather, 60),
    };
  }

  /**
   * What the screen shows: the photo only once it has fully loaded; then the town is named after
   * it. Without a photo, the station's own place, as before. The weather whenever there is one.
   */
  function cityLayout({ station, city, photoReady }) {
    const photo = city && city.photo && photoReady ? city.photo : null;
    const place = (station && (station.place || station.country)) || null;
    return {
      photo,
      placeText: photo && city.city ? city.city : place,
      weather: (city && city.weather) || null,
    };
  }

  /**
   * Whether a city message sent for station [messageId] (a uuid) is about the station on screen,
   * known by its media id: the uuid itself or a queue item ending in it. No id: an older phone.
   */
  function belongsTo(stationId, messageId) {
    if (typeof messageId !== 'string' || !messageId) return true;
    return typeof stationId === 'string' && (stationId === messageId || stationId.endsWith(messageId));
  }

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  /**
   * Where the globe turns for [station]: its own place, with a dot; or, when only its country is
   * known, the country's main city (the phone's `view`), without a dot. Null: the default view.
   */
  function globeTarget(station) {
    if (!station) return null;
    if (isNum(station.lat) && isNum(station.lon)) return { lat: station.lat, lon: station.lon, dot: true };
    const v = station.view;
    if (v && isNum(v.lat) && isNum(v.lon)) return { lat: v.lat, lon: v.lon, dot: false };
    return null;
  }

  const api = { readCity, cityLayout, belongsTo, globeTarget };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeCity = api;
})();
