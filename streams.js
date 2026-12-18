// Lets go of a station that is still connecting when another one is chosen.
//
// Stations sent as a list of pieces (HLS) play through Shaka, the player Google's framework brings.
// Before opening a new station the framework waits for Shaka to unload the old one, and Shaka does
// not unload until the old one answers or runs out of retries: up to 40 seconds of silence. Cutting
// the old station's requests frees it at once. A station nobody leaves keeps all its time to answer.
(function () {
  class Cutter {
    /** [patience]: how long, in ms, a new station waits for the old one to let go of the player. */
    constructor(patience = 3000) {
      this.patience = patience;
      this.turn = 0;
      /** Shaka's attach and load calls under way. */
      this.starting = new Set();
      this.pending = new Set();
      this.closed = false;
      this.shaka = null;
      this.ready = new Promise((resolve) => { this.arrived = resolve; });
    }

    /** Puts Shaka's web requests under the cutter; false when this is not a Shaka it knows. */
    install(shaka) {
      const net = shaka && shaka.net;
      if (!net || !net.NetworkingEngine || !net.HttpFetchPlugin || !net.HttpXHRPlugin || !shaka.util) return false;
      if (this.shaka === shaka) return true;
      this.shaka = shaka;
      const modern = net.HttpFetchPlugin.isSupported();
      const parse = (modern ? net.HttpFetchPlugin : net.HttpXHRPlugin).parse;
      for (const scheme of ['http', 'https']) {
        net.NetworkingEngine.registerScheme(
          scheme, (...request) => this.request(parse, request), net.NetworkingEngine.PluginPriority.APPLICATION, modern);
      }
      if (shaka.Player) ['attach', 'load'].forEach((step) => this.watch(shaka.Player.prototype, step));
      this.arrived();
      return true;
    }

    watch(player, step) {
      const original = player[step];
      const cutter = this;
      player[step] = function (...args) {
        const result = original.apply(this, args);
        const call = { player: this };
        const done = () => cutter.starting.delete(call);
        call.ended = result.then(done, done);
        cutter.starting.add(call);
        return result;
      };
    }

    request(parse, args) {
      const { AbortableOperation } = this.shaka.util;
      // The old station trying again, or only now starting, after the listener moved on.
      if (this.closed) return AbortableOperation.failed(this.left(args[0]));
      const operation = parse(...args);
      let cut = null;
      const promise = new Promise((resolve, reject) => {
        cut = () => { reject(this.left(args[0])); operation.abort(); };
        operation.promise.then(resolve, reject);
      });
      const done = () => this.pending.delete(cut);
      this.pending.add(cut);
      promise.then(done, done);
      return new AbortableOperation(promise, () => operation.abort());
    }

    /**
     * What Shaka is told of a station left behind: that it failed for good. Any other failure it
     * would try again, and after an "aborted" request it waits forever without unloading.
     */
    left(uri) {
      const { Error: ShakaError } = this.shaka.util;
      return new ShakaError(ShakaError.Severity.CRITICAL, ShakaError.Category.NETWORK, ShakaError.Code.HTTP_ERROR, uri);
    }

    /** Another station was chosen: the old one's requests end now, and it may not start more. */
    cut() {
      this.turn++;
      this.closed = true;
      const old = [...this.pending];
      this.pending.clear();
      old.forEach((cut) => cut());
    }

    /**
     * Lets the new station connect, once the old one is off the player. With quick taps the
     * framework may still be starting the old one, which would then take the sound from the new.
     * A station [inPieces] waits here for Shaka, which it needs anyway: left in the framework's
     * hands while Shaka downloads, it would start later even if nobody wants it any more.
     */
    async open(inPieces = false) {
      const turn = this.turn;
      let timer;
      const tired = new Promise((resolve) => { timer = setTimeout(resolve, this.patience); });
      const free = inPieces ? this.ready.then(() => this.letGo()) : this.letGo();
      await Promise.race([free, tired]);
      clearTimeout(timer);
      // Yet another station was chosen meanwhile: that one opens.
      if (turn === this.turn) this.closed = false;
    }

    async letGo() {
      const players = new Set();
      while (this.starting.size > 0) {
        const calls = [...this.starting];
        calls.forEach((call) => players.add(call.player));
        await Promise.all(calls.map((call) => call.ended));
        // An attach that ends is followed by its load.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      for (const player of players) await player.unload(false).catch(() => {});
    }
  }

  /** Whether a station of this content type is a list of pieces (HLS), which Shaka plays. */
  function inPieces(contentType) {
    return /mpegurl/i.test(contentType || '');
  }

  const api = { Cutter, inPieces };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.OrbeStreams = api;
})();
