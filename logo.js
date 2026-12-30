// A logo the listener chose on the phone. It lives in a file on the phone, which the TV can't
// open, so the phone sends the picture itself, written as data, in a {type: "logo"} message.
// Plain functions, so they can be tested with `node --test tv/`.
(function () {
  /** Longest picture taken, in characters: a Cast message holds 64 KB. */
  const MAX_LENGTH = 60000;
  const DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  function belongsTo(stationId, messageId) {
    return typeof stationId === 'string' && typeof messageId === 'string' && messageId !== '' &&
      (stationId === messageId || stationId.endsWith('#' + messageId));
  }

  /** The picture of a logo message for [stationId], checked; null when it is not one. */
  function readLogo(message, stationId) {
    if (!message || typeof message !== 'object') return null;
    const data = message.data;
    if (typeof data !== 'string' || data.length > MAX_LENGTH || !DATA.test(data)) return null;
    return belongsTo(stationId, message.id) ? data : null;
  }

  /**
   * The logo for station [id] loaded again (moved to the TV again, retried): the picture the
   * phone sent stays, unless the new logo is one the TV can open itself.
   */
  function keepLogo(previous, id, logo) {
    const sent = previous && previous.id === id && typeof previous.logo === 'string' && previous.logo.startsWith('data:');
    const opens = typeof logo === 'string' && /^https?:\/\//.test(logo.trim());
    return sent && !opens ? previous.logo : logo;
  }

  const api = { readLogo, keepLogo, MAX_LENGTH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeLogo = api;
})();
