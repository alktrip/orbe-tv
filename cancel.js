// Pausa or Detener on the phone while a station is still connecting. The framework holds every
// media command until the connection ends, which with a slow station took many seconds, so the
// phone also says {type: "cancel"} on Orbe's own channel, which is not held. The connection is
// then given up: the framework counts the load as failed and runs the held command at once.
// Plain functions, so they can be tested with `node --test tv/`.
(function () {
  /** An address that fails at once, so the framework sees the connection end. */
  const NOTHING = 'data:,';

  class Canceller {
    constructor(audio, cutter) {
      this.audio = audio;
      this.cutter = cutter;
      this.cancelled = false;
    }

    /** True when the station still connecting ([player] is the screen's state) was let go. */
    cancel(player) {
      if (player !== 'BUFFERING') return false;
      this.cancelled = true;
      this.cutter.cut();
      this.audio.src = NOTHING;
      return true;
    }

    /** A new station was asked for: it plays. */
    loading() {
      this.cancelled = false;
    }

    /** The audio element starts on an address: one given up a moment ago does not get to sound. */
    started() {
      if (this.cancelled && this.audio.src !== NOTHING) this.audio.src = NOTHING;
    }
  }

  const api = { Canceller, NOTHING };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeCancel = api;
})();
