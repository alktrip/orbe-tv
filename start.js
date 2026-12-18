// Times how long a station takes to sound on this TV, and where that time goes.
//
// The same station can start at once on the phone and take 15 seconds on a TV, whose own player
// can't be looked into. A slow start leaves a line on the screen: when the TV asked for the station,
// when it got something it understood, and how much audio it had put aside when it began to sound.
(function () {
  /** Starts quicker than this say nothing. */
  const SLOW_MS = 5000;

  const seconds = (ms) => (ms / 1000).toFixed(1);

  class StartClock {
    constructor(now = () => performance.now()) {
      this.now = now;
      this.at = null;
    }

    /** A station was chosen: everything counts from here. */
    chosen() {
      this.at = { chosen: this.now() };
      return null;
    }

    /**
     * The audio element reached [step] with [ahead] seconds of audio put aside. Returns the line
     * to show when the station begins to sound after a slow start, and null otherwise.
     */
    mark(step, ahead) {
      const at = this.at;
      if (!at) return null;
      if (!(step in at)) at[step] = this.now() - at.chosen;
      if (step !== 'playing') return null;
      this.at = null;
      if (at.playing < SLOW_MS) return null;
      const parts = [`Empezó en ${seconds(at.playing)} s`];
      if ('loadstart' in at) parts.push(`pedida ${seconds(at.loadstart)}`);
      if ('loadedmetadata' in at) parts.push(`contesta ${seconds(at.loadedmetadata)}`);
      if (Number.isFinite(ahead)) parts.push(`audio junto ${ahead.toFixed(1)} s`);
      return parts.join(' · ');
    }
  }

  /** Seconds of audio [media] holds beyond the point it is playing. */
  function ahead(media) {
    const { buffered, currentTime } = media;
    return buffered.length ? buffered.end(buffered.length - 1) - currentTime : NaN;
  }

  const api = { StartClock, ahead };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeStart = api;
})();
