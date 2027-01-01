// The photo the listener put behind a station. It lives in a file on the phone and is far bigger
// than one Cast message, so the phone sends it as a data address cut into parts:
//   {type: "backdrop", id, key, part, parts, data}   parts = 0: the station has no photo.
// Plain functions, so they can be tested with `node --test tv/`.
(function () {
  /** Longest picture taken, in characters; the same limit is in the phone's CastBackdrop. */
  const MAX_CHARS = 1500000;
  const MAX_PARTS = 64;
  const DATA = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

  function belongsTo(stationId, messageId) {
    return typeof stationId === 'string' && typeof messageId === 'string' && messageId !== '' &&
      (stationId === messageId || stationId.endsWith('#' + messageId));
  }

  /**
   * Puts the parts together. add() answers undefined while parts are missing, null when the
   * station has no photo, or the whole picture once its last part arrives.
   */
  class Assembler {
    constructor() { this.reset(); }

    reset() {
      this.id = null;
      this.key = null;
      this.parts = [];
      this.count = 0;
    }

    add(message, stationId) {
      if (!message || typeof message !== 'object' || !belongsTo(stationId, message.id)) return undefined;
      const parts = message.parts;
      if (parts === 0) {
        this.reset();
        return null;
      }
      const part = message.part;
      const key = typeof message.key === 'string' ? message.key : '';
      if (!Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) return undefined;
      if (!Number.isInteger(part) || part < 0 || part >= parts || typeof message.data !== 'string') return undefined;
      // A new photo, or the same one sent again: start over.
      if (this.id !== message.id || this.key !== key || this.parts.length !== parts) {
        this.id = message.id;
        this.key = key;
        this.parts = new Array(parts).fill(null);
        this.count = 0;
      }
      if (this.parts[part] === null) this.count++;
      this.parts[part] = message.data;
      if (this.count < parts) return undefined;
      const whole = this.parts.join('');
      this.reset();
      return whole.length <= MAX_CHARS && DATA.test(whole) ? whole : undefined;
    }
  }

  const api = { Assembler, MAX_CHARS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeBackdrop = api;
})();
